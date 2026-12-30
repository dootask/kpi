///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "工地日志助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  supervisor_user_ids : Array[Int32]
  weather_stop_user_ids : Array[Int32]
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
  is_supervisor : Bool
  can_weather_stop : Bool
  token : String
}

///|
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
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  Json::object(obj)
}

///|
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct Area {
  id : String
  project_id : String
  code : String
  name : String
  area_type : String
  sort_order : Int32
  created_at : String
}

///|
pub fn Area::to_json(self : Area) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["projectId"] = Json::string(self.project_id)
  obj["code"] = Json::string(self.code)
  obj["name"] = Json::string(self.name)
  obj["areaType"] = Json::string(self.area_type)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Project {
  id : String
  code : String
  name : String
  section_name : String
  timezone : String
  weather_source : String
  manager_id : Int32
  manager_name : String
  supervisor_id : Int32
  supervisor_name : String
  status : String
  member_ids : Array[Int32]
  areas : Array[Area]
  log_count : Int32
  open_obstacle_count : Int32
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn Project::to_json(self : Project) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["name"] = Json::string(self.name)
  obj["sectionName"] = Json::string(self.section_name)
  obj["timezone"] = Json::string(self.timezone)
  obj["weatherSource"] = Json::string(self.weather_source)
  obj["managerId"] = Json::number(self.manager_id.to_double())
  obj["managerName"] = Json::string(self.manager_name)
  obj["supervisorId"] = Json::number(self.supervisor_id.to_double())
  obj["supervisorName"] = Json::string(self.supervisor_name)
  obj["status"] = Json::string(self.status)
  obj["memberIds"] = Json::array(
    self.member_ids.map(fn(id) { Json::number(id.to_double()) }),
  )
  obj["areas"] = Json::array(self.areas.map(fn(a) { a.to_json() }))
  obj["logCount"] = Json::number(self.log_count.to_double())
  obj["openObstacleCount"] = Json::number(self.open_obstacle_count.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct DailyLog {
  id : String
  log_no : String
  project_id : String
  project_name : String
  project_timezone : String
  section_name : String
  log_date : String
  status : String
  version : Int32
  weather_condition : String
  temp_min_c : Double
  temp_max_c : Double
  wind_level : String
  work_start_time : String
  work_end_time : String
  stoppage_minutes : Int32
  stoppage_reason : String
  weather_stop_authorized_by : Int32
  weather_stop_authorized_name : String
  weather_stop_authorized_at : String
  summary : String
  safety_notes : String
  author_id : Int32
  author_name : String
  collaborators : Array[String]
  submitted_by : Int32
  submitted_name : String
  submitted_at : String
  reviewed_by : Int32
  reviewed_name : String
  reviewed_at : String
  locked_by : Int32
  locked_name : String
  locked_at : String
  pdf_snapshot_hash : String
  source_key : String
  created_at : String
  updated_at : String
  // Aggregated summary fields for list rendering
  total_headcount : Int32
  total_crew_hours : Double
  total_equipment_hours : Double
  progress_count : Int32
  progress_summary : String
  obstacle_count : Int32
  open_obstacle_count : Int32
  photo_count : Int32
  amendment_count : Int32
}

///|
pub fn DailyLog::to_json(self : DailyLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["logNo"] = Json::string(self.log_no)
  obj["projectId"] = Json::string(self.project_id)
  obj["projectName"] = Json::string(self.project_name)
  obj["projectTimezone"] = Json::string(self.project_timezone)
  obj["sectionName"] = Json::string(self.section_name)
  obj["logDate"] = Json::string(self.log_date)
  obj["status"] = Json::string(self.status)
  obj["version"] = Json::number(self.version.to_double())
  obj["weatherCondition"] = Json::string(self.weather_condition)
  obj["tempMinC"] = Json::number(self.temp_min_c)
  obj["tempMaxC"] = Json::number(self.temp_max_c)
  obj["windLevel"] = Json::string(self.wind_level)
  obj["workStartTime"] = Json::string(self.work_start_time)
  obj["workEndTime"] = Json::string(self.work_end_time)
  obj["stoppageMinutes"] = Json::number(self.stoppage_minutes.to_double())
  obj["stoppageReason"] = Json::string(self.stoppage_reason)
  obj["weatherStopAuthorizedBy"] = Json::number(
    self.weather_stop_authorized_by.to_double(),
  )
  obj["weatherStopAuthorizedName"] = Json::string(
    self.weather_stop_authorized_name,
  )
  obj["weatherStopAuthorizedAt"] = Json::string(self.weather_stop_authorized_at)
  obj["summary"] = Json::string(self.summary)
  obj["safetyNotes"] = Json::string(self.safety_notes)
  obj["authorId"] = Json::number(self.author_id.to_double())
  obj["authorName"] = Json::string(self.author_name)
  obj["collaborators"] = Json::array(
    self.collaborators.map(fn(c) { Json::string(c) }),
  )
  obj["submittedBy"] = Json::number(self.submitted_by.to_double())
  obj["submittedName"] = Json::string(self.submitted_name)
  obj["submittedAt"] = Json::string(self.submitted_at)
  obj["reviewedBy"] = Json::number(self.reviewed_by.to_double())
  obj["reviewedName"] = Json::string(self.reviewed_name)
  obj["reviewedAt"] = Json::string(self.reviewed_at)
  obj["lockedBy"] = Json::number(self.locked_by.to_double())
  obj["lockedName"] = Json::string(self.locked_name)
  obj["lockedAt"] = Json::string(self.locked_at)
  obj["pdfSnapshotHash"] = Json::string(self.pdf_snapshot_hash)
  obj["sourceKey"] = Json::string(self.source_key)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["totalHeadcount"] = Json::number(self.total_headcount.to_double())
  obj["totalCrewHours"] = Json::number(self.total_crew_hours)
  obj["totalEquipmentHours"] = Json::number(self.total_equipment_hours)
  obj["progressCount"] = Json::number(self.progress_count.to_double())
  obj["progressSummary"] = Json::string(self.progress_summary)
  obj["obstacleCount"] = Json::number(self.obstacle_count.to_double())
  obj["openObstacleCount"] = Json::number(self.open_obstacle_count.to_double())
  obj["photoCount"] = Json::number(self.photo_count.to_double())
  obj["amendmentCount"] = Json::number(self.amendment_count.to_double())
  Json::object(obj)
}

///|
pub(all) struct CrewEntry {
  id : String
  log_id : String
  area_id : String
  area_name : String
  team_name : String
  trade : String
  headcount : Int32
  work_hours : Double
  overtime_hours : Double
  leader_name : String
  notes : String
  created_by : Int32
  created_at : String
}

///|
pub fn CrewEntry::to_json(self : CrewEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["logId"] = Json::string(self.log_id)
  obj["areaId"] = Json::string(self.area_id)
  obj["areaName"] = Json::string(self.area_name)
  obj["teamName"] = Json::string(self.team_name)
  obj["trade"] = Json::string(self.trade)
  obj["headcount"] = Json::number(self.headcount.to_double())
  obj["workHours"] = Json::number(self.work_hours)
  obj["overtimeHours"] = Json::number(self.overtime_hours)
  obj["leaderName"] = Json::string(self.leader_name)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct EquipmentEntry {
  id : String
  log_id : String
  area_id : String
  area_name : String
  equipment_name : String
  model_spec : String
  quantity : Int32
  run_hours : Double
  idle_hours : Double
  operator_name : String
  fuel_or_power : String
  notes : String
  created_by : Int32
  created_at : String
}

///|
pub fn EquipmentEntry::to_json(self : EquipmentEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["logId"] = Json::string(self.log_id)
  obj["areaId"] = Json::string(self.area_id)
  obj["areaName"] = Json::string(self.area_name)
  obj["equipmentName"] = Json::string(self.equipment_name)
  obj["modelSpec"] = Json::string(self.model_spec)
  obj["quantity"] = Json::number(self.quantity.to_double())
  obj["runHours"] = Json::number(self.run_hours)
  obj["idleHours"] = Json::number(self.idle_hours)
  obj["operatorName"] = Json::string(self.operator_name)
  obj["fuelOrPower"] = Json::string(self.fuel_or_power)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct MaterialDelivery {
  id : String
  log_id : String
  area_id : String
  area_name : String
  material_name : String
  spec : String
  quantity : Double
  unit : String
  base_unit : String
  conversion_factor : Double
  base_quantity : Double
  supplier_name : String
  batch_no : String
  inspected_status : String
  notes : String
  created_by : Int32
  created_at : String
}

///|
pub fn MaterialDelivery::to_json(self : MaterialDelivery) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["logId"] = Json::string(self.log_id)
  obj["areaId"] = Json::string(self.area_id)
  obj["areaName"] = Json::string(self.area_name)
  obj["materialName"] = Json::string(self.material_name)
  obj["spec"] = Json::string(self.spec)
  obj["quantity"] = Json::number(self.quantity)
  obj["unit"] = Json::string(self.unit)
  obj["baseUnit"] = Json::string(self.base_unit)
  obj["conversionFactor"] = Json::number(self.conversion_factor)
  obj["baseQuantity"] = Json::number(self.base_quantity)
  obj["supplierName"] = Json::string(self.supplier_name)
  obj["batchNo"] = Json::string(self.batch_no)
  obj["inspectedStatus"] = Json::string(self.inspected_status)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct ProgressEntry {
  id : String
  log_id : String
  area_id : String
  area_name : String
  work_item : String
  quantity : Double
  unit : String
  planned_quantity : Double
  source_ref : String
  location_detail : String
  completion_pct : Double
  notes : String
  created_by : Int32
  created_at : String
}

///|
pub fn ProgressEntry::to_json(self : ProgressEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["logId"] = Json::string(self.log_id)
  obj["areaId"] = Json::string(self.area_id)
  obj["areaName"] = Json::string(self.area_name)
  obj["workItem"] = Json::string(self.work_item)
  obj["quantity"] = Json::number(self.quantity)
  obj["unit"] = Json::string(self.unit)
  obj["plannedQuantity"] = Json::number(self.planned_quantity)
  obj["sourceRef"] = Json::string(self.source_ref)
  obj["locationDetail"] = Json::string(self.location_detail)
  obj["completionPct"] = Json::number(self.completion_pct)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Observation {
  id : String
  log_id : String
  area_id : String
  area_name : String
  obs_type : String
  title : String
  content : String
  inspector_id : Int32
  inspector_name : String
  conclusion : String
  directive_ref : String
  created_by : Int32
  created_at : String
}

///|
pub fn Observation::to_json(self : Observation) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["logId"] = Json::string(self.log_id)
  obj["areaId"] = Json::string(self.area_id)
  obj["areaName"] = Json::string(self.area_name)
  obj["obsType"] = Json::string(self.obs_type)
  obj["title"] = Json::string(self.title)
  obj["content"] = Json::string(self.content)
  obj["inspectorId"] = Json::number(self.inspector_id.to_double())
  obj["inspectorName"] = Json::string(self.inspector_name)
  obj["conclusion"] = Json::string(self.conclusion)
  obj["directiveRef"] = Json::string(self.directive_ref)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Obstacle {
  id : String
  obstacle_no : String
  log_id : String
  log_date : String
  project_id : String
  project_name : String
  area_id : String
  area_name : String
  category : String
  severity : String
  title : String
  description : String
  owner_id : Int32
  owner_name : String
  due_date : String
  escalation_rule : String
  status : String
  impact_hours : Double
  resolution_notes : String
  resolved_at : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn Obstacle::to_json(self : Obstacle) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["obstacleNo"] = Json::string(self.obstacle_no)
  obj["logId"] = Json::string(self.log_id)
  obj["logDate"] = Json::string(self.log_date)
  obj["projectId"] = Json::string(self.project_id)
  obj["projectName"] = Json::string(self.project_name)
  obj["areaId"] = Json::string(self.area_id)
  obj["areaName"] = Json::string(self.area_name)
  obj["category"] = Json::string(self.category)
  obj["severity"] = Json::string(self.severity)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["dueDate"] = Json::string(self.due_date)
  obj["escalationRule"] = Json::string(self.escalation_rule)
  obj["status"] = Json::string(self.status)
  obj["impactHours"] = Json::number(self.impact_hours)
  obj["resolutionNotes"] = Json::string(self.resolution_notes)
  obj["resolvedAt"] = Json::string(self.resolved_at)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct LogPhoto {
  id : String
  log_id : String
  area_id : String
  area_name : String
  filename : String
  stored_path : String
  mime_type : String
  file_size : Int32
  sha256_digest : String
  device_id : String
  device_seq : String
  captured_at : String
  geo_lat : Double
  geo_lng : Double
  geo_accuracy_m : Double
  caption : String
  category : String
  sort_order : Int32
  uploaded_by : Int32
  uploaded_name : String
  created_at : String
}

///|
pub fn LogPhoto::to_json(self : LogPhoto) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["logId"] = Json::string(self.log_id)
  obj["areaId"] = Json::string(self.area_id)
  obj["areaName"] = Json::string(self.area_name)
  obj["filename"] = Json::string(self.filename)
  obj["mimeType"] = Json::string(self.mime_type)
  obj["fileSize"] = Json::number(self.file_size.to_double())
  obj["sha256Digest"] = Json::string(self.sha256_digest)
  obj["deviceId"] = Json::string(self.device_id)
  obj["deviceSeq"] = Json::string(self.device_seq)
  obj["capturedAt"] = Json::string(self.captured_at)
  obj["geoLat"] = Json::number(self.geo_lat)
  obj["geoLng"] = Json::number(self.geo_lng)
  obj["geoAccuracyM"] = Json::number(self.geo_accuracy_m)
  obj["caption"] = Json::string(self.caption)
  obj["category"] = Json::string(self.category)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["uploadedName"] = Json::string(self.uploaded_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["fileUrl"] = Json::string("/apps/site-log/api/photos/\{self.id}/file")
  Json::object(obj)
}

///|
pub(all) struct LogReview {
  id : String
  log_id : String
  action : String
  from_status : String
  to_status : String
  log_version : Int32
  actor_id : Int32
  actor_name : String
  actor_role : String
  comment : String
  amend_date : String
  original_log_date : String
  field_name : String
  old_value : String
  new_value : String
  reason : String
  approver_id : Int32
  approver_name : String
  created_at : String
}

///|
pub fn LogReview::to_json(self : LogReview) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["logId"] = Json::string(self.log_id)
  obj["action"] = Json::string(self.action)
  obj["fromStatus"] = Json::string(self.from_status)
  obj["toStatus"] = Json::string(self.to_status)
  obj["logVersion"] = Json::number(self.log_version.to_double())
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["actorRole"] = Json::string(self.actor_role)
  obj["comment"] = Json::string(self.comment)
  obj["amendDate"] = Json::string(self.amend_date)
  obj["originalLogDate"] = Json::string(self.original_log_date)
  obj["fieldName"] = Json::string(self.field_name)
  obj["oldValue"] = Json::string(self.old_value)
  obj["newValue"] = Json::string(self.new_value)
  obj["reason"] = Json::string(self.reason)
  obj["approverId"] = Json::number(self.approver_id.to_double())
  obj["approverName"] = Json::string(self.approver_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct AuditEvent {
  id : String
  entity_type : String
  entity_id : String
  action : String
  actor_id : Int32
  actor_name : String
  detail_json : String
  created_at : String
}

///|
pub fn AuditEvent::to_json(self : AuditEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["entityType"] = Json::string(self.entity_type)
  obj["entityId"] = Json::string(self.entity_id)
  obj["action"] = Json::string(self.action)
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["detail"] = Json::string(self.detail_json)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct DailyLogDetail {
  log : DailyLog
  crew : Array[CrewEntry]
  equipment : Array[EquipmentEntry]
  materials : Array[MaterialDelivery]
  progress : Array[ProgressEntry]
  observations : Array[Observation]
  obstacles : Array[Obstacle]
  photos : Array[LogPhoto]
  reviews : Array[LogReview]
  audits : Array[AuditEvent]
}

///|
pub fn DailyLogDetail::to_json(self : DailyLogDetail) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["log"] = self.log.to_json()
  obj["crew"] = Json::array(self.crew.map(fn(x) { x.to_json() }))
  obj["equipment"] = Json::array(self.equipment.map(fn(x) { x.to_json() }))
  obj["materials"] = Json::array(self.materials.map(fn(x) { x.to_json() }))
  obj["progress"] = Json::array(self.progress.map(fn(x) { x.to_json() }))
  obj["observations"] = Json::array(self.observations.map(fn(x) { x.to_json() }))
  obj["obstacles"] = Json::array(self.obstacles.map(fn(x) { x.to_json() }))
  obj["photos"] = Json::array(self.photos.map(fn(x) { x.to_json() }))
  obj["reviews"] = Json::array(self.reviews.map(fn(x) { x.to_json() }))
  obj["audits"] = Json::array(self.audits.map(fn(x) { x.to_json() }))
  Json::object(obj)
}

///|
pub(all) struct DashboardKpi {
  project_count : Int32
  total_logs : Int32
  draft_logs : Int32
  submitted_logs : Int32
  reviewed_logs : Int32
  locked_logs : Int32
  returned_logs : Int32
  open_obstacles : Int32
  high_severity_obstacles : Int32
  total_headcount : Int32
  total_equipment_hours : Double
  total_stoppage_minutes : Int32
  total_photos : Int32
  photo_gap_days : Int32
}

///|
pub fn DashboardKpi::to_json(self : DashboardKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["projectCount"] = Json::number(self.project_count.to_double())
  obj["totalLogs"] = Json::number(self.total_logs.to_double())
  obj["draftLogs"] = Json::number(self.draft_logs.to_double())
  obj["submittedLogs"] = Json::number(self.submitted_logs.to_double())
  obj["reviewedLogs"] = Json::number(self.reviewed_logs.to_double())
  obj["lockedLogs"] = Json::number(self.locked_logs.to_double())
  obj["returnedLogs"] = Json::number(self.returned_logs.to_double())
  obj["openObstacles"] = Json::number(self.open_obstacles.to_double())
  obj["highSeverityObstacles"] = Json::number(
    self.high_severity_obstacles.to_double(),
  )
  obj["totalHeadcount"] = Json::number(self.total_headcount.to_double())
  obj["totalEquipmentHours"] = Json::number(self.total_equipment_hours)
  obj["totalStoppageMinutes"] = Json::number(
    self.total_stoppage_minutes.to_double(),
  )
  obj["totalPhotos"] = Json::number(self.total_photos.to_double())
  obj["photoGapDays"] = Json::number(self.photo_gap_days.to_double())
  Json::object(obj)
}

///|
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => def
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, def : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_double(
  m : Map[String, Json],
  key : String,
  def : Double,
) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) =>
      @string.parse_double(s.trim().to_owned()) catch {
        _ => def
      }
    _ => def
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      low == "true" || low == "1" || low == "yes"
    }
    _ => def
  }
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for it in items {
        if it is String(s) {
          let trimmed = s.trim().to_owned()
          if trimmed != "" {
            out.push(trimmed)
          }
        }
      }
    _ => ()
  }
  out
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(items)) =>
      for it in items {
        match it {
          Number(n, ..) => out.push(n.to_int())
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
            if v > 0 {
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
