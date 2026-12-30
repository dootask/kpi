///|
/// Shared application state and HTTP router for DooTask Wiki MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut departments_hook : (() -> Array[DepartmentLite])?
  mut user_depts_hook : ((String) -> Array[Int32])?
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
    auth_hook: None,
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
async fn AppState::authenticate_request(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser raise @plugin_kit.ApiFail {
  if self.auth_hook is Some(hook) {
    match @plugin_kit.extract_bearer_token(headers) {
      None => raise @plugin_kit.Unauthorized("缺少身份验证令牌")
      Some(tok) =>
        match hook(tok) {
          Some(u) => return u
          None => raise @plugin_kit.Unauthorized("身份令牌无效或已过期")
        }
    }
  }
  let u = self.auth.authenticate(headers)
  let dept_ids = self.get_user_department_ids(u.token)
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
    dept_ids,
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/wiki/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/wiki/api/") {
    return pathname[10:].to_owned()
  }
  pathname
}

///|
fn find_ordered_public_docs(docs : Array[WikiDoc]) -> Array[WikiDoc] {
  // Depth-first traversal preserving sort_order so Prev/Next follows sidebar order
  let by_parent : Map[String, Array[WikiDoc]] = Map([])
  let id_set : Map[String, Bool] = Map([])
  for d in docs {
    id_set[d.id] = true
  }
  for d in docs {
    let key = match d.parent_id {
      Some(pid) if id_set.contains(pid) => pid
      _ => ""
    }
    match by_parent.get(key) {
      Some(arr) => arr.push(d)
      None => by_parent[key] = [d]
    }
  }
  let ordered : Array[WikiDoc] = []
  let visited : Map[String, Bool] = Map([])
  fn walk(parent_key : String) {
    match by_parent.get(parent_key) {
      None => ()
      Some(children) =>
        for child in children {
          if visited.contains(child.id) {
            continue
          }
          visited[child.id] = true
          ordered.push(child)
          walk(child.id)
        }
    }
  }
  walk("")
  ordered
}

///|
async fn AppState::serve_attachment_file(
  self : AppState,
  att : AttachmentRecord,
  conn : @http.ServerConnection,
  is_head : Bool,
) -> Unit {
  if !@plugin_kit.is_safe_relative_path(att.storage_name) {
    send_err_code(conn, 404, "ASSET_NOT_FOUND", "图片资源不存在")
    return
  }
  let full_path = "\{self.config.uploads_dir}/\{att.storage_name}"
  let data = @fs.read_file(full_path).binary() catch {
    _ => {
      send_err_code(conn, 404, "ASSET_NOT_FOUND", "图片资源不存在或已被清理")
      return
    }
  }
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
  headers[@http.CaseInsensitiveString("Cache-Control")] = if att.is_public {
    "public, max-age=86400"
  } else {
    "private, max-age=3600"
  }
  headers[@http.CaseInsensitiveString("Content-Disposition")] =
    @plugin_kit.content_disposition_header("inline", att.filename)
  @plugin_kit.send_bytes(
    conn,
    200,
    data,
    content_type=att.mime,
    extra_headers=headers,
    is_head~,
  )
}

///|
/// Main HTTP request dispatcher for API routes and pre-compressed static SPA files.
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
          "/apps/wiki",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/wiki",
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
  let today_ymd = @plugin_kit.format_date_utc(@plugin_kit.now_ms())

  // ---- 1. Public unauthenticated endpoints ----

  // GET /api/health
  if segs.length() == 2 && segs[1] == "health" && req.meth == @http.Get {
    drain_body(body_reader)
    let data : Map[String, Json] = Map([])
    data["status"] = Json::string("ok")
    data["engine"] = Json::string("moonbit-native")
    data["searchEngine"] = Json::string(self.store.search_engine())
    data["fts5Enabled"] = Json::boolean(self.store.is_fts5_enabled())
    data["version"] = Json::string(APP_VERSION)
    @plugin_kit.send_json(conn, 200, Json::object(data))
    return
  }

  // GET / HEAD /api/downloads/:token (60s one-time download short link)
  if segs.length() == 3 &&
    segs[1] == "downloads" &&
    (req.meth == @http.Get || req.meth == @http.Head) {
    drain_body(body_reader)
    let token = segs[2]
    let is_head = req.meth == @http.Head
    self.downloads.serve(token, conn, consume=!is_head, is_head~)
    return
  }

  // Public Help Center routes: /api/public/*
  if segs.length() >= 3 && segs[1] == "public" {
    try {
      // GET / HEAD /api/public/assets/:id
      if segs.length() == 4 &&
        segs[2] == "assets" &&
        (req.meth == @http.Get || req.meth == @http.Head) {
        drain_body(body_reader)
        let att_id = segs[3]
        match self.store.get_attachment(att_id) {
          Some(att) => {
            let allowed = if att.is_public {
              true
            } else if att.space_id != "" {
              match self.store.get_space_by_id(att.space_id, today_ymd) {
                Some(sp) => sp.is_public
                None => false
              }
            } else {
              false
            }
            if !allowed {
              send_err_code(conn, 404, "ASSET_NOT_FOUND", "资源不存在或未对外公开")
              return
            }
            self.serve_attachment_file(att, conn, req.meth == @http.Head)
            return
          }
          None => {
            send_err_code(conn, 404, "ASSET_NOT_FOUND", "资源不存在")
            return
          }
        }
      }

      // GET /api/public/spaces/:spaceSlug
      if segs.length() == 4 && segs[2] == "spaces" && req.meth == @http.Get {
        drain_body(body_reader)
        let space_slug = @plugin_kit.url_decode(segs[3])
        let space = match self.store.get_space_by_slug(space_slug, today_ymd) {
          Some(sp) if sp.is_public => sp
          _ => {
            send_err_code(conn, 404, "SPACE_NOT_FOUND", "该公开帮助中心不存在或已关闭对外访问")
            return
          }
        }
        let pub_docs = self.store.list_space_docs(space.id, published_only=true)
        let ordered = find_ordered_public_docs(pub_docs)
        let res : Map[String, Json] = Map([])
        res["space"] = space.to_public_json()
        res["docs"] = Json::array(ordered.map(d => d.to_public_nav_json()))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/public/spaces/:spaceSlug/search?q=...
      if segs.length() == 5 &&
        segs[2] == "spaces" &&
        segs[4] == "search" &&
        req.meth == @http.Get {
        drain_body(body_reader)
        let space_slug = @plugin_kit.url_decode(segs[3])
        let space = match self.store.get_space_by_slug(space_slug, today_ymd) {
          Some(sp) if sp.is_public => sp
          _ => {
            send_err_code(conn, 404, "SPACE_NOT_FOUND", "该公开帮助中心不存在或已关闭对外访问")
            return
          }
        }
        let q = query.get("q").unwrap_or("").trim().to_owned()
        let hits = self.store.search_docs(
          q,
          [space.id],
          published_only=true,
          limit=20,
        )
        let res : Map[String, Json] = Map([])
        res["query"] = Json::string(q)
        res["engine"] = Json::string(self.store.search_engine())
        res["results"] = Json::array(hits.map(h => h.to_json(is_public=true)))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // GET /api/public/spaces/:spaceSlug/docs/:docSlug
      if segs.length() == 6 &&
        segs[2] == "spaces" &&
        segs[4] == "docs" &&
        req.meth == @http.Get {
        drain_body(body_reader)
        let space_slug = @plugin_kit.url_decode(segs[3])
        let doc_slug = @plugin_kit.url_decode(segs[5])
        let space = match self.store.get_space_by_slug(space_slug, today_ymd) {
          Some(sp) if sp.is_public => sp
          _ => {
            send_err_code(conn, 404, "SPACE_NOT_FOUND", "该公开帮助中心不存在或已关闭对外访问")
            return
          }
        }
        let doc = match self.store.get_doc_by_slug(space.id, doc_slug) {
          Some(d) if d.status == "published" => d
          _ => {
            send_err_code(conn, 404, "DOC_NOT_FOUND", "文档不存在或尚未发布")
            return
          }
        }
        self.store.increment_doc_view(doc.id)
        let (yes_cnt, no_cnt) = self.store.get_doc_feedback_counts(doc.id)
        let pub_docs = self.store.list_space_docs(space.id, published_only=true)
        let ordered = find_ordered_public_docs(pub_docs)
        let mut prev_json : Json = Json::null()
        let mut next_json : Json = Json::null()
        for i, item in ordered {
          if item.id == doc.id {
            if i > 0 {
              prev_json = ordered[i - 1].to_public_nav_json()
            }
            if i + 1 < ordered.length() {
              next_json = ordered[i + 1].to_public_nav_json()
            }
            break
          }
        }
        let res : Map[String, Json] = Map([])
        res["space"] = space.to_public_json()
        res["doc"] = doc.to_public_detail_json(yes_cnt, no_cnt)
        res["prev"] = prev_json
        res["next"] = next_json
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }

      // POST /api/public/spaces/:spaceSlug/docs/:docSlug/feedback
      if segs.length() == 7 &&
        segs[2] == "spaces" &&
        segs[4] == "docs" &&
        segs[6] == "feedback" &&
        req.meth == @http.Post {
        let space_slug = @plugin_kit.url_decode(segs[3])
        let doc_slug = @plugin_kit.url_decode(segs[5])
        let space = match self.store.get_space_by_slug(space_slug, today_ymd) {
          Some(sp) if sp.is_public => sp
          _ => {
            drain_body(body_reader)
            send_err_code(conn, 404, "SPACE_NOT_FOUND", "该公开帮助中心不存在")
            return
          }
        }
        let doc = match self.store.get_doc_by_slug(space.id, doc_slug) {
          Some(d) if d.status == "published" => d
          _ => {
            drain_body(body_reader)
            send_err_code(conn, 404, "DOC_NOT_FOUND", "文档不存在或未发布")
            return
          }
        }
        let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
        let helpful = json_bool(body, "helpful", true)
        let reason = json_str(body, "reason", "")
        let visitor_hash = json_str(body, "visitorId", "")
        let fid = self.store.create_doc_feedback(
          space.id, doc.id, helpful, reason, visitor_hash,
        )
        let (yes_cnt, no_cnt) = self.store.get_doc_feedback_counts(doc.id)
        let res : Map[String, Json] = Map([])
        res["id"] = Json::string(fid)
        res["helpfulYes"] = Json::number(yes_cnt.to_double())
        res["helpfulNo"] = Json::number(no_cnt.to_double())
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }

      drain_body(body_reader)
      send_err_code(conn, 404, "NOT_FOUND", "Public endpoint not found")
      return
    } catch {
      err => {
        send_err(conn, @plugin_kit.to_api_fail(err))
        return
      }
    }
  }

  // ---- 2. Authenticated internal API endpoints ----
  try {
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if segs.length() == 2 && segs[1] == "me" && req.meth == @http.Get {
      drain_body(body_reader)
      let all_spaces = self.store.list_spaces(today_ymd)
      let visible = all_spaces.filter(sp => sp.can_read(user))
      let mut total_docs = 0
      let mut total_stale = 0
      let mut public_spaces = 0
      for sp in visible {
        total_docs += sp.doc_count
        total_stale += sp.stale_count
        if sp.is_public {
          public_spaces += 1
        }
      }
      let overview : Map[String, Json] = Map([])
      overview["spaceCount"] = Json::number(visible.length().to_double())
      overview["docCount"] = Json::number(total_docs.to_double())
      overview["staleCount"] = Json::number(total_stale.to_double())
      overview["publicSpaceCount"] = Json::number(public_spaces.to_double())
      overview["searchEngine"] = Json::string(self.store.search_engine())
      let res : Map[String, Json] = Map([])
      res["user"] = user.to_json()
      res["overview"] = Json::object(overview)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/departments
    if segs.length() == 2 && segs[1] == "departments" && req.meth == @http.Get {
      drain_body(body_reader)
      let depts = self.list_departments(user.token)
      let res : Map[String, Json] = Map([])
      res["departments"] = Json::array(depts.map(d => d.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/spaces | POST /api/spaces
    if segs.length() == 2 && segs[1] == "spaces" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let spaces = self.store
          .list_spaces(today_ymd)
          .filter(sp => sp.can_read(user))
        let res : Map[String, Json] = Map([])
        res["spaces"] = Json::array(spaces.map(sp => sp.to_json(user)))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      if req.meth == @http.Post {
        let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
        let sp = self.store.create_space(
          json_str(body, "name", ""),
          json_str(body, "slug", ""),
          json_str(body, "description", ""),
          json_str(body, "icon", "book-open"),
          json_str(body, "accessScope", "all_write"),
          json_int_array(body, "allowedUserIds"),
          json_int_array(body, "allowedDeptIds"),
          json_bool(body, "isPublic", false),
          json_str(body, "publicTitle", ""),
          json_str(body, "publicSubtitle", ""),
          user,
        )
        let res : Map[String, Json] = Map([])
        res["space"] = sp.to_json(user)
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }
    }

    // GET / PATCH / DELETE /api/spaces/:id
    if segs.length() == 3 && segs[1] == "spaces" {
      let space_id = segs[2]
      let space = match self.store.get_space_by_id(space_id, today_ymd) {
        Some(sp) => sp
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("知识空间不存在")
        }
      }
      if req.meth == @http.Get {
        drain_body(body_reader)
        if !space.can_read(user) {
          raise @plugin_kit.Forbidden("你没有访问该知识空间的权限")
        }
        let res : Map[String, Json] = Map([])
        res["space"] = space.to_json(user)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      if req.meth == @http.Patch {
        if !space.can_manage(user) {
          drain_body(body_reader)
          raise @plugin_kit.Forbidden("仅管理员或空间创建者可修改空间配置")
        }
        let body = @plugin_kit.read_body_json_object(body_reader, 256 * 1024)
        let updated = self.store.update_space(space_id, body)
        let res : Map[String, Json] = Map([])
        res["space"] = updated.to_json(user)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        if !space.can_manage(user) {
          raise @plugin_kit.Forbidden("仅管理员或空间创建者可删除空间")
        }
        let _ = self.store.delete_space(space_id)
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
    }

    // GET / POST /api/spaces/:spaceId/docs
    if segs.length() == 4 && segs[1] == "spaces" && segs[3] == "docs" {
      let space_id = segs[2]
      let space = match self.store.get_space_by_id(space_id, today_ymd) {
        Some(sp) => sp
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("知识空间不存在")
        }
      }
      if req.meth == @http.Get {
        drain_body(body_reader)
        if !space.can_read(user) {
          raise @plugin_kit.Forbidden("你没有访问该知识空间的权限")
        }
        let docs = self.store.list_space_docs(space_id, published_only=false)
        let res : Map[String, Json] = Map([])
        res["space"] = space.to_json(user)
        res["docs"] = Json::array(docs.map(d => d.to_summary_json(today_ymd)))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      if req.meth == @http.Post {
        if !space.can_write(user) {
          drain_body(body_reader)
          raise @plugin_kit.Forbidden("当前空间为只读或无写入权限")
        }
        let body = @plugin_kit.read_body_json_object(body_reader, 4 * 1024 * 1024)
        let doc = self.store.create_doc(space_id, body, user)
        let res : Map[String, Json] = Map([])
        res["doc"] = doc.to_detail_json(today_ymd)
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }
    }

    // GET /api/spaces/:spaceId/health
    if segs.length() == 4 &&
      segs[1] == "spaces" &&
      segs[3] == "health" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let space_id = segs[2]
      let space = match self.store.get_space_by_id(space_id, today_ymd) {
        Some(sp) => sp
        None => raise @plugin_kit.NotFound("知识空间不存在")
      }
      if !space.can_read(user) {
        raise @plugin_kit.Forbidden("你没有访问该知识空间的权限")
      }
      let docs = self.store.list_space_docs(space_id, published_only=false)
      let stale_docs : Array[Json] = []
      let mut total_views = 0
      let mut published_cnt = 0
      let mut draft_cnt = 0
      let mut ack_required_cnt = 0
      let doc_stats : Array[Json] = []
      for d in docs {
        total_views += d.view_count
        if d.status == "published" {
          published_cnt += 1
        } else if d.status == "draft" {
          draft_cnt += 1
        }
        if d.require_ack {
          ack_required_cnt += 1
        }
        if is_doc_stale(d, today_ymd) {
          stale_docs.push(d.to_summary_json(today_ymd))
        }
        let (hy, hn) = self.store.get_doc_feedback_counts(d.id)
        let acks = self.store.list_doc_acks(d.id)
        let row : Map[String, Json] = Map([])
        row["id"] = Json::string(d.id)
        row["title"] = Json::string(d.title)
        row["slug"] = Json::string(d.slug)
        row["status"] = Json::string(d.status)
        row["isStale"] = Json::boolean(is_doc_stale(d, today_ymd))
        row["ownerName"] = Json::string(d.owner_name)
        row["reviewDueAt"] = Json::string(d.review_due_at)
        row["versionNum"] = Json::number(d.version_num.to_double())
        row["viewCount"] = Json::number(d.view_count.to_double())
        row["requireAck"] = Json::boolean(d.require_ack)
        row["ackCount"] = Json::number(acks.length().to_double())
        row["helpfulYes"] = Json::number(hy.to_double())
        row["helpfulNo"] = Json::number(hn.to_double())
        row["updatedAt"] = Json::string(d.updated_at)
        doc_stats.push(Json::object(row))
      }
      let feedbacks = self.store.list_space_feedback(space_id)
      let mut helpful_yes = 0
      let mut helpful_no = 0
      let mut unresolved_no = 0
      for fb in feedbacks {
        if fb.helpful {
          helpful_yes += 1
        } else {
          helpful_no += 1
          if !fb.resolved {
            unresolved_no += 1
          }
        }
      }
      let total_fb = helpful_yes + helpful_no
      let helpful_rate = if total_fb > 0 {
        (helpful_yes.to_double() * 100.0 / total_fb.to_double())
      } else {
        100.0
      }
      let summary : Map[String, Json] = Map([])
      summary["totalDocs"] = Json::number(docs.length().to_double())
      summary["publishedDocs"] = Json::number(published_cnt.to_double())
      summary["draftDocs"] = Json::number(draft_cnt.to_double())
      summary["staleDocs"] = Json::number(stale_docs.length().to_double())
      summary["ackRequiredDocs"] = Json::number(ack_required_cnt.to_double())
      summary["totalViews"] = Json::number(total_views.to_double())
      summary["helpfulYes"] = Json::number(helpful_yes.to_double())
      summary["helpfulNo"] = Json::number(helpful_no.to_double())
      summary["unresolvedNegative"] = Json::number(unresolved_no.to_double())
      summary["helpfulRate"] = Json::number(helpful_rate)

      let res : Map[String, Json] = Map([])
      res["space"] = space.to_json(user)
      res["summary"] = Json::object(summary)
      res["staleDocs"] = Json::array(stale_docs)
      res["feedbacks"] = Json::array(feedbacks.map(f => f.to_json()))
      res["docStats"] = Json::array(doc_stats)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // PATCH /api/feedback/:id
    if segs.length() == 3 && segs[1] == "feedback" && req.meth == @http.Patch {
      let fb_id = segs[2]
      let space_id = match self.store.get_feedback_space_id(fb_id) {
        Some(sid) => sid
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("反馈记录不存在")
        }
      }
      let space = match self.store.get_space_by_id(space_id, today_ymd) {
        Some(sp) => sp
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("所属空间不存在")
        }
      }
      if !space.can_write(user) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权操作该空间的访客反馈")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let resolved = json_bool(body, "resolved", true)
      let _ = self.store.set_feedback_resolved(fb_id, resolved)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["resolved"] = Json::boolean(resolved)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / PATCH / DELETE /api/docs/:id
    if segs.length() == 3 && segs[1] == "docs" {
      let doc_id = segs[2]
      let doc = match self.store.get_doc_by_id(doc_id) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("文档不存在")
        }
      }
      let space = match self.store.get_space_by_id(doc.space_id, today_ymd) {
        Some(sp) => sp
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("所属知识空间不存在")
        }
      }
      if req.meth == @http.Get {
        drain_body(body_reader)
        if !space.can_read(user) {
          raise @plugin_kit.Forbidden("你没有查看该文档的权限")
        }
        self.store.increment_doc_view(doc.id)
        let acks = self.store.list_doc_acks(doc.id)
        let comments = self.store.list_doc_comments(doc.id)
        let versions = self.store.list_doc_versions(doc.id)
        let (hy, hn) = self.store.get_doc_feedback_counts(doc.id)
        let mut user_acked = false
        for a in acks {
          if a.user_id == user.userid && a.acked_version >= doc.version_num {
            user_acked = true
            break
          }
        }
        let res : Map[String, Json] = Map([])
        res["doc"] = doc.to_detail_json(today_ymd)
        res["space"] = space.to_json(user)
        res["acks"] = Json::array(acks.map(a => a.to_json()))
        res["userAcked"] = Json::boolean(user_acked)
        res["comments"] = Json::array(comments.map(c => c.to_json()))
        res["versionCount"] = Json::number(versions.length().to_double())
        res["helpfulYes"] = Json::number(hy.to_double())
        res["helpfulNo"] = Json::number(hn.to_double())
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      if req.meth == @http.Patch {
        if !space.can_write(user) {
          drain_body(body_reader)
          raise @plugin_kit.Forbidden("当前空间无写入权限")
        }
        let body = @plugin_kit.read_body_json_object(body_reader, 4 * 1024 * 1024)
        let updated = self.store.update_doc(doc_id, body, user)
        let res : Map[String, Json] = Map([])
        res["doc"] = updated.to_detail_json(today_ymd)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        if !space.can_write(user) {
          raise @plugin_kit.Forbidden("当前空间无删除权限")
        }
        let _ = self.store.delete_doc(doc_id)
        let res : Map[String, Json] = Map([])
        res["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
    }

    // POST /api/docs/:id/move
    if segs.length() == 4 &&
      segs[1] == "docs" &&
      segs[3] == "move" &&
      req.meth == @http.Post {
      let doc_id = segs[2]
      let doc = match self.store.get_doc_by_id(doc_id) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("文档不存在")
        }
      }
      let space = match self.store.get_space_by_id(doc.space_id, today_ymd) {
        Some(sp) => sp
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("所属空间不存在")
        }
      }
      if !space.can_write(user) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("当前空间无写入权限")
      }
      let body = @plugin_kit.read_body_json_object(body_reader, 64 * 1024)
      let direction = json_str(body, "direction", "")
      let has_parent = body.contains("parentId")
      let new_parent : String? = match body.get("parentId") {
        Some(String(s)) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
        _ => None
      }
      self.store.move_doc(doc_id, direction, new_parent, has_parent)
      let docs = self.store.list_space_docs(space.id, published_only=false)
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      res["docs"] = Json::array(docs.map(d => d.to_summary_json(today_ymd)))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/docs/:id/review-confirm
    if segs.length() == 4 &&
      segs[1] == "docs" &&
      segs[3] == "review-confirm" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let doc_id = segs[2]
      let doc = match self.store.get_doc_by_id(doc_id) {
        Some(d) => d
        None => raise @plugin_kit.NotFound("文档不存在")
      }
      let space = match self.store.get_space_by_id(doc.space_id, today_ymd) {
        Some(sp) => sp
        None => raise @plugin_kit.NotFound("所属空间不存在")
      }
      if !space.can_write(user) {
        raise @plugin_kit.Forbidden("当前空间无写入权限")
      }
      let updated = self.store.confirm_doc_review(doc_id, user)
      let res : Map[String, Json] = Map([])
      res["doc"] = updated.to_detail_json(today_ymd)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/docs/:id/versions
    if segs.length() == 4 &&
      segs[1] == "docs" &&
      segs[3] == "versions" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let doc_id = segs[2]
      let doc = match self.store.get_doc_by_id(doc_id) {
        Some(d) => d
        None => raise @plugin_kit.NotFound("文档不存在")
      }
      let space = match self.store.get_space_by_id(doc.space_id, today_ymd) {
        Some(sp) => sp
        None => raise @plugin_kit.NotFound("所属空间不存在")
      }
      if !space.can_read(user) {
        raise @plugin_kit.Forbidden("无权查看该文档历史版本")
      }
      let versions = self.store.list_doc_versions(doc_id)
      let res : Map[String, Json] = Map([])
      res["versions"] = Json::array(
        versions.map(v => v.to_json(include_content=true)),
      )
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/docs/:id/versions/:versionId
    if segs.length() == 5 &&
      segs[1] == "docs" &&
      segs[3] == "versions" &&
      req.meth == @http.Get {
      drain_body(body_reader)
      let doc_id = segs[2]
      let version_id = segs[4]
      let doc = match self.store.get_doc_by_id(doc_id) {
        Some(d) => d
        None => raise @plugin_kit.NotFound("文档不存在")
      }
      let space = match self.store.get_space_by_id(doc.space_id, today_ymd) {
        Some(sp) => sp
        None => raise @plugin_kit.NotFound("所属空间不存在")
      }
      if !space.can_read(user) {
        raise @plugin_kit.Forbidden("无权查看该文档历史版本")
      }
      match self.store.get_doc_version(doc_id, version_id) {
        Some(ver) => {
          let res : Map[String, Json] = Map([])
          res["version"] = ver.to_json(include_content=true)
          @plugin_kit.send_json(conn, 200, Json::object(res))
          return
        }
        None => raise @plugin_kit.NotFound("历史版本不存在")
      }
    }

    // POST /api/docs/:id/versions/:versionId/rollback
    if segs.length() == 6 &&
      segs[1] == "docs" &&
      segs[3] == "versions" &&
      segs[5] == "rollback" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let doc_id = segs[2]
      let version_id = segs[4]
      let doc = match self.store.get_doc_by_id(doc_id) {
        Some(d) => d
        None => raise @plugin_kit.NotFound("文档不存在")
      }
      let space = match self.store.get_space_by_id(doc.space_id, today_ymd) {
        Some(sp) => sp
        None => raise @plugin_kit.NotFound("所属空间不存在")
      }
      if !space.can_write(user) {
        raise @plugin_kit.Forbidden("当前空间无回滚权限")
      }
      let restored = self.store.rollback_doc_version(doc_id, version_id, user)
      let res : Map[String, Json] = Map([])
      res["doc"] = restored.to_detail_json(today_ymd)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // POST /api/docs/:id/ack
    if segs.length() == 4 &&
      segs[1] == "docs" &&
      segs[3] == "ack" &&
      req.meth == @http.Post {
      drain_body(body_reader)
      let doc_id = segs[2]
      let doc = match self.store.get_doc_by_id(doc_id) {
        Some(d) => d
        None => raise @plugin_kit.NotFound("文档不存在")
      }
      let space = match self.store.get_space_by_id(doc.space_id, today_ymd) {
        Some(sp) => sp
        None => raise @plugin_kit.NotFound("所属空间不存在")
      }
      if !space.can_read(user) {
        raise @plugin_kit.Forbidden("无权签收该文档")
      }
      let ack = self.store.ack_doc(doc_id, doc.version_num, user)
      let acks = self.store.list_doc_acks(doc_id)
      let res : Map[String, Json] = Map([])
      res["ack"] = ack.to_json()
      res["acks"] = Json::array(acks.map(a => a.to_json()))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET / POST /api/docs/:id/comments
    if segs.length() == 4 && segs[1] == "docs" && segs[3] == "comments" {
      let doc_id = segs[2]
      let doc = match self.store.get_doc_by_id(doc_id) {
        Some(d) => d
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("文档不存在")
        }
      }
      let space = match self.store.get_space_by_id(doc.space_id, today_ymd) {
        Some(sp) => sp
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("所属空间不存在")
        }
      }
      if !space.can_read(user) {
        drain_body(body_reader)
        raise @plugin_kit.Forbidden("无权查看或评论该文档")
      }
      if req.meth == @http.Get {
        drain_body(body_reader)
        let comments = self.store.list_doc_comments(doc_id)
        let res : Map[String, Json] = Map([])
        res["comments"] = Json::array(comments.map(c => c.to_json()))
        @plugin_kit.send_json(conn, 200, Json::object(res))
        return
      }
      if req.meth == @http.Post {
        let body = @plugin_kit.read_body_json_object(body_reader, 128 * 1024)
        let content = json_str(body, "content", "")
        let comment = self.store.create_doc_comment(doc_id, content, user)
        let res : Map[String, Json] = Map([])
        res["comment"] = comment.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(res))
        return
      }
    }

    // DELETE /api/docs/:id/comments/:commentId
    if segs.length() == 5 &&
      segs[1] == "docs" &&
      segs[3] == "comments" &&
      req.meth == @http.Delete {
      drain_body(body_reader)
      let doc_id = segs[2]
      let comment_id = segs[4]
      let ok = self.store.delete_doc_comment(doc_id, comment_id, user)
      if !ok {
        raise @plugin_kit.NotFound("评论不存在")
      }
      let res : Map[String, Json] = Map([])
      res["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/search?q=...&spaceId=...
    if segs.length() == 2 && segs[1] == "search" && req.meth == @http.Get {
      drain_body(body_reader)
      let q = query.get("q").unwrap_or("").trim().to_owned()
      let filter_space = query.get("spaceId").unwrap_or("").trim().to_owned()
      let visible_spaces = self.store
        .list_spaces(today_ymd)
        .filter(sp => sp.can_read(user))
      let allowed_ids : Array[String] = []
      for sp in visible_spaces {
        if filter_space == "" || filter_space == sp.id {
          allowed_ids.push(sp.id)
        }
      }
      let hits = self.store.search_docs(
        q,
        allowed_ids,
        published_only=false,
        limit=30,
      )
      let res : Map[String, Json] = Map([])
      res["query"] = Json::string(q)
      res["engine"] = Json::string(self.store.search_engine())
      res["fts5Enabled"] = Json::boolean(self.store.is_fts5_enabled())
      res["results"] = Json::array(hits.map(h => h.to_json(is_public=false)))
      @plugin_kit.send_json(conn, 200, Json::object(res))
      return
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (DooTask 跨应用联邦搜索协议 1.5 节)
    if segs.length() == 2 &&
      segs[1] == "unified-search" &&
      req.meth == @http.Get {
      drain_body(body_reader)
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
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let entries : Array[Json] = []
      let mut has_more = false
      if raw_term != "" {
        let visible_spaces = self.store
          .list_spaces(today_ymd)
          .filter(sp => sp.can_read(user))
        let allowed_ids : Array[String] = []
        for sp in visible_spaces {
          allowed_ids.push(sp.id)
        }
        let fetch_limit = offset + limit + 1
        let hits = self.store.search_docs(
          raw_term,
          allowed_ids,
          published_only=false,
          limit=fetch_limit,
        )
        let end_idx = if offset + limit < hits.length() {
          offset + limit
        } else {
          hits.length()
        }
        has_more = hits.length() > offset + limit
        for i = offset; i < end_idx; i = i + 1 {
          let h = hits[i]
          let tags : Array[Json] = []
          if h.space_name != "" {
            let t : Map[String, Json] = Map([])
            t["name"] = Json::string(h.space_name)
            t["tone"] = Json::string("info")
            tags.push(Json::object(t))
          }
          if h.status == "draft" {
            let t : Map[String, Json] = Map([])
            t["name"] = Json::string(if is_en { "Draft" } else { "草稿" })
            t["tone"] = Json::string("muted")
            tags.push(Json::object(t))
          }
          let open_query : Map[String, Json] = Map([])
          open_query["space_id"] = Json::string(h.space_id)
          open_query["doc_id"] = Json::string(h.doc_id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(h.doc_id)
          entry["title"] = Json::string(h.title)
          entry["desc"] = Json::string(h.snippet)
          entry["activity"] = Json::string(h.updated_at)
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

    // POST /api/uploads/image (multipart/form-data or JSON base64; strict JPG/PNG/GIF/WebP whitelist)
    if segs.length() == 3 &&
      segs[1] == "uploads" &&
      segs[2] == "image" &&
      req.meth == @http.Post {
      let ct_header = req.headers
        .get(@http.CaseInsensitiveString("Content-Type"))
        .unwrap_or("")
      let mut filename = ""
      let mut content_type = ""
      let mut data : Bytes = Bytes::from_array([])
      let mut space_id = query.get("spaceId").unwrap_or("").trim().to_owned()
      let mut doc_id = query.get("docId").unwrap_or("").trim().to_owned()

      if ct_header.to_lower().has_prefix("multipart/") {
        let raw_bytes = @plugin_kit.read_body_bytes(
          body_reader,
          MAX_IMAGE_UPLOAD_BYTES + 256 * 1024,
        )
        let parts = @plugin_kit.parse_multipart(ct_header, raw_bytes)
        for p in parts {
          if p.filename is Some(fname) {
            filename = fname
            content_type = p.content_type
            data = p.data
          } else if p.name == "spaceId" {
            space_id = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
          } else if p.name == "docId" {
            doc_id = (@utf8.decode(p.data) catch { _ => "" }).trim().to_owned()
          }
        }
      } else {
        let body = @plugin_kit.read_body_json_object(
          body_reader,
          16 * 1024 * 1024,
        )
        filename = json_str(body, "filename", "image.png")
        content_type = json_str(body, "contentType", "image/png")
        let b64 = json_str(body, "contentBase64", "")
        if space_id == "" {
          space_id = json_str(body, "spaceId", "").trim().to_owned()
        }
        if doc_id == "" {
          doc_id = json_str(body, "docId", "").trim().to_owned()
        }
        data = match @plugin_kit.base64_decode(b64) {
          Some(b) => b
          None => raise @plugin_kit.BadRequest("INVALID_BASE64", "无效的图片 Base64 编码")
        }
      }

      if filename == "" || data.length() == 0 {
        raise @plugin_kit.BadRequest("EMPTY_FILE", "请提供有效的图片文件")
      }

      // Check space write permission if spaceId provided
      let mut is_public_asset = false
      if space_id != "" {
        match self.store.get_space_by_id(space_id, today_ymd) {
          Some(sp) => {
            if !sp.can_write(user) {
              raise @plugin_kit.Forbidden("无权向该空间上传图片")
            }
            is_public_asset = sp.is_public
          }
          None => ()
        }
      }

      // Strict image whitelist + magic bytes + 1024-byte XSS/SVG/HTML sniffing
      let validated = validate_wiki_image_upload(filename, content_type, data)
      let safe_mime = match validated.ext {
        ".jpg" | ".jpeg" => "image/jpeg"
        ".png" => "image/png"
        ".gif" => "image/gif"
        ".webp" => "image/webp"
        _ => raise @plugin_kit.BadRequest("DISALLOWED_EXTENSION", "仅支持 JPG/PNG/GIF/WebP 图片")
      }

      let storage_name = "\{self.store.random_hex_sync(12)}\{validated.ext}"
      @fs.mkdir(
        self.config.uploads_dir,
        permission=0o755,
        recursive=true,
        allow_exist=true,
      ) catch {
        _ => ()
      }
      let disk_path = "\{self.config.uploads_dir}/\{storage_name}"
      @fs.write_file(disk_path, data, permission=0o644) catch {
        e => raise @plugin_kit.Internal("保存上传图片失败: \{e}")
      }

      let rec = self.store.create_attachment(
        space_id,
        doc_id,
        validated.filename,
        storage_name,
        safe_mime,
        validated.size,
        user.userid,
        is_public_asset,
      )
      let url = if is_public_asset {
        "/apps/wiki/api/public/assets/\{rec.id}"
      } else {
        "/apps/wiki/api/assets/\{rec.id}"
      }
      let res : Map[String, Json] = Map([])
      res["id"] = Json::string(rec.id)
      res["filename"] = Json::string(rec.filename)
      res["mime"] = Json::string(rec.mime)
      res["size"] = Json::number(rec.size_bytes.to_double())
      res["url"] = Json::string(url)
      @plugin_kit.send_json(conn, 201, Json::object(res))
      return
    }

    // GET / HEAD /api/assets/:id (authenticated asset access)
    if segs.length() == 3 &&
      segs[1] == "assets" &&
      (req.meth == @http.Get || req.meth == @http.Head) {
      drain_body(body_reader)
      let att_id = segs[2]
      let att = match self.store.get_attachment(att_id) {
        Some(a) => a
        None => raise @plugin_kit.NotFound("图片资源不存在")
      }
      if att.space_id != "" {
        match self.store.get_space_by_id(att.space_id, today_ymd) {
          Some(sp) if !sp.can_read(user) =>
            raise @plugin_kit.Forbidden("无权查看该空间的图片资源")
          _ => ()
        }
      }
      self.serve_attachment_file(att, conn, req.meth == @http.Head)
      return
    }

    // POST /api/exports (accepts Base64 .xlsx / .md and returns 60s one-time download short link)
    if segs.length() == 2 && segs[1] == "exports" && req.meth == @http.Post {
      let body = @plugin_kit.read_body_json_object(body_reader, 16 * 1024 * 1024)
      let filename = @plugin_kit.sanitize_filename(
        json_str(body, "filename", "wiki-export.xlsx"),
        fallback="wiki-export.xlsx",
      )
      let content_b64 = json_str(body, "contentBase64", "")
      if content_b64 == "" {
        raise @plugin_kit.BadRequest("EMPTY_EXPORT", "导出内容不能为空")
      }
      let mime = {
        let m = json_str(body, "mime", "").trim().to_owned()
        if m != "" {
          m
        } else if filename.to_lower().has_suffix(".md") {
          "text/markdown; charset=utf-8"
        } else {
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        }
      }
      let token = self.downloads.create_base64(
        filename,
        content_b64,
        mime~,
        inline=false,
      )
      let res : Map[String, Json] = Map([])
      res["token"] = Json::string(token)
      res["filename"] = Json::string(filename)
      res["downloadUrl"] = Json::string("/apps/wiki/api/downloads/\{token}")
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
/// Run the HTTP server forever on `srv`.
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  })
}
