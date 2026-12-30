///|
/// DooTask integration: bot notification cards (.open-micro-app), menu badges,
/// SLA periodic scanner, user profile resolution, and project/task linking.

///|
pub fn build_open_ticket_card(
  ticket_id : String?,
  label : String,
  app_id~ : String = "helpdesk",
) -> String {
  let q : Map[String, String] = Map([])
  match ticket_id {
    Some(tid) if tid.trim().to_owned() != "" => q["ticketId"] = tid.trim().to_owned()
    _ => q["tab"] = "tickets"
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
  // 1. Dedicated Helpdesk bot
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
  // 2. Operator token fallback
  if operator_token is Some(otok) && otok != "" {
    let client = @server.DooTaskClient::new(
      otok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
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
  // 3. Service token fallback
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
    count~,
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
}

///|
pub fn AppState::get_alert_recipients(
  self : AppState,
  assignee_id : Int32?,
) -> Array[Int32] {
  if assignee_id is Some(uid) && uid > 0 {
    return [uid]
  }
  let combined : Array[Int32] = []
  for id in self.config.agent_user_ids {
    combined.push(id)
  }
  let known_admins = self.store.get_known_admin_agent_ids() catch { _ => [] }
  for id in known_admins {
    combined.push(id)
  }
  let deduped = normalize_candidate_ids(combined)
  if !deduped.is_empty() {
    let limit = if deduped.length() > 15 { 15 } else { deduped.length() }
    return deduped[:limit].to_owned()
  }
  let assignees = self.store.get_known_assignee_ids() catch { _ => [] }
  let limit = if assignees.length() > 15 { 15 } else { assignees.length() }
  assignees[:limit].to_owned()
}

///|
pub async fn AppState::refresh_all_agent_badges(
  self : AppState,
  extra_user_ids~ : Array[Int32] = [],
) -> Unit {
  let all : Array[Int32] = []
  for id in self.config.agent_user_ids {
    all.push(id)
  }
  let admins = self.store.get_known_admin_agent_ids() catch { _ => [] }
  for id in admins {
    all.push(id)
  }
  let assignees = self.store.get_known_assignee_ids() catch { _ => [] }
  for id in assignees {
    all.push(id)
  }
  for id in extra_user_ids {
    all.push(id)
  }
  for uid in normalize_candidate_ids(all) {
    let cnt = self.store.count_agent_pending_tickets(uid) catch { _ => 0 }
    self.sync_user_badge(uid, cnt)
  }
}

///|
pub async fn AppState::notify_new_ticket(
  self : AppState,
  ticket : Ticket,
  operator_token~ : String? = None,
) -> Unit {
  let recipients = self.get_alert_recipients(ticket.assignee_id)
  if recipients.is_empty() {
    return
  }
  let source_label = if ticket.source == "portal" {
    "外部自助门户"
  } else {
    "内部提单"
  }
  let md = [
    "**【新工单】\{ticket.ticket_no} \{ticket.title}**",
    "- **优先级**：\{priority_label_zh(ticket.priority)}",
    "- **分类队列**：\{ticket.queue_name}",
    "- **提交人**：\{ticket.requester_name}（\{source_label}）",
    "",
    build_open_ticket_card(Some(ticket.id), "立即查看并受理", app_id=self.config.app_id),
  ].join("\n")
  for uid in recipients {
    if ticket.requester_id == Some(uid) && ticket.assignee_id is None {
      continue
    }
    let _ = self.notify_user(uid, md, operator_token~)
  }
  self.refresh_all_agent_badges(extra_user_ids=recipients)
}

///|
pub async fn AppState::notify_auto_assigned_ticket(
  self : AppState,
  ticket : Ticket,
  strategy : String,
  operator_token~ : String? = None,
) -> Unit {
  let uid = match ticket.assignee_id {
    Some(v) if v > 0 => v
    _ => return
  }
  let source_label = if ticket.source == "portal" {
    "外部自助门户"
  } else {
    "内部提单"
  }
  let md = [
    "**【新工单已自动分派】\{ticket.ticket_no} \{ticket.title}**",
    "- **分派策略**：\{assign_strategy_label_zh(strategy)}",
    "- **优先级**：\{priority_label_zh(ticket.priority)}",
    "- **分类队列**：\{ticket.queue_name}",
    "- **提交人**：\{ticket.requester_name}（\{source_label}）",
    "",
    build_open_ticket_card(Some(ticket.id), "立即查看并受理", app_id=self.config.app_id),
  ].join("\n")
  let _ = self.notify_user(uid, md, operator_token~)
  self.refresh_all_agent_badges(extra_user_ids=[uid])
}

///|
pub async fn AppState::notify_ticket_assigned(
  self : AppState,
  ticket : Ticket,
  operator_name : String,
  operator_token~ : String? = None,
) -> Unit {
  let uid = match ticket.assignee_id {
    Some(v) if v > 0 => v
    _ => return
  }
  let md = [
    "**【工单指派】\{ticket.ticket_no} \{ticket.title}**",
    "- **指派人**：\{operator_name}",
    "- **优先级**：\{priority_label_zh(ticket.priority)}",
    "- **分类队列**：\{ticket.queue_name}",
    "",
    build_open_ticket_card(Some(ticket.id), "打开工单详情", app_id=self.config.app_id),
  ].join("\n")
  let _ = self.notify_user(uid, md, operator_token~)
  self.refresh_all_agent_badges(extra_user_ids=[uid])
}

///|
pub async fn AppState::notify_guest_follow_up(
  self : AppState,
  ticket : Ticket,
  guest_name : String,
  preview : String,
) -> Unit {
  let recipients = self.get_alert_recipients(ticket.assignee_id)
  if recipients.is_empty() {
    return
  }
  let trimmed = preview.trim().to_owned()
  let snippet = if trimmed.length() > 120 {
    trimmed[:120].to_owned()
  } else {
    trimmed
  }
  let md = [
    "**【客户追问】\{ticket.ticket_no} \{ticket.title}**",
    "- **追问人**：\{guest_name}",
    "- **追问内容**：\{snippet}",
    "",
    build_open_ticket_card(Some(ticket.id), "查看并回复客户", app_id=self.config.app_id),
  ].join("\n")
  for uid in recipients {
    let _ = self.notify_user(uid, md)
  }
  self.refresh_all_agent_badges(extra_user_ids=recipients)
}

///|
/// Periodic SLA scanner (called every 60s via `@plugin_kit.run_periodic` and testable directly).
/// Deduplicates alerts using persisted `tickets.sla_*_at` columns.
pub async fn AppState::run_sla_scan(
  self : AppState,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Int32, Int32, Int32) {
  let rows = self.store.list_open_tickets_for_sla_scan() catch {
    _ => return (0, 0, 0)
  }
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let mut warnings : Int32 = 0
  let mut breaches : Int32 = 0

  for row in rows {
    let sla = evaluate_ticket_sla(
      row.status,
      row.created_at,
      row.first_response_due_at,
      row.first_responded_at,
      row.resolution_due_at,
      row.resolved_at,
      now_ms~,
    )
    let recipients = self.get_alert_recipients(row.assignee_id)

    // 1. First Response SLA
    if row.first_responded_at is None &&
      sla.first_response == "breached" &&
      row.sla_fr_breached_at is None {
      self.store.mark_sla_alert_sent(row.id, "sla_fr_breached_at", now_iso) catch {
        _ => ()
      }
      breaches += 1
      let due_ms = @plugin_kit.parse_iso_to_ms(row.first_response_due_at).unwrap_or(
        now_ms,
      )
      let overdue = format_duration_ms(now_ms - due_ms)
      let md = [
        "**【SLA 告警】\{row.ticket_no} 首次响应已超时**",
        "- **工单标题**：\{row.title}",
        "- **优先级**：\{priority_label_zh(row.priority)}",
        "- **超时时长**：已超时 \{overdue}",
        "",
        build_open_ticket_card(Some(row.id), "立即处理工单", app_id=self.config.app_id),
      ].join("\n")
      for uid in recipients {
        let _ = self.notify_user(uid, md)
      }
    } else if row.first_responded_at is None &&
      sla.first_response == "warning" &&
      row.sla_fr_warned_at is None {
      self.store.mark_sla_alert_sent(row.id, "sla_fr_warned_at", now_iso) catch {
        _ => ()
      }
      warnings += 1
      let due_ms = @plugin_kit.parse_iso_to_ms(row.first_response_due_at).unwrap_or(
        now_ms,
      )
      let left = format_duration_ms(due_ms - now_ms)
      let md = [
        "**【SLA 告警】\{row.ticket_no} 首次响应即将超时**",
        "- **工单标题**：\{row.title}",
        "- **优先级**：\{priority_label_zh(row.priority)}",
        "- **剩余时间**：约 \{left}",
        "",
        build_open_ticket_card(Some(row.id), "前往回复工单", app_id=self.config.app_id),
      ].join("\n")
      for uid in recipients {
        let _ = self.notify_user(uid, md)
      }
    }

    // 2. Resolution SLA
    if row.resolved_at is None &&
      sla.resolution == "breached" &&
      row.sla_res_breached_at is None {
      self.store.mark_sla_alert_sent(row.id, "sla_res_breached_at", now_iso) catch {
        _ => ()
      }
      breaches += 1
      let due_ms = @plugin_kit.parse_iso_to_ms(row.resolution_due_at).unwrap_or(
        now_ms,
      )
      let overdue = format_duration_ms(now_ms - due_ms)
      let md = [
        "**【SLA 告警】\{row.ticket_no} 解决时限已超时**",
        "- **工单标题**：\{row.title}",
        "- **优先级**：\{priority_label_zh(row.priority)}",
        "- **超时时长**：已超时 \{overdue}",
        "",
        build_open_ticket_card(Some(row.id), "立即处理工单", app_id=self.config.app_id),
      ].join("\n")
      for uid in recipients {
        let _ = self.notify_user(uid, md)
      }
    } else if row.resolved_at is None &&
      sla.resolution == "warning" &&
      row.sla_res_warned_at is None {
      self.store.mark_sla_alert_sent(row.id, "sla_res_warned_at", now_iso) catch {
        _ => ()
      }
      warnings += 1
      let due_ms = @plugin_kit.parse_iso_to_ms(row.resolution_due_at).unwrap_or(
        now_ms,
      )
      let left = format_duration_ms(due_ms - now_ms)
      let md = [
        "**【SLA 告警】\{row.ticket_no} 解决时限即将超时**",
        "- **工单标题**：\{row.title}",
        "- **优先级**：\{priority_label_zh(row.priority)}",
        "- **剩余时间**：约 \{left}",
        "",
        build_open_ticket_card(Some(row.id), "立即处理工单", app_id=self.config.app_id),
      ].join("\n")
      for uid in recipients {
        let _ = self.notify_user(uid, md)
      }
    }
  }

  if warnings > 0 || breaches > 0 {
    self.refresh_all_agent_badges()
  }

  (rows.length(), warnings, breaches)
}

///|
// ---- User Profile Resolution & DooTask Projects/Tasks ----

pub async fn AppState::resolve_users(
  self : AppState,
  user_ids : Array[Int32],
  operator_token~ : String? = None,
) -> Map[Int32, UserLite] {
  let result : Map[Int32, UserLite] = Map([])
  let missing : Array[Int32] = []
  for id in normalize_candidate_ids(user_ids) {
    match self.user_cache.get(id) {
      Some(cached) => result[id] = cached
      None => missing.push(id)
    }
  }
  let bot_tok = (self.store.get_bot_config() catch {
    _ => { userid: None, token: None, name: DEFAULT_BOT_NAME }
  }).token
  let eff_token = match operator_token {
    Some(t) if t != "" => Some(t)
    _ => bot_tok
  }
  if !missing.is_empty() && eff_token is Some(tok) && tok != "" {
    let client = @server.DooTaskClient::new(
      tok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    for id in missing {
      let q : Map[String, String] = Map([])
      q["userid"] = id.to_string()
      let raw_info = client.get("/api/users/basic", query=q) catch {
        _ => Json::null()
      }
      let info = match raw_info {
        Array(items) if !items.is_empty() => items[0]
        _ => raw_info
      }
      match info {
        Object(m) => {
          let nick = json_str(m, "nickname", "").trim().to_owned()
          let lite : UserLite = {
            userid: id,
            nickname: if nick == "" { "用户#\{id}" } else { nick },
            email: json_str(m, "email", ""),
            avatar: normalize_avatar(
              json_str(m, "userimg", ""),
              self.config.dootask_server,
            ),
          }
          self.user_cache[id] = lite
          result[id] = lite
        }
        _ =>
          result[id] = {
            userid: id,
            nickname: "用户#\{id}",
            email: "",
            avatar: "",
          }
      }
    }
  }
  for id in missing {
    if !result.contains(id) {
      result[id] = { userid: id, nickname: "用户#\{id}", email: "", avatar: "" }
    }
  }
  result
}

///|
async fn AppState::normalize_raw_task(
  self : AppState,
  raw : Json,
  token : String?,
) -> DooTaskTaskLite? {
  let m = match raw {
    Object(o) => o
    _ => return None
  }
  let id = json_int(m, "id", 0)
  if id <= 0 {
    return None
  }
  let raw_users : Array[Map[String, Json]] = match m.get("task_user") {
    Some(Array(items)) => {
      let arr : Array[Map[String, Json]] = []
      for item in items {
        if item is Object(um) {
          arr.push(um)
        }
      }
      arr
    }
    _ => []
  }
  let owners : Array[Map[String, Json]] = []
  for u in raw_users {
    if json_int(u, "owner", 0) == 1 {
      owners.push(u)
    }
  }
  let picked = if !owners.is_empty() { owners } else { raw_users }
  let missing_ids : Array[Int32] = []
  for u in picked {
    let uid = json_int(u, "userid", 0)
    if uid > 0 && json_str(u, "nickname", "").trim().to_owned() == "" {
      missing_ids.push(uid)
    }
  }
  let resolved = if !missing_ids.is_empty() {
    self.resolve_users(missing_ids, operator_token=token)
  } else {
    Map([])
  }
  let assignees : Array[UserLite] = []
  for u in picked {
    let uid = json_int(u, "userid", 0)
    if uid > 0 {
      let nick_raw = json_str(u, "nickname", "").trim().to_owned()
      let nick = if nick_raw != "" {
        nick_raw
      } else {
        match resolved.get(uid) {
          Some(r) => r.nickname
          None => "用户#\{uid}"
        }
      }
      let av_raw = normalize_avatar(
        json_str(u, "userimg", ""),
        self.config.dootask_server,
      )
      let av = if av_raw != "" {
        av_raw
      } else {
        match resolved.get(uid) {
          Some(r) => r.avatar
          None => ""
        }
      }
      assignees.push({ userid: uid, nickname: nick, email: "", avatar: av })
    }
  }
  let complete_at = match json_opt_str(m, "complete_at") {
    Some(s) if s.trim().to_owned() != "" => Some(s)
    _ => None
  }
  let pid_i = json_int(m, "project_id", 0)
  let name_raw = json_str(m, "name", "")
  Some({
    id,
    name: if name_raw == "" { "任务 #\{id}" } else { name_raw },
    project_id: if pid_i > 0 { Some(pid_i) } else { None },
    project_name: json_str(m, "project_name", ""),
    column_name: json_str(m, "column_name", ""),
    completed: complete_at is Some(_),
    complete_at,
    flow_item_name: json_str(m, "flow_item_name", ""),
    assignees,
    updated_at: json_opt_str(m, "updated_at"),
  })
}

///|
pub async fn AppState::list_dootask_projects(
  self : AppState,
  token : String?,
) -> Array[DooTaskProjectLite] {
  if self.list_projects_hook is Some(hook) {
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
  let q : Map[String, String] = Map([])
  q["archived"] = "no"
  q["getstatistics"] = "no"
  q["pagesize"] = "100"
  let res = client.get("/api/project/lists", query=q) catch { _ => return [] }
  let raw_list : Array[Json] = match res {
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
pub async fn AppState::list_dootask_tasks(
  self : AppState,
  token : String?,
  project_id : Int32?,
  keyword : String?,
) -> Array[DooTaskTaskLite] {
  if self.list_tasks_hook is Some(hook) {
    return hook(token, project_id, keyword)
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
  let q : Map[String, String] = Map([])
  q["with_extend"] = "project_name"
  q["archived"] = "no"
  q["deleted"] = "no"
  q["pagesize"] = "40"
  if project_id is Some(pid) && pid > 0 {
    q["project_id"] = pid.to_string()
  }
  if keyword is Some(kw) && kw.trim().to_owned() != "" {
    q["keys[name]"] = kw.trim().to_owned()
  }
  let res = client.get("/api/project/task/lists", query=q) catch {
    _ => return []
  }
  let raw_list : Array[Json] = match res {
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
  let out : Array[DooTaskTaskLite] = []
  for item in raw_list {
    if self.normalize_raw_task(item, token) is Some(t) {
      out.push(t)
    }
  }
  out
}

///|
pub async fn AppState::get_dootask_task_one(
  self : AppState,
  token : String?,
  task_id : Int32,
) -> DooTaskTaskLite? {
  if task_id <= 0 {
    return None
  }
  if self.get_task_one_hook is Some(hook) {
    return hook(token, task_id)
  }
  let tok = match token {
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
  let q : Map[String, String] = Map([])
  q["task_id"] = task_id.to_string()
  let raw = client.get("/api/project/task/one", query=q) catch {
    _ => return None
  }
  self.normalize_raw_task(raw, token)
}

///|
pub async fn AppState::enrich_task_link(
  self : AppState,
  link : TicketTaskLink,
  token : String?,
) -> EnrichedTicketTaskLink {
  match self.get_dootask_task_one(token, link.task_id) {
    None =>
      {
        id: link.id,
        ticket_id: link.ticket_id,
        task_id: link.task_id,
        task_title: link.task_title,
        project_id: link.project_id,
        project_name: link.project_name,
        linked_by: link.linked_by,
        created_at: link.created_at,
        accessible: false,
        completed: false,
        complete_at: None,
        flow_item_name: "",
        column_name: "",
        assignees: [],
        updated_at: None,
      }
    Some(live) =>
      {
        id: link.id,
        ticket_id: link.ticket_id,
        task_id: link.task_id,
        task_title: if live.name != "" { live.name } else { link.task_title },
        project_id: match live.project_id {
          Some(p) => Some(p)
          None => link.project_id
        },
        project_name: if live.project_name != "" {
          live.project_name
        } else {
          link.project_name
        },
        linked_by: link.linked_by,
        created_at: link.created_at,
        accessible: true,
        completed: live.completed,
        complete_at: live.complete_at,
        flow_item_name: live.flow_item_name,
        column_name: live.column_name,
        assignees: live.assignees,
        updated_at: live.updated_at,
      }
  }
}
