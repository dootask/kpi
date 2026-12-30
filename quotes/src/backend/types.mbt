///|
/// Core types, DTOs, and JSON serialization for DooTask Quotes & Statements.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "报价对账助手"

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  default_company_name : String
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
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(m)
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
pub(all) struct CompanySettings {
  company_name : String
  bank_info : String
  default_terms : String
  default_currency : String
  default_tax_rate : Double
}

///|
pub fn CompanySettings::to_json(self : CompanySettings) -> Json {
  let m : Map[String, Json] = Map([])
  m["companyName"] = Json::string(self.company_name)
  m["bankInfo"] = Json::string(self.bank_info)
  m["defaultTerms"] = Json::string(self.default_terms)
  m["defaultCurrency"] = Json::string(self.default_currency)
  m["defaultTaxRate"] = Json::number(self.default_tax_rate)
  Json::object(m)
}

///|
pub(all) struct CatalogItem {
  id : String
  code : String
  name : String
  spec : String
  category : String
  unit : String
  unit_price : Double
  cost_price : Double
  tax_rate : Double
  currency : String
  active : Bool
  created_by : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub fn CatalogItem::to_json(self : CatalogItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["spec"] = Json::string(self.spec)
  m["category"] = Json::string(self.category)
  m["unit"] = Json::string(self.unit)
  m["unitPrice"] = Json::number(self.unit_price)
  m["costPrice"] = Json::number(self.cost_price)
  m["taxRate"] = Json::number(self.tax_rate)
  m["currency"] = Json::string(self.currency)
  m["active"] = Json::boolean(self.active)
  let margin = if self.unit_price > 0.0 {
    round2((self.unit_price - self.cost_price) / self.unit_price * 100.0)
  } else {
    0.0
  }
  m["grossMargin"] = Json::number(margin)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub(all) struct CatalogItemInput {
  code : String
  name : String
  spec : String
  category : String
  unit : String
  unit_price : Double
  cost_price : Double
  tax_rate : Double
  currency : String
  active : Bool
}

///|
pub(all) struct QuoteItemInput {
  catalog_item_id : String
  code : String
  name : String
  spec : String
  unit : String
  quantity : Double
  unit_price : Double
  cost_price : Double
  discount_percent : Double
  tax_rate : Double
}

///|
pub(all) struct QuoteItemRecord {
  id : String
  quote_id : String
  sort_order : Int32
  catalog_item_id : String
  code : String
  name : String
  spec : String
  unit : String
  quantity : Double
  unit_price : Double
  cost_price : Double
  discount_percent : Double
  tax_rate : Double
  line_subtotal : Double
  line_tax : Double
  line_total : Double
  line_cost : Double
}

///|
/// Internal JSON representation (includes internal costPrice & lineCost).
pub fn QuoteItemRecord::to_internal_json(self : QuoteItemRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["quoteId"] = Json::string(self.quote_id)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  m["catalogItemId"] = Json::string(self.catalog_item_id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["spec"] = Json::string(self.spec)
  m["unit"] = Json::string(self.unit)
  m["quantity"] = Json::number(self.quantity)
  m["unitPrice"] = Json::number(self.unit_price)
  m["costPrice"] = Json::number(self.cost_price)
  m["discountPercent"] = Json::number(self.discount_percent)
  m["taxRate"] = Json::number(self.tax_rate)
  m["lineSubtotal"] = Json::number(self.line_subtotal)
  m["lineTax"] = Json::number(self.line_tax)
  m["lineTotal"] = Json::number(self.line_total)
  m["lineCost"] = Json::number(self.line_cost)
  Json::object(m)
}

///|
/// Public customer-facing JSON representation.
/// STRICTLY strips internal costPrice and lineCost!
pub fn QuoteItemRecord::to_public_json(self : QuoteItemRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["spec"] = Json::string(self.spec)
  m["unit"] = Json::string(self.unit)
  m["quantity"] = Json::number(self.quantity)
  m["unitPrice"] = Json::number(self.unit_price)
  m["discountPercent"] = Json::number(self.discount_percent)
  m["taxRate"] = Json::number(self.tax_rate)
  m["lineSubtotal"] = Json::number(self.line_subtotal)
  m["lineTax"] = Json::number(self.line_tax)
  m["lineTotal"] = Json::number(self.line_total)
  Json::object(m)
}

///|
pub(all) struct QuoteEvent {
  id : String
  quote_id : String
  event_type : String
  actor_name : String
  actor_userid : Int32
  summary : String
  created_at : Int64
}

///|
pub fn QuoteEvent::to_json(self : QuoteEvent) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["quoteId"] = Json::string(self.quote_id)
  m["eventType"] = Json::string(self.event_type)
  m["actorName"] = Json::string(self.actor_name)
  m["actorUserid"] = Json::number(self.actor_userid.to_double())
  m["summary"] = Json::string(self.summary)
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub(all) struct QuoteRevisionSummary {
  id : String
  quote_no : String
  version : Int32
  is_latest : Bool
  status : String
  grand_total : Double
  subtotal_excl_tax : Double
  gross_margin : Double
  currency : String
  created_at : Int64
  updated_at : Int64
}

///|
pub fn QuoteRevisionSummary::to_json(self : QuoteRevisionSummary) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["quoteNo"] = Json::string(self.quote_no)
  m["version"] = Json::number(self.version.to_double())
  m["isLatest"] = Json::boolean(self.is_latest)
  m["status"] = Json::string(self.status)
  m["grandTotal"] = Json::number(self.grand_total)
  m["subtotalExclTax"] = Json::number(self.subtotal_excl_tax)
  m["grossMargin"] = Json::number(self.gross_margin)
  m["currency"] = Json::string(self.currency)
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub(all) struct QuoteRecord {
  id : String
  group_id : String
  quote_no : String
  version : Int32
  is_latest : Bool
  doc_type : String
  title : String
  status : String
  customer_name : String
  customer_contact : String
  customer_email : String
  customer_phone : String
  customer_address : String
  currency : String
  discount_type : String
  discount_value : Double
  subtotal_excl_tax : Double
  discount_total : Double
  tax_total : Double
  grand_total : Double
  cost_total : Double
  gross_profit : Double
  gross_margin : Double
  issue_date : String
  valid_until : String
  billing_period : String
  company_name : String
  bank_info : String
  terms : String
  notes : String
  internal_notes : String
  owner_userid : Int32
  owner_name : String
  owner_avatar : String
  cc_userids : Array[Int32]
  project_id : Int32
  share_token : String
  share_passcode : String
  share_expires_at : Int64
  view_count : Int32
  last_viewed_at : Int64
  confirmed_by_name : String
  confirmed_by_contact : String
  confirmed_remark : String
  signature_data : String
  signature_mode : String
  confirmed_at : Int64
  content_sha256 : String
  revision_comment : String
  revision_requested_by : String
  revision_requested_at : Int64
  created_by : Int32
  created_at : Int64
  updated_at : Int64
  items : Array[QuoteItemRecord]
  events : Array[QuoteEvent]
  revisions : Array[QuoteRevisionSummary]
}

///|
pub fn QuoteRecord::to_internal_json(self : QuoteRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["groupId"] = Json::string(self.group_id)
  m["quoteNo"] = Json::string(self.quote_no)
  m["version"] = Json::number(self.version.to_double())
  m["isLatest"] = Json::boolean(self.is_latest)
  m["docType"] = Json::string(self.doc_type)
  m["title"] = Json::string(self.title)
  m["status"] = Json::string(self.status)
  m["customerName"] = Json::string(self.customer_name)
  m["customerContact"] = Json::string(self.customer_contact)
  m["customerEmail"] = Json::string(self.customer_email)
  m["customerPhone"] = Json::string(self.customer_phone)
  m["customerAddress"] = Json::string(self.customer_address)
  m["currency"] = Json::string(self.currency)
  m["discountType"] = Json::string(self.discount_type)
  m["discountValue"] = Json::number(self.discount_value)
  m["subtotalExclTax"] = Json::number(self.subtotal_excl_tax)
  m["discountTotal"] = Json::number(self.discount_total)
  m["taxTotal"] = Json::number(self.tax_total)
  m["grandTotal"] = Json::number(self.grand_total)
  m["costTotal"] = Json::number(self.cost_total)
  m["grossProfit"] = Json::number(self.gross_profit)
  m["grossMargin"] = Json::number(self.gross_margin)
  m["issueDate"] = Json::string(self.issue_date)
  m["validUntil"] = Json::string(self.valid_until)
  m["billingPeriod"] = Json::string(self.billing_period)
  m["companyName"] = Json::string(self.company_name)
  m["bankInfo"] = Json::string(self.bank_info)
  m["terms"] = Json::string(self.terms)
  m["notes"] = Json::string(self.notes)
  m["internalNotes"] = Json::string(self.internal_notes)
  m["ownerUserid"] = Json::number(self.owner_userid.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["ownerAvatar"] = Json::string(self.owner_avatar)
  m["ccUserIds"] = Json::array(
    self.cc_userids.map(fn(id) { Json::number(id.to_double()) }),
  )
  m["projectId"] = Json::number(self.project_id.to_double())
  m["shareToken"] = Json::string(self.share_token)
  m["hasPasscode"] = Json::boolean(self.share_passcode != "")
  m["sharePasscode"] = Json::string(self.share_passcode)
  m["shareExpiresAt"] = Json::number(self.share_expires_at.to_double())
  m["viewCount"] = Json::number(self.view_count.to_double())
  m["lastViewedAt"] = Json::number(self.last_viewed_at.to_double())
  m["confirmedByName"] = Json::string(self.confirmed_by_name)
  m["confirmedByContact"] = Json::string(self.confirmed_by_contact)
  m["confirmedRemark"] = Json::string(self.confirmed_remark)
  m["signatureData"] = Json::string(self.signature_data)
  m["signatureMode"] = Json::string(self.signature_mode)
  m["confirmedAt"] = Json::number(self.confirmed_at.to_double())
  m["contentSha256"] = Json::string(self.content_sha256)
  m["revisionComment"] = Json::string(self.revision_comment)
  m["revisionRequestedBy"] = Json::string(self.revision_requested_by)
  m["revisionRequestedAt"] = Json::number(
    self.revision_requested_at.to_double(),
  )
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  m["items"] = Json::array(
    self.items.map(fn(it) { it.to_internal_json() }),
  )
  m["events"] = Json::array(self.events.map(fn(ev) { ev.to_json() }))
  m["revisions"] = Json::array(self.revisions.map(fn(rv) { rv.to_json() }))
  Json::object(m)
}

///|
/// Public customer-facing JSON representation.
/// STRICTLY strips internal costTotal, grossProfit, grossMargin, internalNotes,
/// sharePasscode, ccUserIds, and per-line costPrice/lineCost!
pub fn QuoteRecord::to_public_json(
  self : QuoteRecord,
  is_expired~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["quoteNo"] = Json::string(self.quote_no)
  m["version"] = Json::number(self.version.to_double())
  m["docType"] = Json::string(self.doc_type)
  m["title"] = Json::string(self.title)
  m["status"] = Json::string(if is_expired { "expired" } else { self.status })
  m["isExpired"] = Json::boolean(is_expired)
  m["customerName"] = Json::string(self.customer_name)
  m["customerContact"] = Json::string(self.customer_contact)
  m["customerEmail"] = Json::string(self.customer_email)
  m["customerPhone"] = Json::string(self.customer_phone)
  m["customerAddress"] = Json::string(self.customer_address)
  m["currency"] = Json::string(self.currency)
  m["discountType"] = Json::string(self.discount_type)
  m["discountValue"] = Json::number(self.discount_value)
  m["subtotalExclTax"] = Json::number(self.subtotal_excl_tax)
  m["discountTotal"] = Json::number(self.discount_total)
  m["taxTotal"] = Json::number(self.tax_total)
  m["grandTotal"] = Json::number(self.grand_total)
  m["issueDate"] = Json::string(self.issue_date)
  m["validUntil"] = Json::string(self.valid_until)
  m["billingPeriod"] = Json::string(self.billing_period)
  m["companyName"] = Json::string(self.company_name)
  m["bankInfo"] = Json::string(self.bank_info)
  m["terms"] = Json::string(self.terms)
  m["notes"] = Json::string(self.notes)
  m["ownerName"] = Json::string(self.owner_name)
  m["shareExpiresAt"] = Json::number(self.share_expires_at.to_double())
  m["confirmedByName"] = Json::string(self.confirmed_by_name)
  m["confirmedByContact"] = Json::string(self.confirmed_by_contact)
  m["confirmedRemark"] = Json::string(self.confirmed_remark)
  m["signatureData"] = Json::string(self.signature_data)
  m["signatureMode"] = Json::string(self.signature_mode)
  m["confirmedAt"] = Json::number(self.confirmed_at.to_double())
  m["contentSha256"] = Json::string(self.content_sha256)
  m["revisionComment"] = Json::string(self.revision_comment)
  m["revisionRequestedBy"] = Json::string(self.revision_requested_by)
  m["revisionRequestedAt"] = Json::number(
    self.revision_requested_at.to_double(),
  )
  m["items"] = Json::array(self.items.map(fn(it) { it.to_public_json() }))
  Json::object(m)
}

///|
pub(all) struct SaveQuoteInput {
  doc_type : String
  title : String
  customer_name : String
  customer_contact : String
  customer_email : String
  customer_phone : String
  customer_address : String
  currency : String
  discount_type : String
  discount_value : Double
  issue_date : String
  valid_until : String
  billing_period : String
  company_name : String
  bank_info : String
  terms : String
  notes : String
  internal_notes : String
  owner_userid : Int32
  owner_name : String
  owner_avatar : String
  cc_userids : Array[Int32]
  project_id : Int32
  send_now : Bool
  share_passcode : String
  share_expires_at : Int64
  items : Array[QuoteItemInput]
}

///|
pub(all) struct DashboardKpi {
  pending_confirm_count : Int32
  pending_confirm_amount : Double
  confirmed_count : Int32
  confirmed_amount : Double
  conversion_rate : Double
  statement_count : Int32
  statement_amount : Double
  avg_gross_margin : Double
  revision_requested_count : Int32
  total_quotes : Int32
}

///|
pub fn DashboardKpi::to_json(self : DashboardKpi) -> Json {
  let m : Map[String, Json] = Map([])
  m["pendingConfirmCount"] = Json::number(self.pending_confirm_count.to_double())
  m["pendingConfirmAmount"] = Json::number(self.pending_confirm_amount)
  m["confirmedCount"] = Json::number(self.confirmed_count.to_double())
  m["confirmedAmount"] = Json::number(self.confirmed_amount)
  m["conversionRate"] = Json::number(self.conversion_rate)
  m["statementCount"] = Json::number(self.statement_count.to_double())
  m["statementAmount"] = Json::number(self.statement_amount)
  m["avgGrossMargin"] = Json::number(self.avg_gross_margin)
  m["revisionRequestedCount"] = Json::number(
    self.revision_requested_count.to_double(),
  )
  m["totalQuotes"] = Json::number(self.total_quotes.to_double())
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
pub fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_int64(
  m : Map[String, Json],
  key : String,
  fallback : Int64,
) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch {
        _ => fallback
      }
    _ => fallback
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
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1"
    }
    Some(Number(n, ..)) => n != 0.0
    _ => fallback
  }
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for v in arr {
        let id = match v {
          Number(n, ..) => n.to_int()
          String(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
          _ => 0
        }
        if id > 0 && !out.contains(id) {
          out.push(id)
        }
      }
    _ => ()
  }
  out
}
