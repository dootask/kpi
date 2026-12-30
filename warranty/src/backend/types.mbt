///|
/// Domain types, JSON serialization, date arithmetic, and helpers for Warranty Service.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "保修服务助手"

///|
pub const DEFAULT_TIMEZONE : String = "Asia/Shanghai"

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
  technician_user_ids : Array[Int32]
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
  is_technician : Bool
  is_auditor : Bool
  can_export : Bool
  can_view_sensitive : Bool
  is_revoked : Bool
  regions : Array[String]
}

///|
pub fn AuthUser::can_manage_policies(self : AuthUser) -> Bool {
  !self.is_revoked && (self.is_admin || self.is_manager)
}

///|
pub fn AuthUser::can_authorize(self : AuthUser) -> Bool {
  !self.is_revoked && (self.is_admin || self.is_manager)
}

///|
pub fn AuthUser::can_operate_claims(self : AuthUser) -> Bool {
  !self.is_revoked && (self.is_admin || self.is_manager || self.is_technician)
}

///|
pub fn AuthUser::can_audit(self : AuthUser) -> Bool {
  !self.is_revoked && (self.is_admin || self.is_manager || self.is_auditor)
}

///|
pub fn AuthUser::can_export_data(self : AuthUser) -> Bool {
  !self.is_revoked && (self.is_admin || self.can_export)
}

///|
pub fn AuthUser::can_see_contact_full(self : AuthUser) -> Bool {
  !self.is_revoked && (self.is_admin || self.can_view_sensitive)
}

///|
pub fn AuthUser::can_access_region(self : AuthUser, region : String) -> Bool {
  if self.is_revoked {
    return false
  }
  if self.is_admin || self.regions.is_empty() || region == "" || region == "全国" {
    return true
  }
  self.regions.contains(region)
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
  m["isTechnician"] = Json::boolean(self.is_technician)
  m["isAuditor"] = Json::boolean(self.is_auditor)
  m["canManagePolicies"] = Json::boolean(self.can_manage_policies())
  m["canAuthorize"] = Json::boolean(self.can_authorize())
  m["canOperateClaims"] = Json::boolean(self.can_operate_claims())
  m["canAudit"] = Json::boolean(self.can_audit())
  m["canExport"] = Json::boolean(self.can_export_data())
  m["canViewSensitive"] = Json::boolean(self.can_see_contact_full())
  m["isRevoked"] = Json::boolean(self.is_revoked)
  m["regions"] = Json::array(self.regions.map(fn(s) { Json::string(s) }))
  Json::object(m)
}

///|
pub struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
pub struct PolicyRecord {
  id : String
  code : String
  version : Int32
  parent_policy_id : String
  name : String
  product_category : String
  product_model : String
  region : String
  channel : String
  duration_months : Int32
  usage_conditions : String
  exclusions : Array[String]
  max_auth_amount_cents : Int64
  max_visits : Int32
  repeat_window_days : Int32
  effective_from : String
  effective_to : String
  status : String
  is_frozen : Bool
  notes : String
  created_by : Int32
  created_at : String
}

///|
pub fn PolicyRecord::to_json(self : PolicyRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["version"] = Json::number(self.version.to_double())
  m["parentPolicyId"] = Json::string(self.parent_policy_id)
  m["name"] = Json::string(self.name)
  m["productCategory"] = Json::string(self.product_category)
  m["productModel"] = Json::string(self.product_model)
  m["region"] = Json::string(self.region)
  m["channel"] = Json::string(self.channel)
  m["durationMonths"] = Json::number(self.duration_months.to_double())
  m["usageConditions"] = Json::string(self.usage_conditions)
  m["exclusions"] = Json::array(self.exclusions.map(fn(s) { Json::string(s) }))
  m["maxAuthAmountCents"] = Json::number(self.max_auth_amount_cents.to_double())
  m["maxVisits"] = Json::number(self.max_visits.to_double())
  m["repeatWindowDays"] = Json::number(self.repeat_window_days.to_double())
  m["effectiveFrom"] = Json::string(self.effective_from)
  m["effectiveTo"] = Json::string(self.effective_to)
  m["status"] = Json::string(self.status)
  m["isFrozen"] = Json::boolean(self.is_frozen)
  m["notes"] = Json::string(self.notes)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct CoveredAssetRecord {
  id : String
  serial_no : String
  batch_no : String
  product_name : String
  product_model : String
  product_category : String
  supplier : String
  region : String
  channel : String
  customer_name : String
  customer_contact_masked : String
  customer_contact_full : String
  purchase_date : String
  sales_proof_ref : String
  policy_id : String
  policy_version : Int32
  warranty_expires_at : String
  status : String
  replaced_by_asset_id : String
  replaces_asset_id : String
  external_source_system : String
  external_source_id : String
  external_source_version : String
  created_at : String
  updated_at : String
}

///|
pub fn CoveredAssetRecord::to_json(
  self : CoveredAssetRecord,
  include_sensitive~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["serialNo"] = Json::string(self.serial_no)
  m["batchNo"] = Json::string(self.batch_no)
  m["productName"] = Json::string(self.product_name)
  m["productModel"] = Json::string(self.product_model)
  m["productCategory"] = Json::string(self.product_category)
  m["supplier"] = Json::string(self.supplier)
  m["region"] = Json::string(self.region)
  m["channel"] = Json::string(self.channel)
  m["customerName"] = Json::string(self.customer_name)
  m["customerContact"] = Json::string(
    if include_sensitive && self.customer_contact_full != "" {
      self.customer_contact_full
    } else {
      self.customer_contact_masked
    },
  )
  m["customerContactMasked"] = Json::string(self.customer_contact_masked)
  m["purchaseDate"] = Json::string(self.purchase_date)
  m["salesProofRef"] = Json::string(self.sales_proof_ref)
  m["policyId"] = Json::string(self.policy_id)
  m["policyVersion"] = Json::number(self.policy_version.to_double())
  m["warrantyExpiresAt"] = Json::string(self.warranty_expires_at)
  m["status"] = Json::string(self.status)
  m["replacedByAssetId"] = Json::string(self.replaced_by_asset_id)
  m["replacesAssetId"] = Json::string(self.replaces_asset_id)
  m["externalSourceSystem"] = Json::string(self.external_source_system)
  m["externalSourceId"] = Json::string(self.external_source_id)
  m["externalSourceVersion"] = Json::string(self.external_source_version)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct ClaimRecord {
  id : String
  claim_no : String
  asset_id : String
  serial_no : String
  batch_no : String
  product_name : String
  product_model : String
  supplier : String
  region : String
  channel : String
  customer_name : String
  customer_contact_masked : String
  customer_contact_full : String
  purchase_date : String
  fault_code : String
  fault_symptom : String
  service_mode : String
  status : String
  eligibility_result : String
  eligibility_policy_id : String
  eligibility_policy_version : Int32
  is_repeat_fault : Bool
  repeat_of_claim_id : String
  repeat_of_claim_no : String
  repeat_window_days : Int32
  escalated : Bool
  assignee_userid : Int32
  assignee_name : String
  external_source_system : String
  external_source_id : String
  external_source_version : String
  version : Int32
  received_at : String
  closed_at : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ClaimRecord::to_json(
  self : ClaimRecord,
  include_sensitive~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimNo"] = Json::string(self.claim_no)
  m["assetId"] = Json::string(self.asset_id)
  m["serialNo"] = Json::string(self.serial_no)
  m["batchNo"] = Json::string(self.batch_no)
  m["productName"] = Json::string(self.product_name)
  m["productModel"] = Json::string(self.product_model)
  m["supplier"] = Json::string(self.supplier)
  m["region"] = Json::string(self.region)
  m["channel"] = Json::string(self.channel)
  m["customerName"] = Json::string(self.customer_name)
  m["customerContact"] = Json::string(
    if include_sensitive && self.customer_contact_full != "" {
      self.customer_contact_full
    } else {
      self.customer_contact_masked
    },
  )
  m["customerContactMasked"] = Json::string(self.customer_contact_masked)
  m["purchaseDate"] = Json::string(self.purchase_date)
  m["faultCode"] = Json::string(self.fault_code)
  m["faultSymptom"] = Json::string(self.fault_symptom)
  m["serviceMode"] = Json::string(self.service_mode)
  m["status"] = Json::string(self.status)
  m["eligibilityResult"] = Json::string(self.eligibility_result)
  m["eligibilityPolicyId"] = Json::string(self.eligibility_policy_id)
  m["eligibilityPolicyVersion"] = Json::number(
    self.eligibility_policy_version.to_double(),
  )
  m["isRepeatFault"] = Json::boolean(self.is_repeat_fault)
  m["repeatOfClaimId"] = Json::string(self.repeat_of_claim_id)
  m["repeatOfClaimNo"] = Json::string(self.repeat_of_claim_no)
  m["repeatWindowDays"] = Json::number(self.repeat_window_days.to_double())
  m["escalated"] = Json::boolean(self.escalated)
  m["assigneeUserid"] = Json::number(self.assignee_userid.to_double())
  m["assigneeName"] = Json::string(self.assignee_name)
  m["externalSourceSystem"] = Json::string(self.external_source_system)
  m["externalSourceId"] = Json::string(self.external_source_id)
  m["externalSourceVersion"] = Json::string(self.external_source_version)
  m["version"] = Json::number(self.version.to_double())
  m["receivedAt"] = Json::string(self.received_at)
  m["closedAt"] = Json::string(self.closed_at)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct EligibilityCheckRecord {
  id : String
  claim_id : String
  policy_id : String
  policy_version : Int32
  policy_snapshot_json : String
  serial_no : String
  purchase_date : String
  warranty_expires_at : String
  proof_status : String
  proof_ref : String
  exclusion_triggered : Bool
  exclusion_detail : String
  repeat_claim_id : String
  verdict : String
  reason : String
  checked_by : Int32
  checked_by_name : String
  checked_at : String
}

///|
pub fn EligibilityCheckRecord::to_json(self : EligibilityCheckRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimId"] = Json::string(self.claim_id)
  m["policyId"] = Json::string(self.policy_id)
  m["policyVersion"] = Json::number(self.policy_version.to_double())
  m["policySnapshot"] = @json.parse(self.policy_snapshot_json) catch {
    _ => Json::object(Map([]))
  }
  m["serialNo"] = Json::string(self.serial_no)
  m["purchaseDate"] = Json::string(self.purchase_date)
  m["warrantyExpiresAt"] = Json::string(self.warranty_expires_at)
  m["proofStatus"] = Json::string(self.proof_status)
  m["proofRef"] = Json::string(self.proof_ref)
  m["exclusionTriggered"] = Json::boolean(self.exclusion_triggered)
  m["exclusionDetail"] = Json::string(self.exclusion_detail)
  m["repeatClaimId"] = Json::string(self.repeat_claim_id)
  m["verdict"] = Json::string(self.verdict)
  m["reason"] = Json::string(self.reason)
  m["checkedBy"] = Json::number(self.checked_by.to_double())
  m["checkedByName"] = Json::string(self.checked_by_name)
  m["checkedAt"] = Json::string(self.checked_at)
  Json::object(m)
}

///|
pub struct AuthorizationRecord {
  id : String
  claim_id : String
  auth_no : String
  service_mode : String
  auth_type : String
  item_name : String
  part_code : String
  approved_qty : Int32
  used_qty : Int32
  cancelled_qty : Int32
  remaining_qty : Int32
  approved_amount_cents : Int64
  used_amount_cents : Int64
  cancelled_amount_cents : Int64
  remaining_amount_cents : Int64
  customer_consent : Bool
  customer_consent_at : String
  requires_reapproval : Bool
  status : String
  superseded_by_id : String
  approved_by : Int32
  approved_by_name : String
  notes : String
  created_at : String
  updated_at : String
}

///|
pub fn AuthorizationRecord::to_json(self : AuthorizationRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimId"] = Json::string(self.claim_id)
  m["authNo"] = Json::string(self.auth_no)
  m["serviceMode"] = Json::string(self.service_mode)
  m["authType"] = Json::string(self.auth_type)
  m["itemName"] = Json::string(self.item_name)
  m["partCode"] = Json::string(self.part_code)
  m["approvedQty"] = Json::number(self.approved_qty.to_double())
  m["usedQty"] = Json::number(self.used_qty.to_double())
  m["cancelledQty"] = Json::number(self.cancelled_qty.to_double())
  m["remainingQty"] = Json::number(self.remaining_qty.to_double())
  m["approvedAmountCents"] = Json::number(self.approved_amount_cents.to_double())
  m["usedAmountCents"] = Json::number(self.used_amount_cents.to_double())
  m["cancelledAmountCents"] = Json::number(
    self.cancelled_amount_cents.to_double(),
  )
  m["remainingAmountCents"] = Json::number(
    self.remaining_amount_cents.to_double(),
  )
  m["customerConsent"] = Json::boolean(self.customer_consent)
  m["customerConsentAt"] = Json::string(self.customer_consent_at)
  m["requiresReapproval"] = Json::boolean(self.requires_reapproval)
  m["status"] = Json::string(self.status)
  m["supersededById"] = Json::string(self.superseded_by_id)
  m["approvedBy"] = Json::number(self.approved_by.to_double())
  m["approvedByName"] = Json::string(self.approved_by_name)
  m["notes"] = Json::string(self.notes)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct RepairActionRecord {
  id : String
  claim_id : String
  authorization_id : String
  revision_no : Int32
  parent_action_id : String
  fault_code : String
  action_type : String
  action_detail : String
  part_name : String
  part_serial_no : String
  old_part_recovered : Bool
  old_part_serial_no : String
  consume_qty : Int32
  labor_amount_cents : Int64
  parts_amount_cents : Int64
  test_result : String
  test_notes : String
  waiver_reason : String
  technician_userid : Int32
  technician_name : String
  performed_at : String
  created_at : String
}

///|
pub fn RepairActionRecord::to_json(self : RepairActionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimId"] = Json::string(self.claim_id)
  m["authorizationId"] = Json::string(self.authorization_id)
  m["revisionNo"] = Json::number(self.revision_no.to_double())
  m["parentActionId"] = Json::string(self.parent_action_id)
  m["faultCode"] = Json::string(self.fault_code)
  m["actionType"] = Json::string(self.action_type)
  m["actionDetail"] = Json::string(self.action_detail)
  m["partName"] = Json::string(self.part_name)
  m["partSerialNo"] = Json::string(self.part_serial_no)
  m["oldPartRecovered"] = Json::boolean(self.old_part_recovered)
  m["oldPartSerialNo"] = Json::string(self.old_part_serial_no)
  m["consumeQty"] = Json::number(self.consume_qty.to_double())
  m["laborAmountCents"] = Json::number(self.labor_amount_cents.to_double())
  m["partsAmountCents"] = Json::number(self.parts_amount_cents.to_double())
  m["testResult"] = Json::string(self.test_result)
  m["testNotes"] = Json::string(self.test_notes)
  m["waiverReason"] = Json::string(self.waiver_reason)
  m["technicianUserid"] = Json::number(self.technician_userid.to_double())
  m["technicianName"] = Json::string(self.technician_name)
  m["performedAt"] = Json::string(self.performed_at)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct ReplacementAssetRecord {
  id : String
  claim_id : String
  authorization_id : String
  old_asset_id : String
  old_serial_no : String
  new_asset_id : String
  new_serial_no : String
  old_unit_return_status : String
  notes : String
  replaced_by : Int32
  replaced_by_name : String
  replaced_at : String
}

///|
pub fn ReplacementAssetRecord::to_json(self : ReplacementAssetRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimId"] = Json::string(self.claim_id)
  m["authorizationId"] = Json::string(self.authorization_id)
  m["oldAssetId"] = Json::string(self.old_asset_id)
  m["oldSerialNo"] = Json::string(self.old_serial_no)
  m["newAssetId"] = Json::string(self.new_asset_id)
  m["newSerialNo"] = Json::string(self.new_serial_no)
  m["oldUnitReturnStatus"] = Json::string(self.old_unit_return_status)
  m["notes"] = Json::string(self.notes)
  m["replacedBy"] = Json::number(self.replaced_by.to_double())
  m["replacedByName"] = Json::string(self.replaced_by_name)
  m["replacedAt"] = Json::string(self.replaced_at)
  Json::object(m)
}

///|
pub struct CustomerConfirmationRecord {
  id : String
  claim_id : String
  confirmed_by_name : String
  contact_channel : String
  confirmed : Bool
  satisfaction_score : Int32
  feedback : String
  proof_attachment_id : String
  recorded_by : Int32
  recorded_by_name : String
  confirmed_at : String
}

///|
pub fn CustomerConfirmationRecord::to_json(
  self : CustomerConfirmationRecord,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimId"] = Json::string(self.claim_id)
  m["confirmedByName"] = Json::string(self.confirmed_by_name)
  m["contactChannel"] = Json::string(self.contact_channel)
  m["confirmed"] = Json::boolean(self.confirmed)
  m["satisfactionScore"] = Json::number(self.satisfaction_score.to_double())
  m["feedback"] = Json::string(self.feedback)
  m["proofAttachmentId"] = Json::string(self.proof_attachment_id)
  m["recordedBy"] = Json::number(self.recorded_by.to_double())
  m["recordedByName"] = Json::string(self.recorded_by_name)
  m["confirmedAt"] = Json::string(self.confirmed_at)
  Json::object(m)
}

///|
pub struct ClaimEventRecord {
  id : String
  claim_id : String
  entity_type : String
  entity_id : String
  event_type : String
  actor_userid : Int32
  actor_name : String
  summary : String
  payload_json : String
  created_at : String
}

///|
pub fn ClaimEventRecord::to_json(self : ClaimEventRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimId"] = Json::string(self.claim_id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["eventType"] = Json::string(self.event_type)
  m["actorUserid"] = Json::number(self.actor_userid.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["summary"] = Json::string(self.summary)
  m["payloadJson"] = Json::string(self.payload_json)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct AttachmentRecord {
  id : String
  file_key : String
  claim_id : String
  entity_type : String
  entity_id : String
  filename : String
  mime_type : String
  size_bytes : Int32
  sha256 : String
  storage_path : String
  uploaded_by : Int32
  uploaded_by_name : String
  scope_region : String
  created_at : String
}

///|
pub fn AttachmentRecord::to_json(self : AttachmentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["fileKey"] = Json::string(self.file_key)
  m["claimId"] = Json::string(self.claim_id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["filename"] = Json::string(self.filename)
  m["mimeType"] = Json::string(self.mime_type)
  m["sizeBytes"] = Json::number(self.size_bytes.to_double())
  m["sha256"] = Json::string(self.sha256)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["uploadedByName"] = Json::string(self.uploaded_by_name)
  m["scopeRegion"] = Json::string(self.scope_region)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct OutboxRecord {
  id : String
  dedupe_key : String
  target_userid : Int32
  event_type : String
  title : String
  body : String
  link_query : String
  status : String
  attempts : Int32
  last_error : String
  created_at : String
  updated_at : String
}

///|
pub fn OutboxRecord::to_json(self : OutboxRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["dedupeKey"] = Json::string(self.dedupe_key)
  m["targetUserid"] = Json::number(self.target_userid.to_double())
  m["eventType"] = Json::string(self.event_type)
  m["title"] = Json::string(self.title)
  m["body"] = Json::string(self.body)
  m["linkQuery"] = Json::string(self.link_query)
  m["status"] = Json::string(self.status)
  m["attempts"] = Json::number(self.attempts.to_double())
  m["lastError"] = Json::string(self.last_error)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct SavedViewRecord {
  id : String
  owner_userid : Int32
  name : String
  scope : String
  filters_json : String
  is_shared : Bool
  created_at : String
}

///|
pub fn SavedViewRecord::to_json(self : SavedViewRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["ownerUserid"] = Json::number(self.owner_userid.to_double())
  m["name"] = Json::string(self.name)
  m["scope"] = Json::string(self.scope)
  m["filters"] = @json.parse(self.filters_json) catch {
    _ => Json::object(Map([]))
  }
  m["isShared"] = Json::boolean(self.is_shared)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct RoleBindingRecord {
  id : String
  userid : Int32
  role : String
  region_scope : String
  can_export : Bool
  can_view_sensitive : Bool
  revoked_at : String
  granted_by : Int32
  created_at : String
}

///|
pub fn RoleBindingRecord::to_json(self : RoleBindingRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["userid"] = Json::number(self.userid.to_double())
  m["role"] = Json::string(self.role)
  m["regionScope"] = Json::string(self.region_scope)
  m["canExport"] = Json::boolean(self.can_export)
  m["canViewSensitive"] = Json::boolean(self.can_view_sensitive)
  m["revokedAt"] = Json::string(self.revoked_at)
  m["grantedBy"] = Json::number(self.granted_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_int().to_string()
    _ => fallback
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_i64(m : Map[String, Json], key : String, fallback : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) => @string.parse_int64(s.trim()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match m.get(key) {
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
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for it in items {
        match it {
          String(s) if s.trim().to_owned() != "" => out.push(s.trim().to_owned())
          _ => ()
        }
      }
    Some(String(s)) =>
      for part in s.split(",") {
        let trimmed = part.trim().to_owned()
        if trimmed != "" {
          out.push(trimmed)
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_json_str_array(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(items) =>
      for it in items {
        match it {
          String(s) if s.trim().to_owned() != "" => out.push(s.trim().to_owned())
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn mask_contact(raw : String) -> String {
  let s = raw.trim().to_owned()
  let n = s.length()
  if n == 0 {
    return ""
  }
  if n >= 7 {
    return s[:3].to_owned() + "****" + s[n - 4:].to_owned()
  }
  if n >= 4 {
    return "***" + s[n - 2:].to_owned()
  }
  "***"
}

///|
pub fn parse_ymd(ymd : String) -> (Int32, Int32, Int32)? {
  let clean = if ymd.length() >= 10 { ymd[:10].to_owned() } else { ymd }
  let parts : Array[String] = []
  for p in clean.split("-") {
    parts.push(p.to_owned())
  }
  if parts.length() != 3 {
    return None
  }
  let y = @string.parse_int(parts[0]) catch { _ => return None }
  let m = @string.parse_int(parts[1]) catch { _ => return None }
  let d = @string.parse_int(parts[2]) catch { _ => return None }
  if y < 1970 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31 {
    return None
  }
  Some((y, m, d))
}

///|
fn is_leap_year(y : Int32) -> Bool {
  (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

///|
fn days_in_month(y : Int32, m : Int32) -> Int32 {
  match m {
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    4 | 6 | 9 | 11 => 30
    2 => if is_leap_year(y) { 29 } else { 28 }
    _ => 30
  }
}

///|
fn pad2(n : Int32) -> String {
  if n < 10 {
    "0" + n.to_string()
  } else {
    n.to_string()
  }
}

///|
fn pad4(n : Int32) -> String {
  let s = n.to_string()
  if s.length() >= 4 {
    s
  } else if s.length() == 3 {
    "0" + s
  } else if s.length() == 2 {
    "00" + s
  } else {
    "000" + s
  }
}

///|
pub fn add_months_ymd(ymd : String, months : Int32) -> String {
  match parse_ymd(ymd) {
    None => ""
    Some((y, m, d)) => {
      let total = (y * 12 + (m - 1)) + months
      let ny = total / 12
      let nm = total % 12 + 1
      let max_d = days_in_month(ny, nm)
      let nd = if d > max_d { max_d } else { d }
      "\{pad4(ny)}-\{pad2(nm)}-\{pad2(nd)}"
    }
  }
}

///|
pub fn ymd_to_unix_days(ymd : String) -> Int64? {
  match parse_ymd(ymd) {
    None => None
    Some((y, m, d)) => {
      let sec = @plugin_kit.datetime_to_unix_sec(y, m, d)
      Some(sec / 86400L)
    }
  }
}

///|
pub fn days_between_ymd(earlier : String, later : String) -> Int32? {
  match (ymd_to_unix_days(earlier), ymd_to_unix_days(later)) {
    (Some(a), Some(b)) => Some((b - a).to_int())
    _ => None
  }
}

///|
pub fn hours_between_iso(start_iso : String, end_iso : String) -> Double {
  match
    (@plugin_kit.parse_iso_to_sec(start_iso), @plugin_kit.parse_iso_to_sec(end_iso)) {
    (Some(a), Some(b)) if b >= a => (b - a).to_double() / 3600.0
    _ => 0.0
  }
}

///|
pub fn today_ymd() -> String {
  @plugin_kit.format_date_utc(@plugin_kit.now_ms() + 8L * 3600L * 1000L)
}

///|
pub fn make_id(prefix : String, seq : Int64) -> String {
  let ms = @plugin_kit.now_ms()
  "\{prefix}_\{ms}_\{seq}"
}

///|
pub fn csv_formula_safe(val : String) -> String {
  if val.length() == 0 {
    return @plugin_kit.csv_escape("")
  }
  let c = val[0]
  let safe = if c == '=' || c == '+' || c == '-' || c == '@' || c == '\t' || c == '\r' {
    "'" + val
  } else {
    val
  }
  @plugin_kit.csv_escape(safe)
}

///|
pub fn parse_csv_lines(raw : String) -> Array[Array[String]] {
  let rows : Array[Array[String]] = []
  let mut cur_row : Array[String] = []
  let mut field = StringBuilder()
  let mut in_quotes = false
  let chars = raw.to_array()
  let n = chars.length()
  let mut i = 0
  while i < n {
    let ch = chars[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < n && chars[i + 1] == '"' {
          field.write_char('"')
          i += 2
          continue
        } else {
          in_quotes = false
          i += 1
          continue
        }
      } else {
        field.write_char(ch)
        i += 1
        continue
      }
    } else if ch == '"' {
      in_quotes = true
      i += 1
      continue
    } else if ch == ',' {
      cur_row.push(field.to_string().trim().to_owned())
      field = StringBuilder()
      i += 1
      continue
    } else if ch == '\r' {
      i += 1
      continue
    } else if ch == '\n' {
      cur_row.push(field.to_string().trim().to_owned())
      field = StringBuilder()
      if cur_row.length() > 1 || (cur_row.length() == 1 && cur_row[0] != "") {
        rows.push(cur_row)
      }
      cur_row = []
      i += 1
      continue
    } else {
      field.write_char(ch)
      i += 1
      continue
    }
  }
  cur_row.push(field.to_string().trim().to_owned())
  if cur_row.length() > 1 || (cur_row.length() == 1 && cur_row[0] != "") {
    rows.push(cur_row)
  }
  rows
}
