///|
priv struct CachedUser {
  user : UserContext
  expires_at : Int64
}

///|
priv struct SseTokenEntry {
  user : UserContext
  expires_at : Int64
}

///|
pub(all) struct ExportEntry {
  filename : String
  mime : String
  data : Bytes
  expires_at : Int64
}

///|
struct AuthStore {
  dootask_server : String
  admin_user_ids : Array[Int32]
  dev_bypass_auth : Bool
  user_cache : Map[String, CachedUser]
  sse_tokens : Map[String, SseTokenEntry]
  exports : Map[String, ExportEntry]
}

///|
pub fn AuthStore::new(config : AppConfig) -> AuthStore {
  {
    dootask_server: config.dootask_server,
    admin_user_ids: config.admin_user_ids,
    dev_bypass_auth: config.dev_bypass_auth,
    user_cache: Map([]),
    sse_tokens: Map([]),
    exports: Map([]),
  }
}

///|
fn extract_bearer_token(
  headers : Map[@http.CaseInsensitiveString, String],
) -> String? {
  match headers.get(@http.CaseInsensitiveString("Authorization")) {
    Some(raw) => {
      let trimmed = raw.trim().to_owned()
      if trimmed.length() > 7 {
        let prefix = trimmed[:7].to_owned().to_lower()
        if prefix == "bearer " {
          let tok = trimmed[7:].to_owned().trim().to_owned()
          if tok != "" {
            return Some(tok)
          }
        }
      }
      None
    }
    None => None
  }
}

///|
fn AuthStore::is_admin_user(
  self : AuthStore,
  userid : Int32,
  identity : Array[String],
) -> Bool {
  if self.admin_user_ids.contains(userid) {
    return true
  }
  for role in identity {
    if role.to_lower().contains("admin") {
      return true
    }
  }
  false
}

///|
/// Verify an incoming request's `Authorization: Bearer <token>` against DooTask
/// (`/api/users/info`) with a 60-second in-memory cache.
pub async fn AuthStore::authenticate(
  self : AuthStore,
  headers : Map[@http.CaseInsensitiveString, String],
) -> UserContext raise ApiFail {
  let token_opt = extract_bearer_token(headers)
  match token_opt {
    None =>
      if self.dev_bypass_auth {
        return {
          userid: 1,
          nickname: "Dev Admin",
          userimg: "",
          is_admin: true,
          token: "dev_bypass",
        }
      } else {
        raise Unauthorized("Missing Authorization: Bearer token")
      }
    Some(token) => {
      if self.dev_bypass_auth && token == "dev_bypass" {
        return {
          userid: 1,
          nickname: "Dev Admin",
          userimg: "",
          is_admin: true,
          token,
        }
      }
      let now = @async.now()
      if self.user_cache.get(token) is Some(entry) {
        if now < entry.expires_at {
          return entry.user
        } else {
          self.user_cache.remove(token)
        }
      }
      let client = @server.DooTaskClient::new(
        token,
        server=self.dootask_server,
        user_cache_ttl_ms=0L,
      )
      let info = client.get_user_info(no_cache=true) catch {
        @server.Unauthorized(msg) => raise Unauthorized(msg)
        @server.HttpError(401, _, _) => raise Unauthorized("Invalid or expired token")
        @server.PermissionDenied(msg, ..) => raise Forbidden(msg)
        e =>
          raise Unauthorized(
            "Failed to verify workspace token: \{@debug.to_string(e)}",
          )
      }
      let ctx : UserContext = {
        userid: info.userid,
        nickname: info.nickname,
        userimg: info.userimg,
        is_admin: self.is_admin_user(info.userid, info.identity),
        token,
      }
      self.user_cache[token] = { user: ctx, expires_at: now + AUTH_CACHE_TTL_MS }
      ctx
    }
  }
}

///|
fn AuthStore::prune_sse_tokens(self : AuthStore, now : Int64) -> Unit {
  let expired : Array[String] = []
  for k, v in self.sse_tokens {
    if now >= v.expires_at {
      expired.push(k)
    }
  }
  for k in expired {
    self.sse_tokens.remove(k)
  }
}

///|
pub fn AuthStore::issue_sse_token(
  self : AuthStore,
  user : UserContext,
) -> String {
  let now = @async.now()
  self.prune_sse_tokens(now)
  let tok = generate_token()
  self.sse_tokens[tok] = { user, expires_at: now + SSE_TOKEN_TTL_MS }
  tok
}

///|
pub fn AuthStore::verify_sse_token(
  self : AuthStore,
  token : String,
) -> UserContext? {
  let now = @async.now()
  match self.sse_tokens.get(token) {
    Some(entry) =>
      if now < entry.expires_at {
        Some(entry.user)
      } else {
        self.sse_tokens.remove(token)
        None
      }
    None => None
  }
}

///|
fn AuthStore::prune_exports(self : AuthStore, now : Int64) -> Unit {
  let expired : Array[String] = []
  for k, v in self.exports {
    if now >= v.expires_at {
      expired.push(k)
    }
  }
  for k in expired {
    self.exports.remove(k)
  }
}

///|
/// Decode base64 export content and store in memory with a 60s TTL (max 10MB).
pub fn AuthStore::store_export(
  self : AuthStore,
  filename : String,
  content_base64 : String,
  mime : String,
) -> String raise ApiFail {
  let now = @async.now()
  self.prune_exports(now)
  // Rough pre-check before decoding to avoid huge allocations
  if content_base64.length() > (MAX_EXPORT_BYTES * 4) / 3 + 1024 {
    raise PayloadTooLarge("Export file exceeds maximum allowed size of 10MB")
  }
  let data = match decode_base64(content_base64) {
    Some(b) => b
    None => raise BadRequest("INVALID_BASE64", "Invalid base64 payload")
  }
  if data.length() > MAX_EXPORT_BYTES {
    raise PayloadTooLarge("Export file exceeds maximum allowed size of 10MB")
  }
  let token = generate_token()
  let safe_name = sanitize_filename(filename)
  let safe_mime = if mime.trim().to_owned() == "" {
    "application/octet-stream"
  } else {
    mime.trim().to_owned()
  }
  self.exports[token] = {
    filename: safe_name,
    mime: safe_mime,
    data,
    expires_at: now + EXPORT_TTL_MS,
  }
  token
}

///|
/// Fetch an export entry (optionally deleting it on GET for one-time relay).
pub fn AuthStore::get_export(
  self : AuthStore,
  token : String,
  consume~ : Bool = true,
) -> ExportEntry? {
  let now = @async.now()
  self.prune_exports(now)
  match self.exports.get(token) {
    Some(entry) =>
      if now < entry.expires_at {
        if consume {
          self.exports.remove(token)
        }
        Some(entry)
      } else {
        self.exports.remove(token)
        None
      }
    None => None
  }
}
