///|
/// Pure domain rules for Class Scheduling:
/// - Half-open [start, end) interval overlap
/// - Cross-campus travel buffer enforcement
/// - DST non-existent & ambiguous local timestamp validation
/// - Minute-precision consumption rules & display lesson conversion
/// - Teacher qualification matching

///|
pub fn intervals_overlap(
  s1 : Int64,
  e1 : Int64,
  s2 : Int64,
  e2 : Int64,
) -> Bool {
  s1 < e2 && s2 < e1
}

///|
pub fn violates_travel_buffer(
  campus1 : String,
  s1 : Int64,
  e1 : Int64,
  campus2 : String,
  s2 : Int64,
  e2 : Int64,
  buffer_minutes : Int32,
) -> Bool {
  if campus1 == "" || campus2 == "" || campus1 == campus2 {
    return false
  }
  let buf_ms = buffer_minutes.to_int64() * 60_000L
  let gap_after_1 = s2 - e1
  let gap_after_2 = s1 - e2
  // Overlap or gap strictly smaller than buffer
  if intervals_overlap(s1, e1, s2, e2) {
    return true
  }
  if e1 <= s2 && gap_after_1 < buf_ms {
    return true
  }
  if e2 <= s1 && gap_after_2 < buf_ms {
    return true
  }
  false
}

///|
fn parse_2digits(s : String, start : Int32) -> Int32? {
  if start + 2 > s.length() {
    return None
  }
  let sub = s[start:start + 2].to_owned()
  Some(@string.parse_int(sub)) catch { _ => None }
}

///|
fn parse_4digits(s : String, start : Int32) -> Int32? {
  if start + 4 > s.length() {
    return None
  }
  let sub = s[start:start + 4].to_owned()
  Some(@string.parse_int(sub)) catch { _ => None }
}

///|
pub(all) struct LocalDateTime {
  year : Int32
  month : Int32
  day : Int32
  hour : Int32
  minute : Int32
  second : Int32
}

///|
pub fn parse_local_datetime(raw : String) -> LocalDateTime? {
  let s = raw.trim().to_owned()
  // Accept YYYY-MM-DDTHH:MM or YYYY-MM-DDTHH:MM:SS or YYYY-MM-DD HH:MM(:SS)
  if s.length() < 16 {
    return None
  }
  if s[4] != '-' || s[7] != '-' || (s[10] != 'T' && s[10] != ' ') || s[13] != ':' {
    return None
  }
  let year = match parse_4digits(s, 0) {
    Some(v) => v
    None => return None
  }
  let month = match parse_2digits(s, 5) {
    Some(v) => v
    None => return None
  }
  let day = match parse_2digits(s, 8) {
    Some(v) => v
    None => return None
  }
  let hour = match parse_2digits(s, 11) {
    Some(v) => v
    None => return None
  }
  let minute = match parse_2digits(s, 14) {
    Some(v) => v
    None => return None
  }
  let second = if s.length() >= 19 && s[16] == ':' {
    match parse_2digits(s, 17) {
      Some(v) => v
      None => return None
    }
  } else {
    0
  }
  if month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 ||
    minute < 0 || minute > 59 || second < 0 || second > 59 {
    return None
  }
  Some({ year, month, day, hour, minute, second })
}

///|
fn nth_weekday_of_month(
  year : Int32,
  month : Int32,
  target_weekday : Int32,
  nth : Int32,
) -> Int32 {
  // utc_weekday_from_ymd: 0=Sun, 1=Mon, ..., 6=Sat
  let first_wd = @plugin_kit.utc_weekday_from_ymd(year, month, 1)
  let delta = (target_weekday - first_wd + 7) % 7
  1 + delta + (nth - 1) * 7
}

///|
fn last_weekday_of_month(
  year : Int32,
  month : Int32,
  days_in_month : Int32,
  target_weekday : Int32,
) -> Int32 {
  let last_wd = @plugin_kit.utc_weekday_from_ymd(year, month, days_in_month)
  let delta = (last_wd - target_weekday + 7) % 7
  days_in_month - delta
}

///|
fn ymdhm_key(
  month : Int32,
  day : Int32,
  hour : Int32,
  minute : Int32,
) -> Int32 {
  ((month * 100 + day) * 100 + hour) * 100 + minute
}

///|
/// Resolve a local wall-clock time in an IANA timezone to UTC epoch ms and UTC offset minutes.
/// Rejects DST spring-forward non-existent times and ambiguous fall-back times without
/// an explicit valid `explicit_offset_minutes` (never silently shifts!).
pub fn resolve_local_to_utc_ms(
  timezone : String,
  local_str : String,
  explicit_offset_minutes~ : Int32? = None,
) -> (Int64, Int32) raise @plugin_kit.ApiFail {
  let dt = match parse_local_datetime(local_str) {
    Some(d) => d
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_LOCAL_TIME",
        "本地时间格式无效，请使用 YYYY-MM-DDTHH:MM",
      )
  }
  let tz = timezone.trim().to_owned()
  let wall_utc_ms = @plugin_kit.datetime_to_unix_ms(
    dt.year,
    dt.month,
    dt.day,
    hour=dt.hour,
    minute=dt.minute,
    second=dt.second,
  )

  // Fixed-offset IANA timezones (no DST)
  if tz == "Asia/Shanghai" || tz == "Asia/Singapore" || tz == "Asia/Hong_Kong" ||
    tz == "Asia/Taipei" || tz == "PRC" {
    let off = 480
    match explicit_offset_minutes {
      Some(v) if v != off =>
        raise @plugin_kit.BadRequest(
          "INVALID_UTC_OFFSET",
          "时区 \{tz} 固定偏移为 +08:00 (480 分钟)，与指定偏移不符",
        )
      _ => ()
    }
    return (wall_utc_ms - off.to_int64() * 60_000L, off)
  }
  if tz == "UTC" || tz == "Etc/UTC" {
    let off = 0
    return (wall_utc_ms, off)
  }
  if tz == "Asia/Tokyo" || tz == "Asia/Seoul" {
    let off = 540
    return (wall_utc_ms - off.to_int64() * 60_000L, off)
  }

  // US DST zones: 2nd Sunday March 02:00 -> 03:00 (gap); 1st Sunday Nov 01:00..01:59 (ambiguous)
  if tz == "America/New_York" || tz == "America/Chicago" ||
    tz == "America/Denver" || tz == "America/Los_Angeles" {
    let std_off = if tz == "America/New_York" {
      -300
    } else if tz == "America/Chicago" {
      -360
    } else if tz == "America/Denver" {
      -420
    } else {
      -480
    }
    let dst_off = std_off + 60
    let mar_sun = nth_weekday_of_month(dt.year, 3, 0, 2)
    let nov_sun = nth_weekday_of_month(dt.year, 11, 0, 1)
    let cur = ymdhm_key(dt.month, dt.day, dt.hour, dt.minute)
    let spring_start = ymdhm_key(3, mar_sun, 2, 0)
    let spring_end = ymdhm_key(3, mar_sun, 3, 0)
    let fall_start = ymdhm_key(11, nov_sun, 1, 0)
    let fall_end = ymdhm_key(11, nov_sun, 2, 0)

    if cur >= spring_start && cur < spring_end {
      raise @plugin_kit.BadRequest(
        "DST_NONEXISTENT_TIME",
        "本地时刻 \{local_str} 在时区 \{tz} 因夏令时跳变不存在，请显式选择有效时刻",
      )
    }
    if cur >= fall_start && cur < fall_end {
      match explicit_offset_minutes {
        Some(v) if v == dst_off || v == std_off =>
          return (wall_utc_ms - v.to_int64() * 60_000L, v)
        _ =>
          raise @plugin_kit.BadRequest(
            "DST_AMBIGUOUS_TIME",
            "本地时刻 \{local_str} 在时区 \{tz} 因夏令时回拨存在歧义，请显式指定 UTC 偏移（\{dst_off} 或 \{std_off} 分钟）",
          )
      }
    }
    let off = if cur >= spring_end && cur < fall_start { dst_off } else { std_off }
    match explicit_offset_minutes {
      Some(v) if v != off =>
        raise @plugin_kit.BadRequest(
          "INVALID_UTC_OFFSET",
          "指定 UTC 偏移 \{v} 与时区 \{tz} 在该时刻的实际偏移 \{off} 不一致",
        )
      _ => ()
    }
    return (wall_utc_ms - off.to_int64() * 60_000L, off)
  }

  // Europe DST zones: Last Sunday March 01:00 UTC -> +1h; Last Sunday Oct 01:00 UTC -> -1h
  if tz == "Europe/London" || tz == "Europe/Berlin" || tz == "Europe/Paris" {
    let std_off = if tz == "Europe/London" { 0 } else { 60 }
    let dst_off = std_off + 60
    let mar_sun = last_weekday_of_month(dt.year, 3, 31, 0)
    let oct_sun = last_weekday_of_month(dt.year, 10, 31, 0)
    let spring_hour = if tz == "Europe/London" { 1 } else { 2 }
    let fall_hour = if tz == "Europe/London" { 1 } else { 2 }
    let cur = ymdhm_key(dt.month, dt.day, dt.hour, dt.minute)
    let spring_start = ymdhm_key(3, mar_sun, spring_hour, 0)
    let spring_end = ymdhm_key(3, mar_sun, spring_hour + 1, 0)
    let fall_start = ymdhm_key(10, oct_sun, fall_hour, 0)
    let fall_end = ymdhm_key(10, oct_sun, fall_hour + 1, 0)

    if cur >= spring_start && cur < spring_end {
      raise @plugin_kit.BadRequest(
        "DST_NONEXISTENT_TIME",
        "本地时刻 \{local_str} 在时区 \{tz} 因夏令时跳变不存在，请显式选择有效时刻",
      )
    }
    if cur >= fall_start && cur < fall_end {
      match explicit_offset_minutes {
        Some(v) if v == dst_off || v == std_off =>
          return (wall_utc_ms - v.to_int64() * 60_000L, v)
        _ =>
          raise @plugin_kit.BadRequest(
            "DST_AMBIGUOUS_TIME",
            "本地时刻 \{local_str} 在时区 \{tz} 因夏令时回拨存在歧义，请显式指定 UTC 偏移",
          )
      }
    }
    let off = if cur >= spring_end && cur < fall_start { dst_off } else { std_off }
    return (wall_utc_ms - off.to_int64() * 60_000L, off)
  }

  // Fallback for other IANA timezones if explicit_offset_minutes is provided
  match explicit_offset_minutes {
    Some(v) if v >= -720 && v <= 840 =>
      return (wall_utc_ms - v.to_int64() * 60_000L, v)
    _ =>
      raise @plugin_kit.BadRequest(
        "UNSUPPORTED_TIMEZONE",
        "不支持的时区 \{tz}，请使用常见 IANA 时区或显式提供 utc_offset_minutes",
      )
  }
}

///|
pub fn format_utc_sec(ms : Int64) -> String {
  @plugin_kit.format_iso_sec(ms / 1000L)
}

///|
pub fn parse_utc_iso_strict(raw : String) -> Int64 raise @plugin_kit.ApiFail {
  let s = raw.trim().to_owned()
  match @plugin_kit.parse_iso_to_ms(s) {
    Some(ms) => ms
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_TIMESTAMP",
        "无效的 ISO 8601 时间戳：\{s}",
      )
  }
}

///|
/// Resolve start/end UTC timestamps from request body.
/// Supports either explicit UTC ISO (`start_at` + `end_at`) OR local wall time
/// (`local_start` + `timezone` + `duration_minutes` + optional `utc_offset_minutes`).
pub fn resolve_session_window(
  body : Map[String, Json],
  default_duration~ : Int32 = 45,
) -> (Int64, Int64, String) raise @plugin_kit.ApiFail {
  let tz = json_str(body, "timezone", default_val="Asia/Shanghai")
  let local_start = json_str(body, "local_start")
  if local_start != "" {
    let explicit_off = json_opt_int(body, "utc_offset_minutes")
    let (start_ms, _) = resolve_local_to_utc_ms(
      tz,
      local_start,
      explicit_offset_minutes=explicit_off,
    )
    let dur = {
      let d = json_int(body, "duration_minutes", default_val=default_duration)
      if d <= 0 { default_duration } else { d }
    }
    let end_ms = start_ms + dur.to_int64() * 60_000L
    return (start_ms, end_ms, tz)
  }
  let start_raw = json_str(body, "start_at")
  let end_raw = json_str(body, "end_at")
  if start_raw == "" || end_raw == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_TIME_WINDOW",
      "请提供 start_at/end_at 或 local_start/timezone/duration_minutes",
    )
  }
  let start_ms = parse_utc_iso_strict(start_raw)
  let end_ms = parse_utc_iso_strict(end_raw)
  if end_ms <= start_ms {
    raise @plugin_kit.BadRequest(
      "INVALID_TIME_WINDOW",
      "结束时间必须晚于开始时间（半开区间 [start, end)）",
    )
  }
  (start_ms, end_ms, tz)
}

///|
pub fn teacher_has_qualification(
  qualification_json : String,
  required_rule : String,
) -> Bool {
  let req = required_rule.trim().to_owned()
  if req == "" {
    return true
  }
  let parsed = @json.parse(qualification_json) catch { _ => return false }
  match parsed {
    Array(items) => {
      for item in items {
        match item {
          String(s) if s.trim().to_owned() == req => return true
          _ => ()
        }
      }
      false
    }
    _ => false
  }
}

///|
/// Calculate minutes to deduct under frozen session consumption policy.
/// Never overcharges beyond standard_minutes on overtime.
pub fn calculate_charge_minutes(
  result : String,
  actual_minutes : Int32,
  standard_minutes : Int32,
  late_rule : String,
  leave_rule : String,
  absence_rule : String,
  is_free_makeup~ : Bool = false,
) -> Int32 {
  if is_free_makeup {
    return 0
  }
  let capped_actual = if actual_minutes < 0 {
    0
  } else if actual_minutes > standard_minutes {
    standard_minutes
  } else {
    actual_minutes
  }
  match result {
    "present" => standard_minutes
    "makeup_present" => standard_minutes
    "late" =>
      if late_rule == "actual" {
        capped_actual
      } else {
        standard_minutes
      }
    "early_leave" =>
      if late_rule == "actual" {
        capped_actual
      } else {
        standard_minutes
      }
    "excused_leave" =>
      if leave_rule == "approved_free" {
        0
      } else {
        standard_minutes
      }
    "unexcused_absent" =>
      if absence_rule == "no_charge" {
        0
      } else {
        standard_minutes
      }
    _ => 0
  }
}

///|
pub fn format_display_lessons(
  minutes : Int32,
  standard_minutes : Int32,
) -> String {
  let std = if standard_minutes <= 0 { 45 } else { standard_minutes }
  let tenths = (minutes * 10 + std / 2) / std
  let whole = tenths / 10
  let frac = tenths % 10
  if frac == 0 {
    "\{whole}"
  } else {
    "\{whole}.\{frac}"
  }
}

///|
pub fn validate_attendance_result(result : String) -> Bool {
  result == "present" ||
  result == "late" ||
  result == "early_leave" ||
  result == "excused_leave" ||
  result == "unexcused_absent" ||
  result == "makeup_present"
}
