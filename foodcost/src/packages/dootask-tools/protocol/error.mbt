///|
/// Protocol version implemented by this SDK (DooTask MicroApp Protocol v2).
pub const PROTOCOL_VERSION : Int32 = 2

///|
/// SDK version reported during the Protocol v2 `hello` handshake.
pub const SDK_VERSION : String = "0.1.0"

///|
/// All 8 Protocol v2 error codes represented as a structured MoonBit `suberror`.
#derive(Eq, @debug.Debug)
pub(all) suberror DooTaskError {
  Unsupported(String)
  Cancelled(String)
  PermissionDenied(String, data~ : Json?)
  ApiError(String, data~ : Json?)
  InvalidArgs(String)
  Timeout(String)
  VersionMismatch(String)
  AuthFailed(String)
}

///|
/// Returns the Protocol v2 snake_case error code string.
pub fn DooTaskError::code(self : DooTaskError) -> String {
  match self {
    Unsupported(_) => "unsupported"
    Cancelled(_) => "cancelled"
    PermissionDenied(_, ..) => "permission_denied"
    ApiError(_, ..) => "api_error"
    InvalidArgs(_) => "invalid_args"
    Timeout(_) => "timeout"
    VersionMismatch(_) => "version_mismatch"
    AuthFailed(_) => "auth_failed"
  }
}

///|
/// Returns the human-readable error message.
pub fn DooTaskError::message(self : DooTaskError) -> String {
  match self {
    Unsupported(msg)
    | Cancelled(msg)
    | PermissionDenied(msg, ..)
    | ApiError(msg, ..)
    | InvalidArgs(msg)
    | Timeout(msg)
    | VersionMismatch(msg)
    | AuthFailed(msg) => msg
  }
}

///|
/// Returns the optional structured error payload (`data`), if any.
pub fn DooTaskError::data(self : DooTaskError) -> Json? {
  match self {
    PermissionDenied(_, data~) | ApiError(_, data~) => data
    _ => None
  }
}

///|
/// Constructs a `DooTaskError` from a wire code, message, and optional data.
/// Unknown error codes fall back to `ApiError` to match the TypeScript SDK.
pub fn DooTaskError::from_code(
  code : String,
  message~ : String = "",
  data~ : Json? = None,
) -> DooTaskError {
  match code {
    "unsupported" => Unsupported(message)
    "cancelled" => Cancelled(message)
    "permission_denied" => PermissionDenied(message, data~)
    "api_error" => ApiError(message, data~)
    "invalid_args" => InvalidArgs(message)
    "timeout" => Timeout(message)
    "version_mismatch" => VersionMismatch(message)
    "auth_failed" => AuthFailed(message)
    _ => ApiError(message, data~)
  }
}

///|
/// Converts an arbitrary JSON error payload `{ code, message, data? }`
/// received over a Protocol v2 channel into a `DooTaskError`.
pub fn DooTaskError::from_json_payload(raw : Json) -> DooTaskError {
  match raw {
    Object(map) => {
      let code = match map.get("code") {
        Some(String(s)) => s
        _ => "api_error"
      }
      let message = match map.get("message") {
        Some(String(s)) => s
        _ => ""
      }
      let data = match map.get("data") {
        Some(Null) | None => None
        Some(v) => Some(v)
      }
      DooTaskError::from_code(code, message~, data~)
    }
    _ => ApiError("", data=None)
  }
}

///|
pub impl ToJson for DooTaskError with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["code"] = Json::string(self.code())
  obj["message"] = Json::string(self.message())
  if self.data() is Some(d) {
    obj["data"] = d
  }
  Json::object(obj)
}

///|
pub impl @json.FromJson for DooTaskError with fn from_json(json, path) {
  match json {
    Object(_) => DooTaskError::from_json_payload(json)
    _ => raise path.error("expected DooTaskError JSON object")
  }
}
