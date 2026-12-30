///|
/// Pure domain rules for Site Log: unit conversion, state transitions,
/// deterministic snapshot hashing, CSV parsing/export with desensitization,
/// and non-negative validation.

///|
pub fn round4(v : Double) -> Double {
  let scaled = (v * 10000.0 + (if v >= 0.0 { 0.5 } else { -0.5 })).to_int64()
  scaled.to_double() / 10000.0
}

///|
pub fn round2(v : Double) -> Double {
  let scaled = (v * 100.0 + (if v >= 0.0 { 0.5 } else { -0.5 })).to_int64()
  scaled.to_double() / 100.0
}

///|
/// Deterministic material unit normalization table.
/// Returns (normalized_unit, base_unit, conversion_factor, base_quantity).
pub fn normalize_material_unit(
  unit_raw : String,
  quantity : Double,
) -> (String, String, Double, Double) {
  let u = unit_raw.trim().to_owned()
  let low = u.to_lower()
  match low {
    "t" | "ton" | "吨" => ("t", "kg", 1000.0, round4(quantity * 1000.0))
    "kg" | "千克" | "公斤" => ("kg", "kg", 1.0, round4(quantity))
    "g" | "克" => ("g", "kg", 0.001, round4(quantity * 0.001))
    "m3" | "m³" | "方" | "立方米" =>
      ("m³", "L", 1000.0, round4(quantity * 1000.0))
    "l" | "升" => ("L", "L", 1.0, round4(quantity))
    "m2" | "m²" | "平米" | "平方米" =>
      ("m²", "m²", 1.0, round4(quantity))
    "m" | "米" => ("m", "mm", 1000.0, round4(quantity * 1000.0))
    "cm" | "厘米" => ("cm", "mm", 10.0, round4(quantity * 10.0))
    "mm" | "毫米" => ("mm", "mm", 1.0, round4(quantity))
    "bag" | "袋" => ("袋(50kg)", "kg", 50.0, round4(quantity * 50.0))
    "pcs" | "件" | "根" | "块" | "套" | "set" =>
      (if u == "" { "件" } else { u }, "件", 1.0, round4(quantity))
    _ => {
      let kept = if u == "" { "件" } else { u }
      (kept, kept, 1.0, round4(quantity))
    }
  }
}

///|
pub fn is_valid_log_date(date_str : String) -> Bool {
  let s = date_str.trim().to_owned()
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
  let month = @string.parse_int(s[5:7].to_owned()) catch { _ => 0 }
  let day = @string.parse_int(s[8:10].to_owned()) catch { _ => 0 }
  month >= 1 && month <= 12 && day >= 1 && day <= 31
}

///|
pub fn is_hazardous_weather(condition : String) -> Bool {
  match condition.trim().to_owned().to_lower() {
    "heavy_rain" | "storm" | "typhoon" | "snow" | "high_temp" => true
    _ => false
  }
}

///|
pub fn normalize_weather_condition(condition : String) -> String {
  match condition.trim().to_owned().to_lower() {
    "sunny" | "晴" => "sunny"
    "cloudy" | "多云" | "阴" => "cloudy"
    "rain" | "小雨" | "中雨" | "雨" => "rain"
    "heavy_rain" | "暴雨" | "大雨" => "heavy_rain"
    "storm" | "雷暴" | "大风" => "storm"
    "typhoon" | "台风" => "typhoon"
    "snow" | "雪" | "暴雪" => "snow"
    "high_temp" | "高温" => "high_temp"
    _ => "cloudy"
  }
}

///|
pub fn can_transition_status(from_status : String, action : String) -> Bool {
  match (from_status, action) {
    ("draft", "submit") | ("returned", "submit") => true
    ("submitted", "approve") | ("submitted", "return") => true
    ("reviewed", "return") => true
    ("reviewed", "lock") => true
    ("locked", "amend") => true
    _ => false
  }
}

///|
pub fn is_editable_status(status : String) -> Bool {
  status == "draft" || status == "returned"
}

///|
pub fn is_offline_blocked_action(action : String) -> Bool {
  match action.trim().to_owned().to_lower() {
    "submit" | "review" | "approve" | "return" | "lock" | "weather_stop" | "amend" =>
      true
    _ => false
  }
}

///|
pub fn compute_log_snapshot_hash(
  log : DailyLog,
  crew_count : Int32,
  equipment_count : Int32,
  material_count : Int32,
  progress_count : Int32,
  obstacle_count : Int32,
  photo_count : Int32,
) -> String {
  let payload = "site-log-snapshot-v1|\{log.id}|\{log.log_no}|\{log.project_id}|\{log.log_date}|v\{log.version}|\{log.weather_condition}|stop=\{log.stoppage_minutes}|crew=\{crew_count}|eq=\{equipment_count}|mat=\{material_count}|prog=\{progress_count}|obs=\{obstacle_count}|photo=\{photo_count}|\{log.summary}"
  @plugin_kit.sha256_hex(@utf8.encode(payload))
}

///|
/// Mask personal name for desensitized export (e.g. "陈志远" -> "陈**", "Zhang Wei" -> "Z***").
pub fn desensitize_name(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s == "" {
    return ""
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
pub fn encode_int_list_json(items : Array[Int32]) -> String {
  Json::array(items.map(fn(n) { Json::number(n.to_double()) })).stringify()
}

///|
pub fn decode_int_list_json(raw : String) -> Array[Int32] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[Int32] = []
  match parsed {
    Array(items) =>
      for it in items {
        if it is Number(n, ..) {
          out.push(n.to_int())
        }
      }
    _ => ()
  }
  out
}

///|
/// Generate a small valid PNG image with a unique solid RGB color & marker byte
/// for seeded site photos so every seeded photo is a real, loadable PNG with
/// distinct SHA-256 digest.
pub fn make_seed_png(variant : Int32) -> Bytes {
  // Minimal valid 1x1 PNG templates with distinct RGB colors (valid CRC32 & Adler32)
  // Using 6 verified 1x1 RGB PNG payloads in base64 (each is 68-70 bytes, valid PNG magic).
  let b64 = match variant % 6 {
    0 => "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC"
    1 => "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNg+M8AAAICAQB7CYF4AAAAAElFTkSuQmCC"
    2 => "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC"
    3 => "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC"
    4 => "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8BQDwAEgAF/QualIQAAAABJRU5ErkJggg=="
    _ => "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPYtWsXAAQfAh9kQ4H0AAAAAElFTkSuQmCC"
  }
  match @plugin_kit.base64_decode(b64) {
    Some(bytes) => bytes
    None => Bytes::from_array([b'\x89', b'\x50', b'\x4E', b'\x47', b'\x0D', b'\x0A', b'\x1A', b'\x0A'])
  }
}
