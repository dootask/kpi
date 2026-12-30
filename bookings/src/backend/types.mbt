///|
pub const APP_VERSION : String = "0.1.1"

///|
pub const DEFAULT_TIMEZONE : String = "Asia/Shanghai"

///|
pub const DEFAULT_BOT_NAME : String = "预约排期助手"

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  default_timezone : String
  skip_seed : Bool
  dev_bypass_auth : Bool
}

///|
#derive(Eq, @debug.Debug)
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
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  Json::object(obj)
}

///|
pub fn parse_user_lite_array(raw : String) -> Array[UserLite] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[UserLite] = []
      for item in items {
        match item {
          Object(m) => {
            let uid = json_int(m, "userid", 0)
            if uid > 0 {
              let nick = json_str(m, "nickname", "").trim().to_owned()
              out.push({
                userid: uid,
                nickname: if nick == "" { "用户#\{uid}" } else { nick },
                email: json_str(m, "email", ""),
                avatar: json_str(m, "avatar", ""),
              })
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
pub fn dedupe_host_users(list : Array[UserLite]) -> Array[UserLite] {
  let seen : Map[Int32, Bool] = Map([])
  let out : Array[UserLite] = []
  for u in list {
    if u.userid <= 0 || seen.contains(u.userid) {
      continue
    }
    seen[u.userid] = true
    let nick = u.nickname.trim().to_owned()
    out.push({
      userid: u.userid,
      nickname: if nick == "" { "用户#\{u.userid}" } else { nick },
      email: u.email,
      avatar: u.avatar,
    })
  }
  out
}

///|
#derive(Eq, @debug.Debug)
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
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CustomQuestion {
  id : String
  label : String
  qtype : String // "text" | "textarea" | "select"
  required : Bool
  placeholder : String
  options : Array[String]
}

///|
pub fn CustomQuestion::to_json(self : CustomQuestion) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["label"] = Json::string(self.label)
  obj["type"] = Json::string(self.qtype)
  obj["required"] = Json::boolean(self.required)
  if self.placeholder != "" {
    obj["placeholder"] = Json::string(self.placeholder)
  }
  if !self.options.is_empty() {
    obj["options"] = Json::array(self.options.map(Json::string))
  }
  Json::object(obj)
}

///|
pub fn parse_custom_questions(raw : String) -> Array[CustomQuestion] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[CustomQuestion] = []
      for item in items {
        match item {
          Object(m) => {
            let id = json_str(m, "id", "").trim().to_owned()
            let label = json_str(m, "label", "").trim().to_owned()
            if id == "" || label == "" {
              continue
            }
            let raw_type = json_str(m, "type", "text")
            let qtype = match raw_type {
              "textarea" | "select" => raw_type
              _ => "text"
            }
            let opts : Array[String] = []
            if m.get("options") is Some(Array(arr)) {
              for o in arr {
                if o is String(s) && s.trim().to_owned() != "" {
                  opts.push(s.trim().to_owned())
                }
              }
            }
            out.push({
              id,
              label,
              qtype,
              required: json_bool(m, "required", false),
              placeholder: json_str(m, "placeholder", ""),
              options: opts,
            })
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
#derive(Eq, @debug.Debug)
pub(all) struct TimeRange {
  start : String // "HH:mm"
  end : String // "HH:mm"
}

///|
pub fn TimeRange::to_json(self : TimeRange) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["start"] = Json::string(self.start)
  obj["end"] = Json::string(self.end)
  Json::object(obj)
}

///|
pub fn parse_time_ranges_json(j : Json) -> Array[TimeRange] {
  match j {
    Array(items) => {
      let out : Array[TimeRange] = []
      for item in items {
        match item {
          Object(m) => {
            let s = json_str(m, "start", "").trim().to_owned()
            let e = json_str(m, "end", "").trim().to_owned()
            if s != "" && e != "" {
              out.push({ start: s, end: e })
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
pub fn parse_time_ranges_str(raw : String) -> Array[TimeRange] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_time_ranges_json(parsed)
}

///|
pub fn weekly_hours_to_json(wh : Map[String, Array[TimeRange]]) -> Json {
  let obj : Map[String, Json] = Map([])
  for d in 0..<=6 {
    let key = d.to_string()
    let ranges = wh.get(key).unwrap_or([])
    obj[key] = Json::array(ranges.map(r => r.to_json()))
  }
  Json::object(obj)
}

///|
pub fn parse_weekly_hours(raw : String) -> Map[String, Array[TimeRange]] {
  let parsed = @json.parse(raw) catch { _ => return default_weekly_hours() }
  match parsed {
    Object(m) => {
      let out : Map[String, Array[TimeRange]] = Map([])
      for d in 0..<=6 {
        let key = d.to_string()
        match m.get(key) {
          Some(arr) => out[key] = parse_time_ranges_json(arr)
          None => out[key] = []
        }
      }
      out
    }
    _ => default_weekly_hours()
  }
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AvailabilitySchedule {
  user_id : Int32
  user_name : String
  timezone : String
  weekly_hours : Map[String, Array[TimeRange]]
  updated_at : String
}

///|
pub fn AvailabilitySchedule::to_json(self : AvailabilitySchedule) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["timezone"] = Json::string(self.timezone)
  obj["weeklyHours"] = weekly_hours_to_json(self.weekly_hours)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AvailabilityException {
  id : String
  user_id : Int32
  date : String
  is_unavailable : Bool
  slots : Array[TimeRange]
  reason : String
  created_at : String
}

///|
pub fn AvailabilityException::to_json(self : AvailabilityException) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["date"] = Json::string(self.date)
  obj["isUnavailable"] = Json::boolean(self.is_unavailable)
  obj["slots"] = Json::array(self.slots.map(s => s.to_json()))
  obj["reason"] = Json::string(self.reason)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct EventType {
  id : String
  slug : String
  title : String
  description : String
  duration_minutes : Int32
  buffer_before_minutes : Int32
  buffer_after_minutes : Int32
  daily_limit : Int32
  min_notice_hours : Int32
  max_advance_days : Int32
  meeting_type : String // "online" | "phone" | "in_person"
  meeting_location : String
  assignment_mode : String // "individual" | "round_robin"
  owner_id : Int32
  owner_name : String
  owner_avatar : String
  host_users : Array[UserLite]
  custom_questions : Array[CustomQuestion]
  color : String
  is_active : Bool
  timezone : String
  created_by : Int32
  created_at : String
  updated_at : String
  mut upcoming_count : Int32?
}

///|
pub fn EventType::to_json(self : EventType) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["durationMinutes"] = Json::number(self.duration_minutes.to_double())
  obj["bufferBeforeMinutes"] = Json::number(
    self.buffer_before_minutes.to_double(),
  )
  obj["bufferAfterMinutes"] = Json::number(
    self.buffer_after_minutes.to_double(),
  )
  obj["dailyLimit"] = Json::number(self.daily_limit.to_double())
  obj["minNoticeHours"] = Json::number(self.min_notice_hours.to_double())
  obj["maxAdvanceDays"] = Json::number(self.max_advance_days.to_double())
  obj["meetingType"] = Json::string(self.meeting_type)
  obj["meetingLocation"] = Json::string(self.meeting_location)
  obj["assignmentMode"] = Json::string(self.assignment_mode)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["hostUsers"] = Json::array(self.host_users.map(u => u.to_json()))
  obj["customQuestions"] = Json::array(
    self.custom_questions.map(q => q.to_json()),
  )
  obj["color"] = Json::string(self.color)
  obj["isActive"] = Json::boolean(self.is_active)
  obj["timezone"] = Json::string(self.timezone)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  if self.upcoming_count is Some(cnt) {
    obj["upcomingCount"] = Json::number(cnt.to_double())
  }
  Json::object(obj)
}

///|
/// Minimal sanitized public event type (never exposes ownerId, createdBy, hostUsers).
pub fn EventType::to_public_json(self : EventType) -> Json {
  let primary_name = if self.owner_name != "" {
    self.owner_name
  } else if !self.host_users.is_empty() {
    self.host_users[0].nickname
  } else {
    "团队顾问"
  }
  let host_display_name = if self.assignment_mode == "round_robin" &&
    self.host_users.length() > 1 {
    "\{primary_name} 等 \{self.host_users.length()} 位成员轮值接待"
  } else if self.owner_name != "" {
    self.owner_name
  } else if !self.host_users.is_empty() {
    self.host_users[0].nickname
  } else {
    "专属顾问"
  }
  let meeting_location_hint = match self.meeting_type {
    "online" => "预约确认后展示线上会议链接"
    "phone" => "电话沟通（预约确认后查看号码）"
    _ =>
      if self.meeting_location != "" {
        self.meeting_location
      } else {
        "线下面谈"
      }
  }
  let obj : Map[String, Json] = Map([])
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["durationMinutes"] = Json::number(self.duration_minutes.to_double())
  obj["meetingType"] = Json::string(self.meeting_type)
  obj["meetingLocationHint"] = Json::string(meeting_location_hint)
  obj["assignmentMode"] = Json::string(self.assignment_mode)
  obj["hostDisplayName"] = Json::string(host_display_name)
  obj["customQuestions"] = Json::array(
    self.custom_questions.map(q => q.to_json()),
  )
  obj["color"] = Json::string(self.color)
  obj["timezone"] = Json::string(self.timezone)
  obj["maxAdvanceDays"] = Json::number(self.max_advance_days.to_double())
  obj["minNoticeHours"] = Json::number(self.min_notice_hours.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TimeSlot {
  start_time : String // ISO UTC
  end_time : String // ISO UTC
  label : String // "HH:mm"
  end_label : String // "HH:mm"
}

///|
pub fn TimeSlot::to_json(self : TimeSlot) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["startTime"] = Json::string(self.start_time)
  obj["endTime"] = Json::string(self.end_time)
  obj["label"] = Json::string(self.label)
  obj["endLabel"] = Json::string(self.end_label)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Booking {
  id : String
  booking_code : String
  manage_token : String
  event_type_id : String
  event_title : String
  event_slug : String
  duration_minutes : Int32
  buffer_before_minutes : Int32
  buffer_after_minutes : Int32
  meeting_type : String
  meeting_location : String
  host_user_id : Int32
  host_user_name : String
  host_user_avatar : String
  guest_name : String
  guest_contact : String
  guest_email : String
  guest_phone : String
  guest_notes : String
  answers : Map[String, String]
  host_notes : String
  start_time : String
  end_time : String
  timezone : String
  status : String // "confirmed" | "completed" | "cancelled"
  cancel_reason : String
  cancelled_by : String // "" | "guest" | "host"
  reminder_sent_at : String?
  created_at : String
  updated_at : String
}

///|
pub fn answers_to_json(answers : Map[String, String]) -> Json {
  let obj : Map[String, Json] = Map([])
  for k, v in answers {
    obj[k] = Json::string(v)
  }
  Json::object(obj)
}

///|
pub fn parse_answers_map(raw : String) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Object(m) =>
      for k, v in m {
        match v {
          String(s) => out[k] = s
          Number(n, ..) => out[k] = n.to_string()
          True => out[k] = "true"
          False => out[k] = "false"
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn Booking::to_json(self : Booking) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["bookingCode"] = Json::string(self.booking_code)
  obj["manageToken"] = Json::string(self.manage_token)
  obj["eventTypeId"] = Json::string(self.event_type_id)
  obj["eventTitle"] = Json::string(self.event_title)
  obj["eventSlug"] = Json::string(self.event_slug)
  obj["durationMinutes"] = Json::number(self.duration_minutes.to_double())
  obj["bufferBeforeMinutes"] = Json::number(
    self.buffer_before_minutes.to_double(),
  )
  obj["bufferAfterMinutes"] = Json::number(
    self.buffer_after_minutes.to_double(),
  )
  obj["meetingType"] = Json::string(self.meeting_type)
  obj["meetingLocation"] = Json::string(self.meeting_location)
  obj["hostUserId"] = Json::number(self.host_user_id.to_double())
  obj["hostUserName"] = Json::string(self.host_user_name)
  obj["hostUserAvatar"] = Json::string(self.host_user_avatar)
  obj["guestName"] = Json::string(self.guest_name)
  obj["guestContact"] = Json::string(self.guest_contact)
  obj["guestEmail"] = Json::string(self.guest_email)
  obj["guestPhone"] = Json::string(self.guest_phone)
  obj["guestNotes"] = Json::string(self.guest_notes)
  obj["answers"] = answers_to_json(self.answers)
  obj["hostNotes"] = Json::string(self.host_notes)
  obj["startTime"] = Json::string(self.start_time)
  obj["endTime"] = Json::string(self.end_time)
  obj["timezone"] = Json::string(self.timezone)
  obj["status"] = Json::string(self.status)
  obj["cancelReason"] = Json::string(self.cancel_reason)
  obj["cancelledBy"] = Json::string(self.cancelled_by)
  obj["reminderSentAt"] = match self.reminder_sent_at {
    Some(ts) => Json::string(ts)
    None => Json::null()
  }
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
/// Minimal sanitized public booking detail (strictly omits hostNotes and hostUserId).
pub fn Booking::to_public_json(self : Booking) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["bookingCode"] = Json::string(self.booking_code)
  obj["manageToken"] = Json::string(self.manage_token)
  obj["eventSlug"] = Json::string(self.event_slug)
  obj["eventTitle"] = Json::string(self.event_title)
  obj["durationMinutes"] = Json::number(self.duration_minutes.to_double())
  obj["meetingType"] = Json::string(self.meeting_type)
  obj["meetingLocation"] = Json::string(self.meeting_location)
  obj["hostDisplayName"] = Json::string(self.host_user_name)
  obj["guestName"] = Json::string(self.guest_name)
  obj["guestContact"] = Json::string(self.guest_contact)
  obj["guestNotes"] = Json::string(self.guest_notes)
  obj["answers"] = answers_to_json(self.answers)
  obj["startTime"] = Json::string(self.start_time)
  obj["endTime"] = Json::string(self.end_time)
  obj["timezone"] = Json::string(self.timezone)
  obj["status"] = Json::string(self.status)
  obj["cancelReason"] = Json::string(self.cancel_reason)
  obj["icsUrl"] = Json::string(
    "/apps/bookings/api/public/manage/\{@plugin_kit.url_encode(self.manage_token)}/ics",
  )
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BookingsKpi {
  today_pending : Int32
  next_7_days : Int32
  this_month_total : Int32
  cancel_rate : Double
  cancelled_count : Int32
  total_count : Int32
}

///|
pub fn BookingsKpi::to_json(self : BookingsKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["todayPending"] = Json::number(self.today_pending.to_double())
  obj["next7Days"] = Json::number(self.next_7_days.to_double())
  obj["thisMonthTotal"] = Json::number(self.this_month_total.to_double())
  obj["cancelRate"] = Json::number(self.cancel_rate)
  obj["cancelledCount"] = Json::number(self.cancelled_count.to_double())
  obj["totalCount"] = Json::number(self.total_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BookingTabCounts {
  upcoming : Int32
  completed : Int32
  cancelled : Int32
  all : Int32
}

///|
pub fn BookingTabCounts::to_json(self : BookingTabCounts) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["upcoming"] = Json::number(self.upcoming.to_double())
  obj["completed"] = Json::number(self.completed.to_double())
  obj["cancelled"] = Json::number(self.cancelled.to_double())
  obj["all"] = Json::number(self.all.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BotConfig {
  userid : Int32?
  token : String?
  name : String
}

///|
pub fn BotConfig::to_json(self : BotConfig) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = match self.userid {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["token"] = match self.token {
    Some(t) => Json::string(t)
    None => Json::null()
  }
  obj["name"] = Json::string(self.name)
  Json::object(obj)
}

///|
pub fn json_str(
  m : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => default_val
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
pub fn json_int(
  m : Map[String, Json],
  key : String,
  default_val : Int32,
) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch {
        _ => default_val
      }
    _ => default_val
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
        Some(@string.parse_int(trimmed)) catch {
          _ => None
        }
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(
  m : Map[String, Json],
  key : String,
  default_val : Bool,
) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String("true")) | Some(String("1")) => true
    Some(String("false")) | Some(String("0")) => false
    _ => default_val
  }
}

///|
pub fn json_opt_bool(m : Map[String, Json], key : String) -> Bool? {
  match m.get(key) {
    Some(True) => Some(true)
    Some(False) => Some(false)
    _ => None
  }
}

///|
pub fn can_manage_event_type(user : AuthUser, ev : EventType) -> Bool {
  if user.is_admin {
    return true
  }
  if ev.owner_id == user.userid || ev.created_by == user.userid {
    return true
  }
  for h in ev.host_users {
    if h.userid == user.userid {
      return true
    }
  }
  false
}

///|
pub fn can_access_booking(user : AuthUser, booking : Booking) -> Bool {
  if user.is_admin {
    return true
  }
  booking.host_user_id == user.userid
}
