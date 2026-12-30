///|
/// Core SQLite persistence operations & strict legal-domain invariant enforcement
/// for Legal Case (案件管理).

///|
let id_seq_counter : Ref[Int64] = { val: 1L }

///|
fn next_id(prefix : String) -> String {
  let seq = id_seq_counter.val
  id_seq_counter.val = seq + 1L
  let ms = @plugin_kit.now_ms()
  "\{prefix}_\{ms}_\{seq}"
}

///|
pub fn Store::get_meta(self : Store, key : String) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT v FROM meta_kv WHERE k = ?") catch {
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
pub fn Store::set_meta(
  self : Store,
  key : String,
  val : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO meta_kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, val)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let raw = self.get_meta("bot_config")
  if raw == "" {
    return { id: 0, name: DEFAULT_BOT_NAME, token: "" }
  }
  let parsed = @json.parse(raw) catch {
    _ => return { id: 0, name: DEFAULT_BOT_NAME, token: "" }
  }
  match parsed {
    Object(m) =>
      {
        id: json_int(m, "id", 0),
        name: json_str(m, "name", DEFAULT_BOT_NAME),
        token: json_str(m, "token", ""),
      }
    _ => { id: 0, name: DEFAULT_BOT_NAME, token: "" }
  }
}

///|
pub fn Store::save_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let m : Map[String, Json] = Map([])
  m["id"] = Json::number(cfg.id.to_double())
  m["name"] = Json::string(cfg.name)
  m["token"] = Json::string(cfg.token)
  self.set_meta("bot_config", Json::object(m).stringify())
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let existing = self.list_known_admins()
  if existing.contains(userid) {
    return
  }
  existing.push(userid)
  let arr = Json::array(existing.map(fn(id) { Json::number(id.to_double()) }))
  self.set_meta("known_admins", arr.stringify())
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  let raw = self.get_meta("known_admins")
  let out : Array[Int32] = []
  if raw == "" {
    return out
  }
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for item in arr {
      if item is Number(n, ..) {
        let uid = n.to_int()
        if uid > 0 && !out.contains(uid) {
          out.push(uid)
        }
      }
    }
  }
  out
}

///|
/// Idempotency guard:
/// Returns Some((status_code, cached_json_str)) on exact replay.
/// Raises 409 Conflict if same key used with different payload hash!
pub fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  endpoint : String,
  userid : Int32,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  let k = idem_key.trim().to_owned()
  if k == "" {
    return None
  }
  let key_hash = @plugin_kit.sha256_hex(
    @utf8.encode("\{endpoint}:\{userid}:\{k}"),
  )
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE key_hash = ?",
  )
  bind_str(stmt, 1, key_hash)
  let mut found = false
  let mut stored_hash = ""
  let mut status_code = 200
  let mut response_json = ""
  try {
    if stmt.step() {
      found = true
      stored_hash = col_str(stmt, 0)
      status_code = col_int(stmt, 1)
      response_json = col_str(stmt, 2)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("Idempotency lookup failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  if !found {
    return None
  }
  if stored_hash != payload_hash {
    raise @plugin_kit.Conflict(
      "IDEMPOTENCY_PAYLOAD_MISMATCH",
      "幂等键已被不同请求载荷占用，请更换 Idempotency-Key 后重试",
    )
  }
  Some((status_code, response_json))
}

///|
pub fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  endpoint : String,
  userid : Int32,
  payload_hash : String,
  status_code : Int32,
  response_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  let k = idem_key.trim().to_owned()
  if k == "" {
    return
  }
  let key_hash = @plugin_kit.sha256_hex(
    @utf8.encode("\{endpoint}:\{userid}:\{k}"),
  )
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (key_hash, endpoint, userid, payload_hash, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, key_hash)
  bind_str(stmt, 2, endpoint)
  bind_int(stmt, 3, userid)
  bind_str(stmt, 4, payload_hash)
  bind_int(stmt, 5, status_code)
  bind_str(stmt, 6, response_json)
  bind_str(stmt, 7, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::enqueue_outbox(
  self : Store,
  dedup_key : String,
  case_id : String,
  target_userid : Int32,
  title : String,
  body : String,
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO outbox_notifications (id, dedup_key, case_id, target_userid, channel, title, body, status, attempts, last_error, created_at, sent_at) VALUES (?, ?, ?, ?, 'bot_dm', ?, ?, 'pending', 0, '', ?, '')",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, next_id("ob"))
  bind_str(stmt, 2, dedup_key)
  bind_str(stmt, 3, case_id)
  bind_int(stmt, 4, target_userid)
  bind_str(stmt, 5, title)
  bind_str(stmt, 6, body)
  bind_str(stmt, 7, @plugin_kit.now_iso())
  let _ = step_and_finalize(stmt) catch { _ => () }
}

///|
pub fn Store::list_outbox(
  self : Store,
  status_filter~ : String = "",
  limit~ : Int32 = 50,
) -> Array[OutboxRecord] raise @plugin_kit.ApiFail {
  let sql = if status_filter != "" {
    "SELECT id, dedup_key, case_id, target_userid, channel, title, body, status, attempts, last_error, created_at, sent_at FROM outbox_notifications WHERE status = ? ORDER BY created_at DESC LIMIT ?"
  } else {
    "SELECT id, dedup_key, case_id, target_userid, channel, title, body, status, attempts, last_error, created_at, sent_at FROM outbox_notifications ORDER BY created_at DESC LIMIT ?"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if status_filter != "" {
    bind_str(stmt, 1, status_filter)
    bind_int(stmt, 2, limit)
  } else {
    bind_int(stmt, 1, limit)
  }
  let out : Array[OutboxRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        dedup_key: col_str(stmt, 1),
        case_id: col_str(stmt, 2),
        target_userid: col_int(stmt, 3),
        channel: col_str(stmt, 4),
        title: col_str(stmt, 5),
        body: col_str(stmt, 6),
        status: col_str(stmt, 7),
        attempts: col_int(stmt, 8),
        last_error: col_str(stmt, 9),
        created_at: col_str(stmt, 10),
        sent_at: col_str(stmt, 11),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List outbox failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::mark_outbox_status(
  self : Store,
  id : String,
  status : String,
  last_error : String,
) -> Unit raise @plugin_kit.ApiFail {
  let sent_at = if status == "sent" { @plugin_kit.now_iso() } else { "" }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE outbox_notifications SET status = ?, attempts = attempts + 1, last_error = ?, sent_at = CASE WHEN ? != '' THEN ? ELSE sent_at END WHERE id = ?",
  )
  bind_str(stmt, 1, status)
  bind_str(stmt, 2, last_error)
  bind_str(stmt, 3, sent_at)
  bind_str(stmt, 4, sent_at)
  bind_str(stmt, 5, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::retry_outbox(
  self : Store,
  id : String,
) -> OutboxRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE outbox_notifications SET status = 'pending', last_error = '' WHERE id = ?",
  )
  bind_str(stmt, 1, id)
  step_and_finalize(stmt)
  let rows = self.list_outbox(limit=200)
  for r in rows {
    if r.id == id {
      return r
    }
  }
  raise @plugin_kit.NotFound("未找到通知记录")
}

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBindingRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, user_name, role, can_export_privileged, can_share_external, is_active, created_at FROM role_bindings WHERE userid = ? AND is_active = 1",
  ) catch {
    _ => return []
  }
  bind_int(stmt, 1, userid)
  let out : Array[RoleBindingRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      user_name: col_str(stmt, 2),
      role: col_str(stmt, 3),
      can_export_privileged: col_bool(stmt, 4),
      can_share_external: col_bool(stmt, 5),
      is_active: col_bool(stmt, 6),
      created_at: col_str(stmt, 7),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_role_bindings(
  self : Store,
) -> Array[RoleBindingRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, user_name, role, can_export_privileged, can_share_external, is_active, created_at FROM role_bindings ORDER BY created_at DESC",
  )
  let out : Array[RoleBindingRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        userid: col_int(stmt, 1),
        user_name: col_str(stmt, 2),
        role: col_str(stmt, 3),
        can_export_privileged: col_bool(stmt, 4),
        can_share_external: col_bool(stmt, 5),
        is_active: col_bool(stmt, 6),
        created_at: col_str(stmt, 7),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List role bindings failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::upsert_role_binding(
  self : Store,
  userid : Int32,
  user_name : String,
  role : String,
  can_export_privileged : Bool,
  can_share_external : Bool,
  is_active : Bool,
) -> RoleBindingRecord raise @plugin_kit.ApiFail {
  if userid <= 0 {
    raise @plugin_kit.BadRequest("INVALID_USERID", "必须选择有效成员")
  }
  let r = role.trim().to_owned()
  match r {
    "admin" | "legal_head" | "compliance" | "counsel" | "auditor" => ()
    _ => raise @plugin_kit.BadRequest("INVALID_ROLE", "不支持的角色类型")
  }
  let id = next_id("rb")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings (id, userid, user_name, role, can_export_privileged, can_share_external, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(userid, role) DO UPDATE SET user_name = excluded.user_name, can_export_privileged = excluded.can_export_privileged, can_share_external = excluded.can_share_external, is_active = excluded.is_active",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, userid)
  bind_str(stmt, 3, user_name)
  bind_str(stmt, 4, r)
  bind_bool(stmt, 5, can_export_privileged)
  bind_bool(stmt, 6, can_share_external)
  bind_bool(stmt, 7, is_active)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)
  {
    id,
    userid,
    user_name,
    role: r,
    can_export_privileged,
    can_share_external,
    is_active,
    created_at: now,
  }
}

///|
pub fn Store::load_holidays_map(
  self : Store,
  calendar_code : String,
) -> Map[String, String] {
  let code = calendar_code.trim().to_owned().to_upper()
  let out : Map[String, String] = Map([])
  let stmt = prepare_stmt(
    self.conn,
    "SELECT holiday_date, name FROM statutory_holidays WHERE calendar_code = ?",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, code)
  while (stmt.step() catch { _ => false }) {
    out[col_str(stmt, 0)] = col_str(stmt, 1)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_holidays(
  self : Store,
  calendar_code~ : String = "",
) -> Array[HolidayRecord] raise @plugin_kit.ApiFail {
  let sql = if calendar_code != "" {
    "SELECT calendar_code, holiday_date, name FROM statutory_holidays WHERE calendar_code = ? ORDER BY holiday_date ASC"
  } else {
    "SELECT calendar_code, holiday_date, name FROM statutory_holidays ORDER BY calendar_code ASC, holiday_date ASC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if calendar_code != "" {
    bind_str(stmt, 1, calendar_code.to_upper())
  }
  let out : Array[HolidayRecord] = []
  try {
    while stmt.step() {
      out.push({
        calendar_code: col_str(stmt, 0),
        holiday_date: col_str(stmt, 1),
        name: col_str(stmt, 2),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List holidays failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::append_case_event(
  self : Store,
  case_id : String,
  event_type : String,
  actor_userid : Int32,
  actor_name : String,
  actor_role : String,
  summary : String,
  payload_json~ : String = "{}",
  is_preservation~ : Bool = false,
) -> CaseEventRecord raise @plugin_kit.ApiFail {
  let id = next_id("evt")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO case_events (id, case_id, event_type, actor_userid, actor_name, actor_role, summary, payload_json, is_preservation_event, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, case_id)
  bind_str(stmt, 3, event_type)
  bind_int(stmt, 4, actor_userid)
  bind_str(stmt, 5, actor_name)
  bind_str(stmt, 6, actor_role)
  bind_str(stmt, 7, summary)
  bind_str(stmt, 8, payload_json)
  bind_bool(stmt, 9, is_preservation)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
  {
    id,
    case_id,
    event_type,
    actor_userid,
    actor_name,
    actor_role,
    summary,
    payload_json,
    is_preservation_event: is_preservation,
    created_at: now,
  }
}

///|
fn read_case_row(stmt : @sqlite3.Statement) -> CaseRecord {
  {
    id: col_str(stmt, 0),
    case_no: col_str(stmt, 1),
    external_docket_no: col_str(stmt, 2),
    title: col_str(stmt, 3),
    summary: col_str(stmt, 4),
    case_type: col_str(stmt, 5),
    jurisdiction: col_str(stmt, 6),
    forum: col_str(stmt, 7),
    dispute_amount_cents: col_i64(stmt, 8),
    currency: col_str(stmt, 9),
    stage: col_str(stmt, 10),
    status: col_str(stmt, 11),
    priority: col_str(stmt, 12),
    privilege_level: col_str(stmt, 13),
    strategy_notes: col_str(stmt, 14),
    owner_userid: col_int(stmt, 15),
    owner_name: col_str(stmt, 16),
    urgent_deadline: col_str(stmt, 17),
    hearing_date: col_str(stmt, 18),
    retention_until: col_str(stmt, 19),
    fee_reference: col_str(stmt, 20),
    closing_summary: col_str(stmt, 21),
    closing_package_json: col_str(stmt, 22),
    external_source_system: col_str(stmt, 23),
    external_source_id: col_str(stmt, 24),
    external_source_version: col_str(stmt, 25),
    created_by: col_int(stmt, 26),
    created_at: col_str(stmt, 27),
    updated_at: col_str(stmt, 28),
    version: col_int(stmt, 29),
  }
}

///|
const CASE_SELECT_COLS : String = "id, case_no, external_docket_no, title, summary, case_type, jurisdiction, forum, dispute_amount_cents, currency, stage, status, priority, privilege_level, strategy_notes, owner_userid, owner_name, urgent_deadline, hearing_date, retention_until, fee_reference, closing_summary, closing_package_json, external_source_system, external_source_id, external_source_version, created_by, created_at, updated_at, version"

///|
pub fn Store::get_case(self : Store, id : String) -> CaseRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{CASE_SELECT_COLS} FROM cases WHERE id = ? OR case_no = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, id)
  let mut res : CaseRecord? = None
  if (stmt.step() catch { _ => false }) {
    res = Some(read_case_row(stmt))
  }
  finish_stmt(stmt)
  res
}

///|
pub fn Store::get_case_member(
  self : Store,
  case_id : String,
  userid : Int32,
) -> CaseMemberRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, userid, user_name, role, can_view_privileged, can_export, can_share, is_active, revoked_at, assigned_by, created_at FROM case_members WHERE case_id = ? AND userid = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, case_id)
  bind_int(stmt, 2, userid)
  let mut out : CaseMemberRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      case_id: col_str(stmt, 1),
      userid: col_int(stmt, 2),
      user_name: col_str(stmt, 3),
      role: col_str(stmt, 4),
      can_view_privileged: col_bool(stmt, 5),
      can_export: col_bool(stmt, 6),
      can_share: col_bool(stmt, 7),
      is_active: col_bool(stmt, 8),
      revoked_at: col_str(stmt, 9),
      assigned_by: col_int(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::can_user_access_case(
  self : Store,
  user : AuthUser,
  c : CaseRecord,
) -> (Bool, Bool) {
  // Returns (can_read, can_view_privileged)
  if user.is_admin || user.is_legal_head {
    return (true, true)
  }
  if user.is_compliance {
    return (true, c.status != "conflict_hold")
  }
  if user.is_auditor {
    return (true, false)
  }
  if c.owner_userid == user.userid || c.created_by == user.userid {
    return (true, c.status != "conflict_hold")
  }
  match self.get_case_member(c.id, user.userid) {
    Some(m) if m.is_active =>
      (true, m.can_view_privileged && c.status != "conflict_hold")
    _ => (false, false)
  }
}

///|
/// List cases with authorization scope + structured filters (NO host global `search:` protocol).
pub fn Store::list_cases(
  self : Store,
  user : AuthUser,
  case_no~ : String = "",
  jurisdiction~ : String = "",
  stage~ : String = "",
  status~ : String = "",
  owner_id~ : Int32 = 0,
  date_from~ : String = "",
  date_to~ : String = "",
  page~ : Int32 = 1,
  page_size~ : Int32 = 50,
) -> (Array[CaseRecord], Int32) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{CASE_SELECT_COLS} FROM cases ORDER BY CASE status WHEN 'conflict_hold' THEN 0 WHEN 'active' THEN 1 WHEN 'opened' THEN 2 WHEN 'pending_close' THEN 3 WHEN 'intake' THEN 4 WHEN 'stayed' THEN 5 WHEN 'reopened' THEN 6 ELSE 7 END, updated_at DESC",
  )
  let all : Array[CaseRecord] = []
  try {
    while stmt.step() {
      all.push(read_case_row(stmt))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List cases failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)

  let cn_q = case_no.trim().to_owned().to_lower()
  let jur_q = jurisdiction.trim().to_owned()
  let stg_q = stage.trim().to_owned()
  let sts_q = status.trim().to_owned()
  let df = date_from.trim().to_owned()
  let dt = date_to.trim().to_owned()

  let filtered : Array[CaseRecord] = []
  for c in all {
    let (can_read, _) = self.can_user_access_case(user, c)
    if !can_read {
      continue
    }
    if cn_q != "" {
      let matches_cn = c.case_no.to_lower().contains(cn_q) ||
        c.external_docket_no.to_lower().contains(cn_q)
      if !matches_cn {
        continue
      }
    }
    if jur_q != "" && jur_q != "all" && c.jurisdiction != jur_q {
      continue
    }
    if stg_q != "" && stg_q != "all" && c.stage != stg_q {
      continue
    }
    if sts_q != "" && sts_q != "all" && c.status != sts_q {
      continue
    }
    if owner_id > 0 && c.owner_userid != owner_id {
      continue
    }
    if df != "" {
      let cmp_date = if c.hearing_date != "" {
        c.hearing_date
      } else {
        c.created_at[:10].to_owned()
      }
      if cmp_date < df {
        continue
      }
    }
    if dt != "" {
      let cmp_date = if c.hearing_date != "" {
        c.hearing_date
      } else {
        c.created_at[:10].to_owned()
      }
      if cmp_date > dt {
        continue
      }
    }
    filtered.push(c)
  }

  let total = filtered.length()
  let safe_page = if page < 1 { 1 } else { page }
  let safe_size = if page_size < 1 {
    20
  } else if page_size > 200 {
    200
  } else {
    page_size
  }
  let start = (safe_page - 1) * safe_size
  let out : Array[CaseRecord] = []
  for i = start; i < total && i < start + safe_size; i = i + 1 {
    out.push(filtered[i])
  }
  (out, total)
}

///|
pub fn Store::list_parties(
  self : Store,
  case_id : String,
) -> Array[PartyRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, role, name, entity_type, identifier, contact_info, is_adverse, notes, created_at FROM parties WHERE case_id = ? ORDER BY is_adverse ASC, created_at ASC",
  )
  bind_str(stmt, 1, case_id)
  let out : Array[PartyRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        role: col_str(stmt, 2),
        name: col_str(stmt, 3),
        entity_type: col_str(stmt, 4),
        identifier: col_str(stmt, 5),
        contact_info: col_str(stmt, 6),
        is_adverse: col_bool(stmt, 7),
        notes: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List parties failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_conflict_checks(
  self : Store,
  case_id : String,
) -> Array[ConflictCheckRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, status, matched_case_id, matched_case_no, matched_party_name, match_reason, risk_level, checked_by, checked_by_name, reviewer_userid, reviewer_name, resolution_notes, resolved_at, created_at FROM conflict_checks WHERE case_id = ? ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, case_id)
  let out : Array[ConflictCheckRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        status: col_str(stmt, 2),
        matched_case_id: col_str(stmt, 3),
        matched_case_no: col_str(stmt, 4),
        matched_party_name: col_str(stmt, 5),
        match_reason: col_str(stmt, 6),
        risk_level: col_str(stmt, 7),
        checked_by: col_int(stmt, 8),
        checked_by_name: col_str(stmt, 9),
        reviewer_userid: col_int(stmt, 10),
        reviewer_name: col_str(stmt, 11),
        resolution_notes: col_str(stmt, 12),
        resolved_at: col_str(stmt, 13),
        created_at: col_str(stmt, 14),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List conflict checks failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_case_members(
  self : Store,
  case_id : String,
) -> Array[CaseMemberRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, userid, user_name, role, can_view_privileged, can_export, can_share, is_active, revoked_at, assigned_by, created_at FROM case_members WHERE case_id = ? ORDER BY is_active DESC, created_at ASC",
  )
  bind_str(stmt, 1, case_id)
  let out : Array[CaseMemberRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        userid: col_int(stmt, 2),
        user_name: col_str(stmt, 3),
        role: col_str(stmt, 4),
        can_view_privileged: col_bool(stmt, 5),
        can_export: col_bool(stmt, 6),
        can_share: col_bool(stmt, 7),
        is_active: col_bool(stmt, 8),
        revoked_at: col_str(stmt, 9),
        assigned_by: col_int(stmt, 10),
        created_at: col_str(stmt, 11),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List case members failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_case_deadlines(
  self : Store,
  case_id~ : String = "",
  status_filter~ : String = "",
) -> Array[DeadlineRecord] raise @plugin_kit.ApiFail {
  let base_sql = "SELECT d.id, d.case_id, c.case_no, c.title, d.deadline_key, d.title, d.category, d.calendar_code, d.base_date, d.statutory_days, d.due_date, d.grace_days, d.effective_due_date, d.status, d.pause_reason, d.paused_at, d.version_no, d.previous_due_date, d.change_reason, d.reminder_sent_count, d.escalated_at, d.acknowledged_by, d.acknowledged_at, d.assigned_userid, d.assigned_name, d.created_by, d.created_at, d.updated_at, d.version FROM deadlines d JOIN cases c ON c.id = d.case_id"
  let stmt = if case_id != "" && status_filter != "" && status_filter != "all" {
    let s = prepare_stmt(
      self.conn,
      "\{base_sql} WHERE d.case_id = ? AND d.status = ? ORDER BY d.effective_due_date ASC",
    )
    bind_str(s, 1, case_id)
    bind_str(s, 2, status_filter)
    s
  } else if case_id != "" {
    let s = prepare_stmt(
      self.conn,
      "\{base_sql} WHERE d.case_id = ? ORDER BY d.effective_due_date ASC",
    )
    bind_str(s, 1, case_id)
    s
  } else if status_filter != "" && status_filter != "all" {
    let s = prepare_stmt(
      self.conn,
      "\{base_sql} WHERE d.status = ? ORDER BY d.effective_due_date ASC",
    )
    bind_str(s, 1, status_filter)
    s
  } else {
    prepare_stmt(
      self.conn,
      "\{base_sql} ORDER BY CASE d.status WHEN 'escalated' THEN 0 WHEN 'overdue' THEN 1 WHEN 'pending' THEN 2 WHEN 'paused' THEN 3 ELSE 4 END, d.effective_due_date ASC",
    )
  }
  let out : Array[DeadlineRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        case_no: col_str(stmt, 2),
        case_title: col_str(stmt, 3),
        deadline_key: col_str(stmt, 4),
        title: col_str(stmt, 5),
        category: col_str(stmt, 6),
        calendar_code: col_str(stmt, 7),
        base_date: col_str(stmt, 8),
        statutory_days: col_int(stmt, 9),
        due_date: col_str(stmt, 10),
        grace_days: col_int(stmt, 11),
        effective_due_date: col_str(stmt, 12),
        status: col_str(stmt, 13),
        pause_reason: col_str(stmt, 14),
        paused_at: col_str(stmt, 15),
        version_no: col_int(stmt, 16),
        previous_due_date: col_str(stmt, 17),
        change_reason: col_str(stmt, 18),
        reminder_sent_count: col_int(stmt, 19),
        escalated_at: col_str(stmt, 20),
        acknowledged_by: col_int(stmt, 21),
        acknowledged_at: col_str(stmt, 22),
        assigned_userid: col_int(stmt, 23),
        assigned_name: col_str(stmt, 24),
        created_by: col_int(stmt, 25),
        created_at: col_str(stmt, 26),
        updated_at: col_str(stmt, 27),
        version: col_int(stmt, 28),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List deadlines failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_evidence(
  self : Store,
  case_id : String,
) -> Array[EvidenceRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, evidence_no, title, category, source, collected_at, custodian, preservation_status, sha256_hash, duplicate_of_id, duplicate_of_no, privilege_level, file_key, file_name, file_size, file_mime, notes, created_by, created_by_name, created_at FROM evidence_items WHERE case_id = ? ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, case_id)
  let out : Array[EvidenceRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        evidence_no: col_str(stmt, 2),
        title: col_str(stmt, 3),
        category: col_str(stmt, 4),
        source: col_str(stmt, 5),
        collected_at: col_str(stmt, 6),
        custodian: col_str(stmt, 7),
        preservation_status: col_str(stmt, 8),
        sha256_hash: col_str(stmt, 9),
        duplicate_of_id: col_str(stmt, 10),
        duplicate_of_no: col_str(stmt, 11),
        privilege_level: col_str(stmt, 12),
        file_key: col_str(stmt, 13),
        file_name: col_str(stmt, 14),
        file_size: col_i64(stmt, 15),
        file_mime: col_str(stmt, 16),
        notes: col_str(stmt, 17),
        created_by: col_int(stmt, 18),
        created_by_name: col_str(stmt, 19),
        created_at: col_str(stmt, 20),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List evidence failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_document_revisions(
  self : Store,
  document_id : String,
) -> Array[DocumentRevisionRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, document_id, case_id, revision_no, change_summary, content_text, file_key, file_name, file_size, file_mime, sha256_hash, status, is_correction_of_rev, privilege_level, reviewer_userid, reviewer_name, review_comment, reviewed_at, issued_at, created_by, created_by_name, created_at FROM document_revisions WHERE document_id = ? ORDER BY revision_no DESC",
  )
  bind_str(stmt, 1, document_id)
  let out : Array[DocumentRevisionRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        document_id: col_str(stmt, 1),
        case_id: col_str(stmt, 2),
        revision_no: col_int(stmt, 3),
        change_summary: col_str(stmt, 4),
        content_text: col_str(stmt, 5),
        file_key: col_str(stmt, 6),
        file_name: col_str(stmt, 7),
        file_size: col_i64(stmt, 8),
        file_mime: col_str(stmt, 9),
        sha256_hash: col_str(stmt, 10),
        status: col_str(stmt, 11),
        is_correction_of_rev: col_int(stmt, 12),
        privilege_level: col_str(stmt, 13),
        reviewer_userid: col_int(stmt, 14),
        reviewer_name: col_str(stmt, 15),
        review_comment: col_str(stmt, 16),
        reviewed_at: col_str(stmt, 17),
        issued_at: col_str(stmt, 18),
        created_by: col_int(stmt, 19),
        created_by_name: col_str(stmt, 20),
        created_at: col_str(stmt, 21),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List doc revisions failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_documents(
  self : Store,
  case_id : String,
) -> Array[DocumentRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, doc_no, title, doc_type, status, privilege_level, current_revision_no, is_external_visible, created_by, created_by_name, created_at, updated_at, version FROM documents WHERE case_id = ? ORDER BY updated_at DESC",
  )
  bind_str(stmt, 1, case_id)
  let out : Array[DocumentRecord] = []
  try {
    while stmt.step() {
      let doc_id = col_str(stmt, 0)
      out.push({
        id: doc_id,
        case_id: col_str(stmt, 1),
        doc_no: col_str(stmt, 2),
        title: col_str(stmt, 3),
        doc_type: col_str(stmt, 4),
        status: col_str(stmt, 5),
        privilege_level: col_str(stmt, 6),
        current_revision_no: col_int(stmt, 7),
        is_external_visible: col_bool(stmt, 8),
        created_by: col_int(stmt, 9),
        created_by_name: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
        updated_at: col_str(stmt, 12),
        version: col_int(stmt, 13),
        revisions: [],
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List documents failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  let full : Array[DocumentRecord] = []
  for d in out {
    let revs = self.list_document_revisions(d.id)
    full.push({ ..d, revisions: revs })
  }
  full
}

///|
pub fn Store::get_document(
  self : Store,
  doc_id : String,
) -> DocumentRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, doc_no, title, doc_type, status, privilege_level, current_revision_no, is_external_visible, created_by, created_by_name, created_at, updated_at, version FROM documents WHERE id = ?",
  )
  bind_str(stmt, 1, doc_id)
  let mut doc : DocumentRecord? = None
  try {
    if stmt.step() {
      doc = Some({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        doc_no: col_str(stmt, 2),
        title: col_str(stmt, 3),
        doc_type: col_str(stmt, 4),
        status: col_str(stmt, 5),
        privilege_level: col_str(stmt, 6),
        current_revision_no: col_int(stmt, 7),
        is_external_visible: col_bool(stmt, 8),
        created_by: col_int(stmt, 9),
        created_by_name: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
        updated_at: col_str(stmt, 12),
        version: col_int(stmt, 13),
        revisions: [],
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("Get document failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  match doc {
    None => None
    Some(d) => Some({ ..d, revisions: self.list_document_revisions(d.id) })
  }
}

///|
pub fn Store::list_external_grants(
  self : Store,
  case_id : String,
) -> Array[ExternalGrantRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, token, counsel_name, firm_name, counsel_email, scope, allowed_doc_ids, status, expires_at, revoked_at, revoked_by, access_count, last_accessed_at, created_by, created_at FROM external_grants WHERE case_id = ? ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, case_id)
  let out : Array[ExternalGrantRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        token: col_str(stmt, 2),
        counsel_name: col_str(stmt, 3),
        firm_name: col_str(stmt, 4),
        counsel_email: col_str(stmt, 5),
        scope: col_str(stmt, 6),
        allowed_doc_ids: parse_str_array_json(col_str(stmt, 7)),
        status: col_str(stmt, 8),
        expires_at: col_str(stmt, 9),
        revoked_at: col_str(stmt, 10),
        revoked_by: col_int(stmt, 11),
        access_count: col_int(stmt, 12),
        last_accessed_at: col_str(stmt, 13),
        created_by: col_int(stmt, 14),
        created_at: col_str(stmt, 15),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List external grants failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_external_submissions(
  self : Store,
  case_id : String,
) -> Array[ExternalSubmissionRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, grant_id, case_id, submitter_name, submission_type, title, content, file_key, file_name, file_size, sha256_hash, created_at FROM external_submissions WHERE case_id = ? ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, case_id)
  let out : Array[ExternalSubmissionRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        grant_id: col_str(stmt, 1),
        case_id: col_str(stmt, 2),
        submitter_name: col_str(stmt, 3),
        submission_type: col_str(stmt, 4),
        title: col_str(stmt, 5),
        content: col_str(stmt, 6),
        file_key: col_str(stmt, 7),
        file_name: col_str(stmt, 8),
        file_size: col_i64(stmt, 9),
        sha256_hash: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List external submissions failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_case_events(
  self : Store,
  case_id : String,
  limit~ : Int32 = 100,
) -> Array[CaseEventRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, event_type, actor_userid, actor_name, actor_role, summary, payload_json, is_preservation_event, created_at FROM case_events WHERE case_id = ? ORDER BY created_at DESC LIMIT ?",
  )
  bind_str(stmt, 1, case_id)
  bind_int(stmt, 2, limit)
  let out : Array[CaseEventRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        event_type: col_str(stmt, 2),
        actor_userid: col_int(stmt, 3),
        actor_name: col_str(stmt, 4),
        actor_role: col_str(stmt, 5),
        summary: col_str(stmt, 6),
        payload_json: col_str(stmt, 7),
        is_preservation_event: col_bool(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List case events failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_recent_events(
  self : Store,
  limit~ : Int32 = 50,
) -> Array[CaseEventRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, event_type, actor_userid, actor_name, actor_role, summary, payload_json, is_preservation_event, created_at FROM case_events ORDER BY created_at DESC LIMIT ?",
  )
  bind_int(stmt, 1, limit)
  let out : Array[CaseEventRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        event_type: col_str(stmt, 2),
        actor_userid: col_int(stmt, 3),
        actor_name: col_str(stmt, 4),
        actor_role: col_str(stmt, 5),
        summary: col_str(stmt, 6),
        payload_json: col_str(stmt, 7),
        is_preservation_event: col_bool(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List recent events failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
/// Automatic conflict-of-interest screening against all existing parties in other cases.
/// Matches adverse party name or identifier against any non-adverse client/applicant party in other cases,
/// OR matches a new client against an existing adverse party in an active case.
pub fn Store::run_conflict_check(
  self : Store,
  case_id : String,
  actor : AuthUser,
) -> (ConflictCheckRecord, Bool) raise @plugin_kit.ApiFail {
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  let parties = self.list_parties(c.id)
  let now = @plugin_kit.now_iso()

  let mut hit_case_id = ""
  let mut hit_case_no = ""
  let mut hit_party_name = ""
  let mut hit_reason = ""
  let mut risk_level = "low"

  for p in parties {
    let pname = p.name.trim().to_owned()
    let pid = p.identifier.trim().to_owned()
    if pname == "" {
      continue
    }
    let stmt = prepare_stmt(
      self.conn,
      "SELECT p.case_id, c.case_no, p.name, p.role, p.is_adverse, c.status FROM parties p JOIN cases c ON c.id = p.case_id WHERE p.case_id != ? AND (LOWER(p.name) = LOWER(?) OR (? != '' AND p.identifier = ?))",
    )
    bind_str(stmt, 1, c.id)
    bind_str(stmt, 2, pname)
    bind_str(stmt, 3, pid)
    bind_str(stmt, 4, pid)
    try {
      while stmt.step() {
        let other_case_id = col_str(stmt, 0)
        let other_case_no = col_str(stmt, 1)
        let other_name = col_str(stmt, 2)
        let other_is_adverse = col_bool(stmt, 4)
        // Direct conflict: adverse party here was our client/non-adverse party in another case,
        // OR our new non-adverse party is an adverse party in another case!
        if p.is_adverse != other_is_adverse {
          hit_case_id = other_case_id
          hit_case_no = other_case_no
          hit_party_name = other_name
          hit_reason = if p.is_adverse {
            "对方当事人“\{other_name}”在案件 \{other_case_no} 中曾为我方/关联主体，存在直接利益冲突。"
          } else {
            "申请人/我方主体“\{other_name}”在案件 \{other_case_no} 中为对立当事人，存在利益冲突。"
          }
          risk_level = "high"
          break
        }
      }
    } catch {
      e => {
        finish_stmt(stmt)
        raise @plugin_kit.Internal("Conflict scan failed: \{@debug.to_string(e)}")
      }
    }
    finish_stmt(stmt)
    if hit_case_id != "" {
      break
    }
  }

  let check_id = next_id("chk")
  let is_hit = hit_case_id != ""
  let status = if is_hit { "hit" } else { "cleared" }
  let reason = if is_hit {
    hit_reason
  } else {
    "自动检索全库当事人与统一信用代码，未检出利益冲突。"
  }

  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO conflict_checks (id, case_id, status, matched_case_id, matched_case_no, matched_party_name, match_reason, risk_level, checked_by, checked_by_name, reviewer_userid, reviewer_name, resolution_notes, resolved_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(ins, 1, check_id)
  bind_str(ins, 2, c.id)
  bind_str(ins, 3, status)
  bind_str(ins, 4, hit_case_id)
  bind_str(ins, 5, hit_case_no)
  bind_str(ins, 6, hit_party_name)
  bind_str(ins, 7, reason)
  bind_str(ins, 8, risk_level)
  bind_int(ins, 9, actor.userid)
  bind_str(ins, 10, actor.nickname)
  bind_int(ins, 11, if is_hit { 0 } else { actor.userid })
  bind_str(ins, 12, if is_hit { "" } else { "自动筛查通过" })
  bind_str(ins, 13, if is_hit { "" } else { "未检出利益冲突命中" })
  bind_str(ins, 14, if is_hit { "" } else { now })
  bind_str(ins, 15, now)
  step_and_finalize(ins)

  if is_hit {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE cases SET status = 'conflict_hold', stage = 'conflict_review', updated_at = ?, version = version + 1 WHERE id = ?",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, c.id)
    step_and_finalize(upd)
    let _ = self.append_case_event(
      c.id,
      "conflict_hit",
      actor.userid,
      actor.nickname,
      "counsel",
      "利益冲突命中 \{hit_case_no}（\{hit_party_name}），案件自动冻结为 conflict_hold",
      payload_json="{\"checkId\":\"\{check_id}\",\"matchedCaseNo\":\"\{hit_case_no}\"}",
    )
    self.enqueue_outbox(
      "conflict_hold:\{c.id}:\{check_id}",
      c.id,
      c.owner_userid,
      "【利益冲突冻结】\{c.case_no}",
      reason,
    )
  } else {
    let _ = self.append_case_event(
      c.id,
      "conflict_cleared",
      actor.userid,
      actor.nickname,
      "counsel",
      "利益冲突自动筛查通过（无命中）",
      payload_json="{\"checkId\":\"\{check_id}\"}",
    )
  }

  let rec : ConflictCheckRecord = {
    id: check_id,
    case_id: c.id,
    status,
    matched_case_id: hit_case_id,
    matched_case_no: hit_case_no,
    matched_party_name: hit_party_name,
    match_reason: reason,
    risk_level,
    checked_by: actor.userid,
    checked_by_name: actor.nickname,
    reviewer_userid: if is_hit { 0 } else { actor.userid },
    reviewer_name: if is_hit { "" } else { "自动筛查通过" },
    resolution_notes: if is_hit { "" } else { "未检出利益冲突命中" },
    resolved_at: if is_hit { "" } else { now },
    created_at: now,
  }
  (rec, is_hit)
}

///|
pub fn Store::resolve_conflict_check(
  self : Store,
  case_id : String,
  decision : String,
  notes : String,
  actor : AuthUser,
) -> (CaseRecord, ConflictCheckRecord) raise @plugin_kit.ApiFail {
  if !actor.can_resolve_conflict() {
    raise @plugin_kit.Forbidden("仅合规审查官或管理员可处理利益冲突冻结")
  }
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  let checks = self.list_conflict_checks(c.id)
  if checks.length() == 0 {
    raise @plugin_kit.BadRequest("NO_CONFLICT_CHECK", "该案件尚无利益冲突检查记录")
  }
  let latest = checks[0]
  let dec = decision.trim().to_owned().to_lower()
  match dec {
    "cleared" | "waived" | "blocked" => ()
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_DECISION",
        "裁定结果仅支持 cleared / waived / blocked",
      )
  }
  let now = @plugin_kit.now_iso()
  let upd_chk = prepare_stmt(
    self.conn,
    "UPDATE conflict_checks SET status = ?, reviewer_userid = ?, reviewer_name = ?, resolution_notes = ?, resolved_at = ? WHERE id = ?",
  )
  bind_str(upd_chk, 1, dec)
  bind_int(upd_chk, 2, actor.userid)
  bind_str(upd_chk, 3, actor.nickname)
  bind_str(upd_chk, 4, notes)
  bind_str(upd_chk, 5, now)
  bind_str(upd_chk, 6, latest.id)
  step_and_finalize(upd_chk)

  let next_status = if dec == "blocked" { "conflict_hold" } else { "intake" }
  let upd_case = prepare_stmt(
    self.conn,
    "UPDATE cases SET status = ?, updated_at = ?, version = version + 1 WHERE id = ?",
  )
  bind_str(upd_case, 1, next_status)
  bind_str(upd_case, 2, now)
  bind_str(upd_case, 3, c.id)
  step_and_finalize(upd_case)

  let _ = self.append_case_event(
    c.id,
    "conflict_resolved",
    actor.userid,
    actor.nickname,
    "compliance",
    "合规审查裁定利益冲突：\{dec}（\{notes}）",
    payload_json="{\"checkId\":\"\{latest.id}\",\"decision\":\"\{dec}\"}",
  )

  let updated_case = self.get_case(c.id).unwrap()
  let updated_chk : ConflictCheckRecord = {
    ..latest,
    status: dec,
    reviewer_userid: actor.userid,
    reviewer_name: actor.nickname,
    resolution_notes: notes,
    resolved_at: now,
  }
  (updated_case, updated_chk)
}

///|
pub fn Store::has_unresolved_conflict(self : Store, case_id : String) -> Bool {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM conflict_checks WHERE case_id = ? AND status IN ('hit', 'blocked', 'pending')",
  ) catch {
    _ => return false
  }
  bind_str(stmt, 1, case_id)
  let mut cnt = 0L
  if (stmt.step() catch { _ => false }) {
    cnt = col_i64(stmt, 0)
  }
  finish_stmt(stmt)
  cnt > 0L
}

///|
pub(all) struct PartyInput {
  role : String
  name : String
  entity_type : String
  identifier : String
  contact_info : String
  is_adverse : Bool
  notes : String
}

///|
pub(all) struct CreateCaseInput {
  case_no : String
  external_docket_no : String
  title : String
  summary : String
  case_type : String
  jurisdiction : String
  forum : String
  dispute_amount_cents : Int64
  currency : String
  priority : String
  privilege_level : String
  strategy_notes : String
  owner_userid : Int32
  owner_name : String
  urgent_deadline : String
  hearing_date : String
  external_source_system : String
  external_source_id : String
  external_source_version : String
  parties : Array[PartyInput]
}

///|
pub fn Store::create_case(
  self : Store,
  inp : CreateCaseInput,
  actor : AuthUser,
) -> (CaseRecord, ConflictCheckRecord) raise @plugin_kit.ApiFail {
  let title = inp.title.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "案件标题不能为空")
  }
  let id = next_id("case")
  let now = @plugin_kit.now_iso()
  let count_val = scalar_i64(self.conn, "SELECT COUNT(*) FROM cases") + 101L
  let case_no = if inp.case_no.trim().to_owned() != "" {
    inp.case_no.trim().to_owned()
  } else {
    "LC-2026-0\{count_val}"
  }
  let owner_uid = if inp.owner_userid > 0 {
    inp.owner_userid
  } else {
    actor.userid
  }
  let owner_nm = if inp.owner_name.trim().to_owned() != "" {
    inp.owner_name.trim().to_owned()
  } else {
    actor.nickname
  }
  let priv_level = normalize_privilege(inp.privilege_level)
  let jur = if inp.jurisdiction.trim().to_owned() != "" {
    inp.jurisdiction.trim().to_owned()
  } else {
    "中国大陆"
  }
  let cur = if inp.currency.trim().to_owned() != "" {
    inp.currency.trim().to_owned().to_upper()
  } else {
    "CNY"
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO cases (id, case_no, external_docket_no, title, summary, case_type, jurisdiction, forum, dispute_amount_cents, currency, stage, status, priority, privilege_level, strategy_notes, owner_userid, owner_name, urgent_deadline, hearing_date, retention_until, fee_reference, closing_summary, closing_package_json, external_source_system, external_source_id, external_source_version, created_by, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'intake', 'intake', ?, ?, ?, ?, ?, ?, ?, '', '', '', '', ?, ?, ?, ?, ?, ?, 1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, case_no)
  bind_str(stmt, 3, inp.external_docket_no.trim().to_owned())
  bind_str(stmt, 4, title)
  bind_str(stmt, 5, inp.summary.trim().to_owned())
  bind_str(
    stmt,
    6,
    if inp.case_type == "" { "dispute" } else { inp.case_type },
  )
  bind_str(stmt, 7, jur)
  bind_str(stmt, 8, inp.forum.trim().to_owned())
  bind_i64(stmt, 9, inp.dispute_amount_cents)
  bind_str(stmt, 10, cur)
  bind_str(stmt, 11, if inp.priority == "" { "normal" } else { inp.priority })
  bind_str(stmt, 12, priv_level)
  bind_str(stmt, 13, inp.strategy_notes)
  bind_int(stmt, 14, owner_uid)
  bind_str(stmt, 15, owner_nm)
  bind_str(stmt, 16, inp.urgent_deadline.trim().to_owned())
  bind_str(stmt, 17, inp.hearing_date.trim().to_owned())
  bind_str(stmt, 18, inp.external_source_system.trim().to_owned())
  bind_str(stmt, 19, inp.external_source_id.trim().to_owned())
  bind_str(stmt, 20, inp.external_source_version.trim().to_owned())
  bind_int(stmt, 21, actor.userid)
  bind_str(stmt, 22, now)
  bind_str(stmt, 23, now)
  try {
    while stmt.step() {
      ()
    }
  } catch {
    e => {
      finish_stmt(stmt)
      let msg = @debug.to_string(e)
      if msg.contains("UNIQUE") {
        raise @plugin_kit.Conflict("DUPLICATE_CASE_NO", "案件编号 \{case_no} 已存在")
      }
      raise @plugin_kit.Internal("Insert case failed: \{msg}")
    }
  }
  finish_stmt(stmt)

  // Insert parties
  for p in inp.parties {
    if p.name.trim().to_owned() == "" {
      continue
    }
    let ps = prepare_stmt(
      self.conn,
      "INSERT INTO parties (id, case_id, role, name, entity_type, identifier, contact_info, is_adverse, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(ps, 1, next_id("pty"))
    bind_str(ps, 2, id)
    bind_str(ps, 3, if p.role == "" { "applicant" } else { p.role })
    bind_str(ps, 4, p.name.trim().to_owned())
    bind_str(
      ps,
      5,
      if p.entity_type == "" { "company" } else { p.entity_type },
    )
    bind_str(ps, 6, p.identifier.trim().to_owned())
    bind_str(ps, 7, p.contact_info.trim().to_owned())
    bind_bool(ps, 8, p.is_adverse)
    bind_str(ps, 9, p.notes.trim().to_owned())
    bind_str(ps, 10, now)
    step_and_finalize(ps)
  }

  // Register creator/owner as active case member
  let ms = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO case_members (id, case_id, userid, user_name, role, can_view_privileged, can_export, can_share, is_active, revoked_at, assigned_by, created_at) VALUES (?, ?, ?, ?, 'owner', 1, 1, 1, 1, '', ?, ?)",
  )
  bind_str(ms, 1, next_id("mem"))
  bind_str(ms, 2, id)
  bind_int(ms, 3, owner_uid)
  bind_str(ms, 4, owner_nm)
  bind_int(ms, 5, actor.userid)
  bind_str(ms, 6, now)
  step_and_finalize(ms)

  let _ = self.append_case_event(
    id,
    "case_created",
    actor.userid,
    actor.nickname,
    "counsel",
    "提交案件立项申请：\{case_no} \{title}",
    payload_json="{\"caseNo\":\"\{case_no}\"}",
  )

  // Immediately run automatic conflict-of-interest screening!
  let (chk, _) = self.run_conflict_check(id, actor)
  let created_case = self.get_case(id).unwrap()
  (created_case, chk)
}

///|
/// Open a matter: strictly blocked while in `conflict_hold` or if unresolved conflict exists!
pub fn Store::open_case(
  self : Store,
  case_id : String,
  external_docket_no : String,
  forum : String,
  stage : String,
  owner_userid : Int32,
  owner_name : String,
  hearing_date : String,
  activate_now : Bool,
  actor : AuthUser,
) -> CaseRecord raise @plugin_kit.ApiFail {
  if !actor.can_open_or_close() {
    raise @plugin_kit.Forbidden("仅法务负责人或管理员可执行立项操作")
  }
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  if c.status == "conflict_hold" || self.has_unresolved_conflict(c.id) {
    raise @plugin_kit.Conflict(
      "CONFLICT_HOLD_ACTIVE",
      "利益冲突审查尚未解除，禁止立项或开放敏感案件内容",
    )
  }
  if c.status == "closed" {
    raise @plugin_kit.Conflict("CASE_ALREADY_CLOSED", "已结案案件请先走重开流程")
  }
  let next_status = if activate_now { "active" } else { "opened" }
  let next_stage = if is_valid_stage(stage) && stage != "intake" &&
    stage != "conflict_review" {
    stage
  } else if c.stage == "intake" || c.stage == "conflict_review" {
    "pleading"
  } else {
    c.stage
  }
  let docket = if external_docket_no.trim().to_owned() != "" {
    external_docket_no.trim().to_owned()
  } else {
    c.external_docket_no
  }
  let next_forum = if forum.trim().to_owned() != "" {
    forum.trim().to_owned()
  } else {
    c.forum
  }
  let next_owner_uid = if owner_userid > 0 { owner_userid } else { c.owner_userid }
  let next_owner_nm = if owner_name.trim().to_owned() != "" {
    owner_name.trim().to_owned()
  } else {
    c.owner_name
  }
  let next_hearing = if hearing_date.trim().to_owned() != "" {
    hearing_date.trim().to_owned()
  } else {
    c.hearing_date
  }
  let now = @plugin_kit.now_iso()

  let upd = prepare_stmt(
    self.conn,
    "UPDATE cases SET status = ?, stage = ?, external_docket_no = ?, forum = ?, owner_userid = ?, owner_name = ?, hearing_date = ?, updated_at = ?, version = version + 1 WHERE id = ?",
  )
  bind_str(upd, 1, next_status)
  bind_str(upd, 2, next_stage)
  bind_str(upd, 3, docket)
  bind_str(upd, 4, next_forum)
  bind_int(upd, 5, next_owner_uid)
  bind_str(upd, 6, next_owner_nm)
  bind_str(upd, 7, next_hearing)
  bind_str(upd, 8, now)
  bind_str(upd, 9, c.id)
  step_and_finalize(upd)

  // Ensure owner is active member
  if next_owner_uid > 0 {
    let ms = prepare_stmt(
      self.conn,
      "INSERT INTO case_members (id, case_id, userid, user_name, role, can_view_privileged, can_export, can_share, is_active, revoked_at, assigned_by, created_at) VALUES (?, ?, ?, ?, 'owner', 1, 1, 1, 1, '', ?, ?) ON CONFLICT(case_id, userid) DO UPDATE SET role = 'owner', user_name = excluded.user_name, is_active = 1, revoked_at = ''",
    )
    bind_str(ms, 1, next_id("mem"))
    bind_str(ms, 2, c.id)
    bind_int(ms, 3, next_owner_uid)
    bind_str(ms, 4, next_owner_nm)
    bind_int(ms, 5, actor.userid)
    bind_str(ms, 6, now)
    step_and_finalize(ms)
  }

  let _ = self.append_case_event(
    c.id,
    "case_opened",
    actor.userid,
    actor.nickname,
    "legal_head",
    "案件正式立项（状态：\{next_status}，外部案号：\{docket}，负责人：\{next_owner_nm}）",
    payload_json="{\"status\":\"\{next_status}\",\"externalDocketNo\":\"\{docket}\"}",
  )
  self.get_case(c.id).unwrap()
}

///|
/// Stay or resume a case, or transition to pending_close.
pub fn Store::transition_case_status(
  self : Store,
  case_id : String,
  target_status : String,
  reason : String,
  stage : String,
  actor : AuthUser,
) -> CaseRecord raise @plugin_kit.ApiFail {
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  if c.status == "conflict_hold" {
    raise @plugin_kit.Conflict("CONFLICT_HOLD_ACTIVE", "案件处于利益冲突冻结中，请先完成合规审查")
  }
  if c.status == "closed" && target_status != "reopened" {
    raise @plugin_kit.Conflict(
      "CASE_CLOSED_READONLY",
      "已结案案件仅支持追加保全事件或正式重开",
    )
  }
  let next_stage = if is_valid_stage(stage) { stage } else { c.stage }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE cases SET status = ?, stage = ?, updated_at = ?, version = version + 1 WHERE id = ?",
  )
  bind_str(upd, 1, target_status)
  bind_str(upd, 2, next_stage)
  bind_str(upd, 3, now)
  bind_str(upd, 4, c.id)
  step_and_finalize(upd)

  let _ = self.append_case_event(
    c.id,
    "status_changed",
    actor.userid,
    actor.nickname,
    "counsel",
    "案件状态变更：\{c.status} → \{target_status}（\{reason}）",
    payload_json="{\"from\":\"\{c.status}\",\"to\":\"\{target_status}\"}",
  )
  self.get_case(c.id).unwrap()
}

///|
/// Add, update, or revoke (offboard) a case member while preserving historical snapshot.
pub fn Store::upsert_case_member(
  self : Store,
  case_id : String,
  userid : Int32,
  user_name : String,
  role : String,
  can_view_privileged : Bool,
  can_export : Bool,
  can_share : Bool,
  revoke : Bool,
  actor : AuthUser,
) -> CaseMemberRecord raise @plugin_kit.ApiFail {
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  if c.status == "closed" {
    raise @plugin_kit.Conflict("CASE_CLOSED_READONLY", "已结案案件不可修改办案团队")
  }
  if userid <= 0 {
    raise @plugin_kit.BadRequest("INVALID_USERID", "必须指定有效成员 ID")
  }
  let now = @plugin_kit.now_iso()
  let id = next_id("mem")
  let is_active = !revoke
  let revoked_at = if revoke { now } else { "" }
  let safe_role = if role == "" { "co_counsel" } else { role }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO case_members (id, case_id, userid, user_name, role, can_view_privileged, can_export, can_share, is_active, revoked_at, assigned_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(case_id, userid) DO UPDATE SET user_name = excluded.user_name, role = excluded.role, can_view_privileged = excluded.can_view_privileged, can_export = excluded.can_export, can_share = excluded.can_share, is_active = excluded.is_active, revoked_at = excluded.revoked_at",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, c.id)
  bind_int(stmt, 3, userid)
  bind_str(stmt, 4, if user_name == "" { "成员#\{userid}" } else { user_name })
  bind_str(stmt, 5, safe_role)
  bind_bool(stmt, 6, can_view_privileged && !revoke)
  bind_bool(stmt, 7, can_export && !revoke)
  bind_bool(stmt, 8, can_share && !revoke)
  bind_bool(stmt, 9, is_active)
  bind_str(stmt, 10, revoked_at)
  bind_int(stmt, 11, actor.userid)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  let action_desc = if revoke {
    "撤销成员 \{user_name}（#\{userid}）未来访问权限（保留历史快照）"
  } else {
    "分派/更新办案成员 \{user_name}（角色：\{safe_role}）"
  }
  let _ = self.append_case_event(
    c.id,
    if revoke { "member_revoked" } else { "member_assigned" },
    actor.userid,
    actor.nickname,
    "legal_head",
    action_desc,
    payload_json="{\"userid\":\{userid},\"role\":\"\{safe_role}\",\"active\":\{is_active}}",
  )
  self.get_case_member(c.id, userid).unwrap()
}

///|
/// Create a new statutory/case deadline using the configured holiday calendar.
pub fn Store::create_deadline(
  self : Store,
  case_id : String,
  title : String,
  category : String,
  calendar_code : String,
  base_date : String,
  statutory_days : Int32,
  explicit_due_date : String,
  grace_days : Int32,
  assigned_userid : Int32,
  assigned_name : String,
  actor : AuthUser,
) -> DeadlineRecord raise @plugin_kit.ApiFail {
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  if c.status == "closed" {
    raise @plugin_kit.Conflict("CASE_CLOSED_READONLY", "已结案案件禁止新增期限")
  }
  if c.status == "conflict_hold" {
    raise @plugin_kit.Conflict("CONFLICT_HOLD_ACTIVE", "利益冲突冻结期间禁止新增办案期限")
  }
  let clean_title = title.trim().to_owned()
  if clean_title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "期限事项名称不能为空")
  }
  let cal = if calendar_code.trim().to_owned() == "" {
    "CN_STATUTORY"
  } else {
    calendar_code.trim().to_owned().to_upper()
  }
  let holidays = self.load_holidays_map(cal)
  let due_date = if base_date.trim().to_owned() != "" &&
    (statutory_days > 0 || explicit_due_date.trim().to_owned() == "") {
    match compute_statutory_due_date(base_date, statutory_days, cal, holidays) {
      Some(d) => d
      None =>
        raise @plugin_kit.BadRequest(
          "INVALID_DATE",
          "基准日期格式无效，请使用 YYYY-MM-DD",
        )
    }
  } else if parse_ymd(explicit_due_date) is Some(_) {
    explicit_due_date.trim().to_owned()[:10].to_owned()
  } else {
    raise @plugin_kit.BadRequest(
      "INVALID_DATE",
      "请提供有效的基准日期或到期日（YYYY-MM-DD）",
    )
  }

  let safe_grace = if grace_days < 0 { 0 } else { grace_days }
  let effective_due = compute_effective_due_date(due_date, safe_grace, cal, holidays)
  let id = next_id("dl")
  let dl_key = "\{c.id}:\{category}:\{due_date}:v1:\{id}"
  let now = @plugin_kit.now_iso()
  let assignee_uid = if assigned_userid > 0 {
    assigned_userid
  } else {
    c.owner_userid
  }
  let assignee_nm = if assigned_name.trim().to_owned() != "" {
    assigned_name.trim().to_owned()
  } else {
    c.owner_name
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO deadlines (id, case_id, deadline_key, title, category, calendar_code, base_date, statutory_days, due_date, grace_days, effective_due_date, status, pause_reason, paused_at, version_no, previous_due_date, change_reason, reminder_sent_count, escalated_at, acknowledged_by, acknowledged_at, assigned_userid, assigned_name, created_by, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', 1, '', '', 0, '', 0, '', ?, ?, ?, ?, ?, 1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, c.id)
  bind_str(stmt, 3, dl_key)
  bind_str(stmt, 4, clean_title)
  bind_str(stmt, 5, if category == "" { "statutory" } else { category })
  bind_str(stmt, 6, cal)
  bind_str(stmt, 7, base_date.trim().to_owned())
  bind_int(stmt, 8, statutory_days)
  bind_str(stmt, 9, due_date)
  bind_int(stmt, 10, safe_grace)
  bind_str(stmt, 11, effective_due)
  bind_int(stmt, 12, assignee_uid)
  bind_str(stmt, 13, assignee_nm)
  bind_int(stmt, 14, actor.userid)
  bind_str(stmt, 15, now)
  bind_str(stmt, 16, now)
  step_and_finalize(stmt)

  let _ = self.append_case_event(
    c.id,
    "deadline_created",
    actor.userid,
    actor.nickname,
    "counsel",
    "新增期限“\{clean_title}”：法定到期 \{due_date}（宽限后 \{effective_due}，日历 \{cal}）",
    payload_json="{\"deadlineId\":\"\{id}\",\"dueDate\":\"\{due_date}\",\"effectiveDueDate\":\"\{effective_due}\"}",
  )

  self.get_deadline(id).unwrap()
}

///|
pub fn Store::get_deadline(self : Store, id : String) -> DeadlineRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT d.id, d.case_id, c.case_no, c.title, d.deadline_key, d.title, d.category, d.calendar_code, d.base_date, d.statutory_days, d.due_date, d.grace_days, d.effective_due_date, d.status, d.pause_reason, d.paused_at, d.version_no, d.previous_due_date, d.change_reason, d.reminder_sent_count, d.escalated_at, d.acknowledged_by, d.acknowledged_at, d.assigned_userid, d.assigned_name, d.created_by, d.created_at, d.updated_at, d.version FROM deadlines d JOIN cases c ON c.id = d.case_id WHERE d.id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut out : DeadlineRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      id: col_str(stmt, 0),
      case_id: col_str(stmt, 1),
      case_no: col_str(stmt, 2),
      case_title: col_str(stmt, 3),
      deadline_key: col_str(stmt, 4),
      title: col_str(stmt, 5),
      category: col_str(stmt, 6),
      calendar_code: col_str(stmt, 7),
      base_date: col_str(stmt, 8),
      statutory_days: col_int(stmt, 9),
      due_date: col_str(stmt, 10),
      grace_days: col_int(stmt, 11),
      effective_due_date: col_str(stmt, 12),
      status: col_str(stmt, 13),
      pause_reason: col_str(stmt, 14),
      paused_at: col_str(stmt, 15),
      version_no: col_int(stmt, 16),
      previous_due_date: col_str(stmt, 17),
      change_reason: col_str(stmt, 18),
      reminder_sent_count: col_int(stmt, 19),
      escalated_at: col_str(stmt, 20),
      acknowledged_by: col_int(stmt, 21),
      acknowledged_at: col_str(stmt, 22),
      assigned_userid: col_int(stmt, 23),
      assigned_name: col_str(stmt, 24),
      created_by: col_int(stmt, 25),
      created_at: col_str(stmt, 26),
      updated_at: col_str(stmt, 27),
      version: col_int(stmt, 28),
    })
  }
  finish_stmt(stmt)
  out
}

///|
/// Update / modify / pause / resume / complete / acknowledge a deadline.
/// Strictly enforces optimistic locking (`expected_version`) for concurrent deadline edits
/// and preserves `previous_due_date` + `change_reason` + incremented `version_no`!
pub fn Store::update_deadline(
  self : Store,
  deadline_id : String,
  action : String,
  new_due_date : String,
  grace_days : Int32,
  change_reason : String,
  expected_version : Int32,
  actor : AuthUser,
) -> DeadlineRecord raise @plugin_kit.ApiFail {
  let d = match self.get_deadline(deadline_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("期限记录不存在")
  }
  let c = self.get_case(d.case_id).unwrap()
  if c.status == "closed" {
    raise @plugin_kit.Conflict("CASE_CLOSED_READONLY", "已结案案件不可修改期限")
  }
  if expected_version > 0 && d.version != expected_version {
    raise @plugin_kit.Conflict(
      "DEADLINE_VERSION_CONFLICT",
      "该期限已被他人并发修改（当前版本 v\{d.version}，请求版本 v\{expected_version}），请刷新后重试",
    )
  }
  let now = @plugin_kit.now_iso()
  let act = action.trim().to_owned().to_lower()
  match act {
    "acknowledge" => {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE deadlines SET acknowledged_by = ?, acknowledged_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?",
      )
      bind_int(upd, 1, actor.userid)
      bind_str(upd, 2, now)
      bind_str(upd, 3, now)
      bind_str(upd, 4, d.id)
      bind_int(upd, 5, d.version)
      step_and_finalize(upd)
      let _ = self.append_case_event(
        d.case_id,
        "deadline_acknowledged",
        actor.userid,
        actor.nickname,
        "counsel",
        "已确认期限提醒“\{d.title}”（到期日 \{d.effective_due_date}）",
      )
      return self.get_deadline(d.id).unwrap()
    }
    "pause" => {
      let reason = change_reason.trim().to_owned()
      if reason == "" {
        raise @plugin_kit.BadRequest("REASON_REQUIRED", "暂停期限必须填写法定中止/暂停原因")
      }
      let upd = prepare_stmt(
        self.conn,
        "UPDATE deadlines SET status = 'paused', pause_reason = ?, paused_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?",
      )
      bind_str(upd, 1, reason)
      bind_str(upd, 2, now)
      bind_str(upd, 3, now)
      bind_str(upd, 4, d.id)
      bind_int(upd, 5, d.version)
      step_and_finalize(upd)
      let _ = self.append_case_event(
        d.case_id,
        "deadline_paused",
        actor.userid,
        actor.nickname,
        "counsel",
        "暂停期限“\{d.title}”：\{reason}",
      )
      return self.get_deadline(d.id).unwrap()
    }
    "resume" => {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE deadlines SET status = 'pending', updated_at = ?, version = version + 1 WHERE id = ? AND version = ?",
      )
      bind_str(upd, 1, now)
      bind_str(upd, 2, d.id)
      bind_int(upd, 3, d.version)
      step_and_finalize(upd)
      let _ = self.append_case_event(
        d.case_id,
        "deadline_resumed",
        actor.userid,
        actor.nickname,
        "counsel",
        "恢复期限计时“\{d.title}”",
      )
      return self.get_deadline(d.id).unwrap()
    }
    "complete" | "waive" => {
      let next_st = if act == "waive" { "waived" } else { "completed" }
      let upd = prepare_stmt(
        self.conn,
        "UPDATE deadlines SET status = ?, change_reason = CASE WHEN ? != '' THEN ? ELSE change_reason END, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?",
      )
      bind_str(upd, 1, next_st)
      bind_str(upd, 2, change_reason)
      bind_str(upd, 3, change_reason)
      bind_str(upd, 4, now)
      bind_str(upd, 5, d.id)
      bind_int(upd, 6, d.version)
      step_and_finalize(upd)
      let _ = self.append_case_event(
        d.case_id,
        "deadline_\{next_st}",
        actor.userid,
        actor.nickname,
        "counsel",
        "期限“\{d.title}”标记为 \{next_st}",
      )
      return self.get_deadline(d.id).unwrap()
    }
    _ => {
      // Modify due date -> requires change_reason, preserves previous_due_date, increments version_no!
      let reason = change_reason.trim().to_owned()
      if reason == "" {
        raise @plugin_kit.BadRequest("REASON_REQUIRED", "修改期限日期必须填写变更理由")
      }
      if parse_ymd(new_due_date) is None {
        raise @plugin_kit.BadRequest("INVALID_DATE", "新到期日必须为 YYYY-MM-DD 格式")
      }
      let clean_due = new_due_date.trim().to_owned()[:10].to_owned()
      let holidays = self.load_holidays_map(d.calendar_code)
      let safe_grace = if grace_days >= 0 { grace_days } else { d.grace_days }
      let effective = compute_effective_due_date(
        clean_due,
        safe_grace,
        d.calendar_code,
        holidays,
      )
      let next_ver_no = d.version_no + 1
      let next_key = "\{d.case_id}:\{d.category}:\{clean_due}:v\{next_ver_no}:\{d.id}"
      let upd = prepare_stmt(
        self.conn,
        "UPDATE deadlines SET deadline_key = ?, previous_due_date = ?, due_date = ?, grace_days = ?, effective_due_date = ?, version_no = ?, change_reason = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?",
      )
      bind_str(upd, 1, next_key)
      bind_str(upd, 2, d.due_date)
      bind_str(upd, 3, clean_due)
      bind_int(upd, 4, safe_grace)
      bind_str(upd, 5, effective)
      bind_int(upd, 6, next_ver_no)
      bind_str(upd, 7, reason)
      bind_str(upd, 8, now)
      bind_str(upd, 9, d.id)
      bind_int(upd, 10, d.version)
      step_and_finalize(upd)

      let updated = self.get_deadline(d.id).unwrap()
      if updated.version == d.version {
        raise @plugin_kit.Conflict(
          "DEADLINE_VERSION_CONFLICT",
          "并发修改冲突，请刷新期限列表后重试",
        )
      }
      let _ = self.append_case_event(
        d.case_id,
        "deadline_modified",
        actor.userid,
        actor.nickname,
        "counsel",
        "变更期限“\{d.title}”：\{d.due_date} → \{clean_due}（v\{next_ver_no}，理由：\{reason}）",
        payload_json="{\"previousDueDate\":\"\{d.due_date}\",\"dueDate\":\"\{clean_due}\",\"versionNo\":\{next_ver_no}}",
      )
      updated
    }
  }
}

///|
/// Escalate overdue pending deadlines automatically and write deduplicated outbox notifications.
pub fn Store::escalate_overdue_deadlines(
  self : Store,
  today_ymd : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT d.id, d.case_id, c.case_no, d.title, d.effective_due_date, d.assigned_userid FROM deadlines d JOIN cases c ON c.id = d.case_id WHERE d.status = 'pending' AND d.effective_due_date < ? AND c.status NOT IN ('closed', 'stayed')",
  )
  bind_str(stmt, 1, today_ymd)
  let overdue : Array[(String, String, String, String, String, Int32)] = []
  try {
    while stmt.step() {
      overdue.push(
        (
          col_str(stmt, 0),
          col_str(stmt, 1),
          col_str(stmt, 2),
          col_str(stmt, 3),
          col_str(stmt, 4),
          col_int(stmt, 5),
        ),
      )
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("Overdue scan failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)

  let now = @plugin_kit.now_iso()
  let mut count = 0
  for row in overdue {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE deadlines SET status = 'escalated', escalated_at = ?, reminder_sent_count = reminder_sent_count + 1, updated_at = ?, version = version + 1 WHERE id = ?",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, now)
    bind_str(upd, 3, row.0)
    step_and_finalize(upd)
    self.enqueue_outbox(
      "deadline_escalate:\{row.0}:\{today_ymd}",
      row.1,
      row.5,
      "【逾期升级】\{row.2} \{row.3}",
      "法定期限 \{row.3}（有效截止日 \{row.4}）已逾期，系统已自动升级告警，请立即处理。",
    )
    let _ = self.append_case_event(
      row.1,
      "deadline_escalated",
      0,
      "系统期限监控",
      "system",
      "期限“\{row.3}”超过有效截止日 \{row.4}，自动触发逾期升级",
    )
    count += 1
  }
  count
}

///|
/// Register evidence item with immutable `source` and `sha256_hash`:
/// - Detects duplicate SHA-256 hash across all evidence items, flagging `duplicateOfId` & `duplicateOfNo`
///   while preserving the new item's distinct `source` (NEVER overwrites existing provenance!).
/// - Enforces privilege non-downgrade invariant: cannot be lower than case privilege level!
pub fn Store::create_evidence(
  self : Store,
  case_id : String,
  title : String,
  category : String,
  source : String,
  collected_at : String,
  custodian : String,
  preservation_status : String,
  sha256_hash : String,
  privilege_level : String,
  file_key : String,
  file_name : String,
  file_size : Int64,
  file_mime : String,
  notes : String,
  actor : AuthUser,
) -> EvidenceRecord raise @plugin_kit.ApiFail {
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  if c.status == "closed" {
    raise @plugin_kit.Conflict("CASE_CLOSED_READONLY", "已结案案件不可新增证据，仅支持追加保全事件")
  }
  if c.status == "conflict_hold" {
    raise @plugin_kit.Conflict("CONFLICT_HOLD_ACTIVE", "利益冲突冻结期间禁止登记证据")
  }
  let clean_title = title.trim().to_owned()
  let clean_source = source.trim().to_owned()
  if clean_title == "" || clean_source == "" {
    raise @plugin_kit.BadRequest("FIELDS_REQUIRED", "证据标题与证据来源均为必填项")
  }
  let clean_hash = if sha256_hash.trim().to_owned() != "" {
    sha256_hash.trim().to_owned().to_lower()
  } else {
    @plugin_kit.sha256_hex(
      @utf8.encode("\{c.id}:\{clean_title}:\{clean_source}:\{@plugin_kit.now_ms()}"),
    )
  }

  // Check for duplicate hash while keeping new provenance intact!
  let dup_stmt = prepare_stmt(
    self.conn,
    "SELECT id, evidence_no FROM evidence_items WHERE sha256_hash = ? ORDER BY created_at ASC LIMIT 1",
  )
  bind_str(dup_stmt, 1, clean_hash)
  let mut dup_id = ""
  let mut dup_no = ""
  if (dup_stmt.step() catch { _ => false }) {
    dup_id = col_str(dup_stmt, 0)
    dup_no = col_str(dup_stmt, 1)
  }
  finish_stmt(dup_stmt)

  // Privilege non-downgrade floor!
  let effective_priv = enforce_privilege_floor(privilege_level, c.privilege_level)

  let existing_cnt = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM evidence_items WHERE case_id = '\{c.id}'",
  ) + 1L
  let suffix = if existing_cnt < 10L {
    "0" + existing_cnt.to_string()
  } else {
    existing_cnt.to_string()
  }
  let ev_no = "EV-\{c.case_no}-\{suffix}"
  let id = next_id("ev")
  let now = @plugin_kit.now_iso()
  let col_date = if collected_at.trim().to_owned() != "" {
    collected_at.trim().to_owned()
  } else {
    today_utc_ymd()
  }
  let p_status = if preservation_status.trim().to_owned() != "" {
    preservation_status.trim().to_owned()
  } else {
    "collected"
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO evidence_items (id, case_id, evidence_no, title, category, source, collected_at, custodian, preservation_status, sha256_hash, duplicate_of_id, duplicate_of_no, privilege_level, file_key, file_name, file_size, file_mime, notes, created_by, created_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, c.id)
  bind_str(stmt, 3, ev_no)
  bind_str(stmt, 4, clean_title)
  bind_str(stmt, 5, if category == "" { "electronic" } else { category })
  bind_str(stmt, 6, clean_source)
  bind_str(stmt, 7, col_date)
  bind_str(stmt, 8, custodian.trim().to_owned())
  bind_str(stmt, 9, p_status)
  bind_str(stmt, 10, clean_hash)
  bind_str(stmt, 11, dup_id)
  bind_str(stmt, 12, dup_no)
  bind_str(stmt, 13, effective_priv)
  bind_str(stmt, 14, file_key)
  bind_str(stmt, 15, file_name)
  bind_i64(stmt, 16, file_size)
  bind_str(stmt, 17, file_mime)
  bind_str(stmt, 18, notes)
  bind_int(stmt, 19, actor.userid)
  bind_str(stmt, 20, actor.nickname)
  bind_str(stmt, 21, now)
  step_and_finalize(stmt)

  let dup_note = if dup_id != "" {
    "（检测到与 \{dup_no} 相同 SHA-256 哈希，已保留独立来源登记）"
  } else {
    ""
  }
  let _ = self.append_case_event(
    c.id,
    "evidence_registered",
    actor.userid,
    actor.nickname,
    "counsel",
    "登记证据 \{ev_no}《\{clean_title}》\{dup_note}",
    payload_json="{\"evidenceId\":\"\{id}\",\"sha256\":\"\{clean_hash}\",\"duplicateOf\":\"\{dup_no}\"}",
    is_preservation=true,
  )

  {
    id,
    case_id: c.id,
    evidence_no: ev_no,
    title: clean_title,
    category: if category == "" { "electronic" } else { category },
    source: clean_source,
    collected_at: col_date,
    custodian: custodian.trim().to_owned(),
    preservation_status: p_status,
    sha256_hash: clean_hash,
    duplicate_of_id: dup_id,
    duplicate_of_no: dup_no,
    privilege_level: effective_priv,
    file_key,
    file_name,
    file_size,
    file_mime,
    notes,
    created_by: actor.userid,
    created_by_name: actor.nickname,
    created_at: now,
  }
}

///|
/// Create a new document (with Rev 1) OR add a new revision to an existing document.
/// Enforces:
/// - Issued revisions can NEVER be overwritten in place; creating a new revision for an issued doc
///   automatically records `is_correction_of_rev` referencing the issued revision!
/// - Privilege level cannot be auto-downgraded below parent case/document!
pub fn Store::create_document_or_revision(
  self : Store,
  case_id : String,
  existing_doc_id : String,
  title : String,
  doc_type : String,
  change_summary : String,
  content_text : String,
  privilege_level : String,
  is_external_visible : Bool,
  file_key : String,
  file_name : String,
  file_size : Int64,
  file_mime : String,
  actor : AuthUser,
) -> DocumentRecord raise @plugin_kit.ApiFail {
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  if c.status == "closed" {
    raise @plugin_kit.Conflict("CASE_CLOSED_READONLY", "已结案案件禁止编辑或新增文书")
  }
  if c.status == "conflict_hold" {
    raise @plugin_kit.Conflict("CONFLICT_HOLD_ACTIVE", "利益冲突冻结期间禁止起草或流转文书")
  }
  let now = @plugin_kit.now_iso()
  let rev_hash = @plugin_kit.sha256_hex(
    @utf8.encode("\{content_text}:\{file_key}:\{file_name}:\{now}"),
  )

  if existing_doc_id.trim().to_owned() != "" {
    let doc = match self.get_document(existing_doc_id) {
      Some(d) => d
      None => raise @plugin_kit.NotFound("文书不存在")
    }
    if doc.case_id != c.id {
      raise @plugin_kit.BadRequest("CASE_MISMATCH", "文书不属于当前案件")
    }
    let next_rev = doc.current_revision_no + 1
    let mut correction_of : Int32 = 0
    for r in doc.revisions {
      if r.status == "issued" && r.revision_no > correction_of {
        correction_of = r.revision_no
      }
    }
    let eff_priv = enforce_privilege_floor(privilege_level, doc.privilege_level)
    let rev_id = next_id("rev")
    let rev_status = if correction_of > 0 { "draft" } else { "draft" }
    let summary = if change_summary.trim().to_owned() != "" {
      change_summary.trim().to_owned()
    } else if correction_of > 0 {
      "针对已发第 \{correction_of} 版出具更正版本"
    } else {
      "修订第 \{next_rev} 版"
    }
    let ins_rev = prepare_stmt(
      self.conn,
      "INSERT INTO document_revisions (id, document_id, case_id, revision_no, change_summary, content_text, file_key, file_name, file_size, file_mime, sha256_hash, status, is_correction_of_rev, privilege_level, reviewer_userid, reviewer_name, review_comment, reviewed_at, issued_at, created_by, created_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', '', '', '', ?, ?, ?)",
    )
    bind_str(ins_rev, 1, rev_id)
    bind_str(ins_rev, 2, doc.id)
    bind_str(ins_rev, 3, c.id)
    bind_int(ins_rev, 4, next_rev)
    bind_str(ins_rev, 5, summary)
    bind_str(ins_rev, 6, content_text)
    bind_str(ins_rev, 7, file_key)
    bind_str(ins_rev, 8, file_name)
    bind_i64(ins_rev, 9, file_size)
    bind_str(ins_rev, 10, file_mime)
    bind_str(ins_rev, 11, rev_hash)
    bind_str(ins_rev, 12, rev_status)
    bind_int(ins_rev, 13, correction_of)
    bind_str(ins_rev, 14, eff_priv)
    bind_int(ins_rev, 15, actor.userid)
    bind_str(ins_rev, 16, actor.nickname)
    bind_str(ins_rev, 17, now)
    step_and_finalize(ins_rev)

    let upd_doc = prepare_stmt(
      self.conn,
      "UPDATE documents SET current_revision_no = ?, updated_at = ?, version = version + 1 WHERE id = ?",
    )
    bind_int(upd_doc, 1, next_rev)
    bind_str(upd_doc, 2, now)
    bind_str(upd_doc, 3, doc.id)
    step_and_finalize(upd_doc)

    let _ = self.append_case_event(
      c.id,
      if correction_of > 0 { "document_correction_created" } else { "document_revision_created" },
      actor.userid,
      actor.nickname,
      "counsel",
      "文书 \{doc.doc_no} 新增 Rev \{next_rev}（\{summary}）",
    )
    return self.get_document(doc.id).unwrap()
  }

  // Create brand new document + Rev 1
  let clean_title = title.trim().to_owned()
  if clean_title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "文书标题不能为空")
  }
  let eff_priv = enforce_privilege_floor(privilege_level, c.privilege_level)
  let doc_cnt = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM documents WHERE case_id = '\{c.id}'",
  ) + 1L
  let suffix = if doc_cnt < 10L {
    "0" + doc_cnt.to_string()
  } else {
    doc_cnt.to_string()
  }
  let doc_no = "DOC-\{c.case_no}-\{suffix}"
  let doc_id = next_id("doc")
  let rev_id = next_id("rev")
  let safe_type = if doc_type == "" { "pleading" } else { doc_type }

  let ins_doc = prepare_stmt(
    self.conn,
    "INSERT INTO documents (id, case_id, doc_no, title, doc_type, status, privilege_level, current_revision_no, is_external_visible, created_by, created_by_name, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, 'draft', ?, 1, ?, ?, ?, ?, ?, 1)",
  )
  bind_str(ins_doc, 1, doc_id)
  bind_str(ins_doc, 2, c.id)
  bind_str(ins_doc, 3, doc_no)
  bind_str(ins_doc, 4, clean_title)
  bind_str(ins_doc, 5, safe_type)
  bind_str(ins_doc, 6, eff_priv)
  bind_bool(ins_doc, 7, is_external_visible)
  bind_int(ins_doc, 8, actor.userid)
  bind_str(ins_doc, 9, actor.nickname)
  bind_str(ins_doc, 10, now)
  bind_str(ins_doc, 11, now)
  step_and_finalize(ins_doc)

  let ins_rev = prepare_stmt(
    self.conn,
    "INSERT INTO document_revisions (id, document_id, case_id, revision_no, change_summary, content_text, file_key, file_name, file_size, file_mime, sha256_hash, status, is_correction_of_rev, privilege_level, reviewer_userid, reviewer_name, review_comment, reviewed_at, issued_at, created_by, created_by_name, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, ?, 0, '', '', '', '', ?, ?, ?)",
  )
  bind_str(ins_rev, 1, rev_id)
  bind_str(ins_rev, 2, doc_id)
  bind_str(ins_rev, 3, c.id)
  bind_str(
    ins_rev,
    4,
    if change_summary.trim().to_owned() != "" {
      change_summary.trim().to_owned()
    } else {
      "首版起草"
    },
  )
  bind_str(ins_rev, 5, content_text)
  bind_str(ins_rev, 6, file_key)
  bind_str(ins_rev, 7, file_name)
  bind_i64(ins_rev, 8, file_size)
  bind_str(ins_rev, 9, file_mime)
  bind_str(ins_rev, 10, rev_hash)
  bind_str(ins_rev, 11, eff_priv)
  bind_int(ins_rev, 12, actor.userid)
  bind_str(ins_rev, 13, actor.nickname)
  bind_str(ins_rev, 14, now)
  step_and_finalize(ins_rev)

  let _ = self.append_case_event(
    c.id,
    "document_created",
    actor.userid,
    actor.nickname,
    "counsel",
    "起草文书 \{doc_no}《\{clean_title}》（Rev 1）",
  )
  self.get_document(doc_id).unwrap()
}

///|
/// Review / approve / issue / reject a document revision.
/// Issued revisions are strictly immutable (attempting to overwrite or re-edit returns 409).
pub fn Store::review_document(
  self : Store,
  doc_id : String,
  action : String,
  revision_no : Int32,
  comment : String,
  actor : AuthUser,
) -> DocumentRecord raise @plugin_kit.ApiFail {
  let doc = match self.get_document(doc_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("文书不存在")
  }
  let c = self.get_case(doc.case_id).unwrap()
  if c.status == "closed" {
    raise @plugin_kit.Conflict("CASE_CLOSED_READONLY", "已结案案件不可审批或发出文书")
  }
  let target_rev_no = if revision_no > 0 {
    revision_no
  } else {
    doc.current_revision_no
  }
  let mut target_rev : DocumentRevisionRecord? = None
  for r in doc.revisions {
    if r.revision_no == target_rev_no {
      target_rev = Some(r)
      break
    }
  }
  let rev = match target_rev {
    Some(r) => r
    None => raise @plugin_kit.NotFound("指定文书版本不存在")
  }
  if rev.status == "issued" {
    raise @plugin_kit.Conflict(
      "ISSUED_REVISION_IMMUTABLE",
      "已发出的文书版本（Rev \{rev.revision_no}）不可修改或替换原件，请新建更正版本",
    )
  }

  let act = action.trim().to_owned().to_lower()
  let now = @plugin_kit.now_iso()
  let next_status = match act {
    "submit_review" => "in_review"
    "approve" => {
      if !actor.can_open_or_close() && c.owner_userid != actor.userid {
        raise @plugin_kit.Forbidden("仅案件负责人、法务负责人或管理员可批准文书")
      }
      "approved"
    }
    "reject" => "draft"
    "issue" => {
      if !actor.can_open_or_close() && c.owner_userid != actor.userid {
        raise @plugin_kit.Forbidden("仅案件负责人、法务负责人或管理员可签发对外文书")
      }
      if rev.status != "approved" && rev.status != "in_review" && !actor.is_admin {
        raise @plugin_kit.Conflict(
          "APPROVAL_REQUIRED_BEFORE_ISSUE",
          "文书发出前须先完成审阅或批准",
        )
      }
      "issued"
    }
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_ACTION",
        "仅支持 submit_review / approve / reject / issue",
      )
  }

  let issued_at = if next_status == "issued" { now } else { "" }
  let upd_rev = prepare_stmt(
    self.conn,
    "UPDATE document_revisions SET status = ?, reviewer_userid = ?, reviewer_name = ?, review_comment = ?, reviewed_at = ?, issued_at = CASE WHEN ? != '' THEN ? ELSE issued_at END WHERE id = ?",
  )
  bind_str(upd_rev, 1, next_status)
  bind_int(upd_rev, 2, actor.userid)
  bind_str(upd_rev, 3, actor.nickname)
  bind_str(upd_rev, 4, comment)
  bind_str(upd_rev, 5, now)
  bind_str(upd_rev, 6, issued_at)
  bind_str(upd_rev, 7, issued_at)
  bind_str(upd_rev, 8, rev.id)
  step_and_finalize(upd_rev)

  // Keep doc status synchronized with highest approved/issued state
  let upd_doc = prepare_stmt(
    self.conn,
    "UPDATE documents SET status = ?, updated_at = ?, version = version + 1 WHERE id = ?",
  )
  bind_str(upd_doc, 1, next_status)
  bind_str(upd_doc, 2, now)
  bind_str(upd_doc, 3, doc.id)
  step_and_finalize(upd_doc)

  let _ = self.append_case_event(
    doc.case_id,
    "document_\{next_status}",
    actor.userid,
    actor.nickname,
    "legal_head",
    "文书 \{doc.doc_no} Rev \{rev.revision_no} 审阅状态变更为 \{next_status}（\{comment}）",
  )
  self.get_document(doc.id).unwrap()
}

///|
/// Issue a short-lived scoped external counsel portal grant.
pub fn Store::create_external_grant(
  self : Store,
  case_id : String,
  counsel_name : String,
  firm_name : String,
  counsel_email : String,
  scope : String,
  allowed_doc_ids : Array[String],
  expires_in_days : Int32,
  token : String,
  actor : AuthUser,
) -> ExternalGrantRecord raise @plugin_kit.ApiFail {
  if !actor.is_admin && !actor.is_legal_head && !actor.can_share_external {
    raise @plugin_kit.Forbidden("无权签发外部律师协作空间链接，请联系管理员授权分享权限")
  }
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  if c.status == "conflict_hold" {
    raise @plugin_kit.Conflict("CONFLICT_HOLD_ACTIVE", "利益冲突冻结期间严禁对外律师开放协作空间")
  }
  if c.status == "closed" {
    raise @plugin_kit.Conflict("CASE_CLOSED_READONLY", "已结案案件不可签发外部律师链接")
  }
  let cname = counsel_name.trim().to_owned()
  if cname == "" {
    raise @plugin_kit.BadRequest("COUNSEL_REQUIRED", "外部律师姓名不能为空")
  }
  let days = if expires_in_days <= 0 {
    7
  } else if expires_in_days > 90 {
    90
  } else {
    expires_in_days
  }
  let now = @plugin_kit.now_iso()
  let exp_ms = @plugin_kit.now_ms() + days.to_int64() * 86_400_000L
  let expires_at = @plugin_kit.format_iso_ms(exp_ms)
  let id = next_id("ext")
  let safe_scope = if scope == "review_and_upload" {
    "review_and_upload"
  } else {
    "upload_receipts"
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO external_grants (id, case_id, token, counsel_name, firm_name, counsel_email, scope, allowed_doc_ids, status, expires_at, revoked_at, revoked_by, access_count, last_accessed_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, '', 0, 0, '', ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, c.id)
  bind_str(stmt, 3, token)
  bind_str(stmt, 4, cname)
  bind_str(stmt, 5, firm_name.trim().to_owned())
  bind_str(stmt, 6, counsel_email.trim().to_owned())
  bind_str(stmt, 7, safe_scope)
  bind_str(stmt, 8, encode_str_array_json(allowed_doc_ids))
  bind_str(stmt, 9, expires_at)
  bind_int(stmt, 10, actor.userid)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  let _ = self.append_case_event(
    c.id,
    "external_grant_issued",
    actor.userid,
    actor.nickname,
    "legal_head",
    "向外部律师 \{cname}（\{firm_name}）签发短期受限协作空间，有效期至 \{expires_at[:10].to_owned()}",
    payload_json="{\"grantId\":\"\{id}\",\"expiresAt\":\"\{expires_at}\"}",
  )

  {
    id,
    case_id: c.id,
    token,
    counsel_name: cname,
    firm_name: firm_name.trim().to_owned(),
    counsel_email: counsel_email.trim().to_owned(),
    scope: safe_scope,
    allowed_doc_ids,
    status: "active",
    expires_at,
    revoked_at: "",
    revoked_by: 0,
    access_count: 0,
    last_accessed_at: "",
    created_by: actor.userid,
    created_at: now,
  }
}

///|
pub fn Store::revoke_external_grant(
  self : Store,
  case_id : String,
  grant_id : String,
  actor : AuthUser,
) -> ExternalGrantRecord raise @plugin_kit.ApiFail {
  let grants = self.list_external_grants(case_id)
  let mut found : ExternalGrantRecord? = None
  for g in grants {
    if g.id == grant_id {
      found = Some(g)
      break
    }
  }
  let g = match found {
    Some(x) => x
    None => raise @plugin_kit.NotFound("外部律师授权记录不存在")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE external_grants SET status = 'revoked', revoked_at = ?, revoked_by = ? WHERE id = ?",
  )
  bind_str(upd, 1, now)
  bind_int(upd, 2, actor.userid)
  bind_str(upd, 3, g.id)
  step_and_finalize(upd)

  let _ = self.append_case_event(
    g.case_id,
    "external_grant_revoked",
    actor.userid,
    actor.nickname,
    "legal_head",
    "已立即撤销外部律师 \{g.counsel_name} 的受限访问短链",
    payload_json="{\"grantId\":\"\{g.id}\"}",
  )
  { ..g, status: "revoked", revoked_at: now, revoked_by: actor.userid }
}

///|
pub fn Store::find_active_grant_by_token(
  self : Store,
  token : String,
) -> ExternalGrantRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, case_id, token, counsel_name, firm_name, counsel_email, scope, allowed_doc_ids, status, expires_at, revoked_at, revoked_by, access_count, last_accessed_at, created_by, created_at FROM external_grants WHERE token = ?",
  )
  bind_str(stmt, 1, token)
  let mut grant : ExternalGrantRecord? = None
  try {
    if stmt.step() {
      grant = Some({
        id: col_str(stmt, 0),
        case_id: col_str(stmt, 1),
        token: col_str(stmt, 2),
        counsel_name: col_str(stmt, 3),
        firm_name: col_str(stmt, 4),
        counsel_email: col_str(stmt, 5),
        scope: col_str(stmt, 6),
        allowed_doc_ids: parse_str_array_json(col_str(stmt, 7)),
        status: col_str(stmt, 8),
        expires_at: col_str(stmt, 9),
        revoked_at: col_str(stmt, 10),
        revoked_by: col_int(stmt, 11),
        access_count: col_int(stmt, 12),
        last_accessed_at: col_str(stmt, 13),
        created_by: col_int(stmt, 14),
        created_at: col_str(stmt, 15),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("Lookup grant failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  let g = match grant {
    Some(x) => x
    None => raise @plugin_kit.Forbidden("访问凭证无效或已失效")
  }
  if g.status != "active" {
    raise @plugin_kit.Forbidden("该外部律师协作链接已被撤销或停用")
  }
  let now_ms = @plugin_kit.now_ms()
  match @plugin_kit.parse_iso_to_ms(g.expires_at) {
    Some(exp_ms) if exp_ms < now_ms =>
      raise @plugin_kit.Forbidden("该外部律师协作链接已过期")
    _ => ()
  }
  g
}

///|
/// STRICT external counsel portal projection:
/// - NEVER exposes `strategyNotes`, internal `case_events`, `conflict_checks`, or non-external documents!
/// - Only exposes basic case metadata, non-sensitive parties, deadlines, explicitly allowed external-visible documents, and this grant's submissions.
pub fn Store::get_external_portal_payload(
  self : Store,
  token : String,
) -> Json raise @plugin_kit.ApiFail {
  let g = self.find_active_grant_by_token(token)
  let c = match self.get_case(g.case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("关联案件不存在")
  }
  if c.status == "conflict_hold" {
    raise @plugin_kit.Forbidden("案件处于合规审查冻结期，暂不可访问")
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE external_grants SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?",
  )
  bind_str(upd, 1, now)
  bind_str(upd, 2, g.id)
  step_and_finalize(upd)

  let all_docs = self.list_documents(c.id)
  let visible_docs : Array[Json] = []
  for d in all_docs {
    if !d.is_external_visible {
      continue
    }
    if g.allowed_doc_ids.length() > 0 && !g.allowed_doc_ids.contains(d.id) {
      continue
    }
    visible_docs.push(d.to_json())
  }
  let parties = self.list_parties(c.id).map(fn(p) {
    p.to_json(redact_sensitive=true)
  })
  let deadlines = self.list_case_deadlines(case_id=c.id).map(fn(d) {
    d.to_json()
  })
  let submissions = self.list_external_submissions(c.id).filter(fn(s) {
    s.grant_id == g.id
  })

  // Strict sanitized case summary (explicitly excludes strategyNotes & closingPackage)
  let safe_case : Map[String, Json] = Map([])
  safe_case["id"] = Json::string(c.id)
  safe_case["caseNo"] = Json::string(c.case_no)
  safe_case["externalDocketNo"] = Json::string(c.external_docket_no)
  safe_case["title"] = Json::string(c.title)
  safe_case["summary"] = Json::string(c.summary)
  safe_case["jurisdiction"] = Json::string(c.jurisdiction)
  safe_case["forum"] = Json::string(c.forum)
  safe_case["stage"] = Json::string(c.stage)
  safe_case["status"] = Json::string(c.status)
  safe_case["hearingDate"] = Json::string(c.hearing_date)
  safe_case["ownerName"] = Json::string(c.owner_name)

  let m : Map[String, Json] = Map([])
  m["grant"] = g.to_json()
  m["case"] = Json::object(safe_case)
  m["parties"] = Json::array(parties)
  m["deadlines"] = Json::array(deadlines)
  m["documents"] = Json::array(visible_docs)
  m["submissions"] = Json::array(submissions.map(fn(s) { s.to_json() }))
  Json::object(m)
}

///|
pub fn Store::create_external_submission(
  self : Store,
  token : String,
  submission_type : String,
  title : String,
  content : String,
  file_key : String,
  file_name : String,
  file_size : Int64,
  sha256_hash : String,
) -> ExternalSubmissionRecord raise @plugin_kit.ApiFail {
  let g = self.find_active_grant_by_token(token)
  let clean_title = title.trim().to_owned()
  if clean_title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "回执或意见标题不能为空")
  }
  let id = next_id("sub")
  let now = @plugin_kit.now_iso()
  let stype = match submission_type {
    "opinion" | "evidence_draft" => submission_type
    _ => "receipt"
  }
  let hash = if sha256_hash != "" {
    sha256_hash
  } else {
    @plugin_kit.sha256_hex(@utf8.encode("\{g.id}:\{clean_title}:\{content}:\{now}"))
  }
  let submitter = if g.firm_name != "" {
    "\{g.counsel_name}（\{g.firm_name}）"
  } else {
    g.counsel_name
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO external_submissions (id, grant_id, case_id, submitter_name, submission_type, title, content, file_key, file_name, file_size, sha256_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, g.id)
  bind_str(stmt, 3, g.case_id)
  bind_str(stmt, 4, submitter)
  bind_str(stmt, 5, stype)
  bind_str(stmt, 6, clean_title)
  bind_str(stmt, 7, content)
  bind_str(stmt, 8, file_key)
  bind_str(stmt, 9, file_name)
  bind_i64(stmt, 10, file_size)
  bind_str(stmt, 11, hash)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  let _ = self.append_case_event(
    g.case_id,
    "external_submission",
    0,
    submitter,
    "external_counsel",
    "外部律师提交\{stype}：《\{clean_title}》",
    payload_json="{\"submissionId\":\"\{id}\",\"grantId\":\"\{g.id}\"}",
  )

  {
    id,
    grant_id: g.id,
    case_id: g.case_id,
    submitter_name: submitter,
    submission_type: stype,
    title: clean_title,
    content,
    file_key,
    file_name,
    file_size,
    sha256_hash: hash,
    created_at: now,
  }
}

///|
/// Evaluate mandatory case closing checklist (PRD §03.2, §03.3, §03.6):
/// 1. No unresolved pending/overdue/escalated deadlines
/// 2. At least one evidence item registered
/// 3. At least one final disposition document (judgment / arbitration_award / settlement) approved or issued!
/// 4. Retention period (`retentionUntil`) & fee reference (`feeReference`) provided
pub fn Store::evaluate_closing_checklist(
  self : Store,
  case_id : String,
  override_retention~ : String = "",
  override_fee_ref~ : String = "",
) -> ClosingChecklist raise @plugin_kit.ApiFail {
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  let deadlines = self.list_case_deadlines(case_id=c.id)
  let mut open_dl = 0
  for d in deadlines {
    if d.status == "pending" || d.status == "overdue" || d.status == "escalated" ||
      d.status == "paused" {
      open_dl += 1
    }
  }
  let ev_list = self.list_evidence(c.id)
  let docs = self.list_documents(c.id)
  let mut has_disposition = false
  let mut disp_doc_title = ""
  for d in docs {
    let is_disp_type = d.doc_type == "judgment" ||
      d.doc_type == "arbitration_award" ||
      d.doc_type == "settlement"
    if is_disp_type && (d.status == "approved" || d.status == "issued") {
      has_disposition = true
      disp_doc_title = "\{d.doc_no} \{d.title}"
      break
    }
  }
  let ret = if override_retention.trim().to_owned() != "" {
    override_retention.trim().to_owned()
  } else {
    c.retention_until.trim().to_owned()
  }
  let fee = if override_fee_ref.trim().to_owned() != "" {
    override_fee_ref.trim().to_owned()
  } else {
    c.fee_reference.trim().to_owned()
  }
  let has_meta = ret != "" && fee != ""

  let items : Array[ClosingChecklistItem] = [
    {
      key: "deadlines_clear",
      label: "未决法定期限清零",
      passed: open_dl == 0,
      detail: if open_dl == 0 {
        "全部期限已完结或豁免"
      } else {
        "尚有 \{open_dl} 项未决/暂停期限未结项"
      },
    },
    {
      key: "evidence_inventory",
      label: "证据保全清单完整",
      passed: ev_list.length() > 0,
      detail: if ev_list.length() > 0 {
        "已登记 \{ev_list.length()} 项不可篡改证据记录"
      } else {
        "尚无任何证据登记记录"
      },
    },
    {
      key: "disposition_document",
      label: "生效判决书/裁决书/和解书入库",
      passed: has_disposition,
      detail: if has_disposition {
        "已核验：\{disp_doc_title}"
      } else {
        "缺少已批准或已签发的判决书、仲裁裁决书或和解书，不得完成结案"
      },
    },
    {
      key: "retention_and_fee",
      label: "档案保留期限与费用引用",
      passed: has_meta,
      detail: if has_meta {
        "保留至 \{ret} · 费用编号 \{fee}"
      } else {
        "请补齐归档保留截止日与外部费用引用编号"
      },
    },
  ]
  let can_close = open_dl == 0 && ev_list.length() > 0 && has_disposition && has_meta
  { can_close, items }
}

///|
/// Close a case after verifying all mandatory checklist items and generating a read-only closing package.
pub fn Store::close_case(
  self : Store,
  case_id : String,
  retention_until : String,
  fee_reference : String,
  closing_summary : String,
  actor : AuthUser,
) -> (CaseRecord, ClosingChecklist) raise @plugin_kit.ApiFail {
  if !actor.can_open_or_close() {
    raise @plugin_kit.Forbidden("仅法务负责人或管理员可执行结案归档")
  }
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  if c.status == "conflict_hold" {
    raise @plugin_kit.Conflict("CONFLICT_HOLD_ACTIVE", "利益冲突冻结案件不可直接结案")
  }
  if c.status == "closed" {
    raise @plugin_kit.Conflict("CASE_ALREADY_CLOSED", "案件已完成结案归档")
  }
  let checklist = self.evaluate_closing_checklist(
    c.id,
    override_retention=retention_until,
    override_fee_ref=fee_reference,
  )
  if !checklist.can_close {
    let failed_msgs : Array[String] = []
    for it in checklist.items {
      if !it.passed {
        failed_msgs.push("\{it.label}：\{it.detail}")
      }
    }
    let joined = failed_msgs.join("；")
    raise @plugin_kit.Conflict(
      "CLOSURE_CHECKLIST_FAILED",
      "结案强制清单未通过，无法结案：\{joined}",
    )
  }

  let now = @plugin_kit.now_iso()
  let ret = if retention_until.trim().to_owned() != "" {
    retention_until.trim().to_owned()
  } else {
    c.retention_until
  }
  let fee = if fee_reference.trim().to_owned() != "" {
    fee_reference.trim().to_owned()
  } else {
    c.fee_reference
  }
  let ev_cnt = self.list_evidence(c.id).length()
  let doc_cnt = self.list_documents(c.id).length()
  let pkg : Map[String, Json] = Map([])
  pkg["caseNo"] = Json::string(c.case_no)
  pkg["externalDocketNo"] = Json::string(c.external_docket_no)
  pkg["closedAt"] = Json::string(now)
  pkg["closedBy"] = Json::string(actor.nickname)
  pkg["retentionUntil"] = Json::string(ret)
  pkg["feeReference"] = Json::string(fee)
  pkg["evidenceCount"] = Json::number(ev_cnt.to_double())
  pkg["documentCount"] = Json::number(doc_cnt.to_double())
  pkg["summary"] = Json::string(closing_summary)
  pkg["readOnly"] = Json::boolean(true)
  let pkg_json = Json::object(pkg).stringify()

  let upd = prepare_stmt(
    self.conn,
    "UPDATE cases SET status = 'closed', stage = 'archive', retention_until = ?, fee_reference = ?, closing_summary = ?, closing_package_json = ?, updated_at = ?, version = version + 1 WHERE id = ?",
  )
  bind_str(upd, 1, ret)
  bind_str(upd, 2, fee)
  bind_str(upd, 3, closing_summary)
  bind_str(upd, 4, pkg_json)
  bind_str(upd, 5, now)
  bind_str(upd, 6, c.id)
  step_and_finalize(upd)

  // Auto-revoke all active external grants upon closure!
  let rev_ext = prepare_stmt(
    self.conn,
    "UPDATE external_grants SET status = 'revoked', revoked_at = ?, revoked_by = ? WHERE case_id = ? AND status = 'active'",
  )
  bind_str(rev_ext, 1, now)
  bind_int(rev_ext, 2, actor.userid)
  bind_str(rev_ext, 3, c.id)
  step_and_finalize(rev_ext)

  let _ = self.append_case_event(
    c.id,
    "case_closed",
    actor.userid,
    actor.nickname,
    "legal_head",
    "完成强制结案清单核验，生成只读归档结案包（保留至 \{ret}，费用引用 \{fee}）",
    payload_json=pkg_json,
    is_preservation=true,
  )

  (self.get_case(c.id).unwrap(), checklist)
}

///|
/// Append a preservation event (ALLOWED even after case is closed!).
pub fn Store::append_preservation_event(
  self : Store,
  case_id : String,
  summary : String,
  detail : String,
  actor : AuthUser,
) -> CaseEventRecord raise @plugin_kit.ApiFail {
  let c = match self.get_case(case_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("案件不存在")
  }
  let clean_sum = summary.trim().to_owned()
  if clean_sum == "" {
    raise @plugin_kit.BadRequest("SUMMARY_REQUIRED", "保全事件说明不能为空")
  }
  let payload : Map[String, Json] = Map([])
  payload["detail"] = Json::string(detail)
  self.append_case_event(
    c.id,
    "preservation_append",
    actor.userid,
    actor.nickname,
    "legal_head",
    clean_sum,
    payload_json=Json::object(payload).stringify(),
    is_preservation=true,
  )
}

///|
/// Attachment persistence with SHA-256 deduplication and random file_key.
pub fn Store::save_attachment(
  self : Store,
  rec : AttachmentRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO attachments (file_key, sha256_hash, storage_path, original_name, mime_type, size_bytes, case_id, entity_type, entity_id, privilege_level, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, rec.file_key)
  bind_str(stmt, 2, rec.sha256_hash)
  bind_str(stmt, 3, rec.storage_path)
  bind_str(stmt, 4, rec.original_name)
  bind_str(stmt, 5, rec.mime_type)
  bind_i64(stmt, 6, rec.size_bytes)
  bind_str(stmt, 7, rec.case_id)
  bind_str(stmt, 8, rec.entity_type)
  bind_str(stmt, 9, rec.entity_id)
  bind_str(stmt, 10, rec.privilege_level)
  bind_int(stmt, 11, rec.uploaded_by)
  bind_str(stmt, 12, rec.created_at)
  step_and_finalize(stmt)
}

///|
pub fn Store::find_attachment_storage_by_hash(
  self : Store,
  sha256_hash : String,
) -> String? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT storage_path FROM attachments WHERE sha256_hash = ? LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, sha256_hash)
  let mut out : String? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(col_str(stmt, 0))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_attachment(
  self : Store,
  file_key : String,
) -> AttachmentRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT file_key, sha256_hash, storage_path, original_name, mime_type, size_bytes, case_id, entity_type, entity_id, privilege_level, uploaded_by, created_at FROM attachments WHERE file_key = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, file_key)
  let mut out : AttachmentRecord? = None
  if (stmt.step() catch { _ => false }) {
    out = Some({
      file_key: col_str(stmt, 0),
      sha256_hash: col_str(stmt, 1),
      storage_path: col_str(stmt, 2),
      original_name: col_str(stmt, 3),
      mime_type: col_str(stmt, 4),
      size_bytes: col_i64(stmt, 5),
      case_id: col_str(stmt, 6),
      entity_type: col_str(stmt, 7),
      entity_id: col_str(stmt, 8),
      privilege_level: col_str(stmt, 9),
      uploaded_by: col_int(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
/// Saved views for authorized case filtering
pub fn Store::list_saved_views(
  self : Store,
  userid : Int32,
) -> Array[SavedViewRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, name, filters_json, is_shared, created_at FROM saved_views WHERE is_shared = 1 OR userid = ? ORDER BY created_at ASC",
  )
  bind_int(stmt, 1, userid)
  let out : Array[SavedViewRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        userid: col_int(stmt, 1),
        name: col_str(stmt, 2),
        filters_json: col_str(stmt, 3),
        is_shared: col_bool(stmt, 4),
        created_at: col_str(stmt, 5),
      })
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("List saved views failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_saved_view(
  self : Store,
  userid : Int32,
  name : String,
  filters_json : String,
  is_shared : Bool,
) -> SavedViewRecord raise @plugin_kit.ApiFail {
  let clean_name = name.trim().to_owned()
  if clean_name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "视图名称不能为空")
  }
  let id = next_id("view")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO saved_views (id, userid, name, filters_json, is_shared, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, userid)
  bind_str(stmt, 3, clean_name)
  bind_str(stmt, 4, filters_json)
  bind_bool(stmt, 5, is_shared)
  bind_str(stmt, 6, now)
  step_and_finalize(stmt)
  { id, userid, name: clean_name, filters_json, is_shared, created_at: now }
}

///|
pub fn Store::delete_saved_view(
  self : Store,
  id : String,
  userid : Int32,
  is_admin : Bool,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = if is_admin {
    let s = prepare_stmt(self.conn, "DELETE FROM saved_views WHERE id = ?")
    bind_str(s, 1, id)
    s
  } else {
    let s = prepare_stmt(
      self.conn,
      "DELETE FROM saved_views WHERE id = ? AND userid = ?",
    )
    bind_str(s, 1, id)
    bind_int(s, 2, userid)
    s
  }
  step_and_finalize(stmt)
}

///|
/// Pending actionable badge count for menu badge synchronization
pub fn Store::pending_badge_count_for_user(
  self : Store,
  userid : Int32,
  is_admin_or_head : Bool,
) -> Int32 {
  let mut total = 0
  if is_admin_or_head {
    let holds = scalar_i64(
      self.conn,
      "SELECT COUNT(*) FROM cases WHERE status = 'conflict_hold'",
    ) catch {
      _ => 0L
    }
    let overdue = scalar_i64(
      self.conn,
      "SELECT COUNT(*) FROM deadlines WHERE status IN ('overdue', 'escalated')",
    ) catch {
      _ => 0L
    }
    total = holds.to_int() + overdue.to_int()
  } else {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM deadlines WHERE assigned_userid = ? AND status IN ('pending', 'overdue', 'escalated') AND acknowledged_at = ''",
    ) catch {
      _ => return 0
    }
    bind_int(stmt, 1, userid)
    if (stmt.step() catch { _ => false }) {
      total = col_int(stmt, 0)
    }
    finish_stmt(stmt)
  }
  total
}

///|
/// Dashboard KPI & governance overview
pub fn Store::build_dashboard(
  self : Store,
  user : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let (cases, _) = self.list_cases(user, page=1, page_size=200)
  let mut active_cnt = 0
  let mut conflict_hold_cnt = 0
  let mut pending_close_cnt = 0
  let mut closed_cnt = 0
  let mut stayed_cnt = 0
  let mut total_exposure_cny_cents : Int64 = 0L
  let jur_counts : Map[String, Int32] = Map([])
  let stage_counts : Map[String, Int32] = Map([])
  let visible_case_ids : Map[String, Bool] = Map([])

  for c in cases {
    visible_case_ids[c.id] = true
    match c.status {
      "active" | "opened" | "reopened" => active_cnt += 1
      "conflict_hold" => conflict_hold_cnt += 1
      "pending_close" => pending_close_cnt += 1
      "closed" => closed_cnt += 1
      "stayed" => stayed_cnt += 1
      _ => ()
    }
    if c.status != "closed" && c.currency == "CNY" {
      total_exposure_cny_cents += c.dispute_amount_cents
    }
    jur_counts[c.jurisdiction] = jur_counts.get(c.jurisdiction).unwrap_or(0) + 1
    stage_counts[c.stage] = stage_counts.get(c.stage).unwrap_or(0) + 1
  }

  let all_dl = self.list_case_deadlines()
  let upcoming_deadlines : Array[Json] = []
  let mut overdue_dl_cnt = 0
  let mut pending_dl_cnt = 0
  for d in all_dl {
    if !visible_case_ids.contains(d.case_id) {
      continue
    }
    if d.status == "overdue" || d.status == "escalated" {
      overdue_dl_cnt += 1
    }
    if d.status == "pending" || d.status == "overdue" || d.status == "escalated" {
      pending_dl_cnt += 1
      if upcoming_deadlines.length() < 8 {
        upcoming_deadlines.push(d.to_json())
      }
    }
  }

  let active_grants = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM external_grants WHERE status = 'active'",
  )
  let evidence_total = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM evidence_items",
  )
  let outbox_failed = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM outbox_notifications WHERE status = 'failed'",
  )

  let jur_arr : Array[Json] = []
  for k, v in jur_counts {
    let jm : Map[String, Json] = Map([])
    jm["jurisdiction"] = Json::string(k)
    jm["count"] = Json::number(v.to_double())
    jur_arr.push(Json::object(jm))
  }
  let stage_arr : Array[Json] = []
  for k, v in stage_counts {
    let sm : Map[String, Json] = Map([])
    sm["stage"] = Json::string(k)
    sm["count"] = Json::number(v.to_double())
    stage_arr.push(Json::object(sm))
  }

  let recent_events = self.list_recent_events(limit=12).filter(fn(e) {
    visible_case_ids.contains(e.case_id)
  })

  let out : Map[String, Json] = Map([])
  out["totalCases"] = Json::number(cases.length().to_double())
  out["activeCases"] = Json::number(active_cnt.to_double())
  out["conflictHoldCases"] = Json::number(conflict_hold_cnt.to_double())
  out["pendingCloseCases"] = Json::number(pending_close_cnt.to_double())
  out["closedCases"] = Json::number(closed_cnt.to_double())
  out["stayedCases"] = Json::number(stayed_cnt.to_double())
  out["totalExposureCnyCents"] = Json::number(total_exposure_cny_cents.to_double())
  out["pendingDeadlines"] = Json::number(pending_dl_cnt.to_double())
  out["overdueDeadlines"] = Json::number(overdue_dl_cnt.to_double())
  out["activeExternalGrants"] = Json::number(active_grants.to_double())
  out["evidenceTotal"] = Json::number(evidence_total.to_double())
  out["outboxFailed"] = Json::number(outbox_failed.to_double())
  out["byJurisdiction"] = Json::array(jur_arr)
  out["byStage"] = Json::array(stage_arr)
  out["upcomingDeadlines"] = Json::array(upcoming_deadlines)
  out["recentEvents"] = Json::array(recent_events.map(fn(e) { e.to_json() }))
  out["timezone"] = Json::string("Asia/Shanghai")
  out["asOf"] = Json::string(@plugin_kit.now_iso())
  Json::object(out)
}

///|
/// Export filtered cases to CSV with statistical scope/timezone header,
/// OWASP formula neutralization, and explicit privilege export authorization gate!
pub fn Store::export_cases_csv(
  self : Store,
  user : AuthUser,
  cases : Array[CaseRecord],
  include_privileged : Bool,
  filter_desc : String,
) -> String raise @plugin_kit.ApiFail {
  let _ = self
  if include_privileged && !user.is_admin && !user.can_export_privileged {
    raise @plugin_kit.Forbidden(
      "导出特权/保密字段需要单独授权（canExportPrivileged），请联系法务管理员开通",
    )
  }
  let lines : Array[String] = []
  lines.push(
    "# ExportScope: \{filter_desc} | Timezone: Asia/Shanghai | PrivilegedIncluded: \{include_privileged} | GeneratedAt: \{@plugin_kit.now_iso()}",
  )
  if include_privileged {
    lines.push(
      "caseNo,externalDocketNo,title,caseType,jurisdiction,forum,status,stage,priority,disputeAmount,currency,ownerName,hearingDate,privilegeLevel,strategyNotes,feeReference,retentionUntil",
    )
  } else {
    lines.push(
      "caseNo,externalDocketNo,title,caseType,jurisdiction,forum,status,stage,priority,disputeAmount,currency,ownerName,hearingDate,privilegeLevel,feeReference,retentionUntil",
    )
  }
  for c in cases {
    let yuan = (c.dispute_amount_cents / 100L).to_string()
    let cols : Array[String] = [
      safe_csv_cell(c.case_no),
      safe_csv_cell(c.external_docket_no),
      safe_csv_cell(c.title),
      safe_csv_cell(c.case_type),
      safe_csv_cell(c.jurisdiction),
      safe_csv_cell(c.forum),
      safe_csv_cell(c.status),
      safe_csv_cell(c.stage),
      safe_csv_cell(c.priority),
      safe_csv_cell(yuan),
      safe_csv_cell(c.currency),
      safe_csv_cell(c.owner_name),
      safe_csv_cell(c.hearing_date),
      safe_csv_cell(c.privilege_level),
    ]
    if include_privileged {
      let strat = if c.status == "conflict_hold" {
        "[CONFLICT_HOLD_REDACTED]"
      } else {
        c.strategy_notes
      }
      cols.push(safe_csv_cell(strat))
    }
    cols.push(safe_csv_cell(c.fee_reference))
    cols.push(safe_csv_cell(c.retention_until))
    lines.push(cols.join(","))
  }
  lines.join("\r\n")
}

///|
/// Parse CSV lines cleanly (handles quoted cells) for preview & commit import.
fn split_csv_line(line : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder()
  let mut in_quotes = false
  let chars = line.to_array()
  let n = chars.length()
  let mut i = 0
  while i < n {
    let ch = chars[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < n && chars[i + 1] == '"' {
          buf.write_char('"')
          i += 2
          continue
        } else {
          in_quotes = false
        }
      } else {
        buf.write_char(ch)
      }
    } else if ch == '"' {
      in_quotes = true
    } else if ch == ',' {
      out.push(buf.to_string().trim().to_owned())
      buf.reset()
    } else {
      buf.write_char(ch)
    }
    i += 1
  }
  out.push(buf.to_string().trim().to_owned())
  out
}

///|
/// CSV Import Preview: validates each row and reports line-level errors without mutating DB.
pub fn Store::preview_csv_import(
  self : Store,
  csv_text : String,
) -> Json {
  let raw_lines = csv_text.split("\n")
  let rows_preview : Array[Json] = []
  let errors : Array[Json] = []
  let mut line_no = 0
  let mut valid_count = 0

  for raw_view in raw_lines {
    line_no += 1
    let line = raw_view.to_owned().trim().to_owned()
    if line == "" || line.has_prefix("#") {
      continue
    }
    if line_no == 1 &&
      (line.to_lower().contains("caseno") || line.contains("案件标题")) {
      continue
    }
    let cols = split_csv_line(line)
    let case_no = if cols.length() > 0 { cols[0] } else { "" }
    let title = if cols.length() > 1 { cols[1] } else { "" }
    let jurisdiction = if cols.length() > 2 && cols[2] != "" {
      cols[2]
    } else {
      "中国大陆"
    }
    let applicant = if cols.length() > 3 { cols[3] } else { "" }
    let adverse = if cols.length() > 4 { cols[4] } else { "" }
    let amount_str = if cols.length() > 5 { cols[5] } else { "0" }
    let hearing = if cols.length() > 6 { cols[6] } else { "" }

    let row_errs : Array[String] = []
    if title == "" {
      row_errs.push("案件标题为空")
    }
    if case_no != "" && self.get_case(case_no) is Some(_) {
      row_errs.push("案件编号 \{case_no} 已存在")
    }
    let amt_ok = amount_str == "" ||
      (@string.parse_int64(amount_str) catch { _ => -1L }) >= 0L
    if !amt_ok {
      row_errs.push("争议金额必须为非负整数（元）")
    }
    if hearing != "" && parse_ymd(hearing) is None {
      row_errs.push("开庭日期格式须为 YYYY-MM-DD")
    }

    if row_errs.length() > 0 {
      let em : Map[String, Json] = Map([])
      em["line"] = Json::number(line_no.to_double())
      em["caseNo"] = Json::string(case_no)
      em["title"] = Json::string(title)
      em["errors"] = Json::array(row_errs.map(fn(s) { Json::string(s) }))
      errors.push(Json::object(em))
    } else {
      valid_count += 1
      let rm : Map[String, Json] = Map([])
      rm["line"] = Json::number(line_no.to_double())
      rm["caseNo"] = Json::string(case_no)
      rm["title"] = Json::string(title)
      rm["jurisdiction"] = Json::string(jurisdiction)
      rm["applicant"] = Json::string(applicant)
      rm["adverse"] = Json::string(adverse)
      rm["amountYuan"] = Json::string(amount_str)
      rm["hearingDate"] = Json::string(hearing)
      rows_preview.push(Json::object(rm))
    }
  }

  let out : Map[String, Json] = Map([])
  out["validCount"] = Json::number(valid_count.to_double())
  out["errorCount"] = Json::number(errors.length().to_double())
  out["validRows"] = Json::array(rows_preview)
  out["errors"] = Json::array(errors)
  Json::object(out)
}
