///|
pub const APP_VERSION : String = "0.2.1"

///|
pub const DEFAULT_BOT_NAME : String = "值班助手"

///|
pub const DEFAULT_TIMEZONE : String = "Asia/Shanghai"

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
  timezone : String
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
  if self.email != "" {
    m["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    m["avatar"] = Json::string(self.avatar)
  }
  m["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(m)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub fn BotConfig::to_json(self : BotConfig) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = match self.userid {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  m["token"] = Json::string(self.token)
  m["name"] = Json::string(self.name)
  Json::object(m)
}

///|
pub(all) struct ReminderConfig {
  enabled : Bool
  mode : String // "daily" | "before_shift"
  daily_time : String // "HH:MM"
  minutes_before : Int32
  last_sent_at : String?
}

///|
pub fn ReminderConfig::to_json(self : ReminderConfig) -> Json {
  let m : Map[String, Json] = Map([])
  m["enabled"] = Json::boolean(self.enabled)
  m["mode"] = Json::string(self.mode)
  m["dailyTime"] = Json::string(self.daily_time)
  m["minutesBefore"] = Json::number(self.minutes_before.to_double())
  m["lastSentAt"] = match self.last_sent_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  Json::object(m)
}

///|
pub(all) struct ShiftTemplate {
  id : String
  schedule_id : String
  name : String
  start_time : String
  end_time : String
  sort_order : Int32
}

///|
pub fn ShiftTemplate::to_json(self : ShiftTemplate) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["scheduleId"] = Json::string(self.schedule_id)
  m["name"] = Json::string(self.name)
  m["startTime"] = Json::string(self.start_time)
  m["endTime"] = Json::string(self.end_time)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  Json::object(m)
}

///|
pub(all) struct RotationMember {
  id : String
  schedule_id : String
  userid : Int32
  user_name : String
  user_avatar : String
  sort_order : Int32
}

///|
pub fn RotationMember::to_json(self : RotationMember) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["scheduleId"] = Json::string(self.schedule_id)
  m["userid"] = Json::number(self.userid.to_double())
  m["userName"] = Json::string(self.user_name)
  m["userAvatar"] = Json::string(self.user_avatar)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  Json::object(m)
}

///|
pub(all) struct ScheduleGroup {
  id : String
  slug : String
  name : String
  description : String
  color : String
  rotation_type : String // "daily" | "weekly"
  has_backup : Bool
  skip_weekends : Bool
  active : Bool
  created_by : Int32?
  created_at : String
  updated_at : String
  shifts : Array[ShiftTemplate]
  members : Array[RotationMember]
}

///|
pub fn ScheduleGroup::to_json(self : ScheduleGroup) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["slug"] = Json::string(self.slug)
  m["name"] = Json::string(self.name)
  m["description"] = Json::string(self.description)
  m["color"] = Json::string(self.color)
  m["rotationType"] = Json::string(self.rotation_type)
  m["hasBackup"] = Json::boolean(self.has_backup)
  m["skipWeekends"] = Json::boolean(self.skip_weekends)
  m["active"] = Json::boolean(self.active)
  m["createdBy"] = match self.created_by {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["shifts"] = Json::array(self.shifts.map(s => s.to_json()))
  m["members"] = Json::array(self.members.map(u => u.to_json()))
  Json::object(m)
}

///|
pub(all) struct DutyAssignment {
  id : String
  schedule_id : String
  schedule_name : String
  schedule_slug : String
  schedule_color : String
  shift_id : String
  shift_name : String
  start_time : String
  end_time : String
  duty_date : String
  primary_userid : Int32
  primary_name : String
  primary_avatar : String
  backup_userid : Int32?
  backup_name : String
  backup_avatar : String
  note : String
  source : String // "auto" | "manual" | "swap"
  created_at : String
  updated_at : String
}

///|
pub fn DutyAssignment::to_json(self : DutyAssignment) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["scheduleId"] = Json::string(self.schedule_id)
  if self.schedule_name != "" {
    m["scheduleName"] = Json::string(self.schedule_name)
  }
  if self.schedule_slug != "" {
    m["scheduleSlug"] = Json::string(self.schedule_slug)
  }
  if self.schedule_color != "" {
    m["scheduleColor"] = Json::string(self.schedule_color)
  }
  m["shiftId"] = Json::string(self.shift_id)
  if self.shift_name != "" {
    m["shiftName"] = Json::string(self.shift_name)
  }
  if self.start_time != "" {
    m["startTime"] = Json::string(self.start_time)
  }
  if self.end_time != "" {
    m["endTime"] = Json::string(self.end_time)
  }
  m["dutyDate"] = Json::string(self.duty_date)
  m["primaryUserId"] = Json::number(self.primary_userid.to_double())
  m["primaryName"] = Json::string(self.primary_name)
  m["primaryAvatar"] = Json::string(self.primary_avatar)
  m["backupUserId"] = match self.backup_userid {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  m["backupName"] = Json::string(self.backup_name)
  m["backupAvatar"] = Json::string(self.backup_avatar)
  m["note"] = Json::string(self.note)
  m["source"] = Json::string(self.source)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct CurrentOncallPerson {
  userid : Int32
  name : String
  avatar : String
}

///|
pub fn CurrentOncallPerson::to_json(self : CurrentOncallPerson) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["name"] = Json::string(self.name)
  m["avatar"] = Json::string(self.avatar)
  Json::object(m)
}

///|
pub(all) struct CurrentOncallEntry {
  schedule_id : String
  schedule_slug : String
  schedule_name : String
  schedule_color : String
  duty_date : String
  shift_id : String
  shift_name : String
  start_time : String
  end_time : String
  assignment_id : String?
  primary : CurrentOncallPerson?
  backup : CurrentOncallPerson?
  note : String
}

///|
pub fn CurrentOncallEntry::to_json(self : CurrentOncallEntry) -> Json {
  let m : Map[String, Json] = Map([])
  m["scheduleId"] = Json::string(self.schedule_id)
  m["scheduleSlug"] = Json::string(self.schedule_slug)
  m["scheduleName"] = Json::string(self.schedule_name)
  m["scheduleColor"] = Json::string(self.schedule_color)
  m["dutyDate"] = Json::string(self.duty_date)
  m["shiftId"] = Json::string(self.shift_id)
  m["shiftName"] = Json::string(self.shift_name)
  m["startTime"] = Json::string(self.start_time)
  m["endTime"] = Json::string(self.end_time)
  m["assignmentId"] = match self.assignment_id {
    Some(id) => Json::string(id)
    None => Json::null()
  }
  m["primary"] = match self.primary {
    Some(p) => p.to_json()
    None => Json::null()
  }
  m["backup"] = match self.backup {
    Some(b) => b.to_json()
    None => Json::null()
  }
  m["note"] = Json::string(self.note)
  Json::object(m)
}

///|
pub(all) struct AutoGeneratePreviewItem {
  schedule_id : String
  shift_id : String
  shift_name : String
  start_time : String
  end_time : String
  duty_date : String
  primary_userid : Int32
  primary_name : String
  primary_avatar : String
  backup_userid : Int32?
  backup_name : String
  backup_avatar : String
  action : String // "create" | "overwrite" | "skip"
  existing_primary_name : String?
}

///|
pub fn AutoGeneratePreviewItem::to_json(self : AutoGeneratePreviewItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["scheduleId"] = Json::string(self.schedule_id)
  m["shiftId"] = Json::string(self.shift_id)
  m["shiftName"] = Json::string(self.shift_name)
  m["startTime"] = Json::string(self.start_time)
  m["endTime"] = Json::string(self.end_time)
  m["dutyDate"] = Json::string(self.duty_date)
  m["primaryUserId"] = Json::number(self.primary_userid.to_double())
  m["primaryName"] = Json::string(self.primary_name)
  m["primaryAvatar"] = Json::string(self.primary_avatar)
  m["backupUserId"] = match self.backup_userid {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  m["backupName"] = Json::string(self.backup_name)
  m["backupAvatar"] = Json::string(self.backup_avatar)
  m["action"] = Json::string(self.action)
  if self.existing_primary_name is Some(name) {
    m["existingPrimaryName"] = Json::string(name)
  }
  Json::object(m)
}

///|
pub(all) struct AutoGenerateResult {
  items : Array[AutoGeneratePreviewItem]
  created : Int32
  overwritten : Int32
  skipped : Int32
}

///|
pub fn AutoGenerateResult::to_json(self : AutoGenerateResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["items"] = Json::array(self.items.map(it => it.to_json()))
  m["created"] = Json::number(self.created.to_double())
  m["overwritten"] = Json::number(self.overwritten.to_double())
  m["skipped"] = Json::number(self.skipped.to_double())
  Json::object(m)
}

///|
pub(all) struct SwapRequestRecord {
  id : String
  req_type : String // "swap" | "cover"
  schedule_id : String
  schedule_name : String
  source_assignment_id : String
  source_duty_date : String
  source_shift_name : String
  source_start_time : String
  source_end_time : String
  target_assignment_id : String?
  target_duty_date : String?
  target_shift_name : String?
  requester_userid : Int32
  requester_name : String
  requester_avatar : String
  target_userid : Int32
  target_name : String
  target_avatar : String
  role : String // "primary" | "backup"
  reason : String
  status : String // "pending" | "approved" | "rejected" | "cancelled"
  decision_note : String
  decided_by : Int32?
  decided_at : String?
  created_at : String
  updated_at : String
}

///|
pub fn SwapRequestRecord::to_json(self : SwapRequestRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["type"] = Json::string(self.req_type)
  m["scheduleId"] = Json::string(self.schedule_id)
  m["scheduleName"] = Json::string(self.schedule_name)
  m["sourceAssignmentId"] = Json::string(self.source_assignment_id)
  m["sourceDutyDate"] = Json::string(self.source_duty_date)
  m["sourceShiftName"] = Json::string(self.source_shift_name)
  m["sourceStartTime"] = Json::string(self.source_start_time)
  m["sourceEndTime"] = Json::string(self.source_end_time)
  m["targetAssignmentId"] = match self.target_assignment_id {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  m["targetDutyDate"] = match self.target_duty_date {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  m["targetShiftName"] = match self.target_shift_name {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  m["requesterUserId"] = Json::number(self.requester_userid.to_double())
  m["requesterName"] = Json::string(self.requester_name)
  m["requesterAvatar"] = Json::string(self.requester_avatar)
  m["targetUserId"] = Json::number(self.target_userid.to_double())
  m["targetName"] = Json::string(self.target_name)
  m["targetAvatar"] = Json::string(self.target_avatar)
  m["role"] = Json::string(self.role)
  m["reason"] = Json::string(self.reason)
  m["status"] = Json::string(self.status)
  m["decisionNote"] = Json::string(self.decision_note)
  m["decidedBy"] = match self.decided_by {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  m["decidedAt"] = match self.decided_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct HandoverItem {
  id : String
  title : String
  detail : String
  done : Bool
  task_created : Bool
}

///|
pub fn HandoverItem::to_json(self : HandoverItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["title"] = Json::string(self.title)
  m["detail"] = Json::string(self.detail)
  m["done"] = Json::boolean(self.done)
  m["taskCreated"] = Json::boolean(self.task_created)
  Json::object(m)
}

///|
pub(all) struct HandoverRecord {
  id : String
  schedule_id : String
  schedule_name : String
  schedule_color : String
  assignment_id : String?
  duty_date : String
  shift_name : String
  author_userid : Int32
  author_name : String
  author_avatar : String
  status : String // "normal" | "warning" | "followup"
  summary : String
  items : Array[HandoverItem]
  created_at : String
  updated_at : String
}

///|
pub fn HandoverRecord::to_json(self : HandoverRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["scheduleId"] = Json::string(self.schedule_id)
  m["scheduleName"] = Json::string(self.schedule_name)
  m["scheduleColor"] = Json::string(self.schedule_color)
  m["assignmentId"] = match self.assignment_id {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  m["dutyDate"] = Json::string(self.duty_date)
  m["shiftName"] = Json::string(self.shift_name)
  m["authorUserId"] = Json::number(self.author_userid.to_double())
  m["authorName"] = Json::string(self.author_name)
  m["authorAvatar"] = Json::string(self.author_avatar)
  m["status"] = Json::string(self.status)
  m["summary"] = Json::string(self.summary)
  m["items"] = Json::array(self.items.map(it => it.to_json()))
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct ReminderCheckResult {
  due : Bool
  sent_count : Int32
  reason : String?
}

///|
pub(all) struct ShiftTemplateInput {
  id : String?
  name : String
  start_time : String
  end_time : String
}

///|
pub(all) struct RotationMemberInput {
  userid : Int32
  user_name : String
  user_avatar : String
}

///|
pub(all) struct UpsertScheduleInput {
  slug : String?
  name : String
  description : String
  color : String
  rotation_type : String
  has_backup : Bool
  skip_weekends : Bool
  active : Bool
  shifts : Array[ShiftTemplateInput]
  members : Array[RotationMemberInput]
}

///|
pub(all) struct UpsertAssignmentInput {
  schedule_id : String
  shift_id : String
  duty_date : String
  primary_userid : Int32
  primary_name : String
  primary_avatar : String
  backup_userid : Int32?
  backup_name : String
  backup_avatar : String
  note : String
  source : String
}

///|
pub(all) struct CreateSwapInput {
  req_type : String
  source_assignment_id : String
  target_assignment_id : String?
  requester_userid : Int32
  requester_name : String
  requester_avatar : String
  target_userid : Int32
  target_name : String
  target_avatar : String
  role : String
  reason : String
}

///|
pub(all) struct CreateHandoverInput {
  schedule_id : String
  assignment_id : String?
  duty_date : String
  shift_name : String
  author_userid : Int32
  author_name : String
  author_avatar : String
  status : String
  summary : String
  items : Array[HandoverItem]
}

///|
pub fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => fallback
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
pub fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let trimmed = s.trim().to_owned()
      if trimmed == "" {
        None
      } else {
        Some(@string.parse_int(trimmed)) catch { _ => None }
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    _ => fallback
  }
}
