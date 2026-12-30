///|
pub const APP_VERSION : String = "0.2.3"

///|
pub const DEFAULT_BOT_NAME : String = "合同台账"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
#derive(Eq, @debug.Debug)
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
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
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
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UploadedFileRef {
  id : String
  name : String
  size : Int32
  mime_type : String
  url : String
  kind : String
}

///|
pub fn UploadedFileRef::to_json(self : UploadedFileRef) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["size"] = Json::number(self.size.to_double())
  obj["mimeType"] = Json::string(self.mime_type)
  obj["url"] = Json::string(self.url)
  obj["kind"] = Json::string(self.kind)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct StoredFileRow {
  id : String
  contract_id : String?
  kind : String
  original_name : String
  stored_name : String
  mime_type : String
  size : Int32
  created_at : String
}

///|
#derive(Eq, @debug.Debug)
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
  if self.desc != "" {
    obj["desc"] = Json::string(self.desc)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PaymentPlan {
  id : String
  contract_id : String
  stage_name : String
  planned_amount : Double
  planned_date : String
  status : String
  effective_status : String
  days_overdue : Int32
  actual_date : String?
  actual_amount : Double?
  invoice_status : String
  invoice_no : String
  voucher_attachments : Array[UploadedFileRef]
  notes : String
  sort_order : Int32
  created_at : String
  updated_at : String
}

///|
pub fn PaymentPlan::to_json(self : PaymentPlan) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["contractId"] = Json::string(self.contract_id)
  obj["stageName"] = Json::string(self.stage_name)
  obj["plannedAmount"] = Json::number(self.planned_amount)
  obj["plannedDate"] = Json::string(self.planned_date)
  obj["status"] = Json::string(self.status)
  obj["effectiveStatus"] = Json::string(self.effective_status)
  obj["daysOverdue"] = Json::number(self.days_overdue.to_double())
  obj["actualDate"] = match self.actual_date {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["actualAmount"] = match self.actual_amount {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["invoiceStatus"] = Json::string(self.invoice_status)
  obj["invoiceNo"] = Json::string(self.invoice_no)
  obj["voucherAttachments"] = Json::array(
    self.voucher_attachments.map(f => f.to_json()),
  )
  obj["notes"] = Json::string(self.notes)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PaymentPlanWithContract {
  plan : PaymentPlan
  contract_no : String
  contract_title : String
  direction : String
  counterparty_name : String
  currency : String
  owner_id : Int32
  owner_name : String
}

///|
pub fn PaymentPlanWithContract::to_json(self : PaymentPlanWithContract) -> Json {
  let obj : Map[String, Json] = Map([])
  let p = self.plan
  obj["id"] = Json::string(p.id)
  obj["contractId"] = Json::string(p.contract_id)
  obj["stageName"] = Json::string(p.stage_name)
  obj["plannedAmount"] = Json::number(p.planned_amount)
  obj["plannedDate"] = Json::string(p.planned_date)
  obj["status"] = Json::string(p.status)
  obj["effectiveStatus"] = Json::string(p.effective_status)
  obj["daysOverdue"] = Json::number(p.days_overdue.to_double())
  obj["actualDate"] = match p.actual_date {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["actualAmount"] = match p.actual_amount {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["invoiceStatus"] = Json::string(p.invoice_status)
  obj["invoiceNo"] = Json::string(p.invoice_no)
  obj["voucherAttachments"] = Json::array(
    p.voucher_attachments.map(f => f.to_json()),
  )
  obj["notes"] = Json::string(p.notes)
  obj["sortOrder"] = Json::number(p.sort_order.to_double())
  obj["createdAt"] = Json::string(p.created_at)
  obj["updatedAt"] = Json::string(p.updated_at)
  obj["contractNo"] = Json::string(self.contract_no)
  obj["contractTitle"] = Json::string(self.contract_title)
  obj["direction"] = Json::string(self.direction)
  obj["counterpartyName"] = Json::string(self.counterparty_name)
  obj["currency"] = Json::string(self.currency)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ContractSummaryMetrics {
  days_until_expiry : Int32?
  is_expiring_soon : Bool
  is_expired : Bool
  has_overdue_plan : Bool
  overdue_plan_count : Int32
  overdue_amount : Double
  planned_total : Double
  paid_amount : Double
  unpaid_amount : Double
  progress_percent : Int32
  plan_count : Int32
  paid_plan_count : Int32
}

///|
pub fn ContractSummaryMetrics::to_json(self : ContractSummaryMetrics) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["daysUntilExpiry"] = match self.days_until_expiry {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["isExpiringSoon"] = Json::boolean(self.is_expiring_soon)
  obj["isExpired"] = Json::boolean(self.is_expired)
  obj["hasOverduePlan"] = Json::boolean(self.has_overdue_plan)
  obj["overduePlanCount"] = Json::number(self.overdue_plan_count.to_double())
  obj["overdueAmount"] = Json::number(self.overdue_amount)
  obj["plannedTotal"] = Json::number(self.planned_total)
  obj["paidAmount"] = Json::number(self.paid_amount)
  obj["unpaidAmount"] = Json::number(self.unpaid_amount)
  obj["progressPercent"] = Json::number(self.progress_percent.to_double())
  obj["planCount"] = Json::number(self.plan_count.to_double())
  obj["paidPlanCount"] = Json::number(self.paid_plan_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Contract {
  id : String
  contract_no : String
  title : String
  direction : String
  category : String
  status : String
  counterparty_name : String
  counterparty_contact : String
  our_entity : String
  currency : String
  total_amount : Double
  sign_date : String
  start_date : String
  end_date : String?
  auto_renew : Bool
  remind_days_before : Int32
  owner_id : Int32
  owner_name : String
  owner_avatar : String
  cc_user_ids : Array[Int32]
  cc_users : Array[UserLite]
  project_id : Int32?
  project_name : String
  notes : String
  attachments : Array[UploadedFileRef]
  renewed_from_id : String?
  renewed_from_no : String?
  created_by : Int32
  created_at : String
  updated_at : String
  metrics : ContractSummaryMetrics
  plans : Array[PaymentPlan]?
}

///|
pub fn Contract::to_json(self : Contract, include_plans~ : Bool = true) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["contractNo"] = Json::string(self.contract_no)
  obj["title"] = Json::string(self.title)
  obj["direction"] = Json::string(self.direction)
  obj["category"] = Json::string(self.category)
  obj["status"] = Json::string(self.status)
  obj["counterpartyName"] = Json::string(self.counterparty_name)
  obj["counterpartyContact"] = Json::string(self.counterparty_contact)
  obj["ourEntity"] = Json::string(self.our_entity)
  obj["currency"] = Json::string(self.currency)
  obj["totalAmount"] = Json::number(self.total_amount)
  obj["signDate"] = Json::string(self.sign_date)
  obj["startDate"] = Json::string(self.start_date)
  obj["endDate"] = match self.end_date {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["autoRenew"] = Json::boolean(self.auto_renew)
  obj["remindDaysBefore"] = Json::number(self.remind_days_before.to_double())
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["ccUserIds"] = Json::array(
    self.cc_user_ids.map(id => Json::number(id.to_double())),
  )
  obj["ccUsers"] = Json::array(self.cc_users.map(u => u.to_json()))
  obj["projectId"] = match self.project_id {
    Some(pid) => Json::number(pid.to_double())
    None => Json::null()
  }
  obj["projectName"] = Json::string(self.project_name)
  obj["notes"] = Json::string(self.notes)
  obj["attachments"] = Json::array(self.attachments.map(f => f.to_json()))
  obj["renewedFromId"] = match self.renewed_from_id {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["renewedFromNo"] = match self.renewed_from_no {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["metrics"] = self.metrics.to_json()
  if include_plans {
    if self.plans is Some(ps) {
      obj["plans"] = Json::array(ps.map(p => p.to_json()))
    }
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DashboardKpi {
  receivable_total : Double
  receivable_paid : Double
  receivable_pending : Double
  payable_total : Double
  payable_paid : Double
  payable_pending : Double
  overdue_plan_count : Int32
  overdue_amount : Double
  expiring30_count : Int32
  total_contracts : Int32
  active_contracts : Int32
}

///|
pub fn DashboardKpi::to_json(self : DashboardKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["receivableTotal"] = Json::number(self.receivable_total)
  obj["receivablePaid"] = Json::number(self.receivable_paid)
  obj["receivablePending"] = Json::number(self.receivable_pending)
  obj["payableTotal"] = Json::number(self.payable_total)
  obj["payablePaid"] = Json::number(self.payable_paid)
  obj["payablePending"] = Json::number(self.payable_pending)
  obj["overduePlanCount"] = Json::number(self.overdue_plan_count.to_double())
  obj["overdueAmount"] = Json::number(self.overdue_amount)
  obj["expiring30Count"] = Json::number(self.expiring30_count.to_double())
  obj["totalContracts"] = Json::number(self.total_contracts.to_double())
  obj["activeContracts"] = Json::number(self.active_contracts.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AlertSettings {
  enabled : Bool
  expiry_alerts_enabled : Bool
  overdue_alerts_enabled : Bool
  default_remind_days : Int32
  tiers : Array[Int32]
}

///|
pub fn default_alert_settings() -> AlertSettings {
  {
    enabled: true,
    expiry_alerts_enabled: true,
    overdue_alerts_enabled: true,
    default_remind_days: 30,
    tiers: [30, 15, 7],
  }
}

///|
pub fn AlertSettings::to_json(self : AlertSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["enabled"] = Json::boolean(self.enabled)
  obj["expiryAlertsEnabled"] = Json::boolean(self.expiry_alerts_enabled)
  obj["overdueAlertsEnabled"] = Json::boolean(self.overdue_alerts_enabled)
  obj["defaultRemindDays"] = Json::number(self.default_remind_days.to_double())
  obj["tiers"] = Json::array(self.tiers.map(t => Json::number(t.to_double())))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub fn BotConfig::to_json(self : BotConfig) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = match self.userid {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["token"] = Json::string(self.token)
  obj["name"] = Json::string(self.name)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AlertScanResult {
  scanned_contracts : Int32
  expiry_alerts : Int32
  overdue_alerts : Int32
}

///|
pub fn AlertScanResult::to_json(self : AlertScanResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["scannedContracts"] = Json::number(self.scanned_contracts.to_double())
  obj["expiryAlerts"] = Json::number(self.expiry_alerts.to_double())
  obj["overdueAlerts"] = Json::number(self.overdue_alerts.to_double())
  Json::object(obj)
}

// ---- Permissions ----

///|
pub fn can_view_contract(user : AuthUser, contract : Contract) -> Bool {
  if user.is_admin {
    return true
  }
  if contract.owner_id == user.userid || contract.created_by == user.userid {
    return true
  }
  contract.cc_user_ids.contains(user.userid)
}

///|
pub fn can_edit_contract(user : AuthUser, contract : Contract) -> Bool {
  if user.is_admin {
    return true
  }
  contract.owner_id == user.userid || contract.created_by == user.userid
}

// ---- Enum Validators ----

///|
pub fn is_valid_direction(v : String) -> Bool {
  v == "receivable" || v == "payable" || v == "framework"
}

///|
pub fn is_valid_category(v : String) -> Bool {
  v == "sales" ||
  v == "maintenance" ||
  v == "cloud_saas" ||
  v == "procurement" ||
  v == "lease_admin" ||
  v == "nda"
}

///|
pub fn is_valid_contract_status(v : String) -> Bool {
  v == "draft" || v == "active" || v == "completed" || v == "terminated"
}

///|
pub fn is_valid_currency(v : String) -> Bool {
  v == "CNY" || v == "USD" || v == "HKD" || v == "EUR" || v == "JPY"
}

///|
pub fn is_valid_invoice_status(v : String) -> Bool {
  v == "unbilled" || v == "billed" || v == "not_required"
}

///|
pub fn is_valid_plan_status(v : String) -> Bool {
  v == "pending" || v == "paid"
}

// ---- JSON Parsing Helpers ----

///|
pub fn json_str(
  m : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => default_val
  }
}

///|
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    _ => None
  }
}

///|
pub fn json_int(
  m : Map[String, Json],
  key : String,
  default_val : Int32,
) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => {
      let t = s.trim().to_owned()
      @string.parse_int(t) catch { _ => default_val }
    }
    _ => default_val
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int(t) catch { _ => return None })
      }
    }
    _ => None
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
    Some(String(s)) => {
      let t = s.trim().to_owned()
      @string.parse_double(t) catch { _ => default_val }
    }
    _ => default_val
  }
}

///|
pub fn json_opt_double(m : Map[String, Json], key : String) -> Double? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n)
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_double(t) catch { _ => return None })
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(
  m : Map[String, Json],
  key : String,
  default_val : Bool,
) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    _ => default_val
  }
}

///|
pub fn parse_int_array_json(raw : String) -> Array[Int32] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_int_array_value(parsed)
}

///|
pub fn parse_int_array_value(j : Json) -> Array[Int32] {
  let out : Array[Int32] = []
  if j is Array(items) {
    for item in items {
      let n : Int32 = match item {
        Number(v, ..) => v.to_int()
        String(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
        _ => 0
      }
      if n > 0 && !out.contains(n) {
        out.push(n)
      }
    }
  }
  out
}

///|
pub fn parse_user_lites_json(raw : String) -> Array[UserLite] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_user_lites_value(parsed)
}

///|
pub fn parse_user_lites_value(j : Json) -> Array[UserLite] {
  let out : Array[UserLite] = []
  if j is Array(items) {
    for item in items {
      if item is Object(m) {
        let uid = json_int(m, "userid", 0)
        if uid > 0 {
          out.push({
            userid: uid,
            nickname: json_str(m, "nickname", "用户#\{uid}"),
            email: json_str(m, "email", ""),
            avatar: json_str(m, "avatar", ""),
          })
        }
      }
    }
  }
  out
}

///|
pub fn parse_file_refs_json(raw : String) -> Array[UploadedFileRef] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_file_refs_value(parsed)
}

///|
pub fn parse_file_refs_value(j : Json) -> Array[UploadedFileRef] {
  let out : Array[UploadedFileRef] = []
  if j is Array(items) {
    for item in items {
      if item is Object(m) {
        let id = json_str(m, "id", "").trim().to_owned()
        let name = json_str(m, "name", "").trim().to_owned()
        let url = json_str(m, "url", "").trim().to_owned()
        if id != "" && name != "" && url != "" {
          let raw_kind = json_str(m, "kind", "file")
          let kind = if raw_kind == "image" { "image" } else { "file" }
          let size = json_int(m, "size", 0)
          out.push({
            id,
            name,
            size: if size < 0 { 0 } else { size },
            mime_type: json_str(m, "mimeType", "application/octet-stream"),
            url,
            kind,
          })
        }
      }
    }
  }
  out
}
