///|
/// View password hashing and constant-time verification via OpenSSL `EVP_PBE_scrypt` + `CRYPTO_memcmp`.
/// 100% byte-for-byte compatible with legacy Node.js `src/src/lib/view-password.ts`:
///   - `crypto.scryptSync(pw.trim(), salt, 32)` -> N=16384, r=8, p=1, maxmem=32MiB, keylen=32
///   - Random 16-byte salt from OpenSSL `RAND_bytes`
///   - Stored in `sys_settings` under key `view_password_hash` as `<saltHex>:<hashHex>`

///|
pub const SCRYPT_N : Int64 = 16384L

///|
pub const SCRYPT_R : Int64 = 8L

///|
pub const SCRYPT_P : Int64 = 1L

///|
pub const SCRYPT_MAXMEM : Int64 = 33_554_432L // 32 MiB (Node.js default)

///|
pub const SCRYPT_KEYLEN : Int32 = 32

///|
pub const SCRYPT_SALT_LEN : Int32 = 16

///|
extern "c" fn native_rand_bytes_ffi(len : Int32) -> Bytes = "payslip_native_rand_bytes"

///|
#borrow(pass, salt)
extern "c" fn native_scrypt_ffi(
  pass : Bytes,
  pass_len : Int32,
  salt : Bytes,
  salt_len : Int32,
  n : Int64,
  r : Int64,
  p : Int64,
  maxmem : Int64,
  keylen : Int32,
) -> Bytes = "payslip_native_scrypt"

///|
#borrow(a, b)
extern "c" fn native_memcmp_ffi(
  a : Bytes,
  a_len : Int32,
  b : Bytes,
  b_len : Int32,
) -> Int32 = "payslip_native_memcmp"

///|
#borrow(path_cstr)
extern "c" fn native_file_size_ffi(path_cstr : Bytes) -> Int64 = "payslip_native_file_size"

///|
#borrow(path_cstr)
extern "c" fn native_file_mtime_ms_ffi(path_cstr : Bytes) -> Int64 = "payslip_native_file_mtime_ms"

///|
#borrow(path_cstr)
extern "c" fn native_unlink_ffi(path_cstr : Bytes) -> Int32 = "payslip_native_unlink"

///|
#borrow(src_cstr, dst_cstr)
extern "c" fn native_copy_and_fsync_ffi(
  src_cstr : Bytes,
  dst_cstr : Bytes,
) -> Int32 = "payslip_native_copy_and_fsync"

///|
extern "c" fn native_local_ymdhms_ffi() -> Bytes = "payslip_native_local_ymdhms"

///|
extern "c" fn native_local_hour_ffi() -> Int32 = "payslip_native_local_hour"

///|
extern "c" fn native_local_ymd_ffi() -> Bytes = "payslip_native_local_ymd"

///|
fn c_str(s : String) -> Bytes {
  let encoded = @utf8.encode(s)
  let out : Array[Byte] = Array::make(encoded.length() + 1, b'\x00')
  for i in 0..<encoded.length() {
    out[i] = encoded[i]
  }
  Bytes::from_array(out)
}

///|
/// Derive a scrypt key using OpenSSL `EVP_PBE_scrypt` with Node.js default parameters (N=16384, r=8, p=1).
pub fn scrypt_derive(
  password : String,
  salt : Bytes,
  keylen~ : Int32 = SCRYPT_KEYLEN,
) -> Bytes? {
  if keylen <= 0 || keylen > 1024 {
    return None
  }
  let pass_bytes = @utf8.encode(password)
  let out = native_scrypt_ffi(
    pass_bytes,
    pass_bytes.length(),
    salt,
    salt.length(),
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    SCRYPT_MAXMEM,
    keylen,
  )
  if out.length() != keylen {
    None
  } else {
    Some(out)
  }
}

///|
/// Constant-time comparison via OpenSSL `CRYPTO_memcmp`.
pub fn scrypt_timing_safe_eq(a : Bytes, b : Bytes) -> Bool {
  native_memcmp_ffi(a, a.length(), b, b.length()) == 1
}

///|
/// Hash a plaintext password with a specific salt into `<saltHex>:<hashHex>` (used for deterministic vector tests).
pub fn hash_view_password_with_salt(
  plain : String,
  salt : Bytes,
) -> String? {
  let pw = plain.trim().to_owned()
  if pw == "" {
    return None
  }
  match scrypt_derive(pw, salt, keylen=SCRYPT_KEYLEN) {
    Some(hash) =>
      Some("\{@plugin_kit.bytes_to_hex(salt)}:\{@plugin_kit.bytes_to_hex(hash)}")
    None => None
  }
}

///|
/// Generate a random 16-byte salt and hash a plaintext password into `<saltHex>:<hashHex>`.
/// Returns `None` if `plain.trim()` is empty.
pub fn hash_view_password(plain : String) -> String? raise @plugin_kit.ApiFail {
  let pw = plain.trim().to_owned()
  if pw == "" {
    return None
  }
  let salt = native_rand_bytes_ffi(SCRYPT_SALT_LEN)
  if salt.length() != SCRYPT_SALT_LEN {
    raise @plugin_kit.Internal("OpenSSL RAND_bytes failed")
  }
  match hash_view_password_with_salt(pw, salt) {
    Some(h) => Some(h)
    None => raise @plugin_kit.Internal("OpenSSL EVP_PBE_scrypt failed")
  }
}

///|
/// Verify a plaintext password against a stored `<saltHex>:<hashHex>` string.
/// Matches original Node.js `verifyViewPassword`:
/// - `stored == None` or not containing `:` -> returns `true` (protection disabled)
/// - empty trimmed plaintext -> returns `false`
/// - derives with `expected.length()` and compares via `CRYPTO_memcmp`.
pub fn verify_view_password_hash(
  stored : String?,
  plain : String?,
) -> Bool {
  let s = match stored {
    Some(v) if v.contains(":") => v
    _ => return true
  }
  let pw = match plain {
    Some(p) => p.trim().to_owned()
    None => return false
  }
  if pw == "" {
    return false
  }
  match s.find(":") {
    None => true
    Some(idx) => {
      let salt_hex = s[:idx].to_owned()
      let hash_hex = s[idx + 1:].to_owned()
      let salt = match @plugin_kit.hex_to_bytes(salt_hex) {
        Some(b) => b
        None => return false
      }
      let expected = match @plugin_kit.hex_to_bytes(hash_hex) {
        Some(b) if b.length() > 0 => b
        _ => return false
      }
      match scrypt_derive(pw, salt, keylen=expected.length()) {
        Some(actual) => scrypt_timing_safe_eq(expected, actual)
        None => false
      }
    }
  }
}

///|
pub fn native_file_size(path : String) -> Int64 {
  native_file_size_ffi(c_str(path))
}

///|
pub fn native_file_mtime_ms(path : String) -> Int64 {
  native_file_mtime_ms_ffi(c_str(path))
}

///|
pub fn native_unlink(path : String) -> Bool {
  native_unlink_ffi(c_str(path)) == 1
}

///|
pub fn native_copy_and_fsync(src : String, dst : String) -> Bool {
  native_copy_and_fsync_ffi(c_str(src), c_str(dst)) == 1
}

///|
pub fn native_local_ymdhms() -> String {
  let b = native_local_ymdhms_ffi()
  @utf8.decode(b) catch { _ => "19700101-000000" }
}

///|
pub fn native_local_hour() -> Int32 {
  native_local_hour_ffi()
}

///|
pub fn native_local_ymd() -> String {
  let b = native_local_ymd_ffi()
  @utf8.decode(b) catch { _ => "1970-01-01" }
}
