///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const PASSCODE_SALT : String = "shortlinks:v1:passcode:"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  userimg : String
  is_admin : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["userimg"] = Json::string(self.userimg)
  m["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(m)
}

///|
pub(all) struct QrStyle {
  foreground : String
  background : String
  dot_style : String // "square" | "dots" | "rounded"
  ec_level : String // "L" | "M" | "Q" | "H"
  label_text : String
}

///|
pub fn QrStyle::default() -> QrStyle {
  {
    foreground: "#1F2329",
    background: "#FFFFFF",
    dot_style: "square",
    ec_level: "M",
    label_text: "",
  }
}

///|
pub fn QrStyle::to_json(self : QrStyle) -> Json {
  let m : Map[String, Json] = Map([])
  m["foreground"] = Json::string(self.foreground)
  m["background"] = Json::string(self.background)
  m["dotStyle"] = Json::string(self.dot_style)
  m["ecLevel"] = Json::string(self.ec_level)
  m["labelText"] = Json::string(self.label_text)
  Json::object(m)
}

///|
pub fn parse_qr_style_json(raw : String) -> QrStyle {
  let def = QrStyle::default()
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "{}" {
    return def
  }
  let parsed = @json.parse(trimmed) catch { _ => return def }
  match parsed {
    Object(obj) => {
      let fg = json_str(obj, "foreground", def.foreground)
      let bg = json_str(obj, "background", def.background)
      let dot_raw = json_str(obj, "dotStyle", def.dot_style)
      let dot_style = if dot_raw == "dots" || dot_raw == "rounded" {
        dot_raw
      } else {
        "square"
      }
      let ec_raw = json_str(obj, "ecLevel", def.ec_level).to_upper()
      let ec_level = if ec_raw == "L" || ec_raw == "Q" || ec_raw == "H" {
        ec_raw
      } else {
        "M"
      }
      let label_text = json_str(obj, "labelText", "")
      { foreground: fg, background: bg, dot_style, ec_level, label_text }
    }
    _ => def
  }
}

///|
pub(all) struct DeviceRules {
  ios : String
  android : String
  desktop : String
}

///|
pub fn DeviceRules::default() -> DeviceRules {
  { ios: "", android: "", desktop: "" }
}

///|
pub fn DeviceRules::to_json(self : DeviceRules) -> Json {
  let m : Map[String, Json] = Map([])
  m["ios"] = Json::string(self.ios)
  m["android"] = Json::string(self.android)
  m["desktop"] = Json::string(self.desktop)
  Json::object(m)
}

///|
pub fn parse_device_rules_json(raw : String) -> DeviceRules {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "{}" {
    return DeviceRules::default()
  }
  let parsed = @json.parse(trimmed) catch { _ => return DeviceRules::default() }
  match parsed {
    Object(obj) =>
      {
        ios: json_str(obj, "ios", "").trim().to_owned(),
        android: json_str(obj, "android", "").trim().to_owned(),
        desktop: json_str(obj, "desktop", "").trim().to_owned(),
      }
    _ => DeviceRules::default()
  }
}

///|
pub(all) struct AbVariant {
  id : String
  label : String
  target_url : String
  weight : Int32
}

///|
pub fn AbVariant::to_json(self : AbVariant) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["label"] = Json::string(self.label)
  m["targetUrl"] = Json::string(self.target_url)
  m["weight"] = Json::number(self.weight.to_double())
  Json::object(m)
}

///|
pub fn parse_ab_variants_json(raw : String) -> Array[AbVariant] {
  let out : Array[AbVariant] = []
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return out
  }
  let parsed = @json.parse(trimmed) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for i in 0..<arr.length() {
        match arr[i] {
          Object(obj) => {
            let vid = json_str(obj, "id", "").trim().to_owned()
            let label = json_str(obj, "label", "").trim().to_owned()
            let url = json_str(obj, "targetUrl", "").trim().to_owned()
            let w_raw = json_int(obj, "weight", 50)
            let weight = if w_raw < 1 { 1 } else if w_raw > 1000 { 1000 } else { w_raw }
            if url != "" {
              out.push({
                id: if vid == "" { "v-\{i + 1}" } else { vid },
                label: if label == "" { "变体 \{i + 1}" } else { label },
                target_url: url,
                weight,
              })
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
pub fn ab_variants_to_json_str(variants : Array[AbVariant]) -> String {
  Json::array(variants.map(fn(v) { v.to_json() })).stringify()
}

///|
pub(all) struct LiveItem {
  id : String
  link_id : String
  sort_order : Int32
  label : String
  subtitle : String
  qr_image_url : String
  target_url : String
  cta_text : String
  enabled : Bool
  is_active : Bool
  scan_count : Int32
  max_scans : Int32
  created_at : String
}

///|
pub fn LiveItem::is_full(self : LiveItem) -> Bool {
  self.max_scans > 0 && self.scan_count >= self.max_scans
}

///|
pub fn LiveItem::to_json(self : LiveItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["linkId"] = Json::string(self.link_id)
  m["sortOrder"] = Json::number(self.sort_order.to_double())
  m["label"] = Json::string(self.label)
  m["subtitle"] = Json::string(self.subtitle)
  m["qrImageUrl"] = Json::string(self.qr_image_url)
  m["targetUrl"] = Json::string(self.target_url)
  m["ctaText"] = Json::string(self.cta_text)
  m["enabled"] = Json::boolean(self.enabled)
  m["isActive"] = Json::boolean(self.is_active)
  m["scanCount"] = Json::number(self.scan_count.to_double())
  m["maxScans"] = Json::number(self.max_scans.to_double())
  m["isFull"] = Json::boolean(self.is_full())
  m["createdAt"] = Json::string(self.created_at)
  Json::object(m)
}

///|
pub fn LiveItem::to_public_json(self : LiveItem) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["label"] = Json::string(self.label)
  m["subtitle"] = Json::string(self.subtitle)
  m["qrImageUrl"] = Json::string(self.qr_image_url)
  m["targetUrl"] = Json::string(self.target_url)
  m["ctaText"] = Json::string(self.cta_text)
  m["scanCount"] = Json::number(self.scan_count.to_double())
  m["maxScans"] = Json::number(self.max_scans.to_double())
  m["isFull"] = Json::boolean(self.is_full())
  Json::object(m)
}

///|
pub(all) struct LiveItemInput {
  id : String
  label : String
  subtitle : String
  qr_image_url : String
  target_url : String
  cta_text : String
  enabled : Bool
  is_active : Bool
  max_scans : Int32
}

///|
pub(all) struct TargetHistoryRecord {
  id : String
  link_id : String
  action : String
  previous_summary : String
  next_summary : String
  changed_by : Int32
  changed_by_name : String
  changed_at : String
}

///|
pub fn TargetHistoryRecord::to_json(self : TargetHistoryRecord) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["linkId"] = Json::string(self.link_id)
  m["action"] = Json::string(self.action)
  m["previousSummary"] = Json::string(self.previous_summary)
  m["nextSummary"] = Json::string(self.next_summary)
  m["changedBy"] = Json::number(self.changed_by.to_double())
  m["changedByName"] = Json::string(self.changed_by_name)
  m["changedAt"] = Json::string(self.changed_at)
  Json::object(m)
}

///|
pub(all) struct ShortLinkRecord {
  id : String
  code : String
  title : String
  mode : String // "redirect" | "live_qr"
  routing_mode : String // "direct" | "device" | "ab_split"
  target_url : String
  device_rules : DeviceRules
  ab_variants : Array[AbVariant]
  group_name : String
  tags : Array[String]
  enabled : Bool
  passcode_hash : String
  starts_at : String
  expires_at : String
  max_clicks : Int32
  click_count : Int32
  today_clicks : Int32
  rotation_mode : String // "manual" | "round_robin"
  rotation_cursor : Int32
  announcement : String
  qr_style : QrStyle
  note : String
  health_status : String // "unknown" | "ok" | "broken"
  last_http_code : Int32
  last_checked_at : String
  health_error : String
  created_by : Int32
  created_by_name : String
  created_at : String
  updated_at : String
  live_items : Array[LiveItem]
}

///|
pub fn compute_link_status(link : ShortLinkRecord, now_ms : Int64) -> String {
  if !link.enabled {
    return "disabled"
  }
  if link.starts_at != "" {
    if @plugin_kit.parse_iso_to_ms(link.starts_at) is Some(start_ms) {
      if now_ms < start_ms {
        return "scheduled"
      }
    }
  }
  if link.expires_at != "" {
    if @plugin_kit.parse_iso_to_ms(link.expires_at) is Some(exp_ms) {
      if now_ms > exp_ms {
        return "expired"
      }
    }
  }
  if link.max_clicks > 0 && link.click_count >= link.max_clicks {
    return "limit_reached"
  }
  "active"
}

///|
/// Compute active risk flags for a link:
/// - "broken": target URL health check failed
/// - "expiring": enabled link expiring within 7 days
/// - "quota_high": enabled link click_count >= 85% of max_clicks
/// - "low_cards": enabled live_qr with <= 1 available non-full card (when multi-card or capped)
pub fn compute_link_risks(
  link : ShortLinkRecord,
  now_ms : Int64,
) -> Array[String] {
  let risks : Array[String] = []
  if !link.enabled {
    return risks
  }
  if link.health_status == "broken" {
    risks.push("broken")
  }
  if link.expires_at != "" {
    if @plugin_kit.parse_iso_to_ms(link.expires_at) is Some(exp_ms) {
      let seven_days : Int64 = 7L * 86_400_000L
      if exp_ms > now_ms && exp_ms - now_ms <= seven_days {
        risks.push("expiring")
      }
    }
  }
  if link.max_clicks > 0 && link.click_count.to_int64() * 100L >= link.max_clicks.to_int64() * 85L {
    risks.push("quota_high")
  }
  if link.mode == "live_qr" && link.live_items.length() > 0 {
    let mut available : Int32 = 0
    let mut has_cap = false
    for it in link.live_items {
      if it.max_scans > 0 {
        has_cap = true
      }
      if it.enabled && !it.is_full() {
        available += 1
      }
    }
    if available == 0 ||
      (available <= 1 && (link.live_items.length() >= 2 || has_cap)) {
      risks.push("low_cards")
    }
  }
  risks
}

///|
pub(all) struct RiskAlertSummary {
  total : Int32
  broken_count : Int32
  expiring_count : Int32
  quota_high_count : Int32
  low_cards_count : Int32
}

///|
pub fn RiskAlertSummary::to_json(self : RiskAlertSummary) -> Json {
  let m : Map[String, Json] = Map([])
  m["total"] = Json::number(self.total.to_double())
  m["brokenCount"] = Json::number(self.broken_count.to_double())
  m["expiringCount"] = Json::number(self.expiring_count.to_double())
  m["quotaHighCount"] = Json::number(self.quota_high_count.to_double())
  m["lowCardsCount"] = Json::number(self.low_cards_count.to_double())
  Json::object(m)
}

///|
pub fn ShortLinkRecord::to_json(self : ShortLinkRecord, now_ms : Int64) -> Json {
  let m : Map[String, Json] = Map([])
  let risks = compute_link_risks(self, now_ms)
  let mut available_cards : Int32 = 0
  for it in self.live_items {
    if it.enabled && !it.is_full() {
      available_cards += 1
    }
  }
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["shortPath"] = Json::string("/apps/shortlinks/r/\{self.code}")
  m["publicPath"] = Json::string("/apps/shortlinks/p/\{self.code}")
  m["title"] = Json::string(self.title)
  m["mode"] = Json::string(self.mode)
  m["routingMode"] = Json::string(self.routing_mode)
  m["targetUrl"] = Json::string(self.target_url)
  m["deviceRules"] = self.device_rules.to_json()
  m["abVariants"] = Json::array(self.ab_variants.map(fn(v) { v.to_json() }))
  m["groupName"] = Json::string(self.group_name)
  m["tags"] = Json::array(self.tags.map(fn(s) { Json::string(s) }))
  m["enabled"] = Json::boolean(self.enabled)
  m["status"] = Json::string(compute_link_status(self, now_ms))
  m["risks"] = Json::array(risks.map(fn(r) { Json::string(r) }))
  m["hasPasscode"] = Json::boolean(self.passcode_hash != "")
  m["startsAt"] = Json::string(self.starts_at)
  m["expiresAt"] = Json::string(self.expires_at)
  m["maxClicks"] = Json::number(self.max_clicks.to_double())
  m["clickCount"] = Json::number(self.click_count.to_double())
  m["todayClicks"] = Json::number(self.today_clicks.to_double())
  m["rotationMode"] = Json::string(self.rotation_mode)
  m["rotationCursor"] = Json::number(self.rotation_cursor.to_double())
  m["availableCards"] = Json::number(available_cards.to_double())
  m["announcement"] = Json::string(self.announcement)
  m["qrStyle"] = self.qr_style.to_json()
  m["note"] = Json::string(self.note)
  m["healthStatus"] = Json::string(self.health_status)
  m["lastHttpCode"] = Json::number(self.last_http_code.to_double())
  m["lastCheckedAt"] = Json::string(self.last_checked_at)
  m["healthError"] = Json::string(self.health_error)
  m["createdBy"] = Json::number(self.created_by.to_double())
  m["createdByName"] = Json::string(self.created_by_name)
  m["createdAt"] = Json::string(self.created_at)
  m["updatedAt"] = Json::string(self.updated_at)
  m["liveItems"] = Json::array(self.live_items.map(fn(it) { it.to_json() }))
  Json::object(m)
}

///|
pub(all) struct LinkPayload {
  title : String
  code : String
  mode : String
  routing_mode : String
  target_url : String
  device_rules : DeviceRules
  ab_variants : Array[AbVariant]
  group_name : String
  tags : Array[String]
  enabled : Bool
  passcode : String
  clear_passcode : Bool
  starts_at : String
  expires_at : String
  max_clicks : Int32
  rotation_mode : String
  announcement : String
  qr_style : QrStyle
  note : String
  live_items : Array[LiveItemInput]
  has_live_items : Bool
}

///|
pub(all) struct ClickMeta {
  device_type : String
  os_name : String
  browser_name : String
  referer_host : String
  utm_source : String
  utm_medium : String
  utm_campaign : String
  utm_term : String
  utm_content : String
  is_bot : Bool
}

///|
pub(all) struct VariantStat {
  variant_id : String
  label : String
  weight : Int32
  clicks : Int32
  percentage : Int32
}

///|
pub fn VariantStat::to_json(self : VariantStat) -> Json {
  let m : Map[String, Json] = Map([])
  m["variantId"] = Json::string(self.variant_id)
  m["label"] = Json::string(self.label)
  m["weight"] = Json::number(self.weight.to_double())
  m["clicks"] = Json::number(self.clicks.to_double())
  m["percentage"] = Json::number(self.percentage.to_double())
  Json::object(m)
}

///|
pub(all) struct NameCount {
  name : String
  count : Int32
}

///|
pub fn NameCount::to_json(self : NameCount) -> Json {
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(self.name)
  m["count"] = Json::number(self.count.to_double())
  Json::object(m)
}

///|
pub(all) struct DailyPoint {
  date : String
  clicks : Int32
}

///|
pub fn DailyPoint::to_json(self : DailyPoint) -> Json {
  let m : Map[String, Json] = Map([])
  m["date"] = Json::string(self.date)
  m["clicks"] = Json::number(self.clicks.to_double())
  Json::object(m)
}

///|
pub(all) struct TopLinkStat {
  id : String
  code : String
  title : String
  mode : String
  clicks : Int32
}

///|
pub fn TopLinkStat::to_json(self : TopLinkStat) -> Json {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::string(self.id)
  m["code"] = Json::string(self.code)
  m["title"] = Json::string(self.title)
  m["mode"] = Json::string(self.mode)
  m["clicks"] = Json::number(self.clicks.to_double())
  Json::object(m)
}

///|
pub(all) struct AnalyticsPayload {
  total_clicks : Int32
  period_clicks : Int32
  today_clicks : Int32
  bot_clicks : Int32
  exclude_bots : Bool
  daily : Array[DailyPoint]
  hourly : Array[Int32]
  devices : Array[NameCount]
  oses : Array[NameCount]
  browsers : Array[NameCount]
  referers : Array[NameCount]
  utm_sources : Array[NameCount]
  utm_campaigns : Array[NameCount]
  variants : Array[VariantStat]
  top_links : Array[TopLinkStat]
}

///|
pub fn AnalyticsPayload::to_json(self : AnalyticsPayload) -> Json {
  let m : Map[String, Json] = Map([])
  m["totalClicks"] = Json::number(self.total_clicks.to_double())
  m["periodClicks"] = Json::number(self.period_clicks.to_double())
  m["todayClicks"] = Json::number(self.today_clicks.to_double())
  m["botClicks"] = Json::number(self.bot_clicks.to_double())
  m["excludeBots"] = Json::boolean(self.exclude_bots)
  m["daily"] = Json::array(self.daily.map(fn(d) { d.to_json() }))
  m["hourly"] = Json::array(
    self.hourly.map(fn(c) { Json::number(c.to_double()) }),
  )
  m["devices"] = Json::array(self.devices.map(fn(x) { x.to_json() }))
  m["oses"] = Json::array(self.oses.map(fn(x) { x.to_json() }))
  m["browsers"] = Json::array(self.browsers.map(fn(x) { x.to_json() }))
  m["referers"] = Json::array(self.referers.map(fn(x) { x.to_json() }))
  m["utmSources"] = Json::array(self.utm_sources.map(fn(x) { x.to_json() }))
  m["utmCampaigns"] = Json::array(self.utm_campaigns.map(fn(x) { x.to_json() }))
  m["variants"] = Json::array(self.variants.map(fn(v) { v.to_json() }))
  m["topLinks"] = Json::array(self.top_links.map(fn(x) { x.to_json() }))
  Json::object(m)
}

///|
pub fn hash_passcode(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  @plugin_kit.sha256_hex(@utf8.encode(PASSCODE_SALT + trimmed))
}

///|
pub fn verify_passcode_hash(stored_hash : String, candidate : String) -> Bool {
  if stored_hash == "" {
    return true
  }
  let cand_hash = hash_passcode(candidate)
  if cand_hash == "" {
    return false
  }
  @plugin_kit.constant_time_eq_str(stored_hash, cand_hash)
}

///|
/// Validate custom short code: 3..48 chars, [a-zA-Z0-9_-], normalized to lowercase.
pub fn normalize_short_code(raw : String) -> String raise @plugin_kit.ApiFail {
  let trimmed = raw.trim().to_owned().to_lower()
  if trimmed.length() < 3 || trimmed.length() > 48 {
    raise @plugin_kit.BadRequest(
      "INVALID_CODE",
      "短码长度须为 3–48 位（仅支持字母、数字、连字符和下划线）",
    )
  }
  for i in 0..<trimmed.length() {
    let ch = trimmed[i]
    let ok = (ch >= 'a' && ch <= 'z') ||
      (ch >= '0' && ch <= '9') ||
      ch == '-' ||
      ch == '_'
    if !ok {
      raise @plugin_kit.BadRequest(
        "INVALID_CODE",
        "短码仅支持字母、数字、连字符 (-) 和下划线 (_)",
      )
    }
  }
  if trimmed == "api" ||
    trimmed == "assets" ||
    trimmed == "health" ||
    trimmed == "admin" ||
    trimmed == "public" {
    raise @plugin_kit.BadRequest("RESERVED_CODE", "该短码为系统保留词，请更换其他短码")
  }
  trimmed
}

///|
/// Validate outbound target URL using plugin-kit SSRF guard (http/https only, blocks private/loopback/metadata).
pub fn validate_target_url(raw : String) -> String raise @plugin_kit.ApiFail {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    raise @plugin_kit.BadRequest("INVALID_URL", "目标链接不能为空")
  }
  match @plugin_kit.check_ssrf_url(trimmed, block_private=true) {
    Ok(valid) => valid
    Err(err) =>
      raise @plugin_kit.BadRequest(
        "SSRF_BLOCKED",
        "目标链接不合法或受安全策略限制（仅允许公网 http:// 或 https:// 地址）：\{@plugin_kit.api_fail_message(err)}",
      )
  }
}

///|
/// Validate optional image URL (either uploaded `/apps/shortlinks/api/uploads/...`, `/apps/shortlinks/api/public/sample-qr/...`, or safe https:// URL).
pub fn validate_qr_image_url(raw : String) -> String raise @plugin_kit.ApiFail {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  if trimmed.has_prefix("/apps/shortlinks/api/uploads/") ||
    trimmed.has_prefix("/apps/shortlinks/api/public/sample-qr/") {
    if !@plugin_kit.is_safe_relative_path(trimmed) {
      raise @plugin_kit.BadRequest("INVALID_IMAGE_URL", "图片地址格式非法")
    }
    return trimmed
  }
  validate_target_url(trimmed)
}

///|
/// Parse User-Agent string into (device_type, os_name, browser_name).
pub fn parse_user_agent(ua_raw : String) -> (String, String, String) {
  let ua = ua_raw.to_lower()
  let device_type = if ua.contains("ipad") ||
    ua.contains("tablet") ||
    (ua.contains("android") && !ua.contains("mobile")) {
    "Tablet"
  } else if ua.contains("mobile") ||
    ua.contains("iphone") ||
    ua.contains("ipod") ||
    ua.contains("android") ||
    ua.contains("micromessenger") {
    "Mobile"
  } else {
    "Desktop"
  }

  let os_name = if ua.contains("iphone") ||
    ua.contains("ipad") ||
    ua.contains("ipod") ||
    ua.contains("cpu os") {
    "iOS"
  } else if ua.contains("android") {
    "Android"
  } else if ua.contains("mac os x") || ua.contains("macintosh") {
    "macOS"
  } else if ua.contains("windows") {
    "Windows"
  } else if ua.contains("linux") || ua.contains("x11") {
    "Linux"
  } else {
    "Other"
  }

  let browser_name = if ua.contains("micromessenger") {
    "WeChat"
  } else if ua.contains("edg/") || ua.contains("edga/") || ua.contains("edgios") {
    "Edge"
  } else if ua.contains("firefox/") || ua.contains("fxios") {
    "Firefox"
  } else if ua.contains("chrome/") || ua.contains("crios") {
    "Chrome"
  } else if ua.contains("safari/") {
    "Safari"
  } else {
    "Other"
  }

  (device_type, os_name, browser_name)
}

///|
/// Extract host from HTTP Referer header or return "Direct".
pub fn parse_referer_host(referer_raw : String) -> String {
  let trimmed = referer_raw.trim().to_owned()
  if trimmed == "" {
    return "Direct"
  }
  let rest = if trimmed.to_lower().has_prefix("https://") {
    trimmed[8:].to_owned()
  } else if trimmed.to_lower().has_prefix("http://") {
    trimmed[7:].to_owned()
  } else {
    return "Direct"
  }
  let mut end = rest.length()
  for i in 0..<rest.length() {
    let ch = rest[i]
    if ch == '/' || ch == '?' || ch == '#' {
      end = i
      break
    }
  }
  let host_port = rest[:end].to_owned().to_lower()
  let host = match host_port.find(":") {
    Some(idx) => host_port[:idx].to_owned()
    None => host_port
  }
  if host == "" {
    "Direct"
  } else {
    host
  }
}

///|
/// Detect common search crawlers, link-preview bots, and automated HTTP clients.
pub fn is_bot_user_agent(ua_raw : String) -> Bool {
  let ua = ua_raw.trim().to_owned().to_lower()
  if ua == "" {
    return false
  }
  let signatures = [
    "googlebot", "bingbot", "baiduspider", "yandexbot", "duckduckbot",
    "sogou", "exabot", "facebot", "facebookexternalhit", "twitterbot",
    "linkedinbot", "slackbot", "discordbot", "telegrambot", "whatsapp/",
    "applebot", "semrushbot", "ahrefsbot", "mj12bot", "petalbot",
    "bytespider", "gptbot", "claudebot", "ia_archiver", "slurp",
    "mediapartners-google", "spider", "crawler", "bot/", "bot;",
    "curl/", "wget/", "python-requests", "python-urllib", "go-http-client",
    "headlesschrome", "lighthouse", "uptimerobot", "pingdom",
    "shortlinks-healthcheck",
  ]
  for sig in signatures {
    if ua.contains(sig) {
      return true
    }
  }
  false
}

///|
/// Resolve destination URL for a link under device-based routing rules.
pub fn resolve_device_target(link : ShortLinkRecord, ua_raw : String) -> String {
  let (device_type, os_name, _) = parse_user_agent(ua_raw)
  if os_name == "iOS" && link.device_rules.ios != "" {
    return link.device_rules.ios
  }
  if os_name == "Android" && link.device_rules.android != "" {
    return link.device_rules.android
  }
  if device_type == "Desktop" && link.device_rules.desktop != "" {
    return link.device_rules.desktop
  }
  link.target_url
}

///|
/// Pick an A/B variant given a non-negative integer random draw.
pub fn select_ab_variant(
  variants : Array[AbVariant],
  rand_num : Int32,
) -> AbVariant? {
  if variants.length() == 0 {
    return None
  }
  let mut total_weight : Int32 = 0
  for v in variants {
    total_weight += if v.weight > 0 { v.weight } else { 1 }
  }
  if total_weight <= 0 {
    return Some(variants[0])
  }
  let positive = if rand_num < 0 { -rand_num } else { rand_num }
  let mut bucket = positive % total_weight
  for v in variants {
    let w = if v.weight > 0 { v.weight } else { 1 }
    if bucket < w {
      return Some(v)
    }
    bucket -= w
  }
  Some(variants[variants.length() - 1])
}

///|
/// Extract UTM parameters from URL query string and request query map (request params take precedence).
pub fn extract_click_meta(
  ua : String,
  referer : String,
  req_query : Map[String, String],
  target_url : String,
) -> ClickMeta {
  let (device_type, os_name, browser_name) = parse_user_agent(ua)
  let referer_host = parse_referer_host(referer)
  let is_bot = is_bot_user_agent(ua)
  let (_, target_query) = @plugin_kit.parse_target(target_url)
  let pick = fn(key : String) -> String {
    match req_query.get(key) {
      Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
      _ =>
        match target_query.get(key) {
          Some(v2) => v2.trim().to_owned()
          None => ""
        }
    }
  }
  {
    device_type,
    os_name,
    browser_name,
    referer_host,
    utm_source: pick("utm_source"),
    utm_medium: pick("utm_medium"),
    utm_campaign: pick("utm_campaign"),
    utm_term: pick("utm_term"),
    utm_content: pick("utm_content"),
    is_bot,
  }
}

///|
/// Append incoming UTM query params to redirect target URL if not already present.
pub fn merge_redirect_utm(
  target_url : String,
  req_query : Map[String, String],
) -> String {
  let utm_keys = [
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  ]
  let extras : Array[String] = []
  let (_, existing) = @plugin_kit.parse_target(target_url)
  for k in utm_keys {
    match req_query.get(k) {
      Some(v) if v.trim().to_owned() != "" =>
        if !existing.contains(k) {
          extras.push("\{k}=\{@plugin_kit.url_encode(v.trim().to_owned())}")
        }
      _ => ()
    }
  }
  if extras.length() == 0 {
    return target_url
  }
  let (base_part, hash_part) = match target_url.find("#") {
    Some(idx) => (target_url[:idx].to_owned(), target_url[idx:].to_owned())
    None => (target_url, "")
  }
  let sep = if base_part.contains("?") { "&" } else { "?" }
  let joined = extras.join("&")
  "\{base_part}\{sep}\{joined}\{hash_part}"
}

///|
pub fn json_str(
  obj : Map[String, Json],
  key : String,
  fallback : String,
) -> String {
  match obj.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => fallback
  }
}

///|
pub fn json_bool(
  obj : Map[String, Json],
  key : String,
  fallback : Bool,
) -> Bool {
  match obj.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let l = s.to_lower()
      if l == "true" || l == "1" {
        true
      } else if l == "false" || l == "0" {
        false
      } else {
        fallback
      }
    }
    _ => fallback
  }
}

///|
pub fn json_int(
  obj : Map[String, Json],
  key : String,
  fallback : Int32,
) -> Int32 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => fallback }
    _ => fallback
  }
}

///|
pub fn json_str_array(obj : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match obj.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          String(s) => {
            let t = s.trim().to_owned()
            if t != "" && !out.contains(t) {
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
pub fn parse_tags_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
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
pub fn tags_to_json_str(tags : Array[String]) -> String {
  Json::array(tags.map(fn(s) { Json::string(s) })).stringify()
}

///|
pub fn parse_link_payload(
  body : Map[String, Json],
) -> LinkPayload raise @plugin_kit.ApiFail {
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "请填写短链或活码标题")
  }
  let raw_mode = json_str(body, "mode", "redirect").trim().to_owned()
  let mode = if raw_mode == "live_qr" { "live_qr" } else { "redirect" }
  let raw_routing = json_str(body, "routingMode", "direct").trim().to_owned()
  let routing_mode = if mode == "live_qr" {
    "direct"
  } else if raw_routing == "device" || raw_routing == "ab_split" {
    raw_routing
  } else {
    "direct"
  }
  let code = json_str(body, "code", "").trim().to_owned()
  let target_url = json_str(body, "targetUrl", "").trim().to_owned()
  let group_name = json_str(body, "groupName", "").trim().to_owned()
  let tags = json_str_array(body, "tags")
  let enabled = json_bool(body, "enabled", true)
  let passcode = json_str(body, "passcode", "").trim().to_owned()
  let clear_passcode = json_bool(body, "clearPasscode", false)
  let starts_at = json_str(body, "startsAt", "").trim().to_owned()
  let expires_at = json_str(body, "expiresAt", "").trim().to_owned()
  let max_clicks_raw = json_int(body, "maxClicks", 0)
  let max_clicks = if max_clicks_raw < 0 { 0 } else { max_clicks_raw }
  let rot_raw = json_str(body, "rotationMode", "manual").trim().to_owned()
  let rotation_mode = if rot_raw == "round_robin" {
    "round_robin"
  } else {
    "manual"
  }
  let announcement = json_str(body, "announcement", "").trim().to_owned()
  let note = json_str(body, "note", "").trim().to_owned()

  let qr_style = match body.get("qrStyle") {
    Some(obj_json) => parse_qr_style_json(obj_json.stringify())
    None => QrStyle::default()
  }

  // Parse and SSRF-validate device routing rules
  let device_rules : DeviceRules = match body.get("deviceRules") {
    Some(Object(dm)) => {
      let ios_raw = json_str(dm, "ios", "").trim().to_owned()
      let and_raw = json_str(dm, "android", "").trim().to_owned()
      let desk_raw = json_str(dm, "desktop", "").trim().to_owned()
      {
        ios: if ios_raw != "" { validate_target_url(ios_raw) } else { "" },
        android: if and_raw != "" { validate_target_url(and_raw) } else { "" },
        desktop: if desk_raw != "" { validate_target_url(desk_raw) } else { "" },
      }
    }
    _ => DeviceRules::default()
  }

  // Parse and SSRF-validate A/B split variants
  let ab_variants : Array[AbVariant] = []
  match body.get("abVariants") {
    Some(Array(arr)) =>
      for idx in 0..<arr.length() {
        match arr[idx] {
          Object(vm) => {
            let vid = json_str(vm, "id", "").trim().to_owned()
            let vlabel = json_str(vm, "label", "").trim().to_owned()
            let vurl_raw = json_str(vm, "targetUrl", "").trim().to_owned()
            let vw_raw = json_int(vm, "weight", 50)
            let weight = if vw_raw < 1 { 1 } else if vw_raw > 1000 { 1000 } else { vw_raw }
            if vurl_raw != "" {
              let vurl = validate_target_url(vurl_raw)
              ab_variants.push({
                id: if vid == "" { "v-\{idx + 1}" } else { vid },
                label: if vlabel == "" { "版本 \{idx + 1}" } else { vlabel },
                target_url: vurl,
                weight,
              })
            }
          }
          _ => ()
        }
      }
    _ => ()
  }

  let live_items : Array[LiveItemInput] = []
  let has_live_items = match body.get("liveItems") {
    Some(Array(arr)) => {
      for item in arr {
        match item {
          Object(im) => {
            let item_label = json_str(im, "label", "").trim().to_owned()
            let item_sub = json_str(im, "subtitle", "").trim().to_owned()
            let item_qr = validate_qr_image_url(
              json_str(im, "qrImageUrl", ""),
            )
            let item_url_raw = json_str(im, "targetUrl", "").trim().to_owned()
            let item_url = if item_url_raw != "" {
              validate_target_url(item_url_raw)
            } else {
              ""
            }
            let item_cta = json_str(im, "ctaText", "").trim().to_owned()
            let item_en = json_bool(im, "enabled", true)
            let item_act = json_bool(im, "isActive", false)
            let item_max_raw = json_int(im, "maxScans", 0)
            let item_max = if item_max_raw < 0 { 0 } else { item_max_raw }
            if item_label != "" || item_qr != "" || item_url != "" {
              live_items.push({
                id: json_str(im, "id", "").trim().to_owned(),
                label: if item_label == "" { "落地页卡片" } else { item_label },
                subtitle: item_sub,
                qr_image_url: item_qr,
                target_url: item_url,
                cta_text: item_cta,
                enabled: item_en,
                is_active: item_act,
                max_scans: item_max,
              })
            }
          }
          _ => ()
        }
      }
      true
    }
    _ => false
  }

  if mode == "redirect" && routing_mode == "ab_split" {
    if ab_variants.length() == 0 {
      raise @plugin_kit.BadRequest(
        "AB_VARIANTS_REQUIRED",
        "权重 A/B 分流至少需要配置一个有效目标变体",
      )
    }
  }

  let effective_target = if target_url != "" {
    validate_target_url(target_url)
  } else if mode == "redirect" && routing_mode == "ab_split" && ab_variants.length() > 0 {
    ab_variants[0].target_url
  } else if mode == "redirect" {
    validate_target_url(target_url)
  } else {
    ""
  }

  if starts_at != "" {
    if @plugin_kit.parse_iso_to_ms(starts_at) is None {
      raise @plugin_kit.BadRequest("INVALID_TIME", "生效开始时间格式无效")
    }
  }
  if expires_at != "" {
    if @plugin_kit.parse_iso_to_ms(expires_at) is None {
      raise @plugin_kit.BadRequest("INVALID_TIME", "失效截止时间格式无效")
    }
  }
  if starts_at != "" && expires_at != "" {
    match
      (
        @plugin_kit.parse_iso_to_ms(starts_at),
        @plugin_kit.parse_iso_to_ms(expires_at),
      ) {
      (Some(s), Some(e)) =>
        if e <= s {
          raise @plugin_kit.BadRequest(
            "INVALID_TIME_RANGE",
            "失效截止时间必须晚于生效开始时间",
          )
        }
      _ => ()
    }
  }

  {
    title,
    code,
    mode,
    routing_mode,
    target_url: effective_target,
    device_rules,
    ab_variants,
    group_name,
    tags,
    enabled,
    passcode,
    clear_passcode,
    starts_at,
    expires_at,
    max_clicks,
    rotation_mode,
    announcement,
    qr_style,
    note,
    live_items,
    has_live_items,
  }
}

///|
pub(all) struct BatchImportRow {
  row : Int32
  title : String
  code : String
  target_url : String
  group_name : String
  tags : Array[String]
  utm_source : String
  utm_medium : String
  utm_campaign : String
}

///|
/// Parse a single CSV line handling double-quoted fields and escaped quotes.
pub fn parse_csv_line(line : String) -> Array[String] {
  let cols : Array[String] = []
  let cur = StringBuilder()
  let mut in_quotes = false
  let mut i = 0
  let n = line.length()
  while i < n {
    let ch = line[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < n && line[i + 1] == '"' {
          cur.write_char('"')
          i += 2
          continue
        } else {
          in_quotes = false
        }
      } else {
        cur.write_char(Int::unsafe_to_char(ch.to_int()))
      }
    } else if ch == '"' {
      in_quotes = true
    } else if ch == ',' {
      cols.push(cur.to_string().trim().to_owned())
      cur.reset()
    } else {
      cur.write_char(Int::unsafe_to_char(ch.to_int()))
    }
    i += 1
  }
  cols.push(cur.to_string().trim().to_owned())
  cols
}

///|
fn split_tags_text(raw : String) -> Array[String] {
  let out : Array[String] = []
  let normalized = raw.replace_all(old="，", new="|").replace_all(old=";", new="|").replace_all(old=",", new="|")
  for part in normalized.split("|") {
    let s = part.to_owned().trim().to_owned()
    if s != "" && !out.contains(s) {
      out.push(s)
    }
  }
  out
}

///|
/// Parse CSV text into BatchImportRow list.
/// Expected columns: title,code,target_url,group_name,tags,utm_source,utm_medium,utm_campaign
pub fn parse_batch_csv(csv_raw : String) -> Array[BatchImportRow] {
  let out : Array[BatchImportRow] = []
  // Strip UTF-8 BOM if present
  let cleaned = if csv_raw.has_prefix("\u{FEFF}") {
    csv_raw[1:].to_owned()
  } else {
    csv_raw
  }
  let mut row_num : Int32 = 0
  let mut header_checked = false
  for raw_line in cleaned.split("\n") {
    let line = raw_line.to_owned().replace_all(old="\r", new="").trim().to_owned()
    if line == "" {
      continue
    }
    let cols = parse_csv_line(line)
    if !header_checked {
      header_checked = true
      let c0 = if cols.length() > 0 { cols[0].to_lower() } else { "" }
      let c2 = if cols.length() > 2 { cols[2].to_lower() } else { "" }
      if c0 == "title" || c2 == "target_url" || c0 == "标题" {
        continue
      }
    }
    row_num += 1
    let get_col = fn(idx : Int32) -> String {
      if idx < cols.length() { cols[idx] } else { "" }
    }
    out.push({
      row: row_num,
      title: get_col(0),
      code: get_col(1),
      target_url: get_col(2),
      group_name: get_col(3),
      tags: split_tags_text(get_col(4)),
      utm_source: get_col(5),
      utm_medium: get_col(6),
      utm_campaign: get_col(7),
    })
  }
  out
}

///|
pub fn parse_batch_payload(
  body : Map[String, Json],
) -> Array[BatchImportRow] raise @plugin_kit.ApiFail {
  match body.get("items") {
    Some(Array(arr)) => {
      let out : Array[BatchImportRow] = []
      for idx in 0..<arr.length() {
        match arr[idx] {
          Object(im) => {
            let row = json_int(im, "row", idx + 1)
            let tags = match im.get("tags") {
              Some(Array(_)) => json_str_array(im, "tags")
              Some(String(s)) => split_tags_text(s)
              _ => []
            }
            out.push({
              row,
              title: json_str(im, "title", "").trim().to_owned(),
              code: json_str(im, "code", "").trim().to_owned(),
              target_url: json_str(im, "targetUrl", json_str(im, "target_url", "")).trim().to_owned(),
              group_name: json_str(im, "groupName", json_str(im, "group_name", "")).trim().to_owned(),
              tags,
              utm_source: json_str(im, "utmSource", json_str(im, "utm_source", "")).trim().to_owned(),
              utm_medium: json_str(im, "utmMedium", json_str(im, "utm_medium", "")).trim().to_owned(),
              utm_campaign: json_str(im, "utmCampaign", json_str(im, "utm_campaign", "")).trim().to_owned(),
            })
          }
          _ => ()
        }
      }
      out
    }
    _ => {
      let csv_text = json_str(body, "csv", "")
      if csv_text.trim().to_owned() == "" {
        raise @plugin_kit.BadRequest("EMPTY_BATCH", "请提供批量导入记录或 CSV 内容")
      }
      parse_batch_csv(csv_text)
    }
  }
}
