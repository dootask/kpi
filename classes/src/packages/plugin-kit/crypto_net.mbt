///|
fn rotr32(x : UInt, n : Int) -> UInt {
  (x >> n) | (x << (32 - n))
}

///|
fn rotl32(x : UInt, n : Int) -> UInt {
  (x << n) | (x >> (32 - n))
}

///|
fn append_u32_be(out : Array[Byte], v : UInt) -> Unit {
  out.push(((v >> 24) & 0xFFU).to_byte())
  out.push(((v >> 16) & 0xFFU).to_byte())
  out.push(((v >> 8) & 0xFFU).to_byte())
  out.push((v & 0xFFU).to_byte())
}

///|
/// Pure MoonBit FIPS 180-4 SHA-256 digest (returns 32 raw bytes).
pub fn sha256(data : Bytes) -> Bytes {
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
  let msg : Array[Byte] = []
  for b in data {
    msg.push(b)
  }
  let bit_len : UInt64 = data.length().to_uint64() * 8UL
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
      w[i] = (msg[idx].to_uint() << 24) |
        (msg[idx + 1].to_uint() << 16) |
        (msg[idx + 2].to_uint() << 8) |
        msg[idx + 3].to_uint()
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

  let out : Array[Byte] = []
  append_u32_be(out, h0)
  append_u32_be(out, h1)
  append_u32_be(out, h2)
  append_u32_be(out, h3)
  append_u32_be(out, h4)
  append_u32_be(out, h5)
  append_u32_be(out, h6)
  append_u32_be(out, h7)
  Bytes::from_array(out)
}

///|
/// SHA-256 digest formatted as 64 lowercase hexadecimal characters.
pub fn sha256_hex(data : Bytes) -> String {
  bytes_to_hex(sha256(data))
}

///|
/// Pure MoonBit FIPS 180-4 SHA-1 digest (returns 20 raw bytes).
pub fn sha1(data : Bytes) -> Bytes {
  let msg : Array[Byte] = []
  for b in data {
    msg.push(b)
  }
  let bit_len : UInt64 = data.length().to_uint64() * 8UL
  msg.push(b'\x80')
  while (msg.length() + 8) % 64 != 0 {
    msg.push(b'\x00')
  }
  let mut shift = 56
  while shift >= 0 {
    msg.push(((bit_len >> shift) & 0xFFUL).to_byte())
    shift -= 8
  }

  let mut h0 : UInt = 0x67452301U
  let mut h1 : UInt = 0xEFCDAB89U
  let mut h2 : UInt = 0x98BADCFEU
  let mut h3 : UInt = 0x10325476U
  let mut h4 : UInt = 0xC3D2E1F0U

  let w : Array[UInt] = Array::make(80, 0U)
  let mut offset = 0
  while offset < msg.length() {
    for i in 0..<16 {
      let idx = offset + i * 4
      w[i] = (msg[idx].to_uint() << 24) |
        (msg[idx + 1].to_uint() << 16) |
        (msg[idx + 2].to_uint() << 8) |
        msg[idx + 3].to_uint()
    }
    for i in 16..<80 {
      w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
    }
    let mut a = h0
    let mut b = h1
    let mut c = h2
    let mut d = h3
    let mut e = h4
    for i in 0..<80 {
      let (f, k) = if i < 20 {
        ((b & c) | ((b ^ 0xFFFFFFFFU) & d), 0x5A827999U)
      } else if i < 40 {
        (b ^ c ^ d, 0x6ED9EBA1U)
      } else if i < 60 {
        ((b & c) | (b & d) | (c & d), 0x8F1BBCDCU)
      } else {
        (b ^ c ^ d, 0xCA62C1D6U)
      }
      let temp = rotl32(a, 5) + f + e + k + w[i]
      e = d
      d = c
      c = rotl32(b, 30)
      b = a
      a = temp
    }
    h0 = h0 + a
    h1 = h1 + b
    h2 = h2 + c
    h3 = h3 + d
    h4 = h4 + e
    offset += 64
  }

  let out : Array[Byte] = []
  append_u32_be(out, h0)
  append_u32_be(out, h1)
  append_u32_be(out, h2)
  append_u32_be(out, h3)
  append_u32_be(out, h4)
  Bytes::from_array(out)
}

///|
/// SHA-1 digest formatted as 40 lowercase hexadecimal characters.
pub fn sha1_hex(data : Bytes) -> String {
  bytes_to_hex(sha1(data))
}

///|
fn hmac_with(
  hash_fn : (Bytes) -> Bytes,
  block_size : Int,
  key : Bytes,
  msg : Bytes,
) -> Bytes {
  let k_bytes = if key.length() > block_size { hash_fn(key) } else { key }
  let key_block : Array[Byte] = Array::make(block_size, b'\x00')
  for i in 0..<k_bytes.length() {
    key_block[i] = k_bytes[i]
  }
  let inner : Array[Byte] = Array::make(block_size + msg.length(), b'\x00')
  for i in 0..<block_size {
    inner[i] = (key_block[i].to_int() ^ 0x36).to_byte()
  }
  for i in 0..<msg.length() {
    inner[block_size + i] = msg[i]
  }
  let inner_hash = hash_fn(Bytes::from_array(inner))

  let outer : Array[Byte] = Array::make(
    block_size + inner_hash.length(),
    b'\x00',
  )
  for i in 0..<block_size {
    outer[i] = (key_block[i].to_int() ^ 0x5C).to_byte()
  }
  for i in 0..<inner_hash.length() {
    outer[block_size + i] = inner_hash[i]
  }
  hash_fn(Bytes::from_array(outer))
}

///|
/// RFC 2104 HMAC-SHA256 (returns 32 raw bytes).
pub fn hmac_sha256(key : Bytes, msg : Bytes) -> Bytes {
  hmac_with(sha256, 64, key, msg)
}

///|
/// RFC 2104 HMAC-SHA256 formatted as 64 lowercase hexadecimal characters.
pub fn hmac_sha256_hex(key : Bytes, msg : Bytes) -> String {
  bytes_to_hex(hmac_sha256(key, msg))
}

///|
/// RFC 2104 HMAC-SHA1 (returns 20 raw bytes).
pub fn hmac_sha1(key : Bytes, msg : Bytes) -> Bytes {
  hmac_with(sha1, 64, key, msg)
}

///|
/// RFC 2104 HMAC-SHA1 formatted as 40 lowercase hexadecimal characters.
pub fn hmac_sha1_hex(key : Bytes, msg : Bytes) -> String {
  bytes_to_hex(hmac_sha1(key, msg))
}

///|
/// Constant-time equality comparison for `Bytes` to prevent timing side-channel leaks.
pub fn constant_time_eq_bytes(a : Bytes, b : Bytes) -> Bool {
  let len_a = a.length()
  let len_b = b.length()
  let mut diff = len_a ^ len_b
  let max_len = if len_a > len_b { len_a } else { len_b }
  for i in 0..<max_len {
    let ba = if i < len_a { a[i].to_int() } else { 0 }
    let bb = if i < len_b { b[i].to_int() } else { 0 }
    diff = diff | (ba ^ bb)
  }
  diff == 0
}

///|
/// Constant-time equality comparison for `String` to prevent timing side-channel leaks.
pub fn constant_time_eq_str(a : String, b : String) -> Bool {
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
fn base32_val(c : UInt16) -> Int {
  if c >= 'A' && c <= 'Z' {
    c.to_int() - 65
  } else if c >= 'a' && c <= 'z' {
    c.to_int() - 97
  } else if c >= '2' && c <= '7' {
    c.to_int() - 50 + 26
  } else {
    -1
  }
}

///|
/// Decode an RFC 4648 Base32 string (case-insensitive, ignoring spaces/hyphens/whitespace, optional `=` padding).
pub fn base32_decode(input : String) -> Bytes? {
  let out : Array[Byte] = []
  let mut buffer : Int = 0
  let mut bits : Int = 0
  let mut seen_pad = false
  for i in 0..<input.length() {
    let ch = input[i]
    if ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n' || ch == '-' {
      continue
    }
    if ch == '=' {
      seen_pad = true
      continue
    }
    if seen_pad {
      return None
    }
    let v = base32_val(ch)
    if v < 0 {
      return None
    }
    buffer = (buffer << 5) | v
    bits += 5
    if bits >= 8 {
      bits -= 8
      out.push(((buffer >> bits) & 0xFF).to_byte())
    }
  }
  Some(Bytes::from_array(out))
}

///|
/// Generate an RFC 6238 / RFC 4226 TOTP code (HMAC-SHA1) for `unix_sec`.
pub fn totp_generate(
  secret_base32 : String,
  unix_sec : Int64,
  step~ : Int64 = 30L,
  digits~ : Int = 6,
) -> String? {
  if step <= 0L || unix_sec < 0L || digits < 1 || digits > 9 {
    return None
  }
  let key = match base32_decode(secret_base32) {
    Some(k) if k.length() > 0 => k
    _ => return None
  }
  let counter = (unix_sec / step).reinterpret_as_uint64()
  let counter_bytes : Array[Byte] = Array::make(8, b'\x00')
  for i in 0..<8 {
    let shift = (7 - i) * 8
    counter_bytes[i] = ((counter >> shift) & 0xFFUL).to_byte()
  }
  let mac = hmac_sha1(key, Bytes::from_array(counter_bytes))
  if mac.length() < 20 {
    return None
  }
  let offset = mac[19].to_int() & 0x0F
  let bin_code : UInt = ((mac[offset].to_uint() & 0x7FU) << 24) |
    (mac[offset + 1].to_uint() << 16) |
    (mac[offset + 2].to_uint() << 8) |
    mac[offset + 3].to_uint()
  let mut modulus : UInt = 1U
  for _ in 0..<digits {
    modulus = modulus * 10U
  }
  let otp = (bin_code % modulus).reinterpret_as_int()
  Some(pad_digits(otp, digits))
}

///|
/// Verify a TOTP code against `secret_base32` with `±window` time-step tolerance using constant-time comparison.
pub fn totp_verify(
  secret_base32 : String,
  code : String,
  unix_sec : Int64,
  step~ : Int64 = 30L,
  digits~ : Int = 6,
  window~ : Int = 1,
) -> Bool {
  let trimmed = code.trim().to_owned()
  if trimmed.length() != digits || step <= 0L || window < 0 {
    return false
  }
  let mut matched = false
  let mut delta = -window
  while delta <= window {
    let candidate_sec = unix_sec + delta.to_int64() * step
    if candidate_sec >= 0L {
      if totp_generate(secret_base32, candidate_sec, step~, digits~)
        is Some(expected) {
        if constant_time_eq_str(trimmed, expected) {
          matched = true
        }
      }
    }
    delta += 1
  }
  matched
}

///|
fn parse_ipv4_part(part : String) -> UInt64? {
  if part == "" {
    return None
  }
  if part.has_prefix("0x") || part.has_prefix("0X") {
    let hex_str = part[2:].to_owned()
    if hex_str == "" || hex_str.length() > 8 {
      return None
    }
    let mut acc : UInt64 = 0UL
    for i in 0..<hex_str.length() {
      let nib = hex_nibble(hex_str[i])
      if nib < 0 {
        return None
      }
      acc = (acc << 4) | nib.to_uint64()
    }
    return Some(acc)
  }
  if part.length() > 1 && part[0] == '0' {
    // Octal IPv4 segment
    if part.length() > 12 {
      return None
    }
    let mut acc : UInt64 = 0UL
    for i in 0..<part.length() {
      let ch = part[i]
      if ch < '0' || ch > '7' {
        return None
      }
      acc = (acc << 3) | (ch.to_int() - 48).to_uint64()
    }
    return Some(acc)
  }
  // Decimal IPv4 segment
  if part.length() > 10 {
    return None
  }
  let mut acc : UInt64 = 0UL
  for i in 0..<part.length() {
    let ch = part[i]
    if ch < '0' || ch > '9' {
      return None
    }
    acc = acc * 10UL + (ch.to_int() - 48).to_uint64()
  }
  Some(acc)
}

///|
/// Parse an IPv4 address (dotted decimal, octal, hex, or shorthand integer forms) into `(a, b, c, d)`.
fn parse_ipv4(host : String) -> (Int, Int, Int, Int)? {
  let parts : Array[String] = []
  for seg in host.split(".") {
    parts.push(seg.to_owned())
  }
  let n = parts.length()
  if n == 0 || n > 4 {
    return None
  }
  let vals : Array[UInt64] = []
  for p in parts {
    match parse_ipv4_part(p) {
      Some(v) => vals.push(v)
      None => return None
    }
  }
  let ip_u32 : UInt64 = match n {
    1 => {
      if vals[0] > 0xFFFFFFFFUL {
        return None
      }
      vals[0]
    }
    2 => {
      if vals[0] > 0xFFUL || vals[1] > 0xFFFFFFUL {
        return None
      }
      (vals[0] << 24) | vals[1]
    }
    3 => {
      if vals[0] > 0xFFUL || vals[1] > 0xFFUL || vals[2] > 0xFFFFUL {
        return None
      }
      (vals[0] << 24) | (vals[1] << 16) | vals[2]
    }
    4 => {
      if vals[0] > 0xFFUL ||
        vals[1] > 0xFFUL ||
        vals[2] > 0xFFUL ||
        vals[3] > 0xFFUL {
        return None
      }
      (vals[0] << 24) | (vals[1] << 16) | (vals[2] << 8) | vals[3]
    }
    _ => return None
  }
  Some(
    (
      ((ip_u32 >> 24) & 0xFFUL).to_int(),
      ((ip_u32 >> 16) & 0xFFUL).to_int(),
      ((ip_u32 >> 8) & 0xFFUL).to_int(),
      (ip_u32 & 0xFFUL).to_int(),
    ),
  )
}

///|
fn parse_hex_u16(s : String) -> Int? {
  if s == "" || s.length() > 4 {
    return None
  }
  let mut acc = 0
  for i in 0..<s.length() {
    let nib = hex_nibble(s[i])
    if nib < 0 {
      return None
    }
    acc = (acc << 4) | nib
  }
  Some(acc)
}

///|
fn parse_ipv6_half(half : String) -> Array[Int]? {
  if half == "" {
    return Some([])
  }
  let out : Array[Int] = []
  let segs : Array[String] = []
  for s in half.split(":") {
    segs.push(s.to_owned())
  }
  for idx, seg in segs {
    if seg.contains(".") {
      // Embedded IPv4 only allowed in final segment
      if idx != segs.length() - 1 {
        return None
      }
      match parse_ipv4(seg) {
        Some((a, b, c, d)) => {
          out.push((a << 8) | b)
          out.push((c << 8) | d)
        }
        None => return None
      }
    } else {
      match parse_hex_u16(seg) {
        Some(v) => out.push(v)
        None => return None
      }
    }
  }
  Some(out)
}

///|
/// Parse an IPv6 address (with optional `::` compression and embedded IPv4 tail) into 8 x 16-bit groups.
fn parse_ipv6(raw_host : String) -> Array[Int]? {
  // Strip zone ID (e.g. fe80::1%eth0)
  let host = match raw_host.find("%") {
    Some(idx) => raw_host[:idx].to_owned()
    None => raw_host
  }
  if !host.contains(":") {
    return None
  }
  match host.find("::") {
    None =>
      match parse_ipv6_half(host) {
        Some(groups) if groups.length() == 8 => Some(groups)
        _ => None
      }
    Some(idx) => {
      let left_str = host[:idx].to_owned()
      let right_str = host[idx + 2:].to_owned()
      // Only one `::` allowed
      if right_str.contains("::") {
        return None
      }
      let left = match parse_ipv6_half(left_str) {
        Some(g) => g
        None => return None
      }
      let right = match parse_ipv6_half(right_str) {
        Some(g) => g
        None => return None
      }
      if left.length() + right.length() > 8 {
        return None
      }
      let missing = 8 - left.length() - right.length()
      let groups : Array[Int] = []
      for g in left {
        groups.push(g)
      }
      for _ in 0..<missing {
        groups.push(0)
      }
      for g in right {
        groups.push(g)
      }
      Some(groups)
    }
  }
}

///|
fn is_cloud_metadata_ipv4(a : Int, b : Int, c : Int, d : Int) -> Bool {
  (a == 169 && b == 254 && c == 169 && d == 254) || // AWS / GCP / Azure IMDS
  (a == 169 && b == 254 && c == 170 && d == 2) || // AWS ECS task metadata
  (a == 100 && b == 100 && c == 100 && d == 200) // Alibaba Cloud metadata
}

///|
fn is_private_ipv4(a : Int, b : Int, _c : Int, _d : Int) -> Bool {
  a == 0 || // 0.0.0.0/8
  a == 10 || // 10.0.0.0/8
  a == 127 || // 127.0.0.0/8
  (a == 169 && b == 254) || // 169.254.0.0/16 (link-local)
  (a == 172 && b >= 16 && b <= 31) || // 172.16.0.0/12
  (a == 192 && b == 168) // 192.168.0.0/16
}

///|
fn extract_ipv4_from_ipv6(g : Array[Int]) -> (Int, Int, Int, Int)? {
  // Check IPv4-mapped IPv6 `::ffff:a.b.c.d` (0:0:0:0:0:ffff:xxxx:yyyy)
  if g.length() == 8 &&
    g[0] == 0 &&
    g[1] == 0 &&
    g[2] == 0 &&
    g[3] == 0 &&
    g[4] == 0 &&
    g[5] == 0xFFFF {
    return Some(
      (
        (g[6] >> 8) & 0xFF,
        g[6] & 0xFF,
        (g[7] >> 8) & 0xFF,
        g[7] & 0xFF,
      ),
    )
  }
  None
}

///|
fn is_cloud_metadata_ipv6(g : Array[Int]) -> Bool {
  // AWS IPv6 IMDS: fd00:ec2::254
  if g.length() == 8 &&
    g[0] == 0xFD00 &&
    g[1] == 0x0EC2 &&
    g[2] == 0 &&
    g[3] == 0 &&
    g[4] == 0 &&
    g[5] == 0 &&
    g[6] == 0 &&
    g[7] == 0x0254 {
    return true
  }
  match extract_ipv4_from_ipv6(g) {
    Some((a, b, c, d)) => is_cloud_metadata_ipv4(a, b, c, d)
    None => false
  }
}

///|
fn is_private_ipv6(g : Array[Int]) -> Bool {
  if g.length() != 8 {
    return true
  }
  // :: (unspecified) or ::1 (loopback)
  let all_zero_prefix = g[0] == 0 &&
    g[1] == 0 &&
    g[2] == 0 &&
    g[3] == 0 &&
    g[4] == 0 &&
    g[5] == 0 &&
    g[6] == 0
  if all_zero_prefix && (g[7] == 0 || g[7] == 1) {
    return true
  }
  // fc00::/7 (Unique Local Addresses: fc00:: - fdff::)
  if (g[0] & 0xFE00) == 0xFC00 {
    return true
  }
  // fe80::/10 (Link-Local Addresses: fe80:: - febf::)
  if (g[0] & 0xFFC0) == 0xFE80 {
    return true
  }
  match extract_ipv4_from_ipv6(g) {
    Some((a, b, c, d)) => is_private_ipv4(a, b, c, d)
    None => false
  }
}

///|
fn extract_url_host(url : String) -> String raise ApiFail {
  let trimmed = url.trim().to_owned()
  if trimmed == "" {
    raise BadRequest("SSRF_BLOCKED", "URL cannot be empty")
  }
  for ch in trimmed {
    let code = ch.to_int()
    if code <= 0x20 || code == 0x7F {
      raise BadRequest(
        "SSRF_BLOCKED",
        "URL contains invalid control or whitespace characters",
      )
    }
  }
  let rest = if trimmed.length() >= 8 &&
    trimmed[:8].to_owned().to_lower() == "https://" {
    trimmed[8:].to_owned()
  } else if trimmed.length() >= 7 &&
    trimmed[:7].to_owned().to_lower() == "http://" {
    trimmed[7:].to_owned()
  } else {
    raise BadRequest("SSRF_BLOCKED", "Only http:// and https:// URLs are allowed")
  }

  // Extract authority before first '/', '?', or '#'
  let mut auth_end = rest.length()
  for i in 0..<rest.length() {
    let ch = rest[i]
    if ch == '/' || ch == '?' || ch == '#' {
      auth_end = i
      break
    }
  }
  let mut authority = rest[:auth_end].to_owned()
  if authority == "" {
    raise BadRequest("SSRF_BLOCKED", "URL is missing a hostname")
  }

  // Strip optional userinfo (`user:pass@host`)
  let mut last_at = -1
  for i in 0..<authority.length() {
    if authority[i] == '@' {
      last_at = i
    }
  }
  if last_at >= 0 {
    authority = authority[last_at + 1:].to_owned()
  }
  if authority == "" {
    raise BadRequest("SSRF_BLOCKED", "URL is missing a hostname")
  }

  // Extract host from bracketed IPv6 or host[:port]
  let host = if authority[0] == '[' {
    match authority.find("]") {
      None => raise BadRequest("SSRF_BLOCKED", "Malformed IPv6 host in URL")
      Some(close_idx) => {
        let ipv6_host = authority[1:close_idx].to_owned()
        let after = authority[close_idx + 1:].to_owned()
        if after != "" && !after.has_prefix(":") {
          raise BadRequest(
            "SSRF_BLOCKED",
            "Invalid characters after IPv6 literal",
          )
        }
        ipv6_host
      }
    }
  } else {
    match authority.find(":") {
      Some(colon) => authority[:colon].to_owned()
      None => authority
    }
  }

  let mut clean = host.to_lower()
  while clean.has_suffix(".") {
    clean = clean[:clean.length() - 1].to_owned()
  }
  if clean == "" {
    raise BadRequest("SSRF_BLOCKED", "URL is missing a hostname")
  }
  clean
}

///|
/// Validate an outbound URL against SSRF attacks.
///
/// - Only allows `http://` and `https://`.
/// - Always blocks cloud metadata endpoints (`169.254.169.254`, `169.254.170.2`,
///   `100.100.100.200`, `metadata.google.internal`, `fd00:ec2::254`, plus IPv4-mapped/integer encodings).
/// - When `block_private=true`, also blocks `localhost`, `127.0.0.0/8`, `0.0.0.0/8`,
///   `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`.
#warnings("-result_error_return")
pub fn check_ssrf_url(
  url : String,
  block_private~ : Bool = false,
) -> Result[String, ApiFail] {
  let trimmed = url.trim().to_owned()
  let host = extract_url_host(trimmed) catch { e => return Err(e) }

  // Always block cloud metadata hostnames
  if host == "metadata.google.internal" ||
    host == "metadata.goog" ||
    host.has_suffix(".metadata.google.internal") {
    return Err(
      BadRequest(
        "SSRF_BLOCKED",
        "Cloud metadata hostname '\{host}' is blocked",
      ),
    )
  }

  // Check IPv6 literal
  if host.contains(":") {
    match parse_ipv6(host) {
      None =>
        return Err(
          BadRequest("SSRF_BLOCKED", "Invalid IPv6 address '\{host}'"),
        )
      Some(groups) => {
        if is_cloud_metadata_ipv6(groups) {
          return Err(
            BadRequest(
              "SSRF_BLOCKED",
              "Cloud metadata IPv6 address '\{host}' is blocked",
            ),
          )
        }
        if block_private && is_private_ipv6(groups) {
          return Err(
            BadRequest(
              "SSRF_BLOCKED",
              "Private/loopback IPv6 address '\{host}' is blocked",
            ),
          )
        }
        return Ok(trimmed)
      }
    }
  }

  // Check IPv4 literal (including decimal, octal, hex, and integer encodings)
  if parse_ipv4(host) is Some((a, b, c, d)) {
    if is_cloud_metadata_ipv4(a, b, c, d) {
      return Err(
        BadRequest(
          "SSRF_BLOCKED",
          "Cloud metadata IPv4 address '\{a}.\{b}.\{c}.\{d}' is blocked",
        ),
      )
    }
    if block_private && is_private_ipv4(a, b, c, d) {
      return Err(
        BadRequest(
          "SSRF_BLOCKED",
          "Private/loopback IPv4 address '\{a}.\{b}.\{c}.\{d}' is blocked",
        ),
      )
    }
    return Ok(trimmed)
  }

  // Check private/local hostnames when block_private is enabled
  if block_private {
    if host == "localhost" ||
      host.has_suffix(".localhost") ||
      host.has_suffix(".local") {
      return Err(
        BadRequest("SSRF_BLOCKED", "Local hostname '\{host}' is blocked"),
      )
    }
  }

  Ok(trimmed)
}
