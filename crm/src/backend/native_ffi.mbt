///|
/// C FFI wrappers for zlib (raw DEFLATE/INFLATE & CRC32), local TZ formatting,
/// file stat, and atomic rename.

///|
#borrow(data)
extern "c" fn crm_zlib_crc32_ffi(data : Bytes, len : Int32) -> UInt = "crm_zlib_crc32"

///|
#borrow(src)
extern "c" fn crm_zlib_deflate_raw_ffi(
  src : Bytes,
  src_len : Int32,
  level : Int32,
) -> Bytes = "crm_zlib_deflate_raw"

///|
#borrow(src)
extern "c" fn crm_zlib_inflate_raw_ffi(
  src : Bytes,
  src_len : Int32,
  max_out : Int32,
) -> Bytes = "crm_zlib_inflate_raw"

///|
extern "c" fn crm_local_ts_suffix_ffi(unix_sec : Int64) -> Bytes = "crm_local_ts_suffix"

///|
extern "c" fn crm_local_hm_date_ffi(unix_sec : Int64) -> Bytes = "crm_local_hm_date"

///|
#borrow(path_cstr)
extern "c" fn crm_stat_info_ffi(path_cstr : Bytes) -> Bytes = "crm_stat_info"

///|
#borrow(old_cstr, new_cstr)
extern "c" fn crm_rename_path_ffi(old_cstr : Bytes, new_cstr : Bytes) -> Int32 = "crm_rename_path"

///|
fn c_str(s : String) -> Bytes {
  let raw = @utf8.encode(s)
  let out : Array[Byte] = Array::make(raw.length() + 1, b'\x00')
  for i in 0..<raw.length() {
    out[i] = raw[i]
  }
  Bytes::from_array(out)
}

///|
pub fn zlib_crc32(data : Bytes) -> UInt {
  crm_zlib_crc32_ffi(data, data.length())
}

///|
pub fn zlib_deflate_raw(data : Bytes, level~ : Int32 = 6) -> Bytes? {
  let res = crm_zlib_deflate_raw_ffi(data, data.length(), level)
  if res.length() == 0 || res[0] != b'\x01' {
    return None
  }
  let out_len = res.length() - 1
  let out : Array[Byte] = Array::make(out_len, b'\x00')
  for i in 0..<out_len {
    out[i] = res[i + 1]
  }
  Some(Bytes::from_array(out))
}

///|
pub fn zlib_inflate_raw(
  data : Bytes,
  max_out~ : Int32 = 256 * 1024 * 1024,
) -> Bytes? {
  let res = crm_zlib_inflate_raw_ffi(data, data.length(), max_out)
  if res.length() == 0 || res[0] != b'\x01' {
    return None
  }
  let out_len = res.length() - 1
  let out : Array[Byte] = Array::make(out_len, b'\x00')
  for i in 0..<out_len {
    out[i] = res[i + 1]
  }
  Some(Bytes::from_array(out))
}

///|
pub fn local_ts_suffix(unix_sec : Int64) -> String {
  let b = crm_local_ts_suffix_ffi(unix_sec)
  @utf8.decode(b) catch { _ => "19700101-000000" }
}

///|
/// Return `(local_date_yyyy_mm_dd, local_hh_mm)` respecting container TZ.
pub fn local_date_and_hm(unix_sec : Int64) -> (String, String) {
  let b = crm_local_hm_date_ffi(unix_sec)
  let s = @utf8.decode(b) catch { _ => "1970-01-01 00:00" }
  if s.length() >= 16 {
    (s[:10].to_owned(), s[11:16].to_owned())
  } else {
    ("1970-01-01", "00:00")
  }
}

///|
/// Stat a regular file; returns `Some((size_bytes, mtime_unix_sec))` or `None`.
pub fn stat_regular_file(path : String) -> (Int64, Int64)? {
  let res = crm_stat_info_ffi(c_str(path))
  if res.length() != 16 {
    return None
  }
  let mut size : UInt64 = 0UL
  let mut mtime : UInt64 = 0UL
  for i in 0..<8 {
    size = size | (res[i].to_uint64() << (i * 8))
    mtime = mtime | (res[8 + i].to_uint64() << (i * 8))
  }
  Some((size.reinterpret_as_int64(), mtime.reinterpret_as_int64()))
}

///|
pub fn rename_path(old_path : String, new_path : String) -> Bool {
  crm_rename_path_ffi(c_str(old_path), c_str(new_path)) == 0
}
