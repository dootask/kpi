///|
/// Date, timezone, shift-active matching, and rotation scheduling engine.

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
  if n < 10 {
    "000\{n}"
  } else if n < 100 {
    "00\{n}"
  } else if n < 1000 {
    "0\{n}"
  } else {
    n.to_string()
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
fn is_us_dst_utc(utc_ms : Int64, std_offset_min : Int32) -> Bool {
  let dt = @plugin_kit.unix_ms_to_datetime(utc_ms)
  let start_day = nth_weekday_of_month(dt.year, 3, 0, 2)
  let end_day = nth_weekday_of_month(dt.year, 11, 0, 1)
  let start_ms = @plugin_kit.datetime_to_unix_ms(
      dt.year,
      3,
      start_day,
      hour=2,
    ) -
    std_offset_min.to_int64() * 60_000L
  let end_ms = @plugin_kit.datetime_to_unix_ms(dt.year, 11, end_day, hour=2) -
    (std_offset_min + 60).to_int64() * 60_000L
  utc_ms >= start_ms && utc_ms < end_ms
}

///|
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
fn parse_explicit_tz_offset(tz : String) -> Int32? {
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
/// Return UTC offset in minutes for a timezone identifier at `utc_ms`.
/// Defaults to +480 (Asia/Shanghai / PRC) when unrecognized.
pub fn timezone_offset_minutes(tz : String, utc_ms : Int64) -> Int32 {
  let t = tz.trim().to_owned()
  match parse_explicit_tz_offset(t) {
    Some(off) => return off
    None => ()
  }
  match t {
    "UTC" | "Etc/UTC" | "GMT" | "Etc/GMT" => 0
    "PRC"
    | "Asia/Shanghai"
    | "Asia/Chongqing"
    | "Asia/Harbin"
    | "Asia/Hong_Kong"
    | "Asia/Taipei"
    | "Asia/Singapore"
    | "Asia/Macau"
    | "CST" => 480
    "Asia/Tokyo" | "Asia/Seoul" => 540
    "Asia/Bangkok" | "Asia/Ho_Chi_Minh" | "Asia/Jakarta" => 420
    "Asia/Kolkata" | "Asia/Calcutta" => 330
    "Asia/Dubai" => 240
    "Europe/London" => if is_eu_dst_utc(utc_ms) { 60 } else { 0 }
    "Europe/Berlin"
    | "Europe/Paris"
    | "Europe/Amsterdam"
    | "Europe/Zurich"
    | "Europe/Madrid"
    | "Europe/Rome" => if is_eu_dst_utc(utc_ms) { 120 } else { 60 }
    "America/New_York" | "America/Toronto" =>
      if is_us_dst_utc(utc_ms, -300) { -240 } else { -300 }
    "America/Chicago" =>
      if is_us_dst_utc(utc_ms, -360) { -300 } else { -360 }
    "America/Denver" =>
      if is_us_dst_utc(utc_ms, -420) { -360 } else { -420 }
    "America/Los_Angeles" | "America/Vancouver" =>
      if is_us_dst_utc(utc_ms, -480) { -420 } else { -480 }
    "Australia/Sydney" | "Australia/Melbourne" =>
      if is_au_dst_utc(utc_ms) { 660 } else { 600 }
    _ => 480
  }
}

///|
pub(all) struct ZonedParts {
  year : Int32
  month : Int32
  day : Int32
  hour : Int32
  minute : Int32
  second : Int32
  ymd : String
  hm : String
  weekday_iso : Int32 // 1 = Mon .. 7 = Sun
}

///|
pub fn get_zoned_parts(
  utc_ms : Int64,
  timezone~ : String = DEFAULT_TIMEZONE,
) -> ZonedParts {
  let off_min = timezone_offset_minutes(timezone, utc_ms)
  let shifted = utc_ms + off_min.to_int64() * 60_000L
  let dt = @plugin_kit.unix_ms_to_datetime(shifted)
  let ymd = "\{pad4(dt.year)}-\{pad2(dt.month)}-\{pad2(dt.day)}"
  let hm = "\{pad2(dt.hour)}:\{pad2(dt.minute)}"
  let weekday_iso = if dt.weekday == 0 { 7 } else { dt.weekday }
  {
    year: dt.year,
    month: dt.month,
    day: dt.day,
    hour: dt.hour,
    minute: dt.minute,
    second: dt.second,
    ymd,
    hm,
    weekday_iso,
  }
}

///|
pub fn parse_ymd(value : String) -> (Int32, Int32, Int32)? {
  let s = value.trim().to_owned()
  if s.length() != 10 || s[4] != '-' || s[7] != '-' {
    return None
  }
  let y = @string.parse_int(s[0:4].to_owned()) catch { _ => return None }
  let m = @string.parse_int(s[5:7].to_owned()) catch { _ => return None }
  let d = @string.parse_int(s[8:10].to_owned()) catch { _ => return None }
  if y < 1970 || y > 2999 || m < 1 || m > 12 {
    return None
  }
  let dim = days_in_month(y, m)
  if d < 1 || d > dim {
    return None
  }
  Some((y, m, d))
}

///|
pub fn is_valid_ymd(value : String) -> Bool {
  parse_ymd(value) is Some(_)
}

///|
pub fn is_valid_time_str(value : String) -> Bool {
  let s = value.trim().to_owned()
  if s == "24:00" {
    return true
  }
  if s.length() != 5 || s[2] != ':' {
    return false
  }
  let h = @string.parse_int(s[0:2].to_owned()) catch { _ => return false }
  let m = @string.parse_int(s[3:5].to_owned()) catch { _ => return false }
  h >= 0 && h <= 23 && m >= 0 && m <= 59
}

///|
pub fn parse_time_to_minutes(value : String) -> Int32 {
  let s = value.trim().to_owned()
  if s == "24:00" {
    return 1440
  }
  if s.length() != 5 || s[2] != ':' {
    return 0
  }
  let h = @string.parse_int(s[0:2].to_owned()) catch { _ => return 0 }
  let m = @string.parse_int(s[3:5].to_owned()) catch { _ => return 0 }
  h * 60 + m
}

///|
pub fn add_days_ymd(ymd : String, delta : Int32) -> String {
  match parse_ymd(ymd) {
    None => ymd
    Some((y, m, d)) => {
      let base_ms = @plugin_kit.datetime_to_unix_ms(y, m, d)
      let next_ms = base_ms + delta.to_int64() * 86_400_000L
      let dt = @plugin_kit.unix_ms_to_datetime(next_ms)
      "\{pad4(dt.year)}-\{pad2(dt.month)}-\{pad2(dt.day)}"
    }
  }
}

///|
/// ISO weekday: 1 = Monday .. 7 = Sunday
pub fn get_iso_weekday(ymd : String) -> Int32 {
  match parse_ymd(ymd) {
    None => 1
    Some((y, m, d)) => {
      let wd = @plugin_kit.utc_weekday_from_ymd(y, m, d) // 0=Sun..6=Sat
      if wd == 0 { 7 } else { wd }
    }
  }
}

///|
pub fn is_weekend_ymd(ymd : String) -> Bool {
  let wd = get_iso_weekday(ymd)
  wd == 6 || wd == 7
}

///|
pub fn get_week_start(ymd : String) -> String {
  let wd = get_iso_weekday(ymd)
  add_days_ymd(ymd, -(wd - 1))
}

///|
pub fn list_date_range(
  start_ymd : String,
  end_ymd : String,
  max_days~ : Int32 = 366,
) -> Array[String] {
  if !is_valid_ymd(start_ymd) || !is_valid_ymd(end_ymd) || start_ymd > end_ymd {
    return []
  }
  let out : Array[String] = []
  let mut cur = start_ymd
  while cur <= end_ymd && out.length() < max_days {
    out.push(cur)
    cur = add_days_ymd(cur, 1)
  }
  out
}

///|
pub fn today_ymd(
  now_ms~ : Int64 = @plugin_kit.now_ms(),
  timezone~ : String = DEFAULT_TIMEZONE,
) -> String {
  get_zoned_parts(now_ms, timezone~).ymd
}

///|
/// Parse an `at` query parameter (ISO 8601 with Z / ±HH:MM, or local `YYYY-MM-DD[T ]HH:MM(:SS)?`).
pub fn parse_at_param(
  raw : String,
  timezone~ : String = DEFAULT_TIMEZONE,
) -> Int64? {
  let s = raw.trim().to_owned()
  if s == "" {
    return None
  }
  // Try standard ISO parser first (handles Z and explicit ±HH:MM offsets)
  match @plugin_kit.parse_iso_to_ms(s) {
    Some(ms) => return Some(ms)
    None => ()
  }
  // Fallback: handle naive local datetime "YYYY-MM-DDTHH:MM" or "YYYY-MM-DD HH:MM:SS"
  if s.length() >= 16 && (s[10] == 'T' || s[10] == ' ') {
    let date_part = s[0:10].to_owned()
    match parse_ymd(date_part) {
      None => return None
      Some((y, m, d)) => {
        let time_part = s[11:].to_owned()
        if time_part.length() < 5 || time_part[2] != ':' {
          return None
        }
        let hh = @string.parse_int(time_part[0:2].to_owned()) catch {
          _ => return None
        }
        let mm = @string.parse_int(time_part[3:5].to_owned()) catch {
          _ => return None
        }
        let mut ss : Int32 = 0
        if time_part.length() >= 8 && time_part[5] == ':' {
          ss = @string.parse_int(time_part[6:8].to_owned()) catch {
            _ => return None
          }
        }
        if hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59 {
          return None
        }
        let naive_ms = @plugin_kit.datetime_to_unix_ms(
          y,
          m,
          d,
          hour=hh,
          minute=mm,
          second=ss,
        )
        let off = timezone_offset_minutes(timezone, naive_ms)
        return Some(naive_ms - off.to_int64() * 60_000L)
      }
    }
  }
  None
}

///|
/// Check whether a shift (start_time..end_time) assigned on `duty_date` is active at `(now_ymd, now_min)`.
/// Supports full-day (00:00-24:00), daytime (09:00-18:00), and overnight cross-midnight (22:00-08:00).
pub fn is_shift_active_at(
  duty_date : String,
  start_time : String,
  end_time : String,
  now_ymd : String,
  now_min : Int32,
) -> Bool {
  let start_min = parse_time_to_minutes(start_time)
  let end_min = parse_time_to_minutes(end_time)

  // Full day (00:00 - 24:00 or equal start/end)
  if (start_min == 0 && end_min == 1440) || start_min == end_min {
    return now_ymd == duty_date
  }

  // Same-day shift
  if start_min < end_min {
    if now_ymd != duty_date {
      return false
    }
    return now_min >= start_min && now_min < end_min
  }

  // Overnight cross-midnight shift (e.g. 22:00 - 08:00)
  if now_ymd == duty_date && now_min >= start_min {
    return true
  }
  let next_date = add_days_ymd(duty_date, 1)
  if now_ymd == next_date && now_min < end_min {
    return true
  }
  false
}

///|
/// Generate a rotation plan for a schedule group over [start_date, end_date].
/// Matches 0.1.0 `rotation.ts` logic identically:
/// - `daily`: advances member index on every eligible day (and per shift when multiple shifts exist)
/// - `weekly`: keeps the same member per shift throughout a natural Mon..Sun week, advancing each week
/// - `skip_weekends`: skips Saturday & Sunday completely
/// - `has_backup`: picks the next member in rotation as backup (if >= 2 members)
pub fn generate_rotation_preview(
  schedule : ScheduleGroup,
  start_date : String,
  end_date : String,
  start_member_index~ : Int32 = 0,
  mode~ : String = "fill_empty",
  existing_map~ : Map[String, DutyAssignment] = Map([]),
) -> Array[AutoGeneratePreviewItem] {
  let members = schedule.members.copy()
  members.sort_by((a, b) => a.sort_order.compare(b.sort_order))
  let shifts = schedule.shifts.copy()
  shifts.sort_by((a, b) => a.sort_order.compare(b.sort_order))

  if members.length() == 0 || shifts.length() == 0 {
    return []
  }

  let dates = list_date_range(start_date, end_date, max_days=180)
  let items : Array[AutoGeneratePreviewItem] = []
  let m_len = members.length()
  let base_idx = ((start_member_index % m_len) + m_len) % m_len

  let mut eligible_day_idx : Int32 = 0
  let mut last_week_start = ""
  let mut week_idx : Int32 = -1

  for date in dates {
    if schedule.skip_weekends && is_weekend_ymd(date) {
      continue
    }

    let ws = get_week_start(date)
    if ws != last_week_start {
      last_week_start = ws
      week_idx += 1
    }

    for s_idx in 0..<shifts.length() {
      let shift = shifts[s_idx]
      let step = if schedule.rotation_type == "weekly" {
        week_idx + s_idx
      } else {
        eligible_day_idx * shifts.length() + s_idx
      }
      let primary_idx = (base_idx + step) % m_len
      let primary = members[primary_idx]

      let (backup_uid, backup_name, backup_avatar) : (Int32?, String, String) = if schedule.has_backup &&
        m_len >= 2 {
        let backup = members[(primary_idx + 1) % m_len]
        (Some(backup.userid), backup.user_name, backup.user_avatar)
      } else {
        (None, "", "")
      }

      let key = "\{shift.id}:\{date}"
      let existing = existing_map.get(key)
      let (action, existing_primary_name) = match existing {
        Some(ex) =>
          (
            if mode == "overwrite" { "overwrite" } else { "skip" },
            Some(ex.primary_name),
          )
        None => ("create", None)
      }

      items.push({
        schedule_id: schedule.id,
        shift_id: shift.id,
        shift_name: shift.name,
        start_time: shift.start_time,
        end_time: shift.end_time,
        duty_date: date,
        primary_userid: primary.userid,
        primary_name: primary.user_name,
        primary_avatar: primary.user_avatar,
        backup_userid: backup_uid,
        backup_name,
        backup_avatar,
        action,
        existing_primary_name,
      })
    }

    eligible_day_idx += 1
  }

  items
}

///|
/// Resolve currently active on-call responders for one or more schedules at `now_ms`.
/// Handles full-day, daytime, and overnight cross-midnight shifts assigned yesterday.
pub fn resolve_current_oncall(
  schedules : Array[ScheduleGroup],
  assignments : Array[DutyAssignment],
  now_ms~ : Int64 = @plugin_kit.now_ms(),
  timezone~ : String = DEFAULT_TIMEZONE,
) -> Array[CurrentOncallEntry] {
  let parts = get_zoned_parts(now_ms, timezone~)
  let today = parts.ymd
  let now_min = parts.hour * 60 + parts.minute
  let results : Array[CurrentOncallEntry] = []

  for schedule in schedules {
    if !schedule.active {
      continue
    }
    let shift_by_id : Map[String, ShiftTemplate] = Map([])
    for s in schedule.shifts {
      shift_by_id[s.id] = s
    }

    let active_matches : Array[DutyAssignment] = []
    for a in assignments {
      if a.schedule_id != schedule.id {
        continue
      }
      let shift = shift_by_id.get(a.shift_id)
      let st = if a.start_time != "" {
        a.start_time
      } else {
        match shift {
          Some(sh) => sh.start_time
          None => "00:00"
        }
      }
      let et = if a.end_time != "" {
        a.end_time
      } else {
        match shift {
          Some(sh) => sh.end_time
          None => "24:00"
        }
      }
      if is_shift_active_at(a.duty_date, st, et, today, now_min) {
        active_matches.push(a)
      }
    }

    if active_matches.length() > 0 {
      active_matches.sort_by((a, b) => {
        let sa_str = if a.start_time != "" {
          a.start_time
        } else {
          match shift_by_id.get(a.shift_id) {
            Some(sh) => sh.start_time
            None => "00:00"
          }
        }
        let sb_str = if b.start_time != "" {
          b.start_time
        } else {
          match shift_by_id.get(b.shift_id) {
            Some(sh) => sh.start_time
            None => "00:00"
          }
        }
        parse_time_to_minutes(sa_str).compare(parse_time_to_minutes(sb_str))
      })

      for m in active_matches {
        let shift = shift_by_id.get(m.shift_id)
        let s_name = if m.shift_name != "" {
          m.shift_name
        } else {
          match shift {
            Some(sh) => sh.name
            None => "值班"
          }
        }
        let s_start = if m.start_time != "" {
          m.start_time
        } else {
          match shift {
            Some(sh) => sh.start_time
            None => "00:00"
          }
        }
        let s_end = if m.end_time != "" {
          m.end_time
        } else {
          match shift {
            Some(sh) => sh.end_time
            None => "24:00"
          }
        }
        let backup : CurrentOncallPerson? = match m.backup_userid {
          Some(buid) if buid > 0 =>
            Some({ userid: buid, name: m.backup_name, avatar: m.backup_avatar })
          _ => None
        }
        results.push({
          schedule_id: schedule.id,
          schedule_slug: schedule.slug,
          schedule_name: schedule.name,
          schedule_color: schedule.color,
          duty_date: m.duty_date,
          shift_id: m.shift_id,
          shift_name: s_name,
          start_time: s_start,
          end_time: s_end,
          assignment_id: Some(m.id),
          primary: Some({
            userid: m.primary_userid,
            name: m.primary_name,
            avatar: m.primary_avatar,
          }),
          backup,
          note: m.note,
        })
      }
      continue
    }

    // No shift active at exact minute -> placeholder entry for the schedule
    let (f_id, f_name, f_start, f_end) = if schedule.shifts.length() > 0 {
      let sh = schedule.shifts[0]
      (sh.id, sh.name, sh.start_time, sh.end_time)
    } else {
      ("", "", "", "")
    }
    results.push({
      schedule_id: schedule.id,
      schedule_slug: schedule.slug,
      schedule_name: schedule.name,
      schedule_color: schedule.color,
      duty_date: today,
      shift_id: f_id,
      shift_name: f_name,
      start_time: f_start,
      end_time: f_end,
      assignment_id: None,
      primary: None,
      backup: None,
      note: "",
    })
  }

  results
}
