///|
/// Shared application state and HTTP router for the DooTask Seals & Stamping Ledger MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut group_notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut projects_hook : ((String?) -> Array[DooTaskProjectLite])?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    default_alert_dialog_id=config.default_alert_dialog_id,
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
    auth_hook: None,
    notify_hook: None,
    group_notify_hook: None,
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
pub fn AppState::set_group_notify_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.group_notify_hook = hook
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
fn normalize_api_pathname(pathname : String) -> String {
  if pathname.has_prefix("/apps/seals/api/") {
    pathname[11:].to_owned()
  } else if pathname == "/apps/seals/api" {
    "/api"
  } else {
    pathname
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
  if cleaned.length() <= max_chars {
    cleaned
  } else {
    cleaned[:max_chars].to_owned() + "…"
  }
}

///|
fn seal_status_tag(s : SealRecord, is_en : Bool) -> (String, String) {
  if s.is_overdue {
    return (if is_en { "Overdue" } else { "超期未还" }, "danger")
  }
  match s.status {
    "checked_out" => (if is_en { "Checked Out" } else { "外带中" }, "warning")
    "disabled" => (if is_en { "Disabled" } else { "已停用" }, "danger")
    _ => (if is_en { "In Stock" } else { "在库可用" }, "success")
  }
}

///|
fn request_mode_tag(mode : String, is_en : Bool) -> (String, String) {
  if mode == "outing" {
    (if is_en { "Outing" } else { "印章外带" }, "warning")
  } else {
    (if is_en { "On-site" } else { "现场用印" }, "info")
  }
}

///|
fn request_status_tag(r : SealRequestRecord, is_en : Bool) -> (String, String) {
  if r.is_overdue {
    return (if is_en { "Overdue" } else { "超期未还" }, "danger")
  }
  match r.status {
    "pending" => (if is_en { "Pending" } else { "待审批" }, "warning")
    "approved" => (if is_en { "To Stamp" } else { "待用印" }, "info")
    "stamped" => (if is_en { "Stamped" } else { "已用印" }, "info")
    "checked_out" => (if is_en { "Checked Out" } else { "外带中" }, "warning")
    "archived" => (if is_en { "Archived" } else { "已归档" }, "success")
    "rejected" => (if is_en { "Rejected" } else { "已驳回" }, "danger")
    _ => (r.status, "muted")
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
  let auth_user : AuthUser = {
    userid: u.userid,
    nickname: if nick != "" { nick } else { "用户#\{u.userid}" },
    email: u.email,
    avatar,
    is_admin: u.is_admin,
    token: u.token,
  }
  if auth_user.is_admin {
    self.store.record_known_admin(auth_user.userid) catch { _ => () }
  }
  auth_user
}

///|
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_pathname)
  let is_head = req.meth == @http.Head

  // Static SPA hosting for non-API paths (zero-CPU .br/.gz negotiation + Vary: Accept-Encoding)
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    if req.meth != @http.Get && req.meth != @http.Head {
      send_err_code(conn, 405, "METHOD_NOT_ALLOWED", "Method not allowed")
      return
    }
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/seals",
      raw_pathname,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)

  // Public 1: GET /api/health
  if segs.length() == 2 && segs[1] == "health" && (req.meth == @http.Get || is_head) {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("seals")
    obj["version"] = Json::string(self.config.version)
    obj["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // Public 2: GET/HEAD /api/downloads/:token (60s one-time download/preview link)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || is_head) {
    drain_body(body_reader)
    let token = segs[2]
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // All remaining /api/* endpoints strictly require Bearer authentication (HTTP 401)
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

      if raw_term == "" {
        let empty_res : Map[String, Json] = Map([])
        empty_res["entries"] = Json::array([])
        empty_res["isPaginated"] = Json::boolean(false)
        empty_res["cursor"] = Json::null()
        @plugin_kit.send_json(conn, 200, Json::object(empty_res))
        return
      }

      let kw = raw_term.to_lower()
      let all_entries : Array[Json] = []

      // 1. Visible stamping requests & records (strictly filtered by user_can_view_request)
      let visible_requests = self.store.list_visible_requests(user)
      for r in visible_requests {
        let seal_hay_parts : Array[String] = []
        let seal_names : Array[String] = []
        for s in r.seals {
          seal_hay_parts.push(s.name)
          seal_hay_parts.push(s.seal_code)
          seal_hay_parts.push(s.keeper_name)
          if s.name != "" {
            seal_names.push(s.name)
          }
        }
        let hay = [
          r.request_no,
          r.usage_no,
          r.doc_title,
          r.doc_type,
          doc_type_label(r.doc_type, false),
          doc_type_label(r.doc_type, true),
          r.reason,
          r.counterparty,
          r.applicant_name,
          r.department,
          r.project_name,
          r.outing_location,
          r.companion_name,
          r.stamped_by_name,
          seal_hay_parts.join(" "),
        ]
          .join(" ")
          .to_lower()
        if !hay.contains(kw) {
          continue
        }

        let tags : Array[Json] = []
        let (mode_lbl, mode_tone) = request_mode_tag(r.mode, is_en)
        tags.push(make_search_tag(mode_lbl, mode_tone))
        let (st_lbl, st_tone) = request_status_tag(r, is_en)
        tags.push(make_search_tag(st_lbl, st_tone))
        let dt_lbl = doc_type_label(r.doc_type, is_en)
        if dt_lbl != "" && tags.length() < 3 {
          tags.push(make_search_tag(dt_lbl, "muted"))
        }

        let desc_parts : Array[String] = []
        if r.usage_no != "" {
          desc_parts.push(r.usage_no)
        } else if r.request_no != "" {
          desc_parts.push(r.request_no)
        }
        if seal_names.length() > 0 {
          desc_parts.push(seal_names.join(if is_en { ", " } else { "、" }))
        }
        if r.counterparty != "" {
          desc_parts.push(r.counterparty)
        }
        if r.applicant_name != "" {
          desc_parts.push(r.applicant_name)
        }
        if r.reason != "" {
          desc_parts.push(truncate_snippet(r.reason, 60))
        }
        let desc = desc_parts.join(" · ")

        let target_tab = if r.mode == "outing" && r.status == "checked_out" {
          "outings"
        } else {
          "requests"
        }
        let open_query : Map[String, Json] = Map([])
        open_query["requestId"] = Json::string(r.id)
        open_query["tab"] = Json::string(target_tab)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string("request:\{r.id}")
        entry["title"] = Json::string(r.doc_title)
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(r.updated_at)
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        all_entries.push(Json::object(entry))
      }

      // 2. Enterprise seal archive (visible to all authenticated workspace members, matching GET /api/seals)
      let seals = self.store.list_seals()
      for s in seals {
        let medium_zh = if s.medium == "electronic" {
          "电子签章"
        } else {
          "实体印章"
        }
        let medium_en = if s.medium == "electronic" {
          "electronic"
        } else {
          "physical"
        }
        let hay = [
          s.name,
          s.seal_code,
          s.seal_type,
          seal_type_label(s.seal_type, false),
          seal_type_label(s.seal_type, true),
          s.medium,
          medium_zh,
          medium_en,
          s.entity_name,
          s.keeper_name,
          s.location,
          s.current_borrower_name,
          s.remark,
          s.disabled_reason,
        ]
          .join(" ")
          .to_lower()
        if !hay.contains(kw) {
          continue
        }

        let tags : Array[Json] = []
        tags.push(
          make_search_tag(if is_en { "Seal" } else { "印章" }, "info"),
        )
        let (st_lbl, st_tone) = seal_status_tag(s, is_en)
        tags.push(make_search_tag(st_lbl, st_tone))
        let stype_lbl = seal_type_label(s.seal_type, is_en)
        if stype_lbl != "" && tags.length() < 3 {
          tags.push(make_search_tag(stype_lbl, "muted"))
        }

        let desc_parts : Array[String] = []
        if s.seal_code != "" {
          desc_parts.push(s.seal_code)
        }
        if s.entity_name != "" {
          desc_parts.push(s.entity_name)
        }
        if s.keeper_name != "" {
          desc_parts.push(
            (if is_en { "Keeper: " } else { "保管人：" }) + s.keeper_name,
          )
        }
        if s.location != "" {
          desc_parts.push(s.location)
        }
        if s.remark != "" {
          desc_parts.push(truncate_snippet(s.remark, 60))
        }
        let desc = desc_parts.join(" · ")

        let open_query : Map[String, Json] = Map([])
        open_query["tab"] = Json::string("seals")
        open_query["sealId"] = Json::string(s.id)
        let open_obj : Map[String, Json] = Map([])
        open_obj["key"] = Json::string("home")
        open_obj["query"] = Json::object(open_query)

        let entry : Map[String, Json] = Map([])
        entry["id"] = Json::string("seal:\{s.id}")
        entry["title"] = Json::string(s.name)
        entry["desc"] = Json::string(desc)
        entry["activity"] = Json::string(s.updated_at)
        entry["icon"] = Json::string("")
        entry["tags"] = Json::array(tags)
        entry["open"] = Json::object(open_obj)
        all_entries.push(Json::object(entry))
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
      let is_keeper = user.is_admin || self.store.is_keeper_of_any_seal(user.userid)
      let (_, kpi) = self.store.list_requests(user)
      let settings = self.store.get_alert_settings(
        fallback_dialog_id=self.config.default_alert_dialog_id,
      )
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["isAdmin"] = Json::boolean(user.is_admin)
      res["isKeeper"] = Json::boolean(is_keeper)
      res["kpi"] = kpi.to_json()
      res["settings"] = settings.to_json()
      res["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/projects
    if segs.length() == 2 && segs[1] == "projects" && req.meth == @http.Get {
      drain_body(body_reader)
      let items = self.list_dootask_projects(Some(user.token))
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(p => p.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // --- SEALS ARCHIVE ---
    // GET/POST /api/seals
    if segs.length() == 2 && segs[1] == "seals" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let items = self.store.list_seals()
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(s => s.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅印章管理员可新增印章档案")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
          let id = "seal-" + @plugin_kit.random_hex(8)
          let aud_id = "aud-" + @plugin_kit.random_hex(8)
          let created = self.store.create_seal(id, aud_id, body, user)
          let res : Map[String, Json] = Map([])
          res["seal"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PUT /api/seals/:id
    if segs.length() == 3 && segs[1] == "seals" && req.meth == @http.Put {
      if !user.is_admin {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅印章管理员可编辑印章档案")
      }
      let id = segs[2]
      let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let updated = self.store.update_seal(id, aud_id, body, user)
      let res : Map[String, Json] = Map([])
      res["seal"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/seals/:id/status  (disable/report lost or re-enable)
    if segs.length() == 4 &&
      segs[1] == "seals" &&
      segs[3] == "status" &&
      req.meth == @http.Post {
      let id = segs[2]
      let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
      let target_status = json_str(body, "status", "")
      let reason = json_str(body, "reason", "")
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let updated = self.store.set_seal_status(
        id,
        aud_id,
        target_status,
        reason,
        user,
      )
      let res : Map[String, Json] = Map([])
      res["seal"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // --- STAMPING REQUESTS ---
    // GET/POST /api/requests
    if segs.length() == 2 && segs[1] == "requests" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let scope = query.get("scope").unwrap_or("all")
          let status = query.get("status").unwrap_or("all")
          let mode = query.get("mode").unwrap_or("all")
          let doc_type = query.get("docType").unwrap_or("all")
          let keyword = query.get("keyword").unwrap_or("")
          let (items, kpi) = self.store.list_requests(
            user,
            scope~,
            status~,
            mode~,
            doc_type~,
            keyword~,
          )
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(r => r.to_json()))
          res["kpi"] = kpi.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 512 * 1024)
          let id = "req-" + @plugin_kit.random_hex(8)
          let aud_id = "aud-" + @plugin_kit.random_hex(8)
          let created = self.store.create_request(id, aud_id, body, user)
          // Notify first approver
          if created.current_approver_id > 0 &&
            created.current_approver_id != user.userid {
            let seal_names = created.seals.map(s => s.name).join("、")
            let mode_str = if created.mode == "outing" {
              "印章外带借出"
            } else {
              "现场用印"
            }
            let md = [
              "**【待您审批】\{mode_str}申请 \{created.request_no}**",
              "- **申请人**：\{created.applicant_name}",
              "- **用印文件**：\{created.doc_title}",
              "- **申请印章**：\{seal_names}",
              "",
              build_open_seal_link(
                Some(created.id),
                Some("requests"),
                "立即前往审批",
                app_id=self.config.app_id,
              ),
            ].join("\n")
            let _ = self.notify_user(
              created.current_approver_id,
              md,
              operator_token=Some(user.token),
            )
          }
          self.refresh_badges(
            extra_user_ids=[user.userid, created.current_approver_id],
          )
          let res : Map[String, Json] = Map([])
          res["request"] = created.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET /api/requests/:id
    if segs.length() == 3 && segs[1] == "requests" && req.meth == @http.Get {
      drain_body(body_reader)
      let id = segs[2]
      let record = match self.store.get_request_by_id(id) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("用印申请单不存在")
      }
      if !self.store.user_can_view_request(record, user) {
        raise @plugin_kit.Forbidden("您无权查看该用印申请单")
      }
      let audit_logs = self.store.list_audit_logs(request_id=id, limit=100)
      let res : Map[String, Json] = Map([])
      res["request"] = record.to_json()
      res["auditLogs"] = Json::array(audit_logs.map(a => a.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/requests/:id/approve
    if segs.length() == 4 &&
      segs[1] == "requests" &&
      segs[3] == "approve" &&
      req.meth == @http.Post {
      let id = segs[2]
      let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
      let comment = json_str(body, "comment", "")
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let updated = self.store.approve_request(id, aud_id, comment, user)
      if updated.status == "pending" && updated.current_approver_id > 0 {
        let md = [
          "**【待您审批】用印申请 \{updated.request_no}**",
          "- **用印文件**：\{updated.doc_title}",
          "- **申请人**：\{updated.applicant_name}",
          "",
          build_open_seal_link(
            Some(updated.id),
            Some("requests"),
            "立即前往审批",
            app_id=self.config.app_id,
          ),
        ].join("\n")
        let _ = self.notify_user(
          updated.current_approver_id,
          md,
          operator_token=Some(user.token),
        )
      } else if updated.status == "approved" {
        let md = [
          "**【审批通过 · 待确认盖章】\{updated.request_no}**",
          "- **用印文件**：\{updated.doc_title}",
          "- **申请人**：\{updated.applicant_name}",
          "",
          build_open_seal_link(
            Some(updated.id),
            Some("requests"),
            "前往确认盖章/借出",
            app_id=self.config.app_id,
          ),
        ].join("\n")
        let _ = self.notify_user(
          updated.applicant_id,
          md,
          operator_token=Some(user.token),
        )
        for s in updated.seals {
          if s.keeper_id > 0 && s.keeper_id != user.userid {
            let _ = self.notify_user(
              s.keeper_id,
              md,
              operator_token=Some(user.token),
            )
          }
        }
      }
      self.refresh_badges(
        extra_user_ids=[
          user.userid,
          updated.applicant_id,
          updated.current_approver_id,
        ],
      )
      let res : Map[String, Json] = Map([])
      res["request"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/requests/:id/reject
    if segs.length() == 4 &&
      segs[1] == "requests" &&
      segs[3] == "reject" &&
      req.meth == @http.Post {
      let id = segs[2]
      let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
      let reason = json_str(body, "reason", "")
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let updated = self.store.reject_request(id, aud_id, reason, user)
      let md = [
        "**【用印申请已驳回】\{updated.request_no}**",
        "- **用印文件**：\{updated.doc_title}",
        "- **驳回原因**：\{updated.reject_reason}",
        "",
        build_open_seal_link(
          Some(updated.id),
          Some("requests"),
          "查看详情",
          app_id=self.config.app_id,
        ),
      ].join("\n")
      let _ = self.notify_user(
        updated.applicant_id,
        md,
        operator_token=Some(user.token),
      )
      self.refresh_badges(extra_user_ids=[user.userid, updated.applicant_id])
      let res : Map[String, Json] = Map([])
      res["request"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/requests/:id/execute (confirm stamping or outing checkout -> issues SEAL-YYYY-NNNN)
    if segs.length() == 4 &&
      segs[1] == "requests" &&
      segs[3] == "execute" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let id = segs[2]
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let updated = self.store.execute_request(id, aud_id, user)
      let label = if updated.mode == "outing" {
        "印章已确认外带借出"
      } else {
        "已确认完成现场盖章"
      }
      let md = [
        "**【\{label}】\{updated.usage_no}**",
        "- **用印文件**：\{updated.doc_title}",
        "- **防伪编号**：`\{updated.usage_no}`",
        if updated.require_proof {
          "- **合规提示**：请及时上传盖章后扫描件以完成留底归档"
        } else {
          "- **操作保管人**：\{updated.stamped_by_name}"
        },
        "",
        build_open_seal_link(
          Some(updated.id),
          Some("requests"),
          "查看用印留证单",
          app_id=self.config.app_id,
        ),
      ].join("\n")
      let _ = self.notify_user(
        updated.applicant_id,
        md,
        operator_token=Some(user.token),
      )
      self.refresh_badges(extra_user_ids=[user.userid, updated.applicant_id])
      let res : Map[String, Json] = Map([])
      res["request"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/requests/:id/proof (attach stamped proof scan files)
    if segs.length() == 4 &&
      segs[1] == "requests" &&
      segs[3] == "proof" &&
      req.meth == @http.Post {
      let id = segs[2]
      let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
      let file_ids = json_str_array(body, "proofFileIds")
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let updated = self.store.attach_proof_files(id, aud_id, file_ids, user)
      let res : Map[String, Json] = Map([])
      res["request"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/requests/:id/return (custodian inspects & returns outing seals)
    if segs.length() == 4 &&
      segs[1] == "requests" &&
      segs[3] == "return" &&
      req.meth == @http.Post {
      let id = segs[2]
      let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
      let condition = json_str(body, "returnCondition", "intact")
      let note = json_str(body, "returnNote", "")
      let proof_ids = json_str_array(body, "proofFileIds")
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let aud_id_2 = "aud-" + @plugin_kit.random_hex(8)
      let updated = self.store.return_outing_request(
        id,
        aud_id,
        aud_id_2,
        condition,
        note,
        proof_ids,
        user,
      )
      self.refresh_badges(extra_user_ids=[user.userid, updated.applicant_id])
      let res : Map[String, Json] = Map([])
      res["request"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/requests/:id/archive (mandatory stamped-proof gate -> 409 PROOF_REQUIRED)
    if segs.length() == 4 &&
      segs[1] == "requests" &&
      segs[3] == "archive" &&
      req.meth == @http.Post {
      let id = segs[2]
      let body = read_optional_json_object(body_reader, max_bytes=64 * 1024)
      let proof_ids = json_str_array(body, "proofFileIds")
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let updated = self.store.archive_request(id, aud_id, proof_ids, user)
      self.refresh_badges(extra_user_ids=[user.userid, updated.applicant_id])
      let res : Map[String, Json] = Map([])
      res["request"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // --- OUTING TRACKER ---
    // GET /api/outings
    if segs.length() == 2 && segs[1] == "outings" && req.meth == @http.Get {
      drain_body(body_reader)
      let (active, history) = self.store.list_outings()
      let mut overdue_cnt : Int32 = 0
      for r in active {
        if r.is_overdue {
          overdue_cnt += 1
        }
      }
      let res : Map[String, Json] = Map([])
      res["active"] = Json::array(active.map(r => r.to_json()))
      res["history"] = Json::array(history.map(r => r.to_json()))
      res["overdueCount"] = Json::number(overdue_cnt.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // --- AUDIT LOGS ---
    // GET /api/audit-logs
    if segs.length() == 2 && segs[1] == "audit-logs" && req.meth == @http.Get {
      drain_body(body_reader)
      let request_id = query.get("requestId").unwrap_or("")
      let action = query.get("action").unwrap_or("all")
      let keyword = query.get("keyword").unwrap_or("")
      let items = self.store.list_audit_logs(
        request_id~,
        action~,
        keyword~,
        limit=200,
      )
      let res : Map[String, Json] = Map([])
      res["items"] = Json::array(items.map(a => a.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // --- SECURE UPLOADS (JPG/PNG/WebP/PDF only, rejects SVG/HTML/XSS) ---
    // POST /api/uploads
    if segs.length() == 2 && segs[1] == "uploads" && req.meth == @http.Post {
      let ct = req.headers.get("content-type").unwrap_or("")
      let body_bytes = @plugin_kit.read_body_bytes(
        body_reader,
        @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
      )
      let parts = @plugin_kit.parse_multipart(ct, body_bytes)
      let mut file_part : @plugin_kit.MultipartPart? = None
      let mut req_id = ""
      let mut kind = "draft"
      for p in parts {
        if p.filename is Some(_) {
          if file_part is None {
            file_part = Some(p)
          }
        } else {
          let txt = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
          if p.name == "requestId" {
            req_id = txt
          } else if p.name == "kind" && (txt == "draft" || txt == "proof") {
            kind = txt
          }
        }
      }
      let fp = match file_part {
        Some(p) => p
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "请选择要上传的文件")
      }
      let orig_name = fp.filename.unwrap_or("attachment")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          fp.content_type,
          fp.data,
          allowed_exts=allowed_upload_exts(),
        ) {
        Ok(v) => v
        Err(fail) => raise fail
      }
      let file_id = "f-" + @plugin_kit.random_hex(10)
      let stored_name = "\{file_id}\{validated.ext}"
      let full_path = "\{self.config.uploads_dir}/\{stored_name}"
      @fs.write_file(full_path, fp.data) catch {
        e =>
          raise @plugin_kit.Internal(
            "Failed to save uploaded file: \{@debug.to_string(e)}",
          )
      }
      let rec : UploadedFileRecord = {
        id: file_id,
        request_id: req_id,
        kind,
        original_name: validated.filename,
        stored_name,
        mime: validated.content_type,
        size_bytes: validated.size,
        uploaded_by: user.userid,
        uploaded_by_name: user.nickname,
        created_at: @plugin_kit.now_iso(),
      }
      self.store.insert_uploaded_file(rec)
      let res : Map[String, Json] = Map([])
      res["file"] = rec.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/uploads/:id/link (60s one-time download/preview short link)
    if segs.length() == 4 &&
      segs[1] == "uploads" &&
      segs[3] == "link" &&
      req.meth == @http.Post {
      let id = segs[2]
      let body = read_optional_json_object(body_reader, max_bytes=32 * 1024)
      let inline = json_bool(body, "inline", true)
      let rec = match self.store.get_uploaded_file(id) {
        Some(f) => f
        None => raise @plugin_kit.NotFound("附件记录不存在")
      }
      if rec.stored_name == "" {
        raise @plugin_kit.NotFound("示例留底附件仅作展示，真实上传文件可在线预览与下载")
      }
      let full_path = "\{self.config.uploads_dir}/\{rec.stored_name}"
      let token = self.downloads.create_file(
        rec.original_name,
        full_path,
        mime=rec.mime,
        inline~,
      )
      let res : Map[String, Json] = Map([])
      res["token"] = Json::string(token)
      res["url"] = Json::string("/apps/seals/api/downloads/\{token}")
      res["filename"] = Json::string(rec.original_name)
      res["mime"] = Json::string(rec.mime)
      res["inline"] = Json::boolean(inline)
      res["expiresInSec"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports (60s one-time .xlsx export short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        15 * 1024 * 1024,
      )
      let filename = @plugin_kit.sanitize_filename(
        json_str(body, "filename", "seals-ledger.xlsx"),
        fallback="seals-ledger.xlsx",
      )
      let content_b64 = json_str(body, "contentBase64", "")
      if content_b64 == "" {
        raise @plugin_kit.BadRequest("MISSING_CONTENT", "导出内容不能为空")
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
      res["url"] = Json::string("/apps/seals/api/downloads/\{token}")
      res["filename"] = Json::string(filename)
      res["expiresInSec"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // --- SETTINGS & OVERDUE ALERTS ---
    // GET/PUT /api/settings
    if segs.length() == 2 && segs[1] == "settings" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let settings = self.store.get_alert_settings(
            fallback_dialog_id=self.config.default_alert_dialog_id,
          )
          let res : Map[String, Json] = Map([])
          res["settings"] = settings.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Put => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅印章管理员可修改告警与内控配置")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let updated = self.store.update_alert_settings(
            body,
            fallback_dialog_id=self.config.default_alert_dialog_id,
          )
          let res : Map[String, Json] = Map([])
          res["settings"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/settings/scan-overdue
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "scan-overdue" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      if !user.is_admin && !self.store.is_keeper_of_any_seal(user.userid) {
        raise @plugin_kit.Forbidden("仅印章管理员或保管人可触发超期扫描")
      }
      let result = self.run_overdue_scan(operator_token=Some(user.token))
      let res : Map[String, Json] = Map([])
      res["result"] = result.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/settings/test-alert
    if segs.length() == 3 &&
      segs[1] == "settings" &&
      segs[2] == "test-alert" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let settings = self.store.get_alert_settings(
        fallback_dialog_id=self.config.default_alert_dialog_id,
      )
      let md = [
        "**【印章内控告警测试】通知通道已连通**",
        "- 当外带借出印章超过预计归还时间未归还时，系统将自动标红并向此通道推送催还提醒。",
        "",
        build_open_seal_link(
          None,
          Some("outings"),
          "打开外带借出追踪",
          app_id=self.config.app_id,
        ),
      ].join("\n")
      let mut sent = false
      if settings.default_alert_dialog_id > 0 {
        sent = self.notify_group(
          settings.default_alert_dialog_id,
          md,
          operator_token=Some(user.token),
        )
      }
      if !sent {
        sent = self.notify_user(
          user.userid,
          md,
          operator_token=Some(user.token),
        )
      }
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(sent)
      res["message"] = Json::string(
        if sent {
          "测试催还通知已发送"
        } else {
          "未能发送消息（请在工作台内打开并配置法务行政告警群）"
        },
      )
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/settings/remind/:requestId (manual overdue/return reminder)
    if segs.length() == 4 &&
      segs[1] == "settings" &&
      segs[2] == "remind" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let req_id = segs[3]
      let rec = match self.store.get_request_by_id(req_id) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("用印申请单不存在")
      }
      if rec.status != "checked_out" {
        raise @plugin_kit.Conflict("INVALID_STATUS", "该申请单不处于外带借出状态")
      }
      let seal_names = rec.seals.map(s => "\{s.name}（\{s.seal_code}）").join("、")
      let status_line = if rec.is_overdue {
        "已超期约 \{rec.overdue_hours} 小时"
      } else {
        "预计归还时间：\{rec.expected_return_at}"
      }
      let md = [
        "**【印章归还催办提醒】\{seal_names}**",
        "- **防伪编号**：`\{rec.usage_no}`",
        "- **用印文件**：\{rec.doc_title}",
        "- **借用人**：\{rec.applicant_name}（同行监督人：\{rec.companion_name}）",
        "- **借出状态**：\{status_line}",
        "- **催办人**：\{user.nickname}",
        "",
        build_open_seal_link(
          Some(rec.id),
          Some("outings"),
          "查看外带详情并归还",
          app_id=self.config.app_id,
        ),
      ].join("\n")
      let settings = self.store.get_alert_settings(
        fallback_dialog_id=self.config.default_alert_dialog_id,
      )
      let mut sent = false
      if settings.default_alert_dialog_id > 0 {
        if self.notify_group(
            settings.default_alert_dialog_id,
            md,
            operator_token=Some(user.token),
          ) {
          sent = true
        }
      }
      if rec.applicant_id > 0 {
        if self.notify_user(
            rec.applicant_id,
            md,
            operator_token=Some(user.token),
          ) {
          sent = true
        }
      }
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let seal_id0 = if rec.seal_ids.length() > 0 { rec.seal_ids[0] } else { "" }
      self.store.append_audit(
        aud_id,
        request_id=rec.id,
        usage_no=rec.usage_no,
        seal_id=seal_id0,
        seal_name=seal_names,
        "overdue_alert",
        user.userid,
        user.nickname,
        actor_avatar=user.avatar,
        detail="手动向借用人及法务行政群发送外带印章催还提醒（\{status_line}）",
      )
      let res : Map[String, Json] = Map([])
      res["sent"] = Json::boolean(sent)
      res["message"] = Json::string(
        if sent {
          "已推送归还催办通知"
        } else {
          "已记录催还审计日志（演示或未配置告警群时未触发群消息）"
        },
      )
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
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
