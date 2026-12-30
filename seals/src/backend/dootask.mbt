///|
/// DooTask host integration: bot & group notifications, `.open-micro-app` deep links,
/// project listing proxy, live menu badge synchronization, and periodic overdue outing scanner.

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
pub fn build_open_seal_link(
  request_id : String?,
  tab : String?,
  label : String,
  app_id~ : String = "seals",
) -> String {
  let q : Map[String, String] = Map([])
  match request_id {
    Some(rid) if rid.trim().to_owned() != "" =>
      q["requestId"] = rid.trim().to_owned()
    _ => ()
  }
  match tab {
    Some(tb) if tb.trim().to_owned() != "" => q["tab"] = tb.trim().to_owned()
    _ => ()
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
  let cached = self.store.get_bot_config()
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
  if userid <= 0 || userid >= 9000 || text == "" {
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
pub async fn AppState::sync_user_badge(
  self : AppState,
  userid : Int32,
  count : Int32,
) -> Unit {
  if userid <= 0 || userid >= 9000 {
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
pub async fn AppState::refresh_badges(
  self : AppState,
  extra_user_ids~ : Array[Int32] = [],
) -> Unit {
  let admin_ids : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !admin_ids.contains(id) {
      admin_ids.push(id)
    }
  }
  for id in self.store.get_known_admin_ids() {
    if id > 0 && !admin_ids.contains(id) {
      admin_ids.push(id)
    }
  }

  let targets : Array[Int32] = []
  for id in admin_ids {
    if !targets.contains(id) {
      targets.push(id)
    }
  }
  for id in self.store.get_badge_relevant_user_ids() {
    if id > 0 && !targets.contains(id) {
      targets.push(id)
    }
  }
  for id in extra_user_ids {
    if id > 0 && id < 9000 && !targets.contains(id) {
      targets.push(id)
    }
  }

  for uid in targets {
    let cnt = self.store.count_user_badge(uid, admin_ids.contains(uid))
    self.sync_user_badge(uid, cnt)
  }
}

///|
/// Periodic overdue scanner: detects checked-out seals past `expected_return_at`,
/// deduplicates daily notifications via `alert_logs`, alerts Legal/Admin group + keeper + borrower,
/// records an immutable `overdue_alert` audit entry, and syncs badges.
pub async fn AppState::run_overdue_scan(
  self : AppState,
  now_ms~ : Int64 = 0L,
  operator_token~ : String? = None,
) -> OverdueScanResult {
  let eff_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let today = today_iso_date(now_ms=eff_now)
  let now_iso = @plugin_kit.format_iso_ms(eff_now)
  let settings = self.store.get_alert_settings(
    fallback_dialog_id=self.config.default_alert_dialog_id,
  )
  let (active_outings, _) = self.store.list_outings(now_ms=eff_now) catch {
    _ => return { scanned_outings: 0, overdue_outings: 0, alerts_sent: 0 }
  }

  let mut overdue_cnt : Int32 = 0
  let mut sent_cnt : Int32 = 0

  for req in active_outings {
    if !req.is_overdue {
      continue
    }
    overdue_cnt += 1
    if !settings.overdue_alert_enabled {
      continue
    }
    let seal_names = req.seals.map(s => "\{s.name}（\{s.seal_code}）").join("、")
    let md = [
      "**【印章外带超期未还告警】\{seal_names}**",
      "- **防伪用印编号**：\{req.usage_no}",
      "- **用印文件**：\{req.doc_title}",
      "- **借用人**：\{req.applicant_name}（同行监督人：\{req.companion_name}）",
      "- **外带地点**：\{req.outing_location}",
      "- **预计归还时间**：\{req.expected_return_at}（已超期约 \{req.overdue_hours} 小时）",
      "",
      build_open_seal_link(
        Some(req.id),
        Some("outings"),
        "立即查看并验章归还",
        app_id=self.config.app_id,
      ),
    ].join("\n")

    let mut sent_any = false
    if settings.notify_group_on_overdue && settings.default_alert_dialog_id > 0 {
      if !self.store.has_alert_sent(
          req.id,
          today,
          "group",
          settings.default_alert_dialog_id,
        ) {
        if self.notify_group(
            settings.default_alert_dialog_id,
            md,
            operator_token~,
          ) {
          let aid = "al-" + @plugin_kit.random_hex(8)
          self.store.record_alert_sent(
            aid,
            req.id,
            today,
            "group",
            settings.default_alert_dialog_id,
            now_iso,
          )
          sent_cnt += 1
          sent_any = true
        }
      }
    }

    if settings.notify_borrower_on_overdue && req.applicant_id > 0 {
      if !self.store.has_alert_sent(req.id, today, "user", req.applicant_id) {
        if self.notify_user(req.applicant_id, md, operator_token~) {
          let aid = "al-" + @plugin_kit.random_hex(8)
          self.store.record_alert_sent(
            aid,
            req.id,
            today,
            "user",
            req.applicant_id,
            now_iso,
          )
          sent_cnt += 1
          sent_any = true
        }
      }
    }

    if settings.notify_keeper_on_overdue {
      let alerted_keepers : Array[Int32] = []
      for s in req.seals {
        if s.keeper_id > 0 && !alerted_keepers.contains(s.keeper_id) {
          alerted_keepers.push(s.keeper_id)
          if !self.store.has_alert_sent(req.id, today, "user", s.keeper_id) {
            if self.notify_user(s.keeper_id, md, operator_token~) {
              let aid = "al-" + @plugin_kit.random_hex(8)
              self.store.record_alert_sent(
                aid,
                req.id,
                today,
                "user",
                s.keeper_id,
                now_iso,
              )
              sent_cnt += 1
              sent_any = true
            }
          }
        }
      }
    }

    if sent_any {
      let aud_id = "aud-" + @plugin_kit.random_hex(8)
      let seal_id0 = if req.seal_ids.length() > 0 { req.seal_ids[0] } else { "" }
      self.store.append_audit(
        aud_id,
        request_id=req.id,
        usage_no=req.usage_no,
        seal_id=seal_id0,
        seal_name=seal_names,
        "overdue_alert",
        0,
        "系统内控巡检",
        detail="检测到外带印章超期未还（超期 \{req.overdue_hours} 小时），已推送催还告警",
      ) catch {
        _ => ()
      }
    }
  }

  self.refresh_badges()
  {
    scanned_outings: active_outings.length(),
    overdue_outings: overdue_cnt,
    alerts_sent: sent_cnt,
  }
}

///|
pub async fn AppState::list_dootask_projects(
  self : AppState,
  token : String?,
) -> Array[DooTaskProjectLite] {
  if self.projects_hook is Some(hook) {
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
