///|
/// DooTask main-server integration: projects/tasks proxy, department owner resolution,
/// 「工时助手」 bot setup, `.open-micro-app` card notifications, menu badge sync,
/// budget redline alerts, and weekly missing-timesheet reminder engine.

///|
pub fn build_open_app_card(
  app_id : String,
  query : Map[String, String],
  label : String,
) -> String {
  let link = @plugin_kit.build_open_micro_app_link(
    app_id,
    label,
    query~,
    app_key="home",
  )
  if link.has_prefix("> ") {
    link
  } else {
    "> \{link}"
  }
}

///|
pub fn normalize_avatar(raw : String, dootask_server : String) -> String {
  let mut s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    s = s[13:].to_owned()
  } else if s.has_prefix("{{RemoteURL}}") {
    s = "/" + s[13:].to_owned()
  }
  let mut origin = dootask_server.trim().to_owned()
  while origin.length() > 1 && origin[origin.length() - 1] == '/' {
    origin = origin[:origin.length() - 1].to_owned()
  }
  if origin != "" && s.has_prefix(origin) {
    s = s[origin.length():].to_owned()
  }
  s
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
/// List accessible DooTask projects via `/api/project/lists`.
pub async fn AppState::list_dootask_projects(
  self : AppState,
  token : String,
) -> Array[DooTaskProjectLite] {
  if token == "" {
    return []
  }
  let client = self.make_client(token)
  let q : Map[String, String] = Map([])
  q["archived"] = "no"
  q["getstatistics"] = "no"
  q["pagesize"] = "100"
  let res = client.get("/api/project/lists", query=q) catch { _ => return [] }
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
      let name = json_str(m, "name", "").trim().to_owned()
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

///|
/// List DooTask tasks under a project via `/api/project/task/lists`.
pub async fn AppState::list_dootask_project_tasks(
  self : AppState,
  token : String,
  project_id : Int32,
) -> Array[DooTaskTaskLite] {
  if token == "" || project_id <= 0 {
    return []
  }
  let client = self.make_client(token)
  let q : Map[String, String] = Map([])
  q["project_id"] = project_id.to_string()
  q["archived"] = "no"
  q["deleted"] = "no"
  q["pagesize"] = "100"
  let res = client.get("/api/project/task/lists", query=q) catch { _ => return [] }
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
  let out : Array[DooTaskTaskLite] = []
  for item in raw_list {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      let name = json_str(m, "name", "").trim().to_owned()
      if id > 0 && name != "" {
        let pid = json_int(m, "project_id", project_id)
        out.push({
          id,
          project_id: if pid > 0 { pid } else { project_id },
          name,
          project_name: None,
          complete_at: json_opt_str(m, "complete_at"),
        })
      }
    }
  }
  out
}

///|
/// List recent DooTask tasks across projects for smart weekly import.
pub async fn AppState::list_dootask_recent_tasks(
  self : AppState,
  token : String,
) -> (Array[RawDooTaskTask], Bool) {
  if token == "" {
    return ([], true)
  }
  let client = self.make_client(token)
  let q : Map[String, String] = Map([])
  q["with_extend"] = "project_name"
  q["archived"] = "no"
  q["deleted"] = "no"
  q["pagesize"] = "60"
  let res = client.get("/api/project/task/lists", query=q) catch {
    _ => return ([], false)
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
  let tasks : Array[RawDooTaskTask] = []
  for item in raw_list {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      let name = json_str(m, "name", "").trim().to_owned()
      if id <= 0 || name == "" {
        continue
      }
      let pid = json_int(m, "project_id", 0)
      let mut pname = json_str(m, "project_name", "").trim().to_owned()
      if pname == "" {
        if m.get("project") is Some(Object(pm)) {
          pname = json_str(pm, "name", "").trim().to_owned()
        }
      }
      if pname == "" {
        pname = "项目#\{pid}"
      }
      let user_ids : Array[Int32] = []
      if m.get("task_user") is Some(Array(tu)) {
        for u in tu {
          if u is Object(um) {
            let uid = json_int(um, "userid", 0)
            if uid > 0 && !user_ids.contains(uid) {
              user_ids.push(uid)
            }
          }
        }
      }
      tasks.push({
        id,
        name,
        project_id: pid,
        project_name: pname,
        complete_at: json_opt_str(m, "complete_at"),
        updated_at: json_opt_str(m, "updated_at"),
        start_at: json_opt_str(m, "start_at"),
        end_at: json_opt_str(m, "end_at"),
        user_ids,
      })
    }
  }
  (tasks, false)
}

///|
/// List current user's departments via `/api/users/info/departments`.
pub async fn AppState::list_user_departments(
  self : AppState,
  token : String,
) -> Array[DepartmentLite] {
  if self.dept_hook is Some(hook) {
    return (hook(token)).0
  }
  if token == "" {
    return []
  }
  let client = self.make_client(token)
  let res = client.get("/api/users/info/departments") catch { _ => return [] }
  let raw : Array[Json] = match res {
    Array(arr) => arr
    Object(m) =>
      match m.get("data") {
        Some(Array(arr)) => arr
        _ => []
      }
    _ => []
  }
  let out : Array[DepartmentLite] = []
  for item in raw {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      if id > 0 {
        out.push({
          id,
          name: json_str(m, "name", "").trim().to_owned(),
          parent_id: json_int(m, "parent_id", 0),
          owner_user_id: json_int(m, "owner_userid", 0),
        })
      }
    }
  }
  out
}

///|
fn walk_dept_tree(nodes : Array[Json], out : Array[DepartmentLite]) -> Unit {
  for item in nodes {
    if item is Object(m) {
      let id = json_int(m, "id", 0)
      if id > 0 {
        out.push({
          id,
          name: json_str(m, "name", "").trim().to_owned(),
          parent_id: json_int(m, "parent_id", 0),
          owner_user_id: json_int(m, "owner_userid", 0),
        })
      }
      if m.get("children") is Some(Array(children)) && children.length() > 0 {
        walk_dept_tree(children, out)
      }
    }
  }
}

///|
/// List all organization departments via `/api/contacts/departments`.
pub async fn AppState::list_contacts_departments(
  self : AppState,
  token : String,
) -> Array[DepartmentLite] {
  if self.dept_hook is Some(hook) {
    return (hook(token)).1
  }
  if token == "" {
    return []
  }
  let client = self.make_client(token)
  let res = client.get("/api/contacts/departments") catch { _ => return [] }
  let roots : Array[Json] = match res {
    Array(arr) => arr
    Object(m) =>
      match m.get("departments") {
        Some(Array(arr)) => arr
        _ =>
          match m.get("data") {
            Some(Array(arr)) => arr
            Some(Object(dm)) =>
              match dm.get("departments") {
                Some(Array(arr)) => arr
                _ => []
              }
            _ => []
          }
      }
    _ => []
  }
  let flat : Array[DepartmentLite] = []
  walk_dept_tree(roots, flat)
  flat
}

///|
pub async fn AppState::resolve_submitter_approver(
  self : AppState,
  token : String,
  submitter_user_id : Int32,
) -> ResolvedApprover {
  if token == "" && self.dept_hook is None {
    return { approver_user_id: None, department_name: "" }
  }
  let user_depts = self.list_user_departments(token)
  if user_depts.length() == 0 {
    return { approver_user_id: None, department_name: "" }
  }
  let direct = resolve_department_approver(
    submitter_user_id,
    user_depts,
    user_depts,
  )
  if direct.approver_user_id is Some(_) {
    return direct
  }
  let all_depts = self.list_contacts_departments(token)
  resolve_department_approver(submitter_user_id, user_depts, all_depts)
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
/// Find or create the dedicated 「工时助手」 bot and persist its token in `sys_settings`.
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
  match self.ensure_bot(operator_token) {
    Some(bot) if bot.token != "" => {
      let client = self.make_client(bot.token)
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
  if operator_token is Some(otok) && otok != "" {
    let client = self.make_client(otok)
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
pub fn AppState::resolve_admin_user_ids(self : AppState) -> Array[Int32] {
  if self.config.admin_user_ids.length() > 0 {
    return self.config.admin_user_ids
  }
  self.store.get_known_admin_ids() catch { _ => [] }
}

///|
/// Sync menu badge counts for global admins and department approvers.
pub async fn AppState::sync_admin_badges(
  self : AppState,
  extra_approver_ids~ : Array[Int32] = [],
) -> Unit {
  let admin_ids = self.resolve_admin_user_ids()
  let admin_set : Map[Int32, Bool] = Map([])
  for aid in admin_ids {
    admin_set[aid] = true
  }

  let dept_approvers : Array[Int32] = []
  let db_approvers = self.store.list_distinct_approver_ids() catch { _ => [] }
  for id in db_approvers {
    if id > 0 && !admin_set.contains(id) && !dept_approvers.contains(id) {
      dept_approvers.push(id)
    }
  }
  for id in extra_approver_ids {
    if id > 0 && !admin_set.contains(id) && !dept_approvers.contains(id) {
      dept_approvers.push(id)
    }
  }

  if admin_ids.length() == 0 && dept_approvers.length() == 0 {
    return
  }

  let total_pending = self.store.count_pending_approvals() catch { _ => 0 }
  if self.badge_hook is Some(hook) {
    for uid in admin_ids {
      hook(uid, total_pending)
    }
    for uid in dept_approvers {
      let own = self.store.count_pending_approvals(approver_user_id=uid) catch {
        _ => 0
      }
      hook(uid, own)
    }
    return
  }

  if self.config.app_secret == "" {
    return
  }
  let client = self.make_client("")
  for uid in admin_ids {
    let _ = client.set_app_badge(
      uid,
      count=total_pending,
      dot=false,
      menu_key="home",
    ) catch {
      _ => Json::null()
    }
  }
  for uid in dept_approvers {
    let own = self.store.count_pending_approvals(approver_user_id=uid) catch {
      _ => 0
    }
    let _ = client.set_app_badge(
      uid,
      count=own,
      dot=false,
      menu_key="home",
    ) catch {
      _ => Json::null()
    }
  }
}

///|
pub async fn AppState::notify_admins_on_submit(
  self : AppState,
  submitter_id : Int32,
  submitter_name : String,
  week_start : String,
  total_hours : Double,
  approver_user_id : Int32?,
  department_name : String,
  operator_token : String?,
) -> Unit {
  let recipients : Array[Int32] = []
  match approver_user_id {
    Some(aid) if aid > 0 && aid != submitter_id => recipients.push(aid)
    _ =>
      for id in self.resolve_admin_user_ids() {
        if id != submitter_id && !recipients.contains(id) {
          recipients.push(id)
        }
      }
  }

  let lines : Array[String] = [
    "**【工时审批】\{submitter_name} 提交了周工时**",
    "- **所属周次**：\{week_start} 所在周",
    "- **填报工时**：\{total_hours} 小时",
  ]
  if department_name != "" {
    lines.push("- **所属部门**：\{department_name}")
  }
  let q : Map[String, String] = Map([])
  q["tab"] = "approvals"
  q["week"] = week_start
  lines.push("")
  lines.push(build_open_app_card(self.config.app_id, q, "前往审批周报"))
  let text = lines.join("\n")

  let limit = if recipients.length() > 20 { 20 } else { recipients.length() }
  for i in 0..<limit {
    let _ = self.notify_user(recipients[i], text, operator_token~)
  }
  let extra : Array[Int32] = match approver_user_id {
    Some(aid) if aid > 0 => [aid]
    _ => []
  }
  self.sync_admin_badges(extra_approver_ids=extra)
}

///|
pub async fn AppState::notify_owner_on_review(
  self : AppState,
  owner_id : Int32,
  reviewer_name : String,
  week_start : String,
  action : String,
  reason : String?,
  operator_token : String?,
) -> Unit {
  let title = if action == "approve" {
    "**【工时通知】您的周工时已审批通过**"
  } else if action == "reject" {
    "**【工时通知】您的周工时已被驳回**"
  } else {
    "**【工时通知】您的周工时已解锁退回草稿**"
  }
  let lines : Array[String] = [
    title,
    "- **所属周次**：\{week_start} 所在周",
    "- **操作人**：\{reviewer_name}",
  ]
  if action == "reject" {
    if reason is Some(r) && r.trim().to_owned() != "" {
      lines.push("- **驳回原因**：\{r.trim().to_owned()}")
    }
  }
  let q : Map[String, String] = Map([])
  q["tab"] = "timesheet"
  q["week"] = week_start
  lines.push("")
  lines.push(build_open_app_card(self.config.app_id, q, "查看本周工时"))
  let _ = self.notify_user(owner_id, lines.join("\n"), operator_token~)
  self.sync_admin_badges()
}

///|
pub async fn AppState::check_and_notify_project_budget(
  self : AppState,
  project_id : String,
  operator_token : String?,
) -> BudgetAlertResult {
  let clean_id = project_id.trim().to_owned()
  if clean_id == "" || clean_id == "0" {
    return { triggered: false, level: None, sent_count: 0 }
  }
  let alert = self.store.evaluate_budget_alert(clean_id) catch {
    _ => return { triggered: false, level: None, sent_count: 0 }
  }
  match alert {
    None => { triggered: false, level: None, sent_count: 0 }
    Some(info) => {
      self.store.mark_budget_alert_sent(info.budget.project_id, info.level) catch {
        _ => ()
      }
      let recipients : Array[Int32] = []
      for id in self.resolve_admin_user_ids() {
        if id > 0 && !recipients.contains(id) {
          recipients.push(id)
        }
      }
      if info.budget.owner_user_id is Some(oid) &&
        oid > 0 &&
        !recipients.contains(oid) {
        recipients.push(oid)
      }

      let title = if info.level == "exceeded" {
        "**【项目预算超支】\{info.budget.project_name} 工时已超预算**"
      } else {
        "**【项目预算预警】\{info.budget.project_name} 工时消耗已达 \{info.burn_pct}%**"
      }
      let budget_days = round2(info.budget.budget_hours / 8.0)
      let used_days = round2(info.all_time_hours / 8.0)
      let q : Map[String, String] = Map([])
      q["tab"] = "projects"
      let lines : Array[String] = [
        title,
        "- **项目预算**：\{info.budget.budget_hours} 小时（\{budget_days} 人天）",
        "- **累计已耗**：\{info.all_time_hours} 小时（\{used_days} 人天，消耗率 \{info.burn_pct}%）",
        "- **预警阈值**：\{info.budget.alert_threshold_pct}%",
        "",
        build_open_app_card(self.config.app_id, q, "查看项目预算报表"),
      ]
      let text = lines.join("\n")

      let mut sent : Int32 = 0
      let limit = if recipients.length() > 20 { 20 } else { recipients.length() }
      for i in 0..<limit {
        if self.notify_user(recipients[i], text, operator_token~) {
          sent += 1
        }
      }
      { triggered: true, level: Some(info.level), sent_count: sent }
    }
  }
}

///|
/// Per-minute periodic check for weekly missing-timesheet reminders.
pub async fn AppState::run_reminder_check(
  self : AppState,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> ReminderRunResult {
  let parts = get_zoned_parts(now_ms, timezone=self.config.timezone)
  let week_start = get_week_start(parts.ymd, timezone=self.config.timezone)
  let cfg = self.store.get_reminder_config() catch {
    _ =>
      return {
        due: false,
        week_start,
        targeted: 0,
        sent: 0,
        effective_min_hours: None,
        skipped_reason: Some("db_error"),
      }
  }

  if !cfg.enabled {
    return {
      due: false,
      week_start,
      targeted: 0,
      sent: 0,
      effective_min_hours: None,
      skipped_reason: Some("disabled"),
    }
  }

  if cfg.last_sent_week == Some(week_start) {
    return {
      due: false,
      week_start,
      targeted: 0,
      sent: 0,
      effective_min_hours: None,
      skipped_reason: Some("already_sent_this_week"),
    }
  }

  if parts.weekday_iso != cfg.day_of_week || parts.hm != cfg.time {
    return {
      due: false,
      week_start,
      targeted: 0,
      sent: 0,
      effective_min_hours: None,
      skipped_reason: Some("not_scheduled_time"),
    }
  }

  let cal = self.store.get_effective_weekly_capacity(week_start) catch {
    _ =>
      return {
        due: false,
        week_start,
        targeted: 0,
        sent: 0,
        effective_min_hours: None,
        skipped_reason: Some("db_error"),
      }
  }
  if cal.effective_weekly_capacity <= 0.0 {
    return {
      due: false,
      week_start,
      targeted: 0,
      sent: 0,
      effective_min_hours: Some(0.0),
      skipped_reason: Some("holiday_week"),
    }
  }

  let effective_min = scale_min_hours_for_week(
    cfg.min_hours,
    cal.effective_weekly_capacity,
    cal.base_weekly_capacity,
  )
  let members = self.store.find_members_needing_reminder(
    week_start,
    effective_min,
  ) catch {
    _ => []
  }

  let mut sent : Int32 = 0
  for m in members {
    let status_text = if m.status == "missing" {
      "本周尚未填写工时"
    } else if m.status == "rejected" {
      "本周工时已被驳回（当前 \{m.logged_hours} 小时）"
    } else if m.status == "draft" {
      "本周工时仍为草稿（当前 \{m.logged_hours} 小时）"
    } else {
      "本周已填 \{m.logged_hours} 小时，低于提醒阈值 \{effective_min} 小时"
    }

    let q : Map[String, String] = Map([])
    q["tab"] = "timesheet"
    q["week"] = week_start
    let lines : Array[String] = [
      "**【工时提醒】请及时填报并提交本周工时**",
      "- **所属周次**：\{week_start} 所在周",
      "- **当前状态**：\{status_text}",
      "",
      build_open_app_card(self.config.app_id, q, "立即填报本周工时"),
    ]
    if self.notify_user(m.userid, lines.join("\n")) {
      sent += 1
    }
  }

  let _ = self.store.save_reminder_config({
    enabled: cfg.enabled,
    day_of_week: cfg.day_of_week,
    time: cfg.time,
    min_hours: cfg.min_hours,
    last_sent_week: Some(week_start),
    last_sent_at: Some(@plugin_kit.format_iso_ms(now_ms)),
  }) catch {
    _ => cfg
  }

  {
    due: true,
    week_start,
    targeted: members.length(),
    sent,
    effective_min_hours: Some(effective_min),
    skipped_reason: None,
  }
}

///|
pub async fn AppState::send_test_reminder(
  self : AppState,
  userid : Int32,
  operator_token : String?,
) -> Bool {
  let cfg = self.store.get_reminder_config() catch {
    _ =>
      {
        enabled: false,
        day_of_week: 5,
        time: "17:00",
        min_hours: 32.0,
        last_sent_week: None,
        last_sent_at: None,
      }
  }
  let week_start = get_week_start(
    today_ymd(timezone=self.config.timezone),
    timezone=self.config.timezone,
  )
  let day_name = match cfg.day_of_week {
    1 => "一"
    2 => "二"
    3 => "三"
    4 => "四"
    5 => "五"
    6 => "六"
    7 => "日"
    _ => "五"
  }
  let q : Map[String, String] = Map([])
  q["tab"] = "timesheet"
  q["week"] = week_start
  let lines : Array[String] = [
    "**【工时提醒】这是一条定时漏填提醒测试消息**",
    "- **所属周次**：\{week_start} 所在周",
    "- **提醒规则**：每周\{day_name} \{cfg.time}，低于 \{cfg.min_hours} 小时或未提交时触发",
    "",
    build_open_app_card(self.config.app_id, q, "前往工时工作台"),
  ]
  self.notify_user(userid, lines.join("\n"), operator_token~)
}
