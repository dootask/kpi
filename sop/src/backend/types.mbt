///|
/// Core domain types, JSON helpers, and permission primitives for Standard Operating Procedures (SOP).

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_WORKSPACE_ID : String = "ws-qinghe"

///|
pub const DEFAULT_DOMAIN_ID : String = "site-hq"

///|
pub const DEFAULT_BOT_NAME : String = "作业手册助手"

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
  owner_user_ids : Array[Int32]
  publisher_user_ids : Array[Int32]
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
  is_owner : Bool
  is_publisher : Bool
  is_reviewer : Bool
  is_executor : Bool
  active : Bool
}

///|
pub fn AuthUser::can_manage_settings(self : AuthUser) -> Bool {
  self.active && (self.is_admin || self.is_owner)
}

///|
pub fn AuthUser::can_author_sop(self : AuthUser) -> Bool {
  self.active && (self.is_owner || self.is_publisher)
}

///|
pub fn AuthUser::can_publish_sop(self : AuthUser) -> Bool {
  self.active && self.is_publisher
}

///|
pub fn AuthUser::can_review_sop(self : AuthUser) -> Bool {
  self.active && (self.is_reviewer || self.is_publisher || self.is_owner)
}

///|
pub fn AuthUser::can_manage_roles(self : AuthUser) -> Bool {
  self.active && (self.is_admin || self.is_owner)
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
  m["isOwner"] = Json::boolean(self.is_owner)
  m["isPublisher"] = Json::boolean(self.is_publisher)
  m["isReviewer"] = Json::boolean(self.is_reviewer)
  m["isExecutor"] = Json::boolean(self.is_executor)
  m["active"] = Json::boolean(self.active)
  let roles : Array[Json] = []
  if self.is_admin {
    roles.push(Json::string("sop_admin"))
  }
  if self.is_owner {
    roles.push(Json::string("procedure_owner"))
  }
  if self.is_publisher {
    roles.push(Json::string("version_publisher"))
  }
  if self.is_reviewer {
    roles.push(Json::string("observation_reviewer"))
  }
  if self.is_executor {
    roles.push(Json::string("role_executor"))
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
pub(all) struct SiteRecord {
  id : String
  workspace_id : String
  code : String
  name : String
  timezone : String
  status : String
}

///|
pub fn SiteRecord::to_json(self : SiteRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["timezone"] = Json::string(self.timezone)
  m["status"] = Json::string(self.status)
  Json::object(m)
}

///|
pub(all) struct ProcedureRecord {
  id : String
  workspace_id : String
  domain_id : String
  code : String
  title : String
  category : String
  description : String
  wiki_ref : String
  owner_id : Int32
  owner_name : String
  status : String
  current_version_id : String
  current_version_no : Int32
  latest_version_id : String
  latest_version_no : Int32
  latest_version_status : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ProcedureRecord::to_json(
  self : ProcedureRecord,
  allowed_actions~ : Array[String] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["workspaceId"] = Json::string(self.workspace_id)
  m["domainId"] = Json::string(self.domain_id)
  m["code"] = Json::string(self.code)
  m["title"] = Json::string(self.title)
  m["category"] = Json::string(self.category)
  m["description"] = Json::string(self.description)
  m["wikiRef"] = Json::string(self.wiki_ref)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["status"] = Json::string(self.status)
  m["currentVersionId"] = Json::string(self.current_version_id)
  m["currentVersionNo"] = Json::number(self.current_version_no.to_double())
  m["latestVersionId"] = Json::string(self.latest_version_id)
  m["latestVersionNo"] = Json::number(self.latest_version_no.to_double())
  m["latestVersionStatus"] = Json::string(self.latest_version_status)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["allowedActions"] = Json::array(allowed_actions.map(Json::string))
  Json::object(m)
}

///|
pub(all) struct ProcedureVersionRecord {
  id : String
  workspace_id : String
  domain_id : String
  procedure_id : String
  procedure_code : String
  procedure_title : String
  version_no : Int32
  revision_no : Int32
  author_id : Int32
  author_name : String
  reviewer_id : Int32
  reviewer_name : String
  review_note : String
  change_level : String // initial | minor | major
  change_summary : String
  requires_reack : Bool
  effective_at : String
  withdrawn_at : String
  withdraw_reason : String
  replacement_note : String
  status : String // draft | in_review | approved | scheduled | effective | superseded | withdrawn
  content_digest : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ProcedureVersionRecord::to_json(
  self : ProcedureVersionRecord,
  allowed_actions~ : Array[String] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["procedureId"] = Json::string(self.procedure_id)
  m["procedureCode"] = Json::string(self.procedure_code)
  m["procedureTitle"] = Json::string(self.procedure_title)
  m["versionNo"] = Json::number(self.version_no.to_double())
  m["revisionNo"] = Json::number(self.revision_no.to_double())
  m["authorId"] = Json::number(self.author_id.to_double())
  m["authorName"] = Json::string(self.author_name)
  m["reviewerId"] = Json::number(self.reviewer_id.to_double())
  m["reviewerName"] = Json::string(self.reviewer_name)
  m["reviewNote"] = Json::string(self.review_note)
  m["changeLevel"] = Json::string(self.change_level)
  m["changeSummary"] = Json::string(self.change_summary)
  m["requiresReack"] = Json::boolean(self.requires_reack)
  m["effectiveAt"] = Json::string(self.effective_at)
  m["withdrawnAt"] = Json::string(self.withdrawn_at)
  m["withdrawReason"] = Json::string(self.withdraw_reason)
  m["replacementNote"] = Json::string(self.replacement_note)
  m["status"] = Json::string(self.status)
  m["contentDigest"] = Json::string(self.content_digest)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["allowedActions"] = Json::array(allowed_actions.map(Json::string))
  Json::object(m)
}

///|
pub(all) struct StepInput {
  step_key : String
  position : Int32
  title : String
  role_key : String
  reviewer_role_key : String
  instructions : String
  wiki_ref : String
  image_url : String
  critical : Bool
  form_schema : String
  signoff_mode : String
  expected_minutes : Int32
}

///|
pub(all) struct StepEdgeInput {
  from_key : String
  to_key : String
  condition_json : String
  label : String
}

///|
pub(all) struct StepRecord {
  id : String
  version_id : String
  step_key : String
  position : Int32
  title : String
  role_key : String
  reviewer_role_key : String
  instructions : String
  wiki_ref : String
  image_url : String
  critical : Bool
  form_schema : String
  signoff_mode : String // single | dual
  expected_minutes : Int32
}

///|
pub fn StepRecord::to_json(self : StepRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["versionId"] = Json::string(self.version_id)
  m["stepKey"] = Json::string(self.step_key)
  m["position"] = Json::number(self.position.to_double())
  m["title"] = Json::string(self.title)
  m["roleKey"] = Json::string(self.role_key)
  m["reviewerRoleKey"] = Json::string(self.reviewer_role_key)
  m["instructions"] = Json::string(self.instructions)
  m["wikiRef"] = Json::string(self.wiki_ref)
  m["imageUrl"] = Json::string(self.image_url)
  m["critical"] = Json::boolean(self.critical)
  m["formSchema"] = @json.parse(self.form_schema) catch {
    _ => Json::object(Map([]))
  }
  m["formSchemaRaw"] = Json::string(self.form_schema)
  m["signoffMode"] = Json::string(self.signoff_mode)
  m["expectedMinutes"] = Json::number(self.expected_minutes.to_double())
  Json::object(m)
}

///|
pub(all) struct StepEdgeRecord {
  id : String
  version_id : String
  from_key : String
  to_key : String
  condition_json : String
  label : String
}

///|
pub fn StepEdgeRecord::to_json(self : StepEdgeRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["versionId"] = Json::string(self.version_id)
  m["fromKey"] = Json::string(self.from_key)
  m["toKey"] = Json::string(self.to_key)
  m["condition"] = @json.parse(self.condition_json) catch {
    _ => Json::object(Map([]))
  }
  m["conditionJson"] = Json::string(self.condition_json)
  m["label"] = Json::string(self.label)
  Json::object(m)
}

///|
pub(all) struct RoleAssignmentRecord {
  id : String
  workspace_id : String
  domain_id : String
  site_id : String
  site_name : String
  role_key : String
  role_label : String
  user_id : Int32
  user_name : String
  valid_from : String
  valid_to : String
  active : Bool
  is_delegate : Bool
  created_at : String
}

///|
pub fn RoleAssignmentRecord::to_json(self : RoleAssignmentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["siteId"] = Json::string(self.site_id)
  m["siteName"] = Json::string(self.site_name)
  m["roleKey"] = Json::string(self.role_key)
  m["roleLabel"] = Json::string(self.role_label)
  m["userId"] = Json::number(self.user_id.to_double())
  m["userName"] = Json::string(self.user_name)
  m["validFrom"] = Json::string(self.valid_from)
  m["validTo"] = Json::string(self.valid_to)
  m["active"] = Json::boolean(self.active)
  m["isDelegate"] = Json::boolean(self.is_delegate)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct AckRequirementRecord {
  id : String
  workspace_id : String
  domain_id : String
  version_id : String
  procedure_id : String
  procedure_code : String
  procedure_title : String
  version_no : Int32
  change_level : String
  change_summary : String
  content_digest : String
  site_id : String
  site_name : String
  user_id : Int32
  user_name : String
  role_key : String
  due_at : String
  status : String // pending | acknowledged | exempted | expired
  exempt_reason : String
  ack_at : String
  ack_actor_id : Int32
  row_version : Int32
}

///|
pub fn AckRequirementRecord::to_json(
  self : AckRequirementRecord,
  allowed_actions~ : Array[String] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["versionId"] = Json::string(self.version_id)
  m["procedureId"] = Json::string(self.procedure_id)
  m["procedureCode"] = Json::string(self.procedure_code)
  m["procedureTitle"] = Json::string(self.procedure_title)
  m["versionNo"] = Json::number(self.version_no.to_double())
  m["changeLevel"] = Json::string(self.change_level)
  m["changeSummary"] = Json::string(self.change_summary)
  m["contentDigest"] = Json::string(self.content_digest)
  m["siteId"] = Json::string(self.site_id)
  m["siteName"] = Json::string(self.site_name)
  m["userId"] = Json::number(self.user_id.to_double())
  m["userName"] = Json::string(self.user_name)
  m["roleKey"] = Json::string(self.role_key)
  m["dueAt"] = Json::string(self.due_at)
  m["status"] = Json::string(self.status)
  m["exemptReason"] = Json::string(self.exempt_reason)
  m["ackAt"] = Json::string(self.ack_at)
  m["ackActorId"] = Json::number(self.ack_actor_id.to_double())
  m["version"] = Json::number(self.row_version.to_double())
  m["allowedActions"] = Json::array(allowed_actions.map(Json::string))
  Json::object(m)
}

///|
pub(all) struct RunScheduleRecord {
  id : String
  workspace_id : String
  domain_id : String
  procedure_id : String
  procedure_code : String
  procedure_title : String
  site_id : String
  site_name : String
  timezone : String
  recurrence : String // daily | weekly | shift
  trigger_time : String
  owner_id : Int32
  owner_name : String
  next_at : String
  status : String // active | paused
  row_version : Int32
  created_at : String
}

///|
pub fn RunScheduleRecord::to_json(self : RunScheduleRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["procedureId"] = Json::string(self.procedure_id)
  m["procedureCode"] = Json::string(self.procedure_code)
  m["procedureTitle"] = Json::string(self.procedure_title)
  m["siteId"] = Json::string(self.site_id)
  m["siteName"] = Json::string(self.site_name)
  m["timezone"] = Json::string(self.timezone)
  m["recurrence"] = Json::string(self.recurrence)
  m["triggerTime"] = Json::string(self.trigger_time)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["nextAt"] = Json::string(self.next_at)
  m["status"] = Json::string(self.status)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct RunAssigneeRecord {
  id : String
  run_id : String
  role_key : String
  user_id : Int32
  user_name : String
  assignment_snapshot : String
  acked : Bool
}

///|
pub fn RunAssigneeRecord::to_json(self : RunAssigneeRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["runId"] = Json::string(self.run_id)
  m["roleKey"] = Json::string(self.role_key)
  m["userId"] = Json::number(self.user_id.to_double())
  m["userName"] = Json::string(self.user_name)
  m["assignmentSnapshot"] = Json::string(self.assignment_snapshot)
  m["acked"] = Json::boolean(self.acked)
  Json::object(m)
}

///|
pub(all) struct RunRecord {
  id : String
  workspace_id : String
  domain_id : String
  run_code : String
  procedure_id : String
  procedure_code : String
  procedure_title : String
  version_id : String
  version_no : Int32
  version_status : String
  site_id : String
  site_name : String
  timezone : String
  business_date : String
  schedule_id : String
  schedule_occurrence : String
  owner_id : Int32
  owner_name : String
  final_reviewer_id : Int32
  final_reviewer_name : String
  status : String // planned | ready | running | paused | awaiting_review | completed | cancelled | aborted
  pause_reason : String
  pause_owner_id : Int32
  pause_source : String // "" | exception | withdrawal | manual
  terminate_reason : String
  started_at : String
  completed_at : String
  due_at : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn RunRecord::to_json(
  self : RunRecord,
  allowed_actions~ : Array[String] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["runCode"] = Json::string(self.run_code)
  m["procedureId"] = Json::string(self.procedure_id)
  m["procedureCode"] = Json::string(self.procedure_code)
  m["procedureTitle"] = Json::string(self.procedure_title)
  m["versionId"] = Json::string(self.version_id)
  m["versionNo"] = Json::number(self.version_no.to_double())
  m["versionStatus"] = Json::string(self.version_status)
  m["siteId"] = Json::string(self.site_id)
  m["siteName"] = Json::string(self.site_name)
  m["timezone"] = Json::string(self.timezone)
  m["businessDate"] = Json::string(self.business_date)
  m["scheduleId"] = Json::string(self.schedule_id)
  m["scheduleOccurrence"] = Json::string(self.schedule_occurrence)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["finalReviewerId"] = Json::number(self.final_reviewer_id.to_double())
  m["finalReviewerName"] = Json::string(self.final_reviewer_name)
  m["status"] = Json::string(self.status)
  m["pauseReason"] = Json::string(self.pause_reason)
  m["pauseOwnerId"] = Json::number(self.pause_owner_id.to_double())
  m["pauseSource"] = Json::string(self.pause_source)
  m["terminateReason"] = Json::string(self.terminate_reason)
  m["startedAt"] = Json::string(self.started_at)
  m["completedAt"] = Json::string(self.completed_at)
  m["dueAt"] = Json::string(self.due_at)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["allowedActions"] = Json::array(allowed_actions.map(Json::string))
  Json::object(m)
}

///|
pub(all) struct StepRunRecord {
  id : String
  run_id : String
  step_key : String
  position : Int32
  title : String
  role_key : String
  reviewer_role_key : String
  instructions : String
  critical : Bool
  signoff_mode : String
  form_schema : String
  expected_minutes : Int32
  status : String // pending | available | in_progress | submitted | verified | skipped | not_applicable
  started_at : String
  completed_at : String
  executor_id : Int32
  executor_name : String
  values_json : String
  values_history_json : String
  condition_evidence : String
  skip_reason : String
  skip_approver_id : Int32
  row_version : Int32
}

///|
pub fn StepRunRecord::to_json(
  self : StepRunRecord,
  allowed_actions~ : Array[String] = [],
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["runId"] = Json::string(self.run_id)
  m["stepKey"] = Json::string(self.step_key)
  m["position"] = Json::number(self.position.to_double())
  m["title"] = Json::string(self.title)
  m["roleKey"] = Json::string(self.role_key)
  m["reviewerRoleKey"] = Json::string(self.reviewer_role_key)
  m["instructions"] = Json::string(self.instructions)
  m["critical"] = Json::boolean(self.critical)
  m["signoffMode"] = Json::string(self.signoff_mode)
  m["formSchema"] = @json.parse(self.form_schema) catch {
    _ => Json::object(Map([]))
  }
  m["expectedMinutes"] = Json::number(self.expected_minutes.to_double())
  m["status"] = Json::string(self.status)
  m["startedAt"] = Json::string(self.started_at)
  m["completedAt"] = Json::string(self.completed_at)
  m["executorId"] = Json::number(self.executor_id.to_double())
  m["executorName"] = Json::string(self.executor_name)
  m["values"] = @json.parse(self.values_json) catch {
    _ => Json::object(Map([]))
  }
  m["valuesHistory"] = @json.parse(self.values_history_json) catch {
    _ => Json::array([])
  }
  m["conditionEvidence"] = Json::string(self.condition_evidence)
  m["skipReason"] = Json::string(self.skip_reason)
  m["skipApproverId"] = Json::number(self.skip_approver_id.to_double())
  m["version"] = Json::number(self.row_version.to_double())
  m["allowedActions"] = Json::array(allowed_actions.map(Json::string))
  Json::object(m)
}

///|
pub(all) struct StepSignoffRecord {
  id : String
  step_run_id : String
  user_id : Int32
  user_name : String
  kind : String // executor | reviewer
  result : String // submitted | verified | returned
  note : String
  signed_at : String
}

///|
pub fn StepSignoffRecord::to_json(self : StepSignoffRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["stepRunId"] = Json::string(self.step_run_id)
  m["userId"] = Json::number(self.user_id.to_double())
  m["userName"] = Json::string(self.user_name)
  m["kind"] = Json::string(self.kind)
  m["result"] = Json::string(self.result)
  m["note"] = Json::string(self.note)
  m["signedAt"] = Json::string(self.signed_at)
  Json::object(m)
}

///|
pub(all) struct StepEvidenceRecord {
  id : String
  step_run_id : String
  file_id : String
  filename : String
  note : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn StepEvidenceRecord::to_json(self : StepEvidenceRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["stepRunId"] = Json::string(self.step_run_id)
  m["fileId"] = Json::string(self.file_id)
  m["filename"] = Json::string(self.filename)
  m["note"] = Json::string(self.note)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct DeviationRecord {
  id : String
  run_id : String
  run_code : String
  step_key : String
  reason : String
  scope_note : String
  requester_id : Int32
  requester_name : String
  approver_id : Int32
  approver_name : String
  review_note : String
  status : String // pending | approved | rejected | expired
  expires_at : String
  row_version : Int32
  created_at : String
}

///|
pub fn DeviationRecord::to_json(self : DeviationRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["runId"] = Json::string(self.run_id)
  m["runCode"] = Json::string(self.run_code)
  m["stepKey"] = Json::string(self.step_key)
  m["reason"] = Json::string(self.reason)
  m["scopeNote"] = Json::string(self.scope_note)
  m["requesterId"] = Json::number(self.requester_id.to_double())
  m["requesterName"] = Json::string(self.requester_name)
  m["approverId"] = Json::number(self.approver_id.to_double())
  m["approverName"] = Json::string(self.approver_name)
  m["reviewNote"] = Json::string(self.review_note)
  m["status"] = Json::string(self.status)
  m["expiresAt"] = Json::string(self.expires_at)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct HandoffRecord {
  id : String
  run_id : String
  run_code : String
  role_key : String
  from_user : Int32
  from_user_name : String
  to_user : Int32
  to_user_name : String
  pending_manifest : String
  note : String
  status : String // pending | accepted | cancelled
  accepted_at : String
  row_version : Int32
  created_at : String
}

///|
pub fn HandoffRecord::to_json(self : HandoffRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["runId"] = Json::string(self.run_id)
  m["runCode"] = Json::string(self.run_code)
  m["roleKey"] = Json::string(self.role_key)
  m["fromUser"] = Json::number(self.from_user.to_double())
  m["fromUserName"] = Json::string(self.from_user_name)
  m["toUser"] = Json::number(self.to_user.to_double())
  m["toUserName"] = Json::string(self.to_user_name)
  m["pendingManifest"] = @json.parse(self.pending_manifest) catch {
    _ => Json::array([])
  }
  m["note"] = Json::string(self.note)
  m["status"] = Json::string(self.status)
  m["acceptedAt"] = Json::string(self.accepted_at)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct RunAmendmentRecord {
  id : String
  run_id : String
  reason : String
  approver_id : Int32
  approver_name : String
  author_id : Int32
  author_name : String
  delta_json : String
  created_at : String
}

///|
pub fn RunAmendmentRecord::to_json(self : RunAmendmentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["runId"] = Json::string(self.run_id)
  m["reason"] = Json::string(self.reason)
  m["approverId"] = Json::number(self.approver_id.to_double())
  m["approverName"] = Json::string(self.approver_name)
  m["authorId"] = Json::number(self.author_id.to_double())
  m["authorName"] = Json::string(self.author_name)
  m["delta"] = @json.parse(self.delta_json) catch {
    _ => Json::object(Map([]))
  }
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct AuditEventRecord {
  id : String
  workspace_id : String
  domain_id : String
  actor_id : Int32
  actor_name : String
  action : String
  entity_type : String
  entity_id : String
  before_state : String
  after_state : String
  reason : String
  source : String
  request_id : String
  created_at : String
}

///|
pub fn AuditEventRecord::to_json(self : AuditEventRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["actorId"] = Json::number(self.actor_id.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["action"] = Json::string(self.action)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["beforeState"] = Json::string(self.before_state)
  m["afterState"] = Json::string(self.after_state)
  m["reason"] = Json::string(self.reason)
  m["source"] = Json::string(self.source)
  m["requestId"] = Json::string(self.request_id)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct FileRecord {
  id : String
  workspace_id : String
  domain_id : String
  storage_key : String
  original_name : String
  mime_type : String
  size_bytes : Int64
  sha256 : String
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn FileRecord::to_json(self : FileRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["originalName"] = Json::string(self.original_name)
  m["mimeType"] = Json::string(self.mime_type)
  m["sizeBytes"] = Json::number(self.size_bytes.to_double())
  m["sha256"] = Json::string(self.sha256)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["uploadedByName"] = Json::string(self.uploaded_by_name)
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
pub(all) struct TemplateRecord {
  id : String
  code : String
  name : String
  kind : String
  current_version_no : Int32
  schema_json : String
  created_at : String
}

///|
pub fn TemplateRecord::to_json(self : TemplateRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["kind"] = Json::string(self.kind)
  m["currentVersionNo"] = Json::number(self.current_version_no.to_double())
  m["schema"] = @json.parse(self.schema_json) catch { _ => Json::object(Map([])) }
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct ImportRunRecord {
  id : String
  kind : String
  filename : String
  status : String
  total_rows : Int32
  valid_rows : Int32
  error_rows : Int32
  committed_rows : Int32
  created_by : Int32
  created_at : String
}

///|
pub fn ImportRunRecord::to_json(self : ImportRunRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["kind"] = Json::string(self.kind)
  m["filename"] = Json::string(self.filename)
  m["status"] = Json::string(self.status)
  m["totalRows"] = Json::number(self.total_rows.to_double())
  m["validRows"] = Json::number(self.valid_rows.to_double())
  m["errorRows"] = Json::number(self.error_rows.to_double())
  m["committedRows"] = Json::number(self.committed_rows.to_double())
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct ExportRunRecord {
  id : String
  kind : String
  format : String
  status : String
  filter_snapshot : String
  download_token : String
  expires_at : String
  created_by : Int32
  created_at : String
}

///|
pub fn ExportRunRecord::to_json(self : ExportRunRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["kind"] = Json::string(self.kind)
  m["format"] = Json::string(self.format)
  m["status"] = Json::string(self.status)
  m["filterSnapshot"] = Json::string(self.filter_snapshot)
  m["downloadToken"] = Json::string(self.download_token)
  m["expiresAt"] = Json::string(self.expires_at)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct JobRecord {
  id : String
  kind : String
  status : String
  progress : Int32
  result_json : String
  error_msg : String
  created_at : String
  updated_at : String
}

///|
pub fn JobRecord::to_json(self : JobRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["kind"] = Json::string(self.kind)
  m["status"] = Json::string(self.status)
  m["progress"] = Json::number(self.progress.to_double())
  m["result"] = @json.parse(self.result_json) catch { _ => Json::object(Map([])) }
  m["error"] = Json::string(self.error_msg)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

// ============================================================================
// JSON Extraction Helpers
// ============================================================================

///|
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    Some(True) => "true"
    Some(False) => "false"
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
pub fn json_i64(m : Map[String, Json], key : String, def : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch {
        _ => def
      }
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
pub fn json_to_double_opt(v : Json) -> Double? {
  match v {
    Number(n, ..) => Some(n)
    String(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_double(t)) catch {
          _ => None
        }
      }
    }
    _ => None
  }
}

///|
pub fn json_val_to_str(v : Json) -> String {
  match v {
    String(s) => s
    Number(n, ..) => n.to_string()
    True => "true"
    False => "false"
    Null => ""
    _ => v.stringify()
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      if l == "true" || l == "1" || l == "yes" {
        true
      } else if l == "false" || l == "0" || l == "no" {
        false
      } else {
        def
      }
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
        match it {
          String(s) => {
            let t = s.trim().to_owned()
            if t != "" {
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
pub fn role_label_zh(role_key : String) -> String {
  match role_key {
    "store_manager" => "店长 / 班次负责人"
    "morning_baker" => "早班烘焙师"
    "quality_reviewer" => "食安观察复核人"
    "backup_baker" => "代岗烘焙师"
    "closing_lead" => "晚班闭店负责人"
    "line_operator" => "产线操作员"
    _ => role_key
  }
}
