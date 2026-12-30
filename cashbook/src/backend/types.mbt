///|
/// Core configuration, actor permissions, and JSON/amount helpers for Cashbook.
pub const APP_VERSION : String = "0.1.0"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  supervisor_user_ids : Array[Int32]
  cashier_user_ids : Array[Int32]
  reviewer_user_ids : Array[Int32]
  skip_seed : Bool
  version : String
  dev_bypass_auth : Bool
}

///|
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  is_supervisor : Bool
  is_cashier : Bool
  is_reviewer : Bool
  is_ai : Bool
  token : String
}

///|
/// Whether the user has supervisor-level visibility over book balances even during blind counts.
/// Pure cashiers and AI callers must NEVER see book balances before first blind count seal.
pub fn AuthUser::can_view_book_during_blind(self : AuthUser) -> Bool {
  !self.is_ai && self.is_supervisor
}

///|
pub fn AuthUser::can_supervise(self : AuthUser) -> Bool {
  !self.is_ai && self.is_supervisor
}

///|
pub fn AuthUser::can_operate_cash(self : AuthUser) -> Bool {
  !self.is_ai && (self.is_supervisor || self.is_cashier)
}

///|
pub fn AuthUser::can_review(self : AuthUser) -> Bool {
  !self.is_ai && (self.is_supervisor || self.is_reviewer)
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let m : Map[String, Json] = Map([])
  m["userid"] = Json::number(self.userid.to_double())
  m["nickname"] = Json::string(self.nickname)
  m["email"] = Json::string(self.email)
  m["avatar"] = Json::string(self.avatar)
  m["is_admin"] = Json::boolean(self.is_admin)
  m["is_supervisor"] = Json::boolean(self.is_supervisor)
  m["is_cashier"] = Json::boolean(self.is_cashier)
  m["is_reviewer"] = Json::boolean(self.is_reviewer)
  m["can_supervise"] = Json::boolean(self.can_supervise())
  m["can_operate_cash"] = Json::boolean(self.can_operate_cash())
  m["can_review"] = Json::boolean(self.can_review())
  m["can_view_book_during_blind"] = Json::boolean(
    self.can_view_book_during_blind(),
  )
  m["is_ai"] = Json::boolean(self.is_ai)
  Json::object(m)
}

///|
pub fn normalize_avatar(
  raw : String,
  dootask_server~ : String = "",
) -> String {
  let s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    return "/\{s[14:].to_owned()}"
  }
  if s.has_prefix("{{RemoteURL}}") {
    return "/\{s[13:].to_owned()}"
  }
  if dootask_server != "" && s.has_prefix(dootask_server) {
    let rest = s[dootask_server.length():].to_owned()
    if rest.has_prefix("/") {
      return rest
    }
  }
  s
}

///|
pub fn json_str(
  m : Map[String, Json],
  key : String,
  default_val~ : String = "",
) -> String {
  match m.get(key) {
    Some(String(s)) => s.trim().to_owned()
    Some(Number(n, ..)) => n.to_int64().to_string()
    Some(True) => "true"
    Some(False) => "false"
    _ => default_val
  }
}

///|
pub fn json_int(
  m : Map[String, Json],
  key : String,
  default_val~ : Int32 = 0,
) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => default_val }
    _ => default_val
  }
}

///|
pub fn json_int64(
  m : Map[String, Json],
  key : String,
  default_val~ : Int64 = 0L,
) -> Int64 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int64()
    Some(String(s)) =>
      @string.parse_int64(s.trim().to_owned()) catch {
        _ => default_val
      }
    _ => default_val
  }
}

///|
pub fn json_bool(
  m : Map[String, Json],
  key : String,
  default_val~ : Bool = false,
) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(String(s)) => {
      let lower = s.trim().to_owned().to_lower()
      lower == "true" || lower == "1" || lower == "yes"
    }
    Some(Number(n, ..)) => n != 0.0
    _ => default_val
  }
}

///|
pub fn abs_i64(v : Int64) -> Int64 {
  if v < 0L {
    -v
  } else {
    v
  }
}

///|
/// Format exact minor units (2 decimal places, e.g. 130000 -> "1300.00", -1000 -> "-10.00")
/// without using floating-point arithmetic.
pub fn format_minor(amount_minor : Int64) -> String {
  let neg = amount_minor < 0L
  let abs_val = if neg { -amount_minor } else { amount_minor }
  let major = abs_val / 100L
  let minor = abs_val % 100L
  let minor_str = if minor < 10L { "0\{minor}" } else { "\{minor}" }
  if neg {
    "-\{major}.\{minor_str}"
  } else {
    "\{major}.\{minor_str}"
  }
}

///|
/// Parse decimal string like "1300.00" or "-10.50" into exact minor units without floats.
pub fn parse_decimal_to_minor(raw : String) -> Int64? {
  let s = raw.trim().to_owned().replace_all(old=",", new="")
  if s == "" {
    return None
  }
  let mut neg = false
  let mut body = s
  if body.has_prefix("-") {
    neg = true
    body = body[1:].to_owned()
  } else if body.has_prefix("+") {
    body = body[1:].to_owned()
  }
  if body == "" {
    return None
  }
  let parts : Array[String] = []
  for part in body.split(".") {
    parts.push(part.to_owned())
  }
  if parts.length() > 2 {
    return None
  }
  let major_str = if parts[0] == "" { "0" } else { parts[0] }
  let major = @string.parse_int64(major_str) catch { _ => return None }
  if major < 0L {
    return None
  }
  let mut minor : Int64 = 0L
  if parts.length() == 2 {
    let frac = parts[1]
    if frac.length() > 2 {
      return None
    }
    if frac.length() == 1 {
      let d = @string.parse_int64(frac) catch { _ => return None }
      if d < 0L {
        return None
      }
      minor = d * 10L
    } else if frac.length() == 2 {
      let d = @string.parse_int64(frac) catch { _ => return None }
      if d < 0L {
        return None
      }
      minor = d
    }
  }
  let total = major * 100L + minor
  Some(if neg { -total } else { total })
}

///|
pub fn is_electronic_payment_method(raw : String) -> Bool {
  let lower = raw.trim().to_owned().to_lower()
  if lower == "" || lower == "cash" || lower == "physical_cash" || lower == "现金" {
    return false
  }
  lower == "wechat" ||
  lower == "wechat_pay" ||
  lower == "alipay" ||
  lower == "card" ||
  lower == "credit_card" ||
  lower == "debit_card" ||
  lower == "bank_transfer" ||
  lower == "pos_card" ||
  lower == "stored_value" ||
  lower == "electronic" ||
  lower == "epay" ||
  lower == "qr" ||
  lower.contains("微信") ||
  lower.contains("支付宝") ||
  lower.contains("刷卡") ||
  lower.contains("银行") ||
  lower.contains("储值") ||
  lower.contains("电子")
}

///|
pub fn is_valid_entry_kind(kind : String) -> Bool {
  kind == "receipt" ||
  kind == "refund" ||
  kind == "cash_payout" ||
  kind == "float_in" ||
  kind == "safe_drop"
}

///|
pub fn expected_sign_for_kind(kind : String) -> Int32 {
  // 1 means positive (>0), -1 means negative (<0), 0 means either non-zero
  match kind {
    "receipt" => 1
    "float_in" => 1
    "refund" => -1
    "cash_payout" => -1
    "safe_drop" => -1
    _ => 0
  }
}

///|
pub fn is_422_error_code(code : String) -> Bool {
  code == "NON_CASH_REJECTED" ||
  code == "REVERSAL_EXCEEDS_ORIGINAL" ||
  code == "CURRENCY_MISMATCH" ||
  code == "SAME_SIGNER_FORBIDDEN" ||
  code == "SELF_APPROVAL_FORBIDDEN" ||
  code == "COUNT_ALREADY_SEALED" ||
  code == "COUNT_NOT_SEALED" ||
  code == "SHIFT_NOT_OPEN" ||
  code == "SHIFT_ALREADY_CLOSED" ||
  code == "NEGATIVE_BALANCE_FORBIDDEN" ||
  code == "UNRESOLVED_DIFFERENCE" ||
  code == "HANDOFF_SIGNATURES_INCOMPLETE" ||
  code == "BALANCE_MISMATCH_ON_CLOSE" ||
  code == "INVALID_DENOMINATION" ||
  code == "INVALID_AMOUNT" ||
  code == "INVALID_SIGN" ||
  code == "BACKDATE_RESTRICTED" ||
  code == "CROSS_CURRENCY_NETTING_FORBIDDEN" ||
  code == "CONSERVATION_VIOLATION"
}

///|
pub fn is_csv_formula_prefix(s : String) -> Bool {
  if s == "" {
    return false
  }
  let c = s[0]
  c == '=' || c == '+' || c == '-' || c == '@' || c == '\t' || c == '\r'
}

///|
pub fn safe_csv_cell(s : String) -> String {
  let neutralized = if is_csv_formula_prefix(s) { "'\u0000" } else { s }
  let val = if neutralized == "'\u0000" { "'" + s } else { s }
  @plugin_kit.csv_escape(val)
}
