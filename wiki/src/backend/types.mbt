///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const MAX_IMAGE_UPLOAD_BYTES : Int32 = 10 * 1024 * 1024

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
  dev_bypass_auth : Bool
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
  dept_ids : Array[Int32]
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
  obj["departmentIds"] = Json::array(
    self.dept_ids.map(id => Json::number(id.to_double())),
  )
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  level : Int32
  member_count : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["level"] = Json::number(self.level.to_double())
  obj["memberCount"] = Json::number(self.member_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct WikiSpace {
  id : String
  slug : String
  name : String
  description : String
  icon : String
  access_scope : String // "all_write" | "all_read" | "restricted"
  allowed_user_ids : Array[Int32]
  allowed_dept_ids : Array[Int32]
  is_public : Bool
  public_title : String
  public_subtitle : String
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
  doc_count : Int32
  published_count : Int32
  stale_count : Int32
}

///|
pub fn WikiSpace::can_read(self : WikiSpace, user : AuthUser) -> Bool {
  if user.is_admin || self.created_by == user.userid {
    return true
  }
  if self.access_scope == "all_write" || self.access_scope == "all_read" {
    return true
  }
  if self.allowed_user_ids.contains(user.userid) {
    return true
  }
  for d in user.dept_ids {
    if self.allowed_dept_ids.contains(d) {
      return true
    }
  }
  false
}

///|
pub fn WikiSpace::can_write(self : WikiSpace, user : AuthUser) -> Bool {
  if user.is_admin || self.created_by == user.userid {
    return true
  }
  if self.access_scope == "all_write" {
    return true
  }
  if self.access_scope == "restricted" {
    if self.allowed_user_ids.contains(user.userid) {
      return true
    }
    for d in user.dept_ids {
      if self.allowed_dept_ids.contains(d) {
        return true
      }
    }
  }
  false
}

///|
pub fn WikiSpace::can_manage(self : WikiSpace, user : AuthUser) -> Bool {
  user.is_admin || self.created_by == user.userid
}

///|
pub fn WikiSpace::to_json(self : WikiSpace, user : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["slug"] = Json::string(self.slug)
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["icon"] = Json::string(self.icon)
  obj["accessScope"] = Json::string(self.access_scope)
  obj["allowedUserIds"] = Json::array(
    self.allowed_user_ids.map(id => Json::number(id.to_double())),
  )
  obj["allowedDeptIds"] = Json::array(
    self.allowed_dept_ids.map(id => Json::number(id.to_double())),
  )
  obj["isPublic"] = Json::boolean(self.is_public)
  obj["publicTitle"] = Json::string(self.public_title)
  obj["publicSubtitle"] = Json::string(self.public_subtitle)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["docCount"] = Json::number(self.doc_count.to_double())
  obj["publishedCount"] = Json::number(self.published_count.to_double())
  obj["staleCount"] = Json::number(self.stale_count.to_double())
  obj["canWrite"] = Json::boolean(self.can_write(user))
  obj["canManage"] = Json::boolean(self.can_manage(user))
  Json::object(obj)
}

///|
/// Public sanitized space DTO: strictly excludes owner/creator/members/depts/internal counts.
pub fn WikiSpace::to_public_json(self : WikiSpace) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["slug"] = Json::string(self.slug)
  obj["name"] = Json::string(
    if self.public_title.trim().to_owned() != "" {
      self.public_title
    } else {
      self.name
    },
  )
  obj["description"] = Json::string(
    if self.public_subtitle.trim().to_owned() != "" {
      self.public_subtitle
    } else {
      self.description
    },
  )
  obj["icon"] = Json::string(self.icon)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct WikiDoc {
  id : String
  space_id : String
  parent_id : String?
  slug : String
  title : String
  summary : String
  content_md : String
  status : String // "draft" | "published" | "needs_review"
  sort_order : Int32
  is_pinned : Bool
  require_ack : Bool
  review_cycle_days : Int32 // 0 means no cycle
  review_due_at : String // "" or "YYYY-MM-DD"
  owner_user_id : Int32
  owner_name : String
  updated_by : Int32
  updated_by_name : String
  version_num : Int32
  view_count : Int32
  published_at : String
  created_at : String
  updated_at : String
}

///|
pub fn is_doc_stale(doc : WikiDoc, today_ymd : String) -> Bool {
  if doc.status == "needs_review" {
    return true
  }
  if doc.status == "published" &&
    doc.review_due_at != "" &&
    doc.review_due_at.length() >= 10 {
    let due_date = doc.review_due_at[:10].to_owned()
    return due_date < today_ymd
  }
  false
}

///|
pub fn WikiDoc::to_summary_json(self : WikiDoc, today_ymd : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["spaceId"] = Json::string(self.space_id)
  match self.parent_id {
    Some(pid) if pid != "" => obj["parentId"] = Json::string(pid)
    _ => obj["parentId"] = Json::null()
  }
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["summary"] = Json::string(self.summary)
  obj["status"] = Json::string(self.status)
  obj["isStale"] = Json::boolean(is_doc_stale(self, today_ymd))
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["isPinned"] = Json::boolean(self.is_pinned)
  obj["requireAck"] = Json::boolean(self.require_ack)
  obj["reviewCycleDays"] = Json::number(self.review_cycle_days.to_double())
  obj["reviewDueAt"] = Json::string(self.review_due_at)
  obj["ownerUserId"] = Json::number(self.owner_user_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["updatedBy"] = Json::number(self.updated_by.to_double())
  obj["updatedByName"] = Json::string(self.updated_by_name)
  obj["versionNum"] = Json::number(self.version_num.to_double())
  obj["viewCount"] = Json::number(self.view_count.to_double())
  obj["publishedAt"] = Json::string(self.published_at)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn WikiDoc::to_detail_json(self : WikiDoc, today_ymd : String) -> Json {
  let base = self.to_summary_json(today_ymd)
  match base {
    Object(obj) => {
      obj["contentMd"] = Json::string(self.content_md)
      Json::object(obj)
    }
    _ => base
  }
}

///|
/// Public sanitized tree item DTO: NO owner, NO creator, NO review dates, NO acks, NO comments.
pub fn WikiDoc::to_public_nav_json(self : WikiDoc) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  match self.parent_id {
    Some(pid) if pid != "" => obj["parentId"] = Json::string(pid)
    _ => obj["parentId"] = Json::null()
  }
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["summary"] = Json::string(self.summary)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
/// Public sanitized full document DTO: strictly omits all internal metadata.
pub fn WikiDoc::to_public_detail_json(
  self : WikiDoc,
  helpful_yes : Int32,
  helpful_no : Int32,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  match self.parent_id {
    Some(pid) if pid != "" => obj["parentId"] = Json::string(pid)
    _ => obj["parentId"] = Json::null()
  }
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["summary"] = Json::string(self.summary)
  obj["contentMd"] = Json::string(self.content_md)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["publishedAt"] = Json::string(self.published_at)
  obj["helpfulYes"] = Json::number(helpful_yes.to_double())
  obj["helpfulNo"] = Json::number(helpful_no.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DocVersion {
  id : String
  doc_id : String
  version_num : Int32
  title : String
  summary : String
  content_md : String
  change_note : String
  status : String
  author_id : Int32
  author_name : String
  created_at : String
}

///|
pub fn DocVersion::to_json(self : DocVersion, include_content~ : Bool = true) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["docId"] = Json::string(self.doc_id)
  obj["versionNum"] = Json::number(self.version_num.to_double())
  obj["title"] = Json::string(self.title)
  obj["summary"] = Json::string(self.summary)
  if include_content {
    obj["contentMd"] = Json::string(self.content_md)
  }
  obj["changeNote"] = Json::string(self.change_note)
  obj["status"] = Json::string(self.status)
  obj["authorId"] = Json::number(self.author_id.to_double())
  obj["authorName"] = Json::string(self.author_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DocAck {
  doc_id : String
  user_id : Int32
  user_name : String
  user_avatar : String
  acked_version : Int32
  acked_at : String
}

///|
pub fn DocAck::to_json(self : DocAck) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["docId"] = Json::string(self.doc_id)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["userAvatar"] = Json::string(self.user_avatar)
  obj["ackedVersion"] = Json::number(self.acked_version.to_double())
  obj["ackedAt"] = Json::string(self.acked_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DocComment {
  id : String
  doc_id : String
  user_id : Int32
  user_name : String
  user_avatar : String
  content : String
  created_at : String
}

///|
pub fn DocComment::to_json(self : DocComment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["docId"] = Json::string(self.doc_id)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["userAvatar"] = Json::string(self.user_avatar)
  obj["content"] = Json::string(self.content)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DocFeedback {
  id : String
  space_id : String
  doc_id : String
  doc_title : String
  doc_slug : String
  helpful : Bool
  reason : String
  resolved : Bool
  created_at : String
}

///|
pub fn DocFeedback::to_json(self : DocFeedback) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["spaceId"] = Json::string(self.space_id)
  obj["docId"] = Json::string(self.doc_id)
  obj["docTitle"] = Json::string(self.doc_title)
  obj["docSlug"] = Json::string(self.doc_slug)
  obj["helpful"] = Json::boolean(self.helpful)
  obj["reason"] = Json::string(self.reason)
  obj["resolved"] = Json::boolean(self.resolved)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SearchHit {
  doc_id : String
  space_id : String
  space_name : String
  space_slug : String
  doc_slug : String
  title : String
  snippet : String
  status : String
  score : Double
  updated_at : String
}

///|
pub fn SearchHit::to_json(self : SearchHit, is_public~ : Bool = false) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["docId"] = Json::string(self.doc_id)
  if !is_public {
    obj["spaceId"] = Json::string(self.space_id)
    obj["spaceName"] = Json::string(self.space_name)
    obj["status"] = Json::string(self.status)
  }
  obj["spaceSlug"] = Json::string(self.space_slug)
  obj["docSlug"] = Json::string(self.doc_slug)
  obj["title"] = Json::string(self.title)
  obj["snippet"] = Json::string(self.snippet)
  obj["score"] = Json::number(self.score)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AttachmentRecord {
  id : String
  space_id : String
  doc_id : String
  filename : String
  storage_name : String
  mime : String
  size_bytes : Int32
  uploaded_by : Int32
  is_public : Bool
  created_at : String
}

///|
pub fn json_str(m : Map[String, Json], key : String, default_val : String) -> String {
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
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  let seen : Map[Int32, Bool] = Map([])
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        let id = match item {
          Number(n, ..) => n.to_int()
          String(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
          _ => 0
        }
        if id > 0 && !seen.contains(id) {
          seen[id] = true
          out.push(id)
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_int_array_json(raw : String) -> Array[Int32] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(arr) => {
      let out : Array[Int32] = []
      for item in arr {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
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

///|
pub fn int_array_to_json_str(ids : Array[Int32]) -> String {
  Json::array(ids.map(id => Json::number(id.to_double()))).stringify()
}

///|
pub fn normalize_slug(raw : String, fallback~ : String = "page") -> String {
  let lower = raw.trim().to_owned().to_lower()
  let buf = StringBuilder()
  let mut last_dash = false
  for ch in lower {
    let ok = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
    if ok {
      buf.write_char(ch)
      last_dash = false
    } else if ch == '-' || ch == '_' || ch == ' ' || ch == '/' {
      if !last_dash && buf.to_string().length() > 0 {
        buf.write_char('-')
        last_dash = true
      }
    }
  }
  let mut res = buf.to_string()
  while res.length() > 0 && res[res.length() - 1] == '-' {
    res = res[:res.length() - 1].to_owned()
  }
  if res.length() > 64 {
    res = res[:64].to_owned()
  }
  if res == "" {
    fallback
  } else {
    res
  }
}

///|
pub fn normalize_access_scope(raw : String) -> String {
  match raw.trim().to_owned() {
    "all_read" => "all_read"
    "restricted" => "restricted"
    _ => "all_write"
  }
}

///|
pub fn normalize_doc_status(raw : String) -> String {
  match raw.trim().to_owned() {
    "published" => "published"
    "needs_review" => "needs_review"
    _ => "draft"
  }
}

///|
pub fn add_days_to_utc_date(now_ms : Int64, days : Int32) -> String {
  let target_ms = now_ms + days.to_int64() * 86_400_000L
  @plugin_kit.format_date_utc(target_ms)
}
