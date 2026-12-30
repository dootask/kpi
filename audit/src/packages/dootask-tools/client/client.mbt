///|
/// Token renewal lead time: 10 minutes in milliseconds (Protocol v2 Section 3.1).
const TOKEN_RENEW_BEFORE_MS : Int64 = 600_000L

///|
priv struct Session {
  appid : String
  key : String
  mut env : @protocol.Env
  state : Map[String, Json]
  capabilities : Array[String]
}

///|
priv struct ListenerEntry {
  id : Int32
  handler : (Json) -> Unit
}

///|
priv struct BeforeCloseEntry {
  id : Int32
  handler : () -> @protocol.BeforeCloseReply
}

///|
priv struct NativeBackEntry {
  id : Int32
  indicator : Bool
  handler : (@protocol.NativeBackSource) -> Unit
}

///|
/// Stateful Protocol v2 browser client.
/// Most applications can use the top-level functions (`ready`, `get_theme`, ...),
/// which delegate to a lazily-initialized default `Client`.
struct Client {
  transport : Transport?
  mut connected : Bool
  mut handshake_done : Bool
  mut handshake_err : @protocol.DooTaskError?
  mut session : Session?
  mut token_value : String
  mut token_expired_at : Int64
  mut seq : Int32
  ready_waiters : Array[(Result[@protocol.Env, @protocol.DooTaskError]) -> Unit]
  pending_calls : Map[String, (Result[Json, @protocol.DooTaskError]) -> Unit]
  callbacks : Map[String, (Array[Json]) -> Result[Json, @protocol.DooTaskError]]
  event_listeners : Map[String, Array[ListenerEntry]]
  before_close_handlers : Array[BeforeCloseEntry]
  native_back_handlers : Array[NativeBackEntry]
  mut sent_native_back_indicator : Bool?
  install_escape : Bool
}

///|
/// Creates a `Client` using an explicit `Transport` (useful for custom hosts and tests).
pub fn Client::with_transport(
  transport : Transport?,
  install_escape~ : Bool = false,
) -> Client {
  {
    transport,
    connected: false,
    handshake_done: false,
    handshake_err: None,
    session: None,
    token_value: "",
    token_expired_at: 0L,
    seq: 0,
    ready_waiters: [],
    pending_calls: Map([]),
    callbacks: Map([]),
    event_listeners: Map([]),
    before_close_handlers: [],
    native_back_handlers: [],
    sent_native_back_indicator: None,
    install_escape,
  }
}

///|
/// Creates a `Client` by auto-detecting the browser host transport.
pub fn Client::new() -> Client {
  Client::with_transport(detect_transport(), install_escape=true)
}

///|
fn Client::next_id(self : Client, prefix : String) -> String {
  self.seq += 1
  "\{prefix}_\{self.seq}"
}

///|
fn Client::next_listener_id(self : Client) -> Int32 {
  self.seq += 1
  self.seq
}

///|
fn Client::send_envelope(self : Client, envelope : @protocol.Envelope) -> Unit {
  match self.transport {
    Some(tr) => (tr.send)(envelope)
    None => ()
  }
}

///|
fn Client::finish_handshake(
  self : Client,
  result : Result[@protocol.Env, @protocol.DooTaskError],
) -> Unit {
  if self.handshake_done {
    return
  }
  self.handshake_done = true
  match result {
    Ok(_) => ()
    Err(e) => self.handshake_err = Some(e)
  }
  let waiters = self.ready_waiters.copy()
  self.ready_waiters.clear()
  for waiter in waiters {
    waiter(result)
  }
}

///|
fn Client::ensure_connected(self : Client) -> Unit {
  if self.connected {
    return
  }
  self.connected = true
  match self.transport {
    None =>
      self.finish_handshake(
        Err(@protocol.Unsupported("not running in DooTask")),
      )
    Some(tr) => {
      let timer = js_set_timeout(
        () => {
          self.finish_handshake(
            Err(@protocol.Unsupported("no response from DooTask")),
          )
        },
        tr.hello_timeout_ms,
      )
      (tr.listen)(msg => self.handle_incoming(msg, tr.channel, timer))
      self.send_envelope(@protocol.Envelope::hello(sdk=@protocol.SDK_VERSION))
    }
  }
}

///|
fn Client::handle_incoming(
  self : Client,
  msg : @protocol.Envelope,
  channel : @protocol.Channel,
  hello_timer : JsTimer,
) -> Unit {
  match msg.kind {
    @protocol.Welcome => {
      js_clear_timeout(hello_timer)
      let proto = msg.get_int("protocol").unwrap_or(0)
      if proto != @protocol.PROTOCOL_VERSION {
        self.finish_handshake(
          Err(@protocol.VersionMismatch("DooTask speaks protocol \{proto}")),
        )
        return
      }
      self.token_value = msg.get_string("token").unwrap_or("")
      self.token_expired_at = match msg.get_field("token_expired_at") {
        Some(Number(n, ..)) => n.to_int64()
        _ => 0L
      }
      let raw_env : @protocol.Env = match msg.get_field("env") {
        Some(env_json) =>
          @json.from_json(env_json) catch {
            _ =>
              {
                channel,
                platform: @protocol.Web,
                presentation: None,
                mobile: false,
                protocol: proto,
              }
          }
        None =>
          {
            channel,
            platform: @protocol.Web,
            presentation: None,
            mobile: false,
            protocol: proto,
          }
      }
      let env : @protocol.Env = { ..raw_env, channel, }
      let state : Map[String, Json] = match msg.get_field("state") {
        Some(Object(m)) => m
        _ => Map([])
      }
      let capabilities : Array[String] = match msg.get_field("capabilities") {
        Some(Array(items)) => {
          let out : Array[String] = []
          for item in items {
            if item is String(s) {
              out.push(s)
            }
          }
          out
        }
        _ => []
      }
      self.session = Some({
        appid: msg.get_string("appid").unwrap_or(""),
        key: msg.get_string("key").unwrap_or(""),
        env,
        state,
        capabilities,
      })
      if self.install_escape {
        js_install_escape_forwarder(() => {
          self.send_call_fire_and_forget("sdk.escape", [])
        })
      }
      self.finish_handshake(Ok(env))
    }
    @protocol.Result => {
      let id = msg.get_string("id").unwrap_or("")
      match self.pending_calls.get(id) {
        Some(resolver) => {
          self.pending_calls.remove(id)
          match msg.get_field("error") {
            Some(err_json) =>
              resolver(Err(@protocol.DooTaskError::from_json_payload(err_json)))
            None => resolver(Ok(msg.get_field("value").unwrap_or(Json::null())))
          }
        }
        None => ()
      }
    }
    @protocol.Event => self.handle_event(msg)
    @protocol.Callback => self.handle_callback(msg)
    _ => ()
  }
}

///|
fn Client::handle_callback(self : Client, msg : @protocol.Envelope) -> Unit {
  let id = msg.get_string("id").unwrap_or("")
  let fn_id = msg.get_string("fn").unwrap_or("")
  let args : Array[Json] = match msg.get_field("args") {
    Some(Array(arr)) => arr
    _ => []
  }
  match self.callbacks.get(fn_id) {
    None =>
      self.send_envelope(
        @protocol.Envelope::callback_err(
          id~,
          error=@protocol.Unsupported("callback is gone"),
        ),
      )
    Some(cb) =>
      match cb(args) {
        Ok(value) =>
          self.send_envelope(@protocol.Envelope::callback_ok(id~, value~))
        Err(error) =>
          self.send_envelope(@protocol.Envelope::callback_err(id~, error~))
      }
  }
}

///|
fn Client::handle_event(self : Client, msg : @protocol.Envelope) -> Unit {
  let name = msg.get_string("name").unwrap_or("")
  let data = msg.get_field("data").unwrap_or(Json::null())
  if self.session is Some(sess) {
    if name == "theme" ||
      name == "language" ||
      name == "safe_area" ||
      name == "presentation" ||
      name == "capsule" {
      sess.state[name] = data
      if name == "presentation" {
        let parsed : @protocol.Presentation? = Some(@json.from_json(data)) catch {
          _ => None
        }
        sess.env = { ..sess.env, presentation: parsed, }
      }
    } else if name == "token" {
      if data is Object(map) {
        if map.get("token") is Some(String(t)) {
          self.token_value = t
        }
        if map.get("expired_at") is Some(Number(n, ..)) {
          self.token_expired_at = n.to_int64()
        }
      }
    }
  }
  if name == "native_back" {
    let source : @protocol.NativeBackSource = match data {
      Object(map) =>
        match map.get("source") {
          Some(String("escape")) => @protocol.Escape
          _ => @protocol.Back
        }
      _ => @protocol.Back
    }
    let len = self.native_back_handlers.length()
    if len > 0 {
      (self.native_back_handlers[len - 1].handler)(source)
    }
    return
  }
  if msg.get_string("id") is Some(reply_id) {
    // Event expecting a reply (e.g. `before_close`)
    let mut reply_val : Json = Json::boolean(true)
    if name == "before_close" {
      for entry in self.before_close_handlers {
        match (entry.handler)() {
          @protocol.Allow => ()
          @protocol.Block => {
            reply_val = Json::boolean(false)
            break
          }
          @protocol.Confirm(prompt) => {
            reply_val = Json::string(prompt)
            break
          }
        }
      }
    }
    self.send_envelope(@protocol.Envelope::reply(id=reply_id, value=reply_val))
    return
  }
  match self.event_listeners.get(name) {
    Some(entries) => {
      let snapshot = entries.copy()
      for entry in snapshot {
        (entry.handler)(data)
      }
    }
    None => ()
  }
}

///|
fn Client::on_ready(
  self : Client,
  cb : (Result[@protocol.Env, @protocol.DooTaskError]) -> Unit,
) -> Unit {
  self.ensure_connected()
  if self.handshake_done {
    match self.session {
      Some(sess) => cb(Ok(sess.env))
      None =>
        cb(
          Err(
            self.handshake_err.unwrap_or(
              @protocol.Unsupported("not running in DooTask"),
            ),
          ),
        )
    }
  } else {
    self.ready_waiters.push(cb)
  }
}

///|
/// Waits for the Protocol v2 `hello`/`welcome` handshake to complete.
pub async fn Client::ready(
  self : Client,
) -> @protocol.Env raise @protocol.DooTaskError {
  let promise = js_create_env_promise(resolve => self.on_ready(resolve))
  let res = promise.wait() catch {
    e => raise @protocol.ApiError(e.to_string(), data=None)
  }
  match res {
    Ok(env) => env
    Err(err) => raise err
  }
}

///|
/// Returns `true` if running inside a DooTask host, without throwing.
pub async fn Client::is_hosted(self : Client) -> Bool {
  try {
    let _ = self.ready()
    true
  } catch {
    _ => false
  }
}

///|
/// Sends a `call` envelope once handshake completes, ignoring the result.
fn Client::send_call_fire_and_forget(
  self : Client,
  method_name : String,
  args : Array[Json],
) -> Unit {
  self.on_ready(res => {
    if res is Ok(_) {
      let id = self.next_id("c")
      self.send_envelope(@protocol.Envelope::call(id~, method_name~, args~))
    }
  })
}

///|
/// Performs a Protocol v2 RPC call and awaits its `result`.
pub async fn Client::call(
  self : Client,
  method_name : String,
  args~ : Array[Json] = [],
) -> Json raise @protocol.DooTaskError {
  let _ = self.ready()
  let promise = js_create_json_promise(resolve => {
    let id = self.next_id("c")
    self.pending_calls[id] = resolve
    self.send_envelope(@protocol.Envelope::call(id~, method_name~, args~))
  })
  let res = promise.wait() catch {
    e => raise @protocol.ApiError(e.to_string(), data=None)
  }
  match res {
    Ok(val) => val
    Err(err) => raise err
  }
}

///|
/// Registers a callback function for host-invoked RPC callbacks (`{ "__fn": id }`),
/// returning the callback identifier.
fn Client::register_callback(
  self : Client,
  cb : (Array[Json]) -> Result[Json, @protocol.DooTaskError],
) -> String {
  let fn_id = self.next_id("fn")
  self.callbacks[fn_id] = cb
  fn_id
}

///|
/// Subscribes to a named Protocol v2 host event, returning an unsubscribe function.
pub fn Client::listen(
  self : Client,
  name : String,
  handler : (Json) -> Unit,
) -> () -> Unit {
  let id = self.next_listener_id()
  let list = match self.event_listeners.get(name) {
    Some(existing) => existing
    None => {
      let created : Array[ListenerEntry] = []
      self.event_listeners[name] = created
      created
    }
  }
  list.push({ id, handler, })
  () => {
    match self.event_listeners.get(name) {
      Some(arr) => {
        let mut idx = -1
        for i, item in arr {
          if item.id == id {
            idx = i
            break
          }
        }
        if idx >= 0 {
          let _ = arr.remove(idx)
        }
      }
      None => ()
    }
  }
}

///|
fn Client::state_field(self : Client, key : String) -> Json? {
  match self.session {
    Some(sess) => sess.state.get(key)
    None => None
  }
}

///|
/// Returns the host environment descriptor.
pub async fn Client::get_env(
  self : Client,
) -> @protocol.Env raise @protocol.DooTaskError {
  self.ready()
}

///|
/// Returns the MicroApp ID negotiated during `welcome`.
pub async fn Client::appid(
  self : Client,
) -> String raise @protocol.DooTaskError {
  let _ = self.ready()
  match self.session {
    Some(sess) => sess.appid
    None => ""
  }
}

///|
/// Returns the menu entry key negotiated during `welcome`.
pub async fn Client::menu_key(
  self : Client,
) -> String raise @protocol.DooTaskError {
  let _ = self.ready()
  match self.session {
    Some(sess) => sess.key
    None => ""
  }
}

///|
/// Returns the list of capabilities advertised by the DooTask host.
pub async fn Client::capabilities(
  self : Client,
) -> Array[String] raise @protocol.DooTaskError {
  let _ = self.ready()
  match self.session {
    Some(sess) => sess.capabilities.copy()
    None => []
  }
}

///|
/// Returns whether the host supports the given SDK method name.
pub async fn Client::is_supported(self : Client, name : String) -> Bool {
  try {
    let caps = self.capabilities()
    caps.contains(name)
  } catch {
    _ => false
  }
}

///|
/// Returns host system information (`{ version, title, baseUrl }`).
pub async fn Client::get_system_info(
  self : Client,
) -> @protocol.SystemInfo raise @protocol.DooTaskError {
  let _ = self.ready()
  match self.state_field("system") {
    Some(raw) =>
      @json.from_json(raw) catch {
        e => raise @protocol.ApiError(e.to_string(), data=None)
      }
    None => { version: "", title: "", base_url: "", }
  }
}

///|
/// Returns the current UI theme (`Light` or `Dark`).
pub async fn Client::get_theme(
  self : Client,
) -> @protocol.Theme raise @protocol.DooTaskError {
  let _ = self.ready()
  match self.state_field("theme") {
    Some(raw) => @json.from_json(raw) catch { _ => @protocol.Light }
    None => @protocol.Light
  }
}

///|
/// Subscribes to theme changes. Returns an unsubscribe function.
pub fn Client::on_theme_change(
  self : Client,
  cb : (@protocol.Theme) -> Unit,
) -> () -> Unit {
  self.listen("theme", raw => {
    try {
      let theme : @protocol.Theme = @json.from_json(raw)
      cb(theme)
    } catch {
      _ => ()
    }
  })
}

///|
/// Returns the current host language code (e.g. `"zh"`, `"en"`).
pub async fn Client::get_language(
  self : Client,
) -> String raise @protocol.DooTaskError {
  let _ = self.ready()
  match self.state_field("language") {
    Some(String(lang)) => lang
    _ => "en"
  }
}

///|
/// Subscribes to language changes. Returns an unsubscribe function.
pub fn Client::on_language_change(
  self : Client,
  cb : (String) -> Unit,
) -> () -> Unit {
  self.listen("language", raw => if raw is String(lang) { cb(lang) })
}

///|
/// Returns top/bottom safe area insets.
pub async fn Client::get_safe_area(
  self : Client,
) -> @protocol.SafeArea raise @protocol.DooTaskError {
  let _ = self.ready()
  match self.state_field("safe_area") {
    Some(raw) => @json.from_json(raw) catch { _ => { top: 0.0, bottom: 0.0, } }
    None => { top: 0.0, bottom: 0.0, }
  }
}

///|
/// Subscribes to safe area changes. Returns an unsubscribe function.
pub fn Client::on_safe_area_change(
  self : Client,
  cb : (@protocol.SafeArea) -> Unit,
) -> () -> Unit {
  self.listen("safe_area", raw => {
    try {
      let area : @protocol.SafeArea = @json.from_json(raw)
      cb(area)
    } catch {
      _ => ()
    }
  })
}

///|
/// Returns the current capsule position and dimensions.
pub async fn Client::get_capsule_rect(
  self : Client,
) -> @protocol.CapsuleRect raise @protocol.DooTaskError {
  let _ = self.ready()
  match self.state_field("capsule") {
    Some(raw) =>
      @json.from_json(raw) catch {
        _ => { top: 0.0, right: 0.0, width: 0.0, height: 0.0, }
      }
    None => { top: 0.0, right: 0.0, width: 0.0, height: 0.0, }
  }
}

///|
/// Subscribes to capsule position/size changes. Returns an unsubscribe function.
pub fn Client::on_capsule_change(
  self : Client,
  cb : (@protocol.CapsuleRect) -> Unit,
) -> () -> Unit {
  self.listen("capsule", raw => {
    try {
      let rect : @protocol.CapsuleRect = @json.from_json(raw)
      cb(rect)
    } catch {
      _ => ()
    }
  })
}

///|
/// Returns the application token (`dta_...`), automatically renewing it via
/// `getAppToken` when less than 10 minutes remain before expiration.
pub async fn Client::get_app_token(
  self : Client,
) -> String raise @protocol.DooTaskError {
  let _ = self.ready()
  let now = js_now_ms().to_int64()
  if self.token_value == "" ||
    self.token_expired_at - now < TOKEN_RENEW_BEFORE_MS {
    let raw = self.call("getAppToken")
    if raw is Object(map) {
      if map.get("token") is Some(String(t)) {
        self.token_value = t
      }
      if map.get("expired_at") is Some(Number(n, ..)) {
        self.token_expired_at = n.to_int64()
      }
    }
  }
  self.token_value
}

///|
/// Returns the current authenticated user's profile.
pub async fn Client::get_user_info(
  self : Client,
) -> @protocol.UserInfo raise @protocol.DooTaskError {
  let raw = self.call("getUserInfo")
  @json.from_json(raw) catch {
    e => raise @protocol.ApiError(e.to_string(), data=None)
  }
}

///|
/// Fetches basic user profiles by IDs (`fetchUsers`).
pub async fn Client::fetch_users(
  self : Client,
  ids : Array[Int32],
) -> Array[@protocol.UserBasic] raise @protocol.DooTaskError {
  let id_json = Json::array(ids.map(id => Json::number(id.to_double())))
  let raw = self.call("fetchUsers", args=[id_json])
  match raw {
    Array(items) => {
      let users : Array[@protocol.UserBasic] = []
      for item in items {
        let user : @protocol.UserBasic = @json.from_json(item) catch {
          e => raise @protocol.ApiError(e.to_string(), data=None)
        }
        users.push(user)
      }
      users
    }
    _ =>
      raise @protocol.ApiError("expected array from fetchUsers", data=Some(raw))
  }
}

///|
/// Calls a DooTask host API path declared in `permissions`.
pub async fn Client::request(
  self : Client,
  path : String,
  method_name~ : String = "GET",
  data? : Json,
  headers? : Map[String, String],
) -> Json raise @protocol.DooTaskError {
  let opts : Map[String, Json] = Map([])
  let norm_method = if method_name == "POST" || method_name == "post" {
    "post"
  } else {
    "get"
  }
  opts["method"] = Json::string(norm_method)
  if data is Some(d) {
    opts["data"] = d
  }
  if headers is Some(h) {
    let hdr_obj : Map[String, Json] = Map([])
    for k, v in h {
      hdr_obj[k] = Json::string(v)
    }
    opts["headers"] = Json::object(hdr_obj)
  }
  self.call("request", args=[Json::string(path), Json::object(opts)])
}

///|
pub async fn Client::toast_success(
  self : Client,
  text : String,
) -> Unit raise @protocol.DooTaskError {
  let _ = self.call("toast.success", args=[Json::string(text)])
}

///|
pub async fn Client::toast_error(
  self : Client,
  text : String,
) -> Unit raise @protocol.DooTaskError {
  let _ = self.call("toast.error", args=[Json::string(text)])
}

///|
pub async fn Client::toast_warning(
  self : Client,
  text : String,
) -> Unit raise @protocol.DooTaskError {
  let _ = self.call("toast.warning", args=[Json::string(text)])
}

///|
pub async fn Client::toast_info(
  self : Client,
  text : String,
) -> Unit raise @protocol.DooTaskError {
  let _ = self.call("toast.info", args=[Json::string(text)])
}

///|
/// Shows a confirmation dialog and returns `true` when confirmed, `false` otherwise.
pub async fn Client::dialog_confirm(
  self : Client,
  options : @protocol.DialogOptions,
) -> Bool raise @protocol.DooTaskError {
  let raw = self.call("dialog.confirm", args=[@json.to_json(options)])
  raw is True
}

///|
/// Opens the host user/group picker. Raises `Cancelled` if the user dismisses it.
pub async fn Client::select_users(
  self : Client,
  options~ : @protocol.SelectUsersOptions = @protocol.SelectUsersOptions::new(),
  before_submit? : (@protocol.SelectedIds) -> Bool,
) -> @protocol.SelectedIds raise @protocol.DooTaskError {
  let opts_map : Map[String, Json] = match @json.to_json(options) {
    Object(m) => m
    _ => Map([])
  }
  let mut fn_id_opt : String? = None
  if before_submit is Some(cb) {
    let fn_id = self.register_callback(args => {
      let selected : @protocol.SelectedIds = match args.get(0) {
        Some(v) => @json.from_json(v) catch { _ => { users: [], groups: [], } }
        None => { users: [], groups: [], }
      }
      Ok(Json::boolean(cb(selected)))
    })
    fn_id_opt = Some(fn_id)
    let fn_ref : Map[String, Json] = Map([])
    fn_ref["__fn"] = Json::string(fn_id)
    opts_map["beforeSubmit"] = Json::object(fn_ref)
  }
  defer (if fn_id_opt is Some(fid) { self.callbacks.remove(fid) })
  let raw = self.call("selectUsers", args=[Json::object(opts_map)])
  @json.from_json(raw) catch {
    e => raise @protocol.ApiError(e.to_string(), data=None)
  }
}

///|
pub async fn Client::open_task(
  self : Client,
  id : Int32,
) -> Unit raise @protocol.DooTaskError {
  let _ = self.call("openTask", args=[Json::number(id.to_double())])
}

///|
pub async fn Client::add_task(
  self : Client,
  params~ : @protocol.AddTaskParams = @protocol.AddTaskParams::new(),
) -> Unit raise @protocol.DooTaskError {
  let _ = self.call("addTask", args=[@json.to_json(params)])
}

///|
pub async fn Client::open_dialog(
  self : Client,
  id : Int32,
) -> Unit raise @protocol.DooTaskError {
  let _ = self.call("openDialog", args=[Json::number(id.to_double())])
}

///|
pub async fn Client::open_user_card(
  self : Client,
  userid : Int32,
) -> Unit raise @protocol.DooTaskError {
  let _ = self.call("openUserCard", args=[Json::number(userid.to_double())])
}

///|
fn Client::sync_native_back(self : Client) -> Unit {
  let len = self.native_back_handlers.length()
  let next_indicator : Bool? = if len > 0 {
    Some(self.native_back_handlers[len - 1].indicator)
  } else {
    None
  }
  if next_indicator == self.sent_native_back_indicator {
    return
  }
  self.sent_native_back_indicator = next_indicator
  let arg : Json = match next_indicator {
    None => Json::boolean(false)
    Some(ind) => {
      let obj : Map[String, Json] = Map([])
      obj["indicator"] = Json::boolean(ind)
      Json::object(obj)
    }
  }
  self.send_call_fire_and_forget("sdk.onNativeBack", [arg])
}

///|
/// Registers a LIFO native back handler (back button, swipe-back, Escape).
/// Returns an unregister function.
pub fn Client::on_native_back(
  self : Client,
  cb : (@protocol.NativeBackSource) -> Unit,
  indicator~ : Bool = true,
) -> () -> Unit {
  let id = self.next_listener_id()
  self.native_back_handlers.push({ id, indicator, handler: cb, })
  self.sync_native_back()
  () => {
    let mut idx = -1
    for i, item in self.native_back_handlers {
      if item.id == id {
        idx = i
        break
      }
    }
    if idx >= 0 {
      let _ = self.native_back_handlers.remove(idx)
      self.sync_native_back()
    }
  }
}

///|
/// Registers a `before_close` handler. Returns an unregister function.
pub fn Client::on_before_close(
  self : Client,
  cb : () -> @protocol.BeforeCloseReply,
) -> () -> Unit {
  let first = self.before_close_handlers.is_empty()
  let id = self.next_listener_id()
  self.before_close_handlers.push({ id, handler: cb, })
  if first {
    self.send_call_fire_and_forget("sdk.onBeforeClose", [Json::boolean(true)])
  }
  () => {
    let mut idx = -1
    for i, item in self.before_close_handlers {
      if item.id == id {
        idx = i
        break
      }
    }
    if idx >= 0 {
      let _ = self.before_close_handlers.remove(idx)
      if self.before_close_handlers.is_empty() {
        self.send_call_fire_and_forget("sdk.onBeforeClose", [
          Json::boolean(false),
        ])
      }
    }
  }
}

///|
/// Closes the current MicroApp window directly without prompting `on_before_close`.
pub async fn Client::close(self : Client) -> Unit raise @protocol.DooTaskError {
  let _ = self.call("close")
}
