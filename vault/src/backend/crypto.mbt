///|
/// Server-side AES-256-GCM encryption & HKDF-SHA256 master key derivation via OpenSSL libcrypto C FFI.
/// 100% byte-for-byte compatible with Vault 0.1.0 Node.js `crypto.ts`.

///|
const ENVELOPE_PREFIX : String = "v1"

///|
const IV_LENGTH : Int32 = 12

///|
const TAG_LENGTH : Int32 = 16

///|
const HKDF_SALT : String = "dootask-vault-v1-salt"

///|
const HKDF_INFO : String = "aes-256-gcm-master-key"

///|
extern "c" fn native_rand_bytes_ffi(len : Int32) -> Bytes = "vault_native_rand_bytes"

///|
#borrow(key, iv, aad, plaintext)
extern "c" fn native_aes_256_gcm_encrypt_ffi(
  key : Bytes,
  key_len : Int32,
  iv : Bytes,
  iv_len : Int32,
  aad : Bytes,
  aad_len : Int32,
  plaintext : Bytes,
  pt_len : Int32,
) -> Bytes = "vault_native_aes_256_gcm_encrypt"

///|
#borrow(key, iv, aad, tag, ciphertext)
extern "c" fn native_aes_256_gcm_decrypt_ffi(
  key : Bytes,
  key_len : Int32,
  iv : Bytes,
  iv_len : Int32,
  aad : Bytes,
  aad_len : Int32,
  tag : Bytes,
  tag_len : Int32,
  ciphertext : Bytes,
  ct_len : Int32,
) -> Bytes = "vault_native_aes_256_gcm_decrypt"

///|
#borrow(key, msg)
extern "c" fn native_hmac_sha512_ffi(
  key : Bytes,
  key_len : Int32,
  msg : Bytes,
  msg_len : Int32,
) -> Bytes = "vault_native_hmac_sha512"

///|
#borrow(path_cstr)
extern "c" fn native_read_file_ffi(path_cstr : Bytes) -> Bytes = "vault_native_read_file"

///|
#borrow(path_cstr, content)
extern "c" fn native_write_file_0600_ffi(
  path_cstr : Bytes,
  content : Bytes,
  content_len : Int32,
) -> Int32 = "vault_native_write_file_0600"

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
fn slice_bytes(src : Bytes, start : Int, len : Int) -> Bytes {
  if len <= 0 || start < 0 || start + len > src.length() {
    return Bytes::make(0, b'\x00')
  }
  let out : Array[Byte] = Array::make(len, b'\x00')
  for i in 0..<len {
    out[i] = src[start + i]
  }
  Bytes::from_array(out)
}

///|
/// Cryptographically secure random bytes via OpenSSL `RAND_bytes`.
pub fn rand_bytes_sync(len : Int32) -> Bytes raise @plugin_kit.ApiFail {
  let res = native_rand_bytes_ffi(len)
  if res.length() != len {
    raise @plugin_kit.Internal("OpenSSL RAND_bytes failed")
  }
  res
}

///|
/// Cryptographically secure lowercase hex string of `byte_len` random bytes.
pub fn random_hex_sync(byte_len : Int32) -> String {
  let res = native_rand_bytes_ffi(byte_len)
  @plugin_kit.bytes_to_hex(res)
}

///|
/// RFC 5869 HKDF-SHA256 deriving a 32-byte key.
/// Matches Node.js `crypto.hkdfSync('sha256', ikm, salt, info, 32)` byte-for-byte.
pub fn hkdf_sha256_32(ikm : Bytes, salt : Bytes, info : Bytes) -> Bytes {
  // Extract: PRK = HMAC-SHA256(salt, ikm)
  let prk = @plugin_kit.hmac_sha256(salt, ikm)
  // Expand (L=32 == HashLen=32 -> single block T(1) = HMAC-SHA256(PRK, info || 0x01))
  let info_block : Array[Byte] = Array::make(info.length() + 1, b'\x00')
  for i in 0..<info.length() {
    info_block[i] = info[i]
  }
  info_block[info.length()] = b'\x01'
  @plugin_kit.hmac_sha256(prk, Bytes::from_array(info_block))
}

///|
/// Derive the 32-byte Vault AES-256-GCM master key from `raw_source` string.
pub fn derive_master_key(raw_source : String) -> Bytes {
  hkdf_sha256_32(
    @utf8.encode(raw_source),
    @utf8.encode(HKDF_SALT),
    @utf8.encode(HKDF_INFO),
  )
}

///|
pub struct VaultCrypto {
  derived_key : Bytes
  key_source : String
}

///|
/// Initialize `VaultCrypto` from an explicit raw master key string (env or test).
pub fn VaultCrypto::from_raw_key(
  raw_source : String,
  source~ : String = "env",
) -> VaultCrypto {
  { derived_key: derive_master_key(raw_source), key_source: source }
}

///|
/// Resolve master key matching `0.1.0` priority:
/// 1. `master_key_env` (trimmed length >= 16) -> source = "env"
/// 2. `master_key_file` (existing file trimmed length >= 32, else generate 48 random bytes base64url + mode 0600) -> source = "file"
pub fn VaultCrypto::init(
  master_key_env : String,
  master_key_file : String,
) -> VaultCrypto raise @plugin_kit.ApiFail {
  let trimmed_env = master_key_env.trim().to_owned()
  if trimmed_env.length() >= 16 {
    return VaultCrypto::from_raw_key(trimmed_env, source="env")
  }
  let path_c = c_str(master_key_file)
  let existing_bytes = native_read_file_ffi(path_c)
  if existing_bytes.length() > 0 {
    let existing_str = (@utf8.decode(existing_bytes) catch { _ => "" })
      .trim()
      .to_owned()
    if existing_str.length() >= 32 {
      return VaultCrypto::from_raw_key(existing_str, source="file")
    }
  }
  let rand48 = rand_bytes_sync(48)
  let generated = @plugin_kit.base64_encode_url(rand48)
  let content = @utf8.encode("\{generated}\n")
  let ok = native_write_file_0600_ffi(path_c, content, content.length())
  if ok == 0 {
    raise @plugin_kit.Internal(
      "Failed to persist generated master key file at \{master_key_file}",
    )
  }
  VaultCrypto::from_raw_key(generated, source="file")
}

///|
/// Encrypt plaintext UTF-8 string using AES-256-GCM with random 12-byte IV and optional AAD.
/// Output envelope format (100% compatible with 0.1.0): `v1:<b64(iv)>:<b64(tag)>:<b64(ciphertext)>`.
pub fn VaultCrypto::encrypt_secret(
  self : VaultCrypto,
  plaintext : String,
  aad~ : String = "",
) -> String raise @plugin_kit.ApiFail {
  let iv = rand_bytes_sync(IV_LENGTH)
  self.encrypt_secret_with_iv(plaintext, iv, aad~)
}

///|
/// Encrypt plaintext with a caller-supplied 12-byte IV (used internally & for deterministic vector tests).
pub fn VaultCrypto::encrypt_secret_with_iv(
  self : VaultCrypto,
  plaintext : String,
  iv : Bytes,
  aad~ : String = "",
) -> String raise @plugin_kit.ApiFail {
  if iv.length() != IV_LENGTH {
    raise @plugin_kit.Internal("Invalid IV length")
  }
  let pt_bytes = @utf8.encode(plaintext)
  let aad_bytes = @utf8.encode(aad)
  let res = native_aes_256_gcm_encrypt_ffi(
    self.derived_key,
    self.derived_key.length(),
    iv,
    iv.length(),
    aad_bytes,
    aad_bytes.length(),
    pt_bytes,
    pt_bytes.length(),
  )
  if res.length() < 1 + TAG_LENGTH || res[0] != b'\x01' {
    raise @plugin_kit.Internal("AES-256-GCM encryption failed")
  }
  let tag = slice_bytes(res, 1, TAG_LENGTH)
  let ct = slice_bytes(res, 1 + TAG_LENGTH, res.length() - 1 - TAG_LENGTH)
  let iv_b64 = @plugin_kit.base64_encode(iv)
  let tag_b64 = @plugin_kit.base64_encode(tag)
  let ct_b64 = @plugin_kit.base64_encode(ct)
  "\{ENVELOPE_PREFIX}:\{iv_b64}:\{tag_b64}:\{ct_b64}"
}

///|
/// Decrypt `v1:<b64(iv)>:<b64(tag)>:<b64(ciphertext)>` envelope using AES-256-GCM and optional AAD.
/// Fails immediately on envelope corruption, tampered ciphertext, tampered AuthTag, or wrong AAD.
pub fn VaultCrypto::decrypt_secret(
  self : VaultCrypto,
  envelope : String,
  aad~ : String = "",
) -> String raise @plugin_kit.ApiFail {
  let parts : Array[String] = []
  for seg in envelope.split(":") {
    parts.push(seg.to_owned())
  }
  if parts.length() != 4 || parts[0] != ENVELOPE_PREFIX {
    raise @plugin_kit.Internal("Invalid ciphertext envelope")
  }
  let iv = match @plugin_kit.base64_decode(parts[1]) {
    Some(b) if b.length() == IV_LENGTH => b
    _ => raise @plugin_kit.Internal("Malformed ciphertext IV")
  }
  let tag = match @plugin_kit.base64_decode(parts[2]) {
    Some(b) if b.length() == TAG_LENGTH => b
    _ => raise @plugin_kit.Internal("Malformed ciphertext AuthTag")
  }
  let ct = if parts[3] == "" {
    Bytes::make(0, b'\x00')
  } else {
    match @plugin_kit.base64_decode(parts[3]) {
      Some(b) => b
      None => raise @plugin_kit.Internal("Malformed ciphertext payload")
    }
  }
  let aad_bytes = @utf8.encode(aad)
  let res = native_aes_256_gcm_decrypt_ffi(
    self.derived_key,
    self.derived_key.length(),
    iv,
    iv.length(),
    aad_bytes,
    aad_bytes.length(),
    tag,
    tag.length(),
    ct,
    ct.length(),
  )
  if res.length() < 1 || res[0] != b'\x01' {
    raise @plugin_kit.Internal("AES-256-GCM authentication failed")
  }
  let pt_bytes = slice_bytes(res, 1, res.length() - 1)
  @utf8.decode(pt_bytes) catch {
    _ => raise @plugin_kit.Internal("Decrypted payload is not valid UTF-8")
  }
}

///|
/// Encrypt a structured `SecretPayload` bound to `cred:<item_id>` AAD.
pub fn VaultCrypto::encrypt_payload(
  self : VaultCrypto,
  payload : SecretPayload,
  item_id : String,
) -> String raise @plugin_kit.ApiFail {
  let json_str = payload.to_json().stringify()
  self.encrypt_secret(json_str, aad="cred:\{item_id}")
}

///|
/// Decrypt a structured `SecretPayload` bound to `cred:<item_id>` AAD.
pub fn VaultCrypto::decrypt_payload(
  self : VaultCrypto,
  envelope : String,
  item_id : String,
) -> SecretPayload raise @plugin_kit.ApiFail {
  let json_str = self.decrypt_secret(envelope, aad="cred:\{item_id}")
  let parsed = @json.parse(json_str) catch {
    _ => raise @plugin_kit.Internal("Corrupted decrypted secret payload JSON")
  }
  SecretPayload::from_json(parsed)
}

///|
/// HMAC-SHA512 via OpenSSL libcrypto (used by TOTP when algorithm=SHA512).
pub fn hmac_sha512(key : Bytes, msg : Bytes) -> Bytes {
  native_hmac_sha512_ffi(key, key.length(), msg, msg.length())
}

///|
fn rand_uint32_bounded(max : Int32) -> Int32 raise @plugin_kit.ApiFail {
  if max <= 1 {
    return 0
  }
  let max_u = max.reinterpret_as_uint()
  let limit = 0xFFFF_FFFFU - (0xFFFF_FFFFU % max_u)
  while true {
    let b = rand_bytes_sync(4)
    let v : UInt = (b[0].to_uint() << 24) |
      (b[1].to_uint() << 16) |
      (b[2].to_uint() << 8) |
      b[3].to_uint()
    if v < limit {
      return (v % max_u).reinterpret_as_int()
    }
  }
  0
}

///|
/// Generate a cryptographically strong random password using OpenSSL CSPRNG.
pub fn generate_strong_password(
  length~ : Int32 = 20,
  uppercase~ : Bool = true,
  lowercase~ : Bool = true,
  numbers~ : Bool = true,
  symbols~ : Bool = true,
) -> String raise @plugin_kit.ApiFail {
  let len = if length < 8 { 8 } else if length > 64 { 64 } else { length }
  let pools : Array[String] = []
  if uppercase {
    pools.push("ABCDEFGHJKLMNPQRSTUVWXYZ")
  }
  if lowercase {
    pools.push("abcdefghijkmnopqrstuvwxyz")
  }
  if numbers {
    pools.push("23456789")
  }
  if symbols {
    pools.push("!@#$%^&*()-_=+[]{}")
  }
  if pools.is_empty() {
    pools.push("abcdefghijkmnopqrstuvwxyz23456789")
  }
  let all_buf = StringBuilder()
  for p in pools {
    all_buf.write_string(p)
  }
  let all_chars = all_buf.to_string()
  let chars : Array[UInt16] = []
  for pool in pools {
    if chars.length() < len {
      let idx = rand_uint32_bounded(pool.length())
      chars.push(pool[idx])
    }
  }
  while chars.length() < len {
    let idx = rand_uint32_bounded(all_chars.length())
    chars.push(all_chars[idx])
  }
  let mut i = chars.length() - 1
  while i > 0 {
    let j = rand_uint32_bounded(i + 1)
    let tmp = chars[i]
    chars[i] = chars[j]
    chars[j] = tmp
    i -= 1
  }
  let out = StringBuilder()
  for ch in chars {
    out.write_char(ch.to_int().unsafe_to_char())
  }
  out.to_string()
}
