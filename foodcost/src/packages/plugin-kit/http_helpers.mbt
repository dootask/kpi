///|
/// Unified structured HTTP API error type shared across DooTask plugins.
#derive(Eq, @debug.Debug)
pub(all) suberror ApiFail {
  BadRequest(String, String)
  Unauthorized(String)
  Forbidden(String)
  NotFound(String)
  Conflict(String, String)
  PayloadTooLarge(String)
  Internal(String)
}

///|
/// Map an `ApiFail` to its exact HTTP status code.
pub fn api_fail_status(err : ApiFail) -> Int32 {
  match err {
    BadRequest(_, _) => 400
    Unauthorized(_) => 401
    Forbidden(_) => 403
    NotFound(_) => 404
    Conflict(_, _) => 409
    PayloadTooLarge(_) => 413
    Internal(_) => 500
  }
}

///|
/// Extract the machine-readable error code of an `ApiFail`.
pub fn api_fail_code(err : ApiFail) -> String {
  match err {
    BadRequest(code, _) => if code == "" { "BAD_REQUEST" } else { code }
    Unauthorized(_) => "UNAUTHORIZED"
    Forbidden(_) => "FORBIDDEN"
    NotFound(_) => "NOT_FOUND"
    Conflict(code, _) => if code == "" { "CONFLICT" } else { code }
    PayloadTooLarge(_) => "PAYLOAD_TOO_LARGE"
    Internal(_) => "INTERNAL_ERROR"
  }
}

///|
/// Extract the human-readable error message of an `ApiFail`.
pub fn api_fail_message(err : ApiFail) -> String {
  match err {
    BadRequest(_, msg) => msg
    Unauthorized(msg) => msg
    Forbidden(msg) => msg
    NotFound(msg) => msg
    Conflict(_, msg) => msg
    PayloadTooLarge(msg) => msg
    Internal(msg) => msg
  }
}

///|
/// Convert any generic `Error` into an `ApiFail` (preserving existing `ApiFail` variants).
pub fn to_api_fail(err : Error) -> ApiFail {
  match err {
    BadRequest(c, m) => BadRequest(c, m)
    Unauthorized(m) => Unauthorized(m)
    Forbidden(m) => Forbidden(m)
    NotFound(m) => NotFound(m)
    Conflict(c, m) => Conflict(c, m)
    PayloadTooLarge(m) => PayloadTooLarge(m)
    Internal(m) => Internal(m)
    other => Internal(@debug.to_string(other))
  }
}

///|
/// Format an `ApiFail` as standard JSON: `{"error": ..., "code": ..., "message": ...}`.
pub fn api_fail_to_json(err : ApiFail) -> Json {
  let code = api_fail_code(err)
  let msg = api_fail_message(err)
  let obj : Map[String, Json] = Map([])
  obj["error"] = Json::string(code)
  obj["code"] = Json::string(code)
  obj["message"] = Json::string(msg)
  Json::object(obj)
}

///|
/// Standard HTTP reason phrase for common status codes.
pub fn status_reason(code : Int32) -> String {
  match code {
    200 => "OK"
    201 => "Created"
    202 => "Accepted"
    204 => "No Content"
    301 => "Moved Permanently"
    302 => "Found"
    304 => "Not Modified"
    400 => "Bad Request"
    401 => "Unauthorized"
    403 => "Forbidden"
    404 => "Not Found"
    405 => "Method Not Allowed"
    409 => "Conflict"
    410 => "Gone"
    413 => "Payload Too Large"
    415 => "Unsupported Media Type"
    422 => "Unprocessable Entity"
    429 => "Too Many Requests"
    500 => "Internal Server Error"
    502 => "Bad Gateway"
    503 => "Service Unavailable"
    _ => "OK"
  }
}

///|
fn merge_headers(
  base : Map[@http.CaseInsensitiveString, String],
  extra : Map[@http.CaseInsensitiveString, String]?,
) -> Map[@http.CaseInsensitiveString, String] {
  if extra is Some(m) {
    for k, v in m {
      base[k] = v
    }
  }
  base
}

///|
/// Send a JSON HTTP response with `Content-Type: application/json; charset=utf-8` and `Cache-Control: no-store`.
pub async fn send_json(
  conn : @http.ServerConnection,
  status : Int32,
  payload : Json,
  extra_headers? : Map[@http.CaseInsensitiveString, String],
) -> Unit {
  let body = @utf8.encode(payload.stringify())
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("Content-Type")] = "application/json; charset=utf-8"
  headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
  headers[@http.CaseInsensitiveString("Content-Length")] = body
    .length()
    .to_string()
  let merged = merge_headers(headers, extra_headers)
  conn.send_response(status, status_reason(status), extra_headers=merged)
  conn.write(body)
  conn.end_response()
}

///|
/// Send a structured `ApiFail` JSON error response (`{"error": ..., "code": ..., "message": ...}`)
/// with exact HTTP status mapping (400/401/403/404/409/413/500).
pub async fn send_error(conn : @http.ServerConnection, err : ApiFail) -> Unit {
  send_json(conn, api_fail_status(err), api_fail_to_json(err))
}

///|
/// Send a raw binary HTTP response.
pub async fn send_bytes(
  conn : @http.ServerConnection,
  status : Int32,
  data : Bytes,
  content_type~ : String = "application/octet-stream",
  extra_headers? : Map[@http.CaseInsensitiveString, String],
  is_head~ : Bool = false,
) -> Unit {
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("Content-Type")] = content_type
  headers[@http.CaseInsensitiveString("Content-Length")] = data
    .length()
    .to_string()
  let merged = merge_headers(headers, extra_headers)
  conn.send_response(status, status_reason(status), extra_headers=merged)
  if !is_head {
    conn.write(data)
  }
  conn.end_response()
}

///|
/// Send a UTF-8 text HTTP response.
pub async fn send_text(
  conn : @http.ServerConnection,
  status : Int32,
  text : String,
  content_type~ : String = "text/plain; charset=utf-8",
  extra_headers? : Map[@http.CaseInsensitiveString, String],
  is_head~ : Bool = false,
) -> Unit {
  let data = @utf8.encode(text)
  send_bytes(conn, status, data, content_type~, extra_headers?, is_head~)
}

///|
/// Read an HTTP request body up to `max_bytes`.
/// Raises `PayloadTooLarge` as soon as the limit is exceeded without buffering unbounded data.
pub async fn read_body_bytes(
  conn : &@io.Reader,
  max_bytes : Int,
) -> Bytes raise ApiFail {
  let limit = if max_bytes < 0 { 0 } else { max_bytes }
  let out : Array[Byte] = []
  let mut total = 0
  while true {
    let remaining = limit - total + 1
    let chunk_max = if remaining > 65536 { 65536 } else { remaining }
    let chunk_opt = conn.read_some(max_len=chunk_max) catch {
      e =>
        raise BadRequest(
          "INVALID_BODY",
          "Failed to read request body: \{@debug.to_string(e)}",
        )
    }
    match chunk_opt {
      None => break
      Some(chunk) => {
        if chunk.length() == 0 {
          break
        }
        total += chunk.length()
        if total > limit {
          raise PayloadTooLarge(
            "Request body exceeds maximum allowed size of \{limit} bytes",
          )
        }
        for b in chunk {
          out.push(b)
        }
      }
    }
  }
  Bytes::from_array(out)
}

///|
/// Read and parse a JSON request body up to `max_bytes`.
/// Raises `PayloadTooLarge` if size exceeds `max_bytes`, or `BadRequest` on invalid UTF-8 / JSON.
pub async fn read_body_json(
  conn : &@io.Reader,
  max_bytes : Int,
) -> Json raise ApiFail {
  let bytes = read_body_bytes(conn, max_bytes)
  let raw = @utf8.decode(bytes) catch {
    _ => raise BadRequest("INVALID_UTF8", "Request body is not valid UTF-8")
  }
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    raise BadRequest("EMPTY_BODY", "Request body is empty")
  }
  @json.parse(trimmed) catch {
    e => raise BadRequest("INVALID_JSON", "Invalid JSON body: \{e}")
  }
}

///|
/// Read and parse a JSON object request body up to `max_bytes`.
pub async fn read_body_json_object(
  conn : &@io.Reader,
  max_bytes : Int,
) -> Map[String, Json] raise ApiFail {
  match read_body_json(conn, max_bytes) {
    Object(m) => m
    _ => raise BadRequest("INVALID_JSON", "Request body must be a JSON object")
  }
}

///|
fn hex_nibble(c : UInt16) -> Int {
  if c >= '0' && c <= '9' {
    c.to_int() - 48
  } else if c >= 'a' && c <= 'f' {
    c.to_int() - 97 + 10
  } else if c >= 'A' && c <= 'F' {
    c.to_int() - 65 + 10
  } else {
    -1
  }
}

///|
fn hex_char_lower(n : Int) -> Char {
  match n & 0xF {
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
    10 => 'a'
    11 => 'b'
    12 => 'c'
    13 => 'd'
    14 => 'e'
    _ => 'f'
  }
}

///|
fn hex_char_upper(n : Int) -> Char {
  match n & 0xF {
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
/// RFC 3986 percent-encoding for URL path/query components.
pub fn url_encode(s : String) -> String {
  let bytes = @utf8.encode(s)
  let buf = StringBuilder()
  for b in bytes {
    if is_unreserved_byte(b) {
      buf.write_char(b.to_int().unsafe_to_char())
    } else {
      let v = b.to_int()
      buf.write_char('%')
      buf.write_char(hex_char_upper((v >> 4) & 0xF))
      buf.write_char(hex_char_upper(v & 0xF))
    }
  }
  buf.to_string()
}

///|
/// Percent-decode a URL component. Set `plus_as_space=true` for form/query strings.
pub fn url_decode(s : String, plus_as_space~ : Bool = false) -> String {
  let bytes : Array[Byte] = []
  let len = s.length()
  let mut i = 0
  while i < len {
    let ch = s[i]
    if plus_as_space && ch == '+' {
      bytes.push(b' ')
      i += 1
    } else if ch == '%' && i + 2 < len {
      let hi = hex_nibble(s[i + 1])
      let lo = hex_nibble(s[i + 2])
      if hi >= 0 && lo >= 0 {
        bytes.push(((hi << 4) | lo).to_byte())
        i += 3
      } else {
        bytes.push((ch.to_int() & 0xFF).to_byte())
        i += 1
      }
    } else if ch.to_int() < 128 {
      bytes.push(ch.to_int().to_byte())
      i += 1
    } else {
      // Handle surrogate pairs or BMP code units properly via UTF-8 re-encoding
      let step = if ch.to_int() >= 0xD800 &&
        ch.to_int() <= 0xDBFF &&
        i + 1 < len {
        2
      } else {
        1
      }
      let slice = s[i:i + step].to_owned()
      for b in @utf8.encode(slice) {
        bytes.push(b)
      }
      i += step
    }
  }
  @utf8.decode(Bytes::from_array(bytes)) catch { _ => s }
}

///|
/// Parse an HTTP request target (`"/path?a=1&b=2"`) into `(pathname, query_map)`.
pub fn parse_target(target : String) -> (String, Map[String, String]) {
  let query : Map[String, String] = Map([])
  match target.find("?") {
    None => (target, query)
    Some(idx) => {
      let pathname = target[:idx].to_owned()
      let qs = target[idx + 1:].to_owned()
      for pair in qs.split("&") {
        let p = pair.to_owned()
        if p == "" {
          continue
        }
        match p.find("=") {
          Some(eq) => {
            let k = url_decode(p[:eq].to_owned(), plus_as_space=true)
            let v = url_decode(p[eq + 1:].to_owned(), plus_as_space=true)
            query[k] = v
          }
          None => query[url_decode(p, plus_as_space=true)] = ""
        }
      }
      (pathname, query)
    }
  }
}

///|
/// Split a URL pathname into non-empty percent-decoded path segments.
pub fn split_path_segments(pathname : String) -> Array[String] {
  let segs : Array[String] = []
  for part in pathname.split("/") {
    let s = part.to_owned()
    if s != "" {
      segs.push(url_decode(s))
    }
  }
  segs
}

///|
/// Encode bytes as lowercase hexadecimal string.
pub fn bytes_to_hex(data : Bytes) -> String {
  let buf = StringBuilder()
  for b in data {
    let v = b.to_int()
    buf.write_char(hex_char_lower((v >> 4) & 0xF))
    buf.write_char(hex_char_lower(v & 0xF))
  }
  buf.to_string()
}

///|
/// Decode a hexadecimal string (even length, case-insensitive) into bytes.
pub fn hex_to_bytes(hex : String) -> Bytes? {
  let trimmed = hex.trim().to_owned()
  if trimmed.length() % 2 != 0 {
    return None
  }
  let out : Array[Byte] = []
  let mut i = 0
  while i < trimmed.length() {
    let hi = hex_nibble(trimmed[i])
    let lo = hex_nibble(trimmed[i + 1])
    if hi < 0 || lo < 0 {
      return None
    }
    out.push(((hi << 4) | lo).to_byte())
    i += 2
  }
  Some(Bytes::from_array(out))
}

///|
priv struct FallbackRngState {
  mut seq : UInt64
}

///|
let fallback_rng : FallbackRngState = { seq: 1UL }

///|
fn splitmix64(x0 : UInt64) -> UInt64 {
  let mut z = x0 + 0x9e3779b97f4a7c15UL
  z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9UL
  z = (z ^ (z >> 27)) * 0x94d049bb133111ebUL
  z ^ (z >> 31)
}

///|
fn fallback_random_bytes(n : Int) -> Bytes {
  if n <= 0 {
    return Bytes::from_array([])
  }
  let out : Array[Byte] = Array::make(n, b'\x00')
  let mut i = 0
  while i < n {
    let seq = fallback_rng.seq
    fallback_rng.seq = seq + 1UL
    let now = @async.now().reinterpret_as_uint64()
    let r = @random.uint64()
    let mixed = splitmix64(now ^ r ^ (seq * 0x517cc1b727220a95UL))
    let mut shift = 0
    while shift < 64 && i < n {
      out[i] = ((mixed >> shift) & 0xFFUL).to_byte()
      i += 1
      shift += 8
    }
  }
  Bytes::from_array(out)
}

///|
/// Generate `n` high-entropy random bytes by reading `/dev/urandom`,
/// safely falling back to a PRNG mixed with platform entropy and clock if unavailable.
pub async fn random_bytes(n : Int) -> Bytes noraise {
  if n <= 0 {
    return Bytes::from_array([])
  }
  let maybe_bytes : Bytes? = try {
    @async.protect_from_cancel(() => {
      let f = @fs.open("/dev/urandom", mode=@fs.ReadOnly)
      defer f.close()
      Some(f.read_exactly(n))
    })
  } catch {
    _ => None
  }
  match maybe_bytes {
    Some(b) if b.length() == n => b
    _ => fallback_random_bytes(n)
  }
}

///|
/// Generate `bytes` of cryptographic randomness formatted as lowercase hex (`2 * bytes` chars).
pub async fn random_hex(bytes : Int) -> String noraise {
  bytes_to_hex(random_bytes(bytes))
}

///|
/// Generate a high-entropy URL-safe hex token (default 16 bytes = 32 hex chars / 128-bit entropy).
pub async fn generate_token(bytes~ : Int = 16) -> String noraise {
  random_hex(bytes)
}

///|
const BASE64_STD_ALPHA : String = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

///|
const BASE64_URL_ALPHA : String = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

///|
fn base64_encode_with_alphabet(
  data : Bytes,
  alphabet : String,
  pad : Bool,
) -> String {
  let len = data.length()
  if len == 0 {
    return ""
  }
  let buf = StringBuilder()
  let mut i = 0
  while i < len {
    let b0 = data[i].to_int()
    let has_b1 = i + 1 < len
    let has_b2 = i + 2 < len
    let b1 = if has_b1 { data[i + 1].to_int() } else { 0 }
    let b2 = if has_b2 { data[i + 2].to_int() } else { 0 }
    let triple = (b0 << 16) | (b1 << 8) | b2
    buf.write_char(alphabet[(triple >> 18) & 0x3F].to_int().unsafe_to_char())
    buf.write_char(alphabet[(triple >> 12) & 0x3F].to_int().unsafe_to_char())
    if has_b1 {
      buf.write_char(alphabet[(triple >> 6) & 0x3F].to_int().unsafe_to_char())
    } else if pad {
      buf.write_char('=')
    }
    if has_b2 {
      buf.write_char(alphabet[triple & 0x3F].to_int().unsafe_to_char())
    } else if pad {
      buf.write_char('=')
    }
    i += 3
  }
  buf.to_string()
}

///|
/// Encode bytes using standard Base64 (RFC 4648) with `=` padding.
pub fn base64_encode(data : Bytes) -> String {
  base64_encode_with_alphabet(data, BASE64_STD_ALPHA, true)
}

///|
/// Encode bytes using URL-safe Base64 (RFC 4648 Section 5) without padding.
pub fn base64_encode_url(data : Bytes) -> String {
  base64_encode_with_alphabet(data, BASE64_URL_ALPHA, false)
}

///|
fn base64_val(code : UInt16) -> Int {
  if code >= 'A' && code <= 'Z' {
    code.to_int() - 65
  } else if code >= 'a' && code <= 'z' {
    code.to_int() - 97 + 26
  } else if code >= '0' && code <= '9' {
    code.to_int() - 48 + 52
  } else if code == '+' || code == '-' {
    62
  } else if code == '/' || code == '_' {
    63
  } else {
    -1
  }
}

///|
/// Decode standard or URL-safe Base64 (ignoring ASCII whitespace, accepting padded or unpadded input).
pub fn base64_decode(input : String) -> Bytes? {
  let clean : Array[Int] = []
  let mut pad = 0
  for i in 0..<input.length() {
    let ch = input[i]
    if ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t' {
      continue
    }
    if ch == '=' {
      pad += 1
      clean.push(0)
      continue
    }
    if pad > 0 {
      return None
    }
    let v = base64_val(ch)
    if v < 0 {
      return None
    }
    clean.push(v)
  }
  if clean.is_empty() {
    return Some(Bytes::from_array([]))
  }
  if pad == 0 && clean.length() % 4 == 1 {
    return None
  }
  if pad > 0 && clean.length() % 4 != 0 {
    return None
  }
  while clean.length() % 4 != 0 {
    clean.push(0)
    pad += 1
  }
  if pad > 2 {
    return None
  }
  let out : Array[Byte] = []
  let len = clean.length()
  let mut i = 0
  while i < len {
    let a = clean[i]
    let b = clean[i + 1]
    let c = clean[i + 2]
    let d = clean[i + 3]
    let triple = (a << 18) | (b << 12) | (c << 6) | d
    let is_last = i + 4 == len
    out.push(((triple >> 16) & 0xFF).to_byte())
    if !(is_last && pad >= 2) {
      out.push(((triple >> 8) & 0xFF).to_byte())
    }
    if !(is_last && pad >= 1) {
      out.push((triple & 0xFF).to_byte())
    }
    i += 4
  }
  Some(Bytes::from_array(out))
}

///|
/// Sanitize a filename for safe storage and HTTP `Content-Disposition` headers.
/// Replaces path separators, quotes, control characters, and prevents `.` / `..` names.
pub fn sanitize_filename(
  name : String,
  fallback~ : String = "download",
) -> String {
  let buf = StringBuilder()
  for ch in name {
    let code = ch.to_int()
    if code < 0x20 ||
      code == 0x7F ||
      ch == '/' ||
      ch == '\\' ||
      ch == '"' ||
      ch == ':' ||
      ch == '*' ||
      ch == '?' ||
      ch == '<' ||
      ch == '>' ||
      ch == '|' {
      buf.write_char('_')
    } else {
      buf.write_char(ch)
    }
  }
  let mut res = buf.to_string().trim().to_owned()
  while res.has_prefix(".") {
    res = res[1:].to_owned()
  }
  if res == "" {
    fallback
  } else {
    res
  }
}

///|
/// Escape a cell value for RFC 4180 CSV output.
pub fn csv_escape(value : String) -> String {
  let mut needs_quote = false
  for ch in value {
    if ch == ',' || ch == '"' || ch == '\r' || ch == '\n' {
      needs_quote = true
      break
    }
  }
  if !needs_quote {
    return value
  }
  let buf = StringBuilder()
  buf.write_char('"')
  for ch in value {
    if ch == '"' {
      buf.write_string("\"\"")
    } else {
      buf.write_char(ch)
    }
  }
  buf.write_char('"')
  buf.to_string()
}

///|
/// Decomposed UTC calendar date & time (`weekday`: 0 = Sunday .. 6 = Saturday).
#derive(Eq, @debug.Debug)
pub(all) struct UtcDateTime {
  year : Int32
  month : Int32
  day : Int32
  hour : Int32
  minute : Int32
  second : Int32
  millisecond : Int32
  weekday : Int32
}

///|
fn floor_div64(a : Int64, b : Int64) -> Int64 {
  let q = a / b
  let r = a % b
  if r < 0L {
    q - 1L
  } else {
    q
  }
}

///|
fn floor_mod64(a : Int64, b : Int64) -> Int64 {
  let r = a % b
  if r < 0L {
    r + b
  } else {
    r
  }
}

///|
/// Howard Hinnant's civil-to-days algorithm (days since 1970-01-01).
fn days_from_civil(year : Int32, month : Int32, day : Int32) -> Int64 {
  let y0 = year.to_int64() - (if month <= 2 { 1L } else { 0L })
  let era = (if y0 >= 0L { y0 } else { y0 - 399L }) / 400L
  let yoe = y0 - era * 400L
  let m_adj = month.to_int64() + (if month > 2 { -3L } else { 9L })
  let doy = (153L * m_adj + 2L) / 5L + day.to_int64() - 1L
  let doe = yoe * 365L + yoe / 4L - yoe / 100L + doy
  era * 146097L + doe - 719468L
}

///|
/// Howard Hinnant's days-to-civil algorithm (from days since 1970-01-01).
fn civil_from_days(z : Int64) -> (Int32, Int32, Int32) {
  let z2 = z + 719468L
  let era = (if z2 >= 0L { z2 } else { z2 - 146096L }) / 146097L
  let doe = z2 - era * 146097L
  let yoe = (doe - doe / 1460L + doe / 36524L - doe / 146096L) / 365L
  let y = yoe + era * 400L
  let doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
  let mp = (5L * doy + 2L) / 153L
  let d = doy - (153L * mp + 2L) / 5L + 1L
  let m = mp + (if mp < 10L { 3L } else { -9L })
  let final_y = if m <= 2L { y + 1L } else { y }
  (final_y.to_int(), m.to_int(), d.to_int())
}

///|
fn is_leap_year(year : Int32) -> Bool {
  (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

///|
fn days_in_month(year : Int32, month : Int32) -> Int32 {
  match month {
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    4 | 6 | 9 | 11 => 30
    2 => if is_leap_year(year) { 29 } else { 28 }
    _ => 0
  }
}

///|
fn pad_digits(n : Int32, width : Int) -> String {
  let neg = n < 0
  let abs_val = if neg { -n } else { n }
  let raw = abs_val.to_string()
  let buf = StringBuilder()
  if neg {
    buf.write_char('-')
  }
  let mut pad = width - raw.length()
  while pad > 0 {
    buf.write_char('0')
    pad -= 1
  }
  buf.write_string(raw)
  buf.to_string()
}

///|
/// Current Unix timestamp in milliseconds.
pub fn now_ms() -> Int64 {
  @async.now()
}

///|
/// Current Unix timestamp in seconds.
pub fn now_sec() -> Int64 {
  floor_div64(@async.now(), 1000L)
}

///|
/// Convert Unix milliseconds to UTC calendar date/time (weekday: 0 = Sunday .. 6 = Saturday).
pub fn unix_ms_to_datetime(ms : Int64) -> UtcDateTime {
  let sec = floor_div64(ms, 1000L)
  let millis = floor_mod64(ms, 1000L).to_int()
  let days = floor_div64(sec, 86400L)
  let sod = floor_mod64(sec, 86400L).to_int()
  let (year, month, day) = civil_from_days(days)
  let hour = sod / 3600
  let minute = (sod % 3600) / 60
  let second = sod % 60
  // 1970-01-01 (days = 0) was Thursday (4).
  let weekday = floor_mod64(days + 4L, 7L).to_int()
  { year, month, day, hour, minute, second, millisecond: millis, weekday }
}

///|
/// Convert Unix seconds to UTC calendar date/time.
pub fn unix_sec_to_datetime(sec : Int64) -> UtcDateTime {
  unix_ms_to_datetime(sec * 1000L)
}

///|
/// Convert UTC calendar components to Unix milliseconds.
pub fn datetime_to_unix_ms(
  year : Int32,
  month : Int32,
  day : Int32,
  hour~ : Int32 = 0,
  minute~ : Int32 = 0,
  second~ : Int32 = 0,
  millisecond~ : Int32 = 0,
) -> Int64 {
  let days = days_from_civil(year, month, day)
  let sec = days * 86400L +
    hour.to_int64() * 3600L +
    minute.to_int64() * 60L +
    second.to_int64()
  sec * 1000L + millisecond.to_int64()
}

///|
/// Convert UTC calendar components to Unix seconds.
pub fn datetime_to_unix_sec(
  year : Int32,
  month : Int32,
  day : Int32,
  hour~ : Int32 = 0,
  minute~ : Int32 = 0,
  second~ : Int32 = 0,
) -> Int64 {
  let days = days_from_civil(year, month, day)
  days * 86400L +
  hour.to_int64() * 3600L +
  minute.to_int64() * 60L +
  second.to_int64()
}

///|
/// Format Unix milliseconds as UTC ISO-8601 `YYYY-MM-DDTHH:MM:SS.sssZ`.
pub fn format_iso_ms(ms : Int64) -> String {
  let dt = unix_ms_to_datetime(ms)
  "\{pad_digits(dt.year, 4)}-\{pad_digits(dt.month, 2)}-\{pad_digits(dt.day, 2)}T\{pad_digits(dt.hour, 2)}:\{pad_digits(dt.minute, 2)}:\{pad_digits(dt.second, 2)}.\{pad_digits(dt.millisecond, 3)}Z"
}

///|
/// Format Unix seconds as UTC ISO-8601 `YYYY-MM-DDTHH:MM:SSZ`.
pub fn format_iso_sec(sec : Int64) -> String {
  let dt = unix_sec_to_datetime(sec)
  "\{pad_digits(dt.year, 4)}-\{pad_digits(dt.month, 2)}-\{pad_digits(dt.day, 2)}T\{pad_digits(dt.hour, 2)}:\{pad_digits(dt.minute, 2)}:\{pad_digits(dt.second, 2)}Z"
}

///|
/// Format Unix milliseconds as UTC date `YYYY-MM-DD`.
pub fn format_date_utc(ms : Int64) -> String {
  let dt = unix_ms_to_datetime(ms)
  "\{pad_digits(dt.year, 4)}-\{pad_digits(dt.month, 2)}-\{pad_digits(dt.day, 2)}"
}

///|
/// Format Unix milliseconds as UTC time `HH:MM`.
pub fn format_time_utc(ms : Int64) -> String {
  let dt = unix_ms_to_datetime(ms)
  "\{pad_digits(dt.hour, 2)}:\{pad_digits(dt.minute, 2)}"
}

///|
/// Current UTC timestamp formatted as `YYYY-MM-DDTHH:MM:SS.sssZ`.
pub fn now_iso() -> String {
  format_iso_ms(now_ms())
}

///|
/// Compute UTC weekday from Unix milliseconds (0 = Sunday, 1 = Monday, ..., 6 = Saturday).
pub fn utc_weekday(ms : Int64) -> Int32 {
  unix_ms_to_datetime(ms).weekday
}

///|
/// Compute weekday from calendar date (0 = Sunday, 1 = Monday, ..., 6 = Saturday).
pub fn utc_weekday_from_ymd(year : Int32, month : Int32, day : Int32) -> Int32 {
  let days = days_from_civil(year, month, day)
  floor_mod64(days + 4L, 7L).to_int()
}

///|
fn parse_fixed_uint(s : String, start : Int, len : Int) -> Int32? {
  if start < 0 || start + len > s.length() {
    return None
  }
  let mut acc = 0
  for i in 0..<len {
    let ch = s[start + i]
    if ch < '0' || ch > '9' {
      return None
    }
    acc = acc * 10 + (ch.to_int() - 48)
  }
  Some(acc)
}

///|
/// Parse an ISO-8601 date or timestamp (`YYYY-MM-DD`, `YYYY-MM-DDTHH:MM:SSZ`,
/// `YYYY-MM-DDTHH:MM:SS.sssZ`, `YYYY-MM-DD HH:MM:SS`, or with `±HH:MM` offset) to Unix milliseconds.
pub fn parse_iso_to_ms(raw : String) -> Int64? {
  let s = raw.trim().to_owned()
  let n = s.length()
  if n < 10 {
    return None
  }
  if s[4] != '-' || s[7] != '-' {
    return None
  }
  let year = match parse_fixed_uint(s, 0, 4) {
    Some(v) => v
    None => return None
  }
  let month = match parse_fixed_uint(s, 5, 2) {
    Some(v) => v
    None => return None
  }
  let day = match parse_fixed_uint(s, 8, 2) {
    Some(v) => v
    None => return None
  }
  if month < 1 || month > 12 || day < 1 || day > days_in_month(year, month) {
    return None
  }
  if n == 10 {
    return Some(datetime_to_unix_ms(year, month, day))
  }
  let sep = s[10]
  if sep != 'T' && sep != 't' && sep != ' ' {
    return None
  }
  if n < 16 || s[13] != ':' {
    return None
  }
  let hour = match parse_fixed_uint(s, 11, 2) {
    Some(v) => v
    None => return None
  }
  let minute = match parse_fixed_uint(s, 14, 2) {
    Some(v) => v
    None => return None
  }
  let mut pos = 16
  let mut second = 0
  if pos < n && s[pos] == ':' {
    pos += 1
    second = match parse_fixed_uint(s, pos, 2) {
      Some(v) => v
      None => return None
    }
    pos += 2
  }
  if hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 ||
    second > 59 {
    return None
  }
  let mut millis = 0
  if pos < n && s[pos] == '.' {
    pos += 1
    let mut digits = 0
    let mut scale = 100
    while pos < n && s[pos] >= '0' && s[pos] <= '9' {
      let d = s[pos].to_int() - 48
      if scale > 0 {
        millis += d * scale
        scale = scale / 10
      }
      digits += 1
      pos += 1
    }
    if digits == 0 {
      return None
    }
  }
  let mut tz_offset_ms = 0L
  if pos < n {
    let tz = s[pos]
    if tz == 'Z' || tz == 'z' {
      if pos + 1 != n {
        return None
      }
    } else if tz == '+' || tz == '-' {
      let sign = if tz == '+' { 1L } else { -1L }
      pos += 1
      let tz_h = match parse_fixed_uint(s, pos, 2) {
        Some(v) => v
        None => return None
      }
      pos += 2
      let mut tz_m = 0
      if pos < n {
        if s[pos] == ':' {
          pos += 1
        }
        tz_m = match parse_fixed_uint(s, pos, 2) {
          Some(v) => v
          None => return None
        }
        pos += 2
      }
      if pos != n || tz_h > 23 || tz_m > 59 {
        return None
      }
      tz_offset_ms = sign *
        (tz_h.to_int64() * 3600L + tz_m.to_int64() * 60L) *
        1000L
    } else {
      return None
    }
  }
  Some(
    datetime_to_unix_ms(
      year,
      month,
      day,
      hour~,
      minute~,
      second~,
      millisecond=millis,
    ) -
    tz_offset_ms,
  )
}

///|
/// Parse an ISO-8601 date or timestamp to Unix seconds.
pub fn parse_iso_to_sec(raw : String) -> Int64? {
  match parse_iso_to_ms(raw) {
    Some(ms) => Some(floor_div64(ms, 1000L))
    None => None
  }
}
