///|
/// Pre-event automatic & manual reminder dispatcher with graceful host degradation.

///|
/// Parses `YYYY-MM-DDTHH:MM` (local PRC/+08:00 default if no timezone suffix) or full ISO-8601 into Unix ms.
pub fn parse_event_time_ms(raw : String) -> Int64? {
  let s = raw.trim().to_owned()
  if s == "" {
    return None
  }
  // If string already has timezone suffix (Z or +HH:MM / -HH:MM after T), let plugin_kit parse it directly
  if s.has_suffix("Z") || s.has_suffix("z") {
    return @plugin_kit.parse_iso_to_ms(s)
  }
  if s.length() >= 16 {
    let normalized = if s.length() == 16 {
      "\{s}:00Z"
    } else if s.length() == 19 {
      "\{s}Z"
    } else {
      return @plugin_kit.parse_iso_to_ms(s)
    }
    match @plugin_kit.parse_iso_to_ms(normalized) {
      Some(utc_ms) => Some(utc_ms - 8L * 3_600_000L) // Interpret naive datetime-local as PRC (UTC+8)
      None => None
    }
  } else {
    None
  }
}

///|
pub fn build_reminder_lines(
  ev : EventRecord,
  stats : EventStats,
  custom_note~ : String = "",
) -> Array[String] {
  let lines : Array[String] = [
    "- **开始时间**：\{ev.start_time.replace_all(old="T", new=" ")} ~ \{ev.end_time.replace_all(old="T", new=" ")}",
  ]
  if ev.location != "" {
    lines.push("- **活动地点**：\{ev.location}")
  }
  if ev.online_url != "" {
    lines.push("- **线上入口**：\{ev.online_url}")
  }
  lines.push("- **当前报名**：已通过 \{stats.approved} 人 · 已签到 \{stats.checked_in} 人")
  let note = custom_note.trim().to_owned()
  if note != "" {
    lines.push("- **补充提示**：\{note}")
  }
  lines
}

///|
/// Dispatches a pre-event reminder to the bound notification group (gracefully degrading if unreachable).
pub async fn AppState::send_event_reminder(
  self : AppState,
  ev : EventRecord,
  trigger_type~ : String = "manual",
  operator_token~ : String? = None,
  triggered_by_name~ : String = "系统定时提醒",
  custom_note~ : String = "",
) -> ReminderLogRecord raise @plugin_kit.ApiFail {
  let stats = self.store.get_event_stats(ev.id, ev.capacity)
  let title = "【活动开场提醒】\{ev.title}"
  let lines = build_reminder_lines(ev, stats, custom_note~)
  let preview = "\{title} | \{lines.join(" ")}"
  let safe_preview = if preview.length() > 300 {
    preview[:300].to_owned()
  } else {
    preview
  }
  let q : Map[String, String] = Map([])
  q["eventId"] = ev.id

  let dialog_id = ev.reminder_dialog_id
  let dialog_name = if ev.reminder_dialog_name != "" {
    ev.reminder_dialog_name
  } else if dialog_id > 0 {
    "群组 #\{dialog_id}"
  } else {
    "未绑定群组"
  }

  let mut status = "degraded"
  let mut error_detail = ""

  if dialog_id <= 0 {
    error_detail = "未绑定通知群，已本地记录提醒日志；可在编辑活动中绑定通知群开启自动群推送"
  } else {
    let mut delivered = false
    // 1. Try operator token if available (manual trigger from host)
    if operator_token is Some(otok) && otok.trim().to_owned() != "" {
      let client = @server.DooTaskClient::new(
        otok,
        server=self.config.dootask_server,
        appid=self.config.app_id,
        secret=self.config.app_secret,
        user_cache_ttl_ms=0L,
      )
      let ok = try {
        let _ = @plugin_kit.send_bot_card_link(
          client,
          dialog_id,
          title,
          lines,
          self.config.app_id,
          "查看活动与签到",
          query=q,
          bot_name="活动报名助手",
        )
        true
      } catch {
        err => {
          error_detail = @debug.to_string(err)
          false
        }
      }
      if ok {
        delivered = true
      } else {
        // Fallback to plain markdown text message in the dialog
        let md = "**\{title}**\n\{lines.join("\n")}"
        let ok2 = try {
          let _ = client.send_text_message(dialog_id, md, text_type="md")
          true
        } catch {
          err2 => {
            error_detail = @debug.to_string(err2)
            false
          }
        }
        if ok2 {
          delivered = true
        }
      }
    }
    // 2. Try service token (periodic background scanner or fallback)
    if !delivered && self.config.app_secret.trim().to_owned() != "" {
      let ok_svc = try {
        let svc = self.service_tokens.get_client()
        let _ = @plugin_kit.send_bot_card_link(
          svc,
          dialog_id,
          title,
          lines,
          self.config.app_id,
          "查看活动与签到",
          query=q,
          bot_name="活动报名助手",
        )
        true
      } catch {
        err => {
          error_detail = @debug.to_string(err)
          false
        }
      }
      if ok_svc {
        delivered = true
      }
    }
    if delivered {
      status = "sent"
      error_detail = ""
    } else {
      status = "degraded"
      if error_detail == "" {
        error_detail = "当前运行环境未配置服务密钥或群推送通道不可达，已降级保存提醒记录"
      }
    }
  }

  let log = self.store.insert_reminder_log(
    ev.id,
    trigger_type,
    dialog_id,
    dialog_name,
    stats.approved,
    status,
    safe_preview,
    error_detail,
    triggered_by_name,
  )
  log
}

///|
/// Scans active events with `reminder_hours > 0` and `reminded_at == 0` due for pre-event reminder.
/// Safe to invoke periodically via `@plugin_kit.run_periodic` and directly in unit tests.
pub async fn AppState::run_reminder_scan(
  self : AppState,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Int32 {
  let pending = self.store.list_events_pending_reminder() catch {
    _ => return 0
  }
  let mut sent_count = 0
  for ev in pending {
    if ev.reminder_hours <= 0 {
      continue
    }
    match parse_event_time_ms(ev.start_time) {
      None => continue
      Some(start_ms) => {
        let lead_ms = ev.reminder_hours.to_int64() * 3_600_000L
        let trigger_at = start_ms - lead_ms
        // Trigger if within [start - lead, start + 1h]
        if now_ms >= trigger_at && now_ms <= start_ms + 3_600_000L {
          // Mark reminded_at first to prevent duplicate sends across concurrent ticks
          self.store.mark_event_reminded(ev.id, now_ms) catch { _ => continue }
          let _ = self.send_event_reminder(
            ev,
            trigger_type="auto",
            operator_token=None,
            triggered_by_name="系统定时提醒",
          ) catch {
            _ => continue
          }
          sent_count += 1
        }
      }
    }
  }
  sent_count
}
