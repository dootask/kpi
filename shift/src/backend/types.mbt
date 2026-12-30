///|
/// Domain types, JSON serialization, and helpers for the Staff Shift plugin.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "排班助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  manager_user_ids : Array[Int32]
  supervisor_user_ids : Array[Int32]
  auditor_user_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  token : String
  is_admin : Bool
  is_manager : Bool
  is_supervisor : Bool
  is_auditor : Bool
  store_ids : Array[String]
  employee_id : String
  employment_status : String
}

///|
pub fn AuthUser::is_resigned(self : AuthUser) -> Bool {
  self.employment_status == "resigned" && !self.is_admin
}

///|
pub fn AuthUser::can_manage(self : AuthUser) -> Bool {
  !self.is_resigned() && (self.is_admin || self.is_manager)
}

///|
pub fn AuthUser::can_approve_swap(self : AuthUser) -> Bool {
  !self.is_resigned() &&
  (self.is_admin || self.is_manager || self.is_supervisor)
}

///|
pub fn AuthUser::can_confirm_attendance(self : AuthUser) -> Bool {
  !self.is_resigned() &&
  (self.is_admin || self.is_manager || self.is_supervisor)
}

///|
pub fn AuthUser::can_audit(self : AuthUser) -> Bool {
  !self.is_resigned() && (self.is_admin || self.is_manager || self.is_auditor)
}

///|
pub fn AuthUser::can_access_store(self : AuthUser, store_id : String) -> Bool {
  if self.is_resigned() {
    return false
  }
  if self.is_admin || self.store_ids.is_empty() {
    return true
  }
  self.store_ids.contains(store_id)
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["isAdmin"] = Json::boolean(self.is_admin)
  m["isManager"] = Json::boolean(self.is_manager)
  m["isSupervisor"] = Json::boolean(self.is_supervisor)
  m["isAuditor"] = Json::boolean(self.is_auditor)
  m["canManage"] = Json::boolean(self.can_manage())
  m["canApproveSwap"] = Json::boolean(self.can_approve_swap())
  m["canConfirmAttendance"] = Json::boolean(self.can_confirm_attendance())
  m["canAudit"] = Json::boolean(self.can_audit())
  m["storeIds"] = Json::array(self.store_ids.map(fn(s) { Json::string(s) }))
  m["employeeId"] = Json::string(self.employee_id)
  m["employmentStatus"] = Json::string(self.employment_status)
  Json::object(m)
}

///|
pub struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
pub struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  member_count : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(self.id.to_double())
  m["name"] = Json::string(self.name)
  m["parentId"] = Json::number(self.parent_id.to_double())
  m["memberCount"] = Json::number(self.member_count.to_double())
  Json::object(m)
}

///|
pub struct StoreRecord {
  id : String
  code : String
  name : String
  site_type : String
  timezone : String
  open_time : String
  close_time : String
  min_rest_hours : Int32
  max_consecutive_hours : Int32
  max_weekly_hours : Int32
  status : String
  created_at : String
}

///|
pub fn StoreRecord::to_json(self : StoreRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["siteType"] = Json::string(self.site_type)
  m["timezone"] = Json::string(self.timezone)
  m["openTime"] = Json::string(self.open_time)
  m["closeTime"] = Json::string(self.close_time)
  m["minRestHours"] = Json::number(self.min_rest_hours.to_double())
  m["maxConsecutiveHours"] = Json::number(
    self.max_consecutive_hours.to_double(),
  )
  m["maxWeeklyHours"] = Json::number(self.max_weekly_hours.to_double())
  m["status"] = Json::string(self.status)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct EmployeeRecord {
  id : String
  userid : Int32
  emp_code : String
  name : String
  store_id : String
  primary_position : String
  department : String
  phone_masked : String
  employment_status : String
  hired_at : String
  resigned_at : String
  max_weekly_hours : Int32
  created_at : String
}

///|
pub fn EmployeeRecord::to_json(
  self : EmployeeRecord,
  redact_sensitive~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["userid"] = Json::number(self.userid.to_double())
  m["empCode"] = Json::string(self.emp_code)
  m["name"] = Json::string(self.name)
  m["storeId"] = Json::string(self.store_id)
  m["primaryPosition"] = Json::string(self.primary_position)
  m["department"] = Json::string(self.department)
  m["phoneMasked"] = Json::string(
    if redact_sensitive {
      "***"
    } else {
      self.phone_masked
    },
  )
  m["employmentStatus"] = Json::string(self.employment_status)
  m["hiredAt"] = Json::string(self.hired_at)
  m["resignedAt"] = Json::string(self.resigned_at)
  m["maxWeeklyHours"] = Json::number(self.max_weekly_hours.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct QualificationRecord {
  id : String
  employee_id : String
  employee_name : String
  store_id : String
  position : String
  cert_code : String
  issued_at : String
  expires_at : String
  status : String
  notes : String
}

///|
pub fn QualificationRecord::to_json(self : QualificationRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["employeeId"] = Json::string(self.employee_id)
  m["employeeName"] = Json::string(self.employee_name)
  m["storeId"] = Json::string(self.store_id)
  m["position"] = Json::string(self.position)
  m["certCode"] = Json::string(self.cert_code)
  m["issuedAt"] = Json::string(self.issued_at)
  m["expiresAt"] = Json::string(self.expires_at)
  m["status"] = Json::string(self.status)
  m["notes"] = Json::string(self.notes)
  Json::object(m)
}

///|
pub struct AvailabilityRecord {
  id : String
  employee_id : String
  employee_name : String
  store_id : String
  day_of_week : Int32
  specific_date : String
  start_time : String
  end_time : String
  kind : String
  source_ref : String
  reason : String
  created_at : String
}

///|
pub fn AvailabilityRecord::to_json(self : AvailabilityRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["employeeId"] = Json::string(self.employee_id)
  m["employeeName"] = Json::string(self.employee_name)
  m["storeId"] = Json::string(self.store_id)
  m["dayOfWeek"] = Json::number(self.day_of_week.to_double())
  m["specificDate"] = Json::string(self.specific_date)
  m["startTime"] = Json::string(self.start_time)
  m["endTime"] = Json::string(self.end_time)
  m["kind"] = Json::string(self.kind)
  m["sourceRef"] = Json::string(self.source_ref)
  m["reason"] = Json::string(self.reason)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct ShiftTemplateRecord {
  id : String
  store_id : String
  code : String
  name : String
  position : String
  start_time : String
  end_time : String
  crosses_midnight : Bool
  break_minutes : Int32
  color : String
  is_active : Bool
  created_at : String
}

///|
pub fn ShiftTemplateRecord::to_json(self : ShiftTemplateRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["storeId"] = Json::string(self.store_id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["position"] = Json::string(self.position)
  m["startTime"] = Json::string(self.start_time)
  m["endTime"] = Json::string(self.end_time)
  m["crossesMidnight"] = Json::boolean(self.crosses_midnight)
  m["breakMinutes"] = Json::number(self.break_minutes.to_double())
  m["color"] = Json::string(self.color)
  m["isActive"] = Json::boolean(self.is_active)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct CoverageRuleRecord {
  id : String
  store_id : String
  position : String
  shift_template_id : String
  shift_template_name : String
  day_mask : String
  required_count : Int32
  min_rest_hours : Int32
  max_consecutive_hours : Int32
  updated_at : String
}

///|
pub fn CoverageRuleRecord::to_json(self : CoverageRuleRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["storeId"] = Json::string(self.store_id)
  m["position"] = Json::string(self.position)
  m["shiftTemplateId"] = Json::string(self.shift_template_id)
  m["shiftTemplateName"] = Json::string(self.shift_template_name)
  m["dayMask"] = Json::string(self.day_mask)
  m["requiredCount"] = Json::number(self.required_count.to_double())
  m["minRestHours"] = Json::number(self.min_rest_hours.to_double())
  m["maxConsecutiveHours"] = Json::number(
    self.max_consecutive_hours.to_double(),
  )
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct RosterRecord {
  id : String
  store_id : String
  store_name : String
  week_start : String
  timezone : String
  version : Int32
  parent_roster_id : String
  status : String
  gap_confirmed : Bool
  gap_confirm_reason : String
  published_by : Int32
  published_at : String
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn RosterRecord::to_json(self : RosterRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["storeId"] = Json::string(self.store_id)
  m["storeName"] = Json::string(self.store_name)
  m["weekStart"] = Json::string(self.week_start)
  m["timezone"] = Json::string(self.timezone)
  m["version"] = Json::number(self.version.to_double())
  m["parentRosterId"] = Json::string(self.parent_roster_id)
  m["status"] = Json::string(self.status)
  m["gapConfirmed"] = Json::boolean(self.gap_confirmed)
  m["gapConfirmReason"] = Json::string(self.gap_confirm_reason)
  m["publishedBy"] = Json::number(self.published_by.to_double())
  m["publishedAt"] = Json::string(self.published_at)
  m["notes"] = Json::string(self.notes)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct ShiftAssignmentRecord {
  id : String
  roster_id : String
  store_id : String
  employee_id : String
  employee_name : String
  employee_code : String
  position : String
  shift_template_id : String
  template_name : String
  work_date : String
  start_time : String
  end_time : String
  crosses_midnight : Bool
  start_ts_ms : Int64
  end_ts_ms : Int64
  break_minutes : Int32
  same_day_hours_tenths : Int32
  next_day_hours_tenths : Int32
  is_temp_cover : Bool
  is_overtime : Bool
  status : String
  notes : String
  created_at : String
  updated_at : String
}

///|
pub fn ShiftAssignmentRecord::to_json(self : ShiftAssignmentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  let total_tenths = self.same_day_hours_tenths + self.next_day_hours_tenths
  m["id"] = Json::string(self.id)
  m["rosterId"] = Json::string(self.roster_id)
  m["storeId"] = Json::string(self.store_id)
  m["employeeId"] = Json::string(self.employee_id)
  m["employeeName"] = Json::string(self.employee_name)
  m["employeeCode"] = Json::string(self.employee_code)
  m["position"] = Json::string(self.position)
  m["shiftTemplateId"] = Json::string(self.shift_template_id)
  m["templateName"] = Json::string(self.template_name)
  m["workDate"] = Json::string(self.work_date)
  m["startTime"] = Json::string(self.start_time)
  m["endTime"] = Json::string(self.end_time)
  m["crossesMidnight"] = Json::boolean(self.crosses_midnight)
  m["startTsMs"] = Json::number(self.start_ts_ms.to_double())
  m["endTsMs"] = Json::number(self.end_ts_ms.to_double())
  m["breakMinutes"] = Json::number(self.break_minutes.to_double())
  m["sameDayHours"] = Json::number(
    self.same_day_hours_tenths.to_double() / 10.0,
  )
  m["nextDayHours"] = Json::number(
    self.next_day_hours_tenths.to_double() / 10.0,
  )
  m["totalHours"] = Json::number(total_tenths.to_double() / 10.0)
  m["isTempCover"] = Json::boolean(self.is_temp_cover)
  m["isOvertime"] = Json::boolean(self.is_overtime)
  m["status"] = Json::string(self.status)
  m["notes"] = Json::string(self.notes)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct SwapRequestRecord {
  id : String
  roster_id : String
  store_id : String
  requester_employee_id : String
  requester_name : String
  requester_assignment_id : String
  requester_shift_label : String
  target_employee_id : String
  target_name : String
  target_assignment_id : String
  target_shift_label : String
  kind : String
  reason : String
  status : String
  accepted_by : Int32
  accepted_at : String
  approved_by : Int32
  approved_at : String
  rejected_by : Int32
  rejected_reason : String
  applied_at : String
  created_at : String
  updated_at : String
}

///|
pub fn SwapRequestRecord::to_json(self : SwapRequestRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["rosterId"] = Json::string(self.roster_id)
  m["storeId"] = Json::string(self.store_id)
  m["requesterEmployeeId"] = Json::string(self.requester_employee_id)
  m["requesterName"] = Json::string(self.requester_name)
  m["requesterAssignmentId"] = Json::string(self.requester_assignment_id)
  m["requesterShiftLabel"] = Json::string(self.requester_shift_label)
  m["targetEmployeeId"] = Json::string(self.target_employee_id)
  m["targetName"] = Json::string(self.target_name)
  m["targetAssignmentId"] = Json::string(self.target_assignment_id)
  m["targetShiftLabel"] = Json::string(self.target_shift_label)
  m["kind"] = Json::string(self.kind)
  m["reason"] = Json::string(self.reason)
  m["status"] = Json::string(self.status)
  m["acceptedBy"] = Json::number(self.accepted_by.to_double())
  m["acceptedAt"] = Json::string(self.accepted_at)
  m["approvedBy"] = Json::number(self.approved_by.to_double())
  m["approvedAt"] = Json::string(self.approved_at)
  m["rejectedBy"] = Json::number(self.rejected_by.to_double())
  m["rejectedReason"] = Json::string(self.rejected_reason)
  m["appliedAt"] = Json::string(self.applied_at)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct AttendanceRecord {
  id : String
  assignment_id : String
  roster_id : String
  store_id : String
  employee_id : String
  employee_name : String
  employee_code : String
  work_date : String
  position : String
  scheduled_range : String
  status : String
  check_in_at : String
  check_out_at : String
  actual_minutes : Int32
  replacement_employee_id : String
  replacement_name : String
  notes : String
  evidence_upload_id : String
  confirmed_by : Int32
  confirmed_at : String
  created_at : String
}

///|
pub fn AttendanceRecord::to_json(self : AttendanceRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["assignmentId"] = Json::string(self.assignment_id)
  m["rosterId"] = Json::string(self.roster_id)
  m["storeId"] = Json::string(self.store_id)
  m["employeeId"] = Json::string(self.employee_id)
  m["employeeName"] = Json::string(self.employee_name)
  m["employeeCode"] = Json::string(self.employee_code)
  m["workDate"] = Json::string(self.work_date)
  m["position"] = Json::string(self.position)
  m["scheduledRange"] = Json::string(self.scheduled_range)
  m["status"] = Json::string(self.status)
  m["checkInAt"] = Json::string(self.check_in_at)
  m["checkOutAt"] = Json::string(self.check_out_at)
  m["actualMinutes"] = Json::number(self.actual_minutes.to_double())
  m["actualHours"] = Json::number(
    (self.actual_minutes.to_double() / 6.0).round() / 10.0,
  )
  m["replacementEmployeeId"] = Json::string(self.replacement_employee_id)
  m["replacementName"] = Json::string(self.replacement_name)
  m["notes"] = Json::string(self.notes)
  m["evidenceUploadId"] = Json::string(self.evidence_upload_id)
  m["confirmedBy"] = Json::number(self.confirmed_by.to_double())
  m["confirmedAt"] = Json::string(self.confirmed_at)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct RosterEventRecord {
  id : String
  store_id : String
  entity_type : String
  entity_id : String
  action : String
  actor_userid : Int32
  actor_name : String
  summary : String
  payload_json : String
  created_at : String
}

///|
pub fn RosterEventRecord::to_json(self : RosterEventRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["storeId"] = Json::string(self.store_id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["action"] = Json::string(self.action)
  m["actorUserid"] = Json::number(self.actor_userid.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["summary"] = Json::string(self.summary)
  m["payloadJson"] = Json::string(self.payload_json)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct OutboxRecord {
  id : String
  dedupe_key : String
  store_id : String
  target_userid : Int32
  title : String
  body : String
  link_query : String
  status : String
  attempts : Int32
  last_error : String
  created_at : String
  sent_at : String
}

///|
pub fn OutboxRecord::to_json(self : OutboxRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["dedupeKey"] = Json::string(self.dedupe_key)
  m["storeId"] = Json::string(self.store_id)
  m["targetUserid"] = Json::number(self.target_userid.to_double())
  m["title"] = Json::string(self.title)
  m["body"] = Json::string(self.body)
  m["linkQuery"] = Json::string(self.link_query)
  m["status"] = Json::string(self.status)
  m["attempts"] = Json::number(self.attempts.to_double())
  m["lastError"] = Json::string(self.last_error)
  m["createdAt"] = Json::string(self.created_at)
  m["sentAt"] = Json::string(self.sent_at)
  Json::object(m)
}

///|
pub struct UploadRecord {
  id : String
  store_id : String
  entity_type : String
  entity_id : String
  filename : String
  ext : String
  mime : String
  size_bytes : Int32
  sha256 : String
  storage_path : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn UploadRecord::to_json(self : UploadRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["storeId"] = Json::string(self.store_id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["filename"] = Json::string(self.filename)
  m["ext"] = Json::string(self.ext)
  m["mime"] = Json::string(self.mime)
  m["sizeBytes"] = Json::number(self.size_bytes.to_double())
  m["sha256"] = Json::string(self.sha256)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct RoleBindingRecord {
  id : String
  userid : Int32
  role : String
  store_id : String
  created_at : String
}

///|
pub fn RoleBindingRecord::to_json(self : RoleBindingRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["userid"] = Json::number(self.userid.to_double())
  m["role"] = Json::string(self.role)
  m["storeId"] = Json::string(self.store_id)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct SavedViewRecord {
  id : String
  owner_userid : Int32
  name : String
  entity_type : String
  filter_json : String
  created_at : String
}

///|
pub fn SavedViewRecord::to_json(self : SavedViewRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["ownerUserid"] = Json::number(self.owner_userid.to_double())
  m["name"] = Json::string(self.name)
  m["entityType"] = Json::string(self.entity_type)
  m["filterJson"] = Json::string(self.filter_json)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct CoverageSlotSummary {
  work_date : String
  day_of_week : Int32
  position : String
  shift_template_id : String
  shift_template_name : String
  required : Int32
  assigned : Int32
  approved_temp : Int32
  effective : Int32
  gap : Int32
}

///|
pub fn CoverageSlotSummary::to_json(self : CoverageSlotSummary) -> Json {
  let m : Map[String, Json] = Map([])
  m["workDate"] = Json::string(self.work_date)
  m["dayOfWeek"] = Json::number(self.day_of_week.to_double())
  m["position"] = Json::string(self.position)
  m["shiftTemplateId"] = Json::string(self.shift_template_id)
  m["shiftTemplateName"] = Json::string(self.shift_template_name)
  m["required"] = Json::number(self.required.to_double())
  m["assigned"] = Json::number(self.assigned.to_double())
  m["approvedTemp"] = Json::number(self.approved_temp.to_double())
  m["effective"] = Json::number(self.effective.to_double())
  m["gap"] = Json::number(self.gap.to_double())
  Json::object(m)
}

///|
pub struct PublishIssue {
  kind : String
  severity : String
  work_date : String
  employee_id : String
  employee_name : String
  position : String
  message : String
}

///|
pub fn PublishIssue::to_json(self : PublishIssue) -> Json {
  let m : Map[String, Json] = Map([])
  m["kind"] = Json::string(self.kind)
  m["severity"] = Json::string(self.severity)
  m["workDate"] = Json::string(self.work_date)
  m["employeeId"] = Json::string(self.employee_id)
  m["employeeName"] = Json::string(self.employee_name)
  m["position"] = Json::string(self.position)
  m["message"] = Json::string(self.message)
  Json::object(m)
}

///|
pub struct PublishCheckResult {
  can_publish : Bool
  requires_gap_confirm : Bool
  gap_count : Int32
  hard_blocker_count : Int32
  overtime_count : Int32
  rest_warning_count : Int32
  expired_qual_count : Int32
  coverage : Array[CoverageSlotSummary]
  issues : Array[PublishIssue]
}

///|
pub fn PublishCheckResult::to_json(self : PublishCheckResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["canPublish"] = Json::boolean(self.can_publish)
  m["requiresGapConfirm"] = Json::boolean(self.requires_gap_confirm)
  m["gapCount"] = Json::number(self.gap_count.to_double())
  m["hardBlockerCount"] = Json::number(self.hard_blocker_count.to_double())
  m["overtimeCount"] = Json::number(self.overtime_count.to_double())
  m["restWarningCount"] = Json::number(self.rest_warning_count.to_double())
  m["expiredQualCount"] = Json::number(self.expired_qual_count.to_double())
  m["coverage"] = Json::array(self.coverage.map(fn(c) { c.to_json() }))
  m["issues"] = Json::array(self.issues.map(fn(i) { i.to_json() }))
  Json::object(m)
}

///|
pub struct GenerateSuggestion {
  work_date : String
  position : String
  shift_template_id : String
  template_name : String
  start_time : String
  end_time : String
  employee_id : String
  employee_name : String
  employee_code : String
  reason : String
}

///|
pub fn GenerateSuggestion::to_json(self : GenerateSuggestion) -> Json {
  let m : Map[String, Json] = Map([])
  m["workDate"] = Json::string(self.work_date)
  m["position"] = Json::string(self.position)
  m["shiftTemplateId"] = Json::string(self.shift_template_id)
  m["templateName"] = Json::string(self.template_name)
  m["startTime"] = Json::string(self.start_time)
  m["endTime"] = Json::string(self.end_time)
  m["employeeId"] = Json::string(self.employee_id)
  m["employeeName"] = Json::string(self.employee_name)
  m["employeeCode"] = Json::string(self.employee_code)
  m["reason"] = Json::string(self.reason)
  Json::object(m)
}

///|
pub struct CsvPreviewRow {
  line : Int32
  emp_code : String
  name : String
  store_id : String
  primary_position : String
  cert_code : String
  expires_at : String
  unavailable_day : Int32
  valid : Bool
  error_msg : String
}

///|
pub fn CsvPreviewRow::to_json(self : CsvPreviewRow) -> Json {
  let m : Map[String, Json] = Map([])
  m["line"] = Json::number(self.line.to_double())
  m["empCode"] = Json::string(self.emp_code)
  m["name"] = Json::string(self.name)
  m["storeId"] = Json::string(self.store_id)
  m["primaryPosition"] = Json::string(self.primary_position)
  m["certCode"] = Json::string(self.cert_code)
  m["expiresAt"] = Json::string(self.expires_at)
  m["unavailableDay"] = Json::number(self.unavailable_day.to_double())
  m["valid"] = Json::boolean(self.valid)
  m["error"] = Json::string(self.error_msg)
  Json::object(m)
}

///|
// Monotonic ID generator
let id_seq : Ref[Int64] = { val: 0L }

///|
pub fn next_id(prefix : String) -> String {
  id_seq.val = id_seq.val + 1L
  let ms = @plugin_kit.now_ms()
  "\{prefix}_\{ms}_\{id_seq.val}"
}

///|
pub fn json_str(
  m : Map[String, Json],
  key : String,
  fallback : String,
) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => fallback
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_i64(m : Map[String, Json], key : String, fallback : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch {
        _ => fallback
      }
    _ => fallback
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      if low == "true" || low == "1" {
        true
      } else if low == "false" || low == "0" {
        false
      } else {
        fallback
      }
    }
    _ => fallback
  }
}

///|
/// CSV formula-injection guard + optional leading-zero preservation for codes (e.g. "00101").
pub fn csv_safe_cell(val : String, preserve_leading_zero~ : Bool = false) -> String {
  let trimmed = val.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  // Prevent CSV formula injection (=, +, -, @, tab, cr)
  let first = trimmed[0]
  if first == '=' || first == '+' || first == '-' || first == '@' ||
    first == '\t' || first == '\r' {
    return @plugin_kit.csv_escape("'" + trimmed)
  }
  if preserve_leading_zero && trimmed.length() > 1 && trimmed[0] == '0' {
    // Use tab-prefixed text or Excel text literal format that preserves leading zeros cleanly
    // Tab prefix inside quoted CSV cell preserves leading zeros in Excel/Sheets without executing formulas
    return @plugin_kit.csv_escape("\t" + trimmed)
  }
  @plugin_kit.csv_escape(trimmed)
}
