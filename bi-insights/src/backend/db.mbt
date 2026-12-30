///|
/// SQLite WAL persistence layer for DooTask BI Insights (`${DATA_DIR}/bi-insights.db`).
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
pub fn Store::open(db_path : String) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL;\n" +
    "PRAGMA synchronous = NORMAL;\n" +
    "PRAGMA foreign_keys = ON;\n" +
    "PRAGMA busy_timeout = 5000;",
  )
  let store : Store = { conn, }
  store.migrate()
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
pub fn Store::journal_mode(self : Store) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("PRAGMA journal_mode") catch {
    e => raise @plugin_kit.Internal("journal_mode: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("journal_mode step: \{@debug.to_string(e)}")
  }
  if has {
    stmt.column(index=0) catch { _ => "" }
  } else {
    ""
  }
}

///|
fn Store::random_hex_sync(
  self : Store,
  num_bytes : Int32,
) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT lower(hex(randomblob(?1)))") catch {
    e => raise @plugin_kit.Internal("random_hex: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, num_bytes.to_int64()) catch {
    e => raise @plugin_kit.Internal("random_hex bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("random_hex step: \{@debug.to_string(e)}")
  }
  if has {
    stmt.column(index=0) catch { _ => "00000000" }
  } else {
    "00000000"
  }
}

///|
fn Store::last_changes(self : Store) -> Int32 {
  let stmt = self.conn.prepare("SELECT changes()") catch { _ => return 0 }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch { _ => return 0 }
  if has {
    let n : Int64 = stmt.column(index=0) catch { _ => 0L }
    n.to_int()
  } else {
    0
  }
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS projects_cache (
    #|  project_id INTEGER PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  personal INTEGER NOT NULL DEFAULT 0,
    #|  archived INTEGER NOT NULL DEFAULT 0,
    #|  dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  member_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  task_num INTEGER NOT NULL DEFAULT 0,
    #|  task_complete INTEGER NOT NULL DEFAULT 0,
    #|  created_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  synced_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE TABLE IF NOT EXISTS project_access (
    #|  userid INTEGER NOT NULL,
    #|  project_id INTEGER NOT NULL,
    #|  synced_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  PRIMARY KEY (userid, project_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_project_access_user
    #|  ON project_access(userid);
    #|CREATE TABLE IF NOT EXISTS tasks_cache (
    #|  task_id INTEGER PRIMARY KEY,
    #|  project_id INTEGER NOT NULL,
    #|  parent_id INTEGER NOT NULL DEFAULT 0,
    #|  column_id INTEGER NOT NULL DEFAULT 0,
    #|  column_name TEXT NOT NULL DEFAULT '',
    #|  name TEXT NOT NULL,
    #|  p_level INTEGER NOT NULL DEFAULT 0,
    #|  p_name TEXT NOT NULL DEFAULT '',
    #|  p_color TEXT NOT NULL DEFAULT '',
    #|  flow_item_name TEXT NOT NULL DEFAULT '',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  assignee_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  start_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  end_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  complete_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  created_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  archived INTEGER NOT NULL DEFAULT 0,
    #|  deleted INTEGER NOT NULL DEFAULT 0,
    #|  synced_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_tasks_project
    #|  ON tasks_cache(project_id, deleted, archived);
    #|CREATE INDEX IF NOT EXISTS idx_tasks_complete
    #|  ON tasks_cache(complete_at_ms, end_at_ms);
    #|CREATE TABLE IF NOT EXISTS daily_snapshots (
    #|  snap_date TEXT NOT NULL,
    #|  project_id INTEGER NOT NULL,
    #|  total_tasks INTEGER NOT NULL DEFAULT 0,
    #|  completed_tasks INTEGER NOT NULL DEFAULT 0,
    #|  in_progress_tasks INTEGER NOT NULL DEFAULT 0,
    #|  overdue_tasks INTEGER NOT NULL DEFAULT 0,
    #|  stale_tasks INTEGER NOT NULL DEFAULT 0,
    #|  on_time_completed INTEGER NOT NULL DEFAULT 0,
    #|  completed_with_due INTEGER NOT NULL DEFAULT 0,
    #|  health_score INTEGER NOT NULL DEFAULT 100,
    #|  health_status TEXT NOT NULL DEFAULT 'green',
    #|  recorded_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  PRIMARY KEY (snap_date, project_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_snapshots_date
    #|  ON daily_snapshots(snap_date);
    #|CREATE TABLE IF NOT EXISTS sync_runs (
    #|  id TEXT PRIMARY KEY,
    #|  trigger_type TEXT NOT NULL DEFAULT 'manual',
    #|  triggered_by INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'success',
    #|  projects_synced INTEGER NOT NULL DEFAULT 0,
    #|  tasks_synced INTEGER NOT NULL DEFAULT 0,
    #|  error_message TEXT NOT NULL DEFAULT '',
    #|  started_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  finished_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_sync_runs_started
    #|  ON sync_runs(started_at_ms DESC);
    #|CREATE TABLE IF NOT EXISTS saved_views (
    #|  id TEXT PRIMARY KEY,
    #|  owner_userid INTEGER NOT NULL,
    #|  is_shared INTEGER NOT NULL DEFAULT 0,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  project_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  date_range_preset TEXT NOT NULL DEFAULT '30d',
    #|  start_date TEXT NOT NULL DEFAULT '',
    #|  end_date TEXT NOT NULL DEFAULT '',
    #|  group_by TEXT NOT NULL DEFAULT 'project',
    #|  risk_filter TEXT NOT NULL DEFAULT 'all',
    #|  created_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_saved_views_owner
    #|  ON saved_views(owner_userid, is_shared);
    #|CREATE TABLE IF NOT EXISTS weekly_report_schedules (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  enabled INTEGER NOT NULL DEFAULT 1,
    #|  day_of_week INTEGER NOT NULL DEFAULT 5,
    #|  send_time TEXT NOT NULL DEFAULT '17:00',
    #|  target_dialog_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  target_user_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  project_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  include_overload INTEGER NOT NULL DEFAULT 1,
    #|  include_risks INTEGER NOT NULL DEFAULT 1,
    #|  last_sent_week TEXT NOT NULL DEFAULT '',
    #|  last_sent_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL,
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
  exec_sql(self.conn, schema)
  self.purge_personal_projects()
}

///|
/// Remove any cached personal projects (`personal != 0`) and their related tasks/snapshots/access rows.
/// BI Insights is strictly scoped to team projects (`personal = 0`).
pub fn Store::purge_personal_projects(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    "DELETE FROM tasks_cache WHERE project_id IN (SELECT project_id FROM projects_cache WHERE personal != 0);\n" +
    "DELETE FROM daily_snapshots WHERE project_id IN (SELECT project_id FROM projects_cache WHERE personal != 0);\n" +
    "DELETE FROM project_access WHERE project_id IN (SELECT project_id FROM projects_cache WHERE personal != 0);\n" +
    "DELETE FROM projects_cache WHERE personal != 0;",
  )
}

// ---- Settings & Admin / Bot cache ----

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT value FROM sys_settings WHERE key = ?1") catch {
    e => raise @plugin_kit.Internal("get_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch {
    e => raise @plugin_kit.Internal("get_setting bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_setting step: \{@debug.to_string(e)}")
  }
  if has {
    let v : String = stmt.column(index=0) catch { _ => return None }
    Some(v)
  } else {
    None
  }
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO sys_settings (key, value, updated_at_ms) VALUES (?1, ?2, ?3) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at_ms = excluded.updated_at_ms",
  ) catch {
    e => raise @plugin_kit.Internal("set_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  stmt.bind(index=2, value) catch { _ => () }
  stmt.bind(index=3, now_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("set_setting step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let token = self.get_setting("bot_token").unwrap_or("")
  let name = self.get_setting("bot_name").unwrap_or(DEFAULT_BOT_NAME)
  let uid_raw = self.get_setting("bot_userid").unwrap_or("")
  let userid : Int32? = if uid_raw == "" {
    None
  } else {
    let parsed = @string.parse_int(uid_raw) catch { _ => 0 }
    if parsed > 0 { Some(parsed) } else { None }
  }
  { userid, token, name }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_setting("bot_token", cfg.token)
  self.set_setting("bot_name", cfg.name)
  match cfg.userid {
    Some(uid) => self.set_setting("bot_userid", uid.to_string())
    None => ()
  }
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let existing = decode_int_array_json(
    self.get_setting("known_admin_ids").unwrap_or("[]"),
  )
  if !existing.contains(userid) {
    existing.push(userid)
    self.set_setting("known_admin_ids", encode_int_array_json(existing))
  }
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  decode_int_array_json(self.get_setting("known_admin_ids").unwrap_or("[]"))
}

// ---- Projects & Tasks Cache ----

///|
pub fn Store::upsert_project(
  self : Store,
  p : ProjectRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO projects_cache " +
    "(project_id, name, description, owner_userid, personal, archived, dialog_id, member_ids_json, task_num, task_complete, created_at_ms, updated_at_ms, synced_at_ms) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13) " +
    "ON CONFLICT(project_id) DO UPDATE SET " +
    "name = excluded.name, description = excluded.description, owner_userid = excluded.owner_userid, " +
    "personal = excluded.personal, archived = excluded.archived, dialog_id = excluded.dialog_id, " +
    "member_ids_json = CASE WHEN excluded.member_ids_json = '[]' THEN projects_cache.member_ids_json ELSE excluded.member_ids_json END, " +
    "task_num = excluded.task_num, task_complete = excluded.task_complete, " +
    "created_at_ms = CASE WHEN excluded.created_at_ms > 0 THEN excluded.created_at_ms ELSE projects_cache.created_at_ms END, " +
    "updated_at_ms = CASE WHEN excluded.updated_at_ms > 0 THEN excluded.updated_at_ms ELSE projects_cache.updated_at_ms END, " +
    "synced_at_ms = excluded.synced_at_ms",
  ) catch {
    e => raise @plugin_kit.Internal("upsert_project: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, p.project_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, p.name) catch { _ => () }
  stmt.bind(index=3, p.description) catch { _ => () }
  stmt.bind(index=4, p.owner_userid.to_int64()) catch { _ => () }
  stmt.bind(index=5, if p.personal { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=6, if p.archived { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=7, p.dialog_id.to_int64()) catch { _ => () }
  stmt.bind(index=8, encode_int_array_json(p.member_ids)) catch { _ => () }
  stmt.bind(index=9, p.task_num.to_int64()) catch { _ => () }
  stmt.bind(index=10, p.task_complete.to_int64()) catch { _ => () }
  stmt.bind(index=11, p.created_at_ms) catch { _ => () }
  stmt.bind(index=12, p.updated_at_ms) catch { _ => () }
  stmt.bind(index=13, p.synced_at_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("upsert_project step: \{@debug.to_string(e)}")
  }
}

///|
/// Replace a user's project access mapping after a successful user-scoped project list sync.
pub fn Store::replace_user_project_access(
  self : Store,
  userid : Int32,
  project_ids : Array[Int32],
  synced_at_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let del = self.conn.prepare("DELETE FROM project_access WHERE userid = ?1") catch {
    e => raise @plugin_kit.Internal("clear_project_access: \{@debug.to_string(e)}")
  }
  defer (del.finalize() catch { _ => () })
  del.bind(index=1, userid.to_int64()) catch { _ => () }
  let _ = del.step() catch { _ => false }

  for pid in project_ids {
    if pid <= 0 {
      continue
    }
    let ins = self.conn.prepare(
      "INSERT OR REPLACE INTO project_access (userid, project_id, synced_at_ms) VALUES (?1, ?2, ?3)",
    ) catch {
      e => raise @plugin_kit.Internal("ins_project_access: \{@debug.to_string(e)}")
    }
    ins.bind(index=1, userid.to_int64()) catch { _ => () }
    ins.bind(index=2, pid.to_int64()) catch { _ => () }
    ins.bind(index=3, synced_at_ms) catch { _ => () }
    let _ = ins.step() catch { _ => false }
    ins.finalize() catch { _ => () }
  }
}

///|
/// Grant project_access entries based on project member_ids (useful during background service sync).
pub fn Store::grant_project_member_access(
  self : Store,
  project_id : Int32,
  member_ids : Array[Int32],
  synced_at_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  for uid in member_ids {
    if uid <= 0 {
      continue
    }
    let ins = self.conn.prepare(
      "INSERT OR REPLACE INTO project_access (userid, project_id, synced_at_ms) VALUES (?1, ?2, ?3)",
    ) catch {
      e => raise @plugin_kit.Internal("grant_member_access: \{@debug.to_string(e)}")
    }
    ins.bind(index=1, uid.to_int64()) catch { _ => () }
    ins.bind(index=2, project_id.to_int64()) catch { _ => () }
    ins.bind(index=3, synced_at_ms) catch { _ => () }
    let _ = ins.step() catch { _ => false }
    ins.finalize() catch { _ => () }
  }
}

///|
pub fn Store::upsert_task(
  self : Store,
  t : TaskRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO tasks_cache " +
    "(task_id, project_id, parent_id, column_id, column_name, name, p_level, p_name, p_color, flow_item_name, owner_userid, assignee_ids_json, start_at_ms, end_at_ms, complete_at_ms, created_at_ms, updated_at_ms, archived, deleted, synced_at_ms) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20) " +
    "ON CONFLICT(task_id) DO UPDATE SET " +
    "project_id = excluded.project_id, parent_id = excluded.parent_id, column_id = excluded.column_id, " +
    "column_name = excluded.column_name, name = excluded.name, p_level = excluded.p_level, " +
    "p_name = excluded.p_name, p_color = excluded.p_color, flow_item_name = excluded.flow_item_name, " +
    "owner_userid = excluded.owner_userid, assignee_ids_json = excluded.assignee_ids_json, " +
    "start_at_ms = excluded.start_at_ms, end_at_ms = excluded.end_at_ms, complete_at_ms = excluded.complete_at_ms, " +
    "created_at_ms = CASE WHEN excluded.created_at_ms > 0 THEN excluded.created_at_ms ELSE tasks_cache.created_at_ms END, " +
    "updated_at_ms = excluded.updated_at_ms, archived = excluded.archived, deleted = excluded.deleted, " +
    "synced_at_ms = excluded.synced_at_ms",
  ) catch {
    e => raise @plugin_kit.Internal("upsert_task: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, t.task_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, t.project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, t.parent_id.to_int64()) catch { _ => () }
  stmt.bind(index=4, t.column_id.to_int64()) catch { _ => () }
  stmt.bind(index=5, t.column_name) catch { _ => () }
  stmt.bind(index=6, t.name) catch { _ => () }
  stmt.bind(index=7, t.p_level.to_int64()) catch { _ => () }
  stmt.bind(index=8, t.p_name) catch { _ => () }
  stmt.bind(index=9, t.p_color) catch { _ => () }
  stmt.bind(index=10, t.flow_item_name) catch { _ => () }
  stmt.bind(index=11, t.owner_userid.to_int64()) catch { _ => () }
  stmt.bind(index=12, encode_int_array_json(t.assignee_ids)) catch { _ => () }
  stmt.bind(index=13, t.start_at_ms) catch { _ => () }
  stmt.bind(index=14, t.end_at_ms) catch { _ => () }
  stmt.bind(index=15, t.complete_at_ms) catch { _ => () }
  stmt.bind(index=16, t.created_at_ms) catch { _ => () }
  stmt.bind(index=17, t.updated_at_ms) catch { _ => () }
  stmt.bind(index=18, if t.archived { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=19, if t.deleted { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=20, t.synced_at_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("upsert_task step: \{@debug.to_string(e)}")
  }
}

///|
/// Mark previously cached tasks in `project_id` that were NOT seen in this full project sync batch as deleted.
pub fn Store::prune_stale_project_tasks(
  self : Store,
  project_id : Int32,
  sync_stamp_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE tasks_cache SET deleted = 1 WHERE project_id = ?1 AND synced_at_ms < ?2 AND deleted = 0",
  ) catch {
    e => raise @plugin_kit.Internal("prune_stale_tasks: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, sync_stamp_ms) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
fn read_project_row(stmt : @sqlite3.Statement) -> ProjectRecord {
  let pid : Int64 = stmt.column(index=0) catch { _ => 0L }
  let name : String = stmt.column(index=1) catch { _ => "" }
  let description : String = stmt.column(index=2) catch { _ => "" }
  let owner : Int64 = stmt.column(index=3) catch { _ => 0L }
  let personal : Int64 = stmt.column(index=4) catch { _ => 0L }
  let archived : Int64 = stmt.column(index=5) catch { _ => 0L }
  let dialog_id : Int64 = stmt.column(index=6) catch { _ => 0L }
  let members_json : String = stmt.column(index=7) catch { _ => "[]" }
  let task_num : Int64 = stmt.column(index=8) catch { _ => 0L }
  let task_complete : Int64 = stmt.column(index=9) catch { _ => 0L }
  let created_ms : Int64 = stmt.column(index=10) catch { _ => 0L }
  let updated_ms : Int64 = stmt.column(index=11) catch { _ => 0L }
  let synced_ms : Int64 = stmt.column(index=12) catch { _ => 0L }
  {
    project_id: pid.to_int(),
    name,
    description,
    owner_userid: owner.to_int(),
    personal: personal != 0L,
    archived: archived != 0L,
    dialog_id: dialog_id.to_int(),
    member_ids: decode_int_array_json(members_json),
    task_num: task_num.to_int(),
    task_complete: task_complete.to_int(),
    created_at_ms: created_ms,
    updated_at_ms: updated_ms,
    synced_at_ms: synced_ms,
  }
}

///|
/// List projects visible to `userid` (admins see all active projects; normal members see only projects in `project_access`).
pub fn Store::list_visible_projects(
  self : Store,
  userid : Int32,
  is_admin : Bool,
  filter_project_ids~ : Array[Int32] = [],
) -> Array[ProjectRecord] raise @plugin_kit.ApiFail {
  let sql = if is_admin {
    "SELECT project_id, name, description, owner_userid, personal, archived, dialog_id, member_ids_json, task_num, task_complete, created_at_ms, updated_at_ms, synced_at_ms " +
    "FROM projects_cache WHERE archived = 0 AND personal = 0 ORDER BY synced_at_ms DESC, project_id DESC"
  } else {
    "SELECT p.project_id, p.name, p.description, p.owner_userid, p.personal, p.archived, p.dialog_id, p.member_ids_json, p.task_num, p.task_complete, p.created_at_ms, p.updated_at_ms, p.synced_at_ms " +
    "FROM projects_cache p INNER JOIN project_access a ON a.project_id = p.project_id " +
    "WHERE a.userid = ?1 AND p.archived = 0 AND p.personal = 0 ORDER BY p.synced_at_ms DESC, p.project_id DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_visible_projects: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if !is_admin {
    stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  }
  let out : Array[ProjectRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec = read_project_row(stmt)
    if filter_project_ids.is_empty() ||
      filter_project_ids.contains(rec.project_id) {
      out.push(rec)
    }
  }
  out
}

///|
fn read_task_row(stmt : @sqlite3.Statement) -> TaskRecord {
  let tid : Int64 = stmt.column(index=0) catch { _ => 0L }
  let pid : Int64 = stmt.column(index=1) catch { _ => 0L }
  let parent_id : Int64 = stmt.column(index=2) catch { _ => 0L }
  let col_id : Int64 = stmt.column(index=3) catch { _ => 0L }
  let col_name : String = stmt.column(index=4) catch { _ => "" }
  let name : String = stmt.column(index=5) catch { _ => "" }
  let p_level : Int64 = stmt.column(index=6) catch { _ => 0L }
  let p_name : String = stmt.column(index=7) catch { _ => "" }
  let p_color : String = stmt.column(index=8) catch { _ => "" }
  let flow_name : String = stmt.column(index=9) catch { _ => "" }
  let owner : Int64 = stmt.column(index=10) catch { _ => 0L }
  let assignees_json : String = stmt.column(index=11) catch { _ => "[]" }
  let start_ms : Int64 = stmt.column(index=12) catch { _ => 0L }
  let end_ms : Int64 = stmt.column(index=13) catch { _ => 0L }
  let comp_ms : Int64 = stmt.column(index=14) catch { _ => 0L }
  let created_ms : Int64 = stmt.column(index=15) catch { _ => 0L }
  let updated_ms : Int64 = stmt.column(index=16) catch { _ => 0L }
  let archived : Int64 = stmt.column(index=17) catch { _ => 0L }
  let deleted : Int64 = stmt.column(index=18) catch { _ => 0L }
  let synced_ms : Int64 = stmt.column(index=19) catch { _ => 0L }
  {
    task_id: tid.to_int(),
    project_id: pid.to_int(),
    parent_id: parent_id.to_int(),
    column_id: col_id.to_int(),
    column_name: col_name,
    name,
    p_level: p_level.to_int(),
    p_name,
    p_color,
    flow_item_name: flow_name,
    owner_userid: owner.to_int(),
    assignee_ids: decode_int_array_json(assignees_json),
    start_at_ms: start_ms,
    end_at_ms: end_ms,
    complete_at_ms: comp_ms,
    created_at_ms: created_ms,
    updated_at_ms: updated_ms,
    archived: archived != 0L,
    deleted: deleted != 0L,
    synced_at_ms: synced_ms,
  }
}

///|
pub fn Store::list_tasks_for_projects(
  self : Store,
  project_ids : Array[Int32],
) -> Array[TaskRecord] raise @plugin_kit.ApiFail {
  if project_ids.is_empty() {
    return []
  }
  let allowed : Map[Int32, Bool] = Map([])
  for pid in project_ids {
    allowed[pid] = true
  }
  let stmt = self.conn.prepare(
    "SELECT task_id, project_id, parent_id, column_id, column_name, name, p_level, p_name, p_color, flow_item_name, owner_userid, assignee_ids_json, start_at_ms, end_at_ms, complete_at_ms, created_at_ms, updated_at_ms, archived, deleted, synced_at_ms " +
    "FROM tasks_cache WHERE deleted = 0 AND archived = 0 ORDER BY task_id DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_tasks_for_projects: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[TaskRecord] = []
  while (stmt.step() catch { _ => false }) {
    let t = read_task_row(stmt)
    if allowed.contains(t.project_id) {
      out.push(t)
    }
  }
  out
}

///|
pub fn Store::get_task_by_id(
  self : Store,
  task_id : Int32,
) -> TaskRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT task_id, project_id, parent_id, column_id, column_name, name, p_level, p_name, p_color, flow_item_name, owner_userid, assignee_ids_json, start_at_ms, end_at_ms, complete_at_ms, created_at_ms, updated_at_ms, archived, deleted, synced_at_ms " +
    "FROM tasks_cache WHERE task_id = ?1 AND deleted = 0",
  ) catch {
    e => raise @plugin_kit.Internal("get_task_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, task_id.to_int64()) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_task_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_project_by_id(
  self : Store,
  project_id : Int32,
) -> ProjectRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT project_id, name, description, owner_userid, personal, archived, dialog_id, member_ids_json, task_num, task_complete, created_at_ms, updated_at_ms, synced_at_ms " +
    "FROM projects_cache WHERE project_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_project_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id.to_int64()) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_project_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::user_can_access_project(
  self : Store,
  userid : Int32,
  is_admin : Bool,
  project_id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  if is_admin {
    return true
  }
  let stmt = self.conn.prepare(
    "SELECT 1 FROM project_access WHERE userid = ?1 AND project_id = ?2 LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("user_can_access: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
  stmt.step() catch { _ => false }
}

// ---- Daily Snapshots ----

///|
pub fn Store::upsert_daily_snapshot(
  self : Store,
  snap : DailySnapshotRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO daily_snapshots " +
    "(snap_date, project_id, total_tasks, completed_tasks, in_progress_tasks, overdue_tasks, stale_tasks, on_time_completed, completed_with_due, health_score, health_status, recorded_at_ms) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12) " +
    "ON CONFLICT(snap_date, project_id) DO UPDATE SET " +
    "total_tasks = excluded.total_tasks, completed_tasks = excluded.completed_tasks, " +
    "in_progress_tasks = excluded.in_progress_tasks, overdue_tasks = excluded.overdue_tasks, " +
    "stale_tasks = excluded.stale_tasks, on_time_completed = excluded.on_time_completed, " +
    "completed_with_due = excluded.completed_with_due, health_score = excluded.health_score, " +
    "health_status = excluded.health_status, recorded_at_ms = excluded.recorded_at_ms",
  ) catch {
    e => raise @plugin_kit.Internal("upsert_daily_snapshot: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, snap.snap_date) catch { _ => () }
  stmt.bind(index=2, snap.project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, snap.total_tasks.to_int64()) catch { _ => () }
  stmt.bind(index=4, snap.completed_tasks.to_int64()) catch { _ => () }
  stmt.bind(index=5, snap.in_progress_tasks.to_int64()) catch { _ => () }
  stmt.bind(index=6, snap.overdue_tasks.to_int64()) catch { _ => () }
  stmt.bind(index=7, snap.stale_tasks.to_int64()) catch { _ => () }
  stmt.bind(index=8, snap.on_time_completed.to_int64()) catch { _ => () }
  stmt.bind(index=9, snap.completed_with_due.to_int64()) catch { _ => () }
  stmt.bind(index=10, snap.health_score.to_int64()) catch { _ => () }
  stmt.bind(index=11, snap.health_status) catch { _ => () }
  stmt.bind(index=12, snap.recorded_at_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "upsert_daily_snapshot step: \{@debug.to_string(e)}",
      )
  }
}

///|
pub fn Store::list_snapshots(
  self : Store,
  project_ids : Array[Int32],
  start_date : String,
  end_date : String,
) -> Array[DailySnapshotRecord] raise @plugin_kit.ApiFail {
  if project_ids.is_empty() {
    return []
  }
  let allowed : Map[Int32, Bool] = Map([])
  for pid in project_ids {
    allowed[pid] = true
  }
  let stmt = self.conn.prepare(
    "SELECT snap_date, project_id, total_tasks, completed_tasks, in_progress_tasks, overdue_tasks, stale_tasks, on_time_completed, completed_with_due, health_score, health_status, recorded_at_ms " +
    "FROM daily_snapshots WHERE snap_date >= ?1 AND snap_date <= ?2 ORDER BY snap_date ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_snapshots: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, start_date) catch { _ => () }
  stmt.bind(index=2, end_date) catch { _ => () }
  let out : Array[DailySnapshotRecord] = []
  while (stmt.step() catch { _ => false }) {
    let pid : Int64 = stmt.column(index=1) catch { _ => 0L }
    let pid32 = pid.to_int()
    if !allowed.contains(pid32) {
      continue
    }
    let snap_date : String = stmt.column(index=0) catch { _ => "" }
    let tot : Int64 = stmt.column(index=2) catch { _ => 0L }
    let comp : Int64 = stmt.column(index=3) catch { _ => 0L }
    let inp : Int64 = stmt.column(index=4) catch { _ => 0L }
    let ov : Int64 = stmt.column(index=5) catch { _ => 0L }
    let st : Int64 = stmt.column(index=6) catch { _ => 0L }
    let otc : Int64 = stmt.column(index=7) catch { _ => 0L }
    let cwd : Int64 = stmt.column(index=8) catch { _ => 0L }
    let hs : Int64 = stmt.column(index=9) catch { _ => 100L }
    let hst : String = stmt.column(index=10) catch { _ => "green" }
    let rec_ms : Int64 = stmt.column(index=11) catch { _ => 0L }
    out.push({
      snap_date,
      project_id: pid32,
      total_tasks: tot.to_int(),
      completed_tasks: comp.to_int(),
      in_progress_tasks: inp.to_int(),
      overdue_tasks: ov.to_int(),
      stale_tasks: st.to_int(),
      on_time_completed: otc.to_int(),
      completed_with_due: cwd.to_int(),
      health_score: hs.to_int(),
      health_status: hst,
      recorded_at_ms: rec_ms,
    })
  }
  out
}

// ---- Sync Runs ----

///|
pub fn Store::insert_sync_run(
  self : Store,
  run : SyncRunRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO sync_runs (id, trigger_type, triggered_by, status, projects_synced, tasks_synced, error_message, started_at_ms, finished_at_ms) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_sync_run: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, run.id) catch { _ => () }
  stmt.bind(index=2, run.trigger_type) catch { _ => () }
  stmt.bind(index=3, run.triggered_by.to_int64()) catch { _ => () }
  stmt.bind(index=4, run.status) catch { _ => () }
  stmt.bind(index=5, run.projects_synced.to_int64()) catch { _ => () }
  stmt.bind(index=6, run.tasks_synced.to_int64()) catch { _ => () }
  stmt.bind(index=7, run.error_message) catch { _ => () }
  stmt.bind(index=8, run.started_at_ms) catch { _ => () }
  stmt.bind(index=9, run.finished_at_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_sync_run step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::list_recent_sync_runs(
  self : Store,
  limit~ : Int32 = 10,
) -> Array[SyncRunRecord] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, trigger_type, triggered_by, status, projects_synced, tasks_synced, error_message, started_at_ms, finished_at_ms " +
    "FROM sync_runs ORDER BY started_at_ms DESC LIMIT ?1",
  ) catch {
    e => raise @plugin_kit.Internal("list_sync_runs: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, limit.to_int64()) catch { _ => () }
  let out : Array[SyncRunRecord] = []
  while (stmt.step() catch { _ => false }) {
    let id : String = stmt.column(index=0) catch { _ => "" }
    let trigger_type : String = stmt.column(index=1) catch { _ => "manual" }
    let triggered_by : Int64 = stmt.column(index=2) catch { _ => 0L }
    let status : String = stmt.column(index=3) catch { _ => "success" }
    let ps : Int64 = stmt.column(index=4) catch { _ => 0L }
    let ts : Int64 = stmt.column(index=5) catch { _ => 0L }
    let err : String = stmt.column(index=6) catch { _ => "" }
    let s_ms : Int64 = stmt.column(index=7) catch { _ => 0L }
    let f_ms : Int64 = stmt.column(index=8) catch { _ => 0L }
    out.push({
      id,
      trigger_type,
      triggered_by: triggered_by.to_int(),
      status,
      projects_synced: ps.to_int(),
      tasks_synced: ts.to_int(),
      error_message: err,
      started_at_ms: s_ms,
      finished_at_ms: f_ms,
    })
  }
  out
}

///|
pub fn Store::get_latest_sync_run(
  self : Store,
) -> SyncRunRecord? raise @plugin_kit.ApiFail {
  let list = self.list_recent_sync_runs(limit=1)
  if list.is_empty() { None } else { Some(list[0]) }
}

///|
pub fn Store::list_distinct_access_users(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT DISTINCT userid FROM project_access WHERE userid > 0 LIMIT 100",
  ) catch {
    e => raise @plugin_kit.Internal("list_access_users: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[Int32] = []
  while (stmt.step() catch { _ => false }) {
    let u : Int64 = stmt.column(index=0) catch { _ => 0L }
    if u > 0L {
      out.push(u.to_int())
    }
  }
  out
}

// ---- Saved Custom Report Views CRUD ----

///|
fn read_saved_view_row(stmt : @sqlite3.Statement) -> SavedViewRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let owner : Int64 = stmt.column(index=1) catch { _ => 0L }
  let shared : Int64 = stmt.column(index=2) catch { _ => 0L }
  let name : String = stmt.column(index=3) catch { _ => "" }
  let desc : String = stmt.column(index=4) catch { _ => "" }
  let pids_json : String = stmt.column(index=5) catch { _ => "[]" }
  let preset : String = stmt.column(index=6) catch { _ => "30d" }
  let sdate : String = stmt.column(index=7) catch { _ => "" }
  let edate : String = stmt.column(index=8) catch { _ => "" }
  let group_by : String = stmt.column(index=9) catch { _ => "project" }
  let risk_filter : String = stmt.column(index=10) catch { _ => "all" }
  let c_ms : Int64 = stmt.column(index=11) catch { _ => 0L }
  let u_ms : Int64 = stmt.column(index=12) catch { _ => 0L }
  {
    id,
    owner_userid: owner.to_int(),
    is_shared: shared != 0L,
    name,
    description: desc,
    project_ids: decode_int_array_json(pids_json),
    date_range_preset: preset,
    start_date: sdate,
    end_date: edate,
    group_by,
    risk_filter,
    created_at_ms: c_ms,
    updated_at_ms: u_ms,
  }
}

///|
pub fn Store::list_saved_views(
  self : Store,
  userid : Int32,
) -> Array[SavedViewRecord] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, owner_userid, is_shared, name, description, project_ids_json, date_range_preset, start_date, end_date, group_by, risk_filter, created_at_ms, updated_at_ms " +
    "FROM saved_views WHERE owner_userid = ?1 OR is_shared = 1 ORDER BY updated_at_ms DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_saved_views: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  let out : Array[SavedViewRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_saved_view_row(stmt))
  }
  out
}

///|
pub fn Store::get_saved_view(
  self : Store,
  id : String,
) -> SavedViewRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, owner_userid, is_shared, name, description, project_ids_json, date_range_preset, start_date, end_date, group_by, risk_filter, created_at_ms, updated_at_ms " +
    "FROM saved_views WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_saved_view: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_saved_view_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_saved_view(
  self : Store,
  owner_userid : Int32,
  name : String,
  description~ : String = "",
  is_shared~ : Bool = false,
  project_ids~ : Array[Int32] = [],
  date_range_preset~ : String = "30d",
  start_date~ : String = "",
  end_date~ : String = "",
  group_by~ : String = "project",
  risk_filter~ : String = "all",
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> SavedViewRecord raise @plugin_kit.ApiFail {
  let id = "view_" + self.random_hex_sync(8)
  let stmt = self.conn.prepare(
    "INSERT INTO saved_views (id, owner_userid, is_shared, name, description, project_ids_json, date_range_preset, start_date, end_date, group_by, risk_filter, created_at_ms, updated_at_ms) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
  ) catch {
    e => raise @plugin_kit.Internal("create_saved_view: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, owner_userid.to_int64()) catch { _ => () }
  stmt.bind(index=3, if is_shared { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=4, name) catch { _ => () }
  stmt.bind(index=5, description) catch { _ => () }
  stmt.bind(index=6, encode_int_array_json(project_ids)) catch { _ => () }
  stmt.bind(index=7, date_range_preset) catch { _ => () }
  stmt.bind(index=8, start_date) catch { _ => () }
  stmt.bind(index=9, end_date) catch { _ => () }
  stmt.bind(index=10, group_by) catch { _ => () }
  stmt.bind(index=11, risk_filter) catch { _ => () }
  stmt.bind(index=12, now_ms) catch { _ => () }
  stmt.bind(index=13, now_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_saved_view step: \{@debug.to_string(e)}")
  }
  {
    id,
    owner_userid,
    is_shared,
    name,
    description,
    project_ids,
    date_range_preset,
    start_date,
    end_date,
    group_by,
    risk_filter,
    created_at_ms: now_ms,
    updated_at_ms: now_ms,
  }
}

///|
pub fn Store::update_saved_view(
  self : Store,
  id : String,
  name? : String,
  description? : String,
  is_shared? : Bool,
  project_ids? : Array[Int32],
  date_range_preset? : String,
  start_date? : String,
  end_date? : String,
  group_by? : String,
  risk_filter? : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> SavedViewRecord? raise @plugin_kit.ApiFail {
  let prev = match self.get_saved_view(id) {
    Some(v) => v
    None => return None
  }
  let next : SavedViewRecord = {
    ..prev,
    name: name.unwrap_or(prev.name),
    description: description.unwrap_or(prev.description),
    is_shared: is_shared.unwrap_or(prev.is_shared),
    project_ids: project_ids.unwrap_or(prev.project_ids),
    date_range_preset: date_range_preset.unwrap_or(prev.date_range_preset),
    start_date: start_date.unwrap_or(prev.start_date),
    end_date: end_date.unwrap_or(prev.end_date),
    group_by: group_by.unwrap_or(prev.group_by),
    risk_filter: risk_filter.unwrap_or(prev.risk_filter),
    updated_at_ms: now_ms,
  }
  let stmt = self.conn.prepare(
    "UPDATE saved_views SET is_shared = ?1, name = ?2, description = ?3, project_ids_json = ?4, date_range_preset = ?5, start_date = ?6, end_date = ?7, group_by = ?8, risk_filter = ?9, updated_at_ms = ?10 WHERE id = ?11",
  ) catch {
    e => raise @plugin_kit.Internal("update_saved_view: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, if next.is_shared { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=2, next.name) catch { _ => () }
  stmt.bind(index=3, next.description) catch { _ => () }
  stmt.bind(index=4, encode_int_array_json(next.project_ids)) catch { _ => () }
  stmt.bind(index=5, next.date_range_preset) catch { _ => () }
  stmt.bind(index=6, next.start_date) catch { _ => () }
  stmt.bind(index=7, next.end_date) catch { _ => () }
  stmt.bind(index=8, next.group_by) catch { _ => () }
  stmt.bind(index=9, next.risk_filter) catch { _ => () }
  stmt.bind(index=10, next.updated_at_ms) catch { _ => () }
  stmt.bind(index=11, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_saved_view step: \{@debug.to_string(e)}")
  }
  Some(next)
}

///|
pub fn Store::delete_saved_view(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM saved_views WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_saved_view: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.last_changes() > 0
}

// ---- Weekly Report Schedules CRUD ----

///|
fn read_weekly_schedule_row(stmt : @sqlite3.Statement) -> WeeklyReportSchedule {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let name : String = stmt.column(index=1) catch { _ => "" }
  let enabled : Int64 = stmt.column(index=2) catch { _ => 1L }
  let dow : Int64 = stmt.column(index=3) catch { _ => 5L }
  let send_time : String = stmt.column(index=4) catch { _ => "17:00" }
  let dlg_json : String = stmt.column(index=5) catch { _ => "[]" }
  let usr_json : String = stmt.column(index=6) catch { _ => "[]" }
  let pids_json : String = stmt.column(index=7) catch { _ => "[]" }
  let inc_ov : Int64 = stmt.column(index=8) catch { _ => 1L }
  let inc_rk : Int64 = stmt.column(index=9) catch { _ => 1L }
  let lsw : String = stmt.column(index=10) catch { _ => "" }
  let lsa : Int64 = stmt.column(index=11) catch { _ => 0L }
  let cby : Int64 = stmt.column(index=12) catch { _ => 0L }
  let cms : Int64 = stmt.column(index=13) catch { _ => 0L }
  let ums : Int64 = stmt.column(index=14) catch { _ => 0L }
  {
    id,
    name,
    enabled: enabled != 0L,
    day_of_week: dow.to_int(),
    send_time,
    target_dialog_ids: decode_int_array_json(dlg_json),
    target_user_ids: decode_int_array_json(usr_json),
    project_ids: decode_int_array_json(pids_json),
    include_overload: inc_ov != 0L,
    include_risks: inc_rk != 0L,
    last_sent_week: lsw,
    last_sent_at_ms: lsa,
    created_by: cby.to_int(),
    created_at_ms: cms,
    updated_at_ms: ums,
  }
}

///|
pub fn Store::list_weekly_schedules(
  self : Store,
) -> Array[WeeklyReportSchedule] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, enabled, day_of_week, send_time, target_dialog_ids_json, target_user_ids_json, project_ids_json, include_overload, include_risks, last_sent_week, last_sent_at_ms, created_by, created_at_ms, updated_at_ms " +
    "FROM weekly_report_schedules ORDER BY updated_at_ms DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_weekly_schedules: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[WeeklyReportSchedule] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_weekly_schedule_row(stmt))
  }
  out
}

///|
pub fn Store::get_weekly_schedule(
  self : Store,
  id : String,
) -> WeeklyReportSchedule? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, enabled, day_of_week, send_time, target_dialog_ids_json, target_user_ids_json, project_ids_json, include_overload, include_risks, last_sent_week, last_sent_at_ms, created_by, created_at_ms, updated_at_ms " +
    "FROM weekly_report_schedules WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_weekly_schedule: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_weekly_schedule_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_weekly_schedule(
  self : Store,
  name : String,
  created_by : Int32,
  enabled~ : Bool = true,
  day_of_week~ : Int32 = 5,
  send_time~ : String = "17:00",
  target_dialog_ids~ : Array[Int32] = [],
  target_user_ids~ : Array[Int32] = [],
  project_ids~ : Array[Int32] = [],
  include_overload~ : Bool = true,
  include_risks~ : Bool = true,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> WeeklyReportSchedule raise @plugin_kit.ApiFail {
  let id = "wrep_" + self.random_hex_sync(8)
  let stmt = self.conn.prepare(
    "INSERT INTO weekly_report_schedules (id, name, enabled, day_of_week, send_time, target_dialog_ids_json, target_user_ids_json, project_ids_json, include_overload, include_risks, last_sent_week, last_sent_at_ms, created_by, created_at_ms, updated_at_ms) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, '', 0, ?11, ?12, ?13)",
  ) catch {
    e => raise @plugin_kit.Internal("create_weekly_schedule: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, name) catch { _ => () }
  stmt.bind(index=3, if enabled { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=4, day_of_week.to_int64()) catch { _ => () }
  stmt.bind(index=5, send_time) catch { _ => () }
  stmt.bind(index=6, encode_int_array_json(target_dialog_ids)) catch { _ => () }
  stmt.bind(index=7, encode_int_array_json(target_user_ids)) catch { _ => () }
  stmt.bind(index=8, encode_int_array_json(project_ids)) catch { _ => () }
  stmt.bind(index=9, if include_overload { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=10, if include_risks { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=11, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=12, now_ms) catch { _ => () }
  stmt.bind(index=13, now_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "create_weekly_schedule step: \{@debug.to_string(e)}",
      )
  }
  {
    id,
    name,
    enabled,
    day_of_week,
    send_time,
    target_dialog_ids,
    target_user_ids,
    project_ids,
    include_overload,
    include_risks,
    last_sent_week: "",
    last_sent_at_ms: 0L,
    created_by,
    created_at_ms: now_ms,
    updated_at_ms: now_ms,
  }
}

///|
pub fn Store::update_weekly_schedule(
  self : Store,
  id : String,
  name? : String,
  enabled? : Bool,
  day_of_week? : Int32,
  send_time? : String,
  target_dialog_ids? : Array[Int32],
  target_user_ids? : Array[Int32],
  project_ids? : Array[Int32],
  include_overload? : Bool,
  include_risks? : Bool,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> WeeklyReportSchedule? raise @plugin_kit.ApiFail {
  let prev = match self.get_weekly_schedule(id) {
    Some(s) => s
    None => return None
  }
  let next : WeeklyReportSchedule = {
    ..prev,
    name: name.unwrap_or(prev.name),
    enabled: enabled.unwrap_or(prev.enabled),
    day_of_week: day_of_week.unwrap_or(prev.day_of_week),
    send_time: send_time.unwrap_or(prev.send_time),
    target_dialog_ids: target_dialog_ids.unwrap_or(prev.target_dialog_ids),
    target_user_ids: target_user_ids.unwrap_or(prev.target_user_ids),
    project_ids: project_ids.unwrap_or(prev.project_ids),
    include_overload: include_overload.unwrap_or(prev.include_overload),
    include_risks: include_risks.unwrap_or(prev.include_risks),
    updated_at_ms: now_ms,
  }
  let stmt = self.conn.prepare(
    "UPDATE weekly_report_schedules SET name = ?1, enabled = ?2, day_of_week = ?3, send_time = ?4, target_dialog_ids_json = ?5, target_user_ids_json = ?6, project_ids_json = ?7, include_overload = ?8, include_risks = ?9, updated_at_ms = ?10 WHERE id = ?11",
  ) catch {
    e => raise @plugin_kit.Internal("update_weekly_schedule: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next.name) catch { _ => () }
  stmt.bind(index=2, if next.enabled { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=3, next.day_of_week.to_int64()) catch { _ => () }
  stmt.bind(index=4, next.send_time) catch { _ => () }
  stmt.bind(index=5, encode_int_array_json(next.target_dialog_ids)) catch { _ => () }
  stmt.bind(index=6, encode_int_array_json(next.target_user_ids)) catch { _ => () }
  stmt.bind(index=7, encode_int_array_json(next.project_ids)) catch { _ => () }
  stmt.bind(index=8, if next.include_overload { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, if next.include_risks { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=10, next.updated_at_ms) catch { _ => () }
  stmt.bind(index=11, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "update_weekly_schedule step: \{@debug.to_string(e)}",
      )
  }
  Some(next)
}

///|
pub fn Store::mark_weekly_schedule_sent(
  self : Store,
  id : String,
  week_key : String,
  sent_at_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE weekly_report_schedules SET last_sent_week = ?1, last_sent_at_ms = ?2, updated_at_ms = ?2 WHERE id = ?3",
  ) catch {
    e => raise @plugin_kit.Internal("mark_weekly_sent: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, week_key) catch { _ => () }
  stmt.bind(index=2, sent_at_ms) catch { _ => () }
  stmt.bind(index=3, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::delete_weekly_schedule(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "DELETE FROM weekly_report_schedules WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("delete_weekly_schedule: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.last_changes() > 0
}
