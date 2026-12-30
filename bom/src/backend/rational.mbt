///|
/// Exact rational arithmetic engine (Int64 numerator / Int64 denominator)
/// plus CSV UTF-8 BOM parsing and formula-injection-safe export helpers.

#derive(Eq, @debug.Debug)
pub struct Rational {
  num : Int64
  den : Int64
}

///|
fn abs_i64(v : Int64) -> Int64 {
  if v < 0L {
    -v
  } else {
    v
  }
}

///|
pub fn gcd_i64(a : Int64, b : Int64) -> Int64 {
  let mut x = abs_i64(a)
  let mut y = abs_i64(b)
  while y != 0L {
    let t = x % y
    x = y
    y = t
  }
  if x == 0L {
    1L
  } else {
    x
  }
}

///|
pub fn Rational::make(num : Int64, den : Int64) -> Rational {
  if den == 0L {
    return { num: 0L, den: 1L }
  }
  if num == 0L {
    return { num: 0L, den: 1L }
  }
  let mut n = num
  let mut d = den
  if d < 0L {
    n = -n
    d = -d
  }
  let g = gcd_i64(n, d)
  { num: n / g, den: d / g }
}

///|
pub fn Rational::from_int(v : Int64) -> Rational {
  { num: v, den: 1L }
}

///|
pub fn Rational::zero() -> Rational {
  { num: 0L, den: 1L }
}

///|
pub fn Rational::one() -> Rational {
  { num: 1L, den: 1L }
}

///|
pub fn Rational::add(self : Rational, other : Rational) -> Rational {
  if self.num == 0L {
    return other
  }
  if other.num == 0L {
    return self
  }
  let g = gcd_i64(self.den, other.den)
  let a = self.den / g
  let b = other.den / g
  Rational::make(self.num * b + other.num * a, a * other.den)
}

///|
pub fn Rational::sub(self : Rational, other : Rational) -> Rational {
  self.add({ num: -other.num, den: other.den })
}

///|
pub fn Rational::mul(self : Rational, other : Rational) -> Rational {
  if self.num == 0L || other.num == 0L {
    return Rational::zero()
  }
  let g1 = gcd_i64(self.num, other.den)
  let g2 = gcd_i64(other.num, self.den)
  Rational::make((self.num / g1) * (other.num / g2), (self.den / g2) * (other.den / g1))
}

///|
pub fn Rational::div(self : Rational, other : Rational) -> Rational {
  if other.num == 0L {
    return Rational::zero()
  }
  self.mul({ num: other.den, den: other.num })
}

///|
/// Apply basis points percentage scrap: qty * (10000 + bps) / 10000
pub fn Rational::apply_scrap_bps(self : Rational, bps : Int64) -> Rational {
  if bps <= 0L {
    return self
  }
  self.mul(Rational::make(10000L + bps, 10000L))
}

///|
/// Compute scrap delta for basis points: qty * bps / 10000
pub fn Rational::scrap_delta_bps(self : Rational, bps : Int64) -> Rational {
  if bps <= 0L {
    return Rational::zero()
  }
  self.mul(Rational::make(bps, 10000L))
}

///|
pub fn Rational::ceil_i64(self : Rational) -> Int64 {
  if self.num == 0L {
    return 0L
  }
  if self.num > 0L {
    (self.num + self.den - 1L) / self.den
  } else {
    self.num / self.den
  }
}

///|
pub fn Rational::round_half_up_i64(self : Rational) -> Int64 {
  if self.num == 0L {
    return 0L
  }
  let neg = self.num < 0L
  let n = abs_i64(self.num)
  let d = self.den
  let q = n / d
  let r = n % d
  let rounded = if r * 2L >= d { q + 1L } else { q }
  if neg {
    -rounded
  } else {
    rounded
  }
}

///|
pub fn Rational::apply_rounding(self : Rational, mode : String) -> Rational {
  match mode {
    "ceil" => Rational::from_int(self.ceil_i64())
    "round_half_up" => Rational::from_int(self.round_half_up_i64())
    _ => self
  }
}

///|
pub fn Rational::format_fraction(self : Rational) -> String {
  if self.den == 1L {
    self.num.to_string()
  } else {
    "\{self.num}/\{self.den}"
  }
}

///|
/// Exact decimal formatting with half-up rounding to `scale` decimal places (0..6).
pub fn Rational::format_decimal(self : Rational, scale~ : Int = 4) -> String {
  let s = if scale < 0 { 0 } else if scale > 6 { 6 } else { scale }
  let neg = self.num < 0L
  let n = abs_i64(self.num)
  let d = self.den
  if s == 0 {
    let q = (n * 2L + d) / (d * 2L)
    if neg && q > 0L {
      "-\{q}"
    } else {
      q.to_string()
    }
  } else {
    let mut mult = 1L
    for _i in 0..<s {
      mult = mult * 10L
    }
    let scaled = (n * mult * 2L + d) / (d * 2L)
    let int_part = scaled / mult
    let frac_part = scaled % mult
    let frac_raw = frac_part.to_string()
    let mut frac_padded = frac_raw
    while frac_padded.length() < s {
      frac_padded = "0" + frac_padded
    }
    // Trim trailing zeros while keeping clean representation
    let mut end = frac_padded.length()
    while end > 0 && frac_padded[end - 1] == '0' {
      end = end - 1
    }
    let prefix = if neg && scaled > 0L { "-" } else { "" }
    if end == 0 {
      "\{prefix}\{int_part}"
    } else {
      let trimmed = frac_padded[:end].to_owned()
      "\{prefix}\{int_part}.\{trimmed}"
    }
  }
}

///|
pub fn Rational::to_double(self : Rational) -> Double {
  self.num.to_double() / self.den.to_double()
}

///|
/// Guard CSV cell against spreadsheet formula injection (=, +, -, @, tab, CR)
/// and apply RFC 4180 quoting.
pub fn csv_safe_cell(raw : String) -> String {
  let mut s = raw
  if s.length() > 0 {
    let first = s[0]
    if first == '=' ||
      first == '+' ||
      first == '-' ||
      first == '@' ||
      first == '\t' ||
      first == '\r' {
      s = "'" + s
    }
  }
  @plugin_kit.csv_escape(s)
}

///|
/// Format rows as UTF-8 BOM CSV with formula-injection protection.
pub fn build_safe_csv(headers : Array[String], rows : Array[Array[String]]) -> String {
  let buf = StringBuilder()
  buf.write_char('\uFEFF')
  for i, h in headers {
    if i > 0 {
      buf.write_char(',')
    }
    buf.write_string(csv_safe_cell(h))
  }
  buf.write_string("\r\n")
  for row in rows {
    for i, cell in row {
      if i > 0 {
        buf.write_char(',')
      }
      buf.write_string(csv_safe_cell(cell))
    }
    buf.write_string("\r\n")
  }
  buf.to_string()
}

///|
/// RFC 4180 CSV parser stripping optional UTF-8 BOM (\uFEFF).
pub fn parse_csv_rows(raw : String) -> Array[Array[String]] {
  let text = if raw.length() > 0 && raw[0] == '\uFEFF' {
    raw[1:].to_owned()
  } else {
    raw
  }
  let rows : Array[Array[String]] = []
  let mut row : Array[String] = []
  let mut cell = StringBuilder()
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
        }
      } else {
        cell.write_char(ch.unsafe_to_char())
      }
    } else if ch == '"' {
      in_quotes = true
    } else if ch == ',' {
      row.push(cell.to_string().trim().to_owned())
      cell = StringBuilder()
    } else if ch == '\r' {
      if i + 1 < len && text[i + 1] == '\n' {
        i = i + 1
      }
      row.push(cell.to_string().trim().to_owned())
      cell = StringBuilder()
      if row.length() > 1 || (row.length() == 1 && row[0] != "") {
        rows.push(row)
      }
      row = []
    } else if ch == '\n' {
      row.push(cell.to_string().trim().to_owned())
      cell = StringBuilder()
      if row.length() > 1 || (row.length() == 1 && row[0] != "") {
        rows.push(row)
      }
      row = []
    } else {
      cell.write_char(ch.unsafe_to_char())
    }
    i = i + 1
  }
  let last_cell = cell.to_string().trim().to_owned()
  if last_cell != "" || row.length() > 0 {
    row.push(last_cell)
    if row.length() > 1 || (row.length() == 1 && row[0] != "") {
      rows.push(row)
    }
  }
  rows
}

///|
/// Parse decimal or fraction string (e.g. "24", "1/3", "0.25", "2.5") into Rational.
pub fn parse_rational_str(raw : String) -> Rational? {
  let s = raw.trim().to_owned()
  if s == "" {
    return None
  }
  // Check fraction a/b
  let slash_parts : Array[String] = []
  for part in s.split("/") {
    slash_parts.push(part.to_owned().trim().to_owned())
  }
  if slash_parts.length() == 2 {
    let n = @string.parse_int64(slash_parts[0]) catch { _ => return None }
    let d = @string.parse_int64(slash_parts[1]) catch { _ => return None }
    if d <= 0L {
      return None
    }
    return Some(Rational::make(n, d))
  }
  if slash_parts.length() > 2 {
    return None
  }
  // Check decimal a.b
  let dot_parts : Array[String] = []
  for part in s.split(".") {
    dot_parts.push(part.to_owned())
  }
  if dot_parts.length() == 1 {
    let n = @string.parse_int64(dot_parts[0]) catch { _ => return None }
    return Some(Rational::from_int(n))
  }
  if dot_parts.length() == 2 {
    let int_str = dot_parts[0]
    let frac_str = dot_parts[1]
    if frac_str.length() > 6 {
      return None
    }
    let neg = int_str.has_prefix("-")
    let clean_int = if neg { int_str[1:].to_owned() } else { int_str }
    let ip = if clean_int == "" {
      0L
    } else {
      @string.parse_int64(clean_int) catch { _ => return None }
    }
    let fp = if frac_str == "" {
      0L
    } else {
      @string.parse_int64(frac_str) catch { _ => return None }
    }
    let mut den = 1L
    for _i in 0..<frac_str.length() {
      den = den * 10L
    }
    let total = ip * den + fp
    return Some(Rational::make(if neg { -total } else { total }, den))
  }
  None
}
