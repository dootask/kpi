///|
/// Domain types, configuration, and JSON helpers for the Returns & RMA MoonBit Native server.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "退换货助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  support_user_ids : Array[Int32]
  warehouse_user_ids : Array[Int32]
  finance_user_ids : Array[Int32]
  qc_user_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  is_support : Bool
  is_warehouse : Bool
  is_finance : Bool
  is_qc : Bool
  token : String
}

///|
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  member_count : Int32
}

///|
pub(all) struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
pub(all) struct ReturnPolicy {
  id : String
  name : String
  version : Int32
  is_active : Bool
  channel : String
  sku_pattern : String
  category : String
  return_window_days : Int32
  exchange_window_days : Int32
  non_returnable : Bool
  require_gift_return : Bool
  bundle_rule : String // "all_or_nothing" | "partial_allowed"
  require_serial : Bool
  require_photo_evidence : Bool
  shipping_payer : String // "merchant" | "customer" | "quality_merchant"
  max_shipping_refund_cents : Int64
  photo_retention_days : Int32
  notes : String
  created_at : String
  updated_at : String
}

///|
pub(all) struct OrderRecord {
  id : String
  order_no : String
  channel : String
  customer_name : String
  customer_contact : String
  verify_code_hint : String
  invite_token : String
  invite_expires_at : String
  invite_revoked : Bool
  shipping_paid_cents : Int64
  shipping_refunded_cents : Int64
  currency : String
  delivered_at : String
  status : String
  warehouse_dept_id : Int32
  warehouse_dept_name : String
  notes : String
  created_at : String
}

///|
pub(all) struct OrderLineRecord {
  id : String
  order_id : String
  order_no : String
  line_no : Int32
  sku : String
  item_name : String
  variant : String
  category : String
  is_gift : Bool
  bundle_group : String
  serial_required : Bool
  serial_numbers : String
  fulfilled_qty : Int32
  gross_cents : Int64
  discount_cents : Int64
  net_paid_cents : Int64
  settled_qty : Int32
  in_flight_qty : Int32
  eligible_qty : Int32
  refunded_cents : Int64
  remaining_refund_cap_cents : Int64
  created_at : String
}

///|
pub(all) struct RmaRecord {
  id : String
  rma_no : String
  order_id : String
  order_no : String
  status : String
  request_type : String // "return_refund" | "exchange"
  reason_code : String
  reason_detail : String
  exception_override : Bool
  exception_reason : String
  return_address : String
  carrier : String
  tracking_no : String
  expected_parcel_count : Int32
  received_parcel_count : Int32
  assigned_to_id : Int32
  assigned_to_name : String
  warehouse_dept_id : Int32
  warehouse_dept_name : String
  internal_notes : String
  customer_name : String
  customer_contact : String
  source : String // "staff" | "portal" | "ai_draft"
  reopen_count : Int32
  reopen_reason : String
  evidence_files : Array[String]
  linked_task_id : Int32
  linked_task_title : String
  total_requested_qty : Int32
  total_received_qty : Int32
  total_inspected_qty : Int32
  total_passed_qty : Int32
  total_refund_cap_cents : Int64
  total_refunded_cents : Int64
  created_by : Int32
  created_at : String
  updated_at : String
  version : Int32
}

///|
pub(all) struct RmaLineRecord {
  id : String
  rma_id : String
  order_line_id : String
  sku : String
  item_name : String
  variant : String
  requested_qty : Int32
  received_qty : Int32
  inspected_qty : Int32
  passed_qty : Int32
  discrepancy_qty : Int32
  remedy_type : String // "refund" | "exchange"
  exchange_sku : String
  exchange_variant : String
  exchange_price_diff_cents : Int64
  allocated_refund_cap_cents : Int64
  refunded_cents : Int64
  disposition : String // "pending" | "restock" | "refurbish" | "scrap" | "reject_return"
  remedy_locked_mode : String // "none" | "refund" | "exchange"
  serial_no : String
  line_status : String
  created_at : String
  updated_at : String
}

///|
pub(all) struct ParcelRecord {
  id : String
  rma_id : String
  rma_no : String
  parcel_no : String
  carrier : String
  tracking_no : String
  is_unauthorized : Bool
  staging_status : String // "registered" | "received" | "inspected" | "unmatched_staging" | "matched" | "returned_to_sender"
  expected_qty : Int32
  received_qty : Int32
  scanned_by : Int32
  scanned_by_name : String
  received_at : String
  notes : String
  created_at : String
}

///|
pub(all) struct InspectionRecord {
  id : String
  rma_id : String
  rma_no : String
  rma_line_id : String
  sku : String
  item_name : String
  parcel_id : String
  inspector_id : Int32
  inspector_name : String
  expected_qty : Int32
  actual_qty : Int32
  passed_qty : Int32
  missing_qty : Int32
  wrong_item_qty : Int32
  damaged_qty : Int32
  quarantine_bin : String
  condition_grade : String
  disposition : String
  reject_proof_note : String
  reject_proof_files : Array[String]
  qc_status : String // "normal" | "pending_qc" | "adjudicated"
  qc_decision_note : String
  qc_by : Int32
  qc_by_name : String
  qc_at : String
  notes : String
  created_at : String
}

///|
pub(all) struct RemedyRecord {
  id : String
  rma_id : String
  rma_line_id : String
  remedy_kind : String // "refund" | "exchange"
  status : String // "planned" | "converted_to_refund" | "executed" | "failed" | "cancelled"
  qty : Int32
  item_refund_cents : Int64
  shipping_refund_cents : Int64
  exchange_diff_cents : Int64
  total_refund_cents : Int64
  conversion_reason : String
  replacement_sku : String
  replacement_variant : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub(all) struct RefundReceiptRecord {
  id : String
  rma_id : String
  rma_no : String
  rma_line_id : String
  remedy_id : String
  receipt_no : String
  channel : String
  item_amount_cents : Int64
  shipping_amount_cents : Int64
  total_amount_cents : Int64
  currency : String
  paid_at : String
  operator_id : Int32
  operator_name : String
  note : String
  created_at : String
}

///|
pub(all) struct ReplacementShipmentRecord {
  id : String
  rma_id : String
  rma_no : String
  rma_line_id : String
  remedy_id : String
  replacement_sku : String
  replacement_variant : String
  qty : Int32
  carrier : String
  tracking_no : String
  delivery_ref : String
  status : String // "pending_ship" | "shipped" | "delivered" | "out_of_stock_cancelled"
  shipped_at : String
  delivered_at : String
  operator_id : Int32
  operator_name : String
  note : String
  created_at : String
}

///|
pub(all) struct AuditEventRecord {
  id : String
  entity_type : String
  entity_id : String
  action : String
  actor_id : Int32
  actor_name : String
  before_state : String
  after_state : String
  reason : String
  created_at : String
}

///|
pub(all) struct EligibilityResult {
  order_line_id : String
  order_no : String
  sku : String
  item_name : String
  fulfilled_qty : Int32
  settled_qty : Int32
  in_flight_qty : Int32
  eligible_qty : Int32
  requested_qty : Int32
  allowed : Bool
  requires_exception : Bool
  reasons : Array[String]
  policy_id : String
  policy_name : String
  days_since_delivery : Int32
  window_days : Int32
  require_photo_evidence : Bool
  require_serial : Bool
  estimated_item_refund_cents : Int64
  max_shipping_refund_cents : Int64
}

///|
pub(all) struct RefundPreviewLine {
  rma_line_id : String
  order_line_id : String
  sku : String
  item_name : String
  requested_qty : Int32
  inspected_qty : Int32
  passed_qty : Int32
  remedy_type : String
  remedy_locked_mode : String
  allocated_cap_cents : Int64
  inspected_eligible_cap_cents : Int64
  already_refunded_cents : Int64
  refundable_now_cents : Int64
  blocked_reason : String
}

///|
pub(all) struct RefundPreviewResult {
  rma_id : String
  rma_no : String
  order_no : String
  scope : String // "inspected_only" | "full"
  can_full_refund : Bool
  full_refund_block_reason : String
  expected_parcel_count : Int32
  received_parcel_count : Int32
  item_refund_cents : Int64
  shipping_refund_cap_cents : Int64
  shipping_refund_cents : Int64
  total_refund_cents : Int64
  already_refunded_cents : Int64
  order_remaining_net_cents : Int64
  lines : Array[RefundPreviewLine]
}

///|
pub fn json_str(obj : Map[String, Json], key : String, def : String) -> String {
  match obj.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => def
  }
}

///|
pub fn json_int(obj : Map[String, Json], key : String, def : Int32) -> Int32 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_i64(obj : Map[String, Json], key : String, def : Int64) -> Int64 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch {
        _ => def
      }
    _ => def
  }
}

///|
pub fn json_bool(obj : Map[String, Json], key : String, def : Bool) -> Bool {
  match obj.get(key) {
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
        def
      }
    }
    _ => def
  }
}

///|
pub fn json_str_array(obj : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match obj.get(key) {
    Some(Array(items)) =>
      for item in items {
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
pub fn encode_str_array_json(items : Array[String]) -> String {
  Json::array(items.map(fn(s) { Json::string(s) })).stringify()
}

///|
pub fn decode_str_array_json(raw : String) -> Array[String] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[String] = []
  match parsed {
    Array(arr) =>
      for item in arr {
        if item is String(s) && s.trim().to_owned() != "" {
          out.push(s.trim().to_owned())
        }
      }
    _ => ()
  }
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
  m["isSupport"] = Json::boolean(self.is_support)
  m["isWarehouse"] = Json::boolean(self.is_warehouse)
  m["isFinance"] = Json::boolean(self.is_finance)
  m["isQc"] = Json::boolean(self.is_qc)
  Json::object(m)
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
pub fn ReturnPolicy::to_json(self : ReturnPolicy) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["version"] = Json::number(self.version.to_double())
  m["isActive"] = Json::boolean(self.is_active)
  m["channel"] = Json::string(self.channel)
  m["skuPattern"] = Json::string(self.sku_pattern)
  m["category"] = Json::string(self.category)
  m["returnWindowDays"] = Json::number(self.return_window_days.to_double())
  m["exchangeWindowDays"] = Json::number(self.exchange_window_days.to_double())
  m["nonReturnable"] = Json::boolean(self.non_returnable)
  m["requireGiftReturn"] = Json::boolean(self.require_gift_return)
  m["bundleRule"] = Json::string(self.bundle_rule)
  m["requireSerial"] = Json::boolean(self.require_serial)
  m["requirePhotoEvidence"] = Json::boolean(self.require_photo_evidence)
  m["shippingPayer"] = Json::string(self.shipping_payer)
  m["maxShippingRefundCents"] = Json::number(
    self.max_shipping_refund_cents.to_double(),
  )
  m["photoRetentionDays"] = Json::number(self.photo_retention_days.to_double())
  m["notes"] = Json::string(self.notes)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub fn OrderRecord::to_json(self : OrderRecord, public_safe~ : Bool = false) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["orderNo"] = Json::string(self.order_no)
  m["channel"] = Json::string(self.channel)
  m["customerName"] = Json::string(self.customer_name)
  m["shippingPaidCents"] = Json::number(self.shipping_paid_cents.to_double())
  m["shippingRefundedCents"] = Json::number(
    self.shipping_refunded_cents.to_double(),
  )
  m["currency"] = Json::string(self.currency)
  m["deliveredAt"] = Json::string(self.delivered_at)
  m["status"] = Json::string(self.status)
  m["createdAt"] = Json::string(self.created_at)
  if !public_safe {
    m["customerContact"] = Json::string(self.customer_contact)
    m["verifyCodeHint"] = Json::string(self.verify_code_hint)
    m["inviteToken"] = Json::string(self.invite_token)
    m["inviteExpiresAt"] = Json::string(self.invite_expires_at)
    m["inviteRevoked"] = Json::boolean(self.invite_revoked)
    m["warehouseDeptId"] = Json::number(self.warehouse_dept_id.to_double())
    m["warehouseDeptName"] = Json::string(self.warehouse_dept_name)
    m["notes"] = Json::string(self.notes)
  }
  Json::object(m)
}

///|
pub fn OrderLineRecord::to_json(self : OrderLineRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["orderId"] = Json::string(self.order_id)
  m["orderNo"] = Json::string(self.order_no)
  m["lineNo"] = Json::number(self.line_no.to_double())
  m["sku"] = Json::string(self.sku)
  m["itemName"] = Json::string(self.item_name)
  m["variant"] = Json::string(self.variant)
  m["category"] = Json::string(self.category)
  m["isGift"] = Json::boolean(self.is_gift)
  m["bundleGroup"] = Json::string(self.bundle_group)
  m["serialRequired"] = Json::boolean(self.serial_required)
  m["serialNumbers"] = Json::string(self.serial_numbers)
  m["fulfilledQty"] = Json::number(self.fulfilled_qty.to_double())
  m["grossCents"] = Json::number(self.gross_cents.to_double())
  m["discountCents"] = Json::number(self.discount_cents.to_double())
  m["netPaidCents"] = Json::number(self.net_paid_cents.to_double())
  m["settledQty"] = Json::number(self.settled_qty.to_double())
  m["inFlightQty"] = Json::number(self.in_flight_qty.to_double())
  m["eligibleQty"] = Json::number(self.eligible_qty.to_double())
  m["refundedCents"] = Json::number(self.refunded_cents.to_double())
  m["remainingRefundCapCents"] = Json::number(
    self.remaining_refund_cap_cents.to_double(),
  )
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub fn RmaRecord::to_json(self : RmaRecord, public_safe~ : Bool = false) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["rmaNo"] = Json::string(self.rma_no)
  m["orderId"] = Json::string(self.order_id)
  m["orderNo"] = Json::string(self.order_no)
  m["status"] = Json::string(self.status)
  m["requestType"] = Json::string(self.request_type)
  m["reasonCode"] = Json::string(self.reason_code)
  m["reasonDetail"] = Json::string(self.reason_detail)
  m["returnAddress"] = Json::string(self.return_address)
  m["carrier"] = Json::string(self.carrier)
  m["trackingNo"] = Json::string(self.tracking_no)
  m["expectedParcelCount"] = Json::number(self.expected_parcel_count.to_double())
  m["receivedParcelCount"] = Json::number(self.received_parcel_count.to_double())
  m["customerName"] = Json::string(self.customer_name)
  m["source"] = Json::string(self.source)
  m["evidenceFiles"] = Json::array(
    self.evidence_files.map(fn(s) { Json::string(s) }),
  )
  m["totalRequestedQty"] = Json::number(self.total_requested_qty.to_double())
  m["totalReceivedQty"] = Json::number(self.total_received_qty.to_double())
  m["totalInspectedQty"] = Json::number(self.total_inspected_qty.to_double())
  m["totalPassedQty"] = Json::number(self.total_passed_qty.to_double())
  m["totalRefundCapCents"] = Json::number(self.total_refund_cap_cents.to_double())
  m["totalRefundedCents"] = Json::number(self.total_refunded_cents.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  if !public_safe {
    m["exceptionOverride"] = Json::boolean(self.exception_override)
    m["exceptionReason"] = Json::string(self.exception_reason)
    m["assignedToId"] = Json::number(self.assigned_to_id.to_double())
    m["assignedToName"] = Json::string(self.assigned_to_name)
    m["warehouseDeptId"] = Json::number(self.warehouse_dept_id.to_double())
    m["warehouseDeptName"] = Json::string(self.warehouse_dept_name)
    m["internalNotes"] = Json::string(self.internal_notes)
    m["customerContact"] = Json::string(self.customer_contact)
    m["reopenCount"] = Json::number(self.reopen_count.to_double())
    m["reopenReason"] = Json::string(self.reopen_reason)
    m["linkedTaskId"] = Json::number(self.linked_task_id.to_double())
    m["linkedTaskTitle"] = Json::string(self.linked_task_title)
    m["createdBy"] = Json::number(self.created_by.to_double())
    m["version"] = Json::number(self.version.to_double())
  }
  Json::object(m)
}

///|
pub fn RmaLineRecord::to_json(self : RmaLineRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["rmaId"] = Json::string(self.rma_id)
  m["orderLineId"] = Json::string(self.order_line_id)
  m["sku"] = Json::string(self.sku)
  m["itemName"] = Json::string(self.item_name)
  m["variant"] = Json::string(self.variant)
  m["requestedQty"] = Json::number(self.requested_qty.to_double())
  m["receivedQty"] = Json::number(self.received_qty.to_double())
  m["inspectedQty"] = Json::number(self.inspected_qty.to_double())
  m["passedQty"] = Json::number(self.passed_qty.to_double())
  m["discrepancyQty"] = Json::number(self.discrepancy_qty.to_double())
  m["remedyType"] = Json::string(self.remedy_type)
  m["exchangeSku"] = Json::string(self.exchange_sku)
  m["exchangeVariant"] = Json::string(self.exchange_variant)
  m["exchangePriceDiffCents"] = Json::number(
    self.exchange_price_diff_cents.to_double(),
  )
  m["allocatedRefundCapCents"] = Json::number(
    self.allocated_refund_cap_cents.to_double(),
  )
  m["refundedCents"] = Json::number(self.refunded_cents.to_double())
  m["disposition"] = Json::string(self.disposition)
  m["remedyLockedMode"] = Json::string(self.remedy_locked_mode)
  m["serialNo"] = Json::string(self.serial_no)
  m["lineStatus"] = Json::string(self.line_status)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub fn ParcelRecord::to_json(self : ParcelRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["rmaId"] = Json::string(self.rma_id)
  m["rmaNo"] = Json::string(self.rma_no)
  m["parcelNo"] = Json::string(self.parcel_no)
  m["carrier"] = Json::string(self.carrier)
  m["trackingNo"] = Json::string(self.tracking_no)
  m["isUnauthorized"] = Json::boolean(self.is_unauthorized)
  m["stagingStatus"] = Json::string(self.staging_status)
  m["expectedQty"] = Json::number(self.expected_qty.to_double())
  m["receivedQty"] = Json::number(self.received_qty.to_double())
  m["scannedBy"] = Json::number(self.scanned_by.to_double())
  m["scannedByName"] = Json::string(self.scanned_by_name)
  m["receivedAt"] = Json::string(self.received_at)
  m["notes"] = Json::string(self.notes)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub fn InspectionRecord::to_json(self : InspectionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["rmaId"] = Json::string(self.rma_id)
  m["rmaNo"] = Json::string(self.rma_no)
  m["rmaLineId"] = Json::string(self.rma_line_id)
  m["sku"] = Json::string(self.sku)
  m["itemName"] = Json::string(self.item_name)
  m["parcelId"] = Json::string(self.parcel_id)
  m["inspectorId"] = Json::number(self.inspector_id.to_double())
  m["inspectorName"] = Json::string(self.inspector_name)
  m["expectedQty"] = Json::number(self.expected_qty.to_double())
  m["actualQty"] = Json::number(self.actual_qty.to_double())
  m["passedQty"] = Json::number(self.passed_qty.to_double())
  m["missingQty"] = Json::number(self.missing_qty.to_double())
  m["wrongItemQty"] = Json::number(self.wrong_item_qty.to_double())
  m["damagedQty"] = Json::number(self.damaged_qty.to_double())
  m["quarantineBin"] = Json::string(self.quarantine_bin)
  m["conditionGrade"] = Json::string(self.condition_grade)
  m["disposition"] = Json::string(self.disposition)
  m["rejectProofNote"] = Json::string(self.reject_proof_note)
  m["rejectProofFiles"] = Json::array(
    self.reject_proof_files.map(fn(s) { Json::string(s) }),
  )
  m["qcStatus"] = Json::string(self.qc_status)
  m["qcDecisionNote"] = Json::string(self.qc_decision_note)
  m["qcBy"] = Json::number(self.qc_by.to_double())
  m["qcByName"] = Json::string(self.qc_by_name)
  m["qcAt"] = Json::string(self.qc_at)
  m["notes"] = Json::string(self.notes)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub fn RemedyRecord::to_json(self : RemedyRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["rmaId"] = Json::string(self.rma_id)
  m["rmaLineId"] = Json::string(self.rma_line_id)
  m["remedyKind"] = Json::string(self.remedy_kind)
  m["status"] = Json::string(self.status)
  m["qty"] = Json::number(self.qty.to_double())
  m["itemRefundCents"] = Json::number(self.item_refund_cents.to_double())
  m["shippingRefundCents"] = Json::number(self.shipping_refund_cents.to_double())
  m["exchangeDiffCents"] = Json::number(self.exchange_diff_cents.to_double())
  m["totalRefundCents"] = Json::number(self.total_refund_cents.to_double())
  m["conversionReason"] = Json::string(self.conversion_reason)
  m["replacementSku"] = Json::string(self.replacement_sku)
  m["replacementVariant"] = Json::string(self.replacement_variant)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub fn RefundReceiptRecord::to_json(self : RefundReceiptRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["rmaId"] = Json::string(self.rma_id)
  m["rmaNo"] = Json::string(self.rma_no)
  m["rmaLineId"] = Json::string(self.rma_line_id)
  m["remedyId"] = Json::string(self.remedy_id)
  m["receiptNo"] = Json::string(self.receipt_no)
  m["channel"] = Json::string(self.channel)
  m["itemAmountCents"] = Json::number(self.item_amount_cents.to_double())
  m["shippingAmountCents"] = Json::number(self.shipping_amount_cents.to_double())
  m["totalAmountCents"] = Json::number(self.total_amount_cents.to_double())
  m["currency"] = Json::string(self.currency)
  m["paidAt"] = Json::string(self.paid_at)
  m["operatorId"] = Json::number(self.operator_id.to_double())
  m["operatorName"] = Json::string(self.operator_name)
  m["note"] = Json::string(self.note)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub fn ReplacementShipmentRecord::to_json(
  self : ReplacementShipmentRecord,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["rmaId"] = Json::string(self.rma_id)
  m["rmaNo"] = Json::string(self.rma_no)
  m["rmaLineId"] = Json::string(self.rma_line_id)
  m["remedyId"] = Json::string(self.remedy_id)
  m["replacementSku"] = Json::string(self.replacement_sku)
  m["replacementVariant"] = Json::string(self.replacement_variant)
  m["qty"] = Json::number(self.qty.to_double())
  m["carrier"] = Json::string(self.carrier)
  m["trackingNo"] = Json::string(self.tracking_no)
  m["deliveryRef"] = Json::string(self.delivery_ref)
  m["status"] = Json::string(self.status)
  m["shippedAt"] = Json::string(self.shipped_at)
  m["deliveredAt"] = Json::string(self.delivered_at)
  m["operatorId"] = Json::number(self.operator_id.to_double())
  m["operatorName"] = Json::string(self.operator_name)
  m["note"] = Json::string(self.note)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub fn AuditEventRecord::to_json(
  self : AuditEventRecord,
  public_safe~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["entityType"] = Json::string(self.entity_type)
  m["entityId"] = Json::string(self.entity_id)
  m["action"] = Json::string(self.action)
  m["beforeState"] = Json::string(self.before_state)
  m["afterState"] = Json::string(self.after_state)
  m["createdAt"] = Json::string(self.created_at)
  if !public_safe {
    m["actorId"] = Json::number(self.actor_id.to_double())
    m["actorName"] = Json::string(self.actor_name)
    m["reason"] = Json::string(self.reason)
  }
  Json::object(m)
}

///|
pub fn EligibilityResult::to_json(self : EligibilityResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["orderLineId"] = Json::string(self.order_line_id)
  m["orderNo"] = Json::string(self.order_no)
  m["sku"] = Json::string(self.sku)
  m["itemName"] = Json::string(self.item_name)
  m["fulfilledQty"] = Json::number(self.fulfilled_qty.to_double())
  m["settledQty"] = Json::number(self.settled_qty.to_double())
  m["inFlightQty"] = Json::number(self.in_flight_qty.to_double())
  m["eligibleQty"] = Json::number(self.eligible_qty.to_double())
  m["requestedQty"] = Json::number(self.requested_qty.to_double())
  m["allowed"] = Json::boolean(self.allowed)
  m["requiresException"] = Json::boolean(self.requires_exception)
  m["reasons"] = Json::array(self.reasons.map(fn(s) { Json::string(s) }))
  m["policyId"] = Json::string(self.policy_id)
  m["policyName"] = Json::string(self.policy_name)
  m["daysSinceDelivery"] = Json::number(self.days_since_delivery.to_double())
  m["windowDays"] = Json::number(self.window_days.to_double())
  m["requirePhotoEvidence"] = Json::boolean(self.require_photo_evidence)
  m["requireSerial"] = Json::boolean(self.require_serial)
  m["estimatedItemRefundCents"] = Json::number(
    self.estimated_item_refund_cents.to_double(),
  )
  m["maxShippingRefundCents"] = Json::number(
    self.max_shipping_refund_cents.to_double(),
  )
  Json::object(m)
}

///|
pub fn RefundPreviewLine::to_json(self : RefundPreviewLine) -> Json {
  let m : Map[String, Json] = Map([])
  m["rmaLineId"] = Json::string(self.rma_line_id)
  m["orderLineId"] = Json::string(self.order_line_id)
  m["sku"] = Json::string(self.sku)
  m["itemName"] = Json::string(self.item_name)
  m["requestedQty"] = Json::number(self.requested_qty.to_double())
  m["inspectedQty"] = Json::number(self.inspected_qty.to_double())
  m["passedQty"] = Json::number(self.passed_qty.to_double())
  m["remedyType"] = Json::string(self.remedy_type)
  m["remedyLockedMode"] = Json::string(self.remedy_locked_mode)
  m["allocatedCapCents"] = Json::number(self.allocated_cap_cents.to_double())
  m["inspectedEligibleCapCents"] = Json::number(
    self.inspected_eligible_cap_cents.to_double(),
  )
  m["alreadyRefundedCents"] = Json::number(
    self.already_refunded_cents.to_double(),
  )
  m["refundableNowCents"] = Json::number(self.refundable_now_cents.to_double())
  m["blockedReason"] = Json::string(self.blocked_reason)
  Json::object(m)
}

///|
pub fn RefundPreviewResult::to_json(self : RefundPreviewResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["rmaId"] = Json::string(self.rma_id)
  m["rmaNo"] = Json::string(self.rma_no)
  m["orderNo"] = Json::string(self.order_no)
  m["scope"] = Json::string(self.scope)
  m["canFullRefund"] = Json::boolean(self.can_full_refund)
  m["fullRefundBlockReason"] = Json::string(self.full_refund_block_reason)
  m["expectedParcelCount"] = Json::number(self.expected_parcel_count.to_double())
  m["receivedParcelCount"] = Json::number(self.received_parcel_count.to_double())
  m["itemRefundCents"] = Json::number(self.item_refund_cents.to_double())
  m["shippingRefundCapCents"] = Json::number(
    self.shipping_refund_cap_cents.to_double(),
  )
  m["shippingRefundCents"] = Json::number(self.shipping_refund_cents.to_double())
  m["totalRefundCents"] = Json::number(self.total_refund_cents.to_double())
  m["alreadyRefundedCents"] = Json::number(
    self.already_refunded_cents.to_double(),
  )
  m["orderRemainingNetCents"] = Json::number(
    self.order_remaining_net_cents.to_double(),
  )
  m["lines"] = Json::array(self.lines.map(fn(l) { l.to_json() }))
  Json::object(m)
}
