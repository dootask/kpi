///|
/// Quiet hours maintenance window and same-fingerprint alert deduplication guard.

///|
extern "c" fn native_local_minutes_of_day_ffi(unix_sec : Int64) -> Int32 = "webhook_hub_local_minutes_of_day"

///|
/// Parse `HH:MM` into minutes of day `[0, 1439]`; returns `None` if invalid.
pub fn parse_hhmm(raw : String) -> Int32? {
  let trimmed = raw.trim().to_owned()
  match trimmed.find(":") {
    None => None
    Some(colon) => {
      let h_str = trimmed[:colon].to_owned()
      let m_str = trimmed[colon + 1:].to_owned()
      if h_str.length() < 1 || h_str.length() > 2 || m_str.length() != 2 {
        return None
      }
      for i in 0..<h_str.length() {
        if h_str[i] < '0' || h_str[i] > '9' {
          return None
        }
      }
      for i in 0..<m_str.length() {
        if m_str[i] < '0' || m_str[i] > '9' {
          return None
        }
      }
      let h = @string.parse_int(h_str) catch { _ => return None }
      let m = @string.parse_int(m_str) catch { _ => return None }
      if h < 0 || h > 23 || m < 0 || m > 59 {
        return None
      }
      Some(h * 60 + m)
    }
  }
}

///|
/// Check whether local time (container TZ, or explicit `local_minutes` for tests)
/// falls within `[start, end)`. Supports both daytime (`12:00-14:00`) and overnight (`23:00-08:00`).
pub fn is_in_quiet_hours(
  start_hhmm : String,
  end_hhmm : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
  local_minutes~ : Int32? = None,
) -> Bool {
  let start = match parse_hhmm(start_hhmm) {
    Some(v) => v
    None => return false
  }
  let end = match parse_hhmm(end_hhmm) {
    Some(v) => v
    None => return false
  }
  if start == end {
    return false
  }
  let current = match local_minutes {
    Some(m) => m
    None => native_local_minutes_of_day_ffi(now_ms / 1000L)
  }
  if start < end {
    current >= start && current < end
  } else {
    current >= start || current < end
  }
}

///|
pub fn is_critical_severity(severity : String) -> Bool {
  let s = severity.trim().to_owned().to_lower()
  s == "critical" || s == "error" || s == "fatal"
}

///|
pub(all) enum RuleGuardOutcome {
  Allow(
    prev_suppressed_count~ : Int32,
    fingerprint~ : String?,
    bypassed_quiet_by_critical~ : Bool,
    bypassed_by_replay~ : Bool
  )
  Suppressed(reason~ : String, quiet_window~ : String)
  Aggregated(
    reason~ : String,
    fingerprint~ : String,
    suppressed_count~ : Int32,
    window_sec~ : Int32
  )
}

///|
/// Evaluate suppression & dedup guards before executing rule actions:
/// 1. Manual replay always bypasses quiet hours and dedup.
/// 2. Quiet hours maintenance window (optional critical/error bypass).
/// 3. Same-fingerprint deduplication window backed by `rule_suppression_state`.
pub fn evaluate_rule_suppression(
  store : Store,
  rule : RoutingRuleRecord,
  normalized : NormalizedEvent,
  raw_payload : Json,
  delivery_id : String,
  is_manual_replay~ : Bool = false,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
  local_minutes~ : Int32? = None,
) -> RuleGuardOutcome raise @plugin_kit.ApiFail {
  if is_manual_replay {
    return Allow(
      prev_suppressed_count=0,
      fingerprint=None,
      bypassed_quiet_by_critical=false,
      bypassed_by_replay=true,
    )
  }

  let mut bypassed_quiet_by_critical = false
  if rule.quiet_hours_enabled {
    if is_in_quiet_hours(
      rule.quiet_hours_start,
      rule.quiet_hours_end,
      now_ms~,
      local_minutes~,
    ) {
      if rule.quiet_bypass_critical && is_critical_severity(normalized.severity) {
        bypassed_quiet_by_critical = true
      } else {
        let quiet_window = "\{rule.quiet_hours_start}–\{rule.quiet_hours_end}"
        return Suppressed(
          reason="处于静默维护窗口 \{quiet_window}",
          quiet_window~,
        )
      }
    }
  }

  let window_sec = if rule.dedup_window_sec > 0 {
    rule.dedup_window_sec
  } else {
    0
  }
  if window_sec > 0 {
    let tpl = if rule.dedup_key_template.trim().to_owned() != "" {
      rule.dedup_key_template
    } else {
      "{{event}}:{{title}}"
    }
    let rendered = render_shared_template(tpl, normalized, raw_payload)
      .trim()
      .to_owned()
    let fingerprint = if rendered != "" {
      rendered
    } else {
      "\{normalized.event}:\{normalized.title}"
    }
    let now_iso = @plugin_kit.format_iso_ms(now_ms)

    match store.get_suppression_state(rule.id, fingerprint) {
      Some((window_started_at, suppressed_count)) => {
        let started_ms = @plugin_kit.parse_iso_to_ms(window_started_at)
        let in_window = match started_ms {
          Some(s_ms) => now_ms - s_ms < window_sec.to_int64() * 1000L
          None => false
        }
        if in_window {
          let next_count = suppressed_count + 1
          store.update_suppression_count(
            rule.id,
            fingerprint,
            next_count,
            delivery_id,
          )
          return Aggregated(
            reason="聚合去重窗口内，累计抑制 \{next_count} 次",
            fingerprint~,
            suppressed_count=next_count,
            window_sec~,
          )
        }
        // Window expired: reset and return previous suppressed count
        store.reset_suppression_window(
          rule.id,
          fingerprint,
          now_iso,
          delivery_id,
        )
        return Allow(
          prev_suppressed_count=suppressed_count,
          fingerprint=Some(fingerprint),
          bypassed_quiet_by_critical~,
          bypassed_by_replay=false,
        )
      }
      None => {
        store.insert_suppression_state(
          rule.id,
          fingerprint,
          now_iso,
          delivery_id,
        )
        return Allow(
          prev_suppressed_count=0,
          fingerprint=Some(fingerprint),
          bypassed_quiet_by_critical~,
          bypassed_by_replay=false,
        )
      }
    }
  }

  Allow(
    prev_suppressed_count=0,
    fingerprint=None,
    bypassed_quiet_by_critical~,
    bypassed_by_replay=false,
  )
}
