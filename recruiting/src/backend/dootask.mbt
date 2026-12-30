///|
/// DooTask bot notification, `.open-micro-app` card builder, menu badge sync,
/// department contacts lookup, and user resolution.

///|
pub fn build_open_candidate_card(
  candidate_id : String,
  label : String,
  app_id~ : String = "recruiting",
) -> String {
  let clean_id = candidate_id.trim().to_owned()
  let q : Map[String, String] = Map([])
  if clean_id != "" {
    q["candidateId"] = clean_id
  } else {
    q["tab"] = "candidates"
  }
  @plugin_kit.build_open_micro_app_link(app_id, label, query=q, app_key="home")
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
    Some(t) if t != "" => t
    _ => return None
  }
  let client = @server.DooTaskClient::new(
    tok,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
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
      let cfg : BotConfig = { userid: Some(bot_id), token: Some(bot_token), name }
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
  // 1. Dedicated plugin bot
  match self.ensure_bot(operator_token) {
    Some(bot) if bot.token is Some(btok) => {
      let client = @server.DooTaskClient::new(
        btok,
        server=self.config.dootask_server,
        appid=self.config.app_id,
        secret=self.config.app_secret,
        user_cache_ttl_ms=0L,
      )
      let open_body : Map[String, Json] = Map([])
      open_body["userid"] = Json::number(userid.to_double())
      let dlg = client.post(
        "/api/dialog/open/user",
        body=Json::object(open_body),
      ) catch {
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
  if operator_token is Some(otok) && otok != "" {
    let client = @server.DooTaskClient::new(
      otok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let ok = try {
      let _ = client.send_bot_message(userid, text, bot_name=DEFAULT_BOT_NAME)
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
pub async fn AppState::sync_user_badge(
  self : AppState,
  user_id : Int32,
  count : Int32,
) -> Unit {
  if user_id <= 0 {
    return
  }
  if self.badge_hook is Some(hook) {
    hook(user_id, count)
    return
  }
  if self.config.app_secret == "" {
    return
  }
  let client = @server.DooTaskClient::new(
    "",
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let _ = client.set_app_badge(user_id, count~, dot=false, menu_key="home") catch {
    _ => Json::null()
  }
}

///|
pub async fn AppState::refresh_recruiting_badges(
  self : AppState,
  extra_user_ids~ : Array[Int32] = [],
) -> Unit {
  let users : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !array_contains_i32(users, id) {
      users.push(id)
    }
  }
  let known = self.store.get_known_recruiter_user_ids() catch { _ => [] }
  for id in known {
    if id > 0 && !array_contains_i32(users, id) {
      users.push(id)
    }
  }
  for id in extra_user_ids {
    if id > 0 && !array_contains_i32(users, id) {
      users.push(id)
    }
  }
  for uid in users {
    let is_adm = array_contains_i32(self.config.admin_user_ids, uid)
    let cnt = self.store.count_pending_new_for_user(uid, is_adm) catch {
      _ => 0
    }
    self.sync_user_badge(uid, cnt)
  }
}

///|
pub async fn AppState::list_contacts_departments(
  self : AppState,
  token : String,
) -> Array[DepartmentLite] {
  if self.departments_hook is Some(hook) {
    return hook(token)
  }
  if token == "" {
    return []
  }
  let client = @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let depts = @plugin_kit.get_departments(client) catch { _ => return [] }
  depts.map(d => {
    id: d.id,
    name: d.name,
    parent_id: d.parent_id,
    level: d.level,
  })
}

///|
pub async fn AppState::resolve_users(
  self : AppState,
  user_ids : Array[Int32],
  operator_token : String,
) -> Array[UserLite] {
  let out : Array[UserLite] = []
  let seen : Map[Int32, Bool] = Map([])
  let client_opt : @server.DooTaskClient? = if operator_token != "" {
    Some(
      @server.DooTaskClient::new(
        operator_token,
        server=self.config.dootask_server,
        appid=self.config.app_id,
        secret=self.config.app_secret,
        user_cache_ttl_ms=0L,
      ),
    )
  } else {
    None
  }
  for uid in user_ids {
    if uid <= 0 || seen.contains(uid) {
      continue
    }
    seen[uid] = true
    match client_opt {
      Some(client) => {
        let resolved = try {
          let q : Map[String, String] = Map([])
          q["userid"] = uid.to_string()
          let raw = client.get("/api/users/basic", query=q)
          let (nick, email, userimg) = match raw {
            Object(m) => {
              let target = match m.get("list") {
                Some(Array(items)) if items.length() > 0 =>
                  match items[0] {
                    Object(first) => first
                    _ => m
                  }
                _ => m
              }
              (
                json_str(target, "nickname", "").trim().to_owned(),
                json_str(target, "email", ""),
                @server.normalize_avatar(
                  json_str(target, "userimg", ""),
                  server=self.config.dootask_server,
                ),
              )
            }
            _ => ("", "", "")
          }
          UserLite::{
            userid: uid,
            nickname: if nick == "" { "用户#\{uid}" } else { nick },
            email,
            avatar: userimg,
          }
        } catch {
          _ =>
            UserLite::{
              userid: uid,
              nickname: "用户#\{uid}",
              email: "",
              avatar: "",
            }
        }
        out.push(resolved)
      }
      None =>
        out.push({
          userid: uid,
          nickname: "用户#\{uid}",
          email: "",
          avatar: "",
        })
    }
  }
  out
}
