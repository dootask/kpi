///|
/// Core domain models, JSON serializers, and validation helpers for Content Cal.

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "内容排期提醒"

///|
/// Cooldown before automatically re-reminding the same overdue content (24 hours).
pub const OVERDUE_REMIND_COOLDOWN_MS : Int64 = 86_400_000L

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  remind_interval_ms : Int32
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
pub(all) struct ChannelRecord {
  id : String
  name : String
  platform_type : String
  color : String
  sort_order : Int32
  is_default : Bool
  created_at : Int64
  updated_at : Int64
}

///|
pub fn ChannelRecord::to_json(self : ChannelRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["platformType"] = Json::string(self.platform_type)
  obj["color"] = Json::string(self.color)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["isDefault"] = Json::boolean(self.is_default)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct TagRecord {
  id : String
  name : String
  color : String
  created_at : Int64
}

///|
pub fn TagRecord::to_json(self : TagRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["color"] = Json::string(self.color)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct PublishLinkRecord {
  id : String
  content_id : String
  channel_id : String
  url : String
  views : Int32
  likes : Int32
  comments : Int32
  shares : Int32
  snapshot_at : String
  created_at : Int64
  updated_at : Int64
}

///|
pub fn PublishLinkRecord::to_json(self : PublishLinkRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["contentId"] = Json::string(self.content_id)
  obj["channelId"] = Json::string(self.channel_id)
  obj["url"] = Json::string(self.url)
  obj["views"] = Json::number(self.views.to_double())
  obj["likes"] = Json::number(self.likes.to_double())
  obj["comments"] = Json::number(self.comments.to_double())
  obj["shares"] = Json::number(self.shares.to_double())
  obj["snapshotAt"] = Json::string(self.snapshot_at)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct AttachmentRecord {
  id : String
  content_id : String
  filename : String
  stored_name : String
  content_type : String
  size : Int32
  is_image : Bool
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : Int64
}

///|
pub fn AttachmentRecord::to_json(
  self : AttachmentRecord,
  preview_url~ : String = "",
  download_url~ : String = "",
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["contentId"] = Json::string(self.content_id)
  obj["filename"] = Json::string(self.filename)
  obj["contentType"] = Json::string(self.content_type)
  obj["size"] = Json::number(self.size.to_double())
  obj["isImage"] = Json::boolean(self.is_image)
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["uploadedByName"] = Json::string(self.uploaded_by_name)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  if preview_url != "" {
    obj["previewUrl"] = Json::string(preview_url)
  }
  if download_url != "" {
    obj["downloadUrl"] = Json::string(download_url)
  }
  Json::object(obj)
}

///|
pub(all) struct ReviewLogRecord {
  id : String
  content_id : String
  action : String
  from_status : String
  to_status : String
  comment : String
  operator_userid : Int32
  operator_name : String
  operator_avatar : String
  created_at : Int64
}

///|
pub fn ReviewLogRecord::to_json(self : ReviewLogRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["contentId"] = Json::string(self.content_id)
  obj["action"] = Json::string(self.action)
  obj["fromStatus"] = Json::string(self.from_status)
  obj["toStatus"] = Json::string(self.to_status)
  obj["comment"] = Json::string(self.comment)
  obj["operatorUserid"] = Json::number(self.operator_userid.to_double())
  obj["operatorName"] = Json::string(self.operator_name)
  obj["operatorAvatar"] = Json::string(self.operator_avatar)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct ContentRecord {
  id : String
  code : String
  title : String
  status : String
  priority : String
  channel_ids : Array[String]
  tags : Array[String]
  planned_at : String
  planned_ts : Int64
  published_at : String
  published_ts : Int64
  summary : String
  body : String
  writer_userid : Int32
  writer_name : String
  writer_avatar : String
  reviewer_userid : Int32
  reviewer_name : String
  reviewer_avatar : String
  owner_userid : Int32
  owner_name : String
  owner_avatar : String
  overdue_reminded_at : Int64
  remind_count : Int32
  created_by : Int32
  created_at : Int64
  updated_at : Int64
  parent_id : String
  is_master : Bool
  campaign_id : String
  child_count : Int32
  publish_links : Array[PublishLinkRecord]
  attachment_count : Int32
  review_count : Int32
}

///|
pub fn is_content_overdue(
  status : String,
  planned_ts : Int64,
  now_ms : Int64,
) -> Bool {
  if planned_ts <= 0L {
    return false
  }
  if status == "published" || status == "archived" {
    return false
  }
  planned_ts < now_ms
}

///|
pub fn ContentRecord::to_json(self : ContentRecord, now_ms : Int64) -> Json {
  let obj : Map[String, Json] = Map([])
  let overdue = is_content_overdue(self.status, self.planned_ts, now_ms)
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["title"] = Json::string(self.title)
  obj["status"] = Json::string(self.status)
  obj["priority"] = Json::string(self.priority)
  obj["channelIds"] = Json::array(self.channel_ids.map(fn(s) { Json::string(s) }))
  obj["tags"] = Json::array(self.tags.map(fn(s) { Json::string(s) }))
  obj["plannedAt"] = Json::string(self.planned_at)
  obj["plannedTs"] = Json::number(self.planned_ts.to_double())
  obj["publishedAt"] = Json::string(self.published_at)
  obj["publishedTs"] = Json::number(self.published_ts.to_double())
  obj["summary"] = Json::string(self.summary)
  obj["body"] = Json::string(self.body)
  obj["writerUserid"] = Json::number(self.writer_userid.to_double())
  obj["writerName"] = Json::string(self.writer_name)
  obj["writerAvatar"] = Json::string(self.writer_avatar)
  obj["reviewerUserid"] = Json::number(self.reviewer_userid.to_double())
  obj["reviewerName"] = Json::string(self.reviewer_name)
  obj["reviewerAvatar"] = Json::string(self.reviewer_avatar)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["overdue"] = Json::boolean(overdue)
  obj["overdueRemindedAt"] = Json::number(self.overdue_reminded_at.to_double())
  obj["remindCount"] = Json::number(self.remind_count.to_double())
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  obj["parentId"] = Json::string(self.parent_id)
  obj["isMaster"] = Json::boolean(self.is_master)
  obj["campaignId"] = Json::string(self.campaign_id)
  obj["childCount"] = Json::number(self.child_count.to_double())
  obj["publishLinks"] = Json::array(
    self.publish_links.map(fn(l) { l.to_json() }),
  )
  obj["attachmentCount"] = Json::number(self.attachment_count.to_double())
  obj["reviewCount"] = Json::number(self.review_count.to_double())
  Json::object(obj)
}

///|
/// Public read-only view of a content item.
/// Explicitly omits internal draft body, review logs, overdue reminder state, and private notes.
pub fn ContentRecord::to_public_json(
  self : ContentRecord,
  now_ms : Int64,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["title"] = Json::string(self.title)
  obj["status"] = Json::string(self.status)
  obj["priority"] = Json::string(self.priority)
  obj["channelIds"] = Json::array(self.channel_ids.map(fn(s) { Json::string(s) }))
  obj["tags"] = Json::array(self.tags.map(fn(s) { Json::string(s) }))
  obj["plannedAt"] = Json::string(self.planned_at)
  obj["plannedTs"] = Json::number(self.planned_ts.to_double())
  obj["publishedAt"] = Json::string(self.published_at)
  obj["summary"] = Json::string(self.summary)
  obj["ownerName"] = Json::string(self.owner_name)
  obj["parentId"] = Json::string(self.parent_id)
  obj["isMaster"] = Json::boolean(self.is_master)
  obj["campaignId"] = Json::string(self.campaign_id)
  obj["overdue"] = Json::boolean(
    is_content_overdue(self.status, self.planned_ts, now_ms),
  )
  obj["publishLinks"] = Json::array(
    self.publish_links.map(fn(l) { l.to_json() }),
  )
  Json::object(obj)
}

///|
pub(all) struct ShareLinkRecord {
  id : String
  token : String
  title : String
  description : String
  enabled : Bool
  passcode : String
  channel_ids : Array[String]
  statuses : Array[String]
  created_by : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub fn ShareLinkRecord::to_json(self : ShareLinkRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["token"] = Json::string(self.token)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["enabled"] = Json::boolean(self.enabled)
  obj["hasPasscode"] = Json::boolean(self.passcode.trim().to_owned() != "")
  obj["passcode"] = Json::string(self.passcode)
  obj["channelIds"] = Json::array(self.channel_ids.map(fn(s) { Json::string(s) }))
  obj["statuses"] = Json::array(self.statuses.map(fn(s) { Json::string(s) }))
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct KpiSummary {
  total : Int32
  idea : Int32
  drafting : Int32
  review : Int32
  scheduled : Int32
  published : Int32
  archived : Int32
  overdue : Int32
  this_month_total : Int32
  this_month_published : Int32
  on_time_rate : Double
}

///|
pub fn KpiSummary::to_json(self : KpiSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["total"] = Json::number(self.total.to_double())
  obj["idea"] = Json::number(self.idea.to_double())
  obj["drafting"] = Json::number(self.drafting.to_double())
  obj["review"] = Json::number(self.review.to_double())
  obj["scheduled"] = Json::number(self.scheduled.to_double())
  obj["published"] = Json::number(self.published.to_double())
  obj["archived"] = Json::number(self.archived.to_double())
  obj["overdue"] = Json::number(self.overdue.to_double())
  obj["thisMonthTotal"] = Json::number(self.this_month_total.to_double())
  obj["thisMonthPublished"] = Json::number(self.this_month_published.to_double())
  obj["onTimeRate"] = Json::number(self.on_time_rate)
  Json::object(obj)
}

///|
pub(all) struct OverdueScanResult {
  overdue_count : Int32
  reminded_count : Int32
  delivered_count : Int32
  reminded_ids : Array[String]
}

///|
pub fn OverdueScanResult::to_json(self : OverdueScanResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["overdueCount"] = Json::number(self.overdue_count.to_double())
  obj["remindedCount"] = Json::number(self.reminded_count.to_double())
  obj["deliveredCount"] = Json::number(self.delivered_count.to_double())
  obj["remindedIds"] = Json::array(
    self.reminded_ids.map(fn(id) { Json::string(id) }),
  )
  Json::object(obj)
}

///|
pub(all) struct SaveContentInput {
  title : String
  status : String
  priority : String
  channel_ids : Array[String]
  tags : Array[String]
  planned_at : String
  summary : String
  body : String
  writer_userid : Int32
  writer_name : String
  writer_avatar : String
  reviewer_userid : Int32
  reviewer_name : String
  reviewer_avatar : String
  owner_userid : Int32
  owner_name : String
  owner_avatar : String
  parent_id : String
  is_master : Bool
  campaign_id : String
}

///|
pub(all) struct DeriveTargetInput {
  channel_id : String
  title_prefix : String
  title : String
  planned_at : String
  owner_userid : Int32
  owner_name : String
  owner_avatar : String
}

///|
pub(all) struct ContentTemplateRecord {
  id : String
  name : String
  category : String
  description : String
  default_channel_ids : Array[String]
  default_tags : Array[String]
  title_pattern : String
  summary_template : String
  body_template : String
  is_builtin : Bool
  created_by : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub fn ContentTemplateRecord::to_json(self : ContentTemplateRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["category"] = Json::string(self.category)
  obj["description"] = Json::string(self.description)
  obj["defaultChannelIds"] = Json::array(
    self.default_channel_ids.map(fn(s) { Json::string(s) }),
  )
  obj["defaultTags"] = Json::array(
    self.default_tags.map(fn(s) { Json::string(s) }),
  )
  obj["titlePattern"] = Json::string(self.title_pattern)
  obj["summaryTemplate"] = Json::string(self.summary_template)
  obj["bodyTemplate"] = Json::string(self.body_template)
  obj["isBuiltin"] = Json::boolean(self.is_builtin)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct SaveTemplateInput {
  name : String
  category : String
  description : String
  default_channel_ids : Array[String]
  default_tags : Array[String]
  title_pattern : String
  summary_template : String
  body_template : String
}

///|
pub(all) struct SensitiveWordRecord {
  id : String
  word : String
  severity : String
  category : String
  suggestion : String
  is_builtin : Bool
  created_by : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub fn SensitiveWordRecord::to_json(self : SensitiveWordRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["word"] = Json::string(self.word)
  obj["severity"] = Json::string(self.severity)
  obj["category"] = Json::string(self.category)
  obj["suggestion"] = Json::string(self.suggestion)
  obj["isBuiltin"] = Json::boolean(self.is_builtin)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct SaveSensitiveWordInput {
  word : String
  severity : String
  category : String
  suggestion : String
}

///|
pub(all) struct ComplianceMatch {
  word_id : String
  word : String
  severity : String
  category : String
  suggestion : String
  count : Int32
  fields : Array[String]
}

///|
pub fn ComplianceMatch::to_json(self : ComplianceMatch) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["wordId"] = Json::string(self.word_id)
  obj["word"] = Json::string(self.word)
  obj["severity"] = Json::string(self.severity)
  obj["category"] = Json::string(self.category)
  obj["suggestion"] = Json::string(self.suggestion)
  obj["count"] = Json::number(self.count.to_double())
  obj["fields"] = Json::array(self.fields.map(fn(f) { Json::string(f) }))
  Json::object(obj)
}

///|
pub(all) struct ComplianceCheckResult {
  passed : Bool
  high_count : Int32
  medium_count : Int32
  matches : Array[ComplianceMatch]
}

///|
pub fn ComplianceCheckResult::to_json(self : ComplianceCheckResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["passed"] = Json::boolean(self.passed)
  obj["highCount"] = Json::number(self.high_count.to_double())
  obj["mediumCount"] = Json::number(self.medium_count.to_double())
  obj["matches"] = Json::array(self.matches.map(fn(m) { m.to_json() }))
  Json::object(obj)
}

///|
pub(all) struct CampaignRecord {
  id : String
  name : String
  description : String
  start_date : String
  end_date : String
  target_count : Int32
  target_views : Int32
  color : String
  owner_userid : Int32
  owner_name : String
  owner_avatar : String
  status : String
  created_by : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub fn CampaignRecord::to_json(self : CampaignRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["startDate"] = Json::string(self.start_date)
  obj["endDate"] = Json::string(self.end_date)
  obj["targetCount"] = Json::number(self.target_count.to_double())
  obj["targetViews"] = Json::number(self.target_views.to_double())
  obj["color"] = Json::string(self.color)
  obj["ownerUserid"] = Json::number(self.owner_userid.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["status"] = Json::string(self.status)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
pub(all) struct SaveCampaignInput {
  name : String
  description : String
  start_date : String
  end_date : String
  target_count : Int32
  target_views : Int32
  color : String
  owner_userid : Int32
  owner_name : String
  owner_avatar : String
  status : String
}

///|
pub(all) struct SaveChannelInput {
  name : String
  platform_type : String
  color : String
  sort_order : Int32
}

///|
pub(all) struct UpsertPublishLinkInput {
  id : String
  channel_id : String
  url : String
  views : Int32
  likes : Int32
  comments : Int32
  shares : Int32
  mark_published : Bool
}

///|
pub(all) struct SaveShareInput {
  title : String
  description : String
  enabled : Bool
  passcode : String
  channel_ids : Array[String]
  statuses : Array[String]
}

///|
pub fn json_str(m : Map[String, Json], key : String, default_val : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => default_val
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, default_val : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch {
      _ => default_val
    }
    _ => default_val
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, default_val : Bool) -> Bool {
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
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(items)) =>
      for item in items {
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
pub fn parse_string_array_json(raw : String) -> Array[String] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[String] = []
      for item in items {
        if item is String(s) {
          let t = s.trim().to_owned()
          if t != "" && !out.contains(t) {
            out.push(t)
          }
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn encode_string_array_json(arr : Array[String]) -> String {
  Json::array(arr.map(fn(s) { Json::string(s) })).stringify()
}

///|
pub fn normalize_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "idea" => "idea"
    "drafting" => "drafting"
    "review" => "review"
    "scheduled" => "scheduled"
    "published" => "published"
    "archived" => "archived"
    _ => "idea"
  }
}

///|
pub fn normalize_priority(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "low" => "low"
    "medium" => "medium"
    "high" => "high"
    "urgent" => "urgent"
    _ => "medium"
  }
}

///|
pub fn normalize_platform_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "wechat_mp" => "wechat_mp"
    "xiaohongshu" => "xiaohongshu"
    "douyin" => "douyin"
    "video_account" => "video_account"
    "bilibili" => "bilibili"
    "blog" => "blog"
    "global_social" => "global_social"
    _ => "custom"
  }
}

///|
pub fn normalize_hex_color(raw : String, fallback~ : String = "#2F7AE5") -> String {
  let s = raw.trim().to_owned()
  if (s.length() == 7 || s.length() == 4) && s[0] == '#' {
    return s
  }
  fallback
}

///|
/// Parse flexible planned_at string (`YYYY-MM-DD`, `YYYY-MM-DD HH:mm`, `YYYY-MM-DDTHH:mm`, or full ISO-8601)
/// into a normalized `YYYY-MM-DDTHH:mm` display string and Unix epoch ms (treating naive local times as UTC+8 / server local if no offset).
pub fn parse_planned_datetime(raw : String) -> (String, Int64) {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ("", 0L)
  }
  // If already full ISO-8601 parseable by plugin_kit
  match @plugin_kit.parse_iso_to_ms(trimmed) {
    Some(ms) => {
      let dt = @plugin_kit.unix_ms_to_datetime(ms)
      let norm = format_ymdh_m(dt.year, dt.month, dt.day, dt.hour, dt.minute)
      return (norm, ms)
    }
    None => ()
  }
  // Parse YYYY-MM-DD or YYYY-MM-DDTHH:mm or YYYY-MM-DD HH:mm
  let normalized = trimmed.replace_all(old=" ", new="T")
  if normalized.length() >= 10 && normalized[4] == '-' && normalized[7] == '-' {
    let year = @string.parse_int(normalized[0:4].to_owned()) catch {
      _ => return (trimmed, 0L)
    }
    let month = @string.parse_int(normalized[5:7].to_owned()) catch {
      _ => return (trimmed, 0L)
    }
    let day = @string.parse_int(normalized[8:10].to_owned()) catch {
      _ => return (trimmed, 0L)
    }
    let mut hour = 10
    let mut minute = 0
    if normalized.length() >= 16 &&
      normalized[10] == 'T' &&
      normalized[13] == ':' {
      hour = @string.parse_int(normalized[11:13].to_owned()) catch { _ => 10 }
      minute = @string.parse_int(normalized[14:16].to_owned()) catch { _ => 0 }
    }
    let ms = @plugin_kit.datetime_to_unix_ms(
      year,
      month,
      day,
      hour~,
      minute~,
      second=0,
    )
    let norm = format_ymdh_m(year, month, day, hour, minute)
    return (norm, ms)
  }
  (trimmed, 0L)
}

///|
pub fn pad2(n : Int32) -> String {
  if n < 10 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
pub fn format_ymdh_m(
  year : Int32,
  month : Int32,
  day : Int32,
  hour : Int32,
  minute : Int32,
) -> String {
  "\{year}-\{pad2(month)}-\{pad2(day)}T\{pad2(hour)}:\{pad2(minute)}"
}

///|
pub fn year_month_from_ms(ms : Int64) -> String {
  let dt = @plugin_kit.unix_ms_to_datetime(ms)
  "\{dt.year}-\{pad2(dt.month)}"
}

///|
pub fn is_image_upload(ext : String, mime : String) -> Bool {
  let lower_ext = ext.to_lower()
  if lower_ext == ".png" ||
    lower_ext == ".jpg" ||
    lower_ext == ".jpeg" ||
    lower_ext == ".gif" ||
    lower_ext == ".webp" {
    return true
  }
  mime.to_lower().has_prefix("image/")
}

///|
pub fn normalize_campaign_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "planning" => "planning"
    "active" => "active"
    "completed" => "completed"
    _ => "active"
  }
}

///|
pub fn normalize_severity(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "medium" => "medium"
    _ => "high"
  }
}

///|
pub fn normalize_word_category(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "advertising" => "advertising"
    "platform" => "platform"
    "brand" => "brand"
    _ => "brand"
  }
}

///|
pub fn normalize_template_category(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "wechat" => "wechat"
    "xiaohongshu" => "xiaohongshu"
    "video" => "video"
    "release" => "release"
    "case" => "case"
    _ => "general"
  }
}

///|
pub fn count_substring_occurrences(haystack : String, needle : String) -> Int32 {
  let h = haystack.to_lower()
  let n = needle.to_lower()
  let nlen = n.length()
  let hlen = h.length()
  if nlen == 0 || hlen < nlen {
    return 0
  }
  let mut count = 0
  let mut i = 0
  while i + nlen <= hlen {
    if h[i:i + nlen].to_owned() == n {
      count += 1
      i += nlen
    } else {
      i += 1
    }
  }
  count
}
