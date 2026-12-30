///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "订阅账单助手"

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
pub(all) struct UploadedFile {
  id : String
  filename : String
  ext : String
  mime : String
  size : Int32
  is_image : Bool
  storage_path : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn UploadedFile::to_json(self : UploadedFile) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["filename"] = Json::string(self.filename)
  obj["ext"] = Json::string(self.ext)
  obj["mime"] = Json::string(self.mime)
  obj["size"] = Json::number(self.size.to_double())
  obj["isImage"] = Json::boolean(self.is_image)
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct RenewalRecord {
  id : String
  subscription_id : String
  paid_date : String
  amount : Double
  currency : String
  exchange_rate : Double
  amount_cny : Double
  previous_due_date : String
  next_due_date : String
  invoice_no : String
  note : String
  recorded_by : Int32
  recorded_by_name : String
  attachments : Array[UploadedFile]
  created_at : String
}

///|
pub fn RenewalRecord::to_json(self : RenewalRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["subscriptionId"] = Json::string(self.subscription_id)
  obj["paidDate"] = Json::string(self.paid_date)
  obj["amount"] = Json::number(self.amount)
  obj["currency"] = Json::string(self.currency)
  obj["exchangeRate"] = Json::number(self.exchange_rate)
  obj["amountCny"] = Json::number(self.amount_cny)
  obj["previousDueDate"] = Json::string(self.previous_due_date)
  obj["nextDueDate"] = Json::string(self.next_due_date)
  obj["invoiceNo"] = Json::string(self.invoice_no)
  obj["note"] = Json::string(self.note)
  obj["recordedBy"] = Json::number(self.recorded_by.to_double())
  obj["recordedByName"] = Json::string(self.recorded_by_name)
  obj["attachments"] = Json::array(self.attachments.map(a => a.to_json()))
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct CostAllocation {
  department : String
  percent : Double
}

///|
pub fn CostAllocation::to_json(self : CostAllocation) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["department"] = Json::string(self.department)
  obj["percent"] = Json::number(self.percent)
  Json::object(obj)
}

///|
pub(all) struct SubscriptionSeat {
  id : String
  subscription_id : String
  userid : Int32
  user_name : String
  user_avatar : String
  account_email : String
  assigned_date : String
  last_active_date : String
  status : String
  note : String
  created_at : String
  updated_at : String
}

///|
pub fn SubscriptionSeat::to_json(self : SubscriptionSeat) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["subscriptionId"] = Json::string(self.subscription_id)
  obj["userid"] = Json::number(self.userid.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["userAvatar"] = Json::string(self.user_avatar)
  obj["accountEmail"] = Json::string(self.account_email)
  obj["assignedDate"] = Json::string(self.assigned_date)
  obj["lastActiveDate"] = Json::string(self.last_active_date)
  obj["status"] = Json::string(self.status)
  obj["note"] = Json::string(self.note)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct SeatSummary {
  total_seats : Int32
  assigned_count : Int32
  active_count : Int32
  idle_count : Int32
  reclaimed_count : Int32
  unassigned_count : Int32
  utilization_percent : Double
  unit_monthly_cny : Double
  wasted_monthly_cny : Double
  reclaimable_annual_cny : Double
}

///|
pub fn empty_seat_summary() -> SeatSummary {
  {
    total_seats: 0,
    assigned_count: 0,
    active_count: 0,
    idle_count: 0,
    reclaimed_count: 0,
    unassigned_count: 0,
    utilization_percent: 0.0,
    unit_monthly_cny: 0.0,
    wasted_monthly_cny: 0.0,
    reclaimable_annual_cny: 0.0,
  }
}

///|
pub fn SeatSummary::to_json(self : SeatSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["totalSeats"] = Json::number(self.total_seats.to_double())
  obj["assignedCount"] = Json::number(self.assigned_count.to_double())
  obj["activeCount"] = Json::number(self.active_count.to_double())
  obj["idleCount"] = Json::number(self.idle_count.to_double())
  obj["reclaimedCount"] = Json::number(self.reclaimed_count.to_double())
  obj["unassignedCount"] = Json::number(self.unassigned_count.to_double())
  obj["utilizationPercent"] = Json::number(self.utilization_percent)
  obj["unitMonthlyCny"] = Json::number(self.unit_monthly_cny)
  obj["wastedMonthlyCny"] = Json::number(self.wasted_monthly_cny)
  obj["reclaimableAnnualCny"] = Json::number(self.reclaimable_annual_cny)
  Json::object(obj)
}

///|
pub(all) struct SaveSeatInput {
  userid : Int32
  user_name : String
  user_avatar : String
  account_email : String
  assigned_date : String
  last_active_date : String
  status : String
  note : String
}

///|
pub(all) struct PriceHistoryPoint {
  id : String
  subscription_id : String
  recorded_date : String
  amount : Double
  currency : String
  exchange_rate : Double
  amount_cny : Double
  source : String
  note : String
  created_at : String
}

///|
pub fn PriceHistoryPoint::to_json(self : PriceHistoryPoint) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["subscriptionId"] = Json::string(self.subscription_id)
  obj["recordedDate"] = Json::string(self.recorded_date)
  obj["amount"] = Json::number(self.amount)
  obj["currency"] = Json::string(self.currency)
  obj["exchangeRate"] = Json::number(self.exchange_rate)
  obj["amountCny"] = Json::number(self.amount_cny)
  obj["source"] = Json::string(self.source)
  obj["note"] = Json::string(self.note)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PriceTrendItem {
  subscription_id : String
  sub_no : String
  name : String
  vendor : String
  department : String
  category : String
  billing_cycle : String
  currency : String
  previous_amount : Double
  current_amount : Double
  previous_amount_cny : Double
  current_amount_cny : Double
  change_percent : Double
  annual_delta_cny : Double
  last_changed_date : String
}

///|
pub fn PriceTrendItem::to_json(self : PriceTrendItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["subscriptionId"] = Json::string(self.subscription_id)
  obj["subNo"] = Json::string(self.sub_no)
  obj["name"] = Json::string(self.name)
  obj["vendor"] = Json::string(self.vendor)
  obj["department"] = Json::string(self.department)
  obj["category"] = Json::string(self.category)
  obj["billingCycle"] = Json::string(self.billing_cycle)
  obj["currency"] = Json::string(self.currency)
  obj["previousAmount"] = Json::number(self.previous_amount)
  obj["currentAmount"] = Json::number(self.current_amount)
  obj["previousAmountCny"] = Json::number(self.previous_amount_cny)
  obj["currentAmountCny"] = Json::number(self.current_amount_cny)
  obj["changePercent"] = Json::number(self.change_percent)
  obj["annualDeltaCny"] = Json::number(self.annual_delta_cny)
  obj["lastChangedDate"] = Json::string(self.last_changed_date)
  Json::object(obj)
}

///|
pub(all) struct DepartmentBudget {
  department : String
  annual_limit_cny : Double
  warning_threshold_pct : Int32
  note : String
  updated_by : Int32
  updated_at : String
}

///|
pub fn DepartmentBudget::to_json(self : DepartmentBudget) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["department"] = Json::string(self.department)
  obj["annualLimitCny"] = Json::number(self.annual_limit_cny)
  obj["warningThresholdPct"] = Json::number(
    self.warning_threshold_pct.to_double(),
  )
  obj["note"] = Json::string(self.note)
  obj["updatedBy"] = Json::number(self.updated_by.to_double())
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct DepartmentBudgetStatus {
  department : String
  annual_limit_cny : Double
  warning_threshold_pct : Int32
  annual_spend_cny : Double
  monthly_spend_cny : Double
  remaining_cny : Double
  usage_percent : Double
  status : String
  subscription_count : Int32
  note : String
}

///|
pub fn DepartmentBudgetStatus::to_json(self : DepartmentBudgetStatus) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["department"] = Json::string(self.department)
  obj["annualLimitCny"] = Json::number(self.annual_limit_cny)
  obj["warningThresholdPct"] = Json::number(
    self.warning_threshold_pct.to_double(),
  )
  obj["annualSpendCny"] = Json::number(self.annual_spend_cny)
  obj["monthlySpendCny"] = Json::number(self.monthly_spend_cny)
  obj["remainingCny"] = Json::number(self.remaining_cny)
  obj["usagePercent"] = Json::number(self.usage_percent)
  obj["status"] = Json::string(self.status)
  obj["subscriptionCount"] = Json::number(self.subscription_count.to_double())
  obj["note"] = Json::string(self.note)
  Json::object(obj)
}

///|
pub(all) struct BatchImportRowIssue {
  row_index : Int32
  name : String
  reason : String
}

///|
pub fn BatchImportRowIssue::to_json(self : BatchImportRowIssue) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["rowIndex"] = Json::number(self.row_index.to_double())
  obj["name"] = Json::string(self.name)
  obj["reason"] = Json::string(self.reason)
  Json::object(obj)
}

///|
pub(all) struct BatchImportResult {
  total_rows : Int32
  imported_count : Int32
  skipped_count : Int32
  failed_count : Int32
  created_ids : Array[String]
  skipped : Array[BatchImportRowIssue]
  errors : Array[BatchImportRowIssue]
}

///|
pub fn BatchImportResult::to_json(self : BatchImportResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["totalRows"] = Json::number(self.total_rows.to_double())
  obj["importedCount"] = Json::number(self.imported_count.to_double())
  obj["skippedCount"] = Json::number(self.skipped_count.to_double())
  obj["failedCount"] = Json::number(self.failed_count.to_double())
  obj["createdIds"] = Json::array(self.created_ids.map(s => Json::string(s)))
  obj["skipped"] = Json::array(self.skipped.map(i => i.to_json()))
  obj["errors"] = Json::array(self.errors.map(i => i.to_json()))
  Json::object(obj)
}

///|
pub(all) struct Subscription {
  id : String
  sub_no : String
  name : String
  vendor : String
  category : String
  department : String
  billing_cycle : String
  custom_cycle_days : Int32
  amount : Double
  currency : String
  exchange_rate : Double
  amount_cny : Double
  monthly_cost_cny : Double
  annual_cost_cny : Double
  auto_renew : Bool
  start_date : String
  next_billing_date : String
  days_until_due : Int32
  status : String
  effective_status : String
  is_overdue : Bool
  is_zombie_risk : Bool
  owner_id : Int32
  owner_name : String
  owner_avatar : String
  notify_dialog_id : Int32
  notify_dialog_name : String
  account_info : String
  notes : String
  seat_managed : Bool
  seat_total : Int32
  seat_unit_price : Double
  seat_summary : SeatSummary
  allocations : Array[CostAllocation]
  previous_amount_cny : Double
  price_change_percent : Double?
  last_renewed_at : String?
  renewal_count : Int32
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn Subscription::to_json(self : Subscription) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["subNo"] = Json::string(self.sub_no)
  obj["name"] = Json::string(self.name)
  obj["vendor"] = Json::string(self.vendor)
  obj["category"] = Json::string(self.category)
  obj["department"] = Json::string(self.department)
  obj["billingCycle"] = Json::string(self.billing_cycle)
  obj["customCycleDays"] = Json::number(self.custom_cycle_days.to_double())
  obj["amount"] = Json::number(self.amount)
  obj["currency"] = Json::string(self.currency)
  obj["exchangeRate"] = Json::number(self.exchange_rate)
  obj["amountCny"] = Json::number(self.amount_cny)
  obj["monthlyCostCny"] = Json::number(self.monthly_cost_cny)
  obj["annualCostCny"] = Json::number(self.annual_cost_cny)
  obj["autoRenew"] = Json::boolean(self.auto_renew)
  obj["startDate"] = Json::string(self.start_date)
  obj["nextBillingDate"] = Json::string(self.next_billing_date)
  obj["daysUntilDue"] = Json::number(self.days_until_due.to_double())
  obj["status"] = Json::string(self.status)
  obj["effectiveStatus"] = Json::string(self.effective_status)
  obj["isOverdue"] = Json::boolean(self.is_overdue)
  obj["isZombieRisk"] = Json::boolean(self.is_zombie_risk)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["notifyDialogId"] = Json::number(self.notify_dialog_id.to_double())
  obj["notifyDialogName"] = Json::string(self.notify_dialog_name)
  obj["accountInfo"] = Json::string(self.account_info)
  obj["notes"] = Json::string(self.notes)
  obj["seatManaged"] = Json::boolean(self.seat_managed)
  obj["seatTotal"] = Json::number(self.seat_total.to_double())
  obj["seatUnitPrice"] = Json::number(self.seat_unit_price)
  obj["seatSummary"] = self.seat_summary.to_json()
  obj["allocations"] = Json::array(self.allocations.map(a => a.to_json()))
  obj["previousAmountCny"] = Json::number(self.previous_amount_cny)
  obj["priceChangePercent"] = match self.price_change_percent {
    Some(p) => Json::number(p)
    None => Json::null()
  }
  obj["lastRenewedAt"] = match self.last_renewed_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["renewalCount"] = Json::number(self.renewal_count.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct SaveSubscriptionInput {
  name : String
  vendor : String
  category : String
  department : String
  billing_cycle : String
  custom_cycle_days : Int32
  amount : Double
  currency : String
  exchange_rate : Double
  auto_renew : Bool
  start_date : String
  next_billing_date : String
  owner_id : Int32
  owner_name : String
  owner_avatar : String
  notify_dialog_id : Int32
  notify_dialog_name : String
  account_info : String
  notes : String
  seat_managed : Bool
  seat_total : Int32
  seat_unit_price : Double
  allocations : Array[CostAllocation]
}

///|
pub(all) struct RecordRenewalInput {
  paid_date : String
  amount : Double
  currency : String
  exchange_rate : Double
  next_billing_date : String
  invoice_no : String
  note : String
  attachment_ids : Array[String]
}

///|
pub(all) struct AlertSettings {
  enabled : Bool
  tiers : Array[Int32]
  notify_owner_dm : Bool
  notify_group : Bool
  default_dialog_id : Int32
  default_dialog_name : String
  zombie_warning_days : Int32
  updated_at : String
}

///|
pub fn AlertSettings::to_json(self : AlertSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["enabled"] = Json::boolean(self.enabled)
  obj["tiers"] = Json::array(
    self.tiers.map(t => Json::number(t.to_double())),
  )
  obj["notifyOwnerDm"] = Json::boolean(self.notify_owner_dm)
  obj["notifyGroup"] = Json::boolean(self.notify_group)
  obj["defaultDialogId"] = Json::number(self.default_dialog_id.to_double())
  obj["defaultDialogName"] = Json::string(self.default_dialog_name)
  obj["zombieWarningDays"] = Json::number(self.zombie_warning_days.to_double())
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct AlertLog {
  id : String
  dedup_key : String
  subscription_id : String
  subscription_name : String
  due_date : String
  tier : String
  channel : String
  target_desc : String
  delivered : Bool
  message_summary : String
  sent_at : String
}

///|
pub fn AlertLog::to_json(self : AlertLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["dedupKey"] = Json::string(self.dedup_key)
  obj["subscriptionId"] = Json::string(self.subscription_id)
  obj["subscriptionName"] = Json::string(self.subscription_name)
  obj["dueDate"] = Json::string(self.due_date)
  obj["tier"] = Json::string(self.tier)
  obj["channel"] = Json::string(self.channel)
  obj["targetDesc"] = Json::string(self.target_desc)
  obj["delivered"] = Json::boolean(self.delivered)
  obj["messageSummary"] = Json::string(self.message_summary)
  obj["sentAt"] = Json::string(self.sent_at)
  Json::object(obj)
}

///|
pub(all) struct CostBreakdownItem {
  key : String
  label : String
  monthly_cost_cny : Double
  annual_cost_cny : Double
  count : Int32
  share_percent : Double
}

///|
pub fn CostBreakdownItem::to_json(self : CostBreakdownItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["key"] = Json::string(self.key)
  obj["label"] = Json::string(self.label)
  obj["monthlyCostCny"] = Json::number(self.monthly_cost_cny)
  obj["annualCostCny"] = Json::number(self.annual_cost_cny)
  obj["count"] = Json::number(self.count.to_double())
  obj["sharePercent"] = Json::number(self.share_percent)
  Json::object(obj)
}

///|
pub(all) struct DashboardKpi {
  active_count : Int32
  expiring_count : Int32
  overdue_count : Int32
  paused_count : Int32
  archived_count : Int32
  auto_renew_count : Int32
  zombie_risk_count : Int32
  monthly_fixed_cost_cny : Double
  annual_fixed_cost_cny : Double
  upcoming_30d_amount_cny : Double
  upcoming_7d_amount_cny : Double
  total_count : Int32
  seat_managed_count : Int32
  total_seats : Int32
  occupied_seats : Int32
  idle_seats : Int32
  wasted_monthly_cny : Double
  over_budget_dept_count : Int32
  warning_budget_dept_count : Int32
  price_hike_count : Int32
}

///|
pub fn DashboardKpi::to_json(self : DashboardKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["activeCount"] = Json::number(self.active_count.to_double())
  obj["expiringCount"] = Json::number(self.expiring_count.to_double())
  obj["overdueCount"] = Json::number(self.overdue_count.to_double())
  obj["pausedCount"] = Json::number(self.paused_count.to_double())
  obj["archivedCount"] = Json::number(self.archived_count.to_double())
  obj["autoRenewCount"] = Json::number(self.auto_renew_count.to_double())
  obj["zombieRiskCount"] = Json::number(self.zombie_risk_count.to_double())
  obj["monthlyFixedCostCny"] = Json::number(self.monthly_fixed_cost_cny)
  obj["annualFixedCostCny"] = Json::number(self.annual_fixed_cost_cny)
  obj["upcoming30dAmountCny"] = Json::number(self.upcoming_30d_amount_cny)
  obj["upcoming7dAmountCny"] = Json::number(self.upcoming_7d_amount_cny)
  obj["totalCount"] = Json::number(self.total_count.to_double())
  obj["seatManagedCount"] = Json::number(self.seat_managed_count.to_double())
  obj["totalSeats"] = Json::number(self.total_seats.to_double())
  obj["occupiedSeats"] = Json::number(self.occupied_seats.to_double())
  obj["idleSeats"] = Json::number(self.idle_seats.to_double())
  obj["wastedMonthlyCny"] = Json::number(self.wasted_monthly_cny)
  obj["overBudgetDeptCount"] = Json::number(
    self.over_budget_dept_count.to_double(),
  )
  obj["warningBudgetDeptCount"] = Json::number(
    self.warning_budget_dept_count.to_double(),
  )
  obj["priceHikeCount"] = Json::number(self.price_hike_count.to_double())
  Json::object(obj)
}

///|
pub(all) struct DashboardSummary {
  kpi : DashboardKpi
  by_department : Array[CostBreakdownItem]
  by_category : Array[CostBreakdownItem]
  upcoming_items : Array[Subscription]
  zombie_risk_items : Array[Subscription]
  department_budgets : Array[DepartmentBudgetStatus]
  price_trends : Array[PriceTrendItem]
}

///|
pub fn DashboardSummary::to_json(self : DashboardSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["kpi"] = self.kpi.to_json()
  obj["byDepartment"] = Json::array(self.by_department.map(i => i.to_json()))
  obj["byCategory"] = Json::array(self.by_category.map(i => i.to_json()))
  obj["upcomingItems"] = Json::array(self.upcoming_items.map(s => s.to_json()))
  obj["zombieRiskItems"] = Json::array(
    self.zombie_risk_items.map(s => s.to_json()),
  )
  obj["departmentBudgets"] = Json::array(
    self.department_budgets.map(b => b.to_json()),
  )
  obj["priceTrends"] = Json::array(self.price_trends.map(p => p.to_json()))
  Json::object(obj)
}

///|
pub(all) struct CalendarEvent {
  date : String
  subscription_id : String
  sub_no : String
  name : String
  vendor : String
  category : String
  department : String
  billing_cycle : String
  amount : Double
  currency : String
  amount_cny : Double
  auto_renew : Bool
  effective_status : String
  days_until_due : Int32
  is_projected : Bool
}

///|
pub fn CalendarEvent::to_json(self : CalendarEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["date"] = Json::string(self.date)
  obj["subscriptionId"] = Json::string(self.subscription_id)
  obj["subNo"] = Json::string(self.sub_no)
  obj["name"] = Json::string(self.name)
  obj["vendor"] = Json::string(self.vendor)
  obj["category"] = Json::string(self.category)
  obj["department"] = Json::string(self.department)
  obj["billingCycle"] = Json::string(self.billing_cycle)
  obj["amount"] = Json::number(self.amount)
  obj["currency"] = Json::string(self.currency)
  obj["amountCny"] = Json::number(self.amount_cny)
  obj["autoRenew"] = Json::boolean(self.auto_renew)
  obj["effectiveStatus"] = Json::string(self.effective_status)
  obj["daysUntilDue"] = Json::number(self.days_until_due.to_double())
  obj["isProjected"] = Json::boolean(self.is_projected)
  Json::object(obj)
}

///|
pub(all) struct AlertScanResult {
  scanned_count : Int32
  alerts_triggered : Int32
  delivered_count : Int32
  skipped_duplicate_count : Int32
}

///|
pub fn AlertScanResult::to_json(self : AlertScanResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["scannedCount"] = Json::number(self.scanned_count.to_double())
  obj["alertsTriggered"] = Json::number(self.alerts_triggered.to_double())
  obj["deliveredCount"] = Json::number(self.delivered_count.to_double())
  obj["skippedDuplicateCount"] = Json::number(
    self.skipped_duplicate_count.to_double(),
  )
  Json::object(obj)
}

///|
pub fn json_str(m : Map[String, Json], key : String, default_val : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => default_val
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, default_val : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch {
        _ => default_val
      }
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
    Some(String(s)) =>
      @string.parse_double(s.trim().to_owned()) catch {
        _ => default_val
      }
    _ => default_val
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, default_val : Bool) -> Bool {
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
        default_val
      }
    }
    _ => default_val
  }
}
