///|
pub const APP_VERSION : String = "0.4.1"

///|
pub const DEFAULT_BOT_NAME : String = "表单与问卷"

///|
pub const DEFAULT_TASK_TITLE_TEMPLATE : String = "[{{form_title}}] {{submitter}} 的提交"

///|
pub const OTHER_OPTION_PREFIX : String = "__other__:"

///|
pub const FIRST_PAGE_ID : String = "__first__"

///|
pub const SUBMIT_PAGE_TARGET : String = "__submit__"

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
pub(all) struct BotConfig {
  userid : Int32?
  token : String?
  name : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct FieldCondition {
  field_id : String
  operator : String // "equals" | "not_equals" | "includes"
  value : String
}

///|
pub fn FieldCondition::to_json(self : FieldCondition) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["fieldId"] = Json::string(self.field_id)
  obj["operator"] = Json::string(self.operator)
  obj["value"] = Json::string(self.value)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PageJumpRule {
  field_id : String
  operator : String // "equals" | "not_equals" | "includes"
  value : String
  target_page_id : String
}

///|
pub fn PageJumpRule::to_json(self : PageJumpRule) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["fieldId"] = Json::string(self.field_id)
  obj["operator"] = Json::string(self.operator)
  obj["value"] = Json::string(self.value)
  obj["targetPageId"] = Json::string(self.target_page_id)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct FormField {
  id : String
  ftype : String
  title : String
  description : String?
  placeholder : String?
  required : Bool
  options : Array[String]?
  option_quotas : Map[String, Int32]?
  allow_other : Bool?
  rating_max : Int32?
  max_files : Int32?
  max_file_size_mb : Int32?
  allowed_extensions : Array[String]?
  consent_text : String?
  condition : FieldCondition?
  page_jump : PageJumpRule?
}

///|
pub fn FormField::to_json(self : FormField) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["type"] = Json::string(self.ftype)
  obj["title"] = Json::string(self.title)
  if self.description is Some(d) {
    obj["description"] = Json::string(d)
  }
  if self.placeholder is Some(p) {
    obj["placeholder"] = Json::string(p)
  }
  obj["required"] = Json::boolean(self.required)
  if self.options is Some(opts) {
    obj["options"] = Json::array(opts.map(Json::string))
  }
  if self.option_quotas is Some(quotas) {
    let qm : Map[String, Json] = Map([])
    for k, v in quotas {
      qm[k] = Json::number(v.to_double())
    }
    obj["optionQuotas"] = Json::object(qm)
  }
  if self.allow_other is Some(ao) {
    obj["allowOther"] = Json::boolean(ao)
  }
  if self.rating_max is Some(rm) {
    obj["ratingMax"] = Json::number(rm.to_double())
  }
  if self.max_files is Some(mf) {
    obj["maxFiles"] = Json::number(mf.to_double())
  }
  if self.max_file_size_mb is Some(ms) {
    obj["maxFileSizeMb"] = Json::number(ms.to_double())
  }
  if self.allowed_extensions is Some(exts) {
    obj["allowedExtensions"] = Json::array(exts.map(Json::string))
  }
  if self.consent_text is Some(ct) {
    obj["consentText"] = Json::string(ct)
  }
  if self.condition is Some(cond) {
    obj["condition"] = cond.to_json()
  }
  if self.page_jump is Some(pj) {
    obj["pageJump"] = pj.to_json()
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct FormSettings {
  access_mode : String // "internal" | "public" | "password"
  anonymous : Bool
  access_password : String
  max_responses : Int32?
  deadline_at : String?
  limit_one_per_user : Bool
  success_message : String
  notify_user_ids : Array[Int32]
  auto_push_group_enabled : Bool
  target_dialog_id : Int32?
  target_dialog_name : String
  auto_create_task_enabled : Bool
  target_project_id : Int32?
  target_project_name : String
  task_title_template : String
  task_owner_ids : Array[Int32]
}

///|
pub fn default_form_settings() -> FormSettings {
  {
    access_mode: "public",
    anonymous: false,
    access_password: "",
    max_responses: None,
    deadline_at: None,
    limit_one_per_user: false,
    success_message: "",
    notify_user_ids: [],
    auto_push_group_enabled: false,
    target_dialog_id: None,
    target_dialog_name: "",
    auto_create_task_enabled: false,
    target_project_id: None,
    target_project_name: "",
    task_title_template: DEFAULT_TASK_TITLE_TEMPLATE,
    task_owner_ids: [],
  }
}

///|
pub fn FormSettings::to_json(self : FormSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["accessMode"] = Json::string(self.access_mode)
  obj["anonymous"] = Json::boolean(self.anonymous)
  obj["accessPassword"] = Json::string(self.access_password)
  obj["maxResponses"] = match self.max_responses {
    Some(n) => Json::number(n.to_double())
    None => Json::null()
  }
  obj["deadlineAt"] = match self.deadline_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["limitOnePerUser"] = Json::boolean(self.limit_one_per_user)
  obj["successMessage"] = Json::string(self.success_message)
  obj["notifyUserIds"] = Json::array(
    self.notify_user_ids.map(id => Json::number(id.to_double())),
  )
  obj["autoPushGroupEnabled"] = Json::boolean(self.auto_push_group_enabled)
  obj["targetDialogId"] = match self.target_dialog_id {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["targetDialogName"] = Json::string(self.target_dialog_name)
  obj["autoCreateTaskEnabled"] = Json::boolean(self.auto_create_task_enabled)
  obj["targetProjectId"] = match self.target_project_id {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["targetProjectName"] = Json::string(self.target_project_name)
  obj["taskTitleTemplate"] = Json::string(self.task_title_template)
  obj["taskOwnerIds"] = Json::array(
    self.task_owner_ids.map(id => Json::number(id.to_double())),
  )
  Json::object(obj)
}

///|
pub(all) struct FormDTO {
  id : String
  share_token : String
  title : String
  description : String
  status : String
  fields : Array[FormField]
  settings : FormSettings
  creator_id : Int32
  creator_name : String
  response_count : Int32
  option_usage : Map[String, Map[String, Int32]]?
  created_at : String
  updated_at : String
}

///|
pub fn option_usage_to_json(usage : Map[String, Map[String, Int32]]) -> Json {
  let outer : Map[String, Json] = Map([])
  for fid, counts in usage {
    let inner : Map[String, Json] = Map([])
    for opt, cnt in counts {
      inner[opt] = Json::number(cnt.to_double())
    }
    outer[fid] = Json::object(inner)
  }
  Json::object(outer)
}

///|
pub fn FormDTO::to_json(self : FormDTO) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["shareToken"] = Json::string(self.share_token)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["status"] = Json::string(self.status)
  obj["fields"] = Json::array(self.fields.map(f => f.to_json()))
  obj["settings"] = self.settings.to_json()
  obj["creatorId"] = Json::number(self.creator_id.to_double())
  obj["creatorName"] = Json::string(self.creator_name)
  obj["responseCount"] = Json::number(self.response_count.to_double())
  if self.option_usage is Some(u) {
    obj["optionUsage"] = option_usage_to_json(u)
  }
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
/// Strictly desensitized public form payload: never exposes accessPassword, notifyUserIds,
/// targetDialogId, targetProjectId, or taskOwnerIds.
pub fn FormDTO::to_public_json(
  self : FormDTO,
  password_unlocked~ : Bool = false,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Json {
  let closed_reason : String? = if self.status == "draft" {
    Some("not_published")
  } else if self.status == "paused" {
    Some("paused")
  } else if self.status == "archived" {
    Some("archived")
  } else if self.settings.max_responses is Some(max_r) &&
    self.response_count >= max_r {
    Some("quota_reached")
  } else if self.settings.deadline_at is Some(dl) &&
    is_deadline_passed(dl, now_ms) {
    Some("deadline_passed")
  } else {
    None
  }

  let requires_password = self.settings.access_mode == "password" &&
    self.settings.access_password != ""
  let unlocked = !requires_password || password_unlocked

  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["shareToken"] = Json::string(self.share_token)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["status"] = Json::string(self.status)
  obj["fields"] = if unlocked {
    Json::array(self.fields.map(f => f.to_json()))
  } else {
    Json::array([])
  }
  obj["accessMode"] = Json::string(self.settings.access_mode)
  obj["requiresPassword"] = Json::boolean(requires_password)
  obj["passwordUnlocked"] = Json::boolean(unlocked)
  obj["anonymous"] = Json::boolean(self.settings.anonymous)
  obj["maxResponses"] = match self.settings.max_responses {
    Some(n) => Json::number(n.to_double())
    None => Json::null()
  }
  obj["deadlineAt"] = match self.settings.deadline_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["limitOnePerUser"] = Json::boolean(self.settings.limit_one_per_user)
  obj["successMessage"] = Json::string(
    if self.settings.success_message != "" {
      self.settings.success_message
    } else {
      "提交成功，感谢您的参与！"
    },
  )
  obj["responseCount"] = Json::number(self.response_count.to_double())
  obj["optionUsage"] = if unlocked {
    match self.option_usage {
      Some(u) => option_usage_to_json(u)
      None => Json::object(Map([]))
    }
  } else {
    Json::object(Map([]))
  }
  obj["acceptingResponses"] = Json::boolean(closed_reason is None)
  obj["closedReason"] = match closed_reason {
    Some(r) => Json::string(r)
    None => Json::null()
  }
  Json::object(obj)
}

///|
pub(all) struct FormResponseDTO {
  id : String
  form_id : String
  answers : Map[String, Json]
  submitter_id : Int32?
  submitter_name : String
  submitter_avatar : String
  is_anonymous : Bool
  receipt_code : String?
  linked_task_id : Int32?
  linked_project_id : Int32?
  linked_task_title : String?
  submitted_at : String
}

///|
pub fn FormResponseDTO::to_json(self : FormResponseDTO) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["formId"] = Json::string(self.form_id)
  obj["answers"] = Json::object(self.answers)
  obj["submitterId"] = match self.submitter_id {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["submitterName"] = Json::string(self.submitter_name)
  if self.submitter_avatar != "" {
    obj["submitterAvatar"] = Json::string(self.submitter_avatar)
  }
  obj["isAnonymous"] = Json::boolean(self.is_anonymous)
  obj["receiptCode"] = match self.receipt_code {
    Some(rc) => Json::string(rc)
    None => Json::null()
  }
  obj["linkedTaskId"] = match self.linked_task_id {
    Some(tid) => Json::number(tid.to_double())
    None => Json::null()
  }
  obj["linkedProjectId"] = match self.linked_project_id {
    Some(pid) => Json::number(pid.to_double())
    None => Json::null()
  }
  obj["linkedTaskTitle"] = match self.linked_task_title {
    Some(tt) => Json::string(tt)
    None => Json::null()
  }
  obj["submittedAt"] = Json::string(self.submitted_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UploadedFileRecord {
  id : String
  form_id : String?
  field_id : String?
  kind : String // "image" | "file"
  original_name : String
  stored_name : String
  mime_type : String
  size : Int32
  created_at : String
}

///|
pub fn UploadedFileRecord::to_ref_json(self : UploadedFileRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.original_name)
  obj["size"] = Json::number(self.size.to_double())
  obj["mimeType"] = Json::string(self.mime_type)
  obj["url"] = Json::string("/apps/forms/api/uploads/\{self.id}")
  obj["kind"] = Json::string(self.kind)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DooTaskProjectLite {
  id : Int32
  name : String
  desc : String?
  personal : Int32?
}

///|
pub fn DooTaskProjectLite::to_json(self : DooTaskProjectLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  if self.desc is Some(d) && d != "" {
    obj["desc"] = Json::string(d)
  }
  if self.personal is Some(p) {
    obj["personal"] = Json::number(p.to_double())
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct DooTaskDialogLite {
  id : Int32
  name : String
  dtype : String?
  people : Int32?
}

///|
pub fn DooTaskDialogLite::to_json(self : DooTaskDialogLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  if self.dtype is Some(dt) && dt != "" {
    obj["type"] = Json::string(dt)
  }
  if self.people is Some(p) {
    obj["people"] = Json::number(p.to_double())
  }
  Json::object(obj)
}

///|
pub(all) struct FormTemplate {
  key : String
  category : String
  title_zh : String
  title_en : String
  description_zh : String
  description_en : String
  default_access_mode : String
  default_anonymous : Bool
  fields : Array[FormField]
  success_message_zh : String
  success_message_en : String
}

///|
pub fn FormTemplate::to_json(self : FormTemplate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["key"] = Json::string(self.key)
  obj["category"] = Json::string(self.category)
  let title_obj : Map[String, Json] = Map([])
  title_obj["zh"] = Json::string(self.title_zh)
  title_obj["en"] = Json::string(self.title_en)
  obj["title"] = Json::object(title_obj)
  let desc_obj : Map[String, Json] = Map([])
  desc_obj["zh"] = Json::string(self.description_zh)
  desc_obj["en"] = Json::string(self.description_en)
  obj["description"] = Json::object(desc_obj)
  obj["defaultAccessMode"] = Json::string(self.default_access_mode)
  obj["defaultAnonymous"] = Json::boolean(self.default_anonymous)
  obj["fields"] = Json::array(self.fields.map(f => f.to_json()))
  let sm_obj : Map[String, Json] = Map([])
  sm_obj["zh"] = Json::string(self.success_message_zh)
  sm_obj["en"] = Json::string(self.success_message_en)
  obj["successMessage"] = Json::object(sm_obj)
  Json::object(obj)
}

// ============================================================
// JSON Parsing Helpers
// ============================================================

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
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => {
      let i = n.to_int()
      if i.to_double() == n {
        Some(i)
      } else {
        None
      }
    }
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        let parsed = @string.parse_int(t) catch { _ => return None }
        Some(parsed)
      }
    }
    _ => None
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
pub fn json_opt_bool(m : Map[String, Json], key : String) -> Bool? {
  match m.get(key) {
    Some(True) => Some(true)
    Some(False) => Some(false)
    _ => None
  }
}

///|
pub fn json_positive_int_array(val : Json) -> Array[Int32] {
  let seen : Map[Int32, Bool] = Map([])
  let out : Array[Int32] = []
  match val {
    Array(items) =>
      for item in items {
        let n : Int32 = match item {
          Number(d, ..) => {
            let i = d.to_int()
            if i.to_double() == d { i } else { 0 }
          }
          String(s) =>
            @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
          _ => 0
        }
        if n > 0 && !seen.contains(n) {
          seen[n] = true
          out.push(n)
        }
      }
    _ => ()
  }
  out
}

///|
pub fn json_string_array(val : Json) -> Array[String] {
  let out : Array[String] = []
  match val {
    Array(items) =>
      for item in items {
        match item {
          String(s) => out.push(s)
          Number(n, ..) => out.push(n.to_string())
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_field_condition(val : Json?) -> FieldCondition? {
  match val {
    Some(Object(m)) => {
      let fid = json_str(m, "fieldId", "").trim().to_owned()
      if fid == "" {
        return None
      }
      let op_raw = json_str(m, "operator", "equals")
      let op = if op_raw == "equals" ||
        op_raw == "not_equals" ||
        op_raw == "includes" {
        op_raw
      } else {
        "equals"
      }
      Some({ field_id: fid, operator: op, value: json_str(m, "value", "") })
    }
    _ => None
  }
}

///|
pub fn parse_page_jump(val : Json?) -> PageJumpRule? {
  match val {
    Some(Object(m)) => {
      let fid = json_str(m, "fieldId", "").trim().to_owned()
      let target = json_str(m, "targetPageId", "").trim().to_owned()
      if fid == "" || target == "" {
        return None
      }
      let op_raw = json_str(m, "operator", "equals")
      let op = if op_raw == "equals" ||
        op_raw == "not_equals" ||
        op_raw == "includes" {
        op_raw
      } else {
        "equals"
      }
      Some({
        field_id: fid,
        operator: op,
        value: json_str(m, "value", ""),
        target_page_id: target,
      })
    }
    _ => None
  }
}

///|
pub fn parse_form_field(val : Json) -> FormField? {
  match val {
    Object(m) => {
      let id = json_str(m, "id", "").trim().to_owned()
      let ftype = json_str(m, "type", "").trim().to_owned()
      if id == "" || ftype == "" {
        return None
      }
      let title = json_str(m, "title", "")
      let description = json_opt_str(m, "description")
      let placeholder = json_opt_str(m, "placeholder")
      let required = json_bool(m, "required", false)
      let options : Array[String]? = match m.get("options") {
        Some(Array(_)) as arr => Some(json_string_array(arr.unwrap()))
        _ => None
      }
      let option_quotas : Map[String, Int32]? = match m.get("optionQuotas") {
        Some(Object(qm)) => {
          let out : Map[String, Int32] = Map([])
          for k, v in qm {
            match v {
              Number(n, ..) => {
                let i = n.to_int()
                if i.to_double() == n && i > 0 {
                  out[k] = i
                }
              }
              _ => ()
            }
          }
          Some(out)
        }
        _ => None
      }
      let allow_other = json_opt_bool(m, "allowOther")
      let rating_max = json_opt_int(m, "ratingMax")
      let max_files = json_opt_int(m, "maxFiles")
      let max_file_size_mb = json_opt_int(m, "maxFileSizeMb")
      let allowed_extensions : Array[String]? = match
        m.get("allowedExtensions") {
        Some(Array(_)) as arr => Some(json_string_array(arr.unwrap()))
        _ => None
      }
      let consent_text = json_opt_str(m, "consentText")
      let condition = parse_field_condition(m.get("condition"))
      let page_jump = parse_page_jump(m.get("pageJump"))
      Some({
        id,
        ftype,
        title,
        description,
        placeholder,
        required,
        options,
        option_quotas,
        allow_other,
        rating_max,
        max_files,
        max_file_size_mb,
        allowed_extensions,
        consent_text,
        condition,
        page_jump,
      })
    }
    _ => None
  }
}

///|
pub fn parse_form_fields_json(val : Json) -> Array[FormField] {
  let out : Array[FormField] = []
  match val {
    Array(items) =>
      for item in items {
        if parse_form_field(item) is Some(f) {
          out.push(f)
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_form_fields_str(raw : String) -> Array[FormField] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_form_fields_json(parsed)
}

///|
pub fn normalize_settings_from_map(
  m : Map[String, Json],
  base? : FormSettings,
) -> FormSettings {
  let prev = base.unwrap_or(default_form_settings())
  let access_mode = match json_opt_str(m, "accessMode") {
    Some("internal") => "internal"
    Some("public") => "public"
    Some("password") => "password"
    Some(_) => "public"
    None => prev.access_mode
  }
  let anonymous = match m.get("anonymous") {
    Some(_) => json_bool(m, "anonymous", prev.anonymous)
    None => prev.anonymous
  }
  let access_password = match m.get("accessPassword") {
    Some(String(s)) => s.trim().to_owned()
    Some(Null) => ""
    Some(_) => prev.access_password
    None => prev.access_password
  }
  let max_responses = match m.get("maxResponses") {
    Some(Null) => None
    Some(Number(n, ..)) => {
      let i = n.to_int()
      if i.to_double() == n && i > 0 { Some(i) } else { None }
    }
    Some(_) => None
    None => prev.max_responses
  }
  let deadline_at = match m.get("deadlineAt") {
    Some(Null) => None
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
    Some(_) => None
    None => prev.deadline_at
  }
  let limit_one_per_user = match m.get("limitOnePerUser") {
    Some(_) => json_bool(m, "limitOnePerUser", prev.limit_one_per_user)
    None => prev.limit_one_per_user
  }
  let success_message = match m.get("successMessage") {
    Some(String(s)) => s.trim().to_owned()
    Some(Null) => ""
    Some(_) => prev.success_message
    None => prev.success_message
  }
  let notify_user_ids = match m.get("notifyUserIds") {
    Some(v) => json_positive_int_array(v)
    None => prev.notify_user_ids
  }
  let auto_push_group_enabled = match m.get("autoPushGroupEnabled") {
    Some(_) =>
      json_bool(m, "autoPushGroupEnabled", prev.auto_push_group_enabled)
    None => prev.auto_push_group_enabled
  }
  let target_dialog_id = match m.get("targetDialogId") {
    Some(Null) => None
    Some(Number(n, ..)) => {
      let i = n.to_int()
      if i.to_double() == n && i > 0 { Some(i) } else { None }
    }
    Some(_) => None
    None => prev.target_dialog_id
  }
  let target_dialog_name = match m.get("targetDialogName") {
    Some(String(s)) => s.trim().to_owned()
    Some(Null) => ""
    Some(_) => prev.target_dialog_name
    None => prev.target_dialog_name
  }
  let auto_create_task_enabled = match m.get("autoCreateTaskEnabled") {
    Some(_) =>
      json_bool(m, "autoCreateTaskEnabled", prev.auto_create_task_enabled)
    None => prev.auto_create_task_enabled
  }
  let target_project_id = match m.get("targetProjectId") {
    Some(Null) => None
    Some(Number(n, ..)) => {
      let i = n.to_int()
      if i.to_double() == n && i > 0 { Some(i) } else { None }
    }
    Some(_) => None
    None => prev.target_project_id
  }
  let target_project_name = match m.get("targetProjectName") {
    Some(String(s)) => s.trim().to_owned()
    Some(Null) => ""
    Some(_) => prev.target_project_name
    None => prev.target_project_name
  }
  let task_title_template = match m.get("taskTitleTemplate") {
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { DEFAULT_TASK_TITLE_TEMPLATE } else { t }
    }
    Some(Null) => DEFAULT_TASK_TITLE_TEMPLATE
    Some(_) => prev.task_title_template
    None => prev.task_title_template
  }
  let task_owner_ids = match m.get("taskOwnerIds") {
    Some(v) => json_positive_int_array(v)
    None => prev.task_owner_ids
  }
  {
    access_mode,
    anonymous,
    access_password,
    max_responses,
    deadline_at,
    limit_one_per_user,
    success_message,
    notify_user_ids,
    auto_push_group_enabled,
    target_dialog_id,
    target_dialog_name,
    auto_create_task_enabled,
    target_project_id,
    target_project_name,
    task_title_template,
    task_owner_ids,
  }
}

///|
pub fn parse_settings_str(raw : String) -> FormSettings {
  let parsed = @json.parse(raw) catch { _ => return default_form_settings() }
  match parsed {
    Object(m) => normalize_settings_from_map(m)
    _ => default_form_settings()
  }
}

///|
pub fn parse_answers_str(raw : String) -> Map[String, Json] {
  let parsed = @json.parse(raw) catch { _ => return Map([]) }
  match parsed {
    Object(m) => m
    _ => Map([])
  }
}

///|
pub fn is_valid_form_status(s : String) -> Bool {
  s == "draft" || s == "published" || s == "paused" || s == "archived"
}

///|
pub fn is_deadline_passed(deadline_at : String, now_ms : Int64) -> Bool {
  match @plugin_kit.parse_iso_to_ms(deadline_at) {
    Some(ms) => now_ms > ms
    None => {
      // Handle `YYYY-MM-DDTHH:mm` without seconds/tz (datetime-local input, treat as UTC+8 PRC fallback or UTC)
      let trimmed = deadline_at.trim().to_owned()
      if trimmed.length() == 16 && (trimmed[10] == 'T' || trimmed[10] == ' ') {
        let iso = trimmed[:10].to_owned() + "T" + trimmed[11:].to_owned() + ":00+08:00"
        match @plugin_kit.parse_iso_to_ms(iso) {
          Some(ms2) => now_ms > ms2
          None => false
        }
      } else {
        false
      }
    }
  }
}
