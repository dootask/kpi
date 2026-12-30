///|
/// DooTask organization tree, user resolution, bot notifications (`.open-micro-app`),
/// menu unread badge sync (`setAppBadge`), and periodic schedule/expiry processor.

///|
/// Build Markdown bot card for announcement publish or unread nudge
/// (pure bold text without emojis, `.open-micro-app` with `data-app-key="home"`).
pub fn build_announcement_bot_markdown(
  announcement : Announcement,
  kind : String,
  app_id~ : String = "announcements",
) -> String {
  let prefix = if kind == "nudge" {
    "【必读催办】"
  } else if announcement.require_ack {
    "【必读公告】"
  } else {
    "【企业公告】"
  }
  let cat_name = announcement.category_name.unwrap_or("企业公告")
  let lines : Array[String] = [
    "**\{prefix}\{announcement.title}**",
    "- **分类**：\{cat_name}",
    "- **发布人**：\{announcement.author_name}",
  ]
  if announcement.summary != "" {
    let summary_short = if announcement.summary.length() > 120 {
      announcement.summary[:120].to_owned()
    } else {
      announcement.summary
    }
    lines.push("- **摘要**：\{summary_short}")
  }
  if announcement.require_ack {
    lines.push("- **回执要求**：需阅读并点击「我已阅读并知晓」完成签收")
  }
  let label = if announcement.require_ack {
    "立即查看并签收回执"
  } else {
    "查看公告详情"
  }
  let q : Map[String, String] = Map([])
  q["announcementId"] = announcement.id
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      app_id,
      label,
      query=q,
      app_key="home",
    ),
  )
  lines.join("\n")
}

///|
fn AppState::make_client(self : AppState, token : String) -> @server.DooTaskClient {
  @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
}

///|
/// Fetch flattened organization departments (`GET /api/contacts/departments`).
pub async fn AppState::list_contacts_departments(
  self : AppState,
  token : String?,
) -> Array[DepartmentLite] {
  if self.departments_hook is Some(hook) {
    return hook()
  }
  let tok = match token {
    Some(t) if t != "" && t != "dev_bypass" => t
    _ =>
      if self.config.dev_bypass_auth {
        return [
          {
            id: 10,
            name: "研发中心",
            parent_id: 0,
            owner_userid: 1,
            level: 0,
            member_count: 2,
            total_count: 5,
          },
          {
            id: 11,
            name: "前端工程组",
            parent_id: 10,
            owner_userid: 2,
            level: 1,
            member_count: 3,
            total_count: 3,
          },
          {
            id: 20,
            name: "产品与设计部",
            parent_id: 0,
            owner_userid: 3,
            level: 0,
            member_count: 2,
            total_count: 2,
          },
          {
            id: 30,
            name: "行政与合规部",
            parent_id: 0,
            owner_userid: 1,
            level: 0,
            member_count: 2,
            total_count: 2,
          },
        ]
      } else {
        return []
      }
  }
  let client = self.make_client(tok)
  let raw = @plugin_kit.get_departments(client) catch { _ => return [] }
  raw.map(d => {
    id: d.id,
    name: d.name,
    parent_id: d.parent_id,
    owner_userid: d.owner_userid,
    level: d.level,
    member_count: d.member_count,
    total_count: d.total_count,
  })
}

///|
/// Fetch current user's department IDs (`GET /api/users/info/departments`).
pub async fn AppState::list_user_department_ids(
  self : AppState,
  token : String?,
) -> Array[Int32] {
  if self.user_depts_hook is Some(hook) {
    return hook(token.unwrap_or(""))
  }
  let tok = match token {
    Some(t) if t != "" && t != "dev_bypass" => t
    _ => return []
  }
  let client = self.make_client(tok)
  let raw = client.get("/api/users/info/departments") catch { _ => return [] }
  let arr : Array[Json] = match raw {
    Array(a) => a
    Object(m) =>
      match m.get("data") {
        Some(Array(a)) => a
        _ => []
      }
    _ => []
  }
  let out : Array[Int32] = []
  for item in arr {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      if id > 0 && !out.contains(id) {
        out.push(id)
      }
    }
  }
  out
}

///|
/// Paginated user search via `GET /api/users/search` (up to 10 pages * 100).
async fn search_users_paginated(
  client : @server.DooTaskClient,
  department_ids~ : Array[Int32] = [],
) -> Array[UserLite] {
  let collected : Array[UserLite] = []
  for page in 1..<=10 {
    let chunk = @plugin_kit.search_users(
      client,
      departments=department_ids,
      page~,
      pagesize=100,
      include_bots=false,
      include_disabled=false,
    ) catch {
      _ => break
    }
    for u in chunk {
      collected.push({
        userid: u.userid,
        nickname: u.nickname,
        email: u.email,
        avatar: u.userimg,
      })
    }
    if chunk.length() < 100 {
      break
    }
  }
  dedupe_users(collected)
}

///|
/// Fetch basic profiles for specific user IDs (`GET /api/users/basic`).
pub async fn AppState::fetch_users_basic_info(
  self : AppState,
  token : String?,
  user_ids : Array[Int32],
) -> Array[UserLite] {
  let clean : Array[Int32] = []
  for id in user_ids {
    if id > 0 && !clean.contains(id) {
      clean.push(id)
    }
  }
  if clean.is_empty() {
    return []
  }
  let tok = match token {
    Some(t) if t != "" && t != "dev_bypass" => t
    _ =>
      return clean.map(id => {
        userid: id,
        nickname: "用户#\{id}",
        email: "",
        avatar: "",
      })
  }
  let client = self.make_client(tok)
  let buf = StringBuilder()
  for i, id in clean {
    if i > 0 {
      buf.write_char(',')
    }
    buf.write_string(id.to_string())
  }
  let q : Map[String, String] = Map([])
  q["userid"] = buf.to_string()
  let raw = client.get("/api/users/basic", query=q) catch {
    _ =>
      return clean.map(id => {
        userid: id,
        nickname: "用户#\{id}",
        email: "",
        avatar: "",
      })
  }
  let arr : Array[Json] = match raw {
    Array(a) => a
    Object(m) =>
      match m.get("data") {
        Some(Array(a)) => a
        _ => []
      }
    _ => []
  }
  let by_id : Map[Int32, UserLite] = Map([])
  for item in arr {
    if item is Object(m) {
      let uid = json_int(m, "userid", 0)
      if uid > 0 {
        let nick = json_str(m, "nickname", "").trim().to_owned()
        by_id[uid] = {
          userid: uid,
          nickname: if nick == "" { "用户#\{uid}" } else { nick },
          email: json_str(m, "email", ""),
          avatar: client.normalize_avatar(json_str(m, "userimg", "")),
        }
      }
    }
  }
  clean.map(id => match by_id.get(id) {
    Some(u) => u
    None => { userid: id, nickname: "用户#\{id}", email: "", avatar: "" }
  })
}

///|
/// Resolve target audience user snapshot according to announcement scope.
pub async fn AppState::resolve_target_users_for_scope(
  self : AppState,
  token : String?,
  scope_type : String,
  scope_department_ids : Array[Int32],
  include_sub_departments : Bool,
  scope_user_ids : Array[Int32],
  scope_users : Array[UserLite],
  fallback_author : UserLite?,
) -> Array[UserLite] {
  if scope_type == "users" {
    let provided = dedupe_users(scope_users)
    if provided.length() >= scope_user_ids.length() && !provided.is_empty() {
      return provided
    }
    return self.fetch_users_basic_info(token, scope_user_ids)
  }

  let tok = match token {
    Some(t) if t != "" && t != "dev_bypass" => t
    _ =>
      return match fallback_author {
        Some(a) => [a]
        None => []
      }
  }
  if self.auth_hook is Some(_) {
    // In unit tests without real DooTask server, avoid hanging network calls
    return match fallback_author {
      Some(a) => [a]
      None => []
    }
  }

  let client = self.make_client(tok)
  if scope_type == "departments" {
    let all_depts = self.list_contacts_departments(token)
    let expanded = expand_department_ids(
      scope_department_ids,
      all_depts,
      include_sub_departments,
    )
    if expanded.is_empty() {
      return []
    }
    return search_users_paginated(client, department_ids=expanded)
  }

  // scope_type == "all"
  search_users_paginated(client)
}

///|
async fn fetch_bot_token(
  client : @server.DooTaskClient,
  bot_user_id : Int32,
) -> String? {
  let open_body : Map[String, Json] = Map([])
  open_body["userid"] = Json::number(bot_user_id.to_double())
  let dlg = client.post("/api/dialog/open/user", body=Json::object(open_body)) catch {
    _ => return None
  }
  let dialog_id = match dlg {
    Object(m) => json_int(m, "id", 0)
    _ => 0
  }
  if dialog_id <= 0 {
    return None
  }
  let _ = client.send_text_message(dialog_id, "/token", text_type="text") catch {
    _ => return None
  }
  for _ in 0..<6 {
    @async.sleep(1500)
    let q : Map[String, String] = Map([])
    q["dialog_id"] = dialog_id.to_string()
    q["take"] = "10"
    let res = client.get("/api/dialog/msg/list", query=q) catch {
      _ => continue
    }
    if res is Object(m) && m.get("list") is Some(Array(items)) {
      for item in items {
        if item is Object(im) && json_str(im, "type", "") == "template" {
          if im.get("msg") is Some(Object(mm)) &&
            json_str(mm, "type", "") == "/token" {
            if mm.get("data") is Some(Object(dm)) {
              let tok = json_str(dm, "token", "").trim().to_owned()
              if tok != "" {
                return Some(tok)
              }
            }
          }
        }
      }
    }
  }
  None
}

///|
pub async fn AppState::ensure_bot(
  self : AppState,
  operator_token : String?,
) -> BotConfig? {
  let cached = self.store.get_bot_config() catch { _ => return None }
  if cached.token is Some(_) {
    return Some(cached)
  }
  let tok = match operator_token {
    Some(t) if t != "" && t != "dev_bypass" => t
    _ => return None
  }
  if self.auth_hook is Some(_) {
    return None
  }
  let client = self.make_client(tok)
  let name = if cached.name == "" { DEFAULT_BOT_NAME } else { cached.name }
  let mut bot_id : Int32 = 0
  try {
    let list_raw = client.get("/api/users/bot/list")
    if list_raw is Object(m) && m.get("list") is Some(Array(items)) {
      for item in items {
        if item is Object(im) && json_str(im, "name", "") == name {
          bot_id = json_int(im, "id", 0)
          if bot_id > 0 {
            break
          }
        }
      }
    }
  } catch {
    _ => ()
  }
  if bot_id <= 0 {
    let body : Map[String, Json] = Map([])
    body["name"] = Json::string(name)
    let created = client.post("/api/users/bot/edit", body=Json::object(body)) catch {
      _ => return None
    }
    if created is Object(m) {
      bot_id = json_int(m, "id", 0)
    }
  }
  if bot_id <= 0 {
    return None
  }
  match fetch_bot_token(client, bot_id) {
    None => None
    Some(bot_token) => {
      let cfg : BotConfig = {
        userid: Some(bot_id),
        token: Some(bot_token),
        name,
      }
      self.store.set_bot_config(cfg) catch { _ => () }
      Some(cfg)
    }
  }
}

///|
pub async fn AppState::notify_user(
  self : AppState,
  userid : Int32,
  text : String,
  operator_token~ : String? = None,
) -> Bool {
  if userid <= 0 || text == "" {
    return false
  }
  if self.notify_hook is Some(hook) {
    return hook(userid, text)
  }
  // 1. Prefer dedicated plugin bot
  match self.ensure_bot(operator_token) {
    Some(bot) if bot.token is Some(btok) => {
      let client = self.make_client(btok)
      let open_body : Map[String, Json] = Map([])
      open_body["userid"] = Json::number(userid.to_double())
      let dlg = client.post("/api/dialog/open/user", body=Json::object(open_body)) catch {
        _ => Json::null()
      }
      let dialog_id = match dlg {
        Object(m) => json_int(m, "id", 0)
        _ => 0
      }
      if dialog_id > 0 {
        let sent = try {
          let _ = client.send_text_message(dialog_id, text, text_type="md")
          true
        } catch {
          _ => false
        }
        if sent {
          return true
        }
      }
    }
    _ => ()
  }
  // 2. Fallback to operator token send_bot_message
  if operator_token is Some(otok) && otok != "" && otok != "dev_bypass" {
    let client = self.make_client(otok)
    let ok = try {
      let _ = client.send_bot_message(
        userid,
        text,
        bot_name=DEFAULT_BOT_NAME,
      )
      true
    } catch {
      _ => false
    }
    if ok {
      return true
    }
  }
  // 3. Fallback to service token if APP_SECRET is configured
  if self.config.app_secret != "" {
    let ok = try {
      let svc_client = self.service_tokens.get_client()
      let _ = svc_client.send_bot_message(
        userid,
        text,
        bot_name=DEFAULT_BOT_NAME,
      )
      true
    } catch {
      _ => false
    }
    if ok {
      return true
    }
  }
  false
}

///|
/// Sync menu unread badge (`badge_clear_on_open: false`) for a single user.
pub async fn AppState::sync_user_badge(
  self : AppState,
  user_id : Int32,
  user_department_ids~ : Array[Int32] = [],
  all_departments~ : Array[DepartmentLite] = [],
) -> Int32 {
  let count = self.store.count_unread_required_for_user(
    user_id,
    user_department_ids~,
    all_departments~,
  ) catch {
    _ => 0
  }
  if self.badge_hook is Some(hook) {
    hook(user_id, count)
    return count
  }
  if self.config.app_secret == "" {
    return count
  }
  let client = self.make_client("")
  let _ = client.set_app_badge(
    user_id,
    count~,
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
  count
}

///|
/// Batch sync menu unread badges for multiple users.
pub async fn AppState::sync_badges_for_users(
  self : AppState,
  user_ids : Array[Int32],
) -> Unit {
  let seen : Map[Int32, Bool] = Map([])
  for uid in user_ids {
    if uid <= 0 || seen.contains(uid) {
      continue
    }
    seen[uid] = true
    let _ = self.sync_user_badge(uid)
  }
}

///|
/// Push bot notification cards and sync unread badges upon publishing an announcement.
pub async fn AppState::dispatch_announcement_publish_effects(
  self : AppState,
  announcement : Announcement,
  operator_token~ : String? = None,
) -> Int32 {
  let text = build_announcement_bot_markdown(
    announcement,
    "publish",
    app_id=self.config.app_id,
  )
  let targets : Array[Int32] = []
  for uid in announcement.target_user_ids {
    if uid > 0 && !targets.contains(uid) {
      targets.push(uid)
    }
  }
  let limit = if targets.length() > 200 { 200 } else { targets.length() }
  let mut notified : Int32 = 0
  for i in 0..<limit {
    if self.notify_user(targets[i], text, operator_token~) {
      notified += 1
    }
  }
  if announcement.require_ack && !targets.is_empty() {
    self.sync_badges_for_users(targets)
  }
  notified
}

///|
/// Periodic schedule & expiration check (runs every 60s via `@plugin_kit.run_periodic`):
/// 1. Publish due `scheduled` announcements (or mark `expired` if already past `expires_at`);
/// 2. Expire past-due `published` announcements and recalculate unread badges.
pub async fn AppState::run_schedule_check(
  self : AppState,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> ScheduleCheckResult {
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let published_ids : Array[String] = []
  let expired_ids : Array[String] = []

  let due_list = self.store.list_due_scheduled_announcements(now_iso) catch {
    _ => []
  }
  for ann in due_list {
    let already_expired = match ann.expires_at {
      Some(exp) => exp <= now_iso
      None => false
    }
    if already_expired {
      let patch : UpdateAnnouncementPatch = {
        ..UpdateAnnouncementPatch::empty(),
        status: Some("expired"),
        published_at: Some(Some(ann.scheduled_at.unwrap_or(now_iso))),
      }
      let _ = self.store.update_announcement(ann.id, patch) catch { _ => None }
      expired_ids.push(ann.id)
      continue
    }
    let patch : UpdateAnnouncementPatch = {
      ..UpdateAnnouncementPatch::empty(),
      status: Some("published"),
      published_at: Some(Some(now_iso)),
    }
    match (self.store.update_announcement(ann.id, patch) catch { _ => None }) {
      Some(updated) => {
        published_ids.push(updated.id)
        let _ = self.dispatch_announcement_publish_effects(
          updated,
          operator_token=None,
        )
      }
      None => ()
    }
  }

  let expired_list = self.store.list_expired_published_announcements(now_iso) catch {
    _ => []
  }
  let affected_users : Array[Int32] = []
  for ann in expired_list {
    let patch : UpdateAnnouncementPatch = {
      ..UpdateAnnouncementPatch::empty(),
      status: Some("expired"),
    }
    match (self.store.update_announcement(ann.id, patch) catch { _ => None }) {
      Some(updated) => {
        expired_ids.push(updated.id)
        if updated.require_ack {
          for uid in updated.target_user_ids {
            if uid > 0 && !affected_users.contains(uid) {
              affected_users.push(uid)
            }
          }
        }
      }
      None => ()
    }
  }

  if !affected_users.is_empty() {
    self.sync_badges_for_users(affected_users)
  }

  { checked_at: now_iso, published_ids, expired_ids }
}
