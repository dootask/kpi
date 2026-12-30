///|
/// Host platform integration layer for Mailroom (收发室):
/// - Organization directory sync (`contacts/departments`, `users/search`, `users/basic`)
/// - Private parcel arrival & 24h/72h overdue reminders (cold-chain prioritized)
/// - Menu badge sync for recipient pending parcels
/// - Periodic maintenance sweep (reminders + expired photo cleanup)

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
) -> Unit {
  if userid <= 0 {
    return
  }
  let stmt = prepare_stmt(
    self.store.conn,
    "SELECT COUNT(*) FROM parcels WHERE recipient_userid = ? AND status IN ('ready','partial_picked','quarantined')",
  ) catch {
    _ => return
  }
  bind_int(stmt, 1, userid)
  let mut count : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    count = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }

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
  let mut created : Int32 = 0
  let mut updated : Int32 = 0
  for u in users {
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
    let existed = self.store.get_directory_user(u.userid) is Some(_)
    self.store.upsert_directory_user({
      userid: u.userid,
      nickname: nick,
      avatar,
      department_id: dept_id,
      department_name: dept_name,
      phone_tail: "",
      status: "active",
      updated_at: now,
    })
    if existed {
      updated += 1
    } else {
      created += 1
    }
  }
  { departments: depts.length(), fetched_users: users.length(), created, updated }
}

///|
/// Periodic & manual maintenance sweep:
/// 1) Merge and send 24h / 72h overdue parcel reminders (prioritizing cold-chain parcels)
/// 2) Clean expired non-frozen waybill/damage photos
pub async fn AppState::run_maintenance_sweep(
  self : AppState,
  operator_token~ : String? = None,
) -> MaintenanceSweepResult {
  let photos_cleaned = self.store.cleanup_expired_photos()
  let now_ms = @plugin_kit.now_ms()
  let cutoff_24h = @plugin_kit.format_iso_sec((now_ms - 24L * 3_600_000L) / 1000L)
  let cutoff_72h = @plugin_kit.format_iso_sec((now_ms - 72L * 3_600_000L) / 1000L)

  // Group pending overdue parcels per recipient
  let stmt = prepare_stmt(
    self.store.conn,
    "SELECT id, parcel_no, depot_id, recipient_userid, is_cold, arrived_at, reminded_24h, reminded_72h FROM parcels WHERE recipient_userid > 0 AND status IN ('ready','partial_picked') AND ((arrived_at <= ? AND reminded_24h = 0) OR (arrived_at <= ? AND reminded_72h = 0)) ORDER BY is_cold DESC, arrived_at ASC",
  ) catch {
    _ => return { reminders_sent: 0, photos_cleaned }
  }
  bind_str(stmt, 1, cutoff_24h)
  bind_str(stmt, 2, cutoff_72h)
  let by_user : Map[Int32, Array[(String, String, Bool, Bool)]] = Map([])
  try {
    while stmt.step() {
      let pid = col_str(stmt, 0)
      let pno = col_str(stmt, 1)
      let uid = col_int(stmt, 3)
      let cold = col_bool(stmt, 4)
      let arrived = col_str(stmt, 5)
      let r72 = arrived <= cutoff_72h
      match by_user.get(uid) {
        Some(arr) => arr.push((pid, pno, cold, r72))
        None => by_user[uid] = [(pid, pno, cold, r72)]
      }
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }

  let mut reminders_sent : Int32 = 0
  for uid, items in by_user {
    let has_cold = items.iter().any(it => it.2)
    let nos = items.map(it => it.1).join("、")
    let prefix = if has_cold { "【冷藏件优先催领】" } else { "【收发室滞留提醒】" }
    let msg = "\{prefix}您有 \{items.length()} 件包裹（\{nos}）尚未领取，请尽快凭最新取件码前往收发室领取。"
    let sent = self.notify_user(uid, msg, operator_token~)
    if sent || self.notify_hook is Some(_) {
      for it in items {
        let sql = if it.3 {
          "UPDATE parcels SET reminded_24h=1, reminded_72h=1 WHERE id=?"
        } else {
          "UPDATE parcels SET reminded_24h=1 WHERE id=?"
        }
        let up = prepare_stmt(self.store.conn, sql) catch { _ => continue }
        bind_str(up, 1, it.0)
        run_stmt(up) catch { _ => () }
      }
      reminders_sent += 1
    }
  }
  { reminders_sent, photos_cleaned }
}
