///|
/// DooTask bot integration, `.open-micro-app` card notifications, menu badge sync,
/// and periodic shift reminder engine.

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
/// Find or create the dedicated 「值班助手」 bot and persist its token in `sys_settings`.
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
/// Send a plain-text/Markdown bot notification card to `userid`.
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
  // 1. Prefer dedicated 「值班助手」 bot token persisted in sys_settings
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
/// Sync menu badge count (`badge_clear_on_open: false`) with pending swap/cover count for `userid`.
pub async fn AppState::sync_user_swap_badge(
  self : AppState,
  userid : Int32,
) -> Int32 {
  if userid <= 0 {
    return 0
  }
  let count = self.store.count_pending_swaps_for_user(userid) catch { _ => 0 }
  if self.badge_hook is Some(hook) {
    hook(userid, count)
    return count
  }
  if self.config.app_secret == "" {
    return count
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
  count
}

///|
async fn AppState::send_shift_reminder(
  self : AppState,
  a : DutyAssignment,
  operator_token~ : String? = None,
) -> Int32 {
  let time_range = if a.start_time != "" && a.end_time != "" {
    "\{a.start_time} - \{a.end_time}"
  } else {
    "全天"
  }
  let sched_name = if a.schedule_name != "" { a.schedule_name } else { "值班排班" }
  let shift_name = if a.shift_name != "" { a.shift_name } else { "值班" }

  let build_text = (role_label : String) => {
    let lines : Array[String] = [
      "**【值班提醒】\{sched_name} · \{shift_name}**",
      "- **值班日期**：\{a.duty_date}",
      "- **班次时段**：\{time_range}",
      "- **当前角色**：\{role_label}",
      "- **主值班人**：\{a.primary_name}",
    ]
    if a.backup_userid is Some(buid) && buid > 0 && a.backup_name != "" {
      lines.push("- **备值班人**：\{a.backup_name}")
    }
    if a.note != "" {
      lines.push("- **班次备注**：\{a.note}")
    }
    let q : Map[String, String] = Map([])
    q["tab"] = "calendar"
    q["date"] = a.duty_date
    q["schedule"] = a.schedule_id
    lines.push("")
    lines.push(build_open_app_card(self.config.app_id, q, "查看值班详情"))
    lines.join("\n")
  }

  let mut sent : Int32 = 0
  if a.primary_userid > 0 {
    if self.notify_user(
        a.primary_userid,
        build_text("主值班人"),
        operator_token~,
      ) {
      sent += 1
    }
  }
  if a.backup_userid is Some(buid) && buid > 0 && buid != a.primary_userid {
    if self.notify_user(buid, build_text("备值班人"), operator_token~) {
      sent += 1
    }
  }
  sent
}

///|
/// Periodic per-minute shift reminder check (called by `@plugin_kit.run_periodic`).
/// Supports both `daily` (at `dailyTime`) and `before_shift` (within `minutesBefore`).
/// Pure-text bold titles without emoji, deduplicated in `sys_settings`.
pub async fn AppState::run_reminder_check(
  self : AppState,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> ReminderCheckResult {
  let cfg = self.store.get_reminder_config() catch {
    _ => return { due: false, sent_count: 0, reason: Some("db_error") }
  }
  if !cfg.enabled {
    return { due: false, sent_count: 0, reason: Some("disabled") }
  }

  let parts = get_zoned_parts(now_ms, timezone=self.config.timezone)
  let today = parts.ymd
  let current_hm = parts.hm
  let now_min = parts.hour * 60 + parts.minute
  let now_iso = @plugin_kit.format_iso_ms(now_ms)

  let active_schedules = self.store.list_schedules(include_inactive=false) catch {
    _ => []
  }
  let active_ids : Map[String, Bool] = Map([])
  for s in active_schedules {
    active_ids[s.id] = true
  }

  let raw_assignments = self.store.list_assignments(today, today) catch {
    _ => []
  }
  let assignments : Array[DutyAssignment] = []
  for a in raw_assignments {
    if active_ids.contains(a.schedule_id) {
      assignments.push(a)
    }
  }
  if assignments.length() == 0 {
    return { due: false, sent_count: 0, reason: Some("no_assignments_today") }
  }

  let mut sent_count : Int32 = 0
  let mut any_due = false

  if cfg.mode == "daily" {
    if current_hm != cfg.daily_time {
      return { due: false, sent_count: 0, reason: Some("not_daily_time") }
    }
    for a in assignments {
      let dedup_key = "daily:\{today}:\{a.schedule_id}:\{a.shift_id}"
      let already = self.store.has_reminder_been_sent(dedup_key) catch {
        _ => false
      }
      if already {
        continue
      }
      any_due = true
      self.store.mark_reminder_sent(dedup_key, now_iso) catch { _ => () }
      sent_count += self.send_shift_reminder(a)
    }
  } else {
    for a in assignments {
      let st = if a.start_time != "" { a.start_time } else { "00:00" }
      let start_min = parse_time_to_minutes(st)
      let diff = start_min - now_min
      if diff < 0 || diff > cfg.minutes_before {
        continue
      }
      let dedup_key = "before:\{today}:\{a.schedule_id}:\{a.shift_id}"
      let already = self.store.has_reminder_been_sent(dedup_key) catch {
        _ => false
      }
      if already {
        continue
      }
      any_due = true
      self.store.mark_reminder_sent(dedup_key, now_iso) catch { _ => () }
      sent_count += self.send_shift_reminder(a)
    }
  }

  if any_due && sent_count > 0 {
    let _ = self.store.set_reminder_config({
      enabled: cfg.enabled,
      mode: cfg.mode,
      daily_time: cfg.daily_time,
      minutes_before: cfg.minutes_before,
      last_sent_at: Some(now_iso),
    }) catch {
      _ => cfg
    }
  }

  { due: any_due, sent_count, reason: None }
}

///|
/// Send a test reminder card to the admin's DooTask chat.
pub async fn AppState::send_test_reminder_to_user(
  self : AppState,
  userid : Int32,
  nickname : String,
  operator_token : String?,
) -> Bool {
  let today = today_ymd(timezone=self.config.timezone)
  let q : Map[String, String] = Map([])
  q["tab"] = "calendar"
  q["date"] = today
  let lines : Array[String] = [
    "**【值班提醒测试】值班排班与轮值中心**",
    "- **接收成员**：\{nickname}",
    "- **测试日期**：\{today}",
    "- **通道状态**：机器人提醒链路正常",
    "",
    build_open_app_card(self.config.app_id, q, "打开值班排班中心"),
  ]
  self.notify_user(userid, lines.join("\n"), operator_token~)
}
