///|
/// Shared application state and HTTP router for the DooTask Expenses & Budgets MoonBit Native server.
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
            if u.is_admin || u.is_finance {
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
  let is_finance = u.is_admin || self.config.finance_user_ids.contains(u.userid)
  if u.is_admin || is_finance {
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
    is_finance,
    token: u.token,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/expenses/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/expenses/api/") {
    return pathname[14:].to_owned()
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
fn parse_save_claim_input(body : Map[String, Json]) -> SaveClaimInput {
  let items : Array[ExpenseItemInput] = []
  match body.get("items") {
    Some(Array(arr)) =>
      for it in arr {
        if it is Object(im) {
          items.push({
            category: json_str(im, "category", "other"),
            expense_date: json_str(im, "expenseDate", today_iso_date()),
            description: json_str(im, "description", ""),
            amount: json_double(im, "amount", 0.0),
            invoice_type: json_str(im, "invoiceType", "vat_normal"),
            tax_rate: json_double(im, "taxRate", 0.0),
            invoice_no: json_str(im, "invoiceNo", ""),
          })
        }
      }
    _ => ()
  }
  let approvers : Array[ApproverStep] = []
  match body.get("approvers") {
    Some(Array(arr)) =>
      for ap in arr {
        if ap is Object(am) {
          let uid = json_int(am, "userid", 0)
          if uid > 0 {
            approvers.push({
              userid: uid,
              nickname: json_str(am, "nickname", "用户#\{uid}"),
              avatar: json_str(am, "avatar", ""),
            })
          }
        }
      }
    _ => ()
  }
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
    title: json_str(body, "title", ""),
    department: json_str(body, "department", ""),
    budget_id: json_opt_str(body, "budgetId"),
    project_id: json_opt_int(body, "projectId"),
    project_name: json_str(body, "projectName", ""),
    currency: json_str(body, "currency", "CNY"),
    loan_id: json_opt_str(body, "loanId"),
    loan_offset_amount: json_double(body, "loanOffsetAmount", 0.0),
    over_limit_reason: json_str(body, "overLimitReason", ""),
    bank_account_name: json_str(body, "bankAccountName", ""),
    bank_name: json_str(body, "bankName", ""),
    bank_account_no: json_str(body, "bankAccountNo", ""),
    approvers,
    remark: json_str(body, "remark", ""),
    items,
    attachment_ids,
    submit_now: json_bool(body, "submitNow", false),
  }
}

///|
fn expose_bank_for_claim(user : AuthUser, claim : ExpenseClaim) -> Bool {
  user.can_payout() || claim.applicant_id == user.userid
}

///|
fn expose_bank_for_loan(user : AuthUser, loan : AdvanceLoan) -> Bool {
  user.can_payout() || loan.applicant_id == user.userid
}

///|
fn parse_search_limit(raw : String?) -> Int {
  match raw {
    None => 10
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        return 10
      }
      let v = @string.parse_int(t) catch { _ => return 10 }
      if v < 1 {
        1
      } else if v > 50 {
        50
      } else {
        v
      }
    }
  }
}

///|
fn parse_search_cursor(raw : String?) -> Int {
  match raw {
    None => 0
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        return 0
      }
      let v = @string.parse_int(t) catch { _ => return 0 }
      if v < 0 {
        0
      } else {
        v
      }
    }
  }
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(name)
  obj["tone"] = Json::string(tone)
  Json::object(obj)
}

///|
fn claim_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "paid" => (if is_en { "Paid" } else { "已打款" }, "success")
    "approved" => (if is_en { "Approved" } else { "待打款" }, "info")
    "pending" => (if is_en { "Pending" } else { "审批中" }, "warning")
    "rejected" => (if is_en { "Rejected" } else { "已驳回" }, "danger")
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
    _ => (status, "muted")
  }
}

///|
fn budget_scope_label(scope_type : String, is_en : Bool) -> String {
  match scope_type {
    "project" => if is_en { "Project" } else { "项目预算" }
    "department" => if is_en { "Department" } else { "部门预算" }
    _ => if is_en { "Custom" } else { "专项预算" }
  }
}

///|
fn budget_period_label(period_type : String, is_en : Bool) -> String {
  match period_type {
    "monthly" => if is_en { "Monthly" } else { "月度" }
    "yearly" => if is_en { "Yearly" } else { "年度" }
    _ => if is_en { "Quarterly" } else { "季度" }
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
          "/apps/expenses",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/expenses",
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
    data["app"] = Json::string("expenses")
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
    // GET /api/unified-search?term=&limit=&cursor= (Federated Search Protocol §1.5)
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
      if raw_term == "" {
        let empty_res : Map[String, Json] = Map([])
        empty_res["entries"] = Json::array([])
        empty_res["isPaginated"] = Json::boolean(false)
        empty_res["cursor"] = Json::null()
        @plugin_kit.send_json(conn, 200, Json::object(empty_res))
        return
      }

      let limit = parse_search_limit(query.get("limit"))
      let offset = parse_search_cursor(query.get("cursor"))
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")
      let kw = raw_term.to_lower()

      let matched : Array[(Int64, Json)] = []

      // 1. Expense Claims (strictly filtered by current user's visibility scope)
      let visible_claims = self.store.list_visible_claims_for_search(user)
      for c in visible_claims {
        let item_buf = StringBuilder()
        let mut matched_item_desc = ""
        for it in c.items {
          let cat_zh = category_label_zh(it.category)
          let cat_en = category_label_en(it.category)
          item_buf.write_string(" ")
          item_buf.write_string(it.description)
          item_buf.write_string(" ")
          item_buf.write_string(it.category)
          item_buf.write_string(" ")
          item_buf.write_string(cat_zh)
          item_buf.write_string(" ")
          item_buf.write_string(cat_en)
          item_buf.write_string(" ")
          item_buf.write_string(it.invoice_no)
          if matched_item_desc == "" &&
            it.description != "" &&
            (
              it.description.to_lower().contains(kw) ||
              it.category.to_lower().contains(kw) ||
              cat_zh.to_lower().contains(kw) ||
              cat_en.to_lower().contains(kw) ||
              it.invoice_no.to_lower().contains(kw)
            ) {
            matched_item_desc = it.description
          }
        }
        let (st_zh, _) = claim_status_tag(c.status, false)
        let (st_en, _) = claim_status_tag(c.status, true)
        let hay = (
          c.claim_no +
          " " +
          c.title +
          " " +
          c.applicant_name +
          " " +
          c.department +
          " " +
          c.budget_name +
          " " +
          c.project_name +
          " " +
          c.remark +
          " " +
          c.over_limit_reason +
          " " +
          c.bank_receipt_no +
          " " +
          c.loan_no +
          " " +
          c.status +
          " " +
          st_zh +
          " " +
          st_en +
          item_buf.to_string()
        ).to_lower()

        if hay.contains(kw) {
          let tags : Array[Json] = []
          let (st_lbl, st_tone) = claim_status_tag(c.status, is_en)
          tags.push(make_search_tag(st_lbl, st_tone))
          if c.has_over_limit {
            tags.push(
              make_search_tag(
                if is_en { "Over Limit" } else { "超标" },
                "danger",
              ),
            )
          }
          if !c.items.is_empty() && tags.length() < 3 {
            let first_cat = c.items[0].category
            let cat_lbl = if is_en {
              category_label_en(first_cat)
            } else {
              category_label_zh(first_cat)
            }
            tags.push(make_search_tag(cat_lbl, "muted"))
          }
          if c.department != "" && tags.length() < 3 {
            tags.push(make_search_tag(c.department, "muted"))
          }

          let desc_parts : Array[String] = []
          if c.claim_no != "" {
            desc_parts.push(c.claim_no)
          }
          if c.applicant_name != "" {
            if c.department != "" {
              desc_parts.push("\{c.applicant_name} · \{c.department}")
            } else {
              desc_parts.push(c.applicant_name)
            }
          } else if c.department != "" {
            desc_parts.push(c.department)
          }
          desc_parts.push(format_money_plain(c.total_amount, currency=c.currency))
          if c.budget_name != "" {
            desc_parts.push(c.budget_name)
          }
          let extra_snippet = if matched_item_desc != "" {
            truncate_plain_text(matched_item_desc, 50)
          } else if c.remark != "" {
            truncate_plain_text(c.remark, 50)
          } else {
            ""
          }
          if extra_snippet != "" {
            desc_parts.push(extra_snippet)
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("claims")
          open_query["claim_id"] = Json::string(c.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("claim:\{c.id}")
          entry["title"] = Json::string(c.title)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(@plugin_kit.format_iso_ms(c.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          matched.push((c.updated_at, Json::object(entry)))
        }
      }

      // 2. Budget Pools (matches GET /api/budgets visibility for current user)
      let budgets = self.store.list_budgets(only_active=false)
      for b in budgets {
        let scope_zh = budget_scope_label(b.scope_type, false)
        let scope_en = budget_scope_label(b.scope_type, true)
        let period_zh = budget_period_label(b.period_type, false)
        let period_en = budget_period_label(b.period_type, true)
        let hay = (
          b.name +
          " " +
          b.department_name +
          " " +
          b.project_name +
          " " +
          b.period_label +
          " " +
          b.period_type +
          " " +
          period_zh +
          " " +
          period_en +
          " " +
          b.scope_type +
          " " +
          scope_zh +
          " " +
          scope_en +
          " " +
          b.owner_name
        ).to_lower()

        if hay.contains(kw) {
          let tags : Array[Json] = []
          tags.push(
            make_search_tag(
              if is_en { "Budget" } else { "预算池" },
              "info",
            ),
          )
          if !b.active {
            tags.push(
              make_search_tag(
                if is_en { "Inactive" } else { "已停用" },
                "muted",
              ),
            )
          } else if b.is_exceeded {
            tags.push(
              make_search_tag(
                if is_en { "Exceeded" } else { "已超支" },
                "danger",
              ),
            )
          } else if b.is_warning {
            tags.push(
              make_search_tag(
                if is_en { "Warning" } else { "预警" },
                "warning",
              ),
            )
          } else {
            tags.push(
              make_search_tag(
                if is_en { "Healthy" } else { "正常" },
                "success",
              ),
            )
          }
          if tags.length() < 3 {
            tags.push(
              make_search_tag(budget_scope_label(b.scope_type, is_en), "muted"),
            )
          }

          let desc_parts : Array[String] = []
          if b.period_label != "" {
            desc_parts.push(b.period_label)
          }
          if b.department_name != "" {
            desc_parts.push(b.department_name)
          }
          if b.project_name != "" && b.project_name != b.department_name {
            desc_parts.push(b.project_name)
          }
          let total_s = format_money_plain(b.total_amount)
          let avail_s = format_money_plain(b.available_amount)
          if is_en {
            desc_parts.push(
              "Total \{total_s} · Used \{b.usage_percent}% · Available \{avail_s}",
            )
          } else {
            desc_parts.push(
              "总额 \{total_s} · 已用 \{b.usage_percent}% · 可用 \{avail_s}",
            )
          }

          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("budgets")
          open_query["budget_id"] = Json::string(b.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("budget:\{b.id}")
          entry["title"] = Json::string(b.name)
          entry["desc"] = Json::string(desc_parts.join(" · "))
          entry["activity"] = Json::string(@plugin_kit.format_iso_ms(b.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          matched.push((b.updated_at, Json::object(entry)))
        }
      }

      // Sort merged results by updated_at descending
      matched.sort_by(fn(a, b) {
        if a.0 > b.0 {
          -1
        } else if a.0 < b.0 {
          1
        } else {
          0
        }
      })

      let total = matched.length()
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
          entries.push(matched[i].1)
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
      let badge_count = self.store.count_user_badge(
        user.userid,
        user.can_payout(),
      )
      let bank = self.store.get_bank_account(user.userid)
      let bot_cfg = self.store.get_bot_config()
      let u_obj : Map[String, Json] = Map([])
      u_obj["userid"] = Json::number(user.userid.to_double())
      u_obj["nickname"] = Json::string(user.nickname)
      u_obj["email"] = Json::string(user.email)
      u_obj["avatar"] = Json::string(user.avatar)
      let data : Map[String, Json] = Map([])
      data["user"] = Json::object(u_obj)
      data["isAdmin"] = Json::boolean(user.is_admin)
      data["isFinance"] = Json::boolean(user.is_finance)
      data["canPayout"] = Json::boolean(user.can_payout())
      data["badgeCount"] = Json::number(badge_count.to_double())
      data["bankAccount"] = match bank {
        Some(b) => b.to_json(mask_account=false)
        None => Json::null()
      }
      data["botConfigured"] = Json::boolean(bot_cfg.token != "")
      data["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // GET /api/projects
    if segs.length() == 2 && segs[1] == "projects" && req.meth == @http.Get {
      drain_body(body_reader)
      let list = self.list_dootask_projects(Some(user.token))
      let data : Map[String, Json] = Map([])
      data["items"] = Json::array(list.map(fn(p) { p.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // GET|PUT /api/bank-account
    if segs.length() == 2 && segs[1] == "bank-account" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let bank = self.store.get_bank_account(user.userid)
        let data : Map[String, Json] = Map([])
        data["bankAccount"] = match bank {
          Some(b) => b.to_json(mask_account=false)
          None => Json::null()
        }
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let saved = self.store.upsert_bank_account(
          user.userid,
          json_str(body, "accountName", ""),
          json_str(body, "bankName", ""),
          json_str(body, "accountNo", ""),
        )
        let data : Map[String, Json] = Map([])
        data["bankAccount"] = saved.to_json(mask_account=false)
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
    }

    // GET|PUT /api/policies
    if segs.length() == 2 && segs[1] == "policies" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let items = self.store.list_policies()
        let data : Map[String, Json] = Map([])
        data["items"] = Json::array(items.map(fn(p) { p.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if req.meth == @http.Put {
        if !user.is_admin {
          drain_body(body_reader)
          raise @plugin_kit.Forbidden("仅管理员可修改费用标准红线")
        }
        let body = read_optional_json_object(body_reader)
        let updated = self.store.upsert_policy(
          json_str(body, "category", ""),
          json_str(body, "limitType", "per_item"),
          json_double(body, "maxAmount", 0.0),
          json_bool(body, "enabled", true),
          json_str(body, "note", ""),
          user.userid,
        )
        let data : Map[String, Json] = Map([])
        data["policy"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
    }

    // /api/budgets & /api/budgets/:id
    if segs.length() == 2 && segs[1] == "budgets" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let only_active = query.get("activeOnly").unwrap_or("") == "1"
        let items = self.store.list_budgets(only_active~)
        let data : Map[String, Json] = Map([])
        data["items"] = Json::array(items.map(fn(b) { b.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if req.meth == @http.Post {
        if !user.is_admin {
          drain_body(body_reader)
          raise @plugin_kit.Forbidden("仅管理员可创建预算池")
        }
        let body = read_optional_json_object(body_reader)
        let id = "bud-" + @plugin_kit.random_hex(8)
        let created = self.store.create_budget(
          id,
          json_str(body, "name", ""),
          json_str(body, "scopeType", "project"),
          json_opt_int(body, "projectId"),
          json_str(body, "projectName", ""),
          json_str(body, "departmentName", ""),
          json_str(body, "periodType", "quarterly"),
          json_str(body, "periodLabel", ""),
          json_double(body, "totalAmount", 0.0),
          json_int(body, "warnPercent", 80),
          json_int(body, "ownerUserid", user.userid),
          json_str(body, "ownerName", user.nickname),
        )
        let data : Map[String, Json] = Map([])
        data["budget"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(data))
        return
      }
    }

    if segs.length() == 3 && segs[1] == "budgets" {
      let bid = segs[2]
      if req.meth == @http.Put {
        if !user.is_admin {
          drain_body(body_reader)
          raise @plugin_kit.Forbidden("仅管理员可修改预算池")
        }
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_budget(
          bid,
          json_str(body, "name", ""),
          json_str(body, "scopeType", "project"),
          json_opt_int(body, "projectId"),
          json_str(body, "projectName", ""),
          json_str(body, "departmentName", ""),
          json_str(body, "periodType", "quarterly"),
          json_str(body, "periodLabel", ""),
          json_double(body, "totalAmount", 0.0),
          json_int(body, "warnPercent", 80),
          json_bool(body, "active", true),
        )
        let data : Map[String, Json] = Map([])
        data["budget"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        if !user.is_admin {
          raise @plugin_kit.Forbidden("仅管理员可删除预算池")
        }
        self.store.delete_budget(bid)
        let data : Map[String, Json] = Map([])
        data["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
    }

    // /api/loans & /api/loans/:id/{approve|disburse|reject}
    if segs.length() == 2 && segs[1] == "loans" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let st = query.get("status").unwrap_or("all")
        let only_off = query.get("offsettable").unwrap_or("") == "1"
        let items = self.store.list_loans(
          user,
          status_filter=st,
          only_offsettable=only_off,
        )
        let data : Map[String, Json] = Map([])
        data["items"] = Json::array(
          items.map(fn(l) {
            l.to_json(expose_full_bank=expose_bank_for_loan(user, l))
          }),
        )
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let id = "loan-" + @plugin_kit.random_hex(8)
        let created = self.store.create_loan(
          id,
          user,
          json_str(body, "title", ""),
          json_str(body, "department", ""),
          json_opt_str(body, "budgetId"),
          json_double(body, "amount", 0.0),
          json_str(body, "purpose", ""),
          json_str(body, "expectedRepayDate", ""),
          json_int(body, "approverId", 0),
          json_str(body, "approverName", ""),
          json_str(body, "bankAccountName", ""),
          json_str(body, "bankName", ""),
          json_str(body, "bankAccountNo", ""),
        )
        if created.approver_id > 0 {
          let link = build_open_claim_link(None, "去审批借款单", app_id=self.config.app_id)
          let _ = self.notify_user(
            created.approver_id,
            "**[待审批预支借款]** \{created.applicant_name} 提交了借款单 `\{created.loan_no}`（\{created.title}），金额 **¥\{created.amount}**。\n\{link}",
            operator_token=Some(user.token),
          )
        }
        self.refresh_badges(extra_user_ids=[created.approver_id, user.userid])
        let data : Map[String, Json] = Map([])
        data["loan"] = created.to_json(expose_full_bank=true)
        @plugin_kit.send_json(conn, 201, Json::object(data))
        return
      }
    }

    if segs.length() == 4 && segs[1] == "loans" && req.meth == @http.Post {
      let lid = segs[2]
      let action = segs[3]
      let body = read_optional_json_object(body_reader)
      if action == "approve" {
        let updated = self.store.approve_loan(lid, user)
        let _ = self.notify_user(
          updated.applicant_id,
          "**[借款已批准]** 您的预支借款单 `\{updated.loan_no}`（¥\{updated.amount}）已获 \{user.nickname} 批准，等待财务放款。",
          operator_token=Some(user.token),
        )
        self.refresh_badges(
          extra_user_ids=[updated.applicant_id, updated.approver_id, user.userid],
        )
        let data : Map[String, Json] = Map([])
        data["loan"] = updated.to_json(
          expose_full_bank=expose_bank_for_loan(user, updated),
        )
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if action == "disburse" {
        let receipt = json_str(body, "receiptNo", "")
        let updated = self.store.disburse_loan(lid, user, receipt)
        let _ = self.notify_user(
          updated.applicant_id,
          "**[借款已放款]** 您的预支借款单 `\{updated.loan_no}`（¥\{updated.amount}）已由财务 \{user.nickname} 放款，回单号：`\{updated.receipt_no}`。后续提报报销时可直接关联冲账。",
          operator_token=Some(user.token),
        )
        self.refresh_badges(extra_user_ids=[updated.applicant_id, user.userid])
        let data : Map[String, Json] = Map([])
        data["loan"] = updated.to_json(
          expose_full_bank=expose_bank_for_loan(user, updated),
        )
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if action == "reject" {
        let reason = json_str(body, "reason", "")
        let updated = self.store.reject_loan(lid, user, reason)
        let _ = self.notify_user(
          updated.applicant_id,
          "**[借款已驳回]** 您的预支借款单 `\{updated.loan_no}` 已被 \{user.nickname} 驳回，原因：\{updated.reject_reason}",
          operator_token=Some(user.token),
        )
        self.refresh_badges(
          extra_user_ids=[updated.applicant_id, updated.approver_id, user.userid],
        )
        let data : Map[String, Json] = Map([])
        data["loan"] = updated.to_json(
          expose_full_bank=expose_bank_for_loan(user, updated),
        )
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
    }

    // /api/claims & /api/claims/:id & /api/claims/:id/{submit|approve|reject|transfer}
    if segs.length() == 2 && segs[1] == "claims" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let status_filter = query.get("status").unwrap_or("all")
        let scope = query.get("scope").unwrap_or("all")
        let budget_id = query.get("budgetId").unwrap_or("")
        let category = query.get("category").unwrap_or("all")
        let only_over = query.get("overLimit").unwrap_or("") == "1"
        let keyword = query.get("keyword").unwrap_or("")
        let (items, kpi) = self.store.list_claims_with_kpi(
          user,
          status_filter~,
          scope~,
          budget_id~,
          category~,
          only_over_limit=only_over,
          keyword~,
        )
        let data : Map[String, Json] = Map([])
        data["items"] = Json::array(
          items.map(fn(c) {
            c.to_json(expose_full_bank=expose_bank_for_claim(user, c))
          }),
        )
        data["kpi"] = kpi.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let input = parse_save_claim_input(body)
        let claim_id = "clm-" + @plugin_kit.random_hex(8)
        let log_id = "ap-" + @plugin_kit.random_hex(8)
        let created = self.store.create_claim(claim_id, log_id, user, input)
        if created.status == "pending" && created.current_approver_id > 0 {
          let link = build_open_claim_link(
            Some(created.id),
            "查看并审批",
            app_id=self.config.app_id,
          )
          let over_tip = if created.has_over_limit {
            " ⚠️ 含超标费用 ¥\{created.over_limit_amount}"
          } else {
            ""
          }
          let _ = self.notify_user(
            created.current_approver_id,
            "**[待审批报销单]** \{created.applicant_name} 提交了 `\{created.claim_no}`（\{created.title}），报销总额 **¥\{created.total_amount}**\{over_tip}。\n\{link}",
            operator_token=Some(user.token),
          )
          self.refresh_badges(
            extra_user_ids=[created.current_approver_id, user.userid],
          )
        }
        let data : Map[String, Json] = Map([])
        data["claim"] = created.to_json(expose_full_bank=true)
        @plugin_kit.send_json(conn, 201, Json::object(data))
        return
      }
    }

    if segs.length() == 3 && segs[1] == "claims" {
      let cid = segs[2]
      if req.meth == @http.Get {
        drain_body(body_reader)
        let claim = match self.store.get_claim(cid) {
          Some(c) => c
          None => raise @plugin_kit.NotFound("报销单不存在")
        }
        if !Store::can_user_access_claim(user, claim) {
          raise @plugin_kit.Forbidden("无权查看该报销单")
        }
        let data : Map[String, Json] = Map([])
        data["claim"] = claim.to_json(
          expose_full_bank=expose_bank_for_claim(user, claim),
        )
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let input = parse_save_claim_input(body)
        let log_id = "ap-" + @plugin_kit.random_hex(8)
        let updated = self.store.update_claim(cid, log_id, user, input)
        if updated.status == "pending" && updated.current_approver_id > 0 {
          let link = build_open_claim_link(
            Some(updated.id),
            "查看并审批",
            app_id=self.config.app_id,
          )
          let _ = self.notify_user(
            updated.current_approver_id,
            "**[待审批报销单]** \{updated.applicant_name} 提交了 `\{updated.claim_no}`（\{updated.title}），金额 **¥\{updated.total_amount}**。\n\{link}",
            operator_token=Some(user.token),
          )
          self.refresh_badges(
            extra_user_ids=[updated.current_approver_id, user.userid],
          )
        }
        let data : Map[String, Json] = Map([])
        data["claim"] = updated.to_json(expose_full_bank=true)
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        self.store.delete_claim(cid, user)
        self.refresh_badges(extra_user_ids=[user.userid])
        let data : Map[String, Json] = Map([])
        data["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
    }

    if segs.length() == 4 && segs[1] == "claims" && req.meth == @http.Post {
      let cid = segs[2]
      let action = segs[3]
      let body = read_optional_json_object(body_reader)
      let log_id = "ap-" + @plugin_kit.random_hex(8)

      if action == "submit" {
        let updated = self.store.submit_claim(cid, log_id, user)
        if updated.current_approver_id > 0 {
          let link = build_open_claim_link(
            Some(updated.id),
            "查看并审批",
            app_id=self.config.app_id,
          )
          let _ = self.notify_user(
            updated.current_approver_id,
            "**[待审批报销单]** \{updated.applicant_name} 提交了 `\{updated.claim_no}`（\{updated.title}），金额 **¥\{updated.total_amount}**。\n\{link}",
            operator_token=Some(user.token),
          )
        }
        self.refresh_badges(
          extra_user_ids=[updated.current_approver_id, user.userid],
        )
        let data : Map[String, Json] = Map([])
        data["claim"] = updated.to_json(expose_full_bank=true)
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }

      if action == "approve" {
        let comment = json_str(body, "comment", "")
        let updated = self.store.approve_claim(cid, log_id, user, comment)
        let link = build_open_claim_link(
          Some(updated.id),
          "查看报销详情",
          app_id=self.config.app_id,
        )
        if updated.status == "pending" && updated.current_approver_id > 0 {
          let _ = self.notify_user(
            updated.current_approver_id,
            "**[待审批报销单]** `\{updated.claim_no}`（\{updated.title}）已由 \{user.nickname} 审核通过，请您进行下一节点审批。\n\{link}",
            operator_token=Some(user.token),
          )
        } else if updated.status == "approved" {
          let _ = self.notify_user(
            updated.applicant_id,
            "**[报销单已批准]** 您的报销单 `\{updated.claim_no}`（\{updated.title}，净付 **¥\{updated.net_payout_amount}**）已全部审批通过，等待财务批次打款。\n\{link}",
            operator_token=Some(user.token),
          )
        }
        self.refresh_badges(
          extra_user_ids=[
            updated.applicant_id,
            updated.current_approver_id,
            user.userid,
          ],
        )
        let data : Map[String, Json] = Map([])
        data["claim"] = updated.to_json(
          expose_full_bank=expose_bank_for_claim(user, updated),
        )
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }

      if action == "reject" {
        let reason = json_str(body, "reason", "")
        let updated = self.store.reject_claim(cid, log_id, user, reason)
        let link = build_open_claim_link(
          Some(updated.id),
          "修改并重提",
          app_id=self.config.app_id,
        )
        let _ = self.notify_user(
          updated.applicant_id,
          "**[报销单已驳回]** 您的报销单 `\{updated.claim_no}`（\{updated.title}）被 \{user.nickname} 驳回，原因：\{reason}。\n\{link}",
          operator_token=Some(user.token),
        )
        self.refresh_badges(extra_user_ids=[updated.applicant_id, user.userid])
        let data : Map[String, Json] = Map([])
        data["claim"] = updated.to_json(
          expose_full_bank=expose_bank_for_claim(user, updated),
        )
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }

      if action == "transfer" {
        let target_uid = json_int(body, "targetUserid", 0)
        let target_name = json_str(body, "targetName", "用户#\{target_uid}")
        let target_avatar = json_str(body, "targetAvatar", "")
        let comment = json_str(body, "comment", "")
        let updated = self.store.transfer_claim(
          cid,
          log_id,
          user,
          { userid: target_uid, nickname: target_name, avatar: target_avatar },
          comment,
        )
        let link = build_open_claim_link(
          Some(updated.id),
          "查看并审批",
          app_id=self.config.app_id,
        )
        let _ = self.notify_user(
          target_uid,
          "**[审批转交]** \{user.nickname} 将报销单 `\{updated.claim_no}`（\{updated.title}，¥\{updated.total_amount}）转交给您审批。\n\{link}",
          operator_token=Some(user.token),
        )
        self.refresh_badges(extra_user_ids=[target_uid, user.userid])
        let data : Map[String, Json] = Map([])
        data["claim"] = updated.to_json(
          expose_full_bank=expose_bank_for_claim(user, updated),
        )
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
    }

    // /api/payout-batches
    if segs.length() == 2 && segs[1] == "payout-batches" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        if !user.can_payout() {
          raise @plugin_kit.Forbidden("仅财务打款员或管理员可查看打款批次")
        }
        let items = self.store.list_payout_batches()
        let data : Map[String, Json] = Map([])
        data["items"] = Json::array(items.map(fn(b) { b.to_json() }))
        @plugin_kit.send_json(conn, 200, Json::object(data))
        return
      }
      if req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let claim_ids : Array[String] = []
        match body.get("claimIds") {
          Some(Array(arr)) =>
            for v in arr {
              if v is String(s) {
                claim_ids.push(s)
              }
            }
          _ => ()
        }
        let batch_id = "bat-" + @plugin_kit.random_hex(8)
        let (batch, paid_claims) = self.store.create_payout_batch(
          batch_id,
          user,
          json_str(body, "title", ""),
          json_str(body, "bankReceiptNo", ""),
          json_str(body, "note", ""),
          claim_ids,
        )
        let extra_uids : Array[Int32] = [user.userid]
        for c in paid_claims {
          if !extra_uids.contains(c.applicant_id) {
            extra_uids.push(c.applicant_id)
          }
          let link = build_open_claim_link(
            Some(c.id),
            "查看打款凭证",
            app_id=self.config.app_id,
          )
          let net_label = if c.net_payout_amount >= 0.0 {
            "实付净额 **¥\{c.net_payout_amount}**"
          } else {
            "冲借款后员工应退回 **¥\{-c.net_payout_amount}**（已核销）"
          }
          let _ = self.notify_user(
            c.applicant_id,
            "**[报销已打款核销]** 您的报销单 `\{c.claim_no}`（\{c.title}）已纳入打款批次 `\{batch.batch_no}` 完成打款，\{net_label}，银行回单号：`\{batch.bank_receipt_no}`。\n\{link}",
            operator_token=Some(user.token),
          )
        }
        self.refresh_badges(extra_user_ids=extra_uids)
        let data : Map[String, Json] = Map([])
        data["batch"] = batch.to_json()
        data["paidClaims"] = Json::array(
          paid_claims.map(fn(c) { c.to_json(expose_full_bank=true) }),
        )
        @plugin_kit.send_json(conn, 201, Json::object(data))
        return
      }
    }

    // POST /api/uploads (strict invoice attachment whitelist: JPG/PNG/WebP/PDF only, rejects SVG/HTML/JS)
    if segs.length() == 2 && segs[1] == "uploads" && req.meth == @http.Post {
      let ct = req.headers.get("content-type").unwrap_or("")
      let raw = @plugin_kit.read_body_bytes(
        body_reader,
        @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw)
      let mut file_part : @plugin_kit.MultipartPart? = None
      let mut claim_id = ""
      for p in parts {
        if p.name == "file" || p.filename is Some(_) {
          file_part = Some(p)
        } else if p.name == "claimId" {
          claim_id = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
        }
      }
      let fp = match file_part {
        Some(p) => p
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "未找到上传文件字段")
      }
      let orig_name = fp.filename.unwrap_or("invoice.pdf")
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
      if !is_valid_upload_invoice(validated.ext) {
        raise @plugin_kit.BadRequest(
          "UNSAFE_FILE_TYPE",
          "发票附件仅支持 JPG、PNG、WebP 图片及 PDF 文档",
        )
      }
      let file_id = "upl-" + @plugin_kit.random_hex(10)
      let stored_name = "\{file_id}\{validated.ext}"
      let full_path = "\{self.config.uploads_dir}/\{stored_name}"
      @fs.write_file(full_path, fp.data) catch {
        e => raise @plugin_kit.Internal("保存上传文件失败: \{e}")
      }
      let rec : UploadedFileRecord = {
        id: file_id,
        claim_id,
        filename: validated.filename,
        stored_name,
        mime: validated.content_type,
        size: validated.size,
        is_image: is_image_upload(validated.ext, validated.content_type),
        uploaded_by: user.userid,
        created_at: @plugin_kit.now_ms(),
      }
      self.store.insert_upload(rec)
      let data : Map[String, Json] = Map([])
      data["file"] = rec.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(data))
      return
    }

    // POST /api/uploads/:id/link (60s one-time short link for preview/download)
    if segs.length() == 4 &&
      segs[1] == "uploads" &&
      segs[3] == "link" &&
      req.meth == @http.Post {
      let fid = segs[2]
      let body = read_optional_json_object(body_reader)
      let inline_mode = json_bool(body, "inline", true)
      let rec = match self.store.get_upload(fid) {
        Some(f) => f
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      if rec.claim_id != "" {
        if self.store.get_claim(rec.claim_id) is Some(c) {
          if !Store::can_user_access_claim(user, c) {
            raise @plugin_kit.Forbidden("无权访问该附件")
          }
        }
      } else if !user.can_view_all() && rec.uploaded_by != user.userid {
        raise @plugin_kit.Forbidden("无权访问该附件")
      }
      let full_path = "\{self.config.uploads_dir}/\{rec.stored_name}"
      let safe_inline = inline_mode && @plugin_kit.is_safe_inline_mime(rec.mime)
      let token = self.downloads.create_file(
        rec.filename,
        full_path,
        mime=rec.mime,
        inline=safe_inline,
      )
      let data : Map[String, Json] = Map([])
      data["token"] = Json::string(token)
      data["url"] = Json::string("/apps/expenses/api/downloads/\{token}")
      data["filename"] = Json::string(rec.filename)
      data["mime"] = Json::string(rec.mime)
      data["inline"] = Json::boolean(safe_inline)
      data["expiresInSec"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(data))
      return
    }

    // POST /api/exports (60s one-time download link for generated .xlsx)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=16 * 1024 * 1024)
      let filename = @plugin_kit.sanitize_filename(
        json_str(body, "filename", "expenses.xlsx"),
        fallback="expenses.xlsx",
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
      data["url"] = Json::string("/apps/expenses/api/downloads/\{token}")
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
    e => println("[expenses] server stopped: \{e}")
  }
}
