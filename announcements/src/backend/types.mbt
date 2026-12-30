///|
pub const APP_VERSION : String = "0.2.1"

///|
pub const DEFAULT_BOT_NAME : String = "企业公告助手"

///|
pub const MAX_UPLOAD_BYTES : Int = 30 * 1024 * 1024

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  version : String
  admin_user_ids : Array[Int32]
  default_nudge_cooldown_minutes : Int32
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
pub fn AuthUser::to_lite(self : AuthUser) -> UserLite {
  {
    userid: self.userid,
    nickname: self.nickname,
    email: self.email,
    avatar: self.avatar,
  }
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  owner_userid : Int32
  level : Int32
  member_count : Int32
  total_count : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["ownerUserId"] = Json::number(self.owner_userid.to_double())
  obj["level"] = Json::number(self.level.to_double())
  obj["memberCount"] = Json::number(self.member_count.to_double())
  obj["totalCount"] = Json::number(self.total_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Category {
  id : String
  name : String
  color : String
  sort_order : Int32
  is_default : Bool
  created_at : String
}

///|
pub fn Category::to_json(self : Category) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["color"] = Json::string(self.color)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["isDefault"] = Json::boolean(self.is_default)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AttachmentRef {
  id : String
  name : String
  size : Int32
  mime_type : String
  url : String
}

///|
pub fn AttachmentRef::to_json(self : AttachmentRef) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["size"] = Json::number(self.size.to_double())
  obj["mimeType"] = Json::string(self.mime_type)
  obj["url"] = Json::string(self.url)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ReceiptRecord {
  announcement_id : String
  user_id : Int32
  user_name : String
  user_avatar : String
  first_read_at : String
  acked_at : String?
}

///|
pub fn ReceiptRecord::to_json(self : ReceiptRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["announcementId"] = Json::string(self.announcement_id)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  if self.user_avatar != "" {
    obj["userAvatar"] = Json::string(self.user_avatar)
  }
  obj["firstReadAt"] = Json::string(self.first_read_at)
  obj["ackedAt"] = opt_str_json(self.acked_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct MyReceiptView {
  first_read_at : String?
  acked_at : String?
}

///|
pub fn MyReceiptView::to_json(self : MyReceiptView) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["firstReadAt"] = opt_str_json(self.first_read_at)
  obj["ackedAt"] = opt_str_json(self.acked_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AnnouncementStatsBrief {
  target_count : Int32
  read_count : Int32
  acked_count : Int32
  comment_count : Int32
}

///|
pub fn AnnouncementStatsBrief::to_json(self : AnnouncementStatsBrief) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["targetCount"] = Json::number(self.target_count.to_double())
  obj["readCount"] = Json::number(self.read_count.to_double())
  obj["ackedCount"] = Json::number(self.acked_count.to_double())
  obj["commentCount"] = Json::number(self.comment_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Announcement {
  id : String
  title : String
  summary : String
  content_md : String
  category_id : String
  category_name : String?
  category_color : String?
  status : String
  is_pinned : Bool
  require_ack : Bool
  watermark_enabled : Bool
  comments_enabled : Bool
  scope_type : String
  scope_department_ids : Array[Int32]
  scope_department_names : Array[String]
  include_sub_departments : Bool
  scope_user_ids : Array[Int32]
  scope_users : Array[UserLite]
  target_user_ids : Array[Int32]
  target_users : Array[UserLite]
  scheduled_at : String?
  published_at : String?
  expires_at : String?
  revoked_at : String?
  public_enabled : Bool
  public_token : String?
  attachments : Array[AttachmentRef]
  author_id : Int32
  author_name : String
  author_avatar : String
  view_count : Int32
  last_nudge_at : String?
  created_at : String
  updated_at : String
}

///|
pub fn Announcement::to_json_map(self : Announcement) -> Map[String, Json] {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["title"] = Json::string(self.title)
  obj["summary"] = Json::string(self.summary)
  obj["contentMd"] = Json::string(self.content_md)
  obj["categoryId"] = Json::string(self.category_id)
  if self.category_name is Some(cn) {
    obj["categoryName"] = Json::string(cn)
  }
  if self.category_color is Some(cc) {
    obj["categoryColor"] = Json::string(cc)
  }
  obj["status"] = Json::string(self.status)
  obj["isPinned"] = Json::boolean(self.is_pinned)
  obj["requireAck"] = Json::boolean(self.require_ack)
  obj["watermarkEnabled"] = Json::boolean(self.watermark_enabled)
  obj["commentsEnabled"] = Json::boolean(self.comments_enabled)
  obj["scopeType"] = Json::string(self.scope_type)
  obj["scopeDepartmentIds"] = int_array_to_json(self.scope_department_ids)
  obj["scopeDepartmentNames"] = Json::array(
    self.scope_department_names.map(Json::string),
  )
  obj["includeSubDepartments"] = Json::boolean(self.include_sub_departments)
  obj["scopeUserIds"] = int_array_to_json(self.scope_user_ids)
  obj["scopeUsers"] = Json::array(self.scope_users.map(u => u.to_json()))
  obj["targetUserIds"] = int_array_to_json(self.target_user_ids)
  obj["targetUsers"] = Json::array(self.target_users.map(u => u.to_json()))
  obj["scheduledAt"] = opt_str_json(self.scheduled_at)
  obj["publishedAt"] = opt_str_json(self.published_at)
  obj["expiresAt"] = opt_str_json(self.expires_at)
  obj["revokedAt"] = opt_str_json(self.revoked_at)
  obj["publicEnabled"] = Json::boolean(self.public_enabled)
  obj["publicToken"] = opt_str_json(self.public_token)
  obj["attachments"] = Json::array(self.attachments.map(a => a.to_json()))
  obj["authorId"] = Json::number(self.author_id.to_double())
  obj["authorName"] = Json::string(self.author_name)
  if self.author_avatar != "" {
    obj["authorAvatar"] = Json::string(self.author_avatar)
  }
  obj["viewCount"] = Json::number(self.view_count.to_double())
  obj["lastNudgeAt"] = opt_str_json(self.last_nudge_at)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj
}

///|
pub fn Announcement::to_json(self : Announcement) -> Json {
  Json::object(self.to_json_map())
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AnnouncementListItem {
  announcement : Announcement
  my_receipt : MyReceiptView
  stats : AnnouncementStatsBrief
  can_manage : Bool
}

///|
pub fn AnnouncementListItem::to_json(self : AnnouncementListItem) -> Json {
  let obj = self.announcement.to_json_map()
  obj["myReceipt"] = self.my_receipt.to_json()
  obj["stats"] = self.stats.to_json()
  obj["canManage"] = Json::boolean(self.can_manage)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CommentItem {
  id : String
  announcement_id : String
  user_id : Int32
  user_name : String
  user_avatar : String
  content : String
  created_at : String
}

///|
pub fn CommentItem::to_json(self : CommentItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["announcementId"] = Json::string(self.announcement_id)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  if self.user_avatar != "" {
    obj["userAvatar"] = Json::string(self.user_avatar)
  }
  obj["content"] = Json::string(self.content)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AckedUserItem {
  userid : Int32
  nickname : String
  avatar : String
  first_read_at : String
  acked_at : String
}

///|
pub fn AckedUserItem::to_json(self : AckedUserItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  obj["firstReadAt"] = Json::string(self.first_read_at)
  obj["ackedAt"] = Json::string(self.acked_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ReadOnlyUserItem {
  userid : Int32
  nickname : String
  avatar : String
  first_read_at : String
}

///|
pub fn ReadOnlyUserItem::to_json(self : ReadOnlyUserItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  obj["firstReadAt"] = Json::string(self.first_read_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ReceiptStats {
  announcement_id : String
  require_ack : Bool
  target_count : Int32
  read_count : Int32
  acked_count : Int32
  unread_count : Int32
  completion_rate : Int32
  acked_users : Array[AckedUserItem]
  read_only_users : Array[ReadOnlyUserItem]
  unread_users : Array[UserLite]
  last_nudge_at : String?
  cooldown_minutes : Int32
  cooldown_remaining_seconds : Int32
}

///|
pub fn ReceiptStats::to_json(self : ReceiptStats) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["announcementId"] = Json::string(self.announcement_id)
  obj["requireAck"] = Json::boolean(self.require_ack)
  obj["targetCount"] = Json::number(self.target_count.to_double())
  obj["readCount"] = Json::number(self.read_count.to_double())
  obj["ackedCount"] = Json::number(self.acked_count.to_double())
  obj["unreadCount"] = Json::number(self.unread_count.to_double())
  obj["completionRate"] = Json::number(self.completion_rate.to_double())
  obj["ackedUsers"] = Json::array(self.acked_users.map(u => u.to_json()))
  obj["readOnlyUsers"] = Json::array(self.read_only_users.map(u => u.to_json()))
  obj["unreadUsers"] = Json::array(self.unread_users.map(u => u.to_json()))
  obj["lastNudgeAt"] = opt_str_json(self.last_nudge_at)
  obj["cooldownMinutes"] = Json::number(self.cooldown_minutes.to_double())
  obj["cooldownRemainingSeconds"] = Json::number(
    self.cooldown_remaining_seconds.to_double(),
  )
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PublicAttachment {
  id : String
  name : String
  size : Int32
  mime_type : String
  download_url : String
}

///|
pub fn PublicAttachment::to_json(self : PublicAttachment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["size"] = Json::number(self.size.to_double())
  obj["mimeType"] = Json::string(self.mime_type)
  obj["downloadUrl"] = Json::string(self.download_url)
  Json::object(obj)
}

///|
/// Strictly sanitized public announcement DTO (never leaks targetUsers, receipts, or comments).
#derive(Eq, @debug.Debug)
pub(all) struct PublicAnnouncement {
  id : String
  title : String
  summary : String
  content_md : String
  category_name : String
  category_color : String
  is_pinned : Bool
  published_at : String?
  expires_at : String?
  author_name : String
  attachments : Array[PublicAttachment]
}

///|
pub fn PublicAnnouncement::to_json(self : PublicAnnouncement) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["title"] = Json::string(self.title)
  obj["summary"] = Json::string(self.summary)
  obj["contentMd"] = Json::string(self.content_md)
  obj["categoryName"] = Json::string(self.category_name)
  obj["categoryColor"] = Json::string(self.category_color)
  obj["isPinned"] = Json::boolean(self.is_pinned)
  obj["publishedAt"] = opt_str_json(self.published_at)
  obj["expiresAt"] = opt_str_json(self.expires_at)
  obj["authorName"] = Json::string(self.author_name)
  obj["attachments"] = Json::array(self.attachments.map(a => a.to_json()))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PluginSettings {
  nudge_cooldown_minutes : Int32
  default_watermark : Bool
  default_comments_enabled : Bool
}

///|
pub fn PluginSettings::to_json(self : PluginSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["nudgeCooldownMinutes"] = Json::number(
    self.nudge_cooldown_minutes.to_double(),
  )
  obj["defaultWatermark"] = Json::boolean(self.default_watermark)
  obj["defaultCommentsEnabled"] = Json::boolean(self.default_comments_enabled)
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
  obj["token"] = opt_str_json(self.token)
  obj["name"] = Json::string(self.name)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UploadedFileRow {
  id : String
  announcement_id : String?
  original_name : String
  stored_name : String
  mime_type : String
  size : Int32
  uploader_id : Int32
  created_at : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ScheduleCheckResult {
  checked_at : String
  published_ids : Array[String]
  expired_ids : Array[String]
}

///|
pub fn ScheduleCheckResult::to_json(self : ScheduleCheckResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["checkedAt"] = Json::string(self.checked_at)
  obj["publishedIds"] = Json::array(self.published_ids.map(Json::string))
  obj["expiredIds"] = Json::array(self.expired_ids.map(Json::string))
  Json::object(obj)
}

///|
pub(all) struct CreateAnnouncementInput {
  title : String
  summary : String
  content_md : String
  category_id : String
  status : String
  is_pinned : Bool
  require_ack : Bool
  watermark_enabled : Bool
  comments_enabled : Bool
  scope_type : String
  scope_department_ids : Array[Int32]
  scope_department_names : Array[String]
  include_sub_departments : Bool
  scope_user_ids : Array[Int32]
  scope_users : Array[UserLite]
  target_user_ids : Array[Int32]
  target_users : Array[UserLite]
  scheduled_at : String?
  expires_at : String?
  public_enabled : Bool
  attachments : Array[AttachmentRef]
  author_id : Int32
  author_name : String
  author_avatar : String
}

///|
pub(all) struct UpdateAnnouncementPatch {
  title : String?
  summary : String?
  content_md : String?
  category_id : String?
  status : String?
  is_pinned : Bool?
  require_ack : Bool?
  watermark_enabled : Bool?
  comments_enabled : Bool?
  scope_type : String?
  scope_department_ids : Array[Int32]?
  scope_department_names : Array[String]?
  include_sub_departments : Bool?
  scope_user_ids : Array[Int32]?
  scope_users : Array[UserLite]?
  target_user_ids : Array[Int32]?
  target_users : Array[UserLite]?
  scheduled_at : String??
  published_at : String??
  expires_at : String??
  revoked_at : String??
  public_enabled : Bool?
  attachments : Array[AttachmentRef]?
}

///|
pub fn UpdateAnnouncementPatch::empty() -> UpdateAnnouncementPatch {
  {
    title: None,
    summary: None,
    content_md: None,
    category_id: None,
    status: None,
    is_pinned: None,
    require_ack: None,
    watermark_enabled: None,
    comments_enabled: None,
    scope_type: None,
    scope_department_ids: None,
    scope_department_names: None,
    include_sub_departments: None,
    scope_user_ids: None,
    scope_users: None,
    target_user_ids: None,
    target_users: None,
    scheduled_at: None,
    published_at: None,
    expires_at: None,
    revoked_at: None,
    public_enabled: None,
    attachments: None,
  }
}

///|
/// JSON helper utilities
pub fn opt_str_json(v : String?) -> Json {
  match v {
    Some(s) => Json::string(s)
    None => Json::null()
  }
}

///|
pub fn int_array_to_json(arr : Array[Int32]) -> Json {
  Json::array(arr.map(n => Json::number(n.to_double())))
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
      @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let parsed = @string.parse_int(s.trim().to_owned()) catch {
        _ => return None
      }
      Some(parsed)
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
pub fn json_int_array_from_value(v : Json) -> Array[Int32] {
  let out : Array[Int32] = []
  if v is Array(items) {
    for item in items {
      match item {
        Number(n, ..) => {
          let i = n.to_int()
          if i > 0 {
            out.push(i)
          }
        }
        String(s) => {
          let i = @string.parse_int(s.trim().to_owned()) catch { _ => continue }
          if i > 0 {
            out.push(i)
          }
        }
        _ => ()
      }
    }
  }
  out
}

///|
pub fn json_str_array_from_value(v : Json) -> Array[String] {
  let out : Array[String] = []
  if v is Array(items) {
    for item in items {
      if item is String(s) {
        out.push(s)
      }
    }
  }
  out
}

///|
pub fn parse_int_array_json(raw : String) -> Array[Int32] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  json_int_array_from_value(parsed)
}

///|
pub fn parse_str_array_json(raw : String) -> Array[String] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  json_str_array_from_value(parsed)
}

///|
pub fn parse_user_lite_value(v : Json) -> Array[UserLite] {
  let out : Array[UserLite] = []
  if v is Array(items) {
    for item in items {
      if item is Object(m) {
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
    }
  }
  out
}

///|
pub fn parse_user_lite_json(raw : String) -> Array[UserLite] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_user_lite_value(parsed)
}

///|
pub fn parse_attachments_value(v : Json) -> Array[AttachmentRef] {
  let out : Array[AttachmentRef] = []
  if v is Array(items) {
    for item in items {
      if item is Object(m) {
        let id = json_str(m, "id", "").trim().to_owned()
        let name = json_str(m, "name", "").trim().to_owned()
        let url = json_str(m, "url", "").trim().to_owned()
        if id != "" && name != "" && url != "" {
          let raw_size = json_int(m, "size", 0)
          out.push({
            id,
            name: if name.length() > 200 { name[:200].to_owned() } else { name },
            size: if raw_size < 0 { 0 } else { raw_size },
            mime_type: json_str(m, "mimeType", "application/octet-stream"),
            url: if url.length() > 500 { url[:500].to_owned() } else { url },
          })
        }
      }
    }
  }
  out
}

///|
pub fn parse_attachments_json(raw : String) -> Array[AttachmentRef] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_attachments_value(parsed)
}

///|
pub fn is_valid_hex_color(s : String) -> Bool {
  if s.length() != 7 || s[0] != '#' {
    return false
  }
  for i in 1..<7 {
    let c = s[i]
    let ok = (c >= '0' && c <= '9') ||
      (c >= 'a' && c <= 'f') ||
      (c >= 'A' && c <= 'F')
    if !ok {
      return false
    }
  }
  true
}

///|
/// Extract a plain-text summary (up to 140 Unicode chars) from Markdown when summary is omitted.
pub fn extract_summary_from_md(content_md : String) -> String {
  let buf = StringBuilder()
  let mut prev_space = true
  let mut char_count = 0
  for ch in content_md {
    let is_strip = ch == '#' ||
      ch == '>' ||
      ch == '*' ||
      ch == '`' ||
      ch == '[' ||
      ch == ']' ||
      ch == '(' ||
      ch == ')' ||
      ch == '_' ||
      ch == '~' ||
      ch == '|' ||
      ch == '-' ||
      ch == '\r' ||
      ch == '\n' ||
      ch == '\t' ||
      ch == ' '
    if is_strip {
      if !prev_space && char_count < 140 {
        buf.write_char(' ')
        char_count += 1
        prev_space = true
      }
    } else if char_count < 140 {
      buf.write_char(ch)
      char_count += 1
      prev_space = false
    } else {
      break
    }
  }
  buf.to_string().trim().to_owned()
}

///|
/// Parse an optional ISO timestamp field from a JSON body:
/// - key absent -> `None` (no change in PATCH)
/// - key present & null/"" -> `Some(None)` (clear)
/// - key present & valid ISO string -> `Some(Some(normalized_iso))`
/// - key present & invalid string -> raises `BadRequest`
pub fn parse_optional_iso_field(
  body : Map[String, Json],
  key : String,
) -> String?? raise @plugin_kit.ApiFail {
  match body.get(key) {
    None => None
    Some(Null) => Some(None)
    Some(String(raw)) => {
      let trimmed = raw.trim().to_owned()
      if trimmed == "" {
        Some(None)
      } else {
        match @plugin_kit.parse_iso_to_ms(trimmed) {
          Some(ms) => Some(Some(@plugin_kit.format_iso_ms(ms)))
          None =>
            raise @plugin_kit.BadRequest(
              "VALIDATION_ERROR",
              "无效的时间格式: \{key}",
            )
        }
      }
    }
    _ =>
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的时间格式: \{key}")
  }
}
