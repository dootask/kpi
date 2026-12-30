///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "入离职助手"

///|
pub const MAX_ATTACHMENT_BYTES : Int = 10 * 1024 * 1024

///|
pub const PROBATION_SOON_DAYS : Int32 = 14

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  default_it_user_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub fn UserLite::to_json(self : UserLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  Json::object(obj)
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
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  level : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["level"] = Json::number(self.level.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DooTaskProjectLite {
  id : Int32
  name : String
  desc : String
}

///|
pub fn DooTaskProjectLite::to_json(self : DooTaskProjectLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["desc"] = Json::string(self.desc)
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
pub(all) struct TemplateItem {
  id : String
  template_id : String
  stage : String
  title : String
  description : String
  owner_role : String
  mandatory : Bool
  due_offset_days : Int32
  resource_url : String
  resource_label : String
  sort_order : Int32
}

///|
pub fn TemplateItem::to_json(self : TemplateItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["templateId"] = Json::string(self.template_id)
  obj["stage"] = Json::string(self.stage)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["ownerRole"] = Json::string(self.owner_role)
  obj["mandatory"] = Json::boolean(self.mandatory)
  obj["dueOffsetDays"] = Json::number(self.due_offset_days.to_double())
  obj["resourceUrl"] = Json::string(self.resource_url)
  obj["resourceLabel"] = Json::string(self.resource_label)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProcessTemplate {
  id : String
  name : String
  process_type : String
  department_name : String
  description : String
  is_default : Bool
  created_by : Int32
  created_at : String
  updated_at : String
  items : Array[TemplateItem]
}

///|
pub fn ProcessTemplate::to_json(self : ProcessTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["processType"] = Json::string(self.process_type)
  obj["departmentName"] = Json::string(self.department_name)
  obj["description"] = Json::string(self.description)
  obj["isDefault"] = Json::boolean(self.is_default)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["items"] = Json::array(self.items.map(it => it.to_json()))
  obj["itemCount"] = Json::number(self.items.length().to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProcessItem {
  id : String
  process_id : String
  stage : String
  title : String
  description : String
  owner_role : String
  assignee_id : Int32
  assignee_name : String
  assignee_avatar : String
  mandatory : Bool
  due_date : String
  resource_url : String
  resource_label : String
  status : String
  completed_by : Int32
  completed_by_name : String
  completed_at : String
  signoff_note : String
  dootask_task_id : Int32
  dootask_project_id : Int32
  sort_order : Int32
  is_overdue : Bool
}

///|
pub fn ProcessItem::to_json(self : ProcessItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["processId"] = Json::string(self.process_id)
  obj["stage"] = Json::string(self.stage)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["ownerRole"] = Json::string(self.owner_role)
  obj["assigneeId"] = Json::number(self.assignee_id.to_double())
  obj["assigneeName"] = Json::string(self.assignee_name)
  obj["assigneeAvatar"] = Json::string(self.assignee_avatar)
  obj["mandatory"] = Json::boolean(self.mandatory)
  obj["dueDate"] = Json::string(self.due_date)
  obj["resourceUrl"] = Json::string(self.resource_url)
  obj["resourceLabel"] = Json::string(self.resource_label)
  obj["status"] = Json::string(self.status)
  obj["completedBy"] = Json::number(self.completed_by.to_double())
  obj["completedByName"] = Json::string(self.completed_by_name)
  obj["completedAt"] = Json::string(self.completed_at)
  obj["signoffNote"] = Json::string(self.signoff_note)
  obj["dootaskTaskId"] = Json::number(self.dootask_task_id.to_double())
  obj["dootaskProjectId"] = Json::number(self.dootask_project_id.to_double())
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["isOverdue"] = Json::boolean(self.is_overdue)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProbationReview {
  id : String
  process_id : String
  self_summary : String
  self_achievements : String
  self_submitted_at : String
  mentor_comment : String
  mentor_submitted_by : Int32
  mentor_submitted_by_name : String
  mentor_submitted_at : String
  manager_score_performance : Int32
  manager_score_collaboration : Int32
  manager_score_culture : Int32
  manager_avg_score : Double
  manager_comment : String
  decision : String
  extended_to_date : String
  approved_by : Int32
  approved_by_name : String
  approved_at : String
  updated_at : String
}

///|
pub fn ProbationReview::to_json(self : ProbationReview) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["processId"] = Json::string(self.process_id)
  obj["selfSummary"] = Json::string(self.self_summary)
  obj["selfAchievements"] = Json::string(self.self_achievements)
  obj["selfSubmittedAt"] = Json::string(self.self_submitted_at)
  obj["mentorComment"] = Json::string(self.mentor_comment)
  obj["mentorSubmittedBy"] = Json::number(self.mentor_submitted_by.to_double())
  obj["mentorSubmittedByName"] = Json::string(self.mentor_submitted_by_name)
  obj["mentorSubmittedAt"] = Json::string(self.mentor_submitted_at)
  obj["managerScorePerformance"] = Json::number(
    self.manager_score_performance.to_double(),
  )
  obj["managerScoreCollaboration"] = Json::number(
    self.manager_score_collaboration.to_double(),
  )
  obj["managerScoreCulture"] = Json::number(
    self.manager_score_culture.to_double(),
  )
  obj["managerAvgScore"] = Json::number(self.manager_avg_score)
  obj["managerComment"] = Json::string(self.manager_comment)
  obj["decision"] = Json::string(self.decision)
  obj["extendedToDate"] = Json::string(self.extended_to_date)
  obj["approvedBy"] = Json::number(self.approved_by.to_double())
  obj["approvedByName"] = Json::string(self.approved_by_name)
  obj["approvedAt"] = Json::string(self.approved_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProcessAttachment {
  id : String
  process_id : String
  item_id : String
  filename : String
  stored_name : String
  mime : String
  size : Int32
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn ProcessAttachment::to_json(self : ProcessAttachment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["processId"] = Json::string(self.process_id)
  obj["itemId"] = Json::string(self.item_id)
  obj["filename"] = Json::string(self.filename)
  obj["mime"] = Json::string(self.mime)
  obj["size"] = Json::number(self.size.to_double())
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["uploadedByName"] = Json::string(self.uploaded_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TimelineEvent {
  id : String
  process_id : String
  event_type : String
  actor_id : Int32
  actor_name : String
  summary : String
  detail : String
  created_at : String
}

///|
pub fn TimelineEvent::to_json(self : TimelineEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["processId"] = Json::string(self.process_id)
  obj["eventType"] = Json::string(self.event_type)
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["summary"] = Json::string(self.summary)
  obj["detail"] = Json::string(self.detail)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProcessMetrics {
  total_items : Int32
  completed_items : Int32
  mandatory_total : Int32
  mandatory_completed : Int32
  overdue_items : Int32
  progress_pct : Int32
  days_until_probation : Int32?
  probation_due_soon : Bool
}

///|
pub fn ProcessMetrics::to_json(self : ProcessMetrics) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["totalItems"] = Json::number(self.total_items.to_double())
  obj["completedItems"] = Json::number(self.completed_items.to_double())
  obj["mandatoryTotal"] = Json::number(self.mandatory_total.to_double())
  obj["mandatoryCompleted"] = Json::number(self.mandatory_completed.to_double())
  obj["overdueItems"] = Json::number(self.overdue_items.to_double())
  obj["progressPct"] = Json::number(self.progress_pct.to_double())
  obj["daysUntilProbation"] = match self.days_until_probation {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["probationDueSoon"] = Json::boolean(self.probation_due_soon)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct EmployeeProcess {
  id : String
  process_type : String
  status : String
  employee_user_id : Int32
  employee_name : String
  employee_avatar : String
  job_title : String
  department_name : String
  template_id : String
  template_name : String
  start_date : String
  probation_end_date : String
  manager_id : Int32
  manager_name : String
  manager_avatar : String
  mentor_id : Int32
  mentor_name : String
  mentor_avatar : String
  hr_id : Int32
  hr_name : String
  hr_avatar : String
  it_id : Int32
  it_name : String
  it_avatar : String
  notify_group_id : Int32
  notify_group_name : String
  leave_reason : String
  dootask_pending_tasks : Int32
  dootask_project_id : Int32
  notes : String
  completed_at : String
  created_by : Int32
  created_at : String
  updated_at : String
  metrics : ProcessMetrics
  probation_decision : String
}

///|
pub fn EmployeeProcess::to_json(self : EmployeeProcess) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["processType"] = Json::string(self.process_type)
  obj["status"] = Json::string(self.status)
  obj["employeeUserId"] = Json::number(self.employee_user_id.to_double())
  obj["employeeName"] = Json::string(self.employee_name)
  obj["employeeAvatar"] = Json::string(self.employee_avatar)
  obj["jobTitle"] = Json::string(self.job_title)
  obj["departmentName"] = Json::string(self.department_name)
  obj["templateId"] = Json::string(self.template_id)
  obj["templateName"] = Json::string(self.template_name)
  obj["startDate"] = Json::string(self.start_date)
  obj["probationEndDate"] = Json::string(self.probation_end_date)
  obj["managerId"] = Json::number(self.manager_id.to_double())
  obj["managerName"] = Json::string(self.manager_name)
  obj["managerAvatar"] = Json::string(self.manager_avatar)
  obj["mentorId"] = Json::number(self.mentor_id.to_double())
  obj["mentorName"] = Json::string(self.mentor_name)
  obj["mentorAvatar"] = Json::string(self.mentor_avatar)
  obj["hrId"] = Json::number(self.hr_id.to_double())
  obj["hrName"] = Json::string(self.hr_name)
  obj["hrAvatar"] = Json::string(self.hr_avatar)
  obj["itId"] = Json::number(self.it_id.to_double())
  obj["itName"] = Json::string(self.it_name)
  obj["itAvatar"] = Json::string(self.it_avatar)
  obj["notifyGroupId"] = Json::number(self.notify_group_id.to_double())
  obj["notifyGroupName"] = Json::string(self.notify_group_name)
  obj["leaveReason"] = Json::string(self.leave_reason)
  obj["dootaskPendingTasks"] = Json::number(
    self.dootask_pending_tasks.to_double(),
  )
  obj["dootaskProjectId"] = Json::number(self.dootask_project_id.to_double())
  obj["notes"] = Json::string(self.notes)
  obj["completedAt"] = Json::string(self.completed_at)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["metrics"] = self.metrics.to_json()
  obj["probationDecision"] = Json::string(self.probation_decision)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProcessDetail {
  process : EmployeeProcess
  items : Array[ProcessItem]
  probation : ProbationReview?
  attachments : Array[ProcessAttachment]
  timeline : Array[TimelineEvent]
}

///|
pub fn ProcessDetail::to_json(self : ProcessDetail) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["process"] = self.process.to_json()
  obj["items"] = Json::array(self.items.map(i => i.to_json()))
  obj["probation"] = match self.probation {
    Some(p) => p.to_json()
    None => Json::null()
  }
  obj["attachments"] = Json::array(self.attachments.map(a => a.to_json()))
  obj["timeline"] = Json::array(self.timeline.map(e => e.to_json()))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DepartmentCompletionStat {
  department_name : String
  process_count : Int32
  total_items : Int32
  completed_items : Int32
  on_time_items : Int32
  overdue_items : Int32
  on_time_rate_pct : Int32
}

///|
pub fn DepartmentCompletionStat::to_json(
  self : DepartmentCompletionStat,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["departmentName"] = Json::string(self.department_name)
  obj["processCount"] = Json::number(self.process_count.to_double())
  obj["totalItems"] = Json::number(self.total_items.to_double())
  obj["completedItems"] = Json::number(self.completed_items.to_double())
  obj["onTimeItems"] = Json::number(self.on_time_items.to_double())
  obj["overdueItems"] = Json::number(self.overdue_items.to_double())
  obj["onTimeRatePct"] = Json::number(self.on_time_rate_pct.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DashboardSummary {
  active_onboarding : Int32
  probation_due_soon : Int32
  active_offboarding : Int32
  overdue_items : Int32
  completed_total : Int32
  my_pending_items : Int32
  department_stats : Array[DepartmentCompletionStat]
}

///|
pub fn DashboardSummary::to_json(self : DashboardSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["activeOnboarding"] = Json::number(self.active_onboarding.to_double())
  obj["probationDueSoon"] = Json::number(self.probation_due_soon.to_double())
  obj["activeOffboarding"] = Json::number(self.active_offboarding.to_double())
  obj["overdueItems"] = Json::number(self.overdue_items.to_double())
  obj["completedTotal"] = Json::number(self.completed_total.to_double())
  obj["myPendingItems"] = Json::number(self.my_pending_items.to_double())
  obj["departmentStats"] = Json::array(
    self.department_stats.map(d => d.to_json()),
  )
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ReminderScanResult {
  scanned_processes : Int32
  probation_alerts : Int32
  overdue_alerts : Int32
}

///|
pub fn ReminderScanResult::to_json(self : ReminderScanResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["scannedProcesses"] = Json::number(self.scanned_processes.to_double())
  obj["probationAlerts"] = Json::number(self.probation_alerts.to_double())
  obj["overdueAlerts"] = Json::number(self.overdue_alerts.to_double())
  Json::object(obj)
}

///|
/// Today's date in Asia/Shanghai (UTC+8) as `YYYY-MM-DD`.
/// Always passes millisecond timestamps to `@plugin_kit.format_date_utc`.
pub fn today_iso_date() -> String {
  @plugin_kit.format_date_utc(@plugin_kit.now_ms() + 8L * 3_600_000L)
}

///|
/// Parse `YYYY-MM-DD` into `(year, month, day)`.
pub fn parse_ymd(date_str : String) -> (Int32, Int32, Int32)? {
  let trimmed = date_str.trim().to_owned()
  let ymd = if trimmed.length() >= 10 {
    trimmed[:10].to_owned()
  } else {
    trimmed
  }
  let parts : Array[String] = []
  for seg in ymd.split("-") {
    parts.push(seg.to_owned())
  }
  if parts.length() != 3 {
    return None
  }
  let y = @string.parse_int(parts[0]) catch { _ => return None }
  let m = @string.parse_int(parts[1]) catch { _ => return None }
  let d = @string.parse_int(parts[2]) catch { _ => return None }
  if y < 1970 || y > 2199 || m < 1 || m > 12 || d < 1 || d > 31 {
    return None
  }
  Some((y, m, d))
}

///|
/// Compute exact `YYYY-MM-DD` date offset from `base_date` by `offset_days` (can be negative, zero, or positive).
/// Uses millisecond timestamps exclusively when calling `@plugin_kit.format_date_utc`.
pub fn add_days_iso(base_date : String, offset_days : Int32) -> String {
  match parse_ymd(base_date) {
    None => base_date
    Some((y, m, d)) => {
      let base_ms = @plugin_kit.datetime_to_unix_ms(y, m, d, hour=12)
      let target_ms = base_ms + offset_days.to_int64() * 86_400_000L
      @plugin_kit.format_date_utc(target_ms)
    }
  }
}

///|
/// Compute signed day difference `to_date - from_date`.
pub fn diff_days_iso(from_date : String, to_date : String) -> Int32? {
  match (parse_ymd(from_date), parse_ymd(to_date)) {
    (Some((y1, m1, d1)), Some((y2, m2, d2))) => {
      let ms1 = @plugin_kit.datetime_to_unix_ms(y1, m1, d1, hour=12)
      let ms2 = @plugin_kit.datetime_to_unix_ms(y2, m2, d2, hour=12)
      Some(((ms2 - ms1) / 86_400_000L).to_int())
    }
    _ => None
  }
}

///|
pub fn valid_process_type(s : String) -> Bool {
  s == "onboarding" || s == "offboarding"
}

///|
pub fn valid_process_status(s : String) -> Bool {
  s == "in_progress" ||
  s == "probation_review" ||
  s == "completed" ||
  s == "cancelled"
}

///|
pub fn valid_owner_role(s : String) -> Bool {
  s == "hr" || s == "it" || s == "manager" || s == "mentor" || s == "employee"
}

///|
pub fn valid_stage(process_type : String, stage : String) -> Bool {
  if process_type == "offboarding" {
    stage == "work_handover" ||
    stage == "asset_recovery" ||
    stage == "account_revoke" ||
    stage == "payroll_settlement"
  } else {
    stage == "pre_3d" ||
    stage == "day_1" ||
    stage == "week_1" ||
    stage == "day_30" ||
    stage == "day_60" ||
    stage == "day_90"
  }
}

///|
pub fn valid_probation_decision(s : String) -> Bool {
  s == "pending" ||
  s == "regular" ||
  s == "early" ||
  s == "extended" ||
  s == "terminated"
}

///|
pub fn stage_label_zh(stage : String) -> String {
  match stage {
    "pre_3d" => "入职前 3 天"
    "day_1" => "入职当天"
    "week_1" => "第 1 周"
    "day_30" => "第 30 天"
    "day_60" => "第 60 天"
    "day_90" => "第 90 天"
    "work_handover" => "工作与文档交接"
    "asset_recovery" => "固定资产回收"
    "account_revoke" => "系统账号与密钥注销"
    "payroll_settlement" => "薪酬社保结算"
    _ => stage
  }
}

///|
pub fn role_label_zh(role : String) -> String {
  match role {
    "hr" => "HR"
    "it" => "IT 负责人"
    "manager" => "直属主管"
    "mentor" => "导师"
    "employee" => "员工本人"
    _ => role
  }
}

///|
pub fn decision_label_zh(decision : String) -> String {
  match decision {
    "regular" => "按期转正"
    "early" => "提前转正"
    "extended" => "延长试用期"
    "terminated" => "不予录用"
    _ => "待评估"
  }
}

///|
pub fn json_str(m : Map[String, Json], key : String, default_val : String) -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    _ => default_val
  }
}

///|
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s.trim().to_owned())
    _ => None
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, default_val : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch {
        _ => default_val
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
        Some(@string.parse_int(t)) catch {
          _ => None
        }
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, default_val : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String("true")) | Some(String("1")) => true
    Some(String("false")) | Some(String("0")) => false
    _ => default_val
  }
}

///|
pub fn escape_html_text(s : String) -> String {
  let buf = StringBuilder()
  for ch in s {
    match ch {
      '&' => buf.write_string("&amp;")
      '<' => buf.write_string("&lt;")
      '>' => buf.write_string("&gt;")
      '"' => buf.write_string("&quot;")
      '\'' => buf.write_string("&#39;")
      _ => buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
/// Convert plain text (with newlines) to safe HTML `<p>` paragraphs for DooTask `addTask`.
pub fn plain_text_to_task_html(text : String) -> String {
  let normalized = text
    .replace_all(old="\r\n", new="\n")
    .replace_all(old="\r", new="\n")
    .trim()
    .to_owned()
  if normalized == "" {
    return ""
  }
  let buf = StringBuilder()
  for line in normalized.split("\n") {
    let s = line.to_owned()
    if s.trim().to_owned() == "" {
      buf.write_string("<p><br></p>")
    } else {
      buf.write_string("<p>")
      buf.write_string(escape_html_text(s))
      buf.write_string("</p>")
    }
  }
  buf.to_string()
}

///|
/// Check if `user` has read access to a process.
pub fn can_access_process(
  user : AuthUser,
  proc : EmployeeProcess,
  item_assignee_ids : Array[Int32],
) -> Bool {
  if user.is_admin {
    return true
  }
  if user.userid <= 0 {
    return false
  }
  if proc.employee_user_id == user.userid ||
    proc.manager_id == user.userid ||
    proc.mentor_id == user.userid ||
    proc.hr_id == user.userid ||
    proc.it_id == user.userid ||
    proc.created_by == user.userid {
    return true
  }
  item_assignee_ids.contains(user.userid)
}

///|
/// Check if `user` can edit or sign off a specific checklist item.
/// Enforces role isolation: e.g. a departing employee cannot self-approve IT/HR/Manager mandatory sign-off items.
pub fn can_edit_process_item(
  user : AuthUser,
  proc : EmployeeProcess,
  item : ProcessItem,
) -> Bool {
  if user.is_admin {
    return true
  }
  if user.userid <= 0 {
    return false
  }
  if proc.hr_id == user.userid || proc.manager_id == user.userid {
    return true
  }
  if item.assignee_id > 0 && item.assignee_id == user.userid {
    return true
  }
  match item.owner_role {
    "employee" => proc.employee_user_id == user.userid
    "mentor" => proc.mentor_id == user.userid
    "it" => proc.it_id == user.userid
    "hr" => proc.hr_id == user.userid
    "manager" => proc.manager_id == user.userid
    _ => false
  }
}

///|
/// Check if `user` is allowed to manage process lifecycle (complete/remind/edit process metadata).
pub fn can_manage_process(user : AuthUser, proc : EmployeeProcess) -> Bool {
  if user.is_admin {
    return true
  }
  if user.userid <= 0 {
    return false
  }
  proc.hr_id == user.userid ||
  proc.manager_id == user.userid ||
  proc.created_by == user.userid
}

///|
/// Match probation alert tier (days before probation end): 14, 7, 3, 0 (or overdue -1).
pub fn match_probation_alert_tier(days_until : Int32?) -> String? {
  match days_until {
    None => None
    Some(d) =>
      if d < 0 {
        Some("overdue")
      } else if d == 0 {
        Some("0d")
      } else if d <= 3 {
        Some("3d")
      } else if d <= 7 {
        Some("7d")
      } else if d <= PROBATION_SOON_DAYS {
        Some("14d")
      } else {
        None
      }
  }
}
