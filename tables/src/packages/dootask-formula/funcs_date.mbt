///|
priv struct ParsedDate {
  year : Int32
  month : Int32
  day : Int32
  hour : Int32
  minute : Int32
  second : Int32
  has_time : Bool
}

///|
const MS_PER_DAY : Int64 = 86400000L

///|
fn is_leap_year(y : Int32) -> Bool {
  (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

///|
fn days_in_month(y : Int32, m : Int32) -> Int32 {
  match m {
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    4 | 6 | 9 | 11 => 30
    2 => if is_leap_year(y) { 29 } else { 28 }
    _ => 30
  }
}

///|
/// Howard Hinnant's civil-to-days algorithm (days since 1970-01-01).
fn days_from_civil(y : Int32, m : Int32, d : Int32) -> Int64 {
  let y64 = y.to_int64()
  let m64 = m.to_int64()
  let d64 = d.to_int64()
  let y_adj = if m64 <= 2L { y64 - 1L } else { y64 }
  let era = (if y_adj >= 0L { y_adj } else { y_adj - 399L }) / 400L
  let yoe = y_adj - era * 400L
  let m_adj = if m64 > 2L { m64 - 3L } else { m64 + 9L }
  let doy = (153L * m_adj + 2L) / 5L + d64 - 1L
  let doe = yoe * 365L + yoe / 4L - yoe / 100L + doy
  era * 146097L + doe - 719468L
}

///|
/// Howard Hinnant's days-to-civil algorithm (days since 1970-01-01 -> (y, m, d)).
fn civil_from_days(z : Int64) -> (Int32, Int32, Int32) {
  let z1 = z + 719468L
  let era = (if z1 >= 0L { z1 } else { z1 - 146096L }) / 146097L
  let doe = z1 - era * 146097L
  let yoe = (doe - doe / 1460L + doe / 36524L - doe / 146096L) / 365L
  let y0 = yoe + era * 400L
  let doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
  let mp = (5L * doy + 2L) / 153L
  let d = doy - (153L * mp + 2L) / 5L + 1L
  let m = if mp < 10L { mp + 3L } else { mp - 9L }
  let y = if m <= 2L { y0 + 1L } else { y0 }
  (y.to_int(), m.to_int(), d.to_int())
}

///|
fn date_from_epoch_ms(ms : Int64, has_time : Bool) -> ParsedDate {
  let mut days = ms / MS_PER_DAY
  let mut rem = ms % MS_PER_DAY
  if rem < 0L {
    rem = rem + MS_PER_DAY
    days = days - 1L
  }
  let (year, month, day) = civil_from_days(days)
  let total_secs = (rem / 1000L).to_int()
  let hour = total_secs / 3600
  let minute = total_secs % 3600 / 60
  let second = total_secs % 60
  { year, month, day, hour, minute, second, has_time, }
}

///|
fn pad2(n : Int32) -> String {
  let abs_n = if n < 0 { -n } else { n }
  if abs_n < 10 {
    "0" + abs_n.to_string()
  } else {
    abs_n.to_string()
  }
}

///|
fn pad4(n : Int32) -> String {
  if n < 0 {
    "-" + pad4(-n)
  } else if n < 10 {
    "000" + n.to_string()
  } else if n < 100 {
    "00" + n.to_string()
  } else if n < 1000 {
    "0" + n.to_string()
  } else {
    n.to_string()
  }
}

///|
fn parse_digits_slice(
  chars : Array[Char],
  start : Int32,
  count : Int32,
) -> Int32? {
  if start + count > chars.length() || count <= 0 {
    return None
  }
  let mut acc = 0
  for i = 0; i < count; i = i + 1 {
    let c = chars[start + i]
    match c {
      '0'..<='9' => acc = acc * 10 + (c.to_int() - '0'.to_int())
      _ => return None
    }
  }
  Some(acc)
}

///|
/// Parse an ISO date/datetime string ("YYYY-MM-DD", "YYYY/MM/DD",
/// "YYYY-MM-DDTHH:MM:SSZ", "YYYY-MM-DD HH:MM:SS+08:00") or numeric epoch ms.
fn parse_date_string(raw : String) -> Result[ParsedDate, FormulaError] {
  let s = raw.trim().to_owned()
  let chars = s.to_array()
  let len = chars.length()
  if len < 8 {
    return Err(TypeError("Invalid date string '\{raw}'"))
  }
  // Parse YYYY[-/]M[M][-/]D[D]
  let year = match parse_digits_slice(chars, 0, 4) {
    Some(y) => y
    None => return Err(TypeError("Invalid date string '\{raw}'"))
  }
  if len <= 4 || (chars[4] != '-' && chars[4] != '/') {
    return Err(TypeError("Invalid date string '\{raw}'"))
  }
  let mut pos = 5
  let mut month = 0
  let mut m_digits = 0
  while pos < len && is_ascii_digit(chars[pos]) && m_digits < 2 {
    month = month * 10 + (chars[pos].to_int() - '0'.to_int())
    pos = pos + 1
    m_digits = m_digits + 1
  }
  if m_digits == 0 || pos >= len || (chars[pos] != '-' && chars[pos] != '/') {
    return Err(TypeError("Invalid date string '\{raw}'"))
  }
  pos = pos + 1
  let mut day = 0
  let mut d_digits = 0
  while pos < len && is_ascii_digit(chars[pos]) && d_digits < 2 {
    day = day * 10 + (chars[pos].to_int() - '0'.to_int())
    pos = pos + 1
    d_digits = d_digits + 1
  }
  if d_digits == 0 {
    return Err(TypeError("Invalid date string '\{raw}'"))
  }
  if month < 1 || month > 12 || day < 1 || day > days_in_month(year, month) {
    return Err(TypeError("Date out of range: '\{raw}'"))
  }

  if pos == len {
    return Ok({
      year,
      month,
      day,
      hour: 0,
      minute: 0,
      second: 0,
      has_time: false,
    })
  }

  // Optional time part: 'T' or ' ' followed by HH:MM[:SS][.sss][Z|+HH:MM|-HH:MM]
  if chars[pos] != 'T' && chars[pos] != 't' && chars[pos] != ' ' {
    return Err(TypeError("Invalid datetime separator in '\{raw}'"))
  }
  pos = pos + 1
  let hour = match parse_digits_slice(chars, pos, 2) {
    Some(h) => h
    None => return Err(TypeError("Invalid hour in '\{raw}'"))
  }
  pos = pos + 2
  if pos >= len || chars[pos] != ':' {
    return Err(TypeError("Invalid time format in '\{raw}'"))
  }
  pos = pos + 1
  let minute = match parse_digits_slice(chars, pos, 2) {
    Some(m) => m
    None => return Err(TypeError("Invalid minute in '\{raw}'"))
  }
  pos = pos + 2
  let mut second = 0
  if pos < len && chars[pos] == ':' {
    pos = pos + 1
    second = match parse_digits_slice(chars, pos, 2) {
      Some(sec) => sec
      None => return Err(TypeError("Invalid second in '\{raw}'"))
    }
    pos = pos + 2
  }
  if hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59 {
    return Err(TypeError("Time out of range in '\{raw}'"))
  }
  // Skip optional fractional seconds .sss
  if pos < len && chars[pos] == '.' {
    pos = pos + 1
    while pos < len && is_ascii_digit(chars[pos]) {
      pos = pos + 1
    }
  }
  // Optional timezone: Z or +/-HH:MM (normalize to UTC if offset is specified)
  let mut tz_offset_secs = 0L
  if pos < len {
    if chars[pos] == 'Z' || chars[pos] == 'z' {
      pos = pos + 1
    } else if chars[pos] == '+' || chars[pos] == '-' {
      let sign = if chars[pos] == '+' { 1L } else { -1L }
      pos = pos + 1
      let tz_h = match parse_digits_slice(chars, pos, 2) {
        Some(h) => h
        None => return Err(TypeError("Invalid timezone offset in '\{raw}'"))
      }
      pos = pos + 2
      if pos < len && chars[pos] == ':' {
        pos = pos + 1
      }
      let tz_m = match parse_digits_slice(chars, pos, 2) {
        Some(m) => m
        None => return Err(TypeError("Invalid timezone offset in '\{raw}'"))
      }
      pos = pos + 2
      tz_offset_secs = sign * (tz_h.to_int64() * 3600L + tz_m.to_int64() * 60L)
    }
  }
  if pos != len {
    return Err(TypeError("Unexpected trailing characters in date '\{raw}'"))
  }
  if tz_offset_secs != 0L {
    let base_days = days_from_civil(year, month, day)
    let total_ms = (
        base_days * 86400L +
        hour.to_int64() * 3600L +
        minute.to_int64() * 60L +
        second.to_int64() -
        tz_offset_secs
      ) *
      1000L
    return Ok(date_from_epoch_ms(total_ms, true))
  }
  Ok({ year, month, day, hour, minute, second, has_time: true, })
}

///|
fn parse_date_value(v : Value) -> Result[ParsedDate, FormulaError] {
  match v {
    Err(e) => Err(e)
    Num(ms) =>
      if ms.is_nan() || ms.is_inf() {
        Err(TypeError("Invalid numeric timestamp"))
      } else {
        Ok(date_from_epoch_ms(ms.to_int64(), true))
      }
    Str(s) =>
      match parse_date_string(s) {
        Ok(d) => Ok(d)
        Err(e) =>
          // Also allow numeric epoch ms encoded as string
          match parse_number_string(s) {
            Some(ms) => Ok(date_from_epoch_ms(ms.to_int64(), true))
            None => Err(e)
          }
      }
    Empty => Err(TypeError("Empty value is not a valid date"))
    Bool(_) => Err(TypeError("Boolean value is not a valid date"))
  }
}

///|
fn format_parsed_date(d : ParsedDate, pattern : String) -> String {
  let chars = pattern.to_array()
  let len = chars.length()
  let buf = StringBuilder()
  let mut i = 0
  while i < len {
    // Check multi-char tokens first (longest match)
    if i + 3 < len &&
      chars[i] == 'Y' &&
      chars[i + 1] == 'Y' &&
      chars[i + 2] == 'Y' &&
      chars[i + 3] == 'Y' {
      buf.write_string(pad4(d.year))
      i = i + 4
    } else if i + 1 < len && chars[i] == 'Y' && chars[i + 1] == 'Y' {
      let yy = (d.year % 100 + 100) % 100
      buf.write_string(pad2(yy))
      i = i + 2
    } else if i + 1 < len && chars[i] == 'M' && chars[i + 1] == 'M' {
      buf.write_string(pad2(d.month))
      i = i + 2
    } else if chars[i] == 'M' {
      buf.write_string(d.month.to_string())
      i = i + 1
    } else if i + 1 < len && chars[i] == 'D' && chars[i + 1] == 'D' {
      buf.write_string(pad2(d.day))
      i = i + 2
    } else if chars[i] == 'D' {
      buf.write_string(d.day.to_string())
      i = i + 1
    } else if i + 1 < len && chars[i] == 'H' && chars[i + 1] == 'H' {
      buf.write_string(pad2(d.hour))
      i = i + 2
    } else if chars[i] == 'H' {
      buf.write_string(d.hour.to_string())
      i = i + 1
    } else if i + 1 < len && chars[i] == 'm' && chars[i + 1] == 'm' {
      buf.write_string(pad2(d.minute))
      i = i + 2
    } else if chars[i] == 'm' {
      buf.write_string(d.minute.to_string())
      i = i + 1
    } else if i + 1 < len && chars[i] == 's' && chars[i + 1] == 's' {
      buf.write_string(pad2(d.second))
      i = i + 2
    } else if chars[i] == 's' {
      buf.write_string(d.second.to_string())
      i = i + 1
    } else {
      buf.write_char(chars[i])
      i = i + 1
    }
  }
  buf.to_string()
}

///|
fn date_to_iso(d : ParsedDate) -> String {
  let date_part = pad4(d.year) + "-" + pad2(d.month) + "-" + pad2(d.day)
  if d.has_time {
    date_part +
    "T" +
    pad2(d.hour) +
    ":" +
    pad2(d.minute) +
    ":" +
    pad2(d.second) +
    "Z"
  } else {
    date_part
  }
}

///|
fn fn_today(args : Array[Value], now_ms : Int64) -> Value {
  if args.length() != 0 {
    return Err(ArityError("TODAY", "0", args.length()))
  }
  let d = date_from_epoch_ms(now_ms, false)
  Str(date_to_iso(d))
}

///|
fn fn_now(args : Array[Value], now_ms : Int64) -> Value {
  if args.length() != 0 {
    return Err(ArityError("NOW", "0", args.length()))
  }
  let d = date_from_epoch_ms(now_ms, true)
  Str(date_to_iso(d))
}

///|
fn fn_year(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("YEAR", "1", args.length()))
  }
  match parse_date_value(args[0]) {
    Ok(d) => Num(d.year.to_double())
    Err(e) => Err(e)
  }
}

///|
fn fn_month(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("MONTH", "1", args.length()))
  }
  match parse_date_value(args[0]) {
    Ok(d) => Num(d.month.to_double())
    Err(e) => Err(e)
  }
}

///|
fn fn_day(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("DAY", "1", args.length()))
  }
  match parse_date_value(args[0]) {
    Ok(d) => Num(d.day.to_double())
    Err(e) => Err(e)
  }
}

///|
fn fn_datedif(args : Array[Value]) -> Value {
  if args.length() != 3 {
    return Err(ArityError("DATEDIF", "3", args.length()))
  }
  let start = match parse_date_value(args[0]) {
    Ok(d) => d
    Err(e) => return Err(e)
  }
  let end = match parse_date_value(args[1]) {
    Ok(d) => d
    Err(e) => return Err(e)
  }
  let unit = match args[2] {
    Err(e) => return Err(e)
    v => ascii_to_upper(v.to_display_string().trim().to_owned())
  }
  let start_days = days_from_civil(start.year, start.month, start.day)
  let end_days = days_from_civil(end.year, end.month, end.day)
  match unit {
    "D" => Num((end_days - start_days).to_double())
    "M" => {
      let raw_months = (end.year - start.year) * 12 + (end.month - start.month)
      let adjusted = if end_days >= start_days {
        if end.day < start.day {
          raw_months - 1
        } else {
          raw_months
        }
      } else if end.day > start.day {
        raw_months + 1
      } else {
        raw_months
      }
      Num(adjusted.to_double())
    }
    "Y" => {
      let raw_years = end.year - start.year
      let adjusted = if end_days >= start_days {
        if end.month < start.month ||
          (end.month == start.month && end.day < start.day) {
          raw_years - 1
        } else {
          raw_years
        }
      } else if end.month > start.month ||
        (end.month == start.month && end.day > start.day) {
        raw_years + 1
      } else {
        raw_years
      }
      Num(adjusted.to_double())
    }
    _ => Err(TypeError("DATEDIF unit must be 'D', 'M', or 'Y', got '\{unit}'"))
  }
}

///|
fn fn_dateadd(args : Array[Value]) -> Value {
  if args.length() != 3 {
    return Err(ArityError("DATEADD", "3", args.length()))
  }
  let d = match parse_date_value(args[0]) {
    Ok(dt) => dt
    Err(e) => return Err(e)
  }
  let amount = match args[1].to_number() {
    Ok(n) => n.trunc().to_int()
    Err(e) => return Err(e)
  }
  let unit = match args[2] {
    Err(e) => return Err(e)
    v => ascii_to_upper(v.to_display_string().trim().to_owned())
  }
  let res : ParsedDate = match unit {
    "D" => {
      let days = days_from_civil(d.year, d.month, d.day) + amount.to_int64()
      let (y, m, day) = civil_from_days(days)
      {
        year: y,
        month: m,
        day,
        hour: d.hour,
        minute: d.minute,
        second: d.second,
        has_time: d.has_time,
      }
    }
    "W" => {
      let days = days_from_civil(d.year, d.month, d.day) +
        amount.to_int64() * 7L
      let (y, m, day) = civil_from_days(days)
      {
        year: y,
        month: m,
        day,
        hour: d.hour,
        minute: d.minute,
        second: d.second,
        has_time: d.has_time,
      }
    }
    "M" => {
      let total_months = d.year * 12 + (d.month - 1) + amount
      let mut y = total_months / 12
      let mut m0 = total_months % 12
      if m0 < 0 {
        m0 = m0 + 12
        y = y - 1
      }
      let m = m0 + 1
      let max_d = days_in_month(y, m)
      let clamped_day = if d.day > max_d { max_d } else { d.day }
      {
        year: y,
        month: m,
        day: clamped_day,
        hour: d.hour,
        minute: d.minute,
        second: d.second,
        has_time: d.has_time,
      }
    }
    "Y" => {
      let y = d.year + amount
      let max_d = days_in_month(y, d.month)
      let clamped_day = if d.day > max_d { max_d } else { d.day }
      {
        year: y,
        month: d.month,
        day: clamped_day,
        hour: d.hour,
        minute: d.minute,
        second: d.second,
        has_time: d.has_time,
      }
    }
    _ =>
      return Err(
        TypeError("DATEADD unit must be 'D', 'W', 'M', or 'Y', got '\{unit}'"),
      )
  }
  Str(date_to_iso(res))
}

///|
fn fn_format_date(args : Array[Value]) -> Value {
  if args.length() != 2 {
    return Err(ArityError("FORMAT_DATE", "2", args.length()))
  }
  let d = match parse_date_value(args[0]) {
    Ok(dt) => dt
    Err(e) => return Err(e)
  }
  let pattern = match args[1] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  Str(format_parsed_date(d, pattern))
}
