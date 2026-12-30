///|
/// Core types, fixed-point exact rational arithmetic, JSON helpers, and CSV guards
/// for Food Cost & Variance (foodcost).
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_WORKSPACE_ID : String = "ws_default"

///|
pub const DEFAULT_DOMAIN_ID : String = "foodcost"

///|
pub const QTY_SCALE : Int64 = 1000L

///|
pub const YIELD_SCALE : Int64 = 10000L

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  chef_user_ids : Array[Int32]
  cost_user_ids : Array[Int32]
  reviewer_user_ids : Array[Int32]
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
  is_chef : Bool
  is_cost_accountant : Bool
  is_reviewer : Bool
  is_ai : Bool
  token : String
}

///|
pub fn AuthUser::can_manage_recipes(self : AuthUser) -> Bool {
  self.is_admin || self.is_chef || self.is_cost_accountant
}

///|
pub fn AuthUser::can_manage_costs(self : AuthUser) -> Bool {
  self.is_admin || self.is_cost_accountant
}

///|
pub fn AuthUser::can_review(self : AuthUser) -> Bool {
  self.is_admin || self.is_reviewer || self.is_cost_accountant
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["is_admin"] = Json::boolean(self.is_admin)
  obj["is_chef"] = Json::boolean(self.is_chef)
  obj["is_cost_accountant"] = Json::boolean(self.is_cost_accountant)
  obj["is_reviewer"] = Json::boolean(self.is_reviewer)
  obj["is_ai"] = Json::boolean(self.is_ai)
  obj["workspace_id"] = Json::string(DEFAULT_WORKSPACE_ID)
  obj["domain_id"] = Json::string(DEFAULT_DOMAIN_ID)
  let caps : Map[String, Json] = Map([])
  caps["manage_ingredients"] = Json::boolean(
    !self.is_ai && self.can_manage_recipes(),
  )
  caps["manage_recipes"] = Json::boolean(
    !self.is_ai && self.can_manage_recipes(),
  )
  caps["review_recipes"] = Json::boolean(!self.is_ai && self.can_review())
  caps["manage_periods"] = Json::boolean(
    !self.is_ai && self.can_manage_costs(),
  )
  caps["close_periods"] = Json::boolean(!self.is_ai && self.can_review())
  caps["manage_settings"] = Json::boolean(!self.is_ai && self.is_admin)
  obj["capabilities"] = Json::object(caps)
  Json::object(obj)
}

///|
pub fn require_human(user : AuthUser, action : String) -> Unit raise @plugin_kit.ApiFail {
  if user.is_ai {
    raise @plugin_kit.Forbidden(
      "AI 代理不可直接执行正式业务操作（\{action}），请由授权人员在界面复核后执行",
    )
  }
}

///|
pub fn require_recipe_writer(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  require_human(user, action)
  if !user.can_manage_recipes() {
    raise @plugin_kit.Forbidden("当前账号无权执行菜谱与原料维护操作：\{action}")
  }
}

///|
pub fn require_cost_writer(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  require_human(user, action)
  if !user.can_manage_costs() {
    raise @plugin_kit.Forbidden("当前账号无权执行成本核算操作：\{action}")
  }
}

///|
pub fn require_reviewer(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  require_human(user, action)
  if !user.can_review() {
    raise @plugin_kit.Forbidden("当前账号无独立复核权限：\{action}")
  }
}

///|
pub fn require_admin(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  require_human(user, action)
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅系统或模块管理员可执行：\{action}")
  }
}

///|
/// Exact rational number backed by BigInt for lossless intermediate cost math.
pub(all) struct Rational {
  num : @bigint.BigInt
  den : @bigint.BigInt
}

///|
pub fn Rational::zero() -> Rational {
  { num: @bigint.BigInt::from_int64(0L), den: @bigint.BigInt::from_int64(1L) }
}

///|
pub fn Rational::from_int64(num : Int64, den : Int64) -> Rational {
  if den == 0L {
    return Rational::zero()
  }
  let mut n = @bigint.BigInt::from_int64(num)
  let mut d = @bigint.BigInt::from_int64(den)
  if d < @bigint.BigInt::from_int64(0L) {
    n = -n
    d = -d
  }
  { num: n, den: d }
}

///|
pub fn Rational::add(self : Rational, other : Rational) -> Rational {
  if self.den == other.den {
    return { num: self.num + other.num, den: self.den }
  }
  {
    num: self.num * other.den + other.num * self.den,
    den: self.den * other.den,
  }
}

///|
pub fn Rational::mul_ratio(
  self : Rational,
  num : Int64,
  den : Int64,
) -> Rational {
  if den == 0L {
    return Rational::zero()
  }
  let mut n = self.num * @bigint.BigInt::from_int64(num)
  let mut d = self.den * @bigint.BigInt::from_int64(den)
  if d < @bigint.BigInt::from_int64(0L) {
    n = -n
    d = -d
  }
  { num: n, den: d }
}

///|
/// Round exact rational to nearest Int64 (half away from zero).
pub fn Rational::round_to_int64(self : Rational) -> Int64 {
  let zero = @bigint.BigInt::from_int64(0L)
  if self.den == zero {
    return 0L
  }
  let neg = self.num < zero
  let abs_num = if neg { -self.num } else { self.num }
  let two = @bigint.BigInt::from_int64(2L)
  let scaled = abs_num * two + self.den
  let q = scaled / (self.den * two)
  let val = q.to_int64()
  if neg { -val } else { val }
}

///|
pub fn to_milli(val : Double) -> Int64 {
  if val >= 0.0 {
    (val * 1000.0 + 0.5).to_int64()
  } else {
    (val * 1000.0 - 0.5).to_int64()
  }
}

///|
pub fn from_milli(milli : Int64) -> Double {
  milli.to_double() / 1000.0
}

///|
pub fn round_double(val : Double, decimals : Int32) -> Double {
  let mut factor = 1.0
  let mut i = 0
  while i < decimals {
    factor = factor * 10.0
    i = i + 1
  }
  let scaled = if val >= 0.0 {
    (val * factor + 0.5).to_int64().to_double()
  } else {
    (val * factor - 0.5).to_int64().to_double()
  }
  scaled / factor
}

///|
pub fn json_str(m : Map[String, Json], key : String) -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => ""
  }
}

///|
pub fn json_str_or(
  m : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  let v = json_str(m, key)
  if v == "" { default_val } else { v }
}

///|
pub fn json_int(
  m : Map[String, Json],
  key : String,
  default_val~ : Int32 = 0,
) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_int64(
  m : Map[String, Json],
  key : String,
  default_val~ : Int64 = 0L,
) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_double(
  m : Map[String, Json],
  key : String,
  default_val~ : Double = 0.0,
) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) =>
      @string.parse_double(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_bool(
  m : Map[String, Json],
  key : String,
  default_val~ : Bool = false,
) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
    _ => default_val
  }
}

///|
pub fn json_array(m : Map[String, Json], key : String) -> Array[Json] {
  match m.get(key) {
    Some(Array(arr)) => arr
    _ => []
  }
}

///|
pub fn json_object(m : Map[String, Json], key : String) -> Map[String, Json] {
  match m.get(key) {
    Some(Object(obj)) => obj
    _ => Map([])
  }
}

///|
pub fn has_key(m : Map[String, Json], key : String) -> Bool {
  match m.get(key) {
    Some(Null) | None => false
    Some(_) => true
  }
}

///|
pub fn normalize_avatar(
  raw : String,
  dootask_server~ : String = "",
) -> String {
  let mut s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    s = "/" + s[14:].to_owned()
  } else if s.has_prefix("{{RemoteURL}}") {
    s = "/" + s[13:].to_owned()
  }
  if dootask_server != "" && s.has_prefix(dootask_server + "/") {
    s = "/" + s[dootask_server.length() + 1:].to_owned()
  }
  s
}

///|
/// Guard against CSV spreadsheet formula injection and preserve leading zeros.
pub fn csv_safe_cell(raw : String) -> String {
  let trimmed = raw
  if trimmed.length() == 0 {
    return ""
  }
  let first = trimmed[0]
  let guarded = if first == '=' ||
    first == '+' ||
    first == '-' ||
    first == '@' ||
    first == '\t' ||
    first == '\r' {
    "'" + trimmed
  } else {
    trimmed
  }
  @plugin_kit.csv_escape(guarded)
}

///|
/// Extract YYYY-MM-DD prefix from an ISO date or timestamp string.
pub fn extract_date_part(ts : String) -> String {
  let s = ts.trim().to_owned()
  if s.length() >= 10 {
    s[:10].to_owned()
  } else {
    s
  }
}

///|
/// Check whether date `d` (YYYY-MM-DD) lies inside inclusive [from_d, to_d],
/// where empty `from_d` means -inf and empty `to_d` means +inf.
pub fn date_in_window(d : String, from_d : String, to_d : String) -> Bool {
  if d == "" {
    return true
  }
  if from_d != "" && d < from_d {
    return false
  }
  if to_d != "" && d > to_d {
    return false
  }
  true
}

///|
/// Check whether two inclusive date windows [a_from, a_to] and [b_from, b_to] overlap.
/// Empty strings indicate open-ended bounds.
pub fn date_windows_overlap(
  a_from : String,
  a_to : String,
  b_from : String,
  b_to : String,
) -> Bool {
  let a_before_b = a_to != "" && b_from != "" && a_to < b_from
  let b_before_a = b_to != "" && a_from != "" && b_to < a_from
  !(a_before_b || b_before_a)
}

///|
/// Simple RFC4180-compatible CSV line splitter supporting quoted fields.
pub fn parse_csv_line(line : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder()
  let mut in_quotes = false
  let mut i = 0
  let n = line.length()
  while i < n {
    let ch = line[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < n && line[i + 1] == '"' {
          buf.write_char('"')
          i = i + 2
          continue
        } else {
          in_quotes = false
          i = i + 1
          continue
        }
      } else {
        buf.write_char(Int::unsafe_to_char(ch.to_int()))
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
    } else if ch == '\r' {
      i = i + 1
      continue
    } else {
      buf.write_char(Int::unsafe_to_char(ch.to_int()))
      i = i + 1
      continue
    }
  }
  out.push(buf.to_string().trim().to_owned())
  out
}

///|
/// Strip UTF-8 BOM if present and split CSV text into non-empty lines.
pub fn split_csv_lines(raw : String) -> Array[String] {
  let cleaned = if raw.length() > 0 && raw[0] == '\u{FEFF}' {
    raw[1:].to_owned()
  } else {
    raw
  }
  let lines : Array[String] = []
  for part in cleaned.split("\n") {
    let s = part.trim().to_owned()
    if s != "" {
      lines.push(s)
    }
  }
  lines
}
