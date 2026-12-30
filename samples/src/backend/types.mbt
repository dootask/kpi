///|
/// Core types, RBAC, cryptographic digest helpers, JSON helpers, and CSV guards
/// for Sample Management (samples).
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_WORKSPACE_ID : String = "ws_default"

///|
pub const DEFAULT_DOMAIN_ID : String = "samples"

///|
pub const MAX_UPLOAD_FILE_BYTES : Int32 = 20_971_520 // 20 MB per file (C4)

///|
pub const WORKSPACE_UPLOAD_QUOTA_BYTES : Int64 = 2_147_483_648L // 2 GB per workspace (C4)

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  sales_user_ids : Array[Int32]
  engineer_user_ids : Array[Int32]
  custodian_user_ids : Array[Int32]
  approver_user_ids : Array[Int32]
  address_viewer_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
  frame_ancestors : String
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  is_sales : Bool
  is_engineer : Bool
  is_custodian : Bool
  is_approver : Bool
  can_view_address : Bool
  is_ai : Bool
  token : String
}

///|
pub fn AuthUser::can_manage_requests(self : AuthUser) -> Bool {
  self.is_admin || self.is_sales || self.is_engineer
}

///|
pub fn AuthUser::can_manage_builds(self : AuthUser) -> Bool {
  self.is_admin || self.is_engineer || self.is_custodian
}

///|
pub fn AuthUser::can_manage_custody(self : AuthUser) -> Bool {
  self.is_admin || self.is_custodian || self.is_sales
}

///|
pub fn AuthUser::can_approve(self : AuthUser) -> Bool {
  self.is_admin || self.is_approver
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  obj["email"] = Json::string(self.email)
  obj["avatar"] = Json::string(self.avatar)
  obj["is_admin"] = Json::boolean(self.is_admin)
  obj["is_sales"] = Json::boolean(self.is_sales)
  obj["is_engineer"] = Json::boolean(self.is_engineer)
  obj["is_custodian"] = Json::boolean(self.is_custodian)
  obj["is_approver"] = Json::boolean(self.is_approver)
  obj["can_view_address"] = Json::boolean(self.can_view_address)
  obj["is_ai"] = Json::boolean(self.is_ai)
  obj["workspace_id"] = Json::string(DEFAULT_WORKSPACE_ID)
  obj["domain_id"] = Json::string(DEFAULT_DOMAIN_ID)
  let caps : Map[String, Json] = Map([])
  caps["manage_requests"] = Json::boolean(
    !self.is_ai && self.can_manage_requests(),
  )
  caps["approve_specs"] = Json::boolean(
    !self.is_ai && (self.is_admin || self.is_engineer || self.is_approver),
  )
  caps["manage_builds"] = Json::boolean(!self.is_ai && self.can_manage_builds())
  caps["manage_shipments"] = Json::boolean(
    !self.is_ai && self.can_manage_custody(),
  )
  caps["manage_loans"] = Json::boolean(!self.is_ai && self.can_manage_custody())
  caps["manage_golden"] = Json::boolean(
    !self.is_ai && (self.is_admin || self.is_custodian || self.is_approver),
  )
  caps["approve_governance"] = Json::boolean(!self.is_ai && self.can_approve())
  caps["view_customer_address"] = Json::boolean(
    !self.is_ai && self.can_view_address,
  )
  caps["manage_settings"] = Json::boolean(!self.is_ai && self.is_admin)
  obj["capabilities"] = Json::object(caps)
  Json::object(obj)
}

///|
pub fn require_human(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  if user.is_ai {
    raise @plugin_kit.Forbidden(
      "AI 代理不可直接执行正式业务操作（\{action}），请由授权人员在界面复核后执行",
    )
  }
}

///|
pub fn require_request_writer(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  if !user.can_manage_requests() {
    raise @plugin_kit.Forbidden("当前账号无权执行打样需求操作：\{action}")
  }
}

///|
pub fn require_spec_approver(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  require_human(user, action)
  if !(user.is_admin || user.is_engineer || user.is_approver) {
    raise @plugin_kit.Forbidden("当前账号无权冻结技术版次：\{action}")
  }
}

///|
pub fn require_build_writer(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  require_human(user, action)
  if !user.can_manage_builds() {
    raise @plugin_kit.Forbidden("当前账号无权执行制样与收样操作：\{action}")
  }
}

///|
pub fn require_custody_writer(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  require_human(user, action)
  if !user.can_manage_custody() {
    raise @plugin_kit.Forbidden("当前账号无权执行寄样、借还或保管操作：\{action}")
  }
}

///|
pub fn require_governance_approver(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  require_human(user, action)
  if !user.can_approve() {
    raise @plugin_kit.Forbidden("当前账号无权执行独立审批操作：\{action}")
  }
}

///|
pub fn require_admin(
  user : AuthUser,
  action : String,
) -> Unit raise @plugin_kit.ApiFail {
  require_human(user, action)
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可执行此操作：\{action}")
  }
}

///|
pub fn sha256_str(input : String) -> String {
  @plugin_kit.sha256_hex(@utf8.encode(input))
}

///|
pub fn compute_spec_digest(
  request_id : String,
  revision_no : Int32,
  rev_label : String,
  dimensions : String,
  material : String,
  color : String,
  tolerance : String,
  spec_json : String,
  reference_manifest : String,
) -> String {
  let canonical = "v1|\{request_id}|\{revision_no}|\{rev_label}|\{dimensions}|\{material}|\{color}|\{tolerance}|\{spec_json}|\{reference_manifest}"
  sha256_str(canonical)
}

///|
pub fn compute_confirmation_payload_digest(
  spec_digest : String,
  result : String,
  conditions : String,
  comments : String,
  confirmed_by : String,
) -> String {
  let canonical = "confirm_v1|\{spec_digest}|\{result.trim()}| \{conditions.trim()}|\{comments.trim()}|\{confirmed_by.trim()}"
  sha256_str(canonical)
}

///|
pub fn normalize_avatar(url : String, dootask_server~ : String = "") -> String {
  let trimmed = url.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  if trimmed.has_prefix("http://") ||
    trimmed.has_prefix("https://") ||
    trimmed.has_prefix("/") {
    return trimmed
  }
  if dootask_server != "" {
    "\{dootask_server}/\{trimmed}"
  } else {
    "/\{trimmed}"
  }
}

///|
pub fn mask_address(raw : String) -> String {
  let t = raw.trim().to_owned()
  if t == "" {
    return ""
  }
  let chars = t.to_array()
  if chars.length() <= 6 {
    return "***（已脱敏，需地址查看权限）"
  }
  let buf = StringBuilder::new()
  for i = 0; i < 6; i = i + 1 {
    buf.write_char(chars[i])
  }
  buf.write_string("******（需地址查看权限）")
  buf.to_string()
}

///|
pub fn csv_formula_safe(val : String) -> String {
  let trimmed = val.trim().to_owned()
  if trimmed == "" {
    return @plugin_kit.csv_escape("")
  }
  let first = trimmed[0]
  let safe = if first == '=' ||
    first == '+' ||
    first == '-' ||
    first == '@' ||
    first == '\t' ||
    first == '\r' {
    "'\{val}"
  } else {
    val
  }
  @plugin_kit.csv_escape(safe)
}

///|
pub fn j_str(obj : Map[String, Json], key : String, def~ : String = "") -> String {
  match obj.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => def
  }
}

///|
pub fn j_str_raw(
  obj : Map[String, Json],
  key : String,
  def~ : String = "",
) -> String {
  match obj.get(key) {
    Some(String(s)) => s
    _ => def
  }
}

///|
pub fn j_int(obj : Map[String, Json], key : String, def~ : Int32 = 0) -> Int32 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn j_int64(obj : Map[String, Json], key : String, def~ : Int64 = 0L) -> Int64 {
  match obj.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch {
        _ => def
      }
    _ => def
  }
}

///|
pub fn j_bool(obj : Map[String, Json], key : String, def~ : Bool = false) -> Bool {
  match obj.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      l == "true" || l == "1" || l == "yes"
    }
    Some(Number(n, ..)) => n != 0.0
    _ => def
  }
}

///|
pub fn j_str_array(obj : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match obj.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          String(s) => {
            let t = s.trim().to_owned()
            if t != "" {
              out.push(t)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn j_obj_array(
  obj : Map[String, Json],
  key : String,
) -> Array[Map[String, Json]] {
  let out : Array[Map[String, Json]] = []
  match obj.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Object(m) => out.push(m)
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_json_or_empty_obj(raw : String) -> Json {
  if raw.trim().to_owned() == "" {
    return Json::object(Map([]))
  }
  @json.parse(raw) catch {
    _ => Json::object(Map([]))
  }
}

///|
pub fn parse_json_or_empty_arr(raw : String) -> Json {
  if raw.trim().to_owned() == "" {
    return Json::array([])
  }
  @json.parse(raw) catch {
    _ => Json::array([])
  }
}

///|
pub fn is_valid_custody_status(s : String) -> Bool {
  s == "available" ||
  s == "reserved" ||
  s == "quarantine" ||
  s == "sealed" ||
  s == "on_loan" ||
  s == "in_transit" ||
  s == "at_customer" ||
  s == "return_in_transit" ||
  s == "customer_retained" ||
  s == "scrapped" ||
  s == "lost"
}

///|
pub fn is_terminal_custody(s : String) -> Bool {
  s == "customer_retained" || s == "scrapped" || s == "lost"
}
