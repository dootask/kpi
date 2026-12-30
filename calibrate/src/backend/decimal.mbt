///|
/// Exact fixed-point decimal arithmetic (scale 10_000 = 0.0001 precision),
/// unit conversions with frozen rounding rules (half_up / half_even),
/// ISO YYYY-MM-DD calendar date math, and UTF-8 BOM CSV parsing with
/// leading-zero preservation & spreadsheet formula-injection neutralization.

pub const DEC_SCALE : Int64 = 10000L

///|
pub fn abs_i64(v : Int64) -> Int64 {
  if v < 0L {
    -v
  } else {
    v
  }
}

///|
/// Parse decimal string like "+0.01", "-0.08", "150.00", "25" into scaled Int64 (× 10000).
pub fn parse_decimal_scaled(raw : String) -> Int64? {
  let s = raw.trim().to_owned()
  if s == "" {
    return None
  }
  let mut idx = 0
  let len = s.length()
  let mut neg = false
  if s[0] == '-' {
    neg = true
    idx = 1
  } else if s[0] == '+' {
    idx = 1
  }
  if idx >= len {
    return None
  }
  let mut int_part = 0L
  let mut frac_part = 0L
  let mut frac_digits = 0
  let mut seen_dot = false
  let mut seen_digit = false
  let mut extra_digit = 0
  while idx < len {
    let ch = s[idx]
    if ch == '.' {
      if seen_dot {
        return None
      }
      seen_dot = true
    } else if ch >= '0' && ch <= '9' {
      seen_digit = true
      let d = (ch.to_int() - '0'.to_int()).to_int64()
      if !seen_dot {
        int_part = int_part * 10L + d
      } else if frac_digits < 4 {
        frac_part = frac_part * 10L + d
        frac_digits = frac_digits + 1
      } else if frac_digits == 4 {
        extra_digit = d.to_int()
        frac_digits = frac_digits + 1
      }
    } else {
      return None
    }
    idx = idx + 1
  }
  if !seen_digit {
    return None
  }
  while frac_digits < 4 {
    frac_part = frac_part * 10L
    frac_digits = frac_digits + 1
  }
  let mut total = int_part * DEC_SCALE + frac_part
  if extra_digit >= 5 {
    total = total + 1L
  }
  Some(if neg { -total } else { total })
}

///|
/// Format scaled Int64 (× 10000) to clean decimal string, trimming trailing zeros down to min_decimals.
pub fn format_decimal_scaled(
  scaled : Int64,
  min_decimals~ : Int = 2,
  show_plus~ : Bool = false,
) -> String {
  let neg = scaled < 0L
  let mag = abs_i64(scaled)
  let int_part = mag / DEC_SCALE
  let frac_val = (mag % DEC_SCALE).to_int()
  let d1 = frac_val / 1000
  let d2 = (frac_val / 100) % 10
  let d3 = (frac_val / 10) % 10
  let d4 = frac_val % 10
  let digits = [d1, d2, d3, d4]
  let mut keep = 4
  while keep > min_decimals && digits[keep - 1] == 0 {
    keep = keep - 1
  }
  let sb = StringBuilder()
  if neg {
    sb.write_char('-')
  } else if show_plus && mag > 0L {
    sb.write_char('+')
  }
  sb.write_string(int_part.to_string())
  if keep > 0 {
    sb.write_char('.')
    for i = 0; i < keep; i = i + 1 {
      sb.write_string(digits[i].to_string())
    }
  }
  sb.to_string()
}

///|
/// Multiply two scaled Int64 decimals (× 10000) with frozen rounding mode ("half_up" or "half_even").
pub fn mul_decimal_scaled(
  a : Int64,
  b : Int64,
  rounding_mode : String,
) -> Int64 {
  let neg = (a < 0L) != (b < 0L)
  let prod = abs_i64(a) * abs_i64(b)
  let q = prod / DEC_SCALE
  let r = prod % DEC_SCALE
  let half = DEC_SCALE / 2L
  let rounded = if r > half {
    q + 1L
  } else if r < half {
    q
  } else if rounding_mode == "half_even" {
    if q % 2L == 0L { q } else { q + 1L }
  } else {
    q + 1L
  }
  if neg && rounded > 0L { -rounded } else { rounded }
}

///|
/// Default unit conversion factor (scaled × 10000) for common metrology unit pairs.
pub fn default_conversion_factor(from_unit : String, to_unit : String) -> Int64? {
  let f = from_unit.trim().to_owned()
  let t = to_unit.trim().to_owned()
  if f == "" || t == "" || f == t {
    return Some(DEC_SCALE)
  }
  if f == "mm" && (t == "um" || t == "μm") {
    return Some(1000L * DEC_SCALE)
  }
  if (f == "um" || f == "μm") && t == "mm" {
    return Some(10L) // 0.001
  }
  if f == "cm" && t == "mm" {
    return Some(10L * DEC_SCALE)
  }
  if f == "mm" && t == "cm" {
    return Some(1000L) // 0.1
  }
  if f == "m" && t == "mm" {
    return Some(1000L * DEC_SCALE)
  }
  if f == "kg" && t == "g" {
    return Some(1000L * DEC_SCALE)
  }
  if f == "g" && t == "kg" {
    return Some(10L)
  }
  if f == "V" && t == "mV" {
    return Some(1000L * DEC_SCALE)
  }
  if f == "mV" && t == "V" {
    return Some(10L)
  }
  if f == "N·m" && t == "kgf·cm" {
    return Some(101972L) // 10.1972
  }
  if f == "kgf·cm" && t == "N·m" {
    return Some(981L) // 0.0981
  }
  None
}

///|
/// Date utilities (YYYY-MM-DD) using Howard Hinnant civil-from-days / days-from-civil.
fn is_leap_year(y : Int) -> Bool {
  (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

///|
fn days_in_month(y : Int, m : Int) -> Int {
  match m {
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    4 | 6 | 9 | 11 => 30
    2 => if is_leap_year(y) { 29 } else { 28 }
    _ => 0
  }
}

///|
pub fn parse_ymd(raw : String) -> (Int, Int, Int)? {
  let s = raw.trim().to_owned()
  let date_part = if s.length() >= 10 { s[:10].to_owned() } else { s }
  if date_part.length() != 10 || date_part[4] != '-' || date_part[7] != '-' {
    return None
  }
  let y = @string.parse_int(date_part[:4]) catch { _ => return None }
  let m = @string.parse_int(date_part[5:7]) catch { _ => return None }
  let d = @string.parse_int(date_part[8:10]) catch { _ => return None }
  if y < 1970 || y > 2199 || m < 1 || m > 12 {
    return None
  }
  let dim = days_in_month(y, m)
  if d < 1 || d > dim {
    return None
  }
  Some((y, m, d))
}

///|
pub fn ymd_to_days(y : Int, m : Int, d : Int) -> Int {
  let yr = if m <= 2 { y - 1 } else { y }
  let era = if yr >= 0 { yr / 400 } else { (yr - 399) / 400 }
  let yoe = yr - era * 400
  let mp = if m > 2 { m - 3 } else { m + 9 }
  let doy = (153 * mp + 2) / 5 + d - 1
  let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
  era * 146097 + doe - 719468
}

///|
fn pad2(n : Int) -> String {
  if n < 10 { "0\{n}" } else { n.to_string() }
}

///|
fn pad4(n : Int) -> String {
  if n < 10 {
    "000\{n}"
  } else if n < 100 {
    "00\{n}"
  } else if n < 1000 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
pub fn days_to_ymd(z : Int) -> String {
  let z2 = z + 719468
  let era = if z2 >= 0 { z2 / 146097 } else { (z2 - 146096) / 146097 }
  let doe = z2 - era * 146097
  let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365
  let y = yoe + era * 400
  let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
  let mp = (5 * doy + 2) / 153
  let d = doy - (153 * mp + 2) / 5 + 1
  let m = if mp < 10 { mp + 3 } else { mp - 9 }
  let year = if m <= 2 { y + 1 } else { y }
  "\{pad4(year)}-\{pad2(m)}-\{pad2(d)}"
}

///|
/// Compute (target_ymd - base_ymd) in calendar days. Positive means target is in the future.
pub fn diff_ymd_days(base_ymd : String, target_ymd : String) -> Int? {
  match (parse_ymd(base_ymd), parse_ymd(target_ymd)) {
    (Some((y1, m1, d1)), Some((y2, m2, d2))) =>
      Some(ymd_to_days(y2, m2, d2) - ymd_to_days(y1, m1, d1))
    _ => None
  }
}

///|
pub fn add_days_ymd(base_ymd : String, delta : Int) -> String? {
  match parse_ymd(base_ymd) {
    Some((y, m, d)) => Some(days_to_ymd(ymd_to_days(y, m, d) + delta))
    None => None
  }
}

///|
/// Today's business date in workspace timezone (UTC+8 default for PRC).
pub fn today_workspace_ymd() -> String {
  let ms = @plugin_kit.now_ms() + 8L * 3600L * 1000L
  @plugin_kit.format_date_utc(ms)
}

///|
/// Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) and quote CSV cell.
pub fn csv_safe_cell(raw : String) -> String {
  let val = if raw.length() > 0 {
    let c = raw[0]
    if c == '=' || c == '+' || c == '-' || c == '@' || c == '\t' || c == '\r' {
      "'\{raw}"
    } else {
      raw
    }
  } else {
    raw
  }
  @plugin_kit.csv_escape(val)
}

///|
/// Parse UTF-8 BOM CSV text into rows of string cells while strictly preserving leading zeros.
pub fn parse_csv_rows(raw_input : String) -> Array[Array[String]] {
  // Strip UTF-8 BOM if present
  let text = if raw_input.length() > 0 && raw_input[0] == '\u{FEFF}' {
    raw_input[1:].to_owned()
  } else {
    raw_input
  }
  let rows : Array[Array[String]] = []
  let mut row : Array[String] = []
  let cell = StringBuilder()
  let mut in_quotes = false
  let len = text.length()
  let mut i = 0
  while i < len {
    let ch = text[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < len && text[i + 1] == '"' {
          cell.write_char('"')
          i = i + 2
          continue
        } else {
          in_quotes = false
          i = i + 1
          continue
        }
      } else {
        cell.write_char(ch.unsafe_to_char())
        i = i + 1
        continue
      }
    } else {
      if ch == '"' && cell.to_string().length() == 0 {
        in_quotes = true
        i = i + 1
        continue
      }
      if ch == ',' {
        row.push(cell.to_string().trim().to_owned())
        cell.reset()
        i = i + 1
        continue
      }
      if ch == '\r' {
        if i + 1 < len && text[i + 1] == '\n' {
          i = i + 2
        } else {
          i = i + 1
        }
        row.push(cell.to_string().trim().to_owned())
        cell.reset()
        if !is_empty_csv_row(row) {
          rows.push(row)
        }
        row = []
        continue
      }
      if ch == '\n' {
        row.push(cell.to_string().trim().to_owned())
        cell.reset()
        if !is_empty_csv_row(row) {
          rows.push(row)
        }
        row = []
        i = i + 1
        continue
      }
      cell.write_char(ch.unsafe_to_char())
      i = i + 1
    }
  }
  let last = cell.to_string().trim().to_owned()
  if last != "" || row.length() > 0 {
    row.push(last)
    if !is_empty_csv_row(row) {
      rows.push(row)
    }
  }
  rows
}

///|
fn is_empty_csv_row(row : Array[String]) -> Bool {
  for c in row {
    if c.trim().to_owned() != "" {
      return false
    }
  }
  true
}

///|
/// HTML escape utility for safe printable label HTML generation.
pub fn html_escape(raw : String) -> String {
  let sb = StringBuilder()
  for i = 0; i < raw.length(); i = i + 1 {
    let ch = raw[i]
    if ch == '&' {
      sb.write_string("&amp;")
    } else if ch == '<' {
      sb.write_string("&lt;")
    } else if ch == '>' {
      sb.write_string("&gt;")
    } else if ch == '"' {
      sb.write_string("&quot;")
    } else if ch == '\'' {
      sb.write_string("&#39;")
    } else {
      sb.write_char(ch.unsafe_to_char())
    }
  }
  sb.to_string()
}
