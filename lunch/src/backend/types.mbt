///|
/// Core types, configuration, JSON helpers, date/time utilities, and CSV safety for Team Lunch.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub(all) struct AppConfig {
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
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  token : String
}

///|
pub struct RoleBinding {
  id : String
  userid : Int32
  user_name : String
  role : String // admin | site_admin | vendor | pickup_staff | dept_agent | employee
  scope_type : String // global | site | vendor | department
  scope_id : String
  scope_name : String
  created_at : Int64
}

///|
pub fn RoleBinding::to_json(self : RoleBinding) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["userid"] = Json::number(self.userid.to_double())
  m["userName"] = Json::string(self.user_name)
  m["role"] = Json::string(self.role)
  m["scopeType"] = Json::string(self.scope_type)
  m["scopeId"] = Json::string(self.scope_id)
  m["scopeName"] = Json::string(self.scope_name)
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub struct PickupPoint {
  id : String
  name : String
  location : String
}

///|
pub fn PickupPoint::to_json(self : PickupPoint) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["location"] = Json::string(self.location)
  Json::object(m)
}

///|
pub struct CalendarException {
  date : String // YYYY-MM-DD
  kind : String // holiday | workday | vendor_rest
  vendor_id : String
  note : String
}

///|
pub fn CalendarException::to_json(self : CalendarException) -> Json {
  let m : Map[String, Json] = Map([])
  m["date"] = Json::string(self.date)
  m["kind"] = Json::string(self.kind)
  m["vendorId"] = Json::string(self.vendor_id)
  m["note"] = Json::string(self.note)
  Json::object(m)
}

///|
pub struct SiteRecord {
  id : String
  name : String
  timezone : String
  tz_offset_minutes : Int32
  pickup_points : Array[PickupPoint]
  calendar_exceptions : Array[CalendarException]
  default_group_dialog_id : Int32
  default_group_name : String
  active : Bool
  created_at : Int64
  updated_at : Int64
}

///|
pub fn SiteRecord::to_json(self : SiteRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["timezone"] = Json::string(self.timezone)
  m["tzOffsetMinutes"] = Json::number(self.tz_offset_minutes.to_double())
  m["pickupPoints"] = Json::array(self.pickup_points.map(fn(p) { p.to_json() }))
  m["calendarExceptions"] = Json::array(
    self.calendar_exceptions.map(fn(c) { c.to_json() }),
  )
  m["defaultGroupDialogId"] = Json::number(
    self.default_group_dialog_id.to_double(),
  )
  m["defaultGroupName"] = Json::string(self.default_group_name)
  m["active"] = Json::boolean(self.active)
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub struct VendorRecord {
  id : String
  name : String
  contact_name : String
  contact_phone : String
  contact_userid : Int32
  rest_days : Array[Int32] // 0=Sun..6=Sat
  active : Bool
  created_at : Int64
  updated_at : Int64
}

///|
pub fn VendorRecord::to_json(self : VendorRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["contactName"] = Json::string(self.contact_name)
  m["contactPhone"] = Json::string(self.contact_phone)
  m["contactUserid"] = Json::number(self.contact_userid.to_double())
  m["restDays"] = Json::array(
    self.rest_days.map(fn(d) { Json::number(d.to_double()) }),
  )
  m["active"] = Json::boolean(self.active)
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub struct MenuItemRecord {
  id : String
  slot_id : String
  vendor_id : String
  vendor_name : String
  name : String
  category : String
  description : String
  price_cents : Int32
  image_url : String
  allergens : Array[String]
  options : Array[String]
  stock_limit : Int32
  reserved_qty : Int32
  shared_quota_group : String
  shared_quota_limit : Int32
  substitute_item_id : String
  sold_out_status : String // available | sold_out | substituted
  active : Bool
  sort_order : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub fn MenuItemRecord::to_json(self : MenuItemRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["slotId"] = Json::string(self.slot_id)
  m["vendorId"] = Json::string(self.vendor_id)
  m["vendorName"] = Json::string(self.vendor_name)
  m["name"] = Json::string(self.name)
  m["category"] = Json::string(self.category)
  m["description"] = Json::string(self.description)
  m["priceCents"] = Json::number(self.price_cents.to_double())
  m["imageUrl"] = Json::string(self.image_url)
  m["allergens"] = Json::array(self.allergens.map(Json::string))
  m["options"] = Json::array(self.options.map(Json::string))
  m["stockLimit"] = Json::number(self.stock_limit.to_double())
  m["reservedQty"] = Json::number(self.reserved_qty.to_double())
  let remaining = if self.stock_limit > 0 {
    let r = self.stock_limit - self.reserved_qty
    if r < 0 { 0 } else { r }
  } else {
    -1
  }
  m["remainingQty"] = Json::number(remaining.to_double())
  m["sharedQuotaGroup"] = Json::string(self.shared_quota_group)
  m["sharedQuotaLimit"] = Json::number(self.shared_quota_limit.to_double())
  m["substituteItemId"] = Json::string(self.substitute_item_id)
  m["soldOutStatus"] = Json::string(self.sold_out_status)
  m["active"] = Json::boolean(self.active)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  Json::object(m)
}

///|
pub struct MealSlotRecord {
  id : String
  site_id : String
  site_name : String
  service_date : String
  meal_type : String // breakfast | lunch | dinner | supper
  title : String
  cutoff_at : Int64
  pickup_start : String
  pickup_end : String
  cross_day : Bool
  status : String // open | locked | preparing | ready | completed | halted
  halted_reason : String
  locked_at : Int64
  version : Int32
  created_at : Int64
  updated_at : Int64
  items : Array[MenuItemRecord]
}

///|
pub fn MealSlotRecord::to_json(self : MealSlotRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["siteId"] = Json::string(self.site_id)
  m["siteName"] = Json::string(self.site_name)
  m["serviceDate"] = Json::string(self.service_date)
  m["mealType"] = Json::string(self.meal_type)
  m["title"] = Json::string(self.title)
  m["cutoffAt"] = Json::number(self.cutoff_at.to_double())
  m["cutoffIso"] = Json::string(@plugin_kit.format_iso_ms(self.cutoff_at))
  m["pickupStart"] = Json::string(self.pickup_start)
  m["pickupEnd"] = Json::string(self.pickup_end)
  m["crossDay"] = Json::boolean(self.cross_day)
  m["status"] = Json::string(self.status)
  m["haltedReason"] = Json::string(self.halted_reason)
  m["lockedAt"] = Json::number(self.locked_at.to_double())
  m["version"] = Json::number(self.version.to_double())
  m["items"] = Json::array(self.items.map(fn(it) { it.to_json() }))
  Json::object(m)
}

///|
pub struct SubsidyPolicyRecord {
  id : String
  name : String
  scope_type : String // user | department | site | global
  scope_id : String
  scope_name : String
  period_type : String // daily | per_meal
  meal_types : Array[String]
  amount_cents : Int32
  effective_from : String
  effective_to : String
  active : Bool
  created_at : Int64
  updated_at : Int64
}

///|
pub fn SubsidyPolicyRecord::to_json(self : SubsidyPolicyRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["scopeType"] = Json::string(self.scope_type)
  m["scopeId"] = Json::string(self.scope_id)
  m["scopeName"] = Json::string(self.scope_name)
  m["periodType"] = Json::string(self.period_type)
  m["mealTypes"] = Json::array(self.meal_types.map(Json::string))
  m["amountCents"] = Json::number(self.amount_cents.to_double())
  m["effectiveFrom"] = Json::string(self.effective_from)
  m["effectiveTo"] = Json::string(self.effective_to)
  m["active"] = Json::boolean(self.active)
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub struct PortionRecord {
  id : String
  order_id : String
  slot_id : String
  menu_item_id : String
  vendor_id : String
  item_name : String
  vendor_name : String
  option_selected : String
  unit_price_cents : Int32
  subsidy_cents : Int32
  self_pay_cents : Int32
  status : String // ordered | locked | ready | picked | unclaimed | cancelled | refunded
  substitute_consent : String // none | pending | accepted | rejected
  picked_at : Int64
  picked_by_userid : Int32
  picked_by_name : String
  verifier_userid : Int32
  verifier_name : String
}

///|
pub fn PortionRecord::to_json(self : PortionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["orderId"] = Json::string(self.order_id)
  m["slotId"] = Json::string(self.slot_id)
  m["menuItemId"] = Json::string(self.menu_item_id)
  m["vendorId"] = Json::string(self.vendor_id)
  m["itemName"] = Json::string(self.item_name)
  m["vendorName"] = Json::string(self.vendor_name)
  m["optionSelected"] = Json::string(self.option_selected)
  m["unitPriceCents"] = Json::number(self.unit_price_cents.to_double())
  m["subsidyCents"] = Json::number(self.subsidy_cents.to_double())
  m["selfPayCents"] = Json::number(self.self_pay_cents.to_double())
  m["status"] = Json::string(self.status)
  m["substituteConsent"] = Json::string(self.substitute_consent)
  m["pickedAt"] = Json::number(self.picked_at.to_double())
  m["pickedByUserid"] = Json::number(self.picked_by_userid.to_double())
  m["pickedByName"] = Json::string(self.picked_by_name)
  m["verifierUserid"] = Json::number(self.verifier_userid.to_double())
  m["verifierName"] = Json::string(self.verifier_name)
  Json::object(m)
}

///|
pub struct OrderRecord {
  id : String
  order_no : String
  slot_id : String
  site_id : String
  site_name : String
  service_date : String
  meal_type : String
  slot_title : String
  slot_status : String
  cutoff_at : Int64
  pickup_point_id : String
  pickup_point_name : String
  ordered_by_userid : Int32
  ordered_by_name : String
  owner_userid : Int32
  owner_name : String
  owner_dept_id : Int32
  owner_dept_name : String
  payer_type : String // employee | department | company_guest
  is_proxy : Bool
  guest_name : String
  total_price_cents : Int32
  subsidy_cents : Int32
  self_pay_cents : Int32
  status : String // active | locked | ready | partial_picked | picked | unclaimed | cancelled | halted_refunded
  pickup_code : String
  delegate_userid : Int32
  delegate_name : String
  note : String
  version : Int32
  created_at : Int64
  updated_at : Int64
  portions : Array[PortionRecord]
}

///|
pub fn OrderRecord::to_json(self : OrderRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["orderNo"] = Json::string(self.order_no)
  m["slotId"] = Json::string(self.slot_id)
  m["siteId"] = Json::string(self.site_id)
  m["siteName"] = Json::string(self.site_name)
  m["serviceDate"] = Json::string(self.service_date)
  m["mealType"] = Json::string(self.meal_type)
  m["slotTitle"] = Json::string(self.slot_title)
  m["slotStatus"] = Json::string(self.slot_status)
  m["cutoffAt"] = Json::number(self.cutoff_at.to_double())
  m["pickupPointId"] = Json::string(self.pickup_point_id)
  m["pickupPointName"] = Json::string(self.pickup_point_name)
  m["orderedByUserid"] = Json::number(self.ordered_by_userid.to_double())
  m["orderedByName"] = Json::string(self.ordered_by_name)
  m["ownerUserid"] = Json::number(self.owner_userid.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["ownerDeptId"] = Json::number(self.owner_dept_id.to_double())
  m["ownerDeptName"] = Json::string(self.owner_dept_name)
  m["payerType"] = Json::string(self.payer_type)
  m["isProxy"] = Json::boolean(self.is_proxy)
  m["guestName"] = Json::string(self.guest_name)
  m["totalPriceCents"] = Json::number(self.total_price_cents.to_double())
  m["subsidyCents"] = Json::number(self.subsidy_cents.to_double())
  m["selfPayCents"] = Json::number(self.self_pay_cents.to_double())
  m["status"] = Json::string(self.status)
  m["pickupCode"] = Json::string(self.pickup_code)
  m["delegateUserid"] = Json::number(self.delegate_userid.to_double())
  m["delegateName"] = Json::string(self.delegate_name)
  m["note"] = Json::string(self.note)
  m["version"] = Json::number(self.version.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  m["portions"] = Json::array(self.portions.map(fn(p) { p.to_json() }))
  Json::object(m)
}

///|
pub struct SubsidyEntryRecord {
  id : String
  userid : Int32
  user_name : String
  dept_id : Int32
  service_date : String
  slot_id : String
  order_id : String
  entry_type : String // reserve | settle | refund | adjust
  amount_cents : Int32
  reason : String
  operator_userid : Int32
  created_at : Int64
}

///|
pub fn SubsidyEntryRecord::to_json(self : SubsidyEntryRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["userid"] = Json::number(self.userid.to_double())
  m["userName"] = Json::string(self.user_name)
  m["deptId"] = Json::number(self.dept_id.to_double())
  m["serviceDate"] = Json::string(self.service_date)
  m["slotId"] = Json::string(self.slot_id)
  m["orderId"] = Json::string(self.order_id)
  m["entryType"] = Json::string(self.entry_type)
  m["amountCents"] = Json::number(self.amount_cents.to_double())
  m["reason"] = Json::string(self.reason)
  m["operatorUserid"] = Json::number(self.operator_userid.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub struct VendorBatchRecord {
  id : String
  batch_no : String
  slot_id : String
  site_id : String
  site_name : String
  service_date : String
  meal_type : String
  vendor_id : String
  vendor_name : String
  batch_type : String // initial | supplement | reduction
  status : String // snapshot | confirmed | ready | completed | halted
  total_portions : Int32
  total_amount_cents : Int32
  snapshot_json : String
  confirmed_at : Int64
  confirmed_by : String
  share_expires_at : Int64
  share_revoked : Bool
  has_active_share : Bool
  note : String
  created_at : Int64
  updated_at : Int64
}

///|
pub fn VendorBatchRecord::to_json(self : VendorBatchRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["batchNo"] = Json::string(self.batch_no)
  m["slotId"] = Json::string(self.slot_id)
  m["siteId"] = Json::string(self.site_id)
  m["siteName"] = Json::string(self.site_name)
  m["serviceDate"] = Json::string(self.service_date)
  m["mealType"] = Json::string(self.meal_type)
  m["vendorId"] = Json::string(self.vendor_id)
  m["vendorName"] = Json::string(self.vendor_name)
  m["batchType"] = Json::string(self.batch_type)
  m["status"] = Json::string(self.status)
  m["totalPortions"] = Json::number(self.total_portions.to_double())
  m["totalAmountCents"] = Json::number(self.total_amount_cents.to_double())
  let snap = @json.parse(self.snapshot_json) catch { _ => Json::array([]) }
  m["snapshot"] = snap
  m["confirmedAt"] = Json::number(self.confirmed_at.to_double())
  m["confirmedBy"] = Json::string(self.confirmed_by)
  m["shareExpiresAt"] = Json::number(self.share_expires_at.to_double())
  m["shareRevoked"] = Json::boolean(self.share_revoked)
  m["hasActiveShare"] = Json::boolean(self.has_active_share)
  m["note"] = Json::string(self.note)
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub struct OrderItemInput {
  menu_item_id : String
  option_selected : String
  qty : Int32
}

///|
pub struct OrderPreviewResult {
  slot_id : String
  total_price_cents : Int32
  subsidy_policy_name : String
  policy_limit_cents : Int32
  used_subsidy_cents : Int32
  available_subsidy_cents : Int32
  subsidy_cents : Int32
  self_pay_cents : Int32
  remaining_after_cents : Int32
  cutoff_passed : Bool
  can_submit : Bool
  warning : String
}

///|
pub fn OrderPreviewResult::to_json(self : OrderPreviewResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["slotId"] = Json::string(self.slot_id)
  m["totalPriceCents"] = Json::number(self.total_price_cents.to_double())
  m["subsidyPolicyName"] = Json::string(self.subsidy_policy_name)
  m["policyLimitCents"] = Json::number(self.policy_limit_cents.to_double())
  m["usedSubsidyCents"] = Json::number(self.used_subsidy_cents.to_double())
  m["availableSubsidyCents"] = Json::number(
    self.available_subsidy_cents.to_double(),
  )
  m["subsidyCents"] = Json::number(self.subsidy_cents.to_double())
  m["selfPayCents"] = Json::number(self.self_pay_cents.to_double())
  m["remainingAfterCents"] = Json::number(
    self.remaining_after_cents.to_double(),
  )
  m["cutoffPassed"] = Json::boolean(self.cutoff_passed)
  m["canSubmit"] = Json::boolean(self.can_submit)
  m["warning"] = Json::string(self.warning)
  Json::object(m)
}

///|
pub struct ReminderPref {
  userid : Int32
  dnd_enabled : Bool
  dnd_start : String
  dnd_end : String
  notify_open : Bool
  notify_cutoff : Bool
  notify_ready : Bool
  updated_at : Int64
}

///|
pub fn ReminderPref::to_json(self : ReminderPref) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["dndEnabled"] = Json::boolean(self.dnd_enabled)
  m["dndStart"] = Json::string(self.dnd_start)
  m["dndEnd"] = Json::string(self.dnd_end)
  m["notifyOpen"] = Json::boolean(self.notify_open)
  m["notifyCutoff"] = Json::boolean(self.notify_cutoff)
  m["notifyReady"] = Json::boolean(self.notify_ready)
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub struct AuditLogRecord {
  id : String
  actor_userid : Int32
  actor_name : String
  action : String
  entity_type : String
  entity_id : String
  reason : String
  created_at : Int64
}

///|
pub fn AuditLogRecord::to_json(self : AuditLogRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["actorUserid"] = Json::number(self.actor_userid.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["action"] = Json::string(self.action)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["reason"] = Json::string(self.reason)
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub fn json_str(obj : Map[String, Json], key : String, fallback : String) -> String {
  match obj.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_int().to_string()
    _ => fallback
  }
}

///|
pub fn json_int(obj : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_int64(obj : Map[String, Json], key : String, fallback : Int64) -> Int64 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) => @string.parse_int64(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_bool(obj : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match obj.get(key) {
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
pub fn json_str_array(obj : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match obj.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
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
pub fn json_int_array(obj : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match obj.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Number(n, ..) => out.push(n.to_int())
          String(s) => {
            let parsed = @string.parse_int(s.trim().to_owned()) catch { _ => -1 }
            if parsed >= 0 {
              out.push(parsed)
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
pub fn parse_str_array_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for item in arr {
        match item {
          String(s) => out.push(s)
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_int_array_json(raw : String) -> Array[Int32] {
  let out : Array[Int32] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for item in arr {
        match item {
          Number(n, ..) => out.push(n.to_int())
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_pickup_points_json(raw : String) -> Array[PickupPoint] {
  let out : Array[PickupPoint] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for item in arr {
        match item {
          Object(m) => {
            let id = json_str(m, "id", "")
            let name = json_str(m, "name", "")
            let location = json_str(m, "location", "")
            if id != "" && name != "" {
              out.push({ id, name, location })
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
pub fn parse_calendar_exceptions_json(raw : String) -> Array[CalendarException] {
  let out : Array[CalendarException] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for item in arr {
        match item {
          Object(m) => {
            let date = json_str(m, "date", "")
            let kind = json_str(m, "kind", "holiday")
            let vendor_id = json_str(m, "vendorId", "")
            let note = json_str(m, "note", "")
            if date != "" {
              out.push({ date, kind, vendor_id, note })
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
pub fn normalize_avatar(
  raw : String,
  dootask_server~ : String = "",
) -> String {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  if trimmed.has_prefix("{{RemoteURL}}/") {
    return "/" + trimmed[14:].to_owned()
  }
  if trimmed.has_prefix("{{RemoteURL}}") {
    return "/" + trimmed[13:].to_owned()
  }
  let _ = dootask_server
  trimmed
}

///|
/// Normalize pickup code from raw text or QR URL (e.g. ".../pickup/LC-AB12CD?x=1" -> "LC-AB12CD").
pub fn normalize_pickup_code(raw : String) -> String {
  let mut s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  // Strip query/fragment
  match s.find("?") {
    Some(idx) => s = s[:idx].to_owned()
    None => ()
  }
  match s.find("#") {
    Some(idx) => s = s[:idx].to_owned()
    None => ()
  }
  while s.length() > 0 && s[s.length() - 1] == '/' {
    s = s[:s.length() - 1].to_owned()
  }
  match s.rev_find("/") {
    Some(idx) => s = s[idx + 1:].to_owned()
    None => ()
  }
  s.trim().to_owned().to_upper()
}

///|
/// Safe CSV cell escaping with formula-injection protection (G3).
pub fn csv_safe_cell(raw : String) -> String {
  let mut s = raw
  if s.length() > 0 {
    let first = s[0]
    if first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' || first == '\r' {
      s = "'" + s
    }
  }
  @plugin_kit.csv_escape(s)
}

///|
/// Format cents as decimal yuan string e.g. 1250 -> "12.50"
pub fn format_cents(cents : Int32) -> String {
  let neg = cents < 0
  let abs_v = if neg { -cents } else { cents }
  let yuan = abs_v / 100
  let fen = abs_v % 100
  let fen_str = if fen < 10 { "0\{fen}" } else { "\{fen}" }
  if neg {
    "-\{yuan}.\{fen_str}"
  } else {
    "\{yuan}.\{fen_str}"
  }
}

///|
/// Pad 2-digit int
pub fn pad2(n : Int32) -> String {
  if n < 10 { "0\{n}" } else { "\{n}" }
}

///|
/// Compute local YYYY-MM-DD for a given UTC epoch ms and timezone offset minutes (e.g. +480 for Asia/Shanghai).
pub fn local_date_from_ms(epoch_ms : Int64, tz_offset_minutes : Int32) -> String {
  let shifted_ms = epoch_ms + tz_offset_minutes.to_int64() * 60_000L
  @plugin_kit.format_date_utc(shifted_ms)
}

///|
/// Add days to YYYY-MM-DD string.
pub fn add_days_ymd(ymd : String, days : Int32) -> String {
  let (y, m, d) = parse_ymd(ymd)
  let base_ms = @plugin_kit.datetime_to_unix_ms(y, m, d, hour=12)
  @plugin_kit.format_date_utc(base_ms + days.to_int64() * 86_400_000L)
}

///|
/// Parse YYYY-MM-DD into (year, month, day).
pub fn parse_ymd(ymd : String) -> (Int32, Int32, Int32) {
  let parts : Array[String] = ymd.split("-").map(fn(v) { v.to_owned() }).collect()
  if parts.length() != 3 {
    return (2026, 1, 1)
  }
  let y = @string.parse_int(parts[0]) catch { _ => 2026 }
  let m = @string.parse_int(parts[1]) catch { _ => 1 }
  let d = @string.parse_int(parts[2]) catch { _ => 1 }
  (y, m, d)
}

///|
/// Compute UTC epoch ms for local YYYY-MM-DD + HH:MM in tz_offset_minutes.
pub fn local_datetime_to_ms(
  ymd : String,
  hhmm : String,
  tz_offset_minutes : Int32,
) -> Int64 {
  let (y, m, d) = parse_ymd(ymd)
  let hm : Array[String] = hhmm.split(":").map(fn(v) { v.to_owned() }).collect()
  let h = if hm.length() >= 1 { @string.parse_int(hm[0]) catch { _ => 10 } } else { 10 }
  let min = if hm.length() >= 2 { @string.parse_int(hm[1]) catch { _ => 0 } } else { 0 }
  let utc_as_local = @plugin_kit.datetime_to_unix_ms(y, m, d, hour=h, minute=min)
  utc_as_local - tz_offset_minutes.to_int64() * 60_000L
}

///|
/// Weekday for YYYY-MM-DD (0=Sun..6=Sat).
pub fn ymd_weekday(ymd : String) -> Int32 {
  let (y, m, d) = parse_ymd(ymd)
  @plugin_kit.utc_weekday_from_ymd(y, m, d)
}

///|
/// Generate a clean uppercase short pickup code like "LC-8K4P2M".
pub async fn generate_pickup_code() -> String {
  let hex = @plugin_kit.random_hex(3).to_upper()
  "LC-\{hex}"
}
