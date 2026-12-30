///|
/// Default short-link TTL: 60 seconds.
pub const DEFAULT_SHORT_LINK_TTL_MS : Int64 = 60_000L

///|
/// Default maximum in-memory payload size for short-link downloads: 15 MiB.
pub const MAX_SHORT_LINK_MEMORY_BYTES : Int = 15 * 1024 * 1024

///|
/// Backing payload of a one-time short link: in-memory bytes or on-disk file path.
#derive(Eq, @debug.Debug)
pub(all) enum ShortLinkPayload {
  Memory(Bytes)
  FilePath(String)
}

///|
/// Stored metadata for a temporary download short link.
#derive(Eq, @debug.Debug)
pub(all) struct ShortLinkEntry {
  filename : String
  mime : String
  payload : ShortLinkPayload
  inline : Bool
  expires_at : Int64
}

///|
/// Store for 60s TTL one-time download short links (supporting in-memory bytes up to 15 MiB
/// and disk file paths for attachments, resumes, contracts, and SheetJS exports).
struct ShortLinkStore {
  ttl_ms : Int64
  max_memory_bytes : Int
  entries : Map[String, ShortLinkEntry]
}

///|
/// Create a new `ShortLinkStore`.
pub fn ShortLinkStore::new(
  ttl_ms~ : Int64 = DEFAULT_SHORT_LINK_TTL_MS,
  max_memory_bytes~ : Int = MAX_SHORT_LINK_MEMORY_BYTES,
) -> ShortLinkStore {
  { ttl_ms, max_memory_bytes, entries: Map([]) }
}

///|
fn ShortLinkStore::prune_expired(self : ShortLinkStore, now : Int64) -> Unit {
  let expired : Array[String] = []
  for k, v in self.entries {
    if now >= v.expires_at {
      expired.push(k)
    }
  }
  for k in expired {
    self.entries.remove(k)
  }
}

///|
/// Number of currently live (unexpired) entries in the store.
pub fn ShortLinkStore::len(self : ShortLinkStore) -> Int {
  self.prune_expired(@async.now())
  self.entries.length()
}

///|
/// Delete a short-link token immediately.
pub fn ShortLinkStore::delete(self : ShortLinkStore, token : String) -> Unit {
  self.entries.remove(token)
}

///|
fn normalize_short_link_mime(mime : String) -> String {
  let trimmed = mime.trim().to_owned()
  if trimmed == "" {
    "application/octet-stream"
  } else {
    trimmed
  }
}

///|
/// Check whether a MIME type is permitted for controlled `inline` rendering
/// (PDF and safe raster images only; never SVG or HTML).
pub fn is_safe_inline_mime(mime : String) -> Bool {
  let base = match mime.find(";") {
    Some(idx) => mime[:idx].to_owned()
    None => mime
  }
  match base.trim().to_owned().to_lower() {
    "application/pdf"
    | "image/png"
    | "image/jpeg"
    | "image/jpg"
    | "image/gif"
    | "image/webp"
    | "image/avif" => true
    _ => false
  }
}

///|
fn ascii_fallback_filename(name : String) -> String {
  let buf = StringBuilder()
  for ch in name {
    let code = ch.to_int()
    if code >= 0x20 && code <= 0x7E && ch != '"' && ch != '\\' && ch != ';' {
      buf.write_char(ch)
    } else {
      buf.write_char('_')
    }
  }
  let res = buf.to_string().trim().to_owned()
  if res == "" {
    "download"
  } else {
    res
  }
}

///|
/// Build an RFC 6266 / RFC 5987 `Content-Disposition` header value with UTF-8 filename support.
pub fn content_disposition_header(
  disposition : String,
  filename : String,
) -> String {
  let safe = sanitize_filename(filename)
  let ascii = ascii_fallback_filename(safe)
  let encoded = url_encode(safe)
  "\{disposition}; filename=\"\{ascii}\"; filename*=UTF-8''\{encoded}"
}

///|
/// Create a one-time short link backed by in-memory `Bytes` (max 15 MiB by default).
pub async fn ShortLinkStore::create_bytes(
  self : ShortLinkStore,
  filename : String,
  data : Bytes,
  mime~ : String = "application/octet-stream",
  inline~ : Bool = false,
  ttl_ms? : Int64,
) -> String raise ApiFail {
  let now = @async.now()
  self.prune_expired(now)
  if data.length() > self.max_memory_bytes {
    raise PayloadTooLarge(
      "Short-link payload exceeds maximum allowed size of \{self.max_memory_bytes} bytes",
    )
  }
  let token = generate_token()
  let ttl = ttl_ms.unwrap_or(self.ttl_ms)
  self.entries[token] = {
    filename: sanitize_filename(filename),
    mime: normalize_short_link_mime(mime),
    payload: Memory(data),
    inline,
    expires_at: now + ttl,
  }
  token
}

///|
/// Decode a Base64 payload (e.g. SheetJS `.xlsx` export) and store it as a one-time short link.
pub async fn ShortLinkStore::create_base64(
  self : ShortLinkStore,
  filename : String,
  content_base64 : String,
  mime~ : String = "application/octet-stream",
  inline~ : Bool = false,
  ttl_ms? : Int64,
) -> String raise ApiFail {
  let max_b64_len = (self.max_memory_bytes / 3 + 1) * 4 + 1024
  if content_base64.length() > max_b64_len {
    raise PayloadTooLarge(
      "Short-link payload exceeds maximum allowed size of \{self.max_memory_bytes} bytes",
    )
  }
  let data = match base64_decode(content_base64) {
    Some(b) => b
    None => raise BadRequest("INVALID_BASE64", "Invalid base64 payload")
  }
  self.create_bytes(filename, data, mime~, inline~, ttl_ms?)
}

///|
/// Create a one-time short link backed by an on-disk file path.
pub async fn ShortLinkStore::create_file(
  self : ShortLinkStore,
  filename : String,
  file_path : String,
  mime~ : String = "application/octet-stream",
  inline~ : Bool = false,
  ttl_ms? : Int64,
) -> String raise ApiFail {
  let trimmed_path = file_path.trim().to_owned()
  if trimmed_path == "" {
    raise BadRequest("INVALID_PATH", "File path cannot be empty")
  }
  let now = @async.now()
  self.prune_expired(now)
  let token = generate_token()
  let ttl = ttl_ms.unwrap_or(self.ttl_ms)
  self.entries[token] = {
    filename: sanitize_filename(filename),
    mime: normalize_short_link_mime(mime),
    payload: FilePath(trimmed_path),
    inline,
    expires_at: now + ttl,
  }
  token
}

///|
/// Retrieve a short-link entry. When `consume=true` (default), the entry is immediately deleted
/// so a subsequent access returns `None`.
pub fn ShortLinkStore::get(
  self : ShortLinkStore,
  token : String,
  consume~ : Bool = true,
) -> ShortLinkEntry? {
  let now = @async.now()
  self.prune_expired(now)
  match self.entries.get(token) {
    Some(entry) =>
      if now < entry.expires_at {
        if consume {
          self.entries.remove(token)
        }
        Some(entry)
      } else {
        self.entries.remove(token)
        None
      }
    None => None
  }
}

///|
/// Serve a short-link download directly to an HTTP connection.
/// Returns 404 if missing, expired, or already consumed.
/// Sets `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, and when serving
/// controlled `inline` PDF/images, adds `Content-Security-Policy: default-src 'none'; sandbox`.
pub async fn ShortLinkStore::serve(
  self : ShortLinkStore,
  token : String,
  conn : @http.ServerConnection,
  consume~ : Bool = true,
  is_head~ : Bool = false,
) -> Unit {
  let entry = match self.get(token, consume~) {
    Some(e) => e
    None => {
      send_error(conn, NotFound("Download link not found or expired"))
      return
    }
  }
  let bytes = match entry.payload {
    Memory(b) => b
    FilePath(path) => {
      let data = @fs.read_file(path) catch {
        _ => {
          send_error(conn, NotFound("Download file not found"))
          return
        }
      }
      data.binary()
    }
  }
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("X-Content-Type-Options")] = "nosniff"
  headers[@http.CaseInsensitiveString("Cache-Control")] = "no-store"
  let use_inline = entry.inline && is_safe_inline_mime(entry.mime)
  if use_inline {
    headers[@http.CaseInsensitiveString("Content-Disposition")] = content_disposition_header(
      "inline",
      entry.filename,
    )
    headers[@http.CaseInsensitiveString("Content-Security-Policy")] = "default-src 'none'; sandbox"
  } else {
    headers[@http.CaseInsensitiveString("Content-Disposition")] = content_disposition_header(
      "attachment",
      entry.filename,
    )
  }
  send_bytes(
    conn,
    200,
    bytes,
    content_type=entry.mime,
    extra_headers=headers,
    is_head~,
  )
}
