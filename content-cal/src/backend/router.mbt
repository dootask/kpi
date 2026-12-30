///|
/// Shared application state and HTTP router for the Content Cal MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  downloads : @plugin_kit.ShortLinkStore
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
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
  // 30-minute download/preview short-link TTL so image thumbnails stay valid during editing
  let downloads = @plugin_kit.ShortLinkStore::new(ttl_ms=1_800_000L)
  {
    config,
    store,
    auth,
    service_tokens,
    downloads,
    auth_hook: None,
    notify_hook: None,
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
  max_bytes~ : Int32 = 2 * 1024 * 1024,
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
  let resolved_nick = if nick == "" { "成员#\{u.userid}" } else { nick }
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
  if pathname == "/apps/content-cal/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/content-cal/api/") {
    return pathname[17:].to_owned()
  }
  pathname
}

///|
fn parse_save_content_input(body : Map[String, Json]) -> SaveContentInput {
  {
    title: json_str(body, "title", ""),
    status: json_str(body, "status", "idea"),
    priority: json_str(body, "priority", "medium"),
    channel_ids: json_str_array(body, "channelIds"),
    tags: json_str_array(body, "tags"),
    planned_at: json_str(body, "plannedAt", ""),
    summary: json_str(body, "summary", ""),
    body: json_str(body, "body", ""),
    writer_userid: json_int(body, "writerUserid", 0),
    writer_name: json_str(body, "writerName", ""),
    writer_avatar: json_str(body, "writerAvatar", ""),
    reviewer_userid: json_int(body, "reviewerUserid", 0),
    reviewer_name: json_str(body, "reviewerName", ""),
    reviewer_avatar: json_str(body, "reviewerAvatar", ""),
    owner_userid: json_int(body, "ownerUserid", 0),
    owner_name: json_str(body, "ownerName", ""),
    owner_avatar: json_str(body, "ownerAvatar", ""),
    parent_id: json_str(body, "parentId", ""),
    is_master: json_bool(body, "isMaster", false),
    campaign_id: json_str(body, "campaignId", ""),
  }
}

///|
fn parse_derive_targets(body : Map[String, Json]) -> Array[DeriveTargetInput] {
  let out : Array[DeriveTargetInput] = []
  match body.get("targets") {
    Some(Array(items)) =>
      for item in items {
        if item is Object(m) {
          out.push({
            channel_id: json_str(m, "channelId", ""),
            title_prefix: json_str(m, "titlePrefix", ""),
            title: json_str(m, "title", ""),
            planned_at: json_str(m, "plannedAt", ""),
            owner_userid: json_int(m, "ownerUserid", 0),
            owner_name: json_str(m, "ownerName", ""),
            owner_avatar: json_str(m, "ownerAvatar", ""),
          })
        }
      }
    _ => ()
  }
  out
}

///|
fn parse_save_template_input(body : Map[String, Json]) -> SaveTemplateInput {
  {
    name: json_str(body, "name", ""),
    category: json_str(body, "category", "general"),
    description: json_str(body, "description", ""),
    default_channel_ids: json_str_array(body, "defaultChannelIds"),
    default_tags: json_str_array(body, "defaultTags"),
    title_pattern: json_str(body, "titlePattern", ""),
    summary_template: json_str(body, "summaryTemplate", ""),
    body_template: json_str(body, "bodyTemplate", ""),
  }
}

///|
fn parse_save_sensitive_word_input(
  body : Map[String, Json],
) -> SaveSensitiveWordInput {
  {
    word: json_str(body, "word", ""),
    severity: json_str(body, "severity", "high"),
    category: json_str(body, "category", "brand"),
    suggestion: json_str(body, "suggestion", ""),
  }
}

///|
fn parse_save_campaign_input(body : Map[String, Json]) -> SaveCampaignInput {
  {
    name: json_str(body, "name", ""),
    description: json_str(body, "description", ""),
    start_date: json_str(body, "startDate", ""),
    end_date: json_str(body, "endDate", ""),
    target_count: json_int(body, "targetCount", 10),
    target_views: json_int(body, "targetViews", 50000),
    color: json_str(body, "color", "#2F7AE5"),
    owner_userid: json_int(body, "ownerUserid", 0),
    owner_name: json_str(body, "ownerName", ""),
    owner_avatar: json_str(body, "ownerAvatar", ""),
    status: json_str(body, "status", "active"),
  }
}

///|
fn parse_save_channel_input(body : Map[String, Json]) -> SaveChannelInput {
  {
    name: json_str(body, "name", ""),
    platform_type: json_str(body, "platformType", "custom"),
    color: json_str(body, "color", "#2F7AE5"),
    sort_order: json_int(body, "sortOrder", 0),
  }
}

///|
fn parse_save_share_input(body : Map[String, Json]) -> SaveShareInput {
  {
    title: json_str(body, "title", ""),
    description: json_str(body, "description", ""),
    enabled: json_bool(body, "enabled", true),
    passcode: json_str(body, "passcode", ""),
    channel_ids: json_str_array(body, "channelIds"),
    statuses: json_str_array(body, "statuses"),
  }
}

///|
async fn AppState::attachment_to_json_with_urls(
  self : AppState,
  att : AttachmentRecord,
) -> Json {
  let file_path = "\{self.config.uploads_dir}/\{att.stored_name}"
  let dl_token = self.downloads.create_file(
    att.filename,
    file_path,
    mime=att.content_type,
    inline=false,
  ) catch {
    _ => ""
  }
  let dl_url = if dl_token != "" {
    "/apps/content-cal/api/downloads/\{dl_token}"
  } else {
    ""
  }
  let preview_url = if att.is_image &&
    @plugin_kit.is_safe_inline_mime(att.content_type) {
    let pv_token = self.downloads.create_file(
      att.filename,
      file_path,
      mime=att.content_type,
      inline=true,
    ) catch {
      _ => ""
    }
    if pv_token != "" {
      "/apps/content-cal/api/downloads/\{pv_token}"
    } else {
      ""
    }
  } else {
    ""
  }
  att.to_json(preview_url~, download_url=dl_url)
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

  // Non-API routes -> static SPA with pre-compressed .br/.gz negotiation
  if !api_path.has_prefix("/api") {
    drain_body(body_reader)
    if req.meth != @http.Get && req.meth != @http.Head {
      send_err_code(conn, 405, "METHOD_NOT_ALLOWED", "不支持的请求方法")
      return
    }
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/content-cal",
      raw_path,
      req.meth == @http.Head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)

  try {
    // -------------------------------------------------------------------------
    // Public endpoints (no authentication required)
    // -------------------------------------------------------------------------

    // GET /api/health
    if req.meth == @http.Get && segs.length() == 2 && segs[1] == "health" {
      drain_body(body_reader)
      let obj : Map[String, Json] = Map([])
      obj["ok"] = Json::boolean(true)
      obj["service"] = Json::string("content-cal")
      obj["version"] = Json::string(self.config.version)
      obj["time"] = Json::string(@plugin_kit.now_iso())
      @plugin_kit.send_json(conn, 200, Json::object(obj))
      return
    }

    // GET|HEAD /api/downloads/:token (short-link asset preview/download)
    if (req.meth == @http.Get || req.meth == @http.Head) &&
      segs.length() == 3 &&
      segs[1] == "downloads" {
      drain_body(body_reader)
      let tok = @plugin_kit.url_decode(segs[2])
      self.downloads.serve(tok, conn, consume=false, is_head=req.meth == @http.Head)
      return
    }

    // GET /api/public/shares/:token (read-only public schedule page)
    if req.meth == @http.Get &&
      segs.length() == 4 &&
      segs[1] == "public" &&
      segs[2] == "shares" {
      drain_body(body_reader)
      let token = @plugin_kit.url_decode(segs[3])
      let share = match self.store.get_share_by_token(token) {
        Some(s) => s
        None => raise @plugin_kit.NotFound("排期分享链接不存在或已失效")
      }
      if !share.enabled {
        send_err_code(conn, 403, "SHARE_DISABLED", "该对外排期分享已关闭")
        return
      }
      if share.passcode != "" {
        let header_code = req.headers
          .get("x-share-passcode")
          .unwrap_or("")
          .trim()
          .to_owned()
        let query_code = query.get("passcode").unwrap_or("").trim().to_owned()
        let supplied = if header_code != "" { header_code } else { query_code }
        if supplied == "" {
          let gate : Map[String, Json] = Map([])
          gate["requiresPasscode"] = Json::boolean(true)
          gate["title"] = Json::string(share.title)
          gate["description"] = Json::string(share.description)
          @plugin_kit.send_json(conn, 200, Json::object(gate))
          return
        }
        if !@plugin_kit.constant_time_eq_str(supplied, share.passcode) {
          send_err_code(conn, 401, "INVALID_PASSCODE", "访问口令不正确")
          return
        }
      }

      let now = @plugin_kit.now_ms()
      let all_channels = self.store.list_channels()
      let visible_channels : Array[ChannelRecord] = if share.channel_ids.is_empty() {
        all_channels
      } else {
        let filtered : Array[ChannelRecord] = []
        for c in all_channels {
          if share.channel_ids.contains(c.id) {
            filtered.push(c)
          }
        }
        filtered
      }
      let month_q = query.get("month").unwrap_or("")
      let ch_q = query.get("channelId").unwrap_or("")
      let raw_items = self.store.list_contents(
        month=month_q,
        channel_id=ch_q,
        now_ms=now,
      )
      let allowed_statuses = if share.statuses.is_empty() {
        ["idea", "drafting", "review", "scheduled", "published"]
      } else {
        share.statuses
      }
      let pub_items : Array[Json] = []
      for item in raw_items {
        if !allowed_statuses.contains(item.status) {
          continue
        }
        if !share.channel_ids.is_empty() {
          let mut matched = false
          for cid in item.channel_ids {
            if share.channel_ids.contains(cid) {
              matched = true
              break
            }
          }
          if !matched {
            continue
          }
        }
        pub_items.push(item.to_public_json(now))
      }

      let resp : Map[String, Json] = Map([])
      resp["requiresPasscode"] = Json::boolean(false)
      let s_meta : Map[String, Json] = Map([])
      s_meta["token"] = Json::string(share.token)
      s_meta["title"] = Json::string(share.title)
      s_meta["description"] = Json::string(share.description)
      s_meta["channelIds"] = Json::array(
        share.channel_ids.map(fn(s) { Json::string(s) }),
      )
      resp["share"] = Json::object(s_meta)
      resp["channels"] = Json::array(visible_channels.map(fn(c) { c.to_json() }))
      resp["items"] = Json::array(pub_items)
      resp["serverTime"] = Json::number(now.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // -------------------------------------------------------------------------
    // Authenticated workspace endpoints
    // -------------------------------------------------------------------------
    let user = self.authenticate_request(req.headers)

    // GET /api/me
    if req.meth == @http.Get && segs.length() == 2 && segs[1] == "me" {
      drain_body(body_reader)
      let now = @plugin_kit.now_ms()
      let kpis = self.store.compute_kpis(now_ms=now)
      let channels = self.store.list_channels()
      let tags = self.store.list_tags()
      let shares = self.store.list_shares()
      let campaigns = self.store.list_campaigns()
      let templates = self.store.list_templates()
      let sensitive_words = self.store.list_sensitive_words()
      let out : Map[String, Json] = Map([])
      out["user"] = user.to_json()
      out["kpis"] = kpis.to_json()
      out["channels"] = Json::array(channels.map(fn(c) { c.to_json() }))
      out["tags"] = Json::array(tags.map(fn(t) { t.to_json() }))
      out["shares"] = Json::array(shares.map(fn(s) { s.to_json() }))
      out["campaigns"] = Json::array(campaigns.map(fn(c) { c.to_json() }))
      out["templates"] = Json::array(templates.map(fn(t) { t.to_json() }))
      out["sensitiveWords"] = Json::array(
        sensitive_words.map(fn(w) { w.to_json() }),
      )
      out["version"] = Json::string(self.config.version)
      out["serverTime"] = Json::number(now.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // Channels: GET|POST /api/channels, PUT|DELETE /api/channels/:id
    if segs.length() == 2 && segs[1] == "channels" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let out : Map[String, Json] = Map([])
        out["channels"] = Json::array(
          self.store.list_channels().map(fn(c) { c.to_json() }),
        )
        out["tags"] = Json::array(
          self.store.list_tags().map(fn(t) { t.to_json() }),
        )
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let ch = self.store.create_channel(parse_save_channel_input(body))
        let out : Map[String, Json] = Map([])
        out["channel"] = ch.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }
    }

    if segs.length() == 3 && segs[1] == "channels" {
      let ch_id = @plugin_kit.url_decode(segs[2])
      if req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let ch = self.store.update_channel(
          ch_id,
          parse_save_channel_input(body),
        )
        let out : Map[String, Json] = Map([])
        out["channel"] = ch.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        self.store.delete_channel(ch_id)
        let out : Map[String, Json] = Map([])
        out["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
    }

    // Tags: POST /api/tags, DELETE /api/tags/:id
    if req.meth == @http.Post && segs.length() == 2 && segs[1] == "tags" {
      let body = read_optional_json_object(body_reader)
      let tag = self.store.create_tag(
        json_str(body, "name", ""),
        json_str(body, "color", "#2F7AE5"),
      )
      let out : Map[String, Json] = Map([])
      out["tag"] = tag.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(out))
      return
    }
    if req.meth == @http.Delete && segs.length() == 3 && segs[1] == "tags" {
      drain_body(body_reader)
      self.store.delete_tag(@plugin_kit.url_decode(segs[2]))
      let out : Map[String, Json] = Map([])
      out["deleted"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // Contents list & create: GET|POST /api/contents
    if segs.length() == 2 && segs[1] == "contents" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let now = @plugin_kit.now_ms()
        let owner_uid = @string.parse_int(
          query.get("ownerUserid").unwrap_or("0"),
        ) catch {
          _ => 0
        }
        let writer_uid = @string.parse_int(
          query.get("writerUserid").unwrap_or("0"),
        ) catch {
          _ => 0
        }
        let overdue_flag = query.get("overdueOnly").unwrap_or("")
        let overdue_only = overdue_flag == "true" || overdue_flag == "1"
        let items = self.store.list_contents(
          status=query.get("status").unwrap_or("all"),
          channel_id=query.get("channelId").unwrap_or(""),
          campaign_id=query.get("campaignId").unwrap_or(""),
          parent_id=query.get("parentId").unwrap_or(""),
          owner_userid=owner_uid,
          writer_userid=writer_uid,
          tag=query.get("tag").unwrap_or(""),
          month=query.get("month").unwrap_or(""),
          overdue_only~,
          q=query.get("q").unwrap_or(""),
          now_ms=now,
        )
        let kpis = self.store.compute_kpis(now_ms=now)
        let out : Map[String, Json] = Map([])
        out["items"] = Json::array(items.map(fn(c) { c.to_json(now) }))
        out["kpis"] = kpis.to_json()
        out["serverTime"] = Json::number(now.to_double())
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_content(
          parse_save_content_input(body),
          user,
        )
        let now = @plugin_kit.now_ms()
        let out : Map[String, Json] = Map([])
        out["content"] = created.to_json(now)
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }
    }

    // Content detail & sub-resources: /api/contents/:id[/...]
    if segs.length() >= 3 && segs[1] == "contents" {
      let content_id = @plugin_kit.url_decode(segs[2])

      // GET|PUT|DELETE /api/contents/:id
      if segs.length() == 3 {
        if req.meth == @http.Get {
          drain_body(body_reader)
          let content = match self.store.get_content_by_id(content_id) {
            Some(c) => c
            None => raise @plugin_kit.NotFound("内容排期不存在")
          }
          let now = @plugin_kit.now_ms()
          let reviews = self.store.list_reviews_for(content_id)
          let atts = self.store.list_attachments_for(content_id)
          let children = self.store.list_children_for(content_id)
          let att_jsons : Array[Json] = []
          for a in atts {
            att_jsons.push(self.attachment_to_json_with_urls(a))
          }
          let out : Map[String, Json] = Map([])
          out["content"] = content.to_json(now)
          out["reviews"] = Json::array(reviews.map(fn(r) { r.to_json() }))
          out["attachments"] = Json::array(att_jsons)
          out["children"] = Json::array(children.map(fn(c) { c.to_json(now) }))
          out["familyMetrics"] = compute_family_metrics_json(content, children)
          if content.parent_id != "" {
            if self.store.get_content_by_id(content.parent_id) is Some(p) {
              let pobj : Map[String, Json] = Map([])
              pobj["id"] = Json::string(p.id)
              pobj["code"] = Json::string(p.code)
              pobj["title"] = Json::string(p.title)
              pobj["status"] = Json::string(p.status)
              out["parent"] = Json::object(pobj)
            }
          }
          @plugin_kit.send_json(conn, 200, Json::object(out))
          return
        }
        if req.meth == @http.Put {
          let body = read_optional_json_object(body_reader)
          let updated = self.store.update_content(
            content_id,
            parse_save_content_input(body),
          )
          let now = @plugin_kit.now_ms()
          let out : Map[String, Json] = Map([])
          out["content"] = updated.to_json(now)
          @plugin_kit.send_json(conn, 200, Json::object(out))
          return
        }
        if req.meth == @http.Delete {
          drain_body(body_reader)
          let atts = self.store.delete_content(content_id)
          for a in atts {
            let p = "\{self.config.uploads_dir}/\{a.stored_name}"
            @fs.remove(p) catch { _ => () }
          }
          let out : Map[String, Json] = Map([])
          out["deleted"] = Json::boolean(true)
          @plugin_kit.send_json(conn, 200, Json::object(out))
          return
        }
      }

      // POST /api/contents/:id/derive (multi-channel batch repurposing)
      if req.meth == @http.Post && segs.length() == 4 && segs[3] == "derive" {
        let body = read_optional_json_object(body_reader)
        let targets = parse_derive_targets(body)
        let copy_attachments = json_bool(body, "copyAttachments", true)
        let (master, derived) = self.store.derive_contents(
          content_id,
          targets,
          copy_attachments,
          self.config.uploads_dir,
          user,
        )
        let now = @plugin_kit.now_ms()
        let out : Map[String, Json] = Map([])
        out["master"] = master.to_json(now)
        out["derived"] = Json::array(derived.map(fn(c) { c.to_json(now) }))
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }

      // PATCH|POST /api/contents/:id/reschedule (calendar drag & quick reschedule)
      if (req.meth == @http.Patch || req.meth == @http.Post) &&
        segs.length() == 4 &&
        segs[3] == "reschedule" {
        let body = read_optional_json_object(body_reader)
        let planned_date = json_str(body, "plannedDate", "")
        let planned_at = json_str(body, "plannedAt", "")
        let delta_days = json_int(body, "deltaDays", 0)
        let updated = self.store.reschedule_content(
          content_id,
          planned_date,
          planned_at,
          delta_days,
          user,
        )
        let now = @plugin_kit.now_ms()
        let out : Map[String, Json] = Map([])
        out["content"] = updated.to_json(now)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/contents/:id/transition
      if req.meth == @http.Post &&
        segs.length() == 4 &&
        segs[3] == "transition" {
        let body = read_optional_json_object(body_reader)
        let action = json_str(body, "action", "")
        let target_status = json_str(body, "targetStatus", "")
        let comment = json_str(body, "comment", "")
        let (updated, rev) = self.store.transition_content(
          content_id,
          action,
          target_status,
          comment,
          user,
        )
        let now = @plugin_kit.now_ms()
        let out : Map[String, Json] = Map([])
        out["content"] = updated.to_json(now)
        out["review"] = rev.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/contents/:id/remind (manual one-click nudge)
      if req.meth == @http.Post && segs.length() == 4 && segs[3] == "remind" {
        let body = read_optional_json_object(body_reader)
        let note = json_str(body, "note", "")
        let item = match self.store.get_content_by_id(content_id) {
          Some(c) => c
          None => raise @plugin_kit.NotFound("内容排期不存在")
        }
        let now = @plugin_kit.now_ms()
        let delivered = self.dispatch_reminder_message(
          item,
          operator_token=Some(user.token),
          note~,
        )
        self.store.mark_overdue_reminded(content_id, now)
        let rev_msg = if note.trim().to_owned() != "" {
          "手动催办：\{note.trim().to_owned()}"
        } else if delivered {
          "手动催办：已向负责人发送站内提醒。"
        } else {
          "手动催办：已记录催办提醒（未配置消息推送时自动降级记录）。"
        }
        let rev = self.store.add_review_log(
          content_id,
          "remind",
          item.status,
          item.status,
          rev_msg,
          user.userid,
          user.nickname,
          user.avatar,
        )
        let updated = match self.store.get_content_by_id(content_id) {
          Some(c) => c
          None => item
        }
        let out : Map[String, Json] = Map([])
        out["delivered"] = Json::boolean(delivered)
        out["content"] = updated.to_json(now)
        out["review"] = rev.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/contents/:id/publish-links
      if req.meth == @http.Post &&
        segs.length() == 4 &&
        segs[3] == "publish-links" {
        let body = read_optional_json_object(body_reader)
        let input : UpsertPublishLinkInput = {
          id: json_str(body, "id", ""),
          channel_id: json_str(body, "channelId", ""),
          url: json_str(body, "url", ""),
          views: json_int(body, "views", 0),
          likes: json_int(body, "likes", 0),
          comments: json_int(body, "comments", 0),
          shares: json_int(body, "shares", 0),
          mark_published: json_bool(body, "markPublished", false),
        }
        let (link_rec, updated_content) = self.store.upsert_publish_link(
          content_id,
          input,
          user,
        )
        let now = @plugin_kit.now_ms()
        let out : Map[String, Json] = Map([])
        out["publishLink"] = link_rec.to_json()
        out["content"] = updated_content.to_json(now)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // DELETE /api/contents/:id/publish-links/:linkId
      if req.meth == @http.Delete &&
        segs.length() == 5 &&
        segs[3] == "publish-links" {
        drain_body(body_reader)
        let link_id = @plugin_kit.url_decode(segs[4])
        self.store.delete_publish_link(content_id, link_id)
        let out : Map[String, Json] = Map([])
        out["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/contents/:id/attachments (multipart upload validated via @plugin_kit.validate_upload)
      if req.meth == @http.Post &&
        segs.length() == 4 &&
        segs[3] == "attachments" {
        if self.store.get_content_by_id(content_id) is None {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("内容排期不存在")
        }
        let ctype = req.headers
          .get("content-type")
          .unwrap_or("")
        let raw_bytes = @plugin_kit.read_body_bytes(
          body_reader,
          @plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
        )
        let parts = @plugin_kit.parse_multipart(ctype, raw_bytes)
        let mut file_part : @plugin_kit.MultipartPart? = None
        for p in parts {
          if p.filename is Some(_) {
            file_part = Some(p)
            break
          }
        }
        let part = match file_part {
          Some(p) => p
          None => raise @plugin_kit.BadRequest("FILE_REQUIRED", "请选择要上传的素材文件")
        }
        let orig_name = part.filename.unwrap_or("asset.bin")
        let validated = match
          @plugin_kit.validate_upload(
            orig_name,
            part.content_type,
            part.data,
            allowed_exts=[
              ".jpg", ".jpeg", ".png", ".gif", ".webp", ".pdf", ".doc", ".docx",
              ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".md", ".csv", ".zip",
              ".mp4",
            ],
            max_bytes=@plugin_kit.DEFAULT_MAX_UPLOAD_BYTES,
          ) {
          Ok(v) => v
          Err(e) => raise e
        }
        let att_id = "att_\{@plugin_kit.random_hex(8)}"
        let stored_name = "\{att_id}\{validated.ext}"
        let storage_path = "\{self.config.uploads_dir}/\{stored_name}"
        @fs.write_file(storage_path, part.data) catch {
          e =>
            raise @plugin_kit.Internal(
              "保存素材文件失败: \{@debug.to_string(e)}",
            )
        }
        let att : AttachmentRecord = {
          id: att_id,
          content_id,
          filename: validated.filename,
          stored_name,
          content_type: validated.content_type,
          size: validated.size,
          is_image: is_image_upload(validated.ext, validated.content_type),
          uploaded_by: user.userid,
          uploaded_by_name: user.nickname,
          created_at: @plugin_kit.now_ms(),
        }
        self.store.save_attachment(att)
        let out : Map[String, Json] = Map([])
        out["attachment"] = self.attachment_to_json_with_urls(att)
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }

      // DELETE /api/contents/:id/attachments/:attId
      if req.meth == @http.Delete &&
        segs.length() == 5 &&
        segs[3] == "attachments" {
        drain_body(body_reader)
        let att_id = @plugin_kit.url_decode(segs[4])
        match self.store.delete_attachment(content_id, att_id) {
          Some(removed) => {
            let p = "\{self.config.uploads_dir}/\{removed.stored_name}"
            @fs.remove(p) catch { _ => () }
            let out : Map[String, Json] = Map([])
            out["deleted"] = Json::boolean(true)
            @plugin_kit.send_json(conn, 200, Json::object(out))
            return
          }
          None => raise @plugin_kit.NotFound("素材附件不存在")
        }
      }
    }

    // POST /api/overdue/scan
    if req.meth == @http.Post &&
      segs.length() == 3 &&
      segs[1] == "overdue" &&
      segs[2] == "scan" {
      drain_body(body_reader)
      let res = self.run_overdue_scan()
      @plugin_kit.send_json(conn, 200, res.to_json())
      return
    }

    // Templates: GET|POST /api/templates, PUT|DELETE /api/templates/:id
    if segs.length() == 2 && segs[1] == "templates" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let out : Map[String, Json] = Map([])
        out["templates"] = Json::array(
          self.store.list_templates().map(fn(t) { t.to_json() }),
        )
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_template(
          parse_save_template_input(body),
          user,
        )
        let out : Map[String, Json] = Map([])
        out["template"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }
    }
    if segs.length() == 3 && segs[1] == "templates" {
      let tpl_id = @plugin_kit.url_decode(segs[2])
      if req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_template(
          tpl_id,
          parse_save_template_input(body),
        )
        let out : Map[String, Json] = Map([])
        out["template"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        self.store.delete_template(tpl_id)
        let out : Map[String, Json] = Map([])
        out["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
    }

    // Sensitive Words: GET|POST /api/sensitive-words, PUT|DELETE /api/sensitive-words/:id
    if segs.length() == 2 && segs[1] == "sensitive-words" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let out : Map[String, Json] = Map([])
        out["words"] = Json::array(
          self.store.list_sensitive_words().map(fn(w) { w.to_json() }),
        )
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_sensitive_word(
          parse_save_sensitive_word_input(body),
          user,
        )
        let out : Map[String, Json] = Map([])
        out["word"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }
    }
    if segs.length() == 3 && segs[1] == "sensitive-words" {
      let wid = @plugin_kit.url_decode(segs[2])
      if req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_sensitive_word(
          wid,
          parse_save_sensitive_word_input(body),
        )
        let out : Map[String, Json] = Map([])
        out["word"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        self.store.delete_sensitive_word(wid)
        let out : Map[String, Json] = Map([])
        out["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
    }

    // POST /api/compliance/check
    if req.meth == @http.Post &&
      segs.length() == 3 &&
      segs[1] == "compliance" &&
      segs[2] == "check" {
      let body = read_optional_json_object(body_reader)
      let res = self.store.check_compliance(
        json_str(body, "title", ""),
        json_str(body, "summary", ""),
        json_str(body, "body", ""),
      )
      @plugin_kit.send_json(conn, 200, res.to_json())
      return
    }

    // Campaigns: GET|POST /api/campaigns, PUT|DELETE /api/campaigns/:id
    if segs.length() == 2 && segs[1] == "campaigns" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let out : Map[String, Json] = Map([])
        out["campaigns"] = Json::array(
          self.store.list_campaigns().map(fn(c) { c.to_json() }),
        )
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_campaign(
          parse_save_campaign_input(body),
          user,
        )
        let out : Map[String, Json] = Map([])
        out["campaign"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }
    }
    if segs.length() == 3 && segs[1] == "campaigns" {
      let cmp_id = @plugin_kit.url_decode(segs[2])
      if req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_campaign(
          cmp_id,
          parse_save_campaign_input(body),
        )
        let out : Map[String, Json] = Map([])
        out["campaign"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        self.store.delete_campaign(cmp_id)
        let out : Map[String, Json] = Map([])
        out["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
    }

    // GET /api/analytics
    if req.meth == @http.Get && segs.length() == 2 && segs[1] == "analytics" {
      drain_body(body_reader)
      let months_cnt = @string.parse_int(query.get("months").unwrap_or("6")) catch {
        _ => 6
      }
      let month_filter = query.get("month").unwrap_or("")
      let range_filter = query.get("range").unwrap_or("180d")
      let data = self.store.build_analytics_json(
        months_count=months_cnt,
        month_filter~,
        range_filter~,
      )
      @plugin_kit.send_json(conn, 200, data)
      return
    }

    // GET /api/analytics/export.csv
    if req.meth == @http.Get &&
      segs.length() == 3 &&
      segs[1] == "analytics" &&
      segs[2] == "export.csv" {
      drain_body(body_reader)
      let month_filter = query.get("month").unwrap_or("")
      let range_filter = query.get("range").unwrap_or("all")
      let csv_body = self.store.export_csv(month_filter~, range_filter~)
      let bom_csv = "\u{FEFF}\{csv_body}"
      let payload = @utf8.encode(bom_csv)
      let filename = if month_filter != "" {
        @plugin_kit.sanitize_filename(
          "content-cal-\{month_filter}.csv",
          fallback="content-cal.csv",
        )
      } else if range_filter != "" && range_filter != "all" {
        @plugin_kit.sanitize_filename(
          "content-cal-\{range_filter}.csv",
          fallback="content-cal.csv",
        )
      } else {
        "content-cal-report.csv"
      }
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra["Content-Disposition"] = @plugin_kit.content_disposition_header(
        "attachment",
        filename,
      )
      extra["Cache-Control"] = "no-store"
      @plugin_kit.send_bytes(
        conn,
        200,
        payload,
        content_type="text/csv; charset=utf-8",
        extra_headers=extra,
      )
      return
    }

    // Shares: GET|POST /api/shares, PUT|DELETE /api/shares/:id
    if segs.length() == 2 && segs[1] == "shares" {
      if req.meth == @http.Get {
        drain_body(body_reader)
        let out : Map[String, Json] = Map([])
        out["shares"] = Json::array(
          self.store.list_shares().map(fn(s) { s.to_json() }),
        )
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Post {
        let body = read_optional_json_object(body_reader)
        let created = self.store.create_share(
          parse_save_share_input(body),
          user,
        )
        let out : Map[String, Json] = Map([])
        out["share"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }
    }

    if segs.length() == 3 && segs[1] == "shares" {
      let share_id = @plugin_kit.url_decode(segs[2])
      if req.meth == @http.Put {
        let body = read_optional_json_object(body_reader)
        let updated = self.store.update_share(
          share_id,
          parse_save_share_input(body),
        )
        let out : Map[String, Json] = Map([])
        out["share"] = updated.to_json()
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
      if req.meth == @http.Delete {
        drain_body(body_reader)
        self.store.delete_share(share_id)
        let out : Map[String, Json] = Map([])
        out["deleted"] = Json::boolean(true)
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }
    }

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Contract 1.5)
    if req.meth == @http.Get &&
      segs.length() == 2 &&
      segs[1] == "unified-search" {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
        _ => query.get("q").unwrap_or("").trim().to_owned()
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
        let kw = raw_term.to_lower()
        let now = @plugin_kit.now_ms()
        let channels = self.store.list_channels()
        let channel_names : Map[String, String] = Map([])
        for ch in channels {
          channel_names[ch.id] = ch.name
        }
        let campaigns = self.store.list_campaigns()
        let campaign_names : Map[String, String] = Map([])
        for cmp in campaigns {
          campaign_names[cmp.id] = cmp.name
        }

        let all_candidates : Array[Json] = []
        let contents = self.store.list_contents(now_ms=now)
        for item in contents {
          let mut ch_text = ""
          let mut first_ch_name = ""
          for cid in item.channel_ids {
            match channel_names.get(cid) {
              Some(cname) => {
                if first_ch_name == "" {
                  first_ch_name = cname
                }
                ch_text = "\{ch_text} \{cname}"
              }
              None => ()
            }
          }
          let cmp_name = campaign_names.get(item.campaign_id).unwrap_or("")
          let mut tags_text = ""
          for tg in item.tags {
            tags_text = "\{tags_text} \{tg}"
          }
          let hit = item.title.to_lower().contains(kw) ||
            item.code.to_lower().contains(kw) ||
            item.summary.to_lower().contains(kw) ||
            item.body.to_lower().contains(kw) ||
            item.owner_name.to_lower().contains(kw) ||
            item.writer_name.to_lower().contains(kw) ||
            item.reviewer_name.to_lower().contains(kw) ||
            item.planned_at.to_lower().contains(kw) ||
            tags_text.to_lower().contains(kw) ||
            ch_text.to_lower().contains(kw) ||
            cmp_name.to_lower().contains(kw)
          if !hit {
            continue
          }

          let tags : Array[Json] = []
          let (st_label, st_tone) = content_status_tag(item.status, is_en)
          let t1 : Map[String, Json] = Map([])
          t1["name"] = Json::string(st_label)
          t1["tone"] = Json::string(st_tone)
          tags.push(Json::object(t1))

          if is_content_overdue(item.status, item.planned_ts, now) {
            let t2 : Map[String, Json] = Map([])
            t2["name"] = Json::string(if is_en { "Overdue" } else { "已逾期" })
            t2["tone"] = Json::string("danger")
            tags.push(Json::object(t2))
          }
          if tags.length() < 3 && first_ch_name != "" {
            let t_ch : Map[String, Json] = Map([])
            t_ch["name"] = Json::string(first_ch_name)
            t_ch["tone"] = Json::string("info")
            tags.push(Json::object(t_ch))
          }
          if tags.length() < 3 && item.code != "" {
            let t_code : Map[String, Json] = Map([])
            t_code["name"] = Json::string(item.code)
            t_code["tone"] = Json::string("muted")
            tags.push(Json::object(t_code))
          }

          let raw_desc = if item.summary.trim().to_owned() != "" {
            item.summary
          } else if item.body.trim().to_owned() != "" {
            item.body
          } else if item.planned_at != "" {
            "\{item.code} · \{item.planned_at}"
          } else {
            item.code
          }
          let open_query : Map[String, Json] = Map([])
          open_query["content_id"] = Json::string(item.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(item.id)
          entry["title"] = Json::string(item.title)
          entry["desc"] = Json::string(clean_search_snippet(raw_desc, 140))
          entry["activity"] = Json::string(format_activity_ts(item.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_candidates.push(Json::object(entry))
        }

        for cmp in campaigns {
          let hit = cmp.name.to_lower().contains(kw) ||
            cmp.description.to_lower().contains(kw) ||
            cmp.owner_name.to_lower().contains(kw) ||
            cmp.start_date.to_lower().contains(kw) ||
            cmp.end_date.to_lower().contains(kw)
          if !hit {
            continue
          }

          let tags : Array[Json] = []
          let t1 : Map[String, Json] = Map([])
          t1["name"] = Json::string(if is_en { "Campaign" } else { "营销战役" })
          t1["tone"] = Json::string("info")
          tags.push(Json::object(t1))

          let (st_label, st_tone) = campaign_status_tag(cmp.status, is_en)
          let t2 : Map[String, Json] = Map([])
          t2["name"] = Json::string(st_label)
          t2["tone"] = Json::string(st_tone)
          tags.push(Json::object(t2))

          let raw_desc = if cmp.description.trim().to_owned() != "" {
            cmp.description
          } else if cmp.start_date != "" || cmp.end_date != "" {
            "\{cmp.start_date} ~ \{cmp.end_date}"
          } else {
            ""
          }
          let open_query : Map[String, Json] = Map([])
          open_query["campaign_id"] = Json::string(cmp.id)
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string(cmp.id)
          entry["title"] = Json::string(cmp.name)
          entry["desc"] = Json::string(clean_search_snippet(raw_desc, 140))
          entry["activity"] = Json::string(format_activity_ts(cmp.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_candidates.push(Json::object(entry))
        }

        let total = all_candidates.length()
        if offset < total {
          let end_idx = if offset + limit < total {
            offset + limit
          } else {
            total
          }
          has_more = total > offset + limit
          for i = offset; i < end_idx; i = i + 1 {
            entries.push(all_candidates[i])
          }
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
      return
    }

    drain_body(body_reader)
    send_err_code(conn, 404, "NOT_FOUND", "接口不存在")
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
fn format_activity_ts(ms : Int64) -> String {
  if ms <= 0L {
    return ""
  }
  let dt = @plugin_kit.unix_ms_to_datetime(ms)
  "\{dt.year}-\{pad2(dt.month)}-\{pad2(dt.day)} \{pad2(dt.hour)}:\{pad2(dt.minute)}:\{pad2(dt.second)}"
}

///|
fn clean_search_snippet(raw : String, max_chars : Int) -> String {
  let buf = StringBuilder()
  let mut count = 0
  let mut prev_space = true
  let mut truncated = false
  for ch in raw {
    let is_ws = ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
    if is_ws {
      if !prev_space && count < max_chars {
        buf.write_char(' ')
        count += 1
        prev_space = true
      }
    } else {
      if count >= max_chars {
        truncated = true
        break
      }
      buf.write_char(ch)
      count += 1
      prev_space = false
    }
  }
  let out = buf.to_string().trim().to_owned()
  if truncated && out != "" {
    "\{out}..."
  } else {
    out
  }
}

///|
fn content_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "idea" => (if is_en { "Idea" } else { "选题" }, "muted")
    "drafting" => (if is_en { "Drafting" } else { "撰稿中" }, "info")
    "review" => (if is_en { "In Review" } else { "待审核" }, "warning")
    "scheduled" => (if is_en { "Scheduled" } else { "待发布" }, "info")
    "published" => (if is_en { "Published" } else { "已发布" }, "success")
    "archived" => (if is_en { "Archived" } else { "已归档" }, "muted")
    _ => (if is_en { "Scheduled" } else { "排期" }, "muted")
  }
}

///|
fn campaign_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "planning" => (if is_en { "Planning" } else { "筹备中" }, "muted")
    "active" => (if is_en { "Active" } else { "进行中" }, "success")
    "completed" => (if is_en { "Completed" } else { "已完成" }, "muted")
    _ => (if is_en { "Active" } else { "进行中" }, "info")
  }
}

///|
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    _ => ()
  }
}
