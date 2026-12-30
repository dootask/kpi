///|
/// Host platform integration: bot & service-token notifications (DM + group),
/// `.open-micro-app` deep links, organization departments proxy, menu badge sync,
/// and periodic 30/7/1-day renewal alert scanner with idempotent deduplication.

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
pub fn build_open_subscription_card(
  sub_id : String?,
  label : String,
  app_id~ : String = "subscriptions",
) -> String {
  let q : Map[String, String] = Map([])
  match sub_id {
    Some(sid) if sid.trim().to_owned() != "" =>
      q["subscriptionId"] = sid.trim().to_owned()
    _ => q["tab"] = "ledger"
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
  if self.notify_user_hook is Some(hook) {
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
  if self.notify_group_hook is Some(hook) {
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
  let targets : Array[Int32] = []
  for id in admin_ids {
    if !targets.contains(id) {
      targets.push(id)
    }
  }
  let owners = self.store.get_known_owner_ids() catch { _ => [] }
  for id in owners {
    if id > 0 && !targets.contains(id) {
      targets.push(id)
    }
  }
  for id in extra_user_ids {
    if id > 0 && !targets.contains(id) {
      targets.push(id)
    }
  }
  for uid in targets {
    let cnt = self.store.count_user_expiring_badge(
      uid,
      admin_ids.contains(uid),
      today~,
    ) catch {
      _ => continue
    }
    self.sync_user_badge(uid, cnt)
  }
}

///|
pub async fn AppState::list_departments(
  self : AppState,
  token : String?,
) -> Array[DepartmentLite] {
  if self.departments_hook is Some(hook) {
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
  let raw = @plugin_kit.get_departments(client) catch { _ => return [] }
  let out : Array[DepartmentLite] = []
  for d in raw {
    if d.id > 0 && d.name.trim().to_owned() != "" {
      out.push({
        id: d.id,
        name: d.name.trim().to_owned(),
        parent_id: d.parent_id,
      })
    }
  }
  out
}

///|
/// Scan all active subscriptions against configured tiers (default 30 / 7 / 1d + overdue).
/// Deduplicates per `(subscription_id, next_billing_date, tier)` in `alert_logs`.
pub async fn AppState::run_alert_scan(
  self : AppState,
  today~ : String = "",
  operator_token~ : String? = None,
) -> AlertScanResult {
  let settings = self.store.get_alert_settings() catch {
    _ =>
      return {
        scanned_count: 0,
        alerts_triggered: 0,
        delivered_count: 0,
        skipped_duplicate_count: 0,
      }
  }
  if !settings.enabled {
    return {
      scanned_count: 0,
      alerts_triggered: 0,
      delivered_count: 0,
      skipped_duplicate_count: 0,
    }
  }
  let t = if today == "" { today_iso_date() } else { today }
  let subs = self.store.list_all_subscriptions(today=t) catch {
    _ =>
      return {
        scanned_count: 0,
        alerts_triggered: 0,
        delivered_count: 0,
        skipped_duplicate_count: 0,
      }
  }
  let now_iso = @plugin_kit.now_iso()
  let mut scanned : Int32 = 0
  let mut triggered : Int32 = 0
  let mut delivered : Int32 = 0
  let mut skipped_dup : Int32 = 0

  for s in subs {
    if s.status != "active" {
      continue
    }
    scanned += 1
    let tier = match match_alert_tier(s.days_until_due, settings.tiers) {
      Some(tr) => tr
      None => continue
    }
    let dedup_key = "sub:\{s.id}:\{s.next_billing_date}:\{tier}"
    let already = self.store.has_alert_sent(dedup_key) catch { _ => true }
    if already {
      skipped_dup += 1
      continue
    }

    let time_desc = if s.days_until_due < 0 {
      "已逾期 \{-s.days_until_due} 天（原到期日 \{s.next_billing_date}）"
    } else if s.days_until_due == 0 {
      "今日到期（\{s.next_billing_date}）"
    } else {
      "距离到期仅剩 \{s.days_until_due} 天（到期日 \{s.next_billing_date}）"
    }
    let renew_hint = if s.auto_renew {
      "已开启自动续费，如不再使用请及时停用以防僵尸扣费"
    } else {
      "手动续费项目，请提前安排付款防止业务中断"
    }
    let money_str = if s.currency == "CNY" {
      format_money(s.amount, currency="CNY")
    } else {
      "\{format_money(s.amount, currency=s.currency)}（约 \{format_money(s.amount_cny, currency="CNY")}）"
    }
    let dept_desc = if s.department == "" { "未分配部门" } else { s.department }
    let owner_desc = if s.owner_name == "" { "未指定" } else { s.owner_name }
    let title = if s.days_until_due < 0 {
      "【订阅已逾期】\{s.name}"
    } else if s.auto_renew {
      "【自动续费扣款预警】\{s.name}"
    } else {
      "【订阅即将到期】\{s.name}"
    }
    let md = [
      "**\{title}**",
      "- **单号 / 分类**：\{s.sub_no} · \{category_label_zh(s.category)}",
      "- **归属部门 / 负责人**：\{dept_desc} · \{owner_desc}",
      "- **本期金额**：\{money_str}",
      "- **到期提醒**：\{time_desc}",
      "- **续费方式**：\{renew_hint}",
      "",
      build_open_subscription_card(
        Some(s.id),
        "查看订阅详情并登记续费",
        app_id=self.config.app_id,
      ),
    ].join("\n")

    let mut sent_any = false
    let channels : Array[String] = []
    let targets : Array[String] = []

    if settings.notify_owner_dm && s.owner_id > 0 {
      channels.push("dm")
      targets.push("负责人：\{owner_desc}")
      if self.notify_user(s.owner_id, md, operator_token~) {
        sent_any = true
      }
    }
    let group_id = if s.notify_dialog_id > 0 {
      s.notify_dialog_id
    } else {
      settings.default_dialog_id
    }
    if settings.notify_group && group_id > 0 {
      channels.push("group")
      let gname = if s.notify_dialog_id > 0 && s.notify_dialog_name != "" {
        s.notify_dialog_name
      } else if settings.default_dialog_name != "" {
        settings.default_dialog_name
      } else {
        "通知群 #\{group_id}"
      }
      targets.push(gname)
      if self.notify_group(group_id, md, operator_token~) {
        sent_any = true
      }
    }

    let channel_str = if channels.is_empty() {
      "log_only"
    } else {
      channels.join("+")
    }
    let target_str = if targets.is_empty() {
      "未绑定负责人或通知群"
    } else {
      targets.join(" / ")
    }
    let log_id = "alog-\{@plugin_kit.random_hex(6)}"
    self.store.insert_alert_log({
      id: log_id,
      dedup_key,
      subscription_id: s.id,
      subscription_name: s.name,
      due_date: s.next_billing_date,
      tier,
      channel: channel_str,
      target_desc: target_str,
      delivered: sent_any,
      message_summary: "\{time_desc} · \{money_str}",
      sent_at: now_iso,
    }) catch {
      _ => ()
    }
    triggered += 1
    if sent_any {
      delivered += 1
    }
  }

  self.refresh_all_user_badges(today=t)

  {
    scanned_count: scanned,
    alerts_triggered: triggered,
    delivered_count: delivered,
    skipped_duplicate_count: skipped_dup,
  }
}

///|
pub async fn AppState::send_test_alert(
  self : AppState,
  user : AuthUser,
) -> (Bool, String) {
  let settings = self.store.get_alert_settings() catch {
    _ =>
      return (false, "读取提醒配置失败")
  }
  let tier_str = format_tiers_csv(settings.tiers)
  let md = [
    "**【订阅账单测试提醒】续费预警通道已连通**",
    "- **当前提前阶梯**：到期前 \{tier_str} 天自动触发（同周期每阶梯幂等去重一次）",
    "- **防僵尸扣费**：已开启自动续费的订阅将在扣款前提前预警，便于及时停用归档",
    "",
    build_open_subscription_card(
      None,
      "打开订阅账单工作台",
      app_id=self.config.app_id,
    ),
  ].join("\n")

  let otok = if user.token != "" { Some(user.token) } else { None }
  let mut dm_ok = false
  let mut group_ok = false
  if settings.notify_owner_dm && user.userid > 0 {
    dm_ok = self.notify_user(user.userid, md, operator_token=otok)
  }
  if settings.notify_group && settings.default_dialog_id > 0 {
    group_ok = self.notify_group(
      settings.default_dialog_id,
      md,
      operator_token=otok,
    )
  }
  let delivered = dm_ok || group_ok
  let ch = if dm_ok && group_ok {
    "dm+group"
  } else if group_ok {
    "group"
  } else if dm_ok {
    "dm"
  } else {
    "test"
  }
  let target = if group_ok && dm_ok {
    "\{user.nickname} / \{settings.default_dialog_name}"
  } else if group_ok {
    settings.default_dialog_name
  } else {
    user.nickname
  }
  let rand_id = @plugin_kit.random_hex(6)
  self.store.insert_alert_log({
    id: "alog-\{rand_id}",
    dedup_key: "test:\{rand_id}",
    subscription_id: "",
    subscription_name: "测试通知",
    due_date: today_iso_date(),
    tier: "test",
    channel: ch,
    target_desc: target,
    delivered,
    message_summary: if delivered {
      "测试续费提醒已成功发送"
    } else {
      "已记录测试任务（当前未在宿主内或未配置通知群）"
    },
    sent_at: @plugin_kit.now_iso(),
  }) catch {
    _ => ()
  }
  let msg = if delivered {
    "测试通知已发送，请查收工作台消息"
  } else {
    "测试日志已记录（独立预览或未授权消息通道时不会真实投递）"
  }
  (delivered, msg)
}
