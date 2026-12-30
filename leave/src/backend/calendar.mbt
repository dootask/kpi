///|
/// Gregorian calendar arithmetic, shift segment expansion (standard, half-day,
/// rotating, overnight), holiday/workday overrides, and minute-accurate leave
/// duration calculator with overlap exclusion and day-by-day explanations.

///|
fn pad2(n : Int32) -> String {
  if n < 10 {
    "0\{n}"
  } else {
    "\{n}"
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
    "\{n}"
  }
}

///|
pub fn is_leap_year(y : Int32) -> Bool {
  (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

///|
pub fn days_in_month(y : Int32, m : Int32) -> Int32 {
  match m {
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    4 | 6 | 9 | 11 => 30
    2 => if is_leap_year(y) { 29 } else { 28 }
    _ => 30
  }
}

///|
pub fn parse_ymd(s : String) -> (Int32, Int32, Int32)? {
  let trimmed = s.trim().to_owned()
  if trimmed.length() < 10 {
    return None
  }
  let y_str = trimmed[0:4].to_owned()
  let m_str = trimmed[5:7].to_owned()
  let d_str = trimmed[8:10].to_owned()
  if trimmed[4] != '-' || trimmed[7] != '-' {
    return None
  }
  let y = @string.parse_int(y_str) catch { _ => return None }
  let m = @string.parse_int(m_str) catch { _ => return None }
  let d = @string.parse_int(d_str) catch { _ => return None }
  if y < 1970 || y > 2199 || m < 1 || m > 12 || d < 1 || d > days_in_month(y, m) {
    return None
  }
  Some((y, m, d))
}

///|
pub fn format_ymd(y : Int32, m : Int32, d : Int32) -> String {
  "\{pad4(y)}-\{pad2(m)}-\{pad2(d)}"
}

///|
/// Howard Hinnant's civil-to-days algorithm (days since 1970-01-01).
pub fn ymd_to_days(y : Int32, m : Int32, d : Int32) -> Int32 {
  let yr = if m <= 2 { y - 1 } else { y }
  let era = (if yr >= 0 { yr } else { yr - 399 }) / 400
  let yoe = yr - era * 400
  let mp = if m > 2 { m - 3 } else { m + 9 }
  let doy = (153 * mp + 2) / 5 + d - 1
  let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
  era * 146097 + doe - 719468
}

///|
/// Inverse of ymd_to_days.
pub fn days_to_ymd(z : Int32) -> (Int32, Int32, Int32) {
  let zz = z + 719468
  let era = (if zz >= 0 { zz } else { zz - 146096 }) / 146097
  let doe = zz - era * 146097
  let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365
  let y = yoe + era * 400
  let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
  let mp = (5 * doy + 2) / 153
  let d = doy - (153 * mp + 2) / 5 + 1
  let m = if mp < 10 { mp + 3 } else { mp - 9 }
  let yr = if m <= 2 { y + 1 } else { y }
  (yr, m, d)
}

///|
/// ISO weekday: 1 = Monday .. 7 = Sunday.
pub fn weekday_from_days(days : Int32) -> Int32 {
  // 1970-01-01 was Thursday (4)
  let w = (days + 3) % 7
  let norm = if w < 0 { w + 7 } else { w }
  norm + 1
}

///|
pub fn weekday_from_ymd(ymd : String) -> Int32 {
  match parse_ymd(ymd) {
    Some((y, m, d)) => weekday_from_days(ymd_to_days(y, m, d))
    None => 1
  }
}

///|
pub fn add_days_ymd(ymd : String, delta : Int32) -> String {
  match parse_ymd(ymd) {
    Some((y, m, d)) => {
      let (ny, nm, nd) = days_to_ymd(ymd_to_days(y, m, d) + delta)
      format_ymd(ny, nm, nd)
    }
    None => ymd
  }
}

///|
pub fn add_months_ymd(ymd : String, months : Int32) -> String {
  match parse_ymd(ymd) {
    Some((y, m, d)) => {
      let total = y * 12 + (m - 1) + months
      let ny = total / 12
      let nm = total % 12 + 1
      let max_d = days_in_month(ny, nm)
      let nd = if d > max_d { max_d } else { d }
      format_ymd(ny, nm, nd)
    }
    None => ymd
  }
}

///|
pub fn days_between_ymd(start_ymd : String, end_ymd : String) -> Int32 {
  match (parse_ymd(start_ymd), parse_ymd(end_ymd)) {
    (Some((y1, m1, d1)), Some((y2, m2, d2))) =>
      ymd_to_days(y2, m2, d2) - ymd_to_days(y1, m1, d1)
    _ => 0
  }
}

///|
/// Current local date in Asia/Shanghai (UTC+8 default) or UTC.
pub fn today_iso_date(tz_offset_hours~ : Int32 = 8) -> String {
  let ms = @plugin_kit.now_ms() + tz_offset_hours.to_int64() * 3_600_000L
  @plugin_kit.format_date_utc(ms)
}

///|
pub fn parse_hhmm(s : String) -> Int32? {
  let trimmed = s.trim().to_owned()
  if trimmed.length() < 5 || trimmed[2] != ':' {
    return None
  }
  let hh = @string.parse_int(trimmed[0:2].to_owned()) catch { _ => return None }
  let mm = @string.parse_int(trimmed[3:5].to_owned()) catch { _ => return None }
  if hh < 0 || hh > 24 || mm < 0 || mm > 59 {
    return None
  }
  if hh == 24 && mm > 0 {
    return None
  }
  Some(hh * 60 + mm)
}

///|
/// Parse "YYYY-MM-DDTHH:MM" or "YYYY-MM-DD HH:MM" or "YYYY-MM-DD" into
/// absolute minutes since 1970-01-01 00:00 (in local calendar wall-clock space).
pub fn parse_datetime_abs_min(s : String, is_end~ : Bool = false) -> Int64? {
  let trimmed = s.trim().to_owned()
  if trimmed.length() < 10 {
    return None
  }
  let (y, m, d) = match parse_ymd(trimmed[0:10].to_owned()) {
    Some(v) => v
    None => return None
  }
  let day_num = ymd_to_days(y, m, d).to_int64()
  if trimmed.length() == 10 {
    let min_in_day = if is_end { 1440L } else { 0L }
    return Some(day_num * 1440L + min_in_day)
  }
  let sep = trimmed[10]
  if sep != 'T' && sep != ' ' {
    return None
  }
  let rest = trimmed[11:].to_owned()
  match parse_hhmm(rest) {
    Some(mins) => Some(day_num * 1440L + mins.to_int64())
    None => None
  }
}

///|
pub fn calc_tenure_years(
  hire_date : String,
  as_of : String,
  resign_date~ : String = "",
) -> (Int32, Int32) {
  let eff_end = if resign_date != "" && resign_date < as_of {
    resign_date
  } else {
    as_of
  }
  match (parse_ymd(hire_date), parse_ymd(eff_end)) {
    (Some((y1, m1, d1)), Some((y2, m2, d2))) => {
      if eff_end <= hire_date {
        return (0, 0)
      }
      let mut total_months = (y2 - y1) * 12 + (m2 - m1)
      if d2 < d1 {
        total_months -= 1
      }
      if total_months < 0 {
        total_months = 0
      }
      (total_months / 12, total_months % 12)
    }
    _ => (0, 0)
  }
}

///|
/// Interval represented as [start_abs_min, end_abs_min).
pub(all) struct MinInterval {
  start : Int64
  end : Int64
}

///|
fn subtract_intervals(
  base : Array[MinInterval],
  cutouts : Array[MinInterval],
) -> (Array[MinInterval], Int32) {
  let mut current = base
  let mut removed : Int64 = 0L
  for cut in cutouts {
    if cut.end <= cut.start {
      continue
    }
    let next : Array[MinInterval] = []
    for iv in current {
      if cut.end <= iv.start || cut.start >= iv.end {
        next.push(iv)
      } else {
        let ov_start = if cut.start > iv.start { cut.start } else { iv.start }
        let ov_end = if cut.end < iv.end { cut.end } else { iv.end }
        if ov_end > ov_start {
          removed += ov_end - ov_start
        }
        if iv.start < ov_start {
          next.push({ start: iv.start, end: ov_start })
        }
        if ov_end < iv.end {
          next.push({ start: ov_end, end: iv.end })
        }
      }
    }
    current = next
  }
  (current, removed.to_int())
}

///|
/// Expand shift segments for a specific calendar day into absolute minute intervals.
/// Supports overnight segments where end < start or day_offset > 0.
pub fn expand_day_shift_intervals(
  day_num : Int32,
  shift : ShiftDefinition,
) -> Array[MinInterval] {
  let base_min = day_num.to_int64() * 1440L
  let out : Array[MinInterval] = []
  for seg in shift.segments {
    match (parse_hhmm(seg.start), parse_hhmm(seg.end)) {
      (Some(s_min), Some(e_min)) => {
        let start_abs = base_min +
          seg.day_offset.to_int64() * 1440L +
          s_min.to_int64()
        let end_day_off = if e_min <= s_min {
          seg.day_offset + 1
        } else {
          seg.day_offset
        }
        let end_abs = base_min +
          end_day_off.to_int64() * 1440L +
          e_min.to_int64()
        if end_abs > start_abs {
          out.push({ start: start_abs, end: end_abs })
        }
      }
      _ => ()
    }
  }
  out
}

///|
fn weekday_label_zh(w : Int32) -> String {
  match w {
    1 => "周一"
    2 => "周二"
    3 => "周三"
    4 => "周四"
    5 => "周五"
    6 => "周六"
    7 => "周日"
    _ => ""
  }
}

///|
/// Minute-accurate leave duration calculator across calendar days, shift segments
/// (including half-day / rotating / overnight), statutory holidays & comp workdays,
/// lunch breaks, and already-occupied hold intervals.
pub fn calculate_leave_breakdown(
  start_at : String,
  end_at : String,
  shift : ShiftDefinition,
  overrides_by_date : Map[String, CalendarOverride],
  occupied_holds : Array[HoldRecord],
) -> (Int32, Array[DayBreakdown]) raise @plugin_kit.ApiFail {
  let req_start = match parse_datetime_abs_min(start_at, is_end=false) {
    Some(v) => v
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_START_AT",
        "开始时间格式无效，需为 YYYY-MM-DDTHH:MM",
      )
  }
  let req_end = match parse_datetime_abs_min(end_at, is_end=true) {
    Some(v) => v
    None =>
      raise @plugin_kit.BadRequest(
        "INVALID_END_AT",
        "结束时间格式无效，需为 YYYY-MM-DDTHH:MM",
      )
  }
  if req_end <= req_start {
    raise @plugin_kit.BadRequest(
      "INVALID_RANGE",
      "结束时间必须晚于开始时间",
    )
  }

  // Build occupied intervals from existing active holds
  let occupied_intervals : Array[MinInterval] = []
  for h in occupied_holds {
    if h.status == "held" ||
      h.status == "consumed" ||
      h.status == "partially_refunded" {
      match
        (
          parse_datetime_abs_min(h.start_at, is_end=false),
          parse_datetime_abs_min(h.end_at, is_end=true),
        ) {
        (Some(hs), Some(he)) if he > hs =>
          occupied_intervals.push({ start: hs, end: he })
        _ => ()
      }
    }
  }

  // Iterate from (start_day - 1) to end_day to capture overnight spillovers cleanly
  let start_day = (req_start / 1440L).to_int()
  let end_day = ((req_end - 1L) / 1440L).to_int()
  if end_day - start_day > 366 {
    raise @plugin_kit.BadRequest(
      "RANGE_TOO_LONG",
      "单次试算跨度不能超过 366 天",
    )
  }

  let mut total_minutes : Int32 = 0
  let breakdowns : Array[DayBreakdown] = []

  // First check if shift has overnight spillover from start_day - 1
  let check_start = start_day - 1
  for d_num in check_start..<=end_day {
    let (y, m, d) = days_to_ymd(d_num)
    let ymd = format_ymd(y, m, d)
    let weekday = weekday_from_days(d_num)

    // Determine working status for this calendar day
    let mut is_working = shift.weekday_mask.contains(weekday)
    let mut day_type = if is_working { "workday" } else { "weekend" }
    let mut day_label = if is_working {
      "工作日 (\{weekday_label_zh(weekday)})"
    } else {
      "周末休息 (\{weekday_label_zh(weekday)})"
    }

    match overrides_by_date.get(ymd) {
      Some(ov) =>
        if ov.day_type == "holiday" {
          is_working = false
          day_type = "holiday"
          day_label = if ov.name != "" {
            "法定节假日：\{ov.name}"
          } else {
            "法定节假日"
          }
        } else if ov.day_type == "company_off" {
          is_working = false
          day_type = "company_off"
          day_label = if ov.name != "" {
            "公司休息日：\{ov.name}"
          } else {
            "公司休息日"
          }
        } else if ov.day_type == "workday" {
          is_working = true
          day_type = "comp_workday"
          day_label = if ov.name != "" {
            "调班工作日：\{ov.name}"
          } else {
            "调班工作日"
          }
        }
      None => ()
    }

    let shift_ivs = expand_day_shift_intervals(d_num, shift)
    // Skip the lookback day (start_day - 1) unless an overnight shift actually spills into req_start
    if d_num < start_day {
      let mut spills = false
      for iv in shift_ivs {
        if iv.end > req_start && iv.start < req_end {
          spills = true
          break
        }
      }
      if !spills {
        continue
      }
    }

    let reasons : Array[DayExcludedReason] = []
    if !is_working {
      let potential_day_min = shift.daily_minutes
      let reason_code = if day_type == "holiday" {
        "statutory_holiday"
      } else if day_type == "company_off" {
        "company_off"
      } else {
        "weekend_rest"
      }
      let label_en = if day_type == "holiday" {
        "Statutory holiday"
      } else if day_type == "company_off" {
        "Company rest day"
      } else {
        "Weekend rest day"
      }
      reasons.push({
        code: reason_code,
        label_zh: day_label,
        label_en,
        minutes: potential_day_min,
      })
      breakdowns.push({
        date: ymd,
        weekday,
        day_type,
        day_label,
        counted_minutes: 0,
        excluded_minutes: potential_day_min,
        excluded_reasons: reasons,
      })
      continue
    }

    // Intersect each working shift segment with [req_start, req_end)
    let intersected : Array[MinInterval] = []
    let mut raw_matched : Int32 = 0
    let mut outside_shift_min : Int32 = 0
    for iv in shift_ivs {
      let seg_len = (iv.end - iv.start).to_int()
      let s = if iv.start > req_start { iv.start } else { req_start }
      let e = if iv.end < req_end { iv.end } else { req_end }
      if e > s {
        intersected.push({ start: s, end: e })
        let matched = (e - s).to_int()
        raw_matched += matched
        if matched < seg_len {
          outside_shift_min += seg_len - matched
        }
      } else {
        outside_shift_min += seg_len
      }
    }

    // Check if request spans across a midday break between shift segments
    let mut break_excluded : Int32 = 0
    if shift_ivs.length() >= 2 {
      for idx in 0..<(shift_ivs.length() - 1) {
        let b_start = shift_ivs[idx].end
        let b_end = shift_ivs[idx + 1].start
        if b_end > b_start {
          let ov_s = if b_start > req_start { b_start } else { req_start }
          let ov_e = if b_end < req_end { b_end } else { req_end }
          if ov_e > ov_s {
            break_excluded += (ov_e - ov_s).to_int()
          }
        }
      }
    }

    // Subtract already-occupied intervals
    let (final_ivs, occupied_excluded) = subtract_intervals(
      intersected, occupied_intervals,
    )
    let mut day_counted : Int32 = 0
    for iv in final_ivs {
      day_counted += (iv.end - iv.start).to_int()
    }

    if break_excluded > 0 {
      reasons.push({
        code: "break_excluded",
        label_zh: "扣除班间休息时段",
        label_en: "Excluded shift break",
        minutes: break_excluded,
      })
    }
    if occupied_excluded > 0 {
      reasons.push({
        code: "already_occupied",
        label_zh: "扣除已占用请假时段（不重复扣减）",
        label_en: "Excluded already-occupied leave slot",
        minutes: occupied_excluded,
      })
    }
    if outside_shift_min > 0 && raw_matched < shift.daily_minutes {
      reasons.push({
        code: "outside_request_range",
        label_zh: "非申请时段内班段未计入",
        label_en: "Shift segment outside requested range",
        minutes: outside_shift_min,
      })
    }

    let total_excluded = break_excluded + occupied_excluded + outside_shift_min
    total_minutes += day_counted
    breakdowns.push({
      date: ymd,
      weekday,
      day_type,
      day_label,
      counted_minutes: day_counted,
      excluded_minutes: total_excluded,
      excluded_reasons: reasons,
    })
  }

  (total_minutes, breakdowns)
}
