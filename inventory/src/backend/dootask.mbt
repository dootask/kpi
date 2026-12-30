///|
/// DooTask host integration: low-stock group alert cards via operator/service token,
/// `.open-micro-app` deep links, and live low-stock menu badge synchronization.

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
pub fn build_open_inventory_link(
  label : String,
  tab~ : String = "dashboard",
  sku_id~ : String = "",
  app_id~ : String = "inventory",
) -> String {
  let q : Map[String, String] = Map([])
  if tab != "" {
    q["tab"] = tab
  }
  if sku_id != "" {
    q["skuId"] = sku_id
  }
  @plugin_kit.build_open_micro_app_link(app_id, label, query=q, app_key="home")
}

///|
/// Send a Markdown alert card into a DooTask group dialog (`dialog_id`).
/// Tries operator token first, then falls back to `ServiceTokenManager` (`service_permissions`).
pub async fn AppState::notify_group(
  self : AppState,
  dialog_id : Int32,
  text : String,
  operator_token~ : String? = None,
) -> Bool {
  if dialog_id <= 0 || text == "" {
    return false
  }
  if self.notify_hook is Some(hook) {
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
/// Send a Markdown notification directly to a DooTask user (`userid`).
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
    return hook(-userid, text)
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
/// Sync menu badge (`badge_clear_on_open: true`) with current low-stock SKU count
/// for all configured and discovered warehouse admins.
pub async fn AppState::refresh_low_stock_badges(
  self : AppState,
  extra_user_ids~ : Array[Int32] = [],
) -> Int32 {
  let low_count = self.store.count_low_stock_skus() catch { _ => 0 }
  let targets : Array[Int32] = []
  for id in self.config.admin_user_ids {
    if id > 0 && !targets.contains(id) {
      targets.push(id)
    }
  }
  let known = self.store.get_known_admin_ids() catch { _ => [] }
  for id in known {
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
    self.sync_user_badge(uid, low_count)
  }
  low_count
}

///|
/// Build Markdown summary of all low-stock SKUs and dispatch to target DooTask procurement group.
pub async fn AppState::trigger_low_stock_alert(
  self : AppState,
  user : AuthUser,
  override_dialog_id~ : Int32 = 0,
) -> AlertLog raise @plugin_kit.ApiFail {
  let low_skus = self.store.list_skus(stock_status="low")
  if low_skus.is_empty() {
    raise @plugin_kit.BadRequest(
      "NO_LOW_STOCK",
      "当前所有商品库存均高于安全下限，无需发送缺货预警",
    )
  }
  let settings = self.store.get_app_settings(
    self.config.default_alert_dialog_id,
  )
  let dialog_id = if override_dialog_id > 0 {
    override_dialog_id
  } else {
    settings.alert_dialog_id
  }

  let lines : Array[String] = [
    "**【低库存补货预警】当前共 \{low_skus.length()} 个 SKU 低于安全库存下限**",
    "",
  ]
  for s in low_skus {
    let gap = round2(s.min_stock - s.total_stock)
    lines.push(
      "- **\{s.sku_code} \{s.name}**：当前库存 \{s.total_stock} \{s.unit} / 安全下限 \{s.min_stock} \{s.unit}（建议补货至少 \{gap} \{s.unit}）",
    )
  }
  lines.push("")
  lines.push(
    build_open_inventory_link(
      "打开进销存处理补货",
      tab="skus",
      app_id=self.config.app_id,
    ),
  )
  let md = lines.join("\n")

  let sent_ok = if dialog_id > 0 {
    self.notify_group(
      dialog_id,
      md,
      operator_token=if user.token != "" { Some(user.token) } else { None },
    ) catch {
      _ => false
    }
  } else {
    self.notify_user(
      user.userid,
      md,
      operator_token=if user.token != "" { Some(user.token) } else { None },
    ) catch {
      _ => false
    }
  }

  let summary = low_skus
    .map(s => "\{s.sku_code}(\{s.total_stock}/\{s.min_stock})")
    .join(", ")
  let log_id = "al_" + @plugin_kit.random_hex(6)
  let log : AlertLog = {
    id: log_id,
    dialog_id,
    sku_count: low_skus.length(),
    summary,
    triggered_by: user.userid,
    triggered_by_name: user.nickname,
    sent_ok,
    created_at: @plugin_kit.now_ms(),
  }
  self.store.insert_alert_log(log)
  let _ = self.refresh_low_stock_badges(extra_user_ids=[user.userid]) catch {
    _ => 0
  }
  log
}
