///|
/// Data types, configuration, and JSON helpers for DooTask Uptime MoonBit Native server.

///|
pub const APP_VERSION : String = "0.1.2"

///|
pub const DEFAULT_BOT_NAME : String = "服务巡检助手"

///|
pub const DEFAULT_ONCALL_URL : String = "http://oncall:3000/apps/oncall/api/current-oncall"

///|
pub(all) struct AppConfig {
  db_path : String
  logos_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  allow_private_net : Bool
  skip_seed : Bool
  dev_bypass_auth : Bool
  version : String
}

///|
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
pub(all) struct GroupLite {
  dialog_id : Int32
  name : String
}

///|
pub fn GroupLite::to_json(self : GroupLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["dialogId"] = Json::number(self.dialog_id.to_double())
  obj["name"] = Json::string(self.name)
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String?
  name : String
}

///|
pub(all) struct HeartbeatBar {
  id : Int64
  status : String
  latency_ms : Int32
  status_code : Int32?
  message : String
  checked_at : String
}

///|
pub fn HeartbeatBar::to_json(self : HeartbeatBar) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["status"] = Json::string(self.status)
  obj["latencyMs"] = Json::number(self.latency_ms.to_double())
  obj["statusCode"] = match self.status_code {
    Some(c) => Json::number(c.to_double())
    None => Json::null()
  }
  obj["message"] = Json::string(self.message)
  obj["checkedAt"] = Json::string(self.checked_at)
  Json::object(obj)
}

///|
pub(all) struct DailyStat {
  date : String
  total_checks : Int32
  up_checks : Int32
  degraded_checks : Int32
  down_checks : Int32
  uptime_pct : Double
  avg_latency_ms : Int32
  downtime_minutes : Double
  status : String
}

///|
pub fn DailyStat::to_json(self : DailyStat) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["date"] = Json::string(self.date)
  obj["totalChecks"] = Json::number(self.total_checks.to_double())
  obj["upChecks"] = Json::number(self.up_checks.to_double())
  obj["degradedChecks"] = Json::number(self.degraded_checks.to_double())
  obj["downChecks"] = Json::number(self.down_checks.to_double())
  obj["uptimePct"] = Json::number(self.uptime_pct)
  obj["avgLatencyMs"] = Json::number(self.avg_latency_ms.to_double())
  obj["downtimeMinutes"] = Json::number(self.downtime_minutes)
  obj["status"] = Json::string(self.status)
  Json::object(obj)
}

///|
pub fn DailyStat::to_public_json(self : DailyStat) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["date"] = Json::string(self.date)
  obj["uptimePct"] = Json::number(self.uptime_pct)
  obj["downtimeMinutes"] = Json::number(self.downtime_minutes)
  obj["status"] = Json::string(self.status)
  Json::object(obj)
}

///|
pub(all) struct Monitor {
  id : String
  name : String
  group_name : String
  mtype : String
  target : String
  http_method : String
  expected_status : Int32
  keyword : String
  headers : Map[String, String]
  dns_record_type : String
  dns_expected : String
  heartbeat_token : String?
  interval_sec : Int32
  timeout_ms : Int32
  retry_threshold : Int32
  paused : Bool
  demo_mode : Bool
  status : String
  consecutive_failures : Int32
  last_latency_ms : Int32?
  last_checked_at : String?
  last_error : String
  ssl_days_remaining : Int32?
  ssl_expires_at : String?
  ssl_issuer : String?
  created_by : Int32
  created_at : String
  updated_at : String
  avg_latency_ms : Int32
  uptime_24h : Double
  uptime_30d : Double
  recent_heartbeats : Array[HeartbeatBar]
}

///|
pub fn Monitor::to_json(self : Monitor) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["groupName"] = Json::string(self.group_name)
  obj["type"] = Json::string(self.mtype)
  obj["target"] = Json::string(self.target)
  obj["method"] = Json::string(self.http_method)
  obj["expectedStatus"] = Json::number(self.expected_status.to_double())
  obj["keyword"] = Json::string(self.keyword)
  let hmap : Map[String, Json] = Map([])
  for k, v in self.headers {
    hmap[k] = Json::string(v)
  }
  obj["headers"] = Json::object(hmap)
  obj["dnsRecordType"] = Json::string(self.dns_record_type)
  obj["dnsExpected"] = Json::string(self.dns_expected)
  obj["heartbeatToken"] = opt_str_json(self.heartbeat_token)
  obj["intervalSec"] = Json::number(self.interval_sec.to_double())
  obj["timeoutMs"] = Json::number(self.timeout_ms.to_double())
  obj["retryThreshold"] = Json::number(self.retry_threshold.to_double())
  obj["paused"] = Json::boolean(self.paused)
  obj["demoMode"] = Json::boolean(self.demo_mode)
  obj["status"] = Json::string(self.status)
  obj["consecutiveFailures"] = Json::number(
    self.consecutive_failures.to_double(),
  )
  obj["lastLatencyMs"] = opt_int_json(self.last_latency_ms)
  obj["lastCheckedAt"] = opt_str_json(self.last_checked_at)
  obj["lastError"] = Json::string(self.last_error)
  obj["sslDaysRemaining"] = opt_int_json(self.ssl_days_remaining)
  obj["sslExpiresAt"] = opt_str_json(self.ssl_expires_at)
  obj["sslIssuer"] = opt_str_json(self.ssl_issuer)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["avgLatencyMs"] = Json::number(self.avg_latency_ms.to_double())
  obj["uptime24h"] = Json::number(self.uptime_24h)
  obj["uptime30d"] = Json::number(self.uptime_30d)
  obj["recentHeartbeats"] = Json::array(
    self.recent_heartbeats.map(b => b.to_json()),
  )
  Json::object(obj)
}

///|
pub(all) struct MonitorDetail {
  monitor : Monitor
  checks : Array[HeartbeatBar]
  daily_stats : Array[DailyStat]
  recent_incidents : Array[Incident]
}

///|
pub fn MonitorDetail::to_json(self : MonitorDetail) -> Json {
  match self.monitor.to_json() {
    Object(obj) => {
      obj["checks"] = Json::array(self.checks.map(c => c.to_json()))
      obj["dailyStats"] = Json::array(self.daily_stats.map(d => d.to_json()))
      obj["recentIncidents"] = Json::array(
        self.recent_incidents.map(i => i.to_json()),
      )
      Json::object(obj)
    }
    other => other
  }
}

///|
pub(all) struct MonitorKpi {
  total : Int32
  up : Int32
  down : Int32
  paused : Int32
  avg_uptime_30d : Double
  expiring_ssl_count : Int32
  unresolved_incidents : Int32
}

///|
pub fn MonitorKpi::to_json(self : MonitorKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["total"] = Json::number(self.total.to_double())
  obj["up"] = Json::number(self.up.to_double())
  obj["down"] = Json::number(self.down.to_double())
  obj["paused"] = Json::number(self.paused.to_double())
  obj["avgUptime30d"] = Json::number(self.avg_uptime_30d)
  obj["expiringSslCount"] = Json::number(self.expiring_ssl_count.to_double())
  obj["unresolvedIncidents"] = Json::number(
    self.unresolved_incidents.to_double(),
  )
  Json::object(obj)
}

///|
pub(all) struct IncidentUpdate {
  id : String
  incident_id : String
  status : String
  message : String
  author_id : Int32
  author_name : String
  created_at : String
}

///|
pub fn IncidentUpdate::to_json(self : IncidentUpdate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["incidentId"] = Json::string(self.incident_id)
  obj["status"] = Json::string(self.status)
  obj["message"] = Json::string(self.message)
  obj["authorId"] = Json::number(self.author_id.to_double())
  obj["authorName"] = Json::string(self.author_name)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub fn IncidentUpdate::to_public_json(self : IncidentUpdate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["status"] = Json::string(self.status)
  obj["message"] = Json::string(self.message)
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct Incident {
  id : String
  kind : String
  title : String
  status : String
  severity : String
  monitor_id : String?
  monitor_name : String
  auto_generated : Bool
  summary : String
  error_detail : String
  started_at : String
  scheduled_start : String?
  scheduled_end : String?
  resolved_at : String?
  mttr_seconds : Int32?
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
  updates : Array[IncidentUpdate]
}

///|
pub fn Incident::to_json(self : Incident) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["kind"] = Json::string(self.kind)
  obj["title"] = Json::string(self.title)
  obj["status"] = Json::string(self.status)
  obj["severity"] = Json::string(self.severity)
  obj["monitorId"] = opt_str_json(self.monitor_id)
  obj["monitorName"] = Json::string(self.monitor_name)
  obj["autoGenerated"] = Json::boolean(self.auto_generated)
  obj["summary"] = Json::string(self.summary)
  obj["errorDetail"] = Json::string(self.error_detail)
  obj["startedAt"] = Json::string(self.started_at)
  obj["scheduledStart"] = opt_str_json(self.scheduled_start)
  obj["scheduledEnd"] = opt_str_json(self.scheduled_end)
  obj["resolvedAt"] = opt_str_json(self.resolved_at)
  obj["mttrSeconds"] = opt_int_json(self.mttr_seconds)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["updates"] = Json::array(self.updates.map(u => u.to_json()))
  Json::object(obj)
}

///|
/// Sanitized public incident view (omits errorDetail, monitorId, createdBy, authorId).
pub fn Incident::to_public_json(self : Incident) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["kind"] = Json::string(self.kind)
  obj["title"] = Json::string(self.title)
  obj["status"] = Json::string(self.status)
  obj["severity"] = Json::string(self.severity)
  obj["monitorName"] = Json::string(self.monitor_name)
  obj["summary"] = Json::string(self.summary)
  obj["startedAt"] = Json::string(self.started_at)
  obj["scheduledStart"] = opt_str_json(self.scheduled_start)
  obj["scheduledEnd"] = opt_str_json(self.scheduled_end)
  obj["resolvedAt"] = opt_str_json(self.resolved_at)
  obj["mttrSeconds"] = opt_int_json(self.mttr_seconds)
  obj["updates"] = Json::array(self.updates.map(u => u.to_public_json()))
  Json::object(obj)
}

///|
pub(all) struct StatusPageConfig {
  id : String
  slug : String
  title : String
  subtitle : String
  logo_file_id : String?
  logo_url : String
  groups : Array[String]
  show_incidents : Bool
  published : Bool
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn StatusPageConfig::to_json(self : StatusPageConfig) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["subtitle"] = Json::string(self.subtitle)
  obj["logoFileId"] = opt_str_json(self.logo_file_id)
  obj["logoUrl"] = Json::string(self.logo_url)
  obj["groups"] = Json::array(self.groups.map(g => Json::string(g)))
  obj["showIncidents"] = Json::boolean(self.show_incidents)
  obj["published"] = Json::boolean(self.published)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct AlertSettings {
  enabled : Bool
  ssl_alert_enabled : Bool
  ssl_alert_days : Array[Int32]
  recipient_users : Array[UserLite]
  recipient_groups : Array[GroupLite]
  oncall_enabled : Bool
  oncall_schedule_slug : String
  oncall_base_url : String
}

///|
pub fn default_alert_settings() -> AlertSettings {
  {
    enabled: true,
    ssl_alert_enabled: true,
    ssl_alert_days: [30, 14, 7],
    recipient_users: [],
    recipient_groups: [],
    oncall_enabled: false,
    oncall_schedule_slug: "",
    oncall_base_url: DEFAULT_ONCALL_URL,
  }
}

///|
pub fn AlertSettings::to_json(self : AlertSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["enabled"] = Json::boolean(self.enabled)
  obj["sslAlertEnabled"] = Json::boolean(self.ssl_alert_enabled)
  obj["sslAlertDays"] = Json::array(
    self.ssl_alert_days.map(d => Json::number(d.to_double())),
  )
  obj["recipientUsers"] = Json::array(
    self.recipient_users.map(u => u.to_json()),
  )
  obj["recipientGroups"] = Json::array(
    self.recipient_groups.map(g => g.to_json()),
  )
  obj["oncallEnabled"] = Json::boolean(self.oncall_enabled)
  obj["oncallScheduleSlug"] = Json::string(self.oncall_schedule_slug)
  obj["oncallBaseUrl"] = Json::string(self.oncall_base_url)
  Json::object(obj)
}

///|
pub(all) struct UploadedLogoRow {
  id : String
  original_name : String
  stored_name : String
  mime_type : String
  size : Int32
  uploader_id : Int32
  created_at : String
}

///|
pub(all) struct ProbeOutcome {
  status : String
  latency_ms : Int32
  status_code : Int32?
  message : String
  ssl_days_remaining : Int32?
  ssl_expires_at : String?
  ssl_issuer : String?
}

///|
pub(all) struct SlaSummaryRow {
  monitor_id : String
  name : String
  group_name : String
  mtype : String
  status : String
  total_checks : Int32
  ok_checks : Int32
  uptime_pct : Double
  avg_latency_ms : Int32
  downtime_minutes : Double
  ssl_days_remaining : Int32?
}

///|
pub fn SlaSummaryRow::to_json(self : SlaSummaryRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["monitorId"] = Json::string(self.monitor_id)
  obj["name"] = Json::string(self.name)
  obj["groupName"] = Json::string(self.group_name)
  obj["type"] = Json::string(self.mtype)
  obj["status"] = Json::string(self.status)
  obj["totalChecks"] = Json::number(self.total_checks.to_double())
  obj["okChecks"] = Json::number(self.ok_checks.to_double())
  obj["uptimePct"] = Json::number(self.uptime_pct)
  obj["avgLatencyMs"] = Json::number(self.avg_latency_ms.to_double())
  obj["downtimeMinutes"] = Json::number(self.downtime_minutes)
  obj["sslDaysRemaining"] = opt_int_json(self.ssl_days_remaining)
  Json::object(obj)
}

///|
pub(all) struct CreateMonitorInput {
  name : String
  group_name : String
  mtype : String
  target : String
  http_method : String
  expected_status : Int32
  keyword : String
  headers : Map[String, String]
  dns_record_type : String
  dns_expected : String
  interval_sec : Int32
  timeout_ms : Int32
  retry_threshold : Int32
  paused : Bool
}

///|
pub(all) struct RecordedCheckResult {
  monitor : Monitor
  previous_status : String
  next_status : String
  flipped_to_down : Bool
  flipped_to_up : Bool
}

///|
pub(all) struct ProbeTickResult {
  probed : Int32
  flipped_down : Int32
  flipped_up : Int32
  ssl_alerts : Int32
}

///|
/// ---------- JSON / Math Helpers ----------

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
pub fn round2(v : Double) -> Double {
  (v * 100.0).round() / 100.0
}

///|
pub fn round1(v : Double) -> Double {
  (v * 10.0).round() / 10.0
}

///|
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => def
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
pub fn json_int(m : Map[String, Json], key : String, def : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => parse_i32_or(s.trim().to_owned(), def)
    _ => def
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => parse_i32_opt(s.trim().to_owned())
    _ => None
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    _ => def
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
pub fn parse_i32_opt(s : String) -> Int32? {
  if s == "" {
    return None
  }
  let mut idx = 0
  let mut neg = false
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
    let ch = s[idx]
    if ch < '0' || ch > '9' {
      return None
    }
    acc = acc * 10L + (ch.to_int() - 48).to_int64()
    if acc > 2147483648L {
      return None
    }
    idx += 1
  }
  if neg {
    Some((-acc).to_int())
  } else {
    Some(acc.to_int())
  }
}

///|
pub fn parse_i32_or(s : String, def : Int32) -> Int32 {
  parse_i32_opt(s).unwrap_or(def)
}

///|
pub fn is_valid_ymd(s : String) -> Bool {
  if s.length() != 10 {
    return false
  }
  if s[4] != '-' || s[7] != '-' {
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
pub fn iso_date_days_ago(days : Int32, now_ms~ : Int64 = @plugin_kit.now_ms()) -> String {
  let target_ms = now_ms - days.to_int64() * 86_400_000L
  @plugin_kit.format_date_utc(target_ms)
}

///|
pub fn parse_headers_json(raw : String) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Object(m) {
    for k, v in m {
      let tk = k.trim().to_owned()
      if tk != "" && v is String(s) {
        out[tk] = s
      }
    }
  }
  out
}

///|
pub fn headers_to_json_str(headers : Map[String, String]) -> String {
  let m : Map[String, Json] = Map([])
  for k, v in headers {
    m[k] = Json::string(v)
  }
  Json::object(m).stringify()
}

///|
pub fn truncate_str(s : String, max_len : Int) -> String {
  if s.length() <= max_len {
    s
  } else {
    s[:max_len].to_owned()
  }
}

///|
pub fn is_valid_monitor_type(t : String) -> Bool {
  t == "http" || t == "tcp" || t == "dns" || t == "heartbeat"
}

///|
pub fn is_valid_http_method(m : String) -> Bool {
  m == "GET" || m == "HEAD" || m == "POST"
}

///|
pub fn is_valid_dns_type(t : String) -> Bool {
  t == "A" || t == "AAAA" || t == "CNAME" || t == "TXT" || t == "MX"
}

///|
pub fn is_valid_incident_status(s : String) -> Bool {
  s == "investigating" ||
  s == "identified" ||
  s == "monitoring" ||
  s == "resolved" ||
  s == "scheduled" ||
  s == "in_progress" ||
  s == "completed"
}

///|
pub fn is_valid_severity(s : String) -> Bool {
  s == "minor" || s == "major" || s == "critical" || s == "maintenance"
}

///|
pub fn is_resolved_status(s : String) -> Bool {
  s == "resolved" || s == "completed"
}

///|
pub fn normalize_interval_sec(v : Int32) -> Int32 {
  if v == 60 || v == 180 || v == 300 || v == 600 {
    v
  } else {
    60
  }
}

///|
pub fn clamp_timeout_ms(v : Int32) -> Int32 {
  if v <= 0 {
    5000
  } else if v < 1000 {
    1000
  } else if v > 30_000 {
    30_000
  } else {
    v
  }
}

///|
pub fn clamp_retry_threshold(v : Int32) -> Int32 {
  if v <= 0 {
    2
  } else if v < 1 {
    1
  } else if v > 10 {
    10
  } else {
    v
  }
}
