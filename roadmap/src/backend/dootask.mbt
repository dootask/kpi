///|
/// Host platform integration: status-change & group push notifications (with graceful fallback
/// and persistent notification logs), avatar normalization, menu badge sync, project & dialog proxies.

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
pub fn build_open_item_link(
  item_id : String,
  label : String,
  app_id~ : String = "roadmap",
) -> String {
  let q : Map[String, String] = Map([])
  if item_id.trim().to_owned() != "" {
    q["itemId"] = item_id.trim().to_owned()
  }
  @plugin_kit.build_open_micro_app_link(app_id, label, query=q, app_key="home")
}

///|
/// Deliver a direct/bot message to an internal workspace user with graceful fallback.
async fn AppState::send_user_notification(
  self : AppState,
  target_userid : Int32,
  text : String,
  operator_token~ : String? = None,
) -> Bool {
  if target_userid <= 0 {
    return false
  }
  if self.notify_hook is Some(hook) {
    return hook(target_userid, text)
  }

  if operator_token is Some(otok) && otok != "" {
    let client = @server.DooTaskClient::new(
      otok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let bot_ok = try {
      let _ = client.send_bot_message(
        target_userid,
        text,
        bot_name=DEFAULT_BOT_NAME,
      )
      true
    } catch {
      _ => false
    }
    if bot_ok {
      return true
    }
    let dm_ok = try {
      let dialog_res = client.get(
        "/api/dialog/open/user",
        query=Map([("userid", target_userid.to_string())]),
      )
      let dialog_id = match dialog_res {
        Object(m) =>
          match m.get("dialog_user") {
            Some(Object(du)) => json_int(du, "dialog_id", 0)
            _ => json_int(m, "id", json_int(m, "dialog_id", 0))
          }
        _ => 0
      }
      if dialog_id > 0 {
        let _ = client.send_text_message(dialog_id, text, text_type="md")
        true
      } else {
        false
      }
    } catch {
      _ => false
    }
    if dm_ok {
      return true
    }
  }

  if self.config.app_secret != "" {
    let svc_ok = try {
      let svc_client = self.service_tokens.get_client()
      let _ = svc_client.send_bot_message(
        target_userid,
        text,
        bot_name=DEFAULT_BOT_NAME,
      )
      true
    } catch {
      _ => false
    }
    if svc_ok {
      return true
    }
  }
  false
}

///|
/// Push a new external public feedback summary to the board's configured product group.
/// Never blocks public feedback creation on network/permission failure.
pub async fn AppState::notify_group_new_feedback(
  self : AppState,
  board : Board,
  item : FeedbackItem,
) -> Bool {
  if board.notify_dialog_id <= 0 {
    return false
  }
  let link = build_open_item_link(
    item.id,
    "前往工作台评审",
    app_id=self.config.app_id,
  )
  let desc_preview = if item.description.length() > 140 {
    "\{item.description[:140].to_owned()}..."
  } else {
    item.description
  }
  let desc_line = if desc_preview != "" { "\n说明：\{desc_preview}" } else { "" }
  let text = "【新外部需求反馈】\n\n空间：\{board.name}\n编号：[\{item.code}] \{item.title}\n分类：\{category_label_zh(item.category)} | 提报人：\{item.reporter_name}\{desc_line}\n\n\{link}"

  let sent = if self.group_notify_hook is Some(hook) {
    hook(board.notify_dialog_id, text)
  } else if self.config.app_secret != "" {
    try {
      let svc_client = self.service_tokens.get_client()
      let _ = svc_client.send_text_message(
        board.notify_dialog_id,
        text,
        text_type="md",
      )
      true
    } catch {
      _ => false
    }
  } else {
    false
  }

  let label = if board.notify_dialog_name != "" {
    board.notify_dialog_name
  } else {
    "产品群 #\{board.notify_dialog_id}"
  }
  let _ = self.store.add_notification_log(
    board.id,
    item.id,
    "new_public_feedback",
    "host_group",
    "group",
    label,
    board.notify_dialog_id.to_string(),
    if sent { "sent" } else { "degraded" },
    "外部新反馈已推送至 \{label}",
  ) catch {
    _ =>
      {
        id: "",
        board_id: board.id,
        item_id: item.id,
        event_type: "new_public_feedback",
        channel: "host_group",
        recipient_type: "group",
        recipient_label: label,
        recipient_target: board.notify_dialog_id.to_string(),
        status: "degraded",
        summary: "",
        created_at: 0L,
      }
  }
  sent
}

///|
/// Notify internal reporter (when shipped) and all subscribers (on any status change),
/// persisting every delivery/queue record in `notification_logs`.
pub async fn AppState::notify_status_transition(
  self : AppState,
  item : FeedbackItem,
  prev_status : String,
  operator_token~ : String? = None,
) -> (Bool, Int32) {
  let prev_label = status_label_zh(prev_status)
  let next_label = status_label_zh(item.status)
  let is_shipped = item.status == "shipped" && prev_status != "shipped"
  let link = build_open_item_link(
    item.id,
    "查看需求详情",
    app_id=self.config.app_id,
  )
  let milestone_line = if item.milestone != "" {
    "\n目标版本：\{item.milestone}"
  } else {
    ""
  }
  let response_line = if item.official_response != "" {
    "\n官方说明：\{item.official_response}"
  } else {
    ""
  }

  let notified_uids : Array[Int32] = []
  let mut reporter_notified = false
  let mut total_notified = 0

  // 1. Shipped notification for internal reporter (legacy & core behavior)
  if is_shipped && item.reporter_type == "internal" && item.reporter_userid > 0 {
    let text = "您提交的需求已上线\n\n标题：[\{item.code}] \{item.title}\{milestone_line}\{response_line}\n\n\{link}"
    let ok = self.send_user_notification(
      item.reporter_userid,
      text,
      operator_token~,
    )
    notified_uids.push(item.reporter_userid)
    reporter_notified = ok
    if ok {
      total_notified = total_notified + 1
    }
    let _ = self.store.add_notification_log(
      item.board_id,
      item.id,
      "shipped",
      "host_bot",
      "internal",
      item.reporter_name,
      item.reporter_userid.to_string(),
      if ok { "sent" } else { "degraded" },
      "需求已上线：\{prev_label} → \{next_label}",
    ) catch {
      _ =>
        {
          id: "",
          board_id: item.board_id,
          item_id: item.id,
          event_type: "shipped",
          channel: "host_bot",
          recipient_type: "internal",
          recipient_label: "",
          recipient_target: "",
          status: "degraded",
          summary: "",
          created_at: 0L,
        }
    }
  }

  // 2. Notify all subscribers (internal -> host bot, guest -> email_queue log)
  let subs = self.store.list_subscriptions(item.id) catch { _ => [] }
  for sub in subs {
    if sub.subscriber_type == "internal" && sub.subscriber_userid > 0 {
      if notified_uids.contains(sub.subscriber_userid) {
        continue
      }
      notified_uids.push(sub.subscriber_userid)
      let text = "您订阅的需求状态已更新\n\n标题：[\{item.code}] \{item.title}\n状态变更：\{prev_label} → \{next_label}\{milestone_line}\{response_line}\n\n\{link}"
      let ok = self.send_user_notification(
        sub.subscriber_userid,
        text,
        operator_token~,
      )
      if ok {
        total_notified = total_notified + 1
      }
      let _ = self.store.add_notification_log(
        item.board_id,
        item.id,
        "status_changed",
        "host_bot",
        "internal",
        if sub.subscriber_name != "" {
          sub.subscriber_name
        } else {
          "成员#\{sub.subscriber_userid}"
        },
        sub.subscriber_userid.to_string(),
        if ok { "sent" } else { "degraded" },
        "订阅进展通知：\{prev_label} → \{next_label}",
      ) catch {
        _ =>
          {
            id: "",
            board_id: item.board_id,
            item_id: item.id,
            event_type: "status_changed",
            channel: "host_bot",
            recipient_type: "internal",
            recipient_label: "",
            recipient_target: "",
            status: "degraded",
            summary: "",
            created_at: 0L,
          }
      }
    } else if sub.subscriber_type == "guest" {
      let label = if sub.subscriber_name != "" {
        sub.subscriber_name
      } else {
        sub.subscriber_email
      }
      let _ = self.store.add_notification_log(
        item.board_id,
        item.id,
        "status_changed",
        "email_queue",
        "guest",
        label,
        sub.subscriber_email,
        "queued",
        "外部订阅通知已入队：\{prev_label} → \{next_label}",
      ) catch {
        _ =>
          {
            id: "",
            board_id: item.board_id,
            item_id: item.id,
            event_type: "status_changed",
            channel: "email_queue",
            recipient_type: "guest",
            recipient_label: "",
            recipient_target: "",
            status: "queued",
            summary: "",
            created_at: 0L,
          }
      }
      total_notified = total_notified + 1
    }
  }

  (reporter_notified || total_notified > 0, total_notified)
}

///|
pub async fn AppState::sync_admin_badges(self : AppState) -> Unit {
  let pending = self.store.count_under_review() catch { _ => 0 }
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
  for uid in admin_ids {
    if self.badge_hook is Some(hook) {
      hook(uid, pending)
      continue
    }
    if self.config.app_secret == "" {
      continue
    }
    let client = @server.DooTaskClient::new(
      "",
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let _ = client.set_app_badge(
      uid,
      count=if pending > 0 { pending } else { 0 },
      dot=false,
      menu_key="home",
    ) catch {
      _ => Json::null()
    }
  }
}

///|
pub async fn AppState::list_host_projects(
  self : AppState,
  token : String?,
) -> Array[ProjectLite] {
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
  let out : Array[ProjectLite] = []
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
/// List group dialogs from host platform for resolving bound product group names.
pub async fn AppState::list_host_dialogs(
  self : AppState,
  token : String?,
) -> Array[DialogLite] {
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
  q["type"] = "group"
  q["pagesize"] = "100"
  let res = client.get("/api/dialog/lists", query=q) catch { _ => return [] }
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
  let out : Array[DialogLite] = []
  for item in raw_arr {
    if item is Object(dm) {
      let did = json_int(dm, "id", json_int(dm, "dialog_id", 0))
      let name = json_str(dm, "name", "").trim().to_owned()
      let dtype = json_str(dm, "type", "group")
      if did > 0 && name != "" {
        out.push({ id: did, name, dialog_type: dtype })
      }
    }
  }
  out
}
