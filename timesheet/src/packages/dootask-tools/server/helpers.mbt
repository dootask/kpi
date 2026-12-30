///|
/// Computes the authentication HTTP header pair `(name, value)` for a token.
///
/// - Application tokens (`dta_`), personal access tokens (`dtp_`), and
///   background service tokens (`dts_`) use `Authorization: Bearer <token>`.
/// - Legacy user/bot tokens fall back to `Token: <token>`.
pub fn auth_header(token : String) -> (String, String) {
  if token.has_prefix("dta_") ||
    token.has_prefix("dtp_") ||
    token.has_prefix("dts_") {
    ("Authorization", "Bearer \{token}")
  } else {
    ("Token", token)
  }
}

///|
/// Strips trailing slashes from a server base URL.
fn strip_trailing_slashes(s : String) -> String {
  let mut end = s.length()
  while end > 0 && s[end - 1] == '/' {
    end -= 1
  }
  s[:end].to_owned()
}

///|
fn is_ascii_digit(code : UInt16) -> Bool {
  code >= '0' && code <= '9'
}

///|
fn to_ascii_lower_code(code : UInt16) -> UInt16 {
  if code >= 'A' && code <= 'Z' {
    code + 32
  } else {
    code
  }
}

///|
fn ascii_starts_with_ci(s : String, offset : Int32, pattern : String) -> Bool {
  if offset + pattern.length() > s.length() {
    return false
  }
  for i = 0; i < pattern.length(); i = i + 1 {
    if to_ascii_lower_code(s[offset + i]) != to_ascii_lower_code(pattern[i]) {
      return false
    }
  }
  true
}

///|
/// Strips a leading `http(s)://(nginx|localhost|127.0.0.1)(:\d+)?` prefix if followed by `/` or EOL.
fn strip_internal_origin(s : String) -> String {
  let mut pos = 0
  if ascii_starts_with_ci(s, 0, "https://") {
    pos = 8
  } else if ascii_starts_with_ci(s, 0, "http://") {
    pos = 7
  } else {
    return s
  }
  let hosts = ["nginx", "localhost", "127.0.0.1"]
  let mut host_end = -1
  for h in hosts {
    if ascii_starts_with_ci(s, pos, h) {
      host_end = pos + h.length()
      break
    }
  }
  if host_end < 0 {
    return s
  }
  let mut cur = host_end
  if cur < s.length() && s[cur] == ':' {
    let mut digits = 0
    cur += 1
    while cur < s.length() && is_ascii_digit(s[cur]) {
      cur += 1
      digits += 1
    }
    if digits == 0 {
      return s
    }
  }
  if cur == s.length() {
    ""
  } else if s[cur] == '/' {
    s[cur:].to_owned()
  } else {
    s
  }
}

///|
/// Normalizes a DooTask avatar / `userimg` URL by stripping `{{RemoteURL}}`
/// placeholders, the configured `server` origin, and internal nginx / loopback
/// origins (`http(s)://nginx`, `localhost`, `127.0.0.1` with optional port).
/// External public URLs are returned unchanged.
pub fn normalize_avatar(
  raw : String,
  server~ : String = "http://nginx",
) -> String {
  let mut s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    s = "/" + s["{{RemoteURL}}/".length():].to_owned()
  } else if s.has_prefix("{{RemoteURL}}") {
    s = "/" + s["{{RemoteURL}}".length():].to_owned()
  }
  let origin = strip_trailing_slashes(server.trim().to_owned())
  if origin != "" && s.has_prefix(origin) {
    let rest_idx = origin.length()
    if rest_idx == s.length() {
      s = ""
    } else if s[rest_idx] == '/' {
      s = s[rest_idx:].to_owned()
    }
  }
  s = strip_internal_origin(s)
  s
}

///|
fn hex_digit(n : Int32) -> Char {
  match n {
    0 => '0'
    1 => '1'
    2 => '2'
    3 => '3'
    4 => '4'
    5 => '5'
    6 => '6'
    7 => '7'
    8 => '8'
    9 => '9'
    10 => 'A'
    11 => 'B'
    12 => 'C'
    13 => 'D'
    14 => 'E'
    _ => 'F'
  }
}

///|
fn is_unreserved_byte(b : Byte) -> Bool {
  let c = b.to_int()
  (c >= 65 && c <= 90) || // A-Z
  (c >= 97 && c <= 122) || // a-z
  (c >= 48 && c <= 57) || // 0-9
  c == 45 || // -
  c == 95 || // _
  c == 46 || // .
  c == 126 // ~
}

///|
/// RFC 3986 percent-encoding for URL query keys and values.
fn url_encode(s : String) -> String {
  let bytes = @utf8.encode(s)
  let buf = StringBuilder()
  for b in bytes {
    if is_unreserved_byte(b) {
      buf.write_char(b.to_int().unsafe_to_char())
    } else {
      let v = b.to_int()
      buf.write_char('%')
      buf.write_char(hex_digit((v >> 4) & 0xF))
      buf.write_char(hex_digit(v & 0xF))
    }
  }
  buf.to_string()
}

///|
fn normalize_api_path(path : String) -> String {
  if path.has_prefix("http://") || path.has_prefix("https://") {
    path
  } else if path.has_prefix("/") {
    path
  } else {
    "/" + path
  }
}

///|
fn build_url_with_pairs(
  server : String,
  path : String,
  pairs : Array[(String, String)],
) -> String {
  let base = if path.has_prefix("http://") || path.has_prefix("https://") {
    path
  } else {
    server + normalize_api_path(path)
  }
  if pairs.is_empty() {
    return base
  }
  let buf = StringBuilder()
  buf.write_string(base)
  buf.write_char(if base.contains("?") { '&' } else { '?' })
  for i, pair in pairs {
    if i > 0 {
      buf.write_char('&')
    }
    buf.write_string(url_encode(pair.0))
    buf.write_char('=')
    buf.write_string(url_encode(pair.1))
  }
  buf.to_string()
}
