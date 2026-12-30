///|
/// Shared application state and HTTP router for the DooTask Contracts MoonBit Native server.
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
  max_bytes~ : Int = 2 * 1024 * 1024,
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
          Some(u) => return u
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
  if pathname == "/apps/contracts/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/contracts/api/") {
    return pathname[15:].to_owned()
  }
  pathname
}

///|
fn is_image_upload(ext : String, mime : String) -> Bool {
  match ext {
    ".jpg" | ".jpeg" | ".png" | ".webp" | ".gif" => true
    _ =>
      match mime {
        "image/jpeg" | "image/png" | "image/webp" | "image/gif" => true
        _ => false
      }
  }
}

///|
fn next_contract_no_preview() -> String {
  let year = today_iso_date()[:4].to_owned()
  "HT-\{year}-AUTO"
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
fn contract_direction_tag(dir : String, is_en : Bool) -> (String, String) {
  match dir {
    "receivable" => (if is_en { "Receivable" } else { "收款" }, "success")
    "payable" => (if is_en { "Payable" } else { "付款" }, "warning")
    "framework" => (if is_en { "Framework" } else { "框架协议" }, "info")
    _ => (dir, "muted")
  }
}

///|
fn contract_category_label(cat : String, is_en : Bool) -> String {
  if !is_en {
    return category_label_zh(cat)
  }
  match cat {
    "sales" => "Sales"
    "maintenance" => "Maintenance"
    "cloud_saas" => "Cloud & SaaS"
    "procurement" => "Procurement"
    "lease_admin" => "Lease & Admin"
    "nda" => "NDA"
    _ => cat
  }
}

///|
fn contract_status_tag(c : Contract, is_en : Bool) -> (String, String) {
  if c.metrics.has_overdue_plan {
    return (if is_en { "Overdue" } else { "逾期未结" }, "danger")
  }
  if c.metrics.is_expired {
    return (if is_en { "Expired" } else { "已过期" }, "danger")
  }
  if c.metrics.is_expiring_soon {
    return (if is_en { "Expiring Soon" } else { "即将到期" }, "warning")
  }
  match c.status {
    "active" => (if is_en { "Active" } else { "履约中" }, "info")
    "completed" => (if is_en { "Completed" } else { "已完成" }, "success")
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
    "terminated" => (if is_en { "Terminated" } else { "已终止" }, "muted")
    _ => (c.status, "muted")
  }
}

///|
fn truncate_snippet(raw : String, max_chars : Int) -> String {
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
/// Main HTTP request dispatcher for API routes and static SPA files.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_pathname)

  // Non-API routes -> static file server with SPA fallback
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/contracts",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/contracts",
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
  // segs[0] == "api"

  // ---- 1. Public unauthenticated endpoints ----

  // GET /api/health
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let data : Map[String, Json] = Map([])
    data["status"] = Json::string("ok")
    data["engine"] = Json::string("moonbit-native")
    data["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // GET / HEAD /api/downloads/:token (60s one-time download short link; 2nd GET -> 404)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    segs[2] != "sign" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // ---- 2. Internal endpoints (Bearer Token Required) ----
  try {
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
        let contracts = self.store.list_all_contracts_raw()
        let matched_plans : Array[PaymentPlanWithContract] = []

        for c in contracts {
          if !can_view_contract(user, c) {
            continue
          }
          let hay = (
            c.contract_no +
            " " +
            c.title +
            " " +
            c.counterparty_name +
            " " +
            c.counterparty_contact +
            " " +
            c.our_entity +
            " " +
            c.owner_name +
            " " +
            c.project_name +
            " " +
            c.notes +
            " " +
            category_label_zh(c.category)
          ).to_lower()
          if hay.contains(kw) {
            let tags : Array[Json] = []
            let (dir_lbl, dir_tone) = contract_direction_tag(c.direction, is_en)
            tags.push(make_search_tag(dir_lbl, dir_tone))
            let (st_lbl, st_tone) = contract_status_tag(c, is_en)
            tags.push(make_search_tag(st_lbl, st_tone))
            let cat_lbl = contract_category_label(c.category, is_en)
            if cat_lbl != "" && tags.length() < 3 {
              tags.push(make_search_tag(cat_lbl, "muted"))
            }

            let desc_parts : Array[String] = []
            if c.contract_no != "" {
              desc_parts.push(c.contract_no)
            }
            if c.counterparty_name != "" {
              desc_parts.push(c.counterparty_name)
            }
            if c.direction != "framework" && c.total_amount > 0.0 {
              desc_parts.push(format_money(c.total_amount, currency=c.currency))
            }
            if c.notes != "" {
              desc_parts.push(truncate_snippet(c.notes, 60))
            }
            let desc = desc_parts.join(" · ")

            let open_query : Map[String, Json] = Map([])
            open_query["contract_id"] = Json::string(c.id)
            let open_obj : Map[String, Json] = Map([])
            open_obj["key"] = Json::string("home")
            open_obj["query"] = Json::object(open_query)

            let entry : Map[String, Json] = Map([])
            entry["id"] = Json::string(c.id)
            entry["title"] = Json::string(c.title)
            entry["desc"] = Json::string(desc)
            entry["activity"] = Json::string(c.updated_at)
            entry["icon"] = Json::string("")
            entry["tags"] = Json::array(tags)
            entry["open"] = Json::object(open_obj)
            all_entries.push(Json::object(entry))
          }

          if c.status != "terminated" && c.plans is Some(plans) {
            for p in plans {
              let plan_hay = (
                p.stage_name +
                " " +
                p.invoice_no +
                " " +
                p.notes
              ).to_lower()
              if plan_hay.contains(kw) {
                matched_plans.push({
                  plan: p,
                  contract_no: c.contract_no,
                  contract_title: c.title,
                  direction: c.direction,
                  counterparty_name: c.counterparty_name,
                  currency: c.currency,
                  owner_id: c.owner_id,
                  owner_name: c.owner_name,
                })
              }
            }
          }
        }

        for pwc in matched_plans {
          let p = pwc.plan
          let tags : Array[Json] = []
          tags.push(
            make_search_tag(
              if is_en { "Payment Plan" } else { "收付款计划" },
              "info",
            ),
          )
          let (ps_lbl, ps_tone) = match p.effective_status {
            "overdue" => (if is_en { "Overdue" } else { "已逾期" }, "danger")
            "paid" => (if is_en { "Paid" } else { "已结清" }, "success")
            _ => (if is_en { "Pending" } else { "待结清" }, "warning")
          }
          tags.push(make_search_tag(ps_lbl, ps_tone))
          if p.invoice_no != "" && tags.length() < 3 {
            tags.push(make_search_tag(p.invoice_no, "muted"))
          }

          let desc_parts : Array[String] = [
            pwc.contract_no,
            pwc.counterparty_name,
            format_money(p.planned_amount, currency=pwc.currency),
            p.planned_date,
          ]
          let desc = desc_parts.filter(s => s != "").join(" · ")

          let open_query : Map[String, Json] = Map([])
          open_query["contract_id"] = Json::string(p.contract_id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(p.id)
          entry["title"] = Json::string("\{p.stage_name} · \{pwc.contract_title}")
          entry["desc"] = Json::string(desc)
          entry["activity"] = Json::string(p.updated_at)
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
      if user.is_admin {
        self.store.record_known_admin_user(user.userid) catch { _ => () }
      }
      self.refresh_all_user_badges(extra_user_ids=[user.userid])
      let bot = self.store.get_bot_config()
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["version"] = Json::string(self.config.version)
      res["alertSettings"] = self.store.get_alert_settings().to_json()
      res["botReady"] = Json::boolean(bot.token != "")
      res["botName"] = Json::string(bot.name)
      res["configuredAdminIds"] = Json::array(
        self.config.admin_user_ids.map(id => Json::number(id.to_double())),
      )
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports (Frontend SheetJS base64 .xlsx/.csv -> 60s one-time short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "contracts-export.xlsx")
      let b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => s
        _ =>
          match json_opt_str(body, "content_base64") {
            Some(s) if s != "" => s
            _ =>
              raise @plugin_kit.BadRequest(
                "MISSING_FIELD",
                "缺少导出文件内容 contentBase64",
              )
          }
      }
      let mime = match json_opt_str(body, "mime") {
        Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
        _ =>
          match json_opt_str(body, "mimeType") {
            Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
            _ =>
              if filename.to_lower().has_suffix(".csv") {
                "text/csv; charset=utf-8"
              } else {
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              }
          }
      }
      let token = self.downloads.create_base64(filename, b64, mime~)
      let safe_name = @plugin_kit.sanitize_filename(filename)
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/contracts/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/contracts
    if segs.length() == 2 && segs[1] == "contracts" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let direction = query.get("direction").unwrap_or("all")
          let status = query.get("status").unwrap_or("all")
          let category = query.get("category").unwrap_or("all")
          let keyword = query.get("keyword").unwrap_or("")
          let expiring_days : Int32 = match query.get("expiringDays") {
            Some(v) => @string.parse_int(v) catch { _ => 30 }
            None => 30
          }
          let include_plans = match query.get("includePlans") {
            Some(v) => v == "true" || v == "1"
            None => false
          }
          let (items, kpi) = self.store.filter_contracts_for_user(
            user,
            direction~,
            status~,
            category~,
            keyword~,
            expiring_days~,
          )
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(
            items.map(c => c.to_json(include_plans~)),
          )
          res["kpi"] = kpi.to_json()
          res["total"] = Json::number(items.length().to_double())
          res["suggestedContractNo"] = Json::string(next_contract_no_preview())
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(
            body_reader,
            2 * 1024 * 1024,
          )
          let owner_id = json_int(body, "ownerId", user.userid)
          let mut resolved_owner_name = json_str(body, "ownerName", "")
            .trim()
            .to_owned()
          let mut resolved_owner_avatar = json_str(body, "ownerAvatar", "")
          if resolved_owner_name == "" &&
            owner_id > 0 &&
            owner_id != user.userid {
            let resolved = self.resolve_users([owner_id], Some(user.token))
            if resolved.get(owner_id) is Some(u) {
              resolved_owner_name = u.nickname
              resolved_owner_avatar = u.avatar
            }
          }
          let cc_ids = match body.get("ccUserIds") {
            Some(arr) => parse_int_array_value(arr)
            None => []
          }
          let cc_users_body = match body.get("ccUsers") {
            Some(arr) => parse_user_lites_value(arr)
            None => []
          }
          let resolved_cc_users : Array[UserLite] = if !cc_ids.is_empty() &&
            cc_users_body.is_empty() {
            let resolved = self.resolve_users(cc_ids, Some(user.token))
            let out : Array[UserLite] = []
            for cid in cc_ids {
              match resolved.get(cid) {
                Some(u) => out.push(u)
                None =>
                  out.push({
                    userid: cid,
                    nickname: "用户#\{cid}",
                    email: "",
                    avatar: "",
                  })
              }
            }
            out
          } else {
            cc_users_body
          }

          let created = self.store.create_contract(
            body,
            user,
            resolved_owner_name~,
            resolved_owner_avatar~,
            resolved_cc_users~,
          )
          let extra : Array[Int32] = [created.owner_id]
          for cid in created.cc_user_ids {
            extra.push(cid)
          }
          self.refresh_all_user_badges(extra_user_ids=extra)
          let res : Map[String, Json] = Map([])
          res["contract"] = created.to_json(include_plans=true)
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/contracts/export (Compat for CSV & optional pre-rendered base64 xlsx)
    if segs.length() == 3 &&
      segs[1] == "contracts" &&
      segs[2] == "export" &&
      req.meth == @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=20 * 1024 * 1024)
      let date_str = today_iso_date()

      let maybe_b64 = match json_opt_str(body, "contentBase64") {
        Some(s) if s != "" => Some(s)
        _ => json_opt_str(body, "content_base64")
      }
      if maybe_b64 is Some(b64) && b64 != "" {
        let filename = json_str(body, "filename", "contracts-\{date_str}.xlsx")
        let mime = json_str(
          body,
          "mime",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        let token = self.downloads.create_base64(filename, b64, mime~)
        let res : Map[String, Json] = Map([])
        res["url"] = Json::string("/apps/contracts/api/downloads/\{token}")
        res["filename"] = Json::string(@plugin_kit.sanitize_filename(filename))
        res["count"] = Json::number(json_int(body, "count", 0).to_double())
        res["format"] = Json::string("xlsx")
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      let direction = json_str(
        body,
        "direction",
        query.get("direction").unwrap_or("all"),
      )
      let status = json_str(body, "status", query.get("status").unwrap_or("all"))
      let category = json_str(
        body,
        "category",
        query.get("category").unwrap_or("all"),
      )
      let keyword = json_str(body, "keyword", query.get("keyword").unwrap_or(""))
      let (items, _) = self.store.filter_contracts_for_user(
        user,
        direction~,
        status~,
        category~,
        keyword~,
      )
      let csv = build_contracts_csv(items)
      let filename = "contracts-\{date_str}.csv"
      let token = self.downloads.create_bytes(
        filename,
        @utf8.encode(csv),
        mime="text/csv; charset=utf-8",
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/contracts/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["count"] = Json::number(items.length().to_double())
      res["format"] = Json::string("csv")
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / PATCH / DELETE /api/contracts/:id
    if segs.length() == 3 && segs[1] == "contracts" && segs[2] != "export" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let contract = match self.store.get_contract_by_id(id) {
            Some(c) => c
            None => raise @plugin_kit.NotFound("合同不存在")
          }
          if !can_view_contract(user, contract) {
            raise @plugin_kit.Forbidden("无权查看该合同")
          }
          let res : Map[String, Json] = Map([])
          res["contract"] = contract.to_json(include_plans=true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          let existing = match self.store.get_contract_by_id(id) {
            Some(c) => c
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("合同不存在")
            }
          }
          if !can_edit_contract(user, existing) {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅合同管理员或负责人可修改合同")
          }
          let body = @plugin_kit.read_body_json_object(
            body_reader,
            2 * 1024 * 1024,
          )
          let updated = match self.store.update_contract(id, body) {
            Some(c) => c
            None => raise @plugin_kit.NotFound("合同不存在")
          }
          let extra : Array[Int32] = [existing.owner_id, updated.owner_id]
          for cid in updated.cc_user_ids {
            extra.push(cid)
          }
          self.refresh_all_user_badges(extra_user_ids=extra)
          let res : Map[String, Json] = Map([])
          res["contract"] = updated.to_json(include_plans=true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let existing = match self.store.get_contract_by_id(id) {
            Some(c) => c
            None => raise @plugin_kit.NotFound("合同不存在")
          }
          if !can_edit_contract(user, existing) {
            raise @plugin_kit.Forbidden("仅合同管理员或负责人可删除合同")
          }
          let _ = self.store.delete_contract(id)
          let extra : Array[Int32] = [existing.owner_id]
          for cid in existing.cc_user_ids {
            extra.push(cid)
          }
          self.refresh_all_user_badges(extra_user_ids=extra)
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/contracts/:id/renew
    if segs.length() == 4 &&
      segs[1] == "contracts" &&
      segs[3] == "renew" &&
      req.meth == @http.Post {
      let id = segs[2]
      let existing = match self.store.get_contract_by_id(id) {
        Some(c) => c
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("合同不存在")
        }
      }
      if !can_edit_contract(user, existing) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅合同管理员或负责人可发起续签")
      }
      let body = read_optional_json_object(body_reader, max_bytes=512 * 1024)
      let renewed = match self.store.renew_contract(id, user, body) {
        Some(c) => c
        None => raise @plugin_kit.NotFound("合同不存在")
      }
      let extra : Array[Int32] = [renewed.owner_id]
      for cid in renewed.cc_user_ids {
        extra.push(cid)
      }
      self.refresh_all_user_badges(extra_user_ids=extra)
      let res : Map[String, Json] = Map([])
      res["contract"] = renewed.to_json(include_plans=true)
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/contracts/:id/plans
    if segs.length() == 4 &&
      segs[1] == "contracts" &&
      segs[3] == "plans" &&
      req.meth == @http.Post {
      let contract_id = segs[2]
      let contract = match self.store.get_contract_by_id(contract_id) {
        Some(c) => c
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("合同不存在")
        }
      }
      if !can_edit_contract(user, contract) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权为该合同添加收付款计划")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
      let plan = match self.store.create_payment_plan(contract_id, body) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("合同不存在")
      }
      let extra : Array[Int32] = [contract.owner_id]
      for cid in contract.cc_user_ids {
        extra.push(cid)
      }
      self.refresh_all_user_badges(extra_user_ids=extra)
      let updated_contract = self.store.get_contract_by_id(contract_id)
      let res : Map[String, Json] = Map([])
      res["plan"] = plan.to_json()
      if updated_contract is Some(uc) {
        res["contract"] = uc.to_json(include_plans=true)
      }
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET /api/plans
    if segs.length() == 2 && segs[1] == "plans" && req.meth == @http.Get {
      drain_body(body_reader)
      let direction = query.get("direction").unwrap_or("all")
      let status = query.get("status").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let items = self.store.list_payment_plans_for_user(
        user,
        direction~,
        status~,
        keyword~,
      )
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(p => p.to_json()))
      res["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PATCH / DELETE /api/plans/:planId
    if segs.length() == 3 && segs[1] == "plans" {
      let plan_id = segs[2]
      match req.meth {
        @http.Patch => {
          let existing = match self.store.get_payment_plan_by_id(plan_id) {
            Some(p) => p
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("收付款节点不存在")
            }
          }
          let contract = match
            self.store.get_contract_by_id(existing.contract_id) {
            Some(c) => c
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("关联合同不存在")
            }
          }
          if !can_edit_contract(user, contract) {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden(
              "仅合同管理员或负责人可登记或修改收付款节点",
            )
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let plan = match self.store.update_payment_plan(plan_id, body) {
            Some(p) => p
            None => raise @plugin_kit.NotFound("收付款节点不存在")
          }
          let extra : Array[Int32] = [contract.owner_id]
          for cid in contract.cc_user_ids {
            extra.push(cid)
          }
          self.refresh_all_user_badges(extra_user_ids=extra)
          let updated_contract = self.store.get_contract_by_id(contract.id)
          let res : Map[String, Json] = Map([])
          res["plan"] = plan.to_json()
          if updated_contract is Some(uc) {
            res["contract"] = uc.to_json(include_plans=true)
          }
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let existing = match self.store.get_payment_plan_by_id(plan_id) {
            Some(p) => p
            None => raise @plugin_kit.NotFound("收付款节点不存在")
          }
          let contract = match
            self.store.get_contract_by_id(existing.contract_id) {
            Some(c) => c
            None => raise @plugin_kit.NotFound("关联合同不存在")
          }
          if !can_edit_contract(user, contract) {
            raise @plugin_kit.Forbidden("仅合同管理员或负责人可删除收付款节点")
          }
          let _ = self.store.delete_payment_plan(plan_id)
          let extra : Array[Int32] = [contract.owner_id]
          for cid in contract.cc_user_ids {
            extra.push(cid)
          }
          self.refresh_all_user_badges(extra_user_ids=extra)
          let updated_contract = self.store.get_contract_by_id(contract.id)
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          if updated_contract is Some(uc) {
            res["contract"] = uc.to_json(include_plans=true)
          }
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET /api/dootask/projects
    if segs.length() == 3 &&
      segs[1] == "dootask" &&
      segs[2] == "projects" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.list_dootask_projects(Some(user.token))
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/uploads (Multipart secure upload with @plugin_kit.validate_upload)
    if segs.length() == 2 && segs[1] == "uploads" && req.meth == @http.Post {
      let ct = req.headers
        .get(@http.CaseInsensitiveString("Content-Type"))
        .unwrap_or("")
      let body_bytes = @plugin_kit.read_body_bytes(
        body_reader,
        25 * 1024 * 1024,
      )
      let parts = @plugin_kit.parse_multipart(ct, body_bytes)

      let mut file_part : @plugin_kit.MultipartPart? = None
      let mut contract_id : String? = None
      for part in parts {
        if part.name == "file" {
          file_part = Some(part)
        } else if part.name == "contractId" {
          let raw_cid = (@utf8.decode(part.data) catch { _ => "" })
            .trim()
            .to_owned()
          if raw_cid != "" {
            contract_id = Some(raw_cid)
          }
        }
      }

      let fp = match file_part {
        Some(p) => p
        None =>
          raise @plugin_kit.BadRequest(
            "MISSING_FILE",
            "未找到上传文件字段 file",
          )
      }
      if fp.data.length() == 0 {
        raise @plugin_kit.BadRequest("EMPTY_FILE", "文件内容为空")
      }
      if contract_id is Some(cid) {
        let c = match self.store.get_contract_by_id(cid) {
          Some(v) => v
          None => raise @plugin_kit.NotFound("关联合同不存在")
        }
        if !can_edit_contract(user, c) {
          raise @plugin_kit.Forbidden("无权向该合同上传附件")
        }
      }

      let orig_name = fp.filename.unwrap_or("unnamed")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          fp.content_type,
          fp.data,
          max_bytes=20 * 1024 * 1024,
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }

      let is_img = is_image_upload(validated.ext, validated.content_type)
      let kind = if is_img { "image" } else { "file" }
      let id = self.store.generate_upload_id()
      let safe_ext = if validated.ext != "" {
        validated.ext
      } else if is_img {
        ".png"
      } else {
        ".bin"
      }
      let stored_name = "\{id}\{safe_ext}"

      @fs.mkdir(
        self.config.uploads_dir,
        permission=0o755,
        recursive=true,
        allow_exist=true,
      ) catch {
        e =>
          raise @plugin_kit.Internal(
            "Failed to create uploads dir: \{@debug.to_string(e)}",
          )
      }
      let dest_path = "\{self.config.uploads_dir}/\{stored_name}"
      @fs.write_file(dest_path, fp.data) catch {
        e =>
          raise @plugin_kit.Internal(
            "Failed to save uploaded file: \{@debug.to_string(e)}",
          )
      }

      let now_iso = @plugin_kit.now_iso()
      self.store.insert_uploaded_file(
        id,
        contract_id,
        kind,
        validated.filename,
        stored_name,
        validated.content_type,
        validated.size,
        now_iso,
      )

      let file_ref : UploadedFileRef = {
        id,
        name: validated.filename,
        size: validated.size,
        mime_type: validated.content_type,
        url: "/apps/contracts/api/uploads/\{id}",
        kind,
      }
      let res : Map[String, Json] = Map([])
      res["file"] = file_ref.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET /api/uploads/:id (Authenticated direct access to uploaded file)
    if segs.length() == 3 &&
      segs[1] == "uploads" &&
      (req.meth == @http.Get || req.meth == @http.Head) {
      drain_body(body_reader)
      let id = segs[2]
      let record = match self.store.get_uploaded_file_record(id) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      if record.contract_id is Some(cid) {
        if self.store.get_contract_by_id(cid) is Some(c) {
          if !can_view_contract(user, c) {
            raise @plugin_kit.Forbidden("无权访问该合同附件")
          }
        }
      }
      let safe_stored = @plugin_kit.sanitize_filename(record.stored_name)
      let full_path = "\{self.config.uploads_dir}/\{safe_stored}"
      let file_data = @fs.read_file(full_path) catch {
        _ => raise @plugin_kit.NotFound("附件文件已丢失")
      }
      let headers : Map[@http.CaseInsensitiveString, String] = Map([])
      headers[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
      headers[@http.CaseInsensitiveString("Cache-Control")] = "private, max-age=300"
      if @plugin_kit.is_safe_inline_mime(record.mime_type) {
        headers[@http.CaseInsensitiveString("Content-Disposition")] =
          @plugin_kit.content_disposition_header("inline", record.original_name)
        headers[@http.CaseInsensitiveString("Content-Security-Policy")] =
          "default-src 'none'; sandbox"
      } else {
        headers[@http.CaseInsensitiveString("Content-Disposition")] =
          @plugin_kit.content_disposition_header(
            "attachment",
            record.original_name,
          )
      }
      @plugin_kit.send_bytes(
        conn,
        200,
        file_data.binary(),
        content_type=if record.mime_type == "" {
          "application/octet-stream"
        } else {
          record.mime_type
        },
        extra_headers=headers,
        is_head=req.meth == @http.Head,
      )
      return
    }

    // POST /api/downloads/sign (Generate 60s one-time download short link for an uploaded file)
    if segs.length() == 3 &&
      segs[1] == "downloads" &&
      segs[2] == "sign" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let file_id = json_str(body, "fileId", "").trim().to_owned()
      if file_id == "" {
        raise @plugin_kit.BadRequest("MISSING_FIELD", "缺少 fileId")
      }
      let record = match self.store.get_uploaded_file_record(file_id) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      if record.contract_id is Some(cid) {
        if self.store.get_contract_by_id(cid) is Some(c) {
          if !can_view_contract(user, c) {
            raise @plugin_kit.Forbidden("无权下载该合同附件")
          }
        }
      }
      let safe_stored = @plugin_kit.sanitize_filename(record.stored_name)
      let full_path = "\{self.config.uploads_dir}/\{safe_stored}"
      let token = self.downloads.create_file(
        record.original_name,
        full_path,
        mime=record.mime_type,
        inline=false,
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/contracts/api/downloads/\{token}")
      res["filename"] = Json::string(record.original_name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / PATCH /api/settings
    if segs.length() == 2 && segs[1] == "settings" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let bot = self.store.get_bot_config()
          let res : Map[String, Json] = Map([])
          res["alertSettings"] = self.store.get_alert_settings().to_json()
          res["botReady"] = Json::boolean(bot.token != "")
          res["botName"] = Json::string(bot.name)
          res["configuredAdminIds"] = Json::array(
            self.config.admin_user_ids.map(id => Json::number(id.to_double())),
          )
          res["nextContractNo"] = Json::string(next_contract_no_preview())
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅合同管理员可执行此操作")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let updated = self.store.update_alert_settings(body)
          let res : Map[String, Json] = Map([])
          res["alertSettings"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/settings/test-alert
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "test-alert" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let sent = self.send_test_alert(user.userid, Some(user.token))
      self.refresh_all_user_badges(extra_user_ids=[user.userid])
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(sent)
      res["message"] = Json::string(
        if sent {
          "测试预警已通过机器人发送到您的私聊"
        } else {
          "未能发送机器人消息（请确认在工作台内打开并已授权机器人权限）"
        },
      )
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/settings/scan-now (Admin only)
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "scan-now" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅合同管理员可执行此操作")
      }
      let result = self.run_alert_scan(operator_token=Some(user.token))
      let res : Map[String, Json] = Map([])
      res["result"] = result.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API endpoint not found: \{api_path}")
  } catch {
    err => send_err(conn, @plugin_kit.to_api_fail(err))
  }
}

///|
/// Run the HTTP server forever on `srv`.
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
