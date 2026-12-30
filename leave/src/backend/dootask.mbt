///|
/// Host platform integration layer for Leave Balance:
/// - Organization directory sync (`contacts/departments`, `users/search`, `users/basic`)
/// - Private expiry reminders (never disclosing private leave reasons)
/// - Menu badge sync for reviewers & HR admins
/// - Periodic overdue bucket expiry & 30/7/1-day reminder scanner

///|
pub fn normalize_avatar(raw : String, dootask_server~ : String = "") -> String {
  let mut s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  if s.has_prefix("{{RemoteURL}}/") {
    s = "/" + s[14:].to_owned()
  } else if s.has_prefix("{{RemoteURL}}") {
    s = "/" + s[13:].to_owned()
  }
  let origin = dootask_server.trim().to_owned()
  if origin != "" && s.has_prefix(origin) {
    s = s[origin.length():].to_owned()
  }
  s
}

///|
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
  if operator_token is Some(otok) && otok != "" {
    let client = @server.DooTaskClient::new(
      otok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let ok = try {
      let _ = client.send_bot_message(userid, text, bot_name=DEFAULT_BOT_NAME)
      true
    } catch {
      _ => false
    }
    if ok {
      return true
    }
  }
  if self.config.app_secret != "" {
    let ok = try {
      let svc_client = self.service_tokens.get_client()
      let _ = svc_client.send_bot_message(
        userid,
        text,
        bot_name=DEFAULT_BOT_NAME,
      )
      true
    } catch {
      _ => false
    }
    if ok {
      return true
    }
  }
  false
}

///|
pub async fn AppState::sync_user_badge(
  self : AppState,
  userid : Int32,
  count : Int32,
) -> Unit {
  if userid <= 0 {
    return
  }
  if self.badge_hook is Some(hook) {
    hook(userid, count)
    return
  }
  if self.config.app_secret == "" {
    return
  }
  let client = @server.DooTaskClient::new(
    "",
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let _ = client.set_app_badge(
    userid,
    count=if count > 0 { count } else { 0 },
    dot=false,
    menu_key="home",
  ) catch {
    _ => Json::null()
  }
}

///|
pub async fn AppState::resolve_users(
  self : AppState,
  user_ids : Array[Int32],
  operator_token : String?,
) -> Map[Int32, UserLite] {
  let result : Map[Int32, UserLite] = Map([])
  let missing : Array[Int32] = []
  for uid in user_ids {
    if uid <= 0 {
      continue
    }
    match self.user_cache.get(uid) {
      Some(u) => result[uid] = u
      None =>
        match (self.store.get_employee(uid) catch { _ => None }) {
          Some(emp) => {
            let lite : UserLite = {
              userid: emp.userid,
              nickname: emp.name,
              email: "",
              avatar: emp.avatar,
            }
            self.user_cache[uid] = lite
            result[uid] = lite
          }
          None => if !missing.contains(uid) { missing.push(uid) }
        }
    }
  }
  if !missing.is_empty() &&
    operator_token is Some(tok) &&
    tok != "" {
    let client = @server.DooTaskClient::new(
      tok,
      server=self.config.dootask_server,
      appid=self.config.app_id,
      secret=self.config.app_secret,
      user_cache_ttl_ms=0L,
    )
    let fetched = client.get_users_basic(missing) catch { _ => [] }
    for u in fetched {
      let nick = u.nickname.trim().to_owned()
      let lite : UserLite = {
        userid: u.userid,
        nickname: if nick == "" { "成员#\{u.userid}" } else { nick },
        email: u.email,
        avatar: normalize_avatar(
          u.userimg,
          dootask_server=self.config.dootask_server,
        ),
      }
      self.user_cache[u.userid] = lite
      result[u.userid] = lite
    }
  }
  for uid in missing {
    if !result.contains(uid) {
      result[uid] = {
        userid: uid,
        nickname: "成员#\{uid}",
        email: "",
        avatar: "",
      }
    }
  }
  result
}

///|
pub async fn AppState::list_host_departments(
  self : AppState,
  token : String,
) -> Array[DepartmentLite] {
  if self.departments_hook is Some(hook) {
    return hook(token)
  }
  if token == "" {
    return []
  }
  let client = @server.DooTaskClient::new(
    token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let raw = @plugin_kit.get_departments(client) catch { _ => return [] }
  raw.map(d => {
    id: d.id,
    name: d.name,
    parent_id: d.parent_id,
    level: d.level,
    member_count: d.member_count,
  })
}

///|
pub async fn AppState::sync_organization(
  self : AppState,
  operator : AuthUser,
) -> OrgSyncResult raise @plugin_kit.ApiFail {
  if operator.token == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_TOKEN",
      "当前环境缺少有效身份令牌，无法同步组织架构",
    )
  }
  let client = @server.DooTaskClient::new(
    operator.token,
    server=self.config.dootask_server,
    appid=self.config.app_id,
    secret=self.config.app_secret,
    user_cache_ttl_ms=0L,
  )
  let depts = @plugin_kit.get_departments(client) catch { _ => [] }
  let dept_map : Map[Int32, String] = Map([])
  for d in depts {
    dept_map[d.id] = d.name
  }

  let users : Array[@plugin_kit.UserSearchItem] = []
  let seen : Map[Int32, Bool] = Map([])
  for page in 1..<=5 {
    let batch = @plugin_kit.search_users(
      client,
      page~,
      pagesize=100,
      include_bots=false,
      include_disabled=false,
    ) catch {
      _ => break
    }
    if batch.is_empty() {
      break
    }
    for u in batch {
      if u.userid > 0 && !u.bot && !seen.contains(u.userid) {
        seen[u.userid] = true
        users.push(u)
      }
    }
    if batch.length() < 100 {
      break
    }
  }

  let now = @plugin_kit.now_iso()
  let today = today_iso_date()
  let mut created : Int32 = 0
  let mut updated : Int32 = 0
  let mut skipped : Int32 = 0

  for u in users {
    if u.userid <= 0 || u.bot {
      skipped += 1
      continue
    }
    let nick = {
      let s = u.nickname.trim().to_owned()
      if s == "" { "成员#\{u.userid}" } else { s }
    }
    let avatar = normalize_avatar(
      u.userimg,
      dootask_server=self.config.dootask_server,
    )
    let dept_id = if u.department.is_empty() { 0 } else { u.department[0] }
    let dept_name = if u.department_name.trim().to_owned() != "" {
      u.department_name.trim().to_owned()
    } else {
      dept_map.get(dept_id).unwrap_or("默认部门")
    }
    self.user_cache[u.userid] = {
      userid: u.userid,
      nickname: nick,
      email: u.email,
      avatar,
    }
    match self.store.get_employee(u.userid) {
      Some(existing) => {
        self.store.upsert_employee({
          ..existing,
          name: nick,
          avatar: if avatar != "" { avatar } else { existing.avatar },
          department_id: if dept_id > 0 { dept_id } else { existing.department_id },
          department_name: if dept_name != "" {
            dept_name
          } else {
            existing.department_name
          },
          updated_at: now,
        })
        updated += 1
      }
      None => {
        self.store.upsert_employee({
          userid: u.userid,
          employee_no: "EMP-\{u.userid}",
          name: nick,
          avatar,
          department_id: dept_id,
          department_name: dept_name,
          manager_userid: 0,
          hire_date: today,
          probation_end_date: "",
          resign_date: "",
          status: "active",
          shift_code: "standard",
          work_timezone: self.config.default_timezone,
          created_at: now,
          updated_at: now,
        })
        created += 1
      }
    }
  }
  {
    departments: depts.length(),
    fetched_users: users.length(),
    created,
    updated,
    skipped,
  }
}

///|
/// Periodic & manual scan for:
/// 1) Expiring overdue buckets
/// 2) Sending private 30/7/1-day (configurable per leave type) expiry reminders
///    (strictly without disclosing private leave reasons).
pub async fn AppState::run_expiry_scan(
  self : AppState,
  today~ : String = "",
  operator_token~ : String? = None,
) -> ExpiryScanResult {
  let ref_date = if today == "" { today_iso_date() } else { today }
  let (expired_buckets, expired_minutes) = self.store.expire_overdue_buckets(
    ref_date,
  ) catch {
    _ => (0, 0)
  }
  let types = self.store.list_leave_types() catch { _ => [] }
  let type_map : Map[String, LeaveType] = Map([])
  for lt in types {
    type_map[lt.code] = lt
  }
  let grants = self.store.list_grants() catch { _ => [] }
  let mut scanned : Int32 = 0
  let mut reminders_sent : Int32 = 0

  for g in grants {
    if g.status != "active" || g.expiry_date == "" {
      continue
    }
    let avail = g.available_minutes(ref_date)
    if avail <= 0 {
      continue
    }
    scanned += 1
    let days_left = days_between_ymd(ref_date, g.expiry_date)
    if days_left < 0 {
      continue
    }
    let (lt_name, remind_days) = match type_map.get(g.leave_type_code) {
      Some(lt) => (lt.name_zh, lt.remind_days)
      None => (g.leave_type_code, [30, 7, 1])
    }
    for rd in remind_days {
      if days_left <= rd {
        let already = self.store.has_expiry_reminder_sent(g.id, rd) catch {
          _ => true
        }
        if !already {
          let hrs = round_1(avail.to_double() / 60.0)
          let msg = "【假期到期提醒】您的「\{lt_name}」有 \{hrs} 小时（\{avail} 分钟）额度将于 \{g.expiry_date} 到期（剩余 \{days_left} 天），请及时合理安排休假。"
          let sent = self.notify_user(g.userid, msg, operator_token~)
          if sent || self.notify_hook is Some(_) {
            self.store.mark_expiry_reminder_sent(g.userid, g.id, rd, ref_date) catch {
              _ => ()
            }
            reminders_sent += 1
          }
          break
        }
      }
    }
  }
  {
    scanned_buckets: scanned,
    expired_buckets,
    expired_minutes,
    reminders_sent,
  }
}
