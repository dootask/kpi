///|
/// DooTask server integration, auth resolution, bot notification lifecycle,
/// badge pushing, scheduled issuance job, and database backup/restore.

///|
const TOKEN_TTL_MS : Int64 = 60_000L

///|
const DEFAULT_BOT_NAME : String = "工资条机器人"

///|
pub const VIEW_PW_MAX_ATTEMPTS : Int32 = 5

///|
pub const VIEW_PW_LOCKOUT_MS : Int64 = 15L * 60L * 1000L

///|
priv struct ViewPwFailState {
  mut fail_count : Int32
  mut locked_until : Int64
}

///|
pub struct VerifiedUser {
  userid : Int32
  identity : Array[String]
}

///|
priv struct CachedToken {
  value : VerifiedUser
  expires_at : Int64
}

///|
priv struct CachedSysAdmins {
  ids : Array[Int32]
  expires_at : Int64
}

///|
pub(all) enum ResolveKeyResult {
  Found(Int32, String)
  Failed(String)
}

///|
priv struct ShortDownloadEntry {
  body : Bytes
  name : String
  content_type : String
  expires_at : Int64
}

///|
/// Shared application state for the DooTask Payslip MoonBit Native server.
pub struct AppState {
  config : AppConfig
  store : Store
  priv token_cache : Map[String, CachedToken]
  user_cache : Map[Int32, UserLite]
  priv downloads : Map[String, ShortDownloadEntry]
  priv view_pw_failures : Map[Int32, ViewPwFailState]
  priv mut sys_admins_cache : CachedSysAdmins?
  mut last_daily_backup_date : String
  // Optional test hooks (never set in production)
  mut auth_hook : ((String?) -> AuthUser?)?
  mut notify_hook : ((Int32, String) -> Bool)?
  mut resolve_user_hook : ((Int32) -> UserLite?)?
  mut search_key_hook : ((String) -> ResolveKeyResult?)?
  mut badge_hook : ((Int32, Int32) -> Unit)?
}

///|
pub fn AppState::init(config : AppConfig) -> AppState raise @plugin_kit.ApiFail {
  let seed_owner = if config.admin_user_ids.is_empty() {
    1
  } else {
    config.admin_user_ids[0]
  }
  let store = Store::open(
    config.db_path,
    seed_owner_id=seed_owner,
    skip_seed=config.skip_seed,
  )
  {
    config,
    store,
    token_cache: Map([]),
    user_cache: Map([]),
    downloads: Map([]),
    view_pw_failures: Map([]),
    sys_admins_cache: None,
    last_daily_backup_date: "",
    auth_hook: None,
    notify_hook: None,
    resolve_user_hook: None,
    search_key_hook: None,
    badge_hook: None,
  }
}

///|
pub fn AppState::close(self : AppState) -> Unit {
  self.store.close()
}

///|
/// Check whether `user_id` is currently locked out from view-password attempts.
/// Returns remaining seconds (`retryAfterSec >= 1`) when locked, or `None` when allowed.
pub fn AppState::check_view_password_lockout(
  self : AppState,
  user_id : Int32,
) -> Int64? {
  let now = @plugin_kit.now_ms()
  match self.view_pw_failures.get(user_id) {
    None => None
    Some(st) =>
      if st.locked_until > now {
        let rem_ms = st.locked_until - now
        let secs = (rem_ms + 999L) / 1000L
        Some(if secs < 1L { 1L } else { secs })
      } else if st.locked_until > 0L {
        // Lockout window expired -> reset failure state
        self.view_pw_failures.remove(user_id)
        None
      } else {
        None
      }
  }
}

///|
/// Record a failed view-password attempt for `user_id`.
/// Locks the user for 15 minutes after 5 consecutive failures and returns `Some(retryAfterSec)`.
pub fn AppState::record_view_password_failure(
  self : AppState,
  user_id : Int32,
) -> Int64? {
  let now = @plugin_kit.now_ms()
  let st = match self.view_pw_failures.get(user_id) {
    Some(existing) =>
      if existing.locked_until > 0L && existing.locked_until <= now {
        existing.fail_count = 0
        existing.locked_until = 0L
        existing
      } else {
        existing
      }
    None => {
      let fresh : ViewPwFailState = { fail_count: 0, locked_until: 0L }
      self.view_pw_failures[user_id] = fresh
      fresh
    }
  }
  st.fail_count += 1
  if st.fail_count >= VIEW_PW_MAX_ATTEMPTS {
    st.locked_until = now + VIEW_PW_LOCKOUT_MS
    let secs = (VIEW_PW_LOCKOUT_MS + 999L) / 1000L
    Some(secs)
  } else {
    None
  }
}

///|
/// Clear view-password failure counter for a single user (called on successful unlock).
pub fn AppState::clear_view_password_failures_for_user(
  self : AppState,
  user_id : Int32,
) -> Unit {
  self.view_pw_failures.remove(user_id)
}

///|
/// Clear all view-password failure counters (called when admin updates or disables view password).
pub fn AppState::clear_all_view_password_failures(self : AppState) -> Unit {
  self.view_pw_failures.clear()
}

///|
pub fn AppState::set_auth_hook(
  self : AppState,
  hook : ((String?) -> AuthUser?)?,
) -> Unit {
  self.auth_hook = hook
}

///|
pub fn AppState::set_notify_hook(
  self : AppState,
  hook : ((Int32, String) -> Bool)?,
) -> Unit {
  self.notify_hook = hook
}

///|
pub fn AppState::set_resolve_user_hook(
  self : AppState,
  hook : ((Int32) -> UserLite?)?,
) -> Unit {
  self.resolve_user_hook = hook
}

///|
pub fn AppState::set_search_key_hook(
  self : AppState,
  hook : ((String) -> ResolveKeyResult?)?,
) -> Unit {
  self.search_key_hook = hook
}

///|
pub fn AppState::set_badge_hook(
  self : AppState,
  hook : ((Int32, Int32) -> Unit)?,
) -> Unit {
  self.badge_hook = hook
}

///|
fn AppState::make_client(self : AppState, token : String) -> @server.DooTaskClient {
  @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
    timeout_ms=8000,
  )
}

///|
fn is_admin_by_policy(
  user_id : Int32,
  identity : Array[String],
  admins : Array[Int32],
) -> Bool {
  if !admins.is_empty() {
    return admins.contains(user_id)
  }
  for r in identity {
    if r == "admin" {
      return true
    }
  }
  false
}

///|
/// Verify Bearer token against DooTask `/api/users/info` with 60s TTL cache.
pub async fn AppState::verify_user_token(
  self : AppState,
  token_opt : String?,
) -> VerifiedUser? {
  let token = match token_opt {
    Some(t) if t != "" => t
    _ => return None
  }
  let now = @plugin_kit.now_ms()
  if self.token_cache.get(token) is Some(entry) {
    if entry.expires_at > now {
      return Some(entry.value)
    }
    self.token_cache.remove(token)
  }
  let client = self.make_client(token)
  let info = client.get_user_info(no_cache=true) catch {
    e => {
      println("[payslip] verifyUserToken failed: \{@debug.to_string(e)}")
      return None
    }
  }
  if info.userid <= 0 {
    return None
  }
  let value : VerifiedUser = { userid: info.userid, identity: info.identity }
  let expired : Array[String] = []
  for k, v in self.token_cache {
    if v.expires_at <= now {
      expired.push(k)
    }
  }
  for k in expired {
    self.token_cache.remove(k)
  }
  self.token_cache[token] = { value, expires_at: now + TOKEN_TTL_MS }
  Some(value)
}

///|
/// Resolve current request user (100% compatible with legacy `lib/auth.ts`).
/// - Production without valid token -> `{ userId: 0, isAdmin: false }` (never 401 on `/me` or `/payslips`)
/// - Dev mode (`DEV_BYPASS_AUTH=true`) without valid token -> fallback admin user
pub async fn AppState::resolve_user(
  self : AppState,
  headers : Map[@http.CaseInsensitiveString, String],
) -> AuthUser {
  let token = @plugin_kit.extract_bearer_token(headers)
  if self.auth_hook is Some(hook) {
    return hook(token).unwrap_or({ user_id: 0, is_admin: false })
  }
  if self.verify_user_token(token) is Some(verified) {
    return {
      user_id: verified.userid,
      is_admin: is_admin_by_policy(
        verified.userid,
        verified.identity,
        self.config.admin_user_ids,
      ),
    }
  }
  if self.config.dev_bypass_auth {
    let fallback = if self.config.admin_user_ids.is_empty() {
      1
    } else {
      self.config.admin_user_ids[0]
    }
    return { user_id: fallback, is_admin: true }
  }
  { user_id: 0, is_admin: false }
}

///|
pub async fn AppState::resolve_system_admin_ids(
  self : AppState,
  token_opt : String?,
) -> Array[Int32] {
  let now = @plugin_kit.now_ms()
  if self.sys_admins_cache is Some(cached) && cached.expires_at > now {
    return cached.ids
  }
  let effective_token : String? = match token_opt {
    Some(t) if t != "" => Some(t)
    _ => {
      let bot = self.store.get_bot_config() catch { _ => return [] }
      bot.token
    }
  }
  let tok = match effective_token {
    Some(t) if t != "" => t
    _ => return []
  }
  let client = self.make_client(tok)
  let query : Map[String, String] = Map([])
  query["keys[identity]"] = "admin"
  query["pagesize"] = "100"
  let raw = client.get("/api/users/lists", query~) catch {
    e => {
      println("[payslip] resolveSystemAdminIds failed: \{@debug.to_string(e)}")
      return []
    }
  }
  let rows : Array[Json] = match raw {
    Object(m) =>
      match m.get("data") {
        Some(Array(arr)) => arr
        _ => []
      }
    Array(arr) => arr
    _ => []
  }
  let ids : Array[Int32] = []
  for item in rows {
    if item is Object(m) {
      if m.get("userid") is Some(Number(n, ..)) {
        let uid = n.to_int()
        if uid > 0 && !ids.contains(uid) {
          ids.push(uid)
        }
      }
    }
  }
  self.sys_admins_cache = Some({ ids, expires_at: now + TOKEN_TTL_MS })
  ids
}

///|
pub async fn AppState::resolve_admin_user_ids(
  self : AppState,
  token_opt : String?,
) -> Array[Int32] {
  if !self.config.admin_user_ids.is_empty() {
    return self.config.admin_user_ids
  }
  self.resolve_system_admin_ids(token_opt)
}

///|
/// Batch resolve user nicknames via DooTask `/api/users/basic` with fallback to `用户#<id>`.
pub async fn AppState::resolve_users(
  self : AppState,
  ids : Array[Int32],
  token_opt : String?,
) -> Map[Int32, UserLite] {
  let result : Map[Int32, UserLite] = Map([])
  let missing : Array[Int32] = []
  for id in ids {
    if result.contains(id) {
      continue
    }
    if self.resolve_user_hook is Some(hook) {
      if hook(id) is Some(u) {
        result[id] = u
        continue
      }
    }
    if self.user_cache.get(id) is Some(u) {
      result[id] = u
    } else if !missing.contains(id) {
      missing.push(id)
    }
  }
  let mut tok = token_opt
  if !missing.is_empty() && (tok is None || tok == Some("")) {
    let bot = self.store.get_bot_config() catch {
      _ => { token: None, userid: None, name: None }
    }
    tok = bot.token
  }
  if !missing.is_empty() {
    if tok is Some(t) && t != "" {
      let client = self.make_client(t)
      let users = client.get_users_basic(missing) catch { _ => [] }
      for u in users {
        let nick = u.nickname.trim().to_owned()
        let lite : UserLite = {
          userid: u.userid,
          nickname: if nick == "" { "用户#\{u.userid}" } else { nick },
          email: if u.email == "" { None } else { Some(u.email) },
        }
        self.user_cache[u.userid] = lite
        result[u.userid] = lite
      }
    }
  }
  for id in missing {
    if !result.contains(id) {
      result[id] = { userid: id, nickname: "用户#\{id}", email: None }
    }
  }
  result
}

///|
pub async fn AppState::nicknames_of(
  self : AppState,
  ids : Array[Int32],
  token_opt : String?,
) -> Map[Int32, String] {
  let users = self.resolve_users(ids, token_opt)
  let out : Map[Int32, String] = Map([])
  for id in ids {
    let nick = match users.get(id) {
      Some(u) if u.nickname != "" => u.nickname
      _ => "用户#\{id}"
    }
    out[id] = nick
  }
  out
}

///|
/// Resolve employee by email (case-insensitive exact) or nickname (exact) via `/api/users/search`.
pub async fn AppState::resolve_user_id_by_key(
  self : AppState,
  raw_key : String,
  token_opt : String?,
  key_cache : Map[String, ResolveKeyResult],
  lang : String,
) -> ResolveKeyResult {
  let key = raw_key.trim().to_owned()
  if key == "" {
    return Failed(st(lang, "员工标识为空", "Employee identifier is empty"))
  }
  let memo_key = key.to_lower()
  if key_cache.get(memo_key) is Some(cached) {
    return cached
  }
  let res = if self.search_key_hook is Some(hook) {
    match hook(key) {
      Some(r) => r
      None =>
        Failed(
          st(
            lang,
            "无法解析（缺少操作人凭据）",
            "Cannot resolve (missing operator credentials)",
          ),
        )
    }
  } else {
    let tok = match token_opt {
      Some(t) if t != "" => t
      _ => {
        let r = Failed(
          st(
            lang,
            "无法解析（缺少操作人凭据）",
            "Cannot resolve (missing operator credentials)",
          ),
        )
        key_cache[memo_key] = r
        return r
      }
    }
    let client = self.make_client(tok)
    let query : Map[String, String] = Map([])
    query["keys[key]"] = key
    query["keys[bot]"] = "0"
    query["take"] = "50"
    let raw = client.get("/api/users/search", query~) catch {
      e => {
        println("[payslip] user search failed: \{@debug.to_string(e)}")
        let r = Failed(
          st(
            lang,
            "解析员工失败，请稍后重试",
            "Failed to resolve the employee, please try again later",
          ),
        )
        key_cache[memo_key] = r
        return r
      }
    }
    let list : Array[Json] = match raw {
      Array(arr) => arr
      Object(m) =>
        match m.get("data") {
          Some(Array(arr)) => arr
          _ => []
        }
      _ => []
    }
    let is_email = key.contains("@")
    let lower = key.to_lower()
    let exact : Array[(Int32, String)] = []
    for item in list {
      if item is Object(m) {
        let uid = match m.get("userid") {
          Some(Number(n, ..)) => n.to_int()
          _ => 0
        }
        if uid <= 0 {
          continue
        }
        let nick = match m.get("nickname") {
          Some(String(s)) => s.trim().to_owned()
          _ => ""
        }
        let email = match m.get("email") {
          Some(String(s)) => s.trim().to_owned()
          _ => ""
        }
        let matched = if is_email {
          email.to_lower() == lower
        } else {
          nick == key
        }
        if matched {
          exact.push((uid, if nick == "" { "用户#\{uid}" } else { nick }))
        }
      }
    }
    if exact.length() == 1 {
      Found(exact[0].0, exact[0].1)
    } else if exact.length() > 1 {
      if is_email {
        Failed(
          st(
            lang,
            "邮箱「\{key}」匹配到多个用户",
            "Email \"\{key}\" matched multiple users",
          ),
        )
      } else {
        Failed(
          st(
            lang,
            "姓名「\{key}」匹配到多个用户，请改用用户ID或邮箱",
            "Name \"\{key}\" matched multiple users, please use the user ID or email instead",
          ),
        )
      }
    } else if is_email {
      Failed(
        st(
          lang,
          "邮箱「\{key}」未匹配到用户",
          "Email \"\{key}\" matched no user",
        ),
      )
    } else {
      Failed(
        st(
          lang,
          "姓名「\{key}」未精确匹配到用户，请改用用户ID或邮箱",
          "Name \"\{key}\" did not exactly match a user, please use the user ID or email instead",
        ),
      )
    }
  }
  key_cache[memo_key] = res
  res
}

///|
async fn fetch_bot_token(
  client : @server.DooTaskClient,
  bot_user_id : Int32,
) -> String? {
  let open_body : Map[String, Json] = Map([])
  open_body["userid"] = Json::number(bot_user_id.to_double())
  let dlg = client.post("/api/dialog/open/user", body=Json::object(open_body)) catch {
    e => {
      println("[payslip] fetchBotToken open failed: \{@debug.to_string(e)}")
      return None
    }
  }
  let dialog_id = match dlg {
    Object(m) =>
      match m.get("id") {
        Some(Number(n, ..)) => n.to_int()
        _ => 0
      }
    _ => 0
  }
  if dialog_id <= 0 {
    return None
  }
  let send_body : Map[String, Json] = Map([])
  send_body["dialog_id"] = Json::number(dialog_id.to_double())
  send_body["text"] = Json::string("/token")
  let _ = client.post("/api/dialog/msg/sendtext", body=Json::object(send_body)) catch {
    e => {
      println("[payslip] fetchBotToken send /token failed: \{@debug.to_string(e)}")
      return None
    }
  }
  for _ in 0..<6 {
    @async.sleep(1500)
    let q : Map[String, String] = Map([])
    q["dialog_id"] = dialog_id.to_string()
    q["take"] = "10"
    let res = client.get("/api/dialog/msg/list", query=q) catch { _ => continue }
    let list : Array[Json] = match res {
      Object(m) =>
        match m.get("list") {
          Some(Array(arr)) => arr
          _ => []
        }
      _ => []
    }
    for item in list {
      if item is Object(m) {
        if m.get("type") == Some(Json::string("template")) {
          if m.get("msg") is Some(Object(msg_obj)) {
            if msg_obj.get("type") == Some(Json::string("/token")) {
              if msg_obj.get("data") is Some(Object(data_obj)) {
                if data_obj.get("token") is Some(String(tok)) && tok != "" {
                  return Some(tok)
                }
              }
            }
          }
        }
      }
    }
  }
  None
}

///|
pub async fn AppState::ensure_bot(
  self : AppState,
  operator_token : String?,
) -> (Int32, String)? {
  let cfg = self.store.get_bot_config() catch {
    _ => { token: None, userid: None, name: None }
  }
  if cfg.token is Some(t) && t != "" {
    if cfg.userid is Some(uid) && uid > 0 {
      return Some((uid, t))
    }
  }
  let op_tok = match operator_token {
    Some(t) if t != "" => t
    _ => return None
  }
  let client = self.make_client(op_tok)
  let name = match (self.store.get_setting(SETTING_BOT_NAME) catch { _ => None }) {
    Some(n) if n.trim().to_owned() != "" => n.trim().to_owned()
    _ => DEFAULT_BOT_NAME
  }
  let mut bot_id : Int32 = 0
  let list_res = client.get("/api/users/bot/list") catch { _ => Json::null() }
  if list_res is Object(m) {
    if m.get("list") is Some(Array(arr)) {
      for b in arr {
        if b is Object(bo) {
          if bo.get("name") == Some(Json::string(name)) {
            if bo.get("id") is Some(Number(n, ..)) {
              bot_id = n.to_int()
              break
            }
          }
        }
      }
    }
  }
  if bot_id <= 0 {
    let edit_body : Map[String, Json] = Map([])
    edit_body["name"] = Json::string(name)
    let created = client.post("/api/users/bot/edit", body=Json::object(edit_body)) catch {
      e => {
        println("[payslip] ensureBot edit failed: \{@debug.to_string(e)}")
        return None
      }
    }
    if created is Object(m) {
      if m.get("id") is Some(Number(n, ..)) {
        bot_id = n.to_int()
      }
    }
  }
  if bot_id <= 0 {
    return None
  }
  let tok = match fetch_bot_token(client, bot_id) {
    Some(t) => t
    None => return None
  }
  self.store.set_setting(SETTING_BOT_USER_ID, Some(bot_id.to_string())) catch {
    _ => ()
  }
  self.store.set_setting(SETTING_BOT_TOKEN, Some(tok)) catch { _ => () }
  self.store.set_setting(SETTING_BOT_NAME, Some(name)) catch { _ => () }
  Some((bot_id, tok))
}

///|
/// Send a markdown DM to `userid` via the Payslip bot. Never throws.
pub async fn AppState::notify_user(
  self : AppState,
  userid : Int32,
  text : String,
  operator_token~ : String? = None,
) -> Bool {
  if userid <= 0 || text == "" {
    return false
  }
  if self.notify_hook is Some(hook) {
    return hook(userid, text)
  }
  let (_, bot_tok) = match self.ensure_bot(operator_token) {
    Some(pair) => pair
    None => return false
  }
  let client = self.make_client(bot_tok)
  let open_body : Map[String, Json] = Map([])
  open_body["userid"] = Json::number(userid.to_double())
  let dlg = client.post("/api/dialog/open/user", body=Json::object(open_body)) catch {
    e => {
      println("[payslip] notifyUser open failed: \{@debug.to_string(e)}")
      return false
    }
  }
  let dialog_id = match dlg {
    Object(m) =>
      match m.get("id") {
        Some(Number(n, ..)) => n.to_int()
        _ => 0
      }
    _ => 0
  }
  if dialog_id <= 0 {
    return false
  }
  let _ = client.send_text_message(dialog_id, text, text_type="md") catch {
    e => {
      println("[payslip] notifyUser send failed: \{@debug.to_string(e)}")
      return false
    }
  }
  true
}

///|
pub async fn AppState::notify_payslip_issued(
  self : AppState,
  p : Payslip,
  nickname : String,
  operator_token : String?,
) -> Bool {
  let (tpl, lang) = resolve_notify_template(self.store, NOTIFY_TYPE_ISSUED) catch {
    _ => (notify_def(NOTIFY_TYPE_ISSUED).builtin_zh, "zh")
  }
  let vars = build_payslip_vars(
    p.period,
    p.gross,
    p.deduction,
    p.net,
    p.remark,
    nickname,
    lang,
  )
  let body = render_template(tpl, vars) + app_entry_footer(lang)
  let ok = self.notify_user(p.user_id, body, operator_token~)
  self.store.mark_notified(p.id, if ok { "sent" } else { "failed" }) catch {
    _ => ()
  }
  ok
}

///|
pub async fn AppState::notify_payslip_remark(
  self : AppState,
  p : Payslip,
  nickname : String,
  remark : String,
  operator_token : String?,
) -> Bool {
  let (tpl, lang) = resolve_notify_template(self.store, NOTIFY_TYPE_REMARK) catch {
    _ => (notify_def(NOTIFY_TYPE_REMARK).builtin_zh, "zh")
  }
  let vars = build_payslip_vars(
    p.period,
    p.gross,
    p.deduction,
    p.net,
    Some(remark),
    nickname,
    lang,
  )
  let body = render_template(tpl, vars) + app_entry_footer(lang)
  let ok = self.notify_user(p.user_id, body, operator_token~)
  self.store.mark_notified(p.id, if ok { "sent" } else { "failed" }) catch {
    _ => ()
  }
  ok
}

///|
pub async fn AppState::notify_payslip_reminder(
  self : AppState,
  p : Payslip,
  nickname : String,
  operator_token : String?,
) -> Bool {
  let (tpl, lang) = resolve_notify_template(self.store, NOTIFY_TYPE_REMINDER) catch {
    _ => (notify_def(NOTIFY_TYPE_REMINDER).builtin_zh, "zh")
  }
  let vars = build_payslip_vars(
    p.period,
    p.gross,
    p.deduction,
    p.net,
    p.remark,
    nickname,
    lang,
  )
  let body = render_template(tpl, vars) + app_entry_footer(lang)
  let ok = self.notify_user(p.user_id, body, operator_token~)
  self.store.mark_notified(p.id, if ok { "sent" } else { "failed" }) catch {
    _ => ()
  }
  ok
}

///|
pub async fn AppState::notify_dispute_raised(
  self : AppState,
  period : String,
  net : Int64,
  employee_name : String,
  message : String,
  admin_ids : Array[Int32],
  operator_token : String?,
) -> Bool {
  if admin_ids.is_empty() {
    return false
  }
  let (tpl, lang) = resolve_notify_template(
    self.store,
    NOTIFY_TYPE_DISPUTE_RAISED,
  ) catch {
    _ => (notify_def(NOTIFY_TYPE_DISPUTE_RAISED).builtin_zh, "zh")
  }
  let vars : Map[String, String] = Map([])
  vars["employee"] = employee_name
  vars["period"] = format_period_str(period, lang)
  vars["net"] = format_money_cents(net)
  vars["message"] = message
  let body = render_template(tpl, vars) + app_entry_footer(lang)
  let mut any = false
  for admin_id in admin_ids {
    if self.notify_user(admin_id, body, operator_token~) {
      any = true
    }
  }
  any
}

///|
pub async fn AppState::notify_dispute_replied(
  self : AppState,
  user_id : Int32,
  period : String,
  nickname : String,
  reply : String?,
  resolved : Bool,
  operator_token : String?,
) -> Bool {
  let (tpl, lang) = resolve_notify_template(
    self.store,
    NOTIFY_TYPE_DISPUTE_REPLIED,
  ) catch {
    _ => (notify_def(NOTIFY_TYPE_DISPUTE_REPLIED).builtin_zh, "zh")
  }
  let fallback = if lang == "zh" {
    "管理员已将该异议标记为已解决。"
  } else {
    "The admin marked this dispute as resolved."
  }
  let reply_text = match reply {
    Some(r) if r.trim().to_owned() != "" => r
    _ => if resolved { fallback } else { "" }
  }
  let vars : Map[String, String] = Map([])
  vars["nickname"] = nickname
  vars["period"] = format_period_str(period, lang)
  vars["reply"] = reply_text
  let body = render_template(tpl, vars) + app_entry_footer(lang)
  self.notify_user(user_id, body, operator_token~)
}

///|
// ---- Menu Badges ----
fn AppState::compute_badge(self : AppState, user_id : Int32, is_admin : Bool) -> Int32 {
  let mut n = self.store.count_unviewed_for_user(user_id) catch { _ => 0 }
  if is_admin {
    n += self.store.count_open_disputes() catch { _ => 0 }
    n += self.store.count_failed_notify() catch { _ => 0 }
  }
  n
}

///|
pub async fn AppState::push_user_badge(
  self : AppState,
  user_id : Int32,
  token_opt~ : String? = None,
) -> Unit {
  if user_id <= 0 {
    return
  }
  if self.badge_hook is Some(hook) {
    let admins = self.resolve_admin_user_ids(token_opt)
    hook(user_id, self.compute_badge(user_id, admins.contains(user_id)))
    return
  }
  if self.config.app_id == "" || self.config.app_secret == "" {
    return
  }
  let admins = self.resolve_admin_user_ids(token_opt)
  let count = self.compute_badge(user_id, admins.contains(user_id))
  let client = self.make_client("")
  let _ = client.set_app_badge(user_id, count~) catch {
    e => {
      println("[payslip] pushUserBadge failed: \{@debug.to_string(e)}")
      Json::null()
    }
  }
}

///|
pub async fn AppState::push_admin_badges(
  self : AppState,
  token_opt~ : String? = None,
) -> Unit {
  let admins = self.resolve_admin_user_ids(token_opt)
  if admins.is_empty() {
    return
  }
  if self.badge_hook is Some(hook) {
    for aid in admins {
      hook(aid, self.compute_badge(aid, true))
    }
    return
  }
  if self.config.app_id == "" || self.config.app_secret == "" {
    return
  }
  let client = self.make_client("")
  for aid in admins {
    let count = self.compute_badge(aid, true)
    let _ = client.set_app_badge(aid, count~) catch {
      e => {
        println("[payslip] pushAdminBadges failed: \{@debug.to_string(e)}")
        Json::null()
      }
    }
  }
}

///|
// ---- Scheduled Issue Job ----
pub async fn AppState::run_scheduled_issue(
  self : AppState,
) -> (Int32, Int32, Int32, Int32) {
  let due = self.store.list_due_scheduled_payslips() catch { _ => return (0, 0, 0, 0) }
  if due.is_empty() {
    return (0, 0, 0, 0)
  }
  let uids = due.map(fn(p) { p.user_id })
  let names = self.nicknames_of(uids, None)
  let mut issued : Int32 = 0
  let mut notified : Int32 = 0
  let mut blocked : Int32 = 0
  for p in due {
    let breaches = evaluate_issue_breaches(
      self.store,
      [
        {
          user_id: p.user_id,
          period: p.period,
          gross: p.gross,
          net: p.net,
          name: None,
        },
      ],
    ) catch {
      _ => []
    }
    if !breaches.is_empty() {
      blocked += 1
      let newly_blocked = self.store.mark_scheduled_blocked(p.id) catch {
        _ => false
      }
      if newly_blocked {
        let d : Map[String, Json] = Map([])
        d["period"] = Json::string(p.period)
        d["reason"] = Json::string(format_breach_message(breaches, "zh"))
        d["breaches"] = Json::array(breaches.map(fn(b) { b.to_json() }))
        self.store.insert_audit_log(
          0,
          "cost.block",
          target_type=Some("payslip"),
          target_id=Some(p.id.to_string()),
          detail=Some(Json::object(d)),
        )
      }
      continue
    }
    let updated = match (self.store.issue_scheduled_payslip(p.id) catch { _ => None }) {
      Some(u) => u
      None => continue
    }
    issued += 1
    let d : Map[String, Json] = Map([])
    d["userId"] = Json::number(p.user_id.to_double())
    d["period"] = Json::string(p.period)
    d["gross"] = Json::number(p.gross.to_double())
    d["deduction"] = Json::number((p.gross - p.net).to_double())
    d["net"] = Json::number(p.net.to_double())
    d["via"] = Json::string("scheduled")
    self.store.insert_audit_log(
      0,
      "payslip.issue",
      target_type=Some("payslip"),
      target_id=Some(p.id.to_string()),
      detail=Some(Json::object(d)),
    )
    let nick = names.get(p.user_id).unwrap_or("用户#\{p.user_id}")
    if self.notify_payslip_issued(updated, nick, None) {
      notified += 1
    }
    self.push_user_badge(p.user_id)
  }
  if issued > 0 {
    self.push_admin_badges()
  }
  (due.length(), issued, notified, blocked)
}

///|
// ---- Short-lived Download Links (60s TTL, reusable within TTL, matches lib/download-link.ts) ----
fn AppState::sweep_downloads(self : AppState, now : Int64) -> Unit {
  let expired : Array[String] = []
  for k, v in self.downloads {
    if v.expires_at <= now {
      expired.push(k)
    }
  }
  for k in expired {
    self.downloads.remove(k)
  }
}

///|
pub async fn AppState::create_download_link(
  self : AppState,
  body : Bytes,
  name : String,
  content_type : String,
) -> String {
  let now = @plugin_kit.now_ms()
  self.sweep_downloads(now)
  let id = @plugin_kit.random_hex(16)
  self.downloads[id] = {
    body,
    name,
    content_type,
    expires_at: now + 60_000L,
  }
  "/apps/payslip/api/downloads/\{id}"
}

///|
pub fn AppState::get_download_entry(
  self : AppState,
  id : String,
) -> (Bytes, String, String)? {
  let now = @plugin_kit.now_ms()
  self.sweep_downloads(now)
  match self.downloads.get(id) {
    Some(e) => Some((e.body, e.name, e.content_type))
    None => None
  }
}

///|
// ---- Backup & Restore ----
fn AppState::backup_dir(self : AppState) -> String {
  "\{self.config.data_dir}/backups"
}

///|
pub async fn AppState::resolve_backup_path(
  self : AppState,
  name : String,
) -> String? noraise {
  if !is_valid_backup_name(name) {
    return None
  }
  let full = "\{self.backup_dir()}/\{name}"
  let ex = @fs.exists(full) catch { _ => false }
  if ex { Some(full) } else { None }
}

///|
pub async fn AppState::list_backups(self : AppState) -> Array[BackupEntry] noraise {
  let dir = self.backup_dir()
  let ex = @fs.exists(dir) catch { _ => false }
  if !ex {
    return []
  }
  let files = @fs.readdir(dir) catch { _ => return [] }
  let entries : Array[(BackupEntry, Int64)] = []
  for name in files {
    if !is_valid_backup_name(name) {
      continue
    }
    let full = "\{dir}/\{name}"
    let sz = native_file_size(full)
    let mtime = native_file_mtime_ms(full)
    if sz >= 0L && mtime >= 0L {
      entries.push(
        (
          { name, size: sz, created_at: @plugin_kit.format_iso_ms(mtime) },
          mtime,
        ),
      )
    }
  }
  // Sort descending by createdAt (then name)
  entries.sort_by(fn(a, b) {
    if a.0.created_at > b.0.created_at {
      -1
    } else if a.0.created_at < b.0.created_at {
      1
    } else if a.0.name > b.0.name {
      -1
    } else if a.0.name < b.0.name {
      1
    } else {
      0
    }
  })
  entries.map(fn(e) { e.0 })
}

///|
pub async fn AppState::create_backup(
  self : AppState,
) -> BackupEntry raise @plugin_kit.ApiFail {
  let dir = self.backup_dir()
  @fs.mkdir(dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e => raise @plugin_kit.Internal("Failed to create backup dir: \{e}")
  }
  let base_ts = native_local_ymdhms()
  let mut name = "payslip-\{base_ts}.db"
  let mut full = "\{dir}/\{name}"
  if (@fs.exists(full) catch { _ => false }) {
    let mut i = 1
    while true {
      let cand = "payslip-\{base_ts}-\{i}.db"
      let cand_full = "\{dir}/\{cand}"
      if !(@fs.exists(cand_full) catch { _ => false }) {
        name = cand
        full = cand_full
        break
      }
      i += 1
    }
  }
  self.store.vacuum_into(full)
  let sz = native_file_size(full)
  let mtime = native_file_mtime_ms(full)
  let created_at = if mtime >= 0L {
    @plugin_kit.format_iso_ms(mtime)
  } else {
    @plugin_kit.now_iso()
  }
  { name, size: if sz >= 0L { sz } else { 0L }, created_at }
}

///|
pub async fn AppState::prune_backups(
  self : AppState,
  keep~ : Int32 = BACKUP_KEEP,
) -> Array[String] noraise {
  let all = self.list_backups()
  let removed : Array[String] = []
  let dir = self.backup_dir()
  for i in keep..<all.length() {
    let name = all[i].name
    let _ = native_unlink("\{dir}/\{name}")
    removed.push(name)
  }
  removed
}

///|
pub async fn AppState::perform_backup(
  self : AppState,
  actor_user_id : Int32,
  via : String,
) -> BackupEntry raise @plugin_kit.ApiFail {
  let entry = self.create_backup()
  let pruned = self.prune_backups()
  let d : Map[String, Json] = Map([])
  d["size"] = Json::number(entry.size.to_double())
  d["pruned"] = Json::number(pruned.length().to_double())
  d["via"] = Json::string(via)
  self.store.insert_audit_log(
    actor_user_id,
    "backup.create",
    target_type=Some("backup"),
    target_id=Some(entry.name),
    detail=Some(Json::object(d)),
  )
  entry
}

///|
pub async fn AppState::delete_backup(self : AppState, name : String) -> Bool noraise {
  match self.resolve_backup_path(name) {
    None => false
    Some(full) => native_unlink(full)
  }
}

///|
fn clear_wal_shm(db_path : String) -> Unit {
  let _ = native_unlink("\{db_path}-wal")
  let _ = native_unlink("\{db_path}-shm")
}

///|
pub async fn AppState::restore_backup(
  self : AppState,
  name : String,
) -> Bool raise @plugin_kit.ApiFail {
  let src = match self.resolve_backup_path(name) {
    Some(p) => p
    None => return false
  }
  self.store.close()
  let target = self.config.db_path
  clear_wal_shm(target)
  if !native_copy_and_fsync(src, target) {
    self.store.reopen() catch { _ => () }
    raise @plugin_kit.Internal("Failed to restore backup file")
  }
  clear_wal_shm(target)
  let mut last_err : @plugin_kit.ApiFail? = None
  for attempt in 1..<=6 {
    try {
      self.store.reopen()
      return true
    } catch {
      e => {
        last_err = Some(e)
        clear_wal_shm(target)
        @async.sleep(attempt * 50)
      }
    }
  }
  match last_err {
    Some(e) => raise e
    None => raise @plugin_kit.Internal("Failed to reopen database after restore")
  }
}

///|
/// Daily 03:00 local-time automatic backup check (invoked every minute alongside scheduled-issue).
pub async fn AppState::maybe_run_daily_backup(self : AppState) -> Unit {
  let hour = native_local_hour()
  if hour != 3 {
    return
  }
  let today = native_local_ymd()
  if today == "" || today == self.last_daily_backup_date {
    return
  }
  self.last_daily_backup_date = today
  try {
    let entry = self.perform_backup(0, "scheduled")
    println("[payslip] daily-backup: \{entry.name} (\{entry.size} bytes)")
  } catch {
    e =>
      println(
        "[payslip] daily-backup failed: \{@plugin_kit.api_fail_message(e)}",
      )
  }
}
