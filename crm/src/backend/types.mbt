///|
pub const APP_VERSION : String = "0.3.0"

///|
pub const DEFAULT_BOT_NAME : String = "CRM机器人"

///|
pub const MAX_UPLOAD_BYTES : Int = 20 * 1024 * 1024

///|
pub const UPLOAD_URL_PREFIX : String = "/apps/crm/api/uploads/"

///|
pub const DOWNLOAD_URL_PREFIX : String = "/apps/crm/api/downloads/"

///|
pub const SETTING_BOT_TOKEN : String = "bot_token"

///|
pub const SETTING_BOT_USERID : String = "bot_userid"

///|
pub const SETTING_BOT_NAME : String = "bot_name"

///|
pub const SETTING_NOTIFY_ENABLED : String = "notify_enabled"

///|
pub(all) struct AppConfig {
  data_dir : String
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  version : String
  dev_bypass_auth : Bool
  skip_seed : Bool
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AuthUser {
  user_id : Int32
  is_admin : Bool
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String?
  avatar : String?
}

///|
pub fn UserLite::to_json(self : UserLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email is Some(e) && e != "" {
    obj["email"] = Json::string(e)
  }
  if self.avatar is Some(a) && a != "" {
    obj["avatar"] = Json::string(a)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct OptionItem {
  id : Int32
  category : String
  value : String
  label : String
  tone : String
  sort_order : Int32
  archived : Int32
  created_at : String
}

///|
pub fn OptionItem::to_json(self : OptionItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["category"] = Json::string(self.category)
  obj["value"] = Json::string(self.value)
  obj["label"] = Json::string(self.label)
  obj["tone"] = Json::string(self.tone)
  obj["sort_order"] = Json::number(self.sort_order.to_double())
  obj["archived"] = Json::number(self.archived.to_double())
  obj["created_at"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub fn OptionItem::to_json_with_usage(self : OptionItem, usage : Int32) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["category"] = Json::string(self.category)
  obj["value"] = Json::string(self.value)
  obj["label"] = Json::string(self.label)
  obj["tone"] = Json::string(self.tone)
  obj["sort_order"] = Json::number(self.sort_order.to_double())
  obj["archived"] = Json::number(self.archived.to_double())
  obj["created_at"] = Json::string(self.created_at)
  obj["usage"] = Json::number(usage.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Customer {
  id : Int32
  name : String
  company : String?
  status : String
  source : String?
  tags : String?
  note : String?
  owner_id : Int32
  next_follow_at : String?
  created_by : Int32
  created_at : String
  updated_at : String
  include_last_follow : Bool
  last_follow_content : String?
  last_follow_at : String?
}

///|
pub fn Customer::to_json(self : Customer) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["company"] = opt_str_json(self.company)
  obj["status"] = Json::string(self.status)
  obj["source"] = opt_str_json(self.source)
  obj["tags"] = opt_str_json(self.tags)
  obj["note"] = opt_str_json(self.note)
  obj["owner_id"] = Json::number(self.owner_id.to_double())
  obj["next_follow_at"] = opt_str_json(self.next_follow_at)
  obj["created_by"] = Json::number(self.created_by.to_double())
  obj["created_at"] = Json::string(self.created_at)
  obj["updated_at"] = Json::string(self.updated_at)
  if self.include_last_follow {
    obj["last_follow_content"] = opt_str_json(self.last_follow_content)
    obj["last_follow_at"] = opt_str_json(self.last_follow_at)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Contact {
  id : Int32
  customer_id : Int32
  name : String
  title : String?
  phone : String?
  email : String?
  is_primary : Int32
  note : String?
  created_at : String
  updated_at : String
}

///|
pub fn Contact::to_json(self : Contact) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["customer_id"] = Json::number(self.customer_id.to_double())
  obj["name"] = Json::string(self.name)
  obj["title"] = opt_str_json(self.title)
  obj["phone"] = opt_str_json(self.phone)
  obj["email"] = opt_str_json(self.email)
  obj["is_primary"] = Json::number(self.is_primary.to_double())
  obj["note"] = opt_str_json(self.note)
  obj["created_at"] = Json::string(self.created_at)
  obj["updated_at"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Attachment {
  name : String
  url : String
  size : Int32
  mime : String
}

///|
pub fn Attachment::to_json(self : Attachment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(self.name)
  obj["url"] = Json::string(self.url)
  obj["size"] = Json::number(self.size.to_double())
  obj["mime"] = Json::string(self.mime)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UploadResult {
  name : String
  url : String
  size : Int32
  mime : String
  transparent : Bool
}

///|
pub fn UploadResult::to_json(self : UploadResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(self.name)
  obj["url"] = Json::string(self.url)
  obj["size"] = Json::number(self.size.to_double())
  obj["mime"] = Json::string(self.mime)
  obj["transparent"] = Json::boolean(self.transparent)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct FollowUp {
  id : Int32
  customer_id : Int32
  opportunity_id : Int32?
  content : String
  attachments : Array[Attachment]
  follow_by : Int32
  next_follow_at : String?
  created_at : String
}

///|
pub fn FollowUp::to_json(self : FollowUp) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["customer_id"] = Json::number(self.customer_id.to_double())
  obj["opportunity_id"] = opt_int_json(self.opportunity_id)
  obj["content"] = Json::string(self.content)
  obj["attachments"] = Json::array(self.attachments.map(a => a.to_json()))
  obj["follow_by"] = Json::number(self.follow_by.to_double())
  obj["next_follow_at"] = opt_str_json(self.next_follow_at)
  obj["created_at"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Opportunity {
  id : Int32
  customer_id : Int32
  title : String
  stage : String
  status : String
  owner_id : Int32
  amount : Double?
  expected_close_at : String?
  lost_reason : String?
  next_follow_at : String?
  created_by : Int32
  created_at : String
  updated_at : String
  include_last_follow : Bool
  last_follow_content : String?
  last_follow_at : String?
}

///|
pub fn Opportunity::to_json(self : Opportunity) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["customer_id"] = Json::number(self.customer_id.to_double())
  obj["title"] = Json::string(self.title)
  obj["stage"] = Json::string(self.stage)
  obj["status"] = Json::string(self.status)
  obj["owner_id"] = Json::number(self.owner_id.to_double())
  obj["amount"] = opt_double_json(self.amount)
  obj["expected_close_at"] = opt_str_json(self.expected_close_at)
  obj["lost_reason"] = opt_str_json(self.lost_reason)
  obj["next_follow_at"] = opt_str_json(self.next_follow_at)
  obj["created_by"] = Json::number(self.created_by.to_double())
  obj["created_at"] = Json::string(self.created_at)
  obj["updated_at"] = Json::string(self.updated_at)
  if self.include_last_follow {
    obj["last_follow_content"] = opt_str_json(self.last_follow_content)
    obj["last_follow_at"] = opt_str_json(self.last_follow_at)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TaskLink {
  id : Int32
  entity_type : String
  entity_id : Int32
  task_id : Int32
  dialog_id : Int32?
  title : String?
  created_by : Int32
  created_at : String
}

///|
pub fn TaskLink::to_json(self : TaskLink, warning? : String) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["entity_type"] = Json::string(self.entity_type)
  obj["entity_id"] = Json::number(self.entity_id.to_double())
  obj["task_id"] = Json::number(self.task_id.to_double())
  obj["dialog_id"] = opt_int_json(self.dialog_id)
  obj["title"] = opt_str_json(self.title)
  obj["created_by"] = Json::number(self.created_by.to_double())
  obj["created_at"] = Json::string(self.created_at)
  if warning is Some(w) && w != "" {
    obj["warning"] = Json::string(w)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct FollowItem {
  kind : String
  id : Int32
  title : String
  subtitle : String?
  owner_id : Int32
  status : String
  next_follow_at : String
  overdue : Int32
  customer_id : Int32
}

///|
pub fn FollowItem::to_json(self : FollowItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["kind"] = Json::string(self.kind)
  obj["id"] = Json::number(self.id.to_double())
  obj["title"] = Json::string(self.title)
  obj["subtitle"] = opt_str_json(self.subtitle)
  obj["owner_id"] = Json::number(self.owner_id.to_double())
  obj["status"] = Json::string(self.status)
  obj["next_follow_at"] = Json::string(self.next_follow_at)
  obj["overdue"] = Json::number(self.overdue.to_double())
  obj["customer_id"] = Json::number(self.customer_id.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DashboardStats {
  customers : Int32
  open_opportunities : Int32
  won : Int32
  open_amount : Double
  overdue_follow : Int32
}

///|
pub fn DashboardStats::to_json(self : DashboardStats) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["customers"] = Json::number(self.customers.to_double())
  obj["open_opportunities"] = Json::number(self.open_opportunities.to_double())
  obj["won"] = Json::number(self.won.to_double())
  obj["open_amount"] = Json::number(self.open_amount)
  obj["overdue_follow"] = Json::number(self.overdue_follow.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DueFollowTarget {
  entity_type : String
  entity_id : Int32
  name : String
  dialog_id : Int32
  next_follow_at : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BotConfig {
  token : String?
  userid : Int32?
  name : String?
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BackupEntry {
  name : String
  size : Int64
  created_at : String
}

///|
pub fn BackupEntry::to_json(self : BackupEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(self.name)
  obj["size"] = Json::number(self.size.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProjectColumnLite {
  id : Int32
  name : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ProjectLite {
  id : Int32
  name : String
  columns : Array[ProjectColumnLite]
}

///|
pub fn ProjectLite::to_json(self : ProjectLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["columns"] = Json::array(
    self.columns.map(c => {
      let co : Map[String, Json] = Map([])
      co["id"] = Json::number(c.id.to_double())
      co["name"] = Json::string(c.name)
      Json::object(co)
    }),
  )
  Json::object(obj)
}

///|
/// Distinguish absent JSON key vs explicit null vs explicit value for PATCH semantics.
#derive(Eq, @debug.Debug)
pub(all) enum PatchField[T] {
  Absent
  Clear
  Set(T)
}

///|
pub fn opt_str_json(v : String?) -> Json {
  match v {
    Some(s) => Json::string(s)
    None => Json::null()
  }
}

///|
pub fn opt_int_json(v : Int32?) -> Json {
  match v {
    Some(n) => Json::number(n.to_double())
    None => Json::null()
  }
}

///|
pub fn opt_double_json(v : Double?) -> Json {
  match v {
    Some(d) => Json::number(d)
    None => Json::null()
  }
}

///|
pub fn json_str(m : Map[String, Json], key : String, default_val : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => default_val
  }
}

///|
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    Some(Null) | None => None
    Some(Number(n, ..)) => Some(n.to_string())
    _ => None
  }
}

///|
pub fn json_patch_str(m : Map[String, Json], key : String) -> PatchField[String] {
  match m.get(key) {
    None => Absent
    Some(Null) => Clear
    Some(String(s)) => Set(s)
    Some(Number(n, ..)) => Set(n.to_string())
    _ => Absent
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
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int(t) catch { _ => return None })
      }
    }
    _ => None
  }
}

///|
pub fn json_opt_double(m : Map[String, Json], key : String) -> Double? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n)
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_double(t) catch { _ => return None })
      }
    }
    _ => None
  }
}

///|
pub fn json_patch_double(m : Map[String, Json], key : String) -> PatchField[Double] {
  match m.get(key) {
    None => Absent
    Some(Null) => Clear
    Some(Number(n, ..)) => Set(n)
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        Clear
      } else {
        let d = @string.parse_double(t) catch { _ => return Absent }
        Set(d)
      }
    }
    _ => Absent
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, default_val : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String("1")) | Some(String("true")) => true
    Some(String("0")) | Some(String("false")) => false
    _ => default_val
  }
}

///|
pub fn opportunity_status_label(status : String) -> String {
  match status {
    "open" => "进行中"
    "won" => "赢单"
    "lost" => "输单"
    other => if other == "" { "空" } else { other }
  }
}

///|
pub fn is_option_category(cat : String) -> Bool {
  cat == "customer_status" || cat == "opportunity_stage"
}

///|
pub fn is_option_tone(tone : String) -> Bool {
  match tone {
    "gray" | "blue" | "green" | "amber" | "red" | "violet" | "cyan" => true
    _ => false
  }
}

///|
pub fn can_access(user : AuthUser, owner_id : Int32) -> Bool {
  user.is_admin || user.user_id == owner_id
}
