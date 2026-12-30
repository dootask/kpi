///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "安全事件助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  medical_hr_user_ids : Array[Int32]
  investigator_user_ids : Array[Int32]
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
  is_safety_manager : Bool
  is_medical_hr : Bool
  is_investigator : Bool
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
pub(all) struct Project {
  id : String
  code : String
  name : String
  location : String
  timezone : String
  safety_manager_id : Int32
  safety_manager_name : String
  crews : Array[String]
  status : String
  incident_count : Int32
  open_incident_count : Int32
  total_workhours : Double?
  created_at : String
}

///|
pub fn Project::to_json(self : Project) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["name"] = Json::string(self.name)
  obj["location"] = Json::string(self.location)
  obj["timezone"] = Json::string(self.timezone)
  obj["safetyManagerId"] = Json::number(self.safety_manager_id.to_double())
  obj["safetyManagerName"] = Json::string(self.safety_manager_name)
  obj["crews"] = Json::array(self.crews.map(fn(c) { Json::string(c) }))
  obj["status"] = Json::string(self.status)
  obj["incidentCount"] = Json::number(self.incident_count.to_double())
  obj["openIncidentCount"] = Json::number(self.open_incident_count.to_double())
  obj["totalWorkhours"] = match self.total_workhours {
    Some(h) => Json::number(h)
    None => Json::null()
  }
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct WorkhourRecord {
  id : String
  project_id : String
  project_name : String
  period_month : String
  crew_name : String
  hours_worked : Double
  headcount : Int32
  note : String
  recorded_by : Int32
  recorded_by_name : String
  recorded_at : String
}

///|
pub fn WorkhourRecord::to_json(self : WorkhourRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["projectId"] = Json::string(self.project_id)
  obj["projectName"] = Json::string(self.project_name)
  obj["periodMonth"] = Json::string(self.period_month)
  obj["crewName"] = Json::string(self.crew_name)
  obj["hoursWorked"] = Json::number(self.hours_worked)
  obj["headcount"] = Json::number(self.headcount.to_double())
  obj["note"] = Json::string(self.note)
  obj["recordedBy"] = Json::number(self.recorded_by.to_double())
  obj["recordedByName"] = Json::string(self.recorded_by_name)
  obj["recordedAt"] = Json::string(self.recorded_at)
  Json::object(obj)
}

///|
pub(all) struct Incident {
  id : String
  incident_no : String
  project_id : String
  project_name : String
  project_timezone : String
  crew_name : String
  title : String
  incident_type : String
  severity : String
  status : String
  location : String
  occurred_at : String
  description : String
  immediate_action : String
  people_count : Int32
  injury_level : String
  recordable : Bool
  reporter_id : Int32
  reporter_name : String
  safety_manager_id : Int32
  safety_manager_name : String
  related_incident_id : String
  related_incident_no : String
  is_repeat : Bool
  client_seq : String
  device_id : String
  version : Int32
  evidence_count : Int32
  control_count : Int32
  open_action_count : Int32
  total_action_count : Int32
  restricted_people_count : Int32
  closed_at : String
  closed_by : Int32
  closed_by_name : String
  close_note : String
  created_at : String
  updated_at : String
}

///|
pub fn Incident::to_json(self : Incident) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentNo"] = Json::string(self.incident_no)
  obj["projectId"] = Json::string(self.project_id)
  obj["projectName"] = Json::string(self.project_name)
  obj["projectTimezone"] = Json::string(self.project_timezone)
  obj["crewName"] = Json::string(self.crew_name)
  obj["title"] = Json::string(self.title)
  obj["incidentType"] = Json::string(self.incident_type)
  obj["severity"] = Json::string(self.severity)
  obj["status"] = Json::string(self.status)
  obj["location"] = Json::string(self.location)
  obj["occurredAt"] = Json::string(self.occurred_at)
  obj["description"] = Json::string(self.description)
  obj["immediateAction"] = Json::string(self.immediate_action)
  obj["peopleCount"] = Json::number(self.people_count.to_double())
  obj["injuryLevel"] = Json::string(self.injury_level)
  obj["recordable"] = Json::boolean(self.recordable)
  obj["reporterId"] = Json::number(self.reporter_id.to_double())
  obj["reporterName"] = Json::string(self.reporter_name)
  obj["safetyManagerId"] = Json::number(self.safety_manager_id.to_double())
  obj["safetyManagerName"] = Json::string(self.safety_manager_name)
  obj["relatedIncidentId"] = Json::string(self.related_incident_id)
  obj["relatedIncidentNo"] = Json::string(self.related_incident_no)
  obj["isRepeat"] = Json::boolean(self.is_repeat)
  obj["clientSeq"] = Json::string(self.client_seq)
  obj["deviceId"] = Json::string(self.device_id)
  obj["version"] = Json::number(self.version.to_double())
  obj["evidenceCount"] = Json::number(self.evidence_count.to_double())
  obj["controlCount"] = Json::number(self.control_count.to_double())
  obj["openActionCount"] = Json::number(self.open_action_count.to_double())
  obj["totalActionCount"] = Json::number(self.total_action_count.to_double())
  obj["restrictedPeopleCount"] = Json::number(
    self.restricted_people_count.to_double(),
  )
  obj["closedAt"] = Json::string(self.closed_at)
  obj["closedBy"] = Json::number(self.closed_by.to_double())
  obj["closedByName"] = Json::string(self.closed_by_name)
  obj["closeNote"] = Json::string(self.close_note)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct IncidentPerson {
  id : String
  incident_id : String
  person_role : String
  person_userid : Int32
  full_name : String
  crew_name : String
  contact_phone : String
  id_last4 : String
  injury_level : String
  body_part : String
  medical_notes : String
  hospital_name : String
  lost_workdays : Int32
  masked : Bool
  created_by : Int32
  created_at : String
}

///|
pub fn IncidentPerson::to_json(self : IncidentPerson) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["personRole"] = Json::string(self.person_role)
  obj["personUserid"] = Json::number(
    if self.masked { 0.0 } else { self.person_userid.to_double() },
  )
  obj["fullName"] = Json::string(if self.masked { "***" } else { self.full_name })
  obj["crewName"] = Json::string(self.crew_name)
  obj["contactPhone"] = Json::string(
    if self.masked { "" } else { self.contact_phone },
  )
  obj["idLast4"] = Json::string(if self.masked { "" } else { self.id_last4 })
  obj["injuryLevel"] = Json::string(self.injury_level)
  obj["bodyPart"] = Json::string(if self.masked { "" } else { self.body_part })
  obj["medicalNotes"] = Json::string(
    if self.masked { "" } else { self.medical_notes },
  )
  obj["hospitalName"] = Json::string(
    if self.masked { "" } else { self.hospital_name },
  )
  obj["lostWorkdays"] = Json::number(self.lost_workdays.to_double())
  obj["masked"] = Json::boolean(self.masked)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PeopleAclEntry {
  id : String
  incident_id : String
  userid : Int32
  user_name : String
  role_scope : String
  granted_by : Int32
  granted_by_name : String
  reason : String
  created_at : String
}

///|
pub fn PeopleAclEntry::to_json(self : PeopleAclEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["userid"] = Json::number(self.userid.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["roleScope"] = Json::string(self.role_scope)
  obj["grantedBy"] = Json::number(self.granted_by.to_double())
  obj["grantedByName"] = Json::string(self.granted_by_name)
  obj["reason"] = Json::string(self.reason)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Evidence {
  id : String
  incident_id : String
  evidence_type : String
  title : String
  description : String
  file_name : String
  file_ext : String
  mime_type : String
  file_size : Int32
  stored_path : String
  sha256 : String
  device_seq : String
  captured_at : String
  location_note : String
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn Evidence::to_json(self : Evidence) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["evidenceType"] = Json::string(self.evidence_type)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["fileName"] = Json::string(self.file_name)
  obj["fileExt"] = Json::string(self.file_ext)
  obj["mimeType"] = Json::string(self.mime_type)
  obj["fileSize"] = Json::number(self.file_size.to_double())
  obj["sha256"] = Json::string(self.sha256)
  obj["deviceSeq"] = Json::string(self.device_seq)
  obj["capturedAt"] = Json::string(self.captured_at)
  obj["locationNote"] = Json::string(self.location_note)
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["uploadedByName"] = Json::string(self.uploaded_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct SceneControl {
  id : String
  incident_id : String
  control_type : String
  title : String
  zone : String
  priority : String
  status : String
  owner_id : Int32
  owner_name : String
  due_at : String
  completed_at : String
  notes : String
  auto_generated : Bool
  created_by : Int32
  created_at : String
}

///|
pub fn SceneControl::to_json(self : SceneControl) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["controlType"] = Json::string(self.control_type)
  obj["title"] = Json::string(self.title)
  obj["zone"] = Json::string(self.zone)
  obj["priority"] = Json::string(self.priority)
  obj["status"] = Json::string(self.status)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["dueAt"] = Json::string(self.due_at)
  obj["completedAt"] = Json::string(self.completed_at)
  obj["notes"] = Json::string(self.notes)
  obj["autoGenerated"] = Json::boolean(self.auto_generated)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Investigation {
  id : String
  incident_id : String
  lead_id : Int32
  lead_name : String
  team_members_json : String
  methodology : String
  timeline_json : String
  five_why_json : String
  barriers_json : String
  witness_summary : String
  findings_summary : String
  status : String
  version : Int32
  updated_by : Int32
  updated_at : String
  created_at : String
}

///|
pub fn Investigation::to_json(self : Investigation) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["leadId"] = Json::number(self.lead_id.to_double())
  obj["leadName"] = Json::string(self.lead_name)
  obj["teamMembers"] = parse_json_or_empty_array(self.team_members_json)
  obj["methodology"] = Json::string(self.methodology)
  obj["timeline"] = parse_json_or_empty_array(self.timeline_json)
  obj["fiveWhy"] = parse_json_or_empty_array(self.five_why_json)
  obj["barriers"] = parse_json_or_empty_array(self.barriers_json)
  obj["witnessSummary"] = Json::string(self.witness_summary)
  obj["findingsSummary"] = Json::string(self.findings_summary)
  obj["status"] = Json::string(self.status)
  obj["version"] = Json::number(self.version.to_double())
  obj["updatedBy"] = Json::number(self.updated_by.to_double())
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct RootCause {
  id : String
  incident_id : String
  investigation_id : String
  cause_category : String
  factor_code : String
  description : String
  evidence_ref : String
  created_by : Int32
  created_at : String
}

///|
pub fn RootCause::to_json(self : RootCause) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["investigationId"] = Json::string(self.investigation_id)
  obj["causeCategory"] = Json::string(self.cause_category)
  obj["factorCode"] = Json::string(self.factor_code)
  obj["description"] = Json::string(self.description)
  obj["evidenceRef"] = Json::string(self.evidence_ref)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Verification {
  id : String
  action_id : String
  incident_id : String
  result : String
  reason : String
  evidence_ref : String
  verifier_id : Int32
  verifier_name : String
  verified_at : String
}

///|
pub fn Verification::to_json(self : Verification) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["actionId"] = Json::string(self.action_id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["result"] = Json::string(self.result)
  obj["reason"] = Json::string(self.reason)
  obj["evidenceRef"] = Json::string(self.evidence_ref)
  obj["verifierId"] = Json::number(self.verifier_id.to_double())
  obj["verifierName"] = Json::string(self.verifier_name)
  obj["verifiedAt"] = Json::string(self.verified_at)
  Json::object(obj)
}

///|
pub(all) struct CorrectiveAction {
  id : String
  incident_id : String
  incident_no : String
  action_no : String
  hierarchy_type : String
  title : String
  description : String
  verification_criteria : String
  owner_id : Int32
  owner_name : String
  due_date : String
  status : String
  reopen_count : Int32
  evidence_note : String
  completed_at : String
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
  verifications : Array[Verification]
}

///|
pub fn CorrectiveAction::to_json(self : CorrectiveAction) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["incidentNo"] = Json::string(self.incident_no)
  obj["actionNo"] = Json::string(self.action_no)
  obj["hierarchyType"] = Json::string(self.hierarchy_type)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["verificationCriteria"] = Json::string(self.verification_criteria)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["dueDate"] = Json::string(self.due_date)
  obj["status"] = Json::string(self.status)
  obj["reopenCount"] = Json::number(self.reopen_count.to_double())
  obj["evidenceNote"] = Json::string(self.evidence_note)
  obj["completedAt"] = Json::string(self.completed_at)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["verifications"] = Json::array(
    self.verifications.map(fn(v) { v.to_json() }),
  )
  Json::object(obj)
}

///|
pub(all) struct RegulatoryPacket {
  id : String
  incident_id : String
  incident_no : String
  packet_no : String
  jurisdiction : String
  report_type : String
  status : String
  anonymized_summary : String
  facts_snapshot_json : String
  evidence_manifest_json : String
  prepared_by : Int32
  prepared_by_name : String
  reviewed_by : Int32
  reviewed_by_name : String
  generated_at : String
  updated_at : String
}

///|
pub fn RegulatoryPacket::to_json(self : RegulatoryPacket) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["incidentNo"] = Json::string(self.incident_no)
  obj["packetNo"] = Json::string(self.packet_no)
  obj["jurisdiction"] = Json::string(self.jurisdiction)
  obj["reportType"] = Json::string(self.report_type)
  obj["status"] = Json::string(self.status)
  obj["anonymizedSummary"] = Json::string(self.anonymized_summary)
  obj["factsSnapshot"] = parse_json_or_empty_object(self.facts_snapshot_json)
  obj["evidenceManifest"] = parse_json_or_empty_array(
    self.evidence_manifest_json,
  )
  obj["preparedBy"] = Json::number(self.prepared_by.to_double())
  obj["preparedByName"] = Json::string(self.prepared_by_name)
  obj["reviewedBy"] = Json::number(self.reviewed_by.to_double())
  obj["reviewedByName"] = Json::string(self.reviewed_by_name)
  obj["generatedAt"] = Json::string(self.generated_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct IncidentAddendum {
  id : String
  incident_id : String
  version_no : Int32
  reason : String
  content : String
  author_id : Int32
  author_name : String
  created_at : String
}

///|
pub fn IncidentAddendum::to_json(self : IncidentAddendum) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["versionNo"] = Json::number(self.version_no.to_double())
  obj["reason"] = Json::string(self.reason)
  obj["content"] = Json::string(self.content)
  obj["authorId"] = Json::number(self.author_id.to_double())
  obj["authorName"] = Json::string(self.author_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct SeverityChange {
  id : String
  incident_id : String
  from_severity : String
  to_severity : String
  direction : String
  basis : String
  approver_id : Int32
  approver_name : String
  created_at : String
}

///|
pub fn SeverityChange::to_json(self : SeverityChange) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["fromSeverity"] = Json::string(self.from_severity)
  obj["toSeverity"] = Json::string(self.to_severity)
  obj["direction"] = Json::string(self.direction)
  obj["basis"] = Json::string(self.basis)
  obj["approverId"] = Json::number(self.approver_id.to_double())
  obj["approverName"] = Json::string(self.approver_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct AuditEntry {
  id : String
  entity_type : String
  entity_id : String
  action : String
  actor_id : Int32
  actor_name : String
  detail : String
  created_at : String
}

///|
pub fn AuditEntry::to_json(self : AuditEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["entityType"] = Json::string(self.entity_type)
  obj["entityId"] = Json::string(self.entity_id)
  obj["action"] = Json::string(self.action)
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["detail"] = Json::string(self.detail)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub fn parse_json_or_empty_array(raw : String) -> Json {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return Json::array([])
  }
  match (@json.parse(trimmed) catch { _ => Json::array([]) }) {
    Array(items) => Json::array(items)
    _ => Json::array([])
  }
}

///|
pub fn parse_json_or_empty_object(raw : String) -> Json {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return Json::object(Map([]))
  }
  match (@json.parse(trimmed) catch { _ => Json::object(Map([])) }) {
    Object(m) => Json::object(m)
    _ => Json::object(Map([]))
  }
}

///|
pub fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => fallback
  }
}

///|
pub fn json_str_any(
  m : Map[String, Json],
  keys : Array[String],
  fallback : String,
) -> String {
  for k in keys {
    match m.get(k) {
      Some(String(s)) => return s
      Some(Number(n, ..)) => return n.to_string()
      _ => ()
    }
  }
  fallback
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
pub fn json_int_any(
  m : Map[String, Json],
  keys : Array[String],
  fallback : Int32,
) -> Int32 {
  for k in keys {
    match m.get(k) {
      Some(Number(n, ..)) => return n.to_int()
      Some(String(s)) =>
        return @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
      _ => ()
    }
  }
  fallback
}

///|
pub fn json_double(
  m : Map[String, Json],
  key : String,
  fallback : Double,
) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) =>
      @string.parse_double(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_double_any(
  m : Map[String, Json],
  keys : Array[String],
  fallback : Double,
) -> Double {
  for k in keys {
    match m.get(k) {
      Some(Number(n, ..)) => return n
      Some(String(s)) =>
        return @string.parse_double(s.trim().to_owned()) catch { _ => fallback }
      _ => ()
    }
  }
  fallback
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
pub fn json_bool_any(
  m : Map[String, Json],
  keys : Array[String],
  fallback : Bool,
) -> Bool {
  for k in keys {
    match m.get(k) {
      Some(True) => return true
      Some(False) => return false
      Some(Number(n, ..)) => return n != 0.0
      Some(String(s)) => {
        let low = s.trim().to_owned().to_lower()
        return low == "true" || low == "1" || low == "yes"
      }
      _ => ()
    }
  }
  fallback
}
