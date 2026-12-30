///|
/// DooTask integration layer: bot notifications, group cards, task dispatch,
/// pending DooTask tasks lookup for offboarding, badge sync, and periodic reminders.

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
pub fn build_open_process_card(
  process_id : String?,
  label : String,
  app_id~ : String = "onboarding",
  tab~ : String = "",
) -> String {
  let q : Map[String, String] = Map([])
  match process_id {
    Some(pid) if pid.trim().to_owned() != "" =>
      q["processId"] = pid.trim().to_owned()
    _ => ()
  }
  if tab != "" {
    q["tab"] = tab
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
    None => None
    Some(bot_token) => {
      let cfg : BotConfig = { userid: Some(bot_id), token: bot_token, name }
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
    Some(bot) if bot.token != "" => {
      let client = @server.DooTaskClient::new(
        bot.token,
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
  // 2. Operator token send_bot_message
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
  // 3. Service token fallback (for background probation & overdue scans)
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
/// Send a Markdown notification card into a DooTask group dialog (`dialog_id`).
pub async fn AppState::notify_group(
  self : AppState,
  dialog_id : Int32,
  text : String,
  operator_token~ : String? = None,
) -> Bool {
  if dialog_id <= 0 || text == "" {
    return false
  }
  if self.notify_hook is Some(hook) {
    return hook(-dialog_id, text)
  }
  if operator_token is Some(otok) && otok != "" {
    let client = @server.DooTaskClient::new(
      otok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let ok = try {
      let _ = client.send_text_message(dialog_id, text, text_type="md")
      true
    } catch {
      _ => false
    }
    if ok {
      return true
    }
  }
  if self.config.app_secret != "" {
    let ok = try {
      let svc_client = self.service_tokens.get_client()
      let _ = svc_client.send_text_message(dialog_id, text, text_type="md")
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
    _ => Json::null()
  }
}

///|
pub async fn AppState::refresh_all_user_badges(
  self : AppState,
  extra_user_ids~ : Array[Int32] = [],
  today~ : String = "",
) -> Unit {
  let admin_ids : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !admin_ids.contains(id) {
      admin_ids.push(id)
    }
  }
  let known_admins = self.store.get_known_admin_ids() catch { _ => [] }
  for id in known_admins {
    if id > 0 && !admin_ids.contains(id) {
      admin_ids.push(id)
    }
  }

  let all_users : Array[Int32] = []
  for id in admin_ids {
    if !all_users.contains(id) {
      all_users.push(id)
    }
  }
  let participants = self.store.get_all_participant_user_ids() catch { _ => [] }
  for id in participants {
    if id > 0 && !all_users.contains(id) {
      all_users.push(id)
    }
  }
  for id in extra_user_ids {
    if id > 0 && !all_users.contains(id) {
      all_users.push(id)
    }
  }

  for uid in all_users {
    let cnt = self.store.count_user_badge(uid, admin_ids.contains(uid), today~) catch {
      _ => continue
    }
    self.sync_user_badge(uid, cnt)
  }
}

///|
pub async fn AppState::resolve_users(
  self : AppState,
  user_ids : Array[Int32],
  operator_token : String?,
) -> Map[Int32, UserLite] {
  let result : Map[Int32, UserLite] = Map([])
  let missing : Array[Int32] = []
  for uid in user_ids {
    if uid <= 0 {
      continue
    }
    match self.user_cache.get(uid) {
      Some(u) => result[uid] = u
      None => if !missing.contains(uid) { missing.push(uid) }
    }
  }
  let bot_tok = (self.store.get_bot_config() catch {
    _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }).token
  let eff_tok = match operator_token {
    Some(t) if t != "" => t
    _ => bot_tok
  }
  if !missing.is_empty() && eff_tok != "" {
    let client = @server.DooTaskClient::new(
      eff_tok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let fetched = client.get_users_basic(missing) catch { _ => [] }
    for u in fetched {
      let nick = u.nickname.trim().to_owned()
      let lite : UserLite = {
        userid: u.userid,
        nickname: if nick == "" { "用户#\{u.userid}" } else { nick },
        email: u.email,
        avatar: normalize_avatar(
          u.userimg,
          dootask_server=self.config.dootask_server,
        ),
      }
      self.user_cache[u.userid] = lite
      result[u.userid] = lite
    }
  }
  for uid in missing {
    if !result.contains(uid) {
      result[uid] = {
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
pub async fn AppState::list_dootask_departments(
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
  let raw = @plugin_kit.get_departments(client) catch { _ => return [] }
  raw.map(d => { id: d.id, name: d.name, parent_id: d.parent_id, level: d.level })
}

///|
pub async fn AppState::list_dootask_projects(
  self : AppState,
  token : String,
) -> Array[DooTaskProjectLite] {
  if self.projects_hook is Some(hook) {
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
  let q : Map[String, String] = Map([])
  q["archived"] = "no"
  q["getstatistics"] = "no"
  q["pagesize"] = "100"
  let res = client.get("/api/project/lists", query=q) catch { _ => return [] }
  let raw_arr : Array[Json] = match res {
    Object(m) =>
      match m.get("data") {
        Some(Array(a)) => a
        _ =>
          match m.get("list") {
            Some(Array(a)) => a
            _ => []
          }
      }
    Array(a) => a
    _ => []
  }
  let out : Array[DooTaskProjectLite] = []
  for item in raw_arr {
    if item is Object(pm) {
      let pid = json_int(pm, "id", 0)
      let name = json_str(pm, "name", "").trim().to_owned()
      if pid > 0 && name != "" {
        out.push({ id: pid, name, desc: json_str(pm, "desc", "") })
      }
    }
  }
  out
}

///|
fn task_involves_user(task_obj : Map[String, Json], target_uid : Int32) -> Bool {
  if json_int(task_obj, "userid", 0) == target_uid {
    return true
  }
  match task_obj.get("task_user") {
    Some(Array(users)) =>
      for u in users {
        if u is Object(um) && json_int(um, "userid", 0) == target_uid {
          return true
        }
      }
    _ => ()
  }
  match task_obj.get("owner") {
    Some(Array(owners)) =>
      for o in owners {
        match o {
          Number(n, ..) if n.to_int() == target_uid => return true
          Object(om) if json_int(om, "userid", 0) == target_uid => return true
          _ => ()
        }
      }
    _ => ()
  }
  false
}

///|
/// Query DooTask `/api/project/task/lists` to count uncompleted tasks owned by `target_userid`
/// as an automatic handover reminder when starting an offboarding process.
pub async fn AppState::count_user_pending_tasks(
  self : AppState,
  target_userid : Int32,
  token : String,
) -> Int32 {
  if target_userid <= 0 {
    return 0
  }
  if self.pending_tasks_hook is Some(hook) {
    return hook(target_userid, token)
  }
  if token == "" {
    return 0
  }
  let client = @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let q : Map[String, String] = Map([])
  q["scope"] = "all_project"
  q["archived"] = "no"
  q["deleted"] = "no"
  q["keys[status]"] = "uncompleted"
  q["pagesize"] = "100"
  let res = client.get("/api/project/task/lists", query=q) catch { _ => return 0 }
  let raw_arr : Array[Json] = match res {
    Object(m) =>
      match m.get("data") {
        Some(Array(a)) => a
        _ =>
          match m.get("list") {
            Some(Array(a)) => a
            _ => []
          }
      }
    Array(a) => a
    _ => []
  }
  let mut count : Int32 = 0
  for item in raw_arr {
    if item is Object(tm) {
      let completed_at = json_str(tm, "complete_at", "")
      if completed_at != "" {
        continue
      }
      if task_involves_user(tm, target_userid) {
        count += 1
      }
    }
  }
  count
}

///|
/// Dispatch a checklist item into a real DooTask project task (`POST /api/project/task/add`)
/// with safe HTML `<p>` paragraphs.
pub async fn AppState::dispatch_item_as_task(
  self : AppState,
  proc : EmployeeProcess,
  item : ProcessItem,
  project_id : Int32,
  token : String,
) -> @plugin_kit.CreatedTask raise @plugin_kit.ApiFail {
  let type_label = if proc.process_type == "offboarding" { "离职交接" } else { "新员工入职" }
  let task_name = "【\{type_label}·\{proc.employee_name}】\{item.title}"
  let plain_lines : Array[String] = [
    "员工：\{proc.employee_name}（\{proc.department_name} · \{proc.job_title}）",
    "阶段：\{stage_label_zh(item.stage)} | 负责角色：\{role_label_zh(item.owner_role)}",
    "截止日期：\{item.due_date}",
  ]
  if item.mandatory {
    plain_lines.push("签收要求：强制签收项（办结前必须完成）")
  }
  if item.description != "" {
    plain_lines.push("事项说明：\{item.description}")
  }
  if item.resource_url != "" {
    let lbl = if item.resource_label != "" { item.resource_label } else { item.resource_url }
    plain_lines.push("关联资料：\{lbl} (\{item.resource_url})")
  }
  let html_content = plain_text_to_task_html(plain_lines.join("\n"))
  let owners : Array[Int32] = if item.assignee_id > 0 {
    [item.assignee_id]
  } else {
    []
  }

  if self.create_task_hook is Some(hook) {
    return hook(project_id, task_name, html_content, owners)
  }

  if token == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_TOKEN",
      "当前环境无有效身份令牌，无法调用服务端派发任务",
    )
  }
  let client = @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  @plugin_kit.create_task(
    client,
    project_id,
    task_name,
    content=html_content,
    owner=owners,
  ) catch {
    e =>
      raise @plugin_kit.BadRequest(
        "TASK_DISPATCH_FAILED",
        "派发协作任务失败：\{@debug.to_string(e)}",
      )
  }
}

///|
/// Background periodic scan:
/// 1. Probation expiry reminders (within 14 / 7 / 3 / 0 days) to manager & HR
/// 2. Overdue checklist item nudges to assignees
/// 3. Refresh menu badges for all participants
pub async fn AppState::run_reminder_scan(
  self : AppState,
  today~ : String = "",
  operator_token~ : String? = None,
) -> ReminderScanResult {
  let t = if today == "" { today_iso_date() } else { today }
  let all = self.store.list_all_processes_raw(today=t) catch {
    _ => return { scanned_processes: 0, probation_alerts: 0, overdue_alerts: 0 }
  }
  let now_iso = @plugin_kit.now_iso()
  let mut scanned : Int32 = 0
  let mut probation_alerts : Int32 = 0
  let mut overdue_alerts : Int32 = 0

  for pair in all {
    let (proc, items) = pair
    if proc.status == "completed" || proc.status == "cancelled" {
      continue
    }
    scanned += 1

    // 1. Probation due soon reminder
    if proc.process_type == "onboarding" && proc.metrics.probation_due_soon {
      if match_probation_alert_tier(proc.metrics.days_until_probation) is Some(tier) {
        let dedup_key = "probation:\{proc.id}:\{tier}"
        let already = self.store.has_alert_sent(dedup_key) catch { _ => true }
        if !already {
          self.store.mark_alert_sent(
            dedup_key,
            "probation",
            proc.id,
            sent_at=now_iso,
          ) catch {
            _ => ()
          }
          probation_alerts += 1
          let days = proc.metrics.days_until_probation.unwrap_or(0)
          let time_desc = if days < 0 {
            "已超期 \{-days} 天（原定 \{proc.probation_end_date}）"
          } else if days == 0 {
            "今日到期（\{proc.probation_end_date}）"
          } else {
            "剩余 \{days} 天到期（\{proc.probation_end_date}）"
          }
          let md = [
            "**【试用期即将转正提醒】\{proc.employee_name} · \{proc.job_title}**",
            "- **部门**：\{proc.department_name}",
            "- **试用期状态**：\{time_desc}",
            "- **入职进度**：\{proc.metrics.completed_items}/\{proc.metrics.total_items}（\{proc.metrics.progress_pct}%）",
            "",
            build_open_process_card(
              Some(proc.id),
              "打开转正评估表",
              app_id=self.config.app_id,
              tab="probation",
            ),
          ].join("\n")
          let recipients : Array[Int32] = []
          if proc.manager_id > 0 {
            recipients.push(proc.manager_id)
          }
          if proc.hr_id > 0 && !recipients.contains(proc.hr_id) {
            recipients.push(proc.hr_id)
          }
          if proc.mentor_id > 0 && !recipients.contains(proc.mentor_id) {
            recipients.push(proc.mentor_id)
          }
          for uid in recipients {
            let _ = self.notify_user(uid, md, operator_token~)
          }
          if proc.notify_group_id > 0 {
            let _ = self.notify_group(proc.notify_group_id, md, operator_token~)
          }
        }
      }
    }

    // 2. Overdue checklist item reminders (deduplicated per item per day)
    for it in items {
      if it.status == "completed" || !it.is_overdue {
        continue
      }
      let dedup_key = "overdue_item:\{it.id}:\{t}"
      let already = self.store.has_alert_sent(dedup_key) catch { _ => true }
      if already {
        continue
      }
      self.store.mark_alert_sent(
        dedup_key,
        "overdue_item",
        proc.id,
        item_id=it.id,
        sent_at=now_iso,
      ) catch {
        _ => ()
      }
      overdue_alerts += 1
      let type_label = if proc.process_type == "offboarding" { "离职交接" } else { "员工入职" }
      let mand_label = if it.mandatory { "（强制签收项）" } else { "" }
      let md = [
        "**【\{type_label}逾期催办】\{proc.employee_name} · \{it.title}\{mand_label}**",
        "- **阶段**：\{stage_label_zh(it.stage)}",
        "- **截止日期**：\{it.due_date}（已逾期）",
        "- **负责角色**：\{role_label_zh(it.owner_role)}",
        "",
        build_open_process_card(
          Some(proc.id),
          "立即前往签收处理",
          app_id=self.config.app_id,
        ),
      ].join("\n")
      if it.assignee_id > 0 {
        let _ = self.notify_user(it.assignee_id, md, operator_token~)
      }
      if proc.hr_id > 0 && proc.hr_id != it.assignee_id {
        let _ = self.notify_user(proc.hr_id, md, operator_token~)
      }
    }
  }

  self.refresh_all_user_badges(today=t)

  { scanned_processes: scanned, probation_alerts, overdue_alerts }
}
