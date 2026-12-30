///|
/// Core domain types, JSON helpers, matrix scoring rules, and RBAC/domain scope
/// primitives for Risk Control.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_WORKSPACE_ID : String = "ws-chengchuan"

///|
pub const DEFAULT_DOMAIN_ID : String = "supply_chain"

///|
pub const DEFAULT_BOT_NAME : String = "风控助手"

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
  executor_user_ids : Array[Int32]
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
  is_executor : Bool
  is_reviewer : Bool
  is_acceptor : Bool
  active : Bool
}

///|
pub fn AuthUser::can_manage_settings(self : AuthUser) -> Bool {
  self.active && self.is_admin
}

///|
pub fn AuthUser::can_manage_risks(self : AuthUser) -> Bool {
  self.active && (self.is_admin || self.is_owner)
}

///|
pub fn AuthUser::can_execute_controls(self : AuthUser) -> Bool {
  self.active && (self.is_admin || self.is_executor || self.is_owner)
}

///|
pub fn AuthUser::can_review(self : AuthUser) -> Bool {
  self.active && (self.is_admin || self.is_reviewer)
}

///|
pub fn AuthUser::can_accept_risk(self : AuthUser) -> Bool {
  self.active && (self.is_admin || self.is_acceptor || self.is_reviewer)
}

///|
pub fn AuthUser::can_access_domain(self : AuthUser, target_domain : String) -> Bool {
  if !self.active {
    return false
  }
  if self.domain_id == "*" || target_domain == "*" || target_domain == "" {
    return true
  }
  self.domain_id == target_domain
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
  m["isExecutor"] = Json::boolean(self.is_executor)
  m["isReviewer"] = Json::boolean(self.is_reviewer)
  m["isAcceptor"] = Json::boolean(self.is_acceptor)
  m["active"] = Json::boolean(self.active)
  let roles : Array[Json] = []
  if self.is_admin {
    roles.push(Json::string("risk_admin"))
  }
  if self.is_owner {
    roles.push(Json::string("risk_owner"))
  }
  if self.is_executor {
    roles.push(Json::string("control_executor"))
  }
  if self.is_reviewer {
    roles.push(Json::string("reviewer"))
  }
  if self.is_acceptor {
    roles.push(Json::string("risk_acceptor"))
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
  dedup_key : String
  status : String
  attempts : Int32
  last_error : String
  created_at : String
}

///|
pub(all) struct MatrixBands {
  low_max : Int32
  medium_max : Int32
  high_max : Int32
}

///|
pub fn default_matrix_bands() -> MatrixBands {
  { low_max: 4, medium_max: 9, high_max: 16 }
}

///|
pub fn parse_matrix_bands(bands_json : String) -> MatrixBands {
  let def = default_matrix_bands()
  let parsed = @json.parse(bands_json) catch { _ => return def }
  match parsed {
    Object(m) =>
      {
        low_max: json_int(m, "lowMax", def.low_max),
        medium_max: json_int(m, "mediumMax", def.medium_max),
        high_max: json_int(m, "highMax", def.high_max),
      }
    _ => def
  }
}

///|
pub fn serialize_matrix_bands(b : MatrixBands) -> String {
  let m : Map[String, Json] = Map([])
  m["lowMax"] = Json::number(b.low_max.to_double())
  m["mediumMax"] = Json::number(b.medium_max.to_double())
  m["highMax"] = Json::number(b.high_max.to_double())
  Json::object(m).stringify()
}

///|
pub fn validate_matrix_bands(b : MatrixBands) -> Bool {
  b.low_max >= 1 &&
  b.medium_max > b.low_max &&
  b.high_max > b.medium_max &&
  b.high_max < 25
}

///|
pub fn compute_band(score : Int32, bands : MatrixBands) -> String {
  if score <= bands.low_max {
    "low"
  } else if score <= bands.medium_max {
    "medium"
  } else if score <= bands.high_max {
    "high"
  } else {
    "critical"
  }
}

///|
pub fn band_rank(band : String) -> Int32 {
  match band {
    "low" => 1
    "medium" => 2
    "high" => 3
    "critical" => 4
    _ => 0
  }
}

///|
pub fn aggregate_impact_max(
  fallback_i : Int32,
  fin : Int32,
  comp : Int32,
  ops : Int32,
) -> Int32 {
  let mut best = fallback_i
  if fin > best {
    best = fin
  }
  if comp > best {
    best = comp
  }
  if ops > best {
    best = ops
  }
  if best < 1 {
    1
  } else if best > 5 {
    5
  } else {
    best
  }
}

///|
pub fn clamp_1_5(v : Int32) -> Int32 {
  if v < 1 {
    1
  } else if v > 5 {
    5
  } else {
    v
  }
}

///|
pub(all) struct AppetiteRuleRecord {
  id : String
  matrix_version_id : String
  category : String
  maximum_band : String
}

///|
pub fn AppetiteRuleRecord::to_json(self : AppetiteRuleRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["matrixVersionId"] = Json::string(self.matrix_version_id)
  m["category"] = Json::string(self.category)
  m["maximumBand"] = Json::string(self.maximum_band)
  Json::object(m)
}

///|
pub(all) struct MatrixVersionRecord {
  id : String
  workspace_id : String
  domain_id : String
  code : String
  name : String
  version_no : Int32
  axes_json : String
  bands_json : String
  aggregation : String
  effective_date : String
  status : String
  row_version : Int32
  created_at : String
  updated_at : String
  appetite_rules : Array[AppetiteRuleRecord]
}

///|
pub fn MatrixVersionRecord::to_json(self : MatrixVersionRecord) -> Json {
  let bands = parse_matrix_bands(self.bands_json)
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["workspaceId"] = Json::string(self.workspace_id)
  m["domainId"] = Json::string(self.domain_id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["versionNo"] = Json::number(self.version_no.to_double())
  m["axesJson"] = Json::string(self.axes_json)
  m["bandsJson"] = Json::string(self.bands_json)
  m["lowMax"] = Json::number(bands.low_max.to_double())
  m["mediumMax"] = Json::number(bands.medium_max.to_double())
  m["highMax"] = Json::number(bands.high_max.to_double())
  m["aggregation"] = Json::string(self.aggregation)
  m["effectiveDate"] = Json::string(self.effective_date)
  m["status"] = Json::string(self.status)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["appetiteRules"] = Json::array(self.appetite_rules.map(fn(r) { r.to_json() }))
  let actions : Array[Json] = []
  if self.status == "draft" {
    actions.push(Json::string("publish"))
    actions.push(Json::string("delete"))
  }
  m["allowedActions"] = Json::array(actions)
  Json::object(m)
}

///|
pub(all) struct RiskRecord {
  id : String
  workspace_id : String
  domain_id : String
  code : String
  title : String
  objective : String
  event_desc : String
  cause : String
  consequence : String
  category : String
  entity_name : String
  source_ref : String
  applicable_period : String
  owner_id : Int32
  owner_name : String
  status : String
  merged_into : String
  row_version : Int32
  created_at : String
  updated_at : String
  aliases : Array[String]
  latest_assessment : AssessmentRecord?
  active_acceptance : AcceptanceRecord?
  active_alert_count : Int32
  open_response_count : Int32
  linked_control_count : Int32
}

///|
pub fn RiskRecord::to_json(self : RiskRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["workspaceId"] = Json::string(self.workspace_id)
  m["domainId"] = Json::string(self.domain_id)
  m["code"] = Json::string(self.code)
  m["title"] = Json::string(self.title)
  m["objective"] = Json::string(self.objective)
  m["eventDesc"] = Json::string(self.event_desc)
  m["cause"] = Json::string(self.cause)
  m["consequence"] = Json::string(self.consequence)
  m["category"] = Json::string(self.category)
  m["entityName"] = Json::string(self.entity_name)
  m["sourceRef"] = Json::string(self.source_ref)
  m["applicablePeriod"] = Json::string(self.applicable_period)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["status"] = Json::string(self.status)
  m["mergedInto"] = Json::string(self.merged_into)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["aliases"] = Json::array(self.aliases.map(fn(a) { Json::string(a) }))
  m["latestAssessment"] = match self.latest_assessment {
    Some(a) => a.to_json()
    None => Json::null()
  }
  m["activeAcceptance"] = match self.active_acceptance {
    Some(a) => a.to_json()
    None => Json::null()
  }
  m["activeAlertCount"] = Json::number(self.active_alert_count.to_double())
  m["openResponseCount"] = Json::number(self.open_response_count.to_double())
  m["linkedControlCount"] = Json::number(self.linked_control_count.to_double())
  let actions : Array[Json] = []
  match self.status {
    "draft" => {
      actions.push(Json::string("update"))
      actions.push(Json::string("activate"))
      actions.push(Json::string("delete"))
    }
    "active" | "monitoring" => {
      actions.push(Json::string("assess"))
      actions.push(Json::string("respond"))
      actions.push(Json::string("accept"))
      actions.push(Json::string("merge"))
      actions.push(Json::string("close"))
    }
    "closed" => actions.push(Json::string("reopen"))
    _ => ()
  }
  m["allowedActions"] = Json::array(actions)
  Json::object(m)
}

///|
pub(all) struct AssessmentRecord {
  id : String
  workspace_id : String
  domain_id : String
  risk_id : String
  period : String
  revision_no : Int32
  matrix_version_id : String
  matrix_code : String
  matrix_version_no : Int32
  inherent_l : Int32
  inherent_i : Int32
  inherent_score : Int32
  inherent_band : String
  impact_finance : Int32
  impact_compliance : Int32
  impact_operations : Int32
  residual_l : Int32
  residual_i : Int32
  residual_score : Int32
  residual_band : String
  residual_impact_finance : Int32
  residual_impact_compliance : Int32
  residual_impact_operations : Int32
  control_ids_json : String
  evidence_ids_json : String
  rationale : String
  assessor_id : Int32
  assessor_name : String
  reviewer_id : Int32
  reviewer_name : String
  review_comment : String
  status : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn AssessmentRecord::to_json(self : AssessmentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["riskId"] = Json::string(self.risk_id)
  m["domainId"] = Json::string(self.domain_id)
  m["period"] = Json::string(self.period)
  m["revisionNo"] = Json::number(self.revision_no.to_double())
  m["matrixVersionId"] = Json::string(self.matrix_version_id)
  m["matrixCode"] = Json::string(self.matrix_code)
  m["matrixVersionNo"] = Json::number(self.matrix_version_no.to_double())
  m["inherentL"] = Json::number(self.inherent_l.to_double())
  m["inherentI"] = Json::number(self.inherent_i.to_double())
  m["inherentScore"] = Json::number(self.inherent_score.to_double())
  m["inherentBand"] = Json::string(self.inherent_band)
  m["impactFinance"] = Json::number(self.impact_finance.to_double())
  m["impactCompliance"] = Json::number(self.impact_compliance.to_double())
  m["impactOperations"] = Json::number(self.impact_operations.to_double())
  m["residualL"] = Json::number(self.residual_l.to_double())
  m["residualI"] = Json::number(self.residual_i.to_double())
  m["residualScore"] = Json::number(self.residual_score.to_double())
  m["residualBand"] = Json::string(self.residual_band)
  m["score"] = Json::number(self.residual_score.to_double())
  m["band"] = Json::string(self.residual_band)
  m["residualImpactFinance"] = Json::number(
    self.residual_impact_finance.to_double(),
  )
  m["residualImpactCompliance"] = Json::number(
    self.residual_impact_compliance.to_double(),
  )
  m["residualImpactOperations"] = Json::number(
    self.residual_impact_operations.to_double(),
  )
  m["controlIds"] = parse_json_array_or_empty(self.control_ids_json)
  m["evidenceIds"] = parse_json_array_or_empty(self.evidence_ids_json)
  m["rationale"] = Json::string(self.rationale)
  m["assessorId"] = Json::number(self.assessor_id.to_double())
  m["assessorName"] = Json::string(self.assessor_name)
  m["reviewerId"] = Json::number(self.reviewer_id.to_double())
  m["reviewerName"] = Json::string(self.reviewer_name)
  m["reviewComment"] = Json::string(self.review_comment)
  m["status"] = Json::string(self.status)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  let actions : Array[Json] = []
  if self.status == "draft" {
    actions.push(Json::string("submit"))
    actions.push(Json::string("delete"))
  } else if self.status == "submitted" {
    actions.push(Json::string("review"))
  }
  m["allowedActions"] = Json::array(actions)
  Json::object(m)
}

///|
pub(all) struct ControlRecord {
  id : String
  workspace_id : String
  domain_id : String
  code : String
  title : String
  control_type : String
  frequency : String
  owner_id : Int32
  owner_name : String
  description : String
  effectiveness : String
  status : String
  row_version : Int32
  created_at : String
  updated_at : String
  linked_risk_ids : Array[String]
  linked_risk_codes : Array[String]
}

///|
pub fn ControlRecord::to_json(self : ControlRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["domainId"] = Json::string(self.domain_id)
  m["code"] = Json::string(self.code)
  m["title"] = Json::string(self.title)
  m["controlType"] = Json::string(self.control_type)
  m["frequency"] = Json::string(self.frequency)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["description"] = Json::string(self.description)
  m["effectiveness"] = Json::string(self.effectiveness)
  m["status"] = Json::string(self.status)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["linkedRiskIds"] = Json::array(
    self.linked_risk_ids.map(fn(s) { Json::string(s) }),
  )
  m["linkedRiskCodes"] = Json::array(
    self.linked_risk_codes.map(fn(s) { Json::string(s) }),
  )
  Json::object(m)
}

///|
pub(all) struct ControlRunRecord {
  id : String
  workspace_id : String
  domain_id : String
  control_id : String
  control_code : String
  control_title : String
  control_type : String
  owner_id : Int32
  owner_name : String
  period : String
  due_date : String
  evidence_manifest : String
  notes : String
  submitted_by : Int32
  submitted_by_name : String
  submitted_at : String
  result : String
  status : String
  overdue : Bool
  tester_id : Int32
  tester_name : String
  test_reason : String
  tested_at : String
  row_version : Int32
  linked_risk_codes : Array[String]
}

///|
pub fn ControlRunRecord::to_json(self : ControlRunRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["domainId"] = Json::string(self.domain_id)
  m["controlId"] = Json::string(self.control_id)
  m["controlCode"] = Json::string(self.control_code)
  m["controlTitle"] = Json::string(self.control_title)
  m["controlType"] = Json::string(self.control_type)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["period"] = Json::string(self.period)
  m["dueDate"] = Json::string(self.due_date)
  m["evidenceManifest"] = parse_json_array_or_empty(self.evidence_manifest)
  m["notes"] = Json::string(self.notes)
  m["submittedBy"] = Json::number(self.submitted_by.to_double())
  m["submittedByName"] = Json::string(self.submitted_by_name)
  m["submittedAt"] = Json::string(self.submitted_at)
  m["result"] = Json::string(self.result)
  m["status"] = Json::string(self.status)
  m["overdue"] = Json::boolean(self.overdue)
  m["missingEvidence"] = Json::boolean(self.status == "pending")
  m["testFailed"] = Json::boolean(self.status == "failed")
  m["testerId"] = Json::number(self.tester_id.to_double())
  m["testerName"] = Json::string(self.tester_name)
  m["testReason"] = Json::string(self.test_reason)
  m["testedAt"] = Json::string(self.tested_at)
  m["version"] = Json::number(self.row_version.to_double())
  m["linkedRiskCodes"] = Json::array(
    self.linked_risk_codes.map(fn(s) { Json::string(s) }),
  )
  let actions : Array[Json] = []
  if self.status == "pending" || self.status == "failed" {
    actions.push(Json::string("submit"))
  }
  if self.status == "submitted" {
    actions.push(Json::string("test"))
  }
  m["allowedActions"] = Json::array(actions)
  Json::object(m)
}

///|
pub(all) struct IndicatorRecord {
  id : String
  workspace_id : String
  domain_id : String
  code : String
  name : String
  unit : String
  direction : String
  upper_limit_scaled : Int64
  lower_limit_scaled : Int64
  recovery_limit_scaled : Int64
  consecutive_periods : Int32
  threshold_version : Int32
  freshness_days : Int32
  missing_policy : String
  status : String
  row_version : Int32
  created_at : String
  linked_risk_ids : Array[String]
  linked_risk_codes : Array[String]
  latest_observation : ObservationRecord?
  active_alert : AlertRecord?
}

///|
pub fn IndicatorRecord::to_json(self : IndicatorRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["domainId"] = Json::string(self.domain_id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["unit"] = Json::string(self.unit)
  m["direction"] = Json::string(self.direction)
  m["upperLimitScaled"] = Json::number(self.upper_limit_scaled.to_double())
  m["lowerLimitScaled"] = Json::number(self.lower_limit_scaled.to_double())
  m["recoveryLimitScaled"] = Json::number(self.recovery_limit_scaled.to_double())
  m["consecutivePeriods"] = Json::number(self.consecutive_periods.to_double())
  m["thresholdVersion"] = Json::number(self.threshold_version.to_double())
  m["freshnessDays"] = Json::number(self.freshness_days.to_double())
  m["missingPolicy"] = Json::string(self.missing_policy)
  m["status"] = Json::string(self.status)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["linkedRiskIds"] = Json::array(
    self.linked_risk_ids.map(fn(s) { Json::string(s) }),
  )
  m["linkedRiskCodes"] = Json::array(
    self.linked_risk_codes.map(fn(s) { Json::string(s) }),
  )
  m["latestObservation"] = match self.latest_observation {
    Some(o) => o.to_json()
    None => Json::null()
  }
  m["activeAlert"] = match self.active_alert {
    Some(a) => a.to_json()
    None => Json::null()
  }
  Json::object(m)
}

///|
pub(all) struct ObservationRecord {
  id : String
  indicator_id : String
  period : String
  revision_no : Int32
  has_value : Bool
  value_scaled : Int64
  quality : String
  source_key : String
  observed_at : String
  note : String
  recorded_by : Int32
  recorded_by_name : String
  created_at : String
}

///|
pub fn ObservationRecord::to_json(self : ObservationRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["indicatorId"] = Json::string(self.indicator_id)
  m["period"] = Json::string(self.period)
  m["revisionNo"] = Json::number(self.revision_no.to_double())
  m["valueScaled"] = if self.has_value {
    Json::number(self.value_scaled.to_double())
  } else {
    Json::null()
  }
  m["quality"] = Json::string(self.quality)
  m["sourceKey"] = Json::string(self.source_key)
  m["observedAt"] = Json::string(self.observed_at)
  m["note"] = Json::string(self.note)
  m["recordedBy"] = Json::number(self.recorded_by.to_double())
  m["recordedByName"] = Json::string(self.recorded_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct AlertRecord {
  id : String
  workspace_id : String
  domain_id : String
  indicator_id : String
  indicator_code : String
  indicator_name : String
  unit : String
  episode_no : Int32
  threshold_version : Int32
  opened_period : String
  opened_at : String
  closed_period : String
  closed_at : String
  acknowledged_by : Int32
  acknowledged_by_name : String
  acknowledged_at : String
  ack_note : String
  state : String
  latest_quality : String
  latest_has_value : Bool
  latest_value_scaled : Int64
  row_version : Int32
}

///|
pub fn AlertRecord::to_json(self : AlertRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["domainId"] = Json::string(self.domain_id)
  m["indicatorId"] = Json::string(self.indicator_id)
  m["indicatorCode"] = Json::string(self.indicator_code)
  m["indicatorName"] = Json::string(self.indicator_name)
  m["unit"] = Json::string(self.unit)
  m["episodeNo"] = Json::number(self.episode_no.to_double())
  m["thresholdVersion"] = Json::number(self.threshold_version.to_double())
  m["openedPeriod"] = Json::string(self.opened_period)
  m["openedAt"] = Json::string(self.opened_at)
  m["closedPeriod"] = Json::string(self.closed_period)
  m["closedAt"] = Json::string(self.closed_at)
  m["acknowledgedBy"] = Json::number(self.acknowledged_by.to_double())
  m["acknowledgedByName"] = Json::string(self.acknowledged_by_name)
  m["acknowledgedAt"] = Json::string(self.acknowledged_at)
  m["ackNote"] = Json::string(self.ack_note)
  m["state"] = Json::string(self.state)
  m["latestQuality"] = Json::string(self.latest_quality)
  m["latestValueScaled"] = if self.latest_has_value {
    Json::number(self.latest_value_scaled.to_double())
  } else {
    Json::null()
  }
  m["dataMissing"] = Json::boolean(
    self.latest_quality == "missing" || self.latest_quality == "unknown",
  )
  m["version"] = Json::number(self.row_version.to_double())
  let actions : Array[Json] = []
  if self.state == "open" {
    actions.push(Json::string("acknowledge"))
  }
  m["allowedActions"] = Json::array(actions)
  Json::object(m)
}

///|
pub(all) struct ResponseRecord {
  id : String
  workspace_id : String
  domain_id : String
  risk_id : String
  risk_code : String
  risk_title : String
  response_type : String
  title : String
  description : String
  owner_id : Int32
  owner_name : String
  due_date : String
  proof_note : String
  proof_file_ids_json : String
  verifier_id : Int32
  verifier_name : String
  verify_note : String
  status : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ResponseRecord::to_json(self : ResponseRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["domainId"] = Json::string(self.domain_id)
  m["riskId"] = Json::string(self.risk_id)
  m["riskCode"] = Json::string(self.risk_code)
  m["riskTitle"] = Json::string(self.risk_title)
  m["type"] = Json::string(self.response_type)
  m["title"] = Json::string(self.title)
  m["description"] = Json::string(self.description)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["dueDate"] = Json::string(self.due_date)
  m["proofNote"] = Json::string(self.proof_note)
  m["proofFileIds"] = parse_json_array_or_empty(self.proof_file_ids_json)
  m["verifierId"] = Json::number(self.verifier_id.to_double())
  m["verifierName"] = Json::string(self.verifier_name)
  m["verifyNote"] = Json::string(self.verify_note)
  m["status"] = Json::string(self.status)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  let actions : Array[Json] = []
  if self.status == "open" || self.status == "returned" {
    actions.push(Json::string("submit"))
  } else if self.status == "submitted" {
    actions.push(Json::string("verify"))
  }
  m["allowedActions"] = Json::array(actions)
  Json::object(m)
}

///|
pub(all) struct AcceptanceRecord {
  id : String
  workspace_id : String
  domain_id : String
  risk_id : String
  risk_code : String
  risk_title : String
  assessment_id : String
  assessment_score : Int32
  assessment_band : String
  requested_by : Int32
  requested_by_name : String
  approver_id : Int32
  approver_name : String
  expires_on : String
  review_frequency : String
  rationale : String
  decision_reason : String
  status : String
  row_version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn AcceptanceRecord::to_json(self : AcceptanceRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["domainId"] = Json::string(self.domain_id)
  m["riskId"] = Json::string(self.risk_id)
  m["riskCode"] = Json::string(self.risk_code)
  m["riskTitle"] = Json::string(self.risk_title)
  m["assessmentId"] = Json::string(self.assessment_id)
  m["assessmentScore"] = Json::number(self.assessment_score.to_double())
  m["assessmentBand"] = Json::string(self.assessment_band)
  m["requestedBy"] = Json::number(self.requested_by.to_double())
  m["requestedByName"] = Json::string(self.requested_by_name)
  m["approverId"] = Json::number(self.approver_id.to_double())
  m["approverName"] = Json::string(self.approver_name)
  m["expiresOn"] = Json::string(self.expires_on)
  m["reviewFrequency"] = Json::string(self.review_frequency)
  m["rationale"] = Json::string(self.rationale)
  m["decisionReason"] = Json::string(self.decision_reason)
  m["status"] = Json::string(self.status)
  m["version"] = Json::number(self.row_version.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  let actions : Array[Json] = []
  if self.status == "proposed" {
    actions.push(Json::string("approve"))
    actions.push(Json::string("reject"))
  } else if self.status == "approved" {
    actions.push(Json::string("revoke"))
  }
  m["allowedActions"] = Json::array(actions)
  Json::object(m)
}

///|
pub(all) struct ReviewTodoRecord {
  id : String
  workspace_id : String
  domain_id : String
  risk_id : String
  risk_code : String
  risk_title : String
  trigger_key : String
  due_date : String
  outcome : String
  status : String
  created_at : String
}

///|
pub fn ReviewTodoRecord::to_json(self : ReviewTodoRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["domainId"] = Json::string(self.domain_id)
  m["riskId"] = Json::string(self.risk_id)
  m["riskCode"] = Json::string(self.risk_code)
  m["riskTitle"] = Json::string(self.risk_title)
  m["triggerKey"] = Json::string(self.trigger_key)
  m["dueDate"] = Json::string(self.due_date)
  m["outcome"] = Json::string(self.outcome)
  m["status"] = Json::string(self.status)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct FileRecord {
  id : String
  workspace_id : String
  domain_id : String
  file_name : String
  mime_type : String
  size_bytes : Int64
  sha256 : String
  storage_key : String
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn FileRecord::to_json(self : FileRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["domainId"] = Json::string(self.domain_id)
  m["fileName"] = Json::string(self.file_name)
  m["mimeType"] = Json::string(self.mime_type)
  m["sizeBytes"] = Json::number(self.size_bytes.to_double())
  m["sha256"] = Json::string(self.sha256)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["uploadedByName"] = Json::string(self.uploaded_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub(all) struct AuditEventRecord {
  id : String
  domain_id : String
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
  m["domainId"] = Json::string(self.domain_id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["actorId"] = Json::number(self.actor_id.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["action"] = Json::string(self.action)
  m["beforeJson"] = Json::string(self.before_json)
  m["afterJson"] = Json::string(self.after_json)
  m["reason"] = Json::string(self.reason)
  m["source"] = Json::string(self.source)
  m["requestId"] = Json::string(self.request_id)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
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
pub fn json_i64(m : Map[String, Json], key : String, def : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_opt_i64(m : Map[String, Json], key : String) -> Int64? {
  match m.get(key) {
    Some(Null) | None => None
    Some(Number(n, ..)) => Some(n.to_int64())
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int64(t) catch { _ => return None })
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => s.trim().to_owned().to_lower() == "true"
    _ => def
  }
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
        if item is String(s) {
          let t = s.trim().to_owned()
          if t != "" {
            out.push(t)
          }
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_json_array_or_empty(raw : String) -> Json {
  let parsed = @json.parse(raw) catch { _ => return Json::array([]) }
  match parsed {
    Array(_) => parsed
    _ => Json::array([])
  }
}

///|
pub fn parse_string_list_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(items) {
    for item in items {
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
pub fn csv_safe_cell(raw : String) -> String {
  let mut s = raw
  if s.length() > 0 {
    let first = s[0]
    if first == '=' || first == '+' || first == '-' || first == '@' ||
      first == '\t' || first == '\r' {
      s = "'" + s
    }
  }
  let escaped = s.replace_all(old="\"", new="\"\"")
  "\"\{escaped}\""
}

///|
pub fn now_iso_utc() -> String {
  @plugin_kit.now_iso()
}

///|
pub fn today_ymd_utc() -> String {
  let iso = now_iso_utc()
  if iso.length() >= 10 {
    iso[:10].to_owned()
  } else {
    "2027-01-01"
  }
}

///|
/// Evaluate whether a numeric KRI observation breaches the indicator threshold.
pub fn is_kri_breach(
  direction : String,
  upper_scaled : Int64,
  lower_scaled : Int64,
  val_scaled : Int64,
) -> Bool {
  match direction {
    "below" => val_scaled < lower_scaled
    "range" => val_scaled > upper_scaled || val_scaled < lower_scaled
    _ => val_scaled > upper_scaled
  }
}

///|
/// Evaluate whether a numeric KRI observation satisfies the recovery threshold (hysteresis).
pub fn is_kri_recovered(
  direction : String,
  recovery_scaled : Int64,
  lower_scaled : Int64,
  upper_scaled : Int64,
  val_scaled : Int64,
) -> Bool {
  match direction {
    "below" => val_scaled >= recovery_scaled
    "range" => val_scaled >= lower_scaled && val_scaled <= upper_scaled
    _ => val_scaled < recovery_scaled
  }
}
