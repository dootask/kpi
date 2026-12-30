///|
/// Shared application state and HTTP router for the Polls & Scheduling MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  downloads : @plugin_kit.ShortLinkStore
  user_dept_cache : Map[Int32, String]
  mut auth_hook : ((String) -> AuthUser?)?
  mut group_push_hook : ((Int32, String) -> (Bool, String))?
  mut remind_hook : ((Int32, String) -> Bool)?
  mut dept_hook : ((Int32) -> String)?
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
    user_dept_cache: Map([]),
    auth_hook: None,
    group_push_hook: None,
    remind_hook: None,
    dept_hook: None,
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
pub fn AppState::set_group_push_hook(
  self : AppState,
  hook : ((Int32, String) -> (Bool, String))?,
) -> Unit {
  self.group_push_hook = hook
}

///|
pub fn AppState::set_remind_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.remind_hook = hook
}

///|
pub fn AppState::set_dept_hook(
  self : AppState,
  hook : ((Int32) -> String)?,
) -> Unit {
  self.dept_hook = hook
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
  max_bytes~ : Int32 = 1 * 1024 * 1024,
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
    _ => raise @plugin_kit.BadRequest("INVALID_JSON", "请求体必须为合法 JSON")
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
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/polls/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/polls/api/") {
    return pathname[11:].to_owned()
  }
  pathname
}

///|
fn can_manage_poll(poll : PollRecord, user : AuthUser) -> Bool {
  user.is_admin || (user.userid > 0 && poll.created_by == user.userid)
}

///|
fn require_poll_manager(
  poll : PollRecord,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !can_manage_poll(poll, user) {
    raise @plugin_kit.Forbidden("仅发起人或管理员可执行该操作")
  }
}

///|
fn extract_client_ip(headers : Map[@http.CaseInsensitiveString, String]) -> String {
  match headers.get(@http.CaseInsensitiveString("X-Real-IP")) {
    Some(v) if v.trim().to_owned() != "" => return v.trim().to_owned()
    _ => ()
  }
  match headers.get(@http.CaseInsensitiveString("X-Forwarded-For")) {
    Some(v) if v.trim().to_owned() != "" => {
      let trimmed = v.trim().to_owned()
      let parts = trimmed.split(",").collect()
      if parts.length() > 0 {
        return parts[0].trim().to_owned()
      }
      return trimmed
    }
    _ => ()
  }
  "direct"
}

///|
fn compute_guest_keys(
  poll_id : String,
  guest_id : String,
  client_fp_raw : String,
  headers : Map[@http.CaseInsensitiveString, String],
) -> (String, String) {
  let ip = extract_client_ip(headers)
  let ua = headers
    .get(@http.CaseInsensitiveString("User-Agent"))
    .unwrap_or("")
    .trim()
    .to_owned()
  let clean_gid = guest_id.trim().to_owned()
  let clean_fp = client_fp_raw.trim().to_owned()

  let key_source = if clean_gid != "" {
    "gid:\{poll_id}:\{clean_gid}"
  } else if clean_fp != "" {
    "fp:\{poll_id}:\{clean_fp}"
  } else {
    "ipua:\{poll_id}:\{ip}:\{ua}"
  }
  let key_hash = @plugin_kit.sha256_hex(@utf8.encode(key_source))
  let voter_key = "g:" + key_hash[:24].to_owned()

  let fp_source = if clean_fp != "" {
    "cfp:\{poll_id}:\{clean_fp}"
  } else {
    "net:\{poll_id}:\{ip}:\{ua}"
  }
  let fp_hash = @plugin_kit.sha256_hex(@utf8.encode(fp_source))
  let fingerprint = fp_hash[:24].to_owned()
  (voter_key, fingerprint)
}

///|
fn find_confirmed_slot(
  poll : PollRecord,
  options : Array[PollOption],
) -> PollOption raise @plugin_kit.ApiFail {
  if poll.poll_type != "schedule" {
    raise @plugin_kit.BadRequest(
      "NOT_SCHEDULE_POLL",
      "仅约时矩阵类型支持导出 .ics 日历文件",
    )
  }
  if poll.confirmed_option_id == "" {
    raise @plugin_kit.BadRequest(
      "SLOT_NOT_CONFIRMED",
      "请先锁定最终会议时段后再导出日历邀请",
    )
  }
  for o in options {
    if o.id == poll.confirmed_option_id {
      return o
    }
  }
  raise @plugin_kit.NotFound("已锁定的会议时段不存在")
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

  // Non-API routes -> static SPA with zero-CPU .br/.gz negotiation & history fallback
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    match req.meth {
      @http.Get =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/polls",
          raw_pathname,
          false,
          req.headers,
          conn,
        )
      @http.Head =>
        @plugin_kit.serve_static_with_headers(
          self.config.static_dir,
          "/apps/polls",
          raw_pathname,
          true,
          req.headers,
          conn,
        )
      _ =>
        send_err(conn, @plugin_kit.BadRequest("METHOD_NOT_ALLOWED", "不支持的请求方法"))
    }
    return
  }

  let sub = if api_path == "/api" { "" } else { api_path[5:].to_owned() }
  let segs = @plugin_kit.split_path_segments(sub)

  // ---- Public unauthenticated endpoints ----
  // GET /api/health
  if req.meth == @http.Get && segs.length() == 1 && segs[0] == "health" {
    drain_body(body_reader)
    let jm = self.store.journal_mode() catch { _ => "unknown" }
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("polls")
    obj["version"] = Json::string(self.config.version)
    obj["journalMode"] = Json::string(jm)
    obj["time"] = Json::string(@plugin_kit.now_iso())
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  // GET/HEAD /api/downloads/:token (60s one-time download short link for CSV / ICS)
  if (req.meth == @http.Get || req.meth == @http.Head) &&
    segs.length() == 2 &&
    segs[0] == "downloads" {
    drain_body(body_reader)
    let token = segs[1]
    self.downloads.serve(
      token,
      conn,
      consume=req.meth == @http.Get,
      is_head=req.meth == @http.Head,
    )
    return
  }

  // Public poll endpoints:
  // GET  /api/public/polls/:token
  // POST /api/public/polls/:token/vote
  // GET  /api/public/polls/:token/calendar.ics
  if segs.length() >= 3 && segs[0] == "public" && segs[1] == "polls" {
    try {
      self.dispatch_public_poll(req, segs, query, body_reader, conn)
    } catch {
      e => send_err(conn, @plugin_kit.to_api_fail(e))
    }
    return
  }

  // ---- All remaining /api/* endpoints require valid Bearer token ----
  let user = self.authenticate_request(req.headers) catch {
    e => {
      drain_body(body_reader)
      send_err(conn, e)
      return
    }
  }

  try {
    self.dispatch_authenticated(req, sub, segs, query, user, body_reader, conn)
  } catch {
    e => send_err(conn, @plugin_kit.to_api_fail(e))
  }
}

///|
async fn AppState::dispatch_public_poll(
  self : AppState,
  req : @http.Request,
  segs : Array[String],
  query : Map[String, String],
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit raise {
  let token = @plugin_kit.url_decode(segs[2]).trim().to_owned()
  let poll = match self.store.get_poll_by_share_token(token) {
    Some(p) if p.public_enabled => p
    _ => {
      drain_body(body_reader)
      raise @plugin_kit.NotFound("公开链接无效或已关闭")
    }
  }

  // GET /api/public/polls/:token/calendar.ics
  if req.meth == @http.Get && segs.length() == 4 && segs[3] == "calendar.ics" {
    drain_body(body_reader)
    let options = self.store.list_poll_options(poll.id)
    let slot = find_confirmed_slot(poll, options)
    let ics = build_confirmed_slot_ics(poll, slot, @plugin_kit.now_ms())
    let fname = @plugin_kit.sanitize_filename(poll.title, fallback="meeting") +
      ".ics"
    let extra : Map[@http.CaseInsensitiveString, String] = Map([])
    extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
      "attachment", fname,
    )
    @plugin_kit.send_bytes(
      conn,
      200,
      @utf8.encode(ics),
      content_type="text/calendar; charset=utf-8",
      extra_headers=extra,
    )
    return
  }

  // GET /api/public/polls/:token
  if req.meth == @http.Get && segs.length() == 3 {
    drain_body(body_reader)
    let guest_id = match
      req.headers.get(@http.CaseInsensitiveString("X-Poll-Guest-Id")) {
      Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
      _ => query.get("guestId").unwrap_or("").trim().to_owned()
    }
    let client_fp = match
      req.headers.get(@http.CaseInsensitiveString("X-Poll-Fingerprint")) {
      Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
      _ => query.get("fingerprint").unwrap_or("").trim().to_owned()
    }
    let now = @plugin_kit.now_ms()
    let options = self.store.list_poll_options(poll.id)
    let votes = self.store.list_poll_votes(poll.id)
    let my_vote : VoteRecord? = if guest_id != "" || client_fp != "" {
      let (vkey, _) = compute_guest_keys(
        poll.id,
        guest_id,
        client_fp,
        req.headers,
      )
      self.store.get_vote_by_key(poll.id, vkey)
    } else {
      None
    }
    let detail = poll_detail_to_json(
      poll,
      options,
      votes,
      now,
      my_vote,
      false,
      include_share_token=true,
    )
    let resp : Map[String, Json] = Map([])
    resp["poll"] = detail
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // POST /api/public/polls/:token/vote
  if req.meth == @http.Post && segs.length() == 4 && segs[3] == "vote" {
    if poll.public_mode != "vote" {
      drain_body(body_reader)
      raise @plugin_kit.Forbidden("该公开链接当前为仅查看模式，暂不支持外部投票")
    }
    let now = @plugin_kit.now_ms()
    if effective_poll_status(poll, now) != "open" {
      drain_body(body_reader)
      raise @plugin_kit.Conflict("POLL_CLOSED", "该投票已截止或结束，无法继续提交")
    }
    let body = read_optional_json_object(body_reader)
    let guest_name = json_str(body, "guestName", "").trim().to_owned()
    if guest_name == "" {
      raise @plugin_kit.BadRequest("MISSING_GUEST_NAME", "请填写您的姓名或称呼后再提交")
    }
    if guest_name.length() > 40 {
      raise @plugin_kit.BadRequest("GUEST_NAME_TOO_LONG", "姓名长度不能超过 40 个字符")
    }
    let guest_id = match json_str(body, "guestId", "").trim().to_owned() {
      "" =>
        req.headers
        .get(@http.CaseInsensitiveString("X-Poll-Guest-Id"))
        .unwrap_or("")
        .trim()
        .to_owned()
      v => v
    }
    let client_fp = match json_str(body, "fingerprint", "").trim().to_owned() {
      "" =>
        req.headers
        .get(@http.CaseInsensitiveString("X-Poll-Fingerprint"))
        .unwrap_or("")
        .trim()
        .to_owned()
      v => v
    }

    let options = self.store.list_poll_options(poll.id)
    let vote_input = parse_and_validate_vote(poll, options, body)
    let (voter_key, fingerprint) = compute_guest_keys(
      poll.id,
      guest_id,
      client_fp,
      req.headers,
    )

    let existing_self = self.store.get_vote_by_key(poll.id, voter_key)
    if existing_self is Some(_) && !poll.allow_change_vote {
      raise @plugin_kit.Conflict("ALREADY_VOTED", "您已参与过本次投票，不可重复提交")
    }
    if existing_self is None {
      match
        self.store.find_other_vote_by_fingerprint(
          poll.id,
          fingerprint,
          voter_key,
        ) {
        Some(_) =>
          raise @plugin_kit.Conflict(
            "DUPLICATE_FINGERPRINT",
            "检测到同设备/访客已参与投票，请勿重复刷票",
          )
        None => ()
      }
    }

    let saved = self.store.upsert_vote(
      poll.id,
      voter_key,
      "guest",
      0,
      guest_name,
      "",
      "外部访客",
      fingerprint,
      vote_input,
    )
    let updated_votes = self.store.list_poll_votes(poll.id)
    let detail = poll_detail_to_json(
      poll,
      options,
      updated_votes,
      @plugin_kit.now_ms(),
      Some(saved),
      false,
      include_share_token=true,
    )
    let resp : Map[String, Json] = Map([])
    resp["poll"] = detail
    resp["myVote"] = saved.to_my_vote_json()
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("公开接口不存在")
}

///|
async fn AppState::dispatch_authenticated(
  self : AppState,
  req : @http.Request,
  sub : String,
  segs : Array[String],
  query : Map[String, String],
  user : AuthUser,
  body_reader : &@io.Reader,
  conn : @http.ServerConnection,
) -> Unit raise {
  let meth = req.meth

  // ---- GET /api/me ----
  if meth == @http.Get && segs.length() == 1 && segs[0] == "me" {
    drain_body(body_reader)
    let now = @plugin_kit.now_ms()
    let all_polls = self.store.list_polls()
    let mut open_count : Int32 = 0
    let mut mine_count : Int32 = 0
    let mut voted_count : Int32 = 0
    let my_vkey = "u:\{user.userid}"
    for p in all_polls {
      if effective_poll_status(p, now) == "open" {
        open_count += 1
      }
      if p.created_by == user.userid {
        mine_count += 1
      }
      if self.store.get_vote_by_key(p.id, my_vkey) is Some(_) {
        voted_count += 1
      }
    }
    let counts : Map[String, Json] = Map([])
    counts["total"] = Json::number(all_polls.length().to_double())
    counts["open"] = Json::number(open_count.to_double())
    counts["mine"] = Json::number(mine_count.to_double())
    counts["participated"] = Json::number(voted_count.to_double())
    let resp : Map[String, Json] = Map([])
    resp["user"] = user.to_json()
    resp["counts"] = Json::object(counts)
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ---- GET /api/dialogs ----
  if meth == @http.Get && segs.length() == 1 && segs[0] == "dialogs" {
    drain_body(body_reader)
    let items = self.list_group_dialogs(user)
    let resp : Map[String, Json] = Map([])
    resp["items"] = Json::array(items.map(d => d.to_json()))
    @plugin_kit.send_json(conn, 200, Json::object(resp))
    return
  }

  // ---- /api/templates (5 built-in + persisted custom templates) ----
  if segs.length() >= 1 && segs[0] == "templates" {
    // GET /api/templates
    if meth == @http.Get && segs.length() == 1 {
      drain_body(body_reader)
      let builtins = builtin_poll_templates(@plugin_kit.now_ms())
      let customs = self.store.list_custom_templates()
      let all : Array[Json] = []
      for b in builtins {
        all.push(b.to_json())
      }
      for c in customs {
        all.push(c.to_json())
      }
      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(all)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/templates (create directly or from sourcePollId)
    if meth == @http.Post && segs.length() == 1 {
      let body = read_optional_json_object(body_reader)
      let source_poll_id = json_str(body, "sourcePollId", "").trim().to_owned()
      if source_poll_id != "" {
        let poll = match self.store.get_poll(source_poll_id) {
          Some(p) => p
          None => raise @plugin_kit.NotFound("源投票不存在")
        }
        let opts = self.store.list_poll_options(poll.id)
        let tpl_name = match json_str(body, "name", "").trim().to_owned() {
          "" => poll.title
          v => v
        }
        if tpl_name.length() > 100 {
          raise @plugin_kit.BadRequest("NAME_TOO_LONG", "模板名称不能超过 100 个字符")
        }
        let tpl_desc = match json_str(body, "description", "").trim().to_owned() {
          "" => poll.description
          v => v
        }
        let opt_inputs = opts.map(o => {
          id: "",
          label: o.label,
          description: o.description,
          slot_date: o.slot_date,
          start_time: o.start_time,
          end_time: o.end_time,
        })
        let created = self.store.create_custom_template(
          tpl_name,
          tpl_desc,
          poll.poll_type,
          poll.anonymous,
          poll.result_visibility,
          poll.allow_change_vote,
          poll.allow_add_option,
          poll.min_choices,
          poll.max_choices,
          opt_inputs,
          user,
        )
        let resp : Map[String, Json] = Map([])
        resp["template"] = created.to_json()
        @plugin_kit.send_json(conn, 201, Json::object(resp))
        return
      }

      // Direct template creation
      let tpl_name = json_str(body, "name", json_str(body, "title", ""))
        .trim()
        .to_owned()
      if tpl_name == "" {
        raise @plugin_kit.BadRequest("MISSING_NAME", "模板名称不能为空")
      }
      if tpl_name.length() > 100 {
        raise @plugin_kit.BadRequest("NAME_TOO_LONG", "模板名称不能超过 100 个字符")
      }
      let patched : Map[String, Json] = Map([])
      body.each((k, v) => patched[k] = v)
      patched["title"] = Json::string(tpl_name)
      let parsed = parse_create_poll_input(patched)
      let created = self.store.create_custom_template(
        tpl_name,
        parsed.description,
        parsed.poll_type,
        parsed.anonymous,
        parsed.result_visibility,
        parsed.allow_change_vote,
        parsed.allow_add_option,
        parsed.min_choices,
        parsed.max_choices,
        parsed.options,
        user,
      )
      let resp : Map[String, Json] = Map([])
      resp["template"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }

    // DELETE /api/templates/:id
    if meth == @http.Delete && segs.length() == 2 {
      drain_body(body_reader)
      let tid = @plugin_kit.url_decode(segs[1])
      if tid.has_prefix("tpl_builtin_") {
        raise @plugin_kit.Forbidden("系统预置模板不可删除")
      }
      let tpl = match self.store.get_custom_template(tid) {
        Some(t) => t
        None => raise @plugin_kit.NotFound("模板不存在")
      }
      if !user.is_admin && tpl.created_by != user.userid {
        raise @plugin_kit.Forbidden("仅模板创建人或管理员可删除该模板")
      }
      let ok = self.store.delete_custom_template(tid)
      let resp : Map[String, Json] = Map([])
      resp["ok"] = Json::boolean(ok)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }
  }

  // ---- /api/polls ----
  if segs.length() >= 1 && segs[0] == "polls" {
    // GET /api/polls
    if meth == @http.Get && segs.length() == 1 {
      drain_body(body_reader)
      let scope = query.get("scope").unwrap_or("all").trim().to_owned().to_lower()
      let poll_type = query
        .get("pollType")
        .unwrap_or("all")
        .trim()
        .to_owned()
        .to_lower()
      let status_filter = query
        .get("status")
        .unwrap_or("all")
        .trim()
        .to_owned()
        .to_lower()
      let kw = query.get("q").unwrap_or("").trim().to_owned().to_lower()
      let now = @plugin_kit.now_ms()
      let my_vkey = "u:\{user.userid}"

      let polls = self.store.list_polls()
      let items : Array[Json] = []
      let mut cnt_all : Int32 = 0
      let mut cnt_open : Int32 = 0
      let mut cnt_mine : Int32 = 0
      let mut cnt_participated : Int32 = 0

      for p in polls {
        let eff_status = effective_poll_status(p, now)
        let options = self.store.list_poll_options(p.id)
        let votes = self.store.list_poll_votes(p.id)
        let mut my_vote : VoteRecord? = None
        for v in votes {
          if v.voter_key == my_vkey {
            my_vote = Some(v)
            break
          }
        }
        cnt_all += 1
        if eff_status == "open" {
          cnt_open += 1
        }
        if p.created_by == user.userid {
          cnt_mine += 1
        }
        if my_vote is Some(_) {
          cnt_participated += 1
        }

        if scope == "mine" && p.created_by != user.userid {
          continue
        }
        if scope == "participated" && my_vote is None {
          continue
        }
        if poll_type != "" && poll_type != "all" && p.poll_type != poll_type {
          continue
        }
        if status_filter != "" && status_filter != "all" && eff_status != status_filter {
          continue
        }
        if kw != "" {
          let title_l = p.title.to_lower()
          let desc_l = p.description.to_lower()
          let creator_l = p.created_by_name.to_lower()
          if !title_l.contains(kw) &&
            !desc_l.contains(kw) &&
            !creator_l.contains(kw) {
            continue
          }
        }
        items.push(
          poll_summary_to_json(
            p,
            options,
            votes,
            now,
            my_vote,
            can_manage_poll(p, user),
          ),
        )
      }

      let counts : Map[String, Json] = Map([])
      counts["all"] = Json::number(cnt_all.to_double())
      counts["open"] = Json::number(cnt_open.to_double())
      counts["mine"] = Json::number(cnt_mine.to_double())
      counts["participated"] = Json::number(cnt_participated.to_double())

      let resp : Map[String, Json] = Map([])
      resp["items"] = Json::array(items)
      resp["counts"] = Json::object(counts)
      @plugin_kit.send_json(conn, 200, Json::object(resp))
      return
    }

    // POST /api/polls
    if meth == @http.Post && segs.length() == 1 {
      let body = read_optional_json_object(body_reader)
      let input = parse_create_poll_input(body)
      let created = self.store.create_poll(input, user)
      let options = self.store.list_poll_options(created.id)
      let resp : Map[String, Json] = Map([])
      resp["poll"] = poll_detail_to_json(
        created,
        options,
        [],
        @plugin_kit.now_ms(),
        None,
        true,
      )
      @plugin_kit.send_json(conn, 201, Json::object(resp))
      return
    }

    if segs.length() >= 2 {
      let poll_id = @plugin_kit.url_decode(segs[1])
      let poll = match self.store.get_poll(poll_id) {
        Some(p) => p
        None => {
          drain_body(body_reader)
          raise @plugin_kit.NotFound("投票不存在或已删除")
        }
      }
      let my_vkey = "u:\{user.userid}"

      // GET /api/polls/:id
      if meth == @http.Get && segs.length() == 2 {
        drain_body(body_reader)
        let options = self.store.list_poll_options(poll.id)
        let votes = self.store.list_poll_votes(poll.id)
        let my_vote = self.store.get_vote_by_key(poll.id, my_vkey)
        let resp : Map[String, Json] = Map([])
        resp["poll"] = poll_detail_to_json(
          poll,
          options,
          votes,
          @plugin_kit.now_ms(),
          my_vote,
          can_manage_poll(poll, user),
        )
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // PUT /api/polls/:id
      if meth == @http.Put && segs.length() == 2 {
        require_poll_manager(poll, user)
        let body = read_optional_json_object(body_reader)
        let title = json_str(body, "title", poll.title).trim().to_owned()
        if title == "" {
          raise @plugin_kit.BadRequest("MISSING_TITLE", "投票标题不能为空")
        }
        if title.length() > 140 {
          raise @plugin_kit.BadRequest("TITLE_TOO_LONG", "投票标题不能超过 140 个字符")
        }
        let description = json_str(body, "description", poll.description)
          .trim()
          .to_owned()
        let result_visibility = json_str(
          body,
          "resultVisibility",
          poll.result_visibility,
        )
          .trim()
          .to_owned()
          .to_lower()
        if !is_valid_result_visibility(result_visibility) {
          raise @plugin_kit.BadRequest(
            "INVALID_VISIBILITY",
            "结果可见性仅支持 always / after_vote / after_close",
          )
        }
        let allow_change_vote = json_bool(
          body,
          "allowChangeVote",
          poll.allow_change_vote,
        )
        let allow_add_option = (poll.poll_type == "single" ||
          poll.poll_type == "multiple") &&
          json_bool(body, "allowAddOption", poll.allow_add_option)
        let target_user_ids = if body.contains("targetUserIds") {
          json_int_array(body, "targetUserIds")
        } else {
          poll.target_user_ids
        }
        let deadline_at = match body.get("deadlineAt") {
          Some(String(s)) => {
            let trimmed = s.trim().to_owned()
            if trimmed == "" {
              ""
            } else {
              match @plugin_kit.parse_iso_to_ms(trimmed) {
                Some(ms) => @plugin_kit.format_iso_ms(ms)
                None =>
                  raise @plugin_kit.BadRequest(
                    "INVALID_DEADLINE",
                    "截止时间格式无效",
                  )
              }
            }
          }
          Some(Null) => ""
          _ => poll.deadline_at
        }

        let mut replace_options : Array[OptionInput]? = None
        if body.get("options") is Some(Array(arr)) {
          let parsed_opts : Array[OptionInput] = []
          for item in arr {
            if item is Object(om) {
              let oid = json_str(om, "id", "").trim().to_owned()
              let mut label = json_str(om, "label", "").trim().to_owned()
              let odesc = json_str(om, "description", "").trim().to_owned()
              let sdate = json_str(om, "slotDate", "").trim().to_owned()
              let stime = json_str(om, "startTime", "").trim().to_owned()
              let etime = json_str(om, "endTime", "").trim().to_owned()
              if poll.poll_type == "schedule" {
                if sdate == "" || stime == "" {
                  raise @plugin_kit.BadRequest(
                    "INVALID_SCHEDULE_SLOT",
                    "约时候选时段必须填写日期和开始时间",
                  )
                }
                if label == "" {
                  label = if etime != "" {
                    "\{sdate} \{stime}-\{etime}"
                  } else {
                    "\{sdate} \{stime}"
                  }
                }
              } else if label == "" {
                continue
              }
              parsed_opts.push({
                id: oid,
                label,
                description: odesc,
                slot_date: sdate,
                start_time: stime,
                end_time: etime,
              })
            }
          }
          if parsed_opts.length() < 2 {
            raise @plugin_kit.BadRequest("TOO_FEW_OPTIONS", "至少需要设置 2 个候选项")
          }
          replace_options = Some(parsed_opts)
        }

        let opt_len = match replace_options {
          Some(o) => o.length()
          None => self.store.list_poll_options(poll.id).length()
        }
        let mut min_c = json_int(body, "minChoices", poll.min_choices)
        let mut max_c = json_int(body, "maxChoices", poll.max_choices)
        if poll.poll_type == "multiple" {
          if min_c < 1 {
            min_c = 1
          }
          if min_c > opt_len {
            min_c = opt_len
          }
          if max_c < 0 {
            max_c = 0
          }
          if max_c > 0 && max_c < min_c {
            raise @plugin_kit.BadRequest(
              "INVALID_CHOICE_RANGE",
              "最多可选数不能小于最少必选数",
            )
          }
          if max_c > opt_len && !allow_add_option {
            max_c = opt_len
          }
        }

        let updated = self.store.update_poll(
          poll.id,
          title,
          description,
          result_visibility,
          allow_change_vote,
          allow_add_option,
          min_c,
          max_c,
          deadline_at,
          target_user_ids,
          replace_options,
        )
        let options = self.store.list_poll_options(updated.id)
        let votes = self.store.list_poll_votes(updated.id)
        let my_vote = self.store.get_vote_by_key(updated.id, my_vkey)
        let resp : Map[String, Json] = Map([])
        resp["poll"] = poll_detail_to_json(
          updated,
          options,
          votes,
          @plugin_kit.now_ms(),
          my_vote,
          can_manage_poll(updated, user),
        )
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // DELETE /api/polls/:id
      if meth == @http.Delete && segs.length() == 2 {
        drain_body(body_reader)
        require_poll_manager(poll, user)
        let deleted = self.store.delete_poll(poll.id)
        let resp : Map[String, Json] = Map([])
        resp["ok"] = Json::boolean(deleted)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // GET /api/polls/:id/reuse-draft (returns smart next-cycle shifted draft for editor drawer)
      if meth == @http.Get && segs.length() == 3 && segs[2] == "reuse-draft" {
        drain_body(body_reader)
        let options = self.store.list_poll_options(poll.id)
        let draft = build_reuse_draft(poll, options, @plugin_kit.now_ms())
        let resp : Map[String, Json] = Map([])
        resp["draft"] = reuse_draft_to_json(draft)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // POST /api/polls/:id/reuse (immediately clones into a new poll with smart next-cycle date shift)
      if meth == @http.Post && segs.length() == 3 && segs[2] == "reuse" {
        let body = read_optional_json_object(body_reader)
        let options = self.store.list_poll_options(poll.id)
        let base_draft = build_reuse_draft(poll, options, @plugin_kit.now_ms())
        let custom_title = json_str(body, "title", "").trim().to_owned()
        let final_input : PollCreateInput = {
          ..base_draft,
          title: if custom_title != "" { custom_title } else { base_draft.title },
        }
        let created = self.store.create_poll(final_input, user)
        let new_options = self.store.list_poll_options(created.id)
        let resp : Map[String, Json] = Map([])
        resp["poll"] = poll_detail_to_json(
          created,
          new_options,
          [],
          @plugin_kit.now_ms(),
          None,
          true,
        )
        @plugin_kit.send_json(conn, 201, Json::object(resp))
        return
      }

      // POST /api/polls/:id/options (participant appends a new option when allow_add_option is on)
      if meth == @http.Post && segs.length() == 3 && segs[2] == "options" {
        let now = @plugin_kit.now_ms()
        if effective_poll_status(poll, now) != "open" {
          drain_body(body_reader)
          raise @plugin_kit.Conflict("POLL_CLOSED", "投票已结束，无法补充新选项")
        }
        if poll.poll_type != "single" && poll.poll_type != "multiple" {
          drain_body(body_reader)
          raise @plugin_kit.BadRequest(
            "UNSUPPORTED_TYPE",
            "仅单选或多选投票支持参与者补充新选项",
          )
        }
        if !poll.allow_add_option && !can_manage_poll(poll, user) {
          drain_body(body_reader)
          raise @plugin_kit.Forbidden("该投票未开启「允许参与者补充新选项」")
        }
        let body = read_optional_json_object(body_reader)
        let label = json_str(body, "label", "")
        let desc = json_str(body, "description", "")
        let added = self.store.add_poll_option(
          poll.id,
          label,
          desc,
          user.userid,
          user.nickname,
        )
        let options = self.store.list_poll_options(poll.id)
        let votes = self.store.list_poll_votes(poll.id)
        let my_vote = self.store.get_vote_by_key(poll.id, my_vkey)
        let resp : Map[String, Json] = Map([])
        resp["option"] = added.to_json()
        resp["poll"] = poll_detail_to_json(
          poll,
          options,
          votes,
          @plugin_kit.now_ms(),
          my_vote,
          can_manage_poll(poll, user),
        )
        @plugin_kit.send_json(conn, 201, Json::object(resp))
        return
      }

      // POST /api/polls/:id/vote
      if meth == @http.Post && segs.length() == 3 && segs[2] == "vote" {
        let now = @plugin_kit.now_ms()
        if effective_poll_status(poll, now) != "open" {
          drain_body(body_reader)
          raise @plugin_kit.Conflict("POLL_CLOSED", "该投票已截止或结束，无法继续投票")
        }
        let existing = self.store.get_vote_by_key(poll.id, my_vkey)
        if existing is Some(_) && !poll.allow_change_vote {
          drain_body(body_reader)
          raise @plugin_kit.Conflict("ALREADY_VOTED", "该投票不允许修改已提交的选票")
        }
        let body = read_optional_json_object(body_reader)
        let options = self.store.list_poll_options(poll.id)
        let vote_input = parse_and_validate_vote(poll, options, body)
        let dept = self.resolve_user_department(user)
        let saved = self.store.upsert_vote(
          poll.id,
          my_vkey,
          "user",
          user.userid,
          user.nickname,
          user.avatar,
          dept,
          "",
          vote_input,
        )
        let votes = self.store.list_poll_votes(poll.id)
        let resp : Map[String, Json] = Map([])
        resp["poll"] = poll_detail_to_json(
          poll,
          options,
          votes,
          @plugin_kit.now_ms(),
          Some(saved),
          can_manage_poll(poll, user),
        )
        resp["myVote"] = saved.to_my_vote_json()
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // DELETE /api/polls/:id/vote (withdraw own vote)
      if meth == @http.Delete && segs.length() == 3 && segs[2] == "vote" {
        drain_body(body_reader)
        let now = @plugin_kit.now_ms()
        if effective_poll_status(poll, now) != "open" {
          raise @plugin_kit.Conflict("POLL_CLOSED", "投票已结束，无法撤回选票")
        }
        if !poll.allow_change_vote {
          raise @plugin_kit.Forbidden("该投票不允许修改或撤回选票")
        }
        let _ = self.store.delete_vote(poll.id, my_vkey)
        let options = self.store.list_poll_options(poll.id)
        let votes = self.store.list_poll_votes(poll.id)
        let resp : Map[String, Json] = Map([])
        resp["poll"] = poll_detail_to_json(
          poll,
          options,
          votes,
          @plugin_kit.now_ms(),
          None,
          can_manage_poll(poll, user),
        )
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // POST /api/polls/:id/close
      if meth == @http.Post && segs.length() == 3 && segs[2] == "close" {
        drain_body(body_reader)
        require_poll_manager(poll, user)
        let updated = self.store.set_poll_status(poll.id, "closed", None)
        let options = self.store.list_poll_options(updated.id)
        let votes = self.store.list_poll_votes(updated.id)
        let my_vote = self.store.get_vote_by_key(updated.id, my_vkey)
        let resp : Map[String, Json] = Map([])
        resp["poll"] = poll_detail_to_json(
          updated,
          options,
          votes,
          @plugin_kit.now_ms(),
          my_vote,
          true,
        )
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // POST /api/polls/:id/reopen
      if meth == @http.Post && segs.length() == 3 && segs[2] == "reopen" {
        require_poll_manager(poll, user)
        let body = read_optional_json_object(body_reader)
        let now = @plugin_kit.now_ms()
        let new_dl : String? = match body.get("deadlineAt") {
          Some(String(s)) => {
            let trimmed = s.trim().to_owned()
            if trimmed == "" {
              Some("")
            } else {
              match @plugin_kit.parse_iso_to_ms(trimmed) {
                Some(ms) => Some(@plugin_kit.format_iso_ms(ms))
                None =>
                  raise @plugin_kit.BadRequest(
                    "INVALID_DEADLINE",
                    "截止时间格式无效",
                  )
              }
            }
          }
          Some(Null) => Some("")
          _ =>
            if is_poll_expired(poll, now) {
              Some("")
            } else {
              None
            }
        }
        let updated = self.store.set_poll_status(poll.id, "open", new_dl)
        let options = self.store.list_poll_options(updated.id)
        let votes = self.store.list_poll_votes(updated.id)
        let my_vote = self.store.get_vote_by_key(updated.id, my_vkey)
        let resp : Map[String, Json] = Map([])
        resp["poll"] = poll_detail_to_json(
          updated,
          options,
          votes,
          @plugin_kit.now_ms(),
          my_vote,
          true,
        )
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // POST /api/polls/:id/confirm-slot
      if meth == @http.Post && segs.length() == 3 && segs[2] == "confirm-slot" {
        require_poll_manager(poll, user)
        if poll.poll_type != "schedule" {
          drain_body(body_reader)
          raise @plugin_kit.BadRequest(
            "NOT_SCHEDULE_POLL",
            "仅约时矩阵类型支持锁定最终时段",
          )
        }
        let body = read_optional_json_object(body_reader)
        let option_id = json_str(body, "optionId", "").trim().to_owned()
        let options = self.store.list_poll_options(poll.id)
        if option_id != "" {
          let mut found = false
          for o in options {
            if o.id == option_id {
              found = true
              break
            }
          }
          if !found {
            raise @plugin_kit.BadRequest("INVALID_OPTION", "目标时间段不存在")
          }
        }
        let updated = self.store.confirm_schedule_slot(poll.id, option_id)
        let votes = self.store.list_poll_votes(updated.id)
        let my_vote = self.store.get_vote_by_key(updated.id, my_vkey)
        let resp : Map[String, Json] = Map([])
        resp["poll"] = poll_detail_to_json(
          updated,
          options,
          votes,
          @plugin_kit.now_ms(),
          my_vote,
          true,
        )
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // POST /api/polls/:id/share
      if meth == @http.Post && segs.length() == 3 && segs[2] == "share" {
        require_poll_manager(poll, user)
        let body = read_optional_json_object(body_reader)
        let public_enabled = json_bool(body, "publicEnabled", poll.public_enabled)
        let public_mode = json_str(body, "publicMode", poll.public_mode)
          .trim()
          .to_owned()
          .to_lower()
        if !is_valid_public_mode(public_mode) {
          raise @plugin_kit.BadRequest(
            "INVALID_PUBLIC_MODE",
            "公开模式仅支持 vote / view",
          )
        }
        let regenerate = json_bool(body, "regenerate", false)
        let updated = self.store.update_share_settings(
          poll.id,
          public_enabled,
          public_mode,
          regenerate,
        )
        let options = self.store.list_poll_options(updated.id)
        let votes = self.store.list_poll_votes(updated.id)
        let my_vote = self.store.get_vote_by_key(updated.id, my_vkey)
        let resp : Map[String, Json] = Map([])
        resp["poll"] = poll_detail_to_json(
          updated,
          options,
          votes,
          @plugin_kit.now_ms(),
          my_vote,
          true,
        )
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // POST /api/polls/:id/push-groups (supports kind="invite" | "result")
      if meth == @http.Post && segs.length() == 3 && segs[2] == "push-groups" {
        let body = read_optional_json_object(body_reader)
        let dialog_ids = json_int_array(body, "dialogIds")
        let note = json_str(body, "note", "").trim().to_owned()
        let kind = json_str(body, "kind", "invite").trim().to_owned().to_lower()
        let options = self.store.list_poll_options(poll.id)
        let votes = self.store.list_poll_votes(poll.id)
        let my_vote = self.store.get_vote_by_key(poll.id, my_vkey)
        let stats = compute_poll_stats(
          poll,
          options,
          votes,
          @plugin_kit.now_ms(),
          my_vote is Some(_),
          can_manage_poll(poll, user),
        )
        if kind == "result" && !stats.results_visible {
          raise @plugin_kit.Forbidden("当前投票结果尚未公开，暂不可公布结果")
        }
        let (sent_count, failed_count, details) = self.push_poll_to_groups(
          poll,
          options,
          stats,
          dialog_ids,
          note,
          kind,
          user,
        )
        let resp : Map[String, Json] = Map([])
        resp["ok"] = Json::boolean(sent_count > 0 && failed_count == 0)
        resp["sent"] = Json::number(sent_count.to_double())
        resp["failed"] = Json::number(failed_count.to_double())
        resp["results"] = Json::array(details)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // POST /api/polls/:id/remind (remind pending non-voters via direct chat)
      if meth == @http.Post && segs.length() == 3 && segs[2] == "remind" {
        require_poll_manager(poll, user)
        let body = read_optional_json_object(body_reader)
        let note = json_str(body, "note", "").trim().to_owned()
        let votes = self.store.list_poll_votes(poll.id)
        let participation = compute_participation_summary(poll, votes)
        let explicit_uids = json_int_array(body, "userIds")
        let target_uids = if explicit_uids.is_empty() {
          participation.pending_target_user_ids
        } else {
          // Only allow reminding pending users so we never reveal who voted
          let pending_set : Map[Int32, Bool] = Map([])
          for puid in participation.pending_target_user_ids {
            pending_set[puid] = true
          }
          let filtered : Array[Int32] = []
          for uid in explicit_uids {
            if pending_set.contains(uid) {
              filtered.push(uid)
            }
          }
          filtered
        }
        let (sent, failed, message) = self.remind_non_voters(
          poll, target_uids, note, user,
        )
        let resp : Map[String, Json] = Map([])
        resp["ok"] = Json::boolean(sent > 0 && failed == 0)
        resp["sent"] = Json::number(sent.to_double())
        resp["failed"] = Json::number(failed.to_double())
        resp["targeted"] = Json::number(target_uids.length().to_double())
        resp["message"] = Json::string(message)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // GET /api/polls/:id/export.csv (direct UTF-8 BOM CSV export)
      if meth == @http.Get && segs.length() == 3 && segs[2] == "export.csv" {
        drain_body(body_reader)
        let now = @plugin_kit.now_ms()
        let options = self.store.list_poll_options(poll.id)
        let votes = self.store.list_poll_votes(poll.id)
        let my_vote = self.store.get_vote_by_key(poll.id, my_vkey)
        let stats = compute_poll_stats(
          poll,
          options,
          votes,
          now,
          my_vote is Some(_),
          can_manage_poll(poll, user),
        )
        if !stats.results_visible {
          raise @plugin_kit.Forbidden("当前投票结果尚未公开，暂不可导出报表")
        }
        let csv_bytes = build_poll_csv(poll, options, stats, now)
        let fname = @plugin_kit.sanitize_filename(poll.title, fallback="poll-report") +
          ".csv"
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
          "attachment", fname,
        )
        @plugin_kit.send_bytes(
          conn,
          200,
          csv_bytes,
          content_type="text/csv; charset=utf-8",
          extra_headers=extra,
        )
        return
      }

      // POST /api/polls/:id/export-link (60s one-time download URL for CSV)
      if meth == @http.Post && segs.length() == 3 && segs[2] == "export-link" {
        drain_body(body_reader)
        let now = @plugin_kit.now_ms()
        let options = self.store.list_poll_options(poll.id)
        let votes = self.store.list_poll_votes(poll.id)
        let my_vote = self.store.get_vote_by_key(poll.id, my_vkey)
        let stats = compute_poll_stats(
          poll,
          options,
          votes,
          now,
          my_vote is Some(_),
          can_manage_poll(poll, user),
        )
        if !stats.results_visible {
          raise @plugin_kit.Forbidden("当前投票结果尚未公开，暂不可导出报表")
        }
        let csv_bytes = build_poll_csv(poll, options, stats, now)
        let fname = @plugin_kit.sanitize_filename(poll.title, fallback="poll-report") +
          ".csv"
        let dl_token = self.downloads.create_bytes(
          fname,
          csv_bytes,
          mime="text/csv; charset=utf-8",
          inline=false,
        )
        let resp : Map[String, Json] = Map([])
        resp["url"] = Json::string("/apps/polls/api/downloads/\{dl_token}")
        resp["filename"] = Json::string(fname)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }

      // GET /api/polls/:id/calendar.ics (direct RFC 5545 .ics export)
      if meth == @http.Get && segs.length() == 3 && segs[2] == "calendar.ics" {
        drain_body(body_reader)
        let options = self.store.list_poll_options(poll.id)
        let slot = find_confirmed_slot(poll, options)
        let ics = build_confirmed_slot_ics(poll, slot, @plugin_kit.now_ms())
        let fname = @plugin_kit.sanitize_filename(poll.title, fallback="meeting") +
          ".ics"
        let extra : Map[@http.CaseInsensitiveString, String] = Map([])
        extra[@http.CaseInsensitiveString("Content-Disposition")] = @plugin_kit.content_disposition_header(
          "attachment", fname,
        )
        @plugin_kit.send_bytes(
          conn,
          200,
          @utf8.encode(ics),
          content_type="text/calendar; charset=utf-8",
          extra_headers=extra,
        )
        return
      }

      // POST /api/polls/:id/calendar-link (60s one-time download URL for .ics)
      if meth == @http.Post && segs.length() == 3 && segs[2] == "calendar-link" {
        drain_body(body_reader)
        let options = self.store.list_poll_options(poll.id)
        let slot = find_confirmed_slot(poll, options)
        let ics = build_confirmed_slot_ics(poll, slot, @plugin_kit.now_ms())
        let fname = @plugin_kit.sanitize_filename(poll.title, fallback="meeting") +
          ".ics"
        let dl_token = self.downloads.create_bytes(
          fname,
          @utf8.encode(ics),
          mime="text/calendar; charset=utf-8",
          inline=false,
        )
        let resp : Map[String, Json] = Map([])
        resp["url"] = Json::string("/apps/polls/api/downloads/\{dl_token}")
        resp["filename"] = Json::string(fname)
        @plugin_kit.send_json(conn, 200, Json::object(resp))
        return
      }
    }
  }

  drain_body(body_reader)
  raise @plugin_kit.NotFound("接口不存在: /api/\{sub}")
}

///|
pub async fn AppState::serve(
  self : AppState,
  srv : @http.Server,
) -> Unit {
  srv.run_forever((req, body, conn) => self.handle_request(req, body, conn)) catch {
    e => println("HTTP server stopped: \{e}")
  }
}
