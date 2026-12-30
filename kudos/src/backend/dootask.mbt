///|
/// DooTask integration layer: bot notifications, culture wall group broadcast,
/// menu badge sync, user profile resolution, and avatar normalization.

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
pub fn build_open_kudos_link(
  label : String,
  app_id~ : String = "kudos",
  tab~ : String = "",
) -> String {
  let q : Map[String, String] = Map([])
  if tab != "" {
    q["tab"] = tab
  }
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
  // 1. Operator token send_bot_message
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
  // 2. Service token fallback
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
/// Push a recognition card into the configured DooTask culture group dialog.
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
    return hook(-dialog_id, text)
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
  let participants = self.store.get_all_participant_user_ids() catch { _ => [] }
  for id in participants {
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
    let summary = self.store.get_user_wallet_summary(uid, admin_ids.contains(uid)) catch {
      _ => continue
    }
    self.sync_user_badge(uid, summary.badge_count)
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
  let eff_tok = match operator_token {
    Some(t) if t != "" => t
    _ => ""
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
pub async fn AppState::notify_kudos_sent(
  self : AppState,
  post : KudosPost,
  operator_token : String,
) -> Unit {
  let open_wall = build_open_kudos_link(
    "查看文化墙",
    app_id=self.config.app_id,
    tab="wall",
  )
  let rec_ids : Array[Int32] = []
  let names_buf = StringBuilder()
  for i, r in post.recipients {
    rec_ids.push(r.recipient_id)
    if i > 0 {
      names_buf.write_string("、")
    }
    names_buf.write_string(r.recipient_name)
    let personal_msg = "**[组织文化赞赏]** \{post.sender_name} 向你发送了「\{post.badge_name}」赞赏，获赠 **+\{r.points} 积分**\n\n> \{post.message}\n\n\{open_wall}"
    let _ = self.notify_user(
      r.recipient_id,
      personal_msg,
      operator_token=Some(operator_token),
    )
  }

  let settings = self.store.get_settings() catch { _ => return }
  if post.sync_to_wall && settings.wall_sync_enabled && settings.wall_dialog_id > 0 {
    let group_msg = "**[团队文化赞赏墙 · \{post.badge_name}]**\n**\{post.sender_name}** 赞赏了 **\{names_buf.to_string()}**（每人 +\{post.points_each} 积分）\n\n> \{post.message}\n\n\{open_wall}"
    let _ = self.notify_group(
      settings.wall_dialog_id,
      group_msg,
      operator_token=Some(operator_token),
    )
  }

  self.refresh_all_user_badges(extra_user_ids=rec_ids)
}

///|
pub async fn AppState::notify_redemption_created(
  self : AppState,
  rec : RedemptionRecord,
  operator_token : String,
) -> Unit {
  let open_ledger = build_open_kudos_link(
    "前往核销台",
    app_id=self.config.app_id,
    tab="ledger",
  )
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
  let msg = "**[福利兑换待核销]** \{rec.user_name} 兑换了「\{rec.reward_title}」× \{rec.quantity}（消耗 \{rec.points_spent} 积分）\n\n\{open_ledger}"
  for aid in admin_ids {
    let _ = self.notify_user(aid, msg, operator_token=Some(operator_token))
  }
  self.refresh_all_user_badges(extra_user_ids=[rec.user_id])
}

///|
pub async fn AppState::notify_redemption_fulfilled(
  self : AppState,
  rec : RedemptionRecord,
  operator_token : String,
) -> Unit {
  let open_ledger = build_open_kudos_link(
    "查看兑换详情",
    app_id=self.config.app_id,
    tab="ledger",
  )
  let code_line = if rec.voucher_code != "" {
    "\n核销/发券码：`\{rec.voucher_code}`"
  } else {
    ""
  }
  let note_line = if rec.admin_note != "" {
    "\n行政备注：\{rec.admin_note}"
  } else {
    ""
  }
  let msg = "**[福利已核销发放]** 你兑换的「\{rec.reward_title}」× \{rec.quantity} 已由 \{rec.handled_by_name} 完成发放\{code_line}\{note_line}\n\n\{open_ledger}"
  let _ = self.notify_user(
    rec.user_id,
    msg,
    operator_token=Some(operator_token),
  )
  self.refresh_all_user_badges(extra_user_ids=[rec.user_id])
}

///|
pub async fn AppState::notify_redemption_cancelled(
  self : AppState,
  rec : RedemptionRecord,
  operator_token : String,
) -> Unit {
  let open_ledger = build_open_kudos_link(
    "查看积分明细",
    app_id=self.config.app_id,
    tab="ledger",
  )
  let reason_line = if rec.admin_note != "" {
    "\n说明：\{rec.admin_note}"
  } else {
    ""
  }
  let msg = "**[福利兑换已取消并退分]** 你兑换的「\{rec.reward_title}」已取消，已自动退还 **+\{rec.points_spent} 积分** 至你的已获积分余额\{reason_line}\n\n\{open_ledger}"
  let _ = self.notify_user(
    rec.user_id,
    msg,
    operator_token=Some(operator_token),
  )
  self.refresh_all_user_badges(extra_user_ids=[rec.user_id])
}
