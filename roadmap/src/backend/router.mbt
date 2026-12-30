///|
/// Shared application state and HTTP router for the Roadmap & Feedback MoonBit Native server.

///|
pub struct AppState {
  config : AppConfig
  store : Store
  auth : @plugin_kit.AuthStore
  service_tokens : @plugin_kit.ServiceTokenManager
  user_cache : Map[Int32, UserLite]
  mut auth_hook : ((String) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut group_notify_hook : ((Int32, String) -> Bool)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
  mut projects_hook : ((String?) -> Array[ProjectLite])?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let store = Store::open(
    config.db_path,
    default_portal_title=config.default_portal_title,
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
  {
    config,
    store,
    auth,
    service_tokens,
    user_cache: Map([]),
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
  hook : ((String?) -> Array[ProjectLite])?,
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
fn parse_search_non_neg_int(raw : String, fallback : Int) -> Int {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return fallback
  }
  let mut acc = 0
  for ch in trimmed {
    if ch < '0' || ch > '9' {
      return fallback
    }
    acc = acc * 10 + (ch.to_int() - '0'.to_int())
    if acc > 1000000 {
      return 1000000
    }
  }
  acc
}

///|
fn clean_search_snippet(raw : String, max_chars : Int) -> String {
  let buf = StringBuilder()
  let mut prev_space = true
  let mut count = 0
  let mut truncated = false
  for ch in raw {
    let is_ws = ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
    if is_ws {
      if !prev_space && count > 0 {
        if count >= max_chars {
          truncated = true
          break
        }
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
    "\{out}…"
  } else {
    out
  }
}

///|
fn pad2_i64(v : Int64) -> String {
  if v < 10L {
    "0\{v}"
  } else {
    "\{v}"
  }
}

///|
fn format_ms_activity(ms : Int64) -> String {
  if ms <= 0L {
    return ""
  }
  let date_str = @plugin_kit.format_date_utc(ms)
  let secs = ms / 1000L
  let day_secs = (secs % 86400L + 86400L) % 86400L
  let hh = day_secs / 3600L
  let mm = day_secs % 3600L / 60L
  let ss = day_secs % 60L
  "\{date_str} \{pad2_i64(hh)}:\{pad2_i64(mm)}:\{pad2_i64(ss)}"
}

///|
fn make_search_tag(name : String, tone : String) -> Json {
  let t : Map[String, Json] = Map([])
  t["name"] = Json::string(name)
  t["tone"] = Json::string(tone)
  Json::object(t)
}

///|
fn roadmap_status_tag(status : String, is_en : Bool) -> Json {
  match status {
    "under_review" =>
      make_search_tag(if is_en { "Under Review" } else { "待评审" }, "warning")
    "planned" =>
      make_search_tag(if is_en { "Planned" } else { "已规划" }, "info")
    "in_progress" =>
      make_search_tag(if is_en { "In Progress" } else { "开发中" }, "info")
    "shipped" =>
      make_search_tag(if is_en { "Shipped" } else { "已上线" }, "success")
    "declined" =>
      make_search_tag(if is_en { "Declined" } else { "暂不采纳" }, "muted")
    _ => make_search_tag(status, "muted")
  }
}

///|
fn normalize_api_pathname(pathname : String) -> String {
  if pathname == "/apps/roadmap/api" {
    return "/api"
  }
  if pathname.has_prefix("/apps/roadmap/api/") {
    return pathname[13:].to_owned()
  }
  pathname
}

///|
fn derive_guest_voter_key(
  query : Map[String, String],
  headers : Map[@http.CaseInsensitiveString, String],
  body : Map[String, Json]?,
) -> String {
  let mut vid = ""
  if body is Some(m) {
    vid = json_str(m, "visitorId", "").trim().to_owned()
  }
  if vid == "" {
    vid = query.get("visitorId").unwrap_or("").trim().to_owned()
  }
  if vid == "" {
    vid = headers.get("x-visitor-id").unwrap_or("").trim().to_owned()
  }
  let ip = headers
    .get("x-forwarded-for")
    .unwrap_or(headers.get("x-real-ip").unwrap_or("anon"))
    .trim()
    .to_owned()
  let ua = headers.get("user-agent").unwrap_or("").trim().to_owned()
  let basis = if vid != "" { "vid:\{vid}" } else { "ip:\{ip}|ua:\{ua}" }
  let digest = @plugin_kit.sha256_hex(@utf8.encode(basis))
  "g:\{digest[:32].to_owned()}"
}

///|
fn derive_guest_subscriber_key(
  query : Map[String, String],
  body : Map[String, Json]?,
) -> String {
  let mut email = ""
  if body is Some(m) {
    email = json_str(m, "email", "").trim().to_owned().to_lower()
  }
  if email == "" {
    email = query.get("subscriberEmail").unwrap_or("").trim().to_owned().to_lower()
  }
  if email != "" {
    "e:\{email}"
  } else {
    ""
  }
}

///|
fn parse_create_feedback_input(body : Map[String, Json]) -> CreateFeedbackInput {
  {
    board_id: json_str(body, "boardId", ""),
    title: json_str(body, "title", ""),
    description: json_str(body, "description", ""),
    category: json_str(body, "category", "feature"),
    tags: json_str_array(body, "tags"),
    priority: json_str(body, "priority", "medium"),
    status: json_str(body, "status", "under_review"),
    milestone: json_str(body, "milestone", ""),
    owner_userid: json_int(body, "ownerUserid", 0),
    owner_name: json_str(body, "ownerName", ""),
    owner_avatar: json_str(body, "ownerAvatar", ""),
    pinned: json_bool(body, "pinned", false),
    official_response: json_str(body, "officialResponse", ""),
    reach: json_int(body, "reach", 100),
    impact: json_int(body, "impact", 3),
    confidence: json_int(body, "confidence", 80),
    effort: json_double(body, "effort", 2.0),
    urgency: json_int(body, "urgency", 3),
    customer_tier: json_str(body, "customerTier", "standard"),
    customer_name: json_str(body, "customerName", ""),
  }
}

///|
fn parse_update_feedback_input(body : Map[String, Json]) -> UpdateFeedbackInput {
  {
    board_id: json_opt_str(body, "boardId"),
    title: json_opt_str(body, "title"),
    description: json_opt_str(body, "description"),
    category: json_opt_str(body, "category"),
    tags: json_opt_str_array(body, "tags"),
    priority: json_opt_str(body, "priority"),
    status: json_opt_str(body, "status"),
    milestone: json_opt_str(body, "milestone"),
    owner_userid: json_opt_int(body, "ownerUserid"),
    owner_name: json_opt_str(body, "ownerName"),
    owner_avatar: json_opt_str(body, "ownerAvatar"),
    pinned: json_opt_bool(body, "pinned"),
    official_response: json_opt_str(body, "officialResponse"),
    linked_task_id: json_opt_int(body, "linkedTaskId"),
    linked_project_id: json_opt_int(body, "linkedProjectId"),
    reach: json_opt_int(body, "reach"),
    impact: json_opt_int(body, "impact"),
    confidence: json_opt_int(body, "confidence"),
    effort: json_opt_double(body, "effort"),
    urgency: json_opt_int(body, "urgency"),
    customer_tier: json_opt_str(body, "customerTier"),
    customer_name: json_opt_str(body, "customerName"),
  }
}

///|
fn parse_changelog_input(body : Map[String, Json]) -> SaveChangelogInput {
  {
    board_id: json_str(body, "boardId", ""),
    version: json_str(body, "version", ""),
    title: json_str(body, "title", ""),
    summary: json_str(body, "summary", ""),
    content: json_str(body, "content", ""),
    release_date: json_str(body, "releaseDate", ""),
    category: json_str(body, "category", "feature"),
    published: json_bool(body, "published", true),
    linked_item_ids: json_str_array(body, "linkedItemIds"),
  }
}

///|
fn AppState::build_portal_payload(
  self : AppState,
  board : Board,
  query : Map[String, String],
  voter_key : String,
  subscriber_key : String,
) -> Json raise @plugin_kit.ApiFail {
  let items = self.store.list_items(
    board_id=board.id,
    status=query.get("status").unwrap_or(""),
    category=query.get("category").unwrap_or(""),
    keyword=query.get("q").unwrap_or(""),
    sort=query.get("sort").unwrap_or("votes"),
    public_only=true,
    voter_key~,
    subscriber_key~,
  )
  let all_public_items = self.store.list_items(
    board_id=board.id,
    sort="votes",
    public_only=true,
    voter_key~,
    subscriber_key~,
  )
  let planned : Array[Json] = []
  let in_progress : Array[Json] = []
  let shipped : Array[Json] = []
  for it in all_public_items {
    if it.status == "planned" {
      planned.push(it.to_json(is_public=true))
    } else if it.status == "in_progress" {
      in_progress.push(it.to_json(is_public=true))
    } else if it.status == "shipped" {
      shipped.push(it.to_json(is_public=true))
    }
  }
  let logs = self.store.list_changelogs(board_id=board.id, published_only=true)
  let log_json : Array[Json] = []
  for cl in logs {
    let linked = self.store.resolve_items_by_ids(cl.linked_item_ids)
    log_json.push(cl.to_json(linked_items=linked, is_public=true))
  }
  let kpi = self.store.get_kpi_summary(board_id=board.id, public_only=true)
  let roadmap_obj : Map[String, Json] = Map([])
  roadmap_obj["planned"] = Json::array(planned)
  roadmap_obj["in_progress"] = Json::array(in_progress)
  roadmap_obj["shipped"] = Json::array(shipped)

  let out : Map[String, Json] = Map([])
  out["board"] = board.to_json(is_public=true)
  out["items"] = Json::array(items.map(fn(it) { it.to_json(is_public=true) }))
  out["roadmap"] = Json::object(roadmap_obj)
  out["changelogs"] = Json::array(log_json)
  out["kpi"] = kpi.to_json()
  Json::object(out)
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

  // Non-API paths -> pre-compressed static SPA hosting (including /p/:slug, /public)
  if !api_path.has_prefix("/api/") && api_path != "/api" {
    drain_body(body_reader)
    @plugin_kit.serve_static_with_headers(
      self.config.static_dir,
      "/apps/roadmap",
      raw_path,
      req.meth == @http.Head,
      req.headers,
      conn,
    )
    return
  }

  let segs = @plugin_kit.split_path_segments(api_path)

  // GET /api/health
  if req.meth == @http.Get && segs == ["api", "health"] {
    drain_body(body_reader)
    let obj : Map[String, Json] = Map([])
    obj["ok"] = Json::boolean(true)
    obj["service"] = Json::string("roadmap")
    obj["version"] = Json::string(self.config.version)
    @plugin_kit.send_json(conn, 200, Json::object(obj))
    return
  }

  try {
    // Public Login-Free Portal APIs: /api/public/*
    if segs.length() >= 2 && segs[0] == "api" && segs[1] == "public" {
      // GET /api/public/boards/:slug/similar?q=...
      if req.meth == @http.Get &&
        segs.length() == 5 &&
        segs[2] == "boards" &&
        segs[4] == "similar" {
        drain_body(body_reader)
        let board = match self.store.get_board_by_slug(segs[3]) {
          Some(b) if !b.archived => b
          _ => {
            send_err_code(conn, 404, "BOARD_NOT_FOUND", "未找到该公开门户空间")
            return
          }
        }
        if !board.is_public {
          send_err_code(conn, 403, "PORTAL_PRIVATE", "当前门户未对外公开")
          return
        }
        let voter_key = derive_guest_voter_key(query, req.headers, None)
        let q = query.get("q").unwrap_or("")
        let limit = @string.parse_int(query.get("limit").unwrap_or("5")) catch {
          _ => 5
        }
        let similar = self.store.find_similar_items(
          board.id,
          q,
          limit~,
          voter_key~,
        )
        let out : Map[String, Json] = Map([])
        out["items"] = Json::array(
          similar.map(fn(s) { s.to_json(is_public=true) }),
        )
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // GET /api/public/portal or GET /api/public/portal/:slug
      if req.meth == @http.Get &&
        segs.length() >= 3 &&
        segs[2] == "portal" &&
        segs.length() <= 4 {
        drain_body(body_reader)
        let board = if segs.length() == 4 {
          match self.store.get_board_by_slug(segs[3]) {
            Some(b) if !b.archived => b
            _ => {
              send_err_code(conn, 404, "BOARD_NOT_FOUND", "未找到该公开门户空间")
              return
            }
          }
        } else {
          self.store.get_default_board()
        }
        if !board.is_public || board.archived {
          send_err_code(conn, 403, "PORTAL_PRIVATE", "当前门户未对外公开")
          return
        }
        let voter_key = derive_guest_voter_key(query, req.headers, None)
        let subscriber_key = derive_guest_subscriber_key(query, None)
        let payload = self.build_portal_payload(
          board,
          query,
          voter_key,
          subscriber_key,
        )
        @plugin_kit.send_json(conn, 200, payload)
        return
      }

      // POST /api/public/items or POST /api/public/portal/:slug/items
      if req.meth == @http.Post &&
        (
          segs == ["api", "public", "items"] ||
          (segs.length() == 5 && segs[2] == "portal" && segs[4] == "items")
        ) {
        let body = read_optional_json_object(body_reader)
        let board = if segs.length() == 5 {
          match self.store.get_board_by_slug(segs[3]) {
            Some(b) if !b.archived => b
            _ => {
              send_err_code(conn, 404, "BOARD_NOT_FOUND", "未找到该公开门户空间")
              return
            }
          }
        } else {
          self.store.get_default_board()
        }
        let voter_key = derive_guest_voter_key(query, req.headers, Some(body))
        let input : GuestFeedbackInput = {
          title: json_str(body, "title", ""),
          description: json_str(body, "description", ""),
          category: json_str(body, "category", "feature"),
          tags: json_str_array(body, "tags"),
          priority: json_str(body, "priority", "medium"),
          guest_name: json_str(body, "guestName", ""),
          guest_email: json_str(body, "guestEmail", ""),
          visitor_id: json_str(body, "visitorId", ""),
        }
        let created = self.store.create_guest_item(board, input, voter_key)
        let group_notified = self.notify_group_new_feedback(board, created)
        self.sync_admin_badges()
        let out : Map[String, Json] = Map([])
        out["item"] = created.to_json(is_public=true)
        out["groupNotified"] = Json::boolean(group_notified)
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }

      // GET /api/public/items/:id
      if req.meth == @http.Get && segs.length() == 4 && segs[2] == "items" {
        drain_body(body_reader)
        let voter_key = derive_guest_voter_key(query, req.headers, None)
        let subscriber_key = derive_guest_subscriber_key(query, None)
        let item = match self.store.get_item(segs[3], voter_key~, subscriber_key~) {
          Some(it) if it.merged_into_id == "" => it
          _ => {
            send_err_code(conn, 404, "NOT_FOUND", "未找到该需求")
            return
          }
        }
        let board = match self.store.get_board_by_id(item.board_id) {
          Some(b) => b
          None => self.store.get_default_board()
        }
        if !board.is_public || board.archived {
          send_err_code(conn, 403, "PORTAL_PRIVATE", "当前门户未对外公开")
          return
        }
        let comments = self.store.list_comments(item.id, include_internal=false)
        let out : Map[String, Json] = Map([])
        out["item"] = item.to_json(is_public=true)
        out["comments"] = Json::array(
          comments.map(fn(c) { c.to_json(is_public=true) }),
        )
        @plugin_kit.send_json(conn, 200, Json::object(out))
        return
      }

      // POST /api/public/items/:id/vote
      if req.meth == @http.Post &&
        segs.length() == 5 &&
        segs[2] == "items" &&
        segs[4] == "vote" {
        let body = read_optional_json_object(body_reader)
        let item = match self.store.get_item(segs[3]) {
          Some(it) => it
          None => {
            send_err_code(conn, 404, "NOT_FOUND", "未找到该需求")
            return
          }
        }
        let board = match self.store.get_board_by_id(item.board_id) {
          Some(b) => b
          None => self.store.get_default_board()
        }
        if !board.is_public || board.archived || !board.allow_public_vote {
          send_err_code(conn, 403, "VOTE_DISABLED", "当前门户暂未开放投票")
          return
        }
        let voter_key = derive_guest_voter_key(query, req.headers, Some(body))
        let guest_name = {
          let n = json_str(body, "guestName", "").trim().to_owned()
          if n == "" { "访客" } else { n }
        }
        let res = self.store.toggle_vote(
          segs[3],
          voter_key,
          "guest",
          0,
          guest_name,
        )
        @plugin_kit.send_json(conn, 200, res.to_json())
        return
      }

      // POST /api/public/items/:id/subscribe
      if req.meth == @http.Post &&
        segs.length() == 5 &&
        segs[2] == "items" &&
        segs[4] == "subscribe" {
        let body = read_optional_json_object(body_reader)
        let item = match self.store.get_item(segs[3]) {
          Some(it) if it.merged_into_id == "" => it
          _ => {
            send_err_code(conn, 404, "NOT_FOUND", "未找到该需求")
            return
          }
        }
        let board = match self.store.get_board_by_id(item.board_id) {
          Some(b) => b
          None => self.store.get_default_board()
        }
        if !board.is_public || board.archived {
          send_err_code(conn, 403, "PORTAL_PRIVATE", "当前门户未对外公开")
          return
        }
        let email = json_str(body, "email", "").trim().to_owned().to_lower()
        let guest_name = json_str(body, "name", "").trim().to_owned()
        let action = json_str(body, "action", "subscribe").trim().to_owned()
        if !is_valid_email_lite(email) {
          send_err_code(conn, 400, "INVALID_EMAIL", "请输入有效的订阅邮箱地址")
          return
        }
        let res = self.store.toggle_subscription(
          item.id,
          "e:\{email}",
          "guest",
          0,
          if guest_name != "" { guest_name } else { email },
          email,
          force_action=action,
        )
        @plugin_kit.send_json(conn, 200, res.to_json())
        return
      }

      // POST /api/public/items/:id/comments
      if req.meth == @http.Post &&
        segs.length() == 5 &&
        segs[2] == "items" &&
        segs[4] == "comments" {
        let body = read_optional_json_object(body_reader)
        let item = match self.store.get_item(segs[3]) {
          Some(it) => it
          None => {
            send_err_code(conn, 404, "NOT_FOUND", "未找到该需求")
            return
          }
        }
        let board = match self.store.get_board_by_id(item.board_id) {
          Some(b) => b
          None => self.store.get_default_board()
        }
        if !board.is_public || board.archived || !board.allow_public_comment {
          send_err_code(conn, 403, "COMMENT_DISABLED", "当前门户暂未开放评论")
          return
        }
        let guest_name = {
          let n = json_str(body, "guestName", "").trim().to_owned()
          if n == "" { "访客" } else { n }
        }
        let cmt = self.store.add_comment(
          segs[3],
          "guest",
          0,
          guest_name,
          "",
          json_str(body, "body", ""),
          false,
        )
        let out : Map[String, Json] = Map([])
        out["comment"] = cmt.to_json(is_public=true)
        @plugin_kit.send_json(conn, 201, Json::object(out))
        return
      }

      drain_body(body_reader)
      send_err_code(conn, 404, "NOT_FOUND", "接口不存在")
      return
    }

    // All internal /api/* routes require authentication
    let user = self.authenticate_request(req.headers)
    let voter_key = "u:\{user.userid}"

    // GET /api/unified-search?term=...&limit=10&cursor=0 (Federated Search Protocol §1.5)
    if req.meth == @http.Get && segs == ["api", "unified-search"] {
      drain_body(body_reader)
      let raw_term = match query.get("term") {
        Some(v) => v.trim().to_owned()
        None => query.get("q").unwrap_or("").trim().to_owned()
      }
      let limit_raw = parse_search_non_neg_int(
        query.get("limit").unwrap_or("10"),
        10,
      )
      let limit = if limit_raw < 1 {
        1
      } else if limit_raw > 50 {
        50
      } else {
        limit_raw
      }
      let offset = parse_search_non_neg_int(
        query.get("cursor").unwrap_or("0"),
        0,
      )
      let lang_header = req.headers
        .get(@http.CaseInsensitiveString("Accept-Language"))
        .unwrap_or("zh")
        .to_lower()
      let is_en = lang_header.has_prefix("en")

      let all_entries : Array[Json] = []
      if raw_term != "" {
        let kw = raw_term.to_lower()
        // 1. Feedback & Roadmap items (non-merged, active boards)
        let items = self.store.list_items(
          sort="updated",
          include_merged=false,
          voter_key~,
        )
        for it in items {
          let tags_joined = it.tags.join(" ").to_lower()
          let hit = it.code.to_lower().contains(kw) ||
            it.title.to_lower().contains(kw) ||
            it.description.to_lower().contains(kw) ||
            it.milestone.to_lower().contains(kw) ||
            it.board_name.to_lower().contains(kw) ||
            it.customer_name.to_lower().contains(kw) ||
            it.official_response.to_lower().contains(kw) ||
            it.reporter_name.to_lower().contains(kw) ||
            it.owner_name.to_lower().contains(kw) ||
            tags_joined.contains(kw)
          if !hit {
            continue
          }
          let tags : Array[Json] = []
          tags.push(roadmap_status_tag(it.status, is_en))
          if it.board_name != "" {
            tags.push(make_search_tag(it.board_name, "muted"))
          }
          if it.milestone != "" && tags.length() < 3 {
            tags.push(make_search_tag(it.milestone, "info"))
          } else if it.priority == "urgent" && tags.length() < 3 {
            tags.push(
              make_search_tag(if is_en { "Urgent" } else { "紧急" }, "danger"),
            )
          } else if it.priority == "high" && tags.length() < 3 {
            tags.push(
              make_search_tag(if is_en { "High" } else { "高优" }, "warning"),
            )
          }

          let open_query : Map[String, Json] = Map([])
          let target_tab = if it.status == "planned" ||
            it.status == "in_progress" ||
            it.status == "shipped" {
            "roadmap"
          } else {
            "feedback"
          }
          open_query["tab"] = Json::string(target_tab)
          open_query["item_id"] = Json::string(it.id)
          if it.board_id != "" {
            open_query["board_id"] = Json::string(it.board_id)
          }
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let title = if it.code != "" {
            "\{it.code} \{it.title}"
          } else {
            it.title
          }
          let desc_base = clean_search_snippet(it.description, 140)
          let desc = if desc_base != "" {
            desc_base
          } else {
            clean_search_snippet(it.official_response, 140)
          }
          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("item:\{it.id}")
          entry["title"] = Json::string(title)
          entry["desc"] = Json::string(desc)
          entry["activity"] = Json::string(format_ms_activity(it.updated_at))
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }

        // 2. Changelogs / Releases (drafts visible to admins only; members see published only)
        let changelogs = self.store.list_changelogs(
          published_only=!user.is_admin,
        )
        for cl in changelogs {
          let hit = cl.version.to_lower().contains(kw) ||
            cl.title.to_lower().contains(kw) ||
            cl.summary.to_lower().contains(kw) ||
            cl.content.to_lower().contains(kw) ||
            cl.board_name.to_lower().contains(kw) ||
            cl.release_date.to_lower().contains(kw)
          if !hit {
            continue
          }
          let tags : Array[Json] = []
          tags.push(
            make_search_tag(
              if is_en { "Changelog" } else { "更新日志" },
              "success",
            ),
          )
          if !cl.published {
            tags.push(
              make_search_tag(if is_en { "Draft" } else { "草稿" }, "muted"),
            )
          }
          if cl.board_name != "" && tags.length() < 3 {
            tags.push(make_search_tag(cl.board_name, "info"))
          }
          let open_query : Map[String, Json] = Map([])
          open_query["tab"] = Json::string("changelog")
          open_query["changelog_id"] = Json::string(cl.id)
          if cl.board_id != "" {
            open_query["board_id"] = Json::string(cl.board_id)
          }
          let open_obj : Map[String, Json] = Map([])
          open_obj["key"] = Json::string("home")
          open_obj["query"] = Json::object(open_query)

          let title = if cl.version != "" {
            "\{cl.version} \{cl.title}"
          } else {
            cl.title
          }
          let desc_base = clean_search_snippet(cl.summary, 140)
          let desc = if desc_base != "" {
            desc_base
          } else {
            clean_search_snippet(cl.content, 140)
          }
          let activity = if cl.updated_at > 0L {
            format_ms_activity(cl.updated_at)
          } else {
            cl.release_date
          }
          let entry : Map[String, Json] = Map([])
          entry["id"] = Json::string("changelog:\{cl.id}")
          entry["title"] = Json::string(title)
          entry["desc"] = Json::string(desc)
          entry["activity"] = Json::string(activity)
          entry["icon"] = Json::string("")
          entry["tags"] = Json::array(tags)
          entry["open"] = Json::object(open_obj)
          all_entries.push(Json::object(entry))
        }
      }

      let entries : Array[Json] = []
      let end_idx = if offset + limit < all_entries.length() {
        offset + limit
      } else {
        all_entries.length()
      }
      if offset < end_idx {
        for i = offset; i < end_idx; i = i + 1 {
          entries.push(all_entries[i])
        }
      }
      let has_more = entries.length() > 0 && all_entries.length() > offset + limit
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

    // GET /api/me
    if req.meth == @http.Get && segs == ["api", "me"] {
      drain_body(body_reader)
      let board = self.store.get_default_board()
      let boards = self.store.list_boards(include_archived=true)
      let kpi = self.store.get_kpi_summary()
      let uobj : Map[String, Json] = Map([])
      uobj["userid"] = Json::number(user.userid.to_double())
      uobj["nickname"] = Json::string(user.nickname)
      uobj["email"] = Json::string(user.email)
      uobj["avatar"] = Json::string(user.avatar)
      uobj["isAdmin"] = Json::boolean(user.is_admin)

      let out : Map[String, Json] = Map([])
      out["user"] = Json::object(uobj)
      out["board"] = board.to_json()
      out["boards"] = Json::array(boards.map(fn(b) { b.to_json() }))
      out["kpi"] = kpi.to_json()
      out["version"] = Json::string(self.config.version)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // GET /api/boards
    if req.meth == @http.Get && segs == ["api", "boards"] {
      drain_body(body_reader)
      let include_archived = query.get("includeArchived").unwrap_or("false") ==
        "true"
      let boards = self.store.list_boards(include_archived~)
      let out : Map[String, Json] = Map([])
      out["boards"] = Json::array(boards.map(fn(b) { b.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // POST /api/boards
    if req.meth == @http.Post && segs == ["api", "boards"] {
      if !user.is_admin {
        drain_body(body_reader)
        send_err_code(conn, 403, "FORBIDDEN", "仅管理员可创建产品空间")
        return
      }
      let body = read_optional_json_object(body_reader)
      let input : CreateBoardInput = {
        slug: json_str(body, "slug", ""),
        name: json_str(body, "name", ""),
        description: json_str(body, "description", ""),
        welcome_message: json_str(body, "welcomeMessage", ""),
        accent_color: json_str(body, "accentColor", "#2E9E7F"),
        is_public: json_bool(body, "isPublic", true),
        allow_public_submit: json_bool(body, "allowPublicSubmit", true),
        allow_public_vote: json_bool(body, "allowPublicVote", true),
        allow_public_comment: json_bool(body, "allowPublicComment", true),
        notify_dialog_id: json_int(body, "notifyDialogId", 0),
        notify_dialog_name: json_str(body, "notifyDialogName", ""),
      }
      let created = self.store.create_board(input)
      let out : Map[String, Json] = Map([])
      out["board"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(out))
      return
    }

    // GET /api/boards/default
    if req.meth == @http.Get && segs == ["api", "boards", "default"] {
      drain_body(body_reader)
      let board = self.store.get_default_board()
      let out : Map[String, Json] = Map([])
      out["board"] = board.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // PUT /api/boards/default or PUT /api/boards/:id
    if req.meth == @http.Put && segs.length() == 3 && segs[1] == "boards" {
      if !user.is_admin {
        drain_body(body_reader)
        send_err_code(conn, 403, "FORBIDDEN", "仅管理员可修改空间配置")
        return
      }
      let body = read_optional_json_object(body_reader)
      let cur = if segs[2] == "default" {
        self.store.get_default_board()
      } else {
        match self.store.get_board_by_id(segs[2]) {
          Some(b) => b
          None => {
            send_err_code(conn, 404, "NOT_FOUND", "未找到指定空间")
            return
          }
        }
      }
      let input : UpdateBoardInput = {
        slug: json_str(body, "slug", cur.slug),
        name: json_str(body, "name", cur.name),
        description: json_str(body, "description", cur.description),
        welcome_message: json_str(body, "welcomeMessage", cur.welcome_message),
        accent_color: json_str(body, "accentColor", cur.accent_color),
        is_public: json_bool(body, "isPublic", cur.is_public),
        allow_public_submit: json_bool(
          body,
          "allowPublicSubmit",
          cur.allow_public_submit,
        ),
        allow_public_vote: json_bool(
          body,
          "allowPublicVote",
          cur.allow_public_vote,
        ),
        allow_public_comment: json_bool(
          body,
          "allowPublicComment",
          cur.allow_public_comment,
        ),
        notify_dialog_id: json_int(body, "notifyDialogId", cur.notify_dialog_id),
        notify_dialog_name: json_str(
          body,
          "notifyDialogName",
          cur.notify_dialog_name,
        ),
        archived: json_opt_bool(body, "archived"),
      }
      let updated = self.store.update_board(cur.id, input)
      let out : Map[String, Json] = Map([])
      out["board"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // POST /api/boards/:id/archive
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[1] == "boards" &&
      segs[3] == "archive" {
      if !user.is_admin {
        drain_body(body_reader)
        send_err_code(conn, 403, "FORBIDDEN", "仅管理员可归档或恢复空间")
        return
      }
      let body = read_optional_json_object(body_reader)
      let archived = json_bool(body, "archived", true)
      let updated = self.store.set_board_archived(segs[2], archived)
      let out : Map[String, Json] = Map([])
      out["board"] = updated.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // GET /api/items/similar?boardId=...&q=...
    if req.meth == @http.Get && segs == ["api", "items", "similar"] {
      drain_body(body_reader)
      let bid = query.get("boardId").unwrap_or("")
      let q = query.get("q").unwrap_or("")
      let limit = @string.parse_int(query.get("limit").unwrap_or("5")) catch {
        _ => 5
      }
      let similar = self.store.find_similar_items(bid, q, limit~, voter_key~)
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(
        similar.map(fn(s) { s.to_json(is_public=false) }),
      )
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // GET /api/items/export (UTF-8 BOM CSV)
    if req.meth == @http.Get && segs == ["api", "items", "export"] {
      drain_body(body_reader)
      let owner_id = @string.parse_int(query.get("owner").unwrap_or("0")) catch {
        _ => 0
      }
      let items = self.store.list_items(
        board_id=query.get("boardId").unwrap_or(""),
        status=query.get("status").unwrap_or(""),
        category=query.get("category").unwrap_or(""),
        priority=query.get("priority").unwrap_or(""),
        customer_tier=query.get("customerTier").unwrap_or(""),
        milestone=query.get("milestone").unwrap_or(""),
        owner_userid=owner_id,
        keyword=query.get("q").unwrap_or(""),
        sort=query.get("sort").unwrap_or("votes"),
        voter_key~,
      )
      let lang = query.get("lang").unwrap_or("zh")
      let csv_bytes = build_items_csv_bytes(items, lang~)
      let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
      let extra : Map[@http.CaseInsensitiveString, String] = Map([])
      extra[@http.CaseInsensitiveString("Content-Disposition")] = "attachment; filename=\"roadmap-feedback-\{today}.csv\""
      extra[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
      @plugin_kit.send_bytes(
        conn,
        200,
        csv_bytes,
        content_type="text/csv; charset=utf-8",
        extra_headers=extra,
      )
      return
    }

    // GET /api/items
    if req.meth == @http.Get && segs == ["api", "items"] {
      drain_body(body_reader)
      let owner_id = @string.parse_int(query.get("owner").unwrap_or("0")) catch {
        _ => 0
      }
      let include_merged = query.get("includeMerged").unwrap_or("") == "true"
      let board_id = query.get("boardId").unwrap_or("")
      let items = self.store.list_items(
        board_id~,
        status=query.get("status").unwrap_or(""),
        category=query.get("category").unwrap_or(""),
        priority=query.get("priority").unwrap_or(""),
        customer_tier=query.get("customerTier").unwrap_or(""),
        milestone=query.get("milestone").unwrap_or(""),
        owner_userid=owner_id,
        keyword=query.get("q").unwrap_or(""),
        sort=query.get("sort").unwrap_or("votes"),
        include_merged~,
        voter_key~,
      )
      let kpi = self.store.get_kpi_summary(board_id~)
      let milestones = self.store.list_milestones(board_id~)
      let out : Map[String, Json] = Map([])
      out["items"] = Json::array(items.map(fn(it) { it.to_json() }))
      out["kpi"] = kpi.to_json()
      out["milestones"] = Json::array(milestones.map(fn(m) { Json::string(m) }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // POST /api/items
    if req.meth == @http.Post && segs == ["api", "items"] {
      let body = read_optional_json_object(body_reader)
      let input = parse_create_feedback_input(body)
      let created = self.store.create_internal_item(user, input)
      self.sync_admin_badges()
      let out : Map[String, Json] = Map([])
      out["item"] = created.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(out))
      return
    }

    // POST /api/items/batch
    if req.meth == @http.Post && segs == ["api", "items", "batch"] {
      let body = read_optional_json_object(body_reader)
      let ids = json_str_array(body, "ids")
      let action = json_str(body, "action", "update").trim().to_owned()
      let (affected, changed_items) = self.store.batch_update_items(
        ids,
        user,
        action,
        json_opt_str(body, "status"),
        json_opt_str(body, "milestone"),
        json_opt_str(body, "priority"),
        json_opt_int(body, "ownerUserid"),
        json_opt_str(body, "ownerName"),
        json_opt_str(body, "ownerAvatar"),
      )
      let mut notified_count = 0
      for pair in changed_items {
        let (item, prev_status) = pair
        let (_, cnt) = self.notify_status_transition(
          item,
          prev_status,
          operator_token=Some(user.token),
        )
        notified_count = notified_count + cnt
      }
      self.sync_admin_badges()
      let out : Map[String, Json] = Map([])
      out["affected"] = Json::number(affected.to_double())
      out["notifiedCount"] = Json::number(notified_count.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // GET /api/items/:id
    if req.meth == @http.Get && segs.length() == 3 && segs[1] == "items" {
      drain_body(body_reader)
      let item = match self.store.get_item(segs[2], voter_key~) {
        Some(it) => it
        None => {
          send_err_code(conn, 404, "NOT_FOUND", "未找到指定需求")
          return
        }
      }
      let comments = self.store.list_comments(item.id, include_internal=true)
      let merged_children = self.store.list_merged_children(item.id)
      let nlogs = self.store.list_notification_logs(item.id, limit=20)
      let out : Map[String, Json] = Map([])
      out["item"] = item.to_json()
      out["comments"] = Json::array(comments.map(fn(c) { c.to_json() }))
      out["mergedChildren"] = Json::array(
        merged_children.map(fn(c) { c.to_json() }),
      )
      out["notificationLogs"] = Json::array(nlogs.map(fn(l) { l.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // PUT /api/items/:id
    if req.meth == @http.Put && segs.length() == 3 && segs[1] == "items" {
      let body = read_optional_json_object(body_reader)
      let input = parse_update_feedback_input(body)
      let (updated, prev_status, status_changed) = self.store.update_item(
        segs[2],
        user,
        input,
      )
      let (notified, notified_count) = if status_changed {
        self.notify_status_transition(
          updated,
          prev_status,
          operator_token=Some(user.token),
        )
      } else {
        (false, 0)
      }
      self.sync_admin_badges()
      let out : Map[String, Json] = Map([])
      out["item"] = updated.to_json()
      out["notified"] = Json::boolean(notified)
      out["notifiedCount"] = Json::number(notified_count.to_double())
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // DELETE /api/items/:id
    if req.meth == @http.Delete && segs.length() == 3 && segs[1] == "items" {
      drain_body(body_reader)
      self.store.delete_item(segs[2], user)
      self.sync_admin_badges()
      let out : Map[String, Json] = Map([])
      out["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // POST /api/items/:id/vote
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[1] == "items" &&
      segs[3] == "vote" {
      drain_body(body_reader)
      let res = self.store.toggle_vote(
        segs[2],
        voter_key,
        "internal",
        user.userid,
        user.nickname,
      )
      @plugin_kit.send_json(conn, 200, res.to_json())
      return
    }

    // POST /api/items/:id/subscribe
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[1] == "items" &&
      segs[3] == "subscribe" {
      let body = read_optional_json_object(body_reader)
      let action = json_str(body, "action", "").trim().to_owned()
      let res = self.store.toggle_subscription(
        segs[2],
        voter_key,
        "internal",
        user.userid,
        user.nickname,
        user.email,
        force_action=action,
      )
      @plugin_kit.send_json(conn, 200, res.to_json())
      return
    }

    // POST /api/items/:id/comments
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[1] == "items" &&
      segs[3] == "comments" {
      let body = read_optional_json_object(body_reader)
      let wants_internal = json_bool(body, "isInternalNote", false)
      let wants_official = json_bool(body, "isOfficial", user.is_admin)
      let is_internal_note = user.is_admin && wants_internal
      let author_type = if user.is_admin && wants_official {
        "official"
      } else {
        "member"
      }
      let cmt = self.store.add_comment(
        segs[2],
        author_type,
        user.userid,
        user.nickname,
        user.avatar,
        json_str(body, "body", ""),
        is_internal_note,
      )
      let out : Map[String, Json] = Map([])
      out["comment"] = cmt.to_json()
      @plugin_kit.send_json(conn, 201, Json::object(out))
      return
    }

    // POST /api/items/:id/merge
    if req.meth == @http.Post &&
      segs.length() == 4 &&
      segs[1] == "items" &&
      segs[3] == "merge" {
      let body = read_optional_json_object(body_reader)
      let target_id = json_str(body, "targetId", "").trim().to_owned()
      let merged_target = self.store.merge_item(segs[2], target_id, user)
      self.sync_admin_badges()
      let out : Map[String, Json] = Map([])
      out["targetItem"] = merged_target.to_json()
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // GET /api/changelogs
    if req.meth == @http.Get && segs == ["api", "changelogs"] {
      drain_body(body_reader)
      let board_id = query.get("boardId").unwrap_or("")
      let logs = self.store.list_changelogs(board_id~, published_only=false)
      let arr : Array[Json] = []
      for cl in logs {
        let linked = self.store.resolve_items_by_ids(cl.linked_item_ids)
        arr.push(cl.to_json(linked_items=linked))
      }
      let out : Map[String, Json] = Map([])
      out["changelogs"] = Json::array(arr)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // POST /api/changelogs
    if req.meth == @http.Post && segs == ["api", "changelogs"] {
      let body = read_optional_json_object(body_reader)
      let created = self.store.create_changelog(
        user,
        parse_changelog_input(body),
      )
      let linked = self.store.resolve_items_by_ids(created.linked_item_ids)
      let out : Map[String, Json] = Map([])
      out["changelog"] = created.to_json(linked_items=linked)
      @plugin_kit.send_json(conn, 201, Json::object(out))
      return
    }

    // PUT /api/changelogs/:id
    if req.meth == @http.Put && segs.length() == 3 && segs[1] == "changelogs" {
      let body = read_optional_json_object(body_reader)
      let updated = self.store.update_changelog(
        segs[2],
        user,
        parse_changelog_input(body),
      )
      let linked = self.store.resolve_items_by_ids(updated.linked_item_ids)
      let out : Map[String, Json] = Map([])
      out["changelog"] = updated.to_json(linked_items=linked)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // DELETE /api/changelogs/:id
    if req.meth == @http.Delete &&
      segs.length() == 3 &&
      segs[1] == "changelogs" {
      drain_body(body_reader)
      self.store.delete_changelog(segs[2], user)
      let out : Map[String, Json] = Map([])
      out["ok"] = Json::boolean(true)
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // GET /api/projects
    if req.meth == @http.Get && segs == ["api", "projects"] {
      drain_body(body_reader)
      let projects = self.list_host_projects(Some(user.token))
      let out : Map[String, Json] = Map([])
      out["projects"] = Json::array(projects.map(fn(p) { p.to_json() }))
      @plugin_kit.send_json(conn, 200, Json::object(out))
      return
    }

    // GET /api/dialogs (group dialogs for product notification group binding)
    if req.meth == @http.Get && segs == ["api", "dialogs"] {
      drain_body(body_reader)
      let dialogs = self.list_host_dialogs(Some(user.token))
      let out : Map[String, Json] = Map([])
      out["dialogs"] = Json::array(dialogs.map(fn(d) { d.to_json() }))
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
pub async fn AppState::serve(self : AppState, srv : @http.Server) -> Unit {
  srv.run_forever((req, body_reader, conn) => {
    self.handle_request(req, body_reader, conn)
  }) catch {
    _ => ()
  }
}
