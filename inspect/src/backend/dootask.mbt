///|
/// DooTask integration: bot & group notifications, maintenance task creation,
/// project listing proxy, badge synchronization, and periodic overdue scanner.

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
pub fn build_open_inspect_card(
  query : Map[String, String],
  label : String,
  app_id~ : String = "inspect",
) -> String {
  @plugin_kit.build_open_micro_app_link(app_id, label, query~, app_key="home")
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
pub async fn AppState::notify_group(
  self : AppState,
  dialog_id : Int32,
  text : String,
  operator_token~ : String? = None,
) -> Bool {
  if dialog_id <= 0 || text == "" {
    return false
  }
  if self.group_notify_hook is Some(hook) {
    return hook(dialog_id, text)
  }
  // 1. Try dedicated plugin bot token
  if self.ensure_bot(operator_token) is Some(bot) && bot.token != "" {
    let client = @server.DooTaskClient::new(
      bot.token,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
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
  // 2. Try operator token
  if operator_token is Some(otok) && otok != "" {
    let client = @server.DooTaskClient::new(
      otok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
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
  // 3. Fallback to service token (uses service_permissions dialog/msg/sendtext)
  if self.config.app_secret != "" {
    let sent = try {
      let svc_client = self.service_tokens.get_client()
      let _ = svc_client.send_text_message(dialog_id, text, text_type="md")
      true
    } catch {
      _ => false
    }
    if sent {
      return true
    }
  }
  false
}

///|
pub async fn AppState::notify_abnormal_ticket(
  self : AppState,
  point : InspectionPoint,
  ticket : AbnormalTicket,
  operator_token~ : String? = None,
) -> Unit {
  let settings = self.store.get_alert_settings(
    fallback_dialog_id=self.config.default_alert_dialog_id,
  ) catch {
    _ => return
  }
  if !settings.abnormal_alert_enabled {
    return
  }
  let q : Map[String, String] = Map([])
  q["tab"] = "tickets"
  q["ticketId"] = ticket.id
  let md = [
    "**【设备巡检异常告警】\{point.name}（\{point.code}）**",
    "- **异常工单**：\{ticket.ticket_no}",
    "- **所在区域**：\{point.area} / \{point.location}",
    "- **异常详情**：\{ticket.summary}",
    "- **巡检人**：\{ticket.reporter_name}",
    "",
    build_open_inspect_card(q, "立即查看并整改", app_id=self.config.app_id),
  ].join("\n")

  if settings.notify_owner_on_abnormal && point.owner_id > 0 {
    let _ = self.notify_user(point.owner_id, md, operator_token~)
  }
  let target_dialog = if point.alert_dialog_id > 0 {
    point.alert_dialog_id
  } else {
    settings.default_alert_dialog_id
  }
  if settings.notify_group_on_abnormal && target_dialog > 0 {
    let _ = self.notify_group(target_dialog, md, operator_token~)
  }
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
/// Sync menu badge (open abnormal tickets + overdue points) to admins & point owners.
pub async fn AppState::refresh_all_badges(
  self : AppState,
  extra_user_ids~ : Array[Int32] = [],
  now_ms~ : Int64 = 0L,
) -> Unit {
  let summary = self.store.compute_dashboard(now_ms~) catch { _ => return }
  let users : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !users.contains(id) {
      users.push(id)
    }
  }
  let known_admins = self.store.get_known_admins() catch { _ => [] }
  for id in known_admins {
    if id > 0 && !users.contains(id) {
      users.push(id)
    }
  }
  let owners = self.store.get_known_owner_ids() catch { _ => [] }
  for id in owners {
    if id > 0 && !users.contains(id) {
      users.push(id)
    }
  }
  for id in extra_user_ids {
    if id > 0 && !users.contains(id) {
      users.push(id)
    }
  }
  for uid in users {
    self.sync_user_badge(uid, summary.badge_count)
  }
}

///|
/// Periodic overdue scanner: detects active points exceeding their frequency period,
/// deduplicates daily alerts via `alert_logs`, notifies group/owners, and refreshes badges.
pub async fn AppState::run_overdue_scan(
  self : AppState,
  now_ms~ : Int64 = 0L,
  operator_token~ : String? = None,
) -> OverdueScanResult {
  let eff_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let today = today_utc_date_from_ms(eff_now)
  let now_iso = @plugin_kit.format_iso_ms(eff_now)
  let settings = self.store.get_alert_settings(
    fallback_dialog_id=self.config.default_alert_dialog_id,
  ) catch {
    _ => return { scanned_points: 0, overdue_points: 0, alerts_sent: 0 }
  }
  let points = self.store.list_points(now_ms=eff_now) catch {
    _ => return { scanned_points: 0, overdue_points: 0, alerts_sent: 0 }
  }

  let mut scanned : Int32 = 0
  let mut overdue_cnt : Int32 = 0
  let mut alerts_sent : Int32 = 0

  for p in points {
    if !p.active {
      continue
    }
    scanned += 1
    if !p.is_overdue {
      continue
    }
    overdue_cnt += 1

    if !settings.missed_alert_enabled {
      continue
    }
    let dedup_key = "missed:\{p.id}:\{today}"
    let already = self.store.has_alert_sent(dedup_key) catch { _ => true }
    if already {
      continue
    }

    self.store.mark_alert_sent(dedup_key, "missed", p.id, now_iso) catch {
      _ => ()
    }

    let q : Map[String, String] = Map([])
    q["tab"] = "points"
    q["pointId"] = p.id
    let md = [
      "**【巡检漏检预警】\{p.name}（\{p.code}）**",
      "- **所属区域**：\{p.area} / \{p.location}",
      "- **要求频次**：\{frequency_label_zh(p.frequency)}（已超期约 \{p.overdue_hours} 小时未巡检）",
      "- **责任人**：\{if p.owner_name == "" { "未指定" } else { p.owner_name }}",
      "",
      build_open_inspect_card(q, "查看漏检点位", app_id=self.config.app_id),
    ].join("\n")

    let mut sent_any = false
    if p.owner_id > 0 {
      if self.notify_user(p.owner_id, md, operator_token~) {
        sent_any = true
      }
    }
    let target_dialog = if p.alert_dialog_id > 0 {
      p.alert_dialog_id
    } else {
      settings.default_alert_dialog_id
    }
    if settings.notify_group_on_missed && target_dialog > 0 {
      if self.notify_group(target_dialog, md, operator_token~) {
        sent_any = true
      }
    }
    if sent_any ||
      (self.notify_hook is None && self.group_notify_hook is None) {
      alerts_sent += 1
    }
  }

  self.refresh_all_badges(now_ms=eff_now)
  { scanned_points: scanned, overdue_points: overdue_cnt, alerts_sent }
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
pub async fn AppState::create_maintenance_task(
  self : AppState,
  token : String,
  project_id : Int32,
  ticket : AbnormalTicket,
  owner_ids : Array[Int32],
) -> @plugin_kit.CreatedTask raise @plugin_kit.ApiFail {
  let client = @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let title = "【巡检异常整改】\{ticket.point_name}（\{ticket.point_code}）"
  let lines = [
    "工单编号：\{ticket.ticket_no}",
    "设备点位：\{ticket.point_name}（\{ticket.point_code}）",
    "所在区域：\{ticket.point_area}",
    "异常摘要：\{ticket.summary}",
    "上报人：\{ticket.reporter_name}",
    "上报时间：\{ticket.created_at}",
  ]
  let html_content = plain_text_to_safe_task_html(lines.join("\n"))
  @plugin_kit.create_task(
    client,
    project_id,
    title,
    content=html_content,
    owner=owner_ids,
  ) catch {
    e =>
      raise @plugin_kit.BadRequest(
        "CREATE_TASK_FAILED",
        "创建维修任务失败：\{@debug.to_string(e)}",
      )
  }
}
