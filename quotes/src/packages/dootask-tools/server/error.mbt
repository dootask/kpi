///|
/// Structured error type returned by `DooTaskClient`.
#derive(Eq, @debug.Debug)
pub(all) suberror ClientError {
  /// Non-2xx HTTP status code (`status`, `reason`, `raw_body`).
  HttpError(Int32, String, String)
  /// DooTask API returned `ret: -4030` (missing application permission).
  PermissionDenied(String, data~ : Json?)
  /// DooTask API returned `ret: -1` (invalid or expired token).
  Unauthorized(String)
  /// DooTask API returned any other `ret != 1`.
  ApiError(Int32, String, data~ : Json?)
  /// Response body could not be parsed as expected JSON.
  DecodeError(String)
  /// Transport, DNS, connection, or timeout failure.
  NetworkError(String)
  /// Missing required client configuration (e.g., `appid` or `secret`).
  InvalidConfig(String)
}

///|
/// Response returned by `POST /api/apps/service_token`.
#derive(Eq, @debug.Debug)
pub(all) struct ServiceToken {
  token : String
  expired_at : String
  expires_in : Int32
}

///|
pub impl ToJson for ServiceToken with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["token"] = Json::string(self.token)
  obj["expired_at"] = Json::string(self.expired_at)
  obj["expires_in"] = Json::number(self.expires_in.to_double())
  Json::object(obj)
}

///|
pub impl @json.FromJson for ServiceToken with fn from_json(json, path) {
  match json {
    Object(map) => {
      let token = match map.get("token") {
        Some(String(s)) => s
        _ => raise path.add_key("token").error("missing service token")
      }
      let expired_at = match map.get("expired_at") {
        Some(String(s)) => s
        Some(Number(n, ..)) => n.to_int64().to_string()
        _ => ""
      }
      let expires_in = match map.get("expires_in") {
        Some(Number(n, ..)) => n.to_int()
        _ => 0
      }
      { token, expired_at, expires_in, }
    }
    _ => raise path.error("expected ServiceToken JSON object")
  }
}
