///|
/// Pure domain rules and invariants for Permit to Work (PTW):
/// - Time window parsing, overlap detection, max validity ceiling
/// - Gas test threshold evaluation and validity >= planned_start_at check
/// - LOTO isolation conservation accounting
/// - Suspension threshold reconfirmation check
/// - State machine transitions and offline action blocking
/// - CSV parsing, formula-injection-safe escaping, and desensitization

///|
pub fn round2(v : Double) -> Double {
  let scaled = (v * 100.0 + (if v >= 0.0 { 0.5 } else { -0.5 })).to_int64()
  scaled.to_double() / 100.0
}

///|
/// Check whether two time intervals [s1, e1] and [s2, e2] overlap (strictly: s1 < e2 && s2 < e1).
pub fn time_windows_overlap(
  s1_iso : String,
  e1_iso : String,
  s2_iso : String,
  e2_iso : String,
) -> Bool {
  match
    (
      @plugin_kit.parse_iso_to_ms(s1_iso),
      @plugin_kit.parse_iso_to_ms(e1_iso),
      @plugin_kit.parse_iso_to_ms(s2_iso),
      @plugin_kit.parse_iso_to_ms(e2_iso),
    ) {
    (Some(s1), Some(e1), Some(s2), Some(e2)) => s1 < e2 && s2 < e1
    _ => s1_iso < e2_iso && s2_iso < e1_iso
  }
}

///|
/// Add hours to an ISO-8601 timestamp string and format back as UTC ISO-8601.
pub fn add_hours_iso(iso : String, hours : Int32) -> String {
  match @plugin_kit.parse_iso_to_ms(iso) {
    Some(ms) => @plugin_kit.format_iso_sec(ms + hours.to_int64() * 3600_000L)
    None => iso
  }
}

///|
/// Difference in minutes (b - a), returning 0.0 if either timestamp fails to parse.
pub fn diff_minutes_iso(a_iso : String, b_iso : String) -> Double {
  match (@plugin_kit.parse_iso_to_ms(a_iso), @plugin_kit.parse_iso_to_ms(b_iso)) {
    (Some(a), Some(b)) => (b - a).to_double() / 60_000.0
    _ => 0.0
  }
}

///|
/// Difference in hours (b - a).
pub fn diff_hours_iso(a_iso : String, b_iso : String) -> Double {
  round2(diff_minutes_iso(a_iso, b_iso) / 60.0)
}

///|
/// Compare two ISO timestamps: returns -1 if a < b, 0 if a == b, 1 if a > b.
pub fn compare_iso(a_iso : String, b_iso : String) -> Int32 {
  match (@plugin_kit.parse_iso_to_ms(a_iso), @plugin_kit.parse_iso_to_ms(b_iso)) {
    (Some(a), Some(b)) => if a < b { -1 } else if a > b { 1 } else { 0 }
    _ => if a_iso < b_iso { -1 } else if a_iso > b_iso { 1 } else { 0 }
  }
}

///|
/// Evaluate gas test readings against industrial safety thresholds:
/// O2 in [19.5%, 23.5%], LEL < 10.0%, H2S < 10.0 ppm, CO < 25.0 ppm.
pub fn evaluate_gas_test_result(
  oxygen_pct : Double,
  lel_pct : Double,
  h2s_ppm : Double,
  co_ppm : Double,
) -> String {
  if oxygen_pct >= 19.5 &&
    oxygen_pct <= 23.5 &&
    lel_pct >= 0.0 &&
    lel_pct < 10.0 &&
    h2s_ppm >= 0.0 &&
    h2s_ppm < 10.0 &&
    co_ppm >= 0.0 &&
    co_ppm < 25.0 {
    "pass"
  } else {
    "fail"
  }
}

///|
/// Compute isolation point conservation summary.
/// Invariant: planned == pending + verified + failed + removed.
pub fn compute_isolation_conservation(
  isolations : Array[IsolationPoint],
) -> IsolationConservation {
  let planned = isolations.length()
  let mut pending = 0
  let mut verified = 0
  let mut failed = 0
  let mut removed = 0
  let mut residual_risk_count = 0
  for iso in isolations {
    match iso.status {
      "verified" => verified = verified + 1
      "failed" => failed = failed + 1
      "removed" => removed = removed + 1
      _ => pending = pending + 1
    }
    if iso.residual_risk_recorded {
      residual_risk_count = residual_risk_count + 1
    }
  }
  let conserved = planned == pending + verified + failed + removed
  {
    planned,
    pending,
    verified,
    failed,
    removed,
    residual_risk_count,
    conserved,
  }
}

///|
/// Compute missing required roles given required_roles and approved signatures.
pub fn compute_missing_roles(
  required_roles : Array[String],
  signatures : Array[Signature],
) -> Array[String] {
  let missing : Array[String] = []
  for role in required_roles {
    let mut approved = false
    for sig in signatures {
      if sig.role == role && sig.decision == "approved" {
        approved = true
        break
      }
    }
    if !approved {
      missing.push(role)
    }
  }
  missing
}

///|
/// Statuses considered active/occupying an area time window for conflict checks.
pub fn is_conflict_occupying_status(status : String) -> Bool {
  match status {
    "submitted" | "risk_review" | "awaiting_signoff" | "issued" | "active" | "suspended" =>
      true
    _ => false
  }
}

///|
/// Statuses where a permit is terminal / closed out.
pub fn is_terminal_status(status : String) -> Bool {
  match status {
    "closed" | "expired" | "revoked" => true
    _ => false
  }
}

///|
/// Actions that MUST be executed online and are blocked in offline sync queue.
pub fn is_offline_blocked_action(action : String) -> Bool {
  match action.trim().to_owned().to_lower() {
    "issue" | "sign" | "activate" | "close" | "revoke" | "extend" | "waive_conflict" =>
      true
    _ => false
  }
}

///|
/// Deterministic signature audit hash.
pub fn compute_signature_hash(
  permit_id : String,
  role : String,
  signer_id : Int32,
  decision : String,
  signed_at : String,
) -> String {
  let payload = "ptw-sig-v1|\{permit_id}|\{role}|\{signer_id}|\{decision}|\{signed_at}"
  @plugin_kit.sha256_hex(@utf8.encode(payload))
}

///|
/// Mask personal name for desensitized verification/export.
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
/// Mask phone number (e.g. 13800138000 -> 138****8000).
pub fn desensitize_phone(raw : String) -> String {
  let s = raw.trim().to_owned()
  let chars = s.to_array()
  if chars.length() < 7 {
    return if s == "" { "" } else { "****" }
  }
  let buf = StringBuilder()
  for i in 0..<chars.length() {
    if i >= 3 && i < chars.length() - 4 {
      buf.write_char('*')
    } else {
      buf.write_char(chars[i])
    }
  }
  buf.to_string()
}

///|
/// Formula-injection-safe CSV cell escaping.
pub fn csv_safe_cell(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  let guarded = if trimmed.length() > 0 &&
    (
      trimmed[0] == '=' ||
      trimmed[0] == '+' ||
      trimmed[0] == '-' ||
      trimmed[0] == '@'
    ) {
    "'" + raw
  } else {
    raw
  }
  @plugin_kit.csv_escape(guarded)
}

///|
/// Parse RFC 4180 CSV line.
pub fn parse_csv_line(line : String) -> Array[String] {
  let fields : Array[String] = []
  let chars = line.to_array()
  let n = chars.length()
  let mut i = 0
  while i <= n {
    if i == n {
      if n > 0 && chars[n - 1] == ',' {
        fields.push("")
      }
      break
    }
    let buf = StringBuilder()
    if chars[i] == '"' {
      i = i + 1
      while i < n {
        if chars[i] == '"' {
          if i + 1 < n && chars[i + 1] == '"' {
            buf.write_char('"')
            i = i + 2
          } else {
            i = i + 1
            break
          }
        } else {
          buf.write_char(chars[i])
          i = i + 1
        }
      }
      while i < n && chars[i] != ',' {
        i = i + 1
      }
      if i < n && chars[i] == ',' {
        i = i + 1
      }
      fields.push(buf.to_string().trim().to_owned())
    } else {
      while i < n && chars[i] != ',' {
        buf.write_char(chars[i])
        i = i + 1
      }
      if i < n && chars[i] == ',' {
        i = i + 1
      }
      fields.push(buf.to_string().trim().to_owned())
      if i == n && n > 0 && chars[n - 1] != ',' {
        break
      }
    }
  }
  fields
}

///|
/// Strip UTF-8 BOM and split CSV content into non-empty lines.
pub fn split_csv_lines(raw : String) -> Array[String] {
  let mut text = raw
  if text.has_prefix("\u{FEFF}") {
    text = text[1:].to_owned()
  }
  let lines : Array[String] = []
  let buf = StringBuilder()
  for ch in text.to_array() {
    if ch == '\r' {
      continue
    }
    if ch == '\n' {
      let line = buf.to_string()
      if line.trim().to_owned() != "" {
        lines.push(line)
      }
      buf.reset()
    } else {
      buf.write_char(ch)
    }
  }
  let tail = buf.to_string()
  if tail.trim().to_owned() != "" {
    lines.push(tail)
  }
  lines
}
