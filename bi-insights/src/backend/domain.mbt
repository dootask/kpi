///|
/// Core BI domain analytics: timestamp normalization (ms-safe, zero 1970 bugs),
/// DooTask project/task tolerant JSON parsing, project health traffic-light scoring,
/// real-date delivery trends & cycle metrics, member workload overload detection,
/// overdue & stale risk penetration, and weekly report Markdown formatting.

///|
pub fn round1(v : Double) -> Double {
  let scaled = (v * 10.0).round()
  scaled / 10.0
}

///|
pub fn round2(v : Double) -> Double {
  let scaled = (v * 100.0).round()
  scaled / 100.0
}

///|
fn parse_int_slice(s : String, start : Int, len : Int) -> Int32? {
  if start < 0 || start + len > s.length() {
    return None
  }
  let sub = s[start:start + len].to_owned()
  let v = @string.parse_int(sub) catch { _ => return None }
  Some(v)
}

///|
/// Parse DooTask datetime strings (`"YYYY-MM-DD HH:MM:SS"`, ISO-8601 `"YYYY-MM-DDTHH:MM:SSZ"`,
/// `"YYYY-MM-DD"`, or Unix numeric sec/ms) into Unix milliseconds (`Int64`).
/// Returns `0L` if empty or invalid.
pub fn parse_dootask_datetime_ms(raw : String) -> Int64 {
  let s = raw.trim().to_owned()
  if s == "" || s == "0" || s == "null" || s == "0000-00-00 00:00:00" {
    return 0L
  }
  // 1. Try @plugin_kit.parse_iso_to_ms directly
  if @plugin_kit.parse_iso_to_ms(s) is Some(ms) && ms > 0L {
    return ms
  }
  // 2. Try YYYY-MM-DD[ HH:MM:SS]
  if s.length() >= 10 && s[4] == '-' && s[7] == '-' {
    match
      (
        parse_int_slice(s, 0, 4),
        parse_int_slice(s, 5, 2),
        parse_int_slice(s, 8, 2),
      ) {
      (Some(y), Some(mo), Some(d)) if y >= 1970 &&
        mo >= 1 &&
        mo <= 12 &&
        d >= 1 &&
        d <= 31 => {
        let mut hh : Int32 = 0
        let mut mm : Int32 = 0
        let mut ss : Int32 = 0
        if s.length() >= 19 &&
          (s[10] == ' ' || s[10] == 'T') &&
          s[13] == ':' &&
          s[16] == ':' {
          hh = parse_int_slice(s, 11, 2).unwrap_or(0)
          mm = parse_int_slice(s, 14, 2).unwrap_or(0)
          ss = parse_int_slice(s, 17, 2).unwrap_or(0)
        }
        return @plugin_kit.datetime_to_unix_ms(
          y,
          mo,
          d,
          hour=hh,
          minute=mm,
          second=ss,
        )
      }
      _ => ()
    }
  }
  // 3. Try pure digits (Unix seconds or milliseconds)
  let mut all_digits = true
  for ch in s {
    if ch < '0' || ch > '9' {
      all_digits = false
      break
    }
  }
  if all_digits {
    let mut acc : Int64 = 0L
    for ch in s {
      acc = acc * 10L + (ch.to_int() - '0'.to_int()).to_int64()
    }
    if acc <= 0L {
      return 0L
    }
    // Heuristic: < 10_000_000_000 => Unix seconds -> convert to ms
    if acc < 10_000_000_000L {
      return acc * 1000L
    }
    return acc
  }
  0L
}

///|
/// Parse a date-only string `"YYYY-MM-DD"` into UTC midnight milliseconds (`Int64?`).
pub fn parse_ymd_to_ms(ymd : String) -> Int64? {
  let s = ymd.trim().to_owned()
  if s.length() != 10 || s[4] != '-' || s[7] != '-' {
    return None
  }
  match
    (
      parse_int_slice(s, 0, 4),
      parse_int_slice(s, 5, 2),
      parse_int_slice(s, 8, 2),
    ) {
    (Some(y), Some(mo), Some(d)) if y >= 1970 &&
      mo >= 1 &&
      mo <= 12 &&
      d >= 1 &&
      d <= 31 => Some(@plugin_kit.datetime_to_unix_ms(y, mo, d))
    _ => None
  }
}

///|
/// Floor a millisecond timestamp to UTC midnight (`00:00:00.000Z`).
pub fn floor_utc_day_ms(ms : Int64) -> Int64 {
  if ms <= 0L {
    return 0L
  }
  let dt = @plugin_kit.unix_ms_to_datetime(ms)
  @plugin_kit.datetime_to_unix_ms(dt.year, dt.month, dt.day)
}

///|
/// Format UTC date `"YYYY-MM-DD"` from millisecond timestamp safely.
pub fn utc_ymd_from_ms(ms : Int64) -> String {
  @plugin_kit.format_date_utc(ms)
}

///|
/// Compute ISO week key `"YYYY-Www"` (Monday-based) from UTC ms (shifted +8h for PRC local schedule alignment when offset_minutes=480).
pub fn get_schedule_clock(
  now_ms : Int64,
  offset_minutes~ : Int32 = 480,
) -> (Int32, String, String) {
  let shifted_ms = now_ms + offset_minutes.to_int64() * 60_000L
  let dt = @plugin_kit.unix_ms_to_datetime(shifted_ms)
  // @plugin_kit.utc_weekday returns 0=Sun, 1=Mon, ..., 6=Sat -> convert to ISO 1=Mon..7=Sun
  let iso_wd = if dt.weekday == 0 { 7 } else { dt.weekday }
  let pad2 = fn(n : Int32) -> String {
    if n < 10 { "0\{n}" } else { "\{n}" }
  }
  let hm = "\{pad2(dt.hour)}:\{pad2(dt.minute)}"
  // Compute Monday date of this week as week key
  let day_start = @plugin_kit.datetime_to_unix_ms(dt.year, dt.month, dt.day)
  let monday_ms = day_start - (iso_wd - 1).to_int64() * DAY_MS
  let week_key = @plugin_kit.format_date_utc(monday_ms)
  (iso_wd, hm, week_key)
}

///|
fn parse_json_datetime_ms(m : Map[String, Json], key : String) -> Int64 {
  match m.get(key) {
    Some(String(s)) => parse_dootask_datetime_ms(s)
    Some(Number(n, ..)) => {
      let v = n.to_int64()
      if v <= 0L {
        0L
      } else if v < 10_000_000_000L {
        v * 1000L
      } else {
        v
      }
    }
    _ => 0L
  }
}

///|
/// Tolerantly parse a DooTask project JSON object from `/api/project/lists`.
pub fn parse_dootask_project_json(
  item : Json,
  synced_at_ms : Int64,
) -> ProjectRecord? {
  let m = match item {
    Object(obj) => obj
    _ => return None
  }
  let id = json_int(m, "id", 0)
  let name = json_str(m, "name", "").trim().to_owned()
  if id <= 0 || name == "" {
    return None
  }
  let description = json_str(m, "desc", "")
  let owner_userid = {
    let ou = json_int(m, "owner_userid", 0)
    if ou > 0 {
      ou
    } else {
      json_int(m, "userid", 0)
    }
  }
  let personal = json_bool(m, "personal", false)
  let archived = parse_json_datetime_ms(m, "archived_at") > 0L
  let dialog_id = json_int(m, "dialog_id", 0)
  let member_ids : Array[Int32] = []
  for uid in json_int_array(m, "userid_list") {
    if uid > 0 && !member_ids.contains(uid) {
      member_ids.push(uid)
    }
  }
  if m.get("project_user") is Some(Array(pu_list)) {
    for pu in pu_list {
      if pu is Object(pm) {
        let uid = json_int(pm, "userid", 0)
        if uid > 0 && !member_ids.contains(uid) {
          member_ids.push(uid)
        }
      }
    }
  }
  if owner_userid > 0 && !member_ids.contains(owner_userid) {
    member_ids.push(owner_userid)
  }
  let task_num = json_int(m, "task_num", 0)
  let task_complete = json_int(m, "task_complete", 0)
  let created_at_ms = parse_json_datetime_ms(m, "created_at")
  let updated_at_ms = parse_json_datetime_ms(m, "updated_at")
  Some({
    project_id: id,
    name,
    description,
    owner_userid,
    personal,
    archived,
    dialog_id,
    member_ids,
    task_num,
    task_complete,
    created_at_ms,
    updated_at_ms,
    synced_at_ms,
  })
}

///|
/// Tolerantly parse a DooTask task JSON object from `/api/project/task/lists`.
pub fn parse_dootask_task_json(
  item : Json,
  fallback_project_id : Int32,
  synced_at_ms : Int64,
) -> TaskRecord? {
  let m = match item {
    Object(obj) => obj
    _ => return None
  }
  let id = json_int(m, "id", 0)
  let name = json_str(m, "name", "").trim().to_owned()
  if id <= 0 || name == "" {
    return None
  }
  let pid_raw = json_int(m, "project_id", fallback_project_id)
  let project_id = if pid_raw > 0 { pid_raw } else { fallback_project_id }
  if project_id <= 0 {
    return None
  }
  let parent_id = json_int(m, "parent_id", 0)
  let column_id = json_int(m, "column_id", 0)
  let mut column_name = json_str(m, "column_name", "").trim().to_owned()
  if column_name == "" {
    if m.get("project_column") is Some(Object(cm)) {
      column_name = json_str(cm, "name", "").trim().to_owned()
    }
  }
  let p_level = json_int(m, "p_level", 0)
  let p_name = json_str(m, "p_name", "").trim().to_owned()
  let p_color = json_str(m, "p_color", "").trim().to_owned()
  let flow_item_name = json_str(m, "flow_item_name", "").trim().to_owned()

  let mut owner_userid : Int32 = 0
  let assignee_ids : Array[Int32] = []
  if m.get("task_user") is Some(Array(tu_list)) {
    for tu in tu_list {
      if tu is Object(tum) {
        let uid = json_int(tum, "userid", 0)
        if uid > 0 {
          if !assignee_ids.contains(uid) {
            assignee_ids.push(uid)
          }
          let is_owner = json_int(tum, "owner", 0) == 1
          if is_owner && owner_userid == 0 {
            owner_userid = uid
          }
        }
      }
    }
  }
  // Fallback if `owner` field is array or int
  if assignee_ids.is_empty() {
    for uid in json_int_array(m, "owner") {
      if uid > 0 && !assignee_ids.contains(uid) {
        assignee_ids.push(uid)
      }
    }
  }
  if owner_userid == 0 {
    if !assignee_ids.is_empty() {
      owner_userid = assignee_ids[0]
    } else {
      owner_userid = json_int(m, "userid", 0)
    }
  }

  let start_at_ms = parse_json_datetime_ms(m, "start_at")
  let end_at_ms = parse_json_datetime_ms(m, "end_at")
  let complete_at_ms = parse_json_datetime_ms(m, "complete_at")
  let created_at_ms = parse_json_datetime_ms(m, "created_at")
  let updated_at_ms = {
    let u = parse_json_datetime_ms(m, "updated_at")
    if u > 0L { u } else { created_at_ms }
  }
  let archived = parse_json_datetime_ms(m, "archived_at") > 0L
  let deleted = parse_json_datetime_ms(m, "deleted_at") > 0L

  Some({
    task_id: id,
    project_id,
    parent_id,
    column_id,
    column_name,
    name,
    p_level,
    p_name,
    p_color,
    flow_item_name,
    owner_userid,
    assignee_ids,
    start_at_ms,
    end_at_ms,
    complete_at_ms,
    created_at_ms,
    updated_at_ms,
    archived,
    deleted,
    synced_at_ms,
  })
}

///|
pub fn is_task_completed(t : TaskRecord) -> Bool {
  t.complete_at_ms > 0L
}

///|
pub fn is_task_overdue(t : TaskRecord, now_ms : Int64) -> Bool {
  !is_task_completed(t) && t.end_at_ms > 0L && t.end_at_ms < now_ms
}

///|
pub fn is_task_stale(
  t : TaskRecord,
  now_ms : Int64,
  stale_days : Int32,
) -> Bool {
  if is_task_completed(t) {
    return false
  }
  let threshold_days = if stale_days <= 0 { 7 } else { stale_days }
  let ref_ms = if t.updated_at_ms > 0L {
    t.updated_at_ms
  } else {
    t.created_at_ms
  }
  if ref_ms <= 0L {
    return false
  }
  now_ms - ref_ms >= threshold_days.to_int64() * DAY_MS
}

///|
/// High-priority check: DooTask default p_level: 1=重要且紧急(P1), 2=重要不紧急(P2), 3=紧急不重要, 4=不重要不紧急.
/// Also checks p_name keywords for custom priority schemes.
pub fn is_high_priority_task(t : TaskRecord) -> Bool {
  if t.p_level == 1 || t.p_level == 2 {
    return true
  }
  let lower = t.p_name.to_lower()
  lower.contains("紧急") ||
  lower.contains("高") ||
  lower.contains("p0") ||
  lower.contains("p1") ||
  lower.contains("urgent") ||
  lower.contains("high") ||
  lower.contains("critical")
}

///|
pub fn normalize_priority_label(p_level : Int32, p_name : String) -> (Int32, String, String) {
  let clean_name = p_name.trim().to_owned()
  match p_level {
    1 =>
      (
        1,
        if clean_name != "" { clean_name } else { "P1 紧急重要" },
        "#F04A4A",
      )
    2 =>
      (
        2,
        if clean_name != "" { clean_name } else { "P2 重要" },
        "#F5A524",
      )
    3 =>
      (
        3,
        if clean_name != "" { clean_name } else { "P3 普通" },
        "#2F7AE5",
      )
    4 =>
      (
        4,
        if clean_name != "" { clean_name } else { "P4 低优" },
        "#8F959E",
      )
    _ =>
      (
        0,
        if clean_name != "" { clean_name } else { "未设优先级" },
        "#94A3B8",
      )
  }
}

///|
/// Compute health score (0-100) and traffic light (`green` / `yellow` / `red`) for a project.
pub fn compute_project_health(
  project : ProjectRecord,
  tasks : Array[TaskRecord],
  now_ms : Int64,
  stale_days : Int32,
) -> ProjectHealthItem {
  let total = tasks.length()
  let mut completed : Int32 = 0
  let mut in_progress : Int32 = 0
  let mut overdue : Int32 = 0
  let mut stale : Int32 = 0
  let mut recent_7d_active : Int32 = 0
  let mut on_time_completed : Int32 = 0
  let mut completed_with_due : Int32 = 0
  let mut high_prio_overdue : Int32 = 0

  let seven_days_ago = now_ms - 7L * DAY_MS

  for t in tasks {
    if is_task_completed(t) {
      completed += 1
      if t.end_at_ms > 0L {
        completed_with_due += 1
        if t.complete_at_ms <= t.end_at_ms {
          on_time_completed += 1
        }
      }
      if t.complete_at_ms >= seven_days_ago || t.updated_at_ms >= seven_days_ago {
        recent_7d_active += 1
      }
    } else {
      in_progress += 1
      let ov = is_task_overdue(t, now_ms)
      if ov {
        overdue += 1
        if is_high_priority_task(t) {
          high_prio_overdue += 1
        }
      }
      if is_task_stale(t, now_ms, stale_days) {
        stale += 1
      }
      if t.updated_at_ms >= seven_days_ago || t.created_at_ms >= seven_days_ago {
        recent_7d_active += 1
      }
    }
  }

  let completion_rate = if total == 0 {
    100.0
  } else {
    round1(completed.to_double() * 100.0 / total.to_double())
  }
  let overdue_rate = if in_progress == 0 {
    0.0
  } else {
    round1(overdue.to_double() * 100.0 / in_progress.to_double())
  }
  let stale_rate = if in_progress == 0 {
    0.0
  } else {
    round1(stale.to_double() * 100.0 / in_progress.to_double())
  }
  let on_time_rate = if completed_with_due == 0 {
    if completed > 0 { 100.0 } else { 0.0 }
  } else {
    round1(on_time_completed.to_double() * 100.0 / completed_with_due.to_double())
  }

  // Score calculation (0..100)
  let mut score_d = 100.0
  if total > 0 {
    // 1. Overdue penalty (up to 45 pts)
    let overdue_pen = overdue_rate * 0.9
    score_d -= if overdue_pen > 45.0 { 45.0 } else { overdue_pen }

    // 2. Stale task penalty (up to 25 pts)
    let stale_pen = stale_rate * 0.5
    score_d -= if stale_pen > 25.0 { 25.0 } else { stale_pen }

    // 3. Low 7d activity penalty when tasks are still open (up to 15 pts)
    if in_progress > 0 {
      let activity_ratio = recent_7d_active.to_double() / total.to_double()
      if recent_7d_active == 0 {
        score_d -= 15.0
      } else if activity_ratio < 0.2 {
        score_d -= 8.0
      }
    }

    // 4. High-priority overdue & low on-time delivery penalty (up to 15 pts)
    let mut extra_pen = high_prio_overdue.to_double() * 4.0
    if completed_with_due >= 3 && on_time_rate < 70.0 {
      extra_pen += (70.0 - on_time_rate) * 0.2
    }
    score_d -= if extra_pen > 15.0 { 15.0 } else { extra_pen }
  }

  let mut score = score_d.round().to_int()
  if score < 0 {
    score = 0
  }
  if score > 100 {
    score = 100
  }

  let health_status = if score < 50 ||
    overdue_rate >= 30.0 ||
    (overdue >= 3 && overdue_rate >= 20.0) {
    "red"
  } else if score < 75 || overdue_rate >= 15.0 || stale_rate >= 30.0 {
    "yellow"
  } else {
    "green"
  }

  {
    project_id: project.project_id,
    project_name: project.name,
    owner_userid: project.owner_userid,
    member_count: project.member_ids.length(),
    total_tasks: total,
    completed_tasks: completed,
    in_progress_tasks: in_progress,
    overdue_tasks: overdue,
    stale_tasks: stale,
    recent_7d_active,
    completion_rate,
    overdue_rate,
    on_time_rate,
    health_score: score,
    health_status,
    synced_at_ms: project.synced_at_ms,
  }
}

///|
/// Resolve time window `[start_day_ms, end_day_ms]` from preset (`"7d"`, `"14d"`, `"30d"`, `"custom"`).
/// Always returns real UTC day boundaries (millisecond timestamps).
pub fn resolve_date_window(
  now_ms : Int64,
  preset : String,
  start_date_str : String,
  end_date_str : String,
) -> (Int64, Int64, Int32) {
  let today_ms = floor_utc_day_ms(now_ms)
  if preset == "custom" {
    match (parse_ymd_to_ms(start_date_str), parse_ymd_to_ms(end_date_str)) {
      (Some(s), Some(e)) if s <= e => {
        let raw_days = ((e - s) / DAY_MS).to_int() + 1
        let clamped_days = if raw_days > 90 { 90 } else if raw_days < 1 { 1 } else { raw_days }
        let adj_start = e - (clamped_days - 1).to_int64() * DAY_MS
        return (adj_start, e, clamped_days)
      }
      _ => ()
    }
  }
  let days : Int32 = if preset == "7d" {
    7
  } else if preset == "14d" {
    14
  } else {
    30
  }
  let start_ms = today_ms - (days - 1).to_int64() * DAY_MS
  (start_ms, today_ms, days)
}

///|
/// Compute delivery trend series (daily created vs completed + remaining burndown),
/// on-time completion rate, average cycle time (days), and priority distribution.
pub fn compute_delivery_trend(
  tasks : Array[TaskRecord],
  snapshots : Array[DailySnapshotRecord],
  now_ms : Int64,
  preset : String,
  start_date_str : String,
  end_date_str : String,
) -> DeliveryTrendSummary {
  let (start_day_ms, end_day_ms, days) = resolve_date_window(
    now_ms,
    preset,
    start_date_str,
    end_date_str,
  )
  let end_exclusive_ms = end_day_ms + DAY_MS

  // Map snapshot aggregates by date (summing across selected projects)
  let snap_remaining : Map[String, Int32] = Map([])
  let snap_overdue : Map[String, Int32] = Map([])
  let snap_present : Map[String, Bool] = Map([])
  for snap in snapshots {
    snap_present[snap.snap_date] = true
    snap_remaining[snap.snap_date] = snap_remaining
      .get(snap.snap_date)
      .unwrap_or(0) + snap.in_progress_tasks
    snap_overdue[snap.snap_date] = snap_overdue
      .get(snap.snap_date)
      .unwrap_or(0) + snap.overdue_tasks
  }

  let created_by_day : Map[String, Int32] = Map([])
  let completed_by_day : Map[String, Int32] = Map([])

  let mut total_created : Int32 = 0
  let mut total_completed : Int32 = 0
  let mut on_time_completed : Int32 = 0
  let mut completed_with_due : Int32 = 0
  let mut cycle_days_sum = 0.0
  let mut cycle_days_count : Int32 = 0

  // Priority buckets (keyed by p_level 1..4, 0=unset)
  let prio_total : Map[Int32, Int32] = Map([])
  let prio_prog : Map[Int32, Int32] = Map([])
  let prio_done : Map[Int32, Int32] = Map([])
  let prio_ov : Map[Int32, Int32] = Map([])
  let prio_label : Map[Int32, String] = Map([])
  let prio_color : Map[Int32, String] = Map([])

  for t in tasks {
    if t.created_at_ms >= start_day_ms && t.created_at_ms < end_exclusive_ms {
      let ymd = utc_ymd_from_ms(t.created_at_ms)
      created_by_day[ymd] = created_by_day.get(ymd).unwrap_or(0) + 1
      total_created += 1
    }
    if t.complete_at_ms >= start_day_ms && t.complete_at_ms < end_exclusive_ms {
      let ymd = utc_ymd_from_ms(t.complete_at_ms)
      completed_by_day[ymd] = completed_by_day.get(ymd).unwrap_or(0) + 1
      total_completed += 1
      if t.end_at_ms > 0L {
        completed_with_due += 1
        if t.complete_at_ms <= t.end_at_ms {
          on_time_completed += 1
        }
      }
      if t.created_at_ms > 0L && t.complete_at_ms >= t.created_at_ms {
        let diff_days = (t.complete_at_ms - t.created_at_ms).to_double() /
          DAY_MS.to_double()
        cycle_days_sum += diff_days
        cycle_days_count += 1
      }
    }

    let (lvl, lbl, col) = normalize_priority_label(t.p_level, t.p_name)
    prio_label[lvl] = lbl
    prio_color[lvl] = if t.p_color != "" { t.p_color } else { col }
    prio_total[lvl] = prio_total.get(lvl).unwrap_or(0) + 1
    if is_task_completed(t) {
      prio_done[lvl] = prio_done.get(lvl).unwrap_or(0) + 1
    } else {
      prio_prog[lvl] = prio_prog.get(lvl).unwrap_or(0) + 1
      if is_task_overdue(t, now_ms) {
        prio_ov[lvl] = prio_ov.get(lvl).unwrap_or(0) + 1
      }
    }
  }

  let points : Array[TrendPoint] = []
  for i in 0..<days {
    let day_ms = start_day_ms + i.to_int64() * DAY_MS
    let day_end_ms = day_ms + DAY_MS - 1L
    let ymd = utc_ymd_from_ms(day_ms)
    let created_count = created_by_day.get(ymd).unwrap_or(0)
    let completed_count = completed_by_day.get(ymd).unwrap_or(0)

    let (remaining_count, overdue_count) = if snap_present
      .get(ymd)
      .unwrap_or(false) {
      (
        snap_remaining.get(ymd).unwrap_or(0),
        snap_overdue.get(ymd).unwrap_or(0),
      )
    } else {
      // Reconstruct from real task timestamps (created_at <= day_end and not yet completed by day_end)
      let mut rem : Int32 = 0
      let mut ov : Int32 = 0
      for t in tasks {
        let existed = t.created_at_ms <= 0L || t.created_at_ms <= day_end_ms
        let still_open = t.complete_at_ms <= 0L || t.complete_at_ms > day_end_ms
        if existed && still_open {
          rem += 1
          if t.end_at_ms > 0L && t.end_at_ms < day_end_ms {
            ov += 1
          }
        }
      }
      (rem, ov)
    }
    points.push({
      date: ymd,
      created_count,
      completed_count,
      remaining_count,
      overdue_count,
    })
  }

  // Overall on-time rate: if window has no due-dated completions, fallback to all-time completed tasks in scope
  let mut eff_on_time = on_time_completed
  let mut eff_with_due = completed_with_due
  if eff_with_due == 0 {
    for t in tasks {
      if is_task_completed(t) && t.end_at_ms > 0L {
        eff_with_due += 1
        if t.complete_at_ms <= t.end_at_ms {
          eff_on_time += 1
        }
      }
    }
  }
  let on_time_rate = if eff_with_due == 0 {
    0.0
  } else {
    round1(eff_on_time.to_double() * 100.0 / eff_with_due.to_double())
  }
  let avg_cycle_days = if cycle_days_count == 0 {
    0.0
  } else {
    round1(cycle_days_sum / cycle_days_count.to_double())
  }

  let priority_order : Array[Int32] = [1, 2, 3, 4, 0]
  let priority_breakdown : Array[PriorityBucket] = []
  for lvl in priority_order {
    let tot = prio_total.get(lvl).unwrap_or(0)
    if tot > 0 {
      priority_breakdown.push({
        level: lvl,
        label: prio_label.get(lvl).unwrap_or("未设优先级"),
        color: prio_color.get(lvl).unwrap_or("#94A3B8"),
        total: tot,
        in_progress: prio_prog.get(lvl).unwrap_or(0),
        completed: prio_done.get(lvl).unwrap_or(0),
        overdue: prio_ov.get(lvl).unwrap_or(0),
      })
    }
  }

  {
    start_date: utc_ymd_from_ms(start_day_ms),
    end_date: utc_ymd_from_ms(end_day_ms),
    days,
    total_created,
    total_completed,
    on_time_completed: eff_on_time,
    completed_with_due: eff_with_due,
    on_time_rate,
    avg_cycle_days,
    points,
    priority_breakdown,
  }
}

///|
/// Aggregate cross-project workload per member and mark members exceeding `overload_threshold`.
pub fn compute_member_workload(
  tasks : Array[TaskRecord],
  now_ms : Int64,
  overload_threshold : Int32,
  stale_days : Int32,
) -> Array[MemberWorkloadItem] {
  let safe_threshold = if overload_threshold <= 0 { 10 } else { overload_threshold }
  let seven_days_ago = now_ms - 7L * DAY_MS

  let in_prog : Map[Int32, Int32] = Map([])
  let overdue_map : Map[Int32, Int32] = Map([])
  let high_prio : Map[Int32, Int32] = Map([])
  let done_7d : Map[Int32, Int32] = Map([])
  let stale_map : Map[Int32, Int32] = Map([])
  let projects_map : Map[Int32, Array[Int32]] = Map([])
  let seen_users : Array[Int32] = []

  let ensure_user = fn(uid : Int32) -> Unit {
    if uid > 0 && !seen_users.contains(uid) {
      seen_users.push(uid)
      projects_map[uid] = []
    }
  }

  for t in tasks {
    let members : Array[Int32] = []
    for uid in t.assignee_ids {
      if uid > 0 && !members.contains(uid) {
        members.push(uid)
      }
    }
    if members.is_empty() && t.owner_userid > 0 {
      members.push(t.owner_userid)
    }

    let done = is_task_completed(t)
    let ov = is_task_overdue(t, now_ms)
    let hp = !done && is_high_priority_task(t)
    let st = is_task_stale(t, now_ms, stale_days)
    let completed_recent = done && t.complete_at_ms >= seven_days_ago

    for uid in members {
      ensure_user(uid)
      if projects_map.get(uid) is Some(pids) {
        if !pids.contains(t.project_id) {
          pids.push(t.project_id)
        }
      }
      if !done {
        in_prog[uid] = in_prog.get(uid).unwrap_or(0) + 1
        if ov {
          overdue_map[uid] = overdue_map.get(uid).unwrap_or(0) + 1
        }
        if hp {
          high_prio[uid] = high_prio.get(uid).unwrap_or(0) + 1
        }
        if st {
          stale_map[uid] = stale_map.get(uid).unwrap_or(0) + 1
        }
      } else if completed_recent {
        done_7d[uid] = done_7d.get(uid).unwrap_or(0) + 1
      }
    }
  }

  let out : Array[MemberWorkloadItem] = []
  for uid in seen_users {
    let ip = in_prog.get(uid).unwrap_or(0)
    let ov = overdue_map.get(uid).unwrap_or(0)
    let hp = high_prio.get(uid).unwrap_or(0)
    let d7 = done_7d.get(uid).unwrap_or(0)
    let st = stale_map.get(uid).unwrap_or(0)
    // Skip users with 0 active and 0 recent 7d activity
    if ip == 0 && d7 == 0 {
      continue
    }
    let pids = projects_map.get(uid).unwrap_or([])
    let ratio = round2(ip.to_double() / safe_threshold.to_double())
    out.push({
      userid: uid,
      in_progress_count: ip,
      overdue_count: ov,
      high_priority_count: hp,
      completed_last_7d_count: d7,
      stale_count: st,
      project_count: pids.length(),
      project_ids: pids,
      load_ratio: ratio,
      is_overloaded: ip > safe_threshold,
    })
  }

  // Sort: overloaded first, then in_progress desc, then overdue desc, then userid asc
  out.sort_by(fn(a, b) {
    if a.is_overloaded != b.is_overloaded {
      return if a.is_overloaded { -1 } else { 1 }
    }
    if a.in_progress_count != b.in_progress_count {
      return b.in_progress_count - a.in_progress_count
    }
    if a.overdue_count != b.overdue_count {
      return b.overdue_count - a.overdue_count
    }
    a.userid - b.userid
  })
  out
}

///|
/// Identify all overdue and stale risk tasks with calculated overdue_days and stale_days.
pub fn compute_risk_tasks(
  tasks : Array[TaskRecord],
  project_names : Map[Int32, String],
  now_ms : Int64,
  stale_days_threshold : Int32,
) -> Array[RiskTaskItem] {
  let out : Array[RiskTaskItem] = []
  for t in tasks {
    if is_task_completed(t) {
      continue
    }
    let ov = is_task_overdue(t, now_ms)
    let st = is_task_stale(t, now_ms, stale_days_threshold)
    if !ov && !st {
      continue
    }
    let risk_type = if ov && st {
      "both"
    } else if ov {
      "overdue"
    } else {
      "stale"
    }
    let overdue_days = if ov && t.end_at_ms > 0L {
      let d = ((now_ms - t.end_at_ms) / DAY_MS).to_int()
      if d < 1 { 1 } else { d }
    } else {
      0
    }
    let ref_ms = if t.updated_at_ms > 0L {
      t.updated_at_ms
    } else {
      t.created_at_ms
    }
    let stale_days = if ref_ms > 0L && now_ms > ref_ms {
      ((now_ms - ref_ms) / DAY_MS).to_int()
    } else {
      0
    }
    let (_, p_label, p_col) = normalize_priority_label(t.p_level, t.p_name)
    out.push({
      task_id: t.task_id,
      project_id: t.project_id,
      project_name: project_names
        .get(t.project_id)
        .unwrap_or("项目#\{t.project_id}"),
      name: t.name,
      column_name: t.column_name,
      flow_item_name: t.flow_item_name,
      p_level: t.p_level,
      p_name: p_label,
      p_color: if t.p_color != "" { t.p_color } else { p_col },
      owner_userid: t.owner_userid,
      assignee_ids: t.assignee_ids,
      end_at: format_opt_date_ms(t.end_at_ms),
      updated_at: format_opt_date_ms(t.updated_at_ms),
      is_overdue: ov,
      is_stale: st,
      risk_type,
      overdue_days,
      stale_days,
    })
  }
  // Sort: both > overdue > stale, then overdue_days desc, then stale_days desc
  let rank = fn(rt : String) -> Int32 {
    if rt == "both" { 3 } else if rt == "overdue" { 2 } else { 1 }
  }
  out.sort_by(fn(a, b) {
    let ra = rank(a.risk_type)
    let rb = rank(b.risk_type)
    if ra != rb {
      return rb - ra
    }
    if a.overdue_days != b.overdue_days {
      return b.overdue_days - a.overdue_days
    }
    if a.stale_days != b.stale_days {
      return b.stale_days - a.stale_days
    }
    a.task_id - b.task_id
  })
  out
}

///|
/// Build portfolio KPI summary from computed project health, delivery trend, workload, and risks.
pub fn compute_portfolio_kpi(
  projects : Array[ProjectHealthItem],
  trend : DeliveryTrendSummary,
  workload : Array[MemberWorkloadItem],
) -> PortfolioKpi {
  let mut in_prog : Int32 = 0
  let mut done : Int32 = 0
  let mut total : Int32 = 0
  let mut overdue : Int32 = 0
  let mut stale : Int32 = 0
  let mut red : Int32 = 0
  let mut yellow : Int32 = 0
  let mut green : Int32 = 0

  for p in projects {
    in_prog += p.in_progress_tasks
    done += p.completed_tasks
    total += p.total_tasks
    overdue += p.overdue_tasks
    stale += p.stale_tasks
    if p.health_status == "red" {
      red += 1
    } else if p.health_status == "yellow" {
      yellow += 1
    } else {
      green += 1
    }
  }
  let mut overloaded : Int32 = 0
  for m in workload {
    if m.is_overloaded {
      overloaded += 1
    }
  }
  {
    active_projects: projects.length(),
    in_progress_tasks: in_prog,
    completed_tasks: done,
    total_tasks: total,
    on_time_rate: trend.on_time_rate,
    overdue_tasks: overdue,
    stale_tasks: stale,
    red_projects: red,
    yellow_projects: yellow,
    green_projects: green,
    overloaded_members: overloaded,
  }
}

///|
/// Format weekly management BI report as DooTask Markdown with `.open-micro-app` card button.
pub fn format_weekly_report_markdown(
  report_name : String,
  app_id : String,
  now_ms : Int64,
  kpi : PortfolioKpi,
  projects : Array[ProjectHealthItem],
  workload : Array[MemberWorkloadItem],
  risks : Array[RiskTaskItem],
  include_overload~ : Bool = true,
  include_risks~ : Bool = true,
) -> String {
  let report_date = utc_ymd_from_ms(now_ms)
  let lines : Array[String] = [
    "**【跨项目效能周报】\{report_name}（\{report_date}）**",
    "- **活跃项目**：\{kpi.active_projects} 个（🟢 \{kpi.green_projects} · 🟡 \{kpi.yellow_projects} · 🔴 \{kpi.red_projects}）",
    "- **任务盘点**：进行中 \{kpi.in_progress_tasks} 项 / 累计完成 \{kpi.completed_tasks} 项 · 按期交付率 **\{kpi.on_time_rate}%**",
    "- **风险预警**：已逾期 **\{kpi.overdue_tasks}** 项 · 停滞预警 **\{kpi.stale_tasks}** 项 · 超负荷成员 **\{kpi.overloaded_members}** 人",
  ]

  // Red & Yellow projects
  let alert_projects : Array[ProjectHealthItem] = []
  for p in projects {
    if p.health_status == "red" || p.health_status == "yellow" {
      alert_projects.push(p)
    }
  }
  if !alert_projects.is_empty() {
    lines.push("")
    lines.push("**重点关注项目（红/黄灯）**")
    let cap = if alert_projects.length() > 5 { 5 } else { alert_projects.length() }
    for i in 0..<cap {
      let p = alert_projects[i]
      let icon = if p.health_status == "red" { "🔴" } else { "🟡" }
      lines.push(
        "- \{icon} **\{p.project_name}**（健康分 \{p.health_score}｜逾期 \{p.overdue_tasks}｜停滞 \{p.stale_tasks}｜进行中 \{p.in_progress_tasks}）",
      )
    }
  }

  if include_overload {
    let overloaded : Array[MemberWorkloadItem] = []
    for m in workload {
      if m.is_overloaded {
        overloaded.push(m)
      }
    }
    if !overloaded.is_empty() {
      lines.push("")
      lines.push("**超负荷成员预警**")
      let cap = if overloaded.length() > 5 { 5 } else { overloaded.length() }
      for i in 0..<cap {
        let m = overloaded[i]
        lines.push(
          "- 成员 #\{m.userid}：进行中 **\{m.in_progress_count}** 项（逾期 \{m.overdue_count} · 高优 \{m.high_priority_count}）",
        )
      }
    }
  }

  if include_risks && !risks.is_empty() {
    lines.push("")
    lines.push("**Top 逾期/停滞风险任务**")
    let cap = if risks.length() > 5 { 5 } else { risks.length() }
    for i in 0..<cap {
      let r = risks[i]
      let tag = if r.is_overdue {
        "逾期 \{r.overdue_days} 天"
      } else {
        "停滞 \{r.stale_days} 天"
      }
      lines.push("- [\{r.project_name}] \{r.name}（\{tag}）")
    }
  }

  let q : Map[String, String] = Map([])
  q["tab"] = "overview"
  lines.push("")
  lines.push(
    @plugin_kit.build_open_micro_app_link(
      app_id,
      "打开 BI 驾驶舱查看详情",
      query=q,
      app_key="home",
    ),
  )
  lines.join("\n")
}
