///|
/// DooTask bot integration, `.open-micro-app` alert cards, project listing proxy,
/// user resolution, badge synchronization, and periodic alert scanner.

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
pub fn build_open_contract_card(
  contract_id : String?,
  label : String,
  app_id~ : String = "contracts",
) -> String {
  let q : Map[String, String] = Map([])
  match contract_id {
    Some(cid) if cid.trim().to_owned() != "" =>
      q["contractId"] = cid.trim().to_owned()
    _ => q["tab"] = "contracts"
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
  // 1. Prefer dedicated plugin bot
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
      let _ = client.send_bot_message(userid, text, bot_name=DEFAULT_BOT_NAME)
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

  let all_users : Array[Int32] = []
  for id in admin_ids {
    if !all_users.contains(id) {
      all_users.push(id)
    }
  }
  let owner_cc = self.store.get_known_owner_and_cc_ids() catch { _ => [] }
  for id in owner_cc {
    if id > 0 && !all_users.contains(id) {
      all_users.push(id)
    }
  }
  for id in extra_user_ids {
    if id > 0 && !all_users.contains(id) {
      all_users.push(id)
    }
  }

  for uid in all_users {
    let cnt = self.store.count_user_alert_badge(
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
pub async fn AppState::resolve_users(
  self : AppState,
  user_ids : Array[Int32],
  operator_token : String?,
) -> Map[Int32, UserLite] {
  let result : Map[Int32, UserLite] = Map([])
  let missing : Array[Int32] = []
  for uid in user_ids {
    if uid <= 0 {
      continue
    }
    match self.user_cache.get(uid) {
      Some(u) => result[uid] = u
      None => if !missing.contains(uid) { missing.push(uid) }
    }
  }
  let bot_tok = (self.store.get_bot_config() catch {
    _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }).token
  let eff_tok = match operator_token {
    Some(t) if t != "" => t
    _ => bot_tok
  }
  if !missing.is_empty() && eff_tok != "" {
    let client = @server.DooTaskClient::new(
      eff_tok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let fetched = client.get_users_basic(missing) catch { _ => [] }
    for u in fetched {
      let nick = u.nickname.trim().to_owned()
      let lite : UserLite = {
        userid: u.userid,
        nickname: if nick == "" { "用户#\{u.userid}" } else { nick },
        email: u.email,
        avatar: normalize_avatar(
          u.userimg,
          dootask_server=self.config.dootask_server,
        ),
      }
      self.user_cache[u.userid] = lite
      result[u.userid] = lite
    }
  }
  for uid in missing {
    if !result.contains(uid) {
      result[uid] = {
        userid: uid,
        nickname: "用户#\{uid}",
        email: "",
        avatar: "",
      }
    }
  }
  result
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

///|
fn contract_recipients(c : Contract) -> Array[Int32] {
  let ids : Array[Int32] = []
  if c.owner_id > 0 {
    ids.push(c.owner_id)
  }
  for uid in c.cc_user_ids {
    if uid > 0 && !ids.contains(uid) {
      ids.push(uid)
    }
  }
  ids
}

///|
/// Periodic scan of all active contracts:
/// 1. Expiry alerts (30 / 15 / 7d tiers & expired) deduplicated via `alert_logs`
/// 2. Overdue payment plan alerts (1 / 7 / 30d tiers) deduplicated via `alert_logs`
/// 3. Menu badge synchronization for all relevant users
pub async fn AppState::run_alert_scan(
  self : AppState,
  today~ : String = "",
  operator_token~ : String? = None,
) -> AlertScanResult {
  let settings = self.store.get_alert_settings() catch {
    _ => return { scanned_contracts: 0, expiry_alerts: 0, overdue_alerts: 0 }
  }
  if !settings.enabled {
    return { scanned_contracts: 0, expiry_alerts: 0, overdue_alerts: 0 }
  }
  let t = if today == "" { today_iso_date() } else { today }
  let all_contracts = self.store.list_all_contracts_raw(today=t) catch {
    _ => return { scanned_contracts: 0, expiry_alerts: 0, overdue_alerts: 0 }
  }
  let now_iso = @plugin_kit.now_iso()
  let mut scanned : Int32 = 0
  let mut expiry_alerts : Int32 = 0
  let mut overdue_alerts : Int32 = 0

  for c in all_contracts {
    if c.status != "active" {
      continue
    }
    scanned += 1
    let recipients = contract_recipients(c)
    if recipients.is_empty() {
      continue
    }

    // 1. Contract expiry alert
    if settings.expiry_alerts_enabled && c.end_date is Some(ed) && ed != "" {
      let remind = if c.remind_days_before > 0 {
        c.remind_days_before
      } else {
        settings.default_remind_days
      }
      if match_expiry_alert_tier(
          c.metrics.days_until_expiry,
          remind,
          tiers=settings.tiers,
        ) is Some(tier) {
        let dedup_key = "expiry:\{c.id}:\{tier}"
        let already = self.store.has_alert_sent(dedup_key) catch { _ => true }
        if !already {
          self.store.mark_alert_sent(
            dedup_key,
            "expiry",
            c.id,
            sent_at=now_iso,
          ) catch {
            _ => ()
          }
          expiry_alerts += 1
          let days = c.metrics.days_until_expiry.unwrap_or(0)
          let title_prefix = if days < 0 {
            "【合同已过期】\{c.contract_no} \{c.title}"
          } else {
            "【合同即将到期】\{c.contract_no} \{c.title}"
          }
          let time_desc = if days < 0 {
            "已过期 \{-days} 天（到期日 \{ed}）"
          } else if days == 0 {
            "今日到期（\{ed}）"
          } else {
            "剩余 \{days} 天到期（到期日 \{ed}）"
          }
          let auto_desc = if c.auto_renew {
            "已开启自动续约，请确认是否继续履约"
          } else {
            "未开启，请提前沟通续签"
          }
          let cp = if c.counterparty_name == "" { "-" } else { c.counterparty_name }
          let md = [
            "**\{title_prefix}**",
            "- **相对方**：\{cp}",
            "- **到期提醒**：\{time_desc}",
            "- **自动续约**：\{auto_desc}",
            "- **负责人**：\{c.owner_name}",
            "",
            build_open_contract_card(
              Some(c.id),
              "查看合同详情与续签",
              app_id=self.config.app_id,
            ),
          ].join("\n")
          for uid in recipients {
            let _ = self.notify_user(uid, md, operator_token~)
          }
        }
      }
    }

    // 2. Overdue payment plan alert
    if settings.overdue_alerts_enabled && c.plans is Some(plans) {
      for p in plans {
        if p.effective_status != "overdue" {
          continue
        }
        if match_overdue_plan_tier(p.days_overdue) is Some(tier) {
          let dedup_key = "plan_overdue:\{p.id}:\{tier}"
          let already = self.store.has_alert_sent(dedup_key) catch { _ => true }
          if already {
            continue
          }
          self.store.mark_alert_sent(
            dedup_key,
            "plan_overdue",
            c.id,
            plan_id=Some(p.id),
            sent_at=now_iso,
          ) catch {
            _ => ()
          }
          overdue_alerts += 1
          let kind_text = if c.direction == "payable" {
            "逾期未付款"
          } else {
            "逾期未回款"
          }
          let cp = if c.counterparty_name == "" { "-" } else { c.counterparty_name }
          let money = format_money(p.planned_amount, currency=c.currency)
          let md = [
            "**【\{kind_text}提醒】\{c.contract_no} · \{p.stage_name}**",
            "- **合同名称**：\{c.title}",
            "- **相对方**：\{cp}",
            "- **计划金额**：\{money}",
            "- **计划日期**：\{p.planned_date}（已逾期 \{p.days_overdue} 天）",
            "- **负责人**：\{c.owner_name}",
            "",
            build_open_contract_card(
              Some(c.id),
              "查看合同并登记实收付",
              app_id=self.config.app_id,
            ),
          ].join("\n")
          for uid in recipients {
            let _ = self.notify_user(uid, md, operator_token~)
          }
        }
      }
    }
  }

  self.refresh_all_user_badges(today=t)

  { scanned_contracts: scanned, expiry_alerts, overdue_alerts }
}

///|
pub async fn AppState::send_test_alert(
  self : AppState,
  userid : Int32,
  operator_token : String?,
) -> Bool {
  let md = [
    "**【合同台账测试预警】机器人通知通道已连通**",
    "- **说明**：当合同进入 30 / 15 / 7 天到期梯度，或分期收付款节点逾期时，系统将通过此机器人自动推送预警卡片。",
    "- **角标同步**：菜单角标将实时反映您负责的逾期节点与即将到期合同数量。",
    "",
    build_open_contract_card(None, "打开合同台账", app_id=self.config.app_id),
  ].join("\n")
  self.notify_user(userid, md, operator_token~)
}
