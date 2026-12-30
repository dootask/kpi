///|
/// DooTask Server integration: token verification (preserving `department`), departments listing,
/// bot initialization & sanitized alert delivery, menu badge sync, and scheduled expiry scan.

///|
const TOKEN_CACHE_TTL_MS : Int64 = 60_000L

///|
const REMIND_COOLDOWN_MS : Int64 = 86_400_000L

///|
pub struct CachedAuthEntry {
  user : AuthUser
  expires_at : Int64
}

///|
pub(all) struct ExpiryScanResult {
  scanned : Int32
  expiring_alerts : Int32
  expired_alerts : Int32
}

///|
pub fn build_open_credential_card(
  app_id : String,
  item_id : String?,
  label : String,
) -> String {
  let query : Map[String, String] = Map([])
  match item_id {
    Some(id) if id.trim().to_owned() != "" =>
      query["itemId"] = id.trim().to_owned()
    _ => query["tab"] = "credentials"
  }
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
  try {
    let client = @server.DooTaskClient::new(
      "",
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    if count > 0 {
      let _ = client.set_app_badge(userid, count=count, menu_key="home")
    } else {
      let _ = client.set_app_badge(userid, count=0, dot=false, menu_key="home")
    }
  } catch {
    _ => ()
  }
}

///|
pub async fn AppState::list_dootask_departments(
  self : AppState,
  operator_token : String?,
) -> Array[DepartmentLite] {
  if self.departments_hook is Some(hook) {
    return hook(operator_token)
  }
  let tok = match operator_token {
    Some(t) if t != "" => t
    _ =>
      if self.config.dev_bypass_auth {
        return [
          {
            id: 1,
            name: "技术研发部",
            parent_id: 0,
            level: 0,
            member_count: 12,
            total_count: 18,
          },
          {
            id: 2,
            name: "运维与安全组",
            parent_id: 1,
            level: 1,
            member_count: 6,
            total_count: 6,
          },
          {
            id: 3,
            name: "品牌与新媒体部",
            parent_id: 0,
            level: 0,
            member_count: 8,
            total_count: 8,
          },
          {
            id: 4,
            name: "财务与行政部",
            parent_id: 0,
            level: 0,
            member_count: 5,
            total_count: 5,
          },
        ]
      } else {
        return []
      }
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
    if d.id > 0 && d.name != "" {
      out.push({
        id: d.id,
        name: d.name,
        parent_id: d.parent_id,
        level: d.level,
        member_count: d.member_count,
        total_count: d.total_count,
      })
    }
  }
  out
}

///|
fn AppState::get_vault_alert_recipients(
  self : AppState,
  vault_id : String,
) -> Array[Int32] {
  let out : Array[Int32] = []
  let add_id = fn(id : Int32) {
    if id > 0 && !out.contains(id) && out.length() < 20 {
      out.push(id)
    }
  }
  let managers = self.store.get_vault_manager_user_ids(vault_id) catch { _ => [] }
  for id in managers {
    add_id(id)
  }
  for id in self.config.admin_user_ids {
    add_id(id)
  }
  let known = self.store.get_known_admin_ids() catch { _ => [] }
  for id in known {
    add_id(id)
  }
  out
}

///|
pub async fn AppState::refresh_manager_badges(
  self : AppState,
  extra_user_ids~ : Array[Int32] = [],
) -> Unit {
  let admin_ids : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !admin_ids.contains(id) {
      admin_ids.push(id)
    }
  }
  let known = self.store.get_known_admin_ids() catch { _ => [] }
  for id in known {
    if id > 0 && !admin_ids.contains(id) {
      admin_ids.push(id)
    }
  }

  let all_ids : Array[Int32] = []
  let add_uid = fn(id : Int32) {
    if id > 0 && !all_ids.contains(id) {
      all_ids.push(id)
    }
  }
  for id in admin_ids {
    add_uid(id)
  }
  let managers = self.store.get_all_manager_user_ids() catch { _ => [] }
  for id in managers {
    add_uid(id)
  }
  for id in extra_user_ids {
    add_uid(id)
  }

  for uid in all_ids {
    let count = self.store.count_expired_items_for_user_id(
      uid,
      admin_ids.contains(uid),
    ) catch {
      _ => continue
    }
    self.sync_user_badge(uid, count)
  }
}

///|
/// Scan expiring/expired credentials and push sanitized bot alert cards (NEVER contains plaintext secrets).
pub async fn AppState::run_expiry_scan(
  self : AppState,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> ExpiryScanResult {
  let rows = self.store.list_expiring_scan_rows() catch {
    _ => return { scanned: 0, expiring_alerts: 0, expired_alerts: 0 }
  }
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let mut expiring_alerts = 0
  let mut expired_alerts = 0

  for row in rows {
    let exp = evaluate_expiry(row.expires_at, remind_days=row.remind_days, now_ms~)
    let recipients = self.get_vault_alert_recipients(row.vault_id)
    if recipients.is_empty() {
      continue
    }
    let exp_date = row.expires_at.unwrap_or("")

    if exp.status == "expired" {
      let last_ms = match row.last_expired_reminded_at {
        Some(ts) => parse_date_to_ms(ts).unwrap_or(0L)
        None => 0L
      }
      if last_ms > 0L && now_ms - last_ms < REMIND_COOLDOWN_MS {
        continue
      }
      self.store.mark_reminded(row.id, true, now_iso) catch { _ => continue }
      expired_alerts += 1

      let d_raw = exp.days_left.unwrap_or(0)
      let overdue_days = if d_raw < 0 { -d_raw } else { d_raw }
      let card = build_open_credential_card(
        self.config.app_id,
        Some(row.id),
        "查看凭据并安排轮换",
      )
      let md = "**【密钥已过期】\{row.title}**\n" +
        "- **所属保险库**：\{row.vault_name}\n" +
        "- **到期日期**：\{exp_date}（已过期 \{overdue_days} 天）\n" +
        "- **安全建议**：请尽快登录对应平台完成轮换并更新保险箱记录\n\n" +
        card

      for uid in recipients {
        let _ = self.notify_user(uid, md)
      }
    } else if exp.status == "expiring" {
      let last_ms = match row.last_reminded_at {
        Some(ts) => parse_date_to_ms(ts).unwrap_or(0L)
        None => 0L
      }
      if last_ms > 0L && now_ms - last_ms < REMIND_COOLDOWN_MS {
        continue
      }
      self.store.mark_reminded(row.id, false, now_iso) catch { _ => continue }
      expiring_alerts += 1

      let days_left = exp.days_left.unwrap_or(0)
      let card = build_open_credential_card(
        self.config.app_id,
        Some(row.id),
        "查看凭据并创建轮换任务",
      )
      let md = "**【密钥即将到期】\{row.title}**\n" +
        "- **所属保险库**：\{row.vault_name}\n" +
        "- **到期日期**：\{exp_date}（剩余 \{days_left} 天）\n" +
        "- **安全建议**：建议提前完成证书/密钥轮换，避免业务中断\n\n" +
        card

      for uid in recipients {
        let _ = self.notify_user(uid, md)
      }
    }
  }

  if expiring_alerts > 0 || expired_alerts > 0 {
    self.refresh_manager_badges()
  }

  { scanned: rows.length(), expiring_alerts, expired_alerts }
}

///|
pub async fn AppState::send_test_expiry_reminder(
  self : AppState,
  userid : Int32,
  operator_token : String?,
) -> Bool {
  let card = build_open_credential_card(
    self.config.app_id,
    None,
    "打开密钥保险箱",
  )
  let md = "**【测试提醒】密钥保险箱轮换预警通道正常**\n" +
    "- **加密状态**：AES-256-GCM 服务端加密运行中\n" +
    "- **提醒策略**：系统定时扫描即将到期与已过期凭据，推送卡片绝不含任何明文密钥\n\n" +
    card
  self.notify_user(userid, md, operator_token~)
}
