///|
/// DooTask host integration: token verification (exact CRM admin rules), user profile resolution,
/// bot auto-provisioning & messaging, task dialog integration, and project listing.

///|
const TOKEN_CACHE_TTL_MS : Int64 = 60_000L

///|
pub(all) struct TokenCacheEntry {
  userid : Int32
  identity : Array[String]
  expires_at : Int64
}

///|
pub(all) enum AddBotResult {
  Ok(Int32?)
  NoPermission(String)
  BotUnconfigured(String)
  Error(String)
}

///|
pub(all) struct CreatedDooTaskTask {
  task_id : Int32
  name : String
  dialog_id : Int32?
}

///|
/// Normalize DooTask `userimg` to a same-origin browser-loadable path when coming from internal hosts.
pub fn normalize_avatar(
  raw : String,
  dootask_server~ : String = "http://nginx",
) -> String? {
  let mut s = raw.trim().to_owned()
  if s == "" {
    return None
  }
  if s.has_prefix("{{RemoteURL}}/") {
    s = "/" + s[14:].to_owned()
  } else if s.has_prefix("{{RemoteURL}}") {
    s = "/" + s[13:].to_owned()
  }
  let mut origin = dootask_server.trim().to_owned()
  while origin.length() > 0 && origin[origin.length() - 1] == '/' {
    origin = origin[:origin.length() - 1].to_owned()
  }
  if origin != "" && s.has_prefix(origin) {
    s = s[origin.length():].to_owned()
  }
  // Strip http(s)://(nginx|localhost|127.0.0.1)(:port)?
  let lower = s.to_lower()
  let after_scheme = if lower.has_prefix("http://") {
    Some(7)
  } else if lower.has_prefix("https://") {
    Some(8)
  } else {
    None
  }
  if after_scheme is Some(start) {
    let rest = s[start:].to_owned()
    let rest_lower = rest.to_lower()
    let mut slash_pos = rest.length()
    for i in 0..<rest.length() {
      if rest[i] == '/' {
        slash_pos = i
        break
      }
    }
    let host_port = rest_lower[:slash_pos].to_owned()
    let host = match host_port.find(":") {
      Some(colon) => host_port[:colon].to_owned()
      None => host_port
    }
    if host == "nginx" || host == "localhost" || host == "127.0.0.1" {
      s = rest[slash_pos:].to_owned()
    }
  }
  if s == "" { None } else { Some(s) }
}

///|
/// Exact CRM admin determination rule (100% compatible with original lib/auth.ts):
/// - If `CRM_ADMIN_USER_IDS` is configured (non-empty), ONLY users in that list are admins.
/// - Otherwise, falls back to DooTask system admin (`identity` includes `"admin"`).
pub fn is_crm_admin(
  admin_user_ids : Array[Int32],
  userid : Int32,
  identity : Array[String],
) -> Bool {
  if !admin_user_ids.is_empty() {
    admin_user_ids.contains(userid)
  } else {
    identity.contains("admin")
  }
}

///|
fn make_dt_client(dootask_server : String, token : String) -> @server.DooTaskClient {
  @server.DooTaskClient::new(
    token,
    server=dootask_server,
    user_cache_ttl_ms=0L,
  )
}

///|
pub async fn AppState::verify_user_token(
  self : AppState,
  token : String?,
) -> (Int32, Array[String])? {
  let tok = match token {
    Some(t) if t != "" => t
    _ => return None
  }
  let now = @async.now()
  if self.token_cache.get(tok) is Some(entry) {
    if entry.expires_at > now {
      return Some((entry.userid, entry.identity))
    } else {
      self.token_cache.remove(tok)
    }
  }
  let client = make_dt_client(self.config.dootask_server, tok)
  let info = client.get_user_info(no_cache=true) catch {
    e => {
      println("[crm] verifyUserToken failed: \{@debug.to_string(e)}")
      return None
    }
  }
  if info.userid <= 0 {
    return None
  }
  // Sweep expired entries
  let expired : Array[String] = []
  for k, v in self.token_cache {
    if v.expires_at <= now {
      expired.push(k)
    }
  }
  for k in expired {
    self.token_cache.remove(k)
  }
  self.token_cache[tok] = {
    userid: info.userid,
    identity: info.identity,
    expires_at: now + TOKEN_CACHE_TTL_MS,
  }
  Some((info.userid, info.identity))
}

///|
/// Resolve current request user, preserving 100% of original lib/auth.ts behavior.
pub async fn AppState::resolve_user(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser {
  let token = @plugin_kit.extract_bearer_token(headers)
  if self.auth_hook is Some(hook) {
    match hook(token) {
      Some((uid, identity)) =>
        return {
          user_id: uid,
          is_admin: is_crm_admin(self.config.admin_user_ids, uid, identity),
        }
      None => ()
    }
  } else if self.verify_user_token(token) is Some((uid, identity)) {
    return {
      user_id: uid,
      is_admin: is_crm_admin(self.config.admin_user_ids, uid, identity),
    }
  }
  if self.config.dev_bypass_auth {
    let fallback = if !self.config.admin_user_ids.is_empty() {
      self.config.admin_user_ids[0]
    } else {
      1
    }
    return { user_id: fallback, is_admin: true }
  }
  { user_id: 0, is_admin: false }
}

///|
/// Resolve a batch of user IDs into display profiles (nickname + avatar).
pub async fn AppState::resolve_users(
  self : AppState,
  ids : Array[Int32],
  token : String?,
) -> Map[Int32, UserLite] {
  let result : Map[Int32, UserLite] = Map([])
  let missing : Array[Int32] = []
  for id in ids {
    if result.contains(id) {
      continue
    }
    if self.user_cache.get(id) is Some(cached) {
      result[id] = cached
    } else {
      missing.push(id)
    }
  }

  let effective_token = match token {
    Some(t) if t != "" => Some(t)
    _ => {
      let cfg = self.store.get_bot_config() catch {
        _ => { token: None, userid: None, name: None }
      }
      cfg.token
    }
  }

  if !missing.is_empty() {
    if effective_token is Some(tok) && tok != "" {
      let client = make_dt_client(self.config.dootask_server, tok)
      let fetched = client.get_users_basic(missing) catch { _ => [] }
      for u in fetched {
        let nick = u.nickname.trim().to_owned()
        let email = u.email.trim().to_owned()
        let avatar = normalize_avatar(
          u.userimg,
          dootask_server=self.config.dootask_server,
        )
        let item : UserLite = {
          userid: u.userid,
          nickname: if nick == "" { "用户#\{u.userid}" } else { nick },
          email: if email == "" { None } else { Some(email) },
          avatar,
        }
        self.user_cache[u.userid] = item
        result[u.userid] = item
      }
    }
  }

  for id in missing {
    if !result.contains(id) {
      result[id] = {
        userid: id,
        nickname: "用户#\{id}",
        email: None,
        avatar: None,
      }
    }
  }
  result
}

///|
pub async fn AppState::send_task_message(
  self : AppState,
  dialog_id : Int32?,
  text : String,
) -> Bool {
  let did = match dialog_id {
    Some(d) if d > 0 => d
    _ => return false
  }
  if self.send_msg_hook is Some(hook) {
    return hook(did, text)
  }
  let bot_cfg = self.store.get_bot_config() catch { _ => return false }
  let bot_tok = match bot_cfg.token {
    Some(t) if t != "" => t
    _ => return false
  }
  let client = make_dt_client(self.config.dootask_server, bot_tok)
  let body : Map[String, Json] = Map([])
  body["dialog_id"] = Json::number(did.to_double())
  body["text"] = Json::string(text)
  body["text_type"] = Json::string("md")
  body["update_mark"] = Json::string("no")
  try {
    let _ = client.post("/api/dialog/msg/sendtext", body=Json::object(body))
    true
  } catch {
    e => {
      println("[crm] sendTaskMessage failed: \{@debug.to_string(e)}")
      false
    }
  }
}

///|
pub async fn AppState::notify_task_links(
  self : AppState,
  entity_type : String,
  entity_id : Int32,
  text : String,
) -> Unit {
  let enabled = self.store.is_notify_enabled() catch { _ => return }
  if !enabled {
    return
  }
  let links = self.store.list_task_links(entity_type, entity_id) catch {
    _ => return
  }
  for link in links {
    if link.dialog_id is Some(did) && did > 0 {
      let _ = self.send_task_message(Some(did), text)
    }
  }
}

///|
fn AppState::effective_bot_name(self : AppState) -> String {
  let stored = self.store.get_setting(SETTING_BOT_NAME) catch { _ => None }
  match stored {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => DEFAULT_BOT_NAME
  }
}

///|
pub async fn AppState::rename_bot(
  self : AppState,
  bot_user_id : Int32,
  name : String,
  operator_token : String?,
) -> Bool {
  let tok = match operator_token {
    Some(t) if t != "" && bot_user_id > 0 && name != "" => t
    _ => return false
  }
  let client = make_dt_client(self.config.dootask_server, tok)
  let body : Map[String, Json] = Map([])
  body["id"] = Json::number(bot_user_id.to_double())
  body["name"] = Json::string(name)
  try {
    let _ = client.post("/api/users/bot/edit", body=Json::object(body))
    true
  } catch {
    e => {
      println("[crm] renameBot failed: \{@debug.to_string(e)}")
      false
    }
  }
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
  let send_body : Map[String, Json] = Map([])
  send_body["dialog_id"] = Json::number(dialog_id.to_double())
  send_body["text"] = Json::string("/token")
  let _ = client.post("/api/dialog/msg/sendtext", body=Json::object(send_body)) catch {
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
pub async fn AppState::ensure_crm_bot(
  self : AppState,
  operator_token : String?,
) -> (Int32, String)? {
  let cfg = self.store.get_bot_config() catch {
    _ => { token: None, userid: None, name: None }
  }
  if cfg.token is Some(t) && t != "" && cfg.userid is Some(uid) && uid > 0 {
    return Some((uid, t))
  }
  let tok = match operator_token {
    Some(t) if t != "" => t
    _ => return None
  }
  let client = make_dt_client(self.config.dootask_server, tok)
  let name = self.effective_bot_name()
  let mut bot_id : Int32 = 0
  try {
    let list_raw = client.get("/api/users/bot/list")
    if list_raw is Object(m) && m.get("list") is Some(Array(items)) {
      for item in items {
        if item is Object(im) && json_str(im, "name", "") == name {
          let bid = json_int(im, "id", 0)
          if bid > 0 {
            bot_id = bid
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
      e => {
        println("[crm] ensureCrmBot create failed: \{@debug.to_string(e)}")
        return None
      }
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
    Some(bot_tok) => {
      self.store.set_setting(SETTING_BOT_USERID, Some(bot_id.to_string())) catch {
        _ => ()
      }
      self.store.set_setting(SETTING_BOT_TOKEN, Some(bot_tok)) catch {
        _ => ()
      }
      self.store.set_setting(SETTING_BOT_NAME, Some(name)) catch { _ => () }
      Some((bot_id, bot_tok))
    }
  }
}

///|
pub async fn AppState::add_bot_to_task(
  self : AppState,
  task_id : Int32,
  operator_token : String?,
) -> AddBotResult {
  if self.add_bot_hook is Some(hook) {
    return hook(task_id, operator_token)
  }
  let tok = match operator_token {
    Some(t) if t != "" => t
    _ => return NoPermission("缺少用户凭据，无法将机器人加入任务")
  }
  let bot_id = match self.ensure_crm_bot(Some(tok)) {
    Some((uid, _)) => uid
    None =>
      return BotUnconfigured(
        "无法创建或获取 CRM 机器人（请确认插件能访问主程序）",
      )
  }
  let client = make_dt_client(self.config.dootask_server, tok)
  try {
    let q : Map[String, String] = Map([])
    q["task_id"] = task_id.to_string()
    let td = client.get("/api/project/task/dialog", query=q)
    let dialog_id = match td {
      Object(m) => json_int(m, "dialog_id", 0)
      _ => 0
    }
    if dialog_id <= 0 {
      return Error("无法获取任务对话")
    }
    let add_body : Map[String, Json] = Map([])
    add_body["dialog_id"] = Json::number(dialog_id.to_double())
    add_body["userids"] = Json::array([Json::number(bot_id.to_double())])
    let _ = client.post(
      "/api/dialog/group/adduser",
      body=Json::object(add_body),
    )
    Ok(Some(dialog_id))
  } catch {
    e => {
      let msg = @debug.to_string(e)
      let lower = msg.to_lower()
      let no_perm = msg.contains("权限") ||
        lower.contains("permission") ||
        msg.contains("管理员") ||
        msg.contains("群主") ||
        msg.contains("不在")
      if no_perm {
        NoPermission("无权把机器人加入该任务（需要是任务成员）")
      } else {
        Error("关联失败：\{msg}")
      }
    }
  }
}

///|
pub async fn AppState::verify_bot_token(
  self : AppState,
  token : String,
) -> (Int32, String)? {
  if self.verify_bot_hook is Some(hook) {
    return hook(token)
  }
  let client = make_dt_client(self.config.dootask_server, token)
  let u = client.get_user_info(no_cache=true) catch { _ => return None }
  if u.userid <= 0 {
    return None
  }
  let nick = u.nickname.trim().to_owned()
  Some((u.userid, if nick == "" { "用户#\{u.userid}" } else { nick }))
}

///|
pub async fn AppState::list_projects_with_columns(
  self : AppState,
  token : String?,
) -> Array[ProjectLite] {
  let tok = match token {
    Some(t) if t != "" => t
    _ => return []
  }
  let client = make_dt_client(self.config.dootask_server, tok)
  let q : Map[String, String] = Map([])
  q["getcolumn"] = "yes"
  q["pagesize"] = "100"
  let res = client.get("/api/project/lists", query=q) catch {
    e => {
      println("[crm] listProjectsWithColumns failed: \{@debug.to_string(e)}")
      return []
    }
  }
  let rows : Array[Json] = match res {
    Object(m) =>
      match m.get("data") {
        Some(Array(a)) => a
        _ => []
      }
    Array(a) => a
    _ => []
  }
  let out : Array[ProjectLite] = []
  for item in rows {
    if item is Object(pm) {
      let pid = json_int(pm, "id", 0)
      if pid <= 0 {
        continue
      }
      let pname = json_str(pm, "name", "项目 #\{pid}")
      let cols : Array[ProjectColumnLite] = []
      if pm.get("project_column") is Some(Array(carr)) {
        for citem in carr {
          if citem is Object(cm) {
            cols.push({ id: json_int(cm, "id", 0), name: json_str(cm, "name", "") })
          }
        }
      }
      out.push({ id: pid, name: pname, columns: cols })
    }
  }
  out
}

///|
pub async fn AppState::create_dootask_task(
  self : AppState,
  project_id : Int32,
  column_id : Int32?,
  name : String,
  token : String?,
) -> CreatedDooTaskTask? {
  let tok = match token {
    Some(t) if t != "" => t
    _ => return None
  }
  let client = make_dt_client(self.config.dootask_server, tok)
  let body : Map[String, Json] = Map([])
  body["project_id"] = Json::number(project_id.to_double())
  if column_id is Some(cid) && cid > 0 {
    body["column_id"] = Json::number(cid.to_double())
  }
  body["name"] = Json::string(name)
  let res = client.post("/api/project/task/add", body=Json::object(body)) catch {
    e => {
      println("[crm] createTask failed: \{@debug.to_string(e)}")
      return None
    }
  }
  match res {
    Object(m) => {
      let tid = json_int(m, "id", 0)
      if tid <= 0 {
        return None
      }
      let tname = json_str(m, "name", name)
      let did = json_opt_int(m, "dialog_id")
      Some({ task_id: tid, name: tname, dialog_id: did })
    }
    _ => None
  }
}

///|
pub async fn AppState::sync_user_badge(
  self : AppState,
  userid : Int32,
  count : Int32,
) -> Unit {
  if userid <= 0 || self.config.app_id == "" || self.config.app_secret == "" {
    return
  }
  let client = @server.DooTaskClient::new(
    "",
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let _ = client.set_app_badge(
    userid,
    count=if count > 0 { count } else { 0 },
    dot=false,
    menu_key="home",
  ) catch {
    e => {
      println("[crm] sync badge userid=\{userid} failed: \{@debug.to_string(e)}")
      Json::null()
    }
  }
}

///|
pub async fn AppState::sync_overdue_badges(
  self : AppState,
  owner_ids : Array[Int32],
  request_user~ : AuthUser? = None,
) -> Unit {
  if self.config.app_id == "" || self.config.app_secret == "" {
    return
  }
  let targets : Array[Int32] = []
  for id in owner_ids {
    if id > 0 && !targets.contains(id) {
      targets.push(id)
    }
  }
  for id in self.config.admin_user_ids {
    if id > 0 && !targets.contains(id) {
      targets.push(id)
    }
  }
  if request_user is Some(u) && u.user_id > 0 && !targets.contains(u.user_id) {
    targets.push(u.user_id)
  }
  for uid in targets {
    let is_admin = match request_user {
      Some(u) if u.user_id == uid => u.is_admin
      _ => self.config.admin_user_ids.contains(uid)
    }
    let cnt = self.store.count_overdue_follow_ups({ user_id: uid, is_admin }) catch {
      _ => continue
    }
    self.sync_user_badge(uid, cnt)
  }
}

///|
pub async fn AppState::sync_all_overdue_badges(
  self : AppState,
  extra_user_ids~ : Array[Int32] = [],
) -> Unit {
  if self.config.app_id == "" || self.config.app_secret == "" {
    return
  }
  let owners = self.store.list_overdue_owner_ids() catch { _ => [] }
  for uid in extra_user_ids {
    if uid > 0 && !owners.contains(uid) {
      owners.push(uid)
    }
  }
  self.sync_overdue_badges(owners)
}
