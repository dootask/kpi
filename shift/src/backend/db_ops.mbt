///|
/// Business logic, SQLite transactional operations, scheduling invariants,
/// state machines, CSV preview/import/export, idempotency, outbox, and reports.

///|
pub fn Store::get_kv(self : Store, key : String) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_kv WHERE key = ?") catch {
    _ => return ""
  }
  bind_str(stmt, 1, key)
  let mut out = ""
  if (stmt.step() catch { _ => false }) {
    out = col_str(stmt, 0)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::set_kv(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_kv (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let id_s = self.get_kv("bot_id")
  let id = @string.parse_int(id_s) catch { _ => 0 }
  let name = self.get_kv("bot_name")
  let token = self.get_kv("bot_token")
  { id, name, token }
}

///|
pub fn Store::save_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_kv("bot_id", cfg.id.to_string())
  self.set_kv("bot_name", cfg.name)
  self.set_kv("bot_token", cfg.token)
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let cur = self.get_kv("known_admins")
  let ids = @plugin_kit.parse_admin_ids(cur)
  if !ids.contains(userid) {
    ids.push(userid)
    let joined = ids.map(fn(x) { x.to_string() }).join(",")
    self.set_kv("known_admins", joined)
  }
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  @plugin_kit.parse_admin_ids(self.get_kv("known_admins"))
}

///|
pub fn Store::append_event(
  self : Store,
  store_id : String,
  entity_type : String,
  entity_id : String,
  action : String,
  user : AuthUser,
  summary : String,
  payload_json~ : String = "{}",
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO roster_events (id, store_id, entity_type, entity_id, action, actor_userid, actor_name, summary, payload_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, next_id("evt"))
  bind_str(stmt, 2, store_id)
  bind_str(stmt, 3, entity_type)
  bind_str(stmt, 4, entity_id)
  bind_str(stmt, 5, action)
  bind_int(stmt, 6, user.userid)
  bind_str(stmt, 7, user.nickname)
  bind_str(stmt, 8, summary)
  bind_str(stmt, 9, payload_json)
  bind_str(stmt, 10, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
/// Idempotency lookup: same key + same payload_hash -> Some((status, response_json)).
/// Same key + different payload_hash -> raises 409 Conflict!
pub fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  route : String,
  actor_userid : Int32,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  let key = idem_key.trim().to_owned()
  if key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE idem_key=? AND route=? AND actor_userid=?",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, route)
  bind_int(stmt, 3, actor_userid)
  let mut found : (String, Int32, String)? = None
  if (stmt.step() catch { _ => false }) {
    found = Some((col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2)))
  }
  finish_stmt(stmt)
  match found {
    None => None
    Some((saved_hash, status_code, resp_json)) => {
      if saved_hash != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_PAYLOAD_MISMATCH",
          "相同幂等键被用于不同的请求载荷，已拒绝重复写入",
        )
      }
      Some((status_code, resp_json))
    }
  }
}

///|
pub fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  route : String,
  actor_userid : Int32,
  payload_hash : String,
  status_code : Int32,
  response_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  let key = idem_key.trim().to_owned()
  if key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (idem_key, route, actor_userid, payload_hash, status_code, response_json, created_at) VALUES (?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, route)
  bind_int(stmt, 3, actor_userid)
  bind_str(stmt, 4, payload_hash)
  bind_int(stmt, 5, status_code)
  bind_str(stmt, 6, response_json)
  bind_str(stmt, 7, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
/// Enqueue deduplicated outbox notification; ignores duplicates on dedupe_key.
pub fn Store::enqueue_outbox(
  self : Store,
  dedupe_key : String,
  store_id : String,
  target_userid : Int32,
  title : String,
  body : String,
  link_query : String,
) -> Bool raise @plugin_kit.ApiFail {
  let check = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM outbox_notifications WHERE dedupe_key=?",
  )
  bind_str(check, 1, dedupe_key)
  let mut exists = false
  if (check.step() catch { _ => false }) {
    exists = col_i64(check, 0) > 0L
  }
  finish_stmt(check)
  if exists {
    return false
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO outbox_notifications (id, dedupe_key, store_id, target_userid, title, body, link_query, status, attempts, last_error, created_at, sent_at) VALUES (?,?,?,?,?,?,?,'pending',0,'',?,'')",
  )
  bind_str(stmt, 1, next_id("obx"))
  bind_str(stmt, 2, dedupe_key)
  bind_str(stmt, 3, store_id)
  bind_int(stmt, 4, target_userid)
  bind_str(stmt, 5, title)
  bind_str(stmt, 6, body)
  bind_str(stmt, 7, link_query)
  bind_str(stmt, 8, @plugin_kit.now_iso())
  step_and_finalize(stmt)
  true
}

///|
pub fn Store::mark_outbox_result(
  self : Store,
  id : String,
  status : String,
  last_error : String,
) -> Unit raise @plugin_kit.ApiFail {
  let sent_at = if status == "sent" { @plugin_kit.now_iso() } else { "" }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE outbox_notifications SET status=?, attempts=attempts+1, last_error=?, sent_at=CASE WHEN ?<>'' THEN ? ELSE sent_at END WHERE id=?",
  )
  bind_str(stmt, 1, status)
  bind_str(stmt, 2, last_error)
  bind_str(stmt, 3, sent_at)
  bind_str(stmt, 4, sent_at)
  bind_str(stmt, 5, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_outbox(self : Store, id : String) -> OutboxRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, dedupe_key, store_id, target_userid, title, body, link_query, status, attempts, last_error, created_at, sent_at FROM outbox_notifications WHERE id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : OutboxRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      dedupe_key: col_str(stmt, 1),
      store_id: col_str(stmt, 2),
      target_userid: col_int(stmt, 3),
      title: col_str(stmt, 4),
      body: col_str(stmt, 5),
      link_query: col_str(stmt, 6),
      status: col_str(stmt, 7),
      attempts: col_int(stmt, 8),
      last_error: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
      sent_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_outbox(
  self : Store,
  status~ : String = "",
  limit~ : Int32 = 80,
) -> Array[OutboxRecord] {
  let sql = if status != "" {
    "SELECT id, dedupe_key, store_id, target_userid, title, body, link_query, status, attempts, last_error, created_at, sent_at FROM outbox_notifications WHERE status=? ORDER BY created_at DESC LIMIT ?"
  } else {
    "SELECT id, dedupe_key, store_id, target_userid, title, body, link_query, status, attempts, last_error, created_at, sent_at FROM outbox_notifications ORDER BY created_at DESC LIMIT ?"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return [] }
  if status != "" {
    bind_str(stmt, 1, status)
    bind_int(stmt, 2, limit)
  } else {
    bind_int(stmt, 1, limit)
  }
  let out : Array[OutboxRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      dedupe_key: col_str(stmt, 1),
      store_id: col_str(stmt, 2),
      target_userid: col_int(stmt, 3),
      title: col_str(stmt, 4),
      body: col_str(stmt, 5),
      link_query: col_str(stmt, 6),
      status: col_str(stmt, 7),
      attempts: col_int(stmt, 8),
      last_error: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
      sent_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
// ---- Roles & Employee identity lookup ----

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBindingRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, role, store_id, created_at FROM role_bindings WHERE userid=?",
  ) catch {
    _ => return []
  }
  bind_int(stmt, 1, userid)
  let out : Array[RoleBindingRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      role: col_str(stmt, 2),
      store_id: col_str(stmt, 3),
      created_at: col_str(stmt, 4),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_role_bindings(self : Store) -> Array[RoleBindingRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, role, store_id, created_at FROM role_bindings ORDER BY created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[RoleBindingRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      role: col_str(stmt, 2),
      store_id: col_str(stmt, 3),
      created_at: col_str(stmt, 4),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::upsert_role_binding(
  self : Store,
  userid : Int32,
  role : String,
  store_id : String,
  actor : AuthUser,
) -> RoleBindingRecord raise @plugin_kit.ApiFail {
  if !actor.is_admin {
    raise @plugin_kit.Forbidden("仅系统管理员可调整角色授权")
  }
  if userid <= 0 {
    raise @plugin_kit.BadRequest("INVALID_USERID", "请选择有效的组织成员")
  }
  let r = role.trim().to_owned()
  if r != "admin" && r != "manager" && r != "supervisor" && r != "auditor" {
    raise @plugin_kit.BadRequest("INVALID_ROLE", "无效的角色类型")
  }
  let id = next_id("rb")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings (id, userid, role, store_id, created_at) VALUES (?,?,?,?,?) ON CONFLICT(userid, role, store_id) DO UPDATE SET created_at=excluded.created_at",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, userid)
  bind_str(stmt, 3, r)
  bind_str(stmt, 4, store_id.trim().to_owned())
  bind_str(stmt, 5, now)
  step_and_finalize(stmt)
  self.append_event(
    store_id,
    "role_binding",
    id,
    "grant",
    actor,
    "授予成员 #\{userid} 角色 \{r}",
  )
  { id, userid, role: r, store_id: store_id.trim().to_owned(), created_at: now }
}

///|
pub fn Store::delete_role_binding(
  self : Store,
  id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.is_admin {
    raise @plugin_kit.Forbidden("仅系统管理员可撤销角色授权")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM role_bindings WHERE id=?")
  bind_str(stmt, 1, id)
  step_and_finalize(stmt)
  self.append_event("", "role_binding", id, "revoke", actor, "撤销角色授权 \{id}")
}

///|
pub fn Store::find_employee_by_userid(
  self : Store,
  userid : Int32,
) -> EmployeeRecord? {
  if userid <= 0 {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, emp_code, name, store_id, primary_position, department, phone_masked, employment_status, hired_at, resigned_at, max_weekly_hours, created_at FROM employees WHERE userid=? LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_int(stmt, 1, userid)
  let mut out : EmployeeRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      emp_code: col_str(stmt, 2),
      name: col_str(stmt, 3),
      store_id: col_str(stmt, 4),
      primary_position: col_str(stmt, 5),
      department: col_str(stmt, 6),
      phone_masked: col_str(stmt, 7),
      employment_status: col_str(stmt, 8),
      hired_at: col_str(stmt, 9),
      resigned_at: col_str(stmt, 10),
      max_weekly_hours: col_int(stmt, 11),
      created_at: col_str(stmt, 12),
    })
  }
  finish_stmt(stmt)
  out
}

///|
// ---- Stores ----

///|
pub fn Store::list_stores(self : Store) -> Array[StoreRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, site_type, timezone, open_time, close_time, min_rest_hours, max_consecutive_hours, max_weekly_hours, status, created_at FROM stores ORDER BY code ASC",
  ) catch {
    _ => return []
  }
  let out : Array[StoreRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      site_type: col_str(stmt, 3),
      timezone: col_str(stmt, 4),
      open_time: col_str(stmt, 5),
      close_time: col_str(stmt, 6),
      min_rest_hours: col_int(stmt, 7),
      max_consecutive_hours: col_int(stmt, 8),
      max_weekly_hours: col_int(stmt, 9),
      status: col_str(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_store(self : Store, id : String) -> StoreRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, code, name, site_type, timezone, open_time, close_time, min_rest_hours, max_consecutive_hours, max_weekly_hours, status, created_at FROM stores WHERE id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : StoreRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      site_type: col_str(stmt, 3),
      timezone: col_str(stmt, 4),
      open_time: col_str(stmt, 5),
      close_time: col_str(stmt, 6),
      min_rest_hours: col_int(stmt, 7),
      max_consecutive_hours: col_int(stmt, 8),
      max_weekly_hours: col_int(stmt, 9),
      status: col_str(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_store(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> StoreRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("仅管理员或排班经理可新增门店/站点")
  }
  let name = json_str(body, "name", "").trim().to_owned()
  let code = json_str(body, "code", "").trim().to_owned()
  if name == "" || code == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "请填写门店名称和编码")
  }
  let id = next_id("store")
  let site_type = json_str(body, "siteType", "retail")
  let timezone = json_str(body, "timezone", "Asia/Shanghai")
  let open_time = json_str(body, "openTime", "09:00")
  let close_time = json_str(body, "closeTime", "22:00")
  let min_rest = json_int(body, "minRestHours", 11)
  let max_consec = json_int(body, "maxConsecutiveHours", 10)
  let max_week = json_int(body, "maxWeeklyHours", 40)
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO stores (id, code, name, site_type, timezone, open_time, close_time, min_rest_hours, max_consecutive_hours, max_weekly_hours, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,'active',?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, code)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, site_type)
  bind_str(stmt, 5, timezone)
  bind_str(stmt, 6, open_time)
  bind_str(stmt, 7, close_time)
  bind_int(stmt, 8, min_rest)
  bind_int(stmt, 9, max_consec)
  bind_int(stmt, 10, max_week)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)
  self.append_event(id, "store", id, "create", actor, "新增门店「\{name}」（时区 \{timezone}）")
  {
    id,
    code,
    name,
    site_type,
    timezone,
    open_time,
    close_time,
    min_rest_hours: min_rest,
    max_consecutive_hours: max_consec,
    max_weekly_hours: max_week,
    status: "active",
    created_at: now,
  }
}

///|
// ---- Employees, Qualifications, Availability ----

///|
pub fn Store::get_employee(self : Store, id : String) -> EmployeeRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, emp_code, name, store_id, primary_position, department, phone_masked, employment_status, hired_at, resigned_at, max_weekly_hours, created_at FROM employees WHERE id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : EmployeeRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      emp_code: col_str(stmt, 2),
      name: col_str(stmt, 3),
      store_id: col_str(stmt, 4),
      primary_position: col_str(stmt, 5),
      department: col_str(stmt, 6),
      phone_masked: col_str(stmt, 7),
      employment_status: col_str(stmt, 8),
      hired_at: col_str(stmt, 9),
      resigned_at: col_str(stmt, 10),
      max_weekly_hours: col_int(stmt, 11),
      created_at: col_str(stmt, 12),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_employees(
  self : Store,
  store_id~ : String = "",
  position~ : String = "",
  status~ : String = "",
  only_employee_id~ : String = "",
) -> Array[EmployeeRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, emp_code, name, store_id, primary_position, department, phone_masked, employment_status, hired_at, resigned_at, max_weekly_hours, created_at FROM employees ORDER BY emp_code ASC",
  ) catch {
    _ => return []
  }
  let out : Array[EmployeeRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : EmployeeRecord = {
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      emp_code: col_str(stmt, 2),
      name: col_str(stmt, 3),
      store_id: col_str(stmt, 4),
      primary_position: col_str(stmt, 5),
      department: col_str(stmt, 6),
      phone_masked: col_str(stmt, 7),
      employment_status: col_str(stmt, 8),
      hired_at: col_str(stmt, 9),
      resigned_at: col_str(stmt, 10),
      max_weekly_hours: col_int(stmt, 11),
      created_at: col_str(stmt, 12),
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    if position != "" && rec.primary_position != position {
      continue
    }
    if status != "" && rec.employment_status != status {
      continue
    }
    if only_employee_id != "" && rec.id != only_employee_id {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_employee(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> EmployeeRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权新增员工档案")
  }
  let emp_code = json_str(body, "empCode", "").trim().to_owned()
  let name = json_str(body, "name", "").trim().to_owned()
  let store_id = json_str(body, "storeId", "").trim().to_owned()
  let primary_position = json_str(body, "primaryPosition", "收银")
    .trim()
    .to_owned()
  if emp_code == "" || name == "" || store_id == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "工号、姓名与所属门店必填")
  }
  if self.get_store(store_id) is None {
    raise @plugin_kit.BadRequest("STORE_NOT_FOUND", "所属门店不存在")
  }
  let id = next_id("emp")
  let userid = json_int(body, "userid", 0)
  let department = json_str(body, "department", "")
  let phone_masked = json_str(body, "phoneMasked", "")
  let max_weekly_hours = json_int(body, "maxWeeklyHours", 40)
  let hired_at = json_str(body, "hiredAt", "")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO employees (id, userid, emp_code, name, store_id, primary_position, department, phone_masked, employment_status, hired_at, resigned_at, max_weekly_hours, created_at) VALUES (?,?,?,?,?,?,?,?,'active',?,'',?,?)",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, userid)
  bind_str(stmt, 3, emp_code)
  bind_str(stmt, 4, name)
  bind_str(stmt, 5, store_id)
  bind_str(stmt, 6, primary_position)
  bind_str(stmt, 7, department)
  bind_str(stmt, 8, phone_masked)
  bind_str(stmt, 9, hired_at)
  bind_int(stmt, 10, max_weekly_hours)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)
  self.append_event(
    store_id,
    "employee",
    id,
    "create",
    actor,
    "建档员工 \{name}（工号 \{emp_code}，主岗 \{primary_position}）",
  )
  {
    id,
    userid,
    emp_code,
    name,
    store_id,
    primary_position,
    department,
    phone_masked,
    employment_status: "active",
    hired_at,
    resigned_at: "",
    max_weekly_hours,
    created_at: now,
  }
}

///|
pub fn Store::resign_employee(
  self : Store,
  employee_id : String,
  actor : AuthUser,
) -> EmployeeRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权办理员工离职停权")
  }
  let emp = match self.get_employee(employee_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("员工不存在")
  }
  let resigned_at = @plugin_kit.now_iso()[0:10].to_owned()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE employees SET employment_status='resigned', resigned_at=? WHERE id=?",
  )
  bind_str(stmt, 1, resigned_at)
  bind_str(stmt, 2, employee_id)
  step_and_finalize(stmt)
  self.append_event(
    emp.store_id,
    "employee",
    employee_id,
    "resign",
    actor,
    "员工 \{emp.name} 已离职，撤销未来排班访问并保留历史快照",
  )
  { ..emp, employment_status: "resigned", resigned_at }
}

///|
/// CSV preview & batch import for employees + qualifications + availability.
/// Columns: empCode,name,storeId,primaryPosition,certCode,expiresAt,unavailableDay
pub fn Store::preview_employees_csv(
  self : Store,
  csv_text : String,
) -> Array[CsvPreviewRow] {
  let rows : Array[CsvPreviewRow] = []
  let stores = self.list_stores()
  let store_ids : Array[String] = stores.map(fn(s) { s.id })
  let mut line_no : Int32 = 0
  for raw_line in csv_text.split("\n") {
    line_no += 1
    let line = raw_line.trim().to_owned()
    if line == "" {
      continue
    }
    if line_no == 1 && (line.has_prefix("empCode") || line.has_prefix("工号")) {
      continue
    }
    let cols : Array[String] = []
    for part in line.split(",") {
      cols.push(part.trim().to_owned())
    }
    let emp_code = if cols.length() > 0 { cols[0] } else { "" }
    let name = if cols.length() > 1 { cols[1] } else { "" }
    let store_id = if cols.length() > 2 { cols[2] } else { "" }
    let primary_position = if cols.length() > 3 && cols[3] != "" {
      cols[3]
    } else {
      "收银"
    }
    let cert_code = if cols.length() > 4 { cols[4] } else { "" }
    let expires_at = if cols.length() > 5 { cols[5] } else { "" }
    let unavail_raw = if cols.length() > 6 { cols[6] } else { "" }
    let unavail_day = if unavail_raw == "" {
      0
    } else {
      @string.parse_int(unavail_raw) catch { _ => -1 }
    }
    let errs : Array[String] = []
    if emp_code == "" {
      errs.push("工号不能为空")
    }
    if name == "" {
      errs.push("姓名不能为空")
    }
    if !store_ids.contains(store_id) {
      errs.push("门店 ID 不存在(\{store_id})")
    }
    if expires_at != "" && parse_ymd(expires_at) is None {
      errs.push("资格到期日格式错误(需 YYYY-MM-DD)")
    }
    if unavail_day < 0 || unavail_day > 7 {
      errs.push("不可用星期需为 1-7 或留空")
    }
    rows.push({
      line: line_no,
      emp_code,
      name,
      store_id,
      primary_position,
      cert_code,
      expires_at,
      unavailable_day: if unavail_day < 0 { 0 } else { unavail_day },
      valid: errs.is_empty(),
      error_msg: errs.join("；"),
    })
  }
  rows
}

///|
pub fn Store::import_employees_csv(
  self : Store,
  csv_text : String,
  actor : AuthUser,
) -> (Int32, Int32, Array[CsvPreviewRow]) raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("仅管理员或排班经理可批量导入员工与资格")
  }
  let preview = self.preview_employees_csv(csv_text)
  let mut imported : Int32 = 0
  let mut skipped : Int32 = 0
  let now = @plugin_kit.now_iso()
  for row in preview {
    if !row.valid {
      skipped += 1
      continue
    }
    // Check if emp_code exists; if so update primary_position, else insert
    let existing = prepare_stmt(
      self.conn,
      "SELECT id FROM employees WHERE emp_code=?",
    )
    bind_str(existing, 1, row.emp_code)
    let mut emp_id = ""
    if (existing.step() catch { _ => false }) {
      emp_id = col_str(existing, 0)
    }
    finish_stmt(existing)
    if emp_id == "" {
      emp_id = next_id("emp")
      let ins = prepare_stmt(
        self.conn,
        "INSERT INTO employees (id, userid, emp_code, name, store_id, primary_position, department, phone_masked, employment_status, hired_at, resigned_at, max_weekly_hours, created_at) VALUES (?,0,?,?,?,?,?,'','active',?,'',40,?)",
      )
      bind_str(ins, 1, emp_id)
      bind_str(ins, 2, row.emp_code)
      bind_str(ins, 3, row.name)
      bind_str(ins, 4, row.store_id)
      bind_str(ins, 5, row.primary_position)
      bind_str(ins, 6, "导入导入组")
      bind_str(ins, 7, now[0:10].to_owned())
      bind_str(ins, 8, now)
      step_and_finalize(ins)
    }
    if row.cert_code != "" || row.expires_at != "" {
      let q_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO qualifications (id, employee_id, position, cert_code, issued_at, expires_at, status, notes) VALUES (?,?,?,?,?,?,'active','CSV批量导入')",
      )
      bind_str(q_stmt, 1, next_id("qual"))
      bind_str(q_stmt, 2, emp_id)
      bind_str(q_stmt, 3, row.primary_position)
      bind_str(q_stmt, 4, row.cert_code)
      bind_str(q_stmt, 5, now[0:10].to_owned())
      bind_str(q_stmt, 6, row.expires_at)
      step_and_finalize(q_stmt)
    }
    if row.unavailable_day >= 1 && row.unavailable_day <= 7 {
      let a_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO availability (id, employee_id, store_id, day_of_week, specific_date, start_time, end_time, kind, source_ref, reason, created_at) VALUES (?,?,?,?,'','00:00','23:59','unavailable','CSV-IMPORT','CSV导入固定不可用日',?)",
      )
      bind_str(a_stmt, 1, next_id("avail"))
      bind_str(a_stmt, 2, emp_id)
      bind_str(a_stmt, 3, row.store_id)
      bind_int(a_stmt, 4, row.unavailable_day)
      bind_str(a_stmt, 5, now)
      step_and_finalize(a_stmt)
    }
    imported += 1
  }
  self.append_event(
    "",
    "employee",
    "batch_csv",
    "import",
    actor,
    "CSV 批量导入员工与资格：成功 \{imported} 条，跳过错误行 \{skipped} 条",
  )
  (imported, skipped, preview)
}

///|
pub fn Store::list_qualifications(
  self : Store,
  store_id~ : String = "",
  employee_id~ : String = "",
  position~ : String = "",
  status~ : String = "",
) -> Array[QualificationRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT q.id, q.employee_id, e.name, e.store_id, q.position, q.cert_code, q.issued_at, q.expires_at, q.status, q.notes FROM qualifications q JOIN employees e ON e.id = q.employee_id ORDER BY e.emp_code ASC, q.position ASC",
  ) catch {
    _ => return []
  }
  let out : Array[QualificationRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : QualificationRecord = {
      id: col_str(stmt, 0),
      employee_id: col_str(stmt, 1),
      employee_name: col_str(stmt, 2),
      store_id: col_str(stmt, 3),
      position: col_str(stmt, 4),
      cert_code: col_str(stmt, 5),
      issued_at: col_str(stmt, 6),
      expires_at: col_str(stmt, 7),
      status: col_str(stmt, 8),
      notes: col_str(stmt, 9),
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    if employee_id != "" && rec.employee_id != employee_id {
      continue
    }
    if position != "" && rec.position != position {
      continue
    }
    if status != "" && rec.status != status {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_qualification(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> QualificationRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权维护员工岗位资格")
  }
  let employee_id = json_str(body, "employeeId", "").trim().to_owned()
  let position = json_str(body, "position", "").trim().to_owned()
  if employee_id == "" || position == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "员工与岗位必填")
  }
  let emp = match self.get_employee(employee_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("员工不存在")
  }
  let id = next_id("qual")
  let cert_code = json_str(body, "certCode", "")
  let issued_at = json_str(body, "issuedAt", @plugin_kit.now_iso()[0:10].to_owned())
  let expires_at = json_str(body, "expiresAt", "")
  let status = json_str(body, "status", "active")
  let notes = json_str(body, "notes", "")
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO qualifications (id, employee_id, position, cert_code, issued_at, expires_at, status, notes) VALUES (?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, employee_id)
  bind_str(stmt, 3, position)
  bind_str(stmt, 4, cert_code)
  bind_str(stmt, 5, issued_at)
  bind_str(stmt, 6, expires_at)
  bind_str(stmt, 7, status)
  bind_str(stmt, 8, notes)
  step_and_finalize(stmt)
  self.append_event(
    emp.store_id,
    "qualification",
    id,
    "create",
    actor,
    "登记 \{emp.name} 的「\{position}」岗位资格（到期日 \{expires_at}）",
  )
  {
    id,
    employee_id,
    employee_name: emp.name,
    store_id: emp.store_id,
    position,
    cert_code,
    issued_at,
    expires_at,
    status,
    notes,
  }
}

///|
/// Checks whether `employee_id` holds a valid, non-expired qualification for `position`
/// on `work_date` (YYYY-MM-DD). Returns (ok, reason).
pub fn Store::check_qualification_valid(
  self : Store,
  employee_id : String,
  position : String,
  work_date : String,
) -> (Bool, String) {
  let quals = self.list_qualifications(employee_id=employee_id, position=position)
  if quals.is_empty() {
    return (false, "该员工未持有「\{position}」岗位资格")
  }
  let mut has_expired = false
  let mut expired_date = ""
  for q in quals {
    if q.status == "active" {
      if q.expires_at == "" || q.expires_at >= work_date {
        return (true, "")
      } else {
        has_expired = true
        expired_date = q.expires_at
      }
    } else if q.status == "expired" {
      has_expired = true
      expired_date = q.expires_at
    }
  }
  if has_expired {
    (
      false,
      "该员工「\{position}」岗位资格已于 \{expired_date} 过期，在班次日期 \{work_date} 时无效",
    )
  } else {
    (false, "该员工「\{position}」岗位资格当前未生效")
  }
}

///|
pub fn Store::list_availability(
  self : Store,
  store_id~ : String = "",
  employee_id~ : String = "",
) -> Array[AvailabilityRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.employee_id, e.name, a.store_id, a.day_of_week, a.specific_date, a.start_time, a.end_time, a.kind, a.source_ref, a.reason, a.created_at FROM availability a JOIN employees e ON e.id = a.employee_id ORDER BY a.created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[AvailabilityRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : AvailabilityRecord = {
      id: col_str(stmt, 0),
      employee_id: col_str(stmt, 1),
      employee_name: col_str(stmt, 2),
      store_id: col_str(stmt, 3),
      day_of_week: col_int(stmt, 4),
      specific_date: col_str(stmt, 5),
      start_time: col_str(stmt, 6),
      end_time: col_str(stmt, 7),
      kind: col_str(stmt, 8),
      source_ref: col_str(stmt, 9),
      reason: col_str(stmt, 10),
      created_at: col_str(stmt, 11),
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    if employee_id != "" && rec.employee_id != employee_id {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_availability(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> AvailabilityRecord raise @plugin_kit.ApiFail {
  let employee_id = json_str(body, "employeeId", "").trim().to_owned()
  if employee_id == "" {
    raise @plugin_kit.BadRequest("MISSING_EMPLOYEE", "请选择员工")
  }
  let emp = match self.get_employee(employee_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("员工不存在")
  }
  // Regular employee can only submit their own availability
  if !actor.can_manage() && actor.employee_id != employee_id {
    raise @plugin_kit.Forbidden("普通员工仅可维护本人的不可用时段")
  }
  let id = next_id("avail")
  let day_of_week = json_int(body, "dayOfWeek", 0)
  let specific_date = json_str(body, "specificDate", "").trim().to_owned()
  if day_of_week == 0 && specific_date == "" {
    raise @plugin_kit.BadRequest("MISSING_DATE", "请指定不可用的星期或具体日期")
  }
  let start_time = json_str(body, "startTime", "00:00")
  let end_time = json_str(body, "endTime", "23:59")
  let kind = json_str(body, "kind", "unavailable")
  let source_ref = json_str(body, "sourceRef", "")
  let reason = json_str(body, "reason", "")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO availability (id, employee_id, store_id, day_of_week, specific_date, start_time, end_time, kind, source_ref, reason, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, employee_id)
  bind_str(stmt, 3, emp.store_id)
  bind_int(stmt, 4, day_of_week)
  bind_str(stmt, 5, specific_date)
  bind_str(stmt, 6, start_time)
  bind_str(stmt, 7, end_time)
  bind_str(stmt, 8, kind)
  bind_str(stmt, 9, source_ref)
  bind_str(stmt, 10, reason)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)
  self.append_event(
    emp.store_id,
    "availability",
    id,
    "create",
    actor,
    "登记 \{emp.name} 不可用时段（\{reason}）",
  )
  {
    id,
    employee_id,
    employee_name: emp.name,
    store_id: emp.store_id,
    day_of_week,
    specific_date,
    start_time,
    end_time,
    kind,
    source_ref,
    reason,
    created_at: now,
  }
}

///|
// ---- Shift Templates & Coverage Rules ----

///|
pub fn Store::list_shift_templates(
  self : Store,
  store_id~ : String = "",
) -> Array[ShiftTemplateRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, store_id, code, name, position, start_time, end_time, crosses_midnight, break_minutes, color, is_active, created_at FROM shift_templates ORDER BY store_id ASC, start_time ASC",
  ) catch {
    _ => return []
  }
  let out : Array[ShiftTemplateRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : ShiftTemplateRecord = {
      id: col_str(stmt, 0),
      store_id: col_str(stmt, 1),
      code: col_str(stmt, 2),
      name: col_str(stmt, 3),
      position: col_str(stmt, 4),
      start_time: col_str(stmt, 5),
      end_time: col_str(stmt, 6),
      crosses_midnight: col_bool(stmt, 7),
      break_minutes: col_int(stmt, 8),
      color: col_str(stmt, 9),
      is_active: col_bool(stmt, 10),
      created_at: col_str(stmt, 11),
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_shift_template(
  self : Store,
  id : String,
) -> ShiftTemplateRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, store_id, code, name, position, start_time, end_time, crosses_midnight, break_minutes, color, is_active, created_at FROM shift_templates WHERE id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : ShiftTemplateRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      store_id: col_str(stmt, 1),
      code: col_str(stmt, 2),
      name: col_str(stmt, 3),
      position: col_str(stmt, 4),
      start_time: col_str(stmt, 5),
      end_time: col_str(stmt, 6),
      crosses_midnight: col_bool(stmt, 7),
      break_minutes: col_int(stmt, 8),
      color: col_str(stmt, 9),
      is_active: col_bool(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_shift_template(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> ShiftTemplateRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权创建班次模板")
  }
  let store_id = json_str(body, "storeId", "").trim().to_owned()
  let name = json_str(body, "name", "").trim().to_owned()
  let position = json_str(body, "position", "收银").trim().to_owned()
  let start_time = json_str(body, "startTime", "09:00").trim().to_owned()
  let end_time = json_str(body, "endTime", "17:00").trim().to_owned()
  if store_id == "" || name == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "门店与模板名称必填")
  }
  let s_min = match parse_hhmm(start_time) {
    Some(v) => v
    None => raise @plugin_kit.BadRequest("INVALID_TIME", "开始时间格式无效")
  }
  let e_min = match parse_hhmm(end_time) {
    Some(v) => v
    None => raise @plugin_kit.BadRequest("INVALID_TIME", "结束时间格式无效")
  }
  let crosses_midnight = e_min <= s_min
  let break_minutes = json_int(body, "breakMinutes", 60)
  let code = json_str(body, "code", next_id("TPL"))
  let color = json_str(body, "color", "#2F7AE5")
  let id = next_id("tpl")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO shift_templates (id, store_id, code, name, position, start_time, end_time, crosses_midnight, break_minutes, color, is_active, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, store_id)
  bind_str(stmt, 3, code)
  bind_str(stmt, 4, name)
  bind_str(stmt, 5, position)
  bind_str(stmt, 6, start_time)
  bind_str(stmt, 7, end_time)
  bind_bool(stmt, 8, crosses_midnight)
  bind_int(stmt, 9, break_minutes)
  bind_str(stmt, 10, color)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)
  self.append_event(
    store_id,
    "shift_template",
    id,
    "create",
    actor,
    "新建班次模板「\{name}」（\{start_time}-\{end_time}）",
  )
  {
    id,
    store_id,
    code,
    name,
    position,
    start_time,
    end_time,
    crosses_midnight,
    break_minutes,
    color,
    is_active: true,
    created_at: now,
  }
}

///|
pub fn Store::list_coverage_rules(
  self : Store,
  store_id~ : String = "",
) -> Array[CoverageRuleRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT c.id, c.store_id, c.position, c.shift_template_id, COALESCE(t.name, ''), c.day_mask, c.required_count, c.min_rest_hours, c.max_consecutive_hours, c.updated_at FROM coverage_rules c LEFT JOIN shift_templates t ON t.id = c.shift_template_id ORDER BY c.store_id ASC, c.position ASC",
  ) catch {
    _ => return []
  }
  let out : Array[CoverageRuleRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : CoverageRuleRecord = {
      id: col_str(stmt, 0),
      store_id: col_str(stmt, 1),
      position: col_str(stmt, 2),
      shift_template_id: col_str(stmt, 3),
      shift_template_name: col_str(stmt, 4),
      day_mask: col_str(stmt, 5),
      required_count: col_int(stmt, 6),
      min_rest_hours: col_int(stmt, 7),
      max_consecutive_hours: col_int(stmt, 8),
      updated_at: col_str(stmt, 9),
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::upsert_coverage_rule(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> CoverageRuleRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权修改岗位最小覆盖规则")
  }
  let store_id = json_str(body, "storeId", "").trim().to_owned()
  let position = json_str(body, "position", "").trim().to_owned()
  let shift_template_id = json_str(body, "shiftTemplateId", "").trim().to_owned()
  if store_id == "" || position == "" || shift_template_id == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "门店、岗位与班次模板必填")
  }
  let required_count = json_int(body, "requiredCount", 1)
  if required_count < 1 {
    raise @plugin_kit.BadRequest("INVALID_REQUIRED", "最小覆盖人数需 >= 1")
  }
  let day_mask = json_str(body, "dayMask", "1,2,3,4,5,6,7")
  let min_rest = json_int(body, "minRestHours", 11)
  let max_consec = json_int(body, "maxConsecutiveHours", 10)
  let id = next_id("rule")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO coverage_rules (id, store_id, position, shift_template_id, day_mask, required_count, min_rest_hours, max_consecutive_hours, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, store_id)
  bind_str(stmt, 3, position)
  bind_str(stmt, 4, shift_template_id)
  bind_str(stmt, 5, day_mask)
  bind_int(stmt, 6, required_count)
  bind_int(stmt, 7, min_rest)
  bind_int(stmt, 8, max_consec)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)
  let tpl_name = match self.get_shift_template(shift_template_id) {
    Some(t) => t.name
    None => ""
  }
  self.append_event(
    store_id,
    "coverage_rule",
    id,
    "create",
    actor,
    "配置岗位「\{position}」最小覆盖 \{required_count} 人（休间隔 ≥\{min_rest}h）",
  )
  {
    id,
    store_id,
    position,
    shift_template_id,
    shift_template_name: tpl_name,
    day_mask,
    required_count,
    min_rest_hours: min_rest,
    max_consecutive_hours: max_consec,
    updated_at: now,
  }
}

///|
// ---- Rosters & Assignments ----

///|
pub fn Store::get_roster(self : Store, id : String) -> RosterRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.store_id, COALESCE(s.name, ''), r.week_start, r.timezone, r.version, r.parent_roster_id, r.status, r.gap_confirmed, r.gap_confirm_reason, r.published_by, r.published_at, r.notes, r.created_by, r.created_at, r.updated_at FROM rosters r LEFT JOIN stores s ON s.id = r.store_id WHERE r.id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : RosterRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      store_id: col_str(stmt, 1),
      store_name: col_str(stmt, 2),
      week_start: col_str(stmt, 3),
      timezone: col_str(stmt, 4),
      version: col_int(stmt, 5),
      parent_roster_id: col_str(stmt, 6),
      status: col_str(stmt, 7),
      gap_confirmed: col_bool(stmt, 8),
      gap_confirm_reason: col_str(stmt, 9),
      published_by: col_int(stmt, 10),
      published_at: col_str(stmt, 11),
      notes: col_str(stmt, 12),
      created_by: col_int(stmt, 13),
      created_at: col_str(stmt, 14),
      updated_at: col_str(stmt, 15),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_rosters(
  self : Store,
  store_id~ : String = "",
  week_start~ : String = "",
  status~ : String = "",
  only_published_or_active~ : Bool = false,
) -> Array[RosterRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.store_id, COALESCE(s.name, ''), r.week_start, r.timezone, r.version, r.parent_roster_id, r.status, r.gap_confirmed, r.gap_confirm_reason, r.published_by, r.published_at, r.notes, r.created_by, r.created_at, r.updated_at FROM rosters r LEFT JOIN stores s ON s.id = r.store_id ORDER BY r.week_start DESC, r.version DESC",
  ) catch {
    _ => return []
  }
  let out : Array[RosterRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : RosterRecord = {
      id: col_str(stmt, 0),
      store_id: col_str(stmt, 1),
      store_name: col_str(stmt, 2),
      week_start: col_str(stmt, 3),
      timezone: col_str(stmt, 4),
      version: col_int(stmt, 5),
      parent_roster_id: col_str(stmt, 6),
      status: col_str(stmt, 7),
      gap_confirmed: col_bool(stmt, 8),
      gap_confirm_reason: col_str(stmt, 9),
      published_by: col_int(stmt, 10),
      published_at: col_str(stmt, 11),
      notes: col_str(stmt, 12),
      created_by: col_int(stmt, 13),
      created_at: col_str(stmt, 14),
      updated_at: col_str(stmt, 15),
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    if week_start != "" && rec.week_start != week_start {
      continue
    }
    if status != "" && rec.status != status {
      continue
    }
    if only_published_or_active &&
      rec.status != "published" &&
      rec.status != "active" &&
      rec.status != "closed" {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_roster(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> RosterRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权新建周排班表")
  }
  let store_id = json_str(body, "storeId", "").trim().to_owned()
  let week_start = json_str(body, "weekStart", "").trim().to_owned()
  if store_id == "" || parse_ymd(week_start) is None {
    raise @plugin_kit.BadRequest(
      "INVALID_ROSTER_INPUT",
      "请选择门店并填写合法的周起始日期（YYYY-MM-DD）",
    )
  }
  let store = match self.get_store(store_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("门店不存在")
  }
  // Compute next version for (store_id, week_start)
  let v_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version), 0) FROM rosters WHERE store_id=? AND week_start=?",
  )
  bind_str(v_stmt, 1, store_id)
  bind_str(v_stmt, 2, week_start)
  let mut max_ver : Int32 = 0
  if (v_stmt.step() catch { _ => false }) {
    max_ver = col_int(v_stmt, 0)
  }
  finish_stmt(v_stmt)
  let version = max_ver + 1
  let id = next_id("roster")
  let notes = json_str(body, "notes", "")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO rosters (id, store_id, week_start, timezone, version, parent_roster_id, status, gap_confirmed, gap_confirm_reason, published_by, published_at, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,?,'','draft',0,'',0,'',?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, store_id)
  bind_str(stmt, 3, week_start)
  bind_str(stmt, 4, store.timezone)
  bind_int(stmt, 5, version)
  bind_str(stmt, 6, notes)
  bind_int(stmt, 7, actor.userid)
  bind_str(stmt, 8, now)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)
  self.append_event(
    store_id,
    "roster",
    id,
    "create",
    actor,
    "新建「\{store.name}」\{week_start} 周排班草稿 v\{version}",
  )
  {
    id,
    store_id,
    store_name: store.name,
    week_start,
    timezone: store.timezone,
    version,
    parent_roster_id: "",
    status: "draft",
    gap_confirmed: false,
    gap_confirm_reason: "",
    published_by: 0,
    published_at: "",
    notes,
    created_by: actor.userid,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::list_assignments(
  self : Store,
  roster_id~ : String = "",
  store_id~ : String = "",
  employee_id~ : String = "",
  position~ : String = "",
  work_date~ : String = "",
  status~ : String = "",
) -> Array[ShiftAssignmentRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.roster_id, a.store_id, a.employee_id, COALESCE(e.name,''), COALESCE(e.emp_code,''), a.position, a.shift_template_id, COALESCE(t.name,'自定义班次'), a.work_date, a.start_time, a.end_time, a.crosses_midnight, a.start_ts_ms, a.end_ts_ms, a.break_minutes, a.same_day_hours_tenths, a.next_day_hours_tenths, a.is_temp_cover, a.is_overtime, a.status, a.notes, a.created_at, a.updated_at FROM shift_assignments a LEFT JOIN employees e ON e.id = a.employee_id LEFT JOIN shift_templates t ON t.id = a.shift_template_id ORDER BY a.work_date ASC, a.start_time ASC, e.emp_code ASC",
  ) catch {
    _ => return []
  }
  let out : Array[ShiftAssignmentRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : ShiftAssignmentRecord = {
      id: col_str(stmt, 0),
      roster_id: col_str(stmt, 1),
      store_id: col_str(stmt, 2),
      employee_id: col_str(stmt, 3),
      employee_name: col_str(stmt, 4),
      employee_code: col_str(stmt, 5),
      position: col_str(stmt, 6),
      shift_template_id: col_str(stmt, 7),
      template_name: col_str(stmt, 8),
      work_date: col_str(stmt, 9),
      start_time: col_str(stmt, 10),
      end_time: col_str(stmt, 11),
      crosses_midnight: col_bool(stmt, 12),
      start_ts_ms: col_i64(stmt, 13),
      end_ts_ms: col_i64(stmt, 14),
      break_minutes: col_int(stmt, 15),
      same_day_hours_tenths: col_int(stmt, 16),
      next_day_hours_tenths: col_int(stmt, 17),
      is_temp_cover: col_bool(stmt, 18),
      is_overtime: col_bool(stmt, 19),
      status: col_str(stmt, 20),
      notes: col_str(stmt, 21),
      created_at: col_str(stmt, 22),
      updated_at: col_str(stmt, 23),
    }
    if roster_id != "" && rec.roster_id != roster_id {
      continue
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    if employee_id != "" && rec.employee_id != employee_id {
      continue
    }
    if position != "" && rec.position != position {
      continue
    }
    if work_date != "" && rec.work_date != work_date {
      continue
    }
    if status != "" && rec.status != status {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_assignment(
  self : Store,
  id : String,
) -> ShiftAssignmentRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT a.id, a.roster_id, a.store_id, a.employee_id, COALESCE(e.name,''), COALESCE(e.emp_code,''), a.position, a.shift_template_id, COALESCE(t.name,'自定义班次'), a.work_date, a.start_time, a.end_time, a.crosses_midnight, a.start_ts_ms, a.end_ts_ms, a.break_minutes, a.same_day_hours_tenths, a.next_day_hours_tenths, a.is_temp_cover, a.is_overtime, a.status, a.notes, a.created_at, a.updated_at FROM shift_assignments a LEFT JOIN employees e ON e.id = a.employee_id LEFT JOIN shift_templates t ON t.id = a.shift_template_id WHERE a.id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : ShiftAssignmentRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      roster_id: col_str(stmt, 1),
      store_id: col_str(stmt, 2),
      employee_id: col_str(stmt, 3),
      employee_name: col_str(stmt, 4),
      employee_code: col_str(stmt, 5),
      position: col_str(stmt, 6),
      shift_template_id: col_str(stmt, 7),
      template_name: col_str(stmt, 8),
      work_date: col_str(stmt, 9),
      start_time: col_str(stmt, 10),
      end_time: col_str(stmt, 11),
      crosses_midnight: col_bool(stmt, 12),
      start_ts_ms: col_i64(stmt, 13),
      end_ts_ms: col_i64(stmt, 14),
      break_minutes: col_int(stmt, 15),
      same_day_hours_tenths: col_int(stmt, 16),
      next_day_hours_tenths: col_int(stmt, 17),
      is_temp_cover: col_bool(stmt, 18),
      is_overtime: col_bool(stmt, 19),
      status: col_str(stmt, 20),
      notes: col_str(stmt, 21),
      created_at: col_str(stmt, 22),
      updated_at: col_str(stmt, 23),
    })
  }
  finish_stmt(stmt)
  out
}

///|
/// Validates ALL scheduling invariants for assigning `employee_id` to a shift in `roster_id`:
/// 1. Employee active (not resigned)
/// 2. Qualification active & non-expired at `work_date`
/// 3. Employee availability does not block `work_date` / time window
/// 4. No overlapping shift interval `[start_ts_ms, end_ts_ms)` in this roster (excluding `ignore_assignment_id`)
/// 5. Minimum rest interval between adjacent shifts >= store.min_rest_hours
/// 6. Shift net hours <= store.max_consecutive_hours
pub fn Store::validate_assignment_invariants(
  self : Store,
  roster : RosterRecord,
  store : StoreRecord,
  employee_id : String,
  position : String,
  interval : ShiftInterval,
  ignore_assignment_id~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let emp = match self.get_employee(employee_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("员工不存在")
  }
  if emp.employment_status == "resigned" {
    raise @plugin_kit.Conflict(
      "EMPLOYEE_RESIGNED",
      "员工「\{emp.name}」已离职，禁止排入未来班次",
    )
  }
  // Max consecutive hours check
  let shift_hours_tenths = interval.same_day_hours_tenths +
    interval.next_day_hours_tenths
  if shift_hours_tenths > store.max_consecutive_hours * 10 {
    raise @plugin_kit.Conflict(
      "MAX_CONSECUTIVE_HOURS_EXCEEDED",
      "单班净工时超过门店最大连续工时限制（\{store.max_consecutive_hours} 小时）",
    )
  }
  // Qualification check at shift start date
  let (q_ok, q_reason) = self.check_qualification_valid(
    employee_id,
    position,
    interval.work_date,
  )
  if !q_ok {
    raise @plugin_kit.Conflict("QUALIFICATION_INVALID", q_reason)
  }
  // Availability check
  let avails = self.list_availability(employee_id=employee_id)
  for av in avails {
    if av.kind == "unavailable" || av.kind == "leave_ref" {
      if availability_blocks_shift(
          av.day_of_week,
          av.specific_date,
          av.start_time,
          av.end_time,
          interval.work_date,
          interval.start_time,
          interval.end_time,
        ) {
        raise @plugin_kit.Conflict(
          "EMPLOYEE_UNAVAILABLE",
          "员工「\{emp.name}」在 \{interval.work_date} 标记为不可用（\{av.reason}）",
        )
      }
    }
  }
  // Overlap & minimum rest interval check against active assignments of this employee in same roster
  let existing = self.list_assignments(
    roster_id=roster.id,
    employee_id=employee_id,
  )
  let min_rest_min = store.min_rest_hours.to_int64() * 60L
  for other in existing {
    if other.status == "cancelled" || other.id == ignore_assignment_id {
      continue
    }
    if intervals_overlap(
        interval.start_ts_ms,
        interval.end_ts_ms,
        other.start_ts_ms,
        other.end_ts_ms,
      ) {
      raise @plugin_kit.Conflict(
        "OVERLAP_CONFLICT",
        "员工「\{emp.name}」与已有班次 \{other.work_date} \{other.start_time}-\{other.end_time} 时间重叠",
      )
    }
    let gap = rest_gap_minutes(
      interval.start_ts_ms,
      interval.end_ts_ms,
      other.start_ts_ms,
      other.end_ts_ms,
    )
    if gap >= 0L && gap < min_rest_min {
      raise @plugin_kit.Conflict(
        "REST_INTERVAL_VIOLATION",
        "员工「\{emp.name}」与相邻班次 \{other.work_date} \{other.start_time}-\{other.end_time} 休息间隔仅 \{gap / 60L} 小时，低于规定的 \{store.min_rest_hours} 小时",
      )
    }
  }
}

///|
pub fn Store::add_assignment(
  self : Store,
  roster_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> ShiftAssignmentRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权编辑排班班次")
  }
  let roster = match self.get_roster(roster_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("排班表不存在")
  }
  if roster.status != "draft" && roster.status != "review" {
    raise @plugin_kit.Conflict(
      "ROSTER_IMMUTABLE",
      "已发布/生效/归档的排班版本不可覆盖修改，请点击「基于此版本创建新版本」生成新草稿",
    )
  }
  let store = match self.get_store(roster.store_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("门店不存在")
  }
  let employee_id = json_str(body, "employeeId", "").trim().to_owned()
  let work_date = json_str(body, "workDate", "").trim().to_owned()
  let shift_template_id = json_str(body, "shiftTemplateId", "").trim().to_owned()
  let mut position = json_str(body, "position", "").trim().to_owned()
  let mut start_time = json_str(body, "startTime", "").trim().to_owned()
  let mut end_time = json_str(body, "endTime", "").trim().to_owned()
  let mut break_minutes = json_int(body, "breakMinutes", -1)
  let mut tpl_name = "自定义班次"

  if shift_template_id != "" {
    if self.get_shift_template(shift_template_id) is Some(tpl) {
      if position == "" {
        position = tpl.position
      }
      if start_time == "" {
        start_time = tpl.start_time
      }
      if end_time == "" {
        end_time = tpl.end_time
      }
      if break_minutes < 0 {
        break_minutes = tpl.break_minutes
      }
      tpl_name = tpl.name
    }
  }
  if break_minutes < 0 {
    break_minutes = 60
  }
  if employee_id == "" || position == "" || work_date == "" || start_time == "" ||
    end_time == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_FIELDS",
      "员工、岗位、日期与起止时间必填",
    )
  }
  let interval = compute_shift_interval(
    work_date,
    start_time,
    end_time,
    break_minutes,
    roster.timezone,
  )
  self.validate_assignment_invariants(roster, store, employee_id, position, interval)

  let emp = self.get_employee(employee_id).unwrap()
  let is_temp_cover = json_bool(body, "isTempCover", false)
  let notes = json_str(body, "notes", "")

  // Check whether adding this shift pushes employee over weekly max hours (mark overtime flag)
  let emp_shifts = self.list_assignments(
    roster_id=roster.id,
    employee_id=employee_id,
  )
  let mut current_tenths : Int32 = 0
  for s in emp_shifts {
    if s.status != "cancelled" {
      current_tenths += s.same_day_hours_tenths + s.next_day_hours_tenths
    }
  }
  let added_tenths = interval.same_day_hours_tenths + interval.next_day_hours_tenths
  let max_w = if emp.max_weekly_hours > 0 {
    emp.max_weekly_hours
  } else {
    store.max_weekly_hours
  }
  let is_overtime = json_bool(body, "isOvertime", false) ||
    current_tenths + added_tenths > max_w * 10

  let id = next_id("asg")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO shift_assignments (id, roster_id, store_id, employee_id, position, shift_template_id, work_date, start_time, end_time, crosses_midnight, start_ts_ms, end_ts_ms, break_minutes, same_day_hours_tenths, next_day_hours_tenths, is_temp_cover, is_overtime, status, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'scheduled',?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, roster.id)
  bind_str(stmt, 3, roster.store_id)
  bind_str(stmt, 4, employee_id)
  bind_str(stmt, 5, position)
  bind_str(stmt, 6, shift_template_id)
  bind_str(stmt, 7, work_date)
  bind_str(stmt, 8, interval.start_time)
  bind_str(stmt, 9, interval.end_time)
  bind_bool(stmt, 10, interval.crosses_midnight)
  bind_i64(stmt, 11, interval.start_ts_ms)
  bind_i64(stmt, 12, interval.end_ts_ms)
  bind_int(stmt, 13, break_minutes)
  bind_int(stmt, 14, interval.same_day_hours_tenths)
  bind_int(stmt, 15, interval.next_day_hours_tenths)
  bind_bool(stmt, 16, is_temp_cover)
  bind_bool(stmt, 17, is_overtime)
  bind_str(stmt, 18, notes)
  bind_str(stmt, 19, now)
  bind_str(stmt, 20, now)
  step_and_finalize(stmt)

  self.append_event(
    roster.store_id,
    "assignment",
    id,
    "assign",
    actor,
    "排班 \{emp.name} · \{work_date} \{interval.start_time}-\{interval.end_time}（\{position}）",
  )

  {
    id,
    roster_id: roster.id,
    store_id: roster.store_id,
    employee_id,
    employee_name: emp.name,
    employee_code: emp.emp_code,
    position,
    shift_template_id,
    template_name: tpl_name,
    work_date,
    start_time: interval.start_time,
    end_time: interval.end_time,
    crosses_midnight: interval.crosses_midnight,
    start_ts_ms: interval.start_ts_ms,
    end_ts_ms: interval.end_ts_ms,
    break_minutes,
    same_day_hours_tenths: interval.same_day_hours_tenths,
    next_day_hours_tenths: interval.next_day_hours_tenths,
    is_temp_cover,
    is_overtime,
    status: "scheduled",
    notes,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::delete_assignment(
  self : Store,
  roster_id : String,
  assignment_id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权删除班次")
  }
  let roster = match self.get_roster(roster_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("排班表不存在")
  }
  if roster.status != "draft" && roster.status != "review" {
    raise @plugin_kit.Conflict(
      "ROSTER_IMMUTABLE",
      "已发布排班版本不可直接删改班次，请先创建新版本",
    )
  }
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM shift_assignments WHERE id=? AND roster_id=?",
  )
  bind_str(stmt, 1, assignment_id)
  bind_str(stmt, 2, roster_id)
  step_and_finalize(stmt)
  self.append_event(
    roster.store_id,
    "assignment",
    assignment_id,
    "delete",
    actor,
    "移除了排班表 \{roster.week_start} v\{roster.version} 中的班次 \{assignment_id}",
  )
}

///|
/// Computes coverage summary & publish validation checks for a roster.
/// Coverage formula: assigned + approved_temp vs required (gap = max(0, required - effective)).
pub fn Store::evaluate_roster_publish_check(
  self : Store,
  roster_id : String,
) -> PublishCheckResult raise @plugin_kit.ApiFail {
  let roster = match self.get_roster(roster_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("排班表不存在")
  }
  let store = match self.get_store(roster.store_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("门店不存在")
  }
  let rules = self.list_coverage_rules(store_id=roster.store_id)
  let assignments = self.list_assignments(roster_id=roster.id)
  let dates = week_dates_from(roster.week_start)

  let coverage : Array[CoverageSlotSummary] = []
  let issues : Array[PublishIssue] = []
  let mut gap_count : Int32 = 0
  let mut hard_blockers : Int32 = 0
  let mut overtime_count : Int32 = 0
  let mut rest_warnings : Int32 = 0
  let mut expired_quals : Int32 = 0

  // 1. Coverage gaps per day & rule
  for d in dates {
    let dow = iso_weekday_of_ymd(d)
    for r in rules {
      if !day_mask_includes(r.day_mask, dow) {
        continue
      }
      let mut assigned : Int32 = 0
      let mut approved_temp : Int32 = 0
      for a in assignments {
        if a.status == "cancelled" {
          continue
        }
        if a.work_date == d && a.position == r.position {
          if a.is_temp_cover {
            approved_temp += 1
          } else {
            assigned += 1
          }
        }
      }
      let effective = assigned + approved_temp
      let gap = if r.required_count > effective {
        r.required_count - effective
      } else {
        0
      }
      coverage.push({
        work_date: d,
        day_of_week: dow,
        position: r.position,
        shift_template_id: r.shift_template_id,
        shift_template_name: r.shift_template_name,
        required: r.required_count,
        assigned,
        approved_temp,
        effective,
        gap,
      })
      if gap > 0 {
        gap_count += gap
        issues.push({
          kind: "coverage_gap",
          severity: "warning",
          work_date: d,
          employee_id: "",
          employee_name: "",
          position: r.position,
          message: "\{d}「\{r.position}」岗位需 \{r.required_count} 人，当前有效排班 \{effective} 人，缺口 \{gap} 人",
        })
      }
    }
  }

  // 2. Per-employee qualification, overtime, overlap, and rest checks
  let emp_hours : Map[String, Int32] = Map([])
  let emp_names : Map[String, String] = Map([])
  let emp_shifts : Map[String, Array[ShiftAssignmentRecord]] = Map([])
  for a in assignments {
    if a.status == "cancelled" {
      continue
    }
    emp_names[a.employee_id] = a.employee_name
    let prev_h = emp_hours.get(a.employee_id).unwrap_or(0)
    emp_hours[a.employee_id] = prev_h + a.same_day_hours_tenths + a.next_day_hours_tenths
    match emp_shifts.get(a.employee_id) {
      Some(arr) => arr.push(a)
      None => emp_shifts[a.employee_id] = [a]
    }
    let (q_ok, q_msg) = self.check_qualification_valid(
      a.employee_id,
      a.position,
      a.work_date,
    )
    if !q_ok {
      expired_quals += 1
      hard_blockers += 1
      issues.push({
        kind: "expired_qualification",
        severity: "error",
        work_date: a.work_date,
        employee_id: a.employee_id,
        employee_name: a.employee_name,
        position: a.position,
        message: "\{a.employee_name}：\{q_msg}",
      })
    }
  }

  let min_rest_min = store.min_rest_hours.to_int64() * 60L
  for emp_id, shifts in emp_shifts {
    let ename = emp_names.get(emp_id).unwrap_or(emp_id)
    let total_t = emp_hours.get(emp_id).unwrap_or(0)
    if total_t > store.max_weekly_hours * 10 {
      overtime_count += 1
      issues.push({
        kind: "overtime",
        severity: "warning",
        work_date: roster.week_start,
        employee_id: emp_id,
        employee_name: ename,
        position: "",
        message: "\{ename} 本周排班 \{total_t.to_double() / 10.0} 小时，超过周上限 \{store.max_weekly_hours} 小时",
      })
    }
    for i in 0..<shifts.length() {
      for j in (i + 1)..<shifts.length() {
        let a = shifts[i]
        let b = shifts[j]
        if intervals_overlap(a.start_ts_ms, a.end_ts_ms, b.start_ts_ms, b.end_ts_ms) {
          hard_blockers += 1
          issues.push({
            kind: "overlap",
            severity: "error",
            work_date: a.work_date,
            employee_id: emp_id,
            employee_name: ename,
            position: a.position,
            message: "\{ename} 存在重叠班次：\{a.work_date} \{a.start_time}-\{a.end_time} 与 \{b.work_date} \{b.start_time}-\{b.end_time}",
          })
        } else {
          let gap = rest_gap_minutes(a.start_ts_ms, a.end_ts_ms, b.start_ts_ms, b.end_ts_ms)
          if gap >= 0L && gap < min_rest_min {
            rest_warnings += 1
            issues.push({
              kind: "rest_insufficient",
              severity: "warning",
              work_date: b.work_date,
              employee_id: emp_id,
              employee_name: ename,
              position: b.position,
              message: "\{ename} 在 \{a.work_date} 与 \{b.work_date} 之间休息不足 \{store.min_rest_hours} 小时",
            })
          }
        }
      }
    }
  }

  {
    can_publish: hard_blockers == 0,
    requires_gap_confirm: gap_count > 0,
    gap_count,
    hard_blocker_count: hard_blockers,
    overtime_count,
    rest_warning_count: rest_warnings,
    expired_qual_count: expired_quals,
    coverage,
    issues,
  }
}

///|
/// Dry-run intelligent fair-rotation suggestion generator for open coverage gaps.
/// Never mutates the DB (safe for AI & preview). Respects valid qualifications,
/// unavailability (e.g. 李洋 Wednesday), overlap, rest gap, and balances weekly hours.
pub fn Store::generate_roster_preview(
  self : Store,
  roster_id : String,
) -> (Array[GenerateSuggestion], Array[CoverageSlotSummary]) raise @plugin_kit.ApiFail {
  let roster = match self.get_roster(roster_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("排班表不存在")
  }
  let store = match self.get_store(roster.store_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("门店不存在")
  }
  let check = self.evaluate_roster_publish_check(roster_id)
  let employees = self.list_employees(store_id=roster.store_id, status="active")
  let existing = self.list_assignments(roster_id=roster.id)
  let avails = self.list_availability(store_id=roster.store_id)

  // Track simulated hours and intervals per employee
  let sim_hours : Map[String, Int32] = Map([])
  let sim_intervals : Map[String, Array[(Int64, Int64)]] = Map([])
  for e in employees {
    sim_hours[e.id] = 0
    sim_intervals[e.id] = []
  }
  for a in existing {
    if a.status == "cancelled" {
      continue
    }
    sim_hours[a.employee_id] = sim_hours.get(a.employee_id).unwrap_or(0) +
      a.same_day_hours_tenths +
      a.next_day_hours_tenths
    match sim_intervals.get(a.employee_id) {
      Some(arr) => arr.push((a.start_ts_ms, a.end_ts_ms))
      None => sim_intervals[a.employee_id] = [(a.start_ts_ms, a.end_ts_ms)]
    }
  }

  let suggestions : Array[GenerateSuggestion] = []
  let remaining_gaps : Array[CoverageSlotSummary] = []
  let min_rest_min = store.min_rest_hours.to_int64() * 60L

  for slot in check.coverage {
    if slot.gap <= 0 {
      continue
    }
    let tpl = self.get_shift_template(slot.shift_template_id)
    let start_time = match tpl {
      Some(t) => t.start_time
      None => "09:00"
    }
    let end_time = match tpl {
      Some(t) => t.end_time
      None => "17:00"
    }
    let break_min = match tpl {
      Some(t) => t.break_minutes
      None => 60
    }
    let tpl_name = match tpl {
      Some(t) => t.name
      None => slot.shift_template_name
    }
    let iv = compute_shift_interval(
      slot.work_date,
      start_time,
      end_time,
      break_min,
      roster.timezone,
    )
    let mut filled : Int32 = 0
    for _ in 0..<slot.gap {
      // Pick eligible employee with lowest weekly hours (fair rotation)
      let mut best_emp : EmployeeRecord? = None
      let mut best_hours : Int32 = 999_999
      for emp in employees {
        // 1. Qualification valid on work_date
        let (q_ok, _) = self.check_qualification_valid(
          emp.id,
          slot.position,
          slot.work_date,
        )
        if !q_ok {
          continue
        }
        // 2. Availability check
        let mut blocked = false
        for av in avails {
          if av.employee_id == emp.id &&
            (av.kind == "unavailable" || av.kind == "leave_ref") &&
            availability_blocks_shift(
              av.day_of_week,
              av.specific_date,
              av.start_time,
              av.end_time,
              slot.work_date,
              start_time,
              end_time,
            ) {
            blocked = true
            break
          }
        }
        if blocked {
          continue
        }
        // 3. Overlap & min rest check against simulated intervals
        let ivs = sim_intervals.get(emp.id).unwrap_or([])
        let mut conflict = false
        for pair in ivs {
          if intervals_overlap(iv.start_ts_ms, iv.end_ts_ms, pair.0, pair.1) {
            conflict = true
            break
          }
          let rg = rest_gap_minutes(iv.start_ts_ms, iv.end_ts_ms, pair.0, pair.1)
          if rg >= 0L && rg < min_rest_min {
            conflict = true
            break
          }
        }
        if conflict {
          continue
        }
        // 4. Weekly hours cap preference
        let cur_h = sim_hours.get(emp.id).unwrap_or(0)
        let add_h = iv.same_day_hours_tenths + iv.next_day_hours_tenths
        let cap = (if emp.max_weekly_hours > 0 {
            emp.max_weekly_hours
          } else {
            store.max_weekly_hours
          }) *
          10
        if cur_h + add_h > cap {
          continue
        }
        // Prefer primary position match via tiny score adjustment
        let score = cur_h + (if emp.primary_position == slot.position { 0 } else { 5 })
        if score < best_hours {
          best_hours = score
          best_emp = Some(emp)
        }
      }
      match best_emp {
        Some(chosen) => {
          filled += 1
          let cur_h = sim_hours.get(chosen.id).unwrap_or(0)
          sim_hours[chosen.id] = cur_h + iv.same_day_hours_tenths + iv.next_day_hours_tenths
          match sim_intervals.get(chosen.id) {
            Some(arr) => arr.push((iv.start_ts_ms, iv.end_ts_ms))
            None => sim_intervals[chosen.id] = [(iv.start_ts_ms, iv.end_ts_ms)]
          }
          suggestions.push({
            work_date: slot.work_date,
            position: slot.position,
            shift_template_id: slot.shift_template_id,
            template_name: tpl_name,
            start_time,
            end_time,
            employee_id: chosen.id,
            employee_name: chosen.name,
            employee_code: chosen.emp_code,
            reason: "资格有效 · 无不可用冲突 · 公平工时轮换（当前周工时 \{cur_h.to_double() / 10.0}h）",
          })
        }
        None => break
      }
    }
    if filled < slot.gap {
      remaining_gaps.push({
        ..slot,
        assigned: slot.assigned + filled,
        effective: slot.effective + filled,
        gap: slot.gap - filled,
      })
    }
  }
  (suggestions, remaining_gaps)
}

///|
pub fn Store::transition_roster_status(
  self : Store,
  roster_id : String,
  target_status : String,
  actor : AuthUser,
) -> RosterRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权变更排班表状态")
  }
  let roster = match self.get_roster(roster_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("排班表不存在")
  }
  let allowed = match (roster.status, target_status) {
    ("draft", "review") => true
    ("review", "draft") => true
    ("published", "active") => true
    ("published", "closed") => true
    ("active", "closed") => true
    _ => false
  }
  if !allowed {
    raise @plugin_kit.Conflict(
      "INVALID_ROSTER_TRANSITION",
      "排班表状态不支持从「\{roster.status}」变更为「\{target_status}」",
    )
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE rosters SET status=?, updated_at=? WHERE id=?",
  )
  bind_str(stmt, 1, target_status)
  bind_str(stmt, 2, now)
  bind_str(stmt, 3, roster_id)
  step_and_finalize(stmt)
  self.append_event(
    roster.store_id,
    "roster",
    roster_id,
    "status_" + target_status,
    actor,
    "排班表 \{roster.week_start} v\{roster.version} 状态变更为 \{target_status}",
  )
  { ..roster, status: target_status, updated_at: now }
}

///|
/// Publishes a roster snapshot (immutable once published).
/// If coverage gaps exist, `confirm_gaps=true` is strictly required!
/// Generates deduplicated personal outbox notifications per assigned employee.
pub fn Store::publish_roster(
  self : Store,
  roster_id : String,
  confirm_gaps : Bool,
  confirm_reason : String,
  actor : AuthUser,
) -> (RosterRecord, PublishCheckResult, Int32) raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权发布排班表")
  }
  let roster = match self.get_roster(roster_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("排班表不存在")
  }
  if roster.status != "draft" && roster.status != "review" {
    raise @plugin_kit.Conflict(
      "ROSTER_ALREADY_PUBLISHED",
      "排班表当前状态为「\{roster.status}」，不可重复发布",
    )
  }
  let check = self.evaluate_roster_publish_check(roster_id)
  if check.hard_blocker_count > 0 {
    raise @plugin_kit.Conflict(
      "PUBLISH_HARD_BLOCKER",
      "排班表存在 \{check.hard_blocker_count} 项硬性违规（重叠班次或资格过期），请修复后再发布",
    )
  }
  if check.gap_count > 0 && !confirm_gaps {
    raise @plugin_kit.Conflict(
      "GAP_CONFIRMATION_REQUIRED",
      "当前排班表存在 \{check.gap_count} 个岗位覆盖缺口，必须显式勾选确认缺口后方可发布",
    )
  }
  let now = @plugin_kit.now_iso()
  let reason = if check.gap_count > 0 {
    let trimmed = confirm_reason.trim().to_owned()
    if trimmed == "" { "主管已显式确认缺口发布" } else { trimmed }
  } else {
    ""
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE rosters SET status='published', gap_confirmed=?, gap_confirm_reason=?, published_by=?, published_at=?, updated_at=? WHERE id=?",
  )
  bind_bool(stmt, 1, check.gap_count > 0 && confirm_gaps)
  bind_str(stmt, 2, reason)
  bind_int(stmt, 3, actor.userid)
  bind_str(stmt, 4, now)
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, roster_id)
  step_and_finalize(stmt)

  // Enqueue deduplicated outbox notification per employee
  let assignments = self.list_assignments(roster_id=roster_id)
  let emp_counts : Map[String, Int32] = Map([])
  let emp_tenths : Map[String, Int32] = Map([])
  for a in assignments {
    if a.status == "cancelled" {
      continue
    }
    emp_counts[a.employee_id] = emp_counts.get(a.employee_id).unwrap_or(0) + 1
    emp_tenths[a.employee_id] = emp_tenths.get(a.employee_id).unwrap_or(0) +
      a.same_day_hours_tenths +
      a.next_day_hours_tenths
  }
  let mut notified : Int32 = 0
  for emp_id, cnt in emp_counts {
    if self.get_employee(emp_id) is Some(emp) {
      let hrs = emp_tenths.get(emp_id).unwrap_or(0).to_double() / 10.0
      let inserted = self.enqueue_outbox(
        "roster_publish:\{roster.id}:\{emp.id}",
        roster.store_id,
        emp.userid,
        "排班表已发布 · \{roster.store_name}（\{roster.week_start} 周 v\{roster.version}）",
        "\{emp.name}您好，本周共安排 \{cnt} 个班次（\{hrs} 小时），请在工作台查看排班明细。",
        "roster",
      )
      if inserted {
        notified += 1
      }
    }
  }
  self.append_event(
    roster.store_id,
    "roster",
    roster_id,
    "publish",
    actor,
    "发布「\{roster.store_name}」\{roster.week_start} 周排班 v\{roster.version}（缺口 \{check.gap_count}，已生成 \{notified} 条个人通知）",
  )
  let updated : RosterRecord = {
    ..roster,
    status: "published",
    gap_confirmed: check.gap_count > 0 && confirm_gaps,
    gap_confirm_reason: reason,
    published_by: actor.userid,
    published_at: now,
    updated_at: now,
  }
  (updated, check, notified)
}

///|
/// Creates a new draft version v+1 from an existing published/active roster,
/// preserving the published version as an immutable snapshot.
pub fn Store::create_roster_new_version(
  self : Store,
  source_roster_id : String,
  actor : AuthUser,
) -> RosterRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage() {
    raise @plugin_kit.Forbidden("无权创建排班新版本")
  }
  let src = match self.get_roster(source_roster_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("原排班表不存在")
  }
  let v_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version), 0) FROM rosters WHERE store_id=? AND week_start=?",
  )
  bind_str(v_stmt, 1, src.store_id)
  bind_str(v_stmt, 2, src.week_start)
  let mut max_ver : Int32 = src.version
  if (v_stmt.step() catch { _ => false }) {
    max_ver = col_int(v_stmt, 0)
  }
  finish_stmt(v_stmt)
  let new_ver = max_ver + 1
  let new_id = next_id("roster")
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins_r = prepare_stmt(
      self.conn,
      "INSERT INTO rosters (id, store_id, week_start, timezone, version, parent_roster_id, status, gap_confirmed, gap_confirm_reason, published_by, published_at, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,'draft',0,'',0,'',?,?,?,?)",
    )
    bind_str(ins_r, 1, new_id)
    bind_str(ins_r, 2, src.store_id)
    bind_str(ins_r, 3, src.week_start)
    bind_str(ins_r, 4, src.timezone)
    bind_int(ins_r, 5, new_ver)
    bind_str(ins_r, 6, src.id)
    bind_str(ins_r, 7, "基于 v\{src.version} 修订的新版本草稿")
    bind_int(ins_r, 8, actor.userid)
    bind_str(ins_r, 9, now)
    bind_str(ins_r, 10, now)
    step_and_finalize(ins_r)

    let old_assigns = self.list_assignments(roster_id=src.id)
    for a in old_assigns {
      if a.status == "cancelled" {
        continue
      }
      let ins_a = prepare_stmt(
        self.conn,
        "INSERT INTO shift_assignments (id, roster_id, store_id, employee_id, position, shift_template_id, work_date, start_time, end_time, crosses_midnight, start_ts_ms, end_ts_ms, break_minutes, same_day_hours_tenths, next_day_hours_tenths, is_temp_cover, is_overtime, status, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'scheduled',?,?,?)",
      )
      bind_str(ins_a, 1, next_id("asg"))
      bind_str(ins_a, 2, new_id)
      bind_str(ins_a, 3, a.store_id)
      bind_str(ins_a, 4, a.employee_id)
      bind_str(ins_a, 5, a.position)
      bind_str(ins_a, 6, a.shift_template_id)
      bind_str(ins_a, 7, a.work_date)
      bind_str(ins_a, 8, a.start_time)
      bind_str(ins_a, 9, a.end_time)
      bind_bool(ins_a, 10, a.crosses_midnight)
      bind_i64(ins_a, 11, a.start_ts_ms)
      bind_i64(ins_a, 12, a.end_ts_ms)
      bind_int(ins_a, 13, a.break_minutes)
      bind_int(ins_a, 14, a.same_day_hours_tenths)
      bind_int(ins_a, 15, a.next_day_hours_tenths)
      bind_bool(ins_a, 16, a.is_temp_cover)
      bind_bool(ins_a, 17, a.is_overtime)
      bind_str(ins_a, 18, a.notes)
      bind_str(ins_a, 19, now)
      bind_str(ins_a, 20, now)
      step_and_finalize(ins_a)
    }

    self.append_event(
      src.store_id,
      "roster",
      new_id,
      "new_version",
      actor,
      "基于「\{src.store_name}」\{src.week_start} v\{src.version} 生成新草稿 v\{new_ver}（原快照完整保留）",
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_roster(new_id).unwrap()
}

///|
// ---- Swap Requests (requested -> accepted -> approved -> applied | rejected) ----

///|
pub fn Store::get_swap_request(self : Store, id : String) -> SwapRequestRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.roster_id, s.store_id, s.requester_employee_id, COALESCE(e1.name,''), s.requester_assignment_id, COALESCE(a1.work_date||' '||a1.start_time||'-'||a1.end_time||' '||a1.position,''), s.target_employee_id, COALESCE(e2.name,''), s.target_assignment_id, COALESCE(a2.work_date||' '||a2.start_time||'-'||a2.end_time||' '||a2.position,''), s.kind, s.reason, s.status, s.accepted_by, s.accepted_at, s.approved_by, s.approved_at, s.rejected_by, s.rejected_reason, s.applied_at, s.created_at, s.updated_at FROM swap_requests s LEFT JOIN employees e1 ON e1.id=s.requester_employee_id LEFT JOIN employees e2 ON e2.id=s.target_employee_id LEFT JOIN shift_assignments a1 ON a1.id=s.requester_assignment_id LEFT JOIN shift_assignments a2 ON a2.id=s.target_assignment_id WHERE s.id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : SwapRequestRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      roster_id: col_str(stmt, 1),
      store_id: col_str(stmt, 2),
      requester_employee_id: col_str(stmt, 3),
      requester_name: col_str(stmt, 4),
      requester_assignment_id: col_str(stmt, 5),
      requester_shift_label: col_str(stmt, 6),
      target_employee_id: col_str(stmt, 7),
      target_name: col_str(stmt, 8),
      target_assignment_id: col_str(stmt, 9),
      target_shift_label: col_str(stmt, 10),
      kind: col_str(stmt, 11),
      reason: col_str(stmt, 12),
      status: col_str(stmt, 13),
      accepted_by: col_int(stmt, 14),
      accepted_at: col_str(stmt, 15),
      approved_by: col_int(stmt, 16),
      approved_at: col_str(stmt, 17),
      rejected_by: col_int(stmt, 18),
      rejected_reason: col_str(stmt, 19),
      applied_at: col_str(stmt, 20),
      created_at: col_str(stmt, 21),
      updated_at: col_str(stmt, 22),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_swap_requests(
  self : Store,
  store_id~ : String = "",
  status~ : String = "",
  only_employee_id~ : String = "",
) -> Array[SwapRequestRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id, s.roster_id, s.store_id, s.requester_employee_id, COALESCE(e1.name,''), s.requester_assignment_id, COALESCE(a1.work_date||' '||a1.start_time||'-'||a1.end_time||' '||a1.position,''), s.target_employee_id, COALESCE(e2.name,''), s.target_assignment_id, COALESCE(a2.work_date||' '||a2.start_time||'-'||a2.end_time||' '||a2.position,''), s.kind, s.reason, s.status, s.accepted_by, s.accepted_at, s.approved_by, s.approved_at, s.rejected_by, s.rejected_reason, s.applied_at, s.created_at, s.updated_at FROM swap_requests s LEFT JOIN employees e1 ON e1.id=s.requester_employee_id LEFT JOIN employees e2 ON e2.id=s.target_employee_id LEFT JOIN shift_assignments a1 ON a1.id=s.requester_assignment_id LEFT JOIN shift_assignments a2 ON a2.id=s.target_assignment_id ORDER BY s.created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[SwapRequestRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : SwapRequestRecord = {
      id: col_str(stmt, 0),
      roster_id: col_str(stmt, 1),
      store_id: col_str(stmt, 2),
      requester_employee_id: col_str(stmt, 3),
      requester_name: col_str(stmt, 4),
      requester_assignment_id: col_str(stmt, 5),
      requester_shift_label: col_str(stmt, 6),
      target_employee_id: col_str(stmt, 7),
      target_name: col_str(stmt, 8),
      target_assignment_id: col_str(stmt, 9),
      target_shift_label: col_str(stmt, 10),
      kind: col_str(stmt, 11),
      reason: col_str(stmt, 12),
      status: col_str(stmt, 13),
      accepted_by: col_int(stmt, 14),
      accepted_at: col_str(stmt, 15),
      approved_by: col_int(stmt, 16),
      approved_at: col_str(stmt, 17),
      rejected_by: col_int(stmt, 18),
      rejected_reason: col_str(stmt, 19),
      applied_at: col_str(stmt, 20),
      created_at: col_str(stmt, 21),
      updated_at: col_str(stmt, 22),
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    if status != "" && rec.status != status {
      continue
    }
    if only_employee_id != "" &&
      rec.requester_employee_id != only_employee_id &&
      rec.target_employee_id != only_employee_id {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_swap_request(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> SwapRequestRecord raise @plugin_kit.ApiFail {
  if actor.is_resigned() {
    raise @plugin_kit.Forbidden("已离职账号不可发起换班申请")
  }
  let req_assign_id = json_str(body, "requesterAssignmentId", "")
    .trim()
    .to_owned()
  let target_emp_id = json_str(body, "targetEmployeeId", "").trim().to_owned()
  let target_assign_id = json_str(body, "targetAssignmentId", "")
    .trim()
    .to_owned()
  let kind = json_str(body, "kind", "swap")
  let reason = json_str(body, "reason", "").trim().to_owned()
  if req_assign_id == "" || target_emp_id == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_FIELDS",
      "请选择原班次与换班/顶班同事",
    )
  }
  let req_asg = match self.get_assignment(req_assign_id) {
    Some(a) => a
    None => raise @plugin_kit.NotFound("原班次不存在")
  }
  // Employee permission isolation: non-managers can only request swap for their own shift
  if !actor.can_approve_swap() && actor.employee_id != req_asg.employee_id {
    raise @plugin_kit.Forbidden("员工仅可对本人的班次发起换班/顶班申请")
  }
  if req_asg.employee_id == target_emp_id {
    raise @plugin_kit.BadRequest("SELF_SWAP", "不能与自己换班")
  }
  let target_emp = match self.get_employee(target_emp_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("目标同事不存在")
  }
  if target_emp.employment_status == "resigned" {
    raise @plugin_kit.Conflict("TARGET_RESIGNED", "目标同事已离职")
  }
  // Verify target holds valid qualification for requester's position
  let (q_ok, q_msg) = self.check_qualification_valid(
    target_emp_id,
    req_asg.position,
    req_asg.work_date,
  )
  if !q_ok {
    raise @plugin_kit.Conflict("TARGET_QUALIFICATION_INVALID", "对方不满足岗位资格：\{q_msg}")
  }
  if target_assign_id != "" {
    match self.get_assignment(target_assign_id) {
      None => raise @plugin_kit.NotFound("目标班次不存在")
      Some(ta) => {
        if ta.employee_id != target_emp_id {
          raise @plugin_kit.BadRequest("MISMATCH_TARGET", "目标班次不属于所选同事")
        }
        let (rq_ok, rq_msg) = self.check_qualification_valid(
          req_asg.employee_id,
          ta.position,
          ta.work_date,
        )
        if !rq_ok {
          raise @plugin_kit.Conflict(
            "REQUESTER_QUALIFICATION_INVALID",
            "申请人不满足对方岗位资格：\{rq_msg}",
          )
        }
      }
    }
  }
  let id = next_id("swap")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO swap_requests (id, roster_id, store_id, requester_employee_id, requester_assignment_id, target_employee_id, target_assignment_id, kind, reason, status, accepted_by, accepted_at, approved_by, approved_at, rejected_by, rejected_reason, applied_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,'requested',0,'',0,'',0,'','',?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, req_asg.roster_id)
  bind_str(stmt, 3, req_asg.store_id)
  bind_str(stmt, 4, req_asg.employee_id)
  bind_str(stmt, 5, req_assign_id)
  bind_str(stmt, 6, target_emp_id)
  bind_str(stmt, 7, target_assign_id)
  bind_str(stmt, 8, kind)
  bind_str(stmt, 9, reason)
  bind_str(stmt, 10, now)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  let _ = self.enqueue_outbox(
    "swap_requested:\{id}:\{target_emp.id}",
    req_asg.store_id,
    target_emp.userid,
    "收到换班申请 · \{req_asg.employee_name} ⇄ \{target_emp.name}",
    "\{req_asg.employee_name} 申请交换 \{req_asg.work_date} \{req_asg.start_time}-\{req_asg.end_time}（\{req_asg.position}），请确认。",
    "swaps",
  )
  self.append_event(
    req_asg.store_id,
    "swap_request",
    id,
    "request",
    actor,
    "\{req_asg.employee_name} 发起与 \{target_emp.name} 的换班申请（待对方确认）",
  )
  self.get_swap_request(id).unwrap()
}

///|
/// Target employee accepts swap (`requested -> accepted`).
/// CRITICAL INVARIANT: Does NOT modify `shift_assignments` yet!
/// Supervisor approval is strictly required before changes take effect.
pub fn Store::accept_swap_request(
  self : Store,
  swap_id : String,
  actor : AuthUser,
) -> SwapRequestRecord raise @plugin_kit.ApiFail {
  if actor.is_resigned() {
    raise @plugin_kit.Forbidden("已离职账号不可确认换班")
  }
  let sw = match self.get_swap_request(swap_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("换班申请不存在")
  }
  if sw.status != "requested" {
    raise @plugin_kit.Conflict(
      "INVALID_SWAP_STATE",
      "当前换班状态为「\{sw.status}」，仅待对方确认状态可执行同意",
    )
  }
  if !actor.is_admin && actor.employee_id != sw.target_employee_id {
    raise @plugin_kit.Forbidden("仅换班目标同事本人可确认同意")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE swap_requests SET status='accepted', accepted_by=?, accepted_at=?, updated_at=? WHERE id=?",
  )
  bind_int(stmt, 1, actor.userid)
  bind_str(stmt, 2, now)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, swap_id)
  step_and_finalize(stmt)

  self.append_event(
    sw.store_id,
    "swap_request",
    swap_id,
    "accept",
    actor,
    "\{sw.target_name} 已确认同意换班（等待主管批准后生效，原排班尚未变更）",
  )
  self.get_swap_request(swap_id).unwrap()
}

///|
/// Supervisor approves swap (`accepted -> approved -> applied`),
/// re-validating conflicts/qualifications and atomically updating assignments!
pub fn Store::approve_swap_request(
  self : Store,
  swap_id : String,
  actor : AuthUser,
) -> SwapRequestRecord raise @plugin_kit.ApiFail {
  if !actor.can_approve_swap() {
    raise @plugin_kit.Forbidden("仅班组主管、门店经理或管理员可批准换班生效")
  }
  let sw = match self.get_swap_request(swap_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("换班申请不存在")
  }
  if sw.status != "accepted" {
    raise @plugin_kit.Conflict(
      "SWAP_NOT_ACCEPTED",
      "换班必须先经对方员工确认同意（当前状态：\{sw.status}），主管方可批准生效",
    )
  }
  let roster = match self.get_roster(sw.roster_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("关联排班表不存在")
  }
  let store = match self.get_store(sw.store_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("门店不存在")
  }
  let req_asg = match self.get_assignment(sw.requester_assignment_id) {
    Some(a) => a
    None => raise @plugin_kit.NotFound("申请人原班次不存在")
  }
  let target_asg_opt = if sw.target_assignment_id != "" {
    self.get_assignment(sw.target_assignment_id)
  } else {
    None
  }

  // Re-validate invariants for target taking requester's shift
  let req_iv = compute_shift_interval(
    req_asg.work_date,
    req_asg.start_time,
    req_asg.end_time,
    req_asg.break_minutes,
    roster.timezone,
  )
  self.validate_assignment_invariants(
    roster,
    store,
    sw.target_employee_id,
    req_asg.position,
    req_iv,
    ignore_assignment_id=sw.target_assignment_id,
  )
  // If two-way swap, also validate requester taking target's shift
  if target_asg_opt is Some(ta) {
    let tgt_iv = compute_shift_interval(
      ta.work_date,
      ta.start_time,
      ta.end_time,
      ta.break_minutes,
      roster.timezone,
    )
    self.validate_assignment_invariants(
      roster,
      store,
      sw.requester_employee_id,
      ta.position,
      tgt_iv,
      ignore_assignment_id=sw.requester_assignment_id,
    )
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    // Atomically swap assignment owners
    let u1 = prepare_stmt(
      self.conn,
      "UPDATE shift_assignments SET employee_id=?, is_temp_cover=?, updated_at=? WHERE id=?",
    )
    bind_str(u1, 1, sw.target_employee_id)
    bind_bool(u1, 2, sw.kind == "cover" || req_asg.is_temp_cover)
    bind_str(u1, 3, now)
    bind_str(u1, 4, sw.requester_assignment_id)
    step_and_finalize(u1)

    if target_asg_opt is Some(ta) {
      let u2 = prepare_stmt(
        self.conn,
        "UPDATE shift_assignments SET employee_id=?, updated_at=? WHERE id=?",
      )
      bind_str(u2, 1, sw.requester_employee_id)
      bind_str(u2, 2, now)
      bind_str(u2, 3, ta.id)
      step_and_finalize(u2)
    }

    let us = prepare_stmt(
      self.conn,
      "UPDATE swap_requests SET status='applied', approved_by=?, approved_at=?, applied_at=?, updated_at=? WHERE id=?",
    )
    bind_int(us, 1, actor.userid)
    bind_str(us, 2, now)
    bind_str(us, 3, now)
    bind_str(us, 4, now)
    bind_str(us, 5, swap_id)
    step_and_finalize(us)

    self.append_event(
      sw.store_id,
      "swap_request",
      swap_id,
      "approve_apply",
      actor,
      "主管已批准 \{sw.requester_name} ⇄ \{sw.target_name} 换班并即时生效",
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  // Enqueue deduplicated outbox notifications for both employees
  if self.get_employee(sw.requester_employee_id) is Some(re) {
    let _ = self.enqueue_outbox(
      "swap_applied:\{swap_id}:\{re.id}",
      sw.store_id,
      re.userid,
      "换班已批准生效 · \{sw.requester_name} ⇄ \{sw.target_name}",
      "主管已批准本次换班申请，排班表已同步更新。",
      "swaps",
    )
  }
  if self.get_employee(sw.target_employee_id) is Some(te) {
    let _ = self.enqueue_outbox(
      "swap_applied:\{swap_id}:\{te.id}",
      sw.store_id,
      te.userid,
      "换班已批准生效 · \{sw.requester_name} ⇄ \{sw.target_name}",
      "主管已批准本次换班申请，排班表已同步更新。",
      "swaps",
    )
  }

  self.get_swap_request(swap_id).unwrap()
}

///|
pub fn Store::reject_swap_request(
  self : Store,
  swap_id : String,
  reason : String,
  actor : AuthUser,
) -> SwapRequestRecord raise @plugin_kit.ApiFail {
  let sw = match self.get_swap_request(swap_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("换班申请不存在")
  }
  if sw.status != "requested" && sw.status != "accepted" {
    raise @plugin_kit.Conflict("INVALID_SWAP_STATE", "当前状态不可驳回")
  }
  if !actor.can_approve_swap() && actor.employee_id != sw.target_employee_id {
    raise @plugin_kit.Forbidden("无权驳回此换班申请")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE swap_requests SET status='rejected', rejected_by=?, rejected_reason=?, updated_at=? WHERE id=?",
  )
  bind_int(stmt, 1, actor.userid)
  bind_str(stmt, 2, reason.trim().to_owned())
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, swap_id)
  step_and_finalize(stmt)
  self.append_event(
    sw.store_id,
    "swap_request",
    swap_id,
    "reject",
    actor,
    "驳回 \{sw.requester_name} ⇄ \{sw.target_name} 换班申请（原因：\{reason}）",
  )
  self.get_swap_request(swap_id).unwrap()
}

///|
// ---- Attendance ----

///|
pub fn Store::list_attendance(
  self : Store,
  store_id~ : String = "",
  work_date~ : String = "",
  status~ : String = "",
  only_employee_id~ : String = "",
) -> Array[AttendanceRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT att.id, att.assignment_id, att.roster_id, att.store_id, att.employee_id, COALESCE(e.name,''), COALESCE(e.emp_code,''), att.work_date, COALESCE(a.position,''), COALESCE(a.start_time||'-'||a.end_time,''), att.status, att.check_in_at, att.check_out_at, att.actual_minutes, att.replacement_employee_id, COALESCE(re.name,''), att.notes, att.evidence_upload_id, att.confirmed_by, att.confirmed_at, att.created_at FROM attendance att LEFT JOIN employees e ON e.id=att.employee_id LEFT JOIN employees re ON re.id=att.replacement_employee_id LEFT JOIN shift_assignments a ON a.id=att.assignment_id ORDER BY att.work_date DESC, att.created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[AttendanceRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : AttendanceRecord = {
      id: col_str(stmt, 0),
      assignment_id: col_str(stmt, 1),
      roster_id: col_str(stmt, 2),
      store_id: col_str(stmt, 3),
      employee_id: col_str(stmt, 4),
      employee_name: col_str(stmt, 5),
      employee_code: col_str(stmt, 6),
      work_date: col_str(stmt, 7),
      position: col_str(stmt, 8),
      scheduled_range: col_str(stmt, 9),
      status: col_str(stmt, 10),
      check_in_at: col_str(stmt, 11),
      check_out_at: col_str(stmt, 12),
      actual_minutes: col_int(stmt, 13),
      replacement_employee_id: col_str(stmt, 14),
      replacement_name: col_str(stmt, 15),
      notes: col_str(stmt, 16),
      evidence_upload_id: col_str(stmt, 17),
      confirmed_by: col_int(stmt, 18),
      confirmed_at: col_str(stmt, 19),
      created_at: col_str(stmt, 20),
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    if work_date != "" && rec.work_date != work_date {
      continue
    }
    if status != "" && rec.status != status {
      continue
    }
    if only_employee_id != "" && rec.employee_id != only_employee_id {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::record_attendance(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> AttendanceRecord raise @plugin_kit.ApiFail {
  if actor.is_resigned() {
    raise @plugin_kit.Forbidden("已离职账号不可登记出勤")
  }
  let assignment_id = json_str(body, "assignmentId", "").trim().to_owned()
  if assignment_id == "" {
    raise @plugin_kit.BadRequest("MISSING_ASSIGNMENT", "请选择关联班次")
  }
  let asg = match self.get_assignment(assignment_id) {
    Some(a) => a
    None => raise @plugin_kit.NotFound("班次不存在")
  }
  // Employees may clock in for their own shift; supervisors/managers confirm any
  if !actor.can_confirm_attendance() && actor.employee_id != asg.employee_id {
    raise @plugin_kit.Forbidden("普通员工仅可确认本人班次的出勤打卡")
  }
  let status = json_str(body, "status", "present").trim().to_owned()
  if status != "present" && status != "late" && status != "early_leave" &&
    status != "absent" && status != "replaced" {
    raise @plugin_kit.BadRequest("INVALID_STATUS", "无效的出勤状态")
  }
  let check_in_at = json_str(body, "checkInAt", asg.start_time)
  let check_out_at = json_str(body, "checkOutAt", asg.end_time)
  let default_min = (asg.same_day_hours_tenths + asg.next_day_hours_tenths) * 6
  let actual_minutes = json_int(
    body,
    "actualMinutes",
    if status == "absent" { 0 } else { default_min },
  )
  let replacement_employee_id = json_str(body, "replacementEmployeeId", "")
    .trim()
    .to_owned()
  let notes = json_str(body, "notes", "")
  let evidence_upload_id = json_str(body, "evidenceUploadId", "")
  let id = next_id("att")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO attendance (id, assignment_id, roster_id, store_id, employee_id, work_date, status, check_in_at, check_out_at, actual_minutes, replacement_employee_id, notes, evidence_upload_id, confirmed_by, confirmed_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, asg.id)
  bind_str(stmt, 3, asg.roster_id)
  bind_str(stmt, 4, asg.store_id)
  bind_str(stmt, 5, asg.employee_id)
  bind_str(stmt, 6, asg.work_date)
  bind_str(stmt, 7, status)
  bind_str(stmt, 8, check_in_at)
  bind_str(stmt, 9, check_out_at)
  bind_int(stmt, 10, actual_minutes)
  bind_str(stmt, 11, replacement_employee_id)
  bind_str(stmt, 12, notes)
  bind_str(stmt, 13, evidence_upload_id)
  bind_int(stmt, 14, actor.userid)
  bind_str(stmt, 15, now)
  bind_str(stmt, 16, now)
  step_and_finalize(stmt)

  self.append_event(
    asg.store_id,
    "attendance",
    id,
    "confirm",
    actor,
    "确认 \{asg.employee_name} \{asg.work_date} 出勤状态：\{status}（实际 \{actual_minutes} 分钟，仅供导出不直写薪资）",
  )

  let rep_name = if replacement_employee_id != "" {
    match self.get_employee(replacement_employee_id) {
      Some(e) => e.name
      None => ""
    }
  } else {
    ""
  }
  {
    id,
    assignment_id: asg.id,
    roster_id: asg.roster_id,
    store_id: asg.store_id,
    employee_id: asg.employee_id,
    employee_name: asg.employee_name,
    employee_code: asg.employee_code,
    work_date: asg.work_date,
    position: asg.position,
    scheduled_range: "\{asg.start_time}-\{asg.end_time}",
    status,
    check_in_at,
    check_out_at,
    actual_minutes,
    replacement_employee_id,
    replacement_name: rep_name,
    notes,
    evidence_upload_id,
    confirmed_by: actor.userid,
    confirmed_at: now,
    created_at: now,
  }
}

///|
// ---- Reports, Midnight-Split Hours, Coverage & Dashboard ----

///|
pub fn Store::build_reports(
  self : Store,
  store_id~ : String = "",
  roster_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  // Resolve target roster if specified, otherwise latest published/draft for store
  let target_roster = if roster_id != "" {
    self.get_roster(roster_id)
  } else {
    let rs = self.list_rosters(store_id=store_id)
    if rs.is_empty() {
      None
    } else {
      // Prefer published roster if any, else first
      let mut picked = rs[0]
      for r in rs {
        if r.status == "published" || r.status == "active" {
          picked = r
          break
        }
      }
      Some(picked)
    }
  }

  let eff_store_id = match target_roster {
    Some(r) => r.store_id
    None => store_id
  }
  let eff_tz = match target_roster {
    Some(r) => r.timezone
    None => "Asia/Shanghai"
  }
  let assigns = match target_roster {
    Some(r) => self.list_assignments(roster_id=r.id)
    None => self.list_assignments(store_id=eff_store_id)
  }

  // Daily hours split strictly in store timezone (midnight-crossing splits across work_date & next_date)
  let daily_tenths : Map[String, Int32] = Map([])
  let emp_tenths : Map[String, Int32] = Map([])
  let emp_codes : Map[String, String] = Map([])
  let emp_names : Map[String, String] = Map([])
  let emp_positions : Map[String, String] = Map([])
  let emp_shift_count : Map[String, Int32] = Map([])
  let mut total_assignments : Int32 = 0
  let mut temp_adjust_count : Int32 = 0
  let mut overtime_count : Int32 = 0
  let mut overnight_count : Int32 = 0

  for a in assigns {
    if a.status == "cancelled" {
      continue
    }
    total_assignments += 1
    if a.is_temp_cover {
      temp_adjust_count += 1
    }
    if a.is_overtime {
      overtime_count += 1
    }
    if a.crosses_midnight {
      overnight_count += 1
    }
    daily_tenths[a.work_date] = daily_tenths.get(a.work_date).unwrap_or(0) +
      a.same_day_hours_tenths
    if a.next_day_hours_tenths > 0 {
      let nd = add_days_ymd(a.work_date, 1)
      daily_tenths[nd] = daily_tenths.get(nd).unwrap_or(0) +
        a.next_day_hours_tenths
    }
    emp_tenths[a.employee_id] = emp_tenths.get(a.employee_id).unwrap_or(0) +
      a.same_day_hours_tenths +
      a.next_day_hours_tenths
    emp_codes[a.employee_id] = a.employee_code
    emp_names[a.employee_id] = a.employee_name
    emp_positions[a.employee_id] = a.position
    emp_shift_count[a.employee_id] = emp_shift_count
      .get(a.employee_id)
      .unwrap_or(0) +
      1
  }

  // Coverage rate denominator: sum(required) across all rule slots in target roster
  let mut total_required : Int32 = 0
  let mut total_covered : Int32 = 0
  let mut gap_count : Int32 = 0
  let coverage_slots : Array[Json] = []
  if target_roster is Some(tr) {
    let chk = self.evaluate_roster_publish_check(tr.id)
    gap_count = chk.gap_count
    for c in chk.coverage {
      total_required += c.required
      let capped = if c.effective > c.required { c.required } else { c.effective }
      total_covered += capped
      coverage_slots.push(c.to_json())
    }
  }
  let coverage_rate_pct = if total_required > 0 {
    (total_covered.to_double() * 1000.0 / total_required.to_double()).round() /
    10.0
  } else {
    100.0
  }

  // Attendance absence rate
  let atts = self.list_attendance(store_id=eff_store_id)
  let mut absent_cnt : Int32 = 0
  let mut late_cnt : Int32 = 0
  let mut att_total : Int32 = 0
  for att in atts {
    att_total += 1
    if att.status == "absent" {
      absent_cnt += 1
    } else if att.status == "late" || att.status == "early_leave" {
      late_cnt += 1
    }
  }
  let absence_rate_pct = if att_total > 0 {
    (absent_cnt.to_double() * 1000.0 / att_total.to_double()).round() / 10.0
  } else {
    0.0
  }

  let swaps = self.list_swap_requests(store_id=eff_store_id)
  let mut applied_swaps : Int32 = 0
  for sw in swaps {
    if sw.status == "applied" {
      applied_swaps += 1
    }
  }
  let adjust_rate_pct = if total_assignments > 0 {
    ((temp_adjust_count + applied_swaps).to_double() * 1000.0 /
      total_assignments.to_double()).round() /
    10.0
  } else {
    0.0
  }

  // Build sorted daily hours array
  let day_keys : Array[String] = []
  for k, _ in daily_tenths {
    day_keys.push(k)
  }
  day_keys.sort()
  let daily_arr : Array[Json] = []
  for dk in day_keys {
    let dm : Map[String, Json] = Map([])
    dm["date"] = Json::string(dk)
    dm["hours"] = Json::number(
      daily_tenths.get(dk).unwrap_or(0).to_double() / 10.0,
    )
    daily_arr.push(Json::object(dm))
  }

  // Build employee hours summary array
  let emp_arr : Array[Json] = []
  let max_week_h = match self.get_store(eff_store_id) {
    Some(s) => s.max_weekly_hours
    None => 40
  }
  for eid, tenths in emp_tenths {
    let em : Map[String, Json] = Map([])
    let hrs = tenths.to_double() / 10.0
    em["employeeId"] = Json::string(eid)
    em["empCode"] = Json::string(emp_codes.get(eid).unwrap_or(""))
    em["employeeName"] = Json::string(emp_names.get(eid).unwrap_or(""))
    em["primaryPosition"] = Json::string(emp_positions.get(eid).unwrap_or(""))
    em["shiftCount"] = Json::number(
      emp_shift_count.get(eid).unwrap_or(0).to_double(),
    )
    em["scheduledHours"] = Json::number(hrs)
    em["overtimeWarning"] = Json::boolean(tenths > max_week_h * 10)
    emp_arr.push(Json::object(em))
  }

  let out : Map[String, Json] = Map([])
  out["storeId"] = Json::string(eff_store_id)
  out["timezone"] = Json::string(eff_tz)
  out["rosterId"] = Json::string(
    match target_roster {
      Some(r) => r.id
      None => ""
    },
  )
  out["weekStart"] = Json::string(
    match target_roster {
      Some(r) => r.week_start
      None => ""
    },
  )
  out["coverageRatePct"] = Json::number(coverage_rate_pct)
  out["coverageDenominator"] = Json::number(total_required.to_double())
  out["coverageNumerator"] = Json::number(total_covered.to_double())
  out["gapCount"] = Json::number(gap_count.to_double())
  out["absenceRatePct"] = Json::number(absence_rate_pct)
  out["attendanceDenominator"] = Json::number(att_total.to_double())
  out["lateOrEarlyCount"] = Json::number(late_cnt.to_double())
  out["tempAdjustRatePct"] = Json::number(adjust_rate_pct)
  out["overtimeAlertCount"] = Json::number(overtime_count.to_double())
  out["overnightShiftCount"] = Json::number(overnight_count.to_double())
  out["totalAssignments"] = Json::number(total_assignments.to_double())
  out["dailyHours"] = Json::array(daily_arr)
  out["employeeHours"] = Json::array(emp_arr)
  out["coverageSlots"] = Json::array(coverage_slots)
  out["scopeNote"] = Json::string(
    "口径：跨午夜班次按门店时区（\{eff_tz}）拆分至自然日；覆盖率=min(有效人数,需求人数)/总需求人次；工时仅供交接与报表导出，不直接写薪资。",
  )
  Json::object(out)
}

///|
/// Generates handoff & hours CSV with UTF-8 BOM, statistical scope + timezone header,
/// leading-zero preservation for employee codes (e.g. "00101"), and CSV formula guard.
pub fn Store::export_handoff_csv(
  self : Store,
  store_id~ : String = "",
  roster_id~ : String = "",
) -> String {
  let roster = if roster_id != "" {
    self.get_roster(roster_id)
  } else {
    let rs = self.list_rosters(store_id=store_id)
    if rs.is_empty() { None } else { Some(rs[0]) }
  }
  let tz = match roster {
    Some(r) => r.timezone
    None => "Asia/Shanghai"
  }
  let week_label = match roster {
    Some(r) => "\{r.store_name} \{r.week_start} v\{r.version} (\{r.status})"
    None => "全部排班"
  }
  let assigns = match roster {
    Some(r) => self.list_assignments(roster_id=r.id)
    None => self.list_assignments(store_id=store_id)
  }
  let lines : Array[String] = []
  lines.push("# 统计口径: \{week_label} | 门店时区: \{tz} | 导出时间: \{@plugin_kit.now_iso()} | 说明: 实际工时仅供导出参考，不直接写入薪资系统")
  lines.push("工号,员工姓名,岗位,排班日期,开始时间,结束时间,是否跨午夜,当日工时(h),次日拆分工时(h),总净工时(h),临时顶班,加班标记,备注")
  for a in assigns {
    if a.status == "cancelled" {
      continue
    }
    let total_h = (a.same_day_hours_tenths + a.next_day_hours_tenths).to_double() /
      10.0
    let row = [
      csv_safe_cell(a.employee_code, preserve_leading_zero=true),
      csv_safe_cell(a.employee_name),
      csv_safe_cell(a.position),
      csv_safe_cell(a.work_date),
      csv_safe_cell(a.start_time),
      csv_safe_cell(a.end_time),
      if a.crosses_midnight { "是" } else { "否" },
      (a.same_day_hours_tenths.to_double() / 10.0).to_string(),
      (a.next_day_hours_tenths.to_double() / 10.0).to_string(),
      total_h.to_string(),
      if a.is_temp_cover { "是" } else { "否" },
      if a.is_overtime { "是" } else { "否" },
      csv_safe_cell(a.notes),
    ].join(",")
    lines.push(row)
  }
  "\u{FEFF}" + lines.join("\n") + "\n"
}

///|
pub fn Store::build_dashboard(
  self : Store,
  user : AuthUser,
  store_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  let is_staff_only = !user.can_approve_swap() && !user.can_audit()
  let only_emp = if is_staff_only { user.employee_id } else { "" }

  let stores = self.list_stores()
  let emps = self.list_employees(
    store_id=store_id,
    status="active",
    only_employee_id=only_emp,
  )
  let rosters = self.list_rosters(
    store_id=store_id,
    only_published_or_active=is_staff_only,
  )
  let swaps = self.list_swap_requests(
    store_id=store_id,
    only_employee_id=only_emp,
  )
  let mut pending_swaps : Int32 = 0
  let mut awaiting_approve : Int32 = 0
  for sw in swaps {
    if sw.status == "requested" || sw.status == "accepted" {
      pending_swaps += 1
    }
    if sw.status == "accepted" {
      awaiting_approve += 1
    }
  }
  let quals = self.list_qualifications(
    store_id=store_id,
    employee_id=only_emp,
  )
  let mut expired_quals : Int32 = 0
  for q in quals {
    if q.status == "expired" {
      expired_quals += 1
    }
  }
  let outbox_failed = self.list_outbox(status="failed").length()
  let reports = self.build_reports(store_id=store_id)

  let m : Map[String, Json] = Map([])
  m["storeCount"] = Json::number(stores.length().to_double())
  m["activeEmployeeCount"] = Json::number(emps.length().to_double())
  m["rosterCount"] = Json::number(rosters.length().to_double())
  m["pendingSwapCount"] = Json::number(pending_swaps.to_double())
  m["awaitingSupervisorApproveCount"] = Json::number(awaiting_approve.to_double())
  m["expiredQualificationCount"] = Json::number(expired_quals.to_double())
  m["outboxFailedCount"] = Json::number(outbox_failed.to_double())
  m["reports"] = reports
  m["recentRosters"] = Json::array(rosters.map(fn(r) { r.to_json() }))
  Json::object(m)
}

///|
pub fn Store::pending_badge_count_for_manager(self : Store) -> Int32 {
  let swaps = self.list_swap_requests(status="accepted")
  swaps.length()
}

///|
// ---- Uploads, Audit Events, Saved Views ----

///|
pub fn Store::find_upload_by_sha256(
  self : Store,
  sha256 : String,
  store_id : String,
) -> UploadRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, store_id, entity_type, entity_id, filename, ext, mime, size_bytes, sha256, storage_path, uploaded_by, created_at FROM uploads WHERE sha256=? AND store_id=? LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, sha256)
  bind_str(stmt, 2, store_id)
  let mut out : UploadRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      store_id: col_str(stmt, 1),
      entity_type: col_str(stmt, 2),
      entity_id: col_str(stmt, 3),
      filename: col_str(stmt, 4),
      ext: col_str(stmt, 5),
      mime: col_str(stmt, 6),
      size_bytes: col_int(stmt, 7),
      sha256: col_str(stmt, 8),
      storage_path: col_str(stmt, 9),
      uploaded_by: col_int(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::save_upload(
  self : Store,
  rec : UploadRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO uploads (id, store_id, entity_type, entity_id, filename, ext, mime, size_bytes, sha256, storage_path, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, rec.id)
  bind_str(stmt, 2, rec.store_id)
  bind_str(stmt, 3, rec.entity_type)
  bind_str(stmt, 4, rec.entity_id)
  bind_str(stmt, 5, rec.filename)
  bind_str(stmt, 6, rec.ext)
  bind_str(stmt, 7, rec.mime)
  bind_int(stmt, 8, rec.size_bytes)
  bind_str(stmt, 9, rec.sha256)
  bind_str(stmt, 10, rec.storage_path)
  bind_int(stmt, 11, rec.uploaded_by)
  bind_str(stmt, 12, rec.created_at)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_upload(self : Store, id : String) -> UploadRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, store_id, entity_type, entity_id, filename, ext, mime, size_bytes, sha256, storage_path, uploaded_by, created_at FROM uploads WHERE id=?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : UploadRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      store_id: col_str(stmt, 1),
      entity_type: col_str(stmt, 2),
      entity_id: col_str(stmt, 3),
      filename: col_str(stmt, 4),
      ext: col_str(stmt, 5),
      mime: col_str(stmt, 6),
      size_bytes: col_int(stmt, 7),
      sha256: col_str(stmt, 8),
      storage_path: col_str(stmt, 9),
      uploaded_by: col_int(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_audit_events(
  self : Store,
  store_id~ : String = "",
  limit~ : Int32 = 120,
) -> Array[RosterEventRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, store_id, entity_type, entity_id, action, actor_userid, actor_name, summary, payload_json, created_at FROM roster_events ORDER BY created_at DESC LIMIT ?",
  ) catch {
    _ => return []
  }
  bind_int(stmt, 1, limit)
  let out : Array[RosterEventRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : RosterEventRecord = {
      id: col_str(stmt, 0),
      store_id: col_str(stmt, 1),
      entity_type: col_str(stmt, 2),
      entity_id: col_str(stmt, 3),
      action: col_str(stmt, 4),
      actor_userid: col_int(stmt, 5),
      actor_name: col_str(stmt, 6),
      summary: col_str(stmt, 7),
      payload_json: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
    }
    if store_id != "" && rec.store_id != store_id {
      continue
    }
    out.push(rec)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_saved_views(
  self : Store,
  owner_userid : Int32,
) -> Array[SavedViewRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, owner_userid, name, entity_type, filter_json, created_at FROM saved_views WHERE owner_userid=? ORDER BY created_at DESC",
  ) catch {
    _ => return []
  }
  bind_int(stmt, 1, owner_userid)
  let out : Array[SavedViewRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      owner_userid: col_int(stmt, 1),
      name: col_str(stmt, 2),
      entity_type: col_str(stmt, 3),
      filter_json: col_str(stmt, 4),
      created_at: col_str(stmt, 5),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_saved_view(
  self : Store,
  owner_userid : Int32,
  name : String,
  entity_type : String,
  filter_json : String,
) -> SavedViewRecord raise @plugin_kit.ApiFail {
  let trimmed = name.trim().to_owned()
  if trimmed == "" {
    raise @plugin_kit.BadRequest("MISSING_NAME", "视图名称不能为空")
  }
  let id = next_id("view")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO saved_views (id, owner_userid, name, entity_type, filter_json, created_at) VALUES (?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, owner_userid)
  bind_str(stmt, 3, trimmed)
  bind_str(stmt, 4, entity_type)
  bind_str(stmt, 5, filter_json)
  bind_str(stmt, 6, now)
  step_and_finalize(stmt)
  { id, owner_userid, name: trimmed, entity_type, filter_json, created_at: now }
}

///|
pub fn Store::delete_saved_view(
  self : Store,
  id : String,
  owner_userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM saved_views WHERE id=? AND owner_userid=?",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, owner_userid)
  step_and_finalize(stmt)
}
