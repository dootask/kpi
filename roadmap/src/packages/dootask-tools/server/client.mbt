///|
const DEFAULT_SERVER : String = "http://nginx"

///|
const DEFAULT_USER_CACHE_TTL_MS : Int64 = 600_000L

///|
const DEFAULT_TIMEOUT_MS : Int32 = 10_000

///|
const USER_AGENT : String = "DooTask-MoonBit-Client/0.1.0"

///|
priv struct UserCacheEntry {
  user : @protocol.UserInfo
  expires_at : Int64
}

///|
/// Native async HTTP client for DooTask Server APIs, built on `moonbitlang/async/http`.
struct DooTaskClient {
  token : String
  server : String
  appid : String
  secret : String
  version : String
  user_cache_ttl_ms : Int64
  timeout_ms : Int32
  mut user_cache : UserCacheEntry?
}

///|
/// Creates a new `DooTaskClient`.
///
/// - `server` defaults to `"http://nginx"`.
/// - `appid` falls back to `APP_ID` then `DOOTASK_APP_ID` environment variables.
/// - `secret` falls back to `APP_SECRET` environment variable.
/// - `user_cache_ttl_ms` defaults to 10 minutes (`600_000L`); set `0L` to disable caching.
pub fn DooTaskClient::new(
  token : String,
  server~ : String = DEFAULT_SERVER,
  appid? : String,
  secret? : String,
  version~ : String = "",
  user_cache_ttl_ms~ : Int64 = DEFAULT_USER_CACHE_TTL_MS,
  timeout_ms~ : Int32 = DEFAULT_TIMEOUT_MS,
) -> DooTaskClient {
  let resolved_appid = match appid {
    Some(id) => id
    None =>
      match @env.get_env_var("APP_ID") {
        Some(v) if v != "" => v
        _ => @env.get_env_var("DOOTASK_APP_ID").unwrap_or("")
      }
  }
  let resolved_secret = match secret {
    Some(sec) => sec
    None => @env.get_env_var("APP_SECRET").unwrap_or("")
  }
  {
    token,
    server: strip_trailing_slashes(server),
    appid: resolved_appid,
    secret: resolved_secret,
    version,
    user_cache_ttl_ms,
    timeout_ms,
    user_cache: None,
  }
}

///|
/// Normalizes an avatar URL relative to this client's configured `server`.
pub fn DooTaskClient::normalize_avatar(
  self : DooTaskClient,
  raw : String,
) -> String {
  normalize_avatar(raw, server=self.server)
}

///|
/// Clears any cached `get_user_info` entry.
pub fn DooTaskClient::clear_user_cache(self : DooTaskClient) -> Unit {
  self.user_cache = None
}

///|
fn DooTaskClient::build_headers(
  self : DooTaskClient,
  content_type? : String,
) -> Map[@http.CaseInsensitiveString, String] {
  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("User-Agent")] = USER_AGENT
  if self.token != "" {
    let (hdr_name, hdr_value) = auth_header(self.token)
    headers[@http.CaseInsensitiveString(hdr_name)] = hdr_value
  }
  if self.version != "" {
    headers[@http.CaseInsensitiveString("Version")] = self.version
  }
  if content_type is Some(ct) {
    headers[@http.CaseInsensitiveString("Content-Type")] = ct
  }
  headers
}

///|
fn parse_dootask_response(
  status : Int32,
  reason : String,
  raw_body : String,
) -> Json raise ClientError {
  if status < 200 || status >= 300 {
    raise HttpError(status, reason, raw_body)
  }
  let parsed = @json.parse(raw_body) catch {
    e => raise DecodeError("invalid JSON response: \{e.to_string()}")
  }
  match parsed {
    Object(map) => {
      let ret = match map.get("ret") {
        Some(Number(n, ..)) => n.to_int()
        _ => raise DecodeError("missing numeric `ret` field in response")
      }
      let msg = match map.get("msg") {
        Some(String(s)) => s
        _ => ""
      }
      let data = map.get("data").unwrap_or(Json::null())
      if ret == 1 {
        data
      } else if ret == -4030 {
        let data_opt = if data is Null { None } else { Some(data) }
        raise PermissionDenied(
          if msg == "" {
            "permission denied"
          } else {
            msg
          },
          data=data_opt,
        )
      } else if ret == -1 {
        raise Unauthorized(if msg == "" { "unauthorized" } else { msg })
      } else {
        let data_opt = if data is Null { None } else { Some(data) }
        raise ApiError(
          ret,
          if msg == "" {
            "API error"
          } else {
            msg
          },
          data=data_opt,
        )
      }
    }
    _ => raise DecodeError("expected JSON object envelope `{ret, msg, data}`")
  }
}

///|
async fn DooTaskClient::get_pairs(
  self : DooTaskClient,
  path : String,
  pairs : Array[(String, String)],
) -> Json raise ClientError {
  let url = build_url_with_pairs(self.server, path, pairs)
  let headers = self.build_headers()
  let (resp, body_data) = @async.with_timeout(
    self.timeout_ms,
    () => @http.get(url, headers~),
    error=NetworkError("request timeout"),
  ) catch {
    NetworkError(msg) => raise NetworkError(msg)
    e => raise NetworkError(e.to_string())
  }
  let raw_body = body_data.text() catch {
    e => raise DecodeError("failed reading response body: \{e.to_string()}")
  }
  parse_dootask_response(resp.code, resp.reason, raw_body)
}

///|
/// Performs a `GET` request against a DooTask API path and returns the unwrapped `data` JSON.
pub async fn DooTaskClient::get(
  self : DooTaskClient,
  path : String,
  query? : Map[String, String],
) -> Json raise ClientError {
  let pairs : Array[(String, String)] = []
  if query is Some(q) {
    for k, v in q {
      pairs.push((k, v))
    }
  }
  self.get_pairs(path, pairs)
}

///|
/// Performs a `POST` request with a JSON body against a DooTask API path
/// and returns the unwrapped `data` JSON.
pub async fn DooTaskClient::post(
  self : DooTaskClient,
  path : String,
  body? : Json,
) -> Json raise ClientError {
  let url = build_url_with_pairs(self.server, path, [])
  let payload_str = match body {
    Some(j) => j.stringify()
    None => "{}"
  }
  let headers = self.build_headers(content_type="application/json")
  let (resp, body_data) = @async.with_timeout(
    self.timeout_ms,
    () => @http.post(url, payload_str, headers~),
    error=NetworkError("request timeout"),
  ) catch {
    NetworkError(msg) => raise NetworkError(msg)
    e => raise NetworkError(e.to_string())
  }
  let raw_body = body_data.text() catch {
    e => raise DecodeError("failed reading response body: \{e.to_string()}")
  }
  parse_dootask_response(resp.code, resp.reason, raw_body)
}

///|
/// Fetches the current authenticated user's profile (`GET /api/users/info`),
/// using the optional TTL cache and normalizing `userimg`.
pub async fn DooTaskClient::get_user_info(
  self : DooTaskClient,
  no_cache~ : Bool = false,
) -> @protocol.UserInfo raise ClientError {
  let now = @async.now()
  if !no_cache && self.user_cache_ttl_ms > 0L {
    if self.user_cache is Some(entry) && now < entry.expires_at {
      return entry.user
    }
  }
  let raw = self.get("/api/users/info")
  let decoded : @protocol.UserInfo = @json.from_json(raw) catch {
    e => raise DecodeError("invalid UserInfo payload: \{e.to_string()}")
  }
  let user : @protocol.UserInfo = {
    ..decoded,
    userimg: self.normalize_avatar(decoded.userimg),
  }
  if self.user_cache_ttl_ms > 0L {
    self.user_cache = Some({ user, expires_at: now + self.user_cache_ttl_ms, })
  }
  user
}

///|
/// Fetches basic user profiles by IDs (`GET /api/users/basic`).
pub async fn DooTaskClient::get_users_basic(
  self : DooTaskClient,
  ids : Array[Int32],
) -> Array[@protocol.UserBasic] raise ClientError {
  let pairs : Array[(String, String)] = []
  for id in ids {
    pairs.push(("userid[]", id.to_string()))
  }
  let raw = self.get_pairs("/api/users/basic", pairs)
  match raw {
    Array(items) => {
      let users : Array[@protocol.UserBasic] = []
      for item in items {
        let decoded : @protocol.UserBasic = @json.from_json(item) catch {
          e => raise DecodeError("invalid UserBasic item: \{e.to_string()}")
        }
        users.push({
          ..decoded,
          userimg: self.normalize_avatar(decoded.userimg),
        })
      }
      users
    }
    _ => raise DecodeError("expected array for /api/users/basic")
  }
}

///|
/// Fetches the user's project list (`GET /api/project/lists`).
pub async fn DooTaskClient::get_project_list(
  self : DooTaskClient,
  page? : Int32,
  pagesize? : Int32,
  project_type? : String,
  archived? : String,
) -> Json raise ClientError {
  let query : Map[String, String] = Map([])
  if page is Some(p) {
    query["page"] = p.to_string()
  }
  if pagesize is Some(ps) {
    query["pagesize"] = ps.to_string()
  }
  if project_type is Some(t) {
    query["type"] = t
  }
  if archived is Some(a) {
    query["archived"] = a
  }
  self.get("/api/project/lists", query~)
}

///|
/// Fetches tasks within a project (`GET /api/project/task/lists`).
pub async fn DooTaskClient::get_project_tasks(
  self : DooTaskClient,
  project_id : Int32,
  page? : Int32,
  pagesize? : Int32,
  archived? : String,
) -> Json raise ClientError {
  let query : Map[String, String] = Map([])
  query["project_id"] = project_id.to_string()
  if page is Some(p) {
    query["page"] = p.to_string()
  }
  if pagesize is Some(ps) {
    query["pagesize"] = ps.to_string()
  }
  if archived is Some(a) {
    query["archived"] = a
  }
  self.get("/api/project/task/lists", query~)
}

///|
/// Fetches the user's dialog list (`GET /api/dialog/lists`).
pub async fn DooTaskClient::get_dialog_list(
  self : DooTaskClient,
  page? : Int32,
  pagesize? : Int32,
  timerange? : String,
) -> Json raise ClientError {
  let query : Map[String, String] = Map([])
  if page is Some(p) {
    query["page"] = p.to_string()
  }
  if pagesize is Some(ps) {
    query["pagesize"] = ps.to_string()
  }
  if timerange is Some(tr) {
    query["timerange"] = tr
  }
  self.get("/api/dialog/lists", query~)
}

///|
/// Sends a text/markdown message to a dialog (`POST /api/dialog/msg/sendtext`).
pub async fn DooTaskClient::send_text_message(
  self : DooTaskClient,
  dialog_id : Int32,
  text : String,
  text_type~ : String = "md",
  silence? : Bool,
) -> Json raise ClientError {
  let body : Map[String, Json] = Map([])
  body["dialog_id"] = Json::number(dialog_id.to_double())
  body["text"] = Json::string(text)
  body["text_type"] = Json::string(text_type)
  if silence is Some(s) {
    body["silence"] = Json::boolean(s)
  }
  self.post("/api/dialog/msg/sendtext", body=Json::object(body))
}

///|
/// Sends a bot message (`POST /api/dialog/msg/sendbot`).
pub async fn DooTaskClient::send_bot_message(
  self : DooTaskClient,
  dialog_id : Int32,
  text : String,
  bot_type~ : String = "system-msg",
  bot_name? : String,
  silence? : Bool,
) -> Json raise ClientError {
  let body : Map[String, Json] = Map([])
  body["dialog_id"] = Json::number(dialog_id.to_double())
  body["userid"] = Json::number(dialog_id.to_double())
  body["text"] = Json::string(text)
  body["bot_type"] = Json::string(bot_type)
  if bot_name is Some(name) {
    body["bot_name"] = Json::string(name)
  }
  if silence is Some(s) {
    body["silence"] = Json::boolean(s)
  }
  self.post("/api/dialog/msg/sendbot", body=Json::object(body))
}

///|
fn DooTaskClient::require_app_credentials(
  self : DooTaskClient,
) -> Unit raise ClientError {
  if self.appid == "" || self.secret == "" {
    raise InvalidConfig(
      "appid and secret are required (pass to DooTaskClient::new or set APP_ID / APP_SECRET)",
    )
  }
}

///|
/// Sets an application menu badge for a user (`POST /api/apps/badge/set`).
/// Setting `count=0` and `dot=false` clears the badge.
pub async fn DooTaskClient::set_app_badge(
  self : DooTaskClient,
  userid : Int32,
  count~ : Int32 = 0,
  dot~ : Bool = false,
  menu_key? : String,
) -> Json raise ClientError {
  self.require_app_credentials()
  let body : Map[String, Json] = Map([])
  body["appid"] = Json::string(self.appid)
  body["secret"] = Json::string(self.secret)
  body["userid"] = Json::number(userid.to_double())
  body["count"] = Json::number(count.to_double())
  body["dot"] = Json::boolean(dot)
  if menu_key is Some(k) {
    body["menu_key"] = Json::string(k)
  }
  self.post("/api/apps/badge/set", body=Json::object(body))
}

///|
/// Sets an application menu badge for multiple users (`POST /api/apps/badge/set`).
pub async fn DooTaskClient::set_app_badge_batch(
  self : DooTaskClient,
  userids : Array[Int32],
  count~ : Int32 = 0,
  dot~ : Bool = false,
  menu_key? : String,
) -> Json raise ClientError {
  self.require_app_credentials()
  let body : Map[String, Json] = Map([])
  body["appid"] = Json::string(self.appid)
  body["secret"] = Json::string(self.secret)
  body["userid"] = Json::array(userids.map(id => Json::number(id.to_double())))
  body["count"] = Json::number(count.to_double())
  body["dot"] = Json::boolean(dot)
  if menu_key is Some(k) {
    body["menu_key"] = Json::string(k)
  }
  self.post("/api/apps/badge/set", body=Json::object(body))
}

///|
/// Requests a 2-hour background service token (`dts_...`) using `appid` + `secret`
/// (`POST /api/apps/service_token`).
pub async fn DooTaskClient::get_service_token(
  self : DooTaskClient,
) -> ServiceToken raise ClientError {
  self.require_app_credentials()
  let body : Map[String, Json] = Map([])
  body["appid"] = Json::string(self.appid)
  body["secret"] = Json::string(self.secret)
  let raw = self.post("/api/apps/service_token", body=Json::object(body))
  @json.from_json(raw) catch {
    e => raise DecodeError("invalid ServiceToken payload: \{e.to_string()}")
  }
}

///|
fn DooTaskClient::build_card_payload(
  self : DooTaskClient,
  card_type : String,
  card : @protocol.MessageCard,
  card_id : String,
  dialog_id? : Int32,
  userid? : Int32,
) -> Json raise ClientError {
  self.require_app_credentials()
  let body : Map[String, Json] = Map([])
  body["appid"] = Json::string(self.appid)
  body["secret"] = Json::string(self.secret)
  body["card_type"] = Json::string(card_type)
  body["card"] = @json.to_json(card)
  body["card_id"] = Json::string(card_id)
  if dialog_id is Some(d) {
    body["dialog_id"] = Json::number(d.to_double())
  }
  if userid is Some(u) {
    body["userid"] = Json::number(u.to_double())
  }
  Json::object(body)
}

///|
/// Sends a Protocol v2 message card (`POST /api/apps/card/send`).
pub async fn DooTaskClient::send_card(
  self : DooTaskClient,
  card_type : String,
  card : @protocol.MessageCard,
  card_id : String,
  dialog_id? : Int32,
  userid? : Int32,
) -> Json raise ClientError {
  let body = self.build_card_payload(
    card_type,
    card,
    card_id,
    dialog_id?,
    userid?,
  )
  self.post("/api/apps/card/send", body~)
}

///|
/// Updates an existing Protocol v2 message card (`POST /api/apps/card/update`).
pub async fn DooTaskClient::update_card(
  self : DooTaskClient,
  card_type : String,
  card : @protocol.MessageCard,
  card_id : String,
  dialog_id? : Int32,
  userid? : Int32,
) -> Json raise ClientError {
  let body = self.build_card_payload(
    card_type,
    card,
    card_id,
    dialog_id?,
    userid?,
  )
  self.post("/api/apps/card/update", body~)
}
