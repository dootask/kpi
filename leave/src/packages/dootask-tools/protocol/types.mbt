///|
/// UI theme mode.
#derive(Eq, @debug.Debug)
pub(all) enum Theme {
  Light
  Dark
}

///|
pub impl ToJson for Theme with fn to_json(self) {
  match self {
    Light => Json::string("light")
    Dark => Json::string("dark")
  }
}

///|
pub impl @json.FromJson for Theme with fn from_json(json, path) {
  match json {
    String("light") => Light
    String("dark") => Dark
    _ => raise path.error("invalid Theme: expected \"light\" or \"dark\"")
  }
}

///|
/// Window presentation mode.
#derive(Eq, @debug.Debug)
pub(all) enum Presentation {
  Page
  Window
}

///|
pub impl ToJson for Presentation with fn to_json(self) {
  match self {
    Page => Json::string("page")
    Window => Json::string("window")
  }
}

///|
pub impl @json.FromJson for Presentation with fn from_json(json, path) {
  match json {
    String("page") => Page
    String("window") => Window
    _ =>
      raise path.error("invalid Presentation: expected \"page\" or \"window\"")
  }
}

///|
/// Communication channel between the MicroApp and the DooTask host.
#derive(Eq, @debug.Debug)
pub(all) enum Channel {
  Frame
  Inline
  Electron
  App
  Bridge
}

///|
pub impl ToJson for Channel with fn to_json(self) {
  match self {
    Frame => Json::string("frame")
    Inline => Json::string("inline")
    Electron => Json::string("electron")
    App => Json::string("app")
    Bridge => Json::string("bridge")
  }
}

///|
pub impl @json.FromJson for Channel with fn from_json(json, path) {
  match json {
    String("frame") => Frame
    String("inline") => Inline
    String("electron") => Electron
    String("app") => App
    String("bridge") => Bridge
    _ => raise path.error("invalid Channel")
  }
}

///|
/// Host runtime platform.
#derive(Eq, @debug.Debug)
pub(all) enum Platform {
  Web
  Electron
  App
}

///|
pub impl ToJson for Platform with fn to_json(self) {
  match self {
    Web => Json::string("web")
    Electron => Json::string("electron")
    App => Json::string("app")
  }
}

///|
pub impl @json.FromJson for Platform with fn from_json(json, path) {
  match json {
    String("web") => Web
    String("electron") => Electron
    String("app") => App
    _ => raise path.error("invalid Platform")
  }
}

///|
/// Runtime environment returned by `ready()` / `get_env()`.
#derive(Eq, @debug.Debug)
pub(all) struct Env {
  channel : Channel
  platform : Platform
  presentation : Presentation?
  mobile : Bool
  protocol : Int32
}

///|
pub impl ToJson for Env with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["channel"] = @json.to_json(self.channel)
  obj["platform"] = @json.to_json(self.platform)
  obj["presentation"] = match self.presentation {
    Some(p) => @json.to_json(p)
    None => Json::null()
  }
  obj["mobile"] = Json::boolean(self.mobile)
  obj["protocol"] = Json::number(self.protocol.to_double())
  Json::object(obj)
}

///|
pub impl @json.FromJson for Env with fn from_json(json, path) {
  let map = expect_object(json, path, "Env")
  let channel : Channel = decode_required(map, "channel", path)
  let platform : Platform = decode_required(map, "platform", path)
  let presentation : Presentation? = match map.get("presentation") {
    None | Some(Null) => None
    Some(v) => Some(@json.from_json(v, path=path.add_key("presentation")))
  }
  let mobile : Bool = decode_bool_or(map, "mobile", false)
  let protocol : Int32 = decode_int_or(map, "protocol", PROTOCOL_VERSION)
  { channel, platform, presentation, mobile, protocol, }
}

///|
/// Top and bottom safe area insets in logical pixels.
#derive(Eq, @debug.Debug)
pub(all) struct SafeArea {
  top : Double
  bottom : Double
}

///|
pub impl ToJson for SafeArea with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["top"] = Json::number(self.top)
  obj["bottom"] = Json::number(self.bottom)
  Json::object(obj)
}

///|
pub impl @json.FromJson for SafeArea with fn from_json(json, path) {
  let map = expect_object(json, path, "SafeArea")
  {
    top: decode_double_or(map, "top", 0.0),
    bottom: decode_double_or(map, "bottom", 0.0),
  }
}

///|
/// Position and size of the floating capsule in immersive windows.
#derive(Eq, @debug.Debug)
pub(all) struct CapsuleRect {
  top : Double
  right : Double
  width : Double
  height : Double
}

///|
pub impl ToJson for CapsuleRect with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["top"] = Json::number(self.top)
  obj["right"] = Json::number(self.right)
  obj["width"] = Json::number(self.width)
  obj["height"] = Json::number(self.height)
  Json::object(obj)
}

///|
pub impl @json.FromJson for CapsuleRect with fn from_json(json, path) {
  let map = expect_object(json, path, "CapsuleRect")
  {
    top: decode_double_or(map, "top", 0.0),
    right: decode_double_or(map, "right", 0.0),
    width: decode_double_or(map, "width", 0.0),
    height: decode_double_or(map, "height", 0.0),
  }
}

///|
/// DooTask host system information (`{ version, title, baseUrl }`).
#derive(Eq, @debug.Debug)
pub(all) struct SystemInfo {
  version : String
  title : String
  base_url : String
}

///|
pub impl ToJson for SystemInfo with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["version"] = Json::string(self.version)
  obj["title"] = Json::string(self.title)
  obj["baseUrl"] = Json::string(self.base_url)
  Json::object(obj)
}

///|
pub impl @json.FromJson for SystemInfo with fn from_json(json, path) {
  let map = expect_object(json, path, "SystemInfo")
  let base_url = match map.get("baseUrl") {
    Some(String(s)) => s
    _ => decode_string_or(map, "base_url", "")
  }
  {
    version: decode_string_or(map, "version", ""),
    title: decode_string_or(map, "title", ""),
    base_url,
  }
}

///|
/// Authenticated user profile (compatible with both Protocol v2 and DooTask HTTP APIs).
#derive(Eq, @debug.Debug)
pub(all) struct UserInfo {
  userid : Int32
  nickname : String
  email : String
  userimg : String
  identity : Array[String]
  department : Array[Int32]
  profession : String
  tel : String
  bot : Bool
  created_at : String
  department_name : String
}

///|
pub impl ToJson for UserInfo with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["userimg"] = Json::string(self.userimg)
  obj["identity"] = Json::array(self.identity.map(Json::string))
  obj["department"] = Json::array(
    self.department.map(id => Json::number(id.to_double())),
  )
  obj["profession"] = Json::string(self.profession)
  obj["tel"] = Json::string(self.tel)
  obj["bot"] = Json::boolean(self.bot)
  obj["created_at"] = Json::string(self.created_at)
  obj["department_name"] = Json::string(self.department_name)
  Json::object(obj)
}

///|
pub impl @json.FromJson for UserInfo with fn from_json(json, path) {
  let map = expect_object(json, path, "UserInfo")
  {
    userid: decode_int_required(map, "userid", path),
    nickname: decode_string_or(map, "nickname", ""),
    email: decode_string_or(map, "email", ""),
    userimg: decode_string_or(map, "userimg", ""),
    identity: decode_string_array_or(map, "identity"),
    department: decode_int_array_or(map, "department"),
    profession: decode_string_or(map, "profession", ""),
    tel: decode_string_or(map, "tel", ""),
    bot: decode_bool_or(map, "bot", false),
    created_at: decode_string_or(map, "created_at", ""),
    department_name: decode_string_or(map, "department_name", ""),
  }
}

///|
/// Basic user information returned by `fetchUsers` / `/api/users/basic`.
#derive(Eq, @debug.Debug)
pub(all) struct UserBasic {
  userid : Int32
  nickname : String
  email : String
  userimg : String
  department : Array[Int32]
  profession : String
  bot : Bool
  online : Bool
  line_at : String
  department_name : String
}

///|
pub impl ToJson for UserBasic with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["userimg"] = Json::string(self.userimg)
  obj["department"] = Json::array(
    self.department.map(id => Json::number(id.to_double())),
  )
  obj["profession"] = Json::string(self.profession)
  obj["bot"] = Json::boolean(self.bot)
  obj["online"] = Json::boolean(self.online)
  obj["line_at"] = Json::string(self.line_at)
  obj["department_name"] = Json::string(self.department_name)
  Json::object(obj)
}

///|
pub impl @json.FromJson for UserBasic with fn from_json(json, path) {
  let map = expect_object(json, path, "UserBasic")
  {
    userid: decode_int_required(map, "userid", path),
    nickname: decode_string_or(map, "nickname", ""),
    email: decode_string_or(map, "email", ""),
    userimg: decode_string_or(map, "userimg", ""),
    department: decode_int_array_or(map, "department"),
    profession: decode_string_or(map, "profession", ""),
    bot: decode_bool_or(map, "bot", false),
    online: decode_bool_or(map, "online", false),
    line_at: decode_string_or(map, "line_at", ""),
    department_name: decode_string_or(map, "department_name", ""),
  }
}

///|
/// Button style for dialogs (`primary` | `danger` | `warning`).
#derive(Eq, @debug.Debug)
pub(all) enum DialogOkType {
  Primary
  Danger
  Warning
}

///|
pub impl ToJson for DialogOkType with fn to_json(self) {
  match self {
    Primary => Json::string("primary")
    Danger => Json::string("danger")
    Warning => Json::string("warning")
  }
}

///|
pub impl @json.FromJson for DialogOkType with fn from_json(json, path) {
  match json {
    String("primary") => Primary
    String("danger") => Danger
    String("warning") => Warning
    _ => raise path.error("invalid DialogOkType")
  }
}

///|
/// Options for `dialog_confirm` and other host dialogs.
#derive(Eq, @debug.Debug)
pub(all) struct DialogOptions {
  title : String
  content : String?
  ok_text : String?
  ok_type : DialogOkType?
  cancel_text : String?
  width : Int32?
}

///|
pub fn DialogOptions::new(
  title : String,
  content? : String,
  ok_text? : String,
  ok_type? : DialogOkType,
  cancel_text? : String,
  width? : Int32,
) -> DialogOptions {
  { title, content, ok_text, ok_type, cancel_text, width, }
}

///|
pub impl ToJson for DialogOptions with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["title"] = Json::string(self.title)
  if self.content is Some(v) {
    obj["content"] = Json::string(v)
  }
  if self.ok_text is Some(v) {
    obj["okText"] = Json::string(v)
  }
  if self.ok_type is Some(v) {
    obj["okType"] = @json.to_json(v)
  }
  if self.cancel_text is Some(v) {
    obj["cancelText"] = Json::string(v)
  }
  if self.width is Some(v) {
    obj["width"] = Json::number(v.to_double())
  }
  Json::object(obj)
}

///|
/// Result returned by `select_users`.
#derive(Eq, @debug.Debug)
pub(all) struct SelectedIds {
  users : Array[Int32]
  groups : Array[Int32]
}

///|
pub impl ToJson for SelectedIds with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["users"] = Json::array(self.users.map(id => Json::number(id.to_double())))
  obj["groups"] = Json::array(
    self.groups.map(id => Json::number(id.to_double())),
  )
  Json::object(obj)
}

///|
pub impl @json.FromJson for SelectedIds with fn from_json(json, path) {
  let map = expect_object(json, path, "SelectedIds")
  {
    users: decode_int_array_or(map, "users"),
    groups: decode_int_array_or(map, "groups"),
  }
}

///|
/// Options for `select_users`.
#derive(Eq, @debug.Debug)
pub(all) struct SelectUsersOptions {
  selected : Array[Int32]?
  locked : Array[Int32]?
  disabled : Array[Int32]?
  max : Int32?
  project_id : Int32?
  dialog_id : Int32?
  include_bots : Bool?
  include_disabled : Bool?
  include_groups : Bool?
  only_groups : Bool?
  title : String?
  placeholder : String?
}

///|
pub fn SelectUsersOptions::new(
  selected? : Array[Int32],
  locked? : Array[Int32],
  disabled? : Array[Int32],
  max? : Int32,
  project_id? : Int32,
  dialog_id? : Int32,
  include_bots? : Bool,
  include_disabled? : Bool,
  include_groups? : Bool,
  only_groups? : Bool,
  title? : String,
  placeholder? : String,
) -> SelectUsersOptions {
  {
    selected,
    locked,
    disabled,
    max,
    project_id,
    dialog_id,
    include_bots,
    include_disabled,
    include_groups,
    only_groups,
    title,
    placeholder,
  }
}

///|
pub impl ToJson for SelectUsersOptions with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  if self.selected is Some(v) {
    obj["selected"] = Json::array(v.map(id => Json::number(id.to_double())))
  }
  if self.locked is Some(v) {
    obj["locked"] = Json::array(v.map(id => Json::number(id.to_double())))
  }
  if self.disabled is Some(v) {
    obj["disabled"] = Json::array(v.map(id => Json::number(id.to_double())))
  }
  if self.max is Some(v) {
    obj["max"] = Json::number(v.to_double())
  }
  if self.project_id is Some(v) {
    obj["projectId"] = Json::number(v.to_double())
  }
  if self.dialog_id is Some(v) {
    obj["dialogId"] = Json::number(v.to_double())
  }
  if self.include_bots is Some(v) {
    obj["includeBots"] = Json::boolean(v)
  }
  if self.include_disabled is Some(v) {
    obj["includeDisabled"] = Json::boolean(v)
  }
  if self.include_groups is Some(v) {
    obj["includeGroups"] = Json::boolean(v)
  }
  if self.only_groups is Some(v) {
    obj["onlyGroups"] = Json::boolean(v)
  }
  if self.title is Some(v) {
    obj["title"] = Json::string(v)
  }
  if self.placeholder is Some(v) {
    obj["placeholder"] = Json::string(v)
  }
  Json::object(obj)
}

///|
/// Parameters for `add_task`.
#derive(Eq, @debug.Debug)
pub(all) struct AddTaskParams {
  project_id : Int32?
  column_id : Int32?
  name : String?
  content : String?
  times : (String, String)?
  owner : Array[Int32]?
}

///|
pub fn AddTaskParams::new(
  project_id? : Int32,
  column_id? : Int32,
  name? : String,
  content? : String,
  times? : (String, String),
  owner? : Array[Int32],
) -> AddTaskParams {
  { project_id, column_id, name, content, times, owner, }
}

///|
pub impl ToJson for AddTaskParams with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  if self.project_id is Some(v) {
    obj["projectId"] = Json::number(v.to_double())
  }
  if self.column_id is Some(v) {
    obj["columnId"] = Json::number(v.to_double())
  }
  if self.name is Some(v) {
    obj["name"] = Json::string(v)
  }
  if self.content is Some(v) {
    obj["content"] = Json::string(v)
  }
  if self.times is Some((start_at, end_at)) {
    obj["times"] = Json::array([Json::string(start_at), Json::string(end_at)])
  }
  if self.owner is Some(v) {
    obj["owner"] = Json::array(v.map(id => Json::number(id.to_double())))
  }
  Json::object(obj)
}

///|
/// Origin of a `native_back` event (`escape` or `back`).
#derive(Eq, @debug.Debug)
pub(all) enum NativeBackSource {
  Escape
  Back
}

///|
pub impl ToJson for NativeBackSource with fn to_json(self) {
  match self {
    Escape => Json::string("escape")
    Back => Json::string("back")
  }
}

///|
pub impl @json.FromJson for NativeBackSource with fn from_json(json, path) {
  match json {
    String("escape") => Escape
    String("back") => Back
    _ => raise path.error("invalid NativeBackSource")
  }
}

///|
/// Reply returned by an `on_before_close` handler.
#derive(Eq, @debug.Debug)
pub(all) enum BeforeCloseReply {
  Allow
  Block
  Confirm(String)
}

///|
pub impl ToJson for BeforeCloseReply with fn to_json(self) {
  match self {
    Allow => Json::boolean(true)
    Block => Json::boolean(false)
    Confirm(prompt) => Json::string(prompt)
  }
}

///|
/// Semantic color tone for Protocol v2 message cards (Section 5).
#derive(Eq, @debug.Debug)
pub(all) enum CardTone {
  Success
  Danger
  Warning
  Info
  Muted
}

///|
pub impl ToJson for CardTone with fn to_json(self) {
  match self {
    Success => Json::string("success")
    Danger => Json::string("danger")
    Warning => Json::string("warning")
    Info => Json::string("info")
    Muted => Json::string("muted")
  }
}

///|
pub impl @json.FromJson for CardTone with fn from_json(json, path) {
  match json {
    String("success") => Success
    String("danger") => Danger
    String("warning") => Warning
    String("info") => Info
    String("muted") => Muted
    _ => raise path.error("invalid CardTone")
  }
}

///|
/// Status badge inside a message card header.
#derive(Eq, @debug.Debug)
pub(all) struct CardStatus {
  text : String
  tone : CardTone
}

///|
pub impl ToJson for CardStatus with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["text"] = Json::string(self.text)
  obj["tone"] = @json.to_json(self.tone)
  Json::object(obj)
}

///|
/// Header of a Protocol v2 message card.
#derive(Eq, @debug.Debug)
pub(all) struct CardHeader {
  title : String
  icon : String?
  status : CardStatus?
}

///|
pub impl ToJson for CardHeader with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["title"] = Json::string(self.title)
  if self.icon is Some(v) {
    obj["icon"] = Json::string(v)
  }
  if self.status is Some(v) {
    obj["status"] = @json.to_json(v)
  }
  Json::object(obj)
}

///|
/// Key-value field displayed inside a message card.
#derive(Eq, @debug.Debug)
pub(all) struct CardField {
  label : String
  value : String
}

///|
pub impl ToJson for CardField with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["label"] = Json::string(self.label)
  obj["value"] = Json::string(self.value)
  Json::object(obj)
}

///|
/// Action target triggered when clicking a message card button.
#derive(Eq, @debug.Debug)
pub(all) enum CardActionTarget {
  Open(String)
  Call(String)
}

///|
pub impl ToJson for CardActionTarget with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  match self {
    Open(key) => obj["open"] = Json::string(key)
    Call(handler) => obj["call"] = Json::string(handler)
  }
  Json::object(obj)
}

///|
/// Action button on a Protocol v2 message card.
#derive(Eq, @debug.Debug)
pub(all) struct CardAction {
  label : String
  style : String?
  action : CardActionTarget
}

///|
pub impl ToJson for CardAction with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["label"] = Json::string(self.label)
  if self.style is Some(v) {
    obj["style"] = Json::string(v)
  }
  obj["action"] = @json.to_json(self.action)
  Json::object(obj)
}

///|
/// Protocol v2 Message Card payload (`version: 1`).
#derive(Eq, @debug.Debug)
pub(all) struct MessageCard {
  version : Int32
  header : CardHeader
  fields : Array[CardField]
  text : String?
  actions : Array[CardAction]
}

///|
pub fn MessageCard::new(
  header : CardHeader,
  fields~ : Array[CardField] = [],
  text? : String,
  actions~ : Array[CardAction] = [],
  version~ : Int32 = 1,
) -> MessageCard {
  { version, header, fields, text, actions, }
}

///|
pub impl ToJson for MessageCard with fn to_json(self) {
  let obj : Map[String, Json] = Map([])
  obj["version"] = Json::number(self.version.to_double())
  obj["header"] = @json.to_json(self.header)
  if !self.fields.is_empty() {
    obj["fields"] = Json::array(self.fields.map(f => @json.to_json(f)))
  }
  if self.text is Some(v) {
    obj["text"] = Json::string(v)
  }
  if !self.actions.is_empty() {
    obj["actions"] = Json::array(self.actions.map(a => @json.to_json(a)))
  }
  Json::object(obj)
}

///|
fn expect_object(
  json : Json,
  path : @json.DecodeContext,
  type_name : String,
) -> Map[String, Json] raise @json.JsonDecodeError {
  match json {
    Object(map) => map
    _ => raise path.error("expected \{type_name} JSON object")
  }
}

///|
fn[T : @json.FromJson] decode_required(
  map : Map[String, Json],
  key : String,
  path : @json.DecodeContext,
) -> T raise @json.JsonDecodeError {
  match map.get(key) {
    Some(v) => @json.from_json(v, path=path.add_key(key))
    None => raise path.add_key(key).error("missing required field: \{key}")
  }
}

///|
fn decode_int_required(
  map : Map[String, Json],
  key : String,
  path : @json.DecodeContext,
) -> Int32 raise @json.JsonDecodeError {
  match map.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(_) => raise path.add_key(key).error("expected integer for \{key}")
    None => raise path.add_key(key).error("missing required field: \{key}")
  }
}

///|
fn decode_int_or(
  map : Map[String, Json],
  key : String,
  default : Int32,
) -> Int32 {
  match map.get(key) {
    Some(Number(n, ..)) => n.to_int()
    _ => default
  }
}

///|
fn decode_double_or(
  map : Map[String, Json],
  key : String,
  default : Double,
) -> Double {
  match map.get(key) {
    Some(Number(n, ..)) => n
    _ => default
  }
}

///|
fn decode_string_or(
  map : Map[String, Json],
  key : String,
  default : String,
) -> String {
  match map.get(key) {
    Some(String(s)) => s
    _ => default
  }
}

///|
fn decode_bool_or(
  map : Map[String, Json],
  key : String,
  default : Bool,
) -> Bool {
  match map.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    _ => default
  }
}

///|
fn decode_string_array_or(
  map : Map[String, Json],
  key : String,
) -> Array[String] {
  match map.get(key) {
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
}

///|
fn decode_int_array_or(map : Map[String, Json], key : String) -> Array[Int32] {
  match map.get(key) {
    Some(Array(items)) => {
      let out : Array[Int32] = []
      for item in items {
        if item is Number(n, ..) {
          out.push(n.to_int())
        }
      }
      out
    }
    _ => []
  }
}
