///|
/// Core domain types, validation helpers, RICE calculation, and JSON serialization for Roadmap & Feedback.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "需求反馈助手"

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  default_portal_title : String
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
pub struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub struct ProjectLite {
  id : Int32
  name : String
  desc : String
}

///|
pub struct DialogLite {
  id : Int32
  name : String
  dialog_type : String
}

///|
pub struct Board {
  id : String
  slug : String
  name : String
  description : String
  welcome_message : String
  accent_color : String
  is_public : Bool
  allow_public_submit : Bool
  allow_public_vote : Bool
  allow_public_comment : Bool
  notify_dialog_id : Int32
  notify_dialog_name : String
  archived : Bool
  sort_order : Int32
  item_count : Int32
  changelog_count : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub struct CreateBoardInput {
  slug : String
  name : String
  description : String
  welcome_message : String
  accent_color : String
  is_public : Bool
  allow_public_submit : Bool
  allow_public_vote : Bool
  allow_public_comment : Bool
  notify_dialog_id : Int32
  notify_dialog_name : String
}

///|
pub struct UpdateBoardInput {
  slug : String
  name : String
  description : String
  welcome_message : String
  accent_color : String
  is_public : Bool
  allow_public_submit : Bool
  allow_public_vote : Bool
  allow_public_comment : Bool
  notify_dialog_id : Int32
  notify_dialog_name : String
  archived : Bool?
}

///|
pub struct FeedbackItem {
  id : String
  board_id : String
  board_name : String
  board_slug : String
  board_color : String
  code : String
  title : String
  description : String
  category : String
  tags : Array[String]
  priority : String
  status : String
  milestone : String
  owner_userid : Int32
  owner_name : String
  owner_avatar : String
  reporter_type : String
  reporter_userid : Int32
  reporter_name : String
  reporter_email : String
  reporter_avatar : String
  vote_count : Int32
  comment_count : Int32
  subscriber_count : Int32
  merged_into_id : String
  linked_task_id : Int32
  linked_project_id : Int32
  pinned : Bool
  official_response : String
  reach : Int32
  impact : Int32
  confidence : Int32
  effort : Double
  urgency : Int32
  rice_score : Double
  customer_tier : String
  customer_name : String
  shipped_at : Int64
  created_at : Int64
  updated_at : Int64
  voted_by_me : Bool
  subscribed_by_me : Bool
}

///|
pub struct SimilarFeedbackItem {
  item : FeedbackItem
  score : Int32
}

///|
pub struct CreateFeedbackInput {
  board_id : String
  title : String
  description : String
  category : String
  tags : Array[String]
  priority : String
  status : String
  milestone : String
  owner_userid : Int32
  owner_name : String
  owner_avatar : String
  pinned : Bool
  official_response : String
  reach : Int32
  impact : Int32
  confidence : Int32
  effort : Double
  urgency : Int32
  customer_tier : String
  customer_name : String
}

///|
pub struct GuestFeedbackInput {
  title : String
  description : String
  category : String
  tags : Array[String]
  priority : String
  guest_name : String
  guest_email : String
  visitor_id : String
}

///|
pub struct UpdateFeedbackInput {
  board_id : String?
  title : String?
  description : String?
  category : String?
  tags : Array[String]?
  priority : String?
  status : String?
  milestone : String?
  owner_userid : Int32?
  owner_name : String?
  owner_avatar : String?
  pinned : Bool?
  official_response : String?
  linked_task_id : Int32?
  linked_project_id : Int32?
  reach : Int32?
  impact : Int32?
  confidence : Int32?
  effort : Double?
  urgency : Int32?
  customer_tier : String?
  customer_name : String?
}

///|
pub struct FeedbackComment {
  id : String
  item_id : String
  author_type : String
  author_userid : Int32
  author_name : String
  author_avatar : String
  body : String
  is_internal_note : Bool
  created_at : Int64
}

///|
pub struct FeedbackSubscription {
  id : String
  item_id : String
  subscriber_key : String
  subscriber_type : String
  subscriber_userid : Int32
  subscriber_name : String
  subscriber_email : String
  created_at : Int64
}

///|
pub struct NotificationLog {
  id : String
  board_id : String
  item_id : String
  event_type : String
  channel : String
  recipient_type : String
  recipient_label : String
  recipient_target : String
  status : String
  summary : String
  created_at : Int64
}

///|
pub struct SubscribeResult {
  item_id : String
  subscribed : Bool
  subscriber_count : Int32
}

///|
pub struct ChangelogEntry {
  id : String
  board_id : String
  board_name : String
  board_color : String
  version : String
  title : String
  summary : String
  content : String
  release_date : String
  category : String
  published : Bool
  linked_item_ids : Array[String]
  author_userid : Int32
  author_name : String
  created_at : Int64
  updated_at : Int64
}

///|
pub struct SaveChangelogInput {
  board_id : String
  version : String
  title : String
  summary : String
  content : String
  release_date : String
  category : String
  published : Bool
  linked_item_ids : Array[String]
}

///|
pub struct KpiSummary {
  total : Int32
  under_review : Int32
  planned : Int32
  in_progress : Int32
  shipped : Int32
  declined : Int32
  total_votes : Int32
  changelog_count : Int32
}

///|
pub struct VoteResult {
  item_id : String
  voted : Bool
  vote_count : Int32
}

///|
pub fn is_valid_status(s : String) -> Bool {
  s == "under_review" ||
  s == "planned" ||
  s == "in_progress" ||
  s == "shipped" ||
  s == "declined"
}

///|
pub fn normalize_status(raw : String) -> String {
  let s = raw.trim().to_owned().to_lower()
  if is_valid_status(s) {
    s
  } else {
    "under_review"
  }
}

///|
pub fn is_valid_category(c : String) -> Bool {
  c == "feature" ||
  c == "improvement" ||
  c == "bug" ||
  c == "integration" ||
  c == "ux"
}

///|
pub fn normalize_category(raw : String) -> String {
  let s = raw.trim().to_owned().to_lower()
  if is_valid_category(s) {
    s
  } else {
    "feature"
  }
}

///|
pub fn is_valid_priority(p : String) -> Bool {
  p == "low" || p == "medium" || p == "high" || p == "urgent"
}

///|
pub fn normalize_priority(raw : String) -> String {
  let s = raw.trim().to_owned().to_lower()
  if is_valid_priority(s) {
    s
  } else {
    "medium"
  }
}

///|
pub fn is_valid_customer_tier(t : String) -> Bool {
  t == "standard" || t == "core" || t == "strategic"
}

///|
pub fn normalize_customer_tier(raw : String) -> String {
  let s = raw.trim().to_owned().to_lower()
  if is_valid_customer_tier(s) {
    s
  } else {
    "standard"
  }
}

///|
pub fn normalize_changelog_category(raw : String) -> String {
  let s = raw.trim().to_owned().to_lower()
  if s == "feature" || s == "improvement" || s == "fix" {
    s
  } else {
    "feature"
  }
}

///|
pub fn normalize_accent_color(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s.length() == 7 && s[0] == '#' {
    let mut valid = true
    for i in 1..<7 {
      let ch = s[i]
      let ok = (ch >= '0' && ch <= '9') ||
        (ch >= 'a' && ch <= 'f') ||
        (ch >= 'A' && ch <= 'F')
      if !ok {
        valid = false
        break
      }
    }
    if valid {
      return s.to_upper()
    }
  }
  "#2E9E7F"
}

///|
pub fn clamp_reach(v : Int32) -> Int32 {
  if v < 1 {
    1
  } else if v > 100000 {
    100000
  } else {
    v
  }
}

///|
pub fn clamp_scale_5(v : Int32) -> Int32 {
  if v < 1 {
    1
  } else if v > 5 {
    5
  } else {
    v
  }
}

///|
pub fn clamp_confidence(v : Int32) -> Int32 {
  if v < 10 {
    10
  } else if v > 100 {
    100
  } else {
    v
  }
}

///|
pub fn clamp_effort(v : Double) -> Double {
  let clamped = if v < 0.5 {
    0.5
  } else if v > 1000.0 {
    1000.0
  } else {
    v
  }
  (clamped * 10.0 + 0.5).to_int().to_double() / 10.0
}

///|
/// Calculate RICE score rounded to 1 decimal place:
/// (Reach * Impact * (Confidence / 100)) / Effort
pub fn compute_rice_score(
  reach : Int32,
  impact : Int32,
  confidence : Int32,
  effort : Double,
) -> Double {
  let r = clamp_reach(reach).to_double()
  let im = clamp_scale_5(impact).to_double()
  let c = clamp_confidence(confidence).to_double() / 100.0
  let ef = clamp_effort(effort)
  let raw = r * im * c / ef
  (raw * 10.0 + 0.5).to_int64().to_double() / 10.0
}

///|
pub fn status_label_zh(status : String) -> String {
  match status {
    "under_review" => "待评估"
    "planned" => "规划中"
    "in_progress" => "开发中"
    "shipped" => "已上线"
    "declined" => "不采纳"
    _ => status
  }
}

///|
pub fn status_label_en(status : String) -> String {
  match status {
    "under_review" => "Under Review"
    "planned" => "Planned"
    "in_progress" => "In Progress"
    "shipped" => "Shipped"
    "declined" => "Declined"
    _ => status
  }
}

///|
pub fn category_label_zh(cat : String) -> String {
  match cat {
    "feature" => "新功能"
    "improvement" => "体验优化"
    "bug" => "问题反馈"
    "integration" => "开放集成"
    "ux" => "交互设计"
    _ => cat
  }
}

///|
pub fn category_label_en(cat : String) -> String {
  match cat {
    "feature" => "Feature"
    "improvement" => "Improvement"
    "bug" => "Bug Report"
    "integration" => "Integration"
    "ux" => "UX / Design"
    _ => cat
  }
}

///|
pub fn customer_tier_label_zh(tier : String) -> String {
  match tier {
    "strategic" => "战略大客户"
    "core" => "核心客户"
    _ => "普通用户"
  }
}

///|
pub fn customer_tier_label_en(tier : String) -> String {
  match tier {
    "strategic" => "Strategic Account"
    "core" => "Core Customer"
    _ => "Standard"
  }
}

///|
pub fn sanitize_slug(raw : String) -> String {
  let lower = raw.trim().to_owned().to_lower()
  let buf = StringBuilder()
  let mut prev_dash = false
  for ch in lower {
    let ok = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
    if ok {
      buf.write_char(ch)
      prev_dash = false
    } else if (ch == '-' || ch == '_' || ch == ' ') &&
      !prev_dash &&
      buf.to_string().length() > 0 {
      buf.write_char('-')
      prev_dash = true
    }
  }
  let mut res = buf.to_string()
  while res.length() > 0 && res[res.length() - 1] == '-' {
    res = res[:res.length() - 1].to_owned()
  }
  if res == "" {
    "public"
  } else if res.length() > 48 {
    res[:48].to_owned()
  } else {
    res
  }
}

///|
pub fn normalize_tags(raw : Array[String]) -> Array[String] {
  let out : Array[String] = []
  for item in raw {
    let t = item.trim().to_owned()
    if t != "" && !out.contains(t) && out.length() < 8 {
      let clipped = if t.length() > 24 { t[:24].to_owned() } else { t }
      out.push(clipped)
    }
  }
  out
}

///|
pub fn is_valid_email_lite(raw : String) -> Bool {
  let s = raw.trim().to_owned()
  if s.length() < 5 || s.length() > 160 || s.contains(" ") {
    return false
  }
  let parts : Array[String] = s.split("@").map(fn(v) { v.to_owned() }).collect()
  if parts.length() != 2 {
    return false
  }
  parts[0].length() > 0 &&
  parts[1].contains(".") &&
  !parts[1].has_prefix(".") &&
  !parts[1].has_suffix(".")
}

///|
pub fn json_str(
  m : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_int().to_string()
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
        Some(0)
      } else {
        Some(@string.parse_int(trimmed) catch { _ => 0 })
      }
    }
    Some(Null) => Some(0)
    _ => None
  }
}

///|
pub fn json_double(
  m : Map[String, Json],
  key : String,
  default_val : Double,
) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) =>
      @string.parse_double(s.trim().to_owned()) catch {
        _ => default_val
      }
    _ => default_val
  }
}

///|
pub fn json_opt_double(m : Map[String, Json], key : String) -> Double? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n)
    Some(String(s)) => {
      let trimmed = s.trim().to_owned()
      if trimmed == "" {
        None
      } else {
        Some(@string.parse_double(trimmed) catch { _ => 0.5 })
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
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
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
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          String(s) => {
            let trimmed = s.trim().to_owned()
            if trimmed != "" && !out.contains(trimmed) {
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
pub fn json_opt_str_array(
  m : Map[String, Json],
  key : String,
) -> Array[String]? {
  match m.get(key) {
    Some(Array(_)) => Some(json_str_array(m, key))
    _ => None
  }
}

///|
pub fn Board::to_json(self : Board, is_public~ : Bool = false) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["slug"] = Json::string(self.slug)
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["welcomeMessage"] = Json::string(self.welcome_message)
  obj["accentColor"] = Json::string(self.accent_color)
  obj["isPublic"] = Json::boolean(self.is_public)
  obj["allowPublicSubmit"] = Json::boolean(self.allow_public_submit)
  obj["allowPublicVote"] = Json::boolean(self.allow_public_vote)
  obj["allowPublicComment"] = Json::boolean(self.allow_public_comment)
  if !is_public {
    obj["notifyDialogId"] = Json::number(self.notify_dialog_id.to_double())
    obj["notifyDialogName"] = Json::string(self.notify_dialog_name)
    obj["archived"] = Json::boolean(self.archived)
    obj["sortOrder"] = Json::number(self.sort_order.to_double())
  }
  obj["itemCount"] = Json::number(self.item_count.to_double())
  obj["changelogCount"] = Json::number(self.changelog_count.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub fn FeedbackItem::to_json(
  self : FeedbackItem,
  is_public~ : Bool = false,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["boardId"] = Json::string(self.board_id)
  obj["boardName"] = Json::string(self.board_name)
  obj["boardSlug"] = Json::string(self.board_slug)
  obj["boardColor"] = Json::string(self.board_color)
  obj["code"] = Json::string(self.code)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["category"] = Json::string(self.category)
  obj["tags"] = Json::array(self.tags.map(fn(t) { Json::string(t) }))
  obj["priority"] = Json::string(self.priority)
  obj["status"] = Json::string(self.status)
  obj["milestone"] = Json::string(self.milestone)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["reporterType"] = Json::string(self.reporter_type)
  obj["reporterName"] = Json::string(self.reporter_name)
  obj["reporterAvatar"] = Json::string(self.reporter_avatar)
  if !is_public {
    obj["reporterUserid"] = Json::number(self.reporter_userid.to_double())
    obj["reporterEmail"] = Json::string(self.reporter_email)
    obj["mergedIntoId"] = Json::string(self.merged_into_id)
    obj["linkedTaskId"] = Json::number(self.linked_task_id.to_double())
    obj["linkedProjectId"] = Json::number(self.linked_project_id.to_double())
    obj["reach"] = Json::number(self.reach.to_double())
    obj["impact"] = Json::number(self.impact.to_double())
    obj["confidence"] = Json::number(self.confidence.to_double())
    obj["effort"] = Json::number(self.effort)
    obj["urgency"] = Json::number(self.urgency.to_double())
    obj["riceScore"] = Json::number(self.rice_score)
    obj["customerTier"] = Json::string(self.customer_tier)
    obj["customerName"] = Json::string(self.customer_name)
  }
  obj["voteCount"] = Json::number(self.vote_count.to_double())
  obj["commentCount"] = Json::number(self.comment_count.to_double())
  obj["subscriberCount"] = Json::number(self.subscriber_count.to_double())
  obj["pinned"] = Json::boolean(self.pinned)
  obj["officialResponse"] = Json::string(self.official_response)
  obj["shippedAt"] = Json::number(self.shipped_at.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  obj["votedByMe"] = Json::boolean(self.voted_by_me)
  obj["subscribedByMe"] = Json::boolean(self.subscribed_by_me)
  Json::object(obj)
}

///|
pub fn SimilarFeedbackItem::to_json(
  self : SimilarFeedbackItem,
  is_public~ : Bool = false,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.item.id)
  obj["boardId"] = Json::string(self.item.board_id)
  obj["code"] = Json::string(self.item.code)
  obj["title"] = Json::string(self.item.title)
  obj["status"] = Json::string(self.item.status)
  obj["category"] = Json::string(self.item.category)
  obj["voteCount"] = Json::number(self.item.vote_count.to_double())
  obj["votedByMe"] = Json::boolean(self.item.voted_by_me)
  obj["similarityScore"] = Json::number(self.score.to_double())
  if !is_public {
    obj["boardName"] = Json::string(self.item.board_name)
  }
  Json::object(obj)
}

///|
pub fn FeedbackComment::to_json(
  self : FeedbackComment,
  is_public~ : Bool = false,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["itemId"] = Json::string(self.item_id)
  obj["authorType"] = Json::string(self.author_type)
  if !is_public {
    obj["authorUserid"] = Json::number(self.author_userid.to_double())
    obj["isInternalNote"] = Json::boolean(self.is_internal_note)
  }
  obj["authorName"] = Json::string(self.author_name)
  obj["authorAvatar"] = Json::string(self.author_avatar)
  obj["body"] = Json::string(self.body)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(obj)
}

///|
pub fn NotificationLog::to_json(self : NotificationLog) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["boardId"] = Json::string(self.board_id)
  obj["itemId"] = Json::string(self.item_id)
  obj["eventType"] = Json::string(self.event_type)
  obj["channel"] = Json::string(self.channel)
  obj["recipientType"] = Json::string(self.recipient_type)
  obj["recipientLabel"] = Json::string(self.recipient_label)
  obj["recipientTarget"] = Json::string(self.recipient_target)
  obj["status"] = Json::string(self.status)
  obj["summary"] = Json::string(self.summary)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(obj)
}

///|
pub fn SubscribeResult::to_json(self : SubscribeResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["itemId"] = Json::string(self.item_id)
  obj["subscribed"] = Json::boolean(self.subscribed)
  obj["subscriberCount"] = Json::number(self.subscriber_count.to_double())
  Json::object(obj)
}

///|
pub fn ChangelogEntry::to_json(
  self : ChangelogEntry,
  linked_items~ : Array[FeedbackItem] = [],
  is_public~ : Bool = false,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["boardId"] = Json::string(self.board_id)
  obj["boardName"] = Json::string(self.board_name)
  obj["boardColor"] = Json::string(self.board_color)
  obj["version"] = Json::string(self.version)
  obj["title"] = Json::string(self.title)
  obj["summary"] = Json::string(self.summary)
  obj["content"] = Json::string(self.content)
  obj["releaseDate"] = Json::string(self.release_date)
  obj["category"] = Json::string(self.category)
  obj["published"] = Json::boolean(self.published)
  obj["linkedItemIds"] = Json::array(
    self.linked_item_ids.map(fn(id) { Json::string(id) }),
  )
  obj["linkedItems"] = Json::array(
    linked_items.map(fn(item) { item.to_json(is_public~) }),
  )
  obj["authorName"] = Json::string(self.author_name)
  if !is_public {
    obj["authorUserid"] = Json::number(self.author_userid.to_double())
  }
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub fn KpiSummary::to_json(self : KpiSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["total"] = Json::number(self.total.to_double())
  obj["underReview"] = Json::number(self.under_review.to_double())
  obj["planned"] = Json::number(self.planned.to_double())
  obj["inProgress"] = Json::number(self.in_progress.to_double())
  obj["shipped"] = Json::number(self.shipped.to_double())
  obj["declined"] = Json::number(self.declined.to_double())
  obj["totalVotes"] = Json::number(self.total_votes.to_double())
  obj["changelogCount"] = Json::number(self.changelog_count.to_double())
  Json::object(obj)
}

///|
pub fn ProjectLite::to_json(self : ProjectLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["desc"] = Json::string(self.desc)
  Json::object(obj)
}

///|
pub fn DialogLite::to_json(self : DialogLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["type"] = Json::string(self.dialog_type)
  Json::object(obj)
}

///|
pub fn VoteResult::to_json(self : VoteResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["itemId"] = Json::string(self.item_id)
  obj["voted"] = Json::boolean(self.voted)
  obj["voteCount"] = Json::number(self.vote_count.to_double())
  Json::object(obj)
}
