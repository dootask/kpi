///|
/// DooTask host integration for Fleet:
/// bot notifications, group alert push, deep links, project listing proxy,
/// periodic expiry & maintenance scan, and live menu badge synchronization.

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
pub fn build_open_trip_link(
  trip_id : String?,
  label : String,
  app_id~ : String = "fleet",
) -> String {
  let q : Map[String, String] = Map([])
  match trip_id {
    Some(tid) if tid.trim().to_owned() != "" =>
      q["tripId"] = tid.trim().to_owned()
    _ => q["tab"] = "schedule"
  }
  @plugin_kit.build_open_micro_app_link(app_id, label, query=q, app_key="home")
}

///|
pub fn build_open_tab_link(
  tab : String,
  label : String,
  app_id~ : String = "fleet",
) -> String {
  let q : Map[String, String] = Map([])
  q["tab"] = tab
  @plugin_kit.build_open_micro_app_link(app_id, label, query=q, app_key="home")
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
pub async fn AppState::notify_dialog(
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
pub fn AppState::all_admin_ids(self : AppState) -> Array[Int32] {
  let ids : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !ids.contains(id) {
      ids.push(id)
    }
  }
  let known = self.store.get_known_admin_ids() catch { _ => [] }
  for id in known {
    if id > 0 && !ids.contains(id) {
      ids.push(id)
    }
  }
  ids
}

///|
pub async fn AppState::refresh_badges(
  self : AppState,
  extra_user_ids~ : Array[Int32] = [],
) -> Unit {
  let admin_ids = self.all_admin_ids()
  let all_users : Array[Int32] = []
  for id in admin_ids {
    if !all_users.contains(id) {
      all_users.push(id)
    }
  }
  let db_users = self.store.get_badge_relevant_user_ids() catch { _ => [] }
  for id in db_users {
    if id > 0 && !all_users.contains(id) {
      all_users.push(id)
    }
  }
  for id in extra_user_ids {
    if id > 0 && !all_users.contains(id) {
      all_users.push(id)
    }
  }

  let now = @plugin_kit.now_ms()
  let (_, alert_vehicle_count) = self.store.list_all_alerts(now) catch {
    _ => ([], 0)
  }

  for uid in all_users {
    let cnt = self.store.count_user_badge(
      uid,
      admin_ids.contains(uid),
      alert_vehicle_count,
    ) catch {
      _ => continue
    }
    self.sync_user_badge(uid, cnt)
  }
}

///|
pub fn format_alert_digest_markdown(
  alerts : Array[VehicleAlert],
  app_id~ : String = "fleet",
) -> String {
  let buf = StringBuilder::new()
  buf.write_string("**车队证照与保养到期预警**\n\n")
  buf.write_string("共检测到 **\{alerts.length()}** 项即将到期或超里程阈值提醒：\n")
  for a in alerts {
    let tag = if a.severity == "critical" { "[紧急]" } else { "[提醒]" }
    buf.write_string("- \{tag} **\{a.vehicle_label}**：\{a.message}\n")
  }
  let link = build_open_tab_link("vehicles", "查看车队档案与处理预警", app_id~)
  buf.write_string("\n")
  buf.write_string(link)
  buf.to_string()
}

///|
/// Periodic & on-demand scan for expiring insurance/inspection/maintenance & mileage thresholds.
/// Returns (alert_count, pushed_to_group).
pub async fn AppState::run_alert_scan(
  self : AppState,
  auto_push~ : Bool = true,
  force_push~ : Bool = false,
  operator_token~ : String? = None,
) -> (Int32, Bool) {
  let now = @plugin_kit.now_ms()
  let (alerts, _) = self.store.list_all_alerts(now) catch { _ => return (0, false) }
  self.refresh_badges()

  if alerts.length() == 0 {
    return (0, false)
  }

  let settings = self.store.get_settings(self.config.default_alert_dialog_id) catch {
    _ => return (alerts.length(), false)
  }
  let dialog_id = settings.alert_dialog_id
  if dialog_id <= 0 {
    return (alerts.length(), false)
  }

  let today = format_date_cn(now)
  if !force_push && (!auto_push || settings.last_alert_digest_date == today) {
    return (alerts.length(), false)
  }

  let md = format_alert_digest_markdown(alerts, app_id=self.config.app_id)
  let pushed = self.notify_dialog(dialog_id, md, operator_token~)
  if pushed {
    self.store.set_setting("last_alert_digest_date", today) catch { _ => () }
  }
  (alerts.length(), pushed)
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
