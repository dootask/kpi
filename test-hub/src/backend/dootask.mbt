///|
/// DooTask host API integration: projects, tasks, groups, bot notification cards (.open-micro-app), and menu badges.

///|
fn AppState::make_dootask_client(
  self : AppState,
  token : String,
) -> @server.DooTaskClient {
  @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
}

///|
fn extract_json_array(raw : Json) -> Array[Json] {
  match raw {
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

///|
/// Fetch real host projects (`/api/project/lists`) or test hook projects without merging local-only records.
pub async fn AppState::fetch_remote_projects(
  self : AppState,
  token : String,
) -> Array[DooTaskProjectLite] noraise {
  match self.projects_hook {
    Some(hook) => hook(token)
    None =>
      if token == "" {
        []
      } else {
        let client = self.make_dootask_client(token)
        let q : Map[String, String] = Map([])
        q["archived"] = "no"
        q["getstatistics"] = "no"
        q["pagesize"] = "100"
        let raw = client.get("/api/project/lists", query=q) catch {
          _ => Json::null()
        }
        let out : Array[DooTaskProjectLite] = []
        for item in extract_json_array(raw) {
          if item is Object(m) {
            let id = json_int(m, "id", 0)
            let name = json_str(m, "name", "").trim().to_owned()
            if id > 0 && name != "" {
              out.push({
                id,
                name,
                desc: json_str(m, "desc", ""),
                is_demo: false,
              })
            }
          }
        }
        out
      }
  }
}

///|
/// Fetch real DooTask projects (`/api/project/lists`) and merge local projects with data + demo fallback.
pub async fn AppState::list_dootask_projects(
  self : AppState,
  token : String,
) -> Array[DooTaskProjectLite] raise @plugin_kit.ApiFail {
  let remote = self.fetch_remote_projects(token)

  let seen : Map[Int32, Bool] = Map([])
  let merged : Array[DooTaskProjectLite] = []
  for p in remote {
    if !seen.contains(p.id) {
      seen[p.id] = true
      merged.push(p)
    }
  }

  let local_projects = self.store.list_local_projects_with_data()
  for lp in local_projects {
    let pid = lp.0
    let pname = lp.1
    if !seen.contains(pid) {
      seen[pid] = true
      merged.push({
        id: pid,
        name: if pid == DEMO_PROJECT_ID { DEMO_PROJECT_NAME } else { pname },
        desc: "",
        is_demo: pid == DEMO_PROJECT_ID,
      })
    }
  }

  if merged.is_empty() {
    merged.push({
      id: DEMO_PROJECT_ID,
      name: DEMO_PROJECT_NAME,
      desc: "",
      is_demo: true,
    })
  }
  merged
}

///|
/// Query DooTask project tasks (`/api/project/task/one` or `/api/project/task/lists`) for Bug two-way sync.
pub async fn AppState::fetch_dootask_tasks(
  self : AppState,
  token : String,
  project_id? : Int32,
  task_id? : Int32,
) -> Array[DooTaskTaskLite] {
  if self.tasks_hook is Some(hook) {
    return hook(token, project_id, task_id)
  }
  if token == "" {
    return []
  }
  let client = self.make_dootask_client(token)

  if task_id is Some(tid) && tid > 0 {
    let q : Map[String, String] = Map([])
    q["task_id"] = tid.to_string()
    let raw = client.get("/api/project/task/one", query=q) catch {
      _ => Json::null()
    }
    let task_obj : Map[String, Json]? = match raw {
      Object(m) =>
        if json_int(m, "id", 0) > 0 {
          Some(m)
        } else {
          match m.get("data") {
            Some(Object(inner)) if json_int(inner, "id", 0) > 0 => Some(inner)
            _ => None
          }
        }
      _ => None
    }
    if task_obj is Some(tm) {
      let id = json_int(tm, "id", 0)
      let pid = {
        let p = json_int(tm, "project_id", 0)
        if p > 0 { p } else { project_id.unwrap_or(0) }
      }
      let raw_name = json_str(tm, "name", "").trim().to_owned()
      let complete_at = match json_opt_str(tm, "complete_at") {
        Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
        _ => None
      }
      return [
        {
          id,
          project_id: pid,
          name: if raw_name == "" { "任务 #\{id}" } else { raw_name },
          complete_at,
          completed: complete_at is Some(_),
        },
      ]
    }
  }

  if project_id is Some(pid) && pid > 0 {
    let q : Map[String, String] = Map([])
    q["project_id"] = pid.to_string()
    q["archived"] = "no"
    q["deleted"] = "no"
    q["pagesize"] = "100"
    let raw = client.get("/api/project/task/lists", query=q) catch {
      _ => Json::null()
    }
    let out : Array[DooTaskTaskLite] = []
    for item in extract_json_array(raw) {
      if item is Object(m) {
        let id = json_int(m, "id", 0)
        let name = json_str(m, "name", "").trim().to_owned()
        if id > 0 && name != "" {
          if task_id is Some(want_id) && want_id > 0 && id != want_id {
            continue
          }
          let tpid = {
            let p = json_int(m, "project_id", 0)
            if p > 0 { p } else { pid }
          }
          let complete_at = match json_opt_str(m, "complete_at") {
            Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
            _ => None
          }
          out.push({
            id,
            project_id: tpid,
            name,
            complete_at,
            completed: complete_at is Some(_),
          })
        }
      }
    }
    return out
  }

  []
}

///|
/// List DooTask group dialogs (`/api/dialog/search` or `/api/dialog/lists`).
pub async fn AppState::list_dootask_groups(
  self : AppState,
  token : String,
  query~ : String = "",
) -> Array[DooTaskDialogLite] {
  if self.groups_hook is Some(hook) {
    return hook(token, query)
  }
  if token == "" {
    return []
  }
  let client = self.make_dootask_client(token)
  let trimmed = query.trim().to_owned()
  let raw = if trimmed != "" {
    let q : Map[String, String] = Map([])
    q["key"] = trimmed
    q["dialog_only"] = "1"
    client.get("/api/dialog/search", query=q) catch {
      _ => Json::null()
    }
  } else {
    let q : Map[String, String] = Map([])
    q["pagesize"] = "100"
    client.get("/api/dialog/lists", query=q) catch {
      _ => Json::null()
    }
  }
  let out : Array[DooTaskDialogLite] = []
  for item in extract_json_array(raw) {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      let dtype = json_str(m, "type", "").to_lower()
      if id > 0 && dtype == "group" {
        let raw_name = json_str(m, "name", "").trim().to_owned()
        let raw_avatar = json_str(m, "avatar", "")
        let avatar = if raw_avatar != "" {
          client.normalize_avatar(raw_avatar)
        } else {
          ""
        }
        out.push({
          id,
          name: if raw_name == "" { "群组 #\{id}" } else { raw_name },
          avatar,
          people: json_opt_int(m, "people"),
        })
      }
    }
  }
  out
}

///|
pub async fn AppState::resolve_user_basic(
  self : AppState,
  userid : Int32,
  operator_token : String,
) -> UserLite {
  if userid <= 0 {
    return { userid, nickname: "用户#\{userid}", email: "", avatar: "" }
  }
  if operator_token != "" {
    let client = self.make_dootask_client(operator_token)
    let list = client.get_users_basic([userid]) catch {
      _ => return { userid, nickname: "用户#\{userid}", email: "", avatar: "" }
    }
    if !list.is_empty() {
      let raw = list[0]
      let nick = raw.nickname.trim().to_owned()
      return {
        userid,
        nickname: if nick == "" { "用户#\{userid}" } else { nick },
        email: raw.email,
        avatar: raw.userimg,
      }
    }
  }
  { userid, nickname: "用户#\{userid}", email: "", avatar: "" }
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
  operator_token : String,
) -> BotConfig? {
  let cached = self.store.get_bot_config() catch { _ => return None }
  if cached.token is Some(_) {
    return Some(cached)
  }
  if operator_token == "" {
    return None
  }
  let client = self.make_dootask_client(operator_token)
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
pub async fn AppState::send_bot_card_to_user(
  self : AppState,
  userid : Int32,
  text : String,
  operator_token : String,
) -> (Bool, String) {
  if userid <= 0 {
    return (false, "无效的目标成员 ID")
  }
  if self.message_hook is Some(hook) {
    return hook("user", userid, text)
  }
  match self.ensure_bot(operator_token) {
    Some(bot) if bot.token is Some(btok) => {
      let client = self.make_dootask_client(btok)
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
          return (true, "")
        }
      }
    }
    _ => ()
  }
  if operator_token != "" {
    let client = self.make_dootask_client(operator_token)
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
      return (true, "")
    }
  }
  (false, "机器人通道尚未就绪")
}

///|
pub async fn AppState::send_bot_card_to_group(
  self : AppState,
  dialog_id : Int32,
  text : String,
  operator_token : String,
) -> (Bool, String) {
  if dialog_id <= 0 {
    return (false, "无效的群组 ID")
  }
  if self.message_hook is Some(hook) {
    return hook("group", dialog_id, text)
  }
  match self.ensure_bot(operator_token) {
    Some(bot) => {
      if bot.userid is Some(bid) && operator_token != "" {
        let op_client = self.make_dootask_client(operator_token)
        let body : Map[String, Json] = Map([])
        body["dialog_id"] = Json::number(dialog_id.to_double())
        body["userids"] = Json::array([Json::number(bid.to_double())])
        let _ = op_client.post(
          "/api/dialog/group/adduser",
          body=Json::object(body),
        ) catch {
          _ => Json::null()
        }
      }
      if bot.token is Some(btok) {
        let bot_client = self.make_dootask_client(btok)
        let sent = try {
          let _ = bot_client.send_text_message(dialog_id, text, text_type="md")
          true
        } catch {
          _ => false
        }
        if sent {
          return (true, "")
        }
      }
    }
    None => ()
  }
  if operator_token != "" {
    let op_client = self.make_dootask_client(operator_token)
    let sent = try {
      let _ = op_client.send_text_message(dialog_id, text, text_type="md")
      true
    } catch {
      _ => false
    }
    if sent {
      return (true, "")
    }
  }
  (false, "无法发送消息至目标群组")
}

///|
/// Build DooTask quality report Markdown card with `.open-micro-app` deep link button.
pub fn build_quality_report_markdown(
  plan : TestPlan,
  extra_note~ : String = "",
  app_id~ : String = "test-hub",
) -> String {
  let s = plan.stats
  let verdict_icon = match s.verdict {
    "pass" => "✅"
    "block" => "⛔"
    _ => "⚠️"
  }
  let verdict_label = verdict_label_zh(s.verdict)
  let owner_str = if plan.owner_name == "" { "-" } else { plan.owner_name }
  let lines : Array[String] = [
    "**\{verdict_icon}【发版质检报告】\{plan.title}（\{plan.version}）**",
    "- **关联项目**：\{plan.project_name}",
    "- **质检结论**：**\{verdict_label}**（\{s.verdict_reason}）",
    "- **执行进度**：\{s.executed}/\{s.total}（\{s.execution_rate}%）｜ **通过率**：\{s.pass_rate}%",
    "- **结果分布**：通过 \{s.passed} ｜ 失败 \{s.failed} ｜ 阻塞 \{s.blocked} ｜ 跳过 \{s.skipped} ｜ 未测 \{s.untested}",
    "- **关联缺陷**：共 \{s.linked_bug_count} 个（未关闭 \{s.unresolved_bug_count} 个，P0 失败 \{s.p0_failed_count} 个）",
    "- **计划负责人**：\{owner_str}",
  ]
  let trimmed_note = extra_note.trim().to_owned()
  if trimmed_note != "" {
    lines.push("- **发版备注**：\{trimmed_note}")
  }
  let q : Map[String, String] = Map([])
  q["tab"] = "plans"
  q["planId"] = plan.id
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      app_id,
      "打开测试计划查看明细",
      query=q,
      app_key="home",
    ),
  )
  lines.join("\n")
}

///|
/// Sync menu badge count (blocked release plans / active issues) to DooTask host.
pub async fn AppState::sync_menu_badge(
  self : AppState,
  user_id : Int32,
) -> Int32 {
  let (_, _, blocked_plans) = self.store.get_global_overview_counts() catch {
    _ => (0, 0, 0)
  }
  if self.badge_hook is Some(hook) {
    hook(user_id, blocked_plans)
    return blocked_plans
  }
  if self.config.app_secret == "" || user_id <= 0 {
    return blocked_plans
  }
  let client = @server.DooTaskClient::new(
    "",
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let _ = client.set_app_badge(
    user_id,
    count=blocked_plans,
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
  blocked_plans
}

///|
/// Clear menu badge when a user opens Test Hub (`badge_clear_on_open: true`).
pub async fn AppState::clear_menu_badge(
  self : AppState,
  user_id : Int32,
) -> Unit {
  if user_id <= 0 {
    return
  }
  if self.badge_hook is Some(hook) {
    hook(user_id, 0)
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
    user_id,
    count=0,
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
}
