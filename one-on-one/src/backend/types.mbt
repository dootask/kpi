///|
/// Core types, JSON helpers, and serializers for One-on-One backend.

pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "一对一谈话助手"

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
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
pub struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
pub struct AgendaTemplate {
  id : String
  owner_id : Int32
  is_builtin : Bool
  name : String
  name_en : String
  description : String
  description_en : String
  category : String
  items : Array[String]
  created_at : String
  updated_at : String
}

///|
pub struct PairRecord {
  id : String
  manager_id : Int32
  manager_name : String
  member_id : Int32
  member_name : String
  cadence : String
  preferred_weekday : Int32
  preferred_time : String
  default_template_id : String
  status : String
  next_session_date : String
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub struct PairSummary {
  pair : PairRecord
  my_role : String
  partner_id : Int32
  partner_name : String
  session_count : Int32
  open_action_count : Int32
  rolled_action_count : Int32
  last_session_date : String
  latest_session_id : String
  latest_mood_score : Int32?
  latest_workload_level : String
  growth_count : Int32
}

///|
pub struct SessionRecord {
  id : String
  pair_id : String
  session_date : String
  title : String
  status : String
  template_id : String
  summary : String
  checkin_summary : String
  reminded_at : String
  completed_at : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub struct SessionListItem {
  session : SessionRecord
  agenda_count : Int32
  discussed_count : Int32
  open_action_count : Int32
  done_action_count : Int32
  rolled_action_count : Int32
  my_mood_score : Int32?
  my_workload_level : String
  partner_mood_score : Int32?
  partner_workload_level : String
  has_my_private_note : Bool
}

///|
pub struct AgendaItem {
  id : String
  session_id : String
  pair_id : String
  title : String
  notes : String
  discussed : Bool
  author_id : Int32
  author_name : String
  author_role : String
  sort_order : Int32
  source_key : String
  created_at : String
  updated_at : String
}

///|
pub struct ActionItem {
  id : String
  session_id : String
  pair_id : String
  title : String
  owner_id : Int32
  owner_name : String
  due_date : String
  status : String
  rolled_from_session_id : String
  rolled_from_date : String
  rollover_count : Int32
  rolled_to_session_id : String
  task_converted : Bool
  task_title : String
  task_converted_at : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub struct ActionItemWithContext {
  item : ActionItem
  partner_id : Int32
  partner_name : String
  my_role : String
  session_date : String
  session_title : String
}

///|
pub struct PrivateNote {
  id : String
  session_id : String
  pair_id : String
  author_id : Int32
  content : String
  updated_at : String
}

///|
pub struct PulseCheckin {
  id : String
  session_id : String
  pair_id : String
  user_id : Int32
  user_name : String
  user_role : String
  mood_score : Int32
  workload_level : String
  comment : String
  updated_at : String
}

///|
pub struct PulseTrendPoint {
  session_id : String
  session_date : String
  session_title : String
  my_mood_score : Int32?
  my_workload_level : String
  partner_mood_score : Int32?
  partner_workload_level : String
  avg_mood_score : Double?
}

///|
pub struct GrowthRecord {
  id : String
  pair_id : String
  session_id : String
  record_date : String
  category : String
  title : String
  description : String
  author_id : Int32
  author_name : String
  created_at : String
  updated_at : String
}

///|
pub struct DashboardKpi {
  active_pair_count : Int32
  as_manager_count : Int32
  as_member_count : Int32
  open_action_count : Int32
  my_open_action_count : Int32
  rolled_action_count : Int32
  upcoming_session_count : Int32
  avg_mood_score : Double?
  total_growth_count : Int32
}

///|
pub struct SessionCheckin {
  id : String
  session_id : String
  pair_id : String
  questions : Array[String]
  answers : Array[String]
  responder_id : Int32
  responder_name : String
  submitted_at : String
  synced_agenda_ids : Array[String]
  reminded_at : String
  updated_at : String
}

///|
pub struct SearchHit {
  id : String
  scope : String
  sub_type : String
  pair_id : String
  partner_id : Int32
  partner_name : String
  my_role : String
  session_id : String
  session_date : String
  session_title : String
  title : String
  snippet : String
  badge : String
  is_private : Bool
}

///|
pub struct SearchCounts {
  all : Int32
  agenda : Int32
  action : Int32
  growth : Int32
  private_count : Int32
}

///|
pub struct SearchResultPayload {
  query : String
  scope : String
  total : Int32
  counts : SearchCounts
  results : Array[SearchHit]
}

///|
pub struct TeamMemberPulsePoint {
  session_id : String
  session_date : String
  mood_score : Int32
  workload_level : String
}

///|
pub struct TeamMemberHealth {
  pair_id : String
  member_id : Int32
  member_name : String
  cadence : String
  preferred_weekday : Int32
  preferred_time : String
  next_session_date : String
  last_session_date : String
  latest_session_id : String
  days_since_last_session : Int32?
  session_count : Int32
  open_action_count : Int32
  rolled_action_count : Int32
  latest_mood_score : Int32?
  latest_workload_level : String
  overdue_21d : Bool
  consecutive_overload : Bool
  low_mood_risk : Bool
  risk_level : String
  risk_reasons : Array[String]
  recent_pulses : Array[TeamMemberPulsePoint]
}

///|
pub struct TeamHealthSummary {
  direct_report_count : Int32
  at_risk_count : Int32
  overdue_count : Int32
  overload_count : Int32
  low_mood_count : Int32
  total_rolled_actions : Int32
  avg_team_mood : Double?
}

///|
pub struct TeamHealthPayload {
  summary : TeamHealthSummary
  members : Array[TeamMemberHealth]
}

///|
pub struct ReviewSessionHighlight {
  session_id : String
  session_date : String
  title : String
  status : String
  summary : String
  agenda_count : Int32
  discussed_count : Int32
  completed_action_count : Int32
  open_action_count : Int32
}

///|
pub struct WorkloadDistribution {
  light : Int32
  balanced : Int32
  heavy : Int32
  overloaded : Int32
}

///|
pub struct ReviewReportPayload {
  pair : PairSummary
  from_date : String
  to_date : String
  generated_at : String
  session_count : Int32
  completed_session_count : Int32
  total_action_count : Int32
  completed_action_count : Int32
  open_action_count : Int32
  completion_rate : Int32
  avg_mood_score : Double?
  workload_distribution : WorkloadDistribution
  pulse_trend : Array[PulseTrendPoint]
  growth_records : Array[GrowthRecord]
  session_highlights : Array[ReviewSessionHighlight]
  markdown : String
}

///|
pub struct ActionFilterCounts {
  all : Int32
  mine : Int32
  partner : Int32
  rolled : Int32
  overdue : Int32
}

///|
pub fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => fallback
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
pub fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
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
        Some(@string.parse_int(trimmed) catch { _ => return None })
      }
    }
    _ => None
  }
}

///|
pub fn json_opt_bool(m : Map[String, Json], key : String) -> Bool? {
  match m.get(key) {
    Some(True) => Some(true)
    Some(False) => Some(false)
    Some(Number(n, ..)) => Some(n != 0.0)
    Some(String(s)) => {
      let lower = s.trim().to_owned().to_lower()
      if lower == "true" || lower == "1" {
        Some(true)
      } else if lower == "false" || lower == "0" {
        Some(false)
      } else {
        None
      }
    }
    _ => None
  }
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for it in items {
        if it is String(s) {
          let trimmed = s.trim().to_owned()
          if trimmed != "" {
            out.push(trimmed)
          }
        }
      }
    _ => ()
  }
  out
}

///|
pub fn AgendaTemplate::to_json(self : AgendaTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["isBuiltin"] = Json::boolean(self.is_builtin)
  obj["name"] = Json::string(self.name)
  obj["nameEn"] = Json::string(self.name_en)
  obj["description"] = Json::string(self.description)
  obj["descriptionEn"] = Json::string(self.description_en)
  obj["category"] = Json::string(self.category)
  obj["items"] = Json::array(self.items.map(fn(s) { Json::string(s) }))
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn PairRecord::to_json(self : PairRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["managerId"] = Json::number(self.manager_id.to_double())
  obj["managerName"] = Json::string(self.manager_name)
  obj["memberId"] = Json::number(self.member_id.to_double())
  obj["memberName"] = Json::string(self.member_name)
  obj["cadence"] = Json::string(self.cadence)
  obj["preferredWeekday"] = Json::number(self.preferred_weekday.to_double())
  obj["preferredTime"] = Json::string(self.preferred_time)
  obj["defaultTemplateId"] = Json::string(self.default_template_id)
  obj["status"] = Json::string(self.status)
  obj["nextSessionDate"] = Json::string(self.next_session_date)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn PairSummary::to_json(self : PairSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.pair.id)
  obj["managerId"] = Json::number(self.pair.manager_id.to_double())
  obj["managerName"] = Json::string(self.pair.manager_name)
  obj["memberId"] = Json::number(self.pair.member_id.to_double())
  obj["memberName"] = Json::string(self.pair.member_name)
  obj["cadence"] = Json::string(self.pair.cadence)
  obj["preferredWeekday"] = Json::number(self.pair.preferred_weekday.to_double())
  obj["preferredTime"] = Json::string(self.pair.preferred_time)
  obj["defaultTemplateId"] = Json::string(self.pair.default_template_id)
  obj["status"] = Json::string(self.pair.status)
  obj["nextSessionDate"] = Json::string(self.pair.next_session_date)
  obj["notes"] = Json::string(self.pair.notes)
  obj["createdBy"] = Json::number(self.pair.created_by.to_double())
  obj["createdAt"] = Json::string(self.pair.created_at)
  obj["updatedAt"] = Json::string(self.pair.updated_at)
  obj["myRole"] = Json::string(self.my_role)
  obj["partnerId"] = Json::number(self.partner_id.to_double())
  obj["partnerName"] = Json::string(self.partner_name)
  obj["sessionCount"] = Json::number(self.session_count.to_double())
  obj["openActionCount"] = Json::number(self.open_action_count.to_double())
  obj["rolledActionCount"] = Json::number(self.rolled_action_count.to_double())
  obj["lastSessionDate"] = Json::string(self.last_session_date)
  obj["latestSessionId"] = Json::string(self.latest_session_id)
  obj["latestMoodScore"] = match self.latest_mood_score {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["latestWorkloadLevel"] = Json::string(self.latest_workload_level)
  obj["growthCount"] = Json::number(self.growth_count.to_double())
  Json::object(obj)
}

///|
pub fn SessionRecord::to_json(self : SessionRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["pairId"] = Json::string(self.pair_id)
  obj["sessionDate"] = Json::string(self.session_date)
  obj["title"] = Json::string(self.title)
  obj["status"] = Json::string(self.status)
  obj["templateId"] = Json::string(self.template_id)
  obj["summary"] = Json::string(self.summary)
  obj["checkinSummary"] = Json::string(self.checkin_summary)
  obj["remindedAt"] = Json::string(self.reminded_at)
  obj["completedAt"] = Json::string(self.completed_at)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn SessionListItem::to_json(self : SessionListItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.session.id)
  obj["pairId"] = Json::string(self.session.pair_id)
  obj["sessionDate"] = Json::string(self.session.session_date)
  obj["title"] = Json::string(self.session.title)
  obj["status"] = Json::string(self.session.status)
  obj["templateId"] = Json::string(self.session.template_id)
  obj["summary"] = Json::string(self.session.summary)
  obj["checkinSummary"] = Json::string(self.session.checkin_summary)
  obj["remindedAt"] = Json::string(self.session.reminded_at)
  obj["completedAt"] = Json::string(self.session.completed_at)
  obj["createdBy"] = Json::number(self.session.created_by.to_double())
  obj["createdAt"] = Json::string(self.session.created_at)
  obj["updatedAt"] = Json::string(self.session.updated_at)
  obj["agendaCount"] = Json::number(self.agenda_count.to_double())
  obj["discussedCount"] = Json::number(self.discussed_count.to_double())
  obj["openActionCount"] = Json::number(self.open_action_count.to_double())
  obj["doneActionCount"] = Json::number(self.done_action_count.to_double())
  obj["rolledActionCount"] = Json::number(self.rolled_action_count.to_double())
  obj["myMoodScore"] = match self.my_mood_score {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["myWorkloadLevel"] = Json::string(self.my_workload_level)
  obj["partnerMoodScore"] = match self.partner_mood_score {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["partnerWorkloadLevel"] = Json::string(self.partner_workload_level)
  obj["hasMyPrivateNote"] = Json::boolean(self.has_my_private_note)
  Json::object(obj)
}

///|
pub fn AgendaItem::to_json(self : AgendaItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sessionId"] = Json::string(self.session_id)
  obj["pairId"] = Json::string(self.pair_id)
  obj["title"] = Json::string(self.title)
  obj["notes"] = Json::string(self.notes)
  obj["discussed"] = Json::boolean(self.discussed)
  obj["authorId"] = Json::number(self.author_id.to_double())
  obj["authorName"] = Json::string(self.author_name)
  obj["authorRole"] = Json::string(self.author_role)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["sourceKey"] = Json::string(self.source_key)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn ActionItem::to_json(self : ActionItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sessionId"] = Json::string(self.session_id)
  obj["pairId"] = Json::string(self.pair_id)
  obj["title"] = Json::string(self.title)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["dueDate"] = Json::string(self.due_date)
  obj["status"] = Json::string(self.status)
  obj["rolledFromSessionId"] = Json::string(self.rolled_from_session_id)
  obj["rolledFromDate"] = Json::string(self.rolled_from_date)
  obj["rolloverCount"] = Json::number(self.rollover_count.to_double())
  obj["rolledToSessionId"] = Json::string(self.rolled_to_session_id)
  obj["taskConverted"] = Json::boolean(self.task_converted)
  obj["taskTitle"] = Json::string(self.task_title)
  obj["taskConvertedAt"] = Json::string(self.task_converted_at)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn ActionItemWithContext::to_json(self : ActionItemWithContext) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.item.id)
  obj["sessionId"] = Json::string(self.item.session_id)
  obj["pairId"] = Json::string(self.item.pair_id)
  obj["title"] = Json::string(self.item.title)
  obj["ownerId"] = Json::number(self.item.owner_id.to_double())
  obj["ownerName"] = Json::string(self.item.owner_name)
  obj["dueDate"] = Json::string(self.item.due_date)
  obj["status"] = Json::string(self.item.status)
  obj["rolledFromSessionId"] = Json::string(self.item.rolled_from_session_id)
  obj["rolledFromDate"] = Json::string(self.item.rolled_from_date)
  obj["rolloverCount"] = Json::number(self.item.rollover_count.to_double())
  obj["rolledToSessionId"] = Json::string(self.item.rolled_to_session_id)
  obj["taskConverted"] = Json::boolean(self.item.task_converted)
  obj["taskTitle"] = Json::string(self.item.task_title)
  obj["taskConvertedAt"] = Json::string(self.item.task_converted_at)
  obj["createdBy"] = Json::number(self.item.created_by.to_double())
  obj["createdAt"] = Json::string(self.item.created_at)
  obj["updatedAt"] = Json::string(self.item.updated_at)
  obj["partnerId"] = Json::number(self.partner_id.to_double())
  obj["partnerName"] = Json::string(self.partner_name)
  obj["myRole"] = Json::string(self.my_role)
  obj["sessionDate"] = Json::string(self.session_date)
  obj["sessionTitle"] = Json::string(self.session_title)
  Json::object(obj)
}

///|
pub fn PrivateNote::to_json(self : PrivateNote) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sessionId"] = Json::string(self.session_id)
  obj["pairId"] = Json::string(self.pair_id)
  obj["authorId"] = Json::number(self.author_id.to_double())
  obj["content"] = Json::string(self.content)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn PulseCheckin::to_json(self : PulseCheckin) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sessionId"] = Json::string(self.session_id)
  obj["pairId"] = Json::string(self.pair_id)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["userRole"] = Json::string(self.user_role)
  obj["moodScore"] = Json::number(self.mood_score.to_double())
  obj["workloadLevel"] = Json::string(self.workload_level)
  obj["comment"] = Json::string(self.comment)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn PulseTrendPoint::to_json(self : PulseTrendPoint) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["sessionId"] = Json::string(self.session_id)
  obj["sessionDate"] = Json::string(self.session_date)
  obj["sessionTitle"] = Json::string(self.session_title)
  obj["myMoodScore"] = match self.my_mood_score {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["myWorkloadLevel"] = Json::string(self.my_workload_level)
  obj["partnerMoodScore"] = match self.partner_mood_score {
    Some(v) => Json::number(v.to_double())
    None => Json::null()
  }
  obj["partnerWorkloadLevel"] = Json::string(self.partner_workload_level)
  obj["avgMoodScore"] = match self.avg_mood_score {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  Json::object(obj)
}

///|
pub fn GrowthRecord::to_json(self : GrowthRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["pairId"] = Json::string(self.pair_id)
  obj["sessionId"] = Json::string(self.session_id)
  obj["recordDate"] = Json::string(self.record_date)
  obj["category"] = Json::string(self.category)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["authorId"] = Json::number(self.author_id.to_double())
  obj["authorName"] = Json::string(self.author_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn DashboardKpi::to_json(self : DashboardKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["activePairCount"] = Json::number(self.active_pair_count.to_double())
  obj["asManagerCount"] = Json::number(self.as_manager_count.to_double())
  obj["asMemberCount"] = Json::number(self.as_member_count.to_double())
  obj["openActionCount"] = Json::number(self.open_action_count.to_double())
  obj["myOpenActionCount"] = Json::number(self.my_open_action_count.to_double())
  obj["rolledActionCount"] = Json::number(self.rolled_action_count.to_double())
  obj["upcomingSessionCount"] = Json::number(
    self.upcoming_session_count.to_double(),
  )
  obj["avgMoodScore"] = match self.avg_mood_score {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["totalGrowthCount"] = Json::number(self.total_growth_count.to_double())
  Json::object(obj)
}

///|
pub fn json_raw_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for it in items {
        if it is String(s) {
          out.push(s.trim().to_owned())
        } else {
          out.push("")
        }
      }
    _ => ()
  }
  out
}

///|
pub fn SessionCheckin::to_json(self : SessionCheckin) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["sessionId"] = Json::string(self.session_id)
  obj["pairId"] = Json::string(self.pair_id)
  obj["questions"] = Json::array(self.questions.map(fn(s) { Json::string(s) }))
  obj["answers"] = Json::array(self.answers.map(fn(s) { Json::string(s) }))
  obj["responderId"] = Json::number(self.responder_id.to_double())
  obj["responderName"] = Json::string(self.responder_name)
  obj["submittedAt"] = Json::string(self.submitted_at)
  obj["syncedAgendaIds"] = Json::array(
    self.synced_agenda_ids.map(fn(s) { Json::string(s) }),
  )
  obj["remindedAt"] = Json::string(self.reminded_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn SearchHit::to_json(self : SearchHit) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["scope"] = Json::string(self.scope)
  obj["subType"] = Json::string(self.sub_type)
  obj["pairId"] = Json::string(self.pair_id)
  obj["partnerId"] = Json::number(self.partner_id.to_double())
  obj["partnerName"] = Json::string(self.partner_name)
  obj["myRole"] = Json::string(self.my_role)
  obj["sessionId"] = Json::string(self.session_id)
  obj["sessionDate"] = Json::string(self.session_date)
  obj["sessionTitle"] = Json::string(self.session_title)
  obj["title"] = Json::string(self.title)
  obj["snippet"] = Json::string(self.snippet)
  obj["badge"] = Json::string(self.badge)
  obj["isPrivate"] = Json::boolean(self.is_private)
  Json::object(obj)
}

///|
pub fn SearchCounts::to_json(self : SearchCounts) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["all"] = Json::number(self.all.to_double())
  obj["agenda"] = Json::number(self.agenda.to_double())
  obj["action"] = Json::number(self.action.to_double())
  obj["growth"] = Json::number(self.growth.to_double())
  obj["private"] = Json::number(self.private_count.to_double())
  Json::object(obj)
}

///|
pub fn SearchResultPayload::to_json(self : SearchResultPayload) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["query"] = Json::string(self.query)
  obj["scope"] = Json::string(self.scope)
  obj["total"] = Json::number(self.total.to_double())
  obj["counts"] = self.counts.to_json()
  obj["results"] = Json::array(self.results.map(fn(h) { h.to_json() }))
  Json::object(obj)
}

///|
pub fn TeamMemberPulsePoint::to_json(self : TeamMemberPulsePoint) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["sessionId"] = Json::string(self.session_id)
  obj["sessionDate"] = Json::string(self.session_date)
  obj["moodScore"] = Json::number(self.mood_score.to_double())
  obj["workloadLevel"] = Json::string(self.workload_level)
  Json::object(obj)
}

///|
pub fn TeamMemberHealth::to_json(self : TeamMemberHealth) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["pairId"] = Json::string(self.pair_id)
  obj["memberId"] = Json::number(self.member_id.to_double())
  obj["memberName"] = Json::string(self.member_name)
  obj["cadence"] = Json::string(self.cadence)
  obj["preferredWeekday"] = Json::number(self.preferred_weekday.to_double())
  obj["preferredTime"] = Json::string(self.preferred_time)
  obj["nextSessionDate"] = Json::string(self.next_session_date)
  obj["lastSessionDate"] = Json::string(self.last_session_date)
  obj["latestSessionId"] = Json::string(self.latest_session_id)
  obj["daysSinceLastSession"] = match self.days_since_last_session {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["sessionCount"] = Json::number(self.session_count.to_double())
  obj["openActionCount"] = Json::number(self.open_action_count.to_double())
  obj["rolledActionCount"] = Json::number(self.rolled_action_count.to_double())
  obj["latestMoodScore"] = match self.latest_mood_score {
    Some(m) => Json::number(m.to_double())
    None => Json::null()
  }
  obj["latestWorkloadLevel"] = Json::string(self.latest_workload_level)
  obj["overdue21d"] = Json::boolean(self.overdue_21d)
  obj["consecutiveOverload"] = Json::boolean(self.consecutive_overload)
  obj["lowMoodRisk"] = Json::boolean(self.low_mood_risk)
  obj["riskLevel"] = Json::string(self.risk_level)
  obj["riskReasons"] = Json::array(
    self.risk_reasons.map(fn(r) { Json::string(r) }),
  )
  obj["recentPulses"] = Json::array(
    self.recent_pulses.map(fn(p) { p.to_json() }),
  )
  Json::object(obj)
}

///|
pub fn TeamHealthSummary::to_json(self : TeamHealthSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["directReportCount"] = Json::number(self.direct_report_count.to_double())
  obj["atRiskCount"] = Json::number(self.at_risk_count.to_double())
  obj["overdueCount"] = Json::number(self.overdue_count.to_double())
  obj["overloadCount"] = Json::number(self.overload_count.to_double())
  obj["lowMoodCount"] = Json::number(self.low_mood_count.to_double())
  obj["totalRolledActions"] = Json::number(
    self.total_rolled_actions.to_double(),
  )
  obj["avgTeamMood"] = match self.avg_team_mood {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  Json::object(obj)
}

///|
pub fn TeamHealthPayload::to_json(self : TeamHealthPayload) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["summary"] = self.summary.to_json()
  obj["members"] = Json::array(self.members.map(fn(m) { m.to_json() }))
  Json::object(obj)
}

///|
pub fn ReviewSessionHighlight::to_json(self : ReviewSessionHighlight) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["sessionId"] = Json::string(self.session_id)
  obj["sessionDate"] = Json::string(self.session_date)
  obj["title"] = Json::string(self.title)
  obj["status"] = Json::string(self.status)
  obj["summary"] = Json::string(self.summary)
  obj["agendaCount"] = Json::number(self.agenda_count.to_double())
  obj["discussedCount"] = Json::number(self.discussed_count.to_double())
  obj["completedActionCount"] = Json::number(
    self.completed_action_count.to_double(),
  )
  obj["openActionCount"] = Json::number(self.open_action_count.to_double())
  Json::object(obj)
}

///|
pub fn WorkloadDistribution::to_json(self : WorkloadDistribution) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["light"] = Json::number(self.light.to_double())
  obj["balanced"] = Json::number(self.balanced.to_double())
  obj["heavy"] = Json::number(self.heavy.to_double())
  obj["overloaded"] = Json::number(self.overloaded.to_double())
  Json::object(obj)
}

///|
pub fn ReviewReportPayload::to_json(self : ReviewReportPayload) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["pair"] = self.pair.to_json()
  obj["fromDate"] = Json::string(self.from_date)
  obj["toDate"] = Json::string(self.to_date)
  obj["generatedAt"] = Json::string(self.generated_at)
  obj["sessionCount"] = Json::number(self.session_count.to_double())
  obj["completedSessionCount"] = Json::number(
    self.completed_session_count.to_double(),
  )
  obj["totalActionCount"] = Json::number(self.total_action_count.to_double())
  obj["completedActionCount"] = Json::number(
    self.completed_action_count.to_double(),
  )
  obj["openActionCount"] = Json::number(self.open_action_count.to_double())
  obj["completionRate"] = Json::number(self.completion_rate.to_double())
  obj["avgMoodScore"] = match self.avg_mood_score {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["workloadDistribution"] = self.workload_distribution.to_json()
  obj["pulseTrend"] = Json::array(self.pulse_trend.map(fn(p) { p.to_json() }))
  obj["growthRecords"] = Json::array(
    self.growth_records.map(fn(g) { g.to_json() }),
  )
  obj["sessionHighlights"] = Json::array(
    self.session_highlights.map(fn(s) { s.to_json() }),
  )
  obj["markdown"] = Json::string(self.markdown)
  Json::object(obj)
}

///|
pub fn ActionFilterCounts::to_json(self : ActionFilterCounts) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["all"] = Json::number(self.all.to_double())
  obj["mine"] = Json::number(self.mine.to_double())
  obj["partner"] = Json::number(self.partner.to_double())
  obj["rolled"] = Json::number(self.rolled.to_double())
  obj["overdue"] = Json::number(self.overdue.to_double())
  Json::object(obj)
}
