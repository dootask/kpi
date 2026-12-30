///|
/// Host notification, overdue reminder scanning, and avatar normalization for Content Cal.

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
pub fn build_open_content_link(
  content_id : String,
  label : String,
  app_id~ : String = "content-cal",
) -> String {
  let q : Map[String, String] = Map([])
  if content_id.trim().to_owned() != "" {
    q["contentId"] = content_id.trim().to_owned()
  }
  @plugin_kit.build_open_micro_app_link(app_id, label, query=q, app_key="home")
}

///|
/// Dispatch an overdue reminder message to the content owner/writer.
/// Gracefully degrades on missing permissions or network failures and never raises.
pub async fn AppState::dispatch_reminder_message(
  self : AppState,
  item : ContentRecord,
  operator_token~ : String? = None,
  note~ : String = "",
) -> Bool {
  let target_uid = if item.owner_userid > 0 {
    item.owner_userid
  } else if item.writer_userid > 0 {
    item.writer_userid
  } else {
    0
  }
  if target_uid <= 0 {
    return false
  }
  let link = build_open_content_link(
    item.id,
    "查看排期详情",
    app_id=self.config.app_id,
  )
  let note_line = if note.trim().to_owned() != "" {
    "\n催办备注：\{note.trim().to_owned()}"
  } else {
    ""
  }
  let text = "内容排期到期未发布提醒\n\n标题：[\{item.code}] \{item.title}\n计划发布：\{item.planned_at}\n当前状态：\{item.status}\{note_line}\n\n\{link}"

  if self.notify_hook is Some(hook) {
    return hook(target_uid, text)
  }

  // 1. Try operator user token bot message if available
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
        target_uid,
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

  // 2. Try service token bot message for unattended background scans
  if self.config.app_secret != "" {
    let svc_ok = try {
      let svc_client = self.service_tokens.get_client()
      let _ = svc_client.send_bot_message(
        target_uid,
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
/// Periodic overdue scanner: scans overdue un-published items past cooldown,
/// marks `overdue_reminded_at` to prevent duplicate spam, and dispatches reminders with graceful fallback.
pub async fn AppState::run_overdue_scan(
  self : AppState,
  now_ms~ : Int64 = 0L,
  cooldown_ms~ : Int64 = OVERDUE_REMIND_COOLDOWN_MS,
) -> OverdueScanResult {
  let effective_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let (overdue_count, candidates) = self.store.list_overdue_for_reminder(
    effective_now,
    cooldown_ms,
  ) catch {
    _ => return {
      overdue_count: 0,
      reminded_count: 0,
      delivered_count: 0,
      reminded_ids: [],
    }
  }
  let mut reminded = 0
  let mut delivered = 0
  let ids : Array[String] = []
  for item in candidates {
    let sent = self.dispatch_reminder_message(item)
    self.store.mark_overdue_reminded(item.id, effective_now) catch { _ => () }
    let _ = self.store.add_review_log(
      item.id,
      "remind",
      item.status,
      item.status,
      if sent {
        "系统自动巡检：内容已过计划发布时间，已向负责人发送站内提醒。"
      } else {
        "系统自动巡检：内容已过计划发布时间，已标记逾期提醒。"
      },
      0,
      "自动巡检",
      "",
    ) catch {
      _ => continue
    }
    reminded += 1
    if sent {
      delivered += 1
    }
    ids.push(item.id)
  }
  {
    overdue_count,
    reminded_count: reminded,
    delivered_count: delivered,
    reminded_ids: ids,
  }
}
