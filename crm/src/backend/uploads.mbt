///|
/// Upload validation (via plugin_kit upload_guard), UUID storage, magic-byte image sniffing,
/// PNG/WebP alpha transparency detection, and attachment sanitization.

///|
pub fn is_valid_stored_name(name : String) -> Bool {
  let len = name.length()
  if len < 32 || len > 36 {
    return false
  }
  for i in 0..<len {
    let c = name[i]
    let ok = (c >= '0' && c <= '9') ||
      (c >= 'a' && c <= 'f') ||
      (c >= 'A' && c <= 'F') ||
      c == '-'
    if !ok {
      return false
    }
  }
  true
}

///|
pub async fn generate_uuid_v4() -> String noraise {
  let raw = @plugin_kit.random_bytes(16)
  let bytes : Array[Byte] = Array::make(16, b'\x00')
  for i in 0..<16 {
    bytes[i] = raw[i]
  }
  // Set version 4 and RFC 4122 variant bits
  bytes[6] = ((bytes[6].to_int() & 0x0F) | 0x40).to_byte()
  bytes[8] = ((bytes[8].to_int() & 0x3F) | 0x80).to_byte()
  let hex = @plugin_kit.bytes_to_hex(Bytes::from_array(bytes))
  "\{hex[:8]}-\{hex[8:12]}-\{hex[12:16]}-\{hex[16:20]}-\{hex[20:32]}"
}

///|
/// Sniff safe raster image types from file header magic bytes.
/// Never returns SVG (prevents stored XSS via inline SVG).
pub fn sniff_image_type(buf : Bytes) -> String? {
  if buf.length() >= 8 &&
    buf[0] == b'\x89' &&
    buf[1] == b'\x50' &&
    buf[2] == b'\x4E' &&
    buf[3] == b'\x47' &&
    buf[4] == b'\x0D' &&
    buf[5] == b'\x0A' &&
    buf[6] == b'\x1A' &&
    buf[7] == b'\x0A' {
    return Some("image/png")
  }
  if buf.length() >= 3 &&
    buf[0] == b'\xFF' &&
    buf[1] == b'\xD8' &&
    buf[2] == b'\xFF' {
    return Some("image/jpeg")
  }
  if buf.length() >= 6 &&
    buf[0] == b'G' &&
    buf[1] == b'I' &&
    buf[2] == b'F' &&
    buf[3] == b'8' &&
    (buf[4] == b'7' || buf[4] == b'9') &&
    buf[5] == b'a' {
    return Some("image/gif")
  }
  if buf.length() >= 12 &&
    buf[0] == b'R' &&
    buf[1] == b'I' &&
    buf[2] == b'F' &&
    buf[3] == b'F' &&
    buf[8] == b'W' &&
    buf[9] == b'E' &&
    buf[10] == b'B' &&
    buf[11] == b'P' {
    return Some("image/webp")
  }
  None
}

///|
/// Lightweight header inspection for alpha channel / transparency in PNG & WebP.
pub fn detect_image_transparency(buf : Bytes) -> Bool {
  // PNG: signature (8) + IHDR length (4) + "IHDR" (4) + width(4) + height(4) + bit_depth(1) + color_type(1)
  if buf.length() >= 26 &&
    buf[0] == b'\x89' &&
    buf[1] == b'\x50' &&
    buf[2] == b'\x4E' &&
    buf[3] == b'\x47' {
    let color_type = buf[25].to_int()
    // Color type 4 (grayscale+alpha) or 6 (RGBA)
    if color_type == 4 || color_type == 6 {
      return true
    }
    // Check for tRNS chunk in first 4KB (palette/keyed transparency)
    let limit = if buf.length() < 4096 { buf.length() } else { 4096 }
    let mut i = 8
    while i + 8 <= limit {
      let chunk_len = (buf[i].to_int() << 24) |
        (buf[i + 1].to_int() << 16) |
        (buf[i + 2].to_int() << 8) |
        buf[i + 3].to_int()
      if buf[i + 4] == b't' &&
        buf[i + 5] == b'R' &&
        buf[i + 6] == b'N' &&
        buf[i + 7] == b'S' {
        return true
      }
      if buf[i + 4] == b'I' &&
        buf[i + 5] == b'D' &&
        buf[i + 6] == b'A' &&
        buf[i + 7] == b'T' {
        break
      }
      if chunk_len < 0 {
        break
      }
      i = i + 12 + chunk_len
    }
    return false
  }
  // WebP: RIFF....WEBP followed by VP8X (alpha bit 0x10 at byte 20) or VP8L (alpha bit at byte 24)
  if buf.length() >= 21 &&
    buf[0] == b'R' &&
    buf[1] == b'I' &&
    buf[2] == b'F' &&
    buf[3] == b'F' &&
    buf[8] == b'W' &&
    buf[9] == b'E' &&
    buf[10] == b'B' &&
    buf[11] == b'P' {
    if buf[12] == b'V' &&
      buf[13] == b'P' &&
      buf[14] == b'8' &&
      buf[15] == b'X' {
      return (buf[20].to_int() & 0x10) != 0
    }
    if buf.length() >= 25 &&
      buf[12] == b'V' &&
      buf[13] == b'P' &&
      buf[14] == b'8' &&
      buf[15] == b'L' &&
      buf[20] == b'\x2F' {
      // VP8L bitstream header: bit 28 (bit 4 of byte 24) indicates alpha_is_used
      return (buf[24].to_int() & 0x10) != 0
    }
  }
  false
}

///|
/// Resolve a stored upload UUID to its filesystem path; returns None on invalid name.
pub fn resolve_upload_path(uploads_dir : String, name : String) -> String? {
  if !is_valid_stored_name(name) {
    return None
  }
  Some("\{uploads_dir}/\{name}")
}

///|
/// Validate and persist an uploaded file using plugin_kit's upload_guard.
pub async fn save_upload(
  uploads_dir : String,
  filename : String,
  content_type : String,
  data : Bytes,
  client_transparent~ : Bool = false,
) -> UploadResult {
  if data.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_FILE", "缺少文件")
  }
  if data.length() > MAX_UPLOAD_BYTES {
    raise @plugin_kit.BadRequest("FILE_TOO_LARGE", "文件超过 20MB 上限")
  }
  let clean_name = if filename.trim().to_owned() == "" {
    "未命名文件"
  } else {
    filename.trim().to_owned()
  }
  match
    @plugin_kit.validate_upload(
      clean_name,
      content_type,
      data,
      max_bytes=MAX_UPLOAD_BYTES,
    ) {
    Err(err) => raise err
    Ok(_) => ()
  }
  @fs.mkdir(uploads_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to create upload directory: \{@debug.to_string(e)}",
      )
  }
  let stored = generate_uuid_v4()
  let full_path = "\{uploads_dir}/\{stored}"
  @fs.write_file(full_path, data) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to write upload file: \{@debug.to_string(e)}",
      )
  }
  let sniffed = sniff_image_type(data)
  let transparent = match sniffed {
    Some(_) => client_transparent || detect_image_transparency(data)
    None => false
  }
  let final_mime = match sniffed {
    Some(m) => m
    None =>
      if content_type.trim().to_owned() == "" {
        "application/octet-stream"
      } else {
        content_type.trim().to_owned()
      }
  }
  {
    name: clean_name,
    url: "\{UPLOAD_URL_PREFIX}\{stored}",
    size: data.length(),
    mime: final_mime,
    transparent,
  }
}

///|
/// Sanitize attachments array sent from frontend: only allow URLs pointing to this plugin's
/// `/apps/crm/api/uploads/<uuid>` endpoint.
pub fn sanitize_attachments(input : Json?) -> Array[Attachment] {
  let out : Array[Attachment] = []
  match input {
    Some(Array(items)) =>
      for item in items {
        if item is Object(m) {
          let url = json_str(m, "url", "")
          if !url.has_prefix(UPLOAD_URL_PREFIX) {
            continue
          }
          let stored = url[UPLOAD_URL_PREFIX.length():].to_owned()
          if !is_valid_stored_name(stored) {
            continue
          }
          let raw_name = json_str(m, "name", "附件")
          let name = if raw_name.length() > 255 {
            raw_name[:255].to_owned()
          } else {
            raw_name
          }
          let raw_mime = json_str(m, "mime", "application/octet-stream")
          let mime = if raw_mime.length() > 128 {
            raw_mime[:128].to_owned()
          } else {
            raw_mime
          }
          let size = json_int(m, "size", 0)
          out.push({ name, url, size: if size < 0 { 0 } else { size }, mime })
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_attachments_json(raw : String?) -> Array[Attachment] {
  match raw {
    None => []
    Some(s) if s.trim().to_owned() == "" => []
    Some(s) => {
      let parsed = @json.parse(s) catch { _ => return [] }
      match parsed {
        Array(items) => {
          let out : Array[Attachment] = []
          for item in items {
            if item is Object(m) {
              out.push({
                name: json_str(m, "name", "附件"),
                url: json_str(m, "url", ""),
                size: json_int(m, "size", 0),
                mime: json_str(m, "mime", "application/octet-stream"),
              })
            }
          }
          out
        }
        _ => []
      }
    }
  }
}

///|
pub fn attachments_to_json_str(items : Array[Attachment]) -> String? {
  if items.is_empty() {
    return None
  }
  Some(Json::array(items.map(a => a.to_json())).stringify())
}
