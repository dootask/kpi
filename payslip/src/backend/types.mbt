///|
/// Core types and JSON codecs for DooTask Payslip MoonBit Native backend.
/// Every JSON field name, nullability, and unit (cents = Int64) matches the original TypeScript API 1:1.

///|
pub const APP_VERSION : String = "0.3.0"

///|
pub const SETTING_BOT_TOKEN : String = "bot_token"

///|
pub const SETTING_BOT_USER_ID : String = "bot_userid"

///|
pub const SETTING_BOT_NAME : String = "bot_name"

///|
pub const SETTING_NOTIFY_TEMPLATE : String = "notify_template"

///|
pub const SETTING_VIEW_PASSWORD : String = "view_password_hash"

///|
pub const SETTING_COST_TOTAL_LIMIT : String = "cost_total_limit_cents"

///|
pub const SETTING_COST_PER_PERSON_LIMIT : String = "cost_perperson_limit_cents"

///|
pub const SETTING_COMPANY_NAME : String = "company_name"

///|
pub(all) struct AppConfig {
  data_dir : String
  db_path : String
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
  user_id : Int32
  is_admin : Bool
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PayslipItem {
  label : String
  amount : Int64 // cents
  item_type : String // "earning" | "deduction"
}

///|
pub fn PayslipItem::to_json(self : PayslipItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["label"] = Json::string(self.label)
  obj["amount"] = Json::number(self.amount.to_double())
  obj["type"] = Json::string(self.item_type)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Payslip {
  id : Int32
  user_id : Int32
  period : String
  gross : Int64
  deduction : Int64
  net : Int64
  items : Array[PayslipItem]
  remark : String?
  status : String // "draft" | "scheduled" | "issued" | "revoked"
  issued_at : String?
  scheduled_at : String?
  batch_id : Int32?
  notify_status : String? // "sent" | "failed" | None
  notified_at : String?
  viewed_at : String?
  acknowledged_at : String?
  feedback : String?
  has_signature : Bool
  created_by : Int32
  created_at : String
  updated_at : String
  mut employee_name : String?
  mut locked : Bool?
}

///|
fn opt_str_json(v : String?) -> Json {
  match v {
    Some(s) => Json::string(s)
    None => Json::null()
  }
}

///|
fn opt_int_json(v : Int32?) -> Json {
  match v {
    Some(i) => Json::number(i.to_double())
    None => Json::null()
  }
}

///|
fn opt_int64_json(v : Int64?) -> Json {
  match v {
    Some(i) => Json::number(i.to_double())
    None => Json::null()
  }
}

///|
pub fn Payslip::to_json(self : Payslip) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["period"] = Json::string(self.period)
  obj["gross"] = Json::number(self.gross.to_double())
  obj["deduction"] = Json::number(self.deduction.to_double())
  obj["net"] = Json::number(self.net.to_double())
  obj["items"] = Json::array(self.items.map(fn(it) { it.to_json() }))
  obj["remark"] = opt_str_json(self.remark)
  obj["status"] = Json::string(self.status)
  obj["issuedAt"] = opt_str_json(self.issued_at)
  obj["scheduledAt"] = opt_str_json(self.scheduled_at)
  obj["batchId"] = opt_int_json(self.batch_id)
  obj["notifyStatus"] = opt_str_json(self.notify_status)
  obj["notifiedAt"] = opt_str_json(self.notified_at)
  obj["viewedAt"] = opt_str_json(self.viewed_at)
  obj["acknowledgedAt"] = opt_str_json(self.acknowledged_at)
  obj["feedback"] = opt_str_json(self.feedback)
  obj["hasSignature"] = Json::boolean(self.has_signature)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  if self.employee_name is Some(name) {
    obj["employeeName"] = Json::string(name)
  }
  if self.locked is Some(l) {
    obj["locked"] = Json::boolean(l)
  }
  Json::object(obj)
}

///|
/// Redact a payslip for an employee who has not unlocked the view password.
pub fn redact_payslip(p : Payslip) -> Payslip {
  {
    ..p,
    gross: 0L,
    deduction: 0L,
    net: 0L,
    items: [],
    remark: None,
    feedback: None,
    locked: Some(true),
  }
}

///|
pub(all) struct PayslipPage {
  items : Array[Payslip]
  total : Int32
  page : Int32
  page_size : Int32
}

///|
pub fn PayslipPage::to_json(self : PayslipPage) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["items"] = Json::array(self.items.map(fn(p) { p.to_json() }))
  obj["total"] = Json::number(self.total.to_double())
  obj["page"] = Json::number(self.page.to_double())
  obj["pageSize"] = Json::number(self.page_size.to_double())
  Json::object(obj)
}

///|
pub(all) struct PayslipInput {
  user_id : Int32
  period : String
  gross : Int64
  deduction : Int64
  items : Array[PayslipItem]
  remark : String?
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SalaryTemplateItem {
  label : String
  item_type : String // "earning" | "deduction"
  default_amount : Int64?
}

///|
pub fn SalaryTemplateItem::to_json(self : SalaryTemplateItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["label"] = Json::string(self.label)
  obj["type"] = Json::string(self.item_type)
  obj["defaultAmount"] = opt_int64_json(self.default_amount)
  Json::object(obj)
}

///|
pub fn SalaryTemplateItem::to_db_json(self : SalaryTemplateItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["label"] = Json::string(self.label.trim().to_owned())
  obj["type"] = Json::string(self.item_type)
  obj["default_amount"] = opt_int64_json(self.default_amount)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SalaryTemplate {
  id : Int32
  name : String
  items : Array[SalaryTemplateItem]
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn SalaryTemplate::to_json(self : SalaryTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["items"] = Json::array(self.items.map(fn(it) { it.to_json() }))
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct SalaryTemplateInput {
  name : String
  items : Array[SalaryTemplateItem]
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String?
}

///|
pub fn UserLite::to_json(self : UserLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email is Some(e) {
    obj["email"] = Json::string(e)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BatchCounts {
  draft : Int32
  scheduled : Int32
  issued : Int32
  revoked : Int32
}

///|
pub fn BatchCounts::to_json(self : BatchCounts) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["draft"] = Json::number(self.draft.to_double())
  obj["scheduled"] = Json::number(self.scheduled.to_double())
  obj["issued"] = Json::number(self.issued.to_double())
  obj["revoked"] = Json::number(self.revoked.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PayslipBatch {
  id : Int32
  period : String
  intent_status : String
  total : Int32
  created_by : Int32
  created_at : String
  counts : BatchCounts
}

///|
pub fn PayslipBatch::to_json(self : PayslipBatch) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["period"] = Json::string(self.period)
  obj["intentStatus"] = Json::string(self.intent_status)
  obj["total"] = Json::number(self.total.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["counts"] = self.counts.to_json()
  Json::object(obj)
}

///|
pub(all) struct BatchValidatedRow {
  idx : Int32
  user_id : Int32?
  mut employee_name : String?
  period : String
  gross : Int64
  deduction : Int64
  net : Int64
  items : Array[PayslipItem]
  remark : String?
  errors : Array[String]
}

///|
pub fn BatchValidatedRow::to_json(self : BatchValidatedRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["idx"] = Json::number(self.idx.to_double())
  obj["userId"] = opt_int_json(self.user_id)
  obj["employeeName"] = opt_str_json(self.employee_name)
  obj["period"] = Json::string(self.period)
  obj["gross"] = Json::number(self.gross.to_double())
  obj["deduction"] = Json::number(self.deduction.to_double())
  obj["net"] = Json::number(self.net.to_double())
  obj["items"] = Json::array(self.items.map(fn(it) { it.to_json() }))
  obj["remark"] = opt_str_json(self.remark)
  obj["errors"] = Json::array(self.errors.map(Json::string))
  Json::object(obj)
}

///|
pub(all) struct BatchCommitRow {
  idx : Int32
  user_id : Int32
  ok : Bool
  error : String?
}

///|
pub fn BatchCommitRow::to_json(self : BatchCommitRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["idx"] = Json::number(self.idx.to_double())
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["ok"] = Json::boolean(self.ok)
  if self.error is Some(e) {
    obj["error"] = Json::string(e)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PayslipDispute {
  id : Int32
  payslip_id : Int32
  user_id : Int32
  message : String
  status : String // "open" | "resolved"
  admin_reply : String?
  created_at : String
  resolved_at : String?
  period : String?
  net : Int64?
  mut employee_name : String?
}

///|
pub fn PayslipDispute::to_json(self : PayslipDispute) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["payslipId"] = Json::number(self.payslip_id.to_double())
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["message"] = Json::string(self.message)
  obj["status"] = Json::string(self.status)
  obj["adminReply"] = opt_str_json(self.admin_reply)
  obj["createdAt"] = Json::string(self.created_at)
  obj["resolvedAt"] = opt_str_json(self.resolved_at)
  if self.period is Some(p) {
    obj["period"] = Json::string(p)
  }
  if self.net is Some(n) {
    obj["net"] = Json::number(n.to_double())
  }
  if self.employee_name is Some(name) {
    obj["employeeName"] = Json::string(name)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AuditLogEntry {
  id : Int32
  actor_user_id : Int32
  mut actor_name : String?
  action : String
  target_type : String?
  target_id : String?
  detail : String?
  created_at : String
}

///|
pub fn AuditLogEntry::to_json(self : AuditLogEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["actorUserId"] = Json::number(self.actor_user_id.to_double())
  if self.actor_name is Some(name) {
    obj["actorName"] = Json::string(name)
  }
  obj["action"] = Json::string(self.action)
  obj["targetType"] = opt_str_json(self.target_type)
  obj["targetId"] = opt_str_json(self.target_id)
  obj["detail"] = opt_str_json(self.detail)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct AckArchiveMeta {
  archive_id : Int32
  payslip_id : Int32
  user_id : Int32
  period : String
  net : Int64
  acknowledged_at : String
  had_signature : Bool
  reason : String
}

///|
pub fn AckArchiveMeta::to_json(
  self : AckArchiveMeta,
  trigger~ : String = "",
  batch_id? : Int32,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["archiveId"] = Json::number(self.archive_id.to_double())
  obj["payslipId"] = Json::number(self.payslip_id.to_double())
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["period"] = Json::string(self.period)
  obj["net"] = Json::number(self.net.to_double())
  obj["acknowledgedAt"] = Json::string(self.acknowledged_at)
  obj["hadSignature"] = Json::boolean(self.had_signature)
  obj["reason"] = Json::string(self.reason)
  if trigger != "" {
    obj["trigger"] = Json::string(trigger)
  }
  if batch_id is Some(bid) {
    obj["batchId"] = Json::number(bid.to_double())
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CostConfig {
  monthly_total_cents : Int64?
  per_person_net_cents : Int64?
  company_name : String?
}

///|
pub fn CostConfig::to_json(self : CostConfig) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["monthlyTotalCents"] = opt_int64_json(self.monthly_total_cents)
  obj["perPersonNetCents"] = opt_int64_json(self.per_person_net_cents)
  obj["companyName"] = opt_str_json(self.company_name)
  Json::object(obj)
}

///|
pub(all) struct IssueEntry {
  user_id : Int32
  period : String
  gross : Int64
  net : Int64
  name : String?
}

///|
pub(all) struct PerPersonBreach {
  user_id : Int32
  name : String
  net_cents : Int64
  limit_cents : Int64
  over_by_cents : Int64
}

///|
pub fn PerPersonBreach::to_json(self : PerPersonBreach) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["name"] = Json::string(self.name)
  obj["netCents"] = Json::number(self.net_cents.to_double())
  obj["limitCents"] = Json::number(self.limit_cents.to_double())
  obj["overByCents"] = Json::number(self.over_by_cents.to_double())
  Json::object(obj)
}

///|
pub(all) struct CostBreachResult {
  period : String
  total_exceeded : Bool
  projected_total_cents : Int64
  limit_total_cents : Int64?
  over_by_cents : Int64
  per_person : Array[PerPersonBreach]
}

///|
pub fn CostBreachResult::to_json(self : CostBreachResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["period"] = Json::string(self.period)
  obj["totalExceeded"] = Json::boolean(self.total_exceeded)
  obj["projectedTotalCents"] = Json::number(self.projected_total_cents.to_double())
  obj["limitTotalCents"] = opt_int64_json(self.limit_total_cents)
  obj["overByCents"] = Json::number(self.over_by_cents.to_double())
  obj["perPerson"] = Json::array(self.per_person.map(fn(p) { p.to_json() }))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BackupEntry {
  name : String
  size : Int64
  created_at : String
}

///|
pub fn BackupEntry::to_json(self : BackupEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(self.name)
  obj["size"] = Json::number(self.size.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct BatchAffectedRow {
  id : Int32
  user_id : Int32
  period : String
  net : Int64
  from_status : String
  archive_id : Int32?
}

///|
pub(all) struct BotConfig {
  token : String?
  userid : Int32?
  name : String?
}
