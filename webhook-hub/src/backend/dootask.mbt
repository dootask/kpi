///|
/// DooTask Server integration: bot initialization, group/user card delivery,
/// task creation, group/project listing, user resolution, badge sync, and failure alert dispatch.

///|
pub fn build_open_delivery_button(
  app_id : String,
  delivery_id : String,
  label~ : String = "查看投递详情",
) -> String {
  let query : Map[String, String] = Map([])
  query["tab"] = "logs"
  query["deliveryId"] = delivery_id
  @plugin_kit.build_open_micro_app_link(app_id, label, query~, app_key="home")
}

///|
fn make_dootask_client(
  config : AppConfig,
  token : String,
) -> @server.DooTaskClient {
  @server.DooTaskClient::new(
    token,
    server=config.dootask_server,
    appid=config.app_id,
    secret=config.app_secret,
    user_cache_ttl_ms=0L,
    timeout_ms=8000,
  )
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
  let client = make_dootask_client(self.config, tok)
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
pub async fn AppState::invite_bot_to_group(
  self : AppState,
  dialog_id : Int32,
  operator_token : String?,
) -> (Bool, String) {
  if dialog_id <= 0 {
    return (false, "无效的目标群组 ID")
  }
  let tok = match operator_token {
    Some(t) if t != "" => t
    _ => return (false, "缺少操作人凭据，跳过自动拉群")
  }
  let bot = match self.ensure_bot(Some(tok)) {
    Some(b) => b
    None => return (false, "未能初始化「集成助手」机器人")
  }
  let bot_uid = match bot.userid {
    Some(id) if id > 0 => id
    _ => return (false, "未能初始化「集成助手」机器人")
  }
  let client = make_dootask_client(self.config, tok)
  let body : Map[String, Json] = Map([])
  body["dialog_id"] = Json::number(dialog_id.to_double())
  body["userids"] = Json::array([Json::number(bot_uid.to_double())])
  try {
    let _ = client.post("/api/dialog/group/adduser", body=Json::object(body))
    (true, "已自动将「集成助手」机器人加入目标群组")
  } catch {
    err => (false, "自动拉群失败：\{@debug.to_string(err)}")
  }
}

///|
pub async fn AppState::send_bot_card_to_user(
  self : AppState,
  userid : Int32,
  text : String,
  operator_token~ : String? = None,
) -> (Bool, String?) {
  if userid <= 0 {
    return (false, Some("无效的目标成员 ID"))
  }
  if self.message_hook is Some(hook) {
    return hook("user", userid, text)
  }
  match self.ensure_bot(operator_token) {
    Some(bot) if bot.token is Some(btok) => {
      let client = make_dootask_client(self.config, btok)
      let open_body : Map[String, Json] = Map([])
      open_body["userid"] = Json::number(userid.to_double())
      let dlg = client.post(
        "/api/dialog/open/user",
        body=Json::object(open_body),
      ) catch {
        err => return (false, Some("打开私信会话失败：\{@debug.to_string(err)}"))
      }
      let dialog_id = match dlg {
        Object(m) => json_int(m, "id", 0)
        _ => 0
      }
      if dialog_id > 0 {
        let _ = client.send_text_message(dialog_id, text, text_type="md") catch {
          err => return (false, Some("发送私信失败：\{@debug.to_string(err)}"))
        }
        return (true, None)
      }
    }
    _ => ()
  }
  if operator_token is Some(tok) && tok != "" {
    let client = make_dootask_client(self.config, tok)
    let _ = client.send_bot_message(userid, text, bot_name=DEFAULT_BOT_NAME) catch {
      err => return (false, Some("发送私信失败：\{@debug.to_string(err)}"))
    }
    return (true, None)
  }
  (
    false,
    Some(
      "尚未初始化「集成助手」机器人凭据（请管理员在插件内保存任一规则自动激活）",
    ),
  )
}

///|
pub async fn AppState::send_bot_card_to_group(
  self : AppState,
  dialog_id : Int32,
  text : String,
  operator_token~ : String? = None,
) -> (Bool, String?) {
  if dialog_id <= 0 {
    return (false, Some("无效的目标群组 ID"))
  }
  if self.message_hook is Some(hook) {
    return hook("group", dialog_id, text)
  }
  let bot = match self.ensure_bot(operator_token) {
    Some(b) if b.token is Some(_) => b
    _ =>
      return (
        false,
        Some(
          "尚未初始化「集成助手」机器人凭据（请管理员在插件内保存任一规则自动激活）",
        ),
      )
  }
  let btok = bot.token.unwrap()
  let client = make_dootask_client(self.config, btok)
  let _ = client.send_text_message(dialog_id, text, text_type="md") catch {
    err =>
      return (
        false,
        Some("发送群消息失败（请确认机器人已在目标群内）：\{@debug.to_string(err)}"),
      )
  }
  (true, None)
}

///|
/// Convert plain text lines into safe HTML paragraphs (`<p>...</p>`) for DooTask task descriptions.
pub fn plain_text_to_task_html(text : String) -> String {
  if text.trim().to_owned() == "" {
    return ""
  }
  let normalized = text
    .replace_all(old="\r\n", new="\n")
    .replace_all(old="\r", new="\n")
  let buf = StringBuilder()
  for line_view in normalized.split("\n") {
    let line = line_view.to_owned()
    if line == "" {
      buf.write_string("<p><br></p>")
    } else {
      buf.write_string("<p>")
      for ch in line {
        match ch {
          '&' => buf.write_string("&amp;")
          '<' => buf.write_string("&lt;")
          '>' => buf.write_string("&gt;")
          '"' => buf.write_string("&quot;")
          '\'' => buf.write_string("&#39;")
          _ => buf.write_char(ch)
        }
      }
      buf.write_string("</p>")
    }
  }
  buf.to_string()
}

///|
pub async fn AppState::create_dootask_task(
  self : AppState,
  project_id : Int32,
  name : String,
  content : String,
  operator_token~ : String? = None,
) -> (Bool, Int32?, String?) {
  let html_content = plain_text_to_task_html(content)
  if self.task_hook is Some(hook) {
    return hook(project_id, name, html_content)
  }
  let bot_tok = (self.store.get_bot_config() catch {
    _ => { userid: None, token: None, name: DEFAULT_BOT_NAME }
  }).token
  let eff_token = match operator_token {
    Some(t) if t != "" => Some(t)
    _ => bot_tok
  }
  let tok = match eff_token {
    Some(t) => t
    None =>
      return (
        false,
        None,
        Some(
          "后台自动建任务缺少有效凭据（请确保机器人已初始化并加入目标项目，或在投递日志详情里一键使用原生转任务）",
        ),
      )
  }
  let client = make_dootask_client(self.config, tok)
  let created = @plugin_kit.create_task(
    client,
    project_id,
    name,
    content=html_content,
  ) catch {
    err =>
      return (
        false,
        None,
        Some(
          "自动创建任务失败（机器人可能不是目标项目成员）：\{@debug.to_string(err)}",
        ),
      )
  }
  (true, Some(created.id), None)
}

///|
pub async fn AppState::list_dootask_groups(
  self : AppState,
  token : String?,
  query~ : String? = None,
) -> Array[DooTaskDialogLite] {
  let tok = match token {
    Some(t) if t != "" => t
    _ => return []
  }
  let client = make_dootask_client(self.config, tok)
  let raw_list : Array[Json] = match query {
    Some(q) if q.trim().to_owned() != "" => {
      let params : Map[String, String] = Map([])
      params["key"] = q.trim().to_owned()
      params["dialog_only"] = "1"
      let res = client.get("/api/dialog/search", query=params) catch {
        _ => return []
      }
      match res {
        Array(arr) => arr
        Object(m) =>
          match m.get("data") {
            Some(Array(arr)) => arr
            _ =>
              match m.get("list") {
                Some(Array(arr)) => arr
                _ => []
              }
          }
        _ => []
      }
    }
    _ => {
      let params : Map[String, String] = Map([])
      params["pagesize"] = "100"
      let res = client.get("/api/dialog/lists", query=params) catch {
        _ => return []
      }
      match res {
        Object(m) =>
          match m.get("data") {
            Some(Array(arr)) => arr
            _ =>
              match m.get("list") {
                Some(Array(arr)) => arr
                _ => []
              }
          }
        Array(arr) => arr
        _ => []
      }
    }
  }
  let out : Array[DooTaskDialogLite] = []
  for item in raw_list {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      let dtype = json_str(m, "type", "").to_lower()
      if id > 0 && dtype == "group" {
        let name = json_str(m, "name", "群组 #\{id}")
        let avatar = client.normalize_avatar(json_str(m, "avatar", ""))
        let people = json_opt_int(m, "people")
        out.push({ id, name, dialog_type: "group", avatar, people })
      }
    }
  }
  out
}

///|
pub async fn AppState::list_dootask_projects(
  self : AppState,
  token : String?,
) -> Array[DooTaskProjectLite] {
  let tok = match token {
    Some(t) if t != "" => t
    _ => return []
  }
  let client = make_dootask_client(self.config, tok)
  let params : Map[String, String] = Map([])
  params["archived"] = "no"
  params["getstatistics"] = "no"
  params["pagesize"] = "100"
  let res = client.get("/api/project/lists", query=params) catch {
    _ => return []
  }
  let raw_list : Array[Json] = match res {
    Array(arr) => arr
    Object(m) =>
      match m.get("data") {
        Some(Array(arr)) => arr
        _ =>
          match m.get("list") {
            Some(Array(arr)) => arr
            _ => []
          }
      }
    _ => []
  }
  let out : Array[DooTaskProjectLite] = []
  for item in raw_list {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      let name = json_str(m, "name", "")
      if id > 0 && name != "" {
        out.push({ id, name, desc: json_str(m, "desc", "") })
      }
    }
  }
  out
}

///|
pub async fn AppState::resolve_users(
  self : AppState,
  user_ids : Array[Int32],
  operator_token : String?,
) -> Map[String, UserLite] {
  let result : Map[String, UserLite] = Map([])
  let missing : Array[Int32] = []
  for uid in user_ids {
    if uid <= 0 {
      continue
    }
    match self.user_cache.get(uid) {
      Some(u) => result[uid.to_string()] = u
      None =>
        if !missing.contains(uid) {
          missing.push(uid)
        }
    }
  }
  let bot_tok = (self.store.get_bot_config() catch {
    _ => { userid: None, token: None, name: DEFAULT_BOT_NAME }
  }).token
  let eff_token = match operator_token {
    Some(t) if t != "" => Some(t)
    _ => bot_tok
  }
  if !missing.is_empty() && eff_token is Some(tok) {
    let client = make_dootask_client(self.config, tok)
    let fetched = client.get_users_basic(missing) catch { _ => [] }
    for u in fetched {
      if u.userid <= 0 {
        continue
      }
      let nickname = {
        let n = u.nickname.trim().to_owned()
        if n != "" { n } else { "用户#\{u.userid}" }
      }
      let lite : UserLite = {
        userid: u.userid,
        nickname,
        email: u.email,
        avatar: u.userimg,
      }
      self.user_cache[u.userid] = lite
      result[u.userid.to_string()] = lite
    }
  }
  for uid in missing {
    if result.get(uid.to_string()) is None {
      result[uid.to_string()] = {
        userid: uid,
        nickname: "用户#\{uid}",
        email: "",
        avatar: "",
      }
    }
  }
  result
}

///|
pub async fn AppState::sync_user_badge(
  self : AppState,
  userid : Int32,
  count : Int32,
) -> Unit {
  if self.config.app_secret == "" || userid <= 0 {
    return
  }
  let client = make_dootask_client(self.config, "")
  let _ = client.set_app_badge(
    userid,
    count~,
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
}

///|
pub async fn AppState::notify_failure_alert(
  self : AppState,
  connector_id : String,
  connector_name : String,
  delivery_id : String,
  status : String,
  reason : String,
  recent_failed_24h : Int32,
  operator_token~ : String? = None,
) -> Unit {
  let settings = self.store.get_alert_settings() catch { _ => return }
  let recipients = if !settings.alert_admin_user_ids.is_empty() {
    settings.alert_admin_user_ids
  } else {
    self.config.admin_user_ids
  }
  if recipients.is_empty() {
    return
  }

  let badge_cap = if recipients.length() > 20 { 20 } else { recipients.length() }
  for i in 0..<badge_cap {
    self.sync_user_badge(recipients[i], recent_failed_24h)
  }

  if !settings.failure_alert_enabled {
    return
  }

  let allowed = self.store.claim_alert_debounce(
    connector_id,
    settings.debounce_minutes,
  ) catch {
    _ => false
  }
  if !allowed {
    return
  }

  let btn = build_open_delivery_button(
    self.config.app_id,
    delivery_id,
    label="排查失败详情",
  )
  let text = "**【集成投递异常】\{connector_name}**\n- **状态**：\{status}\n- **原因**：\{reason}\n- **近 24h 失败**：\{recent_failed_24h} 次\n\n\{btn}"

  let send_cap = if recipients.length() > 10 { 10 } else { recipients.length() }
  for i in 0..<send_cap {
    let _ = self.send_bot_card_to_user(
      recipients[i],
      text,
      operator_token~,
    )
  }
}
