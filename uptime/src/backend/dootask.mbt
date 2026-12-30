///|
/// DooTask bot integration, alert dispatch (users, groups, oncall), SSL expiry warning,
/// badge sync, periodic probe tick, and SLA CSV builder.

///|
pub fn build_open_uptime_card(
  app_id : String,
  query : Map[String, String],
  label : String,
) -> String {
  @plugin_kit.build_open_micro_app_link(app_id, label, query~, app_key="home")
}

///|
pub fn match_ssl_alert_tier(
  days_remaining : Int32?,
  tiers~ : Array[Int32] = [30, 14, 7],
) -> String? {
  let days = match days_remaining {
    Some(d) => d
    None => return None
  }
  if days <= 0 {
    return Some("expired")
  }
  let sorted = tiers.copy()
  sorted.sort()
  for tier in sorted {
    if days <= tier {
      return Some("d\{tier}")
    }
  }
  None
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
  let bot_tok = match self.ensure_bot(operator_token) {
    Some(b) => b.token
    None => None
  }
  let tok = match bot_tok {
    Some(t) if t != "" => t
    _ =>
      match operator_token {
        Some(t) if t != "" => t
        _ => return false
      }
  }
  let client = @server.DooTaskClient::new(
    tok,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  try {
    let _ = client.send_text_message(dialog_id, text, text_type="md")
    true
  } catch {
    _ => false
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
    count~,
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
) -> Unit {
  let settings = self.store.get_alert_settings() catch { _ => return }
  let count = self.store.count_unresolved_incidents() catch { _ => 0 }
  let known = self.store.get_known_admin_ids() catch { _ => [] }
  let targets : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !targets.contains(id) {
      targets.push(id)
    }
  }
  for id in known {
    if id > 0 && !targets.contains(id) {
      targets.push(id)
    }
  }
  for u in settings.recipient_users {
    if u.userid > 0 && !targets.contains(u.userid) {
      targets.push(u.userid)
    }
  }
  for id in extra_user_ids {
    if id > 0 && !targets.contains(id) {
      targets.push(id)
    }
  }
  for uid in targets {
    self.sync_user_badge(uid, count)
  }
}

///|
pub async fn AppState::fetch_current_oncall_users(
  self : AppState,
  base_url : String,
  schedule_slug : String,
  operator_token : String?,
) -> Array[UserLite] {
  if self.oncall_hook is Some(hook) {
    return hook(base_url, schedule_slug)
  }
  let base = if base_url.trim().to_owned() == "" {
    DEFAULT_ONCALL_URL
  } else {
    base_url.trim().to_owned()
  }
  let url = if schedule_slug.trim().to_owned() != "" {
    let sep = if base.contains("?") { "&" } else { "?" }
    "\{base}\{sep}schedule=\{@plugin_kit.url_encode(schedule_slug.trim().to_owned())}"
  } else {
    base
  }
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("Accept")] = "application/json"
  if operator_token is Some(t) && t != "" {
    headers[@http.CaseInsensitiveString("Authorization")] = "Bearer \{t}"
  }
  let (res, body_data) = @http.get(url, headers~) catch { _ => return [] }
  if res.code < 200 || res.code >= 300 {
    return []
  }
  let text = body_data.text() catch { _ => return [] }
  let parsed = @json.parse(text) catch { _ => return [] }
  let out : Array[UserLite] = []
  let seen : Array[Int32] = []
  if parsed is Object(m) && m.get("items") is Some(Array(items)) {
    for item in items {
      if item is Object(im) {
        let pid = json_int(im, "primaryUserId", 0)
        if pid > 0 && !seen.contains(pid) {
          seen.push(pid)
          out.push({
            userid: pid,
            nickname: json_str(im, "primaryName", "值班人#\{pid}"),
            email: "",
            avatar: json_str(im, "primaryAvatar", ""),
          })
        }
        let bid = json_int(im, "backupUserId", 0)
        if bid > 0 && !seen.contains(bid) {
          seen.push(bid)
          out.push({
            userid: bid,
            nickname: json_str(im, "backupName", "备值班#\{bid}"),
            email: "",
            avatar: json_str(im, "backupAvatar", ""),
          })
        }
      }
    }
  }
  out
}

///|
async fn AppState::resolve_alert_targets(
  self : AppState,
  operator_token : String?,
) -> (Array[Int32], Array[Int32]) {
  let settings = self.store.get_alert_settings() catch {
    _ => return ([], [])
  }
  let user_ids : Array[Int32] = []
  let group_ids : Array[Int32] = []
  for u in settings.recipient_users {
    if u.userid > 0 && !user_ids.contains(u.userid) {
      user_ids.push(u.userid)
    }
  }
  for g in settings.recipient_groups {
    if g.dialog_id > 0 && !group_ids.contains(g.dialog_id) {
      group_ids.push(g.dialog_id)
    }
  }
  if settings.oncall_enabled {
    let oncall_users = self.fetch_current_oncall_users(
      settings.oncall_base_url,
      settings.oncall_schedule_slug,
      operator_token,
    )
    for u in oncall_users {
      if u.userid > 0 && !user_ids.contains(u.userid) {
        user_ids.push(u.userid)
      }
    }
  }
  if user_ids.is_empty() && group_ids.is_empty() {
    for id in self.config.admin_user_ids {
      if id > 0 && !user_ids.contains(id) {
        user_ids.push(id)
      }
    }
    let known = self.store.get_known_admin_ids() catch { _ => [] }
    for id in known {
      if id > 0 && !user_ids.contains(id) {
        user_ids.push(id)
      }
    }
  }
  (user_ids, group_ids)
}

///|
async fn AppState::dispatch_alert_markdown(
  self : AppState,
  md : String,
  operator_token : String?,
) -> Int32 {
  let (user_ids, group_ids) = self.resolve_alert_targets(operator_token)
  let mut delivered : Int32 = 0
  for uid in user_ids {
    if self.notify_user(uid, md, operator_token~) {
      delivered += 1
    }
  }
  for gid in group_ids {
    if self.notify_group(gid, md, operator_token~) {
      delivered += 1
    }
  }
  delivered
}

///|
pub async fn AppState::dispatch_flip_alerts(
  self : AppState,
  monitor : Monitor,
  incident : Incident,
  kind : String,
  operator_token~ : String? = None,
) -> Int32 {
  let settings = self.store.get_alert_settings() catch { _ => return 0 }
  if !settings.enabled {
    return 0
  }
  let time_str = @plugin_kit.now_iso()
  let q : Map[String, String] = Map([])
  q["tab"] = "incidents"
  q["incidentId"] = incident.id

  let md = if kind == "down" {
    let err_summary = if monitor.last_error != "" {
      monitor.last_error
    } else if incident.error_detail != "" {
      incident.error_detail
    } else {
      "探测连续失败"
    }
    let lines : Array[String] = [
      "**【服务宕机告警】\{monitor.name}**",
      "- **所属分组**：\{monitor.group_name}",
      "- **探针类型**：\{monitor.mtype.to_upper()}",
      "- **异常摘要**：\{err_summary}",
      "- **触发时间**：\{time_str}",
      "",
      build_open_uptime_card(self.config.app_id, q, "查看故障详情并处置"),
    ]
    lines.join("\n")
  } else {
    let mttr_min = match incident.mttr_seconds {
      Some(sec) => {
        let m = (sec.to_double() / 60.0).round().to_int()
        if m < 1 { 1 } else { m }
      }
      None => 1
    }
    let lat = monitor.last_latency_ms.unwrap_or(0)
    let lines : Array[String] = [
      "**【服务已恢复】\{monitor.name}**",
      "- **所属分组**：\{monitor.group_name}",
      "- **恢复耗时 (MTTR)**：约 \{mttr_min} 分钟",
      "- **当前延迟**：\{lat} ms",
      "- **恢复时间**：\{time_str}",
      "",
      build_open_uptime_card(self.config.app_id, q, "查看恢复记录与复盘"),
    ]
    lines.join("\n")
  }
  self.dispatch_alert_markdown(md, operator_token)
}

///|
pub async fn AppState::check_and_send_ssl_alert(
  self : AppState,
  monitor : Monitor,
  operator_token~ : String? = None,
) -> Bool {
  let settings = self.store.get_alert_settings() catch { _ => return false }
  if !settings.enabled || !settings.ssl_alert_enabled {
    return false
  }
  let tier = match
    match_ssl_alert_tier(monitor.ssl_days_remaining, tiers=settings.ssl_alert_days) {
    Some(t) => t
    None => return false
  }
  let exp_day = match monitor.ssl_expires_at {
    Some(s) if s.length() >= 10 => s[:10].to_owned()
    _ => "unknown"
  }
  let dedup_key = "ssl:\{monitor.id}:\{tier}:\{exp_day}"
  if (self.store.has_alert_sent(dedup_key) catch { _ => true }) {
    return false
  }
  self.store.mark_alert_sent(
    dedup_key,
    "ssl_expiry",
    monitor_id=Some(monitor.id),
  ) catch { _ => () }

  let days = monitor.ssl_days_remaining.unwrap_or(0)
  let headline = if days <= 0 {
    "【SSL 证书已过期】\{monitor.name}"
  } else {
    "【SSL 证书即将到期】\{monitor.name}（剩余 \{days} 天）"
  }
  let q : Map[String, String] = Map([])
  q["monitorId"] = monitor.id
  let lines : Array[String] = [
    "**\{headline}**",
    "- **监控分组**：\{monitor.group_name}",
    "- **到期时间**：\{exp_day}",
  ]
  if monitor.ssl_issuer is Some(iss) && iss != "" {
    lines.push("- **签发机构**：\{iss}")
  }
  lines.push("")
  lines.push(build_open_uptime_card(self.config.app_id, q, "查看服务监控详情"))
  let _ = self.dispatch_alert_markdown(lines.join("\n"), operator_token)
  true
}

///|
pub async fn AppState::probe_and_handle_monitor(
  self : AppState,
  monitor : Monitor,
  operator_token~ : String? = None,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Monitor, Bool, Bool, Incident?) raise @plugin_kit.ApiFail {
  let outcome = match self.probe_hook {
    Some(hook) => hook(monitor)
    None =>
      execute_probe_native(
        monitor,
        allow_private=self.config.allow_private_net,
        now_ms~,
      ) catch {
        _ =>
          {
            status: "down",
            latency_ms: 0,
            status_code: None,
            message: "探测任务被取消",
            ssl_days_remaining: None,
            ssl_expires_at: None,
            ssl_issuer: None,
          }
      }
  }
  let recorded = match
    self.store.record_probe_result(
      monitor.id,
      outcome,
      checked_at=@plugin_kit.format_iso_ms(now_ms),
    ) {
    Some(r) => r
    None => return (monitor, false, false, None)
  }

  let mut incident : Incident? = None
  if recorded.flipped_to_down {
    let (inc, created) = self.store.ensure_auto_incident_for_monitor(
      recorded.monitor.id,
      recorded.monitor.name,
      outcome.message,
    )
    incident = Some(inc)
    if created {
      let _ = self.dispatch_flip_alerts(
        recorded.monitor,
        inc,
        "down",
        operator_token~,
      ) catch { _ => 0 }
    }
    self.refresh_all_user_badges() catch { _ => () }
  } else if recorded.flipped_to_up {
    let resolved = self.store.resolve_auto_incidents_for_monitor(
      recorded.monitor.id,
    )
    if !resolved.is_empty() {
      incident = Some(resolved[0])
      let _ = self.dispatch_flip_alerts(
        recorded.monitor,
        resolved[0],
        "recovered",
        operator_token~,
      ) catch { _ => 0 }
    }
    self.refresh_all_user_badges() catch { _ => () }
  }

  if recorded.monitor.ssl_days_remaining is Some(_) {
    let _ = self.check_and_send_ssl_alert(
      recorded.monitor,
      operator_token~,
    ) catch { _ => false }
  }

  (recorded.monitor, recorded.flipped_to_down, recorded.flipped_to_up, incident)
}

///|
/// Background 60s probe scheduler tick.
pub async fn AppState::run_probe_tick(self : AppState) -> ProbeTickResult {
  let due = self.store.list_due_monitors_for_scheduler() catch {
    _ => return { probed: 0, flipped_down: 0, flipped_up: 0, ssl_alerts: 0 }
  }
  let mut probed : Int32 = 0
  let mut flipped_down : Int32 = 0
  let mut flipped_up : Int32 = 0
  let mut ssl_alerts : Int32 = 0

  for m in due {
    let res = try {
      Some(self.probe_and_handle_monitor(m, operator_token=None))
    } catch {
      _ => None
    }
    if res is Some((_, fd, fu, _)) {
      probed += 1
      if fd {
        flipped_down += 1
      }
      if fu {
        flipped_up += 1
      }
    }
    // Yield between probes so HTTP requests stay responsive
    @async.pause()
  }

  let (all_monitors, _, _) = self.store.list_monitors() catch {
    _ => ([], { total: 0, up: 0, down: 0, paused: 0, avg_uptime_30d: 100.0, expiring_ssl_count: 0, unresolved_incidents: 0 }, [])
  }
  for m in all_monitors {
    if !m.paused && m.ssl_days_remaining is Some(d) && d <= 30 {
      if self.check_and_send_ssl_alert(m, operator_token=None) {
        ssl_alerts += 1
      }
    }
  }
  { probed, flipped_down, flipped_up, ssl_alerts }
}

///|
pub async fn AppState::send_test_alert(
  self : AppState,
  userid : Int32,
  operator_token : String?,
) -> Bool {
  let q : Map[String, String] = Map([])
  q["tab"] = "monitors"
  let lines : Array[String] = [
    "**【服务巡检测试告警】机器人告警通道已连通**",
    "- **说明**：当监控项状态翻转（正常→异常 / 异常→恢复）或 HTTPS 证书进入 30 / 14 / 7 天到期阈值时，系统将自动推送告警卡片至指定成员/群组。",
    "- **角标同步**：插件菜单角标将实时反映当前未解决的故障事件数量。",
    "",
    build_open_uptime_card(self.config.app_id, q, "打开服务巡检总览"),
  ]
  self.notify_user(userid, lines.join("\n"), operator_token~)
}

///|
fn monitor_status_zh(status : String) -> String {
  match status {
    "up" => "正常"
    "degraded" => "波动"
    "down" => "异常"
    "paused" => "已暂停"
    "pending" => "待探测"
    _ => status
  }
}

///|
pub fn build_sla_report_csv(rows : Array[SlaSummaryRow]) -> String {
  let lines : Array[String] = [
    "监控名称,分组,协议类型,总探测次数,成功次数,可用率 (%),平均延迟 (ms),宕机总分钟,当前状态,SSL 剩余天数",
  ]
  for s in rows {
    let ssl_str = match s.ssl_days_remaining {
      Some(d) => d.to_string()
      None => "-"
    }
    let cells : Array[String] = [
      @plugin_kit.csv_escape(s.name),
      @plugin_kit.csv_escape(s.group_name),
      @plugin_kit.csv_escape(s.mtype.to_upper()),
      s.total_checks.to_string(),
      s.ok_checks.to_string(),
      s.uptime_pct.to_string(),
      s.avg_latency_ms.to_string(),
      s.downtime_minutes.to_string(),
      @plugin_kit.csv_escape(monitor_status_zh(s.status)),
      @plugin_kit.csv_escape(ssl_str),
    ]
    lines.push(cells.join(","))
  }
  "\u{FEFF}" + lines.join("\r\n")
}
