///|
/// Domain rules: pass code generation, phone masking, blacklist matching,
/// NDA signature validation, overstay detection, and CSV export formatting.

///|
const PASS_CODE_DIGITS : String = "0123456789"

///|
const LOCAL_TZ_OFFSET_MS : Int64 = 8L * 3600L * 1000L

///|
/// Generate a cryptographically random 8-character pass code like `V8392041`.
pub async fn generate_pass_code() -> String noraise {
  let raw = @plugin_kit.random_bytes(7)
  let buf = StringBuilder()
  buf.write_char('V')
  for i in 0..<7 {
    let idx = if i < raw.length() { raw[i].to_int() % 10 } else { 0 }
    buf.write_char(PASS_CODE_DIGITS[idx].to_int().unsafe_to_char())
  }
  buf.to_string()
}

///|
/// Generate a cryptographically random public pass token (32 hex chars).
pub async fn generate_pass_token() -> String noraise {
  @plugin_kit.random_hex(16)
}

///|
/// Generate a unique prefixed entity ID.
pub async fn generate_entity_id(prefix : String) -> String noraise {
  let hex = @plugin_kit.random_hex(8)
  "\{prefix}_\{hex}"
}

///|
/// Mask a phone number for privacy-safe public views (`138****8001`).
pub fn mask_phone(phone : String) -> String {
  let clean = phone.trim().to_owned()
  let len = clean.length()
  if len <= 4 {
    return clean
  }
  if len <= 7 {
    return clean[:2].to_owned() + "***" + clean[len - 2:].to_owned()
  }
  clean[:3].to_owned() + "****" + clean[len - 4:].to_owned()
}

///|
/// Normalize a phone string for comparison (keep digits and '+').
pub fn normalize_phone(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw.trim().to_owned() {
    if (ch >= '0' && ch <= '9') || ch == '+' {
      buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
/// Normalize a general match string (trim + lowercase).
pub fn normalize_match_text(raw : String) -> String {
  raw.trim().to_owned().to_lower()
}

///|
/// Validate blacklist match type.
pub fn is_valid_blacklist_type(t : String) -> Bool {
  match t {
    "phone" | "name" | "id_no" | "company" => true
    _ => false
  }
}

///|
/// Check whether a visitor payload matches an active blacklist rule.
pub fn match_blacklist_rule(
  rule : BlacklistRule,
  visitor_name : String,
  visitor_phone : String,
  visitor_company : String,
  visitor_id_no : String,
) -> Bool {
  if !rule.active {
    return false
  }
  let target = rule.match_value.trim().to_owned()
  if target == "" {
    return false
  }
  match rule.match_type {
    "phone" => {
      let np = normalize_phone(visitor_phone)
      let nt = normalize_phone(target)
      np != "" && nt != "" && (np == nt || np.contains(nt))
    }
    "name" => {
      let nn = normalize_match_text(visitor_name)
      let nt = normalize_match_text(target)
      nn != "" && nt != "" && nn == nt
    }
    "id_no" => {
      let nid = normalize_match_text(visitor_id_no)
      let nt = normalize_match_text(target)
      nid != "" && nt != "" && (nid == nt || nid.contains(nt))
    }
    "company" => {
      let nc = normalize_match_text(visitor_company)
      let nt = normalize_match_text(target)
      nc != "" && nt != "" && nc.contains(nt)
    }
    _ => false
  }
}

///|
/// Validate an HTML5 Canvas handwritten NDA signature data URL (PNG/WebP/JPEG base64, <= 1.5 MB).
pub fn validate_signature_data(
  data : String,
) -> Result[String, @plugin_kit.ApiFail] {
  let trimmed = data.trim().to_owned()
  if trimmed == "" {
    return Err(@plugin_kit.BadRequest("EMPTY_SIGNATURE", "请先手写签名后再提交"))
  }
  let valid_prefix = trimmed.has_prefix("data:image/png;base64,") ||
    trimmed.has_prefix("data:image/webp;base64,") ||
    trimmed.has_prefix("data:image/jpeg;base64,")
  if !valid_prefix {
    return Err(
      @plugin_kit.BadRequest(
        "INVALID_SIGNATURE",
        "签名图像格式无效，请重新手写签字",
      ),
    )
  }
  if trimmed.length() > 1_500_000 {
    return Err(
      @plugin_kit.PayloadTooLarge("签名图像体积过大，请清除后重新签字"),
    )
  }
  if trimmed.length() < 64 {
    return Err(
      @plugin_kit.BadRequest(
        "INVALID_SIGNATURE",
        "签名数据不完整，请重新手写签字",
      ),
    )
  }
  Ok(trimmed)
}

///|
/// Extract YYYY-MM-DD prefix from an ISO datetime string.
pub fn date_part(iso : String) -> String {
  let t = iso.trim().to_owned()
  if t.length() >= 10 {
    t[:10].to_owned()
  } else {
    t
  }
}

///|
/// Get local UTC+8 date YYYY-MM-DD for a given Unix millisecond timestamp.
pub fn local_date_str(ms : Int64) -> String {
  @plugin_kit.format_date_utc(ms + LOCAL_TZ_OFFSET_MS)
}

///|
/// Get local UTC+8 time HH:MM for a given Unix millisecond timestamp.
pub fn local_time_hhmm(ms : Int64) -> String {
  @plugin_kit.format_time_utc(ms + LOCAL_TZ_OFFSET_MS)
}

///|
/// Get current UTC+8 date YYYY-MM-DD.
pub fn today_date_str() -> String {
  local_date_str(@plugin_kit.now_ms())
}

///|
/// Validate HH:MM string (00:00 .. 23:59).
pub fn is_valid_hhmm(raw : String) -> Bool {
  let s = raw.trim().to_owned()
  if s.length() != 5 || s[2] != ':' {
    return false
  }
  let hh = @string.parse_int(s[:2].to_owned()) catch { _ => return false }
  let mm = @string.parse_int(s[3:].to_owned()) catch { _ => return false }
  hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59
}

///|
/// Compute whether an in-house visit has exceeded configured max stay hours or daily cutoff time.
pub fn compute_overstay_info(
  visit : VisitRecord,
  settings : VisitorSettings,
  now_ms : Int64,
) -> OverstayInfo {
  if visit.status != "checked_in" {
    return { is_overstay: false, stay_minutes: 0, reason: "" }
  }
  let checked_in_raw = match visit.checked_in_at {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => return { is_overstay: false, stay_minutes: 0, reason: "" }
  }
  let checked_in_ms = match @plugin_kit.parse_iso_to_ms(checked_in_raw) {
    Some(ms) => ms
    None => return { is_overstay: false, stay_minutes: 0, reason: "" }
  }
  let diff_ms = if now_ms > checked_in_ms { now_ms - checked_in_ms } else { 0L }
  let stay_minutes = (diff_ms / 60_000L).to_int()
  if !settings.overstay_enabled {
    return { is_overstay: false, stay_minutes, reason: "" }
  }
  let max_hours = if settings.overstay_max_hours > 0 {
    settings.overstay_max_hours
  } else {
    4
  }
  let max_minutes = max_hours * 60
  let checked_in_day = local_date_str(checked_in_ms)
  let today = local_date_str(now_ms)
  let now_hhmm = local_time_hhmm(now_ms)

  if checked_in_day < today {
    return {
      is_overstay: true,
      stay_minutes,
      reason: "跨日未签离（已停留 \{stay_minutes / 60} 小时）",
    }
  }
  if stay_minutes >= max_minutes {
    let hrs = stay_minutes / 60
    let rem = stay_minutes % 60
    let dur = if rem > 0 { "\{hrs}小时\{rem}分" } else { "\{hrs}小时" }
    return {
      is_overstay: true,
      stay_minutes,
      reason: "在访时长超 \{max_hours} 小时（已停留 \{dur}）",
    }
  }
  let cutoff = settings.overstay_cutoff_time.trim().to_owned()
  if is_valid_hhmm(cutoff) && checked_in_day == today && now_hhmm >= cutoff {
    return {
      is_overstay: true,
      stay_minutes,
      reason: "已超过当日签离截止时间 \{cutoff}",
    }
  }
  { is_overstay: false, stay_minutes, reason: "" }
}

///|
/// Compute stay duration in minutes for a checked-out visit.
pub fn compute_completed_stay_minutes(visit : VisitRecord) -> Int32? {
  match (visit.checked_in_at, visit.checked_out_at) {
    (Some(ci), Some(co)) =>
      match (@plugin_kit.parse_iso_to_ms(ci), @plugin_kit.parse_iso_to_ms(co)) {
        (Some(ci_ms), Some(co_ms)) if co_ms >= ci_ms => {
          let mins = ((co_ms - ci_ms) / 60_000L).to_int()
          if mins >= 0 && mins <= 72 * 60 { Some(mins) } else { None }
        }
        _ => None
      }
    _ => None
  }
}

///|
/// Validate a visit status value.
pub fn is_valid_visit_status(status : String) -> Bool {
  match status {
    "pending" | "approved" | "checked_in" | "checked_out" | "rejected" | "cancelled" =>
      true
    _ => false
  }
}

///|
/// Format human-readable Chinese status label for CSV export and notifications.
pub fn status_label_zh(status : String) -> String {
  match status {
    "pending" => "待审批"
    "approved" => "待到访"
    "checked_in" => "在访中"
    "checked_out" => "已签离"
    "rejected" => "已拒绝"
    "cancelled" => "已取消"
    _ => status
  }
}

///|
/// Format human-readable Chinese source label.
pub fn source_label_zh(source : String) -> String {
  match source {
    "public" => "公开预约"
    "kiosk" => "前台自助登记"
    _ => "员工邀约"
  }
}

///|
/// Build UTF-8 BOM CSV export of visit records.
pub fn build_visits_csv(visits : Array[VisitRecord]) -> String {
  let buf = StringBuilder()
  // UTF-8 BOM for Excel compatibility
  buf.write_char('\uFEFF')
  buf.write_string(
    "通行码,状态,来源,访客姓名,手机号,单位/公司,来访事由,预计到访时间,人数,随行人员,车牌号,临时车位,随行物品,接待地点,被访人,保密协议,签入时间,签离时间,到达通知,备注\n",
  )
  for v in visits {
    let comp_names = v.companions.map(c => c.name).join(" / ")
    let cols : Array[String] = [
      v.pass_code,
      status_label_zh(v.status),
      source_label_zh(v.source),
      v.visitor_name,
      v.visitor_phone,
      v.visitor_company,
      v.purpose,
      v.expected_at,
      v.companion_count.to_string(),
      comp_names,
      v.plate_number,
      v.parking_spot_code,
      v.belongings,
      v.reception_location,
      v.host_name,
      if !v.require_nda {
        "无需签署"
      } else if v.nda_signed {
        "已签署"
      } else {
        "未签署"
      },
      v.checked_in_at.unwrap_or(""),
      v.checked_out_at.unwrap_or(""),
      if v.arrival_notified { "已通知" } else { "未通知" },
      v.notes,
    ]
    for i, c in cols {
      if i > 0 {
        buf.write_char(',')
      }
      buf.write_string(@plugin_kit.csv_escape(c))
    }
    buf.write_char('\n')
  }
  buf.to_string()
}
