///|
/// Map a static file path or extension to its HTTP Content-Type MIME header.
pub fn mime_for_path(path : String) -> String {
  let lower = path.to_lower()
  if lower.has_suffix(".html") || lower.has_suffix(".htm") {
    "text/html; charset=utf-8"
  } else if lower.has_suffix(".js") ||
    lower.has_suffix(".mjs") ||
    lower.has_suffix(".cjs") {
    "application/javascript; charset=utf-8"
  } else if lower.has_suffix(".css") {
    "text/css; charset=utf-8"
  } else if lower.has_suffix(".wasm") {
    "application/wasm"
  } else if lower.has_suffix(".svg") {
    "image/svg+xml"
  } else if lower.has_suffix(".png") {
    "image/png"
  } else if lower.has_suffix(".jpg") || lower.has_suffix(".jpeg") {
    "image/jpeg"
  } else if lower.has_suffix(".gif") {
    "image/gif"
  } else if lower.has_suffix(".webp") {
    "image/webp"
  } else if lower.has_suffix(".avif") {
    "image/avif"
  } else if lower.has_suffix(".ico") {
    "image/x-icon"
  } else if lower.has_suffix(".json") || lower.has_suffix(".map") {
    "application/json; charset=utf-8"
  } else if lower.has_suffix(".woff2") {
    "font/woff2"
  } else if lower.has_suffix(".woff") {
    "font/woff"
  } else if lower.has_suffix(".ttf") {
    "font/ttf"
  } else if lower.has_suffix(".otf") {
    "font/otf"
  } else if lower.has_suffix(".eot") {
    "application/vnd.ms-fontobject"
  } else if lower.has_suffix(".txt") {
    "text/plain; charset=utf-8"
  } else if lower.has_suffix(".csv") {
    "text/csv; charset=utf-8"
  } else if lower.has_suffix(".xml") {
    "application/xml; charset=utf-8"
  } else if lower.has_suffix(".pdf") {
    "application/pdf"
  } else if lower.has_suffix(".mp3") {
    "audio/mpeg"
  } else if lower.has_suffix(".wav") {
    "audio/wav"
  } else if lower.has_suffix(".ogg") {
    "audio/ogg"
  } else if lower.has_suffix(".mp4") {
    "video/mp4"
  } else if lower.has_suffix(".webm") {
    "video/webm"
  } else if lower.has_suffix(".zip") {
    "application/zip"
  } else if lower.has_suffix(".xlsx") {
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  } else if lower.has_suffix(".docx") {
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  } else if lower.has_suffix(".pptx") {
    "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  } else {
    "application/octet-stream"
  }
}

///|
fn has_traversal_chars(s : String) -> Bool {
  if s.contains("\\") || s.contains("\u{0000}") {
    return true
  }
  for seg in s.split("/") {
    if seg.to_owned() == ".." {
      return true
    }
  }
  false
}

///|
/// Check for path traversal attempts (`..`, backslash `\`, NUL byte `\0`),
/// inspecting both raw and percent-decoded forms.
pub fn is_safe_relative_path(raw_path : String) -> Bool {
  if has_traversal_chars(raw_path) {
    return false
  }
  let decoded = url_decode(raw_path)
  if has_traversal_chars(decoded) {
    return false
  }
  true
}

///|
fn strip_leading_slashes(s : String) -> String {
  let mut idx = 0
  while idx < s.length() && s[idx] == '/' {
    idx += 1
  }
  s[idx:].to_owned()
}

///|
fn normalize_app_prefix(app_prefix : String) -> String {
  let trimmed = app_prefix.trim().to_owned()
  let mut start = 0
  let mut end = trimmed.length()
  while start < end && trimmed[start] == '/' {
    start += 1
  }
  while end > start && trimmed[end - 1] == '/' {
    end -= 1
  }
  if start >= end {
    ""
  } else {
    "/" + trimmed[start:end].to_owned()
  }
}

///|
/// Strip an optional `/apps/<appid>/` prefix from a decoded pathname and return a clean relative path.
pub fn strip_app_prefix(app_prefix : String, decoded_path : String) -> String {
  let pref = normalize_app_prefix(app_prefix)
  if pref != "" {
    if decoded_path == pref {
      return ""
    }
    let with_slash = pref + "/"
    if decoded_path.has_prefix(with_slash) {
      return strip_leading_slashes(
        decoded_path[with_slash.length():].to_owned(),
      )
    }
  }
  strip_leading_slashes(decoded_path)
}

///|
fn join_static_path(root : String, rel : String) -> String {
  let mut clean_root = root
  while clean_root.length() > 1 && clean_root[clean_root.length() - 1] == '/' {
    clean_root = clean_root[:clean_root.length() - 1].to_owned()
  }
  if rel == "" {
    clean_root
  } else {
    "\{clean_root}/\{rel}"
  }
}

///|
async fn is_regular_file(path : String) -> Bool {
  let ex = @fs.exists(path) catch { _ => false }
  if !ex {
    return false
  }
  let k = @fs.kind(path) catch { _ => return false }
  k == @fs.Regular
}

///|
fn is_compressible_path(path : String) -> Bool {
  let lower = path.to_lower()
  lower.has_suffix(".html") ||
  lower.has_suffix(".htm") ||
  lower.has_suffix(".js") ||
  lower.has_suffix(".mjs") ||
  lower.has_suffix(".cjs") ||
  lower.has_suffix(".css") ||
  lower.has_suffix(".svg") ||
  lower.has_suffix(".json") ||
  lower.has_suffix(".wasm") ||
  lower.has_suffix(".txt") ||
  lower.has_suffix(".xml") ||
  lower.has_suffix(".csv") ||
  lower.has_suffix(".map")
}

///|
fn is_zero_qvalue(q : String) -> Bool {
  let trimmed = q.trim().to_owned()
  if trimmed == "" {
    return false
  }
  let mut has_digit = false
  for ch in trimmed {
    if ch == '0' || ch == '.' {
      if ch == '0' {
        has_digit = true
      }
    } else {
      return false
    }
  }
  has_digit
}

///|
/// Check whether an `Accept-Encoding` header allows `target` (e.g. `"br"` or `"gzip"`),
/// respecting `;q=0` exclusions.
pub fn accepts_encoding(accept_encoding : String, target : String) -> Bool {
  let want = target.trim().to_owned().to_lower()
  if want == "" || accept_encoding.trim().to_owned() == "" {
    return false
  }
  for part in accept_encoding.split(",") {
    let raw = part.to_owned().trim().to_owned()
    if raw == "" {
      continue
    }
    let segs : Array[String] = []
    for s in raw.split(";") {
      segs.push(s.to_owned().trim().to_owned())
    }
    if segs.length() == 0 {
      continue
    }
    if segs[0].to_lower() != want {
      continue
    }
    let mut disallowed = false
    for i = 1; i < segs.length(); i = i + 1 {
      let param = segs[i].to_lower()
      if param.has_prefix("q=") {
        let qval = param[2:].to_owned()
        if is_zero_qvalue(qval) {
          disallowed = true
        }
      }
    }
    if !disallowed {
      return true
    }
  }
  false
}

///|
/// Serve a static asset from `static_dir`, stripping optional `app_prefix` (e.g. `"/apps/my-plugin/"`),
/// enforcing path traversal protection, immutable caching for `assets/*` (with strict 404 on miss),
/// automatic pre-compressed `.br` / `.gz` negotiation when `accept_encoding` is supplied,
/// and SPA `index.html` fallback (`Cache-Control: no-cache`) for all other non-API routes.
pub async fn serve_static(
  static_dir : String,
  app_prefix : String,
  pathname : String,
  is_head : Bool,
  conn : @http.ServerConnection,
  accept_encoding~ : String = "",
) -> Unit {
  if !is_safe_relative_path(pathname) {
    send_text(conn, 400, "Invalid path", is_head~)
    return
  }

  let decoded = url_decode(pathname)
  let normalized = strip_app_prefix(app_prefix, decoded)

  let candidate = if normalized == "" {
    join_static_path(static_dir, "index.html")
  } else {
    join_static_path(static_dir, normalized)
  }

  let target_path = if is_regular_file(candidate) {
    Some(candidate)
  } else if normalized.has_prefix("assets/") {
    // Missing fingerprinted asset MUST return 404, never fall back to index.html
    None
  } else {
    let fallback = join_static_path(static_dir, "index.html")
    if is_regular_file(fallback) {
      Some(fallback)
    } else {
      None
    }
  }

  match target_path {
    None => send_text(conn, 404, "Not Found", is_head~)
    Some(file_path) => {
      let extra_headers : Map[@http.CaseInsensitiveString, String] = Map([])
      let mut read_path = file_path
      if is_compressible_path(file_path) {
        extra_headers[@http.CaseInsensitiveString("Vary")] = "Accept-Encoding"
        if accepts_encoding(accept_encoding, "br") &&
          is_regular_file(file_path + ".br") {
          read_path = file_path + ".br"
          extra_headers[@http.CaseInsensitiveString("Content-Encoding")] = "br"
        } else if accepts_encoding(accept_encoding, "gzip") &&
          is_regular_file(file_path + ".gz") {
          read_path = file_path + ".gz"
          extra_headers[@http.CaseInsensitiveString("Content-Encoding")] = "gzip"
        }
      }
      let data = @fs.read_file(read_path) catch {
        _ => {
          send_text(conn, 500, "Internal Server Error", is_head~)
          return
        }
      }
      let bytes = data.binary()
      if normalized.has_prefix("assets/") {
        extra_headers[@http.CaseInsensitiveString("Cache-Control")] = "public, max-age=31536000, immutable"
      } else {
        extra_headers[@http.CaseInsensitiveString("Cache-Control")] = "no-cache"
      }
      send_bytes(
        conn,
        200,
        bytes,
        content_type=mime_for_path(file_path),
        extra_headers~,
        is_head~,
      )
    }
  }
}

///|
/// Convenience wrapper over `serve_static` that extracts `Accept-Encoding` from HTTP request headers.
pub async fn serve_static_with_headers(
  static_dir : String,
  app_prefix : String,
  pathname : String,
  is_head : Bool,
  req_headers : Map[@http.CaseInsensitiveString, String],
  conn : @http.ServerConnection,
) -> Unit {
  let accept_encoding = req_headers
    .get(@http.CaseInsensitiveString("Accept-Encoding"))
    .unwrap_or("")
  serve_static(
    static_dir,
    app_prefix,
    pathname,
    is_head,
    conn,
    accept_encoding~,
  )
}
