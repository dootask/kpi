///|
/// Date/time calculations, store timezone offsets, midnight-crossing shift splitting,
/// interval overlap checks, and minimum-rest calculations.

///|
pub struct ShiftInterval {
  work_date : String
  next_date : String
  start_time : String
  end_time : String
  crosses_midnight : Bool
  start_ts_ms : Int64
  end_ts_ms : Int64
  gross_minutes : Int32
  net_minutes : Int32
  same_day_hours_tenths : Int32
  next_day_hours_tenths : Int32
}

///|
pub fn tz_offset_minutes(tz : String) -> Int32 {
  let s = tz.trim().to_owned()
  match s {
    "Asia/Shanghai"
    | "Asia/Chongqing"
    | "Asia/Hong_Kong"
    | "Asia/Taipei"
    | "Asia/Singapore"
    | "PRC"
    | "CST" => 480
    "Asia/Tokyo" | "Asia/Seoul" => 540
    "Asia/Bangkok" | "Asia/Ho_Chi_Minh" => 420
    "Asia/Dubai" => 240
    "Europe/London" | "UTC" | "GMT" => 0
    "Europe/Berlin" | "Europe/Paris" => 60
    "America/New_York" => -300
    "America/Chicago" => -360
    "America/Los_Angeles" => -480
    _ => {
      // Try parsing +HH:MM or -HH:MM
      if (s.has_prefix("+") || s.has_prefix("-")) && s.length() >= 6 {
        let sign = if s[0] == '-' { -1 } else { 1 }
        let hh = @string.parse_int(s[1:3].to_owned()) catch { _ => 8 }
        let mm = @string.parse_int(s[4:6].to_owned()) catch { _ => 0 }
        return sign * (hh * 60 + mm)
      }
      480
    }
  }
}

///|
pub fn parse_ymd(raw : String) -> (Int32, Int32, Int32)? {
  let s = raw.trim().to_owned()
  if s.length() != 10 || s[4] != '-' || s[7] != '-' {
    return None
  }
  let y = @string.parse_int(s[0:4].to_owned()) catch { _ => return None }
  let m = @string.parse_int(s[5:7].to_owned()) catch { _ => return None }
  let d = @string.parse_int(s[8:10].to_owned()) catch { _ => return None }
  if y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31 {
    return None
  }
  Some((y, m, d))
}

///|
pub fn parse_hhmm(raw : String) -> Int32? {
  let s = raw.trim().to_owned()
  if s.length() != 5 || s[2] != ':' {
    return None
  }
  let h = @string.parse_int(s[0:2].to_owned()) catch { _ => return None }
  let m = @string.parse_int(s[3:5].to_owned()) catch { _ => return None }
  if h < 0 || h > 23 || m < 0 || m > 59 {
    return None
  }
  Some(h * 60 + m)
}

///|
fn pad2(n : Int32) -> String {
  if n < 10 {
    "0" + n.to_string()
  } else {
    n.to_string()
  }
}

///|
pub fn format_ymd(y : Int32, m : Int32, d : Int32) -> String {
  "\{y}-\{pad2(m)}-\{pad2(d)}"
}

///|
pub fn add_days_ymd(ymd : String, delta_days : Int32) -> String {
  match parse_ymd(ymd) {
    None => ymd
    Some((y, m, d)) => {
      let base_sec = @plugin_kit.datetime_to_unix_sec(y, m, d, hour=12)
      let target_sec = base_sec + delta_days.to_int64() * 86_400L
      let dt = @plugin_kit.unix_sec_to_datetime(target_sec)
      format_ymd(dt.year, dt.month, dt.day)
    }
  }
}

///|
/// ISO weekday: 1 = Monday .. 7 = Sunday
pub fn iso_weekday_of_ymd(ymd : String) -> Int32 {
  match parse_ymd(ymd) {
    None => 1
    Some((y, m, d)) => {
      // 1970-01-01 was Thursday (4)
      let sec = @plugin_kit.datetime_to_unix_sec(y, m, d, hour=0)
      let days = sec / 86_400L
      let rem = ((days + 3L) % 7L + 7L) % 7L
      rem.to_int() + 1
    }
  }
}

///|
pub fn week_dates_from(week_start : String) -> Array[String] {
  let out : Array[String] = []
  for i in 0..<7 {
    out.push(add_days_ymd(week_start, i))
  }
  out
}

///|
pub fn day_mask_includes(day_mask : String, iso_dow : Int32) -> Bool {
  let trimmed = day_mask.trim().to_owned()
  if trimmed == "" || trimmed == "*" || trimmed == "1,2,3,4,5,6,7" {
    return true
  }
  let target = iso_dow.to_string()
  for part in trimmed.split(",") {
    if part.trim().to_owned() == target {
      return true
    }
  }
  false
}

///|
/// Computes UTC epoch timestamps and store-timezone daily split hours (in 0.1h units)
/// for a shift starting on `work_date` from `start_time` to `end_time`.
/// When `end_time <= start_time`, the shift crosses midnight and hours are split
/// between `work_date` (up to 24:00 local) and `next_date` (from 00:00 local).
pub fn compute_shift_interval(
  work_date : String,
  start_time : String,
  end_time : String,
  break_minutes : Int32,
  timezone : String,
) -> ShiftInterval raise @plugin_kit.ApiFail {
  let (y, m, d) = match parse_ymd(work_date) {
    Some(v) => v
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_DATE",
        "排班日期格式无效（应为 YYYY-MM-DD）",
      )
  }
  let start_min = match parse_hhmm(start_time) {
    Some(v) => v
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_TIME",
        "开始时间格式无效（应为 HH:MM）",
      )
  }
  let end_min = match parse_hhmm(end_time) {
    Some(v) => v
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_TIME",
        "结束时间格式无效（应为 HH:MM）",
      )
  }
  let crosses_midnight = end_min <= start_min
  let gross_minutes = if crosses_midnight {
    1440 - start_min + end_min
  } else {
    end_min - start_min
  }
  if gross_minutes <= 0 || gross_minutes > 1440 {
    raise @plugin_kit.BadRequest("INVALID_SHIFT_DURATION", "班次时长无效")
  }
  let safe_break = if break_minutes < 0 {
    0
  } else if break_minutes >= gross_minutes {
    0
  } else {
    break_minutes
  }
  let net_minutes = gross_minutes - safe_break
  let tz_off_ms = tz_offset_minutes(timezone).to_int64() * 60_000L
  let local_midnight_utc_ms = @plugin_kit.datetime_to_unix_ms(y, m, d) -
    tz_off_ms
  let start_ts_ms = local_midnight_utc_ms + start_min.to_int64() * 60_000L
  let end_ts_ms = start_ts_ms + gross_minutes.to_int64() * 60_000L
  let next_date = add_days_ymd(work_date, 1)

  // Split net hours across work_date and next_date in store timezone
  let total_tenths = (net_minutes * 10 + 30) / 60
  let (same_tenths, next_tenths) = if !crosses_midnight {
    (total_tenths, 0)
  } else {
    let raw_day1 = 1440 - start_min
    let raw_day2 = end_min
    // Proportionally deduct break across segments
    let break_day1 = if gross_minutes > 0 {
      (safe_break * raw_day1 + gross_minutes / 2) / gross_minutes
    } else {
      0
    }
    let break_day2 = safe_break - break_day1
    let net_day1 = if raw_day1 > break_day1 { raw_day1 - break_day1 } else { 0 }
    let net_day2 = if raw_day2 > break_day2 { raw_day2 - break_day2 } else { 0 }
    let d1_tenths = (net_day1 * 10 + 30) / 60
    let d2_tenths = if total_tenths >= d1_tenths {
      total_tenths - d1_tenths
    } else {
      (net_day2 * 10 + 30) / 60
    }
    (d1_tenths, d2_tenths)
  }

  {
    work_date,
    next_date,
    start_time: start_time.trim().to_owned(),
    end_time: end_time.trim().to_owned(),
    crosses_midnight,
    start_ts_ms,
    end_ts_ms,
    gross_minutes,
    net_minutes,
    same_day_hours_tenths: same_tenths,
    next_day_hours_tenths: next_tenths,
  }
}

///|
/// Half-open interval overlap: [a_start, a_end) intersects [b_start, b_end)
pub fn intervals_overlap(
  a_start : Int64,
  a_end : Int64,
  b_start : Int64,
  b_end : Int64,
) -> Bool {
  a_start < b_end && b_start < a_end
}

///|
/// Returns non-negative rest gap in minutes between two non-overlapping shifts,
/// or -1 if overlapping.
pub fn rest_gap_minutes(
  a_start : Int64,
  a_end : Int64,
  b_start : Int64,
  b_end : Int64,
) -> Int64 {
  if intervals_overlap(a_start, a_end, b_start, b_end) {
    return -1L
  }
  if b_start >= a_end {
    (b_start - a_end) / 60_000L
  } else {
    (a_start - b_end) / 60_000L
  }
}

///|
/// Check if an availability time window overlaps a shift on the same day.
/// Empty start_time/end_time on availability means all day (00:00 - 24:00).
pub fn availability_blocks_shift(
  avail_day_of_week : Int32,
  avail_specific_date : String,
  avail_start_time : String,
  avail_end_time : String,
  work_date : String,
  shift_start_time : String,
  shift_end_time : String,
) -> Bool {
  let dow = iso_weekday_of_ymd(work_date)
  let date_matches = if avail_specific_date.trim().to_owned() != "" {
    avail_specific_date.trim().to_owned() == work_date
  } else {
    avail_day_of_week == dow
  }
  if !date_matches {
    return false
  }
  let a_s = avail_start_time.trim().to_owned()
  let a_e = avail_end_time.trim().to_owned()
  if a_s == "" || a_e == "" || (a_s == "00:00" && a_e == "23:59") {
    return true
  }
  let as_min = parse_hhmm(a_s).unwrap_or(0)
  let ae_min = parse_hhmm(a_e).unwrap_or(1440)
  let ss_min = parse_hhmm(shift_start_time).unwrap_or(0)
  let se_raw = parse_hhmm(shift_end_time).unwrap_or(1440)
  let se_min = if se_raw <= ss_min { 1440 } else { se_raw }
  as_min < se_min && ss_min < ae_min
}
