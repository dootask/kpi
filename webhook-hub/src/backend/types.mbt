///|
/// Core domain types, constants, and JSON helpers for DooTask Webhook & DevOps Hub.
pub const APP_VERSION : String = "0.4.2"

///|
pub const APP_PREFIX : String = "/apps/webhook-hub"

///|
pub const DEFAULT_BOT_NAME : String = "集成助手"

///|
pub(all) struct AppConfig {
  db_path : String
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
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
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
pub(all) struct FieldCondition {
  path : String
  operator : String
  value : String
}

///|
pub fn FieldCondition::to_json(self : FieldCondition) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["path"] = Json::string(self.path)
  obj["operator"] = Json::string(self.operator)
  obj["value"] = Json::string(self.value)
  Json::object(obj)
}

///|
pub(all) struct RuleConditions {
  event_types : Array[String]
  field_conditions : Array[FieldCondition]
}

///|
pub fn RuleConditions::to_json(self : RuleConditions) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["eventTypes"] = Json::array(self.event_types.map(Json::string))
  obj["fieldConditions"] = Json::array(
    self.field_conditions.map(fn(c) { c.to_json() }),
  )
  Json::object(obj)
}

///|
pub(all) struct OutboundWebhookHeader {
  key : String
  value : String
}

///|
pub fn OutboundWebhookHeader::to_json(self : OutboundWebhookHeader) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["key"] = Json::string(self.key)
  obj["value"] = Json::string(self.value)
  Json::object(obj)
}

///|
pub(all) struct GenericFieldMapping {
  event_path : String
  title_path : String
  summary_path : String
  actor_path : String
  repo_path : String
  branch_path : String
  severity_path : String
  url_path : String
}

///|
pub fn GenericFieldMapping::empty() -> GenericFieldMapping {
  {
    event_path: "",
    title_path: "",
    summary_path: "",
    actor_path: "",
    repo_path: "",
    branch_path: "",
    severity_path: "",
    url_path: "",
  }
}

///|
pub fn GenericFieldMapping::to_json(self : GenericFieldMapping) -> Json {
  let obj : Map[String, Json] = Map([])
  if self.event_path != "" {
    obj["eventPath"] = Json::string(self.event_path)
  }
  if self.title_path != "" {
    obj["titlePath"] = Json::string(self.title_path)
  }
  if self.summary_path != "" {
    obj["summaryPath"] = Json::string(self.summary_path)
  }
  if self.actor_path != "" {
    obj["actorPath"] = Json::string(self.actor_path)
  }
  if self.repo_path != "" {
    obj["repoPath"] = Json::string(self.repo_path)
  }
  if self.branch_path != "" {
    obj["branchPath"] = Json::string(self.branch_path)
  }
  if self.severity_path != "" {
    obj["severityPath"] = Json::string(self.severity_path)
  }
  if self.url_path != "" {
    obj["urlPath"] = Json::string(self.url_path)
  }
  Json::object(obj)
}

///|
pub(all) struct ConnectorRecord {
  id : String
  name : String
  slug : String
  provider : String
  description : String
  enabled : Bool
  secret : String
  field_mapping : GenericFieldMapping
  owner_user_id : Int32
  owner_name : String
  allowed_user_ids : Array[Int32]
  created_at : String
  updated_at : String
}

///|
pub(all) struct ConnectorDto {
  id : String
  name : String
  slug : String
  provider : String
  description : String
  enabled : Bool
  has_secret : Bool
  secret_masked : String
  secret : String?
  field_mapping : GenericFieldMapping
  owner_user_id : Int32
  owner_name : String
  allowed_user_ids : Array[Int32]
  rule_count : Int32
  last_delivery_at : String?
  last_delivery_status : String?
  deliveries_24h : Int32
  failed_24h : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ConnectorDto::to_json(self : ConnectorDto) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["slug"] = Json::string(self.slug)
  obj["provider"] = Json::string(self.provider)
  obj["description"] = Json::string(self.description)
  obj["enabled"] = Json::boolean(self.enabled)
  obj["hasSecret"] = Json::boolean(self.has_secret)
  obj["secretMasked"] = Json::string(self.secret_masked)
  if self.secret is Some(s) {
    obj["secret"] = Json::string(s)
  }
  obj["fieldMapping"] = self.field_mapping.to_json()
  obj["ownerUserId"] = Json::number(self.owner_user_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["allowedUserIds"] = Json::array(
    self.allowed_user_ids.map(fn(id) { Json::number(id.to_double()) }),
  )
  obj["ruleCount"] = Json::number(self.rule_count.to_double())
  obj["lastDeliveryAt"] = match self.last_delivery_at {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["lastDeliveryStatus"] = match self.last_delivery_status {
    Some(v) => Json::string(v)
    None => Json::null()
  }
  obj["deliveries24h"] = Json::number(self.deliveries_24h.to_double())
  obj["failed24h"] = Json::number(self.failed_24h.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct RoutingRuleRecord {
  id : String
  connector_id : String
  name : String
  enabled : Bool
  priority : Int32
  conditions : RuleConditions
  actions : Array[Json]
  dedup_window_sec : Int32
  dedup_key_template : String
  quiet_hours_enabled : Bool
  quiet_hours_start : String
  quiet_hours_end : String
  quiet_bypass_critical : Bool
  created_at : String
  updated_at : String
}

///|
pub fn RoutingRuleRecord::to_json(self : RoutingRuleRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["connectorId"] = Json::string(self.connector_id)
  obj["name"] = Json::string(self.name)
  obj["enabled"] = Json::boolean(self.enabled)
  obj["priority"] = Json::number(self.priority.to_double())
  obj["conditions"] = self.conditions.to_json()
  obj["actions"] = Json::array(self.actions)
  obj["dedupWindowSec"] = Json::number(self.dedup_window_sec.to_double())
  obj["dedupKeyTemplate"] = Json::string(self.dedup_key_template)
  obj["quietHoursEnabled"] = Json::boolean(self.quiet_hours_enabled)
  obj["quietHoursStart"] = Json::string(self.quiet_hours_start)
  obj["quietHoursEnd"] = Json::string(self.quiet_hours_end)
  obj["quietBypassCritical"] = Json::boolean(self.quiet_bypass_critical)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct NormalizedEvent {
  provider : String
  event : String
  action : String?
  title : String
  summary : String
  actor : String
  repo : String
  branch : String
  severity : String
  status : String
  url : String
  timestamp : String
  extra : Map[String, Json]
}

///|
pub fn NormalizedEvent::to_json(self : NormalizedEvent) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["provider"] = Json::string(self.provider)
  obj["event"] = Json::string(self.event)
  if self.action is Some(a) && a != "" {
    obj["action"] = Json::string(a)
  }
  obj["title"] = Json::string(self.title)
  obj["summary"] = Json::string(self.summary)
  obj["actor"] = Json::string(self.actor)
  obj["repo"] = Json::string(self.repo)
  obj["branch"] = Json::string(self.branch)
  obj["severity"] = Json::string(self.severity)
  obj["status"] = Json::string(self.status)
  obj["url"] = Json::string(self.url)
  obj["timestamp"] = Json::string(self.timestamp)
  obj["extra"] = Json::object(self.extra)
  Json::object(obj)
}

///|
pub(all) struct ActionExecutionResult {
  rule_id : String
  rule_name : String
  action_type : String
  target_label : String
  ok : Bool
  message : String
  detail : Map[String, Json]?
  duration_ms : Int32
}

///|
pub fn ActionExecutionResult::to_json(self : ActionExecutionResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["ruleId"] = Json::string(self.rule_id)
  obj["ruleName"] = Json::string(self.rule_name)
  obj["actionType"] = Json::string(self.action_type)
  obj["targetLabel"] = Json::string(self.target_label)
  obj["ok"] = Json::boolean(self.ok)
  obj["message"] = Json::string(self.message)
  if self.detail is Some(d) && !d.is_empty() {
    obj["detail"] = Json::object(d)
  }
  obj["durationMs"] = Json::number(self.duration_ms.to_double())
  Json::object(obj)
}

///|
pub(all) struct DeliveryRecord {
  id : String
  connector_id : String
  connector_name : String
  connector_slug : String
  provider : String
  status : String
  http_status : Int32
  event_type : String
  signature_valid : Bool
  request_headers : Map[String, String]
  raw_payload : String
  normalized : NormalizedEvent?
  matched_rule_ids : Array[String]
  matched_rule_names : Array[String]
  action_results : Array[ActionExecutionResult]
  error_message : String?
  duration_ms : Int32
  is_test : Bool
  replayed_from_id : String?
  created_at : String
}

///|
pub fn DeliveryRecord::to_json(self : DeliveryRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["connectorId"] = Json::string(self.connector_id)
  obj["connectorName"] = Json::string(self.connector_name)
  obj["connectorSlug"] = Json::string(self.connector_slug)
  obj["provider"] = Json::string(self.provider)
  obj["status"] = Json::string(self.status)
  obj["httpStatus"] = Json::number(self.http_status.to_double())
  obj["eventType"] = Json::string(self.event_type)
  obj["signatureValid"] = Json::boolean(self.signature_valid)
  let h_obj : Map[String, Json] = Map([])
  for k, v in self.request_headers {
    h_obj[k] = Json::string(v)
  }
  obj["requestHeaders"] = Json::object(h_obj)
  obj["rawPayload"] = Json::string(self.raw_payload)
  obj["normalized"] = match self.normalized {
    Some(n) => n.to_json()
    None => Json::null()
  }
  obj["matchedRuleIds"] = Json::array(self.matched_rule_ids.map(Json::string))
  obj["matchedRuleNames"] = Json::array(
    self.matched_rule_names.map(Json::string),
  )
  obj["actionResults"] = Json::array(
    self.action_results.map(fn(a) { a.to_json() }),
  )
  obj["errorMessage"] = match self.error_message {
    Some(e) => Json::string(e)
    None => Json::null()
  }
  obj["durationMs"] = Json::number(self.duration_ms.to_double())
  obj["isTest"] = Json::boolean(self.is_test)
  obj["replayedFromId"] = match self.replayed_from_id {
    Some(r) => Json::string(r)
    None => Json::null()
  }
  obj["createdAt"] = Json::string(self.created_at)
  Json::object(obj)
}

///|
pub(all) struct BotConfig {
  userid : Int32?
  token : String?
  name : String
}

///|
pub(all) struct AlertSettings {
  failure_alert_enabled : Bool
  alert_admin_user_ids : Array[Int32]
  debounce_minutes : Int32
  bot_configured : Bool
  bot_name : String
  bot_user_id : Int32?
}

///|
pub fn AlertSettings::to_json(self : AlertSettings) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["failureAlertEnabled"] = Json::boolean(self.failure_alert_enabled)
  obj["alertAdminUserIds"] = Json::array(
    self.alert_admin_user_ids.map(fn(id) { Json::number(id.to_double()) }),
  )
  obj["debounceMinutes"] = Json::number(self.debounce_minutes.to_double())
  obj["botConfigured"] = Json::boolean(self.bot_configured)
  obj["botName"] = Json::string(self.bot_name)
  obj["botUserId"] = match self.bot_user_id {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  Json::object(obj)
}

///|
pub(all) struct TrendPoint {
  date : String
  total : Int32
  success : Int32
  failed : Int32
}

///|
pub fn TrendPoint::to_json(self : TrendPoint) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["date"] = Json::string(self.date)
  obj["total"] = Json::number(self.total.to_double())
  obj["success"] = Json::number(self.success.to_double())
  obj["failed"] = Json::number(self.failed.to_double())
  Json::object(obj)
}

///|
pub(all) struct ProviderStat {
  provider : String
  total : Int32
  failed : Int32
}

///|
pub fn ProviderStat::to_json(self : ProviderStat) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["provider"] = Json::string(self.provider)
  obj["total"] = Json::number(self.total.to_double())
  obj["failed"] = Json::number(self.failed.to_double())
  Json::object(obj)
}

///|
pub(all) struct OverviewStats {
  active_connectors : Int32
  total_connectors : Int32
  deliveries_24h : Int32
  success_rate_24h : Double
  failed_24h : Int32
  avg_duration_ms_24h : Int32
  trend_7d : Array[TrendPoint]
  provider_breakdown : Array[ProviderStat]
}

///|
pub fn OverviewStats::to_json(self : OverviewStats) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["activeConnectors"] = Json::number(self.active_connectors.to_double())
  obj["totalConnectors"] = Json::number(self.total_connectors.to_double())
  obj["deliveries24h"] = Json::number(self.deliveries_24h.to_double())
  obj["successRate24h"] = Json::number(self.success_rate_24h)
  obj["failed24h"] = Json::number(self.failed_24h.to_double())
  obj["avgDurationMs24h"] = Json::number(self.avg_duration_ms_24h.to_double())
  obj["trend7d"] = Json::array(self.trend_7d.map(fn(t) { t.to_json() }))
  obj["providerBreakdown"] = Json::array(
    self.provider_breakdown.map(fn(p) { p.to_json() }),
  )
  Json::object(obj)
}

///|
pub(all) struct DooTaskDialogLite {
  id : Int32
  name : String
  dialog_type : String
  avatar : String
  people : Int32?
}

///|
pub fn DooTaskDialogLite::to_json(self : DooTaskDialogLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["type"] = Json::string(self.dialog_type)
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  if self.people is Some(p) {
    obj["people"] = Json::number(p.to_double())
  }
  Json::object(obj)
}

///|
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
pub fn is_valid_provider(provider : String) -> Bool {
  match provider {
    "github"
    | "gitlab"
    | "gitea"
    | "sentry"
    | "prometheus"
    | "jenkins"
    | "yunxiao"
    | "aliyun_cms"
    | "tencent_monitor"
    | "generic" => true
    _ => false
  }
}

///|
pub fn is_valid_operator(op : String) -> Bool {
  match op {
    "equals" | "not_equals" | "contains" | "regex" => true
    _ => false
  }
}

///|
/// Shared JSON extraction helpers.
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => {
      let i = n.to_int()
      if i.to_double() == n {
        i.to_string()
      } else {
        n.to_string()
      }
    }
    Some(True) => "true"
    Some(False) => "false"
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
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch {
        _ => def
      }
    _ => def
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let v = @string.parse_int(s.trim().to_owned()) catch { _ => return None }
      Some(v)
    }
    _ => None
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String("1")) | Some(String("true")) => true
    Some(String("0")) | Some(String("false")) => false
    _ => def
  }
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          String(s) => out.push(s)
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 {
              out.push(v)
            }
          }
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch {
              _ => continue
            }
            if v > 0 {
              out.push(v)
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
pub fn parse_field_mapping_json(raw : String) -> GenericFieldMapping {
  let parsed = @json.parse(raw) catch { _ => return GenericFieldMapping::empty() }
  parse_field_mapping_from_value(parsed)
}

///|
pub fn parse_field_mapping_from_value(val : Json) -> GenericFieldMapping {
  match val {
    Object(m) =>
      {
        event_path: json_str(m, "eventPath", "").trim().to_owned(),
        title_path: json_str(m, "titlePath", "").trim().to_owned(),
        summary_path: json_str(m, "summaryPath", "").trim().to_owned(),
        actor_path: json_str(m, "actorPath", "").trim().to_owned(),
        repo_path: json_str(m, "repoPath", "").trim().to_owned(),
        branch_path: json_str(m, "branchPath", "").trim().to_owned(),
        severity_path: json_str(m, "severityPath", "").trim().to_owned(),
        url_path: json_str(m, "urlPath", "").trim().to_owned(),
      }
    _ => GenericFieldMapping::empty()
  }
}

///|
pub fn parse_rule_conditions_from_value(val : Json) -> RuleConditions {
  match val {
    Object(m) => {
      let event_types = json_str_array(m, "eventTypes")
      let field_conditions : Array[FieldCondition] = []
      if m.get("fieldConditions") is Some(Array(arr)) {
        for item in arr {
          if item is Object(cm) {
            let path = json_str(cm, "path", "")
            let op = json_str(cm, "operator", "equals")
            let value = json_str(cm, "value", "")
            field_conditions.push({ path, operator: op, value })
          }
        }
      }
      { event_types, field_conditions }
    }
    _ => { event_types: [], field_conditions: [] }
  }
}

///|
pub fn parse_rule_conditions_json(raw : String) -> RuleConditions {
  let parsed = @json.parse(raw) catch {
    _ => return { event_types: [], field_conditions: [] }
  }
  parse_rule_conditions_from_value(parsed)
}

///|
pub fn parse_normalized_event_json(raw : String?) -> NormalizedEvent? {
  let s = match raw {
    Some(v) if v.trim().to_owned() != "" => v
    _ => return None
  }
  let parsed = @json.parse(s) catch { _ => return None }
  match parsed {
    Object(m) => {
      let extra : Map[String, Json] = match m.get("extra") {
        Some(Object(em)) => em
        _ => Map([])
      }
      Some({
        provider: json_str(m, "provider", "generic"),
        event: json_str(m, "event", ""),
        action: json_opt_str(m, "action"),
        title: json_str(m, "title", ""),
        summary: json_str(m, "summary", ""),
        actor: json_str(m, "actor", ""),
        repo: json_str(m, "repo", ""),
        branch: json_str(m, "branch", ""),
        severity: json_str(m, "severity", "info"),
        status: json_str(m, "status", ""),
        url: json_str(m, "url", ""),
        timestamp: json_str(m, "timestamp", ""),
        extra,
      })
    }
    _ => None
  }
}

///|
pub fn parse_action_results_json(raw : String) -> Array[ActionExecutionResult] {
  let out : Array[ActionExecutionResult] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for item in arr {
      if item is Object(m) {
        let detail : Map[String, Json]? = match m.get("detail") {
          Some(Object(dm)) => Some(dm)
          _ => None
        }
        out.push({
          rule_id: json_str(m, "ruleId", ""),
          rule_name: json_str(m, "ruleName", ""),
          action_type: json_str(m, "actionType", ""),
          target_label: json_str(m, "targetLabel", ""),
          ok: json_bool(m, "ok", false),
          message: json_str(m, "message", ""),
          detail,
          duration_ms: json_int(m, "durationMs", 0),
        })
      }
    }
  }
  out
}

///|
pub fn parse_string_map_json(raw : String) -> Map[String, String] {
  let out : Map[String, String] = Map([])
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Object(m) {
    for k, v in m {
      match v {
        String(s) => out[k] = s
        _ => out[k] = v.stringify()
      }
    }
  }
  out
}

///|
pub fn c_str(s : String) -> Bytes {
  let encoded = @utf8.encode(s)
  let out : Array[Byte] = Array::make(encoded.length() + 1, b'\x00')
  for i in 0..<encoded.length() {
    out[i] = encoded[i]
  }
  Bytes::from_array(out)
}
