///|
fn slice_chars(chars : Array[Char], start : Int32, end : Int32) -> String {
  let len = chars.length()
  let s = if start < 0 { 0 } else if start > len { len } else { start }
  let e = if end < s { s } else if end > len { len } else { end }
  let buf = StringBuilder()
  for i = s; i < e; i = i + 1 {
    buf.write_char(chars[i])
  }
  buf.to_string()
}

///|
fn fn_concat(name : String, args : Array[Value]) -> Value {
  if args.length() < 1 {
    return Err(ArityError(name, ">=1", 0))
  }
  let buf = StringBuilder()
  for arg in args {
    match arg {
      Err(e) => return Err(e)
      v => buf.write_string(v.to_display_string())
    }
  }
  Str(buf.to_string())
}

///|
fn fn_len(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("LEN", "1", args.length()))
  }
  match args[0] {
    Err(e) => Err(e)
    v => Num(v.to_display_string().to_array().length().to_double())
  }
}

///|
fn fn_left(args : Array[Value]) -> Value {
  if args.length() < 1 || args.length() > 2 {
    return Err(ArityError("LEFT", "1..2", args.length()))
  }
  let s = match args[0] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  let n = if args.length() == 2 {
    match args[1].to_number() {
      Ok(v) => v.trunc().to_int()
      Err(e) => return Err(e)
    }
  } else {
    1
  }
  if n < 0 {
    return Err(TypeError("LEFT count must be non-negative"))
  }
  let chars = s.to_array()
  Str(slice_chars(chars, 0, n))
}

///|
fn fn_right(args : Array[Value]) -> Value {
  if args.length() < 1 || args.length() > 2 {
    return Err(ArityError("RIGHT", "1..2", args.length()))
  }
  let s = match args[0] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  let n = if args.length() == 2 {
    match args[1].to_number() {
      Ok(v) => v.trunc().to_int()
      Err(e) => return Err(e)
    }
  } else {
    1
  }
  if n < 0 {
    return Err(TypeError("RIGHT count must be non-negative"))
  }
  let chars = s.to_array()
  let len = chars.length()
  let start = if n >= len { 0 } else { len - n }
  Str(slice_chars(chars, start, len))
}

///|
fn fn_mid(args : Array[Value]) -> Value {
  if args.length() != 3 {
    return Err(ArityError("MID", "3", args.length()))
  }
  let s = match args[0] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  let start_1 = match args[1].to_number() {
    Ok(v) => v.trunc().to_int()
    Err(e) => return Err(e)
  }
  let count = match args[2].to_number() {
    Ok(v) => v.trunc().to_int()
    Err(e) => return Err(e)
  }
  if start_1 < 1 {
    return Err(TypeError("MID start position must be >= 1"))
  }
  if count < 0 {
    return Err(TypeError("MID length must be non-negative"))
  }
  let chars = s.to_array()
  let start_0 = start_1 - 1
  Str(slice_chars(chars, start_0, start_0 + count))
}

///|
fn fn_upper(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("UPPER", "1", args.length()))
  }
  match args[0] {
    Err(e) => Err(e)
    v => Str(v.to_display_string().to_upper())
  }
}

///|
fn fn_lower(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("LOWER", "1", args.length()))
  }
  match args[0] {
    Err(e) => Err(e)
    v => Str(v.to_display_string().to_lower())
  }
}

///|
fn fn_trim(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("TRIM", "1", args.length()))
  }
  match args[0] {
    Err(e) => Err(e)
    v => {
      let chars = v.to_display_string().to_array()
      let mut start = 0
      let mut end = chars.length()
      while start < end && is_ws(chars[start]) {
        start = start + 1
      }
      while end > start && is_ws(chars[end - 1]) {
        end = end - 1
      }
      Str(slice_chars(chars, start, end))
    }
  }
}

///|
fn fn_contains(args : Array[Value]) -> Value {
  if args.length() != 2 {
    return Err(ArityError("CONTAINS", "2", args.length()))
  }
  let haystack = match args[0] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  let needle = match args[1] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  Bool(haystack.contains(needle))
}

///|
fn fn_replace(args : Array[Value]) -> Value {
  if args.length() != 4 {
    return Err(ArityError("REPLACE", "4", args.length()))
  }
  let s = match args[0] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  let start_1 = match args[1].to_number() {
    Ok(v) => v.trunc().to_int()
    Err(e) => return Err(e)
  }
  let count = match args[2].to_number() {
    Ok(v) => v.trunc().to_int()
    Err(e) => return Err(e)
  }
  let replacement = match args[3] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  if start_1 < 1 {
    return Err(TypeError("REPLACE start position must be >= 1"))
  }
  if count < 0 {
    return Err(TypeError("REPLACE count must be non-negative"))
  }
  let chars = s.to_array()
  let len = chars.length()
  let start_0 = start_1 - 1
  let prefix = slice_chars(chars, 0, start_0)
  let suffix = slice_chars(chars, start_0 + count, len)
  Str(prefix + replacement + suffix)
}

///|
fn fn_substitute(args : Array[Value]) -> Value {
  if args.length() < 3 || args.length() > 4 {
    return Err(ArityError("SUBSTITUTE", "3..4", args.length()))
  }
  let s = match args[0] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  let old = match args[1] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  let new_str = match args[2] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  if old.length() == 0 {
    return Str(s)
  }
  if args.length() == 3 {
    return Str(s.replace_all(old~, new=new_str))
  }
  let instance = match args[3].to_number() {
    Ok(v) => v.trunc().to_int()
    Err(e) => return Err(e)
  }
  if instance < 1 {
    return Err(TypeError("SUBSTITUTE instance must be >= 1"))
  }
  let s_chars = s.to_array()
  let old_chars = old.to_array()
  let s_len = s_chars.length()
  let old_len = old_chars.length()
  let buf = StringBuilder()
  let mut i = 0
  let mut seen = 0
  while i < s_len {
    if i + old_len <= s_len {
      let mut matched = true
      for j = 0; j < old_len; j = j + 1 {
        if s_chars[i + j] != old_chars[j] {
          matched = false
          break
        }
      }
      if matched {
        seen = seen + 1
        if seen == instance {
          buf.write_string(new_str)
          i = i + old_len
          continue
        }
      }
    }
    buf.write_char(s_chars[i])
    i = i + 1
  }
  Str(buf.to_string())
}

///|
fn fn_split(args : Array[Value]) -> Value {
  if args.length() < 2 || args.length() > 3 {
    return Err(ArityError("SPLIT", "2..3", args.length()))
  }
  let s = match args[0] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  let sep = match args[1] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  let parts : Array[String] = []
  if sep.length() == 0 {
    for c in s {
      parts.push(c.to_string())
    }
  } else {
    for part in s.split(sep) {
      parts.push(part.to_owned())
    }
  }
  if args.length() == 3 {
    let idx = match args[2].to_number() {
      Ok(v) => v.trunc().to_int()
      Err(e) => return Err(e)
    }
    if idx < 1 || idx > parts.length() {
      return Empty
    }
    Str(parts[idx - 1])
  } else {
    let json_arr : Array[Json] = []
    for p in parts {
      json_arr.push(Json::string(p))
    }
    Str(Json::array(json_arr).stringify())
  }
}

///|
fn format_fixed_decimal(
  n : Double,
  decimals : Int32,
  use_commas : Bool,
) -> String {
  let neg = n < 0.0
  let abs_val = n.abs()
  let factor = @math.pow(10.0, decimals.to_double())
  let scaled = round_half_away_from_zero(abs_val * factor).to_int64()
  let scale_int = factor.to_int64()
  let int_part = if decimals == 0 { scaled } else { scaled / scale_int }
  let frac_part = if decimals == 0 { 0L } else { scaled % scale_int }
  let int_str = int_part.to_string()
  let grouped = if use_commas {
    let chars = int_str.to_array()
    let len = chars.length()
    let buf = StringBuilder()
    for i = 0; i < len; i = i + 1 {
      if i > 0 && (len - i) % 3 == 0 {
        buf.write_char(',')
      }
      buf.write_char(chars[i])
    }
    buf.to_string()
  } else {
    int_str
  }
  let prefix = if neg && scaled != 0L { "-" } else { "" }
  if decimals == 0 {
    prefix + grouped
  } else {
    let frac_raw = frac_part.to_string()
    let pad_count = decimals - frac_raw.length()
    let pad_buf = StringBuilder()
    for i = 0; i < pad_count; i = i + 1 {
      pad_buf.write_char('0')
    }
    prefix + grouped + "." + pad_buf.to_string() + frac_raw
  }
}

///|
fn fn_text(args : Array[Value]) -> Value {
  if args.length() < 1 || args.length() > 2 {
    return Err(ArityError("TEXT", "1..2", args.length()))
  }
  let val = match args[0] {
    Err(e) => return Err(e)
    v => v
  }
  if args.length() == 1 {
    return Str(val.to_display_string())
  }
  let fmt = match args[1] {
    Err(e) => return Err(e)
    v => v.to_display_string()
  }
  // If format contains date tokens (YYYY, MM, DD, HH), try date formatting
  if fmt.contains("YYYY") ||
    fmt.contains("YY") ||
    fmt.contains("MM") ||
    fmt.contains("DD") ||
    fmt.contains("HH") {
    match parse_date_value(val) {
      Ok(d) => return Str(format_parsed_date(d, fmt))
      Err(_) => ()
    }
  }
  // Numeric format string handling: e.g. "0", "0.00", "#,##0", "#,##0.00", "0%", "0.00%"
  let is_percent = fmt.has_suffix("%")
  let core_fmt = if is_percent {
    let chars = fmt.to_array()
    slice_chars(chars, 0, chars.length() - 1)
  } else {
    fmt
  }
  let use_commas = core_fmt.contains(",")
  let decimals = match core_fmt.find(".") {
    Some(dot_idx) => {
      let chars = core_fmt.to_array()
      let mut cnt = 0
      for i = dot_idx + 1; i < chars.length(); i = i + 1 {
        if chars[i] == '0' || chars[i] == '#' {
          cnt = cnt + 1
        }
      }
      cnt
    }
    None => 0
  }
  match val.to_number() {
    Ok(n) => {
      let scaled = if is_percent { n * 100.0 } else { n }
      let formatted = format_fixed_decimal(scaled, decimals, use_commas)
      Str(if is_percent { formatted + "%" } else { formatted })
    }
    Err(_) => Str(val.to_display_string())
  }
}

///|
fn fn_value(args : Array[Value]) -> Value {
  if args.length() != 1 {
    return Err(ArityError("VALUE", "1", args.length()))
  }
  match args[0] {
    Err(e) => Err(e)
    Empty => Num(0.0)
    Num(n) => Num(n)
    Bool(true) => Num(1.0)
    Bool(false) => Num(0.0)
    Str(s) =>
      match parse_number_string(s) {
        Some(n) => Num(n)
        None => Err(TypeError("VALUE cannot parse '\{s}' as number"))
      }
  }
}
