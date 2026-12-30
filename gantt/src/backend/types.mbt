///|
/// Core data types and JSON serializers for DooTask Project Gantt & Resource Scheduling.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const APP_PREFIX : String = "/apps/gantt"

///|
pub const DAY_MS : Int64 = 86_400_000L

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  version : String
  admin_user_ids : Array[Int32]
  default_scale : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(m)
}

///|
pub(all) struct ProjectRecord {
  project_id : Int32
  name : String
  description : String
  owner_userid : Int32
  personal : Bool
  archived : Bool
  member_ids : Array[Int32]
  task_num : Int32
  task_complete : Int32
  created_at_ms : Int64
  updated_at_ms : Int64
  synced_at_ms : Int64
}

///|
pub fn ProjectRecord::to_json(
  self : ProjectRecord,
  sanitized~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["projectId"] = Json::number(self.project_id.to_double())
  m["name"] = Json::string(self.name)
  m["description"] = Json::string(self.description)
  if !sanitized {
    m["ownerUserid"] = Json::number(self.owner_userid.to_double())
    m["memberIds"] = int_array_to_json(self.member_ids)
  }
  m["personal"] = Json::boolean(self.personal)
  m["archived"] = Json::boolean(self.archived)
  m["taskNum"] = Json::number(self.task_num.to_double())
  m["taskComplete"] = Json::number(self.task_complete.to_double())
  m["updatedAtMs"] = Json::number(self.updated_at_ms.to_double())
  m["syncedAtMs"] = Json::number(self.synced_at_ms.to_double())
  Json::object(m)
}

///|
pub(all) struct ColumnRecord {
  column_id : Int32
  project_id : Int32
  name : String
  color : String
  sort : Int32
  synced_at_ms : Int64
}

///|
pub fn ColumnRecord::to_json(self : ColumnRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["columnId"] = Json::number(self.column_id.to_double())
  m["projectId"] = Json::number(self.project_id.to_double())
  m["name"] = Json::string(self.name)
  m["color"] = Json::string(self.color)
  m["sort"] = Json::number(self.sort.to_double())
  Json::object(m)
}

///|
pub(all) struct TaskRecord {
  task_id : Int32
  project_id : Int32
  parent_id : Int32
  column_id : Int32
  column_name : String
  name : String
  p_level : Int32
  p_name : String
  p_color : String
  flow_item_name : String
  owner_userid : Int32
  assignee_ids : Array[Int32]
  start_at_ms : Int64
  end_at_ms : Int64
  complete_at_ms : Int64
  created_at_ms : Int64
  updated_at_ms : Int64
  sort : Int32
  synced_at_ms : Int64
}

///|
pub fn TaskRecord::to_json(
  self : TaskRecord,
  now_ms : Int64,
  baseline_diff? : BaselineDiff? = None,
  is_critical? : Bool = false,
  slack_days? : Int32 = -1,
) -> Json {
  let m : Map[String, Json] = Map([])
  let completed = self.complete_at_ms > 0L
  let scheduled = self.start_at_ms > 0L && self.end_at_ms > 0L
  let overdue = !completed && self.end_at_ms > 0L && self.end_at_ms < now_ms
  let duration_days = if scheduled {
    duration_days_inclusive(self.start_at_ms, self.end_at_ms)
  } else {
    0
  }
  m["taskId"] = Json::number(self.task_id.to_double())
  m["projectId"] = Json::number(self.project_id.to_double())
  m["parentId"] = Json::number(self.parent_id.to_double())
  m["columnId"] = Json::number(self.column_id.to_double())
  m["columnName"] = Json::string(self.column_name)
  m["name"] = Json::string(self.name)
  m["pLevel"] = Json::number(self.p_level.to_double())
  m["pName"] = Json::string(self.p_name)
  m["pColor"] = Json::string(self.p_color)
  m["flowItemName"] = Json::string(self.flow_item_name)
  m["ownerUserid"] = Json::number(self.owner_userid.to_double())
  m["assigneeIds"] = int_array_to_json(self.assignee_ids)
  m["startAtMs"] = Json::number(self.start_at_ms.to_double())
  m["endAtMs"] = Json::number(self.end_at_ms.to_double())
  m["startDate"] = Json::string(format_opt_ymd_ms(self.start_at_ms))
  m["endDate"] = Json::string(format_opt_ymd_ms(self.end_at_ms))
  m["completeAtMs"] = Json::number(self.complete_at_ms.to_double())
  m["completed"] = Json::boolean(completed)
  m["scheduled"] = Json::boolean(scheduled)
  m["overdue"] = Json::boolean(overdue)
  m["durationDays"] = Json::number(duration_days.to_double())
  m["sort"] = Json::number(self.sort.to_double())
  m["isCritical"] = Json::boolean(is_critical)
  if slack_days >= 0 {
    m["slackDays"] = Json::number(slack_days.to_double())
  } else {
    m["slackDays"] = Json::null()
  }
  match baseline_diff {
    Some(diff) => m["baseline"] = diff.to_json()
    None => m["baseline"] = Json::null()
  }
  Json::object(m)
}

///|
pub(all) struct UserPreference {
  userid : Int32
  selected_project_ids : Array[Int32]
  default_scale : String
  view_mode : String
  updated_at_ms : Int64
}

///|
pub(all) struct DependencyRecord {
  id : String
  project_id : Int32
  predecessor_task_id : Int32
  successor_task_id : Int32
  dep_type : String // "FS" | "SS" | "FF"
  lag_days : Int32
  created_by : Int32
  created_at_ms : Int64
}

///|
pub fn DependencyRecord::to_json(
  self : DependencyRecord,
  is_critical? : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::number(self.project_id.to_double())
  m["predecessorTaskId"] = Json::number(self.predecessor_task_id.to_double())
  m["successorTaskId"] = Json::number(self.successor_task_id.to_double())
  m["depType"] = Json::string(self.dep_type)
  m["lagDays"] = Json::number(self.lag_days.to_double())
  m["isCritical"] = Json::boolean(is_critical)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAtMs"] = Json::number(self.created_at_ms.to_double())
  Json::object(m)
}

///|
pub(all) struct MilestoneRecord {
  id : String
  project_id : Int32
  title : String
  target_date_ms : Int64
  status : String // "upcoming" | "achieved" | "delayed"
  color : String
  note : String
  created_by : Int32
  created_at_ms : Int64
  updated_at_ms : Int64
}

///|
pub fn MilestoneRecord::to_json(self : MilestoneRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::number(self.project_id.to_double())
  m["title"] = Json::string(self.title)
  m["targetDateMs"] = Json::number(self.target_date_ms.to_double())
  m["targetDate"] = Json::string(format_opt_ymd_ms(self.target_date_ms))
  m["status"] = Json::string(self.status)
  m["color"] = Json::string(self.color)
  m["note"] = Json::string(self.note)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAtMs"] = Json::number(self.created_at_ms.to_double())
  m["updatedAtMs"] = Json::number(self.updated_at_ms.to_double())
  Json::object(m)
}

///|
pub(all) struct BaselineRecord {
  id : String
  name : String
  note : String
  project_ids : Array[Int32]
  task_count : Int32
  created_by : Int32
  created_by_name : String
  created_at_ms : Int64
}

///|
pub fn BaselineRecord::to_json(self : BaselineRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["note"] = Json::string(self.note)
  m["projectIds"] = int_array_to_json(self.project_ids)
  m["taskCount"] = Json::number(self.task_count.to_double())
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAtMs"] = Json::number(self.created_at_ms.to_double())
  m["createdDate"] = Json::string(format_opt_ymd_ms(self.created_at_ms))
  Json::object(m)
}

///|
pub(all) struct BaselineItemRecord {
  baseline_id : String
  task_id : Int32
  project_id : Int32
  task_name : String
  start_at_ms : Int64
  end_at_ms : Int64
}

///|
pub fn BaselineItemRecord::to_json(self : BaselineItemRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["baselineId"] = Json::string(self.baseline_id)
  m["taskId"] = Json::number(self.task_id.to_double())
  m["projectId"] = Json::number(self.project_id.to_double())
  m["taskName"] = Json::string(self.task_name)
  m["startAtMs"] = Json::number(self.start_at_ms.to_double())
  m["endAtMs"] = Json::number(self.end_at_ms.to_double())
  m["startDate"] = Json::string(format_opt_ymd_ms(self.start_at_ms))
  m["endDate"] = Json::string(format_opt_ymd_ms(self.end_at_ms))
  Json::object(m)
}

///|
pub(all) struct BaselineDiff {
  task_id : Int32
  baseline_start_at_ms : Int64
  baseline_end_at_ms : Int64
  start_delta_days : Int32
  end_delta_days : Int32
}

///|
pub fn BaselineDiff::to_json(self : BaselineDiff) -> Json {
  let m : Map[String, Json] = Map([])
  m["taskId"] = Json::number(self.task_id.to_double())
  m["baselineStartAtMs"] = Json::number(self.baseline_start_at_ms.to_double())
  m["baselineEndAtMs"] = Json::number(self.baseline_end_at_ms.to_double())
  m["baselineStartDate"] = Json::string(
    format_opt_ymd_ms(self.baseline_start_at_ms),
  )
  m["baselineEndDate"] = Json::string(
    format_opt_ymd_ms(self.baseline_end_at_ms),
  )
  m["startDeltaDays"] = Json::number(self.start_delta_days.to_double())
  m["endDeltaDays"] = Json::number(self.end_delta_days.to_double())
  Json::object(m)
}

///|
pub(all) struct BaselineSummary {
  baseline_id : String
  baseline_name : String
  compared_count : Int32
  delayed_count : Int32
  ahead_count : Int32
  on_track_count : Int32
  max_delay_days : Int32
}

///|
pub fn BaselineSummary::to_json(self : BaselineSummary) -> Json {
  let m : Map[String, Json] = Map([])
  m["baselineId"] = Json::string(self.baseline_id)
  m["baselineName"] = Json::string(self.baseline_name)
  m["comparedCount"] = Json::number(self.compared_count.to_double())
  m["delayedCount"] = Json::number(self.delayed_count.to_double())
  m["aheadCount"] = Json::number(self.ahead_count.to_double())
  m["onTrackCount"] = Json::number(self.on_track_count.to_double())
  m["maxDelayDays"] = Json::number(self.max_delay_days.to_double())
  Json::object(m)
}

///|
pub(all) struct MemberTaskPlacement {
  task_id : Int32
  project_id : Int32
  lane_index : Int32
  start_at_ms : Int64
  end_at_ms : Int64
  has_conflict : Bool
}

///|
pub fn MemberTaskPlacement::to_json(self : MemberTaskPlacement) -> Json {
  let m : Map[String, Json] = Map([])
  m["taskId"] = Json::number(self.task_id.to_double())
  m["projectId"] = Json::number(self.project_id.to_double())
  m["laneIndex"] = Json::number(self.lane_index.to_double())
  m["startAtMs"] = Json::number(self.start_at_ms.to_double())
  m["endAtMs"] = Json::number(self.end_at_ms.to_double())
  m["hasConflict"] = Json::boolean(self.has_conflict)
  Json::object(m)
}

///|
pub(all) struct ConflictSegment {
  start_at_ms : Int64
  end_at_ms : Int64
  parallel_count : Int32
  task_ids : Array[Int32]
}

///|
pub fn ConflictSegment::to_json(self : ConflictSegment) -> Json {
  let m : Map[String, Json] = Map([])
  m["startAtMs"] = Json::number(self.start_at_ms.to_double())
  m["endAtMs"] = Json::number(self.end_at_ms.to_double())
  m["startDate"] = Json::string(format_opt_ymd_ms(self.start_at_ms))
  m["endDate"] = Json::string(format_opt_ymd_ms(self.end_at_ms))
  m["parallelCount"] = Json::number(self.parallel_count.to_double())
  m["taskIds"] = int_array_to_json(self.task_ids)
  Json::object(m)
}

///|
pub(all) struct MemberSwimlane {
  userid : Int32
  lane_count : Int32
  total_tasks : Int32
  active_tasks : Int32
  overdue_tasks : Int32
  max_parallel : Int32
  conflict_days : Int32
  has_conflict : Bool
  scheduled_days : Int32
  saturation_pct : Double
  placements : Array[MemberTaskPlacement]
  conflicts : Array[ConflictSegment]
}

///|
pub fn MemberSwimlane::to_json(self : MemberSwimlane) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["laneCount"] = Json::number(self.lane_count.to_double())
  m["totalTasks"] = Json::number(self.total_tasks.to_double())
  m["activeTasks"] = Json::number(self.active_tasks.to_double())
  m["overdueTasks"] = Json::number(self.overdue_tasks.to_double())
  m["maxParallel"] = Json::number(self.max_parallel.to_double())
  m["conflictDays"] = Json::number(self.conflict_days.to_double())
  m["hasConflict"] = Json::boolean(self.has_conflict)
  m["scheduledDays"] = Json::number(self.scheduled_days.to_double())
  m["saturationPct"] = Json::number(self.saturation_pct)
  m["placements"] = Json::array(self.placements.map(p => p.to_json()))
  m["conflicts"] = Json::array(self.conflicts.map(c => c.to_json()))
  Json::object(m)
}

///|
pub(all) struct CriticalPathResult {
  critical_task_ids : Array[Int32]
  critical_dependency_ids : Array[String]
  slack_days_by_task : Map[Int32, Int32]
  project_span_days : Int32
}

///|
pub fn CriticalPathResult::to_json(self : CriticalPathResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["criticalTaskIds"] = int_array_to_json(self.critical_task_ids)
  m["criticalDependencyIds"] = Json::array(
    self.critical_dependency_ids.map(s => Json::string(s)),
  )
  m["projectSpanDays"] = Json::number(self.project_span_days.to_double())
  Json::object(m)
}

///|
pub(all) struct CascadeShiftItem {
  task_id : Int32
  project_id : Int32
  task_name : String
  old_start_at_ms : Int64
  old_end_at_ms : Int64
  new_start_at_ms : Int64
  new_end_at_ms : Int64
  delta_days : Int32
}

///|
pub fn CascadeShiftItem::to_json(self : CascadeShiftItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["taskId"] = Json::number(self.task_id.to_double())
  m["projectId"] = Json::number(self.project_id.to_double())
  m["taskName"] = Json::string(self.task_name)
  m["oldStartAtMs"] = Json::number(self.old_start_at_ms.to_double())
  m["oldEndAtMs"] = Json::number(self.old_end_at_ms.to_double())
  m["newStartAtMs"] = Json::number(self.new_start_at_ms.to_double())
  m["newEndAtMs"] = Json::number(self.new_end_at_ms.to_double())
  m["oldStartDate"] = Json::string(format_opt_ymd_ms(self.old_start_at_ms))
  m["oldEndDate"] = Json::string(format_opt_ymd_ms(self.old_end_at_ms))
  m["newStartDate"] = Json::string(format_opt_ymd_ms(self.new_start_at_ms))
  m["newEndDate"] = Json::string(format_opt_ymd_ms(self.new_end_at_ms))
  m["deltaDays"] = Json::number(self.delta_days.to_double())
  Json::object(m)
}

///|
pub(all) struct ShareLinkRecord {
  id : String
  token : String
  title : String
  project_ids : Array[Int32]
  baseline_id : String
  allow_member_view : Bool
  password_salt : String
  password_hash : String
  expires_at_ms : Int64
  created_by : Int32
  created_by_name : String
  created_at_ms : Int64
  revoked : Bool
}

///|
pub fn ShareLinkRecord::to_json(
  self : ShareLinkRecord,
  now_ms : Int64,
) -> Json {
  let m : Map[String, Json] = Map([])
  let expired = self.expires_at_ms > 0L && self.expires_at_ms < now_ms
  m["id"] = Json::string(self.id)
  m["token"] = Json::string(self.token)
  m["title"] = Json::string(self.title)
  m["projectIds"] = int_array_to_json(self.project_ids)
  m["baselineId"] = Json::string(self.baseline_id)
  m["allowMemberView"] = Json::boolean(self.allow_member_view)
  m["hasPassword"] = Json::boolean(self.password_hash != "")
  m["expiresAtMs"] = Json::number(self.expires_at_ms.to_double())
  m["expiresDate"] = Json::string(format_opt_ymd_ms(self.expires_at_ms))
  m["expired"] = Json::boolean(expired)
  m["revoked"] = Json::boolean(self.revoked)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAtMs"] = Json::number(self.created_at_ms.to_double())
  m["sharePath"] = Json::string("\{APP_PREFIX}/?share=\{self.token}")
  m["embedPath"] = Json::string(
    "\{APP_PREFIX}/?share=\{self.token}&embed=1&hideHeader=1",
  )
  Json::object(m)
}

///|
pub(all) struct BatchScheduleInput {
  task_id : Int32
  start_at_ms : Int64
  end_at_ms : Int64
  start_str : String
  end_str : String
}

///|
pub(all) struct BatchScheduleItemResult {
  task_id : Int32
  ok : Bool
  start_at_ms : Int64
  end_at_ms : Int64
  error_msg : String
}

///|
pub fn BatchScheduleItemResult::to_json(self : BatchScheduleItemResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["taskId"] = Json::number(self.task_id.to_double())
  m["ok"] = Json::boolean(self.ok)
  m["startAtMs"] = Json::number(self.start_at_ms.to_double())
  m["endAtMs"] = Json::number(self.end_at_ms.to_double())
  m["startDate"] = Json::string(format_opt_ymd_ms(self.start_at_ms))
  m["endDate"] = Json::string(format_opt_ymd_ms(self.end_at_ms))
  m["error"] = Json::string(self.error_msg)
  Json::object(m)
}

///|
/// Shared JSON extraction helpers
pub fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_int64().to_string()
    _ => fallback
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
    Some(True) => 1
    Some(False) => 0
    _ => fallback
  }
}

///|
pub fn json_int64(
  m : Map[String, Json],
  key : String,
  fallback : Int64,
) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) => {
      let clean = s.trim().to_owned()
      if clean == "" {
        return fallback
      }
      @string.parse_int64(clean) catch { _ => fallback }
    }
    _ => fallback
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      low == "true" || low == "1" || low == "yes"
    }
    _ => fallback
  }
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn int_array_to_json(arr : Array[Int32]) -> Json {
  Json::array(arr.map(v => Json::number(v.to_double())))
}

///|
pub fn encode_int_array_json(arr : Array[Int32]) -> String {
  int_array_to_json(arr).stringify()
}

///|
pub fn decode_int_array_json(raw : String) -> Array[Int32] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[Int32] = []
  match parsed {
    Array(arr) =>
      for item in arr {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_csv_int_ids(raw : String) -> Array[Int32] {
  let out : Array[Int32] = []
  for part in raw.split(",") {
    let clean = part.trim().to_owned()
    if clean != "" {
      let v = @string.parse_int(clean) catch { _ => 0 }
      if v > 0 && !out.contains(v) {
        out.push(v)
      }
    }
  }
  out
}
