///|
/// Core configuration, domain models, and JSON helpers for Customer Success (cs).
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
  csm_user_ids : Array[Int32]
  reviewer_user_ids : Array[Int32]
  sensitive_viewer_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  is_csm : Bool
  is_reviewer : Bool
  can_view_sensitive : Bool
  is_ai : Bool
  token : String
}

///|
pub fn AuthUser::can_manage(self : AuthUser) -> Bool {
  !self.is_ai && self.is_admin
}

///|
pub fn AuthUser::can_operate_cs(self : AuthUser) -> Bool {
  !self.is_ai && (self.is_admin || self.is_csm)
}

///|
pub fn AuthUser::can_review(self : AuthUser) -> Bool {
  !self.is_ai && (self.is_admin || self.is_reviewer)
}

///|
pub fn AuthUser::can_confirm_renewal(self : AuthUser) -> Bool {
  !self.is_ai && (self.is_admin || self.is_reviewer || self.is_csm)
}

///|
pub fn AuthUser::can_read_sensitive(self : AuthUser) -> Bool {
  !self.is_ai && self.can_view_sensitive
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["is_admin"] = Json::boolean(self.is_admin)
  m["is_csm"] = Json::boolean(self.is_csm)
  m["is_reviewer"] = Json::boolean(self.is_reviewer)
  m["can_view_sensitive"] = Json::boolean(self.can_read_sensitive())
  m["can_manage"] = Json::boolean(self.can_manage())
  m["can_operate_cs"] = Json::boolean(self.can_operate_cs())
  m["can_review"] = Json::boolean(self.can_review())
  m["is_ai"] = Json::boolean(self.is_ai)
  Json::object(m)
}

///|
pub(all) struct HealthDimensionDetail {
  metric_key : String
  weight : Int32
  freshness_days : Int32
  status : String // "fresh" | "stale" | "missing"
  score : Double
  observed_at : String
  period : String
  source_key : String
  revision_no : Int32
}

///|
pub fn HealthDimensionDetail::to_json(self : HealthDimensionDetail) -> Json {
  let m : Map[String, Json] = Map([])
  m["metric_key"] = Json::string(self.metric_key)
  m["weight"] = Json::number(self.weight.to_double())
  m["freshness_days"] = Json::number(self.freshness_days.to_double())
  m["status"] = Json::string(self.status)
  m["score"] = Json::number(self.score)
  m["observed_at"] = Json::string(self.observed_at)
  m["period"] = Json::string(self.period)
  m["source_key"] = Json::string(self.source_key)
  m["revision_no"] = Json::number(self.revision_no.to_double())
  Json::object(m)
}

///|
pub(all) struct HealthCalcResult {
  service_id : String
  customer_id : String
  as_of : String
  scorecard_version_id : String
  scorecard_version_no : Int32
  score_scaled : Double
  coverage_scaled : Double
  estimated : Bool
  band : String // "green" | "yellow" | "red" | "unknown"
  missing_metrics : Array[String]
  stale_metrics : Array[String]
  dimensions : Array[HealthDimensionDetail]
  explanation_summary : String
}

///|
pub fn HealthCalcResult::to_json(self : HealthCalcResult) -> Json {
  let m : Map[String, Json] = Map([])
  m["service_id"] = Json::string(self.service_id)
  m["customer_id"] = Json::string(self.customer_id)
  m["as_of"] = Json::string(self.as_of)
  m["scorecard_version_id"] = Json::string(self.scorecard_version_id)
  m["scorecard_version_no"] = Json::number(self.scorecard_version_no.to_double())
  m["score_scaled"] = Json::number(self.score_scaled)
  m["coverage_scaled"] = Json::number(self.coverage_scaled)
  m["estimated"] = Json::boolean(self.estimated)
  m["band"] = Json::string(self.band)
  m["missing_metrics"] = Json::array(
    self.missing_metrics.map(fn(s) { Json::string(s) }),
  )
  m["stale_metrics"] = Json::array(
    self.stale_metrics.map(fn(s) { Json::string(s) }),
  )
  m["dimensions"] = Json::array(self.dimensions.map(fn(d) { d.to_json() }))
  m["explanation_summary"] = Json::string(self.explanation_summary)
  Json::object(m)
}

///|
pub fn json_str(m : Map[String, Json], key : String, default_val~ : String = "") -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_string()
    _ => default_val
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, default_val~ : Int32 = 0) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_int64(m : Map[String, Json], key : String, default_val~ : Int64 = 0L) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) => @string.parse_int64(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_double(m : Map[String, Json], key : String, default_val~ : Double = 0.0) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) => @string.parse_double(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, default_val~ : Bool = false) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
    Some(Number(n, ..)) => n != 0.0
    _ => default_val
  }
}

///|
pub fn mask_phone(phone : String) -> String {
  let s = phone.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.length() <= 7 {
    return "***"
  }
  "\{s[:3]}****\{s[s.length() - 4:]}"
}

///|
pub fn mask_email(email : String) -> String {
  let s = email.trim().to_owned()
  if s == "" {
    return ""
  }
  match s.find("@") {
    Some(idx) if idx > 1 => "\{s[:2]}***\{s[idx:]}"
    _ => "***"
  }
}

///|
pub fn round2(v : Double) -> Double {
  (v * 100.0).round() / 100.0
}

///|
pub fn parse_date_ymd_ms(date_str : String) -> Int64? {
  let s = date_str.trim().to_owned()
  if s.length() >= 10 && s[4] == '-' && s[7] == '-' {
    let y = @string.parse_int(s[:4].to_owned()) catch { _ => return None }
    let mo = @string.parse_int(s[5:7].to_owned()) catch { _ => return None }
    let d = @string.parse_int(s[8:10].to_owned()) catch { _ => return None }
    if mo < 1 || mo > 12 || d < 1 || d > 31 {
      return None
    }
    return Some(@plugin_kit.datetime_to_unix_ms(y, mo, d))
  }
  @plugin_kit.parse_iso_to_ms(s)
}

///|
pub fn parse_ts_ms(ts_str : String) -> Int64? {
  match @plugin_kit.parse_iso_to_ms(ts_str.trim().to_owned()) {
    Some(v) => Some(v)
    None => parse_date_ymd_ms(ts_str)
  }
}

///|
pub fn add_years_to_date(date_str : String, years : Int32) -> String {
  let s = date_str.trim().to_owned()
  if s.length() >= 10 && s[4] == '-' && s[7] == '-' {
    let y = @string.parse_int(s[:4].to_owned()) catch { _ => return s }
    let next_y = y + years
    return "\{next_y}\{s[4:10]}"
  }
  s
}

///|
pub fn normalize_avatar(raw : String, dootask_server~ : String = "") -> String {
  let _ = dootask_server
  let s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    return "/\{s[14:]}"
  }
  if s.has_prefix("{{RemoteURL}}") {
    return "/\{s[13:]}"
  }
  s
}
