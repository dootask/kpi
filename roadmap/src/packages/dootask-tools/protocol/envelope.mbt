///|
/// Message envelope kinds in DooTask MicroApp Protocol v2.
#derive(Eq, @debug.Debug)
pub(all) enum EnvelopeKind {
  Hello
  Welcome
  Call
  Result
  Event
  Reply
  Callback
  CallbackResult
}

///|
pub impl ToJson for EnvelopeKind with fn to_json(self) {
  match self {
    Hello => Json::string("hello")
    Welcome => Json::string("welcome")
    Call => Json::string("call")
    Result => Json::string("result")
    Event => Json::string("event")
    Reply => Json::string("reply")
    Callback => Json::string("callback")
    CallbackResult => Json::string("callback_result")
  }
}

///|
pub impl @json.FromJson for EnvelopeKind with fn from_json(json, path) {
  match json {
    String("hello") => Hello
    String("welcome") => Welcome
    String("call") => Call
    String("result") => Result
    String("event") => Event
    String("reply") => Reply
    String("callback") => Callback
    String("callback_result") => CallbackResult
    _ => raise path.error("invalid EnvelopeKind")
  }
}

///|
/// Unified Protocol v2 message envelope:
/// `{"dootask": 2, "kind": "<kind>", ...payload}`.
#derive(Eq, @debug.Debug)
pub(all) struct Envelope {
  dootask : Int32
  kind : EnvelopeKind
  payload : Map[String, Json]
}

///|
/// Creates a `hello` envelope (`App -> Host`).
pub fn Envelope::hello(sdk~ : String = SDK_VERSION) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["sdk"] = Json::string(sdk)
  { dootask: PROTOCOL_VERSION, kind: Hello, payload, }
}

///|
/// Creates a `welcome` envelope (`Host -> App`).
pub fn Envelope::welcome(
  env : Env,
  protocol~ : Int32 = PROTOCOL_VERSION,
  appid~ : String = "",
  key~ : String = "",
  token~ : String = "",
  token_expired_at~ : Int64 = 0L,
  state~ : Map[String, Json] = Map([]),
  capabilities~ : Array[String] = [],
) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["protocol"] = Json::number(protocol.to_double())
  payload["appid"] = Json::string(appid)
  payload["key"] = Json::string(key)
  payload["token"] = Json::string(token)
  payload["token_expired_at"] = Json::number(token_expired_at.to_double())
  payload["env"] = @json.to_json(env)
  payload["state"] = Json::object(state)
  payload["capabilities"] = Json::array(capabilities.map(Json::string))
  { dootask: PROTOCOL_VERSION, kind: Welcome, payload, }
}

///|
/// Creates a `call` envelope (`App -> Host`).
pub fn Envelope::call(
  id~ : String,
  method_name~ : String,
  args~ : Array[Json] = [],
) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["id"] = Json::string(id)
  payload["method"] = Json::string(method_name)
  payload["args"] = Json::array(args)
  { dootask: PROTOCOL_VERSION, kind: Call, payload, }
}

///|
/// Creates a successful `result` envelope (`Host -> App`).
pub fn Envelope::result_ok(id~ : String, value~ : Json) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["id"] = Json::string(id)
  payload["value"] = value
  { dootask: PROTOCOL_VERSION, kind: Result, payload, }
}

///|
/// Creates an error `result` envelope (`Host -> App`).
pub fn Envelope::result_err(id~ : String, error~ : DooTaskError) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["id"] = Json::string(id)
  payload["error"] = @json.to_json(error)
  { dootask: PROTOCOL_VERSION, kind: Result, payload, }
}

///|
/// Creates an `event` envelope (`Host -> App`).
pub fn Envelope::event(
  name~ : String,
  data~ : Json = Json::null(),
  id? : String,
) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["name"] = Json::string(name)
  payload["data"] = data
  if id is Some(event_id) {
    payload["id"] = Json::string(event_id)
  }
  { dootask: PROTOCOL_VERSION, kind: Event, payload, }
}

///|
/// Creates a `reply` envelope (`App -> Host`) for an event carrying an `id`.
pub fn Envelope::reply(id~ : String, value~ : Json) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["id"] = Json::string(id)
  payload["value"] = value
  { dootask: PROTOCOL_VERSION, kind: Reply, payload, }
}

///|
/// Creates a `callback` envelope (`Host -> App`).
pub fn Envelope::callback(
  fn_id~ : String,
  id~ : String,
  args~ : Array[Json] = [],
) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["fn"] = Json::string(fn_id)
  payload["id"] = Json::string(id)
  payload["args"] = Json::array(args)
  { dootask: PROTOCOL_VERSION, kind: Callback, payload, }
}

///|
/// Creates a successful `callback_result` envelope (`App -> Host`).
pub fn Envelope::callback_ok(id~ : String, value~ : Json) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["id"] = Json::string(id)
  payload["value"] = value
  { dootask: PROTOCOL_VERSION, kind: CallbackResult, payload, }
}

///|
/// Creates an error `callback_result` envelope (`App -> Host`).
pub fn Envelope::callback_err(id~ : String, error~ : DooTaskError) -> Envelope {
  let payload : Map[String, Json] = Map([])
  payload["id"] = Json::string(id)
  payload["error"] = @json.to_json(error)
  { dootask: PROTOCOL_VERSION, kind: CallbackResult, payload, }
}

///|
/// Serializes this envelope to a JSON string.
pub fn Envelope::to_json_string(self : Envelope) -> String {
  @json.to_json(self).stringify()
}

///|
/// Parses a Protocol v2 envelope from a JSON string.
pub fn Envelope::from_json_string(raw : StringView) -> Envelope raise {
  let json = @json.parse(raw)
  @json.from_json(json)
}

///|
/// Helper to read a string field from `payload`.
pub fn Envelope::get_string(self : Envelope, key : String) -> String? {
  match self.payload.get(key) {
    Some(String(s)) => Some(s)
    _ => None
  }
}

///|
/// Helper to read an integer field from `payload`.
pub fn Envelope::get_int(self : Envelope, key : String) -> Int32? {
  match self.payload.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    _ => None
  }
}

///|
/// Helper to read a raw JSON field from `payload`.
pub fn Envelope::get_field(self : Envelope, key : String) -> Json? {
  self.payload.get(key)
}

///|
pub impl ToJson for Envelope with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  for k, v in self.payload {
    obj[k] = v
  }
  obj["dootask"] = Json::number(self.dootask.to_double())
  obj["kind"] = @json.to_json(self.kind)
  Json::object(obj)
}

///|
pub impl @json.FromJson for Envelope with fn from_json(json, path) {
  let map = expect_object(json, path, "Envelope")
  let dootask = decode_int_required(map, "dootask", path)
  if dootask != PROTOCOL_VERSION {
    raise path
      .add_key("dootask")
      .error("unsupported envelope version: \{dootask}")
  }
  let kind : EnvelopeKind = decode_required(map, "kind", path)
  let payload : Map[String, Json] = Map([])
  for k, v in map {
    if k != "dootask" && k != "kind" {
      payload[k] = v
    }
  }
  { dootask, kind, payload, }
}
