///|
/// Core domain types, validation helpers, and JSON serialization for Events Registration & Check-in.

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
pub struct CustomFieldDef {
  id : String
  label : String
  field_type : String // text | single_select | multi_select | phone | email | company | notes
  required : Bool
  placeholder : String
  options : Array[String]
}

///|
pub struct TicketTypeRecord {
  id : String
  event_id : String
  name : String
  price_label : String
  benefits : String
  color : String
  capacity : Int32 // 0 = unlimited
  is_active : Bool
  sort_order : Int32
  approved_count : Int32
  waitlisted_count : Int32
  remaining_spots : Int32 // -1 when unlimited
  created_at : Int64
  updated_at : Int64
}

///|
pub struct TicketTypeInput {
  id : String
  name : String
  price_label : String
  benefits : String
  color : String
  capacity : Int32
  is_active : Bool
  sort_order : Int32
}

///|
pub struct EventSessionRecord {
  id : String
  event_id : String
  title : String
  time_range : String
  room_or_link : String
  speaker : String
  description : String
  capacity : Int32 // 0 = unlimited
  sort_order : Int32
  registered_count : Int32
  remaining_spots : Int32 // -1 when unlimited
  created_at : Int64
  updated_at : Int64
}

///|
pub struct EventSessionInput {
  id : String
  title : String
  time_range : String
  room_or_link : String
  speaker : String
  description : String
  capacity : Int32
  sort_order : Int32
}

///|
pub struct FeedbackSummary {
  count : Int32
  average_rating : Double
  distribution : Array[Int32] // length 5: index 0 = 1-star .. index 4 = 5-star
}

///|
pub struct FeedbackRecord {
  id : String
  event_id : String
  registration_id : String
  ticket_code : String
  attendee_name : String
  rating : Int32
  comment : String
  created_at : Int64
  updated_at : Int64
}

///|
pub struct ReminderLogRecord {
  id : String
  event_id : String
  trigger_type : String // auto | manual
  dialog_id : Int32
  dialog_name : String
  recipient_count : Int32
  status : String // sent | degraded | failed
  message_preview : String
  error_detail : String
  triggered_by_name : String
  created_at : Int64
}

///|
pub struct LotteryWinner {
  registration_id : String
  name : String
  company : String
  department : String
  ticket_code : String
  ticket_type_name : String
}

///|
pub struct LotteryDrawRecord {
  id : String
  event_id : String
  prize_name : String
  draw_count : Int32
  pool_mode : String // checked_in | approved | ticket_type
  ticket_type_id : String
  exclude_previous : Bool
  winners : Array[LotteryWinner]
  created_by : Int32
  created_by_name : String
  created_at : Int64
}

///|
pub struct WallCheckinItem {
  id : String
  name : String
  company : String
  department : String
  ticket_code : String
  ticket_type_name : String
  ticket_type_color : String
  checked_in_at : Int64
}

///|
pub struct EventStats {
  total : Int32
  approved : Int32
  pending : Int32
  waitlisted : Int32
  rejected : Int32
  cancelled : Int32
  checked_in : Int32
  unchecked_in : Int32
  remaining_spots : Int32 // -1 when capacity == 0 (unlimited)
  checkin_rate : Int32 // 0..100
}

///|
pub struct GlobalKpi {
  total_events : Int32
  active_events : Int32
  total_registrations : Int32
  waitlisted_count : Int32
  checked_in_count : Int32
  avg_checkin_rate : Int32
}

///|
pub struct EventRecord {
  id : String
  slug : String
  title : String
  description : String
  event_type : String // team_building | salon | training | launch | seminar
  status : String // draft | published | ongoing | ended | cancelled
  start_time : String
  end_time : String
  location : String
  online_url : String
  cover_color : String
  cover_image : String
  organizer_userid : Int32
  organizer_name : String
  organizer_avatar : String
  capacity : Int32
  enable_waitlist : Bool
  require_approval : Bool
  visibility : String // internal | public | both
  custom_fields : Array[CustomFieldDef]
  reminder_hours : Int32
  reminder_dialog_id : Int32
  reminder_dialog_name : String
  reminded_at : Int64
  enable_feedback : Bool
  enable_certificate : Bool
  certificate_issuer : String
  created_by : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub struct RegistrationRecord {
  id : String
  event_id : String
  source : String // internal | public
  userid : Int32
  name : String
  email : String
  phone : String
  department : String
  company : String
  notes : String
  answers : Map[String, String]
  ticket_type_id : String
  ticket_type_name : String
  session_ids : Array[String]
  group_code : String
  is_companion : Bool
  registered_by_name : String
  status : String // pending | approved | waitlisted | rejected | cancelled
  waitlist_position : Int32
  ticket_code : String
  checked_in : Bool
  checked_in_at : Int64
  checked_in_by : Int32
  checked_in_by_name : String
  created_at : Int64
  updated_at : Int64
}

///|
pub struct SaveEventInput {
  slug : String
  title : String
  description : String
  event_type : String
  status : String
  start_time : String
  end_time : String
  location : String
  online_url : String
  cover_color : String
  cover_image : String
  organizer_userid : Int32
  organizer_name : String
  organizer_avatar : String
  capacity : Int32
  enable_waitlist : Bool
  require_approval : Bool
  visibility : String
  custom_fields : Array[CustomFieldDef]
  ticket_types : Array[TicketTypeInput]?
  sessions : Array[EventSessionInput]?
  reminder_hours : Int32
  reminder_dialog_id : Int32
  reminder_dialog_name : String
  enable_feedback : Bool
  enable_certificate : Bool
  certificate_issuer : String
}

///|
pub struct CompanionInput {
  name : String
  email : String
  phone : String
  department : String
  company : String
  notes : String
  ticket_type_id : String
  session_ids : Array[String]
}

///|
pub struct RegisterInput {
  name : String
  email : String
  phone : String
  department : String
  company : String
  notes : String
  answers : Map[String, String]
  ticket_type_id : String
  session_ids : Array[String]
  companions : Array[CompanionInput]
}

///|
pub fn normalize_avatar(raw : String, dootask_server~ : String = "") -> String {
  let mut s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    s = "/" + s[14:].to_owned()
  } else if s.has_prefix("{{RemoteURL}}") {
    s = "/" + s[13:].to_owned()
  }
  let origin = dootask_server.trim().to_owned()
  if origin != "" && s.has_prefix(origin) {
    s = s[origin.length():].to_owned()
  }
  s
}

///|
pub fn valid_event_type(v : String) -> String {
  match v.trim().to_owned().to_lower() {
    "team_building" => "team_building"
    "salon" => "salon"
    "training" => "training"
    "launch" => "launch"
    "seminar" => "seminar"
    _ => "salon"
  }
}

///|
pub fn valid_event_status(v : String) -> String {
  match v.trim().to_owned().to_lower() {
    "draft" => "draft"
    "published" => "published"
    "ongoing" => "ongoing"
    "ended" => "ended"
    "cancelled" => "cancelled"
    _ => "published"
  }
}

///|
pub fn valid_visibility(v : String) -> String {
  match v.trim().to_owned().to_lower() {
    "internal" => "internal"
    "public" => "public"
    "both" => "both"
    _ => "both"
  }
}

///|
pub fn valid_field_type(v : String) -> String {
  match v.trim().to_owned().to_lower() {
    "text" => "text"
    "single_select" => "single_select"
    "multi_select" => "multi_select"
    "phone" => "phone"
    "email" => "email"
    "company" => "company"
    "notes" => "notes"
    _ => "text"
  }
}

///|
pub fn valid_pool_mode(v : String) -> String {
  match v.trim().to_owned().to_lower() {
    "checked_in" => "checked_in"
    "approved" => "approved"
    "ticket_type" => "ticket_type"
    _ => "checked_in"
  }
}

///|
pub fn sanitize_slug(raw : String) -> String {
  let trimmed = raw.trim().to_owned().to_lower()
  let buf = StringBuilder()
  let mut last_dash = false
  for ch in trimmed {
    let is_ok = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
    if is_ok {
      buf.write_char(ch)
      last_dash = false
    } else if (ch == '-' || ch == '_' || ch == ' ') && !last_dash && !buf.is_empty() {
      buf.write_char('-')
      last_dash = true
    }
  }
  let mut out = buf.to_string()
  while out.length() > 0 && out[out.length() - 1] == '-' {
    out = out[:out.length() - 1].to_owned()
  }
  if out.length() > 64 {
    out = out[:64].to_owned()
  }
  out
}

///|
pub fn normalize_ticket_code(raw : String) -> String {
  let mut s = raw.trim().to_owned()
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
  let mut last_slash : Int = -1
  for i in 0..<s.length() {
    if s[i] == '/' {
      last_slash = i
    }
  }
  if last_slash >= 0 && last_slash + 1 < s.length() {
    s = s[last_slash + 1:].to_owned()
  }
  s.trim().to_owned().to_upper()
}

///|
pub fn json_str(obj : Map[String, Json], key : String, fallback : String) -> String {
  match obj.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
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
pub fn json_bool(obj : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match obj.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      low == "true" || low == "1" || low == "yes"
    }
    _ => fallback
  }
}

///|
pub fn json_str_array(obj : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match obj.get(key) {
    Some(Array(arr)) =>
      for v in arr {
        match v {
          String(s) => {
            let trimmed = s.trim().to_owned()
            if trimmed != "" {
              out.push(trimmed)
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
      for v in arr {
        match v {
          String(s) => {
            let trimmed = s.trim().to_owned()
            if trimmed != "" {
              out.push(trimmed)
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
pub fn str_array_to_json(items : Array[String]) -> Json {
  Json::array(items.map(fn(s) { Json::string(s) }))
}

///|
pub fn parse_custom_fields_json(raw : String) -> Array[CustomFieldDef] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_custom_fields_from_json(parsed)
}

///|
pub fn parse_custom_fields_from_json(val : Json) -> Array[CustomFieldDef] {
  let out : Array[CustomFieldDef] = []
  match val {
    Array(arr) => {
      let mut idx = 0
      for item in arr {
        idx += 1
        match item {
          Object(m) => {
            let label = json_str(m, "label", "").trim().to_owned()
            if label == "" {
              continue
            }
            let raw_id = json_str(m, "id", "").trim().to_owned()
            let id = if raw_id != "" { raw_id } else { "field_\{idx}" }
            let field_type = valid_field_type(json_str(m, "type", "text"))
            let required = json_bool(m, "required", false)
            let placeholder = json_str(m, "placeholder", "").trim().to_owned()
            let options = json_str_array(m, "options")
            out.push({ id, label, field_type, required, placeholder, options })
          }
          _ => ()
        }
      }
    }
    _ => ()
  }
  out
}

///|
pub fn custom_fields_to_json(fields : Array[CustomFieldDef]) -> Json {
  let arr : Array[Json] = []
  for f in fields {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(f.id)
    m["label"] = Json::string(f.label)
    m["type"] = Json::string(f.field_type)
    m["required"] = Json::boolean(f.required)
    m["placeholder"] = Json::string(f.placeholder)
    m["options"] = Json::array(f.options.map(fn(s) { Json::string(s) }))
    arr.push(Json::object(m))
  }
  Json::array(arr)
}

///|
pub fn parse_ticket_types_from_json(val : Json) -> Array[TicketTypeInput] {
  let out : Array[TicketTypeInput] = []
  match val {
    Array(arr) => {
      let mut idx = 0
      for item in arr {
        match item {
          Object(m) => {
            let name = json_str(m, "name", "").trim().to_owned()
            if name == "" {
              continue
            }
            let raw_cap = json_int(m, "capacity", 0)
            let capacity = if raw_cap < 0 { 0 } else { raw_cap }
            let color = json_str(m, "color", "#347D1A").trim().to_owned()
            let price_label = json_str(m, "priceLabel", "免费").trim().to_owned()
            out.push({
              id: json_str(m, "id", "").trim().to_owned(),
              name,
              price_label: if price_label == "" { "免费" } else { price_label },
              benefits: json_str(m, "benefits", "").trim().to_owned(),
              color: if color == "" { "#347D1A" } else { color },
              capacity,
              is_active: json_bool(m, "isActive", true),
              sort_order: json_int(m, "sortOrder", idx),
            })
            idx += 1
          }
          _ => ()
        }
      }
    }
    _ => ()
  }
  out
}

///|
pub fn parse_sessions_from_json(val : Json) -> Array[EventSessionInput] {
  let out : Array[EventSessionInput] = []
  match val {
    Array(arr) => {
      let mut idx = 0
      for item in arr {
        match item {
          Object(m) => {
            let title = json_str(m, "title", "").trim().to_owned()
            if title == "" {
              continue
            }
            let raw_cap = json_int(m, "capacity", 0)
            let capacity = if raw_cap < 0 { 0 } else { raw_cap }
            out.push({
              id: json_str(m, "id", "").trim().to_owned(),
              title,
              time_range: json_str(m, "timeRange", "").trim().to_owned(),
              room_or_link: json_str(m, "roomOrLink", "").trim().to_owned(),
              speaker: json_str(m, "speaker", "").trim().to_owned(),
              description: json_str(m, "description", "").trim().to_owned(),
              capacity,
              sort_order: json_int(m, "sortOrder", idx),
            })
            idx += 1
          }
          _ => ()
        }
      }
    }
    _ => ()
  }
  out
}

///|
pub fn parse_companions_from_json(val : Json) -> Array[CompanionInput] {
  let out : Array[CompanionInput] = []
  match val {
    Array(arr) =>
      for item in arr {
        match item {
          Object(m) => {
            let name = json_str(m, "name", "").trim().to_owned()
            if name == "" {
              continue
            }
            out.push({
              name,
              email: json_str(m, "email", "").trim().to_owned(),
              phone: json_str(m, "phone", "").trim().to_owned(),
              department: json_str(m, "department", "").trim().to_owned(),
              company: json_str(m, "company", "").trim().to_owned(),
              notes: json_str(m, "notes", "").trim().to_owned(),
              ticket_type_id: json_str(m, "ticketTypeId", "").trim().to_owned(),
              session_ids: json_str_array(m, "sessionIds"),
            })
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_answers_json(raw : String) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  let parsed = @json.parse(raw) catch { _ => return out }
  parse_answers_from_json(parsed)
}

///|
pub fn parse_answers_from_json(val : Json) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  match val {
    Object(m) =>
      m.each(fn(k, v) {
        match v {
          String(s) => out[k] = s.trim().to_owned()
          Number(n, ..) => out[k] = n.to_string()
          True => out[k] = "true"
          False => out[k] = "false"
          Array(arr) => {
            let parts : Array[String] = []
            for item in arr {
              match item {
                String(s) => {
                  let trimmed = s.trim().to_owned()
                  if trimmed != "" {
                    parts.push(trimmed)
                  }
                }
                _ => ()
              }
            }
            out[k] = parts.join(", ")
          }
          _ => ()
        }
      })
    _ => ()
  }
  out
}

///|
pub fn answers_to_json(answers : Map[String, String]) -> Json {
  let m : Map[String, Json] = Map([])
  answers.each(fn(k, v) { m[k] = Json::string(v) })
  Json::object(m)
}

///|
pub fn parse_winners_json(raw : String) -> Array[LotteryWinner] {
  let out : Array[LotteryWinner] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for item in arr {
        match item {
          Object(m) =>
            out.push({
              registration_id: json_str(m, "registrationId", ""),
              name: json_str(m, "name", ""),
              company: json_str(m, "company", ""),
              department: json_str(m, "department", ""),
              ticket_code: json_str(m, "ticketCode", ""),
              ticket_type_name: json_str(m, "ticketTypeName", ""),
            })
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn LotteryWinner::to_json(self : LotteryWinner) -> Json {
  let m : Map[String, Json] = Map([])
  m["registrationId"] = Json::string(self.registration_id)
  m["name"] = Json::string(self.name)
  m["company"] = Json::string(self.company)
  m["department"] = Json::string(self.department)
  m["ticketCode"] = Json::string(self.ticket_code)
  m["ticketTypeName"] = Json::string(self.ticket_type_name)
  Json::object(m)
}

///|
pub fn winners_to_json(winners : Array[LotteryWinner]) -> Json {
  Json::array(winners.map(fn(w) { w.to_json() }))
}

///|
pub fn TicketTypeRecord::to_json(self : TicketTypeRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["eventId"] = Json::string(self.event_id)
  m["name"] = Json::string(self.name)
  m["priceLabel"] = Json::string(self.price_label)
  m["benefits"] = Json::string(self.benefits)
  m["color"] = Json::string(self.color)
  m["capacity"] = Json::number(self.capacity.to_double())
  m["isActive"] = Json::boolean(self.is_active)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  m["approvedCount"] = Json::number(self.approved_count.to_double())
  m["waitlistedCount"] = Json::number(self.waitlisted_count.to_double())
  m["remainingSpots"] = Json::number(self.remaining_spots.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub fn EventSessionRecord::to_json(self : EventSessionRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["eventId"] = Json::string(self.event_id)
  m["title"] = Json::string(self.title)
  m["timeRange"] = Json::string(self.time_range)
  m["roomOrLink"] = Json::string(self.room_or_link)
  m["speaker"] = Json::string(self.speaker)
  m["description"] = Json::string(self.description)
  m["capacity"] = Json::number(self.capacity.to_double())
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  m["registeredCount"] = Json::number(self.registered_count.to_double())
  m["remainingSpots"] = Json::number(self.remaining_spots.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub fn FeedbackSummary::to_json(self : FeedbackSummary) -> Json {
  let m : Map[String, Json] = Map([])
  m["count"] = Json::number(self.count.to_double())
  m["averageRating"] = Json::number(self.average_rating)
  m["distribution"] = Json::array(
    self.distribution.map(fn(c) { Json::number(c.to_double()) }),
  )
  Json::object(m)
}

///|
pub fn FeedbackRecord::to_json(self : FeedbackRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["eventId"] = Json::string(self.event_id)
  m["registrationId"] = Json::string(self.registration_id)
  m["ticketCode"] = Json::string(self.ticket_code)
  m["attendeeName"] = Json::string(self.attendee_name)
  m["rating"] = Json::number(self.rating.to_double())
  m["comment"] = Json::string(self.comment)
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
}

///|
pub fn ReminderLogRecord::to_json(self : ReminderLogRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["eventId"] = Json::string(self.event_id)
  m["triggerType"] = Json::string(self.trigger_type)
  m["dialogId"] = Json::number(self.dialog_id.to_double())
  m["dialogName"] = Json::string(self.dialog_name)
  m["recipientCount"] = Json::number(self.recipient_count.to_double())
  m["status"] = Json::string(self.status)
  m["messagePreview"] = Json::string(self.message_preview)
  m["errorDetail"] = Json::string(self.error_detail)
  m["triggeredByName"] = Json::string(self.triggered_by_name)
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub fn LotteryDrawRecord::to_json(self : LotteryDrawRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["eventId"] = Json::string(self.event_id)
  m["prizeName"] = Json::string(self.prize_name)
  m["drawCount"] = Json::number(self.draw_count.to_double())
  m["poolMode"] = Json::string(self.pool_mode)
  m["ticketTypeId"] = Json::string(self.ticket_type_id)
  m["excludePrevious"] = Json::boolean(self.exclude_previous)
  m["winners"] = winners_to_json(self.winners)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(m)
}

///|
pub fn WallCheckinItem::to_json(self : WallCheckinItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["company"] = Json::string(self.company)
  m["department"] = Json::string(self.department)
  m["ticketCode"] = Json::string(self.ticket_code)
  m["ticketTypeName"] = Json::string(self.ticket_type_name)
  m["ticketTypeColor"] = Json::string(self.ticket_type_color)
  m["checkedInAt"] = Json::number(self.checked_in_at.to_double())
  Json::object(m)
}

///|
pub fn EventStats::to_json(self : EventStats) -> Json {
  let m : Map[String, Json] = Map([])
  m["total"] = Json::number(self.total.to_double())
  m["approved"] = Json::number(self.approved.to_double())
  m["pending"] = Json::number(self.pending.to_double())
  m["waitlisted"] = Json::number(self.waitlisted.to_double())
  m["rejected"] = Json::number(self.rejected.to_double())
  m["cancelled"] = Json::number(self.cancelled.to_double())
  m["checkedIn"] = Json::number(self.checked_in.to_double())
  m["uncheckedIn"] = Json::number(self.unchecked_in.to_double())
  m["remainingSpots"] = Json::number(self.remaining_spots.to_double())
  m["checkinRate"] = Json::number(self.checkin_rate.to_double())
  Json::object(m)
}

///|
pub fn GlobalKpi::to_json(self : GlobalKpi) -> Json {
  let m : Map[String, Json] = Map([])
  m["totalEvents"] = Json::number(self.total_events.to_double())
  m["activeEvents"] = Json::number(self.active_events.to_double())
  m["totalRegistrations"] = Json::number(self.total_registrations.to_double())
  m["waitlistedCount"] = Json::number(self.waitlisted_count.to_double())
  m["checkedInCount"] = Json::number(self.checked_in_count.to_double())
  m["avgCheckinRate"] = Json::number(self.avg_checkin_rate.to_double())
  Json::object(m)
}

///|
pub fn EventRecord::to_json(
  self : EventRecord,
  stats~ : EventStats? = None,
  my_registration~ : RegistrationRecord? = None,
  ticket_types~ : Array[TicketTypeRecord]? = None,
  sessions~ : Array[EventSessionRecord]? = None,
  feedback_summary~ : FeedbackSummary? = None,
  wall_key~ : String? = None,
) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["slug"] = Json::string(self.slug)
  m["title"] = Json::string(self.title)
  m["description"] = Json::string(self.description)
  m["eventType"] = Json::string(self.event_type)
  m["status"] = Json::string(self.status)
  m["startTime"] = Json::string(self.start_time)
  m["endTime"] = Json::string(self.end_time)
  m["location"] = Json::string(self.location)
  m["onlineUrl"] = Json::string(self.online_url)
  m["coverColor"] = Json::string(self.cover_color)
  m["coverImage"] = Json::string(self.cover_image)
  m["organizerUserid"] = Json::number(self.organizer_userid.to_double())
  m["organizerName"] = Json::string(self.organizer_name)
  m["organizerAvatar"] = Json::string(self.organizer_avatar)
  m["capacity"] = Json::number(self.capacity.to_double())
  m["enableWaitlist"] = Json::boolean(self.enable_waitlist)
  m["requireApproval"] = Json::boolean(self.require_approval)
  m["visibility"] = Json::string(self.visibility)
  m["customFields"] = custom_fields_to_json(self.custom_fields)
  m["reminderHours"] = Json::number(self.reminder_hours.to_double())
  m["reminderDialogId"] = Json::number(self.reminder_dialog_id.to_double())
  m["reminderDialogName"] = Json::string(self.reminder_dialog_name)
  m["remindedAt"] = Json::number(self.reminded_at.to_double())
  m["enableFeedback"] = Json::boolean(self.enable_feedback)
  m["enableCertificate"] = Json::boolean(self.enable_certificate)
  m["certificateIssuer"] = Json::string(self.certificate_issuer)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  if stats is Some(st) {
    m["stats"] = st.to_json()
  }
  if my_registration is Some(reg) {
    m["myRegistration"] = reg.to_json()
  } else {
    m["myRegistration"] = Json::null()
  }
  if ticket_types is Some(tts) {
    m["ticketTypes"] = Json::array(tts.map(fn(tt) { tt.to_json() }))
  }
  if sessions is Some(ses) {
    m["sessions"] = Json::array(ses.map(fn(s) { s.to_json() }))
  }
  if feedback_summary is Some(fs) {
    m["feedbackSummary"] = fs.to_json()
  }
  if wall_key is Some(wk) {
    m["wallKey"] = Json::string(wk)
  }
  Json::object(m)
}

///|
pub fn RegistrationRecord::to_json(self : RegistrationRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["eventId"] = Json::string(self.event_id)
  m["source"] = Json::string(self.source)
  m["userid"] = Json::number(self.userid.to_double())
  m["name"] = Json::string(self.name)
  m["email"] = Json::string(self.email)
  m["phone"] = Json::string(self.phone)
  m["department"] = Json::string(self.department)
  m["company"] = Json::string(self.company)
  m["notes"] = Json::string(self.notes)
  m["answers"] = answers_to_json(self.answers)
  m["ticketTypeId"] = Json::string(self.ticket_type_id)
  m["ticketTypeName"] = Json::string(self.ticket_type_name)
  m["sessionIds"] = str_array_to_json(self.session_ids)
  m["groupCode"] = Json::string(self.group_code)
  m["isCompanion"] = Json::boolean(self.is_companion)
  m["registeredByName"] = Json::string(self.registered_by_name)
  m["status"] = Json::string(self.status)
  m["waitlistPosition"] = Json::number(self.waitlist_position.to_double())
  m["ticketCode"] = Json::string(self.ticket_code)
  m["checkedIn"] = Json::boolean(self.checked_in)
  m["checkedInAt"] = Json::number(self.checked_in_at.to_double())
  m["checkedInBy"] = Json::number(self.checked_in_by.to_double())
  m["checkedInByName"] = Json::string(self.checked_in_by_name)
  m["createdAt"] = Json::number(self.created_at.to_double())
  m["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(m)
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
pub fn make_certificate_number(event : EventRecord, reg : RegistrationRecord) -> String {
  let year = if event.start_time.length() >= 4 {
    event.start_time[:4].to_owned()
  } else {
    "2026"
  }
  let code = reg.ticket_code.replace_all(old="EVT-", new="")
  "CERT-\{year}-\{code}"
}

///|
pub fn compute_wall_key(event_id : String, app_secret : String) -> String {
  let salt = if app_secret.trim().to_owned() != "" {
    app_secret.trim().to_owned()
  } else {
    "events-wall-local-salt"
  }
  let hex = @plugin_kit.sha256_hex(@utf8.encode("\{event_id}:\{salt}:wall"))
  hex[:16].to_owned()
}
