///|
/// Domain models, configuration structs, and JSON serialization/parsing helpers
/// for DooTask Timesheet & Workload (MoonBit 1.0 Native backend).

///|
pub const APP_VERSION : String = "0.4.1"

///|
pub const DEFAULT_TIMEZONE : String = "Asia/Shanghai"

///|
pub const DEFAULT_BOT_NAME : String = "工时助手"

///|
pub const XLSX_MIME : String = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  weekly_capacity : Double
  skip_seed : Bool
  version : String
  timezone : String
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
pub(all) struct DooTaskProjectLite {
  id : Int32
  name : String
  desc : String?
  personal : Int32?
}

///|
pub fn DooTaskProjectLite::to_json(self : DooTaskProjectLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  if self.desc is Some(d) && d != "" {
    obj["desc"] = Json::string(d)
  }
  if self.personal is Some(p) {
    obj["personal"] = Json::number(p.to_double())
  }
  Json::object(obj)
}

///|
pub(all) struct DooTaskTaskLite {
  id : Int32
  project_id : Int32
  name : String
  project_name : String?
  complete_at : String?
}

///|
pub fn DooTaskTaskLite::to_json(self : DooTaskTaskLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["name"] = Json::string(self.name)
  if self.project_name is Some(pn) && pn != "" {
    obj["projectName"] = Json::string(pn)
  }
  obj["completeAt"] = match self.complete_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  Json::object(obj)
}

///|
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  owner_user_id : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["ownerUserId"] = Json::number(self.owner_user_id.to_double())
  Json::object(obj)
}

///|
pub(all) struct ResolvedApprover {
  approver_user_id : Int32?
  department_name : String
}

///|
pub(all) struct RunningTimer {
  userid : Int32
  project_id : Int32
  project_name : String
  task_id : Int32
  task_name : String
  note : String
  billable : Bool
  started_at : String
  updated_at : String
}

///|
pub fn RunningTimer::to_json(self : RunningTimer) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["taskName"] = Json::string(self.task_name)
  obj["note"] = Json::string(self.note)
  obj["billable"] = Json::boolean(self.billable)
  obj["startedAt"] = Json::string(self.started_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct TimeEntry {
  id : String
  timesheet_id : String
  userid : Int32
  project_id : Int32
  project_name : String
  task_id : Int32
  task_name : String
  work_date : String
  hours : Double
  billable : Bool
  note : String
  created_at : String
  updated_at : String
}

///|
pub fn TimeEntry::to_json(self : TimeEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["timesheetId"] = Json::string(self.timesheet_id)
  obj["userid"] = Json::number(self.userid.to_double())
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["taskName"] = Json::string(self.task_name)
  obj["workDate"] = Json::string(self.work_date)
  obj["hours"] = Json::number(self.hours)
  obj["billable"] = Json::boolean(self.billable)
  obj["note"] = Json::string(self.note)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct TimesheetRecord {
  id : String
  userid : Int32
  user_name : String
  user_avatar : String
  week_start : String
  status : String
  submitted_at : String?
  reviewed_by : Int32?
  reviewer_name : String?
  reviewed_at : String?
  reject_reason : String
  approver_user_id : Int32?
  department_name : String
  created_at : String
  updated_at : String
}

///|
pub fn TimesheetRecord::to_json(self : TimesheetRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["userid"] = Json::number(self.userid.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["userAvatar"] = Json::string(self.user_avatar)
  obj["weekStart"] = Json::string(self.week_start)
  obj["status"] = Json::string(self.status)
  obj["submittedAt"] = match self.submitted_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["reviewedBy"] = match self.reviewed_by {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["reviewerName"] = match self.reviewer_name {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["reviewedAt"] = match self.reviewed_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["rejectReason"] = Json::string(self.reject_reason)
  obj["approverUserId"] = match self.approver_user_id {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["departmentName"] = Json::string(self.department_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct WorkCalendarOverride {
  date : String
  kind : String
  name : String
  hours : Double
  created_by : Int32?
  updated_at : String
}

///|
pub fn WorkCalendarOverride::to_json(self : WorkCalendarOverride) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["date"] = Json::string(self.date)
  obj["kind"] = Json::string(self.kind)
  obj["name"] = Json::string(self.name)
  obj["hours"] = Json::number(self.hours)
  obj["createdBy"] = match self.created_by {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct EffectiveWeekCapacity {
  base_weekly_capacity : Double
  effective_weekly_capacity : Double
  holiday_count : Int32
  makeup_workday_count : Int32
  overrides : Array[WorkCalendarOverride]
}

///|
pub(all) struct TimesheetCell {
  id : String?
  hours : Double
  note : String
  billable : Bool
}

///|
pub fn TimesheetCell::to_json(self : TimesheetCell) -> Json {
  let obj : Map[String, Json] = Map([])
  if self.id is Some(i) {
    obj["id"] = Json::string(i)
  }
  obj["hours"] = Json::number(self.hours)
  obj["note"] = Json::string(self.note)
  obj["billable"] = Json::boolean(self.billable)
  Json::object(obj)
}

///|
pub(all) struct TimesheetRow {
  row_key : String
  project_id : Int32
  project_name : String
  task_id : Int32
  task_name : String
  billable : Bool
  days : Map[String, TimesheetCell]
  mut total_hours : Double
}

///|
pub fn TimesheetRow::to_json(self : TimesheetRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["rowKey"] = Json::string(self.row_key)
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["taskName"] = Json::string(self.task_name)
  obj["billable"] = Json::boolean(self.billable)
  let days_obj : Map[String, Json] = Map([])
  self.days.each((k, v) => days_obj[k] = v.to_json())
  obj["days"] = Json::object(days_obj)
  obj["totalHours"] = Json::number(self.total_hours)
  Json::object(obj)
}

///|
pub(all) struct WeeklyTimesheetResponse {
  timesheet : TimesheetRecord
  week_start : String
  week_end : String
  week_days : Array[String]
  entries : Array[TimeEntry]
  rows : Array[TimesheetRow]
  daily_totals : Map[String, Double]
  total_hours : Double
  billable_hours : Double
  weekly_capacity : Double
  base_weekly_capacity : Double
  holiday_count : Int32
  makeup_workday_count : Int32
  calendar_overrides : Array[WorkCalendarOverride]
  locked : Bool
}

///|
pub fn WeeklyTimesheetResponse::to_json(self : WeeklyTimesheetResponse) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["timesheet"] = self.timesheet.to_json()
  obj["weekStart"] = Json::string(self.week_start)
  obj["weekEnd"] = Json::string(self.week_end)
  obj["weekDays"] = Json::array(self.week_days.map(Json::string))
  obj["entries"] = Json::array(self.entries.map(e => e.to_json()))
  obj["rows"] = Json::array(self.rows.map(r => r.to_json()))
  let dt_obj : Map[String, Json] = Map([])
  self.daily_totals.each((k, v) => dt_obj[k] = Json::number(v))
  obj["dailyTotals"] = Json::object(dt_obj)
  obj["totalHours"] = Json::number(self.total_hours)
  obj["billableHours"] = Json::number(self.billable_hours)
  obj["weeklyCapacity"] = Json::number(self.weekly_capacity)
  obj["baseWeeklyCapacity"] = Json::number(self.base_weekly_capacity)
  obj["holidayCount"] = Json::number(self.holiday_count.to_double())
  obj["makeupWorkdayCount"] = Json::number(self.makeup_workday_count.to_double())
  obj["calendarOverrides"] = Json::array(
    self.calendar_overrides.map(o => o.to_json()),
  )
  obj["locked"] = Json::boolean(self.locked)
  Json::object(obj)
}

///|
pub(all) struct ProjectBreakdownItem {
  project_id : Int32
  project_name : String
  mut hours : Double
  mut billable_hours : Double
}

///|
pub fn ProjectBreakdownItem::to_json(self : ProjectBreakdownItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["hours"] = Json::number(self.hours)
  obj["billableHours"] = Json::number(self.billable_hours)
  Json::object(obj)
}

///|
pub(all) struct ApprovalItem {
  timesheet : TimesheetRecord
  total_hours : Double
  billable_hours : Double
  weekly_capacity : Double
  daily_totals : Map[String, Double]
  project_breakdown : Array[ProjectBreakdownItem]
  entries : Array[TimeEntry]
}

///|
pub fn ApprovalItem::to_json(self : ApprovalItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["timesheet"] = self.timesheet.to_json()
  obj["totalHours"] = Json::number(self.total_hours)
  obj["billableHours"] = Json::number(self.billable_hours)
  obj["weeklyCapacity"] = Json::number(self.weekly_capacity)
  let dt_obj : Map[String, Json] = Map([])
  self.daily_totals.each((k, v) => dt_obj[k] = Json::number(v))
  obj["dailyTotals"] = Json::object(dt_obj)
  obj["projectBreakdown"] = Json::array(
    self.project_breakdown.map(p => p.to_json()),
  )
  obj["entries"] = Json::array(self.entries.map(e => e.to_json()))
  Json::object(obj)
}

///|
pub(all) struct MemberWorkloadProject {
  project_id : Int32
  project_name : String
  mut hours : Double
}

///|
pub fn MemberWorkloadProject::to_json(self : MemberWorkloadProject) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["hours"] = Json::number(self.hours)
  Json::object(obj)
}

///|
pub(all) struct MemberWorkload {
  userid : Int32
  user_name : String
  user_avatar : String
  week_start : String
  status : String
  total_hours : Double
  billable_hours : Double
  capacity : Double
  utilization_pct : Double
  workload_status : String
  projects : Array[MemberWorkloadProject]
}

///|
pub fn MemberWorkload::to_json(self : MemberWorkload) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["userAvatar"] = Json::string(self.user_avatar)
  obj["weekStart"] = Json::string(self.week_start)
  obj["status"] = Json::string(self.status)
  obj["totalHours"] = Json::number(self.total_hours)
  obj["billableHours"] = Json::number(self.billable_hours)
  obj["capacity"] = Json::number(self.capacity)
  obj["utilizationPct"] = Json::number(self.utilization_pct)
  obj["workloadStatus"] = Json::string(self.workload_status)
  obj["projects"] = Json::array(self.projects.map(p => p.to_json()))
  Json::object(obj)
}

///|
pub(all) struct WorkloadReportSummary {
  member_count : Int32
  total_hours : Double
  avg_utilization_pct : Double
  overloaded_count : Int32
  saturated_count : Int32
  low_count : Int32
}

///|
pub fn WorkloadReportSummary::to_json(self : WorkloadReportSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["memberCount"] = Json::number(self.member_count.to_double())
  obj["totalHours"] = Json::number(self.total_hours)
  obj["avgUtilizationPct"] = Json::number(self.avg_utilization_pct)
  obj["overloadedCount"] = Json::number(self.overloaded_count.to_double())
  obj["saturatedCount"] = Json::number(self.saturated_count.to_double())
  obj["lowCount"] = Json::number(self.low_count.to_double())
  Json::object(obj)
}

///|
pub(all) struct WorkloadReport {
  week_start : String
  week_end : String
  capacity : Double
  base_capacity : Double
  holiday_count : Int32
  makeup_workday_count : Int32
  members : Array[MemberWorkload]
  summary : WorkloadReportSummary
}

///|
pub fn WorkloadReport::to_json(self : WorkloadReport, scope : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["weekStart"] = Json::string(self.week_start)
  obj["weekEnd"] = Json::string(self.week_end)
  obj["capacity"] = Json::number(self.capacity)
  obj["baseCapacity"] = Json::number(self.base_capacity)
  obj["holidayCount"] = Json::number(self.holiday_count.to_double())
  obj["makeupWorkdayCount"] = Json::number(self.makeup_workday_count.to_double())
  obj["scope"] = Json::string(scope)
  obj["members"] = Json::array(self.members.map(m => m.to_json()))
  obj["summary"] = self.summary.to_json()
  Json::object(obj)
}

///|
pub(all) struct ProjectBudget {
  project_id : String
  project_name : String
  budget_hours : Double
  budget_person_days : Double
  cost_rate : Double
  billable_rate : Double
  alert_threshold_pct : Int32
  owner_user_id : Int32?
  alert_warn_sent_at : String?
  alert_exceed_sent_at : String?
  updated_by : Int32?
  updated_at : String
}

///|
pub(all) struct ProjectBudgetOverview {
  budget : ProjectBudget
  all_time_hours : Double
  burn_pct : Double
  remaining_hours : Double
  budget_status : String
  estimated_cost : Double
  estimated_revenue : Double
}

///|
pub fn ProjectBudgetOverview::to_json(self : ProjectBudgetOverview) -> Json {
  let b = self.budget
  let obj : Map[String, Json] = Map([])
  obj["projectId"] = Json::string(b.project_id)
  obj["projectName"] = Json::string(b.project_name)
  obj["budgetHours"] = Json::number(b.budget_hours)
  obj["budgetPersonDays"] = Json::number(b.budget_person_days)
  obj["costRate"] = Json::number(b.cost_rate)
  obj["billableRate"] = Json::number(b.billable_rate)
  obj["alertThresholdPct"] = Json::number(b.alert_threshold_pct.to_double())
  obj["ownerUserId"] = match b.owner_user_id {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["alertWarnSentAt"] = match b.alert_warn_sent_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["alertExceedSentAt"] = match b.alert_exceed_sent_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["updatedBy"] = match b.updated_by {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["updatedAt"] = Json::string(b.updated_at)
  obj["allTimeHours"] = Json::number(self.all_time_hours)
  obj["burnPct"] = Json::number(self.burn_pct)
  obj["remainingHours"] = Json::number(self.remaining_hours)
  obj["budgetStatus"] = Json::string(self.budget_status)
  obj["estimatedCost"] = Json::number(self.estimated_cost)
  obj["estimatedRevenue"] = Json::number(self.estimated_revenue)
  Json::object(obj)
}

///|
pub(all) struct ProjectMemberSummary {
  userid : Int32
  user_name : String
  user_avatar : String
  mut hours : Double
  mut billable_hours : Double
}

///|
pub fn ProjectMemberSummary::to_json(self : ProjectMemberSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["userAvatar"] = Json::string(self.user_avatar)
  obj["hours"] = Json::number(self.hours)
  obj["billableHours"] = Json::number(self.billable_hours)
  Json::object(obj)
}

///|
pub(all) struct ProjectReportItem {
  project_id : Int32
  project_name : String
  total_hours : Double
  man_days : Double
  billable_hours : Double
  non_billable_hours : Double
  billable_pct : Double
  member_count : Int32
  budget_hours : Double?
  budget_person_days : Double?
  all_time_hours : Double
  burn_pct : Double?
  remaining_hours : Double?
  budget_status : String
  cost_rate : Double
  billable_rate : Double
  estimated_cost : Double
  estimated_revenue : Double
  alert_threshold_pct : Int32?
  owner_user_id : Int32?
  members : Array[ProjectMemberSummary]
}

///|
pub fn ProjectReportItem::to_json(self : ProjectReportItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["totalHours"] = Json::number(self.total_hours)
  obj["manDays"] = Json::number(self.man_days)
  obj["billableHours"] = Json::number(self.billable_hours)
  obj["nonBillableHours"] = Json::number(self.non_billable_hours)
  obj["billablePct"] = Json::number(self.billable_pct)
  obj["memberCount"] = Json::number(self.member_count.to_double())
  obj["budgetHours"] = match self.budget_hours {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["budgetPersonDays"] = match self.budget_person_days {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["allTimeHours"] = Json::number(self.all_time_hours)
  obj["burnPct"] = match self.burn_pct {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["remainingHours"] = match self.remaining_hours {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["budgetStatus"] = Json::string(self.budget_status)
  obj["costRate"] = Json::number(self.cost_rate)
  obj["billableRate"] = Json::number(self.billable_rate)
  obj["estimatedCost"] = Json::number(self.estimated_cost)
  obj["estimatedRevenue"] = Json::number(self.estimated_revenue)
  obj["alertThresholdPct"] = match self.alert_threshold_pct {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["ownerUserId"] = match self.owner_user_id {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["members"] = Json::array(self.members.map(m => m.to_json()))
  Json::object(obj)
}

///|
pub(all) struct ProjectBudgetSummary {
  budgeted_project_count : Int32
  alert_project_count : Int32
  total_estimated_cost : Double
  total_estimated_revenue : Double
  has_rates : Bool
}

///|
pub fn ProjectBudgetSummary::to_json(self : ProjectBudgetSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["budgetedProjectCount"] = Json::number(
    self.budgeted_project_count.to_double(),
  )
  obj["alertProjectCount"] = Json::number(self.alert_project_count.to_double())
  obj["totalEstimatedCost"] = Json::number(self.total_estimated_cost)
  obj["totalEstimatedRevenue"] = Json::number(self.total_estimated_revenue)
  obj["hasRates"] = Json::boolean(self.has_rates)
  Json::object(obj)
}

///|
pub(all) struct ProjectReport {
  start_date : String
  end_date : String
  total_hours : Double
  total_man_days : Double
  billable_hours : Double
  billable_pct : Double
  budget_summary : ProjectBudgetSummary
  projects : Array[ProjectReportItem]
}

///|
pub fn ProjectReport::to_json(self : ProjectReport, scope : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["startDate"] = Json::string(self.start_date)
  obj["endDate"] = Json::string(self.end_date)
  obj["scope"] = Json::string(scope)
  obj["totalHours"] = Json::number(self.total_hours)
  obj["totalManDays"] = Json::number(self.total_man_days)
  obj["billableHours"] = Json::number(self.billable_hours)
  obj["billablePct"] = Json::number(self.billable_pct)
  obj["budgetSummary"] = self.budget_summary.to_json()
  obj["projects"] = Json::array(self.projects.map(p => p.to_json()))
  Json::object(obj)
}

///|
pub(all) struct RawDooTaskTask {
  id : Int32
  name : String
  project_id : Int32
  project_name : String
  complete_at : String?
  updated_at : String?
  start_at : String?
  end_at : String?
  user_ids : Array[Int32]
}

///|
pub(all) struct SuggestedTask {
  task_id : Int32
  task_title : String
  project_id : Int32
  project_name : String
  complete_at : String?
  updated_at : String?
  start_at : String?
  end_at : String?
  assigned_to_me : Bool
  already_in_week : Bool
  reason_tags : Array[String]
}

///|
pub fn SuggestedTask::to_json(self : SuggestedTask) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["taskTitle"] = Json::string(self.task_title)
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["completeAt"] = match self.complete_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["updatedAt"] = match self.updated_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["startAt"] = match self.start_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["endAt"] = match self.end_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["assignedToMe"] = Json::boolean(self.assigned_to_me)
  obj["alreadyInWeek"] = Json::boolean(self.already_in_week)
  obj["reasonTags"] = Json::array(self.reason_tags.map(Json::string))
  Json::object(obj)
}

///|
pub(all) struct ExportDetailRow {
  work_date : String
  userid : Int32
  user_name : String
  department_name : String
  project_id : Int32
  project_name : String
  task_id : Int32
  task_name : String
  hours : Double
  billable : Bool
  cost_rate : Double
  billable_rate : Double
  estimated_cost : Double
  estimated_revenue : Double
  note : String
  status : String
}

///|
pub fn ExportDetailRow::to_json(self : ExportDetailRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["workDate"] = Json::string(self.work_date)
  obj["userid"] = Json::number(self.userid.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["departmentName"] = Json::string(self.department_name)
  obj["projectId"] = Json::number(self.project_id.to_double())
  obj["projectName"] = Json::string(self.project_name)
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["taskName"] = Json::string(self.task_name)
  obj["hours"] = Json::number(self.hours)
  obj["billable"] = Json::boolean(self.billable)
  obj["costRate"] = Json::number(self.cost_rate)
  obj["billableRate"] = Json::number(self.billable_rate)
  obj["estimatedCost"] = Json::number(self.estimated_cost)
  obj["estimatedRevenue"] = Json::number(self.estimated_revenue)
  obj["note"] = Json::string(self.note)
  obj["status"] = Json::string(self.status)
  Json::object(obj)
}

///|
pub(all) struct ReminderConfig {
  enabled : Bool
  day_of_week : Int32
  time : String
  min_hours : Double
  last_sent_week : String?
  last_sent_at : String?
}

///|
pub fn ReminderConfig::to_json(self : ReminderConfig) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["enabled"] = Json::boolean(self.enabled)
  obj["dayOfWeek"] = Json::number(self.day_of_week.to_double())
  obj["time"] = Json::string(self.time)
  obj["minHours"] = Json::number(self.min_hours)
  obj["lastSentWeek"] = match self.last_sent_week {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["lastSentAt"] = match self.last_sent_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct ReminderMember {
  userid : Int32
  user_name : String
  status : String
  logged_hours : Double
}

///|
pub(all) struct ReminderRunResult {
  due : Bool
  week_start : String
  targeted : Int32
  sent : Int32
  effective_min_hours : Double?
  skipped_reason : String?
}

///|
pub(all) struct BudgetAlertInfo {
  level : String
  budget : ProjectBudget
  all_time_hours : Double
  burn_pct : Double
}

///|
pub(all) struct BudgetAlertResult {
  triggered : Bool
  level : String?
  sent_count : Int32
}

///|
pub(all) struct ImportTaskInput {
  project_id : Int32
  project_name : String
  task_id : Int32
  task_title : String
  billable : Bool
  default_day : String?
  default_hours : Double
}

///|
// ==================== JSON Parsing Helpers ====================

///|
pub fn json_str(obj : Map[String, Json], key : String, default_val : String) -> String {
  match obj.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => default_val
  }
}

///|
pub fn json_opt_str(obj : Map[String, Json], key : String) -> String? {
  match obj.get(key) {
    Some(String(s)) => Some(s)
    Some(Null) | None => None
    Some(Number(n, ..)) => Some(n.to_string())
    _ => None
  }
}

///|
pub fn json_int(obj : Map[String, Json], key : String, default_val : Int32) -> Int32 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_opt_int(obj : Map[String, Json], key : String) -> Int32? {
  match obj.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let trimmed = s.trim().to_owned()
      if trimmed == "" {
        None
      } else {
        let parsed = @string.parse_int(trimmed) catch { _ => return None }
        Some(parsed)
      }
    }
    _ => None
  }
}

///|
pub fn json_double(obj : Map[String, Json], key : String, default_val : Double) -> Double {
  match obj.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) => {
      let trimmed = s.trim().to_owned()
      if trimmed == "" {
        default_val
      } else {
        @string.parse_double(trimmed) catch { _ => default_val }
      }
    }
    _ => default_val
  }
}

///|
pub fn json_opt_double(obj : Map[String, Json], key : String) -> Double? {
  match obj.get(key) {
    Some(Number(n, ..)) => Some(n)
    Some(String(s)) => {
      let trimmed = s.trim().to_owned()
      if trimmed == "" {
        None
      } else {
        let parsed = @string.parse_double(trimmed) catch { _ => return None }
        Some(parsed)
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(obj : Map[String, Json], key : String, default_val : Bool) -> Bool {
  match obj.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let lower = s.trim().to_owned().to_lower()
      if lower == "true" || lower == "1" {
        true
      } else if lower == "false" || lower == "0" {
        false
      } else {
        default_val
      }
    }
    _ => default_val
  }
}
