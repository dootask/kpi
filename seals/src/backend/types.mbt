///|
/// Core data types and JSON serializers for DooTask Seals & Stamping Ledger.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "印章内控助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  default_alert_dialog_id : Int32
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
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
pub(all) struct SealRecord {
  id : String
  seal_code : String
  name : String
  seal_type : String
  medium : String
  entity_name : String
  keeper_id : Int32
  keeper_name : String
  keeper_avatar : String
  status : String
  allow_outing : Bool
  require_proof : Bool
  location : String
  current_request_id : String
  current_borrower_id : Int32
  current_borrower_name : String
  current_borrower_avatar : String
  checked_out_at : String
  expected_return_at : String
  disabled_reason : String
  remark : String
  usage_count : Int32
  outing_count : Int32
  is_overdue : Bool
  overdue_hours : Int32
  created_at : String
  updated_at : String
}

///|
pub fn SealRecord::to_json(self : SealRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sealCode"] = Json::string(self.seal_code)
  obj["name"] = Json::string(self.name)
  obj["sealType"] = Json::string(self.seal_type)
  obj["medium"] = Json::string(self.medium)
  obj["entityName"] = Json::string(self.entity_name)
  obj["keeperId"] = Json::number(self.keeper_id.to_double())
  obj["keeperName"] = Json::string(self.keeper_name)
  obj["keeperAvatar"] = Json::string(self.keeper_avatar)
  obj["status"] = Json::string(self.status)
  obj["allowOuting"] = Json::boolean(self.allow_outing)
  obj["requireProof"] = Json::boolean(self.require_proof)
  obj["location"] = Json::string(self.location)
  obj["currentRequestId"] = Json::string(self.current_request_id)
  obj["currentBorrowerId"] = Json::number(self.current_borrower_id.to_double())
  obj["currentBorrowerName"] = Json::string(self.current_borrower_name)
  obj["currentBorrowerAvatar"] = Json::string(self.current_borrower_avatar)
  obj["checkedOutAt"] = Json::string(self.checked_out_at)
  obj["expectedReturnAt"] = Json::string(self.expected_return_at)
  obj["disabledReason"] = Json::string(self.disabled_reason)
  obj["remark"] = Json::string(self.remark)
  obj["usageCount"] = Json::number(self.usage_count.to_double())
  obj["outingCount"] = Json::number(self.outing_count.to_double())
  obj["isOverdue"] = Json::boolean(self.is_overdue)
  obj["overdueHours"] = Json::number(self.overdue_hours.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct SealSnapshot {
  id : String
  seal_code : String
  name : String
  seal_type : String
  medium : String
  keeper_id : Int32
  keeper_name : String
  require_proof : Bool
}

///|
pub fn SealSnapshot::to_json(self : SealSnapshot) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sealCode"] = Json::string(self.seal_code)
  obj["name"] = Json::string(self.name)
  obj["sealType"] = Json::string(self.seal_type)
  obj["medium"] = Json::string(self.medium)
  obj["keeperId"] = Json::number(self.keeper_id.to_double())
  obj["keeperName"] = Json::string(self.keeper_name)
  obj["requireProof"] = Json::boolean(self.require_proof)
  Json::object(obj)
}

///|
pub(all) struct ApprovalStep {
  step : Int32
  role_label : String
  approver_id : Int32
  approver_name : String
  approver_avatar : String
  status : String
  comment : String
  acted_at : String
}

///|
pub fn ApprovalStep::to_json(self : ApprovalStep) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["step"] = Json::number(self.step.to_double())
  obj["roleLabel"] = Json::string(self.role_label)
  obj["approverId"] = Json::number(self.approver_id.to_double())
  obj["approverName"] = Json::string(self.approver_name)
  obj["approverAvatar"] = Json::string(self.approver_avatar)
  obj["status"] = Json::string(self.status)
  obj["comment"] = Json::string(self.comment)
  obj["actedAt"] = Json::string(self.acted_at)
  Json::object(obj)
}

///|
pub(all) struct UploadedFileRecord {
  id : String
  request_id : String
  kind : String
  original_name : String
  stored_name : String
  mime : String
  size_bytes : Int32
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn UploadedFileRecord::to_json(self : UploadedFileRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["requestId"] = Json::string(self.request_id)
  obj["kind"] = Json::string(self.kind)
  obj["originalName"] = Json::string(self.original_name)
  obj["mime"] = Json::string(self.mime)
  obj["sizeBytes"] = Json::number(self.size_bytes.to_double())
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["uploadedByName"] = Json::string(self.uploaded_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct AuditLogRecord {
  id : String
  request_id : String
  usage_no : String
  seal_id : String
  seal_name : String
  action : String
  actor_id : Int32
  actor_name : String
  actor_avatar : String
  detail : String
  created_at : String
}

///|
pub fn AuditLogRecord::to_json(self : AuditLogRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["requestId"] = Json::string(self.request_id)
  obj["usageNo"] = Json::string(self.usage_no)
  obj["sealId"] = Json::string(self.seal_id)
  obj["sealName"] = Json::string(self.seal_name)
  obj["action"] = Json::string(self.action)
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["actorAvatar"] = Json::string(self.actor_avatar)
  obj["detail"] = Json::string(self.detail)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct SealRequestRecord {
  id : String
  request_no : String
  usage_no : String
  mode : String
  status : String
  seal_ids : Array[String]
  seals : Array[SealSnapshot]
  doc_title : String
  doc_type : String
  counterparty : String
  amount : Double
  copies : Int32
  stamp_method : String
  project_id : Int32?
  project_name : String
  reason : String
  expected_return_at : String
  outing_location : String
  companion_id : Int32
  companion_name : String
  companion_avatar : String
  applicant_id : Int32
  applicant_name : String
  applicant_avatar : String
  department : String
  approval_steps : Array[ApprovalStep]
  current_step_index : Int32
  current_approver_id : Int32
  current_approver_name : String
  draft_file_ids : Array[String]
  proof_file_ids : Array[String]
  draft_files : Array[UploadedFileRecord]
  proof_files : Array[UploadedFileRecord]
  require_proof : Bool
  stamped_by_id : Int32
  stamped_by_name : String
  stamped_at : String
  returned_at : String
  return_condition : String
  return_note : String
  archived_at : String
  reject_reason : String
  is_overdue : Bool
  overdue_hours : Int32
  borrowed_hours : Int32
  created_at : String
  updated_at : String
}

///|
pub fn SealRequestRecord::to_json(self : SealRequestRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["requestNo"] = Json::string(self.request_no)
  obj["usageNo"] = Json::string(self.usage_no)
  obj["mode"] = Json::string(self.mode)
  obj["status"] = Json::string(self.status)
  obj["sealIds"] = Json::array(self.seal_ids.map(s => Json::string(s)))
  obj["seals"] = Json::array(self.seals.map(s => s.to_json()))
  obj["docTitle"] = Json::string(self.doc_title)
  obj["docType"] = Json::string(self.doc_type)
  obj["counterparty"] = Json::string(self.counterparty)
  obj["amount"] = Json::number(self.amount)
  obj["copies"] = Json::number(self.copies.to_double())
  obj["stampMethod"] = Json::string(self.stamp_method)
  match self.project_id {
    Some(pid) if pid > 0 => obj["projectId"] = Json::number(pid.to_double())
    _ => obj["projectId"] = Json::null()
  }
  obj["projectName"] = Json::string(self.project_name)
  obj["reason"] = Json::string(self.reason)
  obj["expectedReturnAt"] = Json::string(self.expected_return_at)
  obj["outingLocation"] = Json::string(self.outing_location)
  obj["companionId"] = Json::number(self.companion_id.to_double())
  obj["companionName"] = Json::string(self.companion_name)
  obj["companionAvatar"] = Json::string(self.companion_avatar)
  obj["applicantId"] = Json::number(self.applicant_id.to_double())
  obj["applicantName"] = Json::string(self.applicant_name)
  obj["applicantAvatar"] = Json::string(self.applicant_avatar)
  obj["department"] = Json::string(self.department)
  obj["approvalSteps"] = Json::array(self.approval_steps.map(s => s.to_json()))
  obj["currentStepIndex"] = Json::number(self.current_step_index.to_double())
  obj["currentApproverId"] = Json::number(self.current_approver_id.to_double())
  obj["currentApproverName"] = Json::string(self.current_approver_name)
  obj["draftFileIds"] = Json::array(self.draft_file_ids.map(s => Json::string(s)))
  obj["proofFileIds"] = Json::array(self.proof_file_ids.map(s => Json::string(s)))
  obj["draftFiles"] = Json::array(self.draft_files.map(f => f.to_json()))
  obj["proofFiles"] = Json::array(self.proof_files.map(f => f.to_json()))
  obj["requireProof"] = Json::boolean(self.require_proof)
  obj["stampedById"] = Json::number(self.stamped_by_id.to_double())
  obj["stampedByName"] = Json::string(self.stamped_by_name)
  obj["stampedAt"] = Json::string(self.stamped_at)
  obj["returnedAt"] = Json::string(self.returned_at)
  obj["returnCondition"] = Json::string(self.return_condition)
  obj["returnNote"] = Json::string(self.return_note)
  obj["archivedAt"] = Json::string(self.archived_at)
  obj["rejectReason"] = Json::string(self.reject_reason)
  obj["isOverdue"] = Json::boolean(self.is_overdue)
  obj["overdueHours"] = Json::number(self.overdue_hours.to_double())
  obj["borrowedHours"] = Json::number(self.borrowed_hours.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct DashboardKpi {
  pending_my_approval_count : Int32
  pending_stamp_count : Int32
  checked_out_count : Int32
  overdue_outing_count : Int32
  pending_proof_count : Int32
  month_archived_count : Int32
  total_requests : Int32
  total_seals : Int32
  in_stock_seals : Int32
  disabled_seals : Int32
  badge_count : Int32
}

///|
pub fn DashboardKpi::to_json(self : DashboardKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["pendingMyApprovalCount"] = Json::number(
    self.pending_my_approval_count.to_double(),
  )
  obj["pendingStampCount"] = Json::number(self.pending_stamp_count.to_double())
  obj["checkedOutCount"] = Json::number(self.checked_out_count.to_double())
  obj["overdueOutingCount"] = Json::number(
    self.overdue_outing_count.to_double(),
  )
  obj["pendingProofCount"] = Json::number(self.pending_proof_count.to_double())
  obj["monthArchivedCount"] = Json::number(
    self.month_archived_count.to_double(),
  )
  obj["totalRequests"] = Json::number(self.total_requests.to_double())
  obj["totalSeals"] = Json::number(self.total_seals.to_double())
  obj["inStockSeals"] = Json::number(self.in_stock_seals.to_double())
  obj["disabledSeals"] = Json::number(self.disabled_seals.to_double())
  obj["badgeCount"] = Json::number(self.badge_count.to_double())
  Json::object(obj)
}

///|
pub(all) struct AlertSettings {
  default_alert_dialog_id : Int32
  default_alert_dialog_name : String
  overdue_alert_enabled : Bool
  notify_keeper_on_overdue : Bool
  notify_borrower_on_overdue : Bool
  notify_group_on_overdue : Bool
  default_legal_approver_id : Int32
  default_legal_approver_name : String
  default_legal_approver_avatar : String
}

///|
pub fn AlertSettings::to_json(self : AlertSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["defaultAlertDialogId"] = Json::number(
    self.default_alert_dialog_id.to_double(),
  )
  obj["defaultAlertDialogName"] = Json::string(self.default_alert_dialog_name)
  obj["overdueAlertEnabled"] = Json::boolean(self.overdue_alert_enabled)
  obj["notifyKeeperOnOverdue"] = Json::boolean(self.notify_keeper_on_overdue)
  obj["notifyBorrowerOnOverdue"] = Json::boolean(
    self.notify_borrower_on_overdue,
  )
  obj["notifyGroupOnOverdue"] = Json::boolean(self.notify_group_on_overdue)
  obj["defaultLegalApproverId"] = Json::number(
    self.default_legal_approver_id.to_double(),
  )
  obj["defaultLegalApproverName"] = Json::string(
    self.default_legal_approver_name,
  )
  obj["defaultLegalApproverAvatar"] = Json::string(
    self.default_legal_approver_avatar,
  )
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct DooTaskProjectLite {
  id : Int32
  name : String
  desc : String
}

///|
pub fn DooTaskProjectLite::to_json(self : DooTaskProjectLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["desc"] = Json::string(self.desc)
  Json::object(obj)
}

///|
pub(all) struct OverdueScanResult {
  scanned_outings : Int32
  overdue_outings : Int32
  alerts_sent : Int32
}

///|
pub fn OverdueScanResult::to_json(self : OverdueScanResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["scannedOutings"] = Json::number(self.scanned_outings.to_double())
  obj["overdueOutings"] = Json::number(self.overdue_outings.to_double())
  obj["alertsSent"] = Json::number(self.alerts_sent.to_double())
  Json::object(obj)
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
pub fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch {
        _ => fallback
      }
    _ => fallback
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => {
      let i = n.to_int()
      if i > 0 {
        Some(i)
      } else {
        None
      }
    }
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        let i = @string.parse_int(t) catch { _ => return None }
        if i > 0 {
          Some(i)
        } else {
          None
        }
      }
    }
    _ => None
  }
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
      @string.parse_double(s.trim().to_owned()) catch {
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
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let lower = s.trim().to_owned().to_lower()
      if lower == "true" || lower == "1" || lower == "yes" {
        true
      } else if lower == "false" || lower == "0" || lower == "no" {
        false
      } else {
        fallback
      }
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
        if it is String(s) {
          let t = s.trim().to_owned()
          if t != "" && !out.contains(t) {
            out.push(t)
          }
        }
      }
    _ => ()
  }
  out
}
