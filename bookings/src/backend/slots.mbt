///|
pub let allowed_durations : Array[Int32] = [15, 30, 45, 60, 90]

///|
pub fn is_allowed_duration(d : Int32) -> Bool {
  d == 15 || d == 30 || d == 45 || d == 60 || d == 90
}

///|
pub fn default_weekly_hours() -> Map[String, Array[TimeRange]] {
  let out : Map[String, Array[TimeRange]] = Map([])
  out["0"] = []
  for d in 1..<=5 {
    out[d.to_string()] = [
      { start: "09:30", end: "12:00" },
      { start: "14:00", end: "18:00" },
    ]
  }
  out["6"] = []
  out
}

///|
pub fn normalize_slug(raw : String) -> String {
  let lower = raw.trim().to_owned().to_lower()
  let buf = StringBuilder()
  let mut prev_dash = true
  let mut count = 0
  for ch in lower {
    let is_alnum = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
    if is_alnum {
      buf.write_char(ch)
      prev_dash = false
      count += 1
    } else if !prev_dash {
      buf.write_char('-')
      prev_dash = true
      count += 1
    }
    if count >= 64 {
      break
    }
  }
  let mut s = buf.to_string()
  while s.has_suffix("-") {
    s = s[:s.length() - 1].to_owned()
  }
  while s.has_prefix("-") {
    s = s[1:].to_owned()
  }
  if s.length() > 64 {
    s[:64].to_owned()
  } else {
    s
  }
}

///|
fn is_leap_year(y : Int32) -> Bool {
  (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

///|
fn days_in_month(y : Int32, m : Int32) -> Int32 {
  match m {
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    4 | 6 | 9 | 11 => 30
    2 => if is_leap_year(y) { 29 } else { 28 }
    _ => 30
  }
}

///|
/// Return the day-of-month (1..31) of the nth occurrence (1-based) of `weekday` (0=Sun..6=Sat) in `year`/`month`.
fn nth_weekday_of_month(
  year : Int32,
  month : Int32,
  weekday : Int32,
  nth : Int32,
) -> Int32 {
  let first_wd = @plugin_kit.utc_weekday_from_ymd(year, month, 1)
  let delta = (weekday - first_wd + 7) % 7
  1 + delta + (nth - 1) * 7
}

///|
/// Return the day-of-month (1..31) of the last occurrence of `weekday` (0=Sun..6=Sat) in `year`/`month`.
fn last_weekday_of_month(
  year : Int32,
  month : Int32,
  weekday : Int32,
) -> Int32 {
  let dim = days_in_month(year, month)
  let last_wd = @plugin_kit.utc_weekday_from_ymd(year, month, dim)
  let back = (last_wd - weekday + 7) % 7
  dim - back
}

///|
/// EU/UK DST rule: last Sunday of March 01:00 UTC to last Sunday of October 01:00 UTC.
fn is_eu_dst_utc(utc_ms : Int64) -> Bool {
  let dt = @plugin_kit.unix_ms_to_datetime(utc_ms)
  let start_day = last_weekday_of_month(dt.year, 3, 0)
  let end_day = last_weekday_of_month(dt.year, 10, 0)
  let start_ms = @plugin_kit.datetime_to_unix_ms(
    dt.year,
    3,
    start_day,
    hour=1,
  )
  let end_ms = @plugin_kit.datetime_to_unix_ms(dt.year, 10, end_day, hour=1)
  utc_ms >= start_ms && utc_ms < end_ms
}

///|
/// US/Canada DST rule: 2nd Sunday of March 02:00 standard time to 1st Sunday of November 02:00 daylight time.
fn is_us_dst_utc(utc_ms : Int64, std_offset_min : Int32) -> Bool {
  let dt = @plugin_kit.unix_ms_to_datetime(utc_ms)
  let start_day = nth_weekday_of_month(dt.year, 3, 0, 2)
  let end_day = nth_weekday_of_month(dt.year, 11, 0, 1)
  // 02:00 standard time in UTC = 02:00 - std_offset_min
  let start_ms = @plugin_kit.datetime_to_unix_ms(
      dt.year,
      3,
      start_day,
      hour=2,
    ) -
    std_offset_min.to_int64() * 60_000L
  // 02:00 daylight time in UTC = 02:00 - (std_offset_min + 60)
  let end_ms = @plugin_kit.datetime_to_unix_ms(dt.year, 11, end_day, hour=2) -
    (std_offset_min + 60).to_int64() * 60_000L
  utc_ms >= start_ms && utc_ms < end_ms
}

///|
/// Australia (Sydney/Melbourne) DST: 1st Sunday of October 02:00 AEST (+10) to 1st Sunday of April 03:00 AEDT (+11).
fn is_au_dst_utc(utc_ms : Int64) -> Bool {
  let dt = @plugin_kit.unix_ms_to_datetime(utc_ms)
  let end_day = nth_weekday_of_month(dt.year, 4, 0, 1)
  let start_day = nth_weekday_of_month(dt.year, 10, 0, 1)
  let end_ms = @plugin_kit.datetime_to_unix_ms(dt.year, 4, end_day, hour=3) -
    660L * 60_000L
  let start_ms = @plugin_kit.datetime_to_unix_ms(
      dt.year,
      10,
      start_day,
      hour=2,
    ) -
    600L * 60_000L
  utc_ms < end_ms || utc_ms >= start_ms
}

///|
/// Parse explicit offset like "+08:00", "-05:00", "Etc/GMT+8", "Etc/GMT-8".
fn parse_explicit_tz_offset(tz : String) -> Int32? {
  if tz.has_prefix("Etc/GMT") {
    let rest = tz[7:].to_owned()
    if rest == "" || rest == "+0" || rest == "-0" {
      return Some(0)
    }
    if rest.length() >= 2 && (rest[0] == '+' || rest[0] == '-') {
      // POSIX Etc/GMT signs are inverted: Etc/GMT-8 = UTC+8
      let sign = if rest[0] == '-' { 1 } else { -1 }
      let h = @string.parse_int(rest[1:].to_owned()) catch { _ => return None }
      if h >= 0 && h <= 14 {
        return Some(sign * h * 60)
      }
    }
    return None
  }
  if (tz.length() == 6 || tz.length() == 5) &&
    (tz[0] == '+' || tz[0] == '-') {
    let sign = if tz[0] == '+' { 1 } else { -1 }
    let colon = tz.length() == 6 && tz[3] == ':'
    let h_str = tz[1:3].to_owned()
    let m_str = if colon { tz[4:6].to_owned() } else { tz[3:5].to_owned() }
    let h = @string.parse_int(h_str) catch { _ => return None }
    let m = @string.parse_int(m_str) catch { _ => return None }
    if h >= 0 && h <= 14 && m >= 0 && m <= 59 {
      return Some(sign * (h * 60 + m))
    }
  }
  None
}

///|
/// Compute UTC offset in minutes for an IANA timezone at a given UTC epoch millisecond.
/// Returns `None` if the timezone identifier is unrecognized.
pub fn timezone_offset_minutes(tz : String, utc_ms : Int64) -> Int32? {
  let clean = tz.trim().to_owned()
  match clean {
    "UTC" | "Etc/UTC" | "GMT" | "Etc/GMT" => Some(0)
    "Asia/Shanghai"
    | "Asia/Hong_Kong"
    | "Asia/Singapore"
    | "Asia/Taipei"
    | "Asia/Chongqing"
    | "Asia/Harbin"
    | "Asia/Macau"
    | "Asia/Manila"
    | "Asia/Kuala_Lumpur"
    | "Australia/Perth"
    | "PRC" => Some(480)
    "Asia/Tokyo" | "Asia/Seoul" => Some(540)
    "Asia/Bangkok" | "Asia/Ho_Chi_Minh" | "Asia/Jakarta" => Some(420)
    "Asia/Kolkata" | "Asia/Calcutta" => Some(330)
    "Asia/Dubai" => Some(240)
    "Asia/Riyadh" | "Europe/Moscow" => Some(180)
    "Europe/London" | "Europe/Dublin" | "Europe/Lisbon" =>
      Some(if is_eu_dst_utc(utc_ms) { 60 } else { 0 })
    "Europe/Berlin"
    | "Europe/Paris"
    | "Europe/Amsterdam"
    | "Europe/Madrid"
    | "Europe/Rome"
    | "Europe/Zurich"
    | "Europe/Stockholm"
    | "Europe/Vienna"
    | "Europe/Warsaw" => Some(if is_eu_dst_utc(utc_ms) { 120 } else { 60 })
    "America/New_York" | "America/Toronto" =>
      Some(if is_us_dst_utc(utc_ms, -300) { -240 } else { -300 })
    "America/Chicago" =>
      Some(if is_us_dst_utc(utc_ms, -360) { -300 } else { -360 })
    "America/Denver" =>
      Some(if is_us_dst_utc(utc_ms, -420) { -360 } else { -420 })
    "America/Phoenix" => Some(-420)
    "America/Los_Angeles" | "America/Vancouver" =>
      Some(if is_us_dst_utc(utc_ms, -480) { -420 } else { -480 })
    "America/Sao_Paulo" => Some(-180)
    "Pacific/Honolulu" => Some(-600)
    "Australia/Brisbane" => Some(600)
    "Australia/Sydney" | "Australia/Melbourne" =>
      Some(if is_au_dst_utc(utc_ms) { 660 } else { 600 })
    _ => parse_explicit_tz_offset(clean)
  }
}

///|
pub fn is_valid_timezone(tz : String) -> Bool {
  timezone_offset_minutes(tz, 0L) is Some(_)
}

///|
pub fn resolve_timezone(tz : String, fallback~ : String = DEFAULT_TIMEZONE) -> String {
  let clean = tz.trim().to_owned()
  if clean != "" && is_valid_timezone(clean) {
    clean
  } else if is_valid_timezone(fallback) {
    fallback
  } else {
    DEFAULT_TIMEZONE
  }
}

///|
pub fn parse_time_to_minutes(hhmm : String) -> Int32? {
  let s = hhmm.trim().to_owned()
  if s.length() != 5 || s[2] != ':' {
    return None
  }
  let h = @string.parse_int(s[:2].to_owned()) catch { _ => return None }
  let m = @string.parse_int(s[3:5].to_owned()) catch { _ => return None }
  if h < 0 || h > 23 || m < 0 || m > 59 {
    return None
  }
  Some(h * 60 + m)
}

///|
fn pad2(n : Int32) -> String {
  if n < 10 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
fn pad4(n : Int32) -> String {
  let s = n.to_string()
  let mut out = s
  while out.length() < 4 {
    out = "0" + out
  }
  out
}

///|
pub fn format_minutes_to_hhmm(total_minutes : Int32) -> String {
  let h = (total_minutes / 60) % 24
  let m = total_minutes % 60
  "\{pad2(h)}:\{pad2(m)}"
}

///|
pub fn is_valid_iso_date(s : String) -> Bool {
  parse_ymd(s) is Some(_)
}

///|
fn parse_ymd(s : String) -> (Int32, Int32, Int32)? {
  let clean = s.trim().to_owned()
  if clean.length() != 10 || clean[4] != '-' || clean[7] != '-' {
    return None
  }
  let y = @string.parse_int(clean[:4].to_owned()) catch { _ => return None }
  let m = @string.parse_int(clean[5:7].to_owned()) catch { _ => return None }
  let d = @string.parse_int(clean[8:10].to_owned()) catch { _ => return None }
  if m < 1 || m > 12 || d < 1 || d > days_in_month(y, m) {
    return None
  }
  Some((y, m, d))
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ZonedParts {
  year : Int32
  month : Int32
  day : Int32
  hour : Int32
  minute : Int32
  second : Int32
  weekday : Int32
  iso_date : String
  hhmm : String
}

///|
/// Convert UTC epoch milliseconds to calendar components in target IANA timezone.
pub fn get_zoned_parts(
  utc_ms : Int64,
  timezone~ : String = DEFAULT_TIMEZONE,
) -> ZonedParts {
  let tz = resolve_timezone(timezone)
  let offset_min = timezone_offset_minutes(tz, utc_ms).unwrap_or(480)
  let local_ms = utc_ms + offset_min.to_int64() * 60_000L
  let dt = @plugin_kit.unix_ms_to_datetime(local_ms)
  let iso_date = "\{pad4(dt.year)}-\{pad2(dt.month)}-\{pad2(dt.day)}"
  let hhmm = "\{pad2(dt.hour)}:\{pad2(dt.minute)}"
  {
    year: dt.year,
    month: dt.month,
    day: dt.day,
    hour: dt.hour,
    minute: dt.minute,
    second: dt.second,
    weekday: dt.weekday,
    iso_date,
    hhmm,
  }
}

///|
/// Convert local date ("YYYY-MM-DD") and time ("HH:mm") in target IANA timezone to UTC epoch milliseconds.
pub fn zoned_local_to_utc_ms(
  iso_date : String,
  hhmm : String,
  timezone~ : String = DEFAULT_TIMEZONE,
) -> Int64 raise @plugin_kit.ApiFail {
  let (year, month, day) = match parse_ymd(iso_date) {
    Some(v) => v
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_DATE",
        "Invalid date: \{iso_date}",
      )
  }
  let mins = match parse_time_to_minutes(hhmm) {
    Some(v) => v
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_TIME",
        "Invalid time: \{hhmm}",
      )
  }
  let hour = mins / 60
  let minute = mins % 60
  let tz = resolve_timezone(timezone)
  let target_as_utc = @plugin_kit.datetime_to_unix_ms(
    year,
    month,
    day,
    hour~,
    minute~,
  )
  let mut guess = target_as_utc
  for _ in 0..<2 {
    let zp = get_zoned_parts(guess, timezone=tz)
    let zoned_as_utc = @plugin_kit.datetime_to_unix_ms(
      zp.year,
      zp.month,
      zp.day,
      hour=zp.hour,
      minute=zp.minute,
      second=zp.second,
    )
    let diff = target_as_utc - zoned_as_utc
    if diff == 0L {
      break
    }
    guess = guess + diff
  }
  guess
}

///|
pub fn add_days_iso_date(iso_date : String, delta_days : Int32) -> String {
  match parse_ymd(iso_date) {
    None => iso_date
    Some((y, m, d)) => {
      let base_ms = @plugin_kit.datetime_to_unix_ms(y, m, d)
      let target_ms = base_ms + delta_days.to_int64() * 86_400_000L
      @plugin_kit.format_date_utc(target_ms)
    }
  }
}

///|
pub fn diff_calendar_days(from_iso : String, to_iso : String) -> Int32 {
  let a = match parse_ymd(from_iso) {
    Some((y, m, d)) => @plugin_kit.datetime_to_unix_ms(y, m, d)
    None => return 0
  }
  let b = match parse_ymd(to_iso) {
    Some((y, m, d)) => @plugin_kit.datetime_to_unix_ms(y, m, d)
    None => return 0
  }
  ((b - a) / 86_400_000L).to_int()
}

///|
pub fn get_weekday_for_iso_date(iso_date : String) -> Int32 {
  match parse_ymd(iso_date) {
    Some((y, m, d)) => @plugin_kit.utc_weekday_from_ymd(y, m, d)
    None => 0
  }
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ExistingBookingInterval {
  id : String
  start_time : String
  end_time : String
  buffer_before_minutes : Int32
  buffer_after_minutes : Int32
  status : String
  event_type_id : String
}

///|
pub fn has_interval_conflict(
  cand_start_ms : Int64,
  cand_end_ms : Int64,
  cand_buf_before_min : Int32,
  cand_buf_after_min : Int32,
  existing : ExistingBookingInterval,
) -> Bool {
  if existing.status != "confirmed" {
    return false
  }
  let exist_start_ms = match @plugin_kit.parse_iso_to_ms(existing.start_time) {
    Some(v) => v
    None => return false
  }
  let exist_end_ms = match @plugin_kit.parse_iso_to_ms(existing.end_time) {
    Some(v) => v
    None => return false
  }
  let eb_before = if existing.buffer_before_minutes > 0 {
    existing.buffer_before_minutes.to_int64()
  } else {
    0L
  }
  let eb_after = if existing.buffer_after_minutes > 0 {
    existing.buffer_after_minutes.to_int64()
  } else {
    0L
  }
  let cb_before = if cand_buf_before_min > 0 {
    cand_buf_before_min.to_int64()
  } else {
    0L
  }
  let cb_after = if cand_buf_after_min > 0 {
    cand_buf_after_min.to_int64()
  } else {
    0L
  }

  let blocked_start = exist_start_ms - eb_before * 60_000L
  let blocked_end = exist_end_ms + eb_after * 60_000L
  let cand_window_start = cand_start_ms - cb_before * 60_000L
  let cand_window_end = cand_end_ms + cb_after * 60_000L

  let cand_hits_exist = cand_start_ms < blocked_end &&
    cand_end_ms > blocked_start
  let exist_hits_cand = exist_start_ms < cand_window_end &&
    exist_end_ms > cand_window_start
  cand_hits_exist || exist_hits_cand
}

///|
/// Pure conflict-free time-slot calculation engine for a single host on a given date.
pub fn compute_user_day_slots(
  date : String,
  timezone : String,
  duration_minutes : Int32,
  buffer_before_minutes : Int32,
  buffer_after_minutes : Int32,
  min_notice_hours : Int32,
  max_advance_days : Int32,
  daily_limit : Int32,
  weekly_hours : Map[String, Array[TimeRange]],
  exception : AvailabilityException?,
  existing_bookings : Array[ExistingBookingInterval],
  event_type_id~ : String = "",
  exclude_booking_id~ : String = "",
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Array[TimeSlot] {
  let tz = resolve_timezone(timezone)
  let today_iso = get_zoned_parts(now_ms, timezone=tz).iso_date
  let day_diff = diff_calendar_days(today_iso, date)
  if day_diff < 0 {
    return []
  }
  if max_advance_days > 0 && day_diff > max_advance_days {
    return []
  }

  if exception is Some(exc) && exc.is_unavailable {
    return []
  }

  let weekday = get_weekday_for_iso_date(date).to_string()
  let ranges : Array[TimeRange] = match exception {
    Some(exc) if !exc.is_unavailable && !exc.slots.is_empty() => exc.slots
    _ => weekly_hours.get(weekday).unwrap_or([])
  }
  if ranges.is_empty() {
    return []
  }

  let active_bookings : Array[ExistingBookingInterval] = []
  for b in existing_bookings {
    if b.status == "confirmed" &&
      (exclude_booking_id == "" || b.id != exclude_booking_id) {
      active_bookings.push(b)
    }
  }

  // Daily limit check
  if daily_limit > 0 {
    let mut day_cnt = 0
    for b in active_bookings {
      if event_type_id != "" &&
        b.event_type_id != "" &&
        b.event_type_id != event_type_id {
        continue
      }
      match @plugin_kit.parse_iso_to_ms(b.start_time) {
        Some(ms) => {
          let b_date = get_zoned_parts(ms, timezone=tz).iso_date
          if b_date == date {
            day_cnt += 1
          }
        }
        None => ()
      }
    }
    if day_cnt >= daily_limit {
      return []
    }
  }

  let duration = if duration_minutes < 5 { 5 } else { duration_minutes }
  let step = if duration <= 15 { 15 } else { 30 }
  let min_notice = if min_notice_hours > 0 {
    min_notice_hours.to_int64()
  } else {
    0L
  }
  let earliest_start_ms = now_ms + min_notice * 3_600_000L

  let slots : Array[TimeSlot] = []
  let seen_starts : Map[String, Bool] = Map([])

  for range in ranges {
    let start_min = match parse_time_to_minutes(range.start) {
      Some(v) => v
      None => continue
    }
    let end_min = match parse_time_to_minutes(range.end) {
      Some(v) => v
      None => continue
    }
    if end_min <= start_min {
      continue
    }
    let mut m = start_min
    while m + duration <= end_min {
      let start_label = format_minutes_to_hhmm(m)
      let end_label = format_minutes_to_hhmm(m + duration)
      let start_ms = zoned_local_to_utc_ms(date, start_label, timezone=tz) catch {
        _ => {
          m += step
          continue
        }
      }
      let end_ms = start_ms + duration.to_int64() * 60_000L
      if start_ms >= earliest_start_ms {
        let iso_start = @plugin_kit.format_iso_ms(start_ms)
        if !seen_starts.contains(iso_start) {
          let mut conflict = false
          for b in active_bookings {
            if has_interval_conflict(
              start_ms,
              end_ms,
              buffer_before_minutes,
              buffer_after_minutes,
              b,
            ) {
              conflict = true
              break
            }
          }
          if !conflict {
            seen_starts[iso_start] = true
            slots.push({
              start_time: iso_start,
              end_time: @plugin_kit.format_iso_ms(end_ms),
              label: start_label,
              end_label,
            })
          }
        }
      }
      m += step
    }
  }

  slots.sort_by((a, b) => a.start_time.compare(b.start_time))
  slots
}

///|
/// Round-Robin host selection: among available hosts, choose the one with fewest recent bookings;
/// ties broken deterministically by configured order.
pub fn pick_round_robin_host(
  hosts : Array[UserLite],
  available_host_ids : Map[Int32, Bool],
  recent_booking_counts : Map[Int32, Int32],
) -> UserLite? {
  let mut best : UserLite? = None
  let mut best_count : Int32 = 2_147_483_647
  for host in hosts {
    if !available_host_ids.contains(host.userid) {
      continue
    }
    let cnt = recent_booking_counts.get(host.userid).unwrap_or(0)
    if cnt < best_count {
      best = Some(host)
      best_count = cnt
    }
  }
  best
}

///|
fn escape_ics_text(raw : String) -> String {
  let buf = StringBuilder()
  let mut i = 0
  let len = raw.length()
  while i < len {
    let ch = raw[i]
    if ch == '\\' {
      buf.write_string("\\\\")
    } else if ch == '\r' {
      if i + 1 < len && raw[i + 1] == '\n' {
        i += 1
      }
      buf.write_string("\\n")
    } else if ch == '\n' {
      buf.write_string("\\n")
    } else if ch == ';' {
      buf.write_string("\\;")
    } else if ch == ',' {
      buf.write_string("\\,")
    } else {
      buf.write_char(ch.to_int().unsafe_to_char())
    }
    i += 1
  }
  buf.to_string()
}

///|
fn format_ics_utc(iso : String) -> String {
  let ms = @plugin_kit.parse_iso_to_ms(iso).unwrap_or(@plugin_kit.now_ms())
  let dt = @plugin_kit.unix_ms_to_datetime(ms)
  "\{pad4(dt.year)}\{pad2(dt.month)}\{pad2(dt.day)}T\{pad2(dt.hour)}\{pad2(dt.minute)}\{pad2(dt.second)}Z"
}

///|
pub fn meeting_type_label_zh(meeting_type : String) -> String {
  match meeting_type {
    "online" => "线上会议"
    "phone" => "电话沟通"
    _ => "线下面谈"
  }
}

///|
pub fn status_label_zh(status : String) -> String {
  match status {
    "confirmed" => "即将到来"
    "completed" => "已完成"
    "cancelled" => "已取消"
    _ => status
  }
}

///|
/// Generate standard RFC 5545 `.ics` calendar file content.
pub fn build_ics_content(
  booking : Booking,
  now_iso~ : String = @plugin_kit.now_iso(),
) -> String {
  let dt_stamp = format_ics_utc(now_iso)
  let dt_start = format_ics_utc(booking.start_time)
  let dt_end = format_ics_utc(booking.end_time)
  let summary = "\{booking.event_title} (\{booking.booking_code})"
  let meeting_label = meeting_type_label_zh(booking.meeting_type)

  let desc_parts : Array[String] = [
    "预约编号: \{booking.booking_code}",
    "接待人: \{booking.host_user_name}",
    "预约访客: \{booking.guest_name}",
    "会议方式: \{meeting_label}",
  ]
  if booking.meeting_location != "" {
    desc_parts.push("会议地址/链接: \{booking.meeting_location}")
  }
  if booking.guest_notes != "" {
    desc_parts.push("访客备注: \{booking.guest_notes}")
  }
  let desc = desc_parts.join("\n")
  let ics_status = if booking.status == "cancelled" {
    "CANCELLED"
  } else {
    "CONFIRMED"
  }
  let location = if booking.meeting_location != "" {
    booking.meeting_location
  } else {
    meeting_label
  }

  let lines : Array[String] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Bookings//Calendar \{APP_VERSION}//CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    "UID:\{booking.booking_code}@bookings.local",
    "DTSTAMP:\{dt_stamp}",
    "DTSTART:\{dt_start}",
    "DTEND:\{dt_end}",
    "SUMMARY:\{escape_ics_text(summary)}",
    "DESCRIPTION:\{escape_ics_text(desc)}",
    "LOCATION:\{escape_ics_text(location)}",
    "STATUS:\{ics_status}",
    "END:VEVENT",
    "END:VCALENDAR",
  ]
  lines.join("\r\n") + "\r\n"
}

///|
pub fn format_booking_time_range(
  start_iso : String,
  end_iso : String,
  timezone~ : String = DEFAULT_TIMEZONE,
) -> (String, String, String, String) {
  let s_ms = @plugin_kit.parse_iso_to_ms(start_iso).unwrap_or(0L)
  let e_ms = @plugin_kit.parse_iso_to_ms(end_iso).unwrap_or(0L)
  let s = get_zoned_parts(s_ms, timezone~)
  let e = get_zoned_parts(e_ms, timezone~)
  (s.iso_date, s.hhmm, e.hhmm, "\{s.iso_date} \{s.hhmm}-\{e.hhmm}")
}

///|
/// Build UTF-8 BOM RFC 4180 CSV export for bookings (for `?format=csv` compatibility).
pub fn build_bookings_csv(bookings : Array[Booking]) -> String {
  let header : Array[String] = [
    "预约编号",
    "预约类型",
    "状态",
    "预约日期",
    "时间段",
    "时长(分钟)",
    "时区",
    "会议方式",
    "会议地点/链接",
    "接待人",
    "访客姓名",
    "访客联系方式",
    "访客备注",
    "接待备注",
  ]
  let lines : Array[String] = [header.map(@plugin_kit.csv_escape).join(",")]
  for b in bookings {
    let (date, start_hhmm, end_hhmm, _) = format_booking_time_range(
      b.start_time,
      b.end_time,
      timezone=b.timezone,
    )
    let row : Array[String] = [
      b.booking_code,
      b.event_title,
      status_label_zh(b.status),
      date,
      "\{start_hhmm}-\{end_hhmm}",
      b.duration_minutes.to_string(),
      b.timezone,
      meeting_type_label_zh(b.meeting_type),
      b.meeting_location,
      b.host_user_name,
      b.guest_name,
      b.guest_contact,
      b.guest_notes,
      b.host_notes,
    ]
    lines.push(row.map(@plugin_kit.csv_escape).join(","))
  }
  "\u{FEFF}" + lines.join("\r\n")
}
