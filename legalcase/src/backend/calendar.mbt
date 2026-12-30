///|
/// Statutory calendar & deadline computation engine.
/// Supports YYYY-MM-DD parsing, leap years, weekday detection, holiday skipping,
/// statutory roll-forward to next working day, and grace-period calculation.

///|
pub fn is_leap_year(year : Int32) -> Bool {
  (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

///|
pub fn days_in_month(year : Int32, month : Int32) -> Int32 {
  match month {
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    4 | 6 | 9 | 11 => 30
    2 => if is_leap_year(year) { 29 } else { 28 }
    _ => 30
  }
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
fn pad4(n : Int32) -> String {
  let s = n.to_string()
  if s.length() == 1 {
    "000" + s
  } else if s.length() == 2 {
    "00" + s
  } else if s.length() == 3 {
    "0" + s
  } else {
    s
  }
}

///|
pub fn format_ymd(year : Int32, month : Int32, day : Int32) -> String {
  "\{pad4(year)}-\{pad2(month)}-\{pad2(day)}"
}

///|
pub fn parse_ymd(raw : String) -> (Int32, Int32, Int32)? {
  let s = raw.trim().to_owned()
  let date_part = if s.length() >= 10 { s[:10].to_owned() } else { s }
  if date_part.length() != 10 {
    return None
  }
  if date_part[4] != '-' || date_part[7] != '-' {
    return None
  }
  let y = @string.parse_int(date_part[:4].to_owned()) catch { _ => return None }
  let m = @string.parse_int(date_part[5:7].to_owned()) catch { _ => return None }
  let d = @string.parse_int(date_part[8:10].to_owned()) catch { _ => return None }
  if y < 1970 || y > 2199 || m < 1 || m > 12 {
    return None
  }
  let dim = days_in_month(y, m)
  if d < 1 || d > dim {
    return None
  }
  Some((y, m, d))
}

///|
pub fn add_calendar_days(date_str : String, delta : Int32) -> String? {
  match parse_ymd(date_str) {
    None => None
    Some((y, m, d)) => {
      let base_sec = @plugin_kit.datetime_to_unix_sec(y, m, d)
      let next_sec = base_sec + delta.to_int64() * 86_400L
      let dt = @plugin_kit.unix_sec_to_datetime(next_sec)
      Some(format_ymd(dt.year, dt.month, dt.day))
    }
  }
}

///|
/// Returns 0 = Sunday, 1 = Monday, ..., 6 = Saturday.
pub fn ymd_weekday(date_str : String) -> Int32? {
  match parse_ymd(date_str) {
    None => None
    Some((y, m, d)) => Some(@plugin_kit.utc_weekday_from_ymd(y, m, d))
  }
}

///|
pub fn is_weekend_ymd(date_str : String) -> Bool {
  match ymd_weekday(date_str) {
    Some(wd) => wd == 0 || wd == 6
    None => false
  }
}

///|
pub fn is_non_working_day(
  date_str : String,
  holidays : Map[String, String],
) -> Bool {
  is_weekend_ymd(date_str) || holidays.contains(date_str)
}

///|
/// Calculate statutory deadline date according to configured legal calendar:
/// - `CN_STATUTORY` / `HK_STATUTORY` / `US_FEDERAL`:
///   Counts calendar days (`base_date + statutory_days`), and per PRC Civil Procedure Law Art. 85 /
///   standard statutory computation rules, if the final day falls on a weekend or configured
///   statutory holiday, rolls forward to the first subsequent working day!
/// - `WORKING_DAYS`:
///   Advances `statutory_days` actual working days (skipping every weekend and holiday).
/// - `CALENDAR_DAYS`:
///   Raw calendar day offset without holiday shifting.
pub fn compute_statutory_due_date(
  base_date : String,
  statutory_days : Int32,
  calendar_code : String,
  holidays : Map[String, String],
) -> String? {
  if parse_ymd(base_date) is None {
    return None
  }
  let code = calendar_code.trim().to_owned().to_upper()
  if statutory_days <= 0 {
    let mut cur = base_date[:10].to_owned()
    if code == "CN_STATUTORY" || code == "HK_STATUTORY" || code == "US_FEDERAL" {
      let mut steps = 0
      while is_non_working_day(cur, holidays) && steps < 30 {
        cur = match add_calendar_days(cur, 1) {
          Some(n) => n
          None => break
        }
        steps += 1
      }
    }
    return Some(cur)
  }
  if code == "WORKING_DAYS" {
    let mut cur = base_date[:10].to_owned()
    let mut remaining = statutory_days
    let mut steps = 0
    while remaining > 0 && steps < 2000 {
      cur = match add_calendar_days(cur, 1) {
        Some(n) => n
        None => return None
      }
      if !is_non_working_day(cur, holidays) {
        remaining -= 1
      }
      steps += 1
    }
    return Some(cur)
  }
  let raw_due = match add_calendar_days(base_date, statutory_days) {
    Some(d) => d
    None => return None
  }
  if code == "CALENDAR_DAYS" {
    return Some(raw_due)
  }
  // Statutory calendar (CN_STATUTORY, HK_STATUTORY, US_FEDERAL):
  // If due date lands on a statutory holiday or weekend, extend to first working day.
  let mut cur = raw_due
  let mut steps = 0
  while is_non_working_day(cur, holidays) && steps < 30 {
    cur = match add_calendar_days(cur, 1) {
      Some(n) => n
      None => break
    }
    steps += 1
  }
  Some(cur)
}

///|
pub fn compute_effective_due_date(
  due_date : String,
  grace_days : Int32,
  calendar_code : String,
  holidays : Map[String, String],
) -> String {
  if grace_days <= 0 {
    return due_date
  }
  match add_calendar_days(due_date, grace_days) {
    None => due_date
    Some(raw) => {
      let code = calendar_code.trim().to_owned().to_upper()
      if code == "CALENDAR_DAYS" {
        return raw
      }
      let mut cur = raw
      let mut steps = 0
      while is_non_working_day(cur, holidays) && steps < 30 {
        cur = match add_calendar_days(cur, 1) {
          Some(n) => n
          None => break
        }
        steps += 1
      }
      cur
    }
  }
}

///|
pub fn today_utc_ymd() -> String {
  @plugin_kit.format_date_utc(@plugin_kit.now_sec())
}
