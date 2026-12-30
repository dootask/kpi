///|
/// Pure domain rules for Safety Incident:
/// - Severity ranking & upgrade/downgrade governance
/// - Incident status state machine
/// - Root-cause non-compliance-only guard
/// - Workhour-denominated HSE metrics (TRIR / near-miss rate -> "—" when denominator missing)
/// - CSV formula-injection neutralization, RFC 4180 parsing, PII desensitization, seed PNG bytes

///|
pub fn round2(v : Double) -> Double {
  let scaled = (v * 100.0 + (if v >= 0.0 { 0.5 } else { -0.5 })).to_int64()
  scaled.to_double() / 100.0
}

///|
pub fn format_rate_2(v : Double) -> String {
  let r = round2(v)
  let neg = r < 0.0
  let abs_val = if neg { -r } else { r }
  let cents = (abs_val * 100.0 + 0.5).to_int64()
  let whole = cents / 100L
  let frac = cents % 100L
  let frac_str = if frac < 10L { "0\{frac}" } else { "\{frac}" }
  if neg {
    "-\{whole}.\{frac_str}"
  } else {
    "\{whole}.\{frac_str}"
  }
}

///|
pub fn severity_rank(sev : String) -> Int32 {
  match sev.trim().to_owned().to_lower() {
    "minor" => 1
    "moderate" => 2
    "major" => 3
    "critical" => 4
    "emergency" => 5
    _ => 2
  }
}

///|
pub fn normalize_severity(sev : String) -> String {
  match sev.trim().to_owned().to_lower() {
    "minor" | "轻微" | "低" => "minor"
    "moderate" | "一般" | "中" => "moderate"
    "major" | "较大" | "高" => "major"
    "critical" | "重大" | "严重" => "critical"
    "emergency" | "紧急" | "特急" => "emergency"
    _ => "moderate"
  }
}

///|
pub fn normalize_incident_type(t : String) -> String {
  match t.trim().to_owned().to_lower() {
    "near_miss" | "未遂" | "险兆" => "near_miss"
    "injury" | "伤害" | "人身伤害" => "injury"
    "environmental" | "环境" | "环保" => "environmental"
    "property_damage" | "财产" | "财产损失" => "property_damage"
    "equipment_failure" | "设备" | "设备故障" => "equipment_failure"
    _ => "near_miss"
  }
}

///|
pub fn normalize_injury_level(lvl : String) -> String {
  match lvl.trim().to_owned().to_lower() {
    "none" | "无" | "" => "none"
    "first_aid" | "急救" | "轻伤" => "first_aid"
    "medical_treatment" | "医疗处理" | "就医" => "medical_treatment"
    "restricted_work" | "受限作业" => "restricted_work"
    "lost_time" | "损工" | "停工" => "lost_time"
    "fatality" | "死亡" => "fatality"
    _ => "none"
  }
}

///|
pub fn is_recordable_injury(injury_level : String) -> Bool {
  match normalize_injury_level(injury_level) {
    "medical_treatment" | "restricted_work" | "lost_time" | "fatality" => true
    _ => false
  }
}

///|
pub fn is_emergency_severity(sev : String) -> Bool {
  let s = normalize_severity(sev)
  s == "emergency"
}

///|
pub fn normalize_hierarchy_type(h : String) -> String {
  match h.trim().to_owned().to_lower() {
    "engineering" | "工程" | "工程控制" => "engineering"
    "administrative" | "管理" | "管理措施" => "administrative"
    "training" | "培训" | "培训教育" => "training"
    "ppe" | "个人防护" | "防护" => "ppe"
    _ => "administrative"
  }
}

///|
pub fn normalize_control_type(c : String) -> String {
  match c.trim().to_owned().to_lower() {
    "isolation" | "隔离" | "警戒隔离" => "isolation"
    "evacuation" | "疏散" => "evacuation"
    "rescue" | "救援" => "rescue"
    "barricade" | "围挡" => "barricade"
    "lockout" | "断电挂牌" | "loto" => "lockout"
    "environmental_containment" | "环保围堵" => "environmental_containment"
    "equipment_shutdown" | "停机" => "equipment_shutdown"
    _ => "isolation"
  }
}

///|
pub fn normalize_verification_result(r : String) -> String {
  match r.trim().to_owned().to_lower() {
    "pass" | "通过" => "pass"
    "fail" | "失败" | "不通过" => "fail"
    "waived" | "豁免" => "waived"
    _ => ""
  }
}

///|
pub fn normalize_cause_category(c : String) -> String {
  match c.trim().to_owned().to_lower() {
    "direct" | "直接原因" => "direct"
    "root" | "根本原因" | "根因" => "root"
    "system" | "系统因素" | "系统原因" => "system"
    _ => "root"
  }
}

///|
pub fn normalize_factor_code(f : String) -> String {
  match f.trim().to_owned().to_lower() {
    "engineering_design"
    | "equipment_integrity"
    | "procedure_gap"
    | "supervision"
    | "training_competency"
    | "communication"
    | "environment_layout"
    | "non_compliance" => f.trim().to_owned().to_lower()
    _ => "procedure_gap"
  }
}

///|
/// Validate severity change governance:
/// - Upgrading requires documented factual basis.
/// - Downgrading requires safety manager/admin approval + approval note.
pub fn validate_severity_change(
  from_sev : String,
  to_sev : String,
  basis : String,
  is_safety_manager : Bool,
) -> String raise @plugin_kit.ApiFail {
  let r_from = severity_rank(from_sev)
  let r_to = severity_rank(to_sev)
  if r_to == r_from {
    return "unchanged"
  }
  let trimmed = basis.trim().to_owned()
  if r_to > r_from {
    if trimmed == "" {
      raise @plugin_kit.BadRequest(
        "SEVERITY_UPGRADE_BASIS_REQUIRED",
        "严重度升级必须填写事实依据",
      )
    }
    return "upgrade"
  }
  // Downgrade
  if !is_safety_manager {
    raise @plugin_kit.Forbidden("严重度降级必须由安全负责人或管理员审批")
  }
  if trimmed == "" {
    raise @plugin_kit.BadRequest(
      "SEVERITY_DOWNGRADE_APPROVAL_REQUIRED",
      "严重度降级必须记录安全负责人审批理由",
    )
  }
  "downgrade"
}

///|
/// Guard against blaming "non_compliance" as the sole root cause.
/// Raises BadRequest if causes is non-empty and every cause is factor_code == "non_compliance".
pub fn validate_root_causes_not_solely_non_compliance(
  causes : Array[(String, String)],
) -> Unit raise @plugin_kit.ApiFail {
  if causes.length() == 0 {
    return
  }
  let mut has_deeper = false
  for pair in causes {
    let (cat, code) = pair
    if code != "non_compliance" && (cat == "root" || cat == "system" || cat == "direct") {
      has_deeper = true
      break
    }
  }
  if !has_deeper {
    raise @plugin_kit.BadRequest(
      "NON_COMPLIANCE_ONLY_FORBIDDEN",
      "根因分析不能仅以“未遵守规程”作为唯一结论，请补充根本原因或系统因素（如工程设计、设备完好性、规程缺口或现场环境）",
    )
  }
}

///|
/// Compute workhour-denominated rate per 200,000 workhours (OSHA TRIR standard).
/// Returns (None, "—") whenever workhours denominator is missing or <= 0.
pub fn compute_rate_per_200k(
  event_count : Int32,
  workhours : Double?,
) -> (Double?, String) {
  match workhours {
    Some(h) if h > 0.0 => {
      let rate = round2(event_count.to_double() * 200000.0 / h)
      (Some(rate), format_rate_2(rate))
    }
    _ => (None, "—")
  }
}

///|
pub fn is_offline_blocked_action(action : String) -> Bool {
  match action.trim().to_owned().to_lower() {
    "close" | "reopen" | "downgrade" | "verify" | "regulatory_submit" => true
    _ => false
  }
}

///|
/// Mask personal name for desensitized export / unauthorized viewers.
pub fn desensitize_name(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s == "" {
    return "***"
  }
  let chars = s.to_array()
  if chars.length() <= 1 {
    return "*"
  }
  let first = chars[0].to_string()
  if chars.length() == 2 {
    first + "*"
  } else {
    first + "**"
  }
}

///|
/// Neutralize spreadsheet formula injection (+, -, =, @, tab, cr) before CSV escaping.
pub fn csv_safe_cell(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s == "" {
    return @plugin_kit.csv_escape("")
  }
  let first = s[0]
  let safe = if first == '=' ||
    first == '+' ||
    first == '-' ||
    first == '@' ||
    first == '\t' ||
    first == '\r' {
    "'" + s
  } else {
    s
  }
  @plugin_kit.csv_escape(safe)
}

///|
/// Parse a single CSV line handling RFC 4180 quotes.
pub fn parse_csv_line(line : String) -> Array[String] {
  let fields : Array[String] = []
  let chars = line.to_array()
  let n = chars.length()
  let mut i = 0
  let buf = StringBuilder()
  let mut in_quotes = false
  while i < n {
    let ch = chars[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < n && chars[i + 1] == '"' {
          buf.write_char('"')
          i = i + 2
        } else {
          in_quotes = false
          i = i + 1
        }
      } else {
        buf.write_char(ch)
        i = i + 1
      }
    } else if ch == '"' && buf.to_string() == "" {
      in_quotes = true
      i = i + 1
    } else if ch == ',' {
      fields.push(buf.to_string().trim().to_owned())
      buf.reset()
      i = i + 1
    } else if ch == '\r' {
      i = i + 1
    } else {
      buf.write_char(ch)
      i = i + 1
    }
  }
  fields.push(buf.to_string().trim().to_owned())
  fields
}

///|
pub fn strip_utf8_bom(raw : String) -> String {
  if raw.length() >= 1 && raw[0] == '\u{FEFF}' {
    raw[1:].to_owned()
  } else {
    raw
  }
}

///|
pub fn encode_string_list_json(items : Array[String]) -> String {
  Json::array(items.map(fn(s) { Json::string(s) })).stringify()
}

///|
pub fn decode_string_list_json(raw : String) -> Array[String] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[String] = []
  match parsed {
    Array(items) =>
      for it in items {
        if it is String(s) && s.trim().to_owned() != "" {
          out.push(s.trim().to_owned())
        }
      }
    _ => ()
  }
  out
}

///|
/// Generate valid minimal PNG bytes for seeded field evidence thumbnails.
pub fn make_seed_png(variant : Int32) -> Bytes {
  // Valid 1x1 PNG variants in distinct safety-inspection tones
  let b64 = match variant % 4 {
    0 =>
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC"
    1 =>
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z/AfAAQAAf/8z9/gAAAAAElFTkSuQmCC"
    2 =>
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNg+M8AAAICAQDe+p+pAAAAAElFTkSuQmCC"
    _ =>
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO4z8AAAAMAAQDJ/pLvAAAAAElFTkSuQmCC"
  }
  match @plugin_kit.base64_decode(b64) {
    Some(b) => b
    None => Bytes::make(0, b'\x00')
  }
}
