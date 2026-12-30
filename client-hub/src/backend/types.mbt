///|
pub const APP_VERSION : String = "0.1.0"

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
  version : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  userimg : String
  is_admin : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["userimg"] = Json::string(self.userimg)
  m["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(m)
}

///|
pub struct ProjectRecord {
  id : String
  name : String
  client_name : String
  contact_name : String
  contact_email : String
  description : String
  welcome_message : String
  accent_color : String
  status : String
  owner_id : Int32
  owner_name : String
  share_token : String
  portal_enabled : Bool
  passcode_hash : String
  expires_at : String
  portal_visits : Int32
  last_visit_at : String
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
  // Aggregated counts for workbench overview
  milestone_total : Int32
  milestone_approved : Int32
  milestone_pending_acceptance : Int32
  deliverable_count : Int32
  download_count : Int32
  unread_client_comments : Int32
  pending_request_review : Int32
  request_total : Int32
  request_approved : Int32
}

///|
pub fn ProjectRecord::to_json(self : ProjectRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["clientName"] = Json::string(self.client_name)
  m["contactName"] = Json::string(self.contact_name)
  m["contactEmail"] = Json::string(self.contact_email)
  m["description"] = Json::string(self.description)
  m["welcomeMessage"] = Json::string(self.welcome_message)
  m["accentColor"] = Json::string(self.accent_color)
  m["status"] = Json::string(self.status)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["shareToken"] = Json::string(self.share_token)
  m["portalEnabled"] = Json::boolean(self.portal_enabled)
  m["hasPasscode"] = Json::boolean(self.passcode_hash != "")
  m["expiresAt"] = Json::string(self.expires_at)
  m["portalVisits"] = Json::number(self.portal_visits.to_double())
  m["lastClientVisitAt"] = Json::string(self.last_visit_at)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["milestoneTotal"] = Json::number(self.milestone_total.to_double())
  m["milestoneApproved"] = Json::number(self.milestone_approved.to_double())
  m["milestonePendingAcceptance"] = Json::number(
    self.milestone_pending_acceptance.to_double(),
  )
  m["deliverableCount"] = Json::number(self.deliverable_count.to_double())
  m["downloadCount"] = Json::number(self.download_count.to_double())
  m["unreadClientComments"] = Json::number(
    self.unread_client_comments.to_double(),
  )
  m["pendingRequestReview"] = Json::number(
    self.pending_request_review.to_double(),
  )
  m["requestTotal"] = Json::number(self.request_total.to_double())
  m["requestApproved"] = Json::number(self.request_approved.to_double())
  Json::object(m)
}

///|
pub fn ProjectRecord::to_public_json(self : ProjectRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["clientName"] = Json::string(self.client_name)
  m["contactName"] = Json::string(self.contact_name)
  m["description"] = Json::string(self.description)
  m["welcomeMessage"] = Json::string(self.welcome_message)
  m["accentColor"] = Json::string(self.accent_color)
  m["status"] = Json::string(self.status)
  m["ownerName"] = Json::string(self.owner_name)
  m["expiresAt"] = Json::string(self.expires_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct ProjectInput {
  name : String
  client_name : String
  contact_name : String
  contact_email : String
  description : String
  welcome_message : String
  accent_color : String
  status : String
  owner_id : Int32
  owner_name : String
  portal_enabled : Bool
  passcode : String
  clear_passcode : Bool
  expires_at : String
  template_id : String
}

///|
pub struct MilestoneRecord {
  id : String
  project_id : String
  title : String
  description : String
  due_date : String
  owner_id : Int32
  owner_name : String
  status : String
  sort_order : Int32
  accepted_by : String
  acceptance_note : String
  signature_type : String
  signature_data : String
  accepted_at : String
  created_at : String
  updated_at : String
}

///|
pub fn MilestoneRecord::to_json(self : MilestoneRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["title"] = Json::string(self.title)
  m["description"] = Json::string(self.description)
  m["dueDate"] = Json::string(self.due_date)
  m["ownerId"] = Json::number(self.owner_id.to_double())
  m["ownerName"] = Json::string(self.owner_name)
  m["status"] = Json::string(self.status)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  m["acceptedBy"] = Json::string(self.accepted_by)
  m["acceptanceNote"] = Json::string(self.acceptance_note)
  m["signatureType"] = Json::string(self.signature_type)
  m["signatureData"] = Json::string(self.signature_data)
  m["acceptedAt"] = Json::string(self.accepted_at)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct MilestoneInput {
  title : String
  description : String
  due_date : String
  owner_id : Int32
  owner_name : String
  status : String
  sort_order : Int32
}

///|
pub(all) struct AcceptanceInput {
  action : String
  signer_name : String
  note : String
  signature_type : String
  signature_data : String
}

///|
pub(all) struct DeliverableRecord {
  id : String
  project_id : String
  milestone_id : String
  package_name : String
  title : String
  version : String
  description : String
  kind : String
  file_name : String
  stored_name : String
  mime_type : String
  file_size : Int32
  external_url : String
  download_count : Int32
  uploaded_by : Int32
  uploaded_by_name : String
  created_at : String
}

///|
pub fn DeliverableRecord::to_json(self : DeliverableRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["milestoneId"] = Json::string(self.milestone_id)
  m["packageName"] = Json::string(self.package_name)
  m["title"] = Json::string(self.title)
  m["version"] = Json::string(self.version)
  m["description"] = Json::string(self.description)
  m["kind"] = Json::string(self.kind)
  m["fileName"] = Json::string(self.file_name)
  m["mimeType"] = Json::string(self.mime_type)
  m["fileSize"] = Json::number(self.file_size.to_double())
  m["externalUrl"] = Json::string(self.external_url)
  m["downloadCount"] = Json::number(self.download_count.to_double())
  m["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  m["uploadedByName"] = Json::string(self.uploaded_by_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct DownloadLogRecord {
  id : String
  project_id : String
  deliverable_id : String
  deliverable_title : String
  file_name : String
  actor_type : String
  actor_name : String
  visitor_ip : String
  user_agent : String
  downloaded_at : String
}

///|
pub fn DownloadLogRecord::to_json(self : DownloadLogRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["deliverableId"] = Json::string(self.deliverable_id)
  m["deliverableTitle"] = Json::string(self.deliverable_title)
  m["fileName"] = Json::string(self.file_name)
  m["actorType"] = Json::string(self.actor_type)
  m["actorName"] = Json::string(self.actor_name)
  m["visitorIp"] = Json::string(self.visitor_ip)
  m["userAgent"] = Json::string(self.user_agent)
  m["downloadedAt"] = Json::string(self.downloaded_at)
  Json::object(m)
}

///|
pub struct ProjectUpdateRecord {
  id : String
  project_id : String
  title : String
  content : String
  visibility : String
  kind : String
  author_id : Int32
  author_name : String
  created_at : String
}

///|
pub fn ProjectUpdateRecord::to_json(self : ProjectUpdateRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["title"] = Json::string(self.title)
  m["content"] = Json::string(self.content)
  m["visibility"] = Json::string(self.visibility)
  m["kind"] = Json::string(self.kind)
  m["authorId"] = Json::number(self.author_id.to_double())
  m["authorName"] = Json::string(self.author_name)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct CommentRecord {
  id : String
  project_id : String
  milestone_id : String
  author_role : String
  author_id : Int32
  author_name : String
  content : String
  is_read_by_team : Bool
  created_at : String
}

///|
pub fn CommentRecord::to_json(self : CommentRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["milestoneId"] = Json::string(self.milestone_id)
  m["authorRole"] = Json::string(self.author_role)
  m["authorId"] = Json::number(self.author_id.to_double())
  m["authorName"] = Json::string(self.author_name)
  m["content"] = Json::string(self.content)
  m["isReadByTeam"] = Json::boolean(self.is_read_by_team)
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub struct KpiSummary {
  active_projects : Int32
  pending_acceptances : Int32
  delivered_packages : Int32
  unread_client_comments : Int32
  pending_request_reviews : Int32
  total_projects : Int32
  total_downloads : Int32
}

///|
pub fn KpiSummary::to_json(self : KpiSummary) -> Json {
  let m : Map[String, Json] = Map([])
  m["activeProjects"] = Json::number(self.active_projects.to_double())
  m["pendingAcceptances"] = Json::number(self.pending_acceptances.to_double())
  m["deliveredPackages"] = Json::number(self.delivered_packages.to_double())
  m["unreadClientComments"] = Json::number(
    self.unread_client_comments.to_double(),
  )
  m["pendingRequestReviews"] = Json::number(
    self.pending_request_reviews.to_double(),
  )
  m["totalProjects"] = Json::number(self.total_projects.to_double())
  m["totalDownloads"] = Json::number(self.total_downloads.to_double())
  Json::object(m)
}

///|
pub(all) struct TemplateMilestoneItem {
  title : String
  description : String
  offset_days : Int32
}

///|
pub fn TemplateMilestoneItem::to_json(self : TemplateMilestoneItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["title"] = Json::string(self.title)
  m["description"] = Json::string(self.description)
  m["offsetDays"] = Json::number(self.offset_days.to_double())
  Json::object(m)
}

///|
pub(all) struct TemplateRequestItem {
  title : String
  description : String
  kind : String
  required : Bool
  offset_days : Int32
}

///|
pub fn TemplateRequestItem::to_json(self : TemplateRequestItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["title"] = Json::string(self.title)
  m["description"] = Json::string(self.description)
  m["kind"] = Json::string(self.kind)
  m["required"] = Json::boolean(self.required)
  m["offsetDays"] = Json::number(self.offset_days.to_double())
  Json::object(m)
}

///|
pub struct ProjectTemplateRecord {
  id : String
  name : String
  category : String
  description : String
  accent_color : String
  welcome_message : String
  milestones : Array[TemplateMilestoneItem]
  requests : Array[TemplateRequestItem]
  is_builtin : Bool
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
}

///|
pub fn ProjectTemplateRecord::to_json(self : ProjectTemplateRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["name"] = Json::string(self.name)
  m["category"] = Json::string(self.category)
  m["description"] = Json::string(self.description)
  m["accentColor"] = Json::string(self.accent_color)
  m["welcomeMessage"] = Json::string(self.welcome_message)
  m["milestones"] = Json::array(self.milestones.map(fn(x) { x.to_json() }))
  m["requests"] = Json::array(self.requests.map(fn(x) { x.to_json() }))
  m["isBuiltin"] = Json::boolean(self.is_builtin)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct ProjectTemplateInput {
  name : String
  category : String
  description : String
  accent_color : String
  welcome_message : String
  milestones : Array[TemplateMilestoneItem]
  requests : Array[TemplateRequestItem]
}

///|
pub struct ClientRequestRecord {
  id : String
  project_id : String
  title : String
  description : String
  kind : String
  required : Bool
  due_date : String
  status : String
  sort_order : Int32
  submitted_by : String
  submitted_note : String
  file_name : String
  stored_name : String
  mime_type : String
  file_size : Int32
  submitted_at : String
  review_note : String
  reviewed_by_id : Int32
  reviewed_by_name : String
  reviewed_at : String
  created_at : String
  updated_at : String
}

///|
pub fn ClientRequestRecord::to_json(self : ClientRequestRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["title"] = Json::string(self.title)
  m["description"] = Json::string(self.description)
  m["kind"] = Json::string(self.kind)
  m["required"] = Json::boolean(self.required)
  m["dueDate"] = Json::string(self.due_date)
  m["status"] = Json::string(self.status)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  m["submittedBy"] = Json::string(self.submitted_by)
  m["submittedNote"] = Json::string(self.submitted_note)
  m["fileName"] = Json::string(self.file_name)
  m["mimeType"] = Json::string(self.mime_type)
  m["fileSize"] = Json::number(self.file_size.to_double())
  m["submittedAt"] = Json::string(self.submitted_at)
  m["reviewNote"] = Json::string(self.review_note)
  m["reviewedById"] = Json::number(self.reviewed_by_id.to_double())
  m["reviewedByName"] = Json::string(self.reviewed_by_name)
  m["reviewedAt"] = Json::string(self.reviewed_at)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub(all) struct ClientRequestInput {
  title : String
  description : String
  kind : String
  required : Bool
  due_date : String
  sort_order : Int32
}

///|
pub struct PortalVisitRecord {
  id : String
  project_id : String
  visitor_name : String
  visitor_ip : String
  user_agent : String
  visited_at : String
}

///|
pub fn PortalVisitRecord::to_json(self : PortalVisitRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["projectId"] = Json::string(self.project_id)
  m["visitorName"] = Json::string(self.visitor_name)
  m["visitorIp"] = Json::string(self.visitor_ip)
  m["userAgent"] = Json::string(self.user_agent)
  m["visitedAt"] = Json::string(self.visited_at)
  Json::object(m)
}

///|
pub fn json_str(
  obj : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  match obj.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_string()
    _ => default_val
  }
}

///|
pub fn json_raw_str(
  obj : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  match obj.get(key) {
    Some(String(s)) => s
    _ => default_val
  }
}

///|
pub fn json_int(
  obj : Map[String, Json],
  key : String,
  default_val : Int32,
) -> Int32 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch {
      _ => default_val
    }
    _ => default_val
  }
}

///|
pub fn json_bool(
  obj : Map[String, Json],
  key : String,
  default_val : Bool,
) -> Bool {
  match obj.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
    _ => default_val
  }
}

///|
pub fn hash_passcode_with_salt(salt : String, passcode : String) -> String {
  let trimmed = passcode.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  let digest = @plugin_kit.sha256_hex(@utf8.encode(salt + ":" + trimmed))
  salt + ":" + digest
}

///|
pub async fn hash_passcode(passcode : String) -> String {
  let trimmed = passcode.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  let salt = @plugin_kit.random_hex(12)
  hash_passcode_with_salt(salt, trimmed)
}

///|
pub fn verify_passcode_hash(stored : String, candidate : String) -> Bool {
  if stored == "" {
    return true
  }
  let cand = candidate.trim().to_owned()
  if cand == "" {
    return false
  }
  let mut colon_idx : Int = -1
  for i in 0..<stored.length() {
    if stored[i] == ':' {
      colon_idx = i
      break
    }
  }
  if colon_idx <= 0 || colon_idx + 1 >= stored.length() {
    return false
  }
  let salt = stored[:colon_idx].to_owned()
  let expected_hex = stored[colon_idx + 1:].to_owned()
  let actual_hex = @plugin_kit.sha256_hex(@utf8.encode(salt + ":" + cand))
  @plugin_kit.constant_time_eq_str(actual_hex, expected_hex)
}

///|
pub fn normalize_project_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "preparing" | "delivering" | "accepting" | "completed" | "archived" =>
      raw.trim().to_owned().to_lower()
    _ => "delivering"
  }
}

///|
pub fn normalize_milestone_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "not_started"
    | "in_progress"
    | "pending_acceptance"
    | "approved"
    | "changes_requested" => raw.trim().to_owned().to_lower()
    _ => "not_started"
  }
}

///|
pub fn normalize_visibility(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "internal" => "internal"
    _ => "client"
  }
}

///|
pub fn normalize_accent_color(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s.length() == 7 && s[0] == '#' {
    let mut valid = true
    for i in 1..<7 {
      let c = s[i]
      let ok = (c >= '0' && c <= '9') ||
        (c >= 'a' && c <= 'f') ||
        (c >= 'A' && c <= 'F')
      if !ok {
        valid = false
        break
      }
    }
    if valid {
      return s
    }
  }
  "#2A74E8"
}

///|
pub fn validate_external_url(raw : String) -> String raise @plugin_kit.ApiFail {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    raise @plugin_kit.BadRequest("INVALID_URL", "外部交付链接不能为空")
  }
  match @plugin_kit.check_ssrf_url(trimmed, block_private=true) {
    Ok(u) => u
    Err(e) => raise e
  }
}

///|
pub fn is_portal_expired(expires_at : String, now_ms : Int64) -> Bool {
  let trimmed = expires_at.trim().to_owned()
  if trimmed == "" {
    return false
  }
  let target = if trimmed.length() == 10 {
    trimmed + "T23:59:59Z"
  } else {
    trimmed
  }
  match @plugin_kit.parse_iso_to_ms(target) {
    Some(ts) => now_ms > ts
    None => false
  }
}

///|
pub fn normalize_request_kind(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "confirm_only" => "confirm_only"
    _ => "file_upload"
  }
}

///|
pub fn normalize_request_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "pending" | "submitted" | "approved" | "revision_requested" =>
      raw.trim().to_owned().to_lower()
    _ => "pending"
  }
}

///|
pub fn normalize_template_category(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "software" | "brand" | "consulting" | "event" | "custom" =>
      raw.trim().to_owned().to_lower()
    _ => "custom"
  }
}

///|
pub fn parse_template_milestones_json(
  raw : String,
) -> Array[TemplateMilestoneItem] {
  let out : Array[TemplateMilestoneItem] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for item in arr {
        match item {
          Object(m) => {
            let title = json_str(m, "title", "")
            if title != "" {
              let offset = json_int(m, "offsetDays", 7)
              out.push({
                title,
                description: json_str(m, "description", ""),
                offset_days: if offset >= 0 { offset } else { 0 },
              })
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
pub fn serialize_template_milestones(
  items : Array[TemplateMilestoneItem],
) -> String {
  Json::array(items.map(fn(x) { x.to_json() })).stringify()
}

///|
pub fn parse_template_requests_json(raw : String) -> Array[TemplateRequestItem] {
  let out : Array[TemplateRequestItem] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for item in arr {
        match item {
          Object(m) => {
            let title = json_str(m, "title", "")
            if title != "" {
              let offset = json_int(m, "offsetDays", 5)
              out.push({
                title,
                description: json_str(m, "description", ""),
                kind: normalize_request_kind(json_str(m, "kind", "file_upload")),
                required: json_bool(m, "required", true),
                offset_days: if offset >= 0 { offset } else { 0 },
              })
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
pub fn serialize_template_requests(
  items : Array[TemplateRequestItem],
) -> String {
  Json::array(items.map(fn(x) { x.to_json() })).stringify()
}
