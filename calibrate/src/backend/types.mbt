///|
/// Domain types, role permissions, DTOs, and JSON serialization helpers
/// for Calibration Control (calibrate).

pub const APP_VERSION : String = "0.1.0"
pub const DEFAULT_SCOPE : String = "default"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  quality_user_ids : Array[Int32]
  engineer_user_ids : Array[Int32]
  operator_user_ids : Array[Int32]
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
  is_admin : Bool
  is_quality : Bool
  is_engineer : Bool
  is_operator : Bool
  token : String
}

///|
pub fn AuthUser::can_manage_instruments(self : AuthUser) -> Bool {
  self.is_admin || self.is_engineer || self.is_quality
}

///|
pub fn AuthUser::can_review_quality(self : AuthUser) -> Bool {
  self.is_admin || self.is_quality
}

///|
pub fn AuthUser::can_log_usage(self : AuthUser) -> Bool {
  self.is_admin || self.is_quality || self.is_engineer || self.is_operator
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  obj["isQuality"] = Json::boolean(self.is_quality)
  obj["isEngineer"] = Json::boolean(self.is_engineer)
  obj["isOperator"] = Json::boolean(self.is_operator)
  let roles : Array[Json] = []
  if self.is_admin {
    roles.push(Json::string("admin"))
  }
  if self.is_quality {
    roles.push(Json::string("quality"))
  }
  if self.is_engineer {
    roles.push(Json::string("engineer"))
  }
  if self.is_operator {
    roles.push(Json::string("operator"))
  }
  obj["roles"] = Json::array(roles)
  Json::object(obj)
}

///|
pub(all) struct InstrumentSpec {
  id : String
  instrument_id : String
  parameter_name : String
  range_min : String
  range_max : String
  range_display : String
  unit : String
  resolution : String
  accuracy_class : String
  tolerance_plus : String
  tolerance_minus : String
  rounding_mode : String
  conversion_unit : String
  conversion_factor : String
  created_at : String
}

///|
pub fn InstrumentSpec::to_json(self : InstrumentSpec) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["instrumentId"] = Json::string(self.instrument_id)
  obj["parameterName"] = Json::string(self.parameter_name)
  obj["rangeMin"] = Json::string(self.range_min)
  obj["rangeMax"] = Json::string(self.range_max)
  obj["rangeDisplay"] = Json::string(self.range_display)
  obj["unit"] = Json::string(self.unit)
  obj["resolution"] = Json::string(self.resolution)
  obj["accuracyClass"] = Json::string(self.accuracy_class)
  obj["tolerancePlus"] = Json::string(self.tolerance_plus)
  obj["toleranceMinus"] = Json::string(self.tolerance_minus)
  obj["roundingMode"] = Json::string(self.rounding_mode)
  obj["conversionUnit"] = Json::string(self.conversion_unit)
  obj["conversionFactor"] = Json::string(self.conversion_factor)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct CalibrationPlan {
  id : String
  scope : String
  instrument_id : String
  trigger_type : String
  interval_days : Int32
  usage_threshold : Int32
  remind_30d : Bool
  remind_7d : Bool
  remind_1d : Bool
  status : String
  pause_reason : String
  next_due_date : String
  last_reminded_stage : String
  created_at : String
  updated_at : String
}

///|
pub fn CalibrationPlan::to_json(self : CalibrationPlan) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["instrumentId"] = Json::string(self.instrument_id)
  obj["triggerType"] = Json::string(self.trigger_type)
  obj["intervalDays"] = Json::number(self.interval_days.to_double())
  obj["usageThreshold"] = Json::number(self.usage_threshold.to_double())
  obj["remind30d"] = Json::boolean(self.remind_30d)
  obj["remind7d"] = Json::boolean(self.remind_7d)
  obj["remind1d"] = Json::boolean(self.remind_1d)
  obj["status"] = Json::string(self.status)
  obj["pauseReason"] = Json::string(self.pause_reason)
  obj["nextDueDate"] = Json::string(self.next_due_date)
  obj["lastRemindedStage"] = Json::string(self.last_reminded_stage)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct Instrument {
  id : String
  scope : String
  code : String
  name : String
  instrument_type : String
  model : String
  serial_no : String
  manufacturer : String
  department : String
  location : String
  owner_userid : Int32
  owner_name : String
  criticality : String
  status : String
  status_reason : String
  paused : Bool
  pause_reason : String
  calibration_mode : String
  cycle_days : Int32
  cycle_usage_limit : Int32
  usage_count_since_cal : Int32
  last_calibrated_at : String
  last_passed_at : String
  next_due_date : String
  temp_release_until : String
  temp_release_scope : String
  temp_release_approved_by : String
  temp_release_reason : String
  version : Int32
  source_key : String
  created_at : String
  updated_at : String
  // Joined primary spec summary for table & card display
  range_display : String
  unit : String
  resolution : String
  accuracy_class : String
  tolerance_display : String
  latest_cert_no : String
  days_until_due : Int32
}

///|
pub fn Instrument::to_json(self : Instrument) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["scope"] = Json::string(self.scope)
  obj["code"] = Json::string(self.code)
  obj["name"] = Json::string(self.name)
  obj["instrumentType"] = Json::string(self.instrument_type)
  obj["model"] = Json::string(self.model)
  obj["serialNo"] = Json::string(self.serial_no)
  obj["manufacturer"] = Json::string(self.manufacturer)
  obj["department"] = Json::string(self.department)
  obj["location"] = Json::string(self.location)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["criticality"] = Json::string(self.criticality)
  obj["status"] = Json::string(self.status)
  obj["statusReason"] = Json::string(self.status_reason)
  obj["paused"] = Json::boolean(self.paused)
  obj["pauseReason"] = Json::string(self.pause_reason)
  obj["calibrationMode"] = Json::string(self.calibration_mode)
  obj["cycleDays"] = Json::number(self.cycle_days.to_double())
  obj["cycleUsageLimit"] = Json::number(self.cycle_usage_limit.to_double())
  obj["usageCountSinceCal"] = Json::number(self.usage_count_since_cal.to_double())
  obj["lastCalibratedAt"] = Json::string(self.last_calibrated_at)
  obj["lastPassedAt"] = Json::string(self.last_passed_at)
  obj["nextDueDate"] = Json::string(self.next_due_date)
  obj["tempReleaseUntil"] = Json::string(self.temp_release_until)
  obj["tempReleaseScope"] = Json::string(self.temp_release_scope)
  obj["tempReleaseApprovedBy"] = Json::string(self.temp_release_approved_by)
  obj["tempReleaseReason"] = Json::string(self.temp_release_reason)
  obj["version"] = Json::number(self.version.to_double())
  obj["sourceKey"] = Json::string(self.source_key)
  obj["rangeDisplay"] = Json::string(self.range_display)
  obj["unit"] = Json::string(self.unit)
  obj["resolution"] = Json::string(self.resolution)
  obj["accuracyClass"] = Json::string(self.accuracy_class)
  obj["toleranceDisplay"] = Json::string(self.tolerance_display)
  obj["latestCertNo"] = Json::string(self.latest_cert_no)
  obj["daysUntilDue"] = Json::number(self.days_until_due.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct CalibrationPoint {
  id : String
  job_id : String
  point_order : Int32
  label : String
  unit : String
  standard_value : String
  measured_value : String
  error_value : String
  tolerance_limit : String
  conversion_unit : String
  conversion_factor : String
  converted_error : String
  rounding_mode : String
  in_tolerance : Bool
  uncertainty : String
  created_at : String
}

///|
pub fn CalibrationPoint::to_json(self : CalibrationPoint) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["jobId"] = Json::string(self.job_id)
  obj["pointOrder"] = Json::number(self.point_order.to_double())
  obj["label"] = Json::string(self.label)
  obj["unit"] = Json::string(self.unit)
  obj["standardValue"] = Json::string(self.standard_value)
  obj["measuredValue"] = Json::string(self.measured_value)
  obj["errorValue"] = Json::string(self.error_value)
  obj["toleranceLimit"] = Json::string(self.tolerance_limit)
  obj["conversionUnit"] = Json::string(self.conversion_unit)
  obj["conversionFactor"] = Json::string(self.conversion_factor)
  obj["convertedError"] = Json::string(self.converted_error)
  obj["roundingMode"] = Json::string(self.rounding_mode)
  obj["inTolerance"] = Json::boolean(self.in_tolerance)
  obj["uncertainty"] = Json::string(self.uncertainty)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct CalibrationJob {
  id : String
  scope : String
  job_no : String
  instrument_id : String
  instrument_code : String
  instrument_name : String
  plan_id : String
  mode : String
  status : String
  lab_name : String
  lab_contact : String
  sent_at : String
  expected_return_date : String
  received_at : String
  cost_cents : Int64
  cost_note : String
  conclusion : String
  uncertainty_display : String
  calibration_date : String
  valid_until : String
  certificate_no : String
  certificate_id : String
  has_certificate_file : Bool
  reviewed_by : Int32
  reviewed_by_name : String
  reviewed_at : String
  review_comment : String
  version : Int32
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
  points : Array[CalibrationPoint]
}

///|
pub fn CalibrationJob::to_json(self : CalibrationJob) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["jobNo"] = Json::string(self.job_no)
  obj["instrumentId"] = Json::string(self.instrument_id)
  obj["instrumentCode"] = Json::string(self.instrument_code)
  obj["instrumentName"] = Json::string(self.instrument_name)
  obj["planId"] = Json::string(self.plan_id)
  obj["mode"] = Json::string(self.mode)
  obj["status"] = Json::string(self.status)
  obj["labName"] = Json::string(self.lab_name)
  obj["labContact"] = Json::string(self.lab_contact)
  obj["sentAt"] = Json::string(self.sent_at)
  obj["expectedReturnDate"] = Json::string(self.expected_return_date)
  obj["receivedAt"] = Json::string(self.received_at)
  obj["costCents"] = Json::number(self.cost_cents.to_double())
  obj["costNote"] = Json::string(self.cost_note)
  obj["conclusion"] = Json::string(self.conclusion)
  obj["uncertaintyDisplay"] = Json::string(self.uncertainty_display)
  obj["calibrationDate"] = Json::string(self.calibration_date)
  obj["validUntil"] = Json::string(self.valid_until)
  obj["certificateNo"] = Json::string(self.certificate_no)
  obj["certificateId"] = Json::string(self.certificate_id)
  obj["hasCertificateFile"] = Json::boolean(self.has_certificate_file)
  obj["reviewedBy"] = Json::number(self.reviewed_by.to_double())
  obj["reviewedByName"] = Json::string(self.reviewed_by_name)
  obj["reviewedAt"] = Json::string(self.reviewed_at)
  obj["reviewComment"] = Json::string(self.review_comment)
  obj["version"] = Json::number(self.version.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["points"] = Json::array(self.points.map(p => p.to_json()))
  Json::object(obj)
}

///|
pub(all) struct Certificate {
  id : String
  scope : String
  cert_no : String
  instrument_id : String
  job_id : String
  instrument_version : Int32
  lab_name : String
  calibration_date : String
  valid_until : String
  conclusion : String
  uncertainty_display : String
  file_name : String
  file_path : String
  file_mime : String
  file_size : Int32
  file_sha256 : String
  uploaded_by : String
  created_at : String
}

///|
pub fn Certificate::to_json(self : Certificate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["certNo"] = Json::string(self.cert_no)
  obj["instrumentId"] = Json::string(self.instrument_id)
  obj["jobId"] = Json::string(self.job_id)
  obj["instrumentVersion"] = Json::number(self.instrument_version.to_double())
  obj["labName"] = Json::string(self.lab_name)
  obj["calibrationDate"] = Json::string(self.calibration_date)
  obj["validUntil"] = Json::string(self.valid_until)
  obj["conclusion"] = Json::string(self.conclusion)
  obj["uncertaintyDisplay"] = Json::string(self.uncertainty_display)
  obj["fileName"] = Json::string(self.file_name)
  obj["fileMime"] = Json::string(self.file_mime)
  obj["fileSize"] = Json::number(self.file_size.to_double())
  obj["hasFile"] = Json::boolean(self.file_path != "")
  obj["uploadedBy"] = Json::string(self.uploaded_by)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct UsageLog {
  id : String
  scope : String
  instrument_id : String
  operator_userid : Int32
  operator_name : String
  work_order_no : String
  product_code : String
  lot_no : String
  location : String
  checked_at : String
  check_result : String
  block_reason : String
  instrument_status_snapshot : String
  temp_release_used : Bool
  notes : String
  created_at : String
}

///|
pub fn UsageLog::to_json(self : UsageLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["instrumentId"] = Json::string(self.instrument_id)
  obj["operatorUserid"] = Json::number(self.operator_userid.to_double())
  obj["operatorName"] = Json::string(self.operator_name)
  obj["workOrderNo"] = Json::string(self.work_order_no)
  obj["productCode"] = Json::string(self.product_code)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["location"] = Json::string(self.location)
  obj["checkedAt"] = Json::string(self.checked_at)
  obj["checkResult"] = Json::string(self.check_result)
  obj["blockReason"] = Json::string(self.block_reason)
  obj["instrumentStatusSnapshot"] = Json::string(self.instrument_status_snapshot)
  obj["tempReleaseUsed"] = Json::boolean(self.temp_release_used)
  obj["notes"] = Json::string(self.notes)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct ImpactAssessment {
  id : String
  scope : String
  assessment_no : String
  instrument_id : String
  instrument_code : String
  instrument_name : String
  job_id : String
  window_start : String
  window_end : String
  affected_usage_count : Int32
  affected_usage_ids_json : String
  affected_work_orders_json : String
  severity : String
  status : String
  recheck_task_summary : String
  initial_finding : String
  conclusions_json : String
  approved_by : Int32
  approved_by_name : String
  approved_at : String
  created_by : String
  created_at : String
  updated_at : String
}

///|
fn parse_json_array_or_empty(raw : String) -> Json {
  let parsed = @json.parse(raw) catch { _ => return Json::array([]) }
  match parsed {
    Array(_) => parsed
    _ => Json::array([])
  }
}

///|
pub fn ImpactAssessment::to_json(self : ImpactAssessment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["assessmentNo"] = Json::string(self.assessment_no)
  obj["instrumentId"] = Json::string(self.instrument_id)
  obj["instrumentCode"] = Json::string(self.instrument_code)
  obj["instrumentName"] = Json::string(self.instrument_name)
  obj["jobId"] = Json::string(self.job_id)
  obj["windowStart"] = Json::string(self.window_start)
  obj["windowEnd"] = Json::string(self.window_end)
  obj["affectedUsageCount"] = Json::number(self.affected_usage_count.to_double())
  obj["affectedUsageIds"] = parse_json_array_or_empty(self.affected_usage_ids_json)
  obj["affectedWorkOrders"] = parse_json_array_or_empty(self.affected_work_orders_json)
  obj["severity"] = Json::string(self.severity)
  obj["status"] = Json::string(self.status)
  obj["recheckTaskSummary"] = Json::string(self.recheck_task_summary)
  obj["initialFinding"] = Json::string(self.initial_finding)
  obj["conclusions"] = parse_json_array_or_empty(self.conclusions_json)
  obj["approvedBy"] = Json::number(self.approved_by.to_double())
  obj["approvedByName"] = Json::string(self.approved_by_name)
  obj["approvedAt"] = Json::string(self.approved_at)
  obj["createdBy"] = Json::string(self.created_by)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct StatusChange {
  id : String
  instrument_id : String
  from_status : String
  to_status : String
  action_type : String
  reason : String
  operator_userid : Int32
  operator_name : String
  related_job_id : String
  related_assessment_id : String
  created_at : String
}

///|
pub fn StatusChange::to_json(self : StatusChange) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["instrumentId"] = Json::string(self.instrument_id)
  obj["fromStatus"] = Json::string(self.from_status)
  obj["toStatus"] = Json::string(self.to_status)
  obj["actionType"] = Json::string(self.action_type)
  obj["reason"] = Json::string(self.reason)
  obj["operatorUserid"] = Json::number(self.operator_userid.to_double())
  obj["operatorName"] = Json::string(self.operator_name)
  obj["relatedJobId"] = Json::string(self.related_job_id)
  obj["relatedAssessmentId"] = Json::string(self.related_assessment_id)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Reminder {
  id : String
  instrument_id : String
  instrument_code : String
  instrument_name : String
  owner_name : String
  department : String
  plan_id : String
  stage : String
  due_date : String
  days_remaining : Int32
  message : String
  acknowledged : Bool
  created_at : String
}

///|
pub fn Reminder::to_json(self : Reminder) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["instrumentId"] = Json::string(self.instrument_id)
  obj["instrumentCode"] = Json::string(self.instrument_code)
  obj["instrumentName"] = Json::string(self.instrument_name)
  obj["ownerName"] = Json::string(self.owner_name)
  obj["department"] = Json::string(self.department)
  obj["planId"] = Json::string(self.plan_id)
  obj["stage"] = Json::string(self.stage)
  obj["dueDate"] = Json::string(self.due_date)
  obj["daysRemaining"] = Json::number(self.days_remaining.to_double())
  obj["message"] = Json::string(self.message)
  obj["acknowledged"] = Json::boolean(self.acknowledged)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct OutboxEvent {
  id : String
  event_type : String
  aggregate_type : String
  aggregate_id : String
  payload_json : String
  status : String
  retry_count : Int32
  last_error : String
  created_at : String
  updated_at : String
}

///|
pub fn OutboxEvent::to_json(self : OutboxEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["eventType"] = Json::string(self.event_type)
  obj["aggregateType"] = Json::string(self.aggregate_type)
  obj["aggregateId"] = Json::string(self.aggregate_id)
  obj["payloadJson"] = Json::string(self.payload_json)
  obj["status"] = Json::string(self.status)
  obj["retryCount"] = Json::number(self.retry_count.to_double())
  obj["lastError"] = Json::string(self.last_error)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct AuditLog {
  id : String
  actor_userid : Int32
  actor_name : String
  action : String
  target_type : String
  target_id : String
  detail_json : String
  created_at : String
}

///|
pub fn AuditLog::to_json(self : AuditLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["actorUserid"] = Json::number(self.actor_userid.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["action"] = Json::string(self.action)
  obj["targetType"] = Json::string(self.target_type)
  obj["targetId"] = Json::string(self.target_id)
  obj["detailJson"] = Json::string(self.detail_json)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct LabelTemplate {
  id : String
  name : String
  width_mm : Int32
  height_mm : Int32
  show_code : Bool
  show_name : Bool
  show_status : Bool
  show_due_date : Bool
  show_restriction : Bool
  show_location : Bool
  qr_base_path : String
  is_default : Bool
}

///|
pub fn LabelTemplate::to_json(self : LabelTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["widthMm"] = Json::number(self.width_mm.to_double())
  obj["heightMm"] = Json::number(self.height_mm.to_double())
  obj["showCode"] = Json::boolean(self.show_code)
  obj["showName"] = Json::boolean(self.show_name)
  obj["showStatus"] = Json::boolean(self.show_status)
  obj["showDueDate"] = Json::boolean(self.show_due_date)
  obj["showRestriction"] = Json::boolean(self.show_restriction)
  obj["showLocation"] = Json::boolean(self.show_location)
  obj["qrBasePath"] = Json::string(self.qr_base_path)
  obj["isDefault"] = Json::boolean(self.is_default)
  Json::object(obj)
}

///|
pub(all) struct CreateInstrumentInput {
  code : String
  name : String
  instrument_type : String
  model : String
  serial_no : String
  manufacturer : String
  department : String
  location : String
  owner_userid : Int32
  owner_name : String
  criticality : String
  calibration_mode : String
  cycle_days : Int32
  cycle_usage_limit : Int32
  next_due_date : String
  range_display : String
  unit : String
  resolution : String
  accuracy_class : String
  tolerance_plus : String
  tolerance_minus : String
  rounding_mode : String
  conversion_unit : String
  conversion_factor : String
  source_key : String
}

///|
pub(all) struct PointInput {
  label : String
  unit : String
  standard_value : String
  measured_value : String
  tolerance_limit : String
  conversion_unit : String
  conversion_factor : String
  rounding_mode : String
  uncertainty : String
}

///|
/// JSON extraction helpers
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_string()
    _ => def
  }
}

///|
/// Preserve exact raw string (without trimming leading zeros or altering whitespace unnecessarily)
pub fn json_raw_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => def
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, def : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_i64(m : Map[String, Json], key : String, def : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) => @string.parse_int64(s.trim()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
    _ => def
  }
}
