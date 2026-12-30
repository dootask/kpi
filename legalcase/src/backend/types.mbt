///|
/// Core domain types, roles, privilege hierarchy, state machine helpers, and JSON codecs
/// for Legal Case (案件管理).
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "法务助手"

///|
pub const DEFAULT_MAX_ATTACHMENT_BYTES : Int32 = 20_971_520 // 20 MB

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  head_user_ids : Array[Int32]
  compliance_user_ids : Array[Int32]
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
  is_admin : Bool
  is_legal_head : Bool
  is_compliance : Bool
  is_auditor : Bool
  can_export_privileged : Bool
  can_share_external : Bool
  token : String
}

///|
pub fn AuthUser::can_open_or_close(self : AuthUser) -> Bool {
  self.is_admin || self.is_legal_head
}

///|
pub fn AuthUser::can_resolve_conflict(self : AuthUser) -> Bool {
  self.is_admin || self.is_compliance
}

///|
pub fn AuthUser::can_audit(self : AuthUser) -> Bool {
  self.is_admin || self.is_auditor || self.is_compliance
}

///|
pub fn AuthUser::can_view_all_cases(self : AuthUser) -> Bool {
  self.is_admin || self.is_legal_head || self.is_compliance || self.is_auditor
}

///|
pub fn AuthUser::roles_list(self : AuthUser) -> Array[String] {
  let out : Array[String] = []
  if self.is_admin {
    out.push("admin")
  }
  if self.is_legal_head {
    out.push("legal_head")
  }
  if self.is_compliance {
    out.push("compliance")
  }
  if self.is_auditor {
    out.push("auditor")
  }
  out.push("counsel")
  out
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["isAdmin"] = Json::boolean(self.is_admin)
  m["isLegalHead"] = Json::boolean(self.is_legal_head)
  m["isCompliance"] = Json::boolean(self.is_compliance)
  m["isAuditor"] = Json::boolean(self.is_auditor)
  m["canExportPrivileged"] = Json::boolean(
    self.is_admin || self.can_export_privileged,
  )
  m["canShareExternal"] = Json::boolean(
    self.is_admin || self.is_legal_head || self.can_share_external,
  )
  m["roles"] = Json::array(self.roles_list().map(fn(s) { Json::string(s) }))
  Json::object(m)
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
pub struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
/// Privilege level strict ranking:
/// standard (0) < confidential (1) < work_product (2) < attorney_client (3)
/// Downstream artifacts (evidence, document revisions) MUST NOT auto-downgrade below parent!
pub fn privilege_rank(level : String) -> Int32 {
  match level {
    "attorney_client" => 3
    "work_product" => 2
    "confidential" => 1
    _ => 0
  }
}

///|
pub fn normalize_privilege(level : String) -> String {
  match level.trim().to_owned().to_lower() {
    "attorney_client" => "attorney_client"
    "work_product" => "work_product"
    "confidential" => "confidential"
    _ => "standard"
  }
}

///|
/// Enforce privilege non-downgrade invariant: returns max(requested, parent).
pub fn enforce_privilege_floor(requested : String, parent : String) -> String {
  let req = normalize_privilege(requested)
  let par = normalize_privilege(parent)
  if privilege_rank(req) < privilege_rank(par) {
    par
  } else {
    req
  }
}

///|
pub fn is_privileged_level(level : String) -> Bool {
  privilege_rank(level) >= 2
}

///|
pub fn is_valid_case_status(s : String) -> Bool {
  match s {
    "intake"
    | "conflict_hold"
    | "opened"
    | "active"
    | "stayed"
    | "pending_close"
    | "closed"
    | "reopened" => true
    _ => false
  }
}

///|
pub fn is_valid_stage(s : String) -> Bool {
  match s {
    "intake"
    | "conflict_review"
    | "pleading"
    | "discovery"
    | "hearing"
    | "judgment"
    | "appeal"
    | "execution"
    | "archive" => true
    _ => false
  }
}

///|
pub(all) struct CaseRecord {
  id : String
  case_no : String
  external_docket_no : String
  title : String
  summary : String
  case_type : String
  jurisdiction : String
  forum : String
  dispute_amount_cents : Int64
  currency : String
  stage : String
  status : String
  priority : String
  privilege_level : String
  strategy_notes : String
  owner_userid : Int32
  owner_name : String
  urgent_deadline : String
  hearing_date : String
  retention_until : String
  fee_reference : String
  closing_summary : String
  closing_package_json : String
  external_source_system : String
  external_source_id : String
  external_source_version : String
  created_by : Int32
  created_at : String
  updated_at : String
  version : Int32
}

///|
pub fn CaseRecord::to_json(
  self : CaseRecord,
  include_privileged~ : Bool = true,
  is_external~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseNo"] = Json::string(self.case_no)
  m["externalDocketNo"] = Json::string(self.external_docket_no)
  m["title"] = Json::string(self.title)
  m["summary"] = Json::string(self.summary)
  m["caseType"] = Json::string(self.case_type)
  m["jurisdiction"] = Json::string(self.jurisdiction)
  m["forum"] = Json::string(self.forum)
  m["disputeAmountCents"] = Json::number(self.dispute_amount_cents.to_double())
  m["currency"] = Json::string(self.currency)
  m["stage"] = Json::string(self.stage)
  m["status"] = Json::string(self.status)
  m["priority"] = Json::string(self.priority)
  m["privilegeLevel"] = Json::string(self.privilege_level)
  let can_show_strategy = !is_external &&
    include_privileged &&
    self.status != "conflict_hold"
  if can_show_strategy {
    m["strategyNotes"] = Json::string(self.strategy_notes)
    m["strategyRedacted"] = Json::boolean(false)
  } else {
    m["strategyNotes"] = Json::string("")
    m["strategyRedacted"] = Json::boolean(self.strategy_notes != "")
  }
  m["ownerUserid"] = Json::number(self.owner_userid.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["urgentDeadline"] = Json::string(self.urgent_deadline)
  m["hearingDate"] = Json::string(self.hearing_date)
  m["retentionUntil"] = Json::string(self.retention_until)
  m["feeReference"] = Json::string(self.fee_reference)
  m["closingSummary"] = Json::string(self.closing_summary)
  if !is_external && self.closing_package_json != "" {
    let parsed = @json.parse(self.closing_package_json) catch {
      _ => Json::null()
    }
    m["closingPackage"] = parsed
  } else {
    m["closingPackage"] = Json::null()
  }
  m["externalSourceSystem"] = Json::string(self.external_source_system)
  m["externalSourceId"] = Json::string(self.external_source_id)
  m["externalSourceVersion"] = Json::string(self.external_source_version)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["version"] = Json::number(self.version.to_double())
  Json::object(m)
}

///|
pub(all) struct PartyRecord {
  id : String
  case_id : String
  role : String
  name : String
  entity_type : String
  identifier : String
  contact_info : String
  is_adverse : Bool
  notes : String
  created_at : String
}

///|
pub fn PartyRecord::to_json(
  self : PartyRecord,
  redact_sensitive~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseId"] = Json::string(self.case_id)
  m["role"] = Json::string(self.role)
  m["name"] = Json::string(self.name)
  m["entityType"] = Json::string(self.entity_type)
  m["identifier"] = Json::string(
    if redact_sensitive && self.identifier != "" {
      "***"
    } else {
      self.identifier
    },
  )
  m["contactInfo"] = Json::string(if redact_sensitive { "" } else { self.contact_info })
  m["isAdverse"] = Json::boolean(self.is_adverse)
  m["notes"] = Json::string(if redact_sensitive { "" } else { self.notes })
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct ConflictCheckRecord {
  id : String
  case_id : String
  status : String
  matched_case_id : String
  matched_case_no : String
  matched_party_name : String
  match_reason : String
  risk_level : String
  checked_by : Int32
  checked_by_name : String
  reviewer_userid : Int32
  reviewer_name : String
  resolution_notes : String
  resolved_at : String
  created_at : String
}

///|
pub fn ConflictCheckRecord::to_json(self : ConflictCheckRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseId"] = Json::string(self.case_id)
  m["status"] = Json::string(self.status)
  m["matchedCaseId"] = Json::string(self.matched_case_id)
  m["matchedCaseNo"] = Json::string(self.matched_case_no)
  m["matchedPartyName"] = Json::string(self.matched_party_name)
  m["matchReason"] = Json::string(self.match_reason)
  m["riskLevel"] = Json::string(self.risk_level)
  m["checkedBy"] = Json::number(self.checked_by.to_double())
  m["checkedByName"] = Json::string(self.checked_by_name)
  m["reviewerUserid"] = Json::number(self.reviewer_userid.to_double())
  m["reviewerName"] = Json::string(self.reviewer_name)
  m["resolutionNotes"] = Json::string(self.resolution_notes)
  m["resolvedAt"] = Json::string(self.resolved_at)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct CaseMemberRecord {
  id : String
  case_id : String
  userid : Int32
  user_name : String
  role : String
  can_view_privileged : Bool
  can_export : Bool
  can_share : Bool
  is_active : Bool
  revoked_at : String
  assigned_by : Int32
  created_at : String
}

///|
pub fn CaseMemberRecord::to_json(self : CaseMemberRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseId"] = Json::string(self.case_id)
  m["userid"] = Json::number(self.userid.to_double())
  m["userName"] = Json::string(self.user_name)
  m["role"] = Json::string(self.role)
  m["canViewPrivileged"] = Json::boolean(self.can_view_privileged)
  m["canExport"] = Json::boolean(self.can_export)
  m["canShare"] = Json::boolean(self.can_share)
  m["isActive"] = Json::boolean(self.is_active)
  m["revokedAt"] = Json::string(self.revoked_at)
  m["assignedBy"] = Json::number(self.assigned_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct DeadlineRecord {
  id : String
  case_id : String
  case_no : String
  case_title : String
  deadline_key : String
  title : String
  category : String
  calendar_code : String
  base_date : String
  statutory_days : Int32
  due_date : String
  grace_days : Int32
  effective_due_date : String
  status : String
  pause_reason : String
  paused_at : String
  version_no : Int32
  previous_due_date : String
  change_reason : String
  reminder_sent_count : Int32
  escalated_at : String
  acknowledged_by : Int32
  acknowledged_at : String
  assigned_userid : Int32
  assigned_name : String
  created_by : Int32
  created_at : String
  updated_at : String
  version : Int32
}

///|
pub fn DeadlineRecord::to_json(self : DeadlineRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseId"] = Json::string(self.case_id)
  m["caseNo"] = Json::string(self.case_no)
  m["caseTitle"] = Json::string(self.case_title)
  m["deadlineKey"] = Json::string(self.deadline_key)
  m["title"] = Json::string(self.title)
  m["category"] = Json::string(self.category)
  m["calendarCode"] = Json::string(self.calendar_code)
  m["baseDate"] = Json::string(self.base_date)
  m["statutoryDays"] = Json::number(self.statutory_days.to_double())
  m["dueDate"] = Json::string(self.due_date)
  m["graceDays"] = Json::number(self.grace_days.to_double())
  m["effectiveDueDate"] = Json::string(self.effective_due_date)
  m["status"] = Json::string(self.status)
  m["pauseReason"] = Json::string(self.pause_reason)
  m["pausedAt"] = Json::string(self.paused_at)
  m["versionNo"] = Json::number(self.version_no.to_double())
  m["previousDueDate"] = Json::string(self.previous_due_date)
  m["changeReason"] = Json::string(self.change_reason)
  m["reminderSentCount"] = Json::number(self.reminder_sent_count.to_double())
  m["escalatedAt"] = Json::string(self.escalated_at)
  m["acknowledgedBy"] = Json::number(self.acknowledged_by.to_double())
  m["acknowledgedAt"] = Json::string(self.acknowledged_at)
  m["assignedUserid"] = Json::number(self.assigned_userid.to_double())
  m["assignedName"] = Json::string(self.assigned_name)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["version"] = Json::number(self.version.to_double())
  Json::object(m)
}

///|
pub(all) struct EvidenceRecord {
  id : String
  case_id : String
  evidence_no : String
  title : String
  category : String
  source : String
  collected_at : String
  custodian : String
  preservation_status : String
  sha256_hash : String
  duplicate_of_id : String
  duplicate_of_no : String
  privilege_level : String
  file_key : String
  file_name : String
  file_size : Int64
  file_mime : String
  notes : String
  created_by : Int32
  created_by_name : String
  created_at : String
}

///|
pub fn EvidenceRecord::to_json(self : EvidenceRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseId"] = Json::string(self.case_id)
  m["evidenceNo"] = Json::string(self.evidence_no)
  m["title"] = Json::string(self.title)
  m["category"] = Json::string(self.category)
  m["source"] = Json::string(self.source)
  m["collectedAt"] = Json::string(self.collected_at)
  m["custodian"] = Json::string(self.custodian)
  m["preservationStatus"] = Json::string(self.preservation_status)
  m["sha256Hash"] = Json::string(self.sha256_hash)
  m["duplicateOfId"] = Json::string(self.duplicate_of_id)
  m["duplicateOfNo"] = Json::string(self.duplicate_of_no)
  m["duplicateHashWarning"] = Json::boolean(self.duplicate_of_id != "")
  m["privilegeLevel"] = Json::string(self.privilege_level)
  m["fileKey"] = Json::string(self.file_key)
  m["fileName"] = Json::string(self.file_name)
  m["fileSize"] = Json::number(self.file_size.to_double())
  m["fileMime"] = Json::string(self.file_mime)
  m["notes"] = Json::string(self.notes)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct DocumentRevisionRecord {
  id : String
  document_id : String
  case_id : String
  revision_no : Int32
  change_summary : String
  content_text : String
  file_key : String
  file_name : String
  file_size : Int64
  file_mime : String
  sha256_hash : String
  status : String
  is_correction_of_rev : Int32
  privilege_level : String
  reviewer_userid : Int32
  reviewer_name : String
  review_comment : String
  reviewed_at : String
  issued_at : String
  created_by : Int32
  created_by_name : String
  created_at : String
}

///|
pub fn DocumentRevisionRecord::to_json(self : DocumentRevisionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["documentId"] = Json::string(self.document_id)
  m["caseId"] = Json::string(self.case_id)
  m["revisionNo"] = Json::number(self.revision_no.to_double())
  m["changeSummary"] = Json::string(self.change_summary)
  m["contentText"] = Json::string(self.content_text)
  m["fileKey"] = Json::string(self.file_key)
  m["fileName"] = Json::string(self.file_name)
  m["fileSize"] = Json::number(self.file_size.to_double())
  m["fileMime"] = Json::string(self.file_mime)
  m["sha256Hash"] = Json::string(self.sha256_hash)
  m["status"] = Json::string(self.status)
  m["isCorrectionOfRev"] = Json::number(self.is_correction_of_rev.to_double())
  m["privilegeLevel"] = Json::string(self.privilege_level)
  m["reviewerUserid"] = Json::number(self.reviewer_userid.to_double())
  m["reviewerName"] = Json::string(self.reviewer_name)
  m["reviewComment"] = Json::string(self.review_comment)
  m["reviewedAt"] = Json::string(self.reviewed_at)
  m["issuedAt"] = Json::string(self.issued_at)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct DocumentRecord {
  id : String
  case_id : String
  doc_no : String
  title : String
  doc_type : String
  status : String
  privilege_level : String
  current_revision_no : Int32
  is_external_visible : Bool
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
  version : Int32
  revisions : Array[DocumentRevisionRecord]
}

///|
pub fn DocumentRecord::to_json(self : DocumentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseId"] = Json::string(self.case_id)
  m["docNo"] = Json::string(self.doc_no)
  m["title"] = Json::string(self.title)
  m["docType"] = Json::string(self.doc_type)
  m["status"] = Json::string(self.status)
  m["privilegeLevel"] = Json::string(self.privilege_level)
  m["currentRevisionNo"] = Json::number(self.current_revision_no.to_double())
  m["isExternalVisible"] = Json::boolean(self.is_external_visible)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["version"] = Json::number(self.version.to_double())
  m["revisions"] = Json::array(self.revisions.map(fn(r) { r.to_json() }))
  Json::object(m)
}

///|
pub(all) struct ExternalGrantRecord {
  id : String
  case_id : String
  token : String
  counsel_name : String
  firm_name : String
  counsel_email : String
  scope : String
  allowed_doc_ids : Array[String]
  status : String
  expires_at : String
  revoked_at : String
  revoked_by : Int32
  access_count : Int32
  last_accessed_at : String
  created_by : Int32
  created_at : String
}

///|
pub fn ExternalGrantRecord::to_json(self : ExternalGrantRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseId"] = Json::string(self.case_id)
  m["token"] = Json::string(self.token)
  m["counselName"] = Json::string(self.counsel_name)
  m["firmName"] = Json::string(self.firm_name)
  m["counselEmail"] = Json::string(self.counsel_email)
  m["scope"] = Json::string(self.scope)
  m["allowedDocIds"] = Json::array(
    self.allowed_doc_ids.map(fn(s) { Json::string(s) }),
  )
  m["status"] = Json::string(self.status)
  m["expiresAt"] = Json::string(self.expires_at)
  m["revokedAt"] = Json::string(self.revoked_at)
  m["revokedBy"] = Json::number(self.revoked_by.to_double())
  m["accessCount"] = Json::number(self.access_count.to_double())
  m["lastAccessedAt"] = Json::string(self.last_accessed_at)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct ExternalSubmissionRecord {
  id : String
  grant_id : String
  case_id : String
  submitter_name : String
  submission_type : String
  title : String
  content : String
  file_key : String
  file_name : String
  file_size : Int64
  sha256_hash : String
  created_at : String
}

///|
pub fn ExternalSubmissionRecord::to_json(
  self : ExternalSubmissionRecord,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["grantId"] = Json::string(self.grant_id)
  m["caseId"] = Json::string(self.case_id)
  m["submitterName"] = Json::string(self.submitter_name)
  m["submissionType"] = Json::string(self.submission_type)
  m["title"] = Json::string(self.title)
  m["content"] = Json::string(self.content)
  m["fileKey"] = Json::string(self.file_key)
  m["fileName"] = Json::string(self.file_name)
  m["fileSize"] = Json::number(self.file_size.to_double())
  m["sha256Hash"] = Json::string(self.sha256_hash)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct CaseEventRecord {
  id : String
  case_id : String
  event_type : String
  actor_userid : Int32
  actor_name : String
  actor_role : String
  summary : String
  payload_json : String
  is_preservation_event : Bool
  created_at : String
}

///|
pub fn CaseEventRecord::to_json(self : CaseEventRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseId"] = Json::string(self.case_id)
  m["eventType"] = Json::string(self.event_type)
  m["actorUserid"] = Json::number(self.actor_userid.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["actorRole"] = Json::string(self.actor_role)
  m["summary"] = Json::string(self.summary)
  m["payloadJson"] = Json::string(self.payload_json)
  m["isPreservationEvent"] = Json::boolean(self.is_preservation_event)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct AttachmentRecord {
  file_key : String
  sha256_hash : String
  storage_path : String
  original_name : String
  mime_type : String
  size_bytes : Int64
  case_id : String
  entity_type : String
  entity_id : String
  privilege_level : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn AttachmentRecord::to_json(self : AttachmentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["fileKey"] = Json::string(self.file_key)
  m["sha256Hash"] = Json::string(self.sha256_hash)
  m["originalName"] = Json::string(self.original_name)
  m["mimeType"] = Json::string(self.mime_type)
  m["sizeBytes"] = Json::number(self.size_bytes.to_double())
  m["caseId"] = Json::string(self.case_id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["privilegeLevel"] = Json::string(self.privilege_level)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct SavedViewRecord {
  id : String
  userid : Int32
  name : String
  filters_json : String
  is_shared : Bool
  created_at : String
}

///|
pub fn SavedViewRecord::to_json(self : SavedViewRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["userid"] = Json::number(self.userid.to_double())
  m["name"] = Json::string(self.name)
  let parsed = @json.parse(self.filters_json) catch { _ => Json::object(Map([])) }
  m["filters"] = parsed
  m["isShared"] = Json::boolean(self.is_shared)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct OutboxRecord {
  id : String
  dedup_key : String
  case_id : String
  target_userid : Int32
  channel : String
  title : String
  body : String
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
  m["dedupKey"] = Json::string(self.dedup_key)
  m["caseId"] = Json::string(self.case_id)
  m["targetUserid"] = Json::number(self.target_userid.to_double())
  m["channel"] = Json::string(self.channel)
  m["title"] = Json::string(self.title)
  m["body"] = Json::string(self.body)
  m["status"] = Json::string(self.status)
  m["attempts"] = Json::number(self.attempts.to_double())
  m["lastError"] = Json::string(self.last_error)
  m["createdAt"] = Json::string(self.created_at)
  m["sentAt"] = Json::string(self.sent_at)
  Json::object(m)
}

///|
pub(all) struct RoleBindingRecord {
  id : String
  userid : Int32
  user_name : String
  role : String
  can_export_privileged : Bool
  can_share_external : Bool
  is_active : Bool
  created_at : String
}

///|
pub fn RoleBindingRecord::to_json(self : RoleBindingRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["userid"] = Json::number(self.userid.to_double())
  m["userName"] = Json::string(self.user_name)
  m["role"] = Json::string(self.role)
  m["canExportPrivileged"] = Json::boolean(self.can_export_privileged)
  m["canShareExternal"] = Json::boolean(self.can_share_external)
  m["isActive"] = Json::boolean(self.is_active)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct HolidayRecord {
  calendar_code : String
  holiday_date : String
  name : String
}

///|
pub fn HolidayRecord::to_json(self : HolidayRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["calendarCode"] = Json::string(self.calendar_code)
  m["holidayDate"] = Json::string(self.holiday_date)
  m["name"] = Json::string(self.name)
  Json::object(m)
}

///|
pub(all) struct ClosingChecklistItem {
  key : String
  label : String
  passed : Bool
  detail : String
}

///|
pub fn ClosingChecklistItem::to_json(self : ClosingChecklistItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["key"] = Json::string(self.key)
  m["label"] = Json::string(self.label)
  m["passed"] = Json::boolean(self.passed)
  m["detail"] = Json::string(self.detail)
  Json::object(m)
}

///|
pub(all) struct ClosingChecklist {
  can_close : Bool
  items : Array[ClosingChecklistItem]
}

///|
pub fn ClosingChecklist::to_json(self : ClosingChecklist) -> Json {
  let m : Map[String, Json] = Map([])
  m["canClose"] = Json::boolean(self.can_close)
  m["items"] = Json::array(self.items.map(fn(it) { it.to_json() }))
  Json::object(m)
}

///|
/// JSON extraction helpers
pub fn json_str(
  obj : Map[String, Json],
  key : String,
  fallback : String,
) -> String {
  match obj.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => fallback
  }
}

///|
pub fn json_int(
  obj : Map[String, Json],
  key : String,
  fallback : Int32,
) -> Int32 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_i64(
  obj : Map[String, Json],
  key : String,
  fallback : Int64,
) -> Int64 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_bool(
  obj : Map[String, Json],
  key : String,
  fallback : Bool,
) -> Bool {
  match obj.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
    _ => fallback
  }
}

///|
pub fn json_str_array(obj : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  if obj.get(key) is Some(Array(arr)) {
    for item in arr {
      if item is String(s) {
        let t = s.trim().to_owned()
        if t != "" {
          out.push(t)
        }
      }
    }
  }
  out
}

///|
pub fn parse_str_array_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for item in arr {
      if item is String(s) && s != "" {
        out.push(s)
      }
    }
  }
  out
}

///|
pub fn encode_str_array_json(items : Array[String]) -> String {
  Json::array(items.map(fn(s) { Json::string(s) })).stringify()
}

///|
/// Formula-injection neutralization for CSV exports (OWASP / Batch 15 contract).
pub fn safe_csv_cell(raw : String) -> String {
  let s = raw
  let neutralized = if s.length() > 0 {
    let first = s[0]
    if first == '=' || first == '+' || first == '-' || first == '@' ||
      first == '\t' || first == '\r' {
      "'" + s
    } else {
      s
    }
  } else {
    s
  }
  @plugin_kit.csv_escape(neutralized)
}
