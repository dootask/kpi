///|
/// Core data types and JSON serializers for DooTask Expenses & Budgets.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "费用报销助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  finance_user_ids : Array[Int32]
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
  is_finance : Bool
  token : String
}

///|
pub fn AuthUser::can_view_all(self : AuthUser) -> Bool {
  self.is_admin || self.is_finance
}

///|
pub fn AuthUser::can_payout(self : AuthUser) -> Bool {
  self.is_admin || self.is_finance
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
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  Json::object(m)
}

///|
pub(all) struct ApproverStep {
  userid : Int32
  nickname : String
  avatar : String
}

///|
pub fn ApproverStep::to_json(self : ApproverStep) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["avatar"] = Json::string(self.avatar)
  Json::object(m)
}

///|
pub(all) struct DooTaskProjectLite {
  id : Int32
  name : String
  desc : String
}

///|
pub fn DooTaskProjectLite::to_json(self : DooTaskProjectLite) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(self.id.to_double())
  m["name"] = Json::string(self.name)
  m["desc"] = Json::string(self.desc)
  Json::object(m)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub(all) struct BankAccount {
  userid : Int32
  account_name : String
  bank_name : String
  account_no : String
  updated_at : Int64
}

///|
pub fn BankAccount::to_json(
  self : BankAccount,
  mask_account~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["accountName"] = Json::string(self.account_name)
  m["bankName"] = Json::string(self.bank_name)
  m["accountNo"] = Json::string(
    if mask_account { mask_bank_card(self.account_no) } else { self.account_no },
  )
  m["accountNoMasked"] = Json::string(mask_bank_card(self.account_no))
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub(all) struct ExpensePolicy {
  id : String
  category : String
  limit_type : String
  max_amount : Double
  enabled : Bool
  note : String
  updated_by : Int32
  updated_at : Int64
}

///|
pub fn ExpensePolicy::to_json(self : ExpensePolicy) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["category"] = Json::string(self.category)
  m["limitType"] = Json::string(self.limit_type)
  m["maxAmount"] = Json::number(self.max_amount)
  m["enabled"] = Json::boolean(self.enabled)
  m["note"] = Json::string(self.note)
  m["updatedBy"] = Json::number(self.updated_by.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub(all) struct BudgetPool {
  id : String
  name : String
  scope_type : String
  project_id : Int32?
  project_name : String
  department_name : String
  period_type : String
  period_label : String
  total_amount : Double
  warn_percent : Int32
  owner_userid : Int32
  owner_name : String
  active : Bool
  frozen_amount : Double
  spent_amount : Double
  available_amount : Double
  usage_percent : Int32
  is_warning : Bool
  is_exceeded : Bool
  created_at : Int64
  updated_at : Int64
}

///|
pub fn BudgetPool::to_json(self : BudgetPool) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["scopeType"] = Json::string(self.scope_type)
  m["projectId"] = match self.project_id {
    Some(pid) => Json::number(pid.to_double())
    None => Json::null()
  }
  m["projectName"] = Json::string(self.project_name)
  m["departmentName"] = Json::string(self.department_name)
  m["periodType"] = Json::string(self.period_type)
  m["periodLabel"] = Json::string(self.period_label)
  m["totalAmount"] = Json::number(self.total_amount)
  m["warnPercent"] = Json::number(self.warn_percent.to_double())
  m["ownerUserid"] = Json::number(self.owner_userid.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["active"] = Json::boolean(self.active)
  m["frozenAmount"] = Json::number(self.frozen_amount)
  m["spentAmount"] = Json::number(self.spent_amount)
  m["availableAmount"] = Json::number(self.available_amount)
  m["usagePercent"] = Json::number(self.usage_percent.to_double())
  m["isWarning"] = Json::boolean(self.is_warning)
  m["isExceeded"] = Json::boolean(self.is_exceeded)
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub(all) struct AdvanceLoan {
  id : String
  loan_no : String
  title : String
  applicant_id : Int32
  applicant_name : String
  department : String
  budget_id : String?
  budget_name : String
  amount : Double
  offset_amount : Double
  remaining_amount : Double
  purpose : String
  expected_repay_date : String
  approver_id : Int32
  approver_name : String
  bank_account_name : String
  bank_name : String
  bank_account_no : String
  status : String
  reject_reason : String
  receipt_no : String
  disbursed_at : Int64?
  created_at : Int64
  updated_at : Int64
}

///|
pub fn AdvanceLoan::to_json(
  self : AdvanceLoan,
  expose_full_bank~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["loanNo"] = Json::string(self.loan_no)
  m["title"] = Json::string(self.title)
  m["applicantId"] = Json::number(self.applicant_id.to_double())
  m["applicantName"] = Json::string(self.applicant_name)
  m["department"] = Json::string(self.department)
  m["budgetId"] = match self.budget_id {
    Some(bid) => Json::string(bid)
    None => Json::null()
  }
  m["budgetName"] = Json::string(self.budget_name)
  m["amount"] = Json::number(self.amount)
  m["offsetAmount"] = Json::number(self.offset_amount)
  m["remainingAmount"] = Json::number(self.remaining_amount)
  m["purpose"] = Json::string(self.purpose)
  m["expectedRepayDate"] = Json::string(self.expected_repay_date)
  m["approverId"] = Json::number(self.approver_id.to_double())
  m["approverName"] = Json::string(self.approver_name)
  m["bankAccountName"] = Json::string(self.bank_account_name)
  m["bankName"] = Json::string(self.bank_name)
  m["bankAccountNo"] = Json::string(
    if expose_full_bank {
      self.bank_account_no
    } else {
      mask_bank_card(self.bank_account_no)
    },
  )
  m["bankAccountNoMasked"] = Json::string(mask_bank_card(self.bank_account_no))
  m["status"] = Json::string(self.status)
  m["rejectReason"] = Json::string(self.reject_reason)
  m["receiptNo"] = Json::string(self.receipt_no)
  m["disbursedAt"] = match self.disbursed_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub(all) struct ExpenseItem {
  id : String
  claim_id : String
  sort_order : Int32
  category : String
  expense_date : String
  description : String
  amount : Double
  invoice_type : String
  tax_rate : Double
  amount_excl_tax : Double
  tax_amount : Double
  deductible_tax : Double
  invoice_no : String
  is_over_limit : Bool
  over_limit_delta : Double
  policy_limit : Double
  created_at : Int64
}

///|
pub fn ExpenseItem::to_json(self : ExpenseItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimId"] = Json::string(self.claim_id)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  m["category"] = Json::string(self.category)
  m["expenseDate"] = Json::string(self.expense_date)
  m["description"] = Json::string(self.description)
  m["amount"] = Json::number(self.amount)
  m["invoiceType"] = Json::string(self.invoice_type)
  m["taxRate"] = Json::number(self.tax_rate)
  m["amountExclTax"] = Json::number(self.amount_excl_tax)
  m["taxAmount"] = Json::number(self.tax_amount)
  m["deductibleTax"] = Json::number(self.deductible_tax)
  m["invoiceNo"] = Json::string(self.invoice_no)
  m["isOverLimit"] = Json::boolean(self.is_over_limit)
  m["overLimitDelta"] = Json::number(self.over_limit_delta)
  m["policyLimit"] = Json::number(self.policy_limit)
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub(all) struct ExpenseItemInput {
  category : String
  expense_date : String
  description : String
  amount : Double
  invoice_type : String
  tax_rate : Double
  invoice_no : String
}

///|
pub(all) struct ApprovalRecord {
  id : String
  claim_id : String
  step_index : Int32
  actor_id : Int32
  actor_name : String
  action : String
  comment : String
  target_userid : Int32?
  target_name : String
  created_at : Int64
}

///|
pub fn ApprovalRecord::to_json(self : ApprovalRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimId"] = Json::string(self.claim_id)
  m["stepIndex"] = Json::number(self.step_index.to_double())
  m["actorId"] = Json::number(self.actor_id.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["action"] = Json::string(self.action)
  m["comment"] = Json::string(self.comment)
  m["targetUserid"] = match self.target_userid {
    Some(uid) => Json::number(uid.to_double())
    None => Json::null()
  }
  m["targetName"] = Json::string(self.target_name)
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub(all) struct UploadedFileRecord {
  id : String
  claim_id : String
  filename : String
  stored_name : String
  mime : String
  size : Int32
  is_image : Bool
  uploaded_by : Int32
  created_at : Int64
}

///|
pub fn UploadedFileRecord::to_json(self : UploadedFileRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimId"] = Json::string(self.claim_id)
  m["filename"] = Json::string(self.filename)
  m["mime"] = Json::string(self.mime)
  m["size"] = Json::number(self.size.to_double())
  m["isImage"] = Json::boolean(self.is_image)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub(all) struct ExpenseClaim {
  id : String
  claim_no : String
  title : String
  applicant_id : Int32
  applicant_name : String
  department : String
  budget_id : String?
  budget_name : String
  project_id : Int32?
  project_name : String
  currency : String
  total_amount : Double
  net_excl_tax : Double
  deductible_tax : Double
  loan_id : String?
  loan_no : String
  loan_offset_amount : Double
  net_payout_amount : Double
  has_over_limit : Bool
  over_limit_amount : Double
  over_limit_reason : String
  bank_account_name : String
  bank_name : String
  bank_account_no : String
  status : String
  approvers : Array[ApproverStep]
  current_step : Int32
  current_approver_id : Int32
  payout_batch_id : String?
  payout_batch_no : String
  bank_receipt_no : String
  paid_at : Int64?
  paid_by : Int32?
  remark : String
  submitted_at : Int64?
  created_at : Int64
  updated_at : Int64
  items : Array[ExpenseItem]
  approvals : Array[ApprovalRecord]
  attachments : Array[UploadedFileRecord]
}

///|
pub fn ExpenseClaim::to_json(
  self : ExpenseClaim,
  expose_full_bank~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["claimNo"] = Json::string(self.claim_no)
  m["title"] = Json::string(self.title)
  m["applicantId"] = Json::number(self.applicant_id.to_double())
  m["applicantName"] = Json::string(self.applicant_name)
  m["department"] = Json::string(self.department)
  m["budgetId"] = match self.budget_id {
    Some(bid) => Json::string(bid)
    None => Json::null()
  }
  m["budgetName"] = Json::string(self.budget_name)
  m["projectId"] = match self.project_id {
    Some(pid) => Json::number(pid.to_double())
    None => Json::null()
  }
  m["projectName"] = Json::string(self.project_name)
  m["currency"] = Json::string(self.currency)
  m["totalAmount"] = Json::number(self.total_amount)
  m["netExclTax"] = Json::number(self.net_excl_tax)
  m["deductibleTax"] = Json::number(self.deductible_tax)
  m["loanId"] = match self.loan_id {
    Some(lid) => Json::string(lid)
    None => Json::null()
  }
  m["loanNo"] = Json::string(self.loan_no)
  m["loanOffsetAmount"] = Json::number(self.loan_offset_amount)
  m["netPayoutAmount"] = Json::number(self.net_payout_amount)
  m["hasOverLimit"] = Json::boolean(self.has_over_limit)
  m["overLimitAmount"] = Json::number(self.over_limit_amount)
  m["overLimitReason"] = Json::string(self.over_limit_reason)
  m["bankAccountName"] = Json::string(self.bank_account_name)
  m["bankName"] = Json::string(self.bank_name)
  m["bankAccountNo"] = Json::string(
    if expose_full_bank {
      self.bank_account_no
    } else {
      mask_bank_card(self.bank_account_no)
    },
  )
  m["bankAccountNoMasked"] = Json::string(mask_bank_card(self.bank_account_no))
  m["status"] = Json::string(self.status)
  m["approvers"] = Json::array(self.approvers.map(fn(a) { a.to_json() }))
  m["currentStep"] = Json::number(self.current_step.to_double())
  m["currentApproverId"] = Json::number(self.current_approver_id.to_double())
  m["payoutBatchId"] = match self.payout_batch_id {
    Some(pb) => Json::string(pb)
    None => Json::null()
  }
  m["payoutBatchNo"] = Json::string(self.payout_batch_no)
  m["bankReceiptNo"] = Json::string(self.bank_receipt_no)
  m["paidAt"] = match self.paid_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  m["paidBy"] = match self.paid_by {
    Some(uid) => Json::number(uid.to_double())
    None => Json::null()
  }
  m["remark"] = Json::string(self.remark)
  m["submittedAt"] = match self.submitted_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  m["items"] = Json::array(self.items.map(fn(i) { i.to_json() }))
  m["approvals"] = Json::array(self.approvals.map(fn(a) { a.to_json() }))
  m["attachments"] = Json::array(self.attachments.map(fn(f) { f.to_json() }))
  Json::object(m)
}

///|
pub(all) struct PayoutBatch {
  id : String
  batch_no : String
  title : String
  bank_receipt_no : String
  total_amount : Double
  claim_count : Int32
  payer_id : Int32
  payer_name : String
  note : String
  paid_at : Int64
  created_at : Int64
  claim_nos : Array[String]
}

///|
pub fn PayoutBatch::to_json(self : PayoutBatch) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["batchNo"] = Json::string(self.batch_no)
  m["title"] = Json::string(self.title)
  m["bankReceiptNo"] = Json::string(self.bank_receipt_no)
  m["totalAmount"] = Json::number(self.total_amount)
  m["claimCount"] = Json::number(self.claim_count.to_double())
  m["payerId"] = Json::number(self.payer_id.to_double())
  m["payerName"] = Json::string(self.payer_name)
  m["note"] = Json::string(self.note)
  m["paidAt"] = Json::number(self.paid_at.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["claimNos"] = Json::array(self.claim_nos.map(fn(s) { Json::string(s) }))
  Json::object(m)
}

///|
pub(all) struct DashboardKpi {
  pending_my_approval_count : Int32
  pending_payout_count : Int32
  pending_payout_amount : Double
  month_total_amount : Double
  month_deductible_tax : Double
  over_limit_count : Int32
  total_claims : Int32
  unsettled_loan_amount : Double
}

///|
pub fn DashboardKpi::to_json(self : DashboardKpi) -> Json {
  let m : Map[String, Json] = Map([])
  m["pendingMyApprovalCount"] = Json::number(
    self.pending_my_approval_count.to_double(),
  )
  m["pendingPayoutCount"] = Json::number(self.pending_payout_count.to_double())
  m["pendingPayoutAmount"] = Json::number(self.pending_payout_amount)
  m["monthTotalAmount"] = Json::number(self.month_total_amount)
  m["monthDeductibleTax"] = Json::number(self.month_deductible_tax)
  m["overLimitCount"] = Json::number(self.over_limit_count.to_double())
  m["totalClaims"] = Json::number(self.total_claims.to_double())
  m["unsettledLoanAmount"] = Json::number(self.unsettled_loan_amount)
  Json::object(m)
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
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
    _ => None
  }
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
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => {
      let v = n.to_int()
      if v > 0 { Some(v) } else { None }
    }
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        let v = @string.parse_int(t) catch { _ => return None }
        if v > 0 { Some(v) } else { None }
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
      @string.parse_double(s.trim().to_owned()) catch { _ => fallback }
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
      if lower == "true" || lower == "1" {
        true
      } else if lower == "false" || lower == "0" {
        false
      } else {
        fallback
      }
    }
    _ => fallback
  }
}
