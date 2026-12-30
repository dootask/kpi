///|
/// Core types, role helpers, and JSON serialization for Sales Commission.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "销售提成助手"

///|
pub const BPS_SCALE : Int64 = 10_000L

///|
pub const MAX_SAFE_CENTS : Int64 = 900_000_000_000_00L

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
  ops_user_ids : Array[Int32]
  payroll_user_ids : Array[Int32]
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
  is_supervisor : Bool
  is_ops : Bool
  is_payroll : Bool
  is_finance : Bool
  token : String
}

///|
pub fn AuthUser::can_manage_plans(self : AuthUser) -> Bool {
  self.is_admin || self.is_payroll
}

///|
pub fn AuthUser::can_manage_sales(self : AuthUser) -> Bool {
  self.is_admin || self.is_ops || self.is_payroll
}

///|
pub fn AuthUser::can_approve_statements(self : AuthUser) -> Bool {
  self.is_admin || self.is_supervisor
}

///|
pub fn AuthUser::can_lock_statements(self : AuthUser) -> Bool {
  self.is_admin || self.is_finance
}

///|
pub fn AuthUser::can_resolve_appeals(self : AuthUser) -> Bool {
  self.is_admin || self.is_payroll || self.is_supervisor || self.is_finance
}

///|
pub fn AuthUser::can_view_team(self : AuthUser) -> Bool {
  self.is_admin || self.is_supervisor || self.is_ops || self.is_payroll || self.is_finance
}

///|
pub fn AuthUser::roles_array(self : AuthUser) -> Array[String] {
  let roles : Array[String] = ["sales"]
  if self.is_supervisor {
    roles.push("supervisor")
  }
  if self.is_ops {
    roles.push("ops")
  }
  if self.is_payroll {
    roles.push("payroll")
  }
  if self.is_finance {
    roles.push("finance")
  }
  if self.is_admin {
    roles.push("admin")
  }
  roles
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  obj["isSupervisor"] = Json::boolean(self.is_supervisor)
  obj["isOps"] = Json::boolean(self.is_ops)
  obj["isPayroll"] = Json::boolean(self.is_payroll)
  obj["isFinance"] = Json::boolean(self.is_finance)
  obj["canManagePlans"] = Json::boolean(self.can_manage_plans())
  obj["canManageSales"] = Json::boolean(self.can_manage_sales())
  obj["canApproveStatements"] = Json::boolean(self.can_approve_statements())
  obj["canLockStatements"] = Json::boolean(self.can_lock_statements())
  obj["canViewTeam"] = Json::boolean(self.can_view_team())
  obj["roles"] = Json::array(self.roles_array().map(r => Json::string(r)))
  Json::object(obj)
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
  member_count : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["memberCount"] = Json::number(self.member_count.to_double())
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
pub(all) struct PlanTier {
  id : String
  plan_id : String
  sort_order : Int32
  min_cents : Int64
  max_cents : Int64 // -1 means infinity
  rate_bps : Int64
  fixed_cents : Int64
}

///|
pub fn PlanTier::to_json(self : PlanTier) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["planId"] = Json::string(self.plan_id)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["minCents"] = Json::number(self.min_cents.to_double())
  obj["maxCents"] = Json::number(self.max_cents.to_double())
  obj["rateBps"] = Json::number(self.rate_bps.to_double())
  obj["fixedCents"] = Json::number(self.fixed_cents.to_double())
  Json::object(obj)
}

///|
pub(all) struct PlanAssignment {
  id : String
  plan_id : String
  target_type : String // user | department | category
  target_id : String
  target_name : String
  is_probation : Bool
  effective_from : String
  effective_to : String
}

///|
pub fn PlanAssignment::to_json(self : PlanAssignment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["planId"] = Json::string(self.plan_id)
  obj["targetType"] = Json::string(self.target_type)
  obj["targetId"] = Json::string(self.target_id)
  obj["targetName"] = Json::string(self.target_name)
  obj["isProbation"] = Json::boolean(self.is_probation)
  obj["effectiveFrom"] = Json::string(self.effective_from)
  obj["effectiveTo"] = Json::string(self.effective_to)
  Json::object(obj)
}

///|
pub(all) struct CommissionPlan {
  id : String
  code : String
  name : String
  version : Int32
  parent_plan_id : String
  status : String // draft | active | archived
  scope_type : String // all | department | user | category
  scope_value : String
  effective_from : String
  effective_to : String
  basis : String // deal | invoice | receipt
  calc_mode : String // progressive | cliff
  split_mode : String // personal_cumulative | deal_pool
  deduct_tax : Bool
  deduct_cost : Bool
  min_margin_bps : Int64
  fixed_bonus_cents : Int64
  cap_cents : Int64
  floor_cents : Int64
  probation_bps : Int64
  carry_negative : Bool
  currency : String
  description : String
  created_by : Int32
  created_at : String
  updated_at : String
  tiers : Array[PlanTier]
  assignments : Array[PlanAssignment]
}

///|
pub fn CommissionPlan::to_json(self : CommissionPlan) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["name"] = Json::string(self.name)
  obj["version"] = Json::number(self.version.to_double())
  obj["parentPlanId"] = Json::string(self.parent_plan_id)
  obj["status"] = Json::string(self.status)
  obj["scopeType"] = Json::string(self.scope_type)
  obj["scopeValue"] = Json::string(self.scope_value)
  obj["effectiveFrom"] = Json::string(self.effective_from)
  obj["effectiveTo"] = Json::string(self.effective_to)
  obj["basis"] = Json::string(self.basis)
  obj["calcMode"] = Json::string(self.calc_mode)
  obj["splitMode"] = Json::string(self.split_mode)
  obj["deductTax"] = Json::boolean(self.deduct_tax)
  obj["deductCost"] = Json::boolean(self.deduct_cost)
  obj["minMarginBps"] = Json::number(self.min_margin_bps.to_double())
  obj["fixedBonusCents"] = Json::number(self.fixed_bonus_cents.to_double())
  obj["capCents"] = Json::number(self.cap_cents.to_double())
  obj["floorCents"] = Json::number(self.floor_cents.to_double())
  obj["probationBps"] = Json::number(self.probation_bps.to_double())
  obj["carryNegative"] = Json::boolean(self.carry_negative)
  obj["currency"] = Json::string(self.currency)
  obj["description"] = Json::string(self.description)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["tiers"] = Json::array(self.tiers.map(t => t.to_json()))
  obj["assignments"] = Json::array(self.assignments.map(a => a.to_json()))
  Json::object(obj)
}

///|
pub(all) struct SalesSplit {
  id : String
  sales_line_id : String
  user_id : Int32
  user_name : String
  bps : Int64
  sort_order : Int32
  is_team_bonus : Bool
}

///|
pub fn SalesSplit::to_json(self : SalesSplit) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["salesLineId"] = Json::string(self.sales_line_id)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["bps"] = Json::number(self.bps.to_double())
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["isTeamBonus"] = Json::boolean(self.is_team_bonus)
  Json::object(obj)
}

///|
pub(all) struct ReceiptRecord {
  id : String
  source_no : String
  sales_line_id : String
  order_no : String
  entry_type : String // receipt | refund
  amount_cents : Int64 // positive for receipt, negative for refund
  fee_cents : Int64 // payment/bank fee, not a sales refund
  occurred_date : String
  period : String
  remark : String
  created_by : Int32
  created_at : String
}

///|
pub fn ReceiptRecord::to_json(self : ReceiptRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sourceNo"] = Json::string(self.source_no)
  obj["salesLineId"] = Json::string(self.sales_line_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["entryType"] = Json::string(self.entry_type)
  obj["amountCents"] = Json::number(self.amount_cents.to_double())
  obj["feeCents"] = Json::number(self.fee_cents.to_double())
  obj["occurredDate"] = Json::string(self.occurred_date)
  obj["period"] = Json::string(self.period)
  obj["remark"] = Json::string(self.remark)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct SalesLine {
  id : String
  source_no : String
  order_no : String
  customer_name : String
  product_category : String
  department : String
  deal_date : String
  invoice_date : String
  period : String
  gross_amount_cents : Int64
  tax_rate_bps : Int64
  tax_amount_cents : Int64
  cost_cents : Int64
  has_cost : Bool
  invoiced_amount_cents : Int64
  collected_amount_cents : Int64
  refunded_amount_cents : Int64
  currency : String
  owner_frozen_at : String
  status : String // normal | exception
  exception_reason : String
  remark : String
  created_by : Int32
  created_at : String
  updated_at : String
  splits : Array[SalesSplit]
  receipts : Array[ReceiptRecord]
}

///|
pub fn SalesLine::to_json(self : SalesLine) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sourceNo"] = Json::string(self.source_no)
  obj["orderNo"] = Json::string(self.order_no)
  obj["customerName"] = Json::string(self.customer_name)
  obj["productCategory"] = Json::string(self.product_category)
  obj["department"] = Json::string(self.department)
  obj["dealDate"] = Json::string(self.deal_date)
  obj["invoiceDate"] = Json::string(self.invoice_date)
  obj["period"] = Json::string(self.period)
  obj["grossAmountCents"] = Json::number(self.gross_amount_cents.to_double())
  obj["taxRateBps"] = Json::number(self.tax_rate_bps.to_double())
  obj["taxAmountCents"] = Json::number(self.tax_amount_cents.to_double())
  obj["costCents"] = Json::number(self.cost_cents.to_double())
  obj["hasCost"] = Json::boolean(self.has_cost)
  obj["invoicedAmountCents"] = Json::number(
    self.invoiced_amount_cents.to_double(),
  )
  obj["collectedAmountCents"] = Json::number(
    self.collected_amount_cents.to_double(),
  )
  obj["refundedAmountCents"] = Json::number(
    self.refunded_amount_cents.to_double(),
  )
  obj["currency"] = Json::string(self.currency)
  obj["ownerFrozenAt"] = Json::string(self.owner_frozen_at)
  obj["status"] = Json::string(self.status)
  obj["exceptionReason"] = Json::string(self.exception_reason)
  obj["remark"] = Json::string(self.remark)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["splits"] = Json::array(self.splits.map(s => s.to_json()))
  obj["receipts"] = Json::array(self.receipts.map(r => r.to_json()))
  Json::object(obj)
}

///|
pub(all) struct EarningEntry {
  id : String
  period : String
  user_id : Int32
  user_name : String
  sales_line_id : String
  order_no : String
  customer_name : String
  product_category : String
  department : String
  receipt_id : String
  plan_id : String
  plan_code : String
  plan_name : String
  plan_version : Int32
  calc_mode : String
  entry_kind : String // commission | clawback | carry_forward | adjustment | team_bonus
  stage : String // estimated | payable | frozen
  statement_id : String
  base_cents : Int64
  cum_before_cents : Int64
  cum_after_cents : Int64
  split_bps : Int64
  rate_bps : Int64
  commission_cents : Int64
  triggered_tier_label : String
  formula_text : String
  formula_json : String
  plan_snapshot_json : String
  is_locked : Bool
  created_at : String
}

///|
pub fn EarningEntry::to_json(self : EarningEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["period"] = Json::string(self.period)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["salesLineId"] = Json::string(self.sales_line_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["customerName"] = Json::string(self.customer_name)
  obj["productCategory"] = Json::string(self.product_category)
  obj["department"] = Json::string(self.department)
  obj["receiptId"] = Json::string(self.receipt_id)
  obj["planId"] = Json::string(self.plan_id)
  obj["planCode"] = Json::string(self.plan_code)
  obj["planName"] = Json::string(self.plan_name)
  obj["planVersion"] = Json::number(self.plan_version.to_double())
  obj["calcMode"] = Json::string(self.calc_mode)
  obj["entryKind"] = Json::string(self.entry_kind)
  obj["stage"] = Json::string(self.stage)
  obj["statementId"] = Json::string(self.statement_id)
  obj["baseCents"] = Json::number(self.base_cents.to_double())
  obj["cumBeforeCents"] = Json::number(self.cum_before_cents.to_double())
  obj["cumAfterCents"] = Json::number(self.cum_after_cents.to_double())
  obj["splitBps"] = Json::number(self.split_bps.to_double())
  obj["rateBps"] = Json::number(self.rate_bps.to_double())
  obj["commissionCents"] = Json::number(self.commission_cents.to_double())
  obj["triggeredTierLabel"] = Json::string(self.triggered_tier_label)
  obj["formulaText"] = Json::string(self.formula_text)
  obj["formulaDetail"] = parse_json_or_null(self.formula_json)
  obj["isLocked"] = Json::boolean(self.is_locked)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct SettlementStatement {
  id : String
  statement_no : String
  period : String
  user_id : Int32
  user_name : String
  department : String
  status : String // draft | pending_confirm | disputed | confirmed | approved | locked | exported | paid
  estimated_cents : Int64
  gross_payable_cents : Int64
  clawback_cents : Int64
  carry_in_cents : Int64
  adjustment_cents : Int64
  disputed_held_cents : Int64
  net_payable_cents : Int64
  carry_out_cents : Int64
  entry_count : Int32
  disputed_count : Int32
  confirmed_at : String
  approved_by : Int32
  approved_by_name : String
  approved_at : String
  locked_by : Int32
  locked_by_name : String
  locked_at : String
  exported_at : String
  payout_ref : String
  paid_by : Int32
  paid_by_name : String
  paid_at : String
  created_at : String
  updated_at : String
}

///|
pub fn SettlementStatement::to_json(self : SettlementStatement) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["statementNo"] = Json::string(self.statement_no)
  obj["period"] = Json::string(self.period)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["department"] = Json::string(self.department)
  obj["status"] = Json::string(self.status)
  obj["estimatedCents"] = Json::number(self.estimated_cents.to_double())
  obj["grossPayableCents"] = Json::number(self.gross_payable_cents.to_double())
  obj["clawbackCents"] = Json::number(self.clawback_cents.to_double())
  obj["carryInCents"] = Json::number(self.carry_in_cents.to_double())
  obj["adjustmentCents"] = Json::number(self.adjustment_cents.to_double())
  obj["disputedHeldCents"] = Json::number(self.disputed_held_cents.to_double())
  obj["netPayableCents"] = Json::number(self.net_payable_cents.to_double())
  obj["carryOutCents"] = Json::number(self.carry_out_cents.to_double())
  obj["entryCount"] = Json::number(self.entry_count.to_double())
  obj["disputedCount"] = Json::number(self.disputed_count.to_double())
  obj["confirmedAt"] = Json::string(self.confirmed_at)
  obj["approvedBy"] = Json::number(self.approved_by.to_double())
  obj["approvedByName"] = Json::string(self.approved_by_name)
  obj["approvedAt"] = Json::string(self.approved_at)
  obj["lockedBy"] = Json::number(self.locked_by.to_double())
  obj["lockedByName"] = Json::string(self.locked_by_name)
  obj["lockedAt"] = Json::string(self.locked_at)
  obj["exportedAt"] = Json::string(self.exported_at)
  obj["payoutRef"] = Json::string(self.payout_ref)
  obj["paidBy"] = Json::number(self.paid_by.to_double())
  obj["paidByName"] = Json::string(self.paid_by_name)
  obj["paidAt"] = Json::string(self.paid_at)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct AppealRecord {
  id : String
  appeal_no : String
  statement_id : String
  earning_entry_id : String
  sales_line_id : String
  order_no : String
  period : String
  user_id : Int32
  user_name : String
  category : String // split | tier | refund | missing_receipt | other
  reason : String
  expected_delta_cents : Int64
  evidence_note : String
  evidence_files_json : String
  status : String // open | in_review | resolved_adjusted | rejected
  resolution_note : String
  resolved_delta_cents : Int64
  resolved_by : Int32
  resolved_by_name : String
  resolved_at : String
  task_converted : Bool
  task_id : Int32
  task_title : String
  created_at : String
  updated_at : String
}

///|
pub fn AppealRecord::to_json(self : AppealRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["appealNo"] = Json::string(self.appeal_no)
  obj["statementId"] = Json::string(self.statement_id)
  obj["earningEntryId"] = Json::string(self.earning_entry_id)
  obj["salesLineId"] = Json::string(self.sales_line_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["period"] = Json::string(self.period)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["category"] = Json::string(self.category)
  obj["reason"] = Json::string(self.reason)
  obj["expectedDeltaCents"] = Json::number(self.expected_delta_cents.to_double())
  obj["evidenceNote"] = Json::string(self.evidence_note)
  obj["evidenceFiles"] = parse_json_or_empty_array(self.evidence_files_json)
  obj["status"] = Json::string(self.status)
  obj["resolutionNote"] = Json::string(self.resolution_note)
  obj["resolvedDeltaCents"] = Json::number(self.resolved_delta_cents.to_double())
  obj["resolvedBy"] = Json::number(self.resolved_by.to_double())
  obj["resolvedByName"] = Json::string(self.resolved_by_name)
  obj["resolvedAt"] = Json::string(self.resolved_at)
  obj["taskConverted"] = Json::boolean(self.task_converted)
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["taskTitle"] = Json::string(self.task_title)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct AuditLog {
  id : String
  actor_id : Int32
  actor_name : String
  action : String
  entity_type : String
  entity_id : String
  before_state : String
  after_state : String
  reason : String
  diff_json : String
  created_at : String
}

///|
pub fn AuditLog::to_json(self : AuditLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["action"] = Json::string(self.action)
  obj["entityType"] = Json::string(self.entity_type)
  obj["entityId"] = Json::string(self.entity_id)
  obj["beforeState"] = Json::string(self.before_state)
  obj["afterState"] = Json::string(self.after_state)
  obj["reason"] = Json::string(self.reason)
  obj["diff"] = parse_json_or_null(self.diff_json)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct UploadRecord {
  id : String
  filename : String
  ext : String
  mime : String
  size : Int32
  is_image : Bool
  storage_name : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn UploadRecord::to_json(self : UploadRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["filename"] = Json::string(self.filename)
  obj["ext"] = Json::string(self.ext)
  obj["mime"] = Json::string(self.mime)
  obj["size"] = Json::number(self.size.to_double())
  obj["isImage"] = Json::boolean(self.is_image)
  obj["url"] = Json::string("/apps/commission/api/uploads/\{self.id}/download")
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub fn parse_json_or_null(raw : String) -> Json {
  let t = raw.trim().to_owned()
  if t == "" {
    return Json::null()
  }
  @json.parse(t) catch { _ => Json::string(raw) }
}

///|
pub fn parse_json_or_empty_array(raw : String) -> Json {
  let t = raw.trim().to_owned()
  if t == "" {
    return Json::array([])
  }
  @json.parse(t) catch { _ => Json::array([]) }
}

///|
pub fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => fallback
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
pub fn json_int64(m : Map[String, Json], key : String, fallback : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) => @string.parse_int64(s.trim().to_owned()) catch { _ => fallback }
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
      if l == "true" || l == "1" || l == "yes" {
        true
      } else if l == "false" || l == "0" || l == "no" {
        false
      } else {
        fallback
      }
    }
    _ => fallback
  }
}

///|
pub fn format_cents_rmb(cents : Int64) -> String {
  let neg = cents < 0L
  let abs_val = if neg { -cents } else { cents }
  let yuan = abs_val / 100L
  let rem = abs_val % 100L
  let rem_str = if rem < 10L { "0\{rem}" } else { "\{rem}" }
  if neg {
    "-¥\{yuan}.\{rem_str}"
  } else {
    "¥\{yuan}.\{rem_str}"
  }
}

///|
pub fn format_bps_pct(bps : Int64) -> String {
  let neg = bps < 0L
  let abs_val = if neg { -bps } else { bps }
  let whole = abs_val / 100L
  let frac = abs_val % 100L
  let prefix = if neg { "-" } else { "" }
  if frac == 0L {
    "\{prefix}\{whole}%"
  } else if frac % 10L == 0L {
    "\{prefix}\{whole}.\{frac / 10L}%"
  } else if frac < 10L {
    "\{prefix}\{whole}.0\{frac}%"
  } else {
    "\{prefix}\{whole}.\{frac}%"
  }
}

///|
/// Parse decimal yuan string (e.g. "1000.50", "-100", "12,000.00") strictly into integer cents without float drift.
pub fn parse_decimal_to_cents(raw : String) -> Int64? {
  let cleaned = raw.trim().to_owned().replace_all(old=",", new="").replace_all(old="¥", new="").replace_all(old="￥", new="")
  if cleaned == "" {
    return None
  }
  let mut neg = false
  let mut s = cleaned
  if s.has_prefix("-") {
    neg = true
    s = s[1:].to_owned()
  } else if s.has_prefix("+") {
    s = s[1:].to_owned()
  }
  if s == "" {
    return None
  }
  let parts : Array[String] = s.split(".").map(v => v.to_owned()).collect()
  if parts.length() > 2 {
    return None
  }
  let whole_str = if parts[0] == "" { "0" } else { parts[0] }
  let whole = @string.parse_int64(whole_str) catch { _ => return None }
  if whole < 0L {
    return None
  }
  let frac_cents : Int64 = if parts.length() == 2 {
    let f = parts[1]
    if f == "" {
      0L
    } else if f.length() == 1 {
      let d1 = @string.parse_int64(f) catch { _ => return None }
      d1 * 10L
    } else if f.length() == 2 {
      @string.parse_int64(f) catch { _ => return None }
    } else {
      let d2 = @string.parse_int64(f[:2].to_owned()) catch { _ => return None }
      let d3 = @string.parse_int64(f[2:3].to_owned()) catch { _ => return None }
      if d3 >= 5L { d2 + 1L } else { d2 }
    }
  } else {
    0L
  }
  let total = whole * 100L + frac_cents
  Some(if neg { -total } else { total })
}
