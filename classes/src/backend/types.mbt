///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_WORKSPACE_ID : String = "ws_default"

///|
pub const DEFAULT_DOMAIN_ID : String = "classes"

///|
pub const DEFAULT_TRAVEL_BUFFER_MINUTES : Int32 = 90

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  teacher_user_ids : Array[Int32]
  reviewer_user_ids : Array[Int32]
  guardian_viewer_ids : Array[Int32]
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
  is_academic : Bool
  is_teacher : Bool
  is_reviewer : Bool
  can_view_guardian_contact : Bool
  is_guardian : Bool
  is_ai : Bool
  token : String
}

///|
pub fn AuthUser::roles_list(self : AuthUser) -> Array[String] {
  let roles : Array[String] = []
  if self.is_admin {
    roles.push("admin")
  }
  if self.is_academic {
    roles.push("academic")
  }
  if self.is_teacher {
    roles.push("teacher")
  }
  if self.is_reviewer {
    roles.push("reviewer")
  }
  if self.can_view_guardian_contact {
    roles.push("guardian_viewer")
  }
  if self.is_guardian {
    roles.push("guardian")
  }
  if roles.is_empty() {
    roles.push("viewer")
  }
  roles
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let perms : Map[String, Json] = Map([])
  perms["manage_classes"] = Json::boolean(self.is_academic && !self.is_ai)
  perms["manage_schedule"] = Json::boolean(self.is_academic && !self.is_ai)
  perms["record_attendance"] = Json::boolean(
    (self.is_teacher || self.is_academic) && !self.is_ai,
  )
  perms["confirm_attendance"] = Json::boolean(
    (self.is_reviewer || self.is_academic) && !self.is_ai,
  )
  perms["review_hours"] = Json::boolean(self.is_reviewer && !self.is_ai)
  perms["view_guardian_contact"] = Json::boolean(
    self.can_view_guardian_contact && !self.is_ai,
  )
  perms["manage_settings"] = Json::boolean(self.is_admin && !self.is_ai)

  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["is_admin"] = Json::boolean(self.is_admin)
  m["is_academic"] = Json::boolean(self.is_academic)
  m["is_teacher"] = Json::boolean(self.is_teacher)
  m["is_reviewer"] = Json::boolean(self.is_reviewer)
  m["can_view_guardian_contact"] = Json::boolean(self.can_view_guardian_contact)
  m["is_guardian"] = Json::boolean(self.is_guardian)
  m["is_ai"] = Json::boolean(self.is_ai)
  m["roles"] = Json::array(self.roles_list().map(fn(r) { Json::string(r) }))
  m["permissions"] = Json::object(perms)
  Json::object(m)
}

///|
pub fn require_human(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  if user.is_ai {
    raise @plugin_kit.Forbidden(
      "该操作属于人工复核动作（H），禁止 AI 自动执行",
    )
  }
}

///|
pub fn require_academic(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  require_human(user)
  if !user.is_academic && !user.is_admin {
    raise @plugin_kit.Forbidden("需要教务主管或排课员权限")
  }
}

///|
pub fn require_reviewer(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  require_human(user)
  if !user.is_reviewer && !user.is_admin {
    raise @plugin_kit.Forbidden("需要独立复核人权限")
  }
}

///|
pub fn require_admin(user : AuthUser) -> Unit raise @plugin_kit.ApiFail {
  require_human(user)
  if !user.is_admin {
    raise @plugin_kit.Forbidden("需要管理员权限")
  }
}

///|
pub fn normalize_avatar(
  raw : String,
  dootask_server~ : String = "",
) -> String {
  let _ = dootask_server
  let s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    return "/" + s[14:].to_owned()
  }
  if s.has_prefix("{{RemoteURL}}") {
    return "/" + s[13:].to_owned()
  }
  s
}

///|
pub fn json_str(
  obj : Map[String, Json],
  key : String,
  default_val~ : String = "",
) -> String {
  match obj.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_int64().to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => default_val
  }
}

///|
pub fn json_raw_str(
  obj : Map[String, Json],
  key : String,
  default_val~ : String = "",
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
  default_val~ : Int32 = 0,
) -> Int32 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_opt_int(obj : Map[String, Json], key : String) -> Int32? {
  match obj.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int(t)) catch { _ => None }
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(
  obj : Map[String, Json],
  key : String,
  default_val~ : Bool = false,
) -> Bool {
  match obj.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let lower = s.trim().to_owned().to_lower()
      lower == "true" || lower == "1" || lower == "yes"
    }
    _ => default_val
  }
}

///|
pub fn json_arr(obj : Map[String, Json], key : String) -> Array[Json] {
  match obj.get(key) {
    Some(Array(a)) => a
    _ => []
  }
}

///|
pub fn json_str_arr(obj : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  for item in json_arr(obj, key) {
    match item {
      String(s) => {
        let t = s.trim().to_owned()
        if t != "" {
          out.push(t)
        }
      }
      _ => ()
    }
  }
  out
}

///|
pub fn json_int_num(v : Int32) -> Json {
  Json::number(v.to_double())
}

///|
pub fn json_int64_num(v : Int64) -> Json {
  Json::number(v.to_double())
}

///|
pub fn json_obj_of(pairs : Array[(String, Json)]) -> Json {
  let m : Map[String, Json] = Map([])
  for p in pairs {
    m[p.0] = p.1
  }
  Json::object(m)
}

///|
pub fn mask_contact(contact : String) -> String {
  let s = contact.trim().to_owned()
  let n = s.length()
  if n == 0 {
    return ""
  }
  if n <= 4 {
    return "****"
  }
  if n >= 11 {
    return s[:3].to_owned() + "****" + s[n - 4:].to_owned()
  }
  s[:2].to_owned() + "****" + s[n - 2:].to_owned()
}

///|
pub fn csv_safe_cell(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  let safe = if trimmed.length() > 0 {
    let first = trimmed[0]
    if first == '=' || first == '+' || first == '-' || first == '@' ||
      first == '\t' || first == '\r' {
      "'" + raw
    } else {
      raw
    }
  } else {
    raw
  }
  @plugin_kit.csv_escape(safe)
}
