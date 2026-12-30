///|
/// DooTask bot notification, `.open-micro-app` card builder, menu badge sync, and reminder scan.

///|
pub fn build_booking_bot_markdown(
  booking : Booking,
  kind : String,
  app_id~ : String = "bookings",
) -> String {
  let prefix = match kind {
    "created" => "【新预约通知】"
    "rescheduled" => "【预约改期通知】"
    "cancelled" => "【预约取消通知】"
    "reminder" => "【会前 15 分钟提醒】"
    _ => "【预约通知】"
  }
  let (_, _, _, full_time) = format_booking_time_range(
    booking.start_time,
    booking.end_time,
    timezone=booking.timezone,
  )
  let meeting_label = meeting_type_label_zh(booking.meeting_type)
  let loc_suffix = if booking.meeting_location != "" {
    " · \{booking.meeting_location}"
  } else {
    ""
  }
  let lines : Array[String] = [
    "**\{prefix}\{booking.event_title}**",
    "- **预约编号**：\{booking.booking_code}",
    "- **预约时间**：\{full_time} (\{booking.timezone})",
    "- **预约访客**：\{booking.guest_name}（\{booking.guest_contact}）",
    "- **会议方式**：\{meeting_label}\{loc_suffix}",
  ]
  if kind == "cancelled" && booking.cancel_reason != "" {
    lines.push("- **取消原因**：\{booking.cancel_reason}")
  } else if booking.guest_notes != "" {
    let note = if booking.guest_notes.length() > 120 {
      booking.guest_notes[:120].to_owned()
    } else {
      booking.guest_notes
    }
    lines.push("- **访客备注**：\{note}")
  }
  let q : Map[String, String] = Map([])
  q["bookingId"] = booking.id
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      app_id,
      "查看预约详情",
      query=q,
      app_key="home",
    ),
  )
  lines.join("\n")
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
  // 1. Prefer dedicated plugin bot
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
pub async fn AppState::sync_host_badge(
  self : AppState,
  user_id : Int32,
) -> Int32 {
  let count = self.store.count_today_pending_for_user(user_id) catch { _ => 0 }
  if self.badge_hook is Some(hook) {
    hook(user_id, count)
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
    user_id,
    count~,
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
  count
}

///|
pub async fn AppState::dispatch_booking_notification(
  self : AppState,
  booking : Booking,
  kind : String,
  operator_token~ : String? = None,
) -> Bool {
  let text = build_booking_bot_markdown(
    booking,
    kind,
    app_id=self.config.app_id,
  )
  let ok = self.notify_user(booking.host_user_id, text, operator_token~)
  let _ = self.sync_host_badge(booking.host_user_id)
  ok
}

///|
/// Scan and trigger 15-minute pre-meeting bot reminders (called every 60s via `run_periodic` and `/api/reminders/scan`).
pub async fn AppState::run_reminder_scan(
  self : AppState,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
  operator_token~ : String? = None,
) -> (Int32, Int32) {
  let due = self.store.claim_due_pre_meeting_reminders(now_ms~) catch {
    _ => return (0, 0)
  }
  let mut notified : Int32 = 0
  for booking in due {
    let ok = self.dispatch_booking_notification(
      booking,
      "reminder",
      operator_token~,
    )
    if ok {
      notified += 1
    }
  }
  (due.length(), notified)
}
