///|
pub const APP_VERSION : String = "0.1.3"

///|
pub const DEFAULT_BOT_NAME : String = "效能 BI 助手"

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
  overload_threshold : Int32
  stale_days : Int32
  sync_interval_minutes : Int32
  dev_bypass_auth : Bool
}

///|
#derive(Eq, @debug.Debug)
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
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProjectRecord {
  project_id : Int32
  name : String
  description : String
  owner_userid : Int32
  personal : Bool
  archived : Bool
  dialog_id : Int32
  member_ids : Array[Int32]
  task_num : Int32
  task_complete : Int32
  created_at_ms : Int64
  updated_at_ms : Int64
  synced_at_ms : Int64
}

///|
pub fn ProjectRecord::to_json(self : ProjectRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["personal"] = Json::boolean(self.personal)
  obj["archived"] = Json::boolean(self.archived)
  obj["dialogId"] = Json::number(self.dialog_id.to_double())
  obj["memberIds"] = Json::array(
    self.member_ids.map(id => Json::number(id.to_double())),
  )
  obj["taskNum"] = Json::number(self.task_num.to_double())
  obj["taskComplete"] = Json::number(self.task_complete.to_double())
  obj["syncedAt"] = Json::string(
    if self.synced_at_ms > 0L {
      @plugin_kit.format_iso_ms(self.synced_at_ms)
    } else {
      ""
    },
  )
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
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
  archived : Bool
  deleted : Bool
  synced_at_ms : Int64
}

///|
pub fn TaskRecord::to_json(self : TaskRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["columnId"] = Json::number(self.column_id.to_double())
  obj["columnName"] = Json::string(self.column_name)
  obj["name"] = Json::string(self.name)
  obj["pLevel"] = Json::number(self.p_level.to_double())
  obj["pName"] = Json::string(self.p_name)
  obj["pColor"] = Json::string(self.p_color)
  obj["flowItemName"] = Json::string(self.flow_item_name)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["assigneeIds"] = Json::array(
    self.assignee_ids.map(id => Json::number(id.to_double())),
  )
  obj["startAt"] = Json::string(format_opt_date_ms(self.start_at_ms))
  obj["endAt"] = Json::string(format_opt_date_ms(self.end_at_ms))
  obj["completeAt"] = Json::string(format_opt_date_ms(self.complete_at_ms))
  obj["createdAt"] = Json::string(format_opt_date_ms(self.created_at_ms))
  obj["updatedAt"] = Json::string(format_opt_date_ms(self.updated_at_ms))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DailySnapshotRecord {
  snap_date : String
  project_id : Int32
  total_tasks : Int32
  completed_tasks : Int32
  in_progress_tasks : Int32
  overdue_tasks : Int32
  stale_tasks : Int32
  on_time_completed : Int32
  completed_with_due : Int32
  health_score : Int32
  health_status : String
  recorded_at_ms : Int64
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SyncRunRecord {
  id : String
  trigger_type : String
  triggered_by : Int32
  status : String
  projects_synced : Int32
  tasks_synced : Int32
  error_message : String
  started_at_ms : Int64
  finished_at_ms : Int64
}

///|
pub fn SyncRunRecord::to_json(self : SyncRunRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["triggerType"] = Json::string(self.trigger_type)
  obj["triggeredBy"] = Json::number(self.triggered_by.to_double())
  obj["status"] = Json::string(self.status)
  obj["projectsSynced"] = Json::number(self.projects_synced.to_double())
  obj["tasksSynced"] = Json::number(self.tasks_synced.to_double())
  obj["errorMessage"] = Json::string(self.error_message)
  obj["startedAt"] = Json::string(format_opt_iso_ms(self.started_at_ms))
  obj["finishedAt"] = Json::string(format_opt_iso_ms(self.finished_at_ms))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProjectHealthItem {
  project_id : Int32
  project_name : String
  owner_userid : Int32
  member_count : Int32
  total_tasks : Int32
  completed_tasks : Int32
  in_progress_tasks : Int32
  overdue_tasks : Int32
  stale_tasks : Int32
  recent_7d_active : Int32
  completion_rate : Double
  overdue_rate : Double
  on_time_rate : Double
  health_score : Int32
  health_status : String
  synced_at_ms : Int64
}

///|
pub fn ProjectHealthItem::to_json(self : ProjectHealthItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["memberCount"] = Json::number(self.member_count.to_double())
  obj["totalTasks"] = Json::number(self.total_tasks.to_double())
  obj["completedTasks"] = Json::number(self.completed_tasks.to_double())
  obj["inProgressTasks"] = Json::number(self.in_progress_tasks.to_double())
  obj["overdueTasks"] = Json::number(self.overdue_tasks.to_double())
  obj["staleTasks"] = Json::number(self.stale_tasks.to_double())
  obj["recent7dActive"] = Json::number(self.recent_7d_active.to_double())
  obj["completionRate"] = Json::number(self.completion_rate)
  obj["overdueRate"] = Json::number(self.overdue_rate)
  obj["onTimeRate"] = Json::number(self.on_time_rate)
  obj["healthScore"] = Json::number(self.health_score.to_double())
  obj["healthStatus"] = Json::string(self.health_status)
  obj["syncedAt"] = Json::string(format_opt_iso_ms(self.synced_at_ms))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TrendPoint {
  date : String
  created_count : Int32
  completed_count : Int32
  remaining_count : Int32
  overdue_count : Int32
}

///|
pub fn TrendPoint::to_json(self : TrendPoint) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["date"] = Json::string(self.date)
  obj["createdCount"] = Json::number(self.created_count.to_double())
  obj["completedCount"] = Json::number(self.completed_count.to_double())
  obj["remainingCount"] = Json::number(self.remaining_count.to_double())
  obj["overdueCount"] = Json::number(self.overdue_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PriorityBucket {
  level : Int32
  label : String
  color : String
  total : Int32
  in_progress : Int32
  completed : Int32
  overdue : Int32
}

///|
pub fn PriorityBucket::to_json(self : PriorityBucket) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["level"] = Json::number(self.level.to_double())
  obj["label"] = Json::string(self.label)
  obj["color"] = Json::string(self.color)
  obj["total"] = Json::number(self.total.to_double())
  obj["inProgress"] = Json::number(self.in_progress.to_double())
  obj["completed"] = Json::number(self.completed.to_double())
  obj["overdue"] = Json::number(self.overdue.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DeliveryTrendSummary {
  start_date : String
  end_date : String
  days : Int32
  total_created : Int32
  total_completed : Int32
  on_time_completed : Int32
  completed_with_due : Int32
  on_time_rate : Double
  avg_cycle_days : Double
  points : Array[TrendPoint]
  priority_breakdown : Array[PriorityBucket]
}

///|
pub fn DeliveryTrendSummary::to_json(self : DeliveryTrendSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["startDate"] = Json::string(self.start_date)
  obj["endDate"] = Json::string(self.end_date)
  obj["days"] = Json::number(self.days.to_double())
  obj["totalCreated"] = Json::number(self.total_created.to_double())
  obj["totalCompleted"] = Json::number(self.total_completed.to_double())
  obj["onTimeCompleted"] = Json::number(self.on_time_completed.to_double())
  obj["completedWithDue"] = Json::number(self.completed_with_due.to_double())
  obj["onTimeRate"] = Json::number(self.on_time_rate)
  obj["avgCycleDays"] = Json::number(self.avg_cycle_days)
  obj["points"] = Json::array(self.points.map(p => p.to_json()))
  obj["priorityBreakdown"] = Json::array(
    self.priority_breakdown.map(b => b.to_json()),
  )
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct MemberWorkloadItem {
  userid : Int32
  in_progress_count : Int32
  overdue_count : Int32
  high_priority_count : Int32
  completed_last_7d_count : Int32
  stale_count : Int32
  project_count : Int32
  project_ids : Array[Int32]
  load_ratio : Double
  is_overloaded : Bool
}

///|
pub fn MemberWorkloadItem::to_json(self : MemberWorkloadItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["inProgressCount"] = Json::number(self.in_progress_count.to_double())
  obj["overdueCount"] = Json::number(self.overdue_count.to_double())
  obj["highPriorityCount"] = Json::number(self.high_priority_count.to_double())
  obj["completedLast7dCount"] = Json::number(
    self.completed_last_7d_count.to_double(),
  )
  obj["staleCount"] = Json::number(self.stale_count.to_double())
  obj["projectCount"] = Json::number(self.project_count.to_double())
  obj["projectIds"] = Json::array(
    self.project_ids.map(id => Json::number(id.to_double())),
  )
  obj["loadRatio"] = Json::number(self.load_ratio)
  obj["isOverloaded"] = Json::boolean(self.is_overloaded)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct RiskTaskItem {
  task_id : Int32
  project_id : Int32
  project_name : String
  name : String
  column_name : String
  flow_item_name : String
  p_level : Int32
  p_name : String
  p_color : String
  owner_userid : Int32
  assignee_ids : Array[Int32]
  end_at : String
  updated_at : String
  is_overdue : Bool
  is_stale : Bool
  risk_type : String
  overdue_days : Int32
  stale_days : Int32
}

///|
pub fn RiskTaskItem::to_json(self : RiskTaskItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["name"] = Json::string(self.name)
  obj["columnName"] = Json::string(self.column_name)
  obj["flowItemName"] = Json::string(self.flow_item_name)
  obj["pLevel"] = Json::number(self.p_level.to_double())
  obj["pName"] = Json::string(self.p_name)
  obj["pColor"] = Json::string(self.p_color)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["assigneeIds"] = Json::array(
    self.assignee_ids.map(id => Json::number(id.to_double())),
  )
  obj["endAt"] = Json::string(self.end_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["isOverdue"] = Json::boolean(self.is_overdue)
  obj["isStale"] = Json::boolean(self.is_stale)
  obj["riskType"] = Json::string(self.risk_type)
  obj["overdueDays"] = Json::number(self.overdue_days.to_double())
  obj["staleDays"] = Json::number(self.stale_days.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SavedViewRecord {
  id : String
  owner_userid : Int32
  is_shared : Bool
  name : String
  description : String
  project_ids : Array[Int32]
  date_range_preset : String
  start_date : String
  end_date : String
  group_by : String
  risk_filter : String
  created_at_ms : Int64
  updated_at_ms : Int64
}

///|
pub fn SavedViewRecord::to_json(self : SavedViewRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["isShared"] = Json::boolean(self.is_shared)
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["projectIds"] = Json::array(
    self.project_ids.map(id => Json::number(id.to_double())),
  )
  obj["dateRangePreset"] = Json::string(self.date_range_preset)
  obj["startDate"] = Json::string(self.start_date)
  obj["endDate"] = Json::string(self.end_date)
  obj["groupBy"] = Json::string(self.group_by)
  obj["riskFilter"] = Json::string(self.risk_filter)
  obj["createdAt"] = Json::string(format_opt_iso_ms(self.created_at_ms))
  obj["updatedAt"] = Json::string(format_opt_iso_ms(self.updated_at_ms))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct WeeklyReportSchedule {
  id : String
  name : String
  enabled : Bool
  day_of_week : Int32
  send_time : String
  target_dialog_ids : Array[Int32]
  target_user_ids : Array[Int32]
  project_ids : Array[Int32]
  include_overload : Bool
  include_risks : Bool
  last_sent_week : String
  last_sent_at_ms : Int64
  created_by : Int32
  created_at_ms : Int64
  updated_at_ms : Int64
}

///|
pub fn WeeklyReportSchedule::to_json(self : WeeklyReportSchedule) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["enabled"] = Json::boolean(self.enabled)
  obj["dayOfWeek"] = Json::number(self.day_of_week.to_double())
  obj["sendTime"] = Json::string(self.send_time)
  obj["targetDialogIds"] = Json::array(
    self.target_dialog_ids.map(id => Json::number(id.to_double())),
  )
  obj["targetUserIds"] = Json::array(
    self.target_user_ids.map(id => Json::number(id.to_double())),
  )
  obj["projectIds"] = Json::array(
    self.project_ids.map(id => Json::number(id.to_double())),
  )
  obj["includeOverload"] = Json::boolean(self.include_overload)
  obj["includeRisks"] = Json::boolean(self.include_risks)
  obj["lastSentWeek"] = Json::string(self.last_sent_week)
  obj["lastSentAt"] = Json::string(format_opt_iso_ms(self.last_sent_at_ms))
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(format_opt_iso_ms(self.created_at_ms))
  obj["updatedAt"] = Json::string(format_opt_iso_ms(self.updated_at_ms))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DooTaskDialogLite {
  id : Int32
  name : String
  dialog_type : String
  people_count : Int32
}

///|
pub fn DooTaskDialogLite::to_json(self : DooTaskDialogLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["type"] = Json::string(self.dialog_type)
  obj["peopleCount"] = Json::number(self.people_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PortfolioKpi {
  active_projects : Int32
  in_progress_tasks : Int32
  completed_tasks : Int32
  total_tasks : Int32
  on_time_rate : Double
  overdue_tasks : Int32
  stale_tasks : Int32
  red_projects : Int32
  yellow_projects : Int32
  green_projects : Int32
  overloaded_members : Int32
}

///|
pub fn PortfolioKpi::to_json(self : PortfolioKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["activeProjects"] = Json::number(self.active_projects.to_double())
  obj["inProgressTasks"] = Json::number(self.in_progress_tasks.to_double())
  obj["completedTasks"] = Json::number(self.completed_tasks.to_double())
  obj["totalTasks"] = Json::number(self.total_tasks.to_double())
  obj["onTimeRate"] = Json::number(self.on_time_rate)
  obj["overdueTasks"] = Json::number(self.overdue_tasks.to_double())
  obj["staleTasks"] = Json::number(self.stale_tasks.to_double())
  obj["redProjects"] = Json::number(self.red_projects.to_double())
  obj["yellowProjects"] = Json::number(self.yellow_projects.to_double())
  obj["greenProjects"] = Json::number(self.green_projects.to_double())
  obj["overloadedMembers"] = Json::number(self.overloaded_members.to_double())
  Json::object(obj)
}

///|
pub fn format_opt_date_ms(ms : Int64) -> String {
  if ms <= 0L {
    ""
  } else {
    @plugin_kit.format_date_utc(ms)
  }
}

///|
pub fn format_opt_iso_ms(ms : Int64) -> String {
  if ms <= 0L {
    ""
  } else {
    @plugin_kit.format_iso_ms(ms)
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, default_val : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        default_val
      } else {
        @string.parse_int(t) catch { _ => default_val }
      }
    }
    _ => default_val
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        let v = @string.parse_int(t) catch { _ => return None }
        Some(v)
      }
    }
    _ => None
  }
}

///|
pub fn json_str(m : Map[String, Json], key : String, default_val : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => default_val
  }
}

///|
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    _ => None
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, default_val : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String("1")) | Some(String("true")) | Some(String("yes")) => true
    Some(String("0")) | Some(String("false")) | Some(String("no")) => false
    _ => default_val
  }
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch {
              _ => continue
            }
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
pub fn encode_int_array_json(arr : Array[Int32]) -> String {
  Json::array(arr.map(v => Json::number(v.to_double()))).stringify()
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
    Array(items) =>
      for item in items {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch {
              _ => continue
            }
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
