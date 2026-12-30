///|
/// Host platform integration: arrival notifications (with service_permissions fallback
/// for unauthenticated public/kiosk/reception flows), overstay alerts, and menu badge sync.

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
pub fn build_open_visit_link(
  visit_id : String?,
  label : String,
  app_id~ : String = "visitors",
) -> String {
  let q : Map[String, String] = Map([])
  match visit_id {
    Some(vid) if vid.trim().to_owned() != "" =>
      q["visitId"] = vid.trim().to_owned()
    _ => q["tab"] = "visits"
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
/// Build and send a visitor arrival notification to the host user.
pub async fn AppState::notify_visitor_arrival(
  self : AppState,
  visit : VisitRecord,
  operator_token~ : String? = None,
) -> Bool {
  if visit.host_userid <= 0 {
    return false
  }
  let company_line = if visit.visitor_company != "" {
    " · \{visit.visitor_company}"
  } else {
    ""
  }
  let loc = if visit.reception_location != "" {
    visit.reception_location
  } else {
    "前台接待处"
  }
  let nda_text = if !visit.require_nda {
    "无需签署"
  } else if visit.nda_signed {
    "已完成手写签字"
  } else {
    "待补充签字"
  }
  let parking_line = if visit.parking_spot_code != "" {
    "\n- 临时车位：\{visit.parking_spot_code}\{if visit.plate_number != "" { "（\{visit.plate_number}）" } else { "" }}"
  } else if visit.plate_number != "" {
    "\n- 登记车牌：\{visit.plate_number}"
  } else {
    ""
  }
  let arrived = visit.checked_in_at.unwrap_or(@plugin_kit.now_iso())
  let link = build_open_visit_link(
    Some(visit.id),
    "查看访客详情",
    app_id=self.config.app_id,
  )
  let msg = "**访客已到达前台，请安排接待**\n- 访客：\{visit.visitor_name}\{company_line}（共 \{visit.companion_count} 人）\n- 到达时间：\{arrived}\n- 接待位置：\{loc}\n- 通行码：\{visit.pass_code}\{parking_line}\n- 保密协议：\{nda_text}\n\n\{link}"
  self.notify_user(visit.host_userid, msg, operator_token~)
}

///|
/// Notify host (or admins) when an external visitor submits a public reservation or Kiosk registration.
pub async fn AppState::notify_public_registration(
  self : AppState,
  visit : VisitRecord,
) -> Unit {
  let company_line = if visit.visitor_company != "" {
    "（\{visit.visitor_company}）"
  } else {
    ""
  }
  let is_kiosk = visit.source == "kiosk"
  let title = if is_kiosk && visit.status == "approved" {
    "**前台自助终端新到访客已登记（已直通签发通行码）**"
  } else if is_kiosk {
    "**收到前台自助终端访客登记申请**"
  } else {
    "**收到新的访客公开预约申请**"
  }
  let btn_label = if visit.status == "pending" {
    "前往审批访客预约"
  } else {
    "查看访客详情"
  }
  let link = build_open_visit_link(
    Some(visit.id),
    btn_label,
    app_id=self.config.app_id,
  )
  let code_line = if visit.status == "approved" {
    "\n- 通行码：\{visit.pass_code}"
  } else {
    ""
  }
  let msg = "\{title}\n- 访客：\{visit.visitor_name}\{company_line}（共 \{visit.companion_count} 人）\n- 预计到访：\{visit.expected_at}\n- 来访事由：\{visit.purpose}\n- 接待位置：\{visit.reception_location}\{code_line}\n\n\{link}"
  if visit.host_userid > 0 {
    let _ = self.notify_user(visit.host_userid, msg)
  } else {
    let admins = self.store.list_known_admin_ids() catch { _ => [] }
    for aid in admins {
      let _ = self.notify_user(aid, msg)
    }
  }
}

///|
/// Scan currently in-house visits for overstays and idempotently push alerts to
/// both the host and front-desk / admin staff. Returns (overstay_visits, alerted_count, skipped_count).
pub async fn AppState::scan_and_notify_overstays(
  self : AppState,
  operator_token~ : String? = None,
) -> (Array[VisitRecord], Int32, Int32) raise @plugin_kit.ApiFail {
  let settings = self.store.get_settings()
  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.now_iso()
  let in_house = self.store.list_visits(status="checked_in")
  let overstays : Array[VisitRecord] = []
  let mut alerted : Int32 = 0
  let mut skipped : Int32 = 0

  // Collect front-desk & admin recipients (deduplicated)
  let staff_ids : Array[Int32] = []
  for uid in self.config.reception_user_ids {
    if uid > 0 && !staff_ids.contains(uid) {
      staff_ids.push(uid)
    }
  }
  let known_admins = self.store.list_known_admin_ids() catch { _ => [] }
  for uid in known_admins {
    if uid > 0 && !staff_ids.contains(uid) {
      staff_ids.push(uid)
    }
  }
  for uid in self.config.admin_user_ids {
    if uid > 0 && !staff_ids.contains(uid) {
      staff_ids.push(uid)
    }
  }

  for v in in_house {
    let info = compute_overstay_info(v, settings, now_ms)
    if !info.is_overstay {
      continue
    }
    overstays.push(v)
    // Idempotent deduplication: already alerted for this check-in session
    if v.overstay_alerted_at is Some(ts) && ts != "" {
      skipped += 1
      continue
    }
    let company_line = if v.visitor_company != "" {
      " · \{v.visitor_company}"
    } else {
      ""
    }
    let parking_line = if v.parking_spot_code != "" {
      "\n- 占用车位：\{v.parking_spot_code}\{if v.plate_number != "" { "（\{v.plate_number}）" } else { "" }}"
    } else {
      ""
    }
    let link = build_open_visit_link(
      Some(v.id),
      "立即核实或补办签离",
      app_id=self.config.app_id,
    )
    let msg = "**访客超时未签出提醒**\n- 访客：\{v.visitor_name}\{company_line}（共 \{v.companion_count} 人）\n- 被访人：\{v.host_name}\n- 通行码：\{v.pass_code}\n- 滞留说明：\{info.reason}\{parking_line}\n- 请确认访客是否已离场并及时办理签离。\n\n\{link}"

    let recipients : Array[Int32] = []
    if v.host_userid > 0 {
      recipients.push(v.host_userid)
    }
    for sid in staff_ids {
      if !recipients.contains(sid) {
        recipients.push(sid)
      }
    }
    for rid in recipients {
      let _ = self.notify_user(rid, msg, operator_token~) catch { _ => false }
    }
    self.store.mark_overstay_alerted(v.id, now_iso)
    alerted += 1
  }

  // Re-fetch updated overstay visits so alerted timestamps are fresh in response
  let refreshed : Array[VisitRecord] = []
  for v in overstays {
    match self.store.get_visit(v.id) {
      Some(nv) => refreshed.push(nv)
      None => refreshed.push(v)
    }
  }
  (refreshed, alerted, skipped)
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
pub async fn AppState::sync_pending_badges(self : AppState) -> Unit {
  let admins = self.store.list_known_admin_ids() catch { _ => [] }
  let pending_all = self.store.count_pending_for_user(0, true) catch { _ => 0 }
  for aid in admins {
    self.sync_user_badge(aid, pending_all)
  }
}

///|
/// Refresh known host directory from host platform user search when an authenticated user calls `/api/me`.
pub async fn AppState::sync_directory_from_token(
  self : AppState,
  token : String,
) -> Unit {
  if token == "" {
    return
  }
  let client = @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let users = @plugin_kit.search_users(client, page=1, pagesize=50) catch {
    _ => return
  }
  for u in users {
    if !u.bot && u.userid > 0 {
      self.store.record_known_host(u.userid, u.nickname, dept=u.department_name) catch {
        _ => ()
      }
    }
  }
}
