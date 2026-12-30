///|
/// Core domain types, constants, and JSON/CSV helpers for Access Review (MoonBit 1.0 Native).

///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_WORKSPACE_ID : String = "ws-yuanhang"

///|
pub const DEFAULT_DOMAIN_ID : String = "erp_core"

///|
pub const DEFAULT_BOT_NAME : String = "权限复核助手"

///|
pub const MAX_SINGLE_FILE_BYTES : Int64 = 20_971_520L

///|
pub const MAX_WORKSPACE_QUOTA_BYTES : Int64 = 2_147_483_648L

///|
pub const MAX_IMPORT_ROWS : Int32 = 10000

///|
pub const MAX_IMPORT_BYTES : Int32 = 10_485_760

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  reviewer_user_ids : Array[Int32]
  executor_user_ids : Array[Int32]
  verifier_user_ids : Array[Int32]
  auditor_user_ids : Array[Int32]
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
  token : String
  workspace_id : String
  domain_id : String
  is_admin : Bool
  is_campaign_owner : Bool
  is_manager : Bool
  is_resource_owner : Bool
  is_executor : Bool
  is_verifier : Bool
  is_auditor : Bool
  is_ai_agent : Bool
  active : Bool
}

///|
pub fn AuthUser::can_access_domain(self : AuthUser, domain_id : String) -> Bool {
  self.domain_id == "*" || domain_id == "*" || self.domain_id == domain_id
}

///|
pub fn AuthUser::roles_list(self : AuthUser) -> Array[String] {
  let out : Array[String] = []
  if self.is_admin {
    out.push("system_admin")
  }
  if self.is_campaign_owner {
    out.push("campaign_owner")
  }
  if self.is_manager {
    out.push("manager")
  }
  if self.is_resource_owner {
    out.push("resource_owner")
  }
  if self.is_executor {
    out.push("it_executor")
  }
  if self.is_verifier {
    out.push("verifier")
  }
  if self.is_auditor {
    out.push("auditor")
  }
  out
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["workspaceId"] = Json::string(self.workspace_id)
  m["domainId"] = Json::string(self.domain_id)
  m["isAdmin"] = Json::boolean(self.is_admin)
  m["isCampaignOwner"] = Json::boolean(self.is_campaign_owner)
  m["isManager"] = Json::boolean(self.is_manager)
  m["isResourceOwner"] = Json::boolean(self.is_resource_owner)
  m["isExecutor"] = Json::boolean(self.is_executor)
  m["isVerifier"] = Json::boolean(self.is_verifier)
  m["isAuditor"] = Json::boolean(self.is_auditor)
  m["isAiAgent"] = Json::boolean(self.is_ai_agent)
  m["roles"] = Json::array(self.roles_list().map(Json::string))
  m["active"] = Json::boolean(self.active)
  Json::object(m)
}

///|
pub struct BotConfig {
  id : Int32
  name : String
  token : String
}

///|
pub struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  member_count : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(self.id.to_double())
  m["name"] = Json::string(self.name)
  m["parentId"] = Json::number(self.parent_id.to_double())
  m["memberCount"] = Json::number(self.member_count.to_double())
  Json::object(m)
}

///|
pub struct RoleBinding {
  id : String
  workspace_id : String
  domain_id : String
  userid : Int32
  nickname : String
  role : String
  active : Bool
  created_at : String
  updated_at : String
}

///|
pub fn RoleBinding::to_json(self : RoleBinding) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["workspaceId"] = Json::string(self.workspace_id)
  m["domainId"] = Json::string(self.domain_id)
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["role"] = Json::string(self.role)
  m["active"] = Json::boolean(self.active)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  Json::object(m)
}

///|
pub struct OutboxRecord {
  id : String
  workspace_id : String
  domain_id : String
  dedup_key : String
  target_userid : Int32
  title : String
  body : String
  link_query : String
  status : String
  attempts : Int32
  last_error : String
  created_at : String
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
    Some(True) => "true"
    Some(False) => "false"
    _ => default_val
  }
}

///|
pub fn json_str_opt(
  m : Map[String, Json],
  key1 : String,
  key2 : String,
  default_val : String,
) -> String {
  match m.get(key1) {
    Some(String(s)) => s
    _ => json_str(m, key2, default_val)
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
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_int_opt(
  m : Map[String, Json],
  key1 : String,
  key2 : String,
  default_val : Int32,
) -> Int32 {
  if m.contains(key1) {
    json_int(m, key1, default_val)
  } else {
    json_int(m, key2, default_val)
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
    Some(String(s)) => {
      let low = s.trim().to_owned().to_lower()
      low == "true" || low == "1" || low == "yes"
    }
    Some(Number(n, ..)) => n != 0.0
    _ => default_val
  }
}

///|
pub fn json_bool_opt(
  m : Map[String, Json],
  key1 : String,
  key2 : String,
  default_val : Bool,
) -> Bool {
  if m.contains(key1) {
    json_bool(m, key1, default_val)
  } else {
    json_bool(m, key2, default_val)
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
            let t = s.trim().to_owned()
            if t != "" {
              out.push(t)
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
pub fn parse_json_str_array(raw : String) -> Array[String] {
  let out : Array[String] = []
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return out
  }
  let parsed = @json.parse(trimmed) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for item in arr {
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
    _ => ()
  }
  out
}

///|
pub fn str_array_to_json_str(arr : Array[String]) -> String {
  Json::array(arr.map(Json::string)).stringify()
}

///|
pub fn today_ymd_utc() -> String {
  @plugin_kit.format_date_utc(@plugin_kit.now_sec())
}

///|
pub fn is_valid_risk_level(level : String) -> Bool {
  level == "low" || level == "medium" || level == "high" || level == "critical"
}

///|
pub fn is_high_risk(level : String) -> Bool {
  level == "high" || level == "critical"
}

///|
pub fn is_valid_decision(d : String) -> Bool {
  d == "retain" || d == "revoke" || d == "downgrade" || d == "exception"
}

///|
pub fn is_valid_principal_type(t : String) -> Bool {
  t == "employee" || t == "external" || t == "service_account" || t == "orphan"
}

///|
pub fn is_valid_employment_status(s : String) -> Bool {
  s == "active" || s == "terminated" || s == "expiring" || s == "unknown"
}

///|
/// Reject credential / secret / password column names or keys (AR-01 / C2).
pub fn is_forbidden_credential_key(raw : String) -> Bool {
  let k = raw.trim().to_owned().to_lower()
  k == "password" ||
  k == "passwd" ||
  k == "pwd" ||
  k == "secret" ||
  k == "client_secret" ||
  k == "access_token" ||
  k == "api_token" ||
  k == "token" ||
  k == "private_key" ||
  k == "credential" ||
  k == "password_hash" ||
  k.contains("password") ||
  k.contains("secret_key") ||
  k.contains("private_key")
}

///|
/// Mask personal identifiers for auditor / export views (C4 / Section 5).
pub fn mask_account_id(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s.length() <= 4 {
    return "***"
  }
  let head = s[:2].to_owned()
  let tail = s[s.length() - 2:].to_owned()
  "\{head}***\{tail}"
}

///|
/// CSV formula injection neutralizer + preserving leading zeros (C4).
pub fn csv_safe_cell(raw : String) -> String {
  let s = raw
  if s.length() > 0 {
    let first = s[0]
    if first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' || first == '\r' {
      return @plugin_kit.csv_escape("'" + s)
    }
  }
  @plugin_kit.csv_escape(s)
}

///|
/// Deterministic SHA-256 fingerprint for an entitlement grant path.
pub fn compute_grant_fingerprint(
  system_id : String,
  account_id : String,
  resource_key : String,
  permission_key : String,
  grant_path : String,
) -> String {
  let raw = "\{system_id}|\{account_id}|\{resource_key}|\{permission_key}|\{grant_path}"
  @plugin_kit.sha256_hex(@utf8.encode(raw))
}

///|
/// Effective permission key grouping multiple inheritance paths for the same principal + entitlement.
pub fn compute_effective_key(
  system_id : String,
  principal_id : String,
  entitlement_id : String,
) -> String {
  "\{system_id}::\{principal_id}::\{entitlement_id}"
}

///|
/// Compare two YYYY-MM-DD date strings: returns true if a <= b.
pub fn ymd_lte(a : String, b : String) -> Bool {
  if a == "" || b == "" {
    return false
  }
  a <= b
}

///|
/// Split a simple CSV line supporting double-quoted fields.
pub fn parse_csv_line(line : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder::new()
  let mut in_quotes = false
  let chars = line.to_array()
  let n = chars.length()
  let mut i = 0
  while i < n {
    let ch = chars[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < n && chars[i + 1] == '"' {
          buf.write_char('"')
          i = i + 2
          continue
        } else {
          in_quotes = false
          i = i + 1
          continue
        }
      } else {
        buf.write_char(ch)
        i = i + 1
        continue
      }
    } else if ch == '"' {
      in_quotes = true
      i = i + 1
      continue
    } else if ch == ',' {
      out.push(buf.to_string().trim().to_owned())
      buf.reset()
      i = i + 1
      continue
    } else {
      buf.write_char(ch)
      i = i + 1
      continue
    }
  }
  out.push(buf.to_string().trim().to_owned())
  out
}

///|
/// Parse multi-line CSV content (strips UTF-8 BOM if present).
pub fn parse_csv_rows(content : String) -> Array[Array[String]] {
  let mut cleaned = content
  if cleaned.has_prefix("\u{FEFF}") {
    cleaned = cleaned[1:].to_owned()
  }
  let rows : Array[Array[String]] = []
  for raw_line in cleaned.split("\n") {
    let line = raw_line.to_string().trim_end(chars="\r").to_owned()
    if line.trim().to_owned() == "" {
      continue
    }
    rows.push(parse_csv_line(line))
  }
  rows
}

///|
/// Round ratio num/den to basis points (0..10000) and percent float (0.0..100.0).
pub fn calc_rate_pct(num : Int32, den : Int32) -> Double {
  if den <= 0 {
    return 0.0
  }
  let bp = (num.to_double() * 10000.0 / den.to_double()).round()
  bp / 100.0
}

///|
/// Deduplicate an array of strings preserving order.
pub fn dedup_strings(items : Array[String]) -> Array[String] {
  let out : Array[String] = []
  for it in items {
    if it != "" && !out.contains(it) {
      out.push(it)
    }
  }
  out
}

///|
/// Decision severity ordering for two-stage comparison:
/// revoke (3) > downgrade (2) > exception (1) > retain (0).
pub fn decision_strictness(d : String) -> Int32 {
  match d {
    "revoke" => 3
    "downgrade" => 2
    "exception" => 1
    "retain" => 0
    _ => -1
  }
}
