///|
pub const DEFAULT_AUTH_CACHE_TTL_MS : Int64 = 60_000L

///|
/// Default service token cache TTL: 100 minutes (6,000,000 ms) for 2-hour `dts_` tokens.
pub const DEFAULT_SERVICE_TOKEN_TTL_MS : Int64 = 6_000_000L

///|
/// Authenticated user context attached to incoming plugin requests.
#derive(Eq, @debug.Debug)
pub(all) struct UserContext {
  userid : Int32
  nickname : String
  email : String
  userimg : String
  identity : Array[String]
  is_admin : Bool
  token : String
}

///|
/// Serialize public user context fields to JSON (never exposes `token`).
pub fn UserContext::to_json(self : UserContext) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["userimg"] = Json::string(self.userimg)
  obj["identity"] = Json::array(self.identity.map(Json::string))
  obj["is_admin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
priv struct CachedUser {
  user : UserContext
  expires_at : Int64
}

///|
/// Parse comma-separated admin user IDs (e.g. `"1, 42, 99"`).
pub fn parse_admin_ids(raw : String) -> Array[Int32] {
  let out : Array[Int32] = []
  for part in raw.split(",") {
    let trimmed = part.trim().to_owned()
    if trimmed != "" {
      let parsed = @string.parse_int(trimmed) catch { _ => continue }
      out.push(parsed)
    }
  }
  out
}

///|
/// Extract a Bearer token from HTTP request headers (`Authorization: Bearer <token>`).
pub fn extract_bearer_token(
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
/// Authentication store verifying `Authorization: Bearer <token>` against DooTask
/// with a 60-second in-memory cache and admin role determination.
struct AuthStore {
  dootask_server : String
  admin_user_ids : Array[Int32]
  dev_bypass_auth : Bool
  cache_ttl_ms : Int64
  user_cache : Map[String, CachedUser]
}

///|
/// Create a new `AuthStore`.
pub fn AuthStore::new(
  dootask_server~ : String = "http://nginx",
  admin_user_ids~ : Array[Int32] = [],
  dev_bypass_auth~ : Bool = false,
  cache_ttl_ms~ : Int64 = DEFAULT_AUTH_CACHE_TTL_MS,
) -> AuthStore {
  {
    dootask_server,
    admin_user_ids,
    dev_bypass_auth,
    cache_ttl_ms,
    user_cache: Map([]),
  }
}

///|
/// Determine whether a user is an administrator based on configured admin IDs
/// or `identity` roles containing `"admin"` (case-insensitive).
pub fn AuthStore::is_admin_user(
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
/// Remove a single cached token entry.
pub fn AuthStore::invalidate(self : AuthStore, token : String) -> Unit {
  self.user_cache.remove(token)
}

///|
/// Clear all cached authentication entries.
pub fn AuthStore::clear_cache(self : AuthStore) -> Unit {
  let keys : Array[String] = []
  for k, _ in self.user_cache {
    keys.push(k)
  }
  for k in keys {
    self.user_cache.remove(k)
  }
}

///|
fn AuthStore::prune_expired(self : AuthStore, now : Int64) -> Unit {
  let expired : Array[String] = []
  for k, v in self.user_cache {
    if now >= v.expires_at {
      expired.push(k)
    }
  }
  for k in expired {
    self.user_cache.remove(k)
  }
}

///|
/// Authenticate an incoming request using `Authorization: Bearer <token>`.
/// Raises `Unauthorized` if missing or invalid (unless `dev_bypass_auth == true`).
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
          email: "dev@localhost",
          userimg: "",
          identity: ["admin"],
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
          email: "dev@localhost",
          userimg: "",
          identity: ["admin"],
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
        @server.HttpError(401, _, _) =>
          raise Unauthorized("Invalid or expired token")
        @server.PermissionDenied(msg, ..) => raise Forbidden(msg)
        e =>
          raise Unauthorized(
            "Failed to verify DooTask token: \{@debug.to_string(e)}",
          )
      }
      let ctx : UserContext = {
        userid: info.userid,
        nickname: info.nickname,
        email: info.email,
        userimg: info.userimg,
        identity: info.identity,
        is_admin: self.is_admin_user(info.userid, info.identity),
        token,
      }
      if self.cache_ttl_ms > 0L {
        self.prune_expired(now)
        self.user_cache[token] = {
          user: ctx,
          expires_at: now + self.cache_ttl_ms,
        }
      }
      ctx
    }
  }
}

///|
priv struct CachedServiceToken {
  token : String
  expires_at : Int64
}

///|
/// Manages a 100-minute cached `dts_` background service token via
/// `@server.DooTaskClient::get_service_token()` for cron jobs and headless notifications.
struct ServiceTokenManager {
  dootask_server : String
  appid : String?
  secret : String?
  ttl_ms : Int64
  mut cached : CachedServiceToken?
}

///|
/// Create a new `ServiceTokenManager`.
/// If `appid` or `secret` are omitted, `DooTaskClient::new` resolves them from `APP_ID`/`DOOTASK_APP_ID` and `APP_SECRET`.
pub fn ServiceTokenManager::new(
  dootask_server~ : String = "http://nginx",
  appid? : String,
  secret? : String,
  ttl_ms~ : Int64 = DEFAULT_SERVICE_TOKEN_TTL_MS,
) -> ServiceTokenManager {
  { dootask_server, appid, secret, ttl_ms, cached: None }
}

///|
/// Clear the cached service token so the next call fetches a fresh token.
pub fn ServiceTokenManager::invalidate(self : ServiceTokenManager) -> Unit {
  self.cached = None
}

///|
/// Return a valid `dts_` service token, caching for 100 minutes by default.
pub async fn ServiceTokenManager::get_token(
  self : ServiceTokenManager,
  force_refresh~ : Bool = false,
) -> String raise ApiFail {
  let now = @async.now()
  if !force_refresh {
    if self.cached is Some(entry) && now < entry.expires_at {
      return entry.token
    }
  }
  let bootstrap = @server.DooTaskClient::new(
    "",
    server=self.dootask_server,
    appid?=self.appid,
    secret?=self.secret,
    user_cache_ttl_ms=0L,
  )
  let svc = bootstrap.get_service_token() catch {
    @server.InvalidConfig(msg) => raise Internal("Service token config: \{msg}")
    @server.Unauthorized(msg) => raise Unauthorized(msg)
    @server.PermissionDenied(msg, ..) => raise Forbidden(msg)
    e =>
      raise Internal(
        "Failed to fetch DooTask service token: \{@debug.to_string(e)}",
      )
  }
  let mut effective_ttl = self.ttl_ms
  if svc.expires_in > 0 {
    // Keep a 10-minute safety margin before server expiry when server TTL is shorter
    let server_safe_ms = (svc.expires_in.to_int64() - 600L) * 1000L
    if server_safe_ms > 0L && server_safe_ms < effective_ttl {
      effective_ttl = server_safe_ms
    }
  }
  if effective_ttl < 0L {
    effective_ttl = 0L
  }
  self.cached = Some({ token: svc.token, expires_at: now + effective_ttl })
  svc.token
}

///|
/// Build a `@server.DooTaskClient` authenticated with the cached `dts_` service token.
pub async fn ServiceTokenManager::get_client(
  self : ServiceTokenManager,
  force_refresh~ : Bool = false,
) -> @server.DooTaskClient raise ApiFail {
  let token = self.get_token(force_refresh~)
  @server.DooTaskClient::new(
    token,
    server=self.dootask_server,
    appid?=self.appid,
    secret?=self.secret,
    user_cache_ttl_ms=0L,
  )
}
