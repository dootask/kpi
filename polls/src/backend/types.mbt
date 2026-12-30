///|
/// Core types, constants, and JSON codecs for the Polls & Scheduling backend.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const MIN_ANON_DEPT_SAMPLE : Int32 = 2

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  version : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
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
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
pub(all) struct PollOption {
  id : String
  poll_id : String
  label : String
  description : String
  slot_date : String // YYYY-MM-DD for schedule polls
  start_time : String // HH:mm for schedule polls
  end_time : String // HH:mm for schedule polls
  sort_order : Int32
  added_by : Int32
  added_by_name : String
}

///|
pub fn PollOption::to_json(self : PollOption) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["label"] = Json::string(self.label)
  obj["description"] = Json::string(self.description)
  obj["slotDate"] = Json::string(self.slot_date)
  obj["startTime"] = Json::string(self.start_time)
  obj["endTime"] = Json::string(self.end_time)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["addedBy"] = Json::number(self.added_by.to_double())
  obj["addedByName"] = Json::string(self.added_by_name)
  Json::object(obj)
}

///|
pub(all) struct PollRecord {
  id : String
  title : String
  description : String
  poll_type : String // "schedule" | "single" | "multiple" | "ranked"
  status : String // "open" | "closed"
  anonymous : Bool
  result_visibility : String // "always" | "after_vote" | "after_close"
  allow_change_vote : Bool
  allow_add_option : Bool
  min_choices : Int32
  max_choices : Int32
  deadline_at : String // ISO-8601 UTC or ""
  confirmed_option_id : String
  confirmed_at : String
  public_enabled : Bool
  public_mode : String // "vote" | "view"
  share_token : String
  target_user_ids : Array[Int32]
  created_by : Int32
  created_by_name : String
  created_by_avatar : String
  created_at : Int64
  updated_at : Int64
}

///|
pub(all) struct VoteRecord {
  id : String
  poll_id : String
  voter_key : String // "u:<userid>" or "g:<hash>"
  voter_type : String // "user" | "guest"
  user_id : Int32
  voter_name : String
  voter_avatar : String
  department_name : String
  client_fingerprint : String
  selected_option_ids : Array[String] // single / multiple
  ranked_option_ids : Array[String] // ranked (ordered 1st..Nth)
  schedule_choices : Map[String, String] // option_id -> "available" | "maybe" | "unavailable"
  note : String
  created_at : Int64
  updated_at : Int64
}

///|
pub fn VoteRecord::to_my_vote_json(self : VoteRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["voterType"] = Json::string(self.voter_type)
  obj["voterName"] = Json::string(self.voter_name)
  obj["departmentName"] = Json::string(self.department_name)
  obj["selectedOptionIds"] = Json::array(
    self.selected_option_ids.map(s => Json::string(s)),
  )
  obj["rankedOptionIds"] = Json::array(
    self.ranked_option_ids.map(s => Json::string(s)),
  )
  let sched : Map[String, Json] = Map([])
  self.schedule_choices.each((k, v) => sched[k] = Json::string(v))
  obj["scheduleChoices"] = Json::object(sched)
  obj["note"] = Json::string(self.note)
  obj["updatedAt"] = Json::string(@plugin_kit.format_iso_ms(self.updated_at))
  Json::object(obj)
}

///|
pub(all) struct VoterDisplay {
  user_id : Int32
  voter_type : String
  name : String
  avatar : String
  choice : String // for schedule: "available"|"maybe"|"unavailable", for ranked: "#1"
  note : String
  updated_at : Int64
}

///|
pub fn VoterDisplay::to_json(self : VoterDisplay) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["voterType"] = Json::string(self.voter_type)
  obj["name"] = Json::string(self.name)
  obj["avatar"] = Json::string(self.avatar)
  obj["choice"] = Json::string(self.choice)
  obj["note"] = Json::string(self.note)
  obj["updatedAt"] = Json::string(@plugin_kit.format_iso_ms(self.updated_at))
  Json::object(obj)
}

///|
pub(all) struct OptionStat {
  option_id : String
  vote_count : Int32
  percentage : Double
  // Schedule stats
  available_count : Int32
  maybe_count : Int32
  unavailable_count : Int32
  schedule_score : Int32
  is_recommended : Bool
  // Ranked (Borda) stats
  borda_score : Int32
  first_choice_count : Int32
  rank_count : Int32
  avg_rank : Double
  rank_position : Int32
  // Voter display entries (strictly empty when anonymous == true)
  voters : Array[VoterDisplay]
}

///|
pub fn OptionStat::to_json(self : OptionStat) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["optionId"] = Json::string(self.option_id)
  obj["voteCount"] = Json::number(self.vote_count.to_double())
  obj["percentage"] = Json::number(self.percentage)
  obj["availableCount"] = Json::number(self.available_count.to_double())
  obj["maybeCount"] = Json::number(self.maybe_count.to_double())
  obj["unavailableCount"] = Json::number(self.unavailable_count.to_double())
  obj["scheduleScore"] = Json::number(self.schedule_score.to_double())
  obj["isRecommended"] = Json::boolean(self.is_recommended)
  obj["bordaScore"] = Json::number(self.borda_score.to_double())
  obj["firstChoiceCount"] = Json::number(self.first_choice_count.to_double())
  obj["rankCount"] = Json::number(self.rank_count.to_double())
  obj["avgRank"] = Json::number(self.avg_rank)
  obj["rankPosition"] = Json::number(self.rank_position.to_double())
  obj["voters"] = Json::array(self.voters.map(v => v.to_json()))
  Json::object(obj)
}

///|
pub(all) struct ParticipantRow {
  voter_id : String // anonymized label id or "u:123"
  user_id : Int32 // 0 when anonymous or guest
  voter_type : String // "user" | "guest" | "anonymous"
  name : String
  avatar : String // "" when anonymous
  department_name : String // "" when anonymous
  selected_option_ids : Array[String]
  ranked_option_ids : Array[String]
  schedule_choices : Map[String, String]
  note : String
  updated_at : Int64
}

///|
pub fn ParticipantRow::to_json(self : ParticipantRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["voterId"] = Json::string(self.voter_id)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["voterType"] = Json::string(self.voter_type)
  obj["name"] = Json::string(self.name)
  obj["avatar"] = Json::string(self.avatar)
  obj["departmentName"] = Json::string(self.department_name)
  obj["selectedOptionIds"] = Json::array(
    self.selected_option_ids.map(s => Json::string(s)),
  )
  obj["rankedOptionIds"] = Json::array(
    self.ranked_option_ids.map(s => Json::string(s)),
  )
  let sched : Map[String, Json] = Map([])
  self.schedule_choices.each((k, v) => sched[k] = Json::string(v))
  obj["scheduleChoices"] = Json::object(sched)
  obj["note"] = Json::string(self.note)
  obj["updatedAt"] = Json::string(@plugin_kit.format_iso_ms(self.updated_at))
  Json::object(obj)
}

///|
pub(all) struct DepartmentStatRow {
  department : String
  voter_count : Int32
  suppressed : Bool
  option_counts : Map[String, Int32]
}

///|
pub fn DepartmentStatRow::to_json(self : DepartmentStatRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["department"] = Json::string(self.department)
  obj["voterCount"] = Json::number(self.voter_count.to_double())
  obj["suppressed"] = Json::boolean(self.suppressed)
  let oc : Map[String, Json] = Map([])
  self.option_counts.each((k, v) => oc[k] = Json::number(v.to_double()))
  obj["optionCounts"] = Json::object(oc)
  Json::object(obj)
}

///|
pub(all) struct ParticipationSummary {
  target_count : Int32
  voted_target_count : Int32
  pending_target_count : Int32
  completion_rate : Double
  voted_target_user_ids : Array[Int32]
  pending_target_user_ids : Array[Int32]
}

///|
pub fn ParticipationSummary::to_json(self : ParticipationSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["targetCount"] = Json::number(self.target_count.to_double())
  obj["votedTargetCount"] = Json::number(self.voted_target_count.to_double())
  obj["pendingTargetCount"] = Json::number(self.pending_target_count.to_double())
  obj["completionRate"] = Json::number(self.completion_rate)
  obj["votedTargetUserIds"] = Json::array(
    self.voted_target_user_ids.map(id => Json::number(id.to_double())),
  )
  obj["pendingTargetUserIds"] = Json::array(
    self.pending_target_user_ids.map(id => Json::number(id.to_double())),
  )
  Json::object(obj)
}

///|
pub(all) struct PollStats {
  total_voters : Int32
  results_visible : Bool
  results_hidden_reason : String // "" | "after_vote" | "after_close"
  recommended_option_ids : Array[String]
  option_stats : Array[OptionStat]
  participants : Array[ParticipantRow]
  department_breakdown : Array[DepartmentStatRow]
  participation : ParticipationSummary
}

///|
pub fn PollStats::to_json(self : PollStats) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["totalVoters"] = Json::number(self.total_voters.to_double())
  obj["resultsVisible"] = Json::boolean(self.results_visible)
  obj["resultsHiddenReason"] = Json::string(self.results_hidden_reason)
  obj["recommendedOptionIds"] = Json::array(
    self.recommended_option_ids.map(s => Json::string(s)),
  )
  obj["optionStats"] = Json::array(self.option_stats.map(s => s.to_json()))
  obj["participants"] = Json::array(self.participants.map(p => p.to_json()))
  obj["departmentBreakdown"] = Json::array(
    self.department_breakdown.map(d => d.to_json()),
  )
  obj["participation"] = self.participation.to_json()
  Json::object(obj)
}

///|
pub(all) struct DialogLite {
  id : Int32
  name : String
  dtype : String
  people : Int32
}

///|
pub fn DialogLite::to_json(self : DialogLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["type"] = Json::string(self.dtype)
  obj["people"] = Json::number(self.people.to_double())
  Json::object(obj)
}

///|
pub(all) struct OptionInput {
  id : String
  label : String
  description : String
  slot_date : String
  start_time : String
  end_time : String
}

///|
pub fn OptionInput::to_json(self : OptionInput) -> Json {
  let obj : Map[String, Json] = Map([])
  if self.id != "" {
    obj["id"] = Json::string(self.id)
  }
  obj["label"] = Json::string(self.label)
  obj["description"] = Json::string(self.description)
  obj["slotDate"] = Json::string(self.slot_date)
  obj["startTime"] = Json::string(self.start_time)
  obj["endTime"] = Json::string(self.end_time)
  Json::object(obj)
}

///|
pub(all) struct PollTemplate {
  id : String
  name : String
  description : String
  poll_type : String
  anonymous : Bool
  result_visibility : String
  allow_change_vote : Bool
  allow_add_option : Bool
  min_choices : Int32
  max_choices : Int32
  options : Array[OptionInput]
  builtin : Bool
  created_by : Int32
  created_by_name : String
  created_at : Int64
}

///|
pub fn PollTemplate::to_json(self : PollTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["pollType"] = Json::string(self.poll_type)
  obj["anonymous"] = Json::boolean(self.anonymous)
  obj["resultVisibility"] = Json::string(self.result_visibility)
  obj["allowChangeVote"] = Json::boolean(self.allow_change_vote)
  obj["allowAddOption"] = Json::boolean(self.allow_add_option)
  obj["minChoices"] = Json::number(self.min_choices.to_double())
  obj["maxChoices"] = Json::number(self.max_choices.to_double())
  obj["options"] = Json::array(self.options.map(o => o.to_json()))
  obj["builtin"] = Json::boolean(self.builtin)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(@plugin_kit.format_iso_ms(self.created_at))
  Json::object(obj)
}

///|
pub(all) struct PollCreateInput {
  title : String
  description : String
  poll_type : String
  anonymous : Bool
  result_visibility : String
  allow_change_vote : Bool
  allow_add_option : Bool
  min_choices : Int32
  max_choices : Int32
  deadline_at : String
  public_enabled : Bool
  public_mode : String
  target_user_ids : Array[Int32]
  options : Array[OptionInput]
}

///|
pub(all) struct VoteInput {
  selected_option_ids : Array[String]
  ranked_option_ids : Array[String]
  schedule_choices : Map[String, String]
  note : String
}

///|
// ---- JSON helper functions ----

///|
fn json_str(m : Map[String, Json], key : String, fallback : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => fallback
  }
}

///|
fn json_int(m : Map[String, Json], key : String, fallback : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
fn json_bool(m : Map[String, Json], key : String, fallback : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      if low == "true" || low == "1" {
        true
      } else if low == "false" || low == "0" {
        false
      } else {
        fallback
      }
    }
    _ => fallback
  }
}

///|
fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
        if item is String(s) {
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
fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 && !out.contains(v) {
              out.push(v)
            }
          }
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
            if v > 0 && !out.contains(v) {
              out.push(v)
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
fn json_str_map(m : Map[String, Json], key : String) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  match m.get(key) {
    Some(Object(obj)) =>
      obj.each((k, v) => if v is String(s) { out[k] = s.trim().to_owned() })
    _ => ()
  }
  out
}

///|
fn parse_str_array_json(raw : String) -> Array[String] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[String] = []
  if parsed is Array(arr) {
    for item in arr {
      if item is String(s) {
        out.push(s)
      }
    }
  }
  out
}

///|
fn parse_int_array_json(raw : String) -> Array[Int32] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[Int32] = []
  if parsed is Array(arr) {
    for item in arr {
      match item {
        Number(n, ..) => {
          let v = n.to_int()
          if v > 0 && !out.contains(v) {
            out.push(v)
          }
        }
        _ => ()
      }
    }
  }
  out
}

///|
fn parse_str_map_json(raw : String) -> Map[String, String] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "{}" {
    return Map([])
  }
  let parsed = @json.parse(trimmed) catch { _ => return Map([]) }
  let out : Map[String, String] = Map([])
  if parsed is Object(obj) {
    obj.each((k, v) => if v is String(s) { out[k] = s })
  }
  out
}

///|
fn parse_option_inputs_json(raw : String) -> Array[OptionInput] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[OptionInput] = []
  if parsed is Array(arr) {
    for item in arr {
      if item is Object(m) {
        out.push({
          id: json_str(m, "id", ""),
          label: json_str(m, "label", ""),
          description: json_str(m, "description", ""),
          slot_date: json_str(m, "slotDate", ""),
          start_time: json_str(m, "startTime", ""),
          end_time: json_str(m, "endTime", ""),
        })
      }
    }
  }
  out
}

///|
fn encode_str_array_json(arr : Array[String]) -> String {
  Json::array(arr.map(s => Json::string(s))).stringify()
}

///|
fn encode_int_array_json(arr : Array[Int32]) -> String {
  Json::array(arr.map(n => Json::number(n.to_double()))).stringify()
}

///|
fn encode_str_map_json(m : Map[String, String]) -> String {
  let obj : Map[String, Json] = Map([])
  m.each((k, v) => obj[k] = Json::string(v))
  Json::object(obj).stringify()
}

///|
fn encode_option_inputs_json(arr : Array[OptionInput]) -> String {
  Json::array(arr.map(o => o.to_json())).stringify()
}

///|
fn pad2(n : Int32) -> String {
  if n < 10 {
    "0\{n}"
  } else {
    n.to_string()
  }
}
