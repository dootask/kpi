///|
/// Date/timezone helpers, natural Monday-Sunday week computation, hours rounding,
/// workload/budget classification, department approver routing, and smart task ranking.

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
pub fn timezone_offset_minutes(tz : String) -> Int32 {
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
    "America/New_York" | "America/Toronto" => -300
    "America/Los_Angeles" | "America/Vancouver" => -480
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
  let off_min = timezone_offset_minutes(timezone)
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
pub fn today_ymd(
  now_ms~ : Int64 = @plugin_kit.now_ms(),
  timezone~ : String = DEFAULT_TIMEZONE,
) -> String {
  get_zoned_parts(now_ms, timezone~).ymd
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
pub fn is_valid_hhmm(value : String) -> Bool {
  let s = value.trim().to_owned()
  if s.length() != 5 || s[2] != ':' {
    return false
  }
  let h = @string.parse_int(s[0:2].to_owned()) catch { _ => return false }
  let m = @string.parse_int(s[3:5].to_owned()) catch { _ => return false }
  h >= 0 && h <= 23 && m >= 0 && m <= 59
}

///|
pub fn add_days_ymd(ymd : String, days : Int32) -> String {
  match parse_ymd(ymd) {
    None => ymd
    Some((y, m, d)) => {
      let base_sec = @plugin_kit.datetime_to_unix_sec(y, m, d, hour=12)
      let target_sec = base_sec + days.to_int64() * 86_400L
      let dt = @plugin_kit.unix_sec_to_datetime(target_sec)
      "\{pad4(dt.year)}-\{pad2(dt.month)}-\{pad2(dt.day)}"
    }
  }
}

///|
/// Return the Monday YYYY-MM-DD of the natural week (Mon..Sun) containing `ymd`.
pub fn get_week_start(
  ymd : String,
  timezone~ : String = DEFAULT_TIMEZONE,
) -> String {
  match parse_ymd(ymd) {
    None => get_week_start(today_ymd(timezone~), timezone~)
    Some((y, m, d)) => {
      // utc_weekday_from_ymd: 0=Sun, 1=Mon, ..., 6=Sat
      let wd = @plugin_kit.utc_weekday_from_ymd(y, m, d)
      let diff = if wd == 0 { -6 } else { 1 - wd }
      add_days_ymd("\{pad4(y)}-\{pad2(m)}-\{pad2(d)}", diff)
    }
  }
}

///|
pub fn get_week_days(week_start_input : String) -> Array[String] {
  let monday = get_week_start(week_start_input)
  let out : Array[String] = []
  for i in 0..<7 {
    out.push(add_days_ymd(monday, i))
  }
  out
}

///|
pub fn get_week_end(week_start_input : String) -> String {
  add_days_ymd(get_week_start(week_start_input), 6)
}

///|
pub fn get_month_range(
  now_ms~ : Int64 = @plugin_kit.now_ms(),
  timezone~ : String = DEFAULT_TIMEZONE,
) -> (String, String) {
  let p = get_zoned_parts(now_ms, timezone~)
  let dim = days_in_month(p.year, p.month)
  (
    "\{pad4(p.year)}-\{pad2(p.month)}-01",
    "\{pad4(p.year)}-\{pad2(p.month)}-\{pad2(dim)}",
  )
}

///|
pub fn get_last_30_days_range(
  now_ms~ : Int64 = @plugin_kit.now_ms(),
  timezone~ : String = DEFAULT_TIMEZONE,
) -> (String, String) {
  let end = today_ymd(now_ms~, timezone~)
  let start = add_days_ymd(end, -29)
  (start, end)
}

///|
pub fn round2(v : Double) -> Double {
  if v >= 0.0 {
    ((v * 100.0 + 0.5).to_int64()).to_double() / 100.0
  } else {
    ((v * 100.0 - 0.5).to_int64()).to_double() / 100.0
  }
}

///|
pub fn round1(v : Double) -> Double {
  if v >= 0.0 {
    ((v * 10.0 + 0.5).to_int64()).to_double() / 10.0
  } else {
    ((v * 10.0 - 0.5).to_int64()).to_double() / 10.0
  }
}

///|
/// Normalize hours to 2 decimal places, clamped to [0, 24].
pub fn round_hours(hours : Double) -> Double {
  if hours.is_nan() || hours.is_inf() || hours <= 0.0 {
    return 0.0
  }
  let clamped = if hours > 24.0 { 24.0 } else { hours }
  round2(clamped)
}

///|
/// Convert elapsed seconds to hours rounded to 0.25h (15 min) increments, min 0.25h, max 24h.
pub fn seconds_to_billable_hours(elapsed_seconds : Int64) -> Double {
  if elapsed_seconds <= 0L {
    return 0.25
  }
  let raw_hours = elapsed_seconds.to_double() / 3600.0
  let quarters_raw = (raw_hours * 4.0 + 0.5).to_int()
  let quarters = if quarters_raw < 1 { 1 } else { quarters_raw }
  let res = quarters.to_double() * 0.25
  if res > 24.0 { 24.0 } else { res }
}

///|
pub fn make_row_key(
  project_id : Int32,
  project_name : String,
  task_id : Int32,
  task_name : String,
) -> String {
  "\{project_id}::\{project_name.trim().to_owned()}::\{task_id}::\{task_name.trim().to_owned()}"
}

///|
pub fn is_timesheet_locked(status : String) -> Bool {
  status == "submitted" || status == "approved"
}

///|
pub fn classify_workload(utilization_pct : Double) -> String {
  if utilization_pct > 100.0 {
    "overloaded"
  } else if utilization_pct >= 90.0 {
    "saturated"
  } else if utilization_pct < 60.0 {
    "low"
  } else {
    "normal"
  }
}

///|
pub fn classify_budget_status(
  burn_pct : Double?,
  alert_threshold_pct : Int32?,
) -> String {
  match (burn_pct, alert_threshold_pct) {
    (Some(bp), Some(th)) =>
      if bp >= 100.0 {
        "exceeded"
      } else if bp >= th.to_double() {
        "warning"
      } else {
        "normal"
      }
    _ => "none"
  }
}

///|
/// Pure function: compute effective weekly capacity factoring in statutory holidays (0h)
/// and makeup workdays (8h) from `work_calendar_overrides`.
pub fn calculate_effective_weekly_capacity(
  week_start_input : String,
  base_weekly_capacity : Double,
  overrides : Array[WorkCalendarOverride],
) -> EffectiveWeekCapacity {
  let week_start = get_week_start(week_start_input)
  let week_days = get_week_days(week_start)
  let base_cap = if base_weekly_capacity < 0.0 {
    0.0
  } else {
    round2(base_weekly_capacity)
  }
  let daily_std = round2(base_cap / 5.0)

  let ov_map : Map[String, WorkCalendarOverride] = Map([])
  for ov in overrides {
    ov_map[ov.date] = ov
  }

  let mut effective = 0.0
  let mut holiday_count : Int32 = 0
  let mut makeup_count : Int32 = 0
  let matched : Array[WorkCalendarOverride] = []

  for i in 0..<week_days.length() {
    let ymd = week_days[i]
    let is_weekday = i < 5
    match ov_map.get(ymd) {
      Some(ov) => {
        matched.push(ov)
        effective += ov.hours
        if ov.kind == "holiday" {
          holiday_count += 1
        } else if ov.kind == "workday" {
          makeup_count += 1
        }
      }
      None =>
        if is_weekday {
          effective += daily_std
        }
    }
  }

  {
    base_weekly_capacity: base_cap,
    effective_weekly_capacity: round2(effective),
    holiday_count,
    makeup_workday_count: makeup_count,
    overrides: matched,
  }
}

///|
/// Scale minimum reminder hours proportionally to the effective weekly capacity.
pub fn scale_min_hours_for_week(
  base_min_hours : Double,
  effective_capacity : Double,
  base_capacity : Double,
) -> Double {
  if effective_capacity <= 0.0 || base_capacity <= 0.0 {
    return 0.0
  }
  round2(base_min_hours * effective_capacity / base_capacity)
}

///|
/// Pure function: resolve direct department owner approver from DooTask department tree.
/// 1. Regular member -> direct department's owner_userid (!= submitter).
/// 2. Department owner submitting -> walk up parent_id chain (with cycle guard).
/// 3. No department / top owner / standalone -> approver_user_id: None (falls back to global admins).
pub fn resolve_department_approver(
  submitter_user_id : Int32,
  user_departments : Array[DepartmentLite],
  all_departments : Array[DepartmentLite],
) -> ResolvedApprover {
  if user_departments.length() == 0 {
    return { approver_user_id: None, department_name: "" }
  }

  let dept_by_id : Map[Int32, DepartmentLite] = Map([])
  for d in all_departments {
    if d.id > 0 {
      dept_by_id[d.id] = d
    }
  }
  for d in user_departments {
    if d.id > 0 && !dept_by_id.contains(d.id) {
      dept_by_id[d.id] = d
    }
  }

  // 1. Direct department owner (not self)
  for dept in user_departments {
    if dept.owner_user_id > 0 && dept.owner_user_id != submitter_user_id {
      return {
        approver_user_id: Some(dept.owner_user_id),
        department_name: dept.name,
      }
    }
  }

  // 2. Submitter is department owner (or dept has no owner): walk up parent chain
  for dept in user_departments {
    let visited : Map[Int32, Bool] = Map([])
    visited[dept.id] = true
    let mut parent_id = dept.parent_id
    while parent_id > 0 && !visited.contains(parent_id) {
      visited[parent_id] = true
      match dept_by_id.get(parent_id) {
        None => break
        Some(parent) => {
          if parent.owner_user_id > 0 &&
            parent.owner_user_id != submitter_user_id {
            return {
              approver_user_id: Some(parent.owner_user_id),
              department_name: dept.name,
            }
          }
          parent_id = parent.parent_id
        }
      }
    }
  }

  { approver_user_id: None, department_name: user_departments[0].name }
}

///|
fn extract_ymd_prefix(raw : String?) -> String? {
  match raw {
    None => None
    Some(s) => {
      let trimmed = s.trim().to_owned()
      if trimmed.length() >= 10 {
        let prefix = trimmed[0:10].to_owned()
        if is_valid_ymd(prefix) {
          return Some(prefix)
        }
      }
      None
    }
  }
}

///|
/// Rank suggested DooTask tasks by relevance and flag tasks already in the target week.
pub fn build_suggested_tasks(
  raw_tasks : Array[RawDooTaskTask],
  current_user_id : Int32,
  week_start_input : String,
  existing_rows : Array[TimesheetRow],
) -> Array[SuggestedTask] {
  let week_start = get_week_start(week_start_input)
  let week_end = get_week_end(week_start)

  let existing_task_ids : Map[Int32, Bool] = Map([])
  let existing_keys : Map[String, Bool] = Map([])
  for r in existing_rows {
    if r.task_id > 0 {
      existing_task_ids[r.task_id] = true
    }
    existing_keys[make_row_key(
      r.project_id,
      r.project_name,
      r.task_id,
      r.task_name,
    )] = true
  }

  let scored : Array[(SuggestedTask, Int32, String)] = []
  for t in raw_tasks {
    let title = t.name.trim().to_owned()
    if t.id <= 0 || title == "" {
      continue
    }
    let assigned_to_me = t.user_ids.contains(current_user_id)
    let is_incomplete = match t.complete_at {
      None => true
      Some(v) => v.trim().to_owned() == ""
    }
    let updated_this_week = match extract_ymd_prefix(t.updated_at) {
      Some(ymd) => ymd >= week_start && ymd <= week_end
      None => false
    }
    let due_this_week = match extract_ymd_prefix(t.end_at) {
      Some(ymd) => ymd >= week_start && ymd <= week_end
      None => false
    }

    let reason_tags : Array[String] = []
    if updated_this_week {
      reason_tags.push("updated_this_week")
    }
    if due_this_week {
      reason_tags.push("due_this_week")
    }
    if is_incomplete {
      reason_tags.push("in_progress")
    }
    if assigned_to_me {
      reason_tags.push("assigned_to_me")
    }

    let proj_name = if t.project_name.trim().to_owned() != "" {
      t.project_name.trim().to_owned()
    } else {
      "项目#\{t.project_id}"
    }
    let already_in_week = existing_task_ids.contains(t.id) ||
      existing_keys.contains(make_row_key(t.project_id, proj_name, t.id, title))

    let mut score : Int32 = 0
    if !already_in_week {
      score += 100
    }
    if assigned_to_me {
      score += 40
    }
    if is_incomplete {
      score += 25
    }
    if updated_this_week {
      score += 20
    }
    if due_this_week {
      score += 15
    }

    let item : SuggestedTask = {
      task_id: t.id,
      task_title: title,
      project_id: t.project_id,
      project_name: proj_name,
      complete_at: t.complete_at,
      updated_at: t.updated_at,
      start_at: t.start_at,
      end_at: t.end_at,
      assigned_to_me,
      already_in_week,
      reason_tags,
    }
    scored.push((item, score, t.updated_at.unwrap_or("")))
  }

  scored.sort_by((a, b) => {
    if b.1 != a.1 {
      b.1.compare(a.1)
    } else if b.2 != a.2 {
      b.2.compare(a.2)
    } else {
      b.0.task_id.compare(a.0.task_id)
    }
  })

  scored.map(s => s.0)
}
