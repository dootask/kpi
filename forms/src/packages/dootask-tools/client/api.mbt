///|
let default_client_ref : Ref[Client?] = { val: None, }

///|
/// Returns the lazily-initialized default browser `Client`.
pub fn default_client() -> Client {
  match default_client_ref.val {
    Some(c) => c
    None => {
      let c = Client::new()
      default_client_ref.val = Some(c)
      c
    }
  }
}

///|
/// Resets the default singleton client (primarily for testing).
pub fn reset_default_client() -> Unit {
  default_client_ref.val = None
}

///|
pub async fn ready() -> @protocol.Env raise @protocol.DooTaskError {
  default_client().ready()
}

///|
pub async fn is_hosted() -> Bool {
  default_client().is_hosted()
}

///|
pub async fn get_env() -> @protocol.Env raise @protocol.DooTaskError {
  default_client().get_env()
}

///|
pub async fn capabilities() -> Array[String] raise @protocol.DooTaskError {
  default_client().capabilities()
}

///|
pub async fn is_supported(name : String) -> Bool {
  default_client().is_supported(name)
}

///|
pub async fn get_system_info() -> @protocol.SystemInfo raise @protocol.DooTaskError {
  default_client().get_system_info()
}

///|
pub async fn get_theme() -> @protocol.Theme raise @protocol.DooTaskError {
  default_client().get_theme()
}

///|
pub fn on_theme_change(cb : (@protocol.Theme) -> Unit) -> () -> Unit {
  default_client().on_theme_change(cb)
}

///|
pub async fn get_language() -> String raise @protocol.DooTaskError {
  default_client().get_language()
}

///|
pub fn on_language_change(cb : (String) -> Unit) -> () -> Unit {
  default_client().on_language_change(cb)
}

///|
pub async fn get_safe_area() -> @protocol.SafeArea raise @protocol.DooTaskError {
  default_client().get_safe_area()
}

///|
pub fn on_safe_area_change(cb : (@protocol.SafeArea) -> Unit) -> () -> Unit {
  default_client().on_safe_area_change(cb)
}

///|
pub async fn get_capsule_rect() -> @protocol.CapsuleRect raise @protocol.DooTaskError {
  default_client().get_capsule_rect()
}

///|
pub fn on_capsule_change(cb : (@protocol.CapsuleRect) -> Unit) -> () -> Unit {
  default_client().on_capsule_change(cb)
}

///|
pub async fn get_app_token() -> String raise @protocol.DooTaskError {
  default_client().get_app_token()
}

///|
pub async fn get_user_info() -> @protocol.UserInfo raise @protocol.DooTaskError {
  default_client().get_user_info()
}

///|
pub async fn fetch_users(
  ids : Array[Int32],
) -> Array[@protocol.UserBasic] raise @protocol.DooTaskError {
  default_client().fetch_users(ids)
}

///|
pub async fn request(
  path : String,
  method_name~ : String = "GET",
  data? : Json,
  headers? : Map[String, String],
) -> Json raise @protocol.DooTaskError {
  default_client().request(path, method_name~, data?, headers?)
}

///|
pub async fn toast_success(text : String) -> Unit raise @protocol.DooTaskError {
  default_client().toast_success(text)
}

///|
pub async fn toast_error(text : String) -> Unit raise @protocol.DooTaskError {
  default_client().toast_error(text)
}

///|
pub async fn toast_warning(text : String) -> Unit raise @protocol.DooTaskError {
  default_client().toast_warning(text)
}

///|
pub async fn toast_info(text : String) -> Unit raise @protocol.DooTaskError {
  default_client().toast_info(text)
}

///|
pub async fn dialog_confirm(
  options : @protocol.DialogOptions,
) -> Bool raise @protocol.DooTaskError {
  default_client().dialog_confirm(options)
}

///|
pub async fn select_users(
  options~ : @protocol.SelectUsersOptions = @protocol.SelectUsersOptions::new(),
  before_submit? : (@protocol.SelectedIds) -> Bool,
) -> @protocol.SelectedIds raise @protocol.DooTaskError {
  default_client().select_users(options~, before_submit?)
}

///|
pub async fn open_task(id : Int32) -> Unit raise @protocol.DooTaskError {
  default_client().open_task(id)
}

///|
pub async fn add_task(
  params~ : @protocol.AddTaskParams = @protocol.AddTaskParams::new(),
) -> Unit raise @protocol.DooTaskError {
  default_client().add_task(params~)
}

///|
pub async fn open_dialog(id : Int32) -> Unit raise @protocol.DooTaskError {
  default_client().open_dialog(id)
}

///|
pub async fn open_user_card(
  userid : Int32,
) -> Unit raise @protocol.DooTaskError {
  default_client().open_user_card(userid)
}

///|
pub fn on_native_back(
  cb : (@protocol.NativeBackSource) -> Unit,
  indicator~ : Bool = true,
) -> () -> Unit {
  default_client().on_native_back(cb, indicator~)
}

///|
pub fn on_before_close(cb : () -> @protocol.BeforeCloseReply) -> () -> Unit {
  default_client().on_before_close(cb)
}

///|
pub async fn close() -> Unit raise @protocol.DooTaskError {
  default_client().close()
}
