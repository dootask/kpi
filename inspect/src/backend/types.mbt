///|
/// Core types, configuration, and JSON serialization helpers for DooTask Inspect.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "巡检维保助手"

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
  dev_bypass_auth : Bool
  version : String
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
pub(all) struct AlertSettings {
  default_alert_dialog_id : Int32
  default_alert_dialog_name : String
  missed_alert_enabled : Bool
  abnormal_alert_enabled : Bool
  notify_owner_on_abnormal : Bool
  notify_group_on_abnormal : Bool
  notify_group_on_missed : Bool
}

///|
pub fn AlertSettings::default_with_dialog(dialog_id : Int32) -> AlertSettings {
  {
    default_alert_dialog_id: dialog_id,
    default_alert_dialog_name: if dialog_id > 0 {
      "告警群 #\{dialog_id}"
    } else {
      ""
    },
    missed_alert_enabled: true,
    abnormal_alert_enabled: true,
    notify_owner_on_abnormal: true,
    notify_group_on_abnormal: true,
    notify_group_on_missed: true,
  }
}

///|
pub fn AlertSettings::to_json(self : AlertSettings) -> Json {
  let m : Map[String, Json] = Map([])
  m["defaultAlertDialogId"] = Json::number(
    self.default_alert_dialog_id.to_double(),
  )
  m["defaultAlertDialogName"] = Json::string(self.default_alert_dialog_name)
  m["missedAlertEnabled"] = Json::boolean(self.missed_alert_enabled)
  m["abnormalAlertEnabled"] = Json::boolean(self.abnormal_alert_enabled)
  m["notifyOwnerOnAbnormal"] = Json::boolean(self.notify_owner_on_abnormal)
  m["notifyGroupOnAbnormal"] = Json::boolean(self.notify_group_on_abnormal)
  m["notifyGroupOnMissed"] = Json::boolean(self.notify_group_on_missed)
  Json::object(m)
}

///|
pub(all) struct TemplateItem {
  id : String
  label : String
  item_type : String // "status" | "number" | "checkbox" | "text"
  required : Bool
  min_value : Double?
  max_value : Double?
  unit : String
  hint : String
}

///|
pub fn TemplateItem::to_json(self : TemplateItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["label"] = Json::string(self.label)
  m["itemType"] = Json::string(self.item_type)
  m["required"] = Json::boolean(self.required)
  match self.min_value {
    Some(v) => m["minValue"] = Json::number(v)
    None => m["minValue"] = Json::null()
  }
  match self.max_value {
    Some(v) => m["maxValue"] = Json::number(v)
    None => m["maxValue"] = Json::null()
  }
  m["unit"] = Json::string(self.unit)
  m["hint"] = Json::string(self.hint)
  Json::object(m)
}

///|
pub(all) struct ChecklistTemplate {
  id : String
  name : String
  category : String
  description : String
  items : Array[TemplateItem]
  require_photo_on_abnormal : Bool
  force_camera : Bool
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ChecklistTemplate::to_json(self : ChecklistTemplate) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["category"] = Json::string(self.category)
  m["description"] = Json::string(self.description)
  m["items"] = Json::array(self.items.map(item => item.to_json()))
  m["requirePhotoOnAbnormal"] = Json::boolean(self.require_photo_on_abnormal)
  m["forceCamera"] = Json::boolean(self.force_camera)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct InspectionPoint {
  id : String
  code : String
  scan_token : String
  name : String
  area : String
  category : String
  location : String
  owner_id : Int32
  owner_name : String
  owner_avatar : String
  template_id : String
  template_name : String
  frequency : String // "daily" | "weekly" | "monthly"
  public_scan_enabled : Bool
  verify_code : String
  cooldown_minutes : Int32
  alert_dialog_id : Int32
  active : Bool
  last_checked_at : String?
  last_checked_at_ms : Int64
  last_status : String // "normal" | "abnormal" | "never"
  last_inspector_name : String
  is_overdue : Bool
  overdue_hours : Int32
  open_ticket_count : Int32
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn InspectionPoint::to_json(self : InspectionPoint) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["scanToken"] = Json::string(self.scan_token)
  m["name"] = Json::string(self.name)
  m["area"] = Json::string(self.area)
  m["category"] = Json::string(self.category)
  m["location"] = Json::string(self.location)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["ownerAvatar"] = Json::string(self.owner_avatar)
  m["templateId"] = Json::string(self.template_id)
  m["templateName"] = Json::string(self.template_name)
  m["frequency"] = Json::string(self.frequency)
  m["publicScanEnabled"] = Json::boolean(self.public_scan_enabled)
  m["hasVerifyCode"] = Json::boolean(self.verify_code != "")
  m["verifyCode"] = Json::string(self.verify_code)
  m["cooldownMinutes"] = Json::number(self.cooldown_minutes.to_double())
  m["alertDialogId"] = Json::number(self.alert_dialog_id.to_double())
  m["active"] = Json::boolean(self.active)
  match self.last_checked_at {
    Some(s) => m["lastCheckedAt"] = Json::string(s)
    None => m["lastCheckedAt"] = Json::null()
  }
  m["lastStatus"] = Json::string(self.last_status)
  m["lastInspectorName"] = Json::string(self.last_inspector_name)
  m["isOverdue"] = Json::boolean(self.is_overdue)
  m["overdueHours"] = Json::number(self.overdue_hours.to_double())
  m["openTicketCount"] = Json::number(self.open_ticket_count.to_double())
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct RecordAnswer {
  item_id : String
  label : String
  item_type : String
  status : String // "normal" | "abnormal"
  value : String
  numeric_value : Double?
  prev_numeric_value : Double?
  delta : Double?
  unit : String
  min_value : Double?
  max_value : Double?
  note : String
}

///|
pub fn RecordAnswer::to_json(self : RecordAnswer) -> Json {
  let m : Map[String, Json] = Map([])
  m["itemId"] = Json::string(self.item_id)
  m["label"] = Json::string(self.label)
  m["itemType"] = Json::string(self.item_type)
  m["status"] = Json::string(self.status)
  m["value"] = Json::string(self.value)
  match self.numeric_value {
    Some(v) => m["numericValue"] = Json::number(v)
    None => m["numericValue"] = Json::null()
  }
  match self.prev_numeric_value {
    Some(v) => m["prevNumericValue"] = Json::number(v)
    None => m["prevNumericValue"] = Json::null()
  }
  match self.delta {
    Some(v) => m["delta"] = Json::number(v)
    None => m["delta"] = Json::null()
  }
  m["unit"] = Json::string(self.unit)
  match self.min_value {
    Some(v) => m["minValue"] = Json::number(v)
    None => m["minValue"] = Json::null()
  }
  match self.max_value {
    Some(v) => m["maxValue"] = Json::number(v)
    None => m["maxValue"] = Json::null()
  }
  m["note"] = Json::string(self.note)
  Json::object(m)
}

///|
pub(all) struct InspectionRecord {
  id : String
  point_id : String
  point_code : String
  point_name : String
  point_area : String
  template_id : String
  template_name : String
  inspector_id : Int32
  inspector_name : String
  inspector_avatar : String
  source : String // "internal" | "public_qr"
  result : String // "normal" | "abnormal"
  abnormal_count : Int32
  answers : Array[RecordAnswer]
  photos : Array[String]
  remark : String
  checked_at : String
  checked_at_ms : Int64
}

///|
pub fn InspectionRecord::to_json(self : InspectionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["pointId"] = Json::string(self.point_id)
  m["pointCode"] = Json::string(self.point_code)
  m["pointName"] = Json::string(self.point_name)
  m["pointArea"] = Json::string(self.point_area)
  m["templateId"] = Json::string(self.template_id)
  m["templateName"] = Json::string(self.template_name)
  m["inspectorId"] = Json::number(self.inspector_id.to_double())
  m["inspectorName"] = Json::string(self.inspector_name)
  m["inspectorAvatar"] = Json::string(self.inspector_avatar)
  m["source"] = Json::string(self.source)
  m["result"] = Json::string(self.result)
  m["abnormalCount"] = Json::number(self.abnormal_count.to_double())
  m["answers"] = Json::array(self.answers.map(a => a.to_json()))
  m["photos"] = Json::array(self.photos.map(p => Json::string(p)))
  m["remark"] = Json::string(self.remark)
  m["checkedAt"] = Json::string(self.checked_at)
  m["checkedAtMs"] = Json::number(self.checked_at_ms.to_double())
  Json::object(m)
}

///|
pub(all) struct AbnormalTicket {
  id : String
  ticket_no : String
  record_id : String
  point_id : String
  point_code : String
  point_name : String
  point_area : String
  status : String // "pending" | "in_progress" | "pending_review" | "closed"
  severity : String // "low" | "medium" | "high"
  summary : String
  abnormal_items : Array[RecordAnswer]
  issue_photos : Array[String]
  assignee_id : Int32
  assignee_name : String
  assignee_avatar : String
  reporter_id : Int32
  reporter_name : String
  dootask_task_id : Int32
  dootask_project_id : Int32
  rectify_note : String
  rectify_photos : Array[String]
  rectified_by : Int32
  rectified_by_name : String
  rectified_at : String?
  review_note : String
  reviewed_by : Int32
  reviewed_by_name : String
  reviewed_at : String?
  created_at : String
  updated_at : String
}

///|
pub fn AbnormalTicket::to_json(self : AbnormalTicket) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["ticketNo"] = Json::string(self.ticket_no)
  m["recordId"] = Json::string(self.record_id)
  m["pointId"] = Json::string(self.point_id)
  m["pointCode"] = Json::string(self.point_code)
  m["pointName"] = Json::string(self.point_name)
  m["pointArea"] = Json::string(self.point_area)
  m["status"] = Json::string(self.status)
  m["severity"] = Json::string(self.severity)
  m["summary"] = Json::string(self.summary)
  m["abnormalItems"] = Json::array(self.abnormal_items.map(a => a.to_json()))
  m["issuePhotos"] = Json::array(self.issue_photos.map(p => Json::string(p)))
  m["assigneeId"] = Json::number(self.assignee_id.to_double())
  m["assigneeName"] = Json::string(self.assignee_name)
  m["assigneeAvatar"] = Json::string(self.assignee_avatar)
  m["reporterId"] = Json::number(self.reporter_id.to_double())
  m["reporterName"] = Json::string(self.reporter_name)
  m["dootaskTaskId"] = Json::number(self.dootask_task_id.to_double())
  m["dootaskProjectId"] = Json::number(self.dootask_project_id.to_double())
  m["rectifyNote"] = Json::string(self.rectify_note)
  m["rectifyPhotos"] = Json::array(
    self.rectify_photos.map(p => Json::string(p)),
  )
  m["rectifiedBy"] = Json::number(self.rectified_by.to_double())
  m["rectifiedByName"] = Json::string(self.rectified_by_name)
  match self.rectified_at {
    Some(s) => m["rectifiedAt"] = Json::string(s)
    None => m["rectifiedAt"] = Json::null()
  }
  m["reviewNote"] = Json::string(self.review_note)
  m["reviewedBy"] = Json::number(self.reviewed_by.to_double())
  m["reviewedByName"] = Json::string(self.reviewed_by_name)
  match self.reviewed_at {
    Some(s) => m["reviewedAt"] = Json::string(s)
    None => m["reviewedAt"] = Json::null()
  }
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct UploadedFileRecord {
  id : String
  original_name : String
  stored_name : String
  mime_type : String
  size_bytes : Int32
  purpose : String
  point_id : String
  uploaded_by : Int32
  created_at : String
}

///|
pub(all) struct TrendDay {
  date : String
  total : Int32
  normal : Int32
  abnormal : Int32
}

///|
pub fn TrendDay::to_json(self : TrendDay) -> Json {
  let m : Map[String, Json] = Map([])
  m["date"] = Json::string(self.date)
  m["total"] = Json::number(self.total.to_double())
  m["normal"] = Json::number(self.normal.to_double())
  m["abnormal"] = Json::number(self.abnormal.to_double())
  Json::object(m)
}

///|
pub(all) struct DashboardSummary {
  total_points : Int32
  active_points : Int32
  overdue_points : Int32
  normal_points : Int32
  abnormal_points : Int32
  pass_rate : Int32
  today_records : Int32
  open_tickets : Int32
  pending_tickets : Int32
  in_progress_tickets : Int32
  pending_review_tickets : Int32
  closed_tickets : Int32
  badge_count : Int32
  trend_7d : Array[TrendDay]
}

///|
pub fn DashboardSummary::to_json(self : DashboardSummary) -> Json {
  let m : Map[String, Json] = Map([])
  m["totalPoints"] = Json::number(self.total_points.to_double())
  m["activePoints"] = Json::number(self.active_points.to_double())
  m["overduePoints"] = Json::number(self.overdue_points.to_double())
  m["normalPoints"] = Json::number(self.normal_points.to_double())
  m["abnormalPoints"] = Json::number(self.abnormal_points.to_double())
  m["passRate"] = Json::number(self.pass_rate.to_double())
  m["todayRecords"] = Json::number(self.today_records.to_double())
  m["openTickets"] = Json::number(self.open_tickets.to_double())
  m["pendingTickets"] = Json::number(self.pending_tickets.to_double())
  m["inProgressTickets"] = Json::number(self.in_progress_tickets.to_double())
  m["pendingReviewTickets"] = Json::number(
    self.pending_review_tickets.to_double(),
  )
  m["closedTickets"] = Json::number(self.closed_tickets.to_double())
  m["badgeCount"] = Json::number(self.badge_count.to_double())
  m["trend7d"] = Json::array(self.trend_7d.map(d => d.to_json()))
  Json::object(m)
}

///|
pub(all) struct OverdueScanResult {
  scanned_points : Int32
  overdue_points : Int32
  alerts_sent : Int32
}

///|
pub fn OverdueScanResult::to_json(self : OverdueScanResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["scannedPoints"] = Json::number(self.scanned_points.to_double())
  m["overduePoints"] = Json::number(self.overdue_points.to_double())
  m["alertsSent"] = Json::number(self.alerts_sent.to_double())
  Json::object(m)
}

///|
/// JSON extraction helpers.
pub fn json_str(m : Map[String, Json], key : String, default : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => default
  }
}

///|
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    Some(Null) => None
    _ => None
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, default : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default }
    _ => default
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
pub fn json_bool(m : Map[String, Json], key : String, default : Bool) -> Bool {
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
        default
      }
    }
    _ => default
  }
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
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
pub fn parse_template_items_json(raw : String) -> Array[TemplateItem] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(arr) => parse_template_items_array(arr)
    _ => []
  }
}

///|
pub fn parse_template_items_array(arr : Array[Json]) -> Array[TemplateItem] {
  let out : Array[TemplateItem] = []
  let mut idx : Int32 = 1
  for item in arr {
    if item is Object(m) {
      let raw_id = json_str(m, "id", "").trim().to_owned()
      let id = if raw_id == "" { "item_\{idx}" } else { raw_id }
      let label = json_str(m, "label", "").trim().to_owned()
      if label == "" {
        idx += 1
        continue
      }
      let raw_type = json_str(m, "itemType", "status").trim().to_owned()
      let item_type = match raw_type {
        "status" | "number" | "checkbox" | "text" => raw_type
        _ => "status"
      }
      out.push({
        id,
        label,
        item_type,
        required: json_bool(m, "required", true),
        min_value: json_opt_double(m, "minValue"),
        max_value: json_opt_double(m, "maxValue"),
        unit: json_str(m, "unit", "").trim().to_owned(),
        hint: json_str(m, "hint", "").trim().to_owned(),
      })
      idx += 1
    }
  }
  out
}

///|
pub fn parse_record_answers_json(raw : String) -> Array[RecordAnswer] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  let out : Array[RecordAnswer] = []
  if parsed is Array(arr) {
    for item in arr {
      if item is Object(m) {
        out.push({
          item_id: json_str(m, "itemId", ""),
          label: json_str(m, "label", ""),
          item_type: json_str(m, "itemType", "status"),
          status: json_str(m, "status", "normal"),
          value: json_str(m, "value", ""),
          numeric_value: json_opt_double(m, "numericValue"),
          prev_numeric_value: json_opt_double(m, "prevNumericValue"),
          delta: json_opt_double(m, "delta"),
          unit: json_str(m, "unit", ""),
          min_value: json_opt_double(m, "minValue"),
          max_value: json_opt_double(m, "maxValue"),
          note: json_str(m, "note", ""),
        })
      }
    }
  }
  out
}

///|
pub fn parse_string_array_json(raw : String) -> Array[String] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  let out : Array[String] = []
  if parsed is Array(arr) {
    for item in arr {
      if item is String(s) && s.trim().to_owned() != "" {
        out.push(s.trim().to_owned())
      }
    }
  }
  out
}
