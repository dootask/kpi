///|
/// Shared application state and HTTP router for the DooTask Announcements MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut departments_hook : (() -> Array[DepartmentLite])?
  mut user_depts_hook : ((String) -> Array[Int32])?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    default_nudge_cooldown_minutes=config.default_nudge_cooldown_minutes,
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
    badge_hook: None,
    departments_hook: None,
    user_depts_hook: None,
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
  hook : (() -> Array[DepartmentLite])?,
) -> Unit {
  self.departments_hook = hook
}

///|
pub fn AppState::set_user_depts_hook(
  self : AppState,
  hook : ((String) -> Array[Int32])?,
) -> Unit {
  self.user_depts_hook = hook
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
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/announcements/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/announcements/api/") {
    return pathname[19:].to_owned()
  }
  pathname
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
              self.store.record_known_admin_id(u.userid) catch { _ => () }
            }
            return u
          }
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
  if u.is_admin {
    self.store.record_known_admin_id(u.userid) catch { _ => () }
  }
  {
    userid: u.userid,
    nickname: if u.nickname.trim().to_owned() == "" {
      "用户#\{u.userid}"
    } else {
      u.nickname
    },
    email: u.email,
    avatar: u.userimg,
    is_admin: u.is_admin,
    token: u.token,
  }
}

///|
fn AppState::resolve_stored_file_path(
  self : AppState,
  stored_name : String,
) -> String? {
  let safe = @plugin_kit.sanitize_filename(stored_name, fallback="")
  if safe == "" || safe.contains("/") || safe.contains("\\") || safe.contains("..") {
    return None
  }
  Some("\{self.config.uploads_dir}/\{safe}")
}

///|
fn is_valid_create_status(s : String) -> Bool {
  s == "draft" || s == "scheduled" || s == "published"
}

///|
fn is_valid_scope_type(s : String) -> Bool {
  s == "all" || s == "departments" || s == "users"
}

///|
/// Main HTTP request dispatcher for Announcements API routes and static SPA files.
pub async fn AppState::handle_request(
  self : AppState,
  req : @http.Request,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit {
  let (raw_pathname, query) = @plugin_kit.parse_target(req.path)
  let api_path = normalize_api_pathname(raw_pathname)

  // Non-API routes -> static SPA file server (missing /assets/* strictly returns 404)
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/announcements",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/announcements",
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

  // ---- 1. Unauthenticated Public / Health / Short-Link Endpoints ----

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

  // GET | HEAD /api/downloads/:token (60s one-time download short link; 2nd GET returns 404)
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

  // Public read-only routes: /api/public/*
  if segs.length() >= 3 && segs[1] == "public" {
    drain_body(body_reader)
    try {
      // GET /api/public/:token
      if segs.length() == 3 && req.meth == @http.Get {
        let token = segs[2]
        match self.store.get_public_announcement_by_token(token) {
          Some(ann) => {
            let res : Map[String, Json] = Map([])
            res["announcement"] = ann.to_json()
            @plugin_kit.send_json(conn, 200, Json::object(res))
          }
          None =>
            send_err_code(
              conn,
              404,
              "PUBLIC_NOT_FOUND",
              "该公开公告不存在、已关闭分享或已过期",
            )
        }
        return
      }

      // GET | HEAD /api/public/:token/attachments/:fileId
      if segs.length() == 5 &&
        segs[3] == "attachments" &&
        (req.meth == @http.Get || req.meth == @http.Head) {
        let token = segs[2]
        let file_id = segs[4]
        let pub_ann = match self.store.get_public_announcement_by_token(token) {
          Some(a) => a
          None => {
            send_err_code(
              conn,
              404,
              "NOT_FOUND",
              "该公开公告不存在或已关闭分享",
            )
            return
          }
        }
        let mut bound = false
        for att in pub_ann.attachments {
          if att.id == file_id {
            bound = true
            break
          }
        }
        if !bound {
          send_err_code(
            conn,
            403,
            "FORBIDDEN",
            "该附件未绑定到当前公开公告",
          )
          return
        }
        let rec = match self.store.get_uploaded_file(file_id) {
          Some(r) => r
          None => {
            send_err_code(conn, 404, "NOT_FOUND", "附件不存在")
            return
          }
        }
        let full_path = match self.resolve_stored_file_path(rec.stored_name) {
          Some(p) => p
          None => {
            send_err_code(conn, 404, "NOT_FOUND", "附件文件已丢失")
            return
          }
        }
        let data = @fs.read_file(full_path) catch {
          _ => {
            send_err_code(conn, 404, "NOT_FOUND", "附件文件已丢失")
            return
          }
        }
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
          "attachment",
          rec.original_name,
        )
        extra[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
        extra[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=300"
        @plugin_kit.send_bytes(
          conn,
          200,
          data.binary(),
          content_type=rec.mime_type,
          extra_headers=extra,
          is_head=req.meth == @http.Head,
        )
        return
      }

      send_err_code(
        conn,
        404,
        "NOT_FOUND",
        "Public endpoint not found: \{api_path}",
      )
    } catch {
      err => send_err(conn, @plugin_kit.to_api_fail(err))
    }
    return
  }

  // ---- 2. Internal Authenticated Endpoints (Bearer Token Required) ----
  try {
    let user = self.authenticate_request(req.headers)
    let user_tok : String? = if user.token != "" { Some(user.token) } else { None }

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let user_dept_ids = self.list_user_department_ids(user_tok)
      let all_depts = self.list_contacts_departments(user_tok)
      let unread_required_count = self.sync_user_badge(
        user.userid,
        user_department_ids=user_dept_ids,
        all_departments=all_depts,
      )
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["unreadRequiredCount"] = Json::number(
        unread_required_count.to_double(),
      )
      res["version"] = Json::string(self.config.version)
      res["settings"] = self.store.get_plugin_settings().to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (联邦搜索协议 1.5 节)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let raw_term = {
        let t = query.get("term").unwrap_or("").trim().to_owned()
        if t != "" {
          t
        } else {
          query.get("q").unwrap_or("").trim().to_owned()
        }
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
        .trim()
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let entries : Array[Json] = []
      let mut has_more = false
      if raw_term != "" {
        let user_dept_ids = self.list_user_department_ids(user_tok)
        let all_depts = self.list_contacts_departments(user_tok)
        let (items, _) = self.store.list_announcements_for_user(
          user.userid,
          user.is_admin,
          user_department_ids=user_dept_ids,
          all_departments=all_depts,
          tab="board",
          status="all",
          category_id="",
          keyword=raw_term,
        )
        let end_idx = if offset + limit < items.length() {
          offset + limit
        } else {
          items.length()
        }
        has_more = items.length() > offset + limit
        for i = offset; i < end_idx; i = i + 1 {
          let item = items[i]
          let ann = item.announcement
          let auto_summary = extract_summary_from_md(ann.content_md)
          let primary_summary = if ann.summary == auto_summary {
            ""
          } else {
            ann.summary
          }
          let desc = build_search_desc(
            primary_summary,
            ann.content_md,
            raw_term,
            max_chars=140,
          )
          let activity = ann.published_at.unwrap_or(ann.updated_at)

          let tags : Array[Json] = []
          match ann.category_name {
            Some(cn) => {
              let c = cn.trim().to_owned()
              if c != "" {
                let tag_obj : Map[String, Json] = Map([])
                tag_obj["name"] = Json::string(c)
                tag_obj["tone"] = Json::string("info")
                tags.push(Json::object(tag_obj))
              }
            }
            None => ()
          }
          if ann.status == "published" && ann.require_ack {
            let tag_obj : Map[String, Json] = Map([])
            match item.my_receipt.acked_at {
              Some(_) => {
                tag_obj["name"] = Json::string(
                  if is_en { "Acknowledged" } else { "已签收" },
                )
                tag_obj["tone"] = Json::string("success")
              }
              None => {
                tag_obj["name"] = Json::string(
                  if is_en { "Ack Required" } else { "需签收" },
                )
                tag_obj["tone"] = Json::string("warning")
              }
            }
            tags.push(Json::object(tag_obj))
          } else if ann.status != "published" {
            let (st_name, st_tone) = match ann.status {
              "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
              "scheduled" => (
                if is_en { "Scheduled" } else { "定时发布" },
                "info",
              )
              "expired" => (if is_en { "Expired" } else { "已过期" }, "warning")
              "revoked" => (if is_en { "Revoked" } else { "已撤回" }, "danger")
              "archived" => (
                if is_en { "Archived" } else { "已归档" },
                "muted",
              )
              _ => (ann.status, "muted")
            }
            let tag_obj : Map[String, Json] = Map([])
            tag_obj["name"] = Json::string(st_name)
            tag_obj["tone"] = Json::string(st_tone)
            tags.push(Json::object(tag_obj))
          }
          if ann.is_pinned && tags.length() < 3 {
            let tag_obj : Map[String, Json] = Map([])
            tag_obj["name"] = Json::string(if is_en { "Pinned" } else { "置顶" })
            tag_obj["tone"] = Json::string("info")
            tags.push(Json::object(tag_obj))
          }

          let open_query : Map[String, Json] = Map([])
          open_query["announcementId"] = Json::string(ann.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(ann.id)
          entry["title"] = Json::string(ann.title)
          entry["desc"] = Json::string(desc)
          entry["activity"] = Json::string(activity)
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          entries.push(Json::object(entry))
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

    // GET /api/org/departments
    if segs.length() == 3 &&
      segs[1] == "org" &&
      segs[2] == "departments" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let departments = self.list_contacts_departments(user_tok)
      let res : Map[String, Json] = Map([])
      res["departments"] = Json::array(departments.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/categories
    if segs.length() == 2 && segs[1] == "categories" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let cats = self.store.list_categories()
          let res : Map[String, Json] = Map([])
          res["categories"] = Json::array(cats.map(c => c.to_json()))
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可新增分类")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let name = json_str(body, "name", "").trim().to_owned()
          if name == "" {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "分类名称不能为空")
          }
          let color = json_str(body, "color", "")
          let sort_order = json_opt_int(body, "sortOrder")
          let cat = self.store.create_category(name, color~, sort_order?)
          let res : Map[String, Json] = Map([])
          res["category"] = cat.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // PATCH / DELETE /api/categories/:id
    if segs.length() == 3 && segs[1] == "categories" {
      let id = segs[2]
      match req.meth {
        @http.Patch => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可修改分类")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let name = json_opt_str(body, "name")
          let color = json_opt_str(body, "color")
          let sort_order = json_opt_int(body, "sortOrder")
          match self.store.update_category(id, name?, color?, sort_order?) {
            Some(updated) => {
              let res : Map[String, Json] = Map([])
              res["category"] = updated.to_json()
              @plugin_kit.send_json(conn, 200, Json::object(res))
            }
            None => raise @plugin_kit.NotFound("分类不存在")
          }
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          if !user.is_admin {
            raise @plugin_kit.Forbidden("仅管理员可删除分类")
          }
          self.store.delete_category(id)
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // GET / PATCH /api/settings
    if segs.length() == 2 && segs[1] == "settings" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let res : Map[String, Json] = Map([])
          res["settings"] = self.store.get_plugin_settings().to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          if !user.is_admin {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅管理员可修改全局设置")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
          let cooldown = json_opt_int(body, "nudgeCooldownMinutes")
          let wm = json_opt_bool(body, "defaultWatermark")
          let cmts = json_opt_bool(body, "defaultCommentsEnabled")
          let saved = self.store.save_plugin_settings(
            nudge_cooldown_minutes?=cooldown,
            default_watermark?=wm,
            default_comments_enabled?=cmts,
          )
          let res : Map[String, Json] = Map([])
          res["settings"] = saved.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/uploads (Multipart file upload with strict XSS & dangerous-type blocking)
    if segs.length() == 2 && segs[1] == "uploads" && req.meth == @http.Post {
      let ct = req.headers
        .get(@http.CaseInsensitiveString("Content-Type"))
        .unwrap_or("")
      if !ct.to_lower().has_prefix("multipart/") {
        drain_body(body_reader)
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "请使用 multipart/form-data 上传附件",
        )
      }
      // Allow slight multipart header overhead above 30MB
      let raw_body = @plugin_kit.read_body_bytes(
        body_reader,
        MAX_UPLOAD_BYTES + 2 * 1024 * 1024,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw_body)
      let mut file_part : @plugin_kit.MultipartPart? = None
      for p in parts {
        if p.name == "file" && p.filename is Some(_) {
          file_part = Some(p)
          break
        }
      }
      let fp = match file_part {
        Some(p) => p
        None =>
          raise @plugin_kit.BadRequest("BAD_REQUEST", "未找到上传文件字段 file")
      }
      let orig_raw = fp.filename.unwrap_or("attachment")
      let validated = validate_announcement_upload(
        orig_raw,
        fp.content_type,
        fp.data,
        max_bytes=MAX_UPLOAD_BYTES,
      )
      let id = "att_\{self.store.random_hex_sync(10)}"
      let safe_ext = if validated.ext != "" { validated.ext } else { ".bin" }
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
            "Failed to save attachment file: \{@debug.to_string(e)}",
          )
      }

      let orig_name = if validated.filename.length() > 200 {
        validated.filename[:200].to_owned()
      } else {
        validated.filename
      }
      let _ = self.store.insert_uploaded_file(
        id,
        orig_name,
        stored_name,
        validated.content_type,
        validated.size,
        user.userid,
      )

      let att : AttachmentRef = {
        id,
        name: orig_name,
        size: validated.size,
        mime_type: validated.content_type,
        url: "/apps/announcements/api/uploads/\{id}",
      }
      let res : Map[String, Json] = Map([])
      res["attachment"] = att.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // POST /api/downloads/sign (Generate 60s one-time download short link for an uploaded attachment)
    if segs.length() == 3 &&
      segs[1] == "downloads" &&
      segs[2] == "sign" &&
      req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let file_id = json_str(body, "fileId", "").trim().to_owned()
      if file_id == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "缺少 fileId")
      }
      let rec = match self.store.get_uploaded_file(file_id) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("附件不存在")
      }
      let full_path = match self.resolve_stored_file_path(rec.stored_name) {
        Some(p) => p
        None => raise @plugin_kit.NotFound("附件文件已丢失")
      }
      let token = self.downloads.create_file(
        rec.original_name,
        full_path,
        mime=rec.mime_type,
        inline=false,
      )
      let res : Map[String, Json] = Map([])
      res["url"] = Json::string("/apps/announcements/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(rec.original_name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/exports (Frontend SheetJS .xlsx / CSV base64 -> 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(
        body_reader,
        20 * 1024 * 1024,
      )
      let filename = json_str(body, "filename", "announcements-receipts.xlsx")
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
      res["url"] = Json::string("/apps/announcements/api/downloads/\{token}")
      res["token"] = Json::string(token)
      res["filename"] = Json::string(safe_name)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/schedule/check (Admin only manual trigger)
    if segs.length() == 3 &&
      segs[1] == "schedule" &&
      segs[2] == "check" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      if !user.is_admin {
        raise @plugin_kit.Forbidden("仅管理员可手动触发定时检查")
      }
      let result = self.run_schedule_check()
      let res : Map[String, Json] = Map([])
      res["result"] = result.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/announcements
    if segs.length() == 2 && segs[1] == "announcements" {
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let tab = if query.get("tab").unwrap_or("board") == "mine" {
            "mine"
          } else {
            "board"
          }
          let status = query.get("status").unwrap_or("all")
          let category_id = query.get("categoryId").unwrap_or("")
          let keyword = query.get("keyword").unwrap_or("")
          let user_dept_ids = self.list_user_department_ids(user_tok)
          let all_depts = self.list_contacts_departments(user_tok)
          let (items, unread_required_count) = self.store.list_announcements_for_user(
            user.userid,
            user.is_admin,
            user_department_ids=user_dept_ids,
            all_departments=all_depts,
            tab~,
            status~,
            category_id~,
            keyword~,
          )
          let res : Map[String, Json] = Map([])
          res["items"] = Json::array(items.map(i => i.to_json()))
          res["unreadRequiredCount"] = Json::number(
            unread_required_count.to_double(),
          )
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Post => {
          let body = @plugin_kit.read_body_json_object(body_reader, 2 * 1024 * 1024)
          let title = json_str(body, "title", "").trim().to_owned()
          let content_md = json_str(body, "contentMd", "")
          let category_id = json_str(body, "categoryId", "").trim().to_owned()
          let status = json_str(body, "status", "draft")
          let scope_type = json_str(body, "scopeType", "all")

          if title == "" || title.length() > 200 {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "公告标题不能为空且不超过 200 字")
          }
          if content_md == "" || content_md.length() > 100_000 {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "公告正文不能为空")
          }
          if category_id == "" || self.store.get_category(category_id) is None {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "所选公告分类不存在")
          }
          if !is_valid_create_status(status) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的公告状态")
          }
          if !is_valid_scope_type(scope_type) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的发布范围类型")
          }

          let scheduled_opt = match parse_optional_iso_field(body, "scheduledAt") {
            Some(v) => v
            None => None
          }
          let expires_opt = match parse_optional_iso_field(body, "expiresAt") {
            Some(v) => v
            None => None
          }
          if status == "scheduled" && scheduled_opt is None {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "定时发布必须设置有效的发布时间",
            )
          }
          if scheduled_opt is Some(s_iso) && expires_opt is Some(e_iso) {
            if @plugin_kit.parse_iso_to_ms(e_iso).unwrap_or(0L) <=
              @plugin_kit.parse_iso_to_ms(s_iso).unwrap_or(0L) {
              raise @plugin_kit.BadRequest(
                "BAD_REQUEST",
                "有效期截止时间必须晚于定时发布时间",
              )
            }
          }

          let scope_dept_ids = match body.get("scopeDepartmentIds") {
            Some(v) => json_int_array_from_value(v)
            None => []
          }
          let scope_dept_names = match body.get("scopeDepartmentNames") {
            Some(v) => json_str_array_from_value(v)
            None => []
          }
          let include_sub = json_bool(body, "includeSubDepartments", true)
          let scope_user_ids = match body.get("scopeUserIds") {
            Some(v) => json_int_array_from_value(v)
            None => []
          }
          let scope_users = match body.get("scopeUsers") {
            Some(v) => parse_user_lite_value(v)
            None => []
          }
          let attachments = match body.get("attachments") {
            Some(v) => parse_attachments_value(v)
            None => []
          }

          if scope_type == "departments" && scope_dept_ids.is_empty() {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "按部门下发时至少选择一个部门",
            )
          }
          if scope_type == "users" && scope_user_ids.is_empty() {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "按成员下发时至少选择一位成员",
            )
          }

          let target_users = self.resolve_target_users_for_scope(
            user_tok,
            scope_type,
            scope_dept_ids,
            include_sub,
            scope_user_ids,
            scope_users,
            Some(user.to_lite()),
          )
          let target_user_ids = target_users.map(u => u.userid)

          let summary = json_str(body, "summary", "")
          let ann = self.store.create_announcement({
            title,
            summary: if summary.length() > 400 {
              summary[:400].to_owned()
            } else {
              summary
            },
            content_md,
            category_id,
            status,
            is_pinned: json_bool(body, "isPinned", false),
            require_ack: json_bool(body, "requireAck", false),
            watermark_enabled: json_bool(body, "watermarkEnabled", false),
            comments_enabled: json_bool(body, "commentsEnabled", true),
            scope_type,
            scope_department_ids: scope_dept_ids,
            scope_department_names: scope_dept_names,
            include_sub_departments: include_sub,
            scope_user_ids,
            scope_users,
            target_user_ids,
            target_users,
            scheduled_at: scheduled_opt,
            expires_at: expires_opt,
            public_enabled: json_bool(body, "publicEnabled", false),
            attachments,
            author_id: user.userid,
            author_name: user.nickname,
            author_avatar: user.avatar,
          })

          if ann.status == "published" {
            let _ = self.dispatch_announcement_publish_effects(
              ann,
              operator_token=user_tok,
            )
          }

          let res : Map[String, Json] = Map([])
          res["announcement"] = ann.to_json()
          @plugin_kit.send_json(conn, 201, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // /api/announcements/:id
    if segs.length() == 3 && segs[1] == "announcements" {
      let id = segs[2]
      match req.meth {
        @http.Get => {
          drain_body(body_reader)
          let ann = match self.store.get_announcement_by_id(id) {
            Some(a) => a
            None => raise @plugin_kit.NotFound("公告不存在")
          }
          let can_manage = user.is_admin || ann.author_id == user.userid
          let user_dept_ids = self.list_user_department_ids(user_tok)
          let all_depts = self.list_contacts_departments(user_tok)
          let in_scope = is_user_in_announcement_scope(
            ann,
            user.userid,
            user_department_ids=user_dept_ids,
            all_departments=all_depts,
          )
          if !can_manage {
            if (ann.status != "published" && ann.status != "expired") ||
              !in_scope {
              raise @plugin_kit.Forbidden("无权查看此公告")
            }
          }

          let mut my_receipt = self.store.get_receipt_for_user(
            ann.id,
            user.userid,
          )
          if ann.status == "published" && in_scope {
            my_receipt = Some(
              self.store.record_read(
                ann.id,
                user.userid,
                user.nickname,
                user_avatar=user.avatar,
              ),
            )
          }

          let refreshed = self.store
            .get_announcement_by_id(ann.id)
            .unwrap_or(ann)
          let comments = self.store.list_comments(ann.id)
          let receipt_stats = if can_manage {
            self.store.get_receipt_stats(ann.id)
          } else {
            None
          }

          let my_receipt_view : MyReceiptView = match my_receipt {
            Some(r) => {
              first_read_at: Some(r.first_read_at),
              acked_at: r.acked_at,
            }
            None => { first_read_at: None, acked_at: None }
          }

          let res : Map[String, Json] = Map([])
          res["announcement"] = refreshed.to_json()
          res["myReceipt"] = my_receipt_view.to_json()
          res["comments"] = Json::array(comments.map(c => c.to_json()))
          res["receiptStats"] = match receipt_stats {
            Some(s) => s.to_json()
            None => Json::null()
          }
          res["canManage"] = Json::boolean(can_manage)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Patch => {
          let existing = match self.store.get_announcement_by_id(id) {
            Some(a) => a
            None => {
              drain_body(body_reader)
              raise @plugin_kit.NotFound("公告不存在")
            }
          }
          if !user.is_admin && existing.author_id != user.userid {
            drain_body(body_reader)
            raise @plugin_kit.Forbidden("仅公告发布人或管理员可编辑")
          }
          let body = @plugin_kit.read_body_json_object(body_reader, 2 * 1024 * 1024)

          let title = json_opt_str(body, "title")
          if title is Some(t) && (t.trim().to_owned() == "" || t.length() > 200) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "公告标题不能为空且不超过 200 字")
          }
          let content_md = json_opt_str(body, "contentMd")
          if content_md is Some(c) && (c == "" || c.length() > 100_000) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "公告正文不能为空")
          }
          let category_id = json_opt_str(body, "categoryId")
          if category_id is Some(cid) && self.store.get_category(cid) is None {
            raise @plugin_kit.BadRequest("BAD_REQUEST", "所选公告分类不存在")
          }
          let status = json_opt_str(body, "status")
          if status is Some(st) && !is_valid_create_status(st) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的公告状态")
          }
          let scope_type = json_opt_str(body, "scopeType")
          if scope_type is Some(st) && !is_valid_scope_type(st) {
            raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的发布范围类型")
          }

          let scope_dept_ids = match body.get("scopeDepartmentIds") {
            Some(v) => Some(json_int_array_from_value(v))
            None => None
          }
          let scope_dept_names = match body.get("scopeDepartmentNames") {
            Some(v) => Some(json_str_array_from_value(v))
            None => None
          }
          let include_sub = json_opt_bool(body, "includeSubDepartments")
          let scope_user_ids = match body.get("scopeUserIds") {
            Some(v) => Some(json_int_array_from_value(v))
            None => None
          }
          let scope_users = match body.get("scopeUsers") {
            Some(v) => Some(parse_user_lite_value(v))
            None => None
          }
          let attachments = match body.get("attachments") {
            Some(v) => Some(parse_attachments_value(v))
            None => None
          }

          let scope_changed = scope_type is Some(_) ||
            scope_dept_ids is Some(_) ||
            include_sub is Some(_) ||
            scope_user_ids is Some(_) ||
            scope_users is Some(_)

          let mut target_users = existing.target_users
          let mut target_user_ids = existing.target_user_ids
          if scope_changed {
            target_users = self.resolve_target_users_for_scope(
              user_tok,
              scope_type.unwrap_or(existing.scope_type),
              scope_dept_ids.unwrap_or(existing.scope_department_ids),
              include_sub.unwrap_or(existing.include_sub_departments),
              scope_user_ids.unwrap_or(existing.scope_user_ids),
              scope_users.unwrap_or(existing.scope_users),
              Some(user.to_lite()),
            )
            target_user_ids = target_users.map(u => u.userid)
          }

          let scheduled_at = parse_optional_iso_field(body, "scheduledAt")
          let expires_at = parse_optional_iso_field(body, "expiresAt")
          let transitioning_to_published = status is Some("published") &&
            existing.status != "published"

          let patch : UpdateAnnouncementPatch = {
            title,
            summary: json_opt_str(body, "summary"),
            content_md,
            category_id,
            status,
            is_pinned: json_opt_bool(body, "isPinned"),
            require_ack: json_opt_bool(body, "requireAck"),
            watermark_enabled: json_opt_bool(body, "watermarkEnabled"),
            comments_enabled: json_opt_bool(body, "commentsEnabled"),
            scope_type,
            scope_department_ids: scope_dept_ids,
            scope_department_names: scope_dept_names,
            include_sub_departments: include_sub,
            scope_user_ids,
            scope_users,
            target_user_ids: Some(target_user_ids),
            target_users: Some(target_users),
            scheduled_at,
            published_at: if transitioning_to_published {
              Some(Some(@plugin_kit.now_iso()))
            } else {
              None
            },
            expires_at,
            revoked_at: None,
            public_enabled: json_opt_bool(body, "publicEnabled"),
            attachments,
          }

          let updated = match self.store.update_announcement(id, patch) {
            Some(a) => a
            None => raise @plugin_kit.NotFound("公告不存在")
          }
          if transitioning_to_published {
            let _ = self.dispatch_announcement_publish_effects(
              updated,
              operator_token=user_tok,
            )
          }

          let res : Map[String, Json] = Map([])
          res["announcement"] = updated.to_json()
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        @http.Delete => {
          drain_body(body_reader)
          let existing = match self.store.get_announcement_by_id(id) {
            Some(a) => a
            None => raise @plugin_kit.NotFound("公告不存在")
          }
          if !user.is_admin && existing.author_id != user.userid {
            raise @plugin_kit.Forbidden("仅公告发布人或管理员可删除")
          }
          let affected = if existing.require_ack {
            existing.target_user_ids
          } else {
            []
          }
          let _ = self.store.delete_announcement(id)
          if !affected.is_empty() {
            self.sync_badges_for_users(affected)
          }
          let res : Map[String, Json] = Map([])
          res["ok"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        _ => ()
      }
    }

    // POST /api/announcements/:id/status
    if segs.length() == 4 &&
      segs[1] == "announcements" &&
      segs[3] == "status" &&
      req.meth == @http.Post {
      let id = segs[2]
      let existing = match self.store.get_announcement_by_id(id) {
        Some(a) => a
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("公告不存在")
        }
      }
      if !user.is_admin && existing.author_id != user.userid {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("仅公告发布人或管理员可变更公告状态")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let action = json_str(body, "action", "")
      if action != "publish" && action != "revoke" && action != "archive" {
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "action 必须为 publish / revoke / archive",
        )
      }
      let now = @plugin_kit.now_iso()
      let updated = if action == "publish" {
        let target_users = self.resolve_target_users_for_scope(
          user_tok,
          existing.scope_type,
          existing.scope_department_ids,
          existing.include_sub_departments,
          existing.scope_user_ids,
          existing.scope_users,
          Some(user.to_lite()),
        )
        let patch : UpdateAnnouncementPatch = {
          ..UpdateAnnouncementPatch::empty(),
          status: Some("published"),
          published_at: Some(Some(now)),
          revoked_at: Some(None),
          target_users: Some(target_users),
          target_user_ids: Some(target_users.map(u => u.userid)),
        }
        let u = self.store.update_announcement(id, patch).unwrap_or(existing)
        let _ = self.dispatch_announcement_publish_effects(
          u,
          operator_token=user_tok,
        )
        u
      } else if action == "revoke" {
        let patch : UpdateAnnouncementPatch = {
          ..UpdateAnnouncementPatch::empty(),
          status: Some("revoked"),
          revoked_at: Some(Some(now)),
          public_enabled: Some(false),
        }
        let u = self.store.update_announcement(id, patch).unwrap_or(existing)
        if existing.require_ack && !existing.target_user_ids.is_empty() {
          self.sync_badges_for_users(existing.target_user_ids)
        }
        u
      } else {
        let patch : UpdateAnnouncementPatch = {
          ..UpdateAnnouncementPatch::empty(),
          status: Some("archived"),
          is_pinned: Some(false),
        }
        let u = self.store.update_announcement(id, patch).unwrap_or(existing)
        if existing.require_ack && !existing.target_user_ids.is_empty() {
          self.sync_badges_for_users(existing.target_user_ids)
        }
        u
      }
      let res : Map[String, Json] = Map([])
      res["announcement"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/announcements/:id/ack
    if segs.length() == 4 &&
      segs[1] == "announcements" &&
      segs[3] == "ack" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let id = segs[2]
      let ann = match self.store.get_announcement_by_id(id) {
        Some(a) => a
        None => raise @plugin_kit.NotFound("公告不存在")
      }
      if ann.status != "published" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "仅已发布的公告支持签收回执")
      }
      let user_dept_ids = self.list_user_department_ids(user_tok)
      let all_depts = self.list_contacts_departments(user_tok)
      let in_scope = user.is_admin ||
        is_user_in_announcement_scope(
          ann,
          user.userid,
          user_department_ids=user_dept_ids,
          all_departments=all_depts,
        )
      if !in_scope {
        raise @plugin_kit.Forbidden("您不在该公告的接收范围内")
      }
      let receipt = self.store.record_ack(
        ann.id,
        user.userid,
        user.nickname,
        user_avatar=user.avatar,
      )
      let unread_required_count = self.sync_user_badge(
        user.userid,
        user_department_ids=user_dept_ids,
        all_departments=all_depts,
      )
      let res : Map[String, Json] = Map([])
      res["receipt"] = receipt.to_json()
      res["unreadRequiredCount"] = Json::number(
        unread_required_count.to_double(),
      )
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/announcements/:id/receipts
    if segs.length() == 4 &&
      segs[1] == "announcements" &&
      segs[3] == "receipts" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let id = segs[2]
      let ann = match self.store.get_announcement_by_id(id) {
        Some(a) => a
        None => raise @plugin_kit.NotFound("公告不存在")
      }
      if !user.is_admin && ann.author_id != user.userid {
        raise @plugin_kit.Forbidden("仅公告发布人或管理员可查看已读/未读统计明细")
      }
      let stats = match self.store.get_receipt_stats(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("公告不存在")
      }
      let res : Map[String, Json] = Map([])
      res["stats"] = stats.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/announcements/:id/nudge
    if segs.length() == 4 &&
      segs[1] == "announcements" &&
      segs[3] == "nudge" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let id = segs[2]
      let ann = match self.store.get_announcement_by_id(id) {
        Some(a) => a
        None => raise @plugin_kit.NotFound("公告不存在")
      }
      if !user.is_admin && ann.author_id != user.userid {
        raise @plugin_kit.Forbidden("仅公告发布人或管理员可一键催办")
      }
      if ann.status != "published" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "仅已发布的公告支持催办")
      }
      let stats = match self.store.get_receipt_stats(id) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("公告不存在")
      }
      if stats.cooldown_remaining_seconds > 0 {
        let mins = (stats.cooldown_remaining_seconds + 59) / 60
        let obj : Map[String, Json] = Map([])
        obj["error"] = Json::string("催办冷却中，请 \{mins} 分钟后再试")
        obj["code"] = Json::string("NUDGE_COOLDOWN")
        obj["cooldownRemainingSeconds"] = Json::number(
          stats.cooldown_remaining_seconds.to_double(),
        )
        @plugin_kit.send_json(conn, 429, Json::object(obj))
        return
      }
      if stats.unread_users.is_empty() {
        raise @plugin_kit.BadRequest(
          "NO_UNREAD_USERS",
          "当前已无未读成员，无需催办",
        )
      }
      let text = build_announcement_bot_markdown(
        ann,
        "nudge",
        app_id=self.config.app_id,
      )
      let limit = if stats.unread_users.length() > 200 {
        200
      } else {
        stats.unread_users.length()
      }
      let mut sent_count : Int32 = 0
      for i in 0..<limit {
        if self.notify_user(
          stats.unread_users[i].userid,
          text,
          operator_token=user_tok,
        ) {
          sent_count += 1
        }
      }
      self.store.record_nudge(
        ann.id,
        user.userid,
        user.nickname,
        stats.unread_users.length(),
        sent_count,
      )
      let next_stats = self.store.get_receipt_stats(id)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["targetCount"] = Json::number(stats.unread_users.length().to_double())
      res["sentCount"] = Json::number(sent_count.to_double())
      res["stats"] = match next_stats {
        Some(s) => s.to_json()
        None => stats.to_json()
      }
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/announcements/:id/comments
    if segs.length() == 4 &&
      segs[1] == "announcements" &&
      segs[3] == "comments" &&
      req.meth == @http.Post {
      let id = segs[2]
      let ann = match self.store.get_announcement_by_id(id) {
        Some(a) => a
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("公告不存在")
        }
      }
      if !ann.comments_enabled {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("该公告已关闭评论互动")
      }
      if ann.status != "published" {
        drain_body(body_reader)
        raise @plugin_kit.BadRequest("BAD_REQUEST", "仅已发布的公告支持评论")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let content = json_str(body, "content", "").trim().to_owned()
      if content == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "评论内容不能为空")
      }
      if content.length() > 2000 {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "评论内容不能超过 2000 字")
      }
      let comment = self.store.create_comment(
        ann.id,
        user.userid,
        user.nickname,
        user.avatar,
        content,
      )
      let res : Map[String, Json] = Map([])
      res["comment"] = comment.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // DELETE /api/announcements/:id/comments/:commentId
    if segs.length() == 5 &&
      segs[1] == "announcements" &&
      segs[3] == "comments" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      let comment_id = segs[4]
      let (deleted, is_forbidden) = self.store.delete_comment(
        comment_id,
        user.userid,
        user.is_admin,
      )
      if is_forbidden {
        raise @plugin_kit.Forbidden("仅评论本人或管理员可删除评论")
      }
      if !deleted {
        raise @plugin_kit.NotFound("评论不存在")
      }
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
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
fn strip_markup_plain(raw : String) -> String {
  let chars : Array[Char] = []
  for ch in raw {
    chars.push(ch)
  }
  let n = chars.length()
  let buf = StringBuilder()
  let mut prev_space = true
  let mut i = 0
  while i < n {
    let ch = chars[i]
    // Skip HTML tags <...>
    if ch == '<' {
      let mut j = i + 1
      let mut found_gt = false
      while j < n && j - i < 200 {
        if chars[j] == '>' {
          found_gt = true
          break
        }
        j += 1
      }
      if found_gt {
        if !prev_space {
          buf.write_char(' ')
          prev_space = true
        }
        i = j + 1
        continue
      }
    }
    // Skip Markdown link/image URL target `](...)`
    if ch == ']' && i + 1 < n && chars[i + 1] == '(' {
      let mut j = i + 2
      let mut found_rp = false
      while j < n && j - i < 500 {
        if chars[j] == ')' {
          found_rp = true
          break
        }
        j += 1
      }
      if found_rp {
        if !prev_space {
          buf.write_char(' ')
          prev_space = true
        }
        i = j + 1
        continue
      }
    }
    // Skip `:::` callout fences
    if ch == ':' && i + 2 < n && chars[i + 1] == ':' && chars[i + 2] == ':' {
      while i < n && chars[i] == ':' {
        i += 1
      }
      if !prev_space {
        buf.write_char(' ')
        prev_space = true
      }
      continue
    }
    let is_noise = ch == '#' ||
      ch == '>' ||
      ch == '*' ||
      ch == '`' ||
      ch == '[' ||
      ch == ']' ||
      ch == '_' ||
      ch == '~' ||
      ch == '|' ||
      ch == '\r' ||
      ch == '\n' ||
      ch == '\t' ||
      ch == ' '
    if is_noise {
      if !prev_space {
        buf.write_char(' ')
        prev_space = true
      }
    } else if ch == '!' && i + 1 < n && chars[i + 1] == '[' {
      // Skip image bang prefix before `[alt](url)`
      ()
    } else {
      buf.write_char(ch)
      prev_space = false
    }
    i += 1
  }
  buf.to_string().trim().to_owned()
}

///|
fn truncate_plain_chars(s : String, max_chars : Int) -> String {
  let buf = StringBuilder()
  let mut count = 0
  let mut truncated = false
  for ch in s {
    if count >= max_chars {
      truncated = true
      break
    }
    buf.write_char(ch)
    count += 1
  }
  if truncated {
    buf.write_string("...")
  }
  buf.to_string().trim().to_owned()
}

///|
fn build_search_desc(
  primary : String,
  fallback_md : String,
  term : String,
  max_chars~ : Int = 140,
) -> String {
  let clean_primary = strip_markup_plain(primary)
  let clean_fallback = strip_markup_plain(fallback_md)
  let kw = term.trim().to_owned().to_lower()
  if clean_primary != "" {
    if kw == "" ||
      clean_primary.to_lower().contains(kw) ||
      !clean_fallback.to_lower().contains(kw) {
      return truncate_plain_chars(clean_primary, max_chars)
    }
  }
  if clean_fallback != "" {
    return truncate_plain_chars(clean_fallback, max_chars)
  }
  truncate_plain_chars(clean_primary, max_chars)
}

///|
/// Run the HTTP server forever on `srv`.
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
