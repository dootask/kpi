///|
/// Domain types, JSON codecs, and role helpers for Proof of Delivery (delivery).
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "配送签收助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  dispatcher_user_ids : Array[Int32]
  driver_user_ids : Array[Int32]
  clerk_user_ids : Array[Int32]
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
pub fn UserLite::to_json(self : UserLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  Json::object(obj)
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  is_dispatcher : Bool
  is_driver : Bool
  is_clerk : Bool
  token : String
}

///|
pub fn AuthUser::can_dispatch(self : AuthUser) -> Bool {
  self.is_admin || self.is_dispatcher
}

///|
pub fn AuthUser::can_review(self : AuthUser) -> Bool {
  self.is_admin || self.is_dispatcher || self.is_clerk
}

///|
pub fn AuthUser::can_view_all(self : AuthUser) -> Bool {
  self.is_admin || self.is_dispatcher || self.is_clerk
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  obj["isDispatcher"] = Json::boolean(self.is_dispatcher)
  obj["isDriver"] = Json::boolean(self.is_driver)
  obj["isClerk"] = Json::boolean(self.is_clerk)
  obj["canDispatch"] = Json::boolean(self.can_dispatch())
  obj["canReview"] = Json::boolean(self.can_review())
  obj["canViewAll"] = Json::boolean(self.can_view_all())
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
pub(all) struct ConservationSummary {
  dispatched_qty : Int32
  signed_qty : Int32
  returned_qty : Int32
  pending_return_qty : Int32
  redelivery_qty : Int32
  in_transit_qty : Int32
  pending_loss_qty : Int32
  settled_loss_qty : Int32
  balanced : Bool
  can_close : Bool
  blockers : Array[String]
}

///|
pub fn ConservationSummary::to_json(self : ConservationSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["dispatchedQty"] = Json::number(self.dispatched_qty.to_double())
  obj["signedQty"] = Json::number(self.signed_qty.to_double())
  obj["returnedQty"] = Json::number(self.returned_qty.to_double())
  obj["pendingReturnQty"] = Json::number(self.pending_return_qty.to_double())
  obj["redeliveryQty"] = Json::number(self.redelivery_qty.to_double())
  obj["inTransitQty"] = Json::number(self.in_transit_qty.to_double())
  obj["pendingLossQty"] = Json::number(self.pending_loss_qty.to_double())
  obj["settledLossQty"] = Json::number(self.settled_loss_qty.to_double())
  obj["balanced"] = Json::boolean(self.balanced)
  obj["canClose"] = Json::boolean(self.can_close)
  obj["blockers"] = Json::array(self.blockers.map(fn(s) { Json::string(s) }))
  Json::object(obj)
}

///|
pub(all) struct DeliveryLine {
  id : String
  consignment_id : String
  stop_id : String
  route_id : String
  order_no : String
  sku : String
  item_name : String
  unit : String
  unit_price_cents : Int64
  dispatched_qty : Int32
  loaded_qty : Int32
  signed_qty : Int32
  rejected_qty : Int32
  returned_qty : Int32
  shortage_qty : Int32
  damaged_qty : Int32
  redelivery_qty : Int32
  redelivery_dispatched : Bool
  settled_loss_qty : Int32
  loss_resolution : String
  loss_resolution_note : String
  exception_reason : String
  parent_line_id : String
  created_at : String
  updated_at : String
}

///|
pub fn DeliveryLine::pending_return_qty(self : DeliveryLine) -> Int32 {
  let diff = self.rejected_qty - self.returned_qty
  if diff > 0 { diff } else { 0 }
}

///|
pub fn DeliveryLine::pending_loss_qty(self : DeliveryLine) -> Int32 {
  let total_loss = self.shortage_qty + self.damaged_qty
  let diff = total_loss - self.settled_loss_qty
  if diff > 0 { diff } else { 0 }
}

///|
pub fn DeliveryLine::unaccounted_in_transit(self : DeliveryLine) -> Int32 {
  let accounted = self.signed_qty +
    self.rejected_qty +
    self.shortage_qty +
    self.damaged_qty +
    self.redelivery_qty
  let rem = self.dispatched_qty - accounted
  if rem > 0 { rem } else { 0 }
}

///|
pub fn DeliveryLine::to_json(self : DeliveryLine) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["consignmentId"] = Json::string(self.consignment_id)
  obj["stopId"] = Json::string(self.stop_id)
  obj["routeId"] = Json::string(self.route_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["sku"] = Json::string(self.sku)
  obj["itemName"] = Json::string(self.item_name)
  obj["unit"] = Json::string(self.unit)
  obj["unitPriceCents"] = Json::number(self.unit_price_cents.to_double())
  obj["dispatchedQty"] = Json::number(self.dispatched_qty.to_double())
  obj["loadedQty"] = Json::number(self.loaded_qty.to_double())
  obj["signedQty"] = Json::number(self.signed_qty.to_double())
  obj["rejectedQty"] = Json::number(self.rejected_qty.to_double())
  obj["returnedQty"] = Json::number(self.returned_qty.to_double())
  obj["pendingReturnQty"] = Json::number(
    self.pending_return_qty().to_double(),
  )
  obj["shortageQty"] = Json::number(self.shortage_qty.to_double())
  obj["damagedQty"] = Json::number(self.damaged_qty.to_double())
  obj["redeliveryQty"] = Json::number(self.redelivery_qty.to_double())
  obj["redeliveryDispatched"] = Json::boolean(self.redelivery_dispatched)
  obj["settledLossQty"] = Json::number(self.settled_loss_qty.to_double())
  obj["pendingLossQty"] = Json::number(self.pending_loss_qty().to_double())
  obj["lossResolution"] = Json::string(self.loss_resolution)
  obj["lossResolutionNote"] = Json::string(self.loss_resolution_note)
  obj["exceptionReason"] = Json::string(self.exception_reason)
  obj["parentLineId"] = Json::string(self.parent_line_id)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct Consignment {
  id : String
  stop_id : String
  route_id : String
  consignment_no : String
  order_no : String
  source_system : String
  split_seq : Int32
  parent_consignment_id : String
  amount_cents : Int64
  currency : String
  status : String
  notes : String
  created_at : String
  lines : Array[DeliveryLine]
}

///|
pub fn Consignment::to_json(self : Consignment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["stopId"] = Json::string(self.stop_id)
  obj["routeId"] = Json::string(self.route_id)
  obj["consignmentNo"] = Json::string(self.consignment_no)
  obj["orderNo"] = Json::string(self.order_no)
  obj["sourceSystem"] = Json::string(self.source_system)
  obj["splitSeq"] = Json::number(self.split_seq.to_double())
  obj["parentConsignmentId"] = Json::string(self.parent_consignment_id)
  obj["amountCents"] = Json::number(self.amount_cents.to_double())
  obj["currency"] = Json::string(self.currency)
  obj["status"] = Json::string(self.status)
  obj["notes"] = Json::string(self.notes)
  obj["createdAt"] = Json::string(self.created_at)
  obj["lines"] = Json::array(self.lines.map(fn(l) { l.to_json() }))
  Json::object(obj)
}

///|
pub(all) struct DeliveryAttempt {
  id : String
  stop_id : String
  route_id : String
  attempt_no : Int32
  attempt_type : String
  actor_user_id : Int32
  actor_name : String
  signer_name : String
  signer_relation : String
  is_proxy_sign : Bool
  proxy_reason : String
  dispatch_version : Int32
  device_event_id : String
  pod_hash : String
  reason : String
  payload_json : String
  created_at : String
}

///|
pub fn DeliveryAttempt::to_json(self : DeliveryAttempt) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["stopId"] = Json::string(self.stop_id)
  obj["routeId"] = Json::string(self.route_id)
  obj["attemptNo"] = Json::number(self.attempt_no.to_double())
  obj["attemptType"] = Json::string(self.attempt_type)
  obj["actorUserId"] = Json::number(self.actor_user_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["signerName"] = Json::string(self.signer_name)
  obj["signerRelation"] = Json::string(self.signer_relation)
  obj["isProxySign"] = Json::boolean(self.is_proxy_sign)
  obj["proxyReason"] = Json::string(self.proxy_reason)
  obj["dispatchVersion"] = Json::number(self.dispatch_version.to_double())
  obj["deviceEventId"] = Json::string(self.device_event_id)
  obj["podHash"] = Json::string(self.pod_hash)
  obj["reason"] = Json::string(self.reason)
  obj["payloadJson"] = Json::string(self.payload_json)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PodFile {
  id : String
  stop_id : String
  route_id : String
  file_kind : String
  filename : String
  ext : String
  mime : String
  size : Int32
  sha256 : String
  storage_name : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn PodFile::to_json(self : PodFile) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["stopId"] = Json::string(self.stop_id)
  obj["routeId"] = Json::string(self.route_id)
  obj["fileKind"] = Json::string(self.file_kind)
  obj["filename"] = Json::string(self.filename)
  obj["ext"] = Json::string(self.ext)
  obj["mime"] = Json::string(self.mime)
  obj["size"] = Json::number(self.size.to_double())
  obj["sha256"] = Json::string(self.sha256)
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct DeliveryStop {
  id : String
  route_id : String
  route_no : String
  route_date : String
  stop_no : String
  seq_no : Int32
  customer_name : String
  contact_name : String
  contact_phone : String
  address : String
  zone : String
  time_window_start : String
  time_window_end : String
  driver_user_id : Int32
  driver_name : String
  dispatch_version : Int32
  status : String
  loaded_at : String
  arrived_at : String
  completed_at : String
  pod_no : String
  pod_hash : String
  signer_name : String
  signer_relation : String
  is_proxy_sign : Bool
  proxy_reason : String
  signature_data : String
  photo_ids : Array[String]
  notes : String
  created_at : String
  updated_at : String
  consignments : Array[Consignment]
  attempts : Array[DeliveryAttempt]
  conservation : ConservationSummary
}

///|
pub fn DeliveryStop::to_json(self : DeliveryStop) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["routeId"] = Json::string(self.route_id)
  obj["routeNo"] = Json::string(self.route_no)
  obj["routeDate"] = Json::string(self.route_date)
  obj["stopNo"] = Json::string(self.stop_no)
  obj["seqNo"] = Json::number(self.seq_no.to_double())
  obj["customerName"] = Json::string(self.customer_name)
  obj["contactName"] = Json::string(self.contact_name)
  obj["contactPhone"] = Json::string(self.contact_phone)
  obj["address"] = Json::string(self.address)
  obj["zone"] = Json::string(self.zone)
  obj["timeWindowStart"] = Json::string(self.time_window_start)
  obj["timeWindowEnd"] = Json::string(self.time_window_end)
  obj["driverUserId"] = Json::number(self.driver_user_id.to_double())
  obj["driverName"] = Json::string(self.driver_name)
  obj["dispatchVersion"] = Json::number(self.dispatch_version.to_double())
  obj["status"] = Json::string(self.status)
  obj["loadedAt"] = Json::string(self.loaded_at)
  obj["arrivedAt"] = Json::string(self.arrived_at)
  obj["completedAt"] = Json::string(self.completed_at)
  obj["podNo"] = Json::string(self.pod_no)
  obj["podHash"] = Json::string(self.pod_hash)
  obj["signerName"] = Json::string(self.signer_name)
  obj["signerRelation"] = Json::string(self.signer_relation)
  obj["isProxySign"] = Json::boolean(self.is_proxy_sign)
  obj["proxyReason"] = Json::string(self.proxy_reason)
  obj["signatureData"] = Json::string(self.signature_data)
  obj["photoIds"] = Json::array(self.photo_ids.map(fn(s) { Json::string(s) }))
  obj["notes"] = Json::string(self.notes)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["consignments"] = Json::array(
    self.consignments.map(fn(c) { c.to_json() }),
  )
  obj["attempts"] = Json::array(self.attempts.map(fn(a) { a.to_json() }))
  obj["conservation"] = self.conservation.to_json()
  Json::object(obj)
}

///|
pub(all) struct DeliveryRoute {
  id : String
  route_no : String
  route_date : String
  title : String
  depot_department_id : Int32
  depot_name : String
  zone : String
  driver_user_id : Int32
  driver_name : String
  vehicle_no : String
  dispatch_version : Int32
  status : String
  template_name : String
  is_template : Bool
  notes : String
  closed_at : String
  closed_by : Int32
  created_by : Int32
  created_at : String
  updated_at : String
  stops : Array[DeliveryStop]
  conservation : ConservationSummary
}

///|
pub fn DeliveryRoute::to_json(self : DeliveryRoute) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["routeNo"] = Json::string(self.route_no)
  obj["routeDate"] = Json::string(self.route_date)
  obj["title"] = Json::string(self.title)
  obj["depotDepartmentId"] = Json::number(self.depot_department_id.to_double())
  obj["depotName"] = Json::string(self.depot_name)
  obj["zone"] = Json::string(self.zone)
  obj["driverUserId"] = Json::number(self.driver_user_id.to_double())
  obj["driverName"] = Json::string(self.driver_name)
  obj["vehicleNo"] = Json::string(self.vehicle_no)
  obj["dispatchVersion"] = Json::number(self.dispatch_version.to_double())
  obj["status"] = Json::string(self.status)
  obj["templateName"] = Json::string(self.template_name)
  obj["isTemplate"] = Json::boolean(self.is_template)
  obj["notes"] = Json::string(self.notes)
  obj["closedAt"] = Json::string(self.closed_at)
  obj["closedBy"] = Json::number(self.closed_by.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["stops"] = Json::array(self.stops.map(fn(s) { s.to_json() }))
  obj["conservation"] = self.conservation.to_json()
  Json::object(obj)
}

///|
pub(all) struct ReturnHandoff {
  id : String
  handoff_no : String
  route_id : String
  route_no : String
  stop_id : String
  stop_no : String
  customer_name : String
  line_id : String
  order_no : String
  sku : String
  item_name : String
  qty : Int32
  condition : String
  reason : String
  scan_code : String
  received_by : Int32
  received_by_name : String
  exported_to_returns : Bool
  created_at : String
}

///|
pub fn ReturnHandoff::to_json(self : ReturnHandoff) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["handoffNo"] = Json::string(self.handoff_no)
  obj["routeId"] = Json::string(self.route_id)
  obj["routeNo"] = Json::string(self.route_no)
  obj["stopId"] = Json::string(self.stop_id)
  obj["stopNo"] = Json::string(self.stop_no)
  obj["customerName"] = Json::string(self.customer_name)
  obj["lineId"] = Json::string(self.line_id)
  obj["orderNo"] = Json::string(self.order_no)
  obj["sku"] = Json::string(self.sku)
  obj["itemName"] = Json::string(self.item_name)
  obj["qty"] = Json::number(self.qty.to_double())
  obj["condition"] = Json::string(self.condition)
  obj["reason"] = Json::string(self.reason)
  obj["scanCode"] = Json::string(self.scan_code)
  obj["receivedBy"] = Json::number(self.received_by.to_double())
  obj["receivedByName"] = Json::string(self.received_by_name)
  obj["exportedToReturns"] = Json::boolean(self.exported_to_returns)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct ShareGrant {
  id : String
  stop_id : String
  route_id : String
  token_hash : String
  token_preview : String
  verify_code : String
  expires_at : String
  max_uses : Int32
  used_count : Int32
  revoked_at : String
  revoked_by : Int32
  created_by : Int32
  created_at : String
}

///|
pub fn ShareGrant::to_json(self : ShareGrant) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["stopId"] = Json::string(self.stop_id)
  obj["routeId"] = Json::string(self.route_id)
  obj["tokenPreview"] = Json::string(self.token_preview)
  obj["verifyCode"] = Json::string(self.verify_code)
  obj["expiresAt"] = Json::string(self.expires_at)
  obj["maxUses"] = Json::number(self.max_uses.to_double())
  obj["usedCount"] = Json::number(self.used_count.to_double())
  obj["revokedAt"] = Json::string(self.revoked_at)
  obj["isRevoked"] = Json::boolean(self.revoked_at != "")
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct DispatchReassignment {
  id : String
  route_id : String
  stop_id : String
  old_driver_id : Int32
  old_driver_name : String
  new_driver_id : Int32
  new_driver_name : String
  old_dispatch_version : Int32
  new_dispatch_version : Int32
  reason : String
  task_id : Int32
  task_title : String
  operator_id : Int32
  operator_name : String
  created_at : String
}

///|
pub fn DispatchReassignment::to_json(self : DispatchReassignment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["routeId"] = Json::string(self.route_id)
  obj["stopId"] = Json::string(self.stop_id)
  obj["oldDriverId"] = Json::number(self.old_driver_id.to_double())
  obj["oldDriverName"] = Json::string(self.old_driver_name)
  obj["newDriverId"] = Json::number(self.new_driver_id.to_double())
  obj["newDriverName"] = Json::string(self.new_driver_name)
  obj["oldDispatchVersion"] = Json::number(
    self.old_dispatch_version.to_double(),
  )
  obj["newDispatchVersion"] = Json::number(
    self.new_dispatch_version.to_double(),
  )
  obj["reason"] = Json::string(self.reason)
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["taskTitle"] = Json::string(self.task_title)
  obj["operatorId"] = Json::number(self.operator_id.to_double())
  obj["operatorName"] = Json::string(self.operator_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct AddressTemplate {
  id : String
  name : String
  customer_name : String
  contact_name : String
  contact_phone : String
  address : String
  zone : String
  default_window_start : String
  default_window_end : String
  created_at : String
}

///|
pub fn AddressTemplate::to_json(self : AddressTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["customerName"] = Json::string(self.customer_name)
  obj["contactName"] = Json::string(self.contact_name)
  obj["contactPhone"] = Json::string(self.contact_phone)
  obj["address"] = Json::string(self.address)
  obj["zone"] = Json::string(self.zone)
  obj["defaultWindowStart"] = Json::string(self.default_window_start)
  obj["defaultWindowEnd"] = Json::string(self.default_window_end)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct AuditLog {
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
pub fn AuditLog::to_json(self : AuditLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["entityType"] = Json::string(self.entity_type)
  obj["entityId"] = Json::string(self.entity_id)
  obj["action"] = Json::string(self.action)
  obj["actorId"] = Json::number(self.actor_id.to_double())
  obj["actorName"] = Json::string(self.actor_name)
  obj["beforeState"] = Json::string(self.before_state)
  obj["afterState"] = Json::string(self.after_state)
  obj["reason"] = Json::string(self.reason)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct PodLineInput {
  line_id : String
  signed_qty : Int32
  rejected_qty : Int32
  shortage_qty : Int32
  damaged_qty : Int32
  redelivery_qty : Int32
  exception_reason : String
}

///|
pub(all) struct PodSubmitInput {
  dispatch_version : Int32
  device_event_id : String
  signer_name : String
  signer_relation : String
  is_proxy_sign : Bool
  proxy_reason : String
  signature_data : String
  photo_ids : Array[String]
  notes : String
  lines : Array[PodLineInput]
}

///|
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
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  if m.get(key) is Some(Array(arr)) {
    for item in arr {
      if item is String(s) && s.trim().to_owned() != "" {
        out.push(s.trim().to_owned())
      }
    }
  }
  out
}
