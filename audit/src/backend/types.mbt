///|
/// Core domain types, JSON helpers, and permission primitives for Internal Audit.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_WORKSPACE_ID : String = "ws-hailan"

///|
pub const DEFAULT_BOT_NAME : String = "内审助手"

///|
pub const SAMPLING_ALGORITHM_VERSION : String = "SPLITMIX64-v1"

///|
pub const WORKSPACE_QUOTA_BYTES : Int64 = 2_147_483_648L // 2 GB

///|
pub const MAX_SINGLE_UPLOAD_BYTES : Int32 = 20_971_520 // 20 MB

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
  lead_user_ids : Array[Int32]
  reviewer_user_ids : Array[Int32]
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
  workspace_id : String
  domain_id : String
  is_admin : Bool
  is_head : Bool
  is_lead : Bool
  is_auditor : Bool
  is_reviewer : Bool
  is_risk_acceptor : Bool
  is_auditee : Bool
  active : Bool
}

///|
pub fn AuthUser::can_manage_settings(self : AuthUser) -> Bool {
  self.active && (self.is_admin || self.is_head)
}

///|
pub fn AuthUser::can_access_audit_workspace(self : AuthUser) -> Bool {
  self.active &&
  (self.is_head || self.is_lead || self.is_auditor || self.is_reviewer ||
  self.is_risk_acceptor)
}

///|
pub fn AuthUser::can_approve_project(self : AuthUser) -> Bool {
  self.active && self.is_head
}

///|
pub fn AuthUser::can_lead_project(self : AuthUser) -> Bool {
  self.active && (self.is_head || self.is_lead)
}

///|
pub fn AuthUser::can_perform_workpaper(self : AuthUser) -> Bool {
  self.active && (self.is_head || self.is_lead || self.is_auditor)
}

///|
pub fn AuthUser::can_review(self : AuthUser) -> Bool {
  self.active && (self.is_head || self.is_reviewer)
}

///|
pub fn AuthUser::can_accept_risk(self : AuthUser) -> Bool {
  self.active && (self.is_head || self.is_risk_acceptor)
}

///|
pub fn AuthUser::is_auditee_only(self : AuthUser) -> Bool {
  self.active && !self.can_access_audit_workspace() && self.is_auditee
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["workspaceId"] = Json::string(self.workspace_id)
  m["domainId"] = Json::string(self.domain_id)
  m["isAdmin"] = Json::boolean(self.is_admin)
  m["isHead"] = Json::boolean(self.is_head)
  m["isLead"] = Json::boolean(self.is_lead)
  m["isAuditor"] = Json::boolean(self.is_auditor)
  m["isReviewer"] = Json::boolean(self.is_reviewer)
  m["isRiskAcceptor"] = Json::boolean(self.is_risk_acceptor)
  m["isAuditee"] = Json::boolean(self.is_auditee)
  m["active"] = Json::boolean(self.active)
  m["auditeeOnly"] = Json::boolean(self.is_auditee_only())
  let roles : Array[Json] = []
  if self.is_admin {
    roles.push(Json::string("audit_admin"))
  }
  if self.is_head {
    roles.push(Json::string("audit_head"))
  }
  if self.is_lead {
    roles.push(Json::string("lead_auditor"))
  }
  if self.is_auditor {
    roles.push(Json::string("auditor"))
  }
  if self.is_reviewer {
    roles.push(Json::string("reviewer"))
  }
  if self.is_risk_acceptor {
    roles.push(Json::string("risk_acceptor"))
  }
  if self.is_auditee {
    roles.push(Json::string("auditee"))
  }
  m["roles"] = Json::array(roles)
  Json::object(m)
}

///|
pub(all) struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
pub(all) struct DepartmentLite {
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
pub(all) struct RoleBindingRecord {
  id : String
  workspace_id : String
  domain_id : String
  userid : Int32
  nickname : String
  role : String
  active : Bool
  created_at : String
}

///|
pub fn RoleBindingRecord::to_json(self : RoleBindingRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["workspaceId"] = Json::string(self.workspace_id)
  m["domainId"] = Json::string(self.domain_id)
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["role"] = Json::string(self.role)
  m["active"] = Json::boolean(self.active)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct OutboxRecord {
  id : String
  target_userid : Int32
  title : String
  body : String
  link_query : String
  status : String
  attempts : Int32
  last_error : String
  created_at : String
}

///|
pub(all) struct AuditPlanRecord {
  id : String
  workspace_id : String
  domain_id : String
  year : Int32
  title : String
  owner_id : Int32
  owner_name : String
  status : String
  budget_hours : Int32
  original_end_date : String
  current_end_date : String
  adjustment_reason : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn AuditPlanRecord::to_json(self : AuditPlanRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["workspaceId"] = Json::string(self.workspace_id)
  m["domainId"] = Json::string(self.domain_id)
  m["year"] = Json::number(self.year.to_double())
  m["title"] = Json::string(self.title)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["status"] = Json::string(self.status)
  m["budgetHours"] = Json::number(self.budget_hours.to_double())
  m["originalEndDate"] = Json::string(self.original_end_date)
  m["currentEndDate"] = Json::string(self.current_end_date)
  m["adjustmentReason"] = Json::string(self.adjustment_reason)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct AuditProjectRecord {
  id : String
  workspace_id : String
  domain_id : String
  plan_id : String
  code : String
  name : String
  theme : String
  department : String
  risk_level : String
  scope_json : String
  conflict_user_ids_json : String
  budget_hours : Int32
  lead_id : Int32
  lead_name : String
  reviewer_id : Int32
  reviewer_name : String
  original_due_date : String
  due_date : String
  status : String
  abort_reason : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn AuditProjectRecord::to_json(
  self : AuditProjectRecord,
  allowed_actions~ : Array[String] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["workspaceId"] = Json::string(self.workspace_id)
  m["domainId"] = Json::string(self.domain_id)
  m["planId"] = Json::string(self.plan_id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["theme"] = Json::string(self.theme)
  m["department"] = Json::string(self.department)
  m["riskLevel"] = Json::string(self.risk_level)
  m["scope"] = parse_json_or_object(self.scope_json)
  m["conflictUserIds"] = parse_json_or_array(self.conflict_user_ids_json)
  m["budgetHours"] = Json::number(self.budget_hours.to_double())
  m["leadId"] = Json::number(self.lead_id.to_double())
  m["leadName"] = Json::string(self.lead_name)
  m["reviewerId"] = Json::number(self.reviewer_id.to_double())
  m["reviewerName"] = Json::string(self.reviewer_name)
  m["originalDueDate"] = Json::string(self.original_due_date)
  m["dueDate"] = Json::string(self.due_date)
  m["status"] = Json::string(self.status)
  m["abortReason"] = Json::string(self.abort_reason)
  m["version"] = Json::number(self.row_version.to_double())
  m["allowedActions"] = Json::array(
    allowed_actions.map(fn(a) { Json::string(a) }),
  )
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct ProgramVersionRecord {
  id : String
  project_id : String
  version_no : Int32
  title : String
  criteria_json : String
  frozen_at : String
  frozen_by : Int32
  created_at : String
}

///|
pub fn ProgramVersionRecord::to_json(self : ProgramVersionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["versionNo"] = Json::number(self.version_no.to_double())
  m["title"] = Json::string(self.title)
  m["criteria"] = parse_json_or_array(self.criteria_json)
  m["frozenAt"] = Json::string(self.frozen_at)
  m["frozenBy"] = Json::number(self.frozen_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct PopulationRecord {
  id : String
  project_id : String
  version_no : Int32
  name : String
  row_count : Int32
  totals_by_currency_json : String
  total_minor : Int64
  currency : String
  digest : String
  created_by : Int32
  created_at : String
}

///|
pub fn PopulationRecord::to_json(self : PopulationRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["versionNo"] = Json::number(self.version_no.to_double())
  m["name"] = Json::string(self.name)
  m["rowCount"] = Json::number(self.row_count.to_double())
  m["totalsByCurrency"] = parse_json_or_object(self.totals_by_currency_json)
  m["totalMinor"] = Json::number(self.total_minor.to_double())
  m["currency"] = Json::string(self.currency)
  m["digest"] = Json::string(self.digest)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct PopulationRowRecord {
  id : String
  population_id : String
  source_key : String
  amount_minor : Int64
  currency : String
  stratum : String
  payload_json : String
}

///|
pub fn PopulationRowRecord::to_json(self : PopulationRowRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["populationId"] = Json::string(self.population_id)
  m["sourceKey"] = Json::string(self.source_key)
  m["amountMinor"] = Json::number(self.amount_minor.to_double())
  m["currency"] = Json::string(self.currency)
  m["stratum"] = Json::string(self.stratum)
  m["payload"] = parse_json_or_object(self.payload_json)
  Json::object(m)
}

///|
pub(all) struct SampleSetRecord {
  id : String
  project_id : String
  population_id : String
  population_version_no : Int32
  method : String
  seed : Int64
  algorithm_version : String
  selected_count : Int32
  strata_json : String
  justification : String
  frozen_by : Int32
  frozen_at : String
}

///|
pub fn SampleSetRecord::to_json(
  self : SampleSetRecord,
  items~ : Array[SampleItemRecord] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["populationId"] = Json::string(self.population_id)
  m["populationVersionNo"] = Json::number(self.population_version_no.to_double())
  m["method"] = Json::string(self.method)
  m["seed"] = Json::number(self.seed.to_double())
  m["algorithmVersion"] = Json::string(self.algorithm_version)
  m["selectedCount"] = Json::number(self.selected_count.to_double())
  m["strata"] = parse_json_or_object(self.strata_json)
  m["justification"] = Json::string(self.justification)
  m["frozenBy"] = Json::number(self.frozen_by.to_double())
  m["frozenAt"] = Json::string(self.frozen_at)
  m["items"] = Json::array(items.map(fn(it) { it.to_json() }))
  Json::object(m)
}

///|
pub(all) struct SampleItemRecord {
  id : String
  set_id : String
  row_id : String
  source_key : String
  amount_minor : Int64
  currency : String
  stratum : String
  selection_reason : String
  payload_json : String
}

///|
pub fn SampleItemRecord::to_json(self : SampleItemRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["setId"] = Json::string(self.set_id)
  m["rowId"] = Json::string(self.row_id)
  m["sourceKey"] = Json::string(self.source_key)
  m["amountMinor"] = Json::number(self.amount_minor.to_double())
  m["currency"] = Json::string(self.currency)
  m["stratum"] = Json::string(self.stratum)
  m["selectionReason"] = Json::string(self.selection_reason)
  m["payload"] = parse_json_or_object(self.payload_json)
  Json::object(m)
}

///|
pub(all) struct EvidenceRequestRecord {
  id : String
  project_id : String
  project_code : String
  project_name : String
  sample_id : String
  sample_source_key : String
  title : String
  description : String
  assignee_id : Int32
  assignee_name : String
  due_date : String
  status : String
  return_reason : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn EvidenceRequestRecord::to_json(
  self : EvidenceRequestRecord,
  items~ : Array[EvidenceItemRecord] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["projectCode"] = Json::string(self.project_code)
  m["projectName"] = Json::string(self.project_name)
  m["sampleId"] = Json::string(self.sample_id)
  m["sampleSourceKey"] = Json::string(self.sample_source_key)
  m["title"] = Json::string(self.title)
  m["description"] = Json::string(self.description)
  m["assigneeId"] = Json::number(self.assignee_id.to_double())
  m["assigneeName"] = Json::string(self.assignee_name)
  m["dueDate"] = Json::string(self.due_date)
  m["status"] = Json::string(self.status)
  m["returnReason"] = Json::string(self.return_reason)
  m["version"] = Json::number(self.row_version.to_double())
  m["items"] = Json::array(items.map(fn(it) { it.to_json() }))
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct EvidenceItemRecord {
  id : String
  request_id : String
  revision_no : Int32
  file_id : String
  filename : String
  size_bytes : Int64
  sha256 : String
  classification : String
  note : String
  submitted_by : Int32
  submitted_by_name : String
  created_at : String
}

///|
pub fn EvidenceItemRecord::to_json(self : EvidenceItemRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["requestId"] = Json::string(self.request_id)
  m["revisionNo"] = Json::number(self.revision_no.to_double())
  m["fileId"] = Json::string(self.file_id)
  m["filename"] = Json::string(self.filename)
  m["sizeBytes"] = Json::number(self.size_bytes.to_double())
  m["sha256"] = Json::string(self.sha256)
  m["classification"] = Json::string(self.classification)
  m["note"] = Json::string(self.note)
  m["submittedBy"] = Json::number(self.submitted_by.to_double())
  m["submittedByName"] = Json::string(self.submitted_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct WorkpaperRecord {
  id : String
  project_id : String
  program_version_id : String
  sample_id : String
  sample_source_key : String
  ref_code : String
  title : String
  procedure_text : String
  expected_result : String
  execution_notes : String
  conclusion : String
  status : String
  revision_no : Int32
  performer_id : Int32
  performer_name : String
  reviewer_id : Int32
  reviewer_name : String
  review_note : String
  locked_evidence_json : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn WorkpaperRecord::to_json(
  self : WorkpaperRecord,
  allowed_actions~ : Array[String] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["programVersionId"] = Json::string(self.program_version_id)
  m["sampleId"] = Json::string(self.sample_id)
  m["sampleSourceKey"] = Json::string(self.sample_source_key)
  m["refCode"] = Json::string(self.ref_code)
  m["title"] = Json::string(self.title)
  m["procedureText"] = Json::string(self.procedure_text)
  m["expectedResult"] = Json::string(self.expected_result)
  m["executionNotes"] = Json::string(self.execution_notes)
  m["conclusion"] = Json::string(self.conclusion)
  m["status"] = Json::string(self.status)
  m["revisionNo"] = Json::number(self.revision_no.to_double())
  m["performerId"] = Json::number(self.performer_id.to_double())
  m["performerName"] = Json::string(self.performer_name)
  m["reviewerId"] = Json::number(self.reviewer_id.to_double())
  m["reviewerName"] = Json::string(self.reviewer_name)
  m["reviewNote"] = Json::string(self.review_note)
  m["lockedEvidence"] = parse_json_or_array(self.locked_evidence_json)
  m["version"] = Json::number(self.row_version.to_double())
  m["allowedActions"] = Json::array(
    allowed_actions.map(fn(a) { Json::string(a) }),
  )
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct FindingRecord {
  id : String
  project_id : String
  project_code : String
  project_name : String
  workpaper_id : String
  sample_id : String
  sample_source_key : String
  code : String
  title : String
  facts : String
  criteria : String
  impact : String
  recommendation : String
  severity : String
  fact_status : String
  status : String
  auditee_id : Int32
  auditee_name : String
  risk_accepted : Bool
  risk_acceptance_id : String
  closed_at : String
  reopen_count : Int32
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn FindingRecord::to_json(
  self : FindingRecord,
  responses~ : Array[FindingResponseRecord] = [],
  actions~ : Array[ActionRecord] = [],
  reopens~ : Array[FindingReopenRecord] = [],
  risk_acceptance~ : RiskAcceptanceRecord? = None,
  allowed_actions~ : Array[String] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["projectCode"] = Json::string(self.project_code)
  m["projectName"] = Json::string(self.project_name)
  m["workpaperId"] = Json::string(self.workpaper_id)
  m["sampleId"] = Json::string(self.sample_id)
  m["sampleSourceKey"] = Json::string(self.sample_source_key)
  m["code"] = Json::string(self.code)
  m["title"] = Json::string(self.title)
  m["facts"] = Json::string(self.facts)
  m["criteria"] = Json::string(self.criteria)
  m["impact"] = Json::string(self.impact)
  m["recommendation"] = Json::string(self.recommendation)
  m["severity"] = Json::string(self.severity)
  m["factStatus"] = Json::string(self.fact_status)
  m["status"] = Json::string(self.status)
  m["auditeeId"] = Json::number(self.auditee_id.to_double())
  m["auditeeName"] = Json::string(self.auditee_name)
  m["riskAccepted"] = Json::boolean(self.risk_accepted)
  m["riskAcceptanceId"] = Json::string(self.risk_acceptance_id)
  m["closedAt"] = Json::string(self.closed_at)
  m["reopenCount"] = Json::number(self.reopen_count.to_double())
  m["version"] = Json::number(self.row_version.to_double())
  m["responses"] = Json::array(responses.map(fn(r) { r.to_json() }))
  m["actions"] = Json::array(actions.map(fn(a) { a.to_json() }))
  m["reopens"] = Json::array(reopens.map(fn(r) { r.to_json() }))
  match risk_acceptance {
    Some(ra) => m["riskAcceptance"] = ra.to_json()
    None => m["riskAcceptance"] = Json::null()
  }
  m["allowedActions"] = Json::array(
    allowed_actions.map(fn(a) { Json::string(a) }),
  )
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct FindingResponseRecord {
  id : String
  finding_id : String
  author_id : Int32
  author_name : String
  kind : String
  text : String
  revision_no : Int32
  created_at : String
}

///|
pub fn FindingResponseRecord::to_json(self : FindingResponseRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["findingId"] = Json::string(self.finding_id)
  m["authorId"] = Json::number(self.author_id.to_double())
  m["authorName"] = Json::string(self.author_name)
  m["kind"] = Json::string(self.kind)
  m["text"] = Json::string(self.text)
  m["revisionNo"] = Json::number(self.revision_no.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct ActionRecord {
  id : String
  finding_id : String
  project_id : String
  title : String
  action_type : String
  owner_id : Int32
  owner_name : String
  original_due : String
  current_due : String
  status : String
  completion_note : String
  evidence_file_id : String
  submitted_at : String
  verified_at : String
  verified_by : Int32
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ActionRecord::to_json(
  self : ActionRecord,
  extensions~ : Array[ActionExtensionRecord] = [],
  verifications~ : Array[VerificationRecord] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["findingId"] = Json::string(self.finding_id)
  m["projectId"] = Json::string(self.project_id)
  m["title"] = Json::string(self.title)
  m["actionType"] = Json::string(self.action_type)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["originalDue"] = Json::string(self.original_due)
  m["currentDue"] = Json::string(self.current_due)
  m["extended"] = Json::boolean(self.current_due != self.original_due)
  m["status"] = Json::string(self.status)
  m["completionNote"] = Json::string(self.completion_note)
  m["evidenceFileId"] = Json::string(self.evidence_file_id)
  m["submittedAt"] = Json::string(self.submitted_at)
  m["verifiedAt"] = Json::string(self.verified_at)
  m["verifiedBy"] = Json::number(self.verified_by.to_double())
  m["version"] = Json::number(self.row_version.to_double())
  m["extensions"] = Json::array(extensions.map(fn(e) { e.to_json() }))
  m["verifications"] = Json::array(verifications.map(fn(v) { v.to_json() }))
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct ActionExtensionRecord {
  id : String
  action_id : String
  previous_due : String
  new_due : String
  reason : String
  approved_by : Int32
  approved_by_name : String
  created_at : String
}

///|
pub fn ActionExtensionRecord::to_json(self : ActionExtensionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["actionId"] = Json::string(self.action_id)
  m["previousDue"] = Json::string(self.previous_due)
  m["newDue"] = Json::string(self.new_due)
  m["reason"] = Json::string(self.reason)
  m["approvedBy"] = Json::number(self.approved_by.to_double())
  m["approvedByName"] = Json::string(self.approved_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct VerificationRecord {
  id : String
  action_id : String
  verifier_id : Int32
  verifier_name : String
  result : String
  note : String
  evidence_id : String
  created_at : String
}

///|
pub fn VerificationRecord::to_json(self : VerificationRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["actionId"] = Json::string(self.action_id)
  m["verifierId"] = Json::number(self.verifier_id.to_double())
  m["verifierName"] = Json::string(self.verifier_name)
  m["result"] = Json::string(self.result)
  m["note"] = Json::string(self.note)
  m["evidenceId"] = Json::string(self.evidence_id)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct RiskAcceptanceRecord {
  id : String
  finding_id : String
  approver_id : Int32
  approver_name : String
  reason : String
  expires_on : String
  status : String
  created_at : String
}

///|
pub fn RiskAcceptanceRecord::to_json(self : RiskAcceptanceRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["findingId"] = Json::string(self.finding_id)
  m["approverId"] = Json::number(self.approver_id.to_double())
  m["approverName"] = Json::string(self.approver_name)
  m["reason"] = Json::string(self.reason)
  m["expiresOn"] = Json::string(self.expires_on)
  m["status"] = Json::string(self.status)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct FindingReopenRecord {
  id : String
  finding_id : String
  reason : String
  evidence_id : String
  actor_id : Int32
  actor_name : String
  prior_conclusion : String
  created_at : String
}

///|
pub fn FindingReopenRecord::to_json(self : FindingReopenRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["findingId"] = Json::string(self.finding_id)
  m["reason"] = Json::string(self.reason)
  m["evidenceId"] = Json::string(self.evidence_id)
  m["actorId"] = Json::number(self.actor_id.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["priorConclusion"] = Json::string(self.prior_conclusion)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct ReportVersionRecord {
  id : String
  project_id : String
  version_no : Int32
  title : String
  scope_limitations : String
  management_response : String
  manifest_json : String
  status : String
  released_by : Int32
  released_by_name : String
  released_at : String
  created_at : String
}

///|
pub fn ReportVersionRecord::to_json(self : ReportVersionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["versionNo"] = Json::number(self.version_no.to_double())
  m["title"] = Json::string(self.title)
  m["scopeLimitations"] = Json::string(self.scope_limitations)
  m["managementResponse"] = Json::string(self.management_response)
  m["manifest"] = parse_json_or_object(self.manifest_json)
  m["status"] = Json::string(self.status)
  m["releasedBy"] = Json::number(self.released_by.to_double())
  m["releasedByName"] = Json::string(self.released_by_name)
  m["releasedAt"] = Json::string(self.released_at)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct FileRecord {
  id : String
  workspace_id : String
  domain_id : String
  storage_key : String
  filename : String
  mime_type : String
  size_bytes : Int64
  sha256 : String
  classification : String
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn FileRecord::to_json(self : FileRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["filename"] = Json::string(self.filename)
  m["mimeType"] = Json::string(self.mime_type)
  m["sizeBytes"] = Json::number(self.size_bytes.to_double())
  m["sha256"] = Json::string(self.sha256)
  m["classification"] = Json::string(self.classification)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["uploadedByName"] = Json::string(self.uploaded_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct AuditEventRecord {
  id : String
  entity_type : String
  entity_id : String
  actor_id : Int32
  actor_name : String
  action : String
  before_json : String
  after_json : String
  reason : String
  source : String
  request_id : String
  created_at : String
}

///|
pub fn AuditEventRecord::to_json(self : AuditEventRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["actorId"] = Json::number(self.actor_id.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["action"] = Json::string(self.action)
  m["before"] = parse_json_or_object(self.before_json)
  m["after"] = parse_json_or_object(self.after_json)
  m["reason"] = Json::string(self.reason)
  m["source"] = Json::string(self.source)
  m["requestId"] = Json::string(self.request_id)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct TemplateRecord {
  id : String
  code : String
  name : String
  kind : String
  latest_version_no : Int32
  content_json : String
  created_at : String
  updated_at : String
}

///|
pub fn TemplateRecord::to_json(self : TemplateRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["kind"] = Json::string(self.kind)
  m["latestVersionNo"] = Json::number(self.latest_version_no.to_double())
  m["content"] = parse_json_or_object(self.content_json)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct ImportRunRecord {
  id : String
  kind : String
  project_id : String
  status : String
  total_rows : Int32
  valid_rows : Int32
  error_rows : Int32
  committed_entity_id : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ImportRunRecord::to_json(
  self : ImportRunRecord,
  errors~ : Array[Json] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["kind"] = Json::string(self.kind)
  m["projectId"] = Json::string(self.project_id)
  m["status"] = Json::string(self.status)
  m["totalRows"] = Json::number(self.total_rows.to_double())
  m["validRows"] = Json::number(self.valid_rows.to_double())
  m["errorRows"] = Json::number(self.error_rows.to_double())
  m["committedEntityId"] = Json::string(self.committed_entity_id)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["errors"] = Json::array(errors)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct JobRecord {
  id : String
  kind : String
  status : String
  dedupe_key : String
  result_json : String
  error_msg : String
  attempts : Int32
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn JobRecord::to_json(self : JobRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["kind"] = Json::string(self.kind)
  m["status"] = Json::string(self.status)
  m["dedupeKey"] = Json::string(self.dedupe_key)
  m["result"] = parse_json_or_object(self.result_json)
  m["error"] = Json::string(self.error_msg)
  m["attempts"] = Json::number(self.attempts.to_double())
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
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
    Some(String(s)) => @string.parse_int(s) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_i64(m : Map[String, Json], key : String, fallback : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) => @string.parse_int64(s) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1"
    }
    _ => fallback
  }
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(items)) =>
      for it in items {
        match it {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          String(s) => {
            let v = @string.parse_int(s) catch { _ => 0 }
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
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for it in items {
        match it {
          String(s) => {
            let t = s.trim().to_owned()
            if t != "" && !out.contains(t) {
              out.push(t)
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
pub fn parse_json_or_object(raw : String) -> Json {
  let t = raw.trim().to_owned()
  if t == "" {
    return Json::object(Map([]))
  }
  @json.parse(t) catch { _ => Json::object(Map([])) }
}

///|
pub fn parse_json_or_array(raw : String) -> Json {
  let t = raw.trim().to_owned()
  if t == "" {
    return Json::array([])
  }
  @json.parse(t) catch { _ => Json::array([]) }
}

///|
pub fn parse_int_array_json(raw : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match parse_json_or_array(raw) {
    Array(items) =>
      for it in items {
        match it {
          Number(n, ..) => out.push(n.to_int())
          _ => ()
        }
      }
    _ => ()
  }
  out
}
