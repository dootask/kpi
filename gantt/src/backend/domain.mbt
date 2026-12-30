///|
/// Pure domain algorithms for DooTask Project Gantt & Resource Scheduling:
/// - Millisecond-safe date/time normalization (always passes ms Int64 to @plugin_kit.format_date_utc)
/// - Tolerant DooTask project / column / task JSON parsing
/// - Member swimlane interval packing & daily overlap conflict detection
/// - Directed dependency cycle detection (DFS)
/// - Critical Path Method (CPM) forward/backward pass over FS/SS/FF dependencies
/// - Cascade downstream schedule shifting
/// - Baseline snapshot variance calculation
/// - Cryptographic share password hashing & constant-time verification

///|
pub fn round1(v : Double) -> Double {
  let scaled = (v * 10.0).round()
  scaled / 10.0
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
fn parse_int_slice(s : String, start : Int, len : Int) -> Int32? {
  if start < 0 || start + len > s.length() {
    return None
  }
  let sub = s[start:start + len].to_owned()
  let v = @string.parse_int(sub) catch { _ => return None }
  Some(v)
}

///|
/// Format Unix milliseconds (`Int64`) as `"YYYY-MM-DD"`. Always passes milliseconds to `@plugin_kit.format_date_utc`.
pub fn format_opt_ymd_ms(ms : Int64) -> String {
  if ms <= 0L {
    ""
  } else {
    @plugin_kit.format_date_utc(ms)
  }
}

///|
/// Format Unix milliseconds (`Int64`) as `"YYYY-MM-DD HH:mm"` for DooTask `api/project/task/update` `times` payload.
pub fn format_dootask_times_str(ms : Int64) -> String {
  if ms <= 0L {
    return ""
  }
  let dt = @plugin_kit.unix_ms_to_datetime(ms)
  let ymd = @plugin_kit.format_date_utc(ms)
  "\{ymd} \{pad2(dt.hour)}:\{pad2(dt.minute)}"
}

///|
/// Floor a Unix millisecond timestamp to UTC 00:00:00.000 of that day.
pub fn day_start_utc_ms(ms : Int64) -> Int64 {
  if ms <= 0L {
    return 0L
  }
  let rem = ms % DAY_MS
  if rem < 0L {
    ms - rem - DAY_MS
  } else {
    ms - rem
  }
}

///|
/// Inclusive calendar day span between start and end timestamps (minimum 1 day when both valid).
pub fn duration_days_inclusive(start_ms : Int64, end_ms : Int64) -> Int32 {
  if start_ms <= 0L || end_ms <= 0L {
    return 0
  }
  let s = day_start_utc_ms(start_ms)
  let e = day_start_utc_ms(end_ms)
  if e < s {
    return 1
  }
  ((e - s) / DAY_MS).to_int() + 1
}

///|
/// Parse DooTask datetime strings (`"YYYY-MM-DD HH:MM:SS"`, `"YYYY-MM-DD HH:MM"`,
/// ISO-8601 `"YYYY-MM-DDTHH:MM:SSZ"`, `"YYYY-MM-DD"`, or Unix numeric sec/ms) into Unix ms (`Int64`).
pub fn parse_dootask_datetime_ms(raw : String) -> Int64 {
  let s = raw.trim().to_owned()
  if s == "" || s == "0" || s == "null" || s == "0000-00-00 00:00:00" {
    return 0L
  }
  if @plugin_kit.parse_iso_to_ms(s) is Some(ms) && ms > 0L {
    return ms
  }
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
        if s.length() >= 16 && (s[10] == ' ' || s[10] == 'T') && s[13] == ':' {
          hh = parse_int_slice(s, 11, 2).unwrap_or(0)
          mm = parse_int_slice(s, 14, 2).unwrap_or(0)
          if s.length() >= 19 && s[16] == ':' {
            ss = parse_int_slice(s, 17, 2).unwrap_or(0)
          }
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
    if acc < 10_000_000_000L {
      return acc * 1000L
    }
    return acc
  }
  0L
}

///|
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
fn parse_json_time_ms(m : Map[String, Json], key : String) -> Int64 {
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
/// Tolerant parser for DooTask `api/project/lists` project JSON.
pub fn parse_dootask_project_json(
  raw : Json,
  synced_at_ms : Int64,
) -> ProjectRecord? {
  guard raw is Object(m) else { return None }
  let project_id = json_int(m, "id", 0)
  if project_id <= 0 {
    return None
  }
  let name = json_str(m, "name", "").trim().to_owned()
  if name == "" {
    return None
  }
  let archived_at = parse_json_time_ms(m, "archived_at")
  let archived = archived_at > 0L || json_bool(m, "archived", false)
  let member_ids : Array[Int32] = []
  let owner_userid = json_int(m, "owner_userid", json_int(m, "userid", 0))
  if owner_userid > 0 {
    member_ids.push(owner_userid)
  }
  for uid in json_int_array(m, "userid_list") {
    if !member_ids.contains(uid) {
      member_ids.push(uid)
    }
  }
  if m.get("project_user") is Some(Array(arr)) {
    for item in arr {
      if item is Object(um) {
        let uid = json_int(um, "userid", 0)
        if uid > 0 && !member_ids.contains(uid) {
          member_ids.push(uid)
        }
      }
    }
  }
  Some({
    project_id,
    name,
    description: json_str(m, "desc", json_str(m, "description", "")),
    owner_userid,
    personal: json_bool(m, "personal", false),
    archived,
    member_ids,
    task_num: json_int(m, "task_num", 0),
    task_complete: json_int(m, "task_complete", 0),
    created_at_ms: parse_json_time_ms(m, "created_at"),
    updated_at_ms: parse_json_time_ms(m, "updated_at"),
    synced_at_ms,
  })
}

///|
/// Tolerant parser for DooTask `api/project/column/lists` column JSON.
pub fn parse_dootask_column_json(
  raw : Json,
  fallback_project_id : Int32,
  synced_at_ms : Int64,
) -> ColumnRecord? {
  guard raw is Object(m) else { return None }
  let column_id = json_int(m, "id", 0)
  if column_id <= 0 {
    return None
  }
  let project_id = json_int(m, "project_id", fallback_project_id)
  let name = json_str(m, "name", "").trim().to_owned()
  Some({
    column_id,
    project_id,
    name: if name == "" { "列表#\{column_id}" } else { name },
    color: json_str(m, "color", ""),
    sort: json_int(m, "sort", 0),
    synced_at_ms,
  })
}

///|
/// Tolerant parser for DooTask `api/project/task/lists` task JSON.
pub fn parse_dootask_task_json(
  raw : Json,
  fallback_project_id : Int32,
  synced_at_ms : Int64,
) -> TaskRecord? {
  guard raw is Object(m) else { return None }
  let task_id = json_int(m, "id", json_int(m, "task_id", 0))
  if task_id <= 0 {
    return None
  }
  let deleted_at = parse_json_time_ms(m, "deleted_at")
  let archived_at = parse_json_time_ms(m, "archived_at")
  if deleted_at > 0L || archived_at > 0L {
    return None
  }
  let name = json_str(m, "name", "").trim().to_owned()
  let project_id = json_int(m, "project_id", fallback_project_id)
  let parent_id = json_int(m, "parent_id", 0)
  let column_id = json_int(m, "column_id", 0)
  let column_name = json_str(m, "column_name", "")

  let mut owner_userid = json_int(m, "owner_userid", 0)
  let assignee_ids : Array[Int32] = []
  if m.get("task_user") is Some(Array(arr)) {
    for item in arr {
      if item is Object(um) {
        let uid = json_int(um, "userid", 0)
        let is_owner = json_int(um, "owner", 0) > 0
        if uid > 0 {
          if is_owner {
            if owner_userid == 0 {
              owner_userid = uid
            }
            if !assignee_ids.contains(uid) {
              assignee_ids.push(uid)
            }
          }
        }
      }
    }
    // If no explicit owner flag, fall back to all listed task_user entries
    if assignee_ids.is_empty() {
      for item in arr {
        if item is Object(um) {
          let uid = json_int(um, "userid", 0)
          if uid > 0 && !assignee_ids.contains(uid) {
            assignee_ids.push(uid)
          }
        }
      }
    }
  }
  if assignee_ids.is_empty() {
    for uid in json_int_array(m, "owner") {
      if !assignee_ids.contains(uid) {
        assignee_ids.push(uid)
      }
    }
  }
  if owner_userid > 0 && !assignee_ids.contains(owner_userid) {
    assignee_ids.push(owner_userid)
  }
  if owner_userid == 0 && !assignee_ids.is_empty() {
    owner_userid = assignee_ids[0]
  }

  let start_at_ms = parse_json_time_ms(m, "start_at")
  let mut end_at_ms = parse_json_time_ms(m, "end_at")
  if start_at_ms > 0L && end_at_ms > 0L && end_at_ms < start_at_ms {
    end_at_ms = start_at_ms
  }

  Some({
    task_id,
    project_id,
    parent_id,
    column_id,
    column_name,
    name: if name == "" { "任务#\{task_id}" } else { name },
    p_level: json_int(m, "p_level", 0),
    p_name: json_str(m, "p_name", ""),
    p_color: json_str(m, "p_color", ""),
    flow_item_name: json_str(m, "flow_item_name", ""),
    owner_userid,
    assignee_ids,
    start_at_ms,
    end_at_ms,
    complete_at_ms: parse_json_time_ms(m, "complete_at"),
    created_at_ms: parse_json_time_ms(m, "created_at"),
    updated_at_ms: parse_json_time_ms(m, "updated_at"),
    sort: json_int(m, "sort", 0),
    synced_at_ms,
  })
}

///|
/// Compute member resource swimlanes:
/// - Automatically packs overlapping tasks into stacked sub-lanes (`lane_index`)
/// - Detects exact daily schedule conflicts (>= 2 tasks overlapping on the same day)
/// - Computes max parallel load, conflict days, and saturation percentage
pub fn compute_member_schedules(
  tasks : Array[TaskRecord],
  now_ms : Int64,
  include_completed~ : Bool = false,
) -> Array[MemberSwimlane] {
  let by_member : Map[Int32, Array[TaskRecord]] = Map([])
  let member_order : Array[Int32] = []

  // Determine overall active timeline window across all scheduled tasks for saturation denominator
  let mut global_min_day : Int64 = 0L
  let mut global_max_day : Int64 = 0L

  for t in tasks {
    if !include_completed && t.complete_at_ms > 0L {
      continue
    }
    if t.start_at_ms <= 0L || t.end_at_ms <= 0L {
      continue
    }
    let s_day = day_start_utc_ms(t.start_at_ms)
    let e_day = day_start_utc_ms(t.end_at_ms)
    let eff_e_day = if e_day < s_day { s_day } else { e_day }
    if global_min_day == 0L || s_day < global_min_day {
      global_min_day = s_day
    }
    if global_max_day == 0L || eff_e_day > global_max_day {
      global_max_day = eff_e_day
    }

    let assignees : Array[Int32] = if !t.assignee_ids.is_empty() {
      t.assignee_ids
    } else if t.owner_userid > 0 {
      [t.owner_userid]
    } else {
      []
    }
    for uid in assignees {
      if uid <= 0 {
        continue
      }
      match by_member.get(uid) {
        Some(arr) => arr.push(t)
        None => {
          by_member[uid] = [t]
          member_order.push(uid)
        }
      }
    }
  }

  let window_days : Int32 = if global_min_day > 0L &&
    global_max_day >= global_min_day {
    let span = ((global_max_day - global_min_day) / DAY_MS).to_int() + 1
    if span < 14 { 14 } else if span > 90 { 90 } else { span }
  } else {
    14
  }

  let out : Array[MemberSwimlane] = []
  for uid in member_order {
    let mtasks = by_member.get(uid).unwrap_or([])
    mtasks.sort_by(fn(a, b) {
      let sa = day_start_utc_ms(a.start_at_ms)
      let sb = day_start_utc_ms(b.start_at_ms)
      if sa < sb {
        -1
      } else if sa > sb {
        1
      } else {
        let ea = day_start_utc_ms(a.end_at_ms)
        let eb = day_start_utc_ms(b.end_at_ms)
        if ea < eb {
          -1
        } else if ea > eb {
          1
        } else {
          a.task_id - b.task_id
        }
      }
    })

    // 1. Greedy interval packing into sub-lanes (day-inclusive overlap: next.start_day <= lane_end_day => overlaps)
    let lane_ends : Array[Int64] = []
    let raw_placements : Array[(TaskRecord, Int32, Int64, Int64)] = []
    let mut active_tasks : Int32 = 0
    let mut overdue_tasks : Int32 = 0

    for t in mtasks {
      if t.complete_at_ms == 0L {
        active_tasks += 1
        if t.end_at_ms < now_ms {
          overdue_tasks += 1
        }
      }
      let s_day = day_start_utc_ms(t.start_at_ms)
      let raw_e_day = day_start_utc_ms(t.end_at_ms)
      let e_day = if raw_e_day < s_day { s_day } else { raw_e_day }
      let mut chosen_lane : Int32 = -1
      for i in 0..<lane_ends.length() {
        if lane_ends[i] < s_day {
          chosen_lane = i
          lane_ends[i] = e_day
          break
        }
      }
      if chosen_lane < 0 {
        chosen_lane = lane_ends.length()
        lane_ends.push(e_day)
      }
      raw_placements.push((t, chosen_lane, s_day, e_day))
    }

    // 2. Sweep-line over discrete day boundaries [s_day, e_day + DAY_MS) to find exact conflict segments
    let points : Array[Int64] = []
    for item in raw_placements {
      let (_, _, s_day, e_day) = item
      let end_excl = e_day + DAY_MS
      if !points.contains(s_day) {
        points.push(s_day)
      }
      if !points.contains(end_excl) {
        points.push(end_excl)
      }
    }
    points.sort_by(fn(a, b) {
      if a < b { -1 } else if a > b { 1 } else { 0 }
    })

    let conflicts : Array[ConflictSegment] = []
    let conflicting_task_ids : Map[Int32, Bool] = Map([])
    let mut max_parallel : Int32 = 0
    let mut conflict_days : Int32 = 0
    let mut scheduled_days : Int32 = 0

    if points.length() >= 2 {
      for i in 0..<(points.length() - 1) {
        let seg_start = points[i]
        let seg_end_excl = points[i + 1]
        if seg_end_excl <= seg_start {
          continue
        }
        let seg_days = ((seg_end_excl - seg_start) / DAY_MS).to_int()
        let active_ids : Array[Int32] = []
        for item in raw_placements {
          let (t, _, s_day, e_day) = item
          if s_day <= seg_start && e_day + DAY_MS >= seg_end_excl {
            active_ids.push(t.task_id)
          }
        }
        let cnt = active_ids.length()
        if cnt > max_parallel {
          max_parallel = cnt
        }
        if cnt >= 1 {
          scheduled_days += seg_days
        }
        if cnt >= 2 {
          conflict_days += seg_days
          for tid in active_ids {
            conflicting_task_ids[tid] = true
          }
          conflicts.push({
            start_at_ms: seg_start,
            end_at_ms: seg_end_excl - DAY_MS,
            parallel_count: cnt,
            task_ids: active_ids,
          })
        }
      }
    }

    let placements : Array[MemberTaskPlacement] = []
    for item in raw_placements {
      let (t, lane_idx, _, _) = item
      placements.push({
        task_id: t.task_id,
        project_id: t.project_id,
        lane_index: lane_idx,
        start_at_ms: t.start_at_ms,
        end_at_ms: t.end_at_ms,
        has_conflict: conflicting_task_ids.contains(t.task_id),
      })
    }

    let raw_sat = scheduled_days.to_double() * 100.0 / window_days.to_double()
    let saturation_pct = round1(if raw_sat > 100.0 { 100.0 } else { raw_sat })

    out.push({
      userid: uid,
      lane_count: if lane_ends.is_empty() { 1 } else { lane_ends.length() },
      total_tasks: mtasks.length(),
      active_tasks,
      overdue_tasks,
      max_parallel,
      conflict_days,
      has_conflict: conflict_days > 0,
      scheduled_days,
      saturation_pct,
      placements,
      conflicts,
    })
  }

  // Sort members with conflicts first, then by active tasks desc, then userid asc
  out.sort_by(fn(a, b) {
    if a.has_conflict != b.has_conflict {
      if a.has_conflict { -1 } else { 1 }
    } else if a.conflict_days != b.conflict_days {
      b.conflict_days - a.conflict_days
    } else if a.active_tasks != b.active_tasks {
      b.active_tasks - a.active_tasks
    } else {
      a.userid - b.userid
    }
  })
  out
}

///|
/// Normalize dependency type string (`"FS"` | `"SS"` | `"FF"`).
pub fn normalize_dep_type(raw : String) -> String? {
  let up = raw.trim().to_owned().to_upper()
  if up == "FS" || up == "SS" || up == "FF" {
    Some(up)
  } else {
    None
  }
}

///|
/// Directed cycle detection (DFS): checks if adding edge `pred -> succ` creates a cycle.
/// Returns `Some(cycle_path)` if a cycle would be formed, or `None` if acyclic.
pub fn detect_dependency_cycle(
  existing : Array[DependencyRecord],
  pred_task_id : Int32,
  succ_task_id : Int32,
) -> Array[Int32]? {
  if pred_task_id == succ_task_id {
    return Some([pred_task_id, succ_task_id])
  }
  let adj : Map[Int32, Array[Int32]] = Map([])
  for dep in existing {
    match adj.get(dep.predecessor_task_id) {
      Some(arr) => arr.push(dep.successor_task_id)
      None => adj[dep.predecessor_task_id] = [dep.successor_task_id]
    }
  }
  // Check if pred_task_id is reachable from succ_task_id in existing graph
  let visited : Map[Int32, Bool] = Map([])
  let parent : Map[Int32, Int32] = Map([])
  let stack : Array[Int32] = [succ_task_id]
  visited[succ_task_id] = true

  while !stack.is_empty() {
    let cur = stack.pop().unwrap()
    if cur == pred_task_id {
      // Reconstruct cycle path: pred -> succ -> ... -> pred
      let rev_path : Array[Int32] = [pred_task_id]
      let mut node = pred_task_id
      while node != succ_task_id {
        match parent.get(node) {
          Some(p) => {
            rev_path.push(p)
            node = p
          }
          None => break
        }
      }
      rev_path.push(pred_task_id)
      let path : Array[Int32] = []
      let mut idx = rev_path.length() - 1
      while idx >= 0 {
        path.push(rev_path[idx])
        idx -= 1
      }
      return Some(path)
    }
    for nxt in adj.get(cur).unwrap_or([]) {
      if !visited.contains(nxt) {
        visited[nxt] = true
        parent[nxt] = cur
        stack.push(nxt)
      }
    }
  }
  None
}

///|
/// Compute Critical Path Method (CPM) over scheduled tasks and dependencies (FS/SS/FF).
pub fn compute_critical_path(
  tasks : Array[TaskRecord],
  deps : Array[DependencyRecord],
) -> CriticalPathResult {
  let task_map : Map[Int32, TaskRecord] = Map([])
  let dur_map : Map[Int32, Int64] = Map([])
  let node_ids : Array[Int32] = []

  for t in tasks {
    if t.start_at_ms > 0L && t.end_at_ms > 0L {
      task_map[t.task_id] = t
      let d = duration_days_inclusive(t.start_at_ms, t.end_at_ms).to_int64()
      dur_map[t.task_id] = if d < 1L { 1L } else { d }
      node_ids.push(t.task_id)
    }
  }

  if node_ids.is_empty() {
    return {
      critical_task_ids: [],
      critical_dependency_ids: [],
      slack_days_by_task: Map([]),
      project_span_days: 0,
    }
  }

  // Filter valid dependencies between scheduled tasks
  let valid_deps : Array[DependencyRecord] = []
  let out_edges : Map[Int32, Array[DependencyRecord]] = Map([])
  let in_edges : Map[Int32, Array[DependencyRecord]] = Map([])
  let in_deg : Map[Int32, Int32] = Map([])

  for tid in node_ids {
    out_edges[tid] = []
    in_edges[tid] = []
    in_deg[tid] = 0
  }
  for dep in deps {
    if task_map.contains(dep.predecessor_task_id) &&
      task_map.contains(dep.successor_task_id) &&
      dep.predecessor_task_id != dep.successor_task_id {
      valid_deps.push(dep)
      out_edges.get(dep.predecessor_task_id).unwrap().push(dep)
      in_edges.get(dep.successor_task_id).unwrap().push(dep)
      in_deg[dep.successor_task_id] = in_deg.get(dep.successor_task_id).unwrap_or(0) +
        1
    }
  }

  // Kahn's topological sort
  let queue : Array[Int32] = []
  for tid in node_ids {
    if in_deg.get(tid).unwrap_or(0) == 0 {
      queue.push(tid)
    }
  }
  let topo : Array[Int32] = []
  let mut head = 0
  while head < queue.length() {
    let u = queue[head]
    head += 1
    topo.push(u)
    for dep in out_edges.get(u).unwrap_or([]) {
      let v = dep.successor_task_id
      let nd = in_deg.get(v).unwrap_or(1) - 1
      in_deg[v] = nd
      if nd == 0 {
        queue.push(v)
      }
    }
  }
  // Append any unvisited nodes safely
  for tid in node_ids {
    if !topo.contains(tid) {
      topo.push(tid)
    }
  }

  // Normalize baseline day 0 = earliest task start day
  let mut min_start_day : Int64 = 0L
  for tid in node_ids {
    let t = task_map.get(tid).unwrap()
    let sd = day_start_utc_ms(t.start_at_ms) / DAY_MS
    if min_start_day == 0L || sd < min_start_day {
      min_start_day = sd
    }
  }

  // Forward pass (in relative days from min_start_day)
  let es : Map[Int32, Int64] = Map([])
  let ef : Map[Int32, Int64] = Map([])
  for tid in topo {
    let t = task_map.get(tid).unwrap()
    let dur = dur_map.get(tid).unwrap_or(1L)
    let mut early_start = day_start_utc_ms(t.start_at_ms) / DAY_MS -
      min_start_day
    if early_start < 0L {
      early_start = 0L
    }
    for dep in in_edges.get(tid).unwrap_or([]) {
      let pred_es = es.get(dep.predecessor_task_id).unwrap_or(0L)
      let pred_ef = ef.get(dep.predecessor_task_id).unwrap_or(0L)
      let lag = dep.lag_days.to_int64()
      let req_es = if dep.dep_type == "SS" {
        pred_es + lag
      } else if dep.dep_type == "FF" {
        pred_ef + lag - dur
      } else {
        // FS
        pred_ef + lag
      }
      if req_es > early_start {
        early_start = req_es
      }
    }
    es[tid] = early_start
    ef[tid] = early_start + dur
  }

  let mut project_finish : Int64 = 0L
  for tid in topo {
    let f = ef.get(tid).unwrap_or(0L)
    if f > project_finish {
      project_finish = f
    }
  }

  // Backward pass
  let ls : Map[Int32, Int64] = Map([])
  let lf : Map[Int32, Int64] = Map([])
  let mut idx = topo.length() - 1
  while idx >= 0 {
    let tid = topo[idx]
    let dur = dur_map.get(tid).unwrap_or(1L)
    let mut late_finish = project_finish
    for dep in out_edges.get(tid).unwrap_or([]) {
      let succ_ls = ls.get(dep.successor_task_id).unwrap_or(project_finish)
      let succ_lf = lf.get(dep.successor_task_id).unwrap_or(project_finish)
      let lag = dep.lag_days.to_int64()
      let allowed_lf = if dep.dep_type == "SS" {
        succ_ls - lag + dur
      } else if dep.dep_type == "FF" {
        succ_lf - lag
      } else {
        // FS
        succ_ls - lag
      }
      if allowed_lf < late_finish {
        late_finish = allowed_lf
      }
    }
    lf[tid] = late_finish
    ls[tid] = late_finish - dur
    idx -= 1
  }

  let slack_days_by_task : Map[Int32, Int32] = Map([])
  let critical_task_ids : Array[Int32] = []
  let critical_set : Map[Int32, Bool] = Map([])

  for tid in topo {
    let e_s = es.get(tid).unwrap_or(0L)
    let l_s = ls.get(tid).unwrap_or(e_s)
    let slack = if l_s - e_s < 0L { 0 } else { (l_s - e_s).to_int() }
    slack_days_by_task[tid] = slack
    if slack == 0 {
      critical_task_ids.push(tid)
      critical_set[tid] = true
    }
  }

  let critical_dependency_ids : Array[String] = []
  for dep in valid_deps {
    if critical_set.contains(dep.predecessor_task_id) &&
      critical_set.contains(dep.successor_task_id) {
      let pred_es = es.get(dep.predecessor_task_id).unwrap_or(0L)
      let pred_ef = ef.get(dep.predecessor_task_id).unwrap_or(0L)
      let succ_es = es.get(dep.successor_task_id).unwrap_or(0L)
      let succ_ef = ef.get(dep.successor_task_id).unwrap_or(0L)
      let lag = dep.lag_days.to_int64()
      let tight = if dep.dep_type == "SS" {
        pred_es + lag == succ_es
      } else if dep.dep_type == "FF" {
        pred_ef + lag == succ_ef
      } else {
        pred_ef + lag == succ_es
      }
      if tight {
        critical_dependency_ids.push(dep.id)
      }
    }
  }

  {
    critical_task_ids,
    critical_dependency_ids,
    slack_days_by_task,
    project_span_days: project_finish.to_int(),
  }
}

///|
/// Compute downstream cascade shifts when an anchor task is moved to `[new_start_ms, new_end_ms]`.
/// Preserves each downstream task's original duration and supports FS/SS/FF + lagDays.
pub fn compute_cascade_shifts(
  tasks : Array[TaskRecord],
  deps : Array[DependencyRecord],
  anchor_task_id : Int32,
  new_start_ms : Int64,
  new_end_ms : Int64,
) -> Array[CascadeShiftItem] {
  let task_map : Map[Int32, TaskRecord] = Map([])
  let cur_start : Map[Int32, Int64] = Map([])
  let cur_end : Map[Int32, Int64] = Map([])
  for t in tasks {
    task_map[t.task_id] = t
    cur_start[t.task_id] = t.start_at_ms
    cur_end[t.task_id] = t.end_at_ms
  }
  if !task_map.contains(anchor_task_id) {
    return []
  }

  let out_edges : Map[Int32, Array[DependencyRecord]] = Map([])
  for dep in deps {
    match out_edges.get(dep.predecessor_task_id) {
      Some(arr) => arr.push(dep)
      None => out_edges[dep.predecessor_task_id] = [dep]
    }
  }

  // Apply anchor new schedule
  cur_start[anchor_task_id] = new_start_ms
  cur_end[anchor_task_id] = new_end_ms

  // BFS/relaxation over downstream tasks (bounded by max iterations to remain safe even on malformed data)
  let queue : Array[Int32] = [anchor_task_id]
  let shifted : Map[Int32, Bool] = Map([])
  let mut steps : Int32 = 0
  let max_steps : Int32 = (tasks.length() + 1) * (deps.length() + 2) + 32

  let mut head = 0
  while head < queue.length() && steps < max_steps {
    let pred_id = queue[head]
    head += 1
    steps += 1

    let pred_s = cur_start.get(pred_id).unwrap_or(0L)
    let pred_e = cur_end.get(pred_id).unwrap_or(0L)
    if pred_s <= 0L || pred_e <= 0L {
      continue
    }
    let pred_s_day = day_start_utc_ms(pred_s)
    let pred_e_day = day_start_utc_ms(pred_e)

    for dep in out_edges.get(pred_id).unwrap_or([]) {
      let succ_id = dep.successor_task_id
      if succ_id == anchor_task_id {
        continue
      }
      guard task_map.get(succ_id) is Some(_) else { continue }
      let succ_s = cur_start.get(succ_id).unwrap_or(0L)
      let succ_e = cur_end.get(succ_id).unwrap_or(0L)
      if succ_s <= 0L || succ_e <= 0L {
        continue
      }
      let succ_dur_ms = if succ_e > succ_s { succ_e - succ_s } else { 0L }
      let succ_s_day = day_start_utc_ms(succ_s)
      let succ_e_day = day_start_utc_ms(succ_e)
      let succ_time_of_day = succ_s - succ_s_day
      let lag_ms = dep.lag_days.to_int64() * DAY_MS

      let req_start_day = if dep.dep_type == "SS" {
        pred_s_day + lag_ms
      } else if dep.dep_type == "FF" {
        let succ_span_days = succ_e_day - succ_s_day
        pred_e_day + lag_ms - succ_span_days
      } else {
        // FS: successor starts on or after (predecessor end day + 1 day + lag)
        pred_e_day + DAY_MS + lag_ms
      }

      if req_start_day > succ_s_day {
        let shifted_start = req_start_day + succ_time_of_day
        let shifted_end = shifted_start + succ_dur_ms
        cur_start[succ_id] = shifted_start
        cur_end[succ_id] = shifted_end
        shifted[succ_id] = true
        queue.push(succ_id)
      }
    }
  }

  let out : Array[CascadeShiftItem] = []
  for t in tasks {
    if shifted.contains(t.task_id) {
      let ns = cur_start.get(t.task_id).unwrap_or(t.start_at_ms)
      let ne = cur_end.get(t.task_id).unwrap_or(t.end_at_ms)
      let delta_days = ((day_start_utc_ms(ns) - day_start_utc_ms(t.start_at_ms)) /
      DAY_MS).to_int()
      out.push({
        task_id: t.task_id,
        project_id: t.project_id,
        task_name: t.name,
        old_start_at_ms: t.start_at_ms,
        old_end_at_ms: t.end_at_ms,
        new_start_at_ms: ns,
        new_end_at_ms: ne,
        delta_days,
      })
    }
  }
  out.sort_by(fn(a, b) {
    if a.new_start_at_ms < b.new_start_at_ms {
      -1
    } else if a.new_start_at_ms > b.new_start_at_ms {
      1
    } else {
      a.task_id - b.task_id
    }
  })
  out
}

///|
/// Compute baseline variance diffs and summary statistics for current tasks vs a baseline snapshot.
pub fn compute_baseline_diffs(
  baseline : BaselineRecord,
  items : Array[BaselineItemRecord],
  tasks : Array[TaskRecord],
) -> (Map[Int32, BaselineDiff], BaselineSummary) {
  let item_map : Map[Int32, BaselineItemRecord] = Map([])
  for it in items {
    item_map[it.task_id] = it
  }
  let diffs : Map[Int32, BaselineDiff] = Map([])
  let mut compared_count : Int32 = 0
  let mut delayed_count : Int32 = 0
  let mut ahead_count : Int32 = 0
  let mut on_track_count : Int32 = 0
  let mut max_delay_days : Int32 = 0

  for t in tasks {
    if t.start_at_ms <= 0L || t.end_at_ms <= 0L {
      continue
    }
    match item_map.get(t.task_id) {
      Some(b) if b.start_at_ms > 0L && b.end_at_ms > 0L => {
        let start_delta = ((day_start_utc_ms(t.start_at_ms) -
          day_start_utc_ms(b.start_at_ms)) /
        DAY_MS).to_int()
        let end_delta = ((day_start_utc_ms(t.end_at_ms) -
          day_start_utc_ms(b.end_at_ms)) /
        DAY_MS).to_int()
        diffs[t.task_id] = {
          task_id: t.task_id,
          baseline_start_at_ms: b.start_at_ms,
          baseline_end_at_ms: b.end_at_ms,
          start_delta_days: start_delta,
          end_delta_days: end_delta,
        }
        compared_count += 1
        if end_delta > 0 {
          delayed_count += 1
          if end_delta > max_delay_days {
            max_delay_days = end_delta
          }
        } else if end_delta < 0 {
          ahead_count += 1
        } else {
          on_track_count += 1
        }
      }
      _ => ()
    }
  }

  let summary : BaselineSummary = {
    baseline_id: baseline.id,
    baseline_name: baseline.name,
    compared_count,
    delayed_count,
    ahead_count,
    on_track_count,
    max_delay_days,
  }
  (diffs, summary)
}

///|
/// Hash a share link password with per-link cryptographic salt using SHA-256.
pub fn hash_share_password(salt : String, password : String) -> String {
  if password == "" {
    return ""
  }
  let raw = "gantt-share-v1:\{salt}:\{password}"
  let bytes = @utf8.encode(raw)
  @plugin_kit.sha256_hex(bytes)
}

///|
/// Constant-time verification of a share link password.
pub fn verify_share_password(
  salt : String,
  expected_hash : String,
  candidate : String,
) -> Bool {
  if expected_hash == "" {
    return true
  }
  if candidate == "" {
    return false
  }
  let actual = hash_share_password(salt, candidate)
  @plugin_kit.constant_time_eq_str(actual, expected_hash)
}
