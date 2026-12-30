///|
/// SQLite WAL persistence layer for DooTask Seals & Stamping Ledger.
/// Enforces:
/// - `BEGIN IMMEDIATE` transaction mutex locks for outing seals (`SEAL_CHECKED_OUT`)
/// - Disabled / lost seal freeze (`SEAL_DISABLED`)
/// - Atomic annual sequential stamping numbers (`SEAL-YYYY-NNNN`)
/// - Mandatory stamped-proof archiving gate (`PROOF_REQUIRED`)
/// - Immutable append-only compliance audit logs

///|
pub struct Store {
  conn : @sqlite3.Connection
}

///|
fn exec_sql(
  conn : @sqlite3.Connection,
  sql : String,
) -> Unit raise @plugin_kit.ApiFail {
  let mut remaining : StringView = sql[:]
  while true {
    let next = conn.prepare_next(remaining) catch {
      e => raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
    }
    match next {
      None => break
      Some((stmt, rest)) => {
        try {
          while stmt.step() {
            ()
          }
        } catch {
          e => {
            stmt.finalize() catch { _ => () }
            raise @plugin_kit.Internal("SQL exec failed: \{@debug.to_string(e)}")
          }
        }
        stmt.finalize() catch {
          e =>
            raise @plugin_kit.Internal(
              "SQL finalize failed: \{@debug.to_string(e)}",
            )
        }
        remaining = rest
      }
    }
  }
}

///|
fn prepare_stmt(
  conn : @sqlite3.Connection,
  sql : String,
) -> @sqlite3.Statement raise @plugin_kit.ApiFail {
  conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
  }
}

///|
fn col_str(stmt : @sqlite3.Statement, index : Int32) -> String {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Text(s) => s
    @sqlite3.Integer(i) => i.to_string()
    @sqlite3.Real(d) => d.to_string()
    _ => ""
  }
}

///|
fn col_int(stmt : @sqlite3.Statement, index : Int32) -> Int32 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => i.to_int()
    @sqlite3.Real(d) => d.to_int()
    @sqlite3.Text(s) => @string.parse_int(s) catch { _ => 0 }
    _ => 0
  }
}

///|
fn col_opt_int(stmt : @sqlite3.Statement, index : Int32) -> Int32? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => Some(i.to_int())
    @sqlite3.Real(d) => Some(d.to_int())
    @sqlite3.Text(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int(t) catch { _ => return None })
      }
    }
    _ => None
  }
}

///|
fn col_double(stmt : @sqlite3.Statement, index : Int32) -> Double {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Real(d) => d
    @sqlite3.Integer(i) => i.to_double()
    @sqlite3.Text(s) => @string.parse_double(s) catch { _ => 0.0 }
    _ => 0.0
  }
}

///|
fn bind_str(stmt : @sqlite3.Statement, index : Int32, val : String) -> Unit {
  stmt.bind(index~, @sqlite3.Text(val)) catch { _ => () }
}

///|
fn bind_int(stmt : @sqlite3.Statement, index : Int32, val : Int32) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val.to_int64())) catch { _ => () }
}

///|
fn bind_opt_int(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : Int32?,
) -> Unit {
  match val {
    Some(v) if v > 0 =>
      stmt.bind(index~, @sqlite3.Integer(v.to_int64())) catch { _ => () }
    _ => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
  }
}

///|
fn bind_double(stmt : @sqlite3.Statement, index : Int32, val : Double) -> Unit {
  stmt.bind(index~, @sqlite3.Real(val)) catch { _ => () }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(if val { 1L } else { 0L })) catch {
    _ => ()
  }
}

///|
fn parse_str_array_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for it in arr {
      if it is String(s) && s.trim().to_owned() != "" {
        out.push(s.trim().to_owned())
      }
    }
  }
  out
}

///|
fn encode_str_array_json(arr : Array[String]) -> String {
  Json::array(arr.map(s => Json::string(s))).stringify()
}

///|
fn parse_seal_snapshots_json(raw : String) -> Array[SealSnapshot] {
  let out : Array[SealSnapshot] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for it in arr {
      if it is Object(m) {
        out.push({
          id: json_str(m, "id", ""),
          seal_code: json_str(m, "sealCode", ""),
          name: json_str(m, "name", ""),
          seal_type: json_str(m, "sealType", "other"),
          medium: json_str(m, "medium", "physical"),
          keeper_id: json_int(m, "keeperId", 0),
          keeper_name: json_str(m, "keeperName", ""),
          require_proof: json_bool(m, "requireProof", true),
        })
      }
    }
  }
  out
}

///|
fn encode_seal_snapshots_json(snaps : Array[SealSnapshot]) -> String {
  Json::array(snaps.map(s => s.to_json())).stringify()
}

///|
fn parse_approval_steps_json(raw : String) -> Array[ApprovalStep] {
  let out : Array[ApprovalStep] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    let mut idx : Int32 = 1
    for it in arr {
      if it is Object(m) {
        let step_num = json_int(m, "step", idx)
        out.push({
          step: step_num,
          role_label: json_str(m, "roleLabel", "审批人"),
          approver_id: json_int(m, "approverId", 0),
          approver_name: json_str(m, "approverName", ""),
          approver_avatar: json_str(m, "approverAvatar", ""),
          status: json_str(m, "status", "pending"),
          comment: json_str(m, "comment", ""),
          acted_at: json_str(m, "actedAt", ""),
        })
        idx += 1
      }
    }
  }
  out
}

///|
fn encode_approval_steps_json(steps : Array[ApprovalStep]) -> String {
  Json::array(steps.map(s => s.to_json())).stringify()
}

///|
pub fn Store::open(
  db_path : String,
  default_alert_dialog_id~ : Int32 = 0,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    (
      #|PRAGMA journal_mode = WAL;
      #|PRAGMA synchronous = NORMAL;
      #|PRAGMA busy_timeout = 5000;
      #|PRAGMA foreign_keys = ON;
      #|
      #|CREATE TABLE IF NOT EXISTS seals (
      #|  id TEXT PRIMARY KEY,
      #|  seal_code TEXT NOT NULL UNIQUE,
      #|  name TEXT NOT NULL,
      #|  seal_type TEXT NOT NULL DEFAULT 'company_seal',
      #|  medium TEXT NOT NULL DEFAULT 'physical',
      #|  entity_name TEXT NOT NULL DEFAULT '',
      #|  keeper_id INTEGER NOT NULL DEFAULT 0,
      #|  keeper_name TEXT NOT NULL DEFAULT '',
      #|  keeper_avatar TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'in_stock',
      #|  allow_outing INTEGER NOT NULL DEFAULT 1,
      #|  require_proof INTEGER NOT NULL DEFAULT 1,
      #|  location TEXT NOT NULL DEFAULT '',
      #|  current_request_id TEXT NOT NULL DEFAULT '',
      #|  current_borrower_id INTEGER NOT NULL DEFAULT 0,
      #|  current_borrower_name TEXT NOT NULL DEFAULT '',
      #|  current_borrower_avatar TEXT NOT NULL DEFAULT '',
      #|  checked_out_at TEXT NOT NULL DEFAULT '',
      #|  expected_return_at TEXT NOT NULL DEFAULT '',
      #|  disabled_reason TEXT NOT NULL DEFAULT '',
      #|  remark TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS seal_requests (
      #|  id TEXT PRIMARY KEY,
      #|  request_no TEXT NOT NULL UNIQUE,
      #|  usage_no TEXT NOT NULL DEFAULT '',
      #|  mode TEXT NOT NULL DEFAULT 'onsite',
      #|  status TEXT NOT NULL DEFAULT 'pending',
      #|  seal_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  seals_snapshot_json TEXT NOT NULL DEFAULT '[]',
      #|  doc_title TEXT NOT NULL,
      #|  doc_type TEXT NOT NULL DEFAULT 'contract',
      #|  counterparty TEXT NOT NULL DEFAULT '',
      #|  amount REAL NOT NULL DEFAULT 0,
      #|  copies INTEGER NOT NULL DEFAULT 1,
      #|  stamp_method TEXT NOT NULL DEFAULT 'single',
      #|  project_id INTEGER,
      #|  project_name TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  expected_return_at TEXT NOT NULL DEFAULT '',
      #|  outing_location TEXT NOT NULL DEFAULT '',
      #|  companion_id INTEGER NOT NULL DEFAULT 0,
      #|  companion_name TEXT NOT NULL DEFAULT '',
      #|  companion_avatar TEXT NOT NULL DEFAULT '',
      #|  applicant_id INTEGER NOT NULL,
      #|  applicant_name TEXT NOT NULL,
      #|  applicant_avatar TEXT NOT NULL DEFAULT '',
      #|  department TEXT NOT NULL DEFAULT '',
      #|  approval_steps_json TEXT NOT NULL DEFAULT '[]',
      #|  current_step_index INTEGER NOT NULL DEFAULT 0,
      #|  current_approver_id INTEGER NOT NULL DEFAULT 0,
      #|  current_approver_name TEXT NOT NULL DEFAULT '',
      #|  draft_file_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  proof_file_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  require_proof INTEGER NOT NULL DEFAULT 1,
      #|  stamped_by_id INTEGER NOT NULL DEFAULT 0,
      #|  stamped_by_name TEXT NOT NULL DEFAULT '',
      #|  stamped_at TEXT NOT NULL DEFAULT '',
      #|  returned_at TEXT NOT NULL DEFAULT '',
      #|  return_condition TEXT NOT NULL DEFAULT '',
      #|  return_note TEXT NOT NULL DEFAULT '',
      #|  archived_at TEXT NOT NULL DEFAULT '',
      #|  reject_reason TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_requests_status ON seal_requests(status);
      #|CREATE INDEX IF NOT EXISTS idx_requests_mode ON seal_requests(mode);
      #|CREATE INDEX IF NOT EXISTS idx_requests_applicant ON seal_requests(applicant_id);
      #|CREATE UNIQUE INDEX IF NOT EXISTS idx_requests_usage_no_unique
      #|  ON seal_requests(usage_no) WHERE usage_no != '';
      #|
      #|CREATE TABLE IF NOT EXISTS seal_sequences (
      #|  year INTEGER PRIMARY KEY,
      #|  last_seq INTEGER NOT NULL DEFAULT 0,
      #|  last_req_seq INTEGER NOT NULL DEFAULT 0
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS seal_audit_logs (
      #|  id TEXT PRIMARY KEY,
      #|  request_id TEXT NOT NULL DEFAULT '',
      #|  usage_no TEXT NOT NULL DEFAULT '',
      #|  seal_id TEXT NOT NULL DEFAULT '',
      #|  seal_name TEXT NOT NULL DEFAULT '',
      #|  action TEXT NOT NULL,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  actor_avatar TEXT NOT NULL DEFAULT '',
      #|  detail TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_audit_request ON seal_audit_logs(request_id);
      #|CREATE INDEX IF NOT EXISTS idx_audit_created ON seal_audit_logs(created_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS uploaded_files (
      #|  id TEXT PRIMARY KEY,
      #|  request_id TEXT NOT NULL DEFAULT '',
      #|  kind TEXT NOT NULL DEFAULT 'draft',
      #|  original_name TEXT NOT NULL,
      #|  stored_name TEXT NOT NULL,
      #|  mime TEXT NOT NULL,
      #|  size_bytes INTEGER NOT NULL DEFAULT 0,
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_uploads_req ON uploaded_files(request_id);
      #|
      #|CREATE TABLE IF NOT EXISTS alert_logs (
      #|  id TEXT PRIMARY KEY,
      #|  request_id TEXT NOT NULL,
      #|  alert_date TEXT NOT NULL,
      #|  channel TEXT NOT NULL,
      #|  target_id INTEGER NOT NULL,
      #|  sent_at TEXT NOT NULL,
      #|  UNIQUE(request_id, alert_date, channel, target_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS sys_settings (
      #|  key TEXT PRIMARY KEY,
      #|  value TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
    ),
  )
  let store : Store = { conn, }
  if default_alert_dialog_id > 0 && store.get_setting("alert_settings") is None {
    let default_cfg : AlertSettings = {
      default_alert_dialog_id,
      default_alert_dialog_name: "法务行政告警群 #\{default_alert_dialog_id}",
      overdue_alert_enabled: true,
      notify_keeper_on_overdue: true,
      notify_borrower_on_overdue: true,
      notify_group_on_overdue: true,
      default_legal_approver_id: 0,
      default_legal_approver_name: "",
      default_legal_approver_avatar: "",
    }
    store.set_setting("alert_settings", default_cfg.to_json().stringify())
  }
  if !skip_seed {
    store.seed_if_empty()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::get_setting(self : Store, key : String) -> String? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM sys_settings WHERE key = ?1 LIMIT 1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, key)
  if (stmt.step() catch { _ => false }) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO sys_settings(key, value, updated_at) VALUES (?1, ?2, ?3)
      #|ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  bind_str(stmt, 3, now)
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("set_setting failed: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_bot_config(
  self : Store,
) -> BotConfig {
  match self.get_setting("bot_config") {
    None => { userid: None, token: "", name: DEFAULT_BOT_NAME }
    Some(raw) => {
      let parsed = @json.parse(raw) catch {
        _ => return { userid: None, token: "", name: DEFAULT_BOT_NAME }
      }
      match parsed {
        Object(m) =>
          {
            userid: json_opt_int(m, "userid"),
            token: json_str(m, "token", ""),
            name: json_str(m, "name", DEFAULT_BOT_NAME),
          }
        _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
      }
    }
  }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let obj : Map[String, Json] = Map([])
  match cfg.userid {
    Some(id) if id > 0 => obj["userid"] = Json::number(id.to_double())
    _ => obj["userid"] = Json::null()
  }
  obj["token"] = Json::string(cfg.token)
  obj["name"] = Json::string(cfg.name)
  self.set_setting("bot_config", Json::object(obj).stringify())
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let ids = self.get_known_admin_ids()
  if ids.contains(userid) {
    return
  }
  ids.push(userid)
  let arr = Json::array(ids.map(i => Json::number(i.to_double())))
  self.set_setting("known_admins", arr.stringify())
}

///|
pub fn Store::get_known_admin_ids(self : Store) -> Array[Int32] {
  let out : Array[Int32] = []
  match self.get_setting("known_admins") {
    None => out
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return out }
      if parsed is Array(items) {
        for it in items {
          if it is Number(n, ..) {
            let id = n.to_int()
            if id > 0 && !out.contains(id) {
              out.push(id)
            }
          }
        }
      }
      out
    }
  }
}

///|
pub fn Store::get_alert_settings(
  self : Store,
  fallback_dialog_id~ : Int32 = 0,
) -> AlertSettings {
  let def_name = if fallback_dialog_id > 0 {
    "法务行政告警群 #\{fallback_dialog_id}"
  } else {
    ""
  }
  let default_cfg : AlertSettings = {
    default_alert_dialog_id: fallback_dialog_id,
    default_alert_dialog_name: def_name,
    overdue_alert_enabled: true,
    notify_keeper_on_overdue: true,
    notify_borrower_on_overdue: true,
    notify_group_on_overdue: true,
    default_legal_approver_id: 0,
    default_legal_approver_name: "",
    default_legal_approver_avatar: "",
  }
  match self.get_setting("alert_settings") {
    None => default_cfg
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return default_cfg }
      match parsed {
        Object(m) => {
          let dlg_id = json_int(m, "defaultAlertDialogId", fallback_dialog_id)
          let dlg_name = json_str(m, "defaultAlertDialogName", "")
          {
            default_alert_dialog_id: dlg_id,
            default_alert_dialog_name: if dlg_name != "" {
              dlg_name
            } else if dlg_id > 0 {
              "法务行政告警群 #\{dlg_id}"
            } else {
              ""
            },
            overdue_alert_enabled: json_bool(m, "overdueAlertEnabled", true),
            notify_keeper_on_overdue: json_bool(m, "notifyKeeperOnOverdue", true),
            notify_borrower_on_overdue: json_bool(
              m,
              "notifyBorrowerOnOverdue",
              true,
            ),
            notify_group_on_overdue: json_bool(m, "notifyGroupOnOverdue", true),
            default_legal_approver_id: json_int(m, "defaultLegalApproverId", 0),
            default_legal_approver_name: json_str(
              m,
              "defaultLegalApproverName",
              "",
            ),
            default_legal_approver_avatar: json_str(
              m,
              "defaultLegalApproverAvatar",
              "",
            ),
          }
        }
        _ => default_cfg
      }
    }
  }
}

///|
pub fn Store::update_alert_settings(
  self : Store,
  body : Map[String, Json],
  fallback_dialog_id~ : Int32 = 0,
) -> AlertSettings raise @plugin_kit.ApiFail {
  let prev = self.get_alert_settings(fallback_dialog_id~)
  let dlg_id = if body.contains("defaultAlertDialogId") {
    json_int(body, "defaultAlertDialogId", 0)
  } else {
    prev.default_alert_dialog_id
  }
  let dlg_name = if body.contains("defaultAlertDialogName") {
    json_str(body, "defaultAlertDialogName", "")
  } else if dlg_id == 0 {
    ""
  } else {
    prev.default_alert_dialog_name
  }
  let next : AlertSettings = {
    default_alert_dialog_id: dlg_id,
    default_alert_dialog_name: dlg_name,
    overdue_alert_enabled: json_bool(
      body,
      "overdueAlertEnabled",
      prev.overdue_alert_enabled,
    ),
    notify_keeper_on_overdue: json_bool(
      body,
      "notifyKeeperOnOverdue",
      prev.notify_keeper_on_overdue,
    ),
    notify_borrower_on_overdue: json_bool(
      body,
      "notifyBorrowerOnOverdue",
      prev.notify_borrower_on_overdue,
    ),
    notify_group_on_overdue: json_bool(
      body,
      "notifyGroupOnOverdue",
      prev.notify_group_on_overdue,
    ),
    default_legal_approver_id: if body.contains("defaultLegalApproverId") {
      json_int(body, "defaultLegalApproverId", 0)
    } else {
      prev.default_legal_approver_id
    },
    default_legal_approver_name: if body.contains("defaultLegalApproverName") {
      json_str(body, "defaultLegalApproverName", "")
    } else {
      prev.default_legal_approver_name
    },
    default_legal_approver_avatar: if body.contains("defaultLegalApproverAvatar") {
      json_str(body, "defaultLegalApproverAvatar", "")
    } else {
      prev.default_legal_approver_avatar
    },
  }
  self.set_setting("alert_settings", next.to_json().stringify())
  next
}

///|
fn Store::insert_audit_internal(
  self : Store,
  id : String,
  request_id : String,
  usage_no : String,
  seal_id : String,
  seal_name : String,
  action : String,
  actor_id : Int32,
  actor_name : String,
  actor_avatar : String,
  detail : String,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO seal_audit_logs(
      #|  id, request_id, usage_no, seal_id, seal_name, action,
      #|  actor_id, actor_name, actor_avatar, detail, created_at
      #|) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, request_id)
  bind_str(stmt, 3, usage_no)
  bind_str(stmt, 4, seal_id)
  bind_str(stmt, 5, seal_name)
  bind_str(stmt, 6, action)
  bind_int(stmt, 7, actor_id)
  bind_str(stmt, 8, actor_name)
  bind_str(stmt, 9, actor_avatar)
  bind_str(stmt, 10, detail)
  bind_str(stmt, 11, created_at)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("insert_audit failed: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::append_audit(
  self : Store,
  id : String,
  request_id~ : String = "",
  usage_no~ : String = "",
  seal_id~ : String = "",
  seal_name~ : String = "",
  action : String,
  actor_id : Int32,
  actor_name : String,
  actor_avatar~ : String = "",
  detail~ : String,
) -> Unit raise @plugin_kit.ApiFail {
  self.insert_audit_internal(
    id,
    request_id,
    usage_no,
    seal_id,
    seal_name,
    action,
    actor_id,
    actor_name,
    actor_avatar,
    detail,
    @plugin_kit.now_iso(),
  )
}

///|
/// Idempotent first-startup demo data seeding:
/// 5 corporate seals (1 overdue outing), 5 full-lifecycle requests, and audit trail.
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.get_setting("seed_done") is Some("1") {
    return
  }
  let cnt_stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM seals")
  let mut seal_count : Int32 = 0
  if (cnt_stmt.step() catch { _ => false }) {
    seal_count = col_int(cnt_stmt, 0)
  }
  cnt_stmt.finalize() catch { _ => () }
  if seal_count > 0 {
    self.set_setting("seed_done", "1")
    return
  }

  let now_ms = @plugin_kit.now_ms()
  let year = current_prc_year(now_ms~)
  let t_5d = @plugin_kit.format_iso_ms(now_ms - 5L * 86_400_000L)
  let t_4d = @plugin_kit.format_iso_ms(now_ms - 4L * 86_400_000L)
  let t_3d = @plugin_kit.format_iso_ms(now_ms - 3L * 86_400_000L)
  let t_50h = @plugin_kit.format_iso_ms(now_ms - 50L * 3_600_000L)
  let t_48h = @plugin_kit.format_iso_ms(now_ms - 48L * 3_600_000L)
  let t_overdue_due = @plugin_kit.format_iso_ms(now_ms - 26L * 3_600_000L)
  let t_12h = @plugin_kit.format_iso_ms(now_ms - 12L * 3_600_000L)
  let t_6h = @plugin_kit.format_iso_ms(now_ms - 6L * 3_600_000L)
  let t_2h = @plugin_kit.format_iso_ms(now_ms - 2L * 3_600_000L)
  let t_now = @plugin_kit.format_iso_ms(now_ms)

  let req_no_1 = format_request_no(year, 1)
  let req_no_2 = format_request_no(year, 2)
  let req_no_3 = format_request_no(year, 3)
  let req_no_4 = format_request_no(year, 4)
  let req_no_5 = format_request_no(year, 5)
  let usage_no_1 = format_usage_no(year, 1)
  let usage_no_2 = format_usage_no(year, 2)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // 1. Insert 5 common enterprise seals
    let ins_seal = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO seals(
        #|  id, seal_code, name, seal_type, medium, entity_name,
        #|  keeper_id, keeper_name, keeper_avatar, status,
        #|  allow_outing, require_proof, location,
        #|  current_request_id, current_borrower_id, current_borrower_name, current_borrower_avatar,
        #|  checked_out_at, expected_return_at, disabled_reason, remark, created_at, updated_at
        #|) VALUES (
        #|  ?1, ?2, ?3, ?4, ?5, ?6,
        #|  ?7, ?8, ?9, ?10,
        #|  ?11, ?12, ?13,
        #|  ?14, ?15, ?16, ?17,
        #|  ?18, ?19, ?20, ?21, ?22, ?23
        #|)
      ),
    )
    defer (ins_seal.finalize() catch { _ => () })

    let insert_seed_seal = fn(
      id : String,
      code : String,
      name : String,
      stype : String,
      medium : String,
      entity : String,
      keeper_id : Int32,
      keeper_name : String,
      status : String,
      allow_outing : Bool,
      require_proof : Bool,
      location : String,
      cur_req : String,
      borrower_id : Int32,
      borrower_name : String,
      out_at : String,
      due_at : String,
      remark : String,
    ) raise @plugin_kit.ApiFail {
      ins_seal.reset() catch { _ => () }
      bind_str(ins_seal, 1, id)
      bind_str(ins_seal, 2, code)
      bind_str(ins_seal, 3, name)
      bind_str(ins_seal, 4, stype)
      bind_str(ins_seal, 5, medium)
      bind_str(ins_seal, 6, entity)
      bind_int(ins_seal, 7, keeper_id)
      bind_str(ins_seal, 8, keeper_name)
      bind_str(ins_seal, 9, "")
      bind_str(ins_seal, 10, status)
      bind_bool(ins_seal, 11, allow_outing)
      bind_bool(ins_seal, 12, require_proof)
      bind_str(ins_seal, 13, location)
      bind_str(ins_seal, 14, cur_req)
      bind_int(ins_seal, 15, borrower_id)
      bind_str(ins_seal, 16, borrower_name)
      bind_str(ins_seal, 17, "")
      bind_str(ins_seal, 18, out_at)
      bind_str(ins_seal, 19, due_at)
      bind_str(ins_seal, 20, "")
      bind_str(ins_seal, 21, remark)
      bind_str(ins_seal, 22, t_5d)
      bind_str(ins_seal, 23, t_now)
      let _ = ins_seal.step() catch {
        e => raise @plugin_kit.Internal("seed seal failed: \{@debug.to_string(e)}")
      }
    }

    insert_seed_seal(
      "seal-gz-001",
      "GZ-001",
      "星河科技有限公司公章",
      "company_seal",
      "physical",
      "星河科技有限公司",
      9001,
      "沈行政（印章主管）",
      "in_stock",
      true,
      true,
      "总部 12F 行政保险柜 A-01",
      "",
      0,
      "",
      "",
      "",
      "企业核心公章，严格执行审批与用印留底归档",
    )
    insert_seed_seal(
      "seal-ht-001",
      "HT-001",
      "星河科技有限公司合同专用章",
      "contract_seal",
      "physical",
      "星河科技有限公司",
      9001,
      "沈行政（印章主管）",
      "checked_out",
      true,
      true,
      "总部 12F 行政保险柜 A-02",
      "req-seed-002",
      9004,
      "林明远（华南销售总监）",
      t_48h,
      t_overdue_due,
      "对外签署销售、采购及战略合作协议专用",
    )
    insert_seed_seal(
      "seal-cw-001",
      "CW-001",
      "星河科技有限公司财务专用章",
      "finance_seal",
      "physical",
      "星河科技有限公司",
      9002,
      "周财务（资金经理）",
      "in_stock",
      false,
      true,
      "总部 12F 财务室双锁保险柜 F-01",
      "",
      0,
      "",
      "",
      "",
      "禁止外带，仅限财务室现场用印并强制留底",
    )
    insert_seed_seal(
      "seal-fr-001",
      "FR-001",
      "法定代表人名章（陈致远）",
      "legal_rep_seal",
      "physical",
      "星河科技有限公司",
      9001,
      "沈行政（印章主管）",
      "in_stock",
      true,
      true,
      "总部 12F 行政保险柜 A-03",
      "",
      0,
      "",
      "",
      "",
      "通常与公章或财务章组合使用",
    )
    insert_seed_seal(
      "seal-rs-001",
      "RS-001",
      "星河科技有限公司人事专用章",
      "hr_seal",
      "electronic",
      "星河科技有限公司",
      9003,
      "许人事（HRBP 主管）",
      "in_stock",
      false,
      false,
      "电子签章平台 / 人力资源中心",
      "",
      0,
      "",
      "",
      "",
      "在职证明、收入证明、劳动合同续签等常规人事文件专用",
    )

    // 2. Seed proof attachment metadata for archived request #1
    let ins_file = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO uploaded_files(
        #|  id, request_id, kind, original_name, stored_name, mime, size_bytes, uploaded_by, uploaded_by_name, created_at
        #|) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
      ),
    )
    defer (ins_file.finalize() catch { _ => () })
    bind_str(ins_file, 1, "file-seed-proof-001")
    bind_str(ins_file, 2, "req-seed-001")
    bind_str(ins_file, 3, "proof")
    bind_str(ins_file, 4, "年度云平台框架采购合同-盖章留底扫描件.pdf")
    bind_str(ins_file, 5, "")
    bind_str(ins_file, 6, "application/pdf")
    bind_int(ins_file, 7, 482310)
    bind_int(ins_file, 8, 9001)
    bind_str(ins_file, 9, "沈行政（印章主管）")
    bind_str(ins_file, 10, t_3d)
    let _ = ins_file.step() catch { _ => false }

    // 3. Seed 5 full-lifecycle requests
    let snap_gz : SealSnapshot = {
      id: "seal-gz-001",
      seal_code: "GZ-001",
      name: "星河科技有限公司公章",
      seal_type: "company_seal",
      medium: "physical",
      keeper_id: 9001,
      keeper_name: "沈行政（印章主管）",
      require_proof: true,
    }
    let snap_ht : SealSnapshot = {
      id: "seal-ht-001",
      seal_code: "HT-001",
      name: "星河科技有限公司合同专用章",
      seal_type: "contract_seal",
      medium: "physical",
      keeper_id: 9001,
      keeper_name: "沈行政（印章主管）",
      require_proof: true,
    }
    let snap_cw : SealSnapshot = {
      id: "seal-cw-001",
      seal_code: "CW-001",
      name: "星河科技有限公司财务专用章",
      seal_type: "finance_seal",
      medium: "physical",
      keeper_id: 9002,
      keeper_name: "周财务（资金经理）",
      require_proof: true,
    }
    let snap_fr : SealSnapshot = {
      id: "seal-fr-001",
      seal_code: "FR-001",
      name: "法定代表人名章（陈致远）",
      seal_type: "legal_rep_seal",
      medium: "physical",
      keeper_id: 9001,
      keeper_name: "沈行政（印章主管）",
      require_proof: true,
    }

    let ins_req = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO seal_requests(
        #|  id, request_no, usage_no, mode, status,
        #|  seal_ids_json, seals_snapshot_json,
        #|  doc_title, doc_type, counterparty, amount, copies, stamp_method,
        #|  project_id, project_name, reason,
        #|  expected_return_at, outing_location, companion_id, companion_name, companion_avatar,
        #|  applicant_id, applicant_name, applicant_avatar, department,
        #|  approval_steps_json, current_step_index, current_approver_id, current_approver_name,
        #|  draft_file_ids_json, proof_file_ids_json, require_proof,
        #|  stamped_by_id, stamped_by_name, stamped_at,
        #|  returned_at, return_condition, return_note, archived_at, reject_reason,
        #|  created_at, updated_at
        #|) VALUES (
        #|  ?1, ?2, ?3, ?4, ?5,
        #|  ?6, ?7,
        #|  ?8, ?9, ?10, ?11, ?12, ?13,
        #|  ?14, ?15, ?16,
        #|  ?17, ?18, ?19, ?20, ?21,
        #|  ?22, ?23, ?24, ?25,
        #|  ?26, ?27, ?28, ?29,
        #|  ?30, ?31, ?32,
        #|  ?33, ?34, ?35,
        #|  ?36, ?37, ?38, ?39, ?40,
        #|  ?41, ?42
        #|)
      ),
    )
    defer (ins_req.finalize() catch { _ => () })

    // Request 1: archived (公章 + 法人章)
    let steps_1 : Array[ApprovalStep] = [
      {
        step: 1,
        role_label: "部门负责人",
        approver_id: 9005,
        approver_name: "李采购（供应链总监）",
        approver_avatar: "",
        status: "approved",
        comment: "年度框架采购已过评标会，同意用印",
        acted_at: t_4d,
      },
      {
        step: 2,
        role_label: "法务/印章保管人",
        approver_id: 9001,
        approver_name: "沈行政（印章主管）",
        approver_avatar: "",
        status: "approved",
        comment: "条款经法务合规审定，准予现场盖章",
        acted_at: t_3d,
      },
    ]
    ins_req.reset() catch { _ => () }
    bind_str(ins_req, 1, "req-seed-001")
    bind_str(ins_req, 2, req_no_1)
    bind_str(ins_req, 3, usage_no_1)
    bind_str(ins_req, 4, "onsite")
    bind_str(ins_req, 5, "archived")
    bind_str(ins_req, 6, encode_str_array_json(["seal-gz-001", "seal-fr-001"]))
    bind_str(ins_req, 7, encode_seal_snapshots_json([snap_gz, snap_fr]))
    bind_str(ins_req, 8, "2026 年度云平台算力框架采购合同")
    bind_str(ins_req, 9, "contract")
    bind_str(ins_req, 10, "华东智算科技有限公司")
    bind_double(ins_req, 11, 1280000.0)
    bind_int(ins_req, 12, 4)
    bind_str(ins_req, 13, "both")
    bind_opt_int(ins_req, 14, None)
    bind_str(ins_req, 15, "")
    bind_str(ins_req, 16, "一式四份，首页签章页加盖公章与法人章，全本加盖骑缝章")
    bind_str(ins_req, 17, "")
    bind_str(ins_req, 18, "")
    bind_int(ins_req, 19, 0)
    bind_str(ins_req, 20, "")
    bind_str(ins_req, 21, "")
    bind_int(ins_req, 22, 9006)
    bind_str(ins_req, 23, "王晓晨（高级采购经理）")
    bind_str(ins_req, 24, "")
    bind_str(ins_req, 25, "供应链管理部")
    bind_str(ins_req, 26, encode_approval_steps_json(steps_1))
    bind_int(ins_req, 27, 2)
    bind_int(ins_req, 28, 0)
    bind_str(ins_req, 29, "")
    bind_str(ins_req, 30, "[]")
    bind_str(ins_req, 31, encode_str_array_json(["file-seed-proof-001"]))
    bind_bool(ins_req, 32, true)
    bind_int(ins_req, 33, 9001)
    bind_str(ins_req, 34, "沈行政（印章主管）")
    bind_str(ins_req, 35, t_3d)
    bind_str(ins_req, 36, "")
    bind_str(ins_req, 37, "")
    bind_str(ins_req, 38, "")
    bind_str(ins_req, 39, t_3d)
    bind_str(ins_req, 40, "")
    bind_str(ins_req, 41, t_4d)
    bind_str(ins_req, 42, t_3d)
    let _ = ins_req.step() catch {
      e => raise @plugin_kit.Internal("seed req 1 failed: \{@debug.to_string(e)}")
    }

    // Request 2: checked_out & OVERDUE 26h (合同专用章)
    let steps_2 : Array[ApprovalStep] = [
      {
        step: 1,
        role_label: "部门负责人",
        approver_id: 9007,
        approver_name: "高副总裁（销售中心）",
        approver_avatar: "",
        status: "approved",
        comment: "华南重点客户现场签约，同意携合同章外带",
        acted_at: t_50h,
      },
      {
        step: 2,
        role_label: "法务/印章保管人",
        approver_id: 9001,
        approver_name: "沈行政（印章主管）",
        approver_avatar: "",
        status: "approved",
        comment: "已指派法务同事赵敏同行监督，请务必按期归还",
        acted_at: t_48h,
      },
    ]
    ins_req.reset() catch { _ => () }
    bind_str(ins_req, 1, "req-seed-002")
    bind_str(ins_req, 2, req_no_2)
    bind_str(ins_req, 3, usage_no_2)
    bind_str(ins_req, 4, "outing")
    bind_str(ins_req, 5, "checked_out")
    bind_str(ins_req, 6, encode_str_array_json(["seal-ht-001"]))
    bind_str(ins_req, 7, encode_seal_snapshots_json([snap_ht]))
    bind_str(ins_req, 8, "华南数据中心二期总包协议现场签约")
    bind_str(ins_req, 9, "contract")
    bind_str(ins_req, 10, "深圳南科智云建设集团")
    bind_double(ins_req, 11, 3450000.0)
    bind_int(ins_req, 12, 6)
    bind_str(ins_req, 13, "both")
    bind_opt_int(ins_req, 14, None)
    bind_str(ins_req, 15, "")
    bind_str(ins_req, 16, "客户签约仪式现场签署正式总包协议及补充备忘录")
    bind_str(ins_req, 17, t_overdue_due)
    bind_str(ins_req, 18, "深圳市南山区科技园南区研发大楼 18F 会议室")
    bind_int(ins_req, 19, 9008)
    bind_str(ins_req, 20, "赵敏（高级法务专员）")
    bind_str(ins_req, 21, "")
    bind_int(ins_req, 22, 9004)
    bind_str(ins_req, 23, "林明远（华南销售总监）")
    bind_str(ins_req, 24, "")
    bind_str(ins_req, 25, "华南销售部")
    bind_str(ins_req, 26, encode_approval_steps_json(steps_2))
    bind_int(ins_req, 27, 2)
    bind_int(ins_req, 28, 0)
    bind_str(ins_req, 29, "")
    bind_str(ins_req, 30, "[]")
    bind_str(ins_req, 31, "[]")
    bind_bool(ins_req, 32, true)
    bind_int(ins_req, 33, 9001)
    bind_str(ins_req, 34, "沈行政（印章主管）")
    bind_str(ins_req, 35, t_48h)
    bind_str(ins_req, 36, "")
    bind_str(ins_req, 37, "")
    bind_str(ins_req, 38, "")
    bind_str(ins_req, 39, "")
    bind_str(ins_req, 40, "")
    bind_str(ins_req, 41, t_50h)
    bind_str(ins_req, 42, t_48h)
    let _ = ins_req.step() catch {
      e => raise @plugin_kit.Internal("seed req 2 failed: \{@debug.to_string(e)}")
    }

    // Request 3: approved (待盖章, 财务专用章)
    let steps_3 : Array[ApprovalStep] = [
      {
        step: 1,
        role_label: "部门负责人",
        approver_id: 9002,
        approver_name: "周财务（资金经理）",
        approver_avatar: "",
        status: "approved",
        comment: "银行授信及网银权限变更核对无误，同意现场用印",
        acted_at: t_6h,
      },
    ]
    ins_req.reset() catch { _ => () }
    bind_str(ins_req, 1, "req-seed-003")
    bind_str(ins_req, 2, req_no_3)
    bind_str(ins_req, 3, "")
    bind_str(ins_req, 4, "onsite")
    bind_str(ins_req, 5, "approved")
    bind_str(ins_req, 6, encode_str_array_json(["seal-cw-001"]))
    bind_str(ins_req, 7, encode_seal_snapshots_json([snap_cw]))
    bind_str(ins_req, 8, "招商银行对公账户网银 UKey 变更及综合授信资料")
    bind_str(ins_req, 9, "bank_tax")
    bind_str(ins_req, 10, "招商银行科技园支行")
    bind_double(ins_req, 11, 500000.0)
    bind_int(ins_req, 12, 2)
    bind_str(ins_req, 13, "single")
    bind_opt_int(ins_req, 14, None)
    bind_str(ins_req, 15, "")
    bind_str(ins_req, 16, "办理企业网银复核盾更换及流动资金授信续期备案")
    bind_str(ins_req, 17, "")
    bind_str(ins_req, 18, "")
    bind_int(ins_req, 19, 0)
    bind_str(ins_req, 20, "")
    bind_str(ins_req, 21, "")
    bind_int(ins_req, 22, 9009)
    bind_str(ins_req, 23, "吴出纳（资金专员）")
    bind_str(ins_req, 24, "")
    bind_str(ins_req, 25, "财务管理部")
    bind_str(ins_req, 26, encode_approval_steps_json(steps_3))
    bind_int(ins_req, 27, 1)
    bind_int(ins_req, 28, 0)
    bind_str(ins_req, 29, "")
    bind_str(ins_req, 30, "[]")
    bind_str(ins_req, 31, "[]")
    bind_bool(ins_req, 32, true)
    bind_int(ins_req, 33, 0)
    bind_str(ins_req, 34, "")
    bind_str(ins_req, 35, "")
    bind_str(ins_req, 36, "")
    bind_str(ins_req, 37, "")
    bind_str(ins_req, 38, "")
    bind_str(ins_req, 39, "")
    bind_str(ins_req, 40, "")
    bind_str(ins_req, 41, t_12h)
    bind_str(ins_req, 42, t_6h)
    let _ = ins_req.step() catch {
      e => raise @plugin_kit.Internal("seed req 3 failed: \{@debug.to_string(e)}")
    }

    // Request 4: pending (待审批, 公章)
    let steps_4 : Array[ApprovalStep] = [
      {
        step: 1,
        role_label: "部门负责人",
        approver_id: 9007,
        approver_name: "高副总裁（销售中心）",
        approver_avatar: "",
        status: "pending",
        comment: "",
        acted_at: "",
      },
      {
        step: 2,
        role_label: "法务/印章保管人",
        approver_id: 9001,
        approver_name: "沈行政（印章主管）",
        approver_avatar: "",
        status: "pending",
        comment: "",
        acted_at: "",
      },
    ]
    ins_req.reset() catch { _ => () }
    bind_str(ins_req, 1, "req-seed-004")
    bind_str(ins_req, 2, req_no_4)
    bind_str(ins_req, 3, "")
    bind_str(ins_req, 4, "onsite")
    bind_str(ins_req, 5, "pending")
    bind_str(ins_req, 6, encode_str_array_json(["seal-gz-001"]))
    bind_str(ins_req, 7, encode_seal_snapshots_json([snap_gz]))
    bind_str(ins_req, 8, "2026 年智慧园区安防一体化项目正式投标文件")
    bind_str(ins_req, 9, "bidding")
    bind_str(ins_req, 10, "杭州高新区智慧城市投资发展有限公司")
    bind_double(ins_req, 11, 2650000.0)
    bind_int(ins_req, 12, 5)
    bind_str(ins_req, 13, "both")
    bind_opt_int(ins_req, 14, None)
    bind_str(ins_req, 15, "")
    bind_str(ins_req, 16, "正本 1 份副本 4 份，需加盖公章及骑缝章，截标时间明日 09:30")
    bind_str(ins_req, 17, "")
    bind_str(ins_req, 18, "")
    bind_int(ins_req, 19, 0)
    bind_str(ins_req, 20, "")
    bind_str(ins_req, 21, "")
    bind_int(ins_req, 22, 9010)
    bind_str(ins_req, 23, "陈思远（解决方案经理）")
    bind_str(ins_req, 24, "")
    bind_str(ins_req, 25, "售前方案部")
    bind_str(ins_req, 26, encode_approval_steps_json(steps_4))
    bind_int(ins_req, 27, 0)
    bind_int(ins_req, 28, 9007)
    bind_str(ins_req, 29, "高副总裁（销售中心）")
    bind_str(ins_req, 30, "[]")
    bind_str(ins_req, 31, "[]")
    bind_bool(ins_req, 32, true)
    bind_int(ins_req, 33, 0)
    bind_str(ins_req, 34, "")
    bind_str(ins_req, 35, "")
    bind_str(ins_req, 36, "")
    bind_str(ins_req, 37, "")
    bind_str(ins_req, 38, "")
    bind_str(ins_req, 39, "")
    bind_str(ins_req, 40, "")
    bind_str(ins_req, 41, t_2h)
    bind_str(ins_req, 42, t_2h)
    let _ = ins_req.step() catch {
      e => raise @plugin_kit.Internal("seed req 4 failed: \{@debug.to_string(e)}")
    }

    // Request 5: rejected (已驳回)
    let steps_5 : Array[ApprovalStep] = [
      {
        step: 1,
        role_label: "法务/印章保管人",
        approver_id: 9008,
        approver_name: "赵敏（高级法务专员）",
        approver_avatar: "",
        status: "rejected",
        comment: "严禁对空白授权委托书盖章，请补充完整被授权人信息、授权事项及有效期后重新提交",
        acted_at: t_12h,
      },
    ]
    ins_req.reset() catch { _ => () }
    bind_str(ins_req, 1, "req-seed-005")
    bind_str(ins_req, 2, req_no_5)
    bind_str(ins_req, 3, "")
    bind_str(ins_req, 4, "onsite")
    bind_str(ins_req, 5, "rejected")
    bind_str(ins_req, 6, encode_str_array_json(["seal-gz-001"]))
    bind_str(ins_req, 7, encode_seal_snapshots_json([snap_gz]))
    bind_str(ins_req, 8, "渠道代理授权委托书（空白模板）")
    bind_str(ins_req, 9, "other")
    bind_str(ins_req, 10, "待定渠道商")
    bind_double(ins_req, 11, 0.0)
    bind_int(ins_req, 12, 2)
    bind_str(ins_req, 13, "single")
    bind_opt_int(ins_req, 14, None)
    bind_str(ins_req, 15, "")
    bind_str(ins_req, 16, "提前加盖公章带往渠道大会备用")
    bind_str(ins_req, 17, "")
    bind_str(ins_req, 18, "")
    bind_int(ins_req, 19, 0)
    bind_str(ins_req, 20, "")
    bind_str(ins_req, 21, "")
    bind_int(ins_req, 22, 9011)
    bind_str(ins_req, 23, "孙渠道（渠道经理）")
    bind_str(ins_req, 24, "")
    bind_str(ins_req, 25, "渠道合作部")
    bind_str(ins_req, 26, encode_approval_steps_json(steps_5))
    bind_int(ins_req, 27, 0)
    bind_int(ins_req, 28, 0)
    bind_str(ins_req, 29, "")
    bind_str(ins_req, 30, "[]")
    bind_str(ins_req, 31, "[]")
    bind_bool(ins_req, 32, true)
    bind_int(ins_req, 33, 0)
    bind_str(ins_req, 34, "")
    bind_str(ins_req, 35, "")
    bind_str(ins_req, 36, "")
    bind_str(ins_req, 37, "")
    bind_str(ins_req, 38, "")
    bind_str(ins_req, 39, "")
    bind_str(
      ins_req,
      40,
      "严禁对空白授权委托书盖章，请补充完整被授权人信息、授权事项及有效期后重新提交",
    )
    bind_str(ins_req, 41, t_3d)
    bind_str(ins_req, 42, t_12h)
    let _ = ins_req.step() catch {
      e => raise @plugin_kit.Internal("seed req 5 failed: \{@debug.to_string(e)}")
    }

    // 4. Initialize annual sequence counter so next stamping starts at SEAL-YYYY-0003 & REQ-YYYY-0006
    let ins_seq = prepare_stmt(
      self.conn,
      "INSERT OR REPLACE INTO seal_sequences(year, last_seq, last_req_seq) VALUES (?1, ?2, ?3)",
    )
    defer (ins_seq.finalize() catch { _ => () })
    bind_int(ins_seq, 1, year)
    bind_int(ins_seq, 2, 2)
    bind_int(ins_seq, 3, 5)
    let _ = ins_seq.step() catch { _ => false }

    // 5. Seed immutable audit logs
    self.insert_audit_internal(
      "aud-seed-001",
      "req-seed-001",
      usage_no_1,
      "seal-gz-001",
      "星河科技有限公司公章",
      "stamped",
      9001,
      "沈行政（印章主管）",
      "",
      "确认现场用印并生成防伪用印编号 \{usage_no_1}（公章 + 法人章，4 份，单页+骑缝）",
      t_3d,
    )
    self.insert_audit_internal(
      "aud-seed-002",
      "req-seed-001",
      usage_no_1,
      "seal-gz-001",
      "星河科技有限公司公章",
      "archived",
      9001,
      "沈行政（印章主管）",
      "",
      "已上传盖章后扫描件《年度云平台框架采购合同-盖章留底扫描件.pdf》，完成留底归档",
      t_3d,
    )
    self.insert_audit_internal(
      "aud-seed-003",
      "req-seed-002",
      usage_no_2,
      "seal-ht-001",
      "星河科技有限公司合同专用章",
      "checked_out",
      9001,
      "沈行政（印章主管）",
      "",
      "确认外带借出并生成防伪用印编号 \{usage_no_2}，借用人：林明远，同行监督人：赵敏",
      t_48h,
    )
    self.insert_audit_internal(
      "aud-seed-004",
      "req-seed-003",
      "",
      "seal-cw-001",
      "星河科技有限公司财务专用章",
      "request_approved",
      9002,
      "周财务（资金经理）",
      "",
      "审批通过《招商银行对公账户网银 UKey 变更及综合授信资料》，待保管人确认现场用印",
      t_6h,
    )
    self.insert_audit_internal(
      "aud-seed-005",
      "req-seed-004",
      "",
      "seal-gz-001",
      "星河科技有限公司公章",
      "request_created",
      9010,
      "陈思远（解决方案经理）",
      "",
      "提交现场用印申请《2026 年智慧园区安防一体化项目正式投标文件》（5 份，涉及金额 ¥2,650,000）",
      t_2h,
    )
    self.insert_audit_internal(
      "aud-seed-006",
      "req-seed-005",
      "",
      "seal-gz-001",
      "星河科技有限公司公章",
      "request_rejected",
      9008,
      "赵敏（高级法务专员）",
      "",
      "驳回《渠道代理授权委托书（空白模板）》：严禁对空白授权委托书盖章",
      t_12h,
    )

    self.set_setting("seed_done", "1")
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
fn Store::next_request_no_tx(
  self : Store,
  year : Int32,
) -> String raise @plugin_kit.ApiFail {
  let ins = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO seal_sequences(year, last_seq, last_req_seq) VALUES (?1, 0, 0)",
  )
  defer (ins.finalize() catch { _ => () })
  bind_int(ins, 1, year)
  let _ = ins.step() catch {
    e => raise @plugin_kit.Internal("seq init failed: \{@debug.to_string(e)}")
  }

  let upd = prepare_stmt(
    self.conn,
    "UPDATE seal_sequences SET last_req_seq = last_req_seq + 1 WHERE year = ?1",
  )
  defer (upd.finalize() catch { _ => () })
  bind_int(upd, 1, year)
  let _ = upd.step() catch {
    e => raise @plugin_kit.Internal("seq bump failed: \{@debug.to_string(e)}")
  }

  let sel = prepare_stmt(
    self.conn,
    "SELECT last_req_seq FROM seal_sequences WHERE year = ?1",
  )
  defer (sel.finalize() catch { _ => () })
  bind_int(sel, 1, year)
  let seq = if (sel.step() catch { _ => false }) { col_int(sel, 0) } else { 1 }
  format_request_no(year, seq)
}

///|
fn Store::next_usage_no_tx(
  self : Store,
  year : Int32,
) -> String raise @plugin_kit.ApiFail {
  let ins = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO seal_sequences(year, last_seq, last_req_seq) VALUES (?1, 0, 0)",
  )
  defer (ins.finalize() catch { _ => () })
  bind_int(ins, 1, year)
  let _ = ins.step() catch {
    e => raise @plugin_kit.Internal("usage seq init failed: \{@debug.to_string(e)}")
  }

  let upd = prepare_stmt(
    self.conn,
    "UPDATE seal_sequences SET last_seq = last_seq + 1 WHERE year = ?1",
  )
  defer (upd.finalize() catch { _ => () })
  bind_int(upd, 1, year)
  let _ = upd.step() catch {
    e => raise @plugin_kit.Internal("usage seq bump failed: \{@debug.to_string(e)}")
  }

  let sel = prepare_stmt(
    self.conn,
    "SELECT last_seq FROM seal_sequences WHERE year = ?1",
  )
  defer (sel.finalize() catch { _ => () })
  bind_int(sel, 1, year)
  let seq = if (sel.step() catch { _ => false }) { col_int(sel, 0) } else { 1 }
  format_usage_no(year, seq)
}

///|
fn Store::compute_seal_usage_counts(
  self : Store,
) -> (Map[String, Int32], Map[String, Int32]) {
  let usage_map : Map[String, Int32] = Map([])
  let outing_map : Map[String, Int32] = Map([])
  let stmt = prepare_stmt(
    self.conn,
    "SELECT seal_ids_json, mode, status, usage_no FROM seal_requests WHERE status != 'rejected'",
  ) catch {
    _ => return (usage_map, outing_map)
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let seal_ids = parse_str_array_json(col_str(stmt, 0))
    let mode = col_str(stmt, 1)
    let status = col_str(stmt, 2)
    let usage_no = col_str(stmt, 3)
    let counted = usage_no != "" ||
      status == "stamped" ||
      status == "checked_out" ||
      status == "archived"
    if counted {
      for sid in seal_ids {
        let prev = match usage_map.get(sid) {
          Some(n) => n
          None => 0
        }
        usage_map[sid] = prev + 1
        if mode == "outing" {
          let prev_out = match outing_map.get(sid) {
            Some(n) => n
            None => 0
          }
          outing_map[sid] = prev_out + 1
        }
      }
    }
  }
  (usage_map, outing_map)
}

///|
fn row_to_seal(
  stmt : @sqlite3.Statement,
  usage_map : Map[String, Int32],
  outing_map : Map[String, Int32],
  now_ms : Int64,
) -> SealRecord {
  let id = col_str(stmt, 0)
  let status = col_str(stmt, 9)
  let checked_out_at = col_str(stmt, 17)
  let expected_return_at = col_str(stmt, 18)
  let (is_overdue, overdue_hours, _) = compute_outing_metrics(
    status,
    checked_out_at,
    expected_return_at,
    now_ms~,
  )
  let usage_count = match usage_map.get(id) {
    Some(n) => n
    None => 0
  }
  let outing_count = match outing_map.get(id) {
    Some(n) => n
    None => 0
  }
  {
    id,
    seal_code: col_str(stmt, 1),
    name: col_str(stmt, 2),
    seal_type: col_str(stmt, 3),
    medium: col_str(stmt, 4),
    entity_name: col_str(stmt, 5),
    keeper_id: col_int(stmt, 6),
    keeper_name: col_str(stmt, 7),
    keeper_avatar: col_str(stmt, 8),
    status,
    allow_outing: col_int(stmt, 10) != 0,
    require_proof: col_int(stmt, 11) != 0,
    location: col_str(stmt, 12),
    current_request_id: col_str(stmt, 13),
    current_borrower_id: col_int(stmt, 14),
    current_borrower_name: col_str(stmt, 15),
    current_borrower_avatar: col_str(stmt, 16),
    checked_out_at,
    expected_return_at,
    disabled_reason: col_str(stmt, 19),
    remark: col_str(stmt, 20),
    usage_count,
    outing_count,
    is_overdue,
    overdue_hours,
    created_at: col_str(stmt, 21),
    updated_at: col_str(stmt, 22),
  }
}

///|
pub fn Store::list_seals(
  self : Store,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Array[SealRecord] raise @plugin_kit.ApiFail {
  let (usage_map, outing_map) = self.compute_seal_usage_counts()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  id, seal_code, name, seal_type, medium, entity_name,
      #|  keeper_id, keeper_name, keeper_avatar, status,
      #|  allow_outing, require_proof, location,
      #|  current_request_id, current_borrower_id, current_borrower_name, current_borrower_avatar,
      #|  checked_out_at, expected_return_at, disabled_reason, remark, created_at, updated_at
      #|FROM seals
      #|ORDER BY
      #|  CASE status WHEN 'checked_out' THEN 0 WHEN 'in_stock' THEN 1 ELSE 2 END,
      #|  seal_code ASC
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  let out : Array[SealRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(row_to_seal(stmt, usage_map, outing_map, now_ms))
  }
  out
}

///|
pub fn Store::get_seal_by_id(
  self : Store,
  id : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> SealRecord? raise @plugin_kit.ApiFail {
  let (usage_map, outing_map) = self.compute_seal_usage_counts()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  id, seal_code, name, seal_type, medium, entity_name,
      #|  keeper_id, keeper_name, keeper_avatar, status,
      #|  allow_outing, require_proof, location,
      #|  current_request_id, current_borrower_id, current_borrower_name, current_borrower_avatar,
      #|  checked_out_at, expected_return_at, disabled_reason, remark, created_at, updated_at
      #|FROM seals WHERE id = ?1 LIMIT 1
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  if (stmt.step() catch { _ => false }) {
    Some(row_to_seal(stmt, usage_map, outing_map, now_ms))
  } else {
    None
  }
}

///|
pub fn Store::is_keeper_of_any_seal(self : Store, userid : Int32) -> Bool {
  if userid <= 0 {
    return false
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM seals WHERE keeper_id = ?1 LIMIT 1",
  ) catch {
    _ => return false
  }
  defer (stmt.finalize() catch { _ => () })
  bind_int(stmt, 1, userid)
  stmt.step() catch { _ => false }
}

///|
pub fn Store::create_seal(
  self : Store,
  id : String,
  audit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> SealRecord raise @plugin_kit.ApiFail {
  let seal_code = json_str(body, "sealCode", "").trim().to_owned().to_upper()
  let name = json_str(body, "name", "").trim().to_owned()
  let entity_name = json_str(body, "entityName", "").trim().to_owned()
  if seal_code == "" {
    raise @plugin_kit.BadRequest("MISSING_SEAL_CODE", "请填写印章编号")
  }
  if name == "" {
    raise @plugin_kit.BadRequest("MISSING_SEAL_NAME", "请填写印章名称")
  }
  if entity_name == "" {
    raise @plugin_kit.BadRequest("MISSING_ENTITY_NAME", "请填写所属主体/公司名称")
  }
  let seal_type = normalize_seal_type(json_str(body, "sealType", "company_seal"))
  let medium = normalize_seal_medium(json_str(body, "medium", "physical"))
  let keeper_id = json_int(body, "keeperId", actor.userid)
  let keeper_name = {
    let n = json_str(body, "keeperName", "").trim().to_owned()
    if n == "" {
      actor.nickname
    } else {
      n
    }
  }
  let keeper_avatar = json_str(body, "keeperAvatar", "")
  let allow_outing = if medium == "electronic" {
    false
  } else {
    json_bool(body, "allowOuting", true)
  }
  let require_proof = json_bool(body, "requireProof", true)
  let location = json_str(body, "location", "").trim().to_owned()
  let remark = json_str(body, "remark", "").trim().to_owned()
  let now = @plugin_kit.now_iso()

  // Check duplicate seal_code
  let dup = prepare_stmt(
    self.conn,
    "SELECT 1 FROM seals WHERE seal_code = ?1 LIMIT 1",
  )
  defer (dup.finalize() catch { _ => () })
  bind_str(dup, 1, seal_code)
  if (dup.step() catch { _ => false }) {
    raise @plugin_kit.Conflict(
      "SEAL_CODE_EXISTS",
      "印章编号「\{seal_code}」已存在，请更换编号",
    )
  }

  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO seals(
      #|  id, seal_code, name, seal_type, medium, entity_name,
      #|  keeper_id, keeper_name, keeper_avatar, status,
      #|  allow_outing, require_proof, location, remark, created_at, updated_at
      #|) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'in_stock', ?10, ?11, ?12, ?13, ?14, ?15)
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, seal_code)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, seal_type)
  bind_str(stmt, 5, medium)
  bind_str(stmt, 6, entity_name)
  bind_int(stmt, 7, keeper_id)
  bind_str(stmt, 8, keeper_name)
  bind_str(stmt, 9, keeper_avatar)
  bind_bool(stmt, 10, allow_outing)
  bind_bool(stmt, 11, require_proof)
  bind_str(stmt, 12, location)
  bind_str(stmt, 13, remark)
  bind_str(stmt, 14, now)
  bind_str(stmt, 15, now)
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_seal failed: \{@debug.to_string(e)}")
  }

  self.insert_audit_internal(
    audit_id,
    "",
    "",
    id,
    name,
    "seal_created",
    actor.userid,
    actor.nickname,
    actor.avatar,
    "登记印章档案「\{name}」（编号 \{seal_code}，保管人：\{keeper_name}）",
    now,
  )

  match self.get_seal_by_id(id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("Created seal could not be reloaded")
  }
}

///|
pub fn Store::update_seal(
  self : Store,
  id : String,
  audit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> SealRecord raise @plugin_kit.ApiFail {
  let prev = match self.get_seal_by_id(id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("印章档案不存在")
  }
  let seal_code = {
    let c = json_str(body, "sealCode", prev.seal_code).trim().to_owned().to_upper()
    if c == "" { prev.seal_code } else { c }
  }
  let name = {
    let n = json_str(body, "name", prev.name).trim().to_owned()
    if n == "" { prev.name } else { n }
  }
  let entity_name = {
    let e = json_str(body, "entityName", prev.entity_name).trim().to_owned()
    if e == "" { prev.entity_name } else { e }
  }
  let seal_type = normalize_seal_type(
    json_str(body, "sealType", prev.seal_type),
  )
  let medium = normalize_seal_medium(json_str(body, "medium", prev.medium))
  let keeper_id = json_int(body, "keeperId", prev.keeper_id)
  let keeper_name = {
    let n = json_str(body, "keeperName", prev.keeper_name).trim().to_owned()
    if n == "" { prev.keeper_name } else { n }
  }
  let keeper_avatar = json_str(body, "keeperAvatar", prev.keeper_avatar)
  let allow_outing = if medium == "electronic" {
    false
  } else {
    json_bool(body, "allowOuting", prev.allow_outing)
  }
  let require_proof = json_bool(body, "requireProof", prev.require_proof)
  let location = json_str(body, "location", prev.location).trim().to_owned()
  let remark = json_str(body, "remark", prev.remark).trim().to_owned()
  let now = @plugin_kit.now_iso()

  if seal_code != prev.seal_code {
    let dup = prepare_stmt(
      self.conn,
      "SELECT 1 FROM seals WHERE seal_code = ?1 AND id != ?2 LIMIT 1",
    )
    defer (dup.finalize() catch { _ => () })
    bind_str(dup, 1, seal_code)
    bind_str(dup, 2, id)
    if (dup.step() catch { _ => false }) {
      raise @plugin_kit.Conflict(
        "SEAL_CODE_EXISTS",
        "印章编号「\{seal_code}」已被其他印章占用",
      )
    }
  }

  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE seals SET
      #|  seal_code = ?1, name = ?2, seal_type = ?3, medium = ?4, entity_name = ?5,
      #|  keeper_id = ?6, keeper_name = ?7, keeper_avatar = ?8,
      #|  allow_outing = ?9, require_proof = ?10, location = ?11, remark = ?12,
      #|  updated_at = ?13
      #|WHERE id = ?14
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, seal_code)
  bind_str(stmt, 2, name)
  bind_str(stmt, 3, seal_type)
  bind_str(stmt, 4, medium)
  bind_str(stmt, 5, entity_name)
  bind_int(stmt, 6, keeper_id)
  bind_str(stmt, 7, keeper_name)
  bind_str(stmt, 8, keeper_avatar)
  bind_bool(stmt, 9, allow_outing)
  bind_bool(stmt, 10, require_proof)
  bind_str(stmt, 11, location)
  bind_str(stmt, 12, remark)
  bind_str(stmt, 13, now)
  bind_str(stmt, 14, id)
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_seal failed: \{@debug.to_string(e)}")
  }

  self.insert_audit_internal(
    audit_id,
    "",
    "",
    id,
    name,
    "seal_updated",
    actor.userid,
    actor.nickname,
    actor.avatar,
    "更新印章档案「\{name}」（保管人：\{keeper_name}，允许外带：\{if allow_outing { "是" } else { "否" }}，强制留底：\{if require_proof { "是" } else { "否" }}）",
    now,
  )

  match self.get_seal_by_id(id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("Updated seal could not be reloaded")
  }
}

///|
pub fn Store::set_seal_status(
  self : Store,
  id : String,
  audit_id : String,
  target_status : String,
  reason : String,
  actor : AuthUser,
) -> SealRecord raise @plugin_kit.ApiFail {
  let prev = match self.get_seal_by_id(id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("印章档案不存在")
  }
  if !actor.is_admin && prev.keeper_id != actor.userid {
    raise @plugin_kit.Forbidden("仅印章管理员或该印章保管人可变更印章启停状态")
  }
  let next_status = if target_status == "disabled" {
    "disabled"
  } else {
    "in_stock"
  }
  let trimmed_reason = reason.trim().to_owned()
  if next_status == "disabled" && trimmed_reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "停用/挂失印章必须填写原因")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE seals SET
      #|  status = ?1,
      #|  disabled_reason = ?2,
      #|  updated_at = ?3
      #|WHERE id = ?4
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, next_status)
  bind_str(stmt, 2, if next_status == "disabled" { trimmed_reason } else { "" })
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, id)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("set_seal_status failed: \{@debug.to_string(e)}")
  }

  let (action, detail) = if next_status == "disabled" {
    (
      "seal_disabled",
      "挂失/停用印章「\{prev.name}」（\{prev.seal_code}），原因：\{trimmed_reason}",
    )
  } else {
    (
      "seal_enabled",
      "恢复启用印章「\{prev.name}」（\{prev.seal_code}）回到在库状态",
    )
  }
  self.insert_audit_internal(
    audit_id,
    "",
    "",
    id,
    prev.name,
    action,
    actor.userid,
    actor.nickname,
    actor.avatar,
    detail,
    now,
  )

  match self.get_seal_by_id(id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("Seal not found after status update")
  }
}

///|
pub fn Store::get_uploaded_files_by_ids(
  self : Store,
  ids : Array[String],
) -> Array[UploadedFileRecord] {
  let out : Array[UploadedFileRecord] = []
  if ids.length() == 0 {
    return out
  }
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, request_id, kind, original_name, stored_name, mime, size_bytes, uploaded_by, uploaded_by_name, created_at
      #|FROM uploaded_files WHERE id = ?1 LIMIT 1
    ),
  ) catch {
    _ => return out
  }
  defer (stmt.finalize() catch { _ => () })
  for fid in ids {
    stmt.reset() catch { _ => () }
    bind_str(stmt, 1, fid)
    if (stmt.step() catch { _ => false }) {
      out.push({
        id: col_str(stmt, 0),
        request_id: col_str(stmt, 1),
        kind: col_str(stmt, 2),
        original_name: col_str(stmt, 3),
        stored_name: col_str(stmt, 4),
        mime: col_str(stmt, 5),
        size_bytes: col_int(stmt, 6),
        uploaded_by: col_int(stmt, 7),
        uploaded_by_name: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  }
  out
}

///|
pub fn Store::get_uploaded_file(
  self : Store,
  id : String,
) -> UploadedFileRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT id, request_id, kind, original_name, stored_name, mime, size_bytes, uploaded_by, uploaded_by_name, created_at
      #|FROM uploaded_files WHERE id = ?1 LIMIT 1
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      request_id: col_str(stmt, 1),
      kind: col_str(stmt, 2),
      original_name: col_str(stmt, 3),
      stored_name: col_str(stmt, 4),
      mime: col_str(stmt, 5),
      size_bytes: col_int(stmt, 6),
      uploaded_by: col_int(stmt, 7),
      uploaded_by_name: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
    })
  } else {
    None
  }
}

///|
pub fn Store::insert_uploaded_file(
  self : Store,
  rec : UploadedFileRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO uploaded_files(
      #|  id, request_id, kind, original_name, stored_name, mime, size_bytes, uploaded_by, uploaded_by_name, created_at
      #|) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, rec.id)
  bind_str(stmt, 2, rec.request_id)
  bind_str(stmt, 3, rec.kind)
  bind_str(stmt, 4, rec.original_name)
  bind_str(stmt, 5, rec.stored_name)
  bind_str(stmt, 6, rec.mime)
  bind_int(stmt, 7, rec.size_bytes)
  bind_int(stmt, 8, rec.uploaded_by)
  bind_str(stmt, 9, rec.uploaded_by_name)
  bind_str(stmt, 10, rec.created_at)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_uploaded_file failed: \{@debug.to_string(e)}",
      )
  }
}

///|
fn Store::row_to_request(
  self : Store,
  stmt : @sqlite3.Statement,
  now_ms : Int64,
  include_files~ : Bool = true,
) -> SealRequestRecord {
  let status = col_str(stmt, 4)
  let draft_ids = parse_str_array_json(col_str(stmt, 29))
  let proof_ids = parse_str_array_json(col_str(stmt, 30))
  let stamped_at = col_str(stmt, 34)
  let expected_return_at = col_str(stmt, 16)
  let (is_overdue, overdue_hours, borrowed_hours) = compute_outing_metrics(
    status,
    stamped_at,
    expected_return_at,
    now_ms~,
  )
  {
    id: col_str(stmt, 0),
    request_no: col_str(stmt, 1),
    usage_no: col_str(stmt, 2),
    mode: col_str(stmt, 3),
    status,
    seal_ids: parse_str_array_json(col_str(stmt, 5)),
    seals: parse_seal_snapshots_json(col_str(stmt, 6)),
    doc_title: col_str(stmt, 7),
    doc_type: col_str(stmt, 8),
    counterparty: col_str(stmt, 9),
    amount: col_double(stmt, 10),
    copies: col_int(stmt, 11),
    stamp_method: col_str(stmt, 12),
    project_id: col_opt_int(stmt, 13),
    project_name: col_str(stmt, 14),
    reason: col_str(stmt, 15),
    expected_return_at,
    outing_location: col_str(stmt, 17),
    companion_id: col_int(stmt, 18),
    companion_name: col_str(stmt, 19),
    companion_avatar: col_str(stmt, 20),
    applicant_id: col_int(stmt, 21),
    applicant_name: col_str(stmt, 22),
    applicant_avatar: col_str(stmt, 23),
    department: col_str(stmt, 24),
    approval_steps: parse_approval_steps_json(col_str(stmt, 25)),
    current_step_index: col_int(stmt, 26),
    current_approver_id: col_int(stmt, 27),
    current_approver_name: col_str(stmt, 28),
    draft_file_ids: draft_ids,
    proof_file_ids: proof_ids,
    draft_files: if include_files {
      self.get_uploaded_files_by_ids(draft_ids)
    } else {
      []
    },
    proof_files: if include_files {
      self.get_uploaded_files_by_ids(proof_ids)
    } else {
      []
    },
    require_proof: col_int(stmt, 31) != 0,
    stamped_by_id: col_int(stmt, 32),
    stamped_by_name: col_str(stmt, 33),
    stamped_at,
    returned_at: col_str(stmt, 35),
    return_condition: col_str(stmt, 36),
    return_note: col_str(stmt, 37),
    archived_at: col_str(stmt, 38),
    reject_reason: col_str(stmt, 39),
    is_overdue,
    overdue_hours,
    borrowed_hours,
    created_at: col_str(stmt, 40),
    updated_at: col_str(stmt, 41),
  }
}

///|
const REQ_SELECT_COLS : String =
  #|SELECT
  #|  id, request_no, usage_no, mode, status,
  #|  seal_ids_json, seals_snapshot_json,
  #|  doc_title, doc_type, counterparty, amount, copies, stamp_method,
  #|  project_id, project_name, reason,
  #|  expected_return_at, outing_location, companion_id, companion_name, companion_avatar,
  #|  applicant_id, applicant_name, applicant_avatar, department,
  #|  approval_steps_json, current_step_index, current_approver_id, current_approver_name,
  #|  draft_file_ids_json, proof_file_ids_json, require_proof,
  #|  stamped_by_id, stamped_by_name, stamped_at,
  #|  returned_at, return_condition, return_note, archived_at, reject_reason,
  #|  created_at, updated_at
  #|FROM seal_requests

///|
pub fn Store::get_request_by_id(
  self : Store,
  id : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> SealRequestRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, REQ_SELECT_COLS + " WHERE id = ?1 LIMIT 1")
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  if (stmt.step() catch { _ => false }) {
    Some(self.row_to_request(stmt, now_ms, include_files=true))
  } else {
    None
  }
}

///|
pub fn Store::user_can_view_request(
  self : Store,
  req : SealRequestRecord,
  user : AuthUser,
) -> Bool {
  if user.is_admin || self.is_keeper_of_any_seal(user.userid) {
    return true
  }
  if req.applicant_id == user.userid ||
    req.companion_id == user.userid ||
    req.current_approver_id == user.userid {
    return true
  }
  for st in req.approval_steps {
    if st.approver_id == user.userid {
      return true
    }
  }
  for s in req.seals {
    if s.keeper_id == user.userid {
      return true
    }
  }
  // Demo seeded records (applicant_id >= 9000) remain visible for onboarding showcase
  if req.id.has_prefix("req-seed-") {
    return true
  }
  false
}

///|
pub fn Store::list_visible_requests(
  self : Store,
  user : AuthUser,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Array[SealRequestRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    REQ_SELECT_COLS + " ORDER BY updated_at DESC, created_at DESC",
  )
  defer (stmt.finalize() catch { _ => () })
  let visible : Array[SealRequestRecord] = []
  while (stmt.step() catch { _ => false }) {
    let r = self.row_to_request(stmt, now_ms, include_files=false)
    if self.user_can_view_request(r, user) {
      visible.push(r)
    }
  }
  visible
}

///|
pub fn Store::list_requests(
  self : Store,
  user : AuthUser,
  scope~ : String = "all",
  status~ : String = "all",
  mode~ : String = "all",
  doc_type~ : String = "all",
  keyword~ : String = "",
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Array[SealRequestRecord], DashboardKpi) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    REQ_SELECT_COLS + " ORDER BY created_at DESC",
  )
  defer (stmt.finalize() catch { _ => () })
  let visible : Array[SealRequestRecord] = []
  while (stmt.step() catch { _ => false }) {
    let r = self.row_to_request(stmt, now_ms, include_files=false)
    if self.user_can_view_request(r, user) {
      visible.push(r)
    }
  }

  let is_keeper_any = user.is_admin || self.is_keeper_of_any_seal(user.userid)
  let month_prefix = current_month_prefix(now_ms~)
  let mut pending_my_approval : Int32 = 0
  let mut pending_stamp : Int32 = 0
  let mut checked_out : Int32 = 0
  let mut overdue_outing : Int32 = 0
  let mut pending_proof : Int32 = 0
  let mut month_archived : Int32 = 0

  for r in visible {
    if r.status == "pending" &&
      (r.current_approver_id == user.userid || user.is_admin) {
      pending_my_approval += 1
    }
    if r.status == "approved" {
      pending_stamp += 1
    }
    if r.status == "checked_out" {
      checked_out += 1
      if r.is_overdue {
        overdue_outing += 1
      }
    }
    if r.status == "stamped" && r.require_proof && r.proof_file_ids.length() == 0 {
      pending_proof += 1
    }
    if r.status == "archived" &&
      (r.archived_at.has_prefix(month_prefix) || r.updated_at.has_prefix(month_prefix)) {
      month_archived += 1
    }
  }

  let seals = self.list_seals(now_ms~)
  let mut in_stock_seals : Int32 = 0
  let mut disabled_seals : Int32 = 0
  for s in seals {
    if s.status == "in_stock" {
      in_stock_seals += 1
    } else if s.status == "disabled" {
      disabled_seals += 1
    }
  }

  let badge_count = if is_keeper_any {
    pending_my_approval + pending_stamp + overdue_outing
  } else {
    pending_my_approval
  }

  let kpi : DashboardKpi = {
    pending_my_approval_count: pending_my_approval,
    pending_stamp_count: pending_stamp,
    checked_out_count: checked_out,
    overdue_outing_count: overdue_outing,
    pending_proof_count: pending_proof,
    month_archived_count: month_archived,
    total_requests: visible.length(),
    total_seals: seals.length(),
    in_stock_seals,
    disabled_seals,
    badge_count,
  }

  let kw = keyword.trim().to_owned().to_lower()
  let filtered : Array[SealRequestRecord] = []
  for r in visible {
    if scope == "mine" && r.applicant_id != user.userid {
      continue
    }
    if scope == "to_approve" &&
      !(r.status == "pending" &&
        (r.current_approver_id == user.userid || user.is_admin)) {
      continue
    }
    if scope == "to_execute" && r.status != "approved" {
      continue
    }
    if status == "overdue" {
      if !(r.status == "checked_out" && r.is_overdue) {
        continue
      }
    } else if status != "all" && status != "" && r.status != status {
      continue
    }
    if mode != "all" && mode != "" && r.mode != mode {
      continue
    }
    if doc_type != "all" && doc_type != "" && r.doc_type != doc_type {
      continue
    }
    if kw != "" {
      let mut hit = r.doc_title.to_lower().contains(kw) ||
        r.request_no.to_lower().contains(kw) ||
        r.usage_no.to_lower().contains(kw) ||
        r.counterparty.to_lower().contains(kw) ||
        r.applicant_name.to_lower().contains(kw) ||
        r.department.to_lower().contains(kw)
      if !hit {
        for s in r.seals {
          if s.name.to_lower().contains(kw) ||
            s.seal_code.to_lower().contains(kw) {
            hit = true
            break
          }
        }
      }
      if !hit {
        continue
      }
    }
    filtered.push(r)
  }

  (filtered, kpi)
}

///|
pub fn Store::list_outings(
  self : Store,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Array[SealRequestRecord], Array[SealRequestRecord]) raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    REQ_SELECT_COLS + " WHERE mode = 'outing' ORDER BY created_at DESC",
  )
  defer (stmt.finalize() catch { _ => () })
  let active : Array[SealRequestRecord] = []
  let history : Array[SealRequestRecord] = []
  while (stmt.step() catch { _ => false }) {
    let r = self.row_to_request(stmt, now_ms, include_files=false)
    if r.status == "checked_out" {
      active.push(r)
    } else if r.returned_at != "" || r.status == "archived" || r.status == "stamped" {
      history.push(r)
    }
  }
  (active, history)
}

///|
/// Create a new stamping or outing request.
/// Strictly enforces:
/// - `HTTP 409 SEAL_DISABLED` if any selected seal is disabled/lost
/// - `HTTP 400 OUTING_NOT_ALLOWED` if outing mode selects a seal with `allow_outing = false`
/// - `HTTP 409 SEAL_CHECKED_OUT` inside `BEGIN IMMEDIATE` if outing mode selects a seal already checked out
pub fn Store::create_request(
  self : Store,
  id : String,
  audit_id : String,
  body : Map[String, Json],
  actor : AuthUser,
) -> SealRequestRecord raise @plugin_kit.ApiFail {
  let mode = normalize_request_mode(json_str(body, "mode", "onsite"))
  let seal_ids = json_str_array(body, "sealIds")
  if seal_ids.length() == 0 {
    raise @plugin_kit.BadRequest("MISSING_SEALS", "请至少选择一枚印章")
  }
  let doc_title = json_str(body, "docTitle", "").trim().to_owned()
  if doc_title == "" {
    raise @plugin_kit.BadRequest("MISSING_DOC_TITLE", "请填写用印文件名称")
  }
  let doc_type = normalize_doc_type(json_str(body, "docType", "contract"))
  let counterparty = json_str(body, "counterparty", "").trim().to_owned()
  let amount = round_money(json_double(body, "amount", 0.0))
  let copies_raw = json_int(body, "copies", 1)
  let copies : Int32 = if copies_raw < 1 { 1 } else { copies_raw }
  let stamp_method = normalize_stamp_method(
    json_str(body, "stampMethod", "single"),
  )
  let project_id = json_opt_int(body, "projectId")
  let project_name = json_str(body, "projectName", "").trim().to_owned()
  let reason = json_str(body, "reason", "").trim().to_owned()
  let department = json_str(body, "department", "").trim().to_owned()
  let expected_return_at = json_str(body, "expectedReturnAt", "").trim().to_owned()
  let outing_location = json_str(body, "outingLocation", "").trim().to_owned()
  let companion_id = json_int(body, "companionId", 0)
  let companion_name = json_str(body, "companionName", "").trim().to_owned()
  let companion_avatar = json_str(body, "companionAvatar", "").trim().to_owned()
  let draft_file_ids = json_str_array(body, "draftFileIds")

  if mode == "outing" {
    if expected_return_at == "" {
      raise @plugin_kit.BadRequest(
        "MISSING_RETURN_TIME",
        "印章外带借出必须填写预计归还时间",
      )
    }
    if parse_flexible_datetime_ms(expected_return_at) is None {
      raise @plugin_kit.BadRequest(
        "INVALID_RETURN_TIME",
        "预计归还时间格式无效，请使用有效日期时间",
      )
    }
    if outing_location == "" {
      raise @plugin_kit.BadRequest(
        "MISSING_OUTING_LOCATION",
        "印章外带借出必须填写外带使用地点",
      )
    }
    if companion_name == "" {
      raise @plugin_kit.BadRequest(
        "MISSING_COMPANION",
        "印章外带借出必须填写同行监督人",
      )
    }
  }

  let now_ms = @plugin_kit.now_ms()
  let now = @plugin_kit.format_iso_ms(now_ms)
  let year = current_prc_year(now_ms~)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let snapshots : Array[SealSnapshot] = []
    let mut require_proof = false
    let mut primary_keeper_id : Int32 = 0
    let mut primary_keeper_name = ""
    let mut primary_keeper_avatar = ""
    let seal_names : Array[String] = []

    for sid in seal_ids {
      let s = match self.get_seal_by_id(sid, now_ms~) {
        Some(rec) => rec
        None =>
          raise @plugin_kit.BadRequest("SEAL_NOT_FOUND", "所选印章不存在：\{sid}")
      }
      if s.status == "disabled" {
        raise @plugin_kit.Conflict(
          "SEAL_DISABLED",
          "印章「\{s.name}」（\{s.seal_code}）已挂失/停用，禁止发起用印申请",
        )
      }
      if mode == "outing" {
        if !s.allow_outing {
          raise @plugin_kit.BadRequest(
            "OUTING_NOT_ALLOWED",
            "印章「\{s.name}」（\{s.seal_code}）不允许外带，仅支持现场用印",
          )
        }
        if s.status == "checked_out" {
          let holder = if s.current_borrower_name != "" {
            s.current_borrower_name
          } else {
            "其他同事"
          }
          raise @plugin_kit.Conflict(
            "SEAL_CHECKED_OUT",
            "印章「\{s.name}」（\{s.seal_code}）当前已被 \{holder} 外带借出尚未归还，严禁重复外带",
          )
        }
      }
      if s.require_proof {
        require_proof = true
      }
      if primary_keeper_id == 0 && s.keeper_id > 0 {
        primary_keeper_id = s.keeper_id
        primary_keeper_name = s.keeper_name
        primary_keeper_avatar = s.keeper_avatar
      }
      seal_names.push(s.name)
      snapshots.push({
        id: s.id,
        seal_code: s.seal_code,
        name: s.name,
        seal_type: s.seal_type,
        medium: s.medium,
        keeper_id: s.keeper_id,
        keeper_name: s.keeper_name,
        require_proof: s.require_proof,
      })
    }

    // Build approval steps (multi-level: department head -> legal/custodian)
    let approval_steps : Array[ApprovalStep] = []
    match body.get("approvalSteps") {
      Some(Array(raw_steps)) => {
        let mut idx : Int32 = 1
        for it in raw_steps {
          if it is Object(sm) {
            let aid = json_int(sm, "approverId", 0)
            let aname = json_str(sm, "approverName", "").trim().to_owned()
            if aid > 0 {
              approval_steps.push({
                step: idx,
                role_label: {
                  let rl = json_str(sm, "roleLabel", "").trim().to_owned()
                  if rl != "" {
                    rl
                  } else if idx == 1 {
                    "部门负责人"
                  } else {
                    "法务/印章保管人"
                  }
                },
                approver_id: aid,
                approver_name: if aname != "" { aname } else { "用户#\{aid}" },
                approver_avatar: json_str(sm, "approverAvatar", ""),
                status: "pending",
                comment: "",
                acted_at: "",
              })
              idx += 1
            }
          }
        }
      }
      _ => ()
    }
    if approval_steps.length() == 0 {
      let settings = self.get_alert_settings()
      let fallback_id = if settings.default_legal_approver_id > 0 {
        settings.default_legal_approver_id
      } else if primary_keeper_id > 0 {
        primary_keeper_id
      } else {
        actor.userid
      }
      let fallback_name = if settings.default_legal_approver_id > 0 &&
        settings.default_legal_approver_name != "" {
        settings.default_legal_approver_name
      } else if primary_keeper_name != "" {
        primary_keeper_name
      } else {
        actor.nickname
      }
      let fallback_avatar = if settings.default_legal_approver_id > 0 {
        settings.default_legal_approver_avatar
      } else {
        primary_keeper_avatar
      }
      approval_steps.push({
        step: 1,
        role_label: "法务/印章保管人",
        approver_id: fallback_id,
        approver_name: fallback_name,
        approver_avatar: fallback_avatar,
        status: "pending",
        comment: "",
        acted_at: "",
      })
    }

    let first_step = approval_steps[0]
    let request_no = self.next_request_no_tx(year)

    let ins = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO seal_requests(
        #|  id, request_no, usage_no, mode, status,
        #|  seal_ids_json, seals_snapshot_json,
        #|  doc_title, doc_type, counterparty, amount, copies, stamp_method,
        #|  project_id, project_name, reason,
        #|  expected_return_at, outing_location, companion_id, companion_name, companion_avatar,
        #|  applicant_id, applicant_name, applicant_avatar, department,
        #|  approval_steps_json, current_step_index, current_approver_id, current_approver_name,
        #|  draft_file_ids_json, proof_file_ids_json, require_proof,
        #|  created_at, updated_at
        #|) VALUES (
        #|  ?1, ?2, '', ?3, 'pending',
        #|  ?4, ?5,
        #|  ?6, ?7, ?8, ?9, ?10, ?11,
        #|  ?12, ?13, ?14,
        #|  ?15, ?16, ?17, ?18, ?19,
        #|  ?20, ?21, ?22, ?23,
        #|  ?24, 0, ?25, ?26,
        #|  ?27, '[]', ?28,
        #|  ?29, ?30
        #|)
      ),
    )
    defer (ins.finalize() catch { _ => () })
    bind_str(ins, 1, id)
    bind_str(ins, 2, request_no)
    bind_str(ins, 3, mode)
    bind_str(ins, 4, encode_str_array_json(seal_ids))
    bind_str(ins, 5, encode_seal_snapshots_json(snapshots))
    bind_str(ins, 6, doc_title)
    bind_str(ins, 7, doc_type)
    bind_str(ins, 8, counterparty)
    bind_double(ins, 9, amount)
    bind_int(ins, 10, copies)
    bind_str(ins, 11, stamp_method)
    bind_opt_int(ins, 12, project_id)
    bind_str(ins, 13, project_name)
    bind_str(ins, 14, reason)
    bind_str(ins, 15, expected_return_at)
    bind_str(ins, 16, outing_location)
    bind_int(ins, 17, companion_id)
    bind_str(ins, 18, companion_name)
    bind_str(ins, 19, companion_avatar)
    bind_int(ins, 20, actor.userid)
    bind_str(ins, 21, actor.nickname)
    bind_str(ins, 22, actor.avatar)
    bind_str(ins, 23, department)
    bind_str(ins, 24, encode_approval_steps_json(approval_steps))
    bind_int(ins, 25, first_step.approver_id)
    bind_str(ins, 26, first_step.approver_name)
    bind_str(ins, 27, encode_str_array_json(draft_file_ids))
    bind_bool(ins, 28, require_proof)
    bind_str(ins, 29, now)
    bind_str(ins, 30, now)
    let _ = ins.step() catch {
      e =>
        raise @plugin_kit.Internal(
          "create_request insert failed: \{@debug.to_string(e)}",
        )
    }

    // Link draft files to request
    if draft_file_ids.length() > 0 {
      let upd_f = prepare_stmt(
        self.conn,
        "UPDATE uploaded_files SET request_id = ?1 WHERE id = ?2",
      )
      defer (upd_f.finalize() catch { _ => () })
      for fid in draft_file_ids {
        upd_f.reset() catch { _ => () }
        bind_str(upd_f, 1, id)
        bind_str(upd_f, 2, fid)
        let _ = upd_f.step() catch { _ => false }
      }
    }

    let mode_label = if mode == "outing" { "外带借出" } else { "现场用印" }
    self.insert_audit_internal(
      audit_id,
      id,
      "",
      seal_ids[0],
      seal_names.join(" + "),
      "request_created",
      actor.userid,
      actor.nickname,
      actor.avatar,
      "提交\{mode_label}申请 \{request_no}《\{doc_title}》（印章：\{seal_names.join("、")}，\{copies} 份）",
      now,
    )

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Created request could not be reloaded")
  }
}

///|
pub fn Store::approve_request(
  self : Store,
  id : String,
  audit_id : String,
  comment : String,
  actor : AuthUser,
) -> SealRequestRecord raise @plugin_kit.ApiFail {
  let req = match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("用印申请单不存在")
  }
  if req.status != "pending" {
    raise @plugin_kit.Conflict("INVALID_STATUS", "当前申请单不处于待审批状态")
  }
  let idx = req.current_step_index
  if idx < 0 || idx >= req.approval_steps.length() {
    raise @plugin_kit.Conflict("INVALID_STEP", "审批节点状态异常")
  }
  let cur_step = req.approval_steps[idx]
  if !actor.is_admin && cur_step.approver_id != actor.userid {
    raise @plugin_kit.Forbidden("您不是当前节点的指定审批人")
  }

  let now = @plugin_kit.now_iso()
  let next_steps : Array[ApprovalStep] = []
  for i in 0..<req.approval_steps.length() {
    let st = req.approval_steps[i]
    if i == idx {
      next_steps.push({
        step: st.step,
        role_label: st.role_label,
        approver_id: st.approver_id,
        approver_name: st.approver_name,
        approver_avatar: st.approver_avatar,
        status: "approved",
        comment: comment.trim().to_owned(),
        acted_at: now,
      })
    } else {
      next_steps.push(st)
    }
  }

  let next_idx = idx + 1
  let (next_status, next_approver_id, next_approver_name) = if next_idx <
    next_steps.length() {
    (
      "pending",
      next_steps[next_idx].approver_id,
      next_steps[next_idx].approver_name,
    )
  } else {
    ("approved", 0, "")
  }

  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE seal_requests SET
      #|  status = ?1,
      #|  approval_steps_json = ?2,
      #|  current_step_index = ?3,
      #|  current_approver_id = ?4,
      #|  current_approver_name = ?5,
      #|  updated_at = ?6
      #|WHERE id = ?7
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, next_status)
  bind_str(stmt, 2, encode_approval_steps_json(next_steps))
  bind_int(stmt, 3, next_idx)
  bind_int(stmt, 4, next_approver_id)
  bind_str(stmt, 5, next_approver_name)
  bind_str(stmt, 6, now)
  bind_str(stmt, 7, id)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("approve_request failed: \{@debug.to_string(e)}")
  }

  let note_suffix = if comment.trim().to_owned() != "" {
    "，意见：\{comment.trim().to_owned()}"
  } else {
    ""
  }
  let stage_desc = if next_status == "approved" {
    "终审通过（待保管人确认盖章/借出）"
  } else {
    "节点「\{cur_step.role_label}」同意，流转至下一审批人 \{next_approver_name}"
  }
  let seal_id0 = if req.seal_ids.length() > 0 { req.seal_ids[0] } else { "" }
  let seal_names = req.seals.map(s => s.name).join(" + ")
  self.insert_audit_internal(
    audit_id,
    id,
    req.usage_no,
    seal_id0,
    seal_names,
    "request_approved",
    actor.userid,
    actor.nickname,
    actor.avatar,
    "\{stage_desc}\{note_suffix}",
    now,
  )

  match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Approved request could not be reloaded")
  }
}

///|
pub fn Store::reject_request(
  self : Store,
  id : String,
  audit_id : String,
  reason : String,
  actor : AuthUser,
) -> SealRequestRecord raise @plugin_kit.ApiFail {
  let req = match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("用印申请单不存在")
  }
  if req.status != "pending" && req.status != "approved" {
    raise @plugin_kit.Conflict("INVALID_STATUS", "当前状态不可驳回")
  }
  let trimmed = reason.trim().to_owned()
  if trimmed == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "驳回用印申请必须填写原因")
  }
  let idx = req.current_step_index
  if req.status == "pending" {
    let cur_approver = if idx >= 0 && idx < req.approval_steps.length() {
      req.approval_steps[idx].approver_id
    } else {
      0
    }
    if !actor.is_admin && cur_approver != actor.userid {
      raise @plugin_kit.Forbidden("您无权驳回该申请单")
    }
  } else if !actor.is_admin {
    let mut is_keeper = false
    for s in req.seals {
      if s.keeper_id == actor.userid {
        is_keeper = true
      }
    }
    if !is_keeper {
      raise @plugin_kit.Forbidden("仅管理员或印章保管人可驳回待用印申请")
    }
  }

  let now = @plugin_kit.now_iso()
  let next_steps : Array[ApprovalStep] = []
  for i in 0..<req.approval_steps.length() {
    let st = req.approval_steps[i]
    if i == idx && req.status == "pending" {
      next_steps.push({
        step: st.step,
        role_label: st.role_label,
        approver_id: st.approver_id,
        approver_name: st.approver_name,
        approver_avatar: st.approver_avatar,
        status: "rejected",
        comment: trimmed,
        acted_at: now,
      })
    } else {
      next_steps.push(st)
    }
  }

  let stmt = prepare_stmt(
    self.conn,
    (
      #|UPDATE seal_requests SET
      #|  status = 'rejected',
      #|  approval_steps_json = ?1,
      #|  current_approver_id = 0,
      #|  current_approver_name = '',
      #|  reject_reason = ?2,
      #|  updated_at = ?3
      #|WHERE id = ?4
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, encode_approval_steps_json(next_steps))
  bind_str(stmt, 2, trimmed)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, id)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("reject_request failed: \{@debug.to_string(e)}")
  }

  let seal_id0 = if req.seal_ids.length() > 0 { req.seal_ids[0] } else { "" }
  let seal_names = req.seals.map(s => s.name).join(" + ")
  self.insert_audit_internal(
    audit_id,
    id,
    req.usage_no,
    seal_id0,
    seal_names,
    "request_rejected",
    actor.userid,
    actor.nickname,
    actor.avatar,
    "驳回用印申请《\{req.doc_title}》，原因：\{trimmed}",
    now,
  )

  match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Rejected request could not be reloaded")
  }
}

///|
/// Custodian executes «确认盖章 / 确认借出»:
/// - Inside `BEGIN IMMEDIATE` transaction:
///   - Re-checks `SEAL_DISABLED`
///   - For `outing`: enforces `SEAL_CHECKED_OUT` mutex lock and locks selected seals
///   - Atomically allocates annual unique sequential `usage_no` (`SEAL-YYYY-NNNN`)
pub fn Store::execute_request(
  self : Store,
  id : String,
  audit_id : String,
  actor : AuthUser,
) -> SealRequestRecord raise @plugin_kit.ApiFail {
  let now_ms = @plugin_kit.now_ms()
  let now = @plugin_kit.format_iso_ms(now_ms)
  let year = current_prc_year(now_ms~)

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let req = match self.get_request_by_id(id, now_ms~) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("用印申请单不存在")
    }
    if req.status != "approved" {
      raise @plugin_kit.Conflict(
        "INVALID_STATUS",
        "仅审批通过（待盖章/待领用）的申请可执行确认操作",
      )
    }

    // Verify caller is admin or keeper of at least one selected seal
    let mut is_keeper = actor.is_admin
    let live_seals : Array[SealRecord] = []
    for sid in req.seal_ids {
      let s = match self.get_seal_by_id(sid, now_ms~) {
        Some(rec) => rec
        None => raise @plugin_kit.Conflict("SEAL_NOT_FOUND", "印章档案不存在")
      }
      if s.keeper_id == actor.userid {
        is_keeper = true
      }
      if s.status == "disabled" {
        raise @plugin_kit.Conflict(
          "SEAL_DISABLED",
          "印章「\{s.name}」（\{s.seal_code}）已挂失/停用，禁止盖章或外带",
        )
      }
      if req.mode == "outing" {
        if !s.allow_outing {
          raise @plugin_kit.BadRequest(
            "OUTING_NOT_ALLOWED",
            "印章「\{s.name}」（\{s.seal_code}）不允许外带",
          )
        }
        if s.status == "checked_out" {
          let holder = if s.current_borrower_name != "" {
            s.current_borrower_name
          } else {
            "其他同事"
          }
          raise @plugin_kit.Conflict(
            "SEAL_CHECKED_OUT",
            "印章「\{s.name}」（\{s.seal_code}）已被 \{holder} 外带借出未还，无法重复借出",
          )
        }
      }
      live_seals.push(s)
    }
    if !is_keeper {
      raise @plugin_kit.Forbidden("仅印章管理员或对应印章保管人可执行确认盖章/借出")
    }

    let usage_no = self.next_usage_no_tx(year)
    let next_status = if req.mode == "outing" { "checked_out" } else { "stamped" }

    // Lock seals when outing
    if req.mode == "outing" {
      let lock_stmt = prepare_stmt(
        self.conn,
        (
          #|UPDATE seals SET
          #|  status = 'checked_out',
          #|  current_request_id = ?1,
          #|  current_borrower_id = ?2,
          #|  current_borrower_name = ?3,
          #|  current_borrower_avatar = ?4,
          #|  checked_out_at = ?5,
          #|  expected_return_at = ?6,
          #|  updated_at = ?7
          #|WHERE id = ?8
        ),
      )
      defer (lock_stmt.finalize() catch { _ => () })
      for s in live_seals {
        lock_stmt.reset() catch { _ => () }
        bind_str(lock_stmt, 1, id)
        bind_int(lock_stmt, 2, req.applicant_id)
        bind_str(lock_stmt, 3, req.applicant_name)
        bind_str(lock_stmt, 4, req.applicant_avatar)
        bind_str(lock_stmt, 5, now)
        bind_str(lock_stmt, 6, req.expected_return_at)
        bind_str(lock_stmt, 7, now)
        bind_str(lock_stmt, 8, s.id)
        let _ = lock_stmt.step() catch {
          e =>
            raise @plugin_kit.Internal(
              "lock seal failed: \{@debug.to_string(e)}",
            )
        }
      }
    }

    let upd = prepare_stmt(
      self.conn,
      (
        #|UPDATE seal_requests SET
        #|  status = ?1,
        #|  usage_no = ?2,
        #|  stamped_by_id = ?3,
        #|  stamped_by_name = ?4,
        #|  stamped_at = ?5,
        #|  updated_at = ?6
        #|WHERE id = ?7
      ),
    )
    defer (upd.finalize() catch { _ => () })
    bind_str(upd, 1, next_status)
    bind_str(upd, 2, usage_no)
    bind_int(upd, 3, actor.userid)
    bind_str(upd, 4, actor.nickname)
    bind_str(upd, 5, now)
    bind_str(upd, 6, now)
    bind_str(upd, 7, id)
    let _ = upd.step() catch {
      e =>
        raise @plugin_kit.Internal(
          "execute_request update failed: \{@debug.to_string(e)}",
        )
    }

    let seal_names = live_seals.map(s => s.name).join(" + ")
    let seal_id0 = if live_seals.length() > 0 { live_seals[0].id } else { "" }
    let (action, detail) = if req.mode == "outing" {
      (
        "checked_out",
        "确认印章外带借出，生成防伪编号 \{usage_no}，借用人：\{req.applicant_name}，同行监督人：\{req.companion_name}，预计归还：\{req.expected_return_at}",
      )
    } else {
      (
        "stamped",
        "确认现场盖章完成，生成防伪用印编号 \{usage_no}（\{seal_names}，\{req.copies} 份）",
      )
    }
    self.insert_audit_internal(
      audit_id,
      id,
      usage_no,
      seal_id0,
      seal_names,
      action,
      actor.userid,
      actor.nickname,
      actor.avatar,
      detail,
      now,
    )

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Executed request could not be reloaded")
  }
}

///|
/// Attach uploaded proof scan file IDs to an active request (`stamped` or `checked_out`).
pub fn Store::attach_proof_files(
  self : Store,
  id : String,
  audit_id : String,
  new_file_ids : Array[String],
  actor : AuthUser,
) -> SealRequestRecord raise @plugin_kit.ApiFail {
  if new_file_ids.length() == 0 {
    raise @plugin_kit.BadRequest("MISSING_FILES", "请至少上传一份留底扫描件")
  }
  let req = match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("用印申请单不存在")
  }
  if req.status != "stamped" &&
    req.status != "checked_out" &&
    req.status != "approved" {
    raise @plugin_kit.Conflict("INVALID_STATUS", "当前状态不可追加留底扫描件")
  }
  let merged : Array[String] = []
  for fid in req.proof_file_ids {
    if !merged.contains(fid) {
      merged.push(fid)
    }
  }
  for fid in new_file_ids {
    if fid != "" && !merged.contains(fid) {
      merged.push(fid)
    }
  }
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE seal_requests SET proof_file_ids_json = ?1, updated_at = ?2 WHERE id = ?3",
  )
  defer (upd.finalize() catch { _ => () })
  bind_str(upd, 1, encode_str_array_json(merged))
  bind_str(upd, 2, now)
  bind_str(upd, 3, id)
  let _ = upd.step() catch {
    e =>
      raise @plugin_kit.Internal("attach_proof failed: \{@debug.to_string(e)}")
  }

  let upd_f = prepare_stmt(
    self.conn,
    "UPDATE uploaded_files SET request_id = ?1, kind = 'proof' WHERE id = ?2",
  )
  defer (upd_f.finalize() catch { _ => () })
  for fid in new_file_ids {
    upd_f.reset() catch { _ => () }
    bind_str(upd_f, 1, id)
    bind_str(upd_f, 2, fid)
    let _ = upd_f.step() catch { _ => false }
  }

  let seal_id0 = if req.seal_ids.length() > 0 { req.seal_ids[0] } else { "" }
  let seal_names = req.seals.map(s => s.name).join(" + ")
  self.insert_audit_internal(
    audit_id,
    id,
    req.usage_no,
    seal_id0,
    seal_names,
    "proof_uploaded",
    actor.userid,
    actor.nickname,
    actor.avatar,
    "上传盖章后留底扫描件 \{new_file_ids.length()} 份",
    now,
  )

  match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Request reload failed after proof upload")
  }
}

///|
/// Custodian inspects and checks in returned outing seals («验章归还»).
/// Releases locked seals back to `in_stock` atomically.
pub fn Store::return_outing_request(
  self : Store,
  id : String,
  audit_id : String,
  audit_id_2 : String,
  condition : String,
  note : String,
  proof_file_ids : Array[String],
  actor : AuthUser,
) -> SealRequestRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let norm_cond = normalize_return_condition(condition)
  let trimmed_note = note.trim().to_owned()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let req = match self.get_request_by_id(id) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("用印申请单不存在")
    }
    if req.status != "checked_out" {
      raise @plugin_kit.Conflict("INVALID_STATUS", "该申请单不处于外带借出状态")
    }
    let mut is_keeper = actor.is_admin
    for s in req.seals {
      if s.keeper_id == actor.userid {
        is_keeper = true
      }
    }
    if !is_keeper {
      raise @plugin_kit.Forbidden("仅印章管理员或保管人可执行验章归还")
    }

    // Merge proof files if provided during return
    let merged_proof : Array[String] = []
    for fid in req.proof_file_ids {
      if !merged_proof.contains(fid) {
        merged_proof.push(fid)
      }
    }
    for fid in proof_file_ids {
      if fid != "" && !merged_proof.contains(fid) {
        merged_proof.push(fid)
      }
    }

    // Release seals held by this request back to in_stock (preserve disabled if already disabled)
    let rel = prepare_stmt(
      self.conn,
      (
        #|UPDATE seals SET
        #|  status = CASE WHEN status = 'disabled' THEN 'disabled' ELSE 'in_stock' END,
        #|  current_request_id = '',
        #|  current_borrower_id = 0,
        #|  current_borrower_name = '',
        #|  current_borrower_avatar = '',
        #|  checked_out_at = '',
        #|  expected_return_at = '',
        #|  updated_at = ?1
        #|WHERE current_request_id = ?2
      ),
    )
    defer (rel.finalize() catch { _ => () })
    bind_str(rel, 1, now)
    bind_str(rel, 2, id)
    let _ = rel.step() catch {
      e =>
        raise @plugin_kit.Internal("release seals failed: \{@debug.to_string(e)}")
    }

    // If proof requirement is satisfied, auto-archive; otherwise move to `stamped` awaiting proof scan
    let can_archive = !req.require_proof || merged_proof.length() > 0
    let next_status = if can_archive { "archived" } else { "stamped" }
    let archived_at = if can_archive { now } else { "" }

    let upd = prepare_stmt(
      self.conn,
      (
        #|UPDATE seal_requests SET
        #|  status = ?1,
        #|  proof_file_ids_json = ?2,
        #|  returned_at = ?3,
        #|  return_condition = ?4,
        #|  return_note = ?5,
        #|  archived_at = ?6,
        #|  updated_at = ?7
        #|WHERE id = ?8
      ),
    )
    defer (upd.finalize() catch { _ => () })
    bind_str(upd, 1, next_status)
    bind_str(upd, 2, encode_str_array_json(merged_proof))
    bind_str(upd, 3, now)
    bind_str(upd, 4, norm_cond)
    bind_str(upd, 5, trimmed_note)
    bind_str(upd, 6, archived_at)
    bind_str(upd, 7, now)
    bind_str(upd, 8, id)
    let _ = upd.step() catch {
      e =>
        raise @plugin_kit.Internal(
          "return_outing update failed: \{@debug.to_string(e)}",
        )
    }

    let cond_label = match norm_cond {
      "damaged" => "章体有损"
      "abnormal" => "状态异常"
      _ => "印章完好无损"
    }
    let note_part = if trimmed_note != "" { "，备注：\{trimmed_note}" } else { "" }
    let seal_id0 = if req.seal_ids.length() > 0 { req.seal_ids[0] } else { "" }
    let seal_names = req.seals.map(s => s.name).join(" + ")
    self.insert_audit_internal(
      audit_id,
      id,
      req.usage_no,
      seal_id0,
      seal_names,
      "returned",
      actor.userid,
      actor.nickname,
      actor.avatar,
      "完成外带印章验章归还（\{cond_label}\{note_part}），印章已重新入库",
      now,
    )
    if can_archive {
      self.insert_audit_internal(
        audit_id_2,
        id,
        req.usage_no,
        seal_id0,
        seal_names,
        "archived",
        actor.userid,
        actor.nickname,
        actor.avatar,
        "外带印章已归还并满足留底规范，自动标记「已用印归档」",
        now,
      )
    }

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Returned request could not be reloaded")
  }
}

///|
/// Archive a stamped request («标记已用印归档»).
/// Strictly enforces:
/// - `HTTP 409 SEAL_NOT_RETURNED` if outing seal has not yet been returned
/// - `HTTP 409 PROOF_REQUIRED` if any seal requires proof and no stamped proof file has been uploaded!
pub fn Store::archive_request(
  self : Store,
  id : String,
  audit_id : String,
  extra_proof_ids : Array[String],
  actor : AuthUser,
) -> SealRequestRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let req = match self.get_request_by_id(id) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("用印申请单不存在")
    }
    if req.status == "checked_out" {
      raise @plugin_kit.Conflict(
        "SEAL_NOT_RETURNED",
        "外带印章尚未完成「验章归还」，请先验章入库后再归档",
      )
    }
    if req.status != "stamped" {
      raise @plugin_kit.Conflict(
        "INVALID_STATUS",
        "仅已完成盖章/验还的单据可执行留底归档",
      )
    }

    let merged_proof : Array[String] = []
    for fid in req.proof_file_ids {
      if !merged_proof.contains(fid) {
        merged_proof.push(fid)
      }
    }
    for fid in extra_proof_ids {
      if fid != "" && !merged_proof.contains(fid) {
        merged_proof.push(fid)
      }
    }

    // Re-verify live require_proof flag across associated seals
    let mut proof_needed = req.require_proof
    for sid in req.seal_ids {
      if self.get_seal_by_id(sid) is Some(s) && s.require_proof {
        proof_needed = true
      }
    }

    if proof_needed && merged_proof.length() == 0 {
      raise @plugin_kit.Conflict(
        "PROOF_REQUIRED",
        "所选印章已开启「强制留底」，请先上传盖章后的照片或 PDF 扫描件后再标记归档",
      )
    }

    let upd = prepare_stmt(
      self.conn,
      (
        #|UPDATE seal_requests SET
        #|  status = 'archived',
        #|  proof_file_ids_json = ?1,
        #|  archived_at = ?2,
        #|  updated_at = ?3
        #|WHERE id = ?4
      ),
    )
    defer (upd.finalize() catch { _ => () })
    bind_str(upd, 1, encode_str_array_json(merged_proof))
    bind_str(upd, 2, now)
    bind_str(upd, 3, now)
    bind_str(upd, 4, id)
    let _ = upd.step() catch {
      e =>
        raise @plugin_kit.Internal(
          "archive_request update failed: \{@debug.to_string(e)}",
        )
    }

    let seal_id0 = if req.seal_ids.length() > 0 { req.seal_ids[0] } else { "" }
    let seal_names = req.seals.map(s => s.name).join(" + ")
    let proof_desc = if merged_proof.length() > 0 {
      "（已核验 \{merged_proof.length()} 份盖章留底扫描件）"
    } else {
      "（非强制留底印章）"
    }
    self.insert_audit_internal(
      audit_id,
      id,
      req.usage_no,
      seal_id0,
      seal_names,
      "archived",
      actor.userid,
      actor.nickname,
      actor.avatar,
      "确认用印留底归档 \{req.usage_no}\{proof_desc}",
      now,
    )

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  match self.get_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Archived request could not be reloaded")
  }
}

///|
pub fn Store::list_audit_logs(
  self : Store,
  request_id~ : String = "",
  action~ : String = "all",
  keyword~ : String = "",
  limit~ : Int32 = 200,
) -> Array[AuditLogRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  id, request_id, usage_no, seal_id, seal_name, action,
      #|  actor_id, actor_name, actor_avatar, detail, created_at
      #|FROM seal_audit_logs
      #|ORDER BY created_at DESC
      #|LIMIT ?1
    ),
  )
  defer (stmt.finalize() catch { _ => () })
  bind_int(stmt, 1, if limit > 500 { 500 } else if limit < 1 { 50 } else { limit })
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[AuditLogRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec : AuditLogRecord = {
      id: col_str(stmt, 0),
      request_id: col_str(stmt, 1),
      usage_no: col_str(stmt, 2),
      seal_id: col_str(stmt, 3),
      seal_name: col_str(stmt, 4),
      action: col_str(stmt, 5),
      actor_id: col_int(stmt, 6),
      actor_name: col_str(stmt, 7),
      actor_avatar: col_str(stmt, 8),
      detail: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
    }
    if request_id != "" && rec.request_id != request_id {
      continue
    }
    if action != "all" && action != "" && rec.action != action {
      continue
    }
    if kw != "" {
      let hit = rec.detail.to_lower().contains(kw) ||
        rec.usage_no.to_lower().contains(kw) ||
        rec.seal_name.to_lower().contains(kw) ||
        rec.actor_name.to_lower().contains(kw)
      if !hit {
        continue
      }
    }
    out.push(rec)
  }
  out
}

///|
pub fn Store::has_alert_sent(
  self : Store,
  request_id : String,
  alert_date : String,
  channel : String,
  target_id : Int32,
) -> Bool {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM alert_logs WHERE request_id = ?1 AND alert_date = ?2 AND channel = ?3 AND target_id = ?4 LIMIT 1",
  ) catch {
    _ => return false
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, request_id)
  bind_str(stmt, 2, alert_date)
  bind_str(stmt, 3, channel)
  bind_int(stmt, 4, target_id)
  stmt.step() catch { _ => false }
}

///|
pub fn Store::record_alert_sent(
  self : Store,
  id : String,
  request_id : String,
  alert_date : String,
  channel : String,
  target_id : Int32,
  sent_at : String,
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO alert_logs(id, request_id, alert_date, channel, target_id, sent_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
  ) catch {
    _ => return
  }
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, request_id)
  bind_str(stmt, 3, alert_date)
  bind_str(stmt, 4, channel)
  bind_int(stmt, 5, target_id)
  bind_str(stmt, 6, sent_at)
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::get_badge_relevant_user_ids(self : Store) -> Array[Int32] {
  let out : Array[Int32] = []
  let push_id = fn(id : Int32) {
    if id > 0 && id < 9000 && !out.contains(id) {
      out.push(id)
    }
  }
  let s1 = prepare_stmt(self.conn, "SELECT DISTINCT keeper_id FROM seals") catch {
    _ => return out
  }
  while (s1.step() catch { _ => false }) {
    push_id(col_int(s1, 0))
  }
  s1.finalize() catch { _ => () }

  let s2 = prepare_stmt(
    self.conn,
    "SELECT DISTINCT current_approver_id FROM seal_requests WHERE status = 'pending'",
  ) catch {
    _ => return out
  }
  while (s2.step() catch { _ => false }) {
    push_id(col_int(s2, 0))
  }
  s2.finalize() catch { _ => () }
  out
}

///|
pub fn Store::count_user_badge(
  self : Store,
  userid : Int32,
  is_admin : Bool,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Int32 {
  let is_keeper = is_admin || self.is_keeper_of_any_seal(userid)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, current_approver_id, stamped_at, expected_return_at FROM seal_requests WHERE status IN ('pending', 'approved', 'checked_out')",
  ) catch {
    _ => return 0
  }
  defer (stmt.finalize() catch { _ => () })
  let mut cnt : Int32 = 0
  while (stmt.step() catch { _ => false }) {
    let status = col_str(stmt, 0)
    let approver_id = col_int(stmt, 1)
    if status == "pending" && (approver_id == userid || is_admin) {
      cnt += 1
    } else if status == "approved" && is_keeper {
      cnt += 1
    } else if status == "checked_out" && is_keeper {
      let (overdue, _, _) = compute_outing_metrics(
        status,
        col_str(stmt, 2),
        col_str(stmt, 3),
        now_ms~,
      )
      if overdue {
        cnt += 1
      }
    }
  }
  cnt
}
