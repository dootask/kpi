///|
/// Domain types, configuration, RBAC permissions, JSON helpers, and CSV safety
/// for Subcontract Collaboration (`subcontract`) MoonBit Native server.

pub const APP_VERSION : String = "0.1.0"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  planner_user_ids : Array[Int32]
  receiver_user_ids : Array[Int32]
  quality_user_ids : Array[Int32]
  vendor_contact_user_ids : Array[Int32]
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
  is_planner : Bool
  is_receiver : Bool
  is_quality : Bool
  is_vendor_contact : Bool
  scoped_vendor_id : String
  token : String
}

///|
pub fn AuthUser::is_internal(self : AuthUser) -> Bool {
  self.is_admin || self.is_planner || self.is_receiver || self.is_quality
}

///|
pub fn AuthUser::is_vendor_only(self : AuthUser) -> Bool {
  self.is_vendor_contact && !self.is_internal()
}

///|
pub fn AuthUser::can_manage_orders(self : AuthUser) -> Bool {
  self.is_admin || self.is_planner
}

///|
pub fn AuthUser::can_receive(self : AuthUser) -> Bool {
  self.is_admin || self.is_receiver || self.is_planner
}

///|
pub fn AuthUser::can_manage_quality(self : AuthUser) -> Bool {
  self.is_admin || self.is_quality
}

///|
pub fn AuthUser::can_view_internal_quotes(self : AuthUser) -> Bool {
  self.is_internal()
}

///|
pub fn AuthUser::roles_list(self : AuthUser) -> Array[String] {
  let out : Array[String] = []
  if self.is_admin {
    out.push("admin")
  }
  if self.is_planner {
    out.push("planner")
  }
  if self.is_receiver {
    out.push("receiver")
  }
  if self.is_quality {
    out.push("quality")
  }
  if self.is_vendor_contact {
    out.push("vendor_contact")
  }
  if out.length() == 0 {
    out.push("viewer")
  }
  out
}

///|
pub fn AuthUser::primary_role(self : AuthUser) -> String {
  if self.is_admin {
    "admin"
  } else if self.is_planner {
    "planner"
  } else if self.is_quality {
    "quality"
  } else if self.is_receiver {
    "receiver"
  } else if self.is_vendor_contact {
    "vendor_contact"
  } else {
    "viewer"
  }
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  obj["isPlanner"] = Json::boolean(self.is_planner)
  obj["isReceiver"] = Json::boolean(self.is_receiver)
  obj["isQuality"] = Json::boolean(self.is_quality)
  obj["isVendorContact"] = Json::boolean(self.is_vendor_contact)
  obj["isInternal"] = Json::boolean(self.is_internal())
  obj["scopedVendorId"] = Json::string(self.scoped_vendor_id)
  obj["canManageOrders"] = Json::boolean(self.can_manage_orders())
  obj["canReceive"] = Json::boolean(self.can_receive())
  obj["canManageQuality"] = Json::boolean(self.can_manage_quality())
  let roles : Array[Json] = []
  for r in self.roles_list() {
    roles.push(Json::string(r))
  }
  obj["roles"] = Json::array(roles)
  Json::object(obj)
}

///|
pub struct VendorRecord {
  id : String
  vendor_code : String
  name : String
  factory_code : String
  factory_name : String
  contact_name : String
  contact_phone : String
  contact_email : String
  linked_user_ids : String
  status : String
  capabilities : String
  rating_grade : String
  notes : String
  created_at : String
  updated_at : String
}

///|
pub fn VendorRecord::to_json(self : VendorRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["vendorCode"] = Json::string(self.vendor_code)
  obj["name"] = Json::string(self.name)
  obj["factoryCode"] = Json::string(self.factory_code)
  obj["factoryName"] = Json::string(self.factory_name)
  obj["contactName"] = Json::string(self.contact_name)
  obj["contactPhone"] = Json::string(self.contact_phone)
  obj["contactEmail"] = Json::string(self.contact_email)
  obj["linkedUserIds"] = Json::string(self.linked_user_ids)
  obj["status"] = Json::string(self.status)
  obj["capabilities"] = Json::string(self.capabilities)
  obj["ratingGrade"] = Json::string(self.rating_grade)
  obj["notes"] = Json::string(self.notes)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub struct SubOrderLine {
  id : String
  sub_order_id : String
  line_no : Int32
  part_code : String
  part_name : String
  spec : String
  uom_code : String
  qty_precision : Int32
  ordered_qty : Int64
  shipped_qty : Int64
  remaining_qty : Int64
  received_ok : Int64
  received_ng : Int64
  short_qty : Int64
  pending_qty : Int64
  drawing_version : String
  requires_reconfirm : Bool
  notes : String
}

///|
pub fn SubOrderLine::to_json(self : SubOrderLine) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["subOrderId"] = Json::string(self.sub_order_id)
  obj["lineNo"] = Json::number(self.line_no.to_double())
  obj["partCode"] = Json::string(self.part_code)
  obj["partName"] = Json::string(self.part_name)
  obj["spec"] = Json::string(self.spec)
  obj["uomCode"] = Json::string(self.uom_code)
  obj["qtyPrecision"] = Json::number(self.qty_precision.to_double())
  obj["orderedQty"] = Json::number(self.ordered_qty.to_double())
  obj["shippedQty"] = Json::number(self.shipped_qty.to_double())
  obj["remainingQty"] = Json::number(self.remaining_qty.to_double())
  obj["receivedOk"] = Json::number(self.received_ok.to_double())
  obj["receivedNg"] = Json::number(self.received_ng.to_double())
  obj["shortQty"] = Json::number(self.short_qty.to_double())
  obj["pendingQty"] = Json::number(self.pending_qty.to_double())
  obj["drawingVersion"] = Json::string(self.drawing_version)
  obj["requiresReconfirm"] = Json::boolean(self.requires_reconfirm)
  obj["notes"] = Json::string(self.notes)
  Json::object(obj)
}

///|
pub struct SubOrderRecord {
  id : String
  order_no : String
  scope : String
  vendor_id : String
  vendor_name : String
  vendor_code : String
  factory_id : String
  factory_name : String
  title : String
  process_type : String
  drawing_code : String
  drawing_version : String
  watermark_enabled : Bool
  quality_threshold : String
  packaging_spec : String
  promised_date : String
  due_date : String
  status : String
  hold_reason : String
  cancel_reason : String
  version : Int32
  frozen_version_no : Int32
  pending_reconfirm : Bool
  vendor_confirmed_qty : Int64
  vendor_promised_date : String
  vendor_price_note : String
  vendor_process_commitment : String
  vendor_confirmed_at : String
  first_response_hours : Double
  ordered_total : Int64
  shipped_total : Int64
  remaining_total : Int64
  received_ok_total : Int64
  received_ng_total : Int64
  short_total : Int64
  pending_total : Int64
  created_by : Int32
  created_at : String
  updated_at : String
  closed_at : String
}

///|
pub fn SubOrderRecord::to_json(
  self : SubOrderRecord,
  include_price_note~ : Bool = true,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["scope"] = Json::string(self.scope)
  obj["vendorId"] = Json::string(self.vendor_id)
  obj["vendorName"] = Json::string(self.vendor_name)
  obj["vendorCode"] = Json::string(self.vendor_code)
  obj["factoryId"] = Json::string(self.factory_id)
  obj["factoryName"] = Json::string(self.factory_name)
  obj["title"] = Json::string(self.title)
  obj["processType"] = Json::string(self.process_type)
  obj["drawingCode"] = Json::string(self.drawing_code)
  obj["drawingVersion"] = Json::string(self.drawing_version)
  obj["watermarkEnabled"] = Json::boolean(self.watermark_enabled)
  obj["qualityThreshold"] = Json::string(self.quality_threshold)
  obj["packagingSpec"] = Json::string(self.packaging_spec)
  obj["promisedDate"] = Json::string(self.promised_date)
  obj["dueDate"] = Json::string(self.due_date)
  obj["status"] = Json::string(self.status)
  obj["holdReason"] = Json::string(self.hold_reason)
  obj["cancelReason"] = Json::string(self.cancel_reason)
  obj["version"] = Json::number(self.version.to_double())
  obj["frozenVersionNo"] = Json::number(self.frozen_version_no.to_double())
  obj["pendingReconfirm"] = Json::boolean(self.pending_reconfirm)
  obj["vendorConfirmedQty"] = Json::number(self.vendor_confirmed_qty.to_double())
  obj["vendorPromisedDate"] = Json::string(self.vendor_promised_date)
  if include_price_note {
    obj["vendorPriceNote"] = Json::string(self.vendor_price_note)
  } else {
    obj["vendorPriceNote"] = Json::string("")
  }
  obj["vendorProcessCommitment"] = Json::string(self.vendor_process_commitment)
  obj["vendorConfirmedAt"] = Json::string(self.vendor_confirmed_at)
  obj["firstResponseHours"] = Json::number(self.first_response_hours)
  obj["orderedTotal"] = Json::number(self.ordered_total.to_double())
  obj["shippedTotal"] = Json::number(self.shipped_total.to_double())
  obj["remainingTotal"] = Json::number(self.remaining_total.to_double())
  obj["receivedOkTotal"] = Json::number(self.received_ok_total.to_double())
  obj["receivedNgTotal"] = Json::number(self.received_ng_total.to_double())
  obj["shortTotal"] = Json::number(self.short_total.to_double())
  obj["pendingTotal"] = Json::number(self.pending_total.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["closedAt"] = Json::string(self.closed_at)
  Json::object(obj)
}

///|
pub struct VendorRevisionRecord {
  id : String
  sub_order_id : String
  vendor_id : String
  vendor_name : String
  revision_no : Int32
  offered_qty : Int64
  promised_date : String
  price_note : String
  process_commitment : String
  drawing_version : String
  status : String
  submitted_by : String
  created_at : String
}

///|
pub fn VendorRevisionRecord::to_json(
  self : VendorRevisionRecord,
  include_price_note~ : Bool = true,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["subOrderId"] = Json::string(self.sub_order_id)
  obj["vendorId"] = Json::string(self.vendor_id)
  obj["vendorName"] = Json::string(self.vendor_name)
  obj["revisionNo"] = Json::number(self.revision_no.to_double())
  obj["offeredQty"] = Json::number(self.offered_qty.to_double())
  obj["promisedDate"] = Json::string(self.promised_date)
  obj["priceNote"] = Json::string(if include_price_note { self.price_note } else { "" })
  obj["processCommitment"] = Json::string(self.process_commitment)
  obj["drawingVersion"] = Json::string(self.drawing_version)
  obj["status"] = Json::string(self.status)
  obj["submittedBy"] = Json::string(self.submitted_by)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub struct ShipmentRecord {
  id : String
  shipment_no : String
  sub_order_id : String
  order_no : String
  vendor_id : String
  vendor_name : String
  sub_order_line_id : String
  part_code : String
  part_name : String
  box_no : String
  lot_no : String
  prod_date : String
  tracking_no : String
  carrier : String
  status : String
  shipped_qty : Int64
  received_ok : Int64
  received_ng : Int64
  short_qty : Int64
  pending_qty : Int64
  over_qty : Int64
  dispatched_at : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ShipmentRecord::to_json(self : ShipmentRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["shipmentNo"] = Json::string(self.shipment_no)
  obj["subOrderId"] = Json::string(self.sub_order_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["vendorId"] = Json::string(self.vendor_id)
  obj["vendorName"] = Json::string(self.vendor_name)
  obj["subOrderLineId"] = Json::string(self.sub_order_line_id)
  obj["partCode"] = Json::string(self.part_code)
  obj["partName"] = Json::string(self.part_name)
  obj["boxNo"] = Json::string(self.box_no)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["prodDate"] = Json::string(self.prod_date)
  obj["trackingNo"] = Json::string(self.tracking_no)
  obj["carrier"] = Json::string(self.carrier)
  obj["status"] = Json::string(self.status)
  obj["shippedQty"] = Json::number(self.shipped_qty.to_double())
  obj["receivedOk"] = Json::number(self.received_ok.to_double())
  obj["receivedNg"] = Json::number(self.received_ng.to_double())
  obj["shortQty"] = Json::number(self.short_qty.to_double())
  obj["pendingQty"] = Json::number(self.pending_qty.to_double())
  obj["overQty"] = Json::number(self.over_qty.to_double())
  obj["dispatchedAt"] = Json::string(self.dispatched_at)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub struct ReceiptRecord {
  id : String
  receipt_no : String
  sub_order_id : String
  order_no : String
  vendor_id : String
  vendor_name : String
  shipment_id : String
  shipment_no : String
  sub_order_line_id : String
  box_no : String
  lot_no : String
  shipped_qty : Int64
  received_ok : Int64
  received_ng : Int64
  short_qty : Int64
  over_qty : Int64
  has_exception : Bool
  exception_type : String
  exception_note : String
  status : String
  received_by : Int32
  received_by_name : String
  received_at : String
  created_at : String
}

///|
pub fn ReceiptRecord::to_json(self : ReceiptRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["receiptNo"] = Json::string(self.receipt_no)
  obj["subOrderId"] = Json::string(self.sub_order_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["vendorId"] = Json::string(self.vendor_id)
  obj["vendorName"] = Json::string(self.vendor_name)
  obj["shipmentId"] = Json::string(self.shipment_id)
  obj["shipmentNo"] = Json::string(self.shipment_no)
  obj["subOrderLineId"] = Json::string(self.sub_order_line_id)
  obj["boxNo"] = Json::string(self.box_no)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["shippedQty"] = Json::number(self.shipped_qty.to_double())
  obj["receivedOk"] = Json::number(self.received_ok.to_double())
  obj["receivedNg"] = Json::number(self.received_ng.to_double())
  obj["shortQty"] = Json::number(self.short_qty.to_double())
  obj["overQty"] = Json::number(self.over_qty.to_double())
  obj["hasException"] = Json::boolean(self.has_exception)
  obj["exceptionType"] = Json::string(self.exception_type)
  obj["exceptionNote"] = Json::string(self.exception_note)
  obj["status"] = Json::string(self.status)
  obj["receivedBy"] = Json::number(self.received_by.to_double())
  obj["receivedByName"] = Json::string(self.received_by_name)
  obj["receivedAt"] = Json::string(self.received_at)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub struct QualityFeedbackRecord {
  id : String
  feedback_no : String
  sub_order_id : String
  order_no : String
  vendor_id : String
  vendor_name : String
  receipt_id : String
  box_no : String
  lot_no : String
  defect_qty : Int64
  defect_desc : String
  severity : String
  disposition : String
  rectification_due_date : String
  vendor_response : String
  status : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn QualityFeedbackRecord::to_json(self : QualityFeedbackRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["feedbackNo"] = Json::string(self.feedback_no)
  obj["subOrderId"] = Json::string(self.sub_order_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["vendorId"] = Json::string(self.vendor_id)
  obj["vendorName"] = Json::string(self.vendor_name)
  obj["receiptId"] = Json::string(self.receipt_id)
  obj["boxNo"] = Json::string(self.box_no)
  obj["lotNo"] = Json::string(self.lot_no)
  obj["defectQty"] = Json::number(self.defect_qty.to_double())
  obj["defectDesc"] = Json::string(self.defect_desc)
  obj["severity"] = Json::string(self.severity)
  obj["disposition"] = Json::string(self.disposition)
  obj["rectificationDueDate"] = Json::string(self.rectification_due_date)
  obj["vendorResponse"] = Json::string(self.vendor_response)
  obj["status"] = Json::string(self.status)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub struct ChangeRequestRecord {
  id : String
  cr_no : String
  sub_order_id : String
  order_no : String
  vendor_id : String
  change_type : String
  old_drawing_version : String
  new_drawing_version : String
  affected_line_ids_json : String
  summary : String
  reason : String
  status : String
  requested_by : Int32
  requested_by_name : String
  reconfirmed_by : String
  reconfirmed_at : String
  created_at : String
  updated_at : String
}

///|
pub fn ChangeRequestRecord::to_json(self : ChangeRequestRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["crNo"] = Json::string(self.cr_no)
  obj["subOrderId"] = Json::string(self.sub_order_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["vendorId"] = Json::string(self.vendor_id)
  obj["changeType"] = Json::string(self.change_type)
  obj["oldDrawingVersion"] = Json::string(self.old_drawing_version)
  obj["newDrawingVersion"] = Json::string(self.new_drawing_version)
  obj["affectedLineIdsJson"] = Json::string(self.affected_line_ids_json)
  obj["summary"] = Json::string(self.summary)
  obj["reason"] = Json::string(self.reason)
  obj["status"] = Json::string(self.status)
  obj["requestedBy"] = Json::number(self.requested_by.to_double())
  obj["requestedByName"] = Json::string(self.requested_by_name)
  obj["reconfirmedBy"] = Json::string(self.reconfirmed_by)
  obj["reconfirmedAt"] = Json::string(self.reconfirmed_at)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub struct VendorGrantRecord {
  id : String
  sub_order_id : String
  order_no : String
  vendor_id : String
  vendor_name : String
  token_prefix : String
  scope_level : String
  watermark_text : String
  expires_at : String
  revoked_at : String
  last_accessed_at : String
  access_count : Int32
  created_by : Int32
  created_at : String
  status : String
}

///|
pub fn VendorGrantRecord::to_json(self : VendorGrantRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["subOrderId"] = Json::string(self.sub_order_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["vendorId"] = Json::string(self.vendor_id)
  obj["vendorName"] = Json::string(self.vendor_name)
  obj["tokenPrefix"] = Json::string(self.token_prefix)
  obj["scopeLevel"] = Json::string(self.scope_level)
  obj["watermarkText"] = Json::string(self.watermark_text)
  obj["expiresAt"] = Json::string(self.expires_at)
  obj["revokedAt"] = Json::string(self.revoked_at)
  obj["lastAccessedAt"] = Json::string(self.last_accessed_at)
  obj["accessCount"] = Json::number(self.access_count.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["status"] = Json::string(self.status)
  Json::object(obj)
}

///|
pub struct VendorScorecard {
  vendor_id : String
  vendor_code : String
  vendor_name : String
  factory_name : String
  rating_grade : String
  closed_orders_count : Int32
  active_orders_count : Int32
  on_time_orders_count : Int32
  on_time_rate_pct : Double
  total_ordered_qty : Int64
  total_received_ok : Int64
  total_received_ng : Int64
  total_short_qty : Int64
  pass_rate_pct : Double
  shortage_rate_pct : Double
  avg_response_hours : Double
  composite_score : Double
  denominator_note : String
  computed_at : String
}

///|
pub fn VendorScorecard::to_json(self : VendorScorecard) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["vendorId"] = Json::string(self.vendor_id)
  obj["vendorCode"] = Json::string(self.vendor_code)
  obj["vendorName"] = Json::string(self.vendor_name)
  obj["factoryName"] = Json::string(self.factory_name)
  obj["ratingGrade"] = Json::string(self.rating_grade)
  obj["closedOrdersCount"] = Json::number(self.closed_orders_count.to_double())
  obj["activeOrdersCount"] = Json::number(self.active_orders_count.to_double())
  obj["onTimeOrdersCount"] = Json::number(self.on_time_orders_count.to_double())
  obj["onTimeRatePct"] = Json::number(self.on_time_rate_pct)
  obj["totalOrderedQty"] = Json::number(self.total_ordered_qty.to_double())
  obj["totalReceivedOk"] = Json::number(self.total_received_ok.to_double())
  obj["totalReceivedNg"] = Json::number(self.total_received_ng.to_double())
  obj["totalShortQty"] = Json::number(self.total_short_qty.to_double())
  obj["passRatePct"] = Json::number(self.pass_rate_pct)
  obj["shortageRatePct"] = Json::number(self.shortage_rate_pct)
  obj["avgResponseHours"] = Json::number(self.avg_response_hours)
  obj["compositeScore"] = Json::number(self.composite_score)
  obj["denominatorNote"] = Json::string(self.denominator_note)
  obj["computedAt"] = Json::string(self.computed_at)
  Json::object(obj)
}

///|
pub struct AttachmentRecord {
  id : String
  entity_type : String
  entity_id : String
  sub_order_id : String
  vendor_id : String
  drawing_version : String
  filename : String
  stored_path : String
  mime_type : String
  size_bytes : Int32
  sha256_hex : String
  watermark_required : Bool
  watermark_text : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn AttachmentRecord::to_json(self : AttachmentRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["entityType"] = Json::string(self.entity_type)
  obj["entityId"] = Json::string(self.entity_id)
  obj["subOrderId"] = Json::string(self.sub_order_id)
  obj["vendorId"] = Json::string(self.vendor_id)
  obj["drawingVersion"] = Json::string(self.drawing_version)
  obj["filename"] = Json::string(self.filename)
  obj["mimeType"] = Json::string(self.mime_type)
  obj["sizeBytes"] = Json::number(self.size_bytes.to_double())
  obj["sha256Hex"] = Json::string(self.sha256_hex)
  obj["watermarkRequired"] = Json::boolean(self.watermark_required)
  obj["watermarkText"] = Json::string(self.watermark_text)
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub struct AuditEventRecord {
  id : String
  entity_type : String
  entity_id : String
  sub_order_id : String
  action : String
  actor_id : Int32
  actor_name : String
  actor_role : String
  payload_json : String
  created_at : String
}

///|
pub fn AuditEventRecord::to_json(self : AuditEventRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["entityType"] = Json::string(self.entity_type)
  obj["entityId"] = Json::string(self.entity_id)
  obj["subOrderId"] = Json::string(self.sub_order_id)
  obj["action"] = Json::string(self.action)
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["actorRole"] = Json::string(self.actor_role)
  obj["payloadJson"] = Json::string(self.payload_json)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub struct OutboxEventRecord {
  id : String
  topic : String
  aggregate_id : String
  payload_json : String
  status : String
  attempts : Int32
  last_error : String
  created_at : String
  updated_at : String
}

///|
pub fn OutboxEventRecord::to_json(self : OutboxEventRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["topic"] = Json::string(self.topic)
  obj["aggregateId"] = Json::string(self.aggregate_id)
  obj["payloadJson"] = Json::string(self.payload_json)
  obj["status"] = Json::string(self.status)
  obj["attempts"] = Json::number(self.attempts.to_double())
  obj["lastError"] = Json::string(self.last_error)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct SubOrderLineInput {
  part_code : String
  part_name : String
  spec : String
  uom_code : String
  qty_precision : Int32
  ordered_qty : Int64
  notes : String
}

///|
pub(all) struct CreateSubOrderInput {
  order_no : String
  vendor_id : String
  factory_id : String
  factory_name : String
  title : String
  process_type : String
  drawing_code : String
  drawing_version : String
  watermark_enabled : Bool
  quality_threshold : String
  packaging_spec : String
  promised_date : String
  due_date : String
  lines : Array[SubOrderLineInput]
}

///|
pub(all) struct CreateShipmentInput {
  sub_order_id : String
  sub_order_line_id : String
  box_no : String
  lot_no : String
  shipped_qty : Int64
  prod_date : String
  tracking_no : String
  carrier : String
  auto_dispatch : Bool
}

///|
pub(all) struct CreateReceiptInput {
  sub_order_id : String
  shipment_id : String
  box_no : String
  received_ok : Int64
  received_ng : Int64
  short_qty : Int64
  exception_type : String
  exception_note : String
}

///|
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_int64().to_string()
    _ => def
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, def : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_i64(m : Map[String, Json], key : String, def : Int64) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch {
        _ => def
      }
    _ => def
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      if low == "true" || low == "1" {
        true
      } else if low == "false" || low == "0" {
        false
      } else {
        def
      }
    }
    _ => def
  }
}

///|
/// Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`)
/// before CSV quoting.
pub fn csv_safe_cell(raw : String) -> String {
  let neutralized = if raw.length() > 0 {
    let c = raw[0]
    if c == '=' || c == '+' || c == '-' || c == '@' || c == '\t' || c == '\r' {
      "'\{raw}"
    } else {
      raw
    }
  } else {
    raw
  }
  @plugin_kit.csv_escape(neutralized)
}

///|
pub fn round_1dp(val : Double) -> Double {
  let scaled = (val * 10.0 + 0.5).to_int64()
  scaled.to_double() / 10.0
}

///|
pub fn round_2dp(val : Double) -> Double {
  let scaled = (val * 100.0 + 0.5).to_int64()
  scaled.to_double() / 100.0
}
