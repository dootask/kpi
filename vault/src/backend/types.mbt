///|
/// Core domain types, JSON helpers, RBAC role utilities, password strength & expiry evaluation
/// for DooTask Vault MoonBit 1.0 Native backend.

///|
pub const APP_VERSION : String = "0.2.2"

///|
pub const DEFAULT_BOT_NAME : String = "密钥保险箱"

///|
pub const DAY_MS : Int64 = 86_400_000L

///|
pub(all) struct AppConfig {
  db_path : String
  master_key_env : String
  master_key_file : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
  dev_bypass_auth : Bool
  version : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String?
  avatar : String?
  departments : Array[Int32]
  is_global_admin : Bool
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email is Some(e) && e != "" {
    obj["email"] = Json::string(e)
  }
  if self.avatar is Some(a) && a != "" {
    obj["avatar"] = Json::string(a)
  }
  obj["departments"] = Json::array(
    self.departments.map(d => Json::number(d.to_double())),
  )
  obj["isGlobalAdmin"] = Json::boolean(self.is_global_admin)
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
  total_count : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["level"] = Json::number(self.level.to_double())
  obj["memberCount"] = Json::number(self.member_count.to_double())
  obj["totalCount"] = Json::number(self.total_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct VaultRow {
  id : String
  name : String
  description : String
  color : String
  created_by : Int32?
  created_at : String
  updated_at : String
}

///|
pub fn VaultRow::to_json(self : VaultRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["color"] = Json::string(self.color)
  obj["created_by"] = match self.created_by {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["created_at"] = Json::string(self.created_at)
  obj["updated_at"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct VaultItem {
  id : String
  name : String
  description : String
  color : String
  my_role : String
  item_count : Int32
  expiring_count : Int32
  member_count : Int32
  created_by : Int32?
  created_at : String
  updated_at : String
}

///|
pub fn VaultItem::to_json(self : VaultItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["description"] = Json::string(self.description)
  obj["color"] = Json::string(self.color)
  obj["myRole"] = Json::string(self.my_role)
  obj["itemCount"] = Json::number(self.item_count.to_double())
  obj["expiringCount"] = Json::number(self.expiring_count.to_double())
  obj["memberCount"] = Json::number(self.member_count.to_double())
  obj["createdBy"] = match self.created_by {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct VaultMember {
  id : String
  vault_id : String
  target_type : String
  target_id : Int32
  target_name : String
  target_avatar : String
  role : String
  added_by : Int32?
  created_at : String
}

///|
pub fn VaultMember::to_json(self : VaultMember) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["vaultId"] = Json::string(self.vault_id)
  obj["targetType"] = Json::string(self.target_type)
  obj["targetId"] = Json::number(self.target_id.to_double())
  obj["targetName"] = Json::string(self.target_name)
  obj["targetAvatar"] = Json::string(self.target_avatar)
  obj["role"] = Json::string(self.role)
  obj["addedBy"] = match self.added_by {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SecretPayload {
  password : String?
  api_key : String?
  totp_secret : String?
  private_key : String?
  certificate : String?
  passphrase : String?
  notes : String?
}

///|
pub fn SecretPayload::empty() -> SecretPayload {
  {
    password: None,
    api_key: None,
    totp_secret: None,
    private_key: None,
    certificate: None,
    passphrase: None,
    notes: None,
  }
}

///|
pub fn SecretPayload::to_json(self : SecretPayload) -> Json {
  let obj : Map[String, Json] = Map([])
  if self.password is Some(v) && v != "" {
    obj["password"] = Json::string(v)
  }
  if self.api_key is Some(v) && v != "" {
    obj["apiKey"] = Json::string(v)
  }
  if self.totp_secret is Some(v) && v != "" {
    obj["totpSecret"] = Json::string(v)
  }
  if self.private_key is Some(v) && v != "" {
    obj["privateKey"] = Json::string(v)
  }
  if self.certificate is Some(v) && v != "" {
    obj["certificate"] = Json::string(v)
  }
  if self.passphrase is Some(v) && v != "" {
    obj["passphrase"] = Json::string(v)
  }
  if self.notes is Some(v) && v != "" {
    obj["notes"] = Json::string(v)
  }
  Json::object(obj)
}

///|
pub fn SecretPayload::from_json(j : Json) -> SecretPayload {
  match j {
    Object(m) => {
      let get_non_empty = fn(k : String) -> String? {
        match m.get(k) {
          Some(String(s)) if s != "" => Some(s)
          _ => None
        }
      }
      {
        password: get_non_empty("password"),
        api_key: get_non_empty("apiKey"),
        totp_secret: get_non_empty("totpSecret"),
        private_key: get_non_empty("privateKey"),
        certificate: get_non_empty("certificate"),
        passphrase: get_non_empty("passphrase"),
        notes: get_non_empty("notes"),
      }
    }
    _ => SecretPayload::empty()
  }
}

///|
/// Sensitive field patch operation: Keep unchanged, Clear to null/empty, or Set to value.
#derive(Eq, @debug.Debug)
pub(all) enum SecretFieldPatch {
  Keep
  Clear
  Set(String)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SecretPayloadPatch {
  password : SecretFieldPatch
  api_key : SecretFieldPatch
  totp_secret : SecretFieldPatch
  private_key : SecretFieldPatch
  certificate : SecretFieldPatch
  passphrase : SecretFieldPatch
  notes : SecretFieldPatch
}

///|
pub fn SecretPayloadPatch::keep_all() -> SecretPayloadPatch {
  {
    password: Keep,
    api_key: Keep,
    totp_secret: Keep,
    private_key: Keep,
    certificate: Keep,
    passphrase: Keep,
    notes: Keep,
  }
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CredentialMeta {
  id : String
  vault_id : String
  vault_name : String
  vault_color : String
  my_role : String
  cred_type : String
  title : String
  username : String
  url : String
  host : String
  port : String
  tags : Array[String]
  has_totp : Bool
  has_password : Bool
  has_api_key : Bool
  has_private_key : Bool
  has_certificate : Bool
  has_notes : Bool
  password_strength : String
  expires_at : String?
  remind_days : Int32
  expiry_status : String
  days_left : Int32?
  created_by : Int32?
  updated_by : Int32?
  created_at : String
  updated_at : String
}

///|
pub fn CredentialMeta::to_json(self : CredentialMeta) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["vaultId"] = Json::string(self.vault_id)
  obj["vaultName"] = Json::string(self.vault_name)
  obj["vaultColor"] = Json::string(self.vault_color)
  obj["myRole"] = Json::string(self.my_role)
  obj["type"] = Json::string(self.cred_type)
  obj["title"] = Json::string(self.title)
  obj["username"] = Json::string(self.username)
  obj["url"] = Json::string(self.url)
  obj["host"] = Json::string(self.host)
  obj["port"] = Json::string(self.port)
  obj["tags"] = Json::array(self.tags.map(Json::string))
  obj["hasTotp"] = Json::boolean(self.has_totp)
  obj["hasPassword"] = Json::boolean(self.has_password)
  obj["hasApiKey"] = Json::boolean(self.has_api_key)
  obj["hasPrivateKey"] = Json::boolean(self.has_private_key)
  obj["hasCertificate"] = Json::boolean(self.has_certificate)
  obj["hasNotes"] = Json::boolean(self.has_notes)
  obj["passwordStrength"] = Json::string(self.password_strength)
  obj["expiresAt"] = match self.expires_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["remindDays"] = Json::number(self.remind_days.to_double())
  obj["expiryStatus"] = Json::string(self.expiry_status)
  obj["daysLeft"] = match self.days_left {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["createdBy"] = match self.created_by {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["updatedBy"] = match self.updated_by {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TotpResult {
  code : String
  period : Int32
  remaining_seconds : Int32
  digits : Int32
  algorithm : String
  issuer : String?
  account : String?
}

///|
pub fn TotpResult::to_json(self : TotpResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["code"] = Json::string(self.code)
  obj["period"] = Json::number(self.period.to_double())
  obj["remainingSeconds"] = Json::number(self.remaining_seconds.to_double())
  obj["digits"] = Json::number(self.digits.to_double())
  obj["algorithm"] = Json::string(self.algorithm)
  if self.issuer is Some(v) && v != "" {
    obj["issuer"] = Json::string(v)
  }
  if self.account is Some(v) && v != "" {
    obj["account"] = Json::string(v)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AuditLogEntry {
  id : String
  vault_id : String?
  vault_name : String
  item_id : String?
  item_title : String
  action : String
  detail : String
  actor_id : Int32?
  actor_name : String
  actor_avatar : String
  created_at : String
}

///|
pub fn AuditLogEntry::to_json(self : AuditLogEntry) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["vaultId"] = match self.vault_id {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["vaultName"] = Json::string(self.vault_name)
  obj["itemId"] = match self.item_id {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["itemTitle"] = Json::string(self.item_title)
  obj["action"] = Json::string(self.action)
  obj["detail"] = Json::string(self.detail)
  obj["actorId"] = match self.actor_id {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["actorName"] = Json::string(self.actor_name)
  obj["actorAvatar"] = Json::string(self.actor_avatar)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BotConfig {
  userid : Int32?
  token : String
  name : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ExpiryEvaluation {
  status : String
  days_left : Int32?
}

///|
pub fn role_weight(role : String) -> Int32 {
  match role {
    "viewer" => 1
    "editor" => 2
    "admin" => 3
    _ => 0
  }
}

///|
pub fn role_at_least(actual : String?, required : String) -> Bool {
  match actual {
    None => false
    Some(r) => role_weight(r) >= role_weight(required) && role_weight(r) > 0
  }
}

///|
pub fn max_role(a : String?, b : String?) -> String? {
  match (a, b) {
    (None, x) => x
    (x, None) => x
    (Some(ra), Some(rb)) =>
      if role_weight(ra) >= role_weight(rb) {
        Some(ra)
      } else {
        Some(rb)
      }
  }
}

///|
pub fn resolve_is_global_admin(
  userid : Int32,
  identity : Array[String],
  configured_admins : Array[Int32],
) -> Bool {
  let mut is_sys_admin = false
  for role in identity {
    if role == "admin" {
      is_sys_admin = true
      break
    }
  }
  if !configured_admins.is_empty() {
    configured_admins.contains(userid) || is_sys_admin
  } else {
    is_sys_admin
  }
}

///|
pub fn is_valid_credential_type(t : String) -> Bool {
  t == "login" ||
  t == "api_key" ||
  t == "server" ||
  t == "ssl_cert" ||
  t == "secure_note"
}

///|
pub fn is_valid_role(r : String) -> Bool {
  r == "viewer" || r == "editor" || r == "admin"
}

///|
pub fn is_valid_target_type(t : String) -> Bool {
  t == "user" || t == "department"
}

///|
pub fn is_valid_hex_color(s : String) -> Bool {
  if s.length() != 7 || s[0] != '#' {
    return false
  }
  for i in 1..<7 {
    let ch = s[i]
    let ok = (ch >= '0' && ch <= '9') ||
      (ch >= 'a' && ch <= 'f') ||
      (ch >= 'A' && ch <= 'F')
    if !ok {
      return false
    }
  }
  true
}

///|
pub fn is_valid_ymd(s : String) -> Bool {
  if s.length() != 10 || s[4] != '-' || s[7] != '-' {
    return false
  }
  for i in 0..<10 {
    if i == 4 || i == 7 {
      continue
    }
    let ch = s[i]
    if ch < '0' || ch > '9' {
      return false
    }
  }
  true
}

///|
/// Parse YYYY-MM-DD or full ISO-8601 timestamp to Unix milliseconds (matching JS `Date.parse`).
pub fn parse_date_to_ms(raw : String) -> Int64? {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return None
  }
  if is_valid_ymd(trimmed) {
    let y = @string.parse_int(trimmed[:4].to_owned()) catch { _ => return None }
    let m = @string.parse_int(trimmed[5:7].to_owned()) catch { _ => return None }
    let d = @string.parse_int(trimmed[8:10].to_owned()) catch { _ => return None }
    if m < 1 || m > 12 || d < 1 || d > 31 {
      return None
    }
    return Some(@plugin_kit.datetime_to_unix_ms(y, m, d))
  }
  @plugin_kit.parse_iso_to_ms(trimmed)
}

///|
/// Evaluate expiry status matching `0.1.0` `expiry.ts` semantics exactly.
pub fn evaluate_expiry(
  expires_at : String?,
  remind_days~ : Int32 = 14,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> ExpiryEvaluation {
  let raw = match expires_at {
    Some(s) => s.trim().to_owned()
    None => return { status: "none", days_left: None }
  }
  if raw == "" {
    return { status: "none", days_left: None }
  }
  let ts = match parse_date_to_ms(raw) {
    Some(t) => t
    None => return { status: "none", days_left: None }
  }
  let diff_ms = ts - now_ms
  let days_left_f = (diff_ms.to_double() / DAY_MS.to_double()).ceil()
  let days_left = days_left_f.to_int()
  let mut threshold = if remind_days == 0 { 14 } else { remind_days }
  if threshold < 1 {
    threshold = 1
  }
  if threshold > 365 {
    threshold = 365
  }
  if diff_ms <= 0L {
    { status: "expired", days_left: Some(days_left) }
  } else if days_left <= threshold {
    { status: "expiring", days_left: Some(days_left) }
  } else {
    { status: "ok", days_left: Some(days_left) }
  }
}

///|
/// Evaluate password strength matching `0.1.0` `crypto.ts` scoring rules exactly.
pub fn evaluate_password_strength(password : String?) -> String {
  let pwd = match password {
    Some(s) if s.length() > 0 => s
    _ => return "none"
  }
  let mut score = 0
  if pwd.length() >= 8 {
    score += 1
  }
  if pwd.length() >= 12 {
    score += 1
  }
  if pwd.length() >= 16 {
    score += 1
  }
  let mut has_lower = false
  let mut has_upper = false
  let mut has_digit = false
  let mut has_symbol = false
  for ch in pwd {
    if ch >= 'a' && ch <= 'z' {
      has_lower = true
    } else if ch >= 'A' && ch <= 'Z' {
      has_upper = true
    } else if ch >= '0' && ch <= '9' {
      has_digit = true
    } else {
      has_symbol = true
    }
  }
  if has_lower && has_upper {
    score += 1
  }
  if has_digit {
    score += 1
  }
  if has_symbol {
    score += 1
  }
  if pwd.length() < 8 || score <= 2 {
    "weak"
  } else if score == 3 {
    "fair"
  } else if score == 4 {
    "good"
  } else {
    "strong"
  }
}

///|
fn json_str(m : Map[String, Json], key : String, default_val : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => default_val
  }
}

///|
fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    _ => None
  }
}

///|
fn json_int(m : Map[String, Json], key : String, default_val : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let trimmed = s.trim().to_owned()
      if trimmed == "" {
        None
      } else {
        let v = @string.parse_int(trimmed) catch { _ => return None }
        Some(v)
      }
    }
    _ => None
  }
}

///|
fn parse_tags_json(raw : String) -> Array[String] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[String] = []
      for item in items {
        let s = match item {
          String(t) => t.trim().to_owned()
          Number(n, ..) => n.to_string()
          _ => ""
        }
        if s != "" && out.length() < 12 {
          out.push(s)
        }
      }
      out
    }
    _ => []
  }
}

///|
fn clean_tags(tags : Array[String]) -> Array[String] {
  let out : Array[String] = []
  for t in tags {
    let trimmed = t.trim().to_owned()
    if trimmed != "" && out.length() < 12 {
      out.push(trimmed)
    }
  }
  out
}

///|
fn tags_to_json_str(tags : Array[String]) -> String {
  Json::array(clean_tags(tags).map(Json::string)).stringify()
}
