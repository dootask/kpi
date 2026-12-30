///|
pub const APP_VERSION : String = "0.2.3"

///|
pub const MAX_EXPORT_BYTES : Int = 10 * 1024 * 1024

///|
pub const EXPORT_TTL_MS : Int64 = 60_000L

///|
pub const SSE_TOKEN_TTL_MS : Int64 = 60_000L

///|
pub const AUTH_CACHE_TTL_MS : Int64 = 60_000L

///|
pub(all) suberror ApiFail {
  BadRequest(String, String)
  Unauthorized(String)
  Forbidden(String)
  NotFound(String)
  Conflict(String, String, Json?)
  PayloadTooLarge(String)
  InternalError(String)
}

///|
pub(all) struct UserContext {
  userid : Int32
  nickname : String
  userimg : String
  is_admin : Bool
  token : String
}

///|
pub fn UserContext::to_json(self : UserContext) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["userimg"] = Json::string(self.userimg)
  obj["is_admin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
pub(all) struct FieldDef {
  id : String
  table_id : String
  name : String
  field_type : String
  config : Json
  width : Int32
  sort_order : Int32
  is_primary : Bool
}

///|
pub fn FieldDef::to_json(self : FieldDef) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["table_id"] = Json::string(self.table_id)
  obj["name"] = Json::string(self.name)
  obj["type"] = Json::string(self.field_type)
  obj["config"] = self.config
  obj["width"] = Json::number(self.width.to_double())
  obj["sort_order"] = Json::number(self.sort_order.to_double())
  obj["is_primary"] = Json::boolean(self.is_primary)
  Json::object(obj)
}

///|
pub(all) struct RecordItem {
  id : String
  table_id : String
  cells : Map[String, Json]
  computed : Map[String, Json]
  linked_task_id : Int32
  version : Int32
  sort_order : Int32
  created_by : Int32
  updated_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn RecordItem::to_json(self : RecordItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["table_id"] = Json::string(self.table_id)
  obj["cells"] = Json::object(self.cells)
  obj["computed"] = Json::object(self.computed)
  obj["linked_task_id"] = Json::number(self.linked_task_id.to_double())
  obj["version"] = Json::number(self.version.to_double())
  obj["sort_order"] = Json::number(self.sort_order.to_double())
  obj["created_by"] = Json::number(self.created_by.to_double())
  obj["updated_by"] = Json::number(self.updated_by.to_double())
  obj["created_at"] = Json::string(self.created_at)
  obj["updated_at"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct TableSummary {
  id : String
  workbook_id : String
  name : String
  record_count : Int32
  sort_order : Int32
}

///|
pub fn TableSummary::to_json(self : TableSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["workbook_id"] = Json::string(self.workbook_id)
  obj["name"] = Json::string(self.name)
  obj["record_count"] = Json::number(self.record_count.to_double())
  obj["sort_order"] = Json::number(self.sort_order.to_double())
  Json::object(obj)
}

///|
pub(all) struct TableInfo {
  id : String
  workbook_id : String
  name : String
  views : Json
  format_rules : Json
  sort_order : Int32
  created_at : String
  updated_at : String
}

///|
pub fn TableInfo::to_json(self : TableInfo) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["workbook_id"] = Json::string(self.workbook_id)
  obj["name"] = Json::string(self.name)
  obj["views"] = self.views
  obj["format_rules"] = self.format_rules
  obj["sort_order"] = Json::number(self.sort_order.to_double())
  obj["created_at"] = Json::string(self.created_at)
  obj["updated_at"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
pub(all) struct ShareRecord {
  id : String
  table_id : String
  token : String
  enabled : Bool
  password_hash : String
  expires_at : String
  view_id : String
  allow_export : Bool
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn ShareRecord::to_config_json(self : ShareRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["enabled"] = Json::boolean(self.enabled)
  obj["token"] = Json::string(self.token)
  obj["has_password"] = Json::boolean(self.password_hash != "")
  obj["expires_at"] = Json::string(self.expires_at)
  obj["view_id"] = Json::string(self.view_id)
  obj["allow_export"] = Json::boolean(self.allow_export)
  let share_path = if self.token != "" {
    "/apps/tables/s/\{self.token}"
  } else {
    ""
  }
  obj["share_path"] = Json::string(share_path)
  Json::object(obj)
}

///|
pub fn empty_share_config_json() -> Json {
  let obj : Map[String, Json] = Map([])
  obj["enabled"] = Json::boolean(false)
  obj["token"] = Json::string("")
  obj["has_password"] = Json::boolean(false)
  obj["expires_at"] = Json::string("")
  obj["view_id"] = Json::string("")
  obj["allow_export"] = Json::boolean(true)
  obj["share_path"] = Json::string("")
  Json::object(obj)
}

///|
pub(all) struct WorkbookInfo {
  id : String
  name : String
  icon : String
  description : String
  created_by : Int32
  created_at : String
  updated_at : String
  tables : Array[TableSummary]
}

///|
pub fn WorkbookInfo::to_json(self : WorkbookInfo) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["icon"] = Json::string(self.icon)
  obj["description"] = Json::string(self.description)
  obj["created_by"] = Json::number(self.created_by.to_double())
  obj["created_at"] = Json::string(self.created_at)
  obj["updated_at"] = Json::string(self.updated_at)
  let t_arr : Array[Json] = []
  for t in self.tables {
    t_arr.push(t.to_json())
  }
  obj["tables"] = Json::array(t_arr)
  Json::object(obj)
}

///|
pub(all) struct TemplateMeta {
  id : String
  name : String
  name_en : String
  description : String
  description_en : String
  icon : String
  field_count : Int32
  formula_count : Int32
  sample_rows : Int32
}

///|
pub fn TemplateMeta::to_json(self : TemplateMeta) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["name"] = Json::string(self.name)
  obj["name_en"] = Json::string(self.name_en)
  obj["description"] = Json::string(self.description)
  obj["description_en"] = Json::string(self.description_en)
  obj["icon"] = Json::string(self.icon)
  obj["field_count"] = Json::number(self.field_count.to_double())
  obj["formula_count"] = Json::number(self.formula_count.to_double())
  obj["sample_rows"] = Json::number(self.sample_rows.to_double())
  Json::object(obj)
}

///|
pub(all) struct AppConfig {
  db_path : String
  static_dir : String
  dootask_server : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
  dev_bypass_auth : Bool
}

///|
pub fn AppConfig::default() -> AppConfig {
  {
    db_path: "./data/tables.db",
    static_dir: "/app/public",
    dootask_server: "http://nginx",
    admin_user_ids: [],
    skip_seed: false,
    dev_bypass_auth: false,
  }
}

///|
pub fn parse_admin_ids(raw : String) -> Array[Int32] {
  let out : Array[Int32] = []
  for part in raw.split(",") {
    let trimmed = part.trim().to_owned()
    if trimmed != "" {
      let parsed = @string.parse_int(trimmed) catch { _ => continue }
      out.push(parsed)
    }
  }
  out
}

///|
pub fn api_fail_to_string(err : ApiFail) -> String {
  match err {
    BadRequest(c, m) => "BadRequest(\{c}): \{m}"
    Unauthorized(m) => "Unauthorized: \{m}"
    Forbidden(m) => "Forbidden: \{m}"
    NotFound(m) => "NotFound: \{m}"
    Conflict(c, m, _) => "Conflict(\{c}): \{m}"
    PayloadTooLarge(m) => "PayloadTooLarge: \{m}"
    InternalError(m) => "InternalError: \{m}"
  }
}

///|
pub fn is_valid_field_type(t : String) -> Bool {
  match t {
    "text"
    | "number"
    | "select"
    | "multi_select"
    | "date"
    | "checkbox"
    | "member"
    | "url"
    | "task"
    | "formula"
    | "image" => true
    _ => false
  }
}

///|
/// Monotonic counter for unique IDs & tokens within a process.
priv struct IdGen {
  mut seq : Int64
}

///|
let global_id_gen : IdGen = { seq: 1L }

///|
fn hex_char(n : Int) -> Char {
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
fn u64_to_hex(v : UInt64, min_digits : Int) -> String {
  let chars : Array[Char] = []
  let mut x = v
  while x > 0UL || chars.length() < min_digits {
    chars.push(hex_char((x & 0xFUL).to_int()))
    x = x >> 4
  }
  let buf = StringBuilder()
  let mut i = chars.length() - 1
  while i >= 0 {
    buf.write_char(chars[i])
    i -= 1
  }
  buf.to_string()
}

///|
/// SplitMix64 mixing function for non-sequential hex IDs and tokens.
fn splitmix64(x0 : UInt64) -> UInt64 {
  let mut z = x0 + 0x9e3779b97f4a7c15UL
  z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9UL
  z = (z ^ (z >> 27)) * 0x94d049bb133111ebUL
  z ^ (z >> 31)
}

///|
pub fn generate_id(prefix : String) -> String {
  let seq = global_id_gen.seq
  global_id_gen.seq = seq + 1L
  let now = @async.now()
  let h = splitmix64(
    now.reinterpret_as_uint64() ^ (seq.reinterpret_as_uint64() * 0x517cc1b727220a95UL),
  )
  let short_hex = u64_to_hex(h & 0xFFFFFFFFFFFFUL, 12)
  "\{prefix}_\{short_hex}"
}

///|
pub fn generate_token() -> String {
  let seq = global_id_gen.seq
  global_id_gen.seq = seq + 1L
  let now = @async.now()
  let a = splitmix64(
    now.reinterpret_as_uint64() ^ (seq.reinterpret_as_uint64() * 0x9e3779b97f4a7c15UL),
  )
  let b = splitmix64(a ^ (seq.reinterpret_as_uint64() + 0x6a09e667f3bcc908UL))
  u64_to_hex(a, 16) + u64_to_hex(b, 16)
}

///|
/// Parse a JSON object string into a `Map[String, Json]`, falling back to empty map.
pub fn parse_json_object(raw : String) -> Map[String, Json] {
  let parsed = @json.parse(raw) catch { _ => return Map([]) }
  match parsed {
    Object(m) => m
    _ => Map([])
  }
}

///|
/// Parse a JSON string with a fallback value.
pub fn parse_json_or(raw : String, fallback : Json) -> Json {
  @json.parse(raw) catch { _ => fallback }
}

///|
/// Build success envelope `{ "ok": true, "data": payload }`.
pub fn ok_envelope(data : Json) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["ok"] = Json::boolean(true)
  obj["data"] = data
  Json::object(obj)
}

///|
/// Build error envelope `{ "ok": false, "error": { "code": ..., "message": ... } }`.
pub fn err_envelope(
  code : String,
  message : String,
  extra? : Map[String, Json],
) -> Json {
  let err_obj : Map[String, Json] = Map([])
  err_obj["code"] = Json::string(code)
  err_obj["message"] = Json::string(message)
  if extra is Some(m) {
    for k, v in m {
      err_obj[k] = v
    }
  }
  let obj : Map[String, Json] = Map([])
  obj["ok"] = Json::boolean(false)
  obj["error"] = Json::object(err_obj)
  Json::object(obj)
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
/// Decode standard or URL-safe base64 (ignoring ASCII whitespace).
pub fn decode_base64(input : String) -> Bytes? {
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
  // Handle unpadded base64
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
/// Percent-decode a URL query or path component.
pub fn url_decode(s : String) -> String {
  let bytes : Array[Byte] = []
  let len = s.length()
  let mut i = 0
  while i < len {
    let ch = s[i]
    if ch == '+' {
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
    } else {
      // Encode UTF-16 code unit via UTF-8 if ASCII else fallback
      if ch.to_int() < 128 {
        bytes.push(ch.to_int().to_byte())
      } else {
        let single = s[i:i + 1].to_owned()
        for b in @utf8.encode(single) {
          bytes.push(b)
        }
      }
      i += 1
    }
  }
  @utf8.decode(Bytes::from_array(bytes)) catch { _ => s }
}

///|
/// Split a request path into `(pathname, query_map)`.
pub fn split_path_query(raw_path : String) -> (String, Map[String, String]) {
  let query : Map[String, String] = Map([])
  match raw_path.find("?") {
    None => (raw_path, query)
    Some(idx) => {
      let pathname = raw_path[:idx].to_owned()
      let qs = raw_path[idx + 1:].to_owned()
      for pair in qs.split("&") {
        let p = pair.to_owned()
        if p == "" {
          continue
        }
        match p.find("=") {
          Some(eq) => {
            let k = url_decode(p[:eq].to_owned())
            let v = url_decode(p[eq + 1:].to_owned())
            query[k] = v
          }
          None => query[url_decode(p)] = ""
        }
      }
      (pathname, query)
    }
  }
}

///|
/// Sanitize a filename for Content-Disposition header.
pub fn sanitize_filename(name : String) -> String {
  let buf = StringBuilder()
  for i in 0..<name.length() {
    let ch = name[i]
    if ch == '"' || ch == '\\' || ch == '\r' || ch == '\n' || ch == '/' {
      buf.write_char('_')
    } else {
      buf.write_char(ch.to_int().unsafe_to_char())
    }
  }
  let res = buf.to_string().trim().to_owned()
  if res == "" {
    "export.xlsx"
  } else {
    res
  }
}

///|
fn rotr32(x : UInt, n : Int) -> UInt {
  (x >> n) | (x << (32 - n))
}

///|
fn u32_to_hex8(v : UInt) -> String {
  let buf = StringBuilder()
  let mut shift = 28
  while shift >= 0 {
    buf.write_char(hex_char(((v >> shift) & 0xFU).reinterpret_as_int()))
    shift -= 4
  }
  buf.to_string()
}

///|
/// Pure MoonBit SHA-256 hex digest over UTF-8 encoding of `input`.
pub fn sha256_hex(input : String) -> String {
  let k : Array[UInt] = [
    0x428a2f98U, 0x71374491U, 0xb5c0fbcfU, 0xe9b5dba5U, 0x3956c25bU, 0x59f111f1U,
    0x923f82a4U, 0xab1c5ed5U, 0xd807aa98U, 0x12835b01U, 0x243185beU, 0x550c7dc3U,
    0x72be5d74U, 0x80deb1feU, 0x9bdc06a7U, 0xc19bf174U, 0xe49b69c1U, 0xefbe4786U,
    0x0fc19dc6U, 0x240ca1ccU, 0x2de92c6fU, 0x4a7484aaU, 0x5cb0a9dcU, 0x76f988daU,
    0x983e5152U, 0xa831c66dU, 0xb00327c8U, 0xbf597fc7U, 0xc6e00bf3U, 0xd5a79147U,
    0x06ca6351U, 0x14292967U, 0x27b70a85U, 0x2e1b2138U, 0x4d2c6dfcU, 0x53380d13U,
    0x650a7354U, 0x766a0abbU, 0x81c2c92eU, 0x92722c85U, 0xa2bfe8a1U, 0xa81a664bU,
    0xc24b8b70U, 0xc76c51a3U, 0xd192e819U, 0xd6990624U, 0xf40e3585U, 0x106aa070U,
    0x19a4c116U, 0x1e376c08U, 0x2748774cU, 0x34b0bcb5U, 0x391c0cb3U, 0x4ed8aa4aU,
    0x5b9cca4fU, 0x682e6ff3U, 0x748f82eeU, 0x78a5636fU, 0x84c87814U, 0x8cc70208U,
    0x90befffaU, 0xa4506cebU, 0xbef9a3f7U, 0xc67178f2U,
  ]
  let raw = @utf8.encode(input)
  let msg : Array[Byte] = []
  for b in raw {
    msg.push(b)
  }
  let bit_len : UInt64 = raw.length().to_uint64() * 8UL
  msg.push(b'\x80')
  while (msg.length() + 8) % 64 != 0 {
    msg.push(b'\x00')
  }
  let mut shift = 56
  while shift >= 0 {
    msg.push(((bit_len >> shift) & 0xFFUL).to_byte())
    shift -= 8
  }

  let mut h0 : UInt = 0x6a09e667U
  let mut h1 : UInt = 0xbb67ae85U
  let mut h2 : UInt = 0x3c6ef372U
  let mut h3 : UInt = 0xa54ff53aU
  let mut h4 : UInt = 0x510e527fU
  let mut h5 : UInt = 0x9b05688cU
  let mut h6 : UInt = 0x1f83d9abU
  let mut h7 : UInt = 0x5be0cd19U

  let w : Array[UInt] = Array::make(64, 0U)
  let mut offset = 0
  while offset < msg.length() {
    for i in 0..<16 {
      let idx = offset + i * 4
      let b0 = msg[idx].to_uint()
      let b1 = msg[idx + 1].to_uint()
      let b2 = msg[idx + 2].to_uint()
      let b3 = msg[idx + 3].to_uint()
      w[i] = (b0 << 24) | (b1 << 16) | (b2 << 8) | b3
    }
    for i in 16..<64 {
      let s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >> 3)
      let s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >> 10)
      w[i] = w[i - 16] + s0 + w[i - 7] + s1
    }
    let mut a = h0
    let mut b = h1
    let mut c = h2
    let mut d = h3
    let mut e = h4
    let mut f = h5
    let mut g = h6
    let mut h = h7
    for i in 0..<64 {
      let s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)
      let ch = (e & f) ^ ((e ^ 0xFFFFFFFFU) & g)
      let temp1 = h + s1 + ch + k[i] + w[i]
      let s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)
      let maj = (a & b) ^ (a & c) ^ (b & c)
      let temp2 = s0 + maj
      h = g
      g = f
      f = e
      e = d + temp1
      d = c
      c = b
      b = a
      a = temp1 + temp2
    }
    h0 = h0 + a
    h1 = h1 + b
    h2 = h2 + c
    h3 = h3 + d
    h4 = h4 + e
    h5 = h5 + f
    h6 = h6 + g
    h7 = h7 + h
    offset += 64
  }

  u32_to_hex8(h0) +
  u32_to_hex8(h1) +
  u32_to_hex8(h2) +
  u32_to_hex8(h3) +
  u32_to_hex8(h4) +
  u32_to_hex8(h5) +
  u32_to_hex8(h6) +
  u32_to_hex8(h7)
}

///|
/// Constant-time string comparison to avoid timing leaks on password hashes.
pub fn constant_time_eq(a : String, b : String) -> Bool {
  let len_a = a.length()
  let len_b = b.length()
  let mut diff = len_a ^ len_b
  let max_len = if len_a > len_b { len_a } else { len_b }
  for i in 0..<max_len {
    let ca = if i < len_a { a[i].to_int() } else { 0 }
    let cb = if i < len_b { b[i].to_int() } else { 0 }
    diff = diff | (ca ^ cb)
  }
  diff == 0
}

///|
/// Hash a public-share password with a per-password random salt.
pub fn hash_share_password(password : String) -> String {
  let salt = generate_token()[:16].to_owned()
  let digest = sha256_hex("\{salt}:\{password}")
  "sha256$\{salt}$\{digest}"
}

///|
/// Verify a candidate password against a stored `sha256$<salt>$<digest>` hash.
pub fn verify_share_password(stored_hash : String, candidate : String) -> Bool {
  let parts : Array[String] = []
  for part in stored_hash.split("$") {
    parts.push(part.to_owned())
  }
  if parts.length() != 3 || parts[0] != "sha256" {
    return false
  }
  let expected = sha256_hex("\{parts[1]}:\{candidate}")
  constant_time_eq(parts[2], expected)
}

///|
/// Normalize an `image` cell value to `Array<{ url, path?, name? }>`.
/// Accepts a single URL string, array of URL strings, single image object, or array of image objects.
pub fn normalize_image_cell(raw : Json) -> Json {
  let out : Array[Json] = []
  let push_item = (item : Json) => match item {
    String(s) => {
      let trimmed = s.trim().to_owned()
      if trimmed != "" {
        let obj : Map[String, Json] = Map([])
        obj["url"] = Json::string(trimmed)
        out.push(Json::object(obj))
      }
    }
    Object(m) => {
      let raw_url = match m.get("url") {
        Some(String(s)) => s.trim().to_owned()
        _ => ""
      }
      let raw_path = match m.get("path") {
        Some(String(s)) => s.trim().to_owned()
        _ => ""
      }
      let raw_name = match m.get("name") {
        Some(String(s)) => s.trim().to_owned()
        _ => ""
      }
      let url = if raw_url != "" { raw_url } else { raw_path }
      if url != "" {
        let obj : Map[String, Json] = Map([])
        obj["url"] = Json::string(url)
        if raw_path != "" {
          obj["path"] = Json::string(raw_path)
        }
        if raw_name != "" {
          obj["name"] = Json::string(raw_name)
        }
        out.push(Json::object(obj))
      }
    }
    _ => ()
  }
  match raw {
    Array(items) =>
      for item in items {
        push_item(item)
      }
    String(_) | Object(_) => push_item(raw)
    _ => ()
  }
  Json::array(out)
}
