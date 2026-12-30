///|
/// Host platform integration: bot DM notifications for outbox flushing,
/// organization departments proxy, badge sync, avatar normalization,
/// and startup/periodic sweeps (exception expiry dedup + outbox delivery + export cleanup).

///|
pub fn normalize_avatar(raw : String, dootask_server~ : String = "") -> String {
  let mut s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    s = "/" + s[14:].to_owned()
  } else if s.has_prefix("{{RemoteURL}}") {
    s = "/" + s[13:].to_owned()
  }
  let origin = dootask_server.trim().to_owned()
  if origin != "" && s.has_prefix(origin) {
    s = s[origin.length():].to_owned()
  }
  s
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
  for _ in 0..<4 {
    @async.sleep(1000)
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
  let cached = self.store.get_bot_config()
  if cached.token != "" {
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
    Some(bot_token) => {
      let cfg : BotConfig = { id: bot_id, name, token: bot_token }
      self.store.save_bot_config(cfg) catch { _ => () }
      Some(cfg)
    }
    None => None
  }
}

///|
pub async fn AppState::deliver_outbox_item(
  self : AppState,
  item : OutboxRecord,
  operator_token~ : String? = None,
) -> Bool {
  if item.target_userid <= 0 {
    self.store.mark_outbox_result(item.id, "sent", "") catch { _ => () }
    return true
  }
  if self.notify_user_hook is Some(hook) {
    let ok = hook(item.target_userid, item.title)
    if ok {
      self.store.mark_outbox_result(item.id, "sent", "") catch { _ => () }
    } else {
      self.store.mark_outbox_result(item.id, "failed", "通知投递失败") catch {
        _ => ()
      }
    }
    return ok
  }
  let bot = match self.ensure_bot(operator_token) {
    Some(b) => b
    None => {
      self.store.mark_outbox_result(
        item.id,
        "failed",
        "未配置通知助手或缺少会话令牌，稍后重试",
      ) catch {
        _ => ()
      }
      return false
    }
  }
  let client = @server.DooTaskClient::new(
    bot.token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let q : Map[String, String] = Map([])
  if item.link_query != "" {
    q["tab"] = item.link_query
  }
  let _ = @plugin_kit.send_bot_card_link(
    client,
    item.target_userid,
    item.title,
    [item.body],
    "查看权限复核待办",
    self.config.app_id,
    query=q,
    app_key="home",
    bot_name=bot.name,
  ) catch {
    e => {
      self.store.mark_outbox_result(
        item.id,
        "failed",
        "发送失败: \{@debug.to_string(e)}",
      ) catch {
        _ => ()
      }
      return false
    }
  }
  self.store.mark_outbox_result(item.id, "sent", "") catch { _ => () }
  true
}

///|
pub async fn AppState::fetch_departments(
  self : AppState,
  token : String?,
) -> Array[DepartmentLite] {
  if self.departments_hook is Some(hook) {
    return hook(token)
  }
  let tok = match token {
    Some(t) if t != "" => t
    _ => return []
  }
  let client = @server.DooTaskClient::new(
    tok,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let raw = @plugin_kit.get_departments(client) catch { _ => return [] }
  raw.map(fn(d) {
    {
      id: d.id,
      name: d.name,
      parent_id: d.parent_id,
      member_count: d.member_count,
    }
  })
}

///|
pub async fn AppState::push_user_badge(
  self : AppState,
  userid : Int32,
  count : Int32,
) -> Unit {
  if userid <= 0 {
    return
  }
  if self.badge_hook is Some(hook) {
    hook(userid, count)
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
  let _ = client.set_app_badge(
    userid,
    count=if count > 0 { count } else { 0 },
    dot=false,
  ) catch {
    _ => Json::null()
  }
}

///|
pub async fn AppState::refresh_all_user_badges(self : AppState) -> Unit {
  let admins = self.store.list_known_admins()
  for uid in admins {
    let cnt = self.store.pending_badge_count()
    self.push_user_badge(uid, cnt)
  }
}

///|
pub fn AppState::run_startup_sweep(self : AppState) -> Unit {
  let _ = self.store.sweep_expired_exceptions(today_ymd_utc()) catch { _ => 0 }
}

///|
pub async fn AppState::run_background_tick(self : AppState) -> Unit {
  let _ = self.store.sweep_expired_exceptions(today_ymd_utc()) catch { _ => 0 }
  let pending = self.store.list_outbox(status="pending", limit=10)
  for item in pending {
    let _ = self.deliver_outbox_item(item)
  }
  self.store.cleanup_expired_exports() catch { _ => () }
}
