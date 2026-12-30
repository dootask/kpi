///|
/// Shared application state and HTTP router for DooTask Kudos & Culture.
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
}

///|
pub fn AppState::init(
  config : AppConfig,
) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    uploads_dir=config.uploads_dir,
    default_monthly_allowance=config.default_monthly_allowance,
    default_wall_dialog_id=config.default_wall_dialog_id,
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
fn header_content_type(
  headers : Map[@http.CaseInsensitiveString, String],
) -> String {
  headers
    .get(@http.CaseInsensitiveString("content-type"))
    .unwrap_or("")
    .trim()
    .to_owned()
}

///|
fn multipart_file_part(
  parts : Array[@plugin_kit.MultipartPart],
  names : Array[String],
) -> @plugin_kit.MultipartPart? {
  for p in parts {
    if p.filename is Some(_) && names.contains(p.name) {
      return Some(p)
    }
  }
  for p in parts {
    if p.filename is Some(_) {
      return Some(p)
    }
  }
  None
}

///|
fn require_admin(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅文化管理员可执行该操作")
  }
}

///|
async fn AppState::authenticate(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser raise @plugin_kit.ApiFail {
  let token = @plugin_kit.extract_bearer_token(headers)
  if self.auth_hook is Some(hook) {
    match token {
      None => raise @plugin_kit.Unauthorized("缺少身份令牌，请先登录工作区账号")
      Some(t) =>
        match hook(t) {
          Some(u) => {
            if u.is_admin {
              self.store.record_known_admin(u.userid) catch { _ => () }
            }
            return u
          }
          None => raise @plugin_kit.Unauthorized("无效或已过期的身份令牌")
        }
    }
  }

  let ctx = self.auth.authenticate(headers)
  let avatar = normalize_avatar(
    ctx.userimg,
    dootask_server=self.config.dootask_server,
  )
  let u : AuthUser = {
    userid: ctx.userid,
    nickname: if ctx.nickname.trim().to_owned() == "" {
      "用户#\{ctx.userid}"
    } else {
      ctx.nickname.trim().to_owned()
    },
    email: ctx.email,
    avatar,
    is_admin: ctx.is_admin,
    token: ctx.token,
  }
  self.user_cache[u.userid] = {
    userid: u.userid,
    nickname: u.nickname,
    email: u.email,
    avatar: u.avatar,
  }
  if u.is_admin {
    self.store.record_known_admin(u.userid) catch { _ => () }
  }
  u
}

///|
fn parse_recipients_from_json(
  body : Map[String, Json],
) -> Array[UserLite] {
  let out : Array[UserLite] = []
  match body.get("recipients") {
    Some(Array(items)) =>
      for item in items {
        match item {
          Object(m) => {
            let uid = json_int(m, "userid", json_int(m, "id", 0))
            if uid > 0 {
              out.push({
                userid: uid,
                nickname: json_str(m, "nickname", json_str(m, "name", "")),
                email: json_str(m, "email", ""),
                avatar: json_str(m, "avatar", json_str(m, "userimg", "")),
              })
            }
          }
          Number(n, ..) => {
            let uid = n.to_int()
            if uid > 0 {
              out.push({ userid: uid, nickname: "", email: "", avatar: "" })
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  if out.is_empty() {
    match body.get("recipientIds") {
      Some(Array(items)) =>
        for item in items {
          match item {
            Number(n, ..) => {
              let uid = n.to_int()
              if uid > 0 {
                out.push({ userid: uid, nickname: "", email: "", avatar: "" })
              }
            }
            _ => ()
          }
        }
      _ => ()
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
  let path = if raw_path.has_prefix("/apps/kudos/") {
    raw_path[11:].to_owned()
  } else if raw_path == "/apps/kudos" {
    "/"
  } else {
    raw_path
  }
  let method_ = req.meth
  let is_head = method_ is @http.Head

  if !path.has_prefix("/api/") && path != "/api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/kudos",
      raw_path,
      is_head,
      req.headers,
      conn,
    )
    return
  }

  // Public health endpoint
  if path == "/api/health" && (method_ is @http.Get || is_head) {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("dootask-kudos")
    obj["version"] = Json::string(self.config.version)
    obj["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  let segs = @plugin_kit.split_path_segments(path)

  // Public 60-second one-time short-link downloads: GET /api/downloads/:token
  if segs.length() == 3 &&
    segs[0] == "api" &&
    segs[1] == "downloads" &&
    (method_ is @http.Get || is_head) {
    drain_body(body_reader)
    self.downloads.serve(segs[2], conn, consume=true, is_head~)
    return
  }

  // Authenticated routes
  let user = self.authenticate(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }

  try {
    // GET /api/me
    if path == "/api/me" && method_ is @http.Get {
      drain_body(body_reader)
      let wallet = self.store.get_user_wallet_summary(user.userid, user.is_admin)
      let settings = self.store.get_settings()
      let obj : Map[String, Json] = Map([])
      obj["user"] = user.to_json()
      obj["wallet"] = wallet.to_json()
      obj["settings"] = settings.to_json()
      obj["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/me/mark-seen
    if path == "/api/me/mark-seen" && method_ is @http.Post {
      drain_body(body_reader)
      self.store.mark_kudos_seen(user.userid, user.nickname, user.avatar)
      let wallet = self.store.get_user_wallet_summary(user.userid, user.is_admin)
      self.sync_user_badge(user.userid, wallet.badge_count)
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      obj["wallet"] = wallet.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // GET /api/settings
    if path == "/api/settings" && method_ is @http.Get {
      drain_body(body_reader)
      let settings = self.store.get_settings()
      let obj : Map[String, Json] = Map([])
      obj["settings"] = settings.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // PATCH /api/settings
    if path == "/api/settings" && method_ is @http.Patch {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let allowance = if body.contains("monthlyAllowance") {
        Some(json_int(body, "monthlyAllowance", 100))
      } else {
        None
      }
      let dialog_id = if body.contains("wallDialogId") {
        Some(json_int(body, "wallDialogId", 0))
      } else {
        None
      }
      let dialog_name = if body.contains("wallDialogName") {
        Some(json_str(body, "wallDialogName", ""))
      } else {
        None
      }
      let sync_enabled = if body.contains("wallSyncEnabled") {
        Some(json_bool(body, "wallSyncEnabled", true))
      } else {
        None
      }
      let updated = self.store.update_settings(
        allowance, dialog_id, dialog_name, sync_enabled,
      )
      let obj : Map[String, Json] = Map([])
      obj["settings"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // GET /api/badges
    if path == "/api/badges" && method_ is @http.Get {
      drain_body(body_reader)
      let include_inactive = query.get("includeInactive").unwrap_or("") == "true" &&
        user.is_admin
      let items = self.store.list_badges(include_inactive~)
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items.map(fn(b) { b.to_json() }))
      obj["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/badges
    if path == "/api/badges" && method_ is @http.Post {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let id = "badge-\{@plugin_kit.random_hex(6)}"
      let created = self.store.create_badge(
        id,
        json_str(body, "name", ""),
        json_str(body, "nameEn", ""),
        json_str(body, "description", ""),
        json_str(body, "icon", "award"),
        json_str(body, "color", "emerald"),
        json_int(body, "sortOrder", 10),
      )
      let obj : Map[String, Json] = Map([])
      obj["badge"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }

    // PATCH/DELETE /api/badges/:id
    if segs.length() == 3 && segs[0] == "api" && segs[1] == "badges" {
      let bid = segs[2]
      if method_ is @http.Patch {
        require_admin(user)
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_badge(
          bid,
          if body.contains("name") {
            Some(json_str(body, "name", ""))
          } else {
            None
          },
          if body.contains("nameEn") {
            Some(json_str(body, "nameEn", ""))
          } else {
            None
          },
          if body.contains("description") {
            Some(json_str(body, "description", ""))
          } else {
            None
          },
          if body.contains("icon") {
            Some(json_str(body, "icon", ""))
          } else {
            None
          },
          if body.contains("color") {
            Some(json_str(body, "color", ""))
          } else {
            None
          },
          if body.contains("sortOrder") {
            Some(json_int(body, "sortOrder", 10))
          } else {
            None
          },
          if body.contains("isActive") {
            Some(json_bool(body, "isActive", true))
          } else {
            None
          },
        )
        let obj : Map[String, Json] = Map([])
        obj["badge"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
        return
      }
      if method_ is @http.Delete {
        require_admin(user)
        drain_body(body_reader)
        self.store.delete_badge(bid)
        let obj : Map[String, Json] = Map([])
        obj["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
        return
      }
    }

    // GET /api/kudos
    if path == "/api/kudos" && method_ is @http.Get {
      drain_body(body_reader)
      let badge_id = query.get("badgeId").unwrap_or("")
      let keyword = query.get("keyword").unwrap_or("")
      let mine_only = query.get("mineOnly").unwrap_or("") == "true"
      let limit_str = query.get("limit").unwrap_or("100")
      let limit = @string.parse_int(limit_str) catch { _ => 100 }
      let items = self.store.list_kudos_posts(
        badge_id~,
        keyword~,
        mine_user_id=if mine_only { user.userid } else { 0 },
        limit~,
      )
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items.map(fn(p) { p.to_json() }))
      obj["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/kudos
    if path == "/api/kudos" && method_ is @http.Post {
      let body = read_optional_json_object(body_reader)
      let raw_recipients = parse_recipients_from_json(body)
      let missing_ids : Array[Int32] = []
      for r in raw_recipients {
        if r.nickname == "" {
          missing_ids.push(r.userid)
        }
      }
      let resolved = if !missing_ids.is_empty() {
        self.resolve_users(missing_ids, Some(user.token))
      } else {
        Map([])
      }
      let final_recipients : Array[UserLite] = []
      for r in raw_recipients {
        if r.nickname != "" {
          final_recipients.push({
            ..r,
            avatar: normalize_avatar(
              r.avatar,
              dootask_server=self.config.dootask_server,
            ),
          })
        } else {
          match resolved.get(r.userid) {
            Some(u) => final_recipients.push(u)
            None =>
              final_recipients.push({
                userid: r.userid,
                nickname: "用户#\{r.userid}",
                email: "",
                avatar: "",
              })
          }
        }
      }
      let badge_id = json_str(body, "badgeId", "")
      let points_each = json_int(body, "pointsEach", 20)
      let message = json_str(body, "message", "")
      let sync_to_wall = json_bool(body, "syncToWall", true)
      let post_id = "kudos-\{@plugin_kit.random_hex(8)}"
      let created = self.store.create_kudos(
        post_id,
        user,
        final_recipients,
        badge_id,
        points_each,
        message,
        sync_to_wall,
      )
      self.notify_kudos_sent(created, user.token)
      let wallet = self.store.get_user_wallet_summary(user.userid, user.is_admin)
      let obj : Map[String, Json] = Map([])
      obj["post"] = created.to_json()
      obj["wallet"] = wallet.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }

    // POST /api/kudos/:id/reactions
    if segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "kudos" &&
      segs[3] == "reactions" &&
      method_ is @http.Post {
      let post_id = segs[2]
      let body = read_optional_json_object(body_reader)
      let rtype = json_str(body, "reactionType", "applause")
      let add_bonus = json_bool(body, "addBonus", false)
      let rx_id = "rx-\{@plugin_kit.random_hex(6)}"
      let (updated_post, active, awarded_bonus) = self.store.toggle_reaction(
        rx_id, post_id, user, rtype, add_bonus,
      )
      if awarded_bonus > 0 {
        let rec_ids = updated_post.recipients.map(fn(r) { r.recipient_id })
        self.refresh_all_user_badges(extra_user_ids=rec_ids)
      }
      let wallet = self.store.get_user_wallet_summary(user.userid, user.is_admin)
      let obj : Map[String, Json] = Map([])
      obj["post"] = updated_post.to_json()
      obj["active"] = Json::boolean(active)
      obj["awardedBonus"] = Json::number(awarded_bonus.to_double())
      obj["wallet"] = wallet.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/kudos/:id/comments
    if segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "kudos" &&
      segs[3] == "comments" &&
      method_ is @http.Post {
      let post_id = segs[2]
      let body = read_optional_json_object(body_reader)
      let content = json_str(body, "content", "")
      let cmt_id = "cmt-\{@plugin_kit.random_hex(6)}"
      let created = self.store.add_comment(cmt_id, post_id, user, content)
      let updated_post = self.store.get_kudos_post(post_id)
      let obj : Map[String, Json] = Map([])
      obj["comment"] = created.to_json()
      match updated_post {
        Some(p) => obj["post"] = p.to_json()
        None => ()
      }
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }

    // GET /api/leaderboard
    if path == "/api/leaderboard" && method_ is @http.Get {
      drain_body(body_reader)
      let period = query.get("period").unwrap_or("month")
      let badge_id = query.get("badgeId").unwrap_or("")
      let lb = self.store.get_leaderboard(period~, badge_id~)
      @plugin_kit.send_json(conn, 200, lb.to_json())
      return
    }

    // GET /api/rewards
    if path == "/api/rewards" && method_ is @http.Get {
      drain_body(body_reader)
      let include_inactive = query.get("includeInactive").unwrap_or("") == "true" &&
        user.is_admin
      let items = self.store.list_rewards(include_inactive~)
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items.map(fn(r) { r.to_json() }))
      obj["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/rewards
    if path == "/api/rewards" && method_ is @http.Post {
      require_admin(user)
      let body = read_optional_json_object(body_reader)
      let id = "reward-\{@plugin_kit.random_hex(6)}"
      let created = self.store.create_reward(
        id,
        json_str(body, "title", ""),
        json_str(body, "description", ""),
        json_str(body, "category", "lifestyle"),
        json_str(body, "icon", "gift"),
        json_int(body, "pointsCost", 100),
        json_int(body, "stock", 10),
        json_int(body, "sortOrder", 10),
      )
      let obj : Map[String, Json] = Map([])
      obj["reward"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }

    // PATCH/DELETE /api/rewards/:id
    if segs.length() == 3 && segs[0] == "api" && segs[1] == "rewards" {
      let rid = segs[2]
      if method_ is @http.Patch {
        require_admin(user)
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_reward(
          rid,
          if body.contains("title") {
            Some(json_str(body, "title", ""))
          } else {
            None
          },
          if body.contains("description") {
            Some(json_str(body, "description", ""))
          } else {
            None
          },
          if body.contains("category") {
            Some(json_str(body, "category", ""))
          } else {
            None
          },
          if body.contains("icon") {
            Some(json_str(body, "icon", ""))
          } else {
            None
          },
          if body.contains("pointsCost") {
            Some(json_int(body, "pointsCost", 100))
          } else {
            None
          },
          if body.contains("stock") {
            Some(json_int(body, "stock", 0))
          } else {
            None
          },
          if body.contains("isActive") {
            Some(json_bool(body, "isActive", true))
          } else {
            None
          },
          if body.contains("sortOrder") {
            Some(json_int(body, "sortOrder", 10))
          } else {
            None
          },
        )
        let obj : Map[String, Json] = Map([])
        obj["reward"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(obj))
        return
      }
      if method_ is @http.Delete {
        require_admin(user)
        drain_body(body_reader)
        self.store.delete_reward(rid)
        let obj : Map[String, Json] = Map([])
        obj["ok"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(obj))
        return
      }
    }

    // POST /api/rewards/:id/image (strict image whitelist anti-XSS upload)
    if segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "rewards" &&
      segs[3] == "image" &&
      method_ is @http.Post {
      require_admin(user)
      let rid = segs[2]
      if self.store.get_reward(rid) is None {
        drain_body(body_reader)
        raise @plugin_kit.NotFound("福利奖品不存在")
      }
      let ct = header_content_type(req.headers)
      let raw_bytes = @plugin_kit.read_body_bytes(
        body_reader,
        MAX_IMAGE_BYTES + 262_144,
      )
      let parts = @plugin_kit.parse_multipart(ct, raw_bytes)
      let file_part = match multipart_file_part(parts, ["file", "image"]) {
        Some(p) => p
        None => raise @plugin_kit.BadRequest("MISSING_FILE", "请上传图片文件")
      }
      let orig_name = file_part.filename.unwrap_or("reward.png")
      let validated = match
        @plugin_kit.validate_upload(
          orig_name,
          file_part.content_type,
          file_part.data,
          allowed_exts=["jpg", "jpeg", "png", "webp"],
          max_bytes=MAX_IMAGE_BYTES,
        ) {
        Ok(v) => v
        Err(err) => raise err
      }
      let stored_name = "reward_" + @plugin_kit.random_hex(8) + validated.ext
      let full_path = "\{self.config.uploads_dir}/\{stored_name}"
      @fs.write_file(full_path, file_part.data) catch {
        e =>
          raise @plugin_kit.Internal(
            "Failed to save reward image: \{@debug.to_string(e)}",
          )
      }
      let updated = self.store.set_reward_image(
        rid,
        stored_name,
        validated.content_type,
      )
      let token = self.downloads.create_file(
        validated.filename,
        full_path,
        mime=validated.content_type,
        inline=true,
      )
      let obj : Map[String, Json] = Map([])
      obj["reward"] = updated.to_json()
      obj["imageUrl"] = Json::string("/apps/kudos/api/downloads/\{token}")
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // GET /api/rewards/:id/image-url (60s one-time short link)
    if segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "rewards" &&
      segs[3] == "image-url" &&
      method_ is @http.Get {
      drain_body(body_reader)
      let rid = segs[2]
      let (item, stored_name) = match self.store.get_reward(rid) {
        Some(pair) => pair
        None => raise @plugin_kit.NotFound("福利奖品不存在")
      }
      if stored_name == "" {
        raise @plugin_kit.NotFound("该奖品尚未上传封面图片")
      }
      let full_path = "\{self.config.uploads_dir}/\{stored_name}"
      let token = self.downloads.create_file(
        stored_name,
        full_path,
        mime=if item.image_mime != "" { item.image_mime } else { "image/png" },
        inline=true,
      )
      let obj : Map[String, Json] = Map([])
      obj["url"] = Json::string("/apps/kudos/api/downloads/\{token}")
      obj["expiresInSeconds"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/rewards/:id/redeem
    if segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "rewards" &&
      segs[3] == "redeem" &&
      method_ is @http.Post {
      let rid = segs[2]
      let body = read_optional_json_object(body_reader)
      let quantity = json_int(body, "quantity", 1)
      let note = json_str(body, "note", json_str(body, "userNote", ""))
      let rd_id = "redeem-\{@plugin_kit.random_hex(8)}"
      let created = self.store.redeem_reward(rd_id, rid, user, quantity, note)
      self.notify_redemption_created(created, user.token)
      let wallet = self.store.get_user_wallet_summary(user.userid, user.is_admin)
      let obj : Map[String, Json] = Map([])
      obj["redemption"] = created.to_json()
      obj["wallet"] = wallet.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }

    // GET /api/redemptions
    if path == "/api/redemptions" && method_ is @http.Get {
      drain_body(body_reader)
      let scope = query.get("scope").unwrap_or("mine")
      let status = query.get("status").unwrap_or("all")
      let filter_uid = if scope == "all" && user.is_admin {
        0
      } else {
        user.userid
      }
      let items = self.store.list_redemptions(user_id=filter_uid, status~)
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items.map(fn(r) { r.to_json() }))
      obj["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/redemptions/:id/fulfill
    if segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "redemptions" &&
      segs[3] == "fulfill" &&
      method_ is @http.Post {
      require_admin(user)
      let rd_id = segs[2]
      let body = read_optional_json_object(body_reader)
      let voucher_code = json_str(body, "voucherCode", "")
      let admin_note = json_str(body, "adminNote", "")
      let updated = self.store.fulfill_redemption(
        rd_id, user, voucher_code, admin_note,
      )
      self.notify_redemption_fulfilled(updated, user.token)
      let obj : Map[String, Json] = Map([])
      obj["redemption"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/redemptions/:id/cancel
    if segs.length() == 4 &&
      segs[0] == "api" &&
      segs[1] == "redemptions" &&
      segs[3] == "cancel" &&
      method_ is @http.Post {
      let rd_id = segs[2]
      let body = read_optional_json_object(body_reader)
      let reason = json_str(body, "reason", json_str(body, "adminNote", ""))
      let updated = self.store.cancel_redemption(rd_id, user, reason)
      self.notify_redemption_cancelled(updated, user.token)
      let wallet = self.store.get_user_wallet_summary(user.userid, user.is_admin)
      let obj : Map[String, Json] = Map([])
      obj["redemption"] = updated.to_json()
      obj["wallet"] = wallet.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // GET /api/ledger
    if path == "/api/ledger" && method_ is @http.Get {
      drain_body(body_reader)
      let scope = query.get("scope").unwrap_or("mine")
      let filter_uid = if scope == "all" && user.is_admin {
        0
      } else {
        user.userid
      }
      let items = self.store.list_ledger(user_id=filter_uid)
      let obj : Map[String, Json] = Map([])
      obj["items"] = Json::array(items.map(fn(e) { e.to_json() }))
      obj["total"] = Json::number(items.length().to_double())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // POST /api/exports (60s one-time short link for dual-sheet .xlsx export)
    if path == "/api/exports" && method_ is @http.Post {
      let body = read_optional_json_object(body_reader, max_bytes=12 * 1024 * 1024)
      let raw_name = json_str(body, "filename", "kudos-export.xlsx")
      let filename = @plugin_kit.sanitize_filename(
        raw_name,
        fallback="kudos-export.xlsx",
      )
      let content_b64 = json_raw_str(body, "contentBase64", "")
      if content_b64 == "" {
        raise @plugin_kit.BadRequest("EMPTY_EXPORT", "导出文件内容不能为空")
      }
      let token = self.downloads.create_base64(
        filename,
        content_b64,
        mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        inline=false,
      )
      let obj : Map[String, Json] = Map([])
      obj["url"] = Json::string("/apps/kudos/api/downloads/\{token}")
      obj["filename"] = Json::string(filename)
      obj["expiresInSeconds"] = Json::number(60.0)
      @plugin_kit.send_json(conn, 201, Json::object(obj))
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "API 路径不存在: \{path}")
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever(
    (req, body_reader, conn) => self.handle_request(req, body_reader, conn),
    allow_failure=true,
  ) catch {
    e => println("HTTP server stopped: \{e}")
  }
}
