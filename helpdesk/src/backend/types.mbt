///|
pub const APP_VERSION : String = "0.4.2"

///|
pub const DEFAULT_BOT_NAME : String = "工单中心"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  agent_user_ids : Array[Int32]
  skip_seed : Bool
  dev_bypass_auth : Bool
  version : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_agent : Bool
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
  obj["isAgent"] = Json::boolean(self.is_agent)
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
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
pub(all) struct UploadedFileRef {
  id : String
  name : String
  size : Int32
  mime_type : String
  url : String
  kind : String // "image" | "file"
}

///|
pub fn UploadedFileRef::to_json(self : UploadedFileRef) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["size"] = Json::number(self.size.to_double())
  obj["mimeType"] = Json::string(self.mime_type)
  obj["url"] = Json::string(self.url)
  obj["kind"] = Json::string(self.kind)
  Json::object(obj)
}

///|
pub fn uploaded_file_ref_from_json(j : Json) -> UploadedFileRef? {
  match j {
    Object(m) => {
      let id = json_str(m, "id", "").trim().to_owned()
      let name = json_str(m, "name", "").trim().to_owned()
      if id == "" || name == "" {
        return None
      }
      let size = json_int(m, "size", 0)
      let mime_type = json_str(m, "mimeType", "application/octet-stream")
      let url = json_str(m, "url", "/apps/helpdesk/api/uploads/\{id}")
      let raw_kind = json_str(m, "kind", "file")
      let kind = if raw_kind == "image" { "image" } else { "file" }
      Some({ id, name, size, mime_type, url, kind })
    }
    _ => None
  }
}

///|
pub fn parse_attachments_json(raw : String) -> Array[UploadedFileRef] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[UploadedFileRef] = []
      for item in items {
        if uploaded_file_ref_from_json(item) is Some(f) {
          out.push(f)
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn attachments_to_json(items : Array[UploadedFileRef]) -> Json {
  Json::array(items.map(f => f.to_json()))
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct StoredFileRecord {
  id : String
  ticket_id : String?
  kind : String
  original_name : String
  stored_name : String
  mime_type : String
  size : Int32
  created_at : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct QueueItem {
  id : String
  name : String
  description : String
  color : String
  sort_order : Int32
  assign_mode : String // "manual" | "round_robin" | "least_loaded"
  agent_user_ids : Array[Int32]
  last_assigned_user_id : Int32?
  created_at : String
}

///|
pub fn QueueItem::to_json(self : QueueItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["color"] = Json::string(self.color)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["assignMode"] = Json::string(self.assign_mode)
  obj["agentUserIds"] = Json::array(
    self.agent_user_ids.map(id => Json::number(id.to_double())),
  )
  obj["lastAssignedUserId"] = match self.last_assigned_user_id {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SlaPolicy {
  priority : String // "urgent" | "high" | "normal" | "low"
  first_response_minutes : Int32
  resolution_minutes : Int32
}

///|
pub fn SlaPolicy::to_json(self : SlaPolicy) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["priority"] = Json::string(self.priority)
  obj["firstResponseMinutes"] = Json::number(
    self.first_response_minutes.to_double(),
  )
  obj["resolutionMinutes"] = Json::number(self.resolution_minutes.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CannedResponse {
  id : String
  title : String
  content : String
  category : String
  created_at : String
}

///|
pub fn CannedResponse::to_json(self : CannedResponse) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["title"] = Json::string(self.title)
  obj["content"] = Json::string(self.content)
  obj["category"] = Json::string(self.category)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct FaqArticle {
  id : String
  title : String
  content : String
  keywords : String
  queue_id : String?
  published : Bool
  helpful_count : Int32
  usage_count : Int32
  updated_by : Int32?
  created_at : String
  updated_at : String
}

///|
pub fn FaqArticle::to_json(self : FaqArticle) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["title"] = Json::string(self.title)
  obj["content"] = Json::string(self.content)
  obj["keywords"] = Json::string(self.keywords)
  obj["queueId"] = match self.queue_id {
    Some(q) => Json::string(q)
    None => Json::null()
  }
  obj["published"] = Json::boolean(self.published)
  obj["helpfulCount"] = Json::number(self.helpful_count.to_double())
  obj["usageCount"] = Json::number(self.usage_count.to_double())
  obj["updatedBy"] = match self.updated_by {
    Some(u) => Json::number(u.to_double())
    None => Json::null()
  }
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub fn FaqArticle::to_public_suggestion_json(self : FaqArticle) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["title"] = Json::string(self.title)
  obj["content"] = Json::string(self.content)
  obj["queueId"] = match self.queue_id {
    Some(q) => Json::string(q)
    None => Json::null()
  }
  obj["helpfulCount"] = Json::number(self.helpful_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct MergedTicketRef {
  id : String
  code : String
  title : String
  created_at : String
}

///|
pub fn MergedTicketRef::to_json(self : MergedTicketRef) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["code"] = Json::string(self.code)
  obj["title"] = Json::string(self.title)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PortalSettings {
  enabled : Bool
  title : String
  subtitle : String
  default_queue_id : String
  logo_url : String
}

///|
pub fn PortalSettings::to_json(self : PortalSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["enabled"] = Json::boolean(self.enabled)
  obj["title"] = Json::string(self.title)
  obj["subtitle"] = Json::string(self.subtitle)
  obj["defaultQueueId"] = Json::string(self.default_queue_id)
  obj["logoUrl"] = Json::string(self.logo_url)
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
#derive(Eq, @debug.Debug)
pub(all) struct TicketSlaStatus {
  first_response : String // "ok" | "warning" | "breached" | "met"
  resolution : String // "ok" | "warning" | "breached" | "met"
  overall : String // "ok" | "warning" | "breached" | "met"
  next_due_at : String?
  remaining_ms : Int64?
  active_metric : String? // "first_response" | "resolution" | None
}

///|
pub fn TicketSlaStatus::to_json(self : TicketSlaStatus) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["firstResponse"] = Json::string(self.first_response)
  obj["resolution"] = Json::string(self.resolution)
  obj["overall"] = Json::string(self.overall)
  obj["nextDueAt"] = match self.next_due_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["remainingMs"] = match self.remaining_ms {
    Some(ms) => Json::number(ms.to_double())
    None => Json::null()
  }
  obj["activeMetric"] = match self.active_metric {
    Some(m) => Json::string(m)
    None => Json::null()
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Ticket {
  id : String
  ticket_no : String
  track_token : String
  title : String
  description : String
  status : String
  priority : String
  queue_id : String
  queue_name : String
  queue_color : String
  source : String
  requester_type : String
  requester_id : Int32?
  requester_name : String
  requester_email : String
  requester_avatar : String
  assignee_id : Int32?
  assignee_name : String
  assignee_avatar : String
  attachments : Array[UploadedFileRef]
  first_response_due_at : String
  first_responded_at : String?
  resolution_due_at : String
  resolved_at : String?
  closed_at : String?
  csat_score : Int32?
  csat_comment : String
  csat_submitted_at : String?
  merged_into_id : String?
  merged_into_code : String?
  sla_status : TicketSlaStatus
  comment_count : Int32
  created_at : String
  updated_at : String
}

///|
pub fn Ticket::to_json(self : Ticket) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["ticketNo"] = Json::string(self.ticket_no)
  obj["trackToken"] = Json::string(self.track_token)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["status"] = Json::string(self.status)
  obj["priority"] = Json::string(self.priority)
  obj["queueId"] = Json::string(self.queue_id)
  obj["queueName"] = Json::string(self.queue_name)
  obj["queueColor"] = Json::string(self.queue_color)
  obj["source"] = Json::string(self.source)
  obj["requesterType"] = Json::string(self.requester_type)
  obj["requesterId"] = match self.requester_id {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["requesterName"] = Json::string(self.requester_name)
  obj["requesterEmail"] = Json::string(self.requester_email)
  if self.requester_avatar != "" {
    obj["requesterAvatar"] = Json::string(self.requester_avatar)
  }
  obj["assigneeId"] = match self.assignee_id {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["assigneeName"] = Json::string(self.assignee_name)
  if self.assignee_avatar != "" {
    obj["assigneeAvatar"] = Json::string(self.assignee_avatar)
  }
  obj["attachments"] = attachments_to_json(self.attachments)
  obj["firstResponseDueAt"] = Json::string(self.first_response_due_at)
  obj["firstRespondedAt"] = match self.first_responded_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["resolutionDueAt"] = Json::string(self.resolution_due_at)
  obj["resolvedAt"] = match self.resolved_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["closedAt"] = match self.closed_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["csatScore"] = match self.csat_score {
    Some(sc) => Json::number(sc.to_double())
    None => Json::null()
  }
  obj["csatComment"] = Json::string(self.csat_comment)
  obj["csatSubmittedAt"] = match self.csat_submitted_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["mergedIntoId"] = match self.merged_into_id {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["mergedIntoCode"] = match self.merged_into_code {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["slaStatus"] = self.sla_status.to_json()
  obj["commentCount"] = Json::number(self.comment_count.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TicketComment {
  id : String
  ticket_id : String
  visibility : String // "public" | "internal"
  author_type : String // "agent" | "requester" | "guest" | "system"
  author_id : Int32?
  author_name : String
  author_avatar : String
  content : String
  attachments : Array[UploadedFileRef]
  created_at : String
}

///|
pub fn TicketComment::to_json(
  self : TicketComment,
  strip_author_id~ : Bool = false,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["ticketId"] = Json::string(self.ticket_id)
  obj["visibility"] = Json::string(self.visibility)
  obj["authorType"] = Json::string(self.author_type)
  obj["authorId"] = if strip_author_id {
    Json::null()
  } else {
    match self.author_id {
      Some(id) => Json::number(id.to_double())
      None => Json::null()
    }
  }
  obj["authorName"] = Json::string(self.author_name)
  if self.author_avatar != "" {
    obj["authorAvatar"] = Json::string(self.author_avatar)
  }
  obj["content"] = Json::string(self.content)
  obj["attachments"] = attachments_to_json(self.attachments)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PublicTicketView {
  ticket_no : String
  track_token : String
  title : String
  description : String
  status : String
  priority : String
  queue_name : String
  queue_color : String
  requester_name : String
  requester_email : String
  assignee_name : String
  attachments : Array[UploadedFileRef]
  first_response_due_at : String
  first_responded_at : String?
  resolution_due_at : String
  resolved_at : String?
  closed_at : String?
  csat_score : Int32?
  csat_comment : String
  csat_submitted_at : String?
  merged_into_code : String?
  sla_status : TicketSlaStatus
  comments : Array[TicketComment]
  created_at : String
  updated_at : String
}

///|
pub fn PublicTicketView::to_json(self : PublicTicketView) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["ticketNo"] = Json::string(self.ticket_no)
  obj["trackToken"] = Json::string(self.track_token)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["status"] = Json::string(self.status)
  obj["priority"] = Json::string(self.priority)
  obj["queueName"] = Json::string(self.queue_name)
  obj["queueColor"] = Json::string(self.queue_color)
  obj["requesterName"] = Json::string(self.requester_name)
  obj["requesterEmail"] = Json::string(self.requester_email)
  obj["assigneeName"] = Json::string(self.assignee_name)
  obj["attachments"] = attachments_to_json(self.attachments)
  obj["firstResponseDueAt"] = Json::string(self.first_response_due_at)
  obj["firstRespondedAt"] = match self.first_responded_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["resolutionDueAt"] = Json::string(self.resolution_due_at)
  obj["resolvedAt"] = match self.resolved_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["closedAt"] = match self.closed_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["csatScore"] = match self.csat_score {
    Some(sc) => Json::number(sc.to_double())
    None => Json::null()
  }
  obj["csatComment"] = Json::string(self.csat_comment)
  obj["csatSubmittedAt"] = match self.csat_submitted_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["mergedIntoCode"] = match self.merged_into_code {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["slaStatus"] = self.sla_status.to_json()
  obj["comments"] = Json::array(
    self.comments.map(c => c.to_json(strip_author_id=true)),
  )
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TicketCounts {
  all : Int32
  mine : Int32
  unassigned : Int32
  sla_risk : Int32
  submitted : Int32
}

///|
pub fn TicketCounts::to_json(self : TicketCounts) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["all"] = Json::number(self.all.to_double())
  obj["mine"] = Json::number(self.mine.to_double())
  obj["unassigned"] = Json::number(self.unassigned.to_double())
  obj["slaRisk"] = Json::number(self.sla_risk.to_double())
  obj["submitted"] = Json::number(self.submitted.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct QueueStat {
  queue_id : String
  queue_name : String
  color : String
  count : Int32
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PriorityStat {
  priority : String
  count : Int32
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TrendPoint {
  date : String
  created : Int32
  resolved : Int32
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AgentWorkloadStat {
  userid : Int32
  nickname : String
  avatar : String
  active_count : Int32
  resolved_count : Int32
  total_count : Int32
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AnalyticsSummary {
  total_tickets : Int32
  pending_tickets : Int32
  open_tickets : Int32
  in_progress_tickets : Int32
  pending_customer_tickets : Int32
  resolved_tickets : Int32
  closed_tickets : Int32
  sla_risk_count : Int32
  first_response_sla_rate : Int32
  resolution_sla_rate : Int32
  avg_resolution_minutes : Int32
  avg_csat_score : Double?
  csat_count : Int32
  by_queue : Array[QueueStat]
  by_priority : Array[PriorityStat]
  trend_7d : Array[TrendPoint]
  agent_workload : Array[AgentWorkloadStat]
}

///|
pub fn AnalyticsSummary::to_json(self : AnalyticsSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["totalTickets"] = Json::number(self.total_tickets.to_double())
  obj["pendingTickets"] = Json::number(self.pending_tickets.to_double())
  obj["openTickets"] = Json::number(self.open_tickets.to_double())
  obj["inProgressTickets"] = Json::number(self.in_progress_tickets.to_double())
  obj["pendingCustomerTickets"] = Json::number(
    self.pending_customer_tickets.to_double(),
  )
  obj["resolvedTickets"] = Json::number(self.resolved_tickets.to_double())
  obj["closedTickets"] = Json::number(self.closed_tickets.to_double())
  obj["slaRiskCount"] = Json::number(self.sla_risk_count.to_double())
  obj["firstResponseSlaRate"] = Json::number(
    self.first_response_sla_rate.to_double(),
  )
  obj["resolutionSlaRate"] = Json::number(self.resolution_sla_rate.to_double())
  obj["avgResolutionMinutes"] = Json::number(
    self.avg_resolution_minutes.to_double(),
  )
  obj["avgCsatScore"] = match self.avg_csat_score {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["csatCount"] = Json::number(self.csat_count.to_double())
  obj["byQueue"] = Json::array(
    self.by_queue.map(q => {
      let m : Map[String, Json] = Map([])
      m["queueId"] = Json::string(q.queue_id)
      m["queueName"] = Json::string(q.queue_name)
      m["color"] = Json::string(q.color)
      m["count"] = Json::number(q.count.to_double())
      Json::object(m)
    }),
  )
  obj["byPriority"] = Json::array(
    self.by_priority.map(p => {
      let m : Map[String, Json] = Map([])
      m["priority"] = Json::string(p.priority)
      m["count"] = Json::number(p.count.to_double())
      Json::object(m)
    }),
  )
  obj["trend7d"] = Json::array(
    self.trend_7d.map(d => {
      let m : Map[String, Json] = Map([])
      m["date"] = Json::string(d.date)
      m["created"] = Json::number(d.created.to_double())
      m["resolved"] = Json::number(d.resolved.to_double())
      Json::object(m)
    }),
  )
  obj["agentWorkload"] = Json::array(
    self.agent_workload.map(a => {
      let m : Map[String, Json] = Map([])
      m["userid"] = Json::number(a.userid.to_double())
      m["nickname"] = Json::string(a.nickname)
      if a.avatar != "" {
        m["avatar"] = Json::string(a.avatar)
      }
      m["activeCount"] = Json::number(a.active_count.to_double())
      m["resolvedCount"] = Json::number(a.resolved_count.to_double())
      m["totalCount"] = Json::number(a.total_count.to_double())
      Json::object(m)
    }),
  )
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DooTaskProjectLite {
  id : Int32
  name : String
  desc : String
}

///|
pub fn DooTaskProjectLite::to_json(self : DooTaskProjectLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  if self.desc != "" {
    obj["desc"] = Json::string(self.desc)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DooTaskTaskLite {
  id : Int32
  name : String
  project_id : Int32?
  project_name : String
  column_name : String
  completed : Bool
  complete_at : String?
  flow_item_name : String
  assignees : Array[UserLite]
  updated_at : String?
}

///|
pub fn DooTaskTaskLite::to_json(self : DooTaskTaskLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["projectId"] = match self.project_id {
    Some(pid) => Json::number(pid.to_double())
    None => Json::null()
  }
  obj["projectName"] = Json::string(self.project_name)
  obj["columnName"] = Json::string(self.column_name)
  obj["completed"] = Json::boolean(self.completed)
  obj["completeAt"] = match self.complete_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["flowItemName"] = Json::string(self.flow_item_name)
  obj["assignees"] = Json::array(self.assignees.map(u => u.to_json()))
  obj["updatedAt"] = match self.updated_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TicketTaskLink {
  id : String
  ticket_id : String
  task_id : Int32
  task_title : String
  project_id : Int32?
  project_name : String
  linked_by : Int32?
  created_at : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct EnrichedTicketTaskLink {
  id : String
  ticket_id : String
  task_id : Int32
  task_title : String
  project_id : Int32?
  project_name : String
  linked_by : Int32?
  created_at : String
  accessible : Bool
  completed : Bool
  complete_at : String?
  flow_item_name : String
  column_name : String
  assignees : Array[UserLite]
  updated_at : String?
}

///|
pub fn EnrichedTicketTaskLink::to_json(self : EnrichedTicketTaskLink) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["ticketId"] = Json::string(self.ticket_id)
  obj["taskId"] = Json::number(self.task_id.to_double())
  obj["taskTitle"] = Json::string(self.task_title)
  obj["projectId"] = match self.project_id {
    Some(pid) => Json::number(pid.to_double())
    None => Json::null()
  }
  obj["projectName"] = Json::string(self.project_name)
  obj["linkedBy"] = match self.linked_by {
    Some(uid) => Json::number(uid.to_double())
    None => Json::null()
  }
  obj["createdAt"] = Json::string(self.created_at)
  obj["accessible"] = Json::boolean(self.accessible)
  obj["completed"] = Json::boolean(self.completed)
  obj["completeAt"] = match self.complete_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["flowItemName"] = Json::string(self.flow_item_name)
  obj["columnName"] = Json::string(self.column_name)
  obj["assignees"] = Json::array(self.assignees.map(u => u.to_json()))
  obj["updatedAt"] = match self.updated_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AutoAssignResult {
  assignee_id : Int32
  strategy : String // "round_robin" | "least_loaded"
}

///|
// ---- JSON helper functions ----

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
    Some(String(s)) => parse_int32(s).unwrap_or(default_val)
    _ => default_val
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => parse_int32(s)
    _ => None
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, default_val : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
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
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32]? {
  match m.get(key) {
    Some(Array(items)) => {
      let out : Array[Int32] = []
      for item in items {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 {
              out.push(v)
            }
          }
          String(s) =>
            if parse_int32(s) is Some(v) && v > 0 {
              out.push(v)
            }
          _ => ()
        }
      }
      Some(out)
    }
    _ => None
  }
}

///|
pub fn parse_int32(raw : String) -> Int32? {
  let s = raw.trim().to_owned()
  if s == "" {
    return None
  }
  let mut neg = false
  let mut idx = 0
  if s[0] == '-' {
    neg = true
    idx = 1
  } else if s[0] == '+' {
    idx = 1
  }
  if idx >= s.length() {
    return None
  }
  let mut acc : Int64 = 0L
  while idx < s.length() {
    let c = s[idx].to_int()
    if c < 48 || c > 57 {
      return None
    }
    acc = acc * 10L + (c - 48).to_int64()
    if acc > 2_147_483_648L {
      return None
    }
    idx += 1
  }
  let val = if neg { -acc } else { acc }
  Some(val.to_int())
}
