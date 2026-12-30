///|
/// Domain types, JSON serialization, waybill normalization, masking, and CSV utilities
/// for the Mailroom (收发室) MoonBit Native backend.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "收发室助手"

///|
pub(all) struct AppConfig {
  db_path : String
  upload_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  supervisor_user_ids : Array[Int32]
  default_timezone : String
  photo_retention_days : Int32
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
  roles : Array[String]
  depot_ids : Array[Int32]
  supervisor_depot_ids : Array[Int32]
  is_admin : Bool
  is_supervisor : Bool
  is_clerk : Bool
  is_finance : Bool
  token : String
}

///|
pub fn AuthUser::can_access_depot(self : AuthUser, depot_id : Int32) -> Bool {
  if self.is_admin {
    return true
  }
  if depot_id <= 0 {
    return false
  }
  self.depot_ids.contains(depot_id) || self.supervisor_depot_ids.contains(depot_id)
}

///|
pub fn AuthUser::can_supervise_depot(self : AuthUser, depot_id : Int32) -> Bool {
  if self.is_admin {
    return true
  }
  depot_id > 0 && self.supervisor_depot_ids.contains(depot_id)
}

///|
pub fn AuthUser::is_staff(self : AuthUser) -> Bool {
  self.is_admin || self.is_supervisor || self.is_clerk
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["roles"] = Json::array(self.roles.map(r => Json::string(r)))
  m["depot_ids"] = Json::array(self.depot_ids.map(id => Json::number(id.to_double())))
  m["supervisor_depot_ids"] = Json::array(
    self.supervisor_depot_ids.map(id => Json::number(id.to_double())),
  )
  m["is_admin"] = Json::boolean(self.is_admin)
  m["is_supervisor"] = Json::boolean(self.is_supervisor)
  m["is_clerk"] = Json::boolean(self.is_clerk)
  m["is_finance"] = Json::boolean(self.is_finance)
  m["is_staff"] = Json::boolean(self.is_staff())
  Json::object(m)
}

///|
pub struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  level : Int32
  member_count : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(self.id.to_double())
  m["name"] = Json::string(self.name)
  m["parent_id"] = Json::number(self.parent_id.to_double())
  m["level"] = Json::number(self.level.to_double())
  m["member_count"] = Json::number(self.member_count.to_double())
  Json::object(m)
}

///|
pub struct DirectoryUser {
  userid : Int32
  nickname : String
  avatar : String
  department_id : Int32
  department_name : String
  phone_tail : String
  status : String
  updated_at : String
}

///|
pub fn DirectoryUser::to_json(self : DirectoryUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["avatar"] = Json::string(self.avatar)
  m["department_id"] = Json::number(self.department_id.to_double())
  m["department_name"] = Json::string(self.department_name)
  m["phone_tail"] = Json::string(self.phone_tail)
  m["status"] = Json::string(self.status)
  m["updated_at"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct Depot {
  id : Int32
  code : String
  name : String
  campus : String
  timezone : String
  photo_retention_days : Int32
  remind_hours : String
  max_code_failures : Int32
  cooldown_seconds : Int32
  group_dialog_id : Int32
  status : String
  created_at : String
  updated_at : String
}

///|
pub fn Depot::to_json(self : Depot) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(self.id.to_double())
  m["code"] = Json::string(self.code)
  m["name"] = Json::string(self.name)
  m["campus"] = Json::string(self.campus)
  m["timezone"] = Json::string(self.timezone)
  m["photo_retention_days"] = Json::number(self.photo_retention_days.to_double())
  m["remind_hours"] = Json::string(self.remind_hours)
  m["max_code_failures"] = Json::number(self.max_code_failures.to_double())
  m["cooldown_seconds"] = Json::number(self.cooldown_seconds.to_double())
  m["group_dialog_id"] = Json::number(self.group_dialog_id.to_double())
  m["status"] = Json::string(self.status)
  m["created_at"] = Json::string(self.created_at)
  m["updated_at"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct Shelf {
  id : Int32
  depot_id : Int32
  depot_name : String
  code : String
  zone : String
  rack_type : String
  capacity : Int32
  occupied : Int32
  status : String
  created_at : String
  updated_at : String
}

///|
pub fn Shelf::to_json(self : Shelf) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(self.id.to_double())
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["depot_name"] = Json::string(self.depot_name)
  m["code"] = Json::string(self.code)
  m["zone"] = Json::string(self.zone)
  m["rack_type"] = Json::string(self.rack_type)
  m["capacity"] = Json::number(self.capacity.to_double())
  m["occupied"] = Json::number(self.occupied.to_double())
  m["status"] = Json::string(self.status)
  m["created_at"] = Json::string(self.created_at)
  m["updated_at"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct RoleBinding {
  id : Int32
  userid : Int32
  nickname : String
  role : String
  depot_id : Int32
  depot_name : String
  created_at : String
}

///|
pub fn RoleBinding::to_json(self : RoleBinding) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(self.id.to_double())
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["role"] = Json::string(self.role)
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["depot_name"] = Json::string(self.depot_name)
  m["created_at"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct PackageUnit {
  id : String
  parcel_id : String
  unit_index : Int32
  unit_code : String
  shelf_id : Int32
  shelf_code : String
  status : String
  picked_by : Int32
  picked_by_name : String
  picked_at : String
  signature_note : String
  created_at : String
  updated_at : String
}

///|
pub fn PackageUnit::to_json(self : PackageUnit) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["parcel_id"] = Json::string(self.parcel_id)
  m["unit_index"] = Json::number(self.unit_index.to_double())
  m["unit_code"] = Json::string(self.unit_code)
  m["shelf_id"] = Json::number(self.shelf_id.to_double())
  m["shelf_code"] = Json::string(self.shelf_code)
  m["status"] = Json::string(self.status)
  m["picked_by"] = Json::number(self.picked_by.to_double())
  m["picked_by_name"] = Json::string(self.picked_by_name)
  m["picked_at"] = Json::string(self.picked_at)
  m["signature_note"] = Json::string(self.signature_note)
  m["created_at"] = Json::string(self.created_at)
  m["updated_at"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct Parcel {
  id : String
  parcel_no : String
  depot_id : Int32
  depot_name : String
  carrier : String
  tracking_no : String
  tracking_no_norm : String
  unit_count : Int32
  picked_unit_count : Int32
  recipient_userid : Int32
  recipient_name : String
  recipient_dept : String
  recipient_tail : String
  shelf_id : Int32
  shelf_code : String
  status : String
  is_cold : Bool
  is_valuable : Bool
  is_damaged : Bool
  damage_confirmed : Bool
  dispute_frozen : Bool
  batch_no : String
  pickup_code_plain : String
  pickup_code_version : Int32
  code_expires_at : String
  notes : String
  arrived_at : String
  notified_at : String
  returned_receipt_no : String
  created_by : Int32
  version : Int32
  created_at : String
  updated_at : String
}

///|
pub fn Parcel::to_json(
  self : Parcel,
  include_pickup_code~ : Bool = false,
  mask_sensitive~ : Bool = false,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["parcel_no"] = Json::string(self.parcel_no)
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["depot_name"] = Json::string(self.depot_name)
  m["carrier"] = Json::string(self.carrier)
  m["tracking_no"] = Json::string(
    if mask_sensitive { mask_tracking_no(self.tracking_no) } else { self.tracking_no },
  )
  m["tracking_no_masked"] = Json::string(mask_tracking_no(self.tracking_no))
  m["unit_count"] = Json::number(self.unit_count.to_double())
  m["picked_unit_count"] = Json::number(self.picked_unit_count.to_double())
  m["remaining_unit_count"] = Json::number(
    (self.unit_count - self.picked_unit_count).to_double(),
  )
  m["recipient_userid"] = Json::number(self.recipient_userid.to_double())
  m["recipient_name"] = Json::string(
    if mask_sensitive { mask_name(self.recipient_name) } else { self.recipient_name },
  )
  m["recipient_dept"] = Json::string(self.recipient_dept)
  m["recipient_tail"] = Json::string(self.recipient_tail)
  m["shelf_id"] = Json::number(self.shelf_id.to_double())
  m["shelf_code"] = Json::string(self.shelf_code)
  m["status"] = Json::string(self.status)
  m["is_cold"] = Json::boolean(self.is_cold)
  m["is_valuable"] = Json::boolean(self.is_valuable)
  m["is_damaged"] = Json::boolean(self.is_damaged)
  m["damage_confirmed"] = Json::boolean(self.damage_confirmed)
  m["dispute_frozen"] = Json::boolean(self.dispute_frozen)
  m["batch_no"] = Json::string(self.batch_no)
  if include_pickup_code && self.pickup_code_plain != "" {
    m["pickup_code"] = Json::string(self.pickup_code_plain)
  } else {
    m["pickup_code"] = Json::null()
  }
  m["pickup_code_version"] = Json::number(self.pickup_code_version.to_double())
  m["code_expires_at"] = Json::string(self.code_expires_at)
  m["notes"] = Json::string(if mask_sensitive { "" } else { self.notes })
  m["arrived_at"] = Json::string(self.arrived_at)
  m["notified_at"] = Json::string(self.notified_at)
  m["returned_receipt_no"] = Json::string(self.returned_receipt_no)
  m["created_by"] = Json::number(self.created_by.to_double())
  m["version"] = Json::number(self.version.to_double())
  m["created_at"] = Json::string(self.created_at)
  m["updated_at"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct CustodyEvent {
  id : String
  parcel_id : String
  unit_id : String
  depot_id : Int32
  event_type : String
  actor_userid : Int32
  actor_name : String
  from_status : String
  to_status : String
  detail : String
  created_at : String
}

///|
pub fn CustodyEvent::to_json(self : CustodyEvent) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["parcel_id"] = Json::string(self.parcel_id)
  m["unit_id"] = Json::string(self.unit_id)
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["event_type"] = Json::string(self.event_type)
  m["actor_userid"] = Json::number(self.actor_userid.to_double())
  m["actor_name"] = Json::string(self.actor_name)
  m["from_status"] = Json::string(self.from_status)
  m["to_status"] = Json::string(self.to_status)
  m["detail"] = Json::string(self.detail)
  m["created_at"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct PickupGrant {
  id : String
  parcel_id : String
  parcel_no : String
  depot_id : Int32
  depot_name : String
  grantor_userid : Int32
  grantor_name : String
  delegate_userid : Int32
  delegate_name : String
  share_token : String
  short_code : String
  status : String
  expires_at : String
  used_at : String
  revoked_at : String
  revoke_reason : String
  created_at : String
}

///|
pub fn PickupGrant::to_json(self : PickupGrant) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["parcel_id"] = Json::string(self.parcel_id)
  m["parcel_no"] = Json::string(self.parcel_no)
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["depot_name"] = Json::string(self.depot_name)
  m["grantor_userid"] = Json::number(self.grantor_userid.to_double())
  m["grantor_name"] = Json::string(self.grantor_name)
  m["delegate_userid"] = Json::number(self.delegate_userid.to_double())
  m["delegate_name"] = Json::string(self.delegate_name)
  m["share_token"] = Json::string(self.share_token)
  m["short_code"] = Json::string(self.short_code)
  m["status"] = Json::string(self.status)
  m["expires_at"] = Json::string(self.expires_at)
  m["used_at"] = Json::string(self.used_at)
  m["revoked_at"] = Json::string(self.revoked_at)
  m["revoke_reason"] = Json::string(self.revoke_reason)
  m["created_at"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct ParcelPhoto {
  id : String
  parcel_id : String
  depot_id : Int32
  kind : String
  file_key : String
  filename : String
  mime : String
  size_bytes : Int32
  sha256 : String
  retain_until : String
  deleted_at : String
  uploaded_by : Int32
  created_at : String
}

///|
pub fn ParcelPhoto::to_json(self : ParcelPhoto) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["parcel_id"] = Json::string(self.parcel_id)
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["kind"] = Json::string(self.kind)
  m["filename"] = Json::string(self.filename)
  m["mime"] = Json::string(self.mime)
  m["size_bytes"] = Json::number(self.size_bytes.to_double())
  m["retain_until"] = Json::string(self.retain_until)
  m["deleted_at"] = Json::string(self.deleted_at)
  m["uploaded_by"] = Json::number(self.uploaded_by.to_double())
  m["created_at"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct Dispute {
  id : String
  parcel_id : String
  parcel_no : String
  depot_id : Int32
  depot_name : String
  opened_by : Int32
  opened_by_name : String
  reason : String
  status : String
  witness_userid : Int32
  witness_name : String
  resolution_note : String
  reissued_code : String
  task_id : Int32
  created_at : String
  resolved_at : String
}

///|
pub fn Dispute::to_json(self : Dispute) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["parcel_id"] = Json::string(self.parcel_id)
  m["parcel_no"] = Json::string(self.parcel_no)
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["depot_name"] = Json::string(self.depot_name)
  m["opened_by"] = Json::number(self.opened_by.to_double())
  m["opened_by_name"] = Json::string(self.opened_by_name)
  m["reason"] = Json::string(self.reason)
  m["status"] = Json::string(self.status)
  m["witness_userid"] = Json::number(self.witness_userid.to_double())
  m["witness_name"] = Json::string(self.witness_name)
  m["resolution_note"] = Json::string(self.resolution_note)
  m["reissued_code"] = Json::string(self.reissued_code)
  m["task_id"] = Json::number(self.task_id.to_double())
  m["created_at"] = Json::string(self.created_at)
  m["resolved_at"] = Json::string(self.resolved_at)
  Json::object(m)
}

///|
pub struct OutboundShipment {
  id : String
  shipment_no : String
  depot_id : Int32
  depot_name : String
  sender_userid : Int32
  sender_name : String
  department_id : Int32
  department_name : String
  recipient_name : String
  recipient_phone_tail : String
  destination : String
  carrier : String
  tracking_no : String
  weight_kg : Double
  fee_cents : Int32
  currency : String
  cost_center : String
  status : String
  notes : String
  handed_at : String
  created_at : String
  updated_at : String
}

///|
pub fn OutboundShipment::to_json(self : OutboundShipment) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["shipment_no"] = Json::string(self.shipment_no)
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["depot_name"] = Json::string(self.depot_name)
  m["sender_userid"] = Json::number(self.sender_userid.to_double())
  m["sender_name"] = Json::string(self.sender_name)
  m["department_id"] = Json::number(self.department_id.to_double())
  m["department_name"] = Json::string(self.department_name)
  m["recipient_name"] = Json::string(self.recipient_name)
  m["recipient_phone_tail"] = Json::string(self.recipient_phone_tail)
  m["destination"] = Json::string(self.destination)
  m["carrier"] = Json::string(self.carrier)
  m["tracking_no"] = Json::string(self.tracking_no)
  m["weight_kg"] = Json::number(self.weight_kg)
  m["fee_cents"] = Json::number(self.fee_cents.to_double())
  m["currency"] = Json::string(self.currency)
  m["cost_center"] = Json::string(self.cost_center)
  m["status"] = Json::string(self.status)
  m["notes"] = Json::string(self.notes)
  m["handed_at"] = Json::string(self.handed_at)
  m["created_at"] = Json::string(self.created_at)
  m["updated_at"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct InventoryCount {
  id : String
  count_no : String
  depot_id : Int32
  depot_name : String
  shift_name : String
  shelf_id : Int32
  shelf_code : String
  status : String
  started_by : Int32
  started_by_name : String
  handover_to : Int32
  handover_to_name : String
  handover_note : String
  expected_total : Int32
  scanned_total : Int32
  auto_reconciled_total : Int32
  missing_total : Int32
  extra_total : Int32
  started_at : String
  completed_at : String
}

///|
pub fn InventoryCount::to_json(self : InventoryCount) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["count_no"] = Json::string(self.count_no)
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["depot_name"] = Json::string(self.depot_name)
  m["shift_name"] = Json::string(self.shift_name)
  m["shelf_id"] = Json::number(self.shelf_id.to_double())
  m["shelf_code"] = Json::string(self.shelf_code)
  m["status"] = Json::string(self.status)
  m["started_by"] = Json::number(self.started_by.to_double())
  m["started_by_name"] = Json::string(self.started_by_name)
  m["handover_to"] = Json::number(self.handover_to.to_double())
  m["handover_to_name"] = Json::string(self.handover_to_name)
  m["handover_note"] = Json::string(self.handover_note)
  m["expected_total"] = Json::number(self.expected_total.to_double())
  m["scanned_total"] = Json::number(self.scanned_total.to_double())
  m["auto_reconciled_total"] = Json::number(
    self.auto_reconciled_total.to_double(),
  )
  m["missing_total"] = Json::number(self.missing_total.to_double())
  m["extra_total"] = Json::number(self.extra_total.to_double())
  m["started_at"] = Json::string(self.started_at)
  m["completed_at"] = Json::string(self.completed_at)
  Json::object(m)
}

///|
pub struct InventoryCountItem {
  id : String
  count_id : String
  parcel_id : String
  parcel_no : String
  tracking_no : String
  unit_id : String
  unit_code : String
  expected_shelf_code : String
  scanned_shelf_code : String
  result : String
  note : String
  scanned_at : String
}

///|
pub fn InventoryCountItem::to_json(self : InventoryCountItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["count_id"] = Json::string(self.count_id)
  m["parcel_id"] = Json::string(self.parcel_id)
  m["parcel_no"] = Json::string(self.parcel_no)
  m["tracking_no"] = Json::string(self.tracking_no)
  m["unit_id"] = Json::string(self.unit_id)
  m["unit_code"] = Json::string(self.unit_code)
  m["expected_shelf_code"] = Json::string(self.expected_shelf_code)
  m["scanned_shelf_code"] = Json::string(self.scanned_shelf_code)
  m["result"] = Json::string(self.result)
  m["note"] = Json::string(self.note)
  m["scanned_at"] = Json::string(self.scanned_at)
  Json::object(m)
}

///|
pub struct AuditLog {
  id : String
  depot_id : Int32
  actor_userid : Int32
  actor_name : String
  action : String
  target_type : String
  target_id : String
  before_state : String
  after_state : String
  reason : String
  created_at : String
}

///|
pub fn AuditLog::to_json(self : AuditLog) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["depot_id"] = Json::number(self.depot_id.to_double())
  m["actor_userid"] = Json::number(self.actor_userid.to_double())
  m["actor_name"] = Json::string(self.actor_name)
  m["action"] = Json::string(self.action)
  m["target_type"] = Json::string(self.target_type)
  m["target_id"] = Json::string(self.target_id)
  m["before_state"] = Json::string(self.before_state)
  m["after_state"] = Json::string(self.after_state)
  m["reason"] = Json::string(self.reason)
  m["created_at"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct MaintenanceSweepResult {
  reminders_sent : Int32
  photos_cleaned : Int32
}

///|
pub struct OrgSyncResult {
  departments : Int32
  fetched_users : Int32
  created : Int32
  updated : Int32
}

///|
/// Normalize tracking number: trim, uppercase, strip spaces/dashes/underscores.
pub fn normalize_tracking_no(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw.trim().to_owned().to_upper() {
    if ch != ' ' && ch != '-' && ch != '_' && ch != '\t' && ch != '\r' && ch != '\n' {
      buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
/// Mask a tracking number for privacy-preserving display (keeps prefix 2 and suffix 4).
pub fn mask_tracking_no(raw : String) -> String {
  let s = raw.trim().to_owned()
  let n = s.length()
  if n <= 4 {
    return "****"
  }
  if n <= 8 {
    return s[:2].to_owned() + "****" + s[n - 2:].to_owned()
  }
  s[:2].to_owned() + "****" + s[n - 4:].to_owned()
}

///|
/// Mask a recipient name for public/kiosk displays (first char + **).
pub fn mask_name(raw : String) -> String {
  let chars = raw.trim().to_owned().to_array()
  if chars.is_empty() {
    return "***"
  }
  let buf = StringBuilder()
  buf.write_char(chars[0])
  buf.write_string("**")
  buf.to_string()
}

///|
/// Generate an unambiguous 6-char uppercase alphanumeric short pickup code.
pub async fn generate_short_code() -> String noraise {
  let alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
  let bytes = @plugin_kit.random_bytes(6)
  let buf = StringBuilder()
  let alen = alphabet.length()
  for i in 0..<6 {
    let b = bytes[i].to_int()
    let idx = b % alen
    buf.write_char(alphabet[idx].to_int().unsafe_to_char())
  }
  buf.to_string()
}

///|
pub fn hash_secret_code(code : String) -> String {
  let norm = code.trim().to_owned().to_upper()
  @plugin_kit.sha256_hex(@utf8.encode(norm))
}

///|
/// Safe CSV cell builder with spreadsheet formula injection neutralization.
pub fn safe_csv_cell(raw : String) -> String {
  let s = raw.trim().to_owned()
  let guarded = if s != "" {
    let first = s[0]
    if first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' || first == '\r' {
      "'" + s
    } else {
      s
    }
  } else {
    s
  }
  @plugin_kit.csv_escape(guarded)
}

///|
/// Parse simple RFC-4180 CSV text into rows of columns (handles UTF-8 BOM and quoted commas).
pub fn parse_csv_rows(text : String) -> Array[Array[String]] {
  let cleaned = if text.has_prefix("\u{FEFF}") {
    text[1:].to_owned()
  } else {
    text
  }
  let rows : Array[Array[String]] = []
  let mut cur_row : Array[String] = []
  let mut cur_field = StringBuilder()
  let mut in_quotes = false
  let chars = cleaned.to_array()
  let n = chars.length()
  let mut i = 0
  while i < n {
    let c = chars[i]
    if in_quotes {
      if c == '"' {
        if i + 1 < n && chars[i + 1] == '"' {
          cur_field.write_char('"')
          i += 2
          continue
        } else {
          in_quotes = false
        }
      } else {
        cur_field.write_char(c)
      }
    } else if c == '"' {
      in_quotes = true
    } else if c == ',' {
      cur_row.push(cur_field.to_string().trim().to_owned())
      cur_field = StringBuilder()
    } else if c == '\n' {
      cur_row.push(cur_field.to_string().trim().to_owned())
      cur_field = StringBuilder()
      if cur_row.iter().any(cell => cell != "") {
        rows.push(cur_row)
      }
      cur_row = []
    } else if c != '\r' {
      cur_field.write_char(c)
    }
    i += 1
  }
  cur_row.push(cur_field.to_string().trim().to_owned())
  if cur_row.iter().any(cell => cell != "") {
    rows.push(cur_row)
  }
  rows
}

///|
/// JSON object field extraction helpers.
pub fn json_str(m : Map[String, Json], key : String, default_val : String) -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_int().to_string()
    _ => default_val
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, default_val : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_double(m : Map[String, Json], key : String, default_val : Double) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) => @string.parse_double(s.trim().to_owned()) catch { _ => default_val }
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
      let low = s.trim().to_owned().to_lower()
      if low == "true" || low == "1" || low == "yes" {
        true
      } else if low == "false" || low == "0" || low == "no" {
        false
      } else {
        default_val
      }
    }
    _ => default_val
  }
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  match m.get(key) {
    Some(Array(arr)) => {
      let out : Array[String] = []
      for item in arr {
        match item {
          String(s) => {
            let trimmed = s.trim().to_owned()
            if trimmed != "" {
              out.push(trimmed)
            }
          }
          _ => ()
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  match m.get(key) {
    Some(Array(arr)) => {
      let out : Array[Int32] = []
      for item in arr {
        match item {
          Number(n, ..) => out.push(n.to_int())
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
            if v > 0 {
              out.push(v)
            }
          }
          _ => ()
        }
      }
      out
    }
    _ => []
  }
}
