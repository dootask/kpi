///|
/// Core types, configuration, user RBAC / privacy scope, and JSON/CSV helpers
/// for the Enterprise Insurance Claims Workbench (insurance).
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_WORKSPACE : String = "ws_default"

///|
pub const DEFAULT_DOMAIN : String = "insurance"

///|
/// Single-file upload limit: 20 MB (per C4)
pub const MAX_SINGLE_FILE_BYTES : Int64 = 20_971_520L

///|
/// Workspace storage quota: 2 GB (per C4)
pub const DEFAULT_WORKSPACE_QUOTA_BYTES : Int64 = 2_147_483_648L

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  handler_user_ids : Array[Int32]
  reviewer_user_ids : Array[Int32]
  finance_user_ids : Array[Int32]
  privacy_user_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
/// Authenticated user with strict separation between system admin configuration
/// rights and injury/beneficiary privacy access (per C2 & C7).
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  is_handler : Bool
  is_reviewer : Bool
  is_finance : Bool
  /// Explicit privacy authorization for injury & beneficiary details.
  /// Admin role does NOT automatically imply privacy access!
  has_privacy_access : Bool
  is_ai : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let roles : Array[Json] = []
  if self.is_admin {
    roles.push(Json::string("admin"))
  }
  if self.is_handler {
    roles.push(Json::string("handler"))
  }
  if self.is_reviewer {
    roles.push(Json::string("reviewer"))
  }
  if self.is_finance {
    roles.push(Json::string("finance"))
  }
  if self.has_privacy_access {
    roles.push(Json::string("privacy_authorized"))
  }
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["is_admin"] = Json::boolean(self.is_admin)
  m["is_handler"] = Json::boolean(self.is_handler)
  m["is_reviewer"] = Json::boolean(self.is_reviewer)
  m["is_finance"] = Json::boolean(self.is_finance)
  m["has_privacy_access"] = Json::boolean(self.has_privacy_access)
  m["is_ai"] = Json::boolean(self.is_ai)
  m["roles"] = Json::array(roles)
  Json::object(m)
}

///|
pub fn normalize_avatar(
  raw : String,
  dootask_server~ : String = "",
) -> String {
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
  if dootask_server != "" && s.has_prefix(dootask_server + "/") {
    return s[dootask_server.length():].to_owned()
  }
  s
}

///|
pub fn j_str(obj : Map[String, Json], key : String) -> String {
  match obj.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_int64().to_string()
    _ => ""
  }
}

///|
pub fn j_str_raw(obj : Map[String, Json], key : String) -> String {
  match obj.get(key) {
    Some(String(s)) => s
    _ => ""
  }
}

///|
pub fn j_int(
  obj : Map[String, Json],
  key : String,
  default_val~ : Int32 = 0,
) -> Int32 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch {
        _ => default_val
      }
    _ => default_val
  }
}

///|
pub fn j_int64(
  obj : Map[String, Json],
  key : String,
  default_val~ : Int64 = 0L,
) -> Int64 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch {
        _ => default_val
      }
    _ => default_val
  }
}

///|
pub fn j_bool(
  obj : Map[String, Json],
  key : String,
  default_val~ : Bool = false,
) -> Bool {
  match obj.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      low == "true" || low == "1" || low == "yes"
    }
    Some(Number(n, ..)) => n != 0.0
    _ => default_val
  }
}

///|
pub fn j_arr(obj : Map[String, Json], key : String) -> Array[Json] {
  match obj.get(key) {
    Some(Array(a)) => a
    _ => []
  }
}

///|
pub fn j_obj(obj : Map[String, Json], key : String) -> Map[String, Json] {
  match obj.get(key) {
    Some(Object(m)) => m
    _ => Map([])
  }
}

///|
pub fn j_json_str(obj : Map[String, Json], key : String, fallback : String) -> String {
  match obj.get(key) {
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { fallback } else { t }
    }
    Some(v) => v.stringify()
    None => fallback
  }
}

///|
/// Defense against CSV formula injection (C4) + RFC 4180 quoting.
pub fn csv_safe_cell(raw : String) -> String {
  let trimmed = raw.trim_start().to_owned()
  let guarded = if trimmed.has_prefix("=") ||
    trimmed.has_prefix("+") ||
    trimmed.has_prefix("-") ||
    trimmed.has_prefix("@") ||
    trimmed.has_prefix("\t") ||
    trimmed.has_prefix("\r") {
    "'" + raw
  } else {
    raw
  }
  @plugin_kit.csv_escape(guarded)
}

///|
/// Format minor currency integer (cents) as string with 2 decimal places (e.g. 2800000 -> "28000.00").
pub fn format_minor(minor : Int64) -> String {
  let neg = minor < 0L
  let abs_val = if neg { -minor } else { minor }
  let whole = abs_val / 100L
  let cents = abs_val % 100L
  let cents_str = if cents < 10L {
    "0" + cents.to_string()
  } else {
    cents.to_string()
  }
  if neg {
    "-\{whole}.\{cents_str}"
  } else {
    "\{whole}.\{cents_str}"
  }
}

///|
/// Compute SHA-256 hex digest of a UTF-8 string.
pub fn sha256_str(s : String) -> String {
  @plugin_kit.sha256_hex(@utf8.encode(s))
}

///|
/// Check whether a privacy classification requires explicit injury/beneficiary authorization.
pub fn is_sensitive_classification(classification : String) -> Bool {
  let c = classification.trim().to_owned().to_lower()
  c == "injury_sensitive" || c == "beneficiary_sensitive" || c == "medical_sensitive"
}
