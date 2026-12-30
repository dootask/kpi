///|
/// DooTask integration: bot discovery/caching, Markdown `.open-micro-app` card notifications,
/// menu badge synchronization, group/project member management, and task creation.

///|
pub fn build_open_form_card(
  query : Map[String, String],
  label : String,
  app_id~ : String = "forms",
) -> String {
  @plugin_kit.build_open_micro_app_link(app_id, label, query~, app_key="detail")
}

///|
fn format_local_time_str(iso : String) -> String {
  match @plugin_kit.parse_iso_to_ms(iso) {
    Some(ms) => {
      let dt = @plugin_kit.unix_ms_to_datetime(ms + 8L * 3600L * 1000L)
      "\{dt.year}-\{pad2(dt.month)}-\{pad2(dt.day)} \{pad2(dt.hour)}:\{pad2(dt.minute)}"
    }
    None => iso
  }
}

///|
fn AppState::make_client(
  self : AppState,
  token : String,
  use_secret~ : Bool = false,
) -> @server.DooTaskClient {
  @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=if use_secret { self.config.app_secret } else { "" },
    user_cache_ttl_ms=0L,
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
  if self.auth_hook is Some(_) {
    return None
  }
  let tok = match operator_token {
    Some(t) if t != "" => t
    _ => return None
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
  if operator_token is Some(otok) && otok != "" {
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
  false
}

///|
pub async fn AppState::sync_user_badge(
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
  let client = self.make_client("", use_secret=true)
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
pub async fn AppState::resolve_users(
  self : AppState,
  user_ids : Array[Int32],
  operator_token : String?,
) -> Map[String, Json] {
  let result : Map[String, Json] = Map([])
  let bot_tok = match (self.store.get_bot_config() catch { _ => { userid: None, token: None, name: DEFAULT_BOT_NAME } }).token {
    Some(t) => Some(t)
    None => None
  }
  let eff_token = match operator_token {
    Some(t) if t != "" => Some(t)
    _ => bot_tok
  }
  let client_opt : @server.DooTaskClient? = match eff_token {
    Some(t) if self.auth_hook is None => Some(self.make_client(t))
    _ => None
  }
  let unique_ids : Array[Int32] = []
  let seen : Map[Int32, Bool] = Map([])
  for uid in user_ids {
    if uid > 0 && !seen.contains(uid) {
      seen[uid] = true
      unique_ids.push(uid)
    }
  }
  if client_opt is Some(client) && !unique_ids.is_empty() {
    let fetched = client.get_users_basic(unique_ids) catch { _ => [] }
    for u in fetched {
      let nick = u.nickname.trim().to_owned()
      let lite : UserLite = {
        userid: u.userid,
        nickname: if nick == "" { "用户#\{u.userid}" } else { nick },
        email: u.email,
        avatar: u.userimg,
      }
      result[u.userid.to_string()] = lite.to_json()
    }
  }
  for uid in unique_ids {
    let key = uid.to_string()
    if !result.contains(key) {
      let lite : UserLite = {
        userid: uid,
        nickname: "用户#\{uid}",
        email: "",
        avatar: "",
      }
      result[key] = lite.to_json()
    }
  }
  result
}

///|
pub async fn AppState::list_dootask_projects(
  self : AppState,
  token : String?,
) -> Array[DooTaskProjectLite] raise @plugin_kit.ApiFail {
  match token {
    None | Some("") =>
      if self.config.dev_bypass_auth {
        return [
          {
            id: 101,
            name: "产品需求与迭代（演示项目）",
            desc: Some("本地演示项目"),
            personal: None,
          },
          {
            id: 102,
            name: "客户反馈跟进（演示项目）",
            desc: Some("本地演示项目"),
            personal: None,
          },
        ]
      } else {
        return []
      }
    Some(tok) => {
      if self.auth_hook is Some(_) {
        return [
          {
            id: 101,
            name: "测试项目 A",
            desc: Some("单元测试项目"),
            personal: None,
          },
        ]
      }
      let client = self.make_client(tok)
      let q : Map[String, String] = Map([])
      q["archived"] = "no"
      q["getstatistics"] = "no"
      q["pagesize"] = "100"
      let raw = client.get("/api/project/lists", query=q) catch {
        e => raise @plugin_kit.Internal("获取项目列表失败: \{@debug.to_string(e)}")
      }
      let arr : Array[Json] = match raw {
        Array(a) => a
        Object(m) =>
          match m.get("data") {
            Some(Array(a)) => a
            _ =>
              match m.get("list") {
                Some(Array(a)) => a
                _ => []
              }
          }
        _ => []
      }
      let out : Array[DooTaskProjectLite] = []
      for item in arr {
        if item is Object(m) {
          let id = json_int(m, "id", 0)
          let name = json_str(m, "name", "")
          if id > 0 && name != "" {
            out.push({
              id,
              name,
              desc: json_opt_str(m, "desc"),
              personal: json_opt_int(m, "personal"),
            })
          }
        }
      }
      out
    }
  }
}

///|
pub async fn AppState::list_dootask_dialogs(
  self : AppState,
  token : String?,
) -> Array[DooTaskDialogLite] raise @plugin_kit.ApiFail {
  match token {
    None | Some("") =>
      if self.config.dev_bypass_auth {
        return [
          {
            id: 201,
            name: "产品需求同步群（演示群）",
            dtype: Some("group"),
            people: Some(12),
          },
          {
            id: 202,
            name: "客户反馈处理群（演示群）",
            dtype: Some("group"),
            people: Some(8),
          },
        ]
      } else {
        return []
      }
    Some(tok) => {
      if self.auth_hook is Some(_) {
        return [
          {
            id: 201,
            name: "测试通知群",
            dtype: Some("group"),
            people: Some(5),
          },
        ]
      }
      let client = self.make_client(tok)
      let q : Map[String, String] = Map([])
      q["pagesize"] = "200"
      let raw = client.get("/api/dialog/lists", query=q) catch {
        e => raise @plugin_kit.Internal("获取群组列表失败: \{@debug.to_string(e)}")
      }
      let arr : Array[Json] = match raw {
        Array(a) => a
        Object(m) =>
          match m.get("data") {
            Some(Array(a)) => a
            _ =>
              match m.get("list") {
                Some(Array(a)) => a
                _ => []
              }
          }
        _ => []
      }
      let out : Array[DooTaskDialogLite] = []
      for item in arr {
        if item is Object(m) {
          let id = json_int(m, "id", 0)
          let name = json_str(m, "name", "")
          let dtype = json_str(m, "type", "")
          if id > 0 && name != "" && dtype == "group" {
            out.push({
              id,
              name,
              dtype: Some(dtype),
              people: json_opt_int(m, "people"),
            })
          }
        }
      }
      out
    }
  }
}

///|
pub async fn AppState::ensure_bot_in_dialog(
  self : AppState,
  dialog_id : Int32,
  operator_token : String?,
) -> (Bool, String?) {
  if dialog_id <= 0 {
    return (false, Some("无效群组 ID"))
  }
  let tok = match operator_token {
    Some(t) if t != "" => t
    _ => return (false, Some("缺少操作人凭据"))
  }
  if self.auth_hook is Some(_) {
    return (true, None)
  }
  let bot_uid = match self.ensure_bot(Some(tok)) {
    Some(b) =>
      match b.userid {
        Some(uid) => uid
        None =>
          return (
            false,
            Some("通知机器人尚未初始化，请稍后重试或先发送一次测试通知"),
          )
      }
    None =>
      return (
        false,
        Some("通知机器人尚未初始化，请稍后重试或先发送一次测试通知"),
      )
  }
  let client = self.make_client(tok)
  let body : Map[String, Json] = Map([])
  body["dialog_id"] = Json::number(dialog_id.to_double())
  body["userids"] = Json::array([Json::number(bot_uid.to_double())])
  try {
    let _ = client.post("/api/dialog/group/adduser", body=Json::object(body))
    (true, None)
  } catch {
    e =>
      (
        false,
        Some(
          "自动拉机器人进群未成功（\{@debug.to_string(e)}），请由群主手动将「表单与问卷」机器人加入目标群",
        ),
      )
  }
}

///|
/// Safely append bot to project members (reads existing project_user first, never overwrites).
pub async fn AppState::ensure_bot_in_project(
  self : AppState,
  project_id : Int32,
  operator_token : String?,
) -> (Bool, String?) {
  if project_id <= 0 {
    return (false, Some("无效项目 ID"))
  }
  let tok = match operator_token {
    Some(t) if t != "" => t
    _ => return (false, Some("缺少操作人凭据"))
  }
  if self.auth_hook is Some(_) {
    return (true, None)
  }
  let bot_uid = match self.ensure_bot(Some(tok)) {
    Some(b) =>
      match b.userid {
        Some(uid) => uid
        None =>
          return (
            false,
            Some("通知机器人尚未初始化，请稍后重试或先发送一次测试通知"),
          )
      }
    None =>
      return (
        false,
        Some("通知机器人尚未初始化，请稍后重试或先发送一次测试通知"),
      )
  }
  let client = self.make_client(tok)
  let q : Map[String, String] = Map([])
  q["project_id"] = project_id.to_string()
  let proj = client.get("/api/project/one", query=q) catch {
    e =>
      return (
        false,
        Some(
          "自动将机器人加入项目未成功（\{@debug.to_string(e)}），请由项目负责人手动将「表单与问卷」机器人加入该项目以支持免登录自动建任务",
        ),
      )
  }
  let existing : Array[Int32] = []
  let seen : Map[Int32, Bool] = Map([])
  if proj is Object(m) && m.get("project_user") is Some(Array(users)) {
    for u in users {
      if u is Object(um) {
        let uid = json_int(um, "userid", 0)
        if uid > 0 && !seen.contains(uid) {
          seen[uid] = true
          existing.push(uid)
        }
      }
    }
  }
  if existing.is_empty() {
    return (
      false,
      Some("未能读取项目原成员列表，已跳过自动追加机器人以保护现有成员"),
    )
  }
  if seen.contains(bot_uid) {
    return (true, None)
  }
  existing.push(bot_uid)
  let body : Map[String, Json] = Map([])
  body["project_id"] = Json::number(project_id.to_double())
  body["userid"] = Json::array(
    existing.map(id => Json::number(id.to_double())),
  )
  try {
    let _ = client.post("/api/project/user", body=Json::object(body))
    (true, None)
  } catch {
    e =>
      (
        false,
        Some(
          "自动将机器人加入项目未成功（\{@debug.to_string(e)}），请由项目负责人手动将「表单与问卷」机器人加入该项目以支持免登录自动建任务",
        ),
      )
  }
}

///|
pub async fn AppState::create_dootask_task(
  self : AppState,
  token : String?,
  project_id : Int32,
  name : String,
  content : String,
  owner_ids~ : Array[Int32] = [],
) -> (Int32, String) raise @plugin_kit.ApiFail {
  if self.task_hook is Some(hook) {
    return hook(project_id, name, content, owner_ids)
  }
  let tok = match token {
    Some(t) if t != "" => t
    _ =>
      if self.config.dev_bypass_auth {
        return (10001, name)
      } else {
        raise @plugin_kit.Internal("缺少应用令牌，无法创建任务")
      }
  }
  let client = self.make_client(tok)
  let created = @plugin_kit.create_task(
    client,
    project_id,
    name,
    content~,
    owner=owner_ids,
  ) catch {
    e => raise @plugin_kit.Internal("创建任务失败: \{@debug.to_string(e)}")
  }
  (created.id, created.name)
}

///|
pub async fn AppState::create_automated_submission_task(
  self : AppState,
  project_id : Int32,
  name : String,
  content : String,
  owner_ids~ : Array[Int32] = [],
  operator_token~ : String? = None,
) -> (Int32, String)? {
  if project_id <= 0 {
    return None
  }
  if self.task_hook is Some(hook) {
    return Some(hook(project_id, name, content, owner_ids))
  }
  let candidates : Array[String] = []
  if self.ensure_bot(operator_token) is Some(b) && b.token is Some(bt) && bt != "" {
    candidates.push(bt)
  }
  if operator_token is Some(ot) && ot != "" {
    candidates.push(ot)
  }
  if candidates.is_empty() {
    if self.config.dev_bypass_auth {
      return Some((10001, name))
    }
    return None
  }
  for tk in candidates {
    let client = self.make_client(tk)
    let res : (Int32, String)? = try {
      let created = @plugin_kit.create_task(
        client,
        project_id,
        name,
        content~,
        owner=owner_ids,
      )
      Some((created.id, created.name))
    } catch {
      _ => None
    }
    if res is Some(_) {
      return res
    }
  }
  None
}

///|
fn build_submission_markdown(
  app_id : String,
  form_id : String,
  response_id : String,
  form_title : String,
  submitter_name : String,
  receipt_code : String?,
  submitted_at : String,
  total_responses : Int32,
  summary_text : String,
) -> String {
  let lines : Array[String] = [
    "**【表单新回复】\{form_title}**",
    "- **提交人**：\{submitter_name}",
  ]
  if receipt_code is Some(rc) && rc != "" {
    lines.push("- **回执编号**：`\{rc}`")
  }
  lines.push("- **提交时间**：\{format_local_time_str(submitted_at)}")
  lines.push("- **累计回复**：第 \{total_responses} 份")
  if summary_text.trim().to_owned() != "" {
    lines.push(summary_text.trim().to_owned())
  }
  let q : Map[String, String] = Map([])
  q["formId"] = form_id
  q["responseId"] = response_id
  q["tab"] = "responses"
  lines.push("")
  lines.push(build_open_form_card(q, "查看回复详情", app_id~))
  lines.join("\n")
}

///|
pub async fn AppState::push_group_submission_card(
  self : AppState,
  dialog_id : Int32,
  form_id : String,
  response_id : String,
  form_title : String,
  submitter_name : String,
  receipt_code : String?,
  submitted_at : String,
  total_responses : Int32,
  summary_text : String,
  operator_token~ : String? = None,
) -> Bool {
  if dialog_id <= 0 {
    return false
  }
  let md_text = build_submission_markdown(
    self.config.app_id,
    form_id,
    response_id,
    form_title,
    submitter_name,
    receipt_code,
    submitted_at,
    total_responses,
    summary_text,
  )
  if self.group_push_hook is Some(hook) {
    return hook(dialog_id, md_text)
  }
  let tok = match self.ensure_bot(operator_token) {
    Some(b) if b.token is Some(bt) && bt != "" => Some(bt)
    _ => operator_token
  }
  match tok {
    Some(t) if t != "" => {
      let client = self.make_client(t)
      try {
        let _ = client.send_text_message(dialog_id, md_text, text_type="md")
        true
      } catch {
        _ => false
      }
    }
    _ => false
  }
}

///|
pub async fn AppState::send_submission_notifications(
  self : AppState,
  form_id : String,
  response_id : String,
  notify_user_ids : Array[Int32],
  form_title : String,
  submitter_name : String,
  receipt_code : String?,
  submitted_at : String,
  total_responses : Int32,
  summary_text : String,
  operator_token~ : String? = None,
) -> Unit {
  if notify_user_ids.is_empty() {
    return
  }
  let md_text = build_submission_markdown(
    self.config.app_id,
    form_id,
    response_id,
    form_title,
    submitter_name,
    receipt_code,
    submitted_at,
    total_responses,
    summary_text,
  )
  let limit = if notify_user_ids.length() > 20 {
    20
  } else {
    notify_user_ids.length()
  }
  for idx in 0..<limit {
    let uid = notify_user_ids[idx]
    if uid <= 0 {
      continue
    }
    let _ = self.notify_user(uid, md_text, operator_token~)
    let unread = self.store.increment_user_unread_count(uid) catch { _ => 1 }
    self.sync_user_badge(uid, unread)
  }
}
