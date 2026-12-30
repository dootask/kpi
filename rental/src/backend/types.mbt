///|
/// Core domain types, roles, state machine transitions, and JSON helpers for Item Rental.
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "借还助手"

///|
pub const DEFAULT_STORAGE_QUOTA_BYTES : Int64 = 2_147_483_648L // 2 GB

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  custodian_user_ids : Array[Int32]
  dispatcher_user_ids : Array[Int32]
  finance_user_ids : Array[Int32]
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
  is_admin : Bool
  is_custodian : Bool
  is_dispatcher : Bool
  is_finance : Bool
  is_auditor : Bool
  custodian_depot_ids : Array[String]
  token : String
}

///|
pub fn AuthUser::can_manage_pool(self : AuthUser, depot_id : String) -> Bool {
  if self.is_admin {
    return true
  }
  if !self.is_custodian {
    return false
  }
  if self.custodian_depot_ids.length() == 0 {
    return true
  }
  depot_id == "" || self.custodian_depot_ids.contains(depot_id)
}

///|
pub fn AuthUser::can_dispatch(self : AuthUser) -> Bool {
  self.is_admin || self.is_dispatcher
}

///|
pub fn AuthUser::can_handoff(self : AuthUser, depot_id : String) -> Bool {
  self.can_manage_pool(depot_id) || self.is_dispatcher
}

///|
pub fn AuthUser::can_finance(self : AuthUser) -> Bool {
  self.is_admin || self.is_finance
}

///|
pub fn AuthUser::can_audit(self : AuthUser) -> Bool {
  self.is_admin || self.is_auditor
}

///|
pub fn AuthUser::roles_list(self : AuthUser) -> Array[String] {
  let out : Array[String] = []
  if self.is_admin {
    out.push("admin")
  }
  if self.is_custodian {
    out.push("custodian")
  }
  if self.is_dispatcher {
    out.push("dispatcher")
  }
  if self.is_finance {
    out.push("finance")
  }
  if self.is_auditor {
    out.push("auditor")
  }
  out.push("borrower")
  out
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["isAdmin"] = Json::boolean(self.is_admin)
  m["isCustodian"] = Json::boolean(self.is_custodian)
  m["isDispatcher"] = Json::boolean(self.is_dispatcher)
  m["isFinance"] = Json::boolean(self.is_finance)
  m["isAuditor"] = Json::boolean(self.is_auditor)
  m["custodianDepotIds"] = Json::array(
    self.custodian_depot_ids.map(fn(s) { Json::string(s) }),
  )
  m["roles"] = Json::array(self.roles_list().map(fn(s) { Json::string(s) }))
  Json::object(m)
}

///|
pub struct UserLite {
  userid : Int32
  nickname : String
  avatar : String
}

///|
pub struct DepartmentLite {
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
pub struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
pub struct Depot {
  id : String
  code : String
  name : String
  timezone : String
  address : String
  group_dialog_id : Int32
  allowed_dept_ids : Array[Int32]
  allowed_user_ids : Array[Int32]
  is_active : Bool
  created_at : String
  updated_at : String
  version : Int32
}

///|
pub fn Depot::to_json(self : Depot) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["timezone"] = Json::string(self.timezone)
  m["address"] = Json::string(self.address)
  m["groupDialogId"] = Json::number(self.group_dialog_id.to_double())
  m["allowedDeptIds"] = Json::array(
    self.allowed_dept_ids.map(fn(x) { Json::number(x.to_double()) }),
  )
  m["allowedUserIds"] = Json::array(
    self.allowed_user_ids.map(fn(x) { Json::number(x.to_double()) }),
  )
  m["isActive"] = Json::boolean(self.is_active)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["version"] = Json::number(self.version.to_double())
  Json::object(m)
}

///|
pub struct RateVersion {
  id : String
  code : String
  name : String
  rental_type : String // internal_free | external_paid
  billing_mode : String // local_day | rolling_24h | hourly
  currency : String
  hourly_rate_cents : Int64
  daily_rate_cents : Int64
  tier_3day_rate_cents : Int64
  tier_7day_rate_cents : Int64
  grace_minutes : Int32
  deposit_cents : Int64
  free_deposit_exempt : Bool
  version_no : Int32
  is_active : Bool
  created_at : String
}

///|
pub fn RateVersion::to_json(self : RateVersion) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["rentalType"] = Json::string(self.rental_type)
  m["billingMode"] = Json::string(self.billing_mode)
  m["currency"] = Json::string(self.currency)
  m["hourlyRateCents"] = Json::number(self.hourly_rate_cents.to_double())
  m["dailyRateCents"] = Json::number(self.daily_rate_cents.to_double())
  m["tier3DayRateCents"] = Json::number(self.tier_3day_rate_cents.to_double())
  m["tier7DayRateCents"] = Json::number(self.tier_7day_rate_cents.to_double())
  m["graceMinutes"] = Json::number(self.grace_minutes.to_double())
  m["depositCents"] = Json::number(self.deposit_cents.to_double())
  m["freeDepositExempt"] = Json::boolean(self.free_deposit_exempt)
  m["versionNo"] = Json::number(self.version_no.to_double())
  m["isActive"] = Json::boolean(self.is_active)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct BundlePart {
  id : String
  bundle_pool_id : String
  component_pool_id : String
  component_pool_name : String
  component_unit_id : String
  component_unit_serial : String
  required_qty : Int32
  is_mandatory : Bool
  label : String
}

///|
pub fn BundlePart::to_json(self : BundlePart) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["bundlePoolId"] = Json::string(self.bundle_pool_id)
  m["componentPoolId"] = Json::string(self.component_pool_id)
  m["componentPoolName"] = Json::string(self.component_pool_name)
  m["componentUnitId"] = Json::string(self.component_unit_id)
  m["componentUnitSerial"] = Json::string(self.component_unit_serial)
  m["requiredQty"] = Json::number(self.required_qty.to_double())
  m["isMandatory"] = Json::boolean(self.is_mandatory)
  m["label"] = Json::string(self.label)
  Json::object(m)
}

///|
pub struct Pool {
  id : String
  depot_id : String
  depot_name : String
  code : String
  name : String
  category : String
  pool_type : String // serialized | quantity | bundle
  total_qty : Int32
  buffer_before_min : Int32
  buffer_after_min : Int32
  transfer_buffer_min : Int32
  rate_version_id : String
  checklist_template : Array[String]
  replacement_pool_id : String
  allow_external : Bool
  require_approval : Bool
  whitelist_user_ids : Array[Int32]
  status : String // active | inactive
  description : String
  created_at : String
  updated_at : String
  version : Int32
  parts : Array[BundlePart]
}

///|
pub fn Pool::to_json(self : Pool) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["depotId"] = Json::string(self.depot_id)
  m["depotName"] = Json::string(self.depot_name)
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["category"] = Json::string(self.category)
  m["poolType"] = Json::string(self.pool_type)
  m["totalQty"] = Json::number(self.total_qty.to_double())
  m["bufferBeforeMin"] = Json::number(self.buffer_before_min.to_double())
  m["bufferAfterMin"] = Json::number(self.buffer_after_min.to_double())
  m["transferBufferMin"] = Json::number(self.transfer_buffer_min.to_double())
  m["rateVersionId"] = Json::string(self.rate_version_id)
  m["checklistTemplate"] = Json::array(
    self.checklist_template.map(fn(s) { Json::string(s) }),
  )
  m["replacementPoolId"] = Json::string(self.replacement_pool_id)
  m["allowExternal"] = Json::boolean(self.allow_external)
  m["requireApproval"] = Json::boolean(self.require_approval)
  m["whitelistUserIds"] = Json::array(
    self.whitelist_user_ids.map(fn(x) { Json::number(x.to_double()) }),
  )
  m["status"] = Json::string(self.status)
  m["description"] = Json::string(self.description)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["version"] = Json::number(self.version.to_double())
  m["parts"] = Json::array(self.parts.map(fn(p) { p.to_json() }))
  Json::object(m)
}

///|
pub struct UnitItem {
  id : String
  pool_id : String
  pool_name : String
  depot_id : String
  serial_no : String
  qr_code : String
  asset_hub_ref : String
  exclusive_pool_lock : Bool
  model_name : String
  condition_grade : String // A | B | C
  status : String // available | out | pending_inspect | maintenance | in_transit | lost
  maintenance_reason : String
  maintenance_until_ms : Int64
  current_booking_id : String
  accessories : Array[String]
  notes : String
  created_at : String
  updated_at : String
  version : Int32
}

///|
pub fn UnitItem::to_json(self : UnitItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["poolId"] = Json::string(self.pool_id)
  m["poolName"] = Json::string(self.pool_name)
  m["depotId"] = Json::string(self.depot_id)
  m["serialNo"] = Json::string(self.serial_no)
  m["qrCode"] = Json::string(self.qr_code)
  m["assetHubRef"] = Json::string(self.asset_hub_ref)
  m["exclusivePoolLock"] = Json::boolean(self.exclusive_pool_lock)
  m["modelName"] = Json::string(self.model_name)
  m["conditionGrade"] = Json::string(self.condition_grade)
  m["status"] = Json::string(self.status)
  m["maintenanceReason"] = Json::string(self.maintenance_reason)
  m["maintenanceUntilMs"] = Json::number(self.maintenance_until_ms.to_double())
  m["currentBookingId"] = Json::string(self.current_booking_id)
  m["accessories"] = Json::array(
    self.accessories.map(fn(s) { Json::string(s) }),
  )
  m["notes"] = Json::string(self.notes)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["version"] = Json::number(self.version.to_double())
  Json::object(m)
}

///|
pub struct Reservation {
  id : String
  booking_id : String
  pool_id : String
  pool_name : String
  unit_id : String
  unit_serial : String
  qty : Int32
  role : String // primary | bundle_part | accessory
  start_ms : Int64
  end_ms : Int64
  effective_start_ms : Int64
  effective_end_ms : Int64
  status : String // active | checked_out | partially_returned | returned | released
  checked_out_qty : Int32
  returned_qty : Int32
  accessories_total : Array[String]
  accessories_returned : Array[String]
  version : Int32
}

///|
pub fn Reservation::to_json(self : Reservation) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["bookingId"] = Json::string(self.booking_id)
  m["poolId"] = Json::string(self.pool_id)
  m["poolName"] = Json::string(self.pool_name)
  m["unitId"] = Json::string(self.unit_id)
  m["unitSerial"] = Json::string(self.unit_serial)
  m["qty"] = Json::number(self.qty.to_double())
  m["role"] = Json::string(self.role)
  m["startMs"] = Json::number(self.start_ms.to_double())
  m["endMs"] = Json::number(self.end_ms.to_double())
  m["effectiveStartMs"] = Json::number(self.effective_start_ms.to_double())
  m["effectiveEndMs"] = Json::number(self.effective_end_ms.to_double())
  m["startIso"] = Json::string(@plugin_kit.format_iso_ms(self.start_ms))
  m["endIso"] = Json::string(@plugin_kit.format_iso_ms(self.end_ms))
  m["effectiveEndIso"] = Json::string(
    @plugin_kit.format_iso_ms(self.effective_end_ms),
  )
  m["status"] = Json::string(self.status)
  m["checkedOutQty"] = Json::number(self.checked_out_qty.to_double())
  m["returnedQty"] = Json::number(self.returned_qty.to_double())
  m["accessoriesTotal"] = Json::array(
    self.accessories_total.map(fn(s) { Json::string(s) }),
  )
  m["accessoriesReturned"] = Json::array(
    self.accessories_returned.map(fn(s) { Json::string(s) }),
  )
  let missing : Array[Json] = []
  for acc in self.accessories_total {
    if !self.accessories_returned.contains(acc) {
      missing.push(Json::string(acc))
    }
  }
  m["accessoriesMissing"] = Json::array(missing)
  m["version"] = Json::number(self.version.to_double())
  Json::object(m)
}

///|
pub struct Booking {
  id : String
  booking_no : String
  depot_id : String
  depot_name : String
  booking_type : String // internal | external
  status : String
  borrower_userid : Int32
  borrower_name : String
  external_guest_name : String
  external_guest_contact : String
  external_guest_org : String
  purpose : String
  start_ms : Int64
  end_ms : Int64
  hold_expires_ms : Int64
  rate_version_id : String
  rate_snapshot_json : String
  estimated_fee_cents : Int64
  final_fee_cents : Int64
  deposit_required_cents : Int64
  deposit_collected_cents : Int64
  deposit_refunded_cents : Int64
  deposit_deducted_cents : Int64
  deposit_balance_cents : Int64
  extra_receivable_cents : Int64
  currency : String
  is_waitlist : Bool
  is_overdue : Bool
  conflict_risk_note : String
  created_by : Int32
  created_at : String
  updated_at : String
  version : Int32
  reservations : Array[Reservation]
}

///|
pub fn Booking::to_json(self : Booking) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["bookingNo"] = Json::string(self.booking_no)
  m["depotId"] = Json::string(self.depot_id)
  m["depotName"] = Json::string(self.depot_name)
  m["bookingType"] = Json::string(self.booking_type)
  m["status"] = Json::string(self.status)
  m["borrowerUserid"] = Json::number(self.borrower_userid.to_double())
  m["borrowerName"] = Json::string(self.borrower_name)
  m["externalGuestName"] = Json::string(self.external_guest_name)
  m["externalGuestContact"] = Json::string(self.external_guest_contact)
  m["externalGuestOrg"] = Json::string(self.external_guest_org)
  m["purpose"] = Json::string(self.purpose)
  m["startMs"] = Json::number(self.start_ms.to_double())
  m["endMs"] = Json::number(self.end_ms.to_double())
  m["startIso"] = Json::string(@plugin_kit.format_iso_ms(self.start_ms))
  m["endIso"] = Json::string(@plugin_kit.format_iso_ms(self.end_ms))
  m["holdExpiresMs"] = Json::number(self.hold_expires_ms.to_double())
  m["rateVersionId"] = Json::string(self.rate_version_id)
  m["rateSnapshot"] = @json.parse(self.rate_snapshot_json) catch {
    _ => Json::object(Map([]))
  }
  m["estimatedFeeCents"] = Json::number(self.estimated_fee_cents.to_double())
  m["finalFeeCents"] = Json::number(self.final_fee_cents.to_double())
  m["depositRequiredCents"] = Json::number(
    self.deposit_required_cents.to_double(),
  )
  m["depositCollectedCents"] = Json::number(
    self.deposit_collected_cents.to_double(),
  )
  m["depositRefundedCents"] = Json::number(
    self.deposit_refunded_cents.to_double(),
  )
  m["depositDeductedCents"] = Json::number(
    self.deposit_deducted_cents.to_double(),
  )
  m["depositBalanceCents"] = Json::number(
    self.deposit_balance_cents.to_double(),
  )
  m["extraReceivableCents"] = Json::number(
    self.extra_receivable_cents.to_double(),
  )
  m["currency"] = Json::string(self.currency)
  m["isWaitlist"] = Json::boolean(self.is_waitlist)
  m["isOverdue"] = Json::boolean(self.is_overdue)
  m["conflictRiskNote"] = Json::string(self.conflict_risk_note)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["version"] = Json::number(self.version.to_double())
  m["reservations"] = Json::array(
    self.reservations.map(fn(r) { r.to_json() }),
  )
  Json::object(m)
}

///|
/// Guest-safe booking projection: strips internal userids, internal notes, other schedules.
pub fn Booking::to_guest_json(self : Booking) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["bookingNo"] = Json::string(self.booking_no)
  m["depotName"] = Json::string(self.depot_name)
  m["bookingType"] = Json::string(self.booking_type)
  m["status"] = Json::string(self.status)
  m["guestName"] = Json::string(self.external_guest_name)
  m["guestOrg"] = Json::string(self.external_guest_org)
  m["purpose"] = Json::string(self.purpose)
  m["startMs"] = Json::number(self.start_ms.to_double())
  m["endMs"] = Json::number(self.end_ms.to_double())
  m["startIso"] = Json::string(@plugin_kit.format_iso_ms(self.start_ms))
  m["endIso"] = Json::string(@plugin_kit.format_iso_ms(self.end_ms))
  m["estimatedFeeCents"] = Json::number(self.estimated_fee_cents.to_double())
  m["finalFeeCents"] = Json::number(self.final_fee_cents.to_double())
  m["depositRequiredCents"] = Json::number(
    self.deposit_required_cents.to_double(),
  )
  m["depositCollectedCents"] = Json::number(
    self.deposit_collected_cents.to_double(),
  )
  m["depositRefundedCents"] = Json::number(
    self.deposit_refunded_cents.to_double(),
  )
  m["depositDeductedCents"] = Json::number(
    self.deposit_deducted_cents.to_double(),
  )
  m["depositBalanceCents"] = Json::number(
    self.deposit_balance_cents.to_double(),
  )
  m["currency"] = Json::string(self.currency)
  m["items"] = Json::array(
    self.reservations.map(fn(r) {
      let im : Map[String, Json] = Map([])
      im["poolName"] = Json::string(r.pool_name)
      im["qty"] = Json::number(r.qty.to_double())
      im["role"] = Json::string(r.role)
      im["status"] = Json::string(r.status)
      im["accessoriesTotal"] = Json::array(
        r.accessories_total.map(fn(s) { Json::string(s) }),
      )
      im["accessoriesReturned"] = Json::array(
        r.accessories_returned.map(fn(s) { Json::string(s) }),
      )
      Json::object(im)
    }),
  )
  Json::object(m)
}

///|
pub struct CheckItem {
  id : String
  handoff_id : String
  booking_id : String
  unit_id : String
  item_name : String
  expected_qty : Int32
  actual_qty : Int32
  is_accessory : Bool
  status : String // ok | missing | damaged | unreturned
  notes : String
}

///|
pub fn CheckItem::to_json(self : CheckItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["handoffId"] = Json::string(self.handoff_id)
  m["bookingId"] = Json::string(self.booking_id)
  m["unitId"] = Json::string(self.unit_id)
  m["itemName"] = Json::string(self.item_name)
  m["expectedQty"] = Json::number(self.expected_qty.to_double())
  m["actualQty"] = Json::number(self.actual_qty.to_double())
  m["isAccessory"] = Json::boolean(self.is_accessory)
  m["status"] = Json::string(self.status)
  m["notes"] = Json::string(self.notes)
  Json::object(m)
}

///|
pub struct Handoff {
  id : String
  booking_id : String
  handoff_type : String // checkout | return | transfer_in
  unit_id : String
  unit_serial : String
  depot_id : String
  return_depot_id : String
  condition_grade : String
  notes : String
  photo_ids : Array[String]
  borrower_signature : String
  custodian_signature : String
  sealed_hash : String
  is_sealed : Bool
  performed_by : Int32
  performed_by_name : String
  created_at : String
  check_items : Array[CheckItem]
}

///|
pub fn Handoff::to_json(self : Handoff) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["bookingId"] = Json::string(self.booking_id)
  m["handoffType"] = Json::string(self.handoff_type)
  m["unitId"] = Json::string(self.unit_id)
  m["unitSerial"] = Json::string(self.unit_serial)
  m["depotId"] = Json::string(self.depot_id)
  m["returnDepotId"] = Json::string(self.return_depot_id)
  m["conditionGrade"] = Json::string(self.condition_grade)
  m["notes"] = Json::string(self.notes)
  m["photoIds"] = Json::array(self.photo_ids.map(fn(s) { Json::string(s) }))
  m["borrowerSignature"] = Json::string(self.borrower_signature)
  m["custodianSignature"] = Json::string(self.custodian_signature)
  m["sealedHash"] = Json::string(self.sealed_hash)
  m["isSealed"] = Json::boolean(self.is_sealed)
  m["performedBy"] = Json::number(self.performed_by.to_double())
  m["performedByName"] = Json::string(self.performed_by_name)
  m["createdAt"] = Json::string(self.created_at)
  m["checkItems"] = Json::array(self.check_items.map(fn(c) { c.to_json() }))
  Json::object(m)
}

///|
pub struct DamageCase {
  id : String
  case_no : String
  booking_id : String
  booking_no : String
  unit_id : String
  unit_serial : String
  handoff_id : String
  case_type : String // missing_accessory | damage | loss
  severity : String // minor | major | total_loss
  description : String
  photo_ids : Array[String]
  claim_cents : Int64
  approved_cents : Int64
  status : String // open | under_review | agreed | disputed | resolved
  linked_task_id : Int32
  created_by : Int32
  resolved_by : Int32
  created_at : String
  updated_at : String
  version : Int32
}

///|
pub fn DamageCase::to_json(self : DamageCase) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["caseNo"] = Json::string(self.case_no)
  m["bookingId"] = Json::string(self.booking_id)
  m["bookingNo"] = Json::string(self.booking_no)
  m["unitId"] = Json::string(self.unit_id)
  m["unitSerial"] = Json::string(self.unit_serial)
  m["handoffId"] = Json::string(self.handoff_id)
  m["caseType"] = Json::string(self.case_type)
  m["severity"] = Json::string(self.severity)
  m["description"] = Json::string(self.description)
  m["photoIds"] = Json::array(self.photo_ids.map(fn(s) { Json::string(s) }))
  m["claimCents"] = Json::number(self.claim_cents.to_double())
  m["approvedCents"] = Json::number(self.approved_cents.to_double())
  m["status"] = Json::string(self.status)
  m["linkedTaskId"] = Json::number(self.linked_task_id.to_double())
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["resolvedBy"] = Json::number(self.resolved_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["version"] = Json::number(self.version.to_double())
  Json::object(m)
}

///|
pub struct DepositEntry {
  id : String
  entry_no : String
  booking_id : String
  booking_no : String
  entry_type : String // collect | refund | deduction | extra_receivable
  amount_cents : Int64
  currency : String
  status : String // pending_approval | posted | rejected
  damage_case_id : String
  reason : String
  created_by : Int32
  approved_by : Int32
  created_at : String
  approved_at : String
}

///|
pub fn DepositEntry::to_json(self : DepositEntry) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["entryNo"] = Json::string(self.entry_no)
  m["bookingId"] = Json::string(self.booking_id)
  m["bookingNo"] = Json::string(self.booking_no)
  m["entryType"] = Json::string(self.entry_type)
  m["amountCents"] = Json::number(self.amount_cents.to_double())
  m["currency"] = Json::string(self.currency)
  m["status"] = Json::string(self.status)
  m["damageCaseId"] = Json::string(self.damage_case_id)
  m["reason"] = Json::string(self.reason)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["approvedBy"] = Json::number(self.approved_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["approvedAt"] = Json::string(self.approved_at)
  Json::object(m)
}

///|
pub struct MaintenanceBlock {
  id : String
  unit_id : String
  unit_serial : String
  pool_id : String
  pool_name : String
  block_type : String // cleaning | maintenance | transfer | asset_conflict
  reason : String
  start_ms : Int64
  end_ms : Int64
  status : String // active | released
  created_by : Int32
  created_at : String
}

///|
pub fn MaintenanceBlock::to_json(self : MaintenanceBlock) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["unitId"] = Json::string(self.unit_id)
  m["unitSerial"] = Json::string(self.unit_serial)
  m["poolId"] = Json::string(self.pool_id)
  m["poolName"] = Json::string(self.pool_name)
  m["blockType"] = Json::string(self.block_type)
  m["reason"] = Json::string(self.reason)
  m["startMs"] = Json::number(self.start_ms.to_double())
  m["endMs"] = Json::number(self.end_ms.to_double())
  m["startIso"] = Json::string(@plugin_kit.format_iso_ms(self.start_ms))
  m["endIso"] = Json::string(@plugin_kit.format_iso_ms(self.end_ms))
  m["status"] = Json::string(self.status)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct ShareGrant {
  id : String
  grant_type : String // guest_portal | guest_booking
  depot_id : String
  booking_id : String
  label : String
  has_passcode : Bool
  max_uses : Int32
  used_count : Int32
  expires_at_ms : Int64
  revoked_at_ms : Int64
  created_by : Int32
  created_at : String
}

///|
pub fn ShareGrant::to_json(self : ShareGrant) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["grantType"] = Json::string(self.grant_type)
  m["depotId"] = Json::string(self.depot_id)
  m["bookingId"] = Json::string(self.booking_id)
  m["label"] = Json::string(self.label)
  m["hasPasscode"] = Json::boolean(self.has_passcode)
  m["maxUses"] = Json::number(self.max_uses.to_double())
  m["usedCount"] = Json::number(self.used_count.to_double())
  m["expiresAtMs"] = Json::number(self.expires_at_ms.to_double())
  m["expiresAtIso"] = Json::string(
    if self.expires_at_ms > 0L {
      @plugin_kit.format_iso_ms(self.expires_at_ms)
    } else {
      ""
    },
  )
  m["revoked"] = Json::boolean(self.revoked_at_ms > 0L)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct AuditEvent {
  id : String
  scope_depot_id : String
  entity_type : String
  entity_id : String
  action : String
  actor_userid : Int32
  actor_name : String
  before_state : String
  after_state : String
  reason : String
  source : String
  created_at : String
}

///|
pub fn AuditEvent::to_json(self : AuditEvent) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["scopeDepotId"] = Json::string(self.scope_depot_id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["action"] = Json::string(self.action)
  m["actorUserid"] = Json::number(self.actor_userid.to_double())
  m["actorName"] = Json::string(self.actor_name)
  m["beforeState"] = Json::string(self.before_state)
  m["afterState"] = Json::string(self.after_state)
  m["reason"] = Json::string(self.reason)
  m["source"] = Json::string(self.source)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct UploadFile {
  id : String
  depot_id : String
  entity_type : String
  entity_id : String
  filename : String
  ext : String
  mime : String
  size_bytes : Int32
  sha256 : String
  storage_path : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn UploadFile::to_json(self : UploadFile) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["depotId"] = Json::string(self.depot_id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["filename"] = Json::string(self.filename)
  m["ext"] = Json::string(self.ext)
  m["mime"] = Json::string(self.mime)
  m["sizeBytes"] = Json::number(self.size_bytes.to_double())
  m["sha256"] = Json::string(self.sha256)
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct RoleBinding {
  id : String
  userid : Int32
  role : String
  depot_id : String
  granted_by : Int32
  created_at : String
}

///|
pub fn RoleBinding::to_json(self : RoleBinding) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["userid"] = Json::number(self.userid.to_double())
  m["role"] = Json::string(self.role)
  m["depotId"] = Json::string(self.depot_id)
  m["grantedBy"] = Json::number(self.granted_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
/// Booking status transition validation (PRD §20.3 state machine).
pub fn is_valid_booking_transition(from : String, to : String) -> Bool {
  if from == to {
    return true
  }
  match from {
    "hold" =>
      to == "pending_approval" ||
      to == "reserved" ||
      to == "cancelled" ||
      to == "no_show"
    "pending_approval" => to == "reserved" || to == "cancelled"
    "reserved" =>
      to == "staging" ||
      to == "partially_out" ||
      to == "checked_out" ||
      to == "cancelled" ||
      to == "no_show"
    "staging" =>
      to == "partially_out" ||
      to == "checked_out" ||
      to == "cancelled" ||
      to == "no_show"
    "partially_out" =>
      to == "checked_out" || to == "partially_returned" || to == "returned"
    "checked_out" => to == "partially_returned" || to == "returned"
    "partially_returned" => to == "returned" || to == "pending_inspect"
    "returned" => to == "pending_inspect" || to == "pending_settlement" || to == "closed"
    "pending_inspect" => to == "pending_settlement" || to == "closed"
    "pending_settlement" => to == "closed"
    _ => false
  }
}

///|
/// JSON extraction helpers.
pub fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_int64().to_string()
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
pub fn json_i64(m : Map[String, Json], key : String, fallback : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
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
    Some(Number(n, ..)) => n != 0.0
    _ => fallback
  }
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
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
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Number(n, ..) => out.push(n.to_int())
          String(s) =>
            match (@string.parse_int(s.trim().to_owned()) catch { _ => -1 }) {
              v if v > 0 => out.push(v)
              _ => ()
            }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn encode_str_array(arr : Array[String]) -> String {
  Json::array(arr.map(fn(s) { Json::string(s) })).stringify()
}

///|
pub fn decode_str_array(raw : String) -> Array[String] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[String] = []
  if parsed is Array(arr) {
    for item in arr {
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
pub fn encode_int_array(arr : Array[Int32]) -> String {
  Json::array(arr.map(fn(x) { Json::number(x.to_double()) })).stringify()
}

///|
pub fn decode_int_array(raw : String) -> Array[Int32] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[Int32] = []
  if parsed is Array(arr) {
    for item in arr {
      if item is Number(n, ..) {
        out.push(n.to_int())
      }
    }
  }
  out
}

///|
let id_counter : Ref[Int64] = { val: 1L }

///|
pub fn next_id(prefix : String) -> String {
  let seq = id_counter.val
  id_counter.val = seq + 1L
  "\{prefix}_\{@plugin_kit.now_ms()}_\{seq}"
}
