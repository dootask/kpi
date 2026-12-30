///|
/// Default maximum upload size: 20 MiB (`20_971_520` bytes).
pub const DEFAULT_MAX_UPLOAD_BYTES : Int = 20_971_520

///|
/// A single parsed part from a `multipart/form-data` HTTP request body.
#derive(Eq, @debug.Debug)
pub(all) struct MultipartPart {
  name : String
  filename : String?
  content_type : String
  data : Bytes
}

///|
/// Validated upload metadata returned by `validate_upload`.
#derive(Eq, @debug.Debug)
pub(all) struct ValidatedUpload {
  filename : String
  ext : String
  content_type : String
  size : Int
}

///|
fn extract_multipart_boundary(content_type : String) -> String? {
  let parts : Array[String] = []
  for seg in content_type.split(";") {
    parts.push(seg.trim().to_owned())
  }
  if parts.is_empty() {
    return None
  }
  let media = parts[0].to_lower()
  if !media.has_prefix("multipart/") {
    return None
  }
  for i in 1..<parts.length() {
    let param = parts[i]
    match param.find("=") {
      Some(eq) => {
        let k = param[:eq].to_owned().trim().to_owned().to_lower()
        if k == "boundary" {
          let mut v = param[eq + 1:].to_owned().trim().to_owned()
          if v.length() >= 2 && v[0] == '"' && v[v.length() - 1] == '"' {
            v = v[1:v.length() - 1].to_owned()
          }
          if v != "" {
            return Some(v)
          }
        }
      }
      None => ()
    }
  }
  None
}

///|
fn bytes_match_at(haystack : Bytes, offset : Int, needle : Bytes) -> Bool {
  let nlen = needle.length()
  if offset < 0 || offset + nlen > haystack.length() {
    return false
  }
  for i in 0..<nlen {
    if haystack[offset + i] != needle[i] {
      return false
    }
  }
  true
}

///|
fn bytes_find(haystack : Bytes, needle : Bytes, start : Int) -> Int? {
  let nlen = needle.length()
  let hlen = haystack.length()
  if nlen == 0 {
    return if start <= hlen { Some(start) } else { None }
  }
  if start < 0 || start + nlen > hlen {
    return None
  }
  let first = needle[0]
  let limit = hlen - nlen
  let mut i = start
  while i <= limit {
    if haystack[i] == first && bytes_match_at(haystack, i, needle) {
      return Some(i)
    }
    i += 1
  }
  None
}

///|
fn bytes_slice(data : Bytes, start : Int, end : Int) -> Bytes {
  if start >= end || start >= data.length() {
    return Bytes::from_array([])
  }
  let safe_start = if start < 0 { 0 } else { start }
  let safe_end = if end > data.length() { data.length() } else { end }
  let len = safe_end - safe_start
  let arr : Array[Byte] = Array::make(len, b'\x00')
  for i in 0..<len {
    arr[i] = data[safe_start + i]
  }
  Bytes::from_array(arr)
}

///|
/// Parse RFC 5987 `ext-value` (`charset'lang'percent-encoded-bytes`), e.g. `UTF-8''%E6%B5%8B%E8%AF%95.pdf`.
fn decode_rfc5987_value(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  match trimmed.find("'") {
    None => url_decode(trimmed)
    Some(first_q) => {
      let rest = trimmed[first_q + 1:].to_owned()
      match rest.find("'") {
        None => url_decode(trimmed)
        Some(second_q) => {
          let encoded = rest[second_q + 1:].to_owned()
          url_decode(encoded)
        }
      }
    }
  }
}

///|
/// Split a header parameter list by `;` while respecting double-quoted values.
fn split_header_params(raw : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder()
  let mut in_quotes = false
  let mut escaped = false
  for ch in raw {
    if escaped {
      buf.write_char(ch)
      escaped = false
    } else if ch == '\\' && in_quotes {
      buf.write_char(ch)
      escaped = true
    } else if ch == '"' {
      in_quotes = !in_quotes
      buf.write_char(ch)
    } else if ch == ';' && !in_quotes {
      out.push(buf.to_string().trim().to_owned())
      buf.reset()
    } else {
      buf.write_char(ch)
    }
  }
  let tail = buf.to_string().trim().to_owned()
  if tail != "" {
    out.push(tail)
  }
  out
}

///|
fn unquote_header_value(raw : String) -> String {
  let v = raw.trim().to_owned()
  if v.length() >= 2 && v[0] == '"' && v[v.length() - 1] == '"' {
    let inner = v[1:v.length() - 1].to_owned()
    let buf = StringBuilder()
    let mut escaped = false
    for ch in inner {
      if escaped {
        buf.write_char(ch)
        escaped = false
      } else if ch == '\\' {
        escaped = true
      } else {
        buf.write_char(ch)
      }
    }
    buf.to_string()
  } else {
    v
  }
}

///|
fn parse_content_disposition(raw : String) -> (String, String?) {
  let mut name = ""
  let mut filename : String? = None
  let mut filename_ext : String? = None
  let params = split_header_params(raw)
  for i in 1..<params.length() {
    let p = params[i]
    match p.find("=") {
      Some(eq) => {
        let k = p[:eq].to_owned().trim().to_owned().to_lower()
        let v = p[eq + 1:].to_owned().trim().to_owned()
        if k == "name" {
          name = unquote_header_value(v)
        } else if k == "filename" {
          filename = Some(unquote_header_value(v))
        } else if k == "filename*" {
          filename_ext = Some(decode_rfc5987_value(unquote_header_value(v)))
        }
      }
      None => ()
    }
  }
  let resolved_filename = match filename_ext {
    Some(f) => Some(f)
    None => filename
  }
  (name, resolved_filename)
}

///|
/// Parse a `multipart/form-data` request body without corrupting binary payloads.
/// Supports quoted/unquoted boundaries, binary files, form fields, and RFC 5987 / UTF-8 filenames.
pub fn parse_multipart(
  content_type : String,
  body : Bytes,
) -> Array[MultipartPart] raise ApiFail {
  let boundary = match extract_multipart_boundary(content_type) {
    Some(b) => b
    None =>
      raise BadRequest(
        "INVALID_MULTIPART",
        "Missing or invalid multipart/form-data boundary",
      )
  }
  let delim = @utf8.encode("--" + boundary)
  let crlf_crlf = @utf8.encode("\r\n\r\n")
  let lf_lf = @utf8.encode("\n\n")
  let parts : Array[MultipartPart] = []

  let first_pos = match bytes_find(body, delim, 0) {
    Some(pos) => pos
    None =>
      raise BadRequest(
        "INVALID_MULTIPART",
        "Multipart boundary delimiter not found in body",
      )
  }

  let mut cursor = first_pos + delim.length()
  let blen = body.length()

  while cursor < blen {
    // Check for closing boundary `--`
    if cursor + 1 < blen && body[cursor] == b'-' && body[cursor + 1] == b'-' {
      break
    }
    // Skip optional transport padding (spaces/tabs) then CRLF or LF after boundary
    while cursor < blen && (body[cursor] == b' ' || body[cursor] == b'\t') {
      cursor += 1
    }
    if cursor + 1 < blen && body[cursor] == b'\r' && body[cursor + 1] == b'\n' {
      cursor += 2
    } else if cursor < blen && body[cursor] == b'\n' {
      cursor += 1
    } else {
      raise BadRequest("INVALID_MULTIPART", "Malformed multipart boundary line")
    }

    // Locate end of part headers
    let (header_end, data_start) = match bytes_find(body, crlf_crlf, cursor) {
      Some(p) => (p, p + 4)
      None =>
        match bytes_find(body, lf_lf, cursor) {
          Some(p) => (p, p + 2)
          None =>
            raise BadRequest(
              "INVALID_MULTIPART",
              "Missing header terminator in multipart section",
            )
        }
    }

    // Locate next boundary
    let next_delim = match bytes_find(body, delim, data_start) {
      Some(p) => p
      None =>
        raise BadRequest(
          "INVALID_MULTIPART",
          "Unterminated multipart section (missing closing boundary)",
        )
    }

    // Trim the single preceding CRLF or LF that belongs to the boundary delimiter
    let mut data_end = next_delim
    if data_end >= data_start + 2 &&
      body[data_end - 2] == b'\r' &&
      body[data_end - 1] == b'\n' {
      data_end -= 2
    } else if data_end >= data_start + 1 && body[data_end - 1] == b'\n' {
      data_end -= 1
    }

    let header_bytes = bytes_slice(body, cursor, header_end)
    let header_text = @utf8.decode(header_bytes) catch {
      _ =>
        raise BadRequest(
          "INVALID_MULTIPART",
          "Multipart part headers are not valid UTF-8",
        )
    }

    let mut part_name = ""
    let mut part_filename : String? = None
    let mut part_ct = ""

    for raw_line in header_text.split("\n") {
      let line = raw_line.to_owned().trim().to_owned()
      if line == "" {
        continue
      }
      match line.find(":") {
        Some(colon) => {
          let hname = line[:colon].to_owned().trim().to_owned().to_lower()
          let hval = line[colon + 1:].to_owned().trim().to_owned()
          if hname == "content-disposition" {
            let (n, fn_opt) = parse_content_disposition(hval)
            part_name = n
            part_filename = fn_opt
          } else if hname == "content-type" {
            part_ct = hval
          }
        }
        None => ()
      }
    }

    let resolved_ct = if part_ct != "" {
      part_ct
    } else if part_filename is Some(_) {
      "application/octet-stream"
    } else {
      "text/plain; charset=utf-8"
    }

    let part_data = bytes_slice(body, data_start, data_end)
    parts.push({
      name: part_name,
      filename: part_filename,
      content_type: resolved_ct,
      data: part_data,
    })

    cursor = next_delim + delim.length()
  }

  parts
}

///|
fn extract_extension(filename : String) -> String {
  let clean = sanitize_filename(filename, fallback="")
  let mut last_dot = -1
  for i in 0..<clean.length() {
    if clean[i] == '.' {
      last_dot = i
    }
  }
  if last_dot <= 0 || last_dot == clean.length() - 1 {
    ""
  } else {
    clean[last_dot:].to_owned().to_lower()
  }
}

///|
fn normalize_ext(ext : String) -> String {
  let t = ext.trim().to_owned().to_lower()
  if t == "" {
    ""
  } else if t.has_prefix(".") {
    t
  } else {
    "." + t
  }
}

///|
fn is_dangerous_extension(ext : String) -> Bool {
  match ext {
    ".svg"
    | ".svgz"
    | ".html"
    | ".htm"
    | ".xhtml"
    | ".js"
    | ".mjs"
    | ".cjs"
    | ".php"
    | ".phtml"
    | ".exe"
    | ".dll"
    | ".sh"
    | ".bat"
    | ".cmd"
    | ".ps1"
    | ".jsp"
    | ".asp"
    | ".aspx" => true
    _ => false
  }
}

///|
fn normalize_mime(content_type : String) -> String {
  let base = match content_type.find(";") {
    Some(idx) => content_type[:idx].to_owned()
    None => content_type
  }
  base.trim().to_owned().to_lower()
}

///|
fn is_dangerous_mime(mime : String) -> Bool {
  match mime {
    "image/svg+xml"
    | "text/html"
    | "application/xhtml+xml"
    | "application/javascript"
    | "text/javascript"
    | "application/x-javascript"
    | "application/x-httpd-php"
    | "application/x-sh"
    | "application/x-msdownload" => true
    _ => false
  }
}

///|
/// Sniff the first 1024 bytes of uploaded data for disguised script/HTML/SVG/PHP payloads.
fn sniff_disguised_script(data : Bytes) -> String? {
  let sniff_len = if data.length() > 1024 { 1024 } else { data.length() }
  let buf = StringBuilder()
  for i in 0..<sniff_len {
    let b = data[i].to_int()
    if b == 0 {
      // Skip NUL bytes to thwart UTF-16/NUL-padded script smuggling
      continue
    }
    if b >= 65 && b <= 90 {
      buf.write_char((b + 32).unsafe_to_char())
    } else if b >= 32 && b <= 126 {
      buf.write_char(b.unsafe_to_char())
    } else if b == 9 || b == 10 || b == 13 {
      buf.write_char(' ')
    }
  }
  let sample = buf.to_string()
  let markers = [
    "<svg", "<script", "<!doctype html", "<html", "<?php", "javascript:",
  ]
  for m in markers {
    if sample.contains(m) {
      return Some(m)
    }
  }
  None
}

///|
fn has_magic_prefix(data : Bytes, prefix : Array[Byte]) -> Bool {
  if data.length() < prefix.length() {
    return false
  }
  for i in 0..<prefix.length() {
    if data[i] != prefix[i] {
      return false
    }
  }
  true
}

///|
fn verify_magic_bytes(ext : String, data : Bytes) -> Bool {
  match ext {
    ".pdf" =>
      // `%PDF-`
      has_magic_prefix(data, [b'\x25', b'\x50', b'\x44', b'\x46', b'\x2D'])
    ".png" =>
      // `\x89PNG\r\n\x1a\n`
      has_magic_prefix(data, [
        b'\x89', b'\x50', b'\x4E', b'\x47', b'\x0D', b'\x0A', b'\x1A', b'\x0A',
      ])
    ".jpg" | ".jpeg" =>
      // JPEG SOI + marker prefix
      has_magic_prefix(data, [b'\xFF', b'\xD8', b'\xFF'])
    ".webp" =>
      // `RIFF` .... `WEBP`
      data.length() >= 12 &&
      has_magic_prefix(data, [b'R', b'I', b'F', b'F']) &&
      data[8] == b'W' &&
      data[9] == b'E' &&
      data[10] == b'B' &&
      data[11] == b'P'
    ".gif" =>
      has_magic_prefix(data, [b'G', b'I', b'F', b'8', b'7', b'a']) ||
      has_magic_prefix(data, [b'G', b'I', b'F', b'8', b'9', b'a'])
    _ => true
  }
}

///|
/// Validate an uploaded file against size limits, permanent dangerous extension/MIME blocklists,
/// 1024-byte disguised XSS/script content sniffing, optional extension whitelist, and file magic bytes.
#warnings("-result_error_return")
pub fn validate_upload(
  filename : String,
  content_type : String,
  data : Bytes,
  allowed_exts~ : Array[String] = [],
  max_bytes~ : Int = DEFAULT_MAX_UPLOAD_BYTES,
) -> Result[ValidatedUpload, ApiFail] {
  if data.length() > max_bytes {
    return Err(
      PayloadTooLarge(
        "Uploaded file exceeds maximum allowed size of \{max_bytes} bytes",
      ),
    )
  }

  let safe_name = sanitize_filename(filename, fallback="upload")
  let ext = extract_extension(safe_name)
  let mime = normalize_mime(content_type)

  if is_dangerous_extension(ext) {
    return Err(
      BadRequest(
        "DANGEROUS_EXTENSION",
        "File extension '\{ext}' is permanently blocked for security reasons",
      ),
    )
  }

  if is_dangerous_mime(mime) {
    return Err(
      BadRequest(
        "DANGEROUS_MIME",
        "MIME type '\{mime}' is permanently blocked for security reasons",
      ),
    )
  }

  if sniff_disguised_script(data) is Some(marker) {
    return Err(
      BadRequest(
        "DISGUISED_SCRIPT_CONTENT",
        "Uploaded file contains disallowed active script/markup content (\{marker})",
      ),
    )
  }

  if !allowed_exts.is_empty() {
    let mut matched = false
    for allowed in allowed_exts {
      if normalize_ext(allowed) == ext && ext != "" {
        matched = true
        break
      }
    }
    if !matched {
      return Err(
        BadRequest(
          "DISALLOWED_EXTENSION",
          "File extension '\{ext}' is not in the allowed upload whitelist",
        ),
      )
    }
  }

  if !verify_magic_bytes(ext, data) {
    return Err(
      BadRequest(
        "INVALID_FILE_MAGIC",
        "Uploaded file content does not match expected format signature for '\{ext}'",
      ),
    )
  }

  Ok({
    filename: safe_name,
    ext,
    content_type: if mime == "" { "application/octet-stream" } else { mime },
    size: data.length(),
  })
}
