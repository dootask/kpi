///|
/// PKZIP archive builder & extractor using raw DEFLATE/INFLATE + CRC32 via zlib FFI.
/// 100% compatible with Node `fflate` backup archives (supports STORE method 0,
/// DEFLATE method 8, UTF-8 filenames, and bit-3 data descriptors via Central Directory).

///|
pub(all) struct ZipWriteEntry {
  name : String
  data : Bytes
  compress : Bool
}

///|
fn push_u16_le(out : Array[Byte], v : UInt) -> Unit {
  out.push((v & 0xFFU).to_byte())
  out.push(((v >> 8) & 0xFFU).to_byte())
}

///|
fn push_u32_le(out : Array[Byte], v : UInt) -> Unit {
  out.push((v & 0xFFU).to_byte())
  out.push(((v >> 8) & 0xFFU).to_byte())
  out.push(((v >> 16) & 0xFFU).to_byte())
  out.push(((v >> 24) & 0xFFU).to_byte())
}

///|
fn push_bytes(out : Array[Byte], src : Bytes) -> Unit {
  for b in src {
    out.push(b)
  }
}

///|
fn read_u16_le(data : Bytes, off : Int) -> UInt {
  data[off].to_uint() | (data[off + 1].to_uint() << 8)
}

///|
fn read_u32_le(data : Bytes, off : Int) -> UInt {
  data[off].to_uint() |
  (data[off + 1].to_uint() << 8) |
  (data[off + 2].to_uint() << 16) |
  (data[off + 3].to_uint() << 24)
}

///|
fn slice_bytes(data : Bytes, start : Int, len : Int) -> Bytes {
  if len <= 0 || start < 0 || start + len > data.length() {
    return Bytes::from_array([])
  }
  let out : Array[Byte] = Array::make(len, b'\x00')
  for i in 0..<len {
    out[i] = data[start + i]
  }
  Bytes::from_array(out)
}

///|
priv struct CdRecord {
  name_bytes : Bytes
  method_id : UInt
  crc : UInt
  comp_size : UInt
  uncomp_size : UInt
  local_offset : UInt
}

///|
/// Build a standard PKZIP archive in memory.
pub fn build_zip(entries : Array[ZipWriteEntry]) -> Bytes raise @plugin_kit.ApiFail {
  let out : Array[Byte] = []
  let cd : Array[CdRecord] = []

  for entry in entries {
    let name_bytes = @utf8.encode(entry.name)
    let crc = zlib_crc32(entry.data)
    let uncomp_size = entry.data.length().reinterpret_as_uint()
    let (method_id, payload) = if entry.compress {
      match zlib_deflate_raw(entry.data, level=6) {
        Some(compressed) => (8U, compressed)
        None =>
          raise @plugin_kit.Internal(
            "Failed to deflate zip entry '\{entry.name}'",
          )
      }
    } else {
      (0U, entry.data)
    }
    let comp_size = payload.length().reinterpret_as_uint()
    let local_offset = out.length().reinterpret_as_uint()

    // Local File Header signature: PK\x03\x04
    push_u32_le(out, 0x04034B50U)
    push_u16_le(out, 20U) // version needed to extract (2.0)
    push_u16_le(out, 0x0800U) // UTF-8 filename flag
    push_u16_le(out, method_id)
    push_u16_le(out, 0U) // mod time
    push_u16_le(out, 0U) // mod date
    push_u32_le(out, crc)
    push_u32_le(out, comp_size)
    push_u32_le(out, uncomp_size)
    push_u16_le(out, name_bytes.length().reinterpret_as_uint())
    push_u16_le(out, 0U) // extra field length
    push_bytes(out, name_bytes)
    push_bytes(out, payload)

    cd.push({ name_bytes, method_id, crc, comp_size, uncomp_size, local_offset })
  }

  let cd_offset = out.length().reinterpret_as_uint()
  for rec in cd {
    // Central Directory File Header signature: PK\x01\x02
    push_u32_le(out, 0x02014B50U)
    push_u16_le(out, 20U) // version made by
    push_u16_le(out, 20U) // version needed
    push_u16_le(out, 0x0800U) // UTF-8 flag
    push_u16_le(out, rec.method_id)
    push_u16_le(out, 0U) // mod time
    push_u16_le(out, 0U) // mod date
    push_u32_le(out, rec.crc)
    push_u32_le(out, rec.comp_size)
    push_u32_le(out, rec.uncomp_size)
    push_u16_le(out, rec.name_bytes.length().reinterpret_as_uint())
    push_u16_le(out, 0U) // extra length
    push_u16_le(out, 0U) // comment length
    push_u16_le(out, 0U) // disk number start
    push_u16_le(out, 0U) // internal attrs
    push_u32_le(out, 0U) // external attrs
    push_u32_le(out, rec.local_offset)
    push_bytes(out, rec.name_bytes)
  }
  let cd_size = out.length().reinterpret_as_uint() - cd_offset

  // End of Central Directory signature: PK\x05\x06
  let count = cd.length().reinterpret_as_uint()
  push_u32_le(out, 0x06054B50U)
  push_u16_le(out, 0U) // disk number
  push_u16_le(out, 0U) // disk with CD
  push_u16_le(out, count)
  push_u16_le(out, count)
  push_u32_le(out, cd_size)
  push_u32_le(out, cd_offset)
  push_u16_le(out, 0U) // comment length

  Bytes::from_array(out)
}

///|
/// Parse a PKZIP archive (supporting STORE and DEFLATE, including streaming fflate ZIPs).
pub fn parse_zip(archive : Bytes) -> Map[String, Bytes] raise @plugin_kit.ApiFail {
  let len = archive.length()
  if len < 22 {
    raise @plugin_kit.BadRequest("INVALID_ZIP", "ZIP 归档过短或格式无效")
  }
  // Locate EOCD record (PK\x05\x06) scanning backwards up to 65557 bytes
  let min_pos = if len > 65557 { len - 65557 } else { 0 }
  let mut eocd = -1
  let mut pos = len - 22
  while pos >= min_pos {
    if read_u32_le(archive, pos) == 0x06054B50U {
      let comment_len = read_u16_le(archive, pos + 20).reinterpret_as_int()
      if pos + 22 + comment_len == len {
        eocd = pos
        break
      }
    }
    pos -= 1
  }
  if eocd < 0 {
    raise @plugin_kit.BadRequest("INVALID_ZIP", "未找到有效的 ZIP 中央目录结尾标记")
  }

  let total_entries = read_u16_le(archive, eocd + 10).reinterpret_as_int()
  let cd_size = read_u32_le(archive, eocd + 12).reinterpret_as_int()
  let cd_offset = read_u32_le(archive, eocd + 16).reinterpret_as_int()
  if cd_offset < 0 || cd_size < 0 || cd_offset + cd_size > len {
    raise @plugin_kit.BadRequest("INVALID_ZIP", "ZIP 中央目录偏移超出范围")
  }

  let files : Map[String, Bytes] = Map([])
  let mut cursor = cd_offset
  for _ in 0..<total_entries {
    if cursor + 46 > len {
      raise @plugin_kit.BadRequest("INVALID_ZIP", "ZIP 中央目录记录截断")
    }
    if read_u32_le(archive, cursor) != 0x02014B50U {
      raise @plugin_kit.BadRequest("INVALID_ZIP", "ZIP 中央目录签名无效")
    }
    let method_id = read_u16_le(archive, cursor + 10)
    let expected_crc = read_u32_le(archive, cursor + 16)
    let comp_size = read_u32_le(archive, cursor + 20).reinterpret_as_int()
    let uncomp_size = read_u32_le(archive, cursor + 24).reinterpret_as_int()
    let name_len = read_u16_le(archive, cursor + 28).reinterpret_as_int()
    let extra_len = read_u16_le(archive, cursor + 30).reinterpret_as_int()
    let comment_len = read_u16_le(archive, cursor + 32).reinterpret_as_int()
    let local_offset = read_u32_le(archive, cursor + 42).reinterpret_as_int()

    if cursor + 46 + name_len + extra_len + comment_len > len {
      raise @plugin_kit.BadRequest("INVALID_ZIP", "ZIP 中央目录项越界")
    }
    let name_bytes = slice_bytes(archive, cursor + 46, name_len)
    let name = @utf8.decode(name_bytes) catch {
      _ =>
        raise @plugin_kit.BadRequest(
          "INVALID_ZIP",
          "ZIP 文件名不是有效的 UTF-8",
        )
    }
    cursor = cursor + 46 + name_len + extra_len + comment_len

    // Skip directory entries
    if name.has_suffix("/") {
      continue
    }

    if local_offset < 0 || local_offset + 30 > len {
      raise @plugin_kit.BadRequest("INVALID_ZIP", "ZIP 本地文件头偏移越界")
    }
    if read_u32_le(archive, local_offset) != 0x04034B50U {
      raise @plugin_kit.BadRequest("INVALID_ZIP", "ZIP 本地文件头签名无效")
    }
    let l_name_len = read_u16_le(archive, local_offset + 26).reinterpret_as_int()
    let l_extra_len = read_u16_le(archive, local_offset + 28).reinterpret_as_int()
    let data_start = local_offset + 30 + l_name_len + l_extra_len
    if comp_size < 0 || data_start + comp_size > len {
      raise @plugin_kit.BadRequest("INVALID_ZIP", "ZIP 条目数据越界")
    }
    let comp_data = slice_bytes(archive, data_start, comp_size)
    let raw_data = if method_id == 0U {
      comp_data
    } else if method_id == 8U {
      let max_out = if uncomp_size > 0 && uncomp_size < 256 * 1024 * 1024 {
        uncomp_size + 4096
      } else {
        256 * 1024 * 1024
      }
      match zlib_inflate_raw(comp_data, max_out~) {
        Some(d) => d
        None =>
          raise @plugin_kit.BadRequest(
            "INVALID_ZIP",
            "解压 ZIP 条目 '\{name}' 失败",
          )
      }
    } else {
      raise @plugin_kit.BadRequest(
        "INVALID_ZIP",
        "不支持的 ZIP 压缩方式: \{method_id}",
      )
    }

    if zlib_crc32(raw_data) != expected_crc {
      raise @plugin_kit.BadRequest(
        "INVALID_ZIP",
        "ZIP 条目 '\{name}' CRC32 校验失败",
      )
    }
    files[name] = raw_data
  }

  files
}
