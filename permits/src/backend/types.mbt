///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "作业许可助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  safety_officer_ids : Array[Int32]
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
  is_safety_officer : Bool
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
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct PermitType {
  id : String
  code : String
  name : String
  name_en : String
  risk_level : String
  max_duration_hours : Int32
  max_extension_hours : Int32
  require_gas_test : Bool
  require_isolation : Bool
  suspend_reconfirm_minutes : Int32
  exclusive_group : String
  required_roles : Array[String]
  default_hazards : Array[String]
  default_controls : Array[String]
  sort_order : Int32
  created_at : String
}

///|
pub fn PermitType::to_json(self : PermitType) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["name"] = Json::string(self.name)
  obj["nameEn"] = Json::string(self.name_en)
  obj["riskLevel"] = Json::string(self.risk_level)
  obj["maxDurationHours"] = Json::number(self.max_duration_hours.to_double())
  obj["maxExtensionHours"] = Json::number(self.max_extension_hours.to_double())
  obj["requireGasTest"] = Json::boolean(self.require_gas_test)
  obj["requireIsolation"] = Json::boolean(self.require_isolation)
  obj["suspendReconfirmMinutes"] = Json::number(
    self.suspend_reconfirm_minutes.to_double(),
  )
  obj["exclusiveGroup"] = Json::string(self.exclusive_group)
  obj["requiredRoles"] = Json::array(
    self.required_roles.map(fn(r) { Json::string(r) }),
  )
  obj["defaultHazards"] = Json::array(
    self.default_hazards.map(fn(h) { Json::string(h) }),
  )
  obj["defaultControls"] = Json::array(
    self.default_controls.map(fn(c) { Json::string(c) }),
  )
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct ProjectArea {
  project_id : String
  project_name : String
  area_id : String
  area_name : String
  timezone : String
}

///|
pub fn ProjectArea::to_json(self : ProjectArea) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["projectId"] = Json::string(self.project_id)
  obj["projectName"] = Json::string(self.project_name)
  obj["areaId"] = Json::string(self.area_id)
  obj["areaName"] = Json::string(self.area_name)
  obj["timezone"] = Json::string(self.timezone)
  Json::object(obj)
}

///|
pub(all) struct Permit {
  id : String
  permit_no : String
  permit_group_id : String
  version : Int32
  is_latest : Bool
  parent_permit_id : String
  supersede_reason : String
  project_id : String
  project_name : String
  area_id : String
  area_name : String
  equipment_name : String
  work_team : String
  permit_type_code : String
  permit_type_name : String
  permit_type_name_en : String
  risk_level : String
  title : String
  description : String
  applicant_id : Int32
  applicant_name : String
  guardian_id : Int32
  guardian_name : String
  site_lead_id : Int32
  site_lead_name : String
  safety_officer_id : Int32
  safety_officer_name : String
  emergency_contact : String
  emergency_phone : String
  qualification_no : String
  qualification_valid_until : String
  planned_start_at : String
  planned_end_at : String
  actual_start_at : String
  actual_end_at : String
  max_valid_until : String
  status : String
  conflict_waived : Bool
  conflict_waiver_reason : String
  conflict_waived_by : Int32
  conflict_waived_by_name : String
  suspended_at : String
  suspend_reason : String
  reconfirm_required : Bool
  reconfirmed_at : String
  reconfirmed_by : Int32
  reconfirmed_by_name : String
  ppe_checked : Bool
  weather_ok : Bool
  pre_start_checked_at : String
  close_people_cleared : Bool
  close_tools_cleared : Bool
  close_residual_risk_note : String
  closed_by : Int32
  closed_by_name : String
  closed_at : String
  revoked_by : Int32
  revoked_by_name : String
  revoked_at : String
  revoke_reason : String
  verify_code : String
  timezone : String
  source_key : String
  revision_lock : Int32
  isolation_total : Int32
  isolation_verified : Int32
  isolation_removed : Int32
  gas_test_count : Int32
  gas_test_passed : Bool
  signed_role_count : Int32
  required_role_count : Int32
  control_completed_count : Int32
  control_required_count : Int32
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn Permit::to_json(self : Permit, mask_sensitive~ : Bool = false) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitNo"] = Json::string(self.permit_no)
  obj["permitGroupId"] = Json::string(self.permit_group_id)
  obj["version"] = Json::number(self.version.to_double())
  obj["isLatest"] = Json::boolean(self.is_latest)
  obj["parentPermitId"] = Json::string(self.parent_permit_id)
  obj["supersedeReason"] = Json::string(self.supersede_reason)
  obj["projectId"] = Json::string(self.project_id)
  obj["projectName"] = Json::string(self.project_name)
  obj["areaId"] = Json::string(self.area_id)
  obj["areaName"] = Json::string(self.area_name)
  obj["equipmentName"] = Json::string(self.equipment_name)
  obj["workTeam"] = Json::string(self.work_team)
  obj["permitTypeCode"] = Json::string(self.permit_type_code)
  obj["permitTypeName"] = Json::string(self.permit_type_name)
  obj["permitTypeNameEn"] = Json::string(self.permit_type_name_en)
  obj["riskLevel"] = Json::string(self.risk_level)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["applicantId"] = Json::number(self.applicant_id.to_double())
  obj["applicantName"] = Json::string(
    if mask_sensitive { desensitize_name(self.applicant_name) } else { self.applicant_name },
  )
  obj["guardianId"] = Json::number(self.guardian_id.to_double())
  obj["guardianName"] = Json::string(
    if mask_sensitive { desensitize_name(self.guardian_name) } else { self.guardian_name },
  )
  obj["siteLeadId"] = Json::number(self.site_lead_id.to_double())
  obj["siteLeadName"] = Json::string(
    if mask_sensitive { desensitize_name(self.site_lead_name) } else { self.site_lead_name },
  )
  obj["safetyOfficerId"] = Json::number(self.safety_officer_id.to_double())
  obj["safetyOfficerName"] = Json::string(
    if mask_sensitive { desensitize_name(self.safety_officer_name) } else { self.safety_officer_name },
  )
  obj["emergencyContact"] = Json::string(
    if mask_sensitive { desensitize_name(self.emergency_contact) } else { self.emergency_contact },
  )
  obj["emergencyPhone"] = Json::string(
    if mask_sensitive { desensitize_phone(self.emergency_phone) } else { self.emergency_phone },
  )
  obj["qualificationNo"] = Json::string(self.qualification_no)
  obj["qualificationValidUntil"] = Json::string(self.qualification_valid_until)
  obj["plannedStartAt"] = Json::string(self.planned_start_at)
  obj["plannedEndAt"] = Json::string(self.planned_end_at)
  obj["actualStartAt"] = Json::string(self.actual_start_at)
  obj["actualEndAt"] = Json::string(self.actual_end_at)
  obj["maxValidUntil"] = Json::string(self.max_valid_until)
  obj["status"] = Json::string(self.status)
  obj["conflictWaived"] = Json::boolean(self.conflict_waived)
  obj["conflictWaiverReason"] = Json::string(self.conflict_waiver_reason)
  obj["conflictWaivedBy"] = Json::number(self.conflict_waived_by.to_double())
  obj["conflictWaivedByName"] = Json::string(self.conflict_waived_by_name)
  obj["suspendedAt"] = Json::string(self.suspended_at)
  obj["suspendReason"] = Json::string(self.suspend_reason)
  obj["reconfirmRequired"] = Json::boolean(self.reconfirm_required)
  obj["reconfirmedAt"] = Json::string(self.reconfirmed_at)
  obj["reconfirmedBy"] = Json::number(self.reconfirmed_by.to_double())
  obj["reconfirmedByName"] = Json::string(self.reconfirmed_by_name)
  obj["ppeChecked"] = Json::boolean(self.ppe_checked)
  obj["weatherOk"] = Json::boolean(self.weather_ok)
  obj["preStartCheckedAt"] = Json::string(self.pre_start_checked_at)
  obj["closePeopleCleared"] = Json::boolean(self.close_people_cleared)
  obj["closeToolsCleared"] = Json::boolean(self.close_tools_cleared)
  obj["closeResidualRiskNote"] = Json::string(self.close_residual_risk_note)
  obj["closedBy"] = Json::number(self.closed_by.to_double())
  obj["closedByName"] = Json::string(self.closed_by_name)
  obj["closedAt"] = Json::string(self.closed_at)
  obj["revokedBy"] = Json::number(self.revoked_by.to_double())
  obj["revokedByName"] = Json::string(self.revoked_by_name)
  obj["revokedAt"] = Json::string(self.revoked_at)
  obj["revokeReason"] = Json::string(self.revoke_reason)
  obj["verifyCode"] = Json::string(self.verify_code)
  obj["timezone"] = Json::string(self.timezone)
  obj["sourceKey"] = Json::string(self.source_key)
  obj["revisionLock"] = Json::number(self.revision_lock.to_double())
  obj["isolationTotal"] = Json::number(self.isolation_total.to_double())
  obj["isolationVerified"] = Json::number(self.isolation_verified.to_double())
  obj["isolationRemoved"] = Json::number(self.isolation_removed.to_double())
  obj["gasTestCount"] = Json::number(self.gas_test_count.to_double())
  obj["gasTestPassed"] = Json::boolean(self.gas_test_passed)
  obj["signedRoleCount"] = Json::number(self.signed_role_count.to_double())
  obj["requiredRoleCount"] = Json::number(self.required_role_count.to_double())
  obj["controlCompletedCount"] = Json::number(
    self.control_completed_count.to_double(),
  )
  obj["controlRequiredCount"] = Json::number(
    self.control_required_count.to_double(),
  )
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct Hazard {
  id : String
  permit_id : String
  code : String
  category : String
  description : String
  severity : String
  identified_by : String
  created_at : String
}

///|
pub fn Hazard::to_json(self : Hazard) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitId"] = Json::string(self.permit_id)
  obj["code"] = Json::string(self.code)
  obj["category"] = Json::string(self.category)
  obj["description"] = Json::string(self.description)
  obj["severity"] = Json::string(self.severity)
  obj["identifiedBy"] = Json::string(self.identified_by)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct ControlItem {
  id : String
  permit_id : String
  hazard_id : String
  title : String
  measure_type : String
  required : Bool
  completed : Bool
  verified_by : Int32
  verified_by_name : String
  verified_at : String
  note : String
  created_at : String
}

///|
pub fn ControlItem::to_json(self : ControlItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitId"] = Json::string(self.permit_id)
  obj["hazardId"] = Json::string(self.hazard_id)
  obj["title"] = Json::string(self.title)
  obj["measureType"] = Json::string(self.measure_type)
  obj["required"] = Json::boolean(self.required)
  obj["completed"] = Json::boolean(self.completed)
  obj["verifiedBy"] = Json::number(self.verified_by.to_double())
  obj["verifiedByName"] = Json::string(self.verified_by_name)
  obj["verifiedAt"] = Json::string(self.verified_at)
  obj["note"] = Json::string(self.note)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct IsolationPoint {
  id : String
  permit_id : String
  point_no : String
  equipment_tag : String
  energy_type : String
  isolation_method : String
  lock_tag_no : String
  energy_state : String
  status : String
  photo_id : String
  photo_url : String
  verified_by : Int32
  verified_by_name : String
  verified_at : String
  removed_by : Int32
  removed_by_name : String
  removed_at : String
  residual_risk_recorded : Bool
  residual_risk_note : String
  created_at : String
}

///|
pub fn IsolationPoint::to_json(self : IsolationPoint) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitId"] = Json::string(self.permit_id)
  obj["pointNo"] = Json::string(self.point_no)
  obj["equipmentTag"] = Json::string(self.equipment_tag)
  obj["energyType"] = Json::string(self.energy_type)
  obj["isolationMethod"] = Json::string(self.isolation_method)
  obj["lockTagNo"] = Json::string(self.lock_tag_no)
  obj["energyState"] = Json::string(self.energy_state)
  obj["status"] = Json::string(self.status)
  obj["photoId"] = Json::string(self.photo_id)
  obj["photoUrl"] = Json::string(self.photo_url)
  obj["verifiedBy"] = Json::number(self.verified_by.to_double())
  obj["verifiedByName"] = Json::string(self.verified_by_name)
  obj["verifiedAt"] = Json::string(self.verified_at)
  obj["removedBy"] = Json::number(self.removed_by.to_double())
  obj["removedByName"] = Json::string(self.removed_by_name)
  obj["removedAt"] = Json::string(self.removed_at)
  obj["residualRiskRecorded"] = Json::boolean(self.residual_risk_recorded)
  obj["residualRiskNote"] = Json::string(self.residual_risk_note)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct IsolationConservation {
  planned : Int32
  pending : Int32
  verified : Int32
  failed : Int32
  removed : Int32
  residual_risk_count : Int32
  conserved : Bool
}

///|
pub fn IsolationConservation::to_json(self : IsolationConservation) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["planned"] = Json::number(self.planned.to_double())
  obj["pending"] = Json::number(self.pending.to_double())
  obj["verified"] = Json::number(self.verified.to_double())
  obj["failed"] = Json::number(self.failed.to_double())
  obj["removed"] = Json::number(self.removed.to_double())
  obj["residualRiskCount"] = Json::number(self.residual_risk_count.to_double())
  obj["conserved"] = Json::boolean(self.conserved)
  Json::object(obj)
}

///|
pub(all) struct GasTest {
  id : String
  permit_id : String
  tested_at : String
  valid_until : String
  oxygen_pct : Double
  lel_pct : Double
  h2s_ppm : Double
  co_ppm : Double
  detector_no : String
  tester_id : Int32
  tester_name : String
  result : String
  note : String
  created_at : String
}

///|
pub fn GasTest::to_json(self : GasTest) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitId"] = Json::string(self.permit_id)
  obj["testedAt"] = Json::string(self.tested_at)
  obj["validUntil"] = Json::string(self.valid_until)
  obj["oxygenPct"] = Json::number(self.oxygen_pct)
  obj["lelPct"] = Json::number(self.lel_pct)
  obj["h2sPpm"] = Json::number(self.h2s_ppm)
  obj["coPpm"] = Json::number(self.co_ppm)
  obj["detectorNo"] = Json::string(self.detector_no)
  obj["testerId"] = Json::number(self.tester_id.to_double())
  obj["testerName"] = Json::string(self.tester_name)
  obj["result"] = Json::string(self.result)
  obj["note"] = Json::string(self.note)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Signature {
  id : String
  permit_id : String
  role : String
  signer_id : Int32
  signer_name : String
  decision : String
  signed_at : String
  on_site_verified : Bool
  comment : String
  signature_hash : String
}

///|
pub fn Signature::to_json(self : Signature) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitId"] = Json::string(self.permit_id)
  obj["role"] = Json::string(self.role)
  obj["signerId"] = Json::number(self.signer_id.to_double())
  obj["signerName"] = Json::string(self.signer_name)
  obj["decision"] = Json::string(self.decision)
  obj["signedAt"] = Json::string(self.signed_at)
  obj["onSiteVerified"] = Json::boolean(self.on_site_verified)
  obj["comment"] = Json::string(self.comment)
  obj["signatureHash"] = Json::string(self.signature_hash)
  Json::object(obj)
}

///|
pub(all) struct PermitExtension {
  id : String
  permit_id : String
  new_permit_id : String
  old_end_at : String
  new_end_at : String
  extended_hours : Double
  reason : String
  requested_by : Int32
  requested_by_name : String
  approved_by : Int32
  approved_by_name : String
  status : String
  created_at : String
}

///|
pub fn PermitExtension::to_json(self : PermitExtension) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitId"] = Json::string(self.permit_id)
  obj["newPermitId"] = Json::string(self.new_permit_id)
  obj["oldEndAt"] = Json::string(self.old_end_at)
  obj["newEndAt"] = Json::string(self.new_end_at)
  obj["extendedHours"] = Json::number(self.extended_hours)
  obj["reason"] = Json::string(self.reason)
  obj["requestedBy"] = Json::number(self.requested_by.to_double())
  obj["requestedByName"] = Json::string(self.requested_by_name)
  obj["approvedBy"] = Json::number(self.approved_by.to_double())
  obj["approvedByName"] = Json::string(self.approved_by_name)
  obj["status"] = Json::string(self.status)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct HandoverLog {
  id : String
  permit_id : String
  handover_type : String
  from_user_id : Int32
  from_user_name : String
  to_user_id : Int32
  to_user_name : String
  role_changed : String
  new_permit_id : String
  summary : String
  open_items : String
  created_at : String
}

///|
pub fn HandoverLog::to_json(self : HandoverLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitId"] = Json::string(self.permit_id)
  obj["handoverType"] = Json::string(self.handover_type)
  obj["fromUserId"] = Json::number(self.from_user_id.to_double())
  obj["fromUserName"] = Json::string(self.from_user_name)
  obj["toUserId"] = Json::number(self.to_user_id.to_double())
  obj["toUserName"] = Json::string(self.to_user_name)
  obj["roleChanged"] = Json::string(self.role_changed)
  obj["newPermitId"] = Json::string(self.new_permit_id)
  obj["summary"] = Json::string(self.summary)
  obj["openItems"] = Json::string(self.open_items)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PermitEvent {
  id : String
  permit_id : String
  event_type : String
  actor_id : Int32
  actor_name : String
  from_status : String
  to_status : String
  detail_json : String
  idempotency_key : String
  created_at : String
}

///|
pub fn PermitEvent::to_json(self : PermitEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitId"] = Json::string(self.permit_id)
  obj["eventType"] = Json::string(self.event_type)
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["fromStatus"] = Json::string(self.from_status)
  obj["toStatus"] = Json::string(self.to_status)
  obj["detailJson"] = Json::string(self.detail_json)
  obj["idempotencyKey"] = Json::string(self.idempotency_key)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PermitAttachment {
  id : String
  permit_id : String
  category : String
  filename : String
  mime_type : String
  size_bytes : Int32
  sha256 : String
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn PermitAttachment::to_json(self : PermitAttachment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitId"] = Json::string(self.permit_id)
  obj["category"] = Json::string(self.category)
  obj["filename"] = Json::string(self.filename)
  obj["mimeType"] = Json::string(self.mime_type)
  obj["sizeBytes"] = Json::number(self.size_bytes.to_double())
  obj["sha256"] = Json::string(self.sha256)
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["uploadedByName"] = Json::string(self.uploaded_by_name)
  obj["downloadUrl"] = Json::string(
    "/apps/permits/api/attachments/\{self.id}/download",
  )
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PermitVersionLite {
  id : String
  permit_no : String
  version : Int32
  is_latest : Bool
  status : String
  supersede_reason : String
  planned_start_at : String
  planned_end_at : String
  created_at : String
}

///|
pub fn PermitVersionLite::to_json(self : PermitVersionLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["permitNo"] = Json::string(self.permit_no)
  obj["version"] = Json::number(self.version.to_double())
  obj["isLatest"] = Json::boolean(self.is_latest)
  obj["status"] = Json::string(self.status)
  obj["supersedeReason"] = Json::string(self.supersede_reason)
  obj["plannedStartAt"] = Json::string(self.planned_start_at)
  obj["plannedEndAt"] = Json::string(self.planned_end_at)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PermitDetail {
  permit : Permit
  permit_type : PermitType
  hazards : Array[Hazard]
  controls : Array[ControlItem]
  isolations : Array[IsolationPoint]
  isolation_conservation : IsolationConservation
  gas_tests : Array[GasTest]
  signatures : Array[Signature]
  missing_roles : Array[String]
  extensions : Array[PermitExtension]
  handovers : Array[HandoverLog]
  events : Array[PermitEvent]
  attachments : Array[PermitAttachment]
  versions : Array[PermitVersionLite]
  conflicts : Array[Permit]
}

///|
pub fn PermitDetail::to_json(
  self : PermitDetail,
  mask_sensitive~ : Bool = false,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["permit"] = self.permit.to_json(mask_sensitive=mask_sensitive)
  obj["permitType"] = self.permit_type.to_json()
  obj["hazards"] = Json::array(self.hazards.map(fn(h) { h.to_json() }))
  obj["controls"] = Json::array(self.controls.map(fn(c) { c.to_json() }))
  obj["isolations"] = Json::array(self.isolations.map(fn(i) { i.to_json() }))
  obj["isolationConservation"] = self.isolation_conservation.to_json()
  obj["gasTests"] = Json::array(self.gas_tests.map(fn(g) { g.to_json() }))
  obj["signatures"] = Json::array(self.signatures.map(fn(s) { s.to_json() }))
  obj["missingRoles"] = Json::array(
    self.missing_roles.map(fn(r) { Json::string(r) }),
  )
  obj["extensions"] = Json::array(self.extensions.map(fn(e) { e.to_json() }))
  obj["handovers"] = Json::array(self.handovers.map(fn(h) { h.to_json() }))
  obj["events"] = Json::array(self.events.map(fn(e) { e.to_json() }))
  obj["attachments"] = Json::array(self.attachments.map(fn(a) { a.to_json() }))
  obj["versions"] = Json::array(self.versions.map(fn(v) { v.to_json() }))
  obj["conflicts"] = Json::array(
    self.conflicts.map(fn(c) { c.to_json(mask_sensitive=mask_sensitive) }),
  )
  Json::object(obj)
}

///|
pub fn json_str(
  m : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => default_val
  }
}

///|
pub fn json_int(
  m : Map[String, Json],
  key : String,
  default_val : Int32,
) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_double(
  m : Map[String, Json],
  key : String,
  default_val : Double,
) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) => @string.parse_double(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_bool(
  m : Map[String, Json],
  key : String,
  default_val : Bool,
) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      if low == "true" || low == "1" || low == "yes" {
        true
      } else if low == "false" || low == "0" || low == "no" {
        false
      } else {
        default_val
      }
    }
    Some(Number(n, ..)) => n != 0.0
    _ => default_val
  }
}

///|
pub fn parse_string_array_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(items) {
    for item in items {
      if item is String(s) {
        let trimmed = s.trim().to_owned()
        if trimmed != "" {
          out.push(trimmed)
        }
      }
    }
  }
  out
}

///|
pub fn encode_string_array_json(items : Array[String]) -> String {
  Json::array(items.map(fn(s) { Json::string(s) })).stringify()
}
