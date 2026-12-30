///|
/// SQLite WAL persistence layer for DooTask Project Gantt (`${DATA_DIR}/gantt.db`).
/// Stores synced DooTask project/column/task caches, user project selection preferences,
/// task dependencies (FS/SS/FF), milestones, baseline snapshots, and read-only share links.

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
    #|  member_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  task_num INTEGER NOT NULL DEFAULT 0,
    #|  task_complete INTEGER NOT NULL DEFAULT 0,
    #|  created_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  synced_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE TABLE IF NOT EXISTS user_project_access (
    #|  userid INTEGER NOT NULL,
    #|  project_id INTEGER NOT NULL,
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  PRIMARY KEY (userid, project_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_upa_project ON user_project_access(project_id);
    #|CREATE TABLE IF NOT EXISTS columns_cache (
    #|  column_id INTEGER PRIMARY KEY,
    #|  project_id INTEGER NOT NULL,
    #|  name TEXT NOT NULL,
    #|  color TEXT NOT NULL DEFAULT '',
    #|  sort INTEGER NOT NULL DEFAULT 0,
    #|  synced_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_columns_project ON columns_cache(project_id, sort);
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
    #|  sort INTEGER NOT NULL DEFAULT 0,
    #|  synced_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks_cache(project_id, column_id, sort);
    #|CREATE TABLE IF NOT EXISTS user_preferences (
    #|  userid INTEGER PRIMARY KEY,
    #|  selected_project_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  default_scale TEXT NOT NULL DEFAULT '',
    #|  view_mode TEXT NOT NULL DEFAULT 'gantt',
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE TABLE IF NOT EXISTS task_dependencies (
    #|  id TEXT PRIMARY KEY,
    #|  project_id INTEGER NOT NULL DEFAULT 0,
    #|  predecessor_task_id INTEGER NOT NULL,
    #|  successor_task_id INTEGER NOT NULL,
    #|  dep_type TEXT NOT NULL DEFAULT 'FS',
    #|  lag_days INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  UNIQUE(predecessor_task_id, successor_task_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_deps_pred ON task_dependencies(predecessor_task_id);
    #|CREATE INDEX IF NOT EXISTS idx_deps_succ ON task_dependencies(successor_task_id);
    #|CREATE TABLE IF NOT EXISTS milestones (
    #|  id TEXT PRIMARY KEY,
    #|  project_id INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  target_date_ms INTEGER NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'upcoming',
    #|  color TEXT NOT NULL DEFAULT '#84c56a',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_milestones_project ON milestones(project_id, target_date_ms);
    #|CREATE TABLE IF NOT EXISTS baselines (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  note TEXT NOT NULL DEFAULT '',
    #|  project_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  task_count INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE TABLE IF NOT EXISTS baseline_items (
    #|  baseline_id TEXT NOT NULL,
    #|  task_id INTEGER NOT NULL,
    #|  project_id INTEGER NOT NULL,
    #|  task_name TEXT NOT NULL DEFAULT '',
    #|  start_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  end_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  PRIMARY KEY (baseline_id, task_id),
    #|  FOREIGN KEY (baseline_id) REFERENCES baselines(id) ON DELETE CASCADE
    #|);
    #|CREATE TABLE IF NOT EXISTS share_links (
    #|  id TEXT PRIMARY KEY,
    #|  token TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  project_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  baseline_id TEXT NOT NULL DEFAULT '',
    #|  allow_member_view INTEGER NOT NULL DEFAULT 1,
    #|  password_salt TEXT NOT NULL DEFAULT '',
    #|  password_hash TEXT NOT NULL DEFAULT '',
    #|  expires_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  revoked INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_shares_token ON share_links(token);
    #|CREATE TABLE IF NOT EXISTS known_admins (
    #|  userid INTEGER PRIMARY KEY,
    #|  updated_at_ms INTEGER NOT NULL DEFAULT 0
    #|);
  exec_sql(self.conn, schema)
}

///|
fn build_in_clause(ids : Array[Int32]) -> String {
  let parts : Array[String] = []
  for id in ids {
    parts.push(id.to_string())
  }
  parts.join(",")
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let stmt = self.conn.prepare(
    "INSERT INTO known_admins(userid, updated_at_ms) VALUES(?1, ?2) ON CONFLICT(userid) DO UPDATE SET updated_at_ms = excluded.updated_at_ms",
  ) catch {
    e => raise @plugin_kit.Internal("record_known_admin: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  stmt.bind(index=2, @plugin_kit.now_ms()) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
/// ---- Projects & Access ----
pub fn Store::upsert_project(
  self : Store,
  p : ProjectRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO projects_cache(project_id, name, description, owner_userid, personal, archived, member_ids_json, task_num, task_complete, created_at_ms, updated_at_ms, synced_at_ms) " +
    "VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12) " +
    "ON CONFLICT(project_id) DO UPDATE SET name=excluded.name, description=excluded.description, owner_userid=excluded.owner_userid, personal=excluded.personal, archived=excluded.archived, member_ids_json=excluded.member_ids_json, task_num=excluded.task_num, task_complete=excluded.task_complete, updated_at_ms=excluded.updated_at_ms, synced_at_ms=excluded.synced_at_ms",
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
  stmt.bind(index=7, encode_int_array_json(p.member_ids)) catch { _ => () }
  stmt.bind(index=8, p.task_num.to_int64()) catch { _ => () }
  stmt.bind(index=9, p.task_complete.to_int64()) catch { _ => () }
  stmt.bind(index=10, p.created_at_ms) catch { _ => () }
  stmt.bind(index=11, p.updated_at_ms) catch { _ => () }
  stmt.bind(index=12, p.synced_at_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("upsert_project step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::replace_user_project_access(
  self : Store,
  userid : Int32,
  project_ids : Array[Int32],
  now_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let del = self.conn.prepare(
    "DELETE FROM user_project_access WHERE userid = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("replace_upa del: \{@debug.to_string(e)}")
  }
  del.bind(index=1, userid.to_int64()) catch { _ => () }
  let _ = del.step() catch { _ => false }
  del.finalize() catch { _ => () }

  for pid in project_ids {
    if pid <= 0 {
      continue
    }
    let ins = self.conn.prepare(
      "INSERT OR REPLACE INTO user_project_access(userid, project_id, updated_at_ms) VALUES(?1, ?2, ?3)",
    ) catch {
      _ => continue
    }
    ins.bind(index=1, userid.to_int64()) catch { _ => () }
    ins.bind(index=2, pid.to_int64()) catch { _ => () }
    ins.bind(index=3, now_ms) catch { _ => () }
    let _ = ins.step() catch { _ => false }
    ins.finalize() catch { _ => () }
  }
}

///|
pub fn Store::grant_project_member_access(
  self : Store,
  project_id : Int32,
  user_ids : Array[Int32],
  now_ms : Int64,
) -> Unit {
  if project_id <= 0 {
    return
  }
  for uid in user_ids {
    if uid <= 0 {
      continue
    }
    let stmt = self.conn.prepare(
      "INSERT OR REPLACE INTO user_project_access(userid, project_id, updated_at_ms) VALUES(?1, ?2, ?3)",
    ) catch {
      _ => continue
    }
    stmt.bind(index=1, uid.to_int64()) catch { _ => () }
    stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
    stmt.bind(index=3, now_ms) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
    stmt.finalize() catch { _ => () }
  }
}

///|
fn read_project_row(stmt : @sqlite3.Statement) -> ProjectRecord {
  let pid : Int64 = stmt.column(index=0) catch { _ => 0L }
  let name : String = stmt.column(index=1) catch { _ => "" }
  let desc : String = stmt.column(index=2) catch { _ => "" }
  let owner : Int64 = stmt.column(index=3) catch { _ => 0L }
  let personal : Int64 = stmt.column(index=4) catch { _ => 0L }
  let archived : Int64 = stmt.column(index=5) catch { _ => 0L }
  let members_json : String = stmt.column(index=6) catch { _ => "[]" }
  let task_num : Int64 = stmt.column(index=7) catch { _ => 0L }
  let task_complete : Int64 = stmt.column(index=8) catch { _ => 0L }
  let created : Int64 = stmt.column(index=9) catch { _ => 0L }
  let updated : Int64 = stmt.column(index=10) catch { _ => 0L }
  let synced : Int64 = stmt.column(index=11) catch { _ => 0L }
  {
    project_id: pid.to_int(),
    name,
    description: desc,
    owner_userid: owner.to_int(),
    personal: personal != 0L,
    archived: archived != 0L,
    member_ids: decode_int_array_json(members_json),
    task_num: task_num.to_int(),
    task_complete: task_complete.to_int(),
    created_at_ms: created,
    updated_at_ms: updated,
    synced_at_ms: synced,
  }
}

///|
pub fn Store::list_visible_projects(
  self : Store,
  userid : Int32,
  is_admin : Bool,
) -> Array[ProjectRecord] raise @plugin_kit.ApiFail {
  let sql = if is_admin {
    "SELECT project_id, name, description, owner_userid, personal, archived, member_ids_json, task_num, task_complete, created_at_ms, updated_at_ms, synced_at_ms FROM projects_cache WHERE archived = 0 ORDER BY updated_at_ms DESC, project_id DESC"
  } else {
    "SELECT p.project_id, p.name, p.description, p.owner_userid, p.personal, p.archived, p.member_ids_json, p.task_num, p.task_complete, p.created_at_ms, p.updated_at_ms, p.synced_at_ms FROM projects_cache p INNER JOIN user_project_access a ON p.project_id = a.project_id WHERE a.userid = ?1 AND p.archived = 0 ORDER BY p.updated_at_ms DESC, p.project_id DESC"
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
    out.push(read_project_row(stmt))
  }
  out
}

///|
pub fn Store::list_projects_by_ids(
  self : Store,
  project_ids : Array[Int32],
) -> Array[ProjectRecord] raise @plugin_kit.ApiFail {
  if project_ids.is_empty() {
    return []
  }
  let in_sql = build_in_clause(project_ids)
  let stmt = self.conn.prepare(
    "SELECT project_id, name, description, owner_userid, personal, archived, member_ids_json, task_num, task_complete, created_at_ms, updated_at_ms, synced_at_ms FROM projects_cache WHERE project_id IN (\{in_sql}) ORDER BY project_id ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_projects_by_ids: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[ProjectRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_project_row(stmt))
  }
  out
}

///|
/// ---- Columns Cache ----
pub fn Store::replace_project_columns(
  self : Store,
  project_id : Int32,
  cols : Array[ColumnRecord],
) -> Unit raise @plugin_kit.ApiFail {
  let del = self.conn.prepare("DELETE FROM columns_cache WHERE project_id = ?1") catch {
    e => raise @plugin_kit.Internal("replace_columns del: \{@debug.to_string(e)}")
  }
  del.bind(index=1, project_id.to_int64()) catch { _ => () }
  let _ = del.step() catch { _ => false }
  del.finalize() catch { _ => () }

  for c in cols {
    let stmt = self.conn.prepare(
      "INSERT OR REPLACE INTO columns_cache(column_id, project_id, name, color, sort, synced_at_ms) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
    ) catch {
      _ => continue
    }
    stmt.bind(index=1, c.column_id.to_int64()) catch { _ => () }
    stmt.bind(index=2, c.project_id.to_int64()) catch { _ => () }
    stmt.bind(index=3, c.name) catch { _ => () }
    stmt.bind(index=4, c.color) catch { _ => () }
    stmt.bind(index=5, c.sort.to_int64()) catch { _ => () }
    stmt.bind(index=6, c.synced_at_ms) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
    stmt.finalize() catch { _ => () }
  }
}

///|
pub fn Store::list_columns_for_projects(
  self : Store,
  project_ids : Array[Int32],
) -> Array[ColumnRecord] raise @plugin_kit.ApiFail {
  if project_ids.is_empty() {
    return []
  }
  let in_sql = build_in_clause(project_ids)
  let stmt = self.conn.prepare(
    "SELECT column_id, project_id, name, color, sort, synced_at_ms FROM columns_cache WHERE project_id IN (\{in_sql}) ORDER BY project_id ASC, sort ASC, column_id ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_columns: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[ColumnRecord] = []
  while (stmt.step() catch { _ => false }) {
    let cid : Int64 = stmt.column(index=0) catch { _ => 0L }
    let pid : Int64 = stmt.column(index=1) catch { _ => 0L }
    let name : String = stmt.column(index=2) catch { _ => "" }
    let color : String = stmt.column(index=3) catch { _ => "" }
    let sort : Int64 = stmt.column(index=4) catch { _ => 0L }
    let synced : Int64 = stmt.column(index=5) catch { _ => 0L }
    out.push({
      column_id: cid.to_int(),
      project_id: pid.to_int(),
      name,
      color,
      sort: sort.to_int(),
      synced_at_ms: synced,
    })
  }
  out
}

///|
/// ---- Tasks Cache ----
pub fn Store::upsert_task(
  self : Store,
  t : TaskRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO tasks_cache(task_id, project_id, parent_id, column_id, column_name, name, p_level, p_name, p_color, flow_item_name, owner_userid, assignee_ids_json, start_at_ms, end_at_ms, complete_at_ms, created_at_ms, updated_at_ms, sort, synced_at_ms) " +
    "VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19) " +
    "ON CONFLICT(task_id) DO UPDATE SET project_id=excluded.project_id, parent_id=excluded.parent_id, column_id=excluded.column_id, column_name=excluded.column_name, name=excluded.name, p_level=excluded.p_level, p_name=excluded.p_name, p_color=excluded.p_color, flow_item_name=excluded.flow_item_name, owner_userid=excluded.owner_userid, assignee_ids_json=excluded.assignee_ids_json, start_at_ms=excluded.start_at_ms, end_at_ms=excluded.end_at_ms, complete_at_ms=excluded.complete_at_ms, updated_at_ms=excluded.updated_at_ms, sort=excluded.sort, synced_at_ms=excluded.synced_at_ms",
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
  stmt.bind(index=18, t.sort.to_int64()) catch { _ => () }
  stmt.bind(index=19, t.synced_at_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("upsert_task step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::prune_stale_project_tasks(
  self : Store,
  project_id : Int32,
  synced_at_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "DELETE FROM tasks_cache WHERE project_id = ?1 AND synced_at_ms < ?2",
  ) catch {
    e => raise @plugin_kit.Internal("prune_tasks: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, synced_at_ms) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::update_task_schedule_local(
  self : Store,
  task_id : Int32,
  start_at_ms : Int64,
  end_at_ms : Int64,
  updated_at_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE tasks_cache SET start_at_ms = ?1, end_at_ms = ?2, updated_at_ms = ?3 WHERE task_id = ?4",
  ) catch {
    e => raise @plugin_kit.Internal("update_task_schedule: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, start_at_ms) catch { _ => () }
  stmt.bind(index=2, end_at_ms) catch { _ => () }
  stmt.bind(index=3, updated_at_ms) catch { _ => () }
  stmt.bind(index=4, task_id.to_int64()) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
fn read_task_row(stmt : @sqlite3.Statement) -> TaskRecord {
  let tid : Int64 = stmt.column(index=0) catch { _ => 0L }
  let pid : Int64 = stmt.column(index=1) catch { _ => 0L }
  let parent : Int64 = stmt.column(index=2) catch { _ => 0L }
  let cid : Int64 = stmt.column(index=3) catch { _ => 0L }
  let cname : String = stmt.column(index=4) catch { _ => "" }
  let name : String = stmt.column(index=5) catch { _ => "" }
  let plevel : Int64 = stmt.column(index=6) catch { _ => 0L }
  let pname : String = stmt.column(index=7) catch { _ => "" }
  let pcolor : String = stmt.column(index=8) catch { _ => "" }
  let flow : String = stmt.column(index=9) catch { _ => "" }
  let owner : Int64 = stmt.column(index=10) catch { _ => 0L }
  let assignees_json : String = stmt.column(index=11) catch { _ => "[]" }
  let start_ms : Int64 = stmt.column(index=12) catch { _ => 0L }
  let end_ms : Int64 = stmt.column(index=13) catch { _ => 0L }
  let complete_ms : Int64 = stmt.column(index=14) catch { _ => 0L }
  let created_ms : Int64 = stmt.column(index=15) catch { _ => 0L }
  let updated_ms : Int64 = stmt.column(index=16) catch { _ => 0L }
  let sort : Int64 = stmt.column(index=17) catch { _ => 0L }
  let synced_ms : Int64 = stmt.column(index=18) catch { _ => 0L }
  {
    task_id: tid.to_int(),
    project_id: pid.to_int(),
    parent_id: parent.to_int(),
    column_id: cid.to_int(),
    column_name: cname,
    name,
    p_level: plevel.to_int(),
    p_name: pname,
    p_color: pcolor,
    flow_item_name: flow,
    owner_userid: owner.to_int(),
    assignee_ids: decode_int_array_json(assignees_json),
    start_at_ms: start_ms,
    end_at_ms: end_ms,
    complete_at_ms: complete_ms,
    created_at_ms: created_ms,
    updated_at_ms: updated_ms,
    sort: sort.to_int(),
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
  let in_sql = build_in_clause(project_ids)
  let stmt = self.conn.prepare(
    "SELECT task_id, project_id, parent_id, column_id, column_name, name, p_level, p_name, p_color, flow_item_name, owner_userid, assignee_ids_json, start_at_ms, end_at_ms, complete_at_ms, created_at_ms, updated_at_ms, sort, synced_at_ms FROM tasks_cache WHERE project_id IN (\{in_sql}) ORDER BY project_id ASC, column_id ASC, sort ASC, task_id ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_tasks: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[TaskRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_task_row(stmt))
  }
  out
}

///|
pub fn Store::get_task(
  self : Store,
  task_id : Int32,
) -> TaskRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT task_id, project_id, parent_id, column_id, column_name, name, p_level, p_name, p_color, flow_item_name, owner_userid, assignee_ids_json, start_at_ms, end_at_ms, complete_at_ms, created_at_ms, updated_at_ms, sort, synced_at_ms FROM tasks_cache WHERE task_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_task: \{@debug.to_string(e)}")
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
/// ---- User Preferences ----
pub fn Store::get_user_preference(
  self : Store,
  userid : Int32,
) -> UserPreference? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT userid, selected_project_ids_json, default_scale, view_mode, updated_at_ms FROM user_preferences WHERE userid = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_user_preference: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    let uid : Int64 = stmt.column(index=0) catch { _ => 0L }
    let pids_json : String = stmt.column(index=1) catch { _ => "[]" }
    let scale : String = stmt.column(index=2) catch { _ => "" }
    let view : String = stmt.column(index=3) catch { _ => "gantt" }
    let upd : Int64 = stmt.column(index=4) catch { _ => 0L }
    Some({
      userid: uid.to_int(),
      selected_project_ids: decode_int_array_json(pids_json),
      default_scale: scale,
      view_mode: view,
      updated_at_ms: upd,
    })
  } else {
    None
  }
}

///|
pub fn Store::save_user_preference(
  self : Store,
  pref : UserPreference,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO user_preferences(userid, selected_project_ids_json, default_scale, view_mode, updated_at_ms) " +
    "VALUES(?1, ?2, ?3, ?4, ?5) " +
    "ON CONFLICT(userid) DO UPDATE SET selected_project_ids_json=excluded.selected_project_ids_json, default_scale=excluded.default_scale, view_mode=excluded.view_mode, updated_at_ms=excluded.updated_at_ms",
  ) catch {
    e => raise @plugin_kit.Internal("save_user_preference: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, pref.userid.to_int64()) catch { _ => () }
  stmt.bind(index=2, encode_int_array_json(pref.selected_project_ids)) catch {
    _ => ()
  }
  stmt.bind(index=3, pref.default_scale) catch { _ => () }
  stmt.bind(index=4, pref.view_mode) catch { _ => () }
  stmt.bind(index=5, pref.updated_at_ms) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
/// ---- Dependencies ----
fn read_dependency_row(stmt : @sqlite3.Statement) -> DependencyRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let pid : Int64 = stmt.column(index=1) catch { _ => 0L }
  let pred : Int64 = stmt.column(index=2) catch { _ => 0L }
  let succ : Int64 = stmt.column(index=3) catch { _ => 0L }
  let dtype : String = stmt.column(index=4) catch { _ => "FS" }
  let lag : Int64 = stmt.column(index=5) catch { _ => 0L }
  let by : Int64 = stmt.column(index=6) catch { _ => 0L }
  let at : Int64 = stmt.column(index=7) catch { _ => 0L }
  {
    id,
    project_id: pid.to_int(),
    predecessor_task_id: pred.to_int(),
    successor_task_id: succ.to_int(),
    dep_type: dtype,
    lag_days: lag.to_int(),
    created_by: by.to_int(),
    created_at_ms: at,
  }
}

///|
pub fn Store::list_all_dependencies(
  self : Store,
) -> Array[DependencyRecord] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, project_id, predecessor_task_id, successor_task_id, dep_type, lag_days, created_by, created_at_ms FROM task_dependencies ORDER BY created_at_ms ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_all_deps: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[DependencyRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_dependency_row(stmt))
  }
  out
}

///|
pub fn Store::list_dependencies_for_tasks(
  self : Store,
  task_ids : Array[Int32],
) -> Array[DependencyRecord] raise @plugin_kit.ApiFail {
  if task_ids.is_empty() {
    return []
  }
  let in_sql = build_in_clause(task_ids)
  let stmt = self.conn.prepare(
    "SELECT id, project_id, predecessor_task_id, successor_task_id, dep_type, lag_days, created_by, created_at_ms FROM task_dependencies WHERE predecessor_task_id IN (\{in_sql}) AND successor_task_id IN (\{in_sql}) ORDER BY created_at_ms ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_deps_for_tasks: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[DependencyRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_dependency_row(stmt))
  }
  out
}

///|
pub fn Store::insert_dependency(
  self : Store,
  dep : DependencyRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO task_dependencies(id, project_id, predecessor_task_id, successor_task_id, dep_type, lag_days, created_by, created_at_ms) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_dependency: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, dep.id) catch { _ => () }
  stmt.bind(index=2, dep.project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, dep.predecessor_task_id.to_int64()) catch { _ => () }
  stmt.bind(index=4, dep.successor_task_id.to_int64()) catch { _ => () }
  stmt.bind(index=5, dep.dep_type) catch { _ => () }
  stmt.bind(index=6, dep.lag_days.to_int64()) catch { _ => () }
  stmt.bind(index=7, dep.created_by.to_int64()) catch { _ => () }
  stmt.bind(index=8, dep.created_at_ms) catch { _ => () }
  let _ = stmt.step() catch {
    _ =>
      raise @plugin_kit.Conflict(
        "DEPENDENCY_EXISTS",
        "该任务前后置依赖关系已存在",
      )
  }
}

///|
pub fn Store::delete_dependency(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM task_dependencies WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_dependency: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.last_changes() > 0
}

///|
/// ---- Milestones ----
fn read_milestone_row(stmt : @sqlite3.Statement) -> MilestoneRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let pid : Int64 = stmt.column(index=1) catch { _ => 0L }
  let title : String = stmt.column(index=2) catch { _ => "" }
  let target : Int64 = stmt.column(index=3) catch { _ => 0L }
  let status : String = stmt.column(index=4) catch { _ => "upcoming" }
  let color : String = stmt.column(index=5) catch { _ => "#84c56a" }
  let note : String = stmt.column(index=6) catch { _ => "" }
  let by : Int64 = stmt.column(index=7) catch { _ => 0L }
  let created : Int64 = stmt.column(index=8) catch { _ => 0L }
  let updated : Int64 = stmt.column(index=9) catch { _ => 0L }
  {
    id,
    project_id: pid.to_int(),
    title,
    target_date_ms: target,
    status,
    color,
    note,
    created_by: by.to_int(),
    created_at_ms: created,
    updated_at_ms: updated,
  }
}

///|
pub fn Store::list_milestones_for_projects(
  self : Store,
  project_ids : Array[Int32],
) -> Array[MilestoneRecord] raise @plugin_kit.ApiFail {
  if project_ids.is_empty() {
    return []
  }
  let in_sql = build_in_clause(project_ids)
  let stmt = self.conn.prepare(
    "SELECT id, project_id, title, target_date_ms, status, color, note, created_by, created_at_ms, updated_at_ms FROM milestones WHERE project_id IN (\{in_sql}) ORDER BY target_date_ms ASC, created_at_ms ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_milestones: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[MilestoneRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_milestone_row(stmt))
  }
  out
}

///|
pub fn Store::get_milestone(
  self : Store,
  id : String,
) -> MilestoneRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, project_id, title, target_date_ms, status, color, note, created_by, created_at_ms, updated_at_ms FROM milestones WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_milestone: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_milestone_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::insert_milestone(
  self : Store,
  m : MilestoneRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO milestones(id, project_id, title, target_date_ms, status, color, note, created_by, created_at_ms, updated_at_ms) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_milestone: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, m.id) catch { _ => () }
  stmt.bind(index=2, m.project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, m.title) catch { _ => () }
  stmt.bind(index=4, m.target_date_ms) catch { _ => () }
  stmt.bind(index=5, m.status) catch { _ => () }
  stmt.bind(index=6, m.color) catch { _ => () }
  stmt.bind(index=7, m.note) catch { _ => () }
  stmt.bind(index=8, m.created_by.to_int64()) catch { _ => () }
  stmt.bind(index=9, m.created_at_ms) catch { _ => () }
  stmt.bind(index=10, m.updated_at_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_milestone step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::update_milestone(
  self : Store,
  m : MilestoneRecord,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE milestones SET title = ?1, target_date_ms = ?2, status = ?3, color = ?4, note = ?5, updated_at_ms = ?6 WHERE id = ?7",
  ) catch {
    e => raise @plugin_kit.Internal("update_milestone: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, m.title) catch { _ => () }
  stmt.bind(index=2, m.target_date_ms) catch { _ => () }
  stmt.bind(index=3, m.status) catch { _ => () }
  stmt.bind(index=4, m.color) catch { _ => () }
  stmt.bind(index=5, m.note) catch { _ => () }
  stmt.bind(index=6, m.updated_at_ms) catch { _ => () }
  stmt.bind(index=7, m.id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.last_changes() > 0
}

///|
pub fn Store::delete_milestone(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM milestones WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_milestone: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.last_changes() > 0
}

///|
/// ---- Baselines ----
fn read_baseline_row(stmt : @sqlite3.Statement) -> BaselineRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let name : String = stmt.column(index=1) catch { _ => "" }
  let note : String = stmt.column(index=2) catch { _ => "" }
  let pids_json : String = stmt.column(index=3) catch { _ => "[]" }
  let cnt : Int64 = stmt.column(index=4) catch { _ => 0L }
  let by : Int64 = stmt.column(index=5) catch { _ => 0L }
  let by_name : String = stmt.column(index=6) catch { _ => "" }
  let created : Int64 = stmt.column(index=7) catch { _ => 0L }
  {
    id,
    name,
    note,
    project_ids: decode_int_array_json(pids_json),
    task_count: cnt.to_int(),
    created_by: by.to_int(),
    created_by_name: by_name,
    created_at_ms: created,
  }
}

///|
pub fn Store::insert_baseline(
  self : Store,
  b : BaselineRecord,
  items : Array[BaselineItemRecord],
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO baselines(id, name, note, project_ids_json, task_count, created_by, created_by_name, created_at_ms) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_baseline: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, b.id) catch { _ => () }
  stmt.bind(index=2, b.name) catch { _ => () }
  stmt.bind(index=3, b.note) catch { _ => () }
  stmt.bind(index=4, encode_int_array_json(b.project_ids)) catch { _ => () }
  stmt.bind(index=5, items.length().to_int64()) catch { _ => () }
  stmt.bind(index=6, b.created_by.to_int64()) catch { _ => () }
  stmt.bind(index=7, b.created_by_name) catch { _ => () }
  stmt.bind(index=8, b.created_at_ms) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_baseline step: \{@debug.to_string(e)}")
  }

  for it in items {
    let istmt = self.conn.prepare(
      "INSERT OR REPLACE INTO baseline_items(baseline_id, task_id, project_id, task_name, start_at_ms, end_at_ms) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
    ) catch {
      _ => continue
    }
    istmt.bind(index=1, b.id) catch { _ => () }
    istmt.bind(index=2, it.task_id.to_int64()) catch { _ => () }
    istmt.bind(index=3, it.project_id.to_int64()) catch { _ => () }
    istmt.bind(index=4, it.task_name) catch { _ => () }
    istmt.bind(index=5, it.start_at_ms) catch { _ => () }
    istmt.bind(index=6, it.end_at_ms) catch { _ => () }
    let _ = istmt.step() catch { _ => false }
    istmt.finalize() catch { _ => () }
  }
}

///|
pub fn Store::list_baselines(
  self : Store,
) -> Array[BaselineRecord] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, note, project_ids_json, task_count, created_by, created_by_name, created_at_ms FROM baselines ORDER BY created_at_ms DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_baselines: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[BaselineRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_baseline_row(stmt))
  }
  out
}

///|
pub fn Store::get_baseline(
  self : Store,
  id : String,
) -> BaselineRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, note, project_ids_json, task_count, created_by, created_by_name, created_at_ms FROM baselines WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_baseline: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_baseline_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_baseline_items(
  self : Store,
  baseline_id : String,
) -> Array[BaselineItemRecord] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT baseline_id, task_id, project_id, task_name, start_at_ms, end_at_ms FROM baseline_items WHERE baseline_id = ?1 ORDER BY task_id ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_baseline_items: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, baseline_id) catch { _ => () }
  let out : Array[BaselineItemRecord] = []
  while (stmt.step() catch { _ => false }) {
    let bid : String = stmt.column(index=0) catch { _ => "" }
    let tid : Int64 = stmt.column(index=1) catch { _ => 0L }
    let pid : Int64 = stmt.column(index=2) catch { _ => 0L }
    let tname : String = stmt.column(index=3) catch { _ => "" }
    let sms : Int64 = stmt.column(index=4) catch { _ => 0L }
    let ems : Int64 = stmt.column(index=5) catch { _ => 0L }
    out.push({
      baseline_id: bid,
      task_id: tid.to_int(),
      project_id: pid.to_int(),
      task_name: tname,
      start_at_ms: sms,
      end_at_ms: ems,
    })
  }
  out
}

///|
pub fn Store::delete_baseline(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM baselines WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_baseline: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.last_changes() > 0
}

///|
/// ---- Read-Only Share Links ----
fn read_share_row(stmt : @sqlite3.Statement) -> ShareLinkRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let token : String = stmt.column(index=1) catch { _ => "" }
  let title : String = stmt.column(index=2) catch { _ => "" }
  let pids_json : String = stmt.column(index=3) catch { _ => "[]" }
  let bid : String = stmt.column(index=4) catch { _ => "" }
  let allow_m : Int64 = stmt.column(index=5) catch { _ => 1L }
  let salt : String = stmt.column(index=6) catch { _ => "" }
  let hash : String = stmt.column(index=7) catch { _ => "" }
  let exp : Int64 = stmt.column(index=8) catch { _ => 0L }
  let by : Int64 = stmt.column(index=9) catch { _ => 0L }
  let by_name : String = stmt.column(index=10) catch { _ => "" }
  let created : Int64 = stmt.column(index=11) catch { _ => 0L }
  let revoked : Int64 = stmt.column(index=12) catch { _ => 0L }
  {
    id,
    token,
    title,
    project_ids: decode_int_array_json(pids_json),
    baseline_id: bid,
    allow_member_view: allow_m != 0L,
    password_salt: salt,
    password_hash: hash,
    expires_at_ms: exp,
    created_by: by.to_int(),
    created_by_name: by_name,
    created_at_ms: created,
    revoked: revoked != 0L,
  }
}

///|
pub fn Store::insert_share_link(
  self : Store,
  s : ShareLinkRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO share_links(id, token, title, project_ids_json, baseline_id, allow_member_view, password_salt, password_hash, expires_at_ms, created_by, created_by_name, created_at_ms, revoked) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_share_link: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, s.id) catch { _ => () }
  stmt.bind(index=2, s.token) catch { _ => () }
  stmt.bind(index=3, s.title) catch { _ => () }
  stmt.bind(index=4, encode_int_array_json(s.project_ids)) catch { _ => () }
  stmt.bind(index=5, s.baseline_id) catch { _ => () }
  stmt.bind(index=6, if s.allow_member_view { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=7, s.password_salt) catch { _ => () }
  stmt.bind(index=8, s.password_hash) catch { _ => () }
  stmt.bind(index=9, s.expires_at_ms) catch { _ => () }
  stmt.bind(index=10, s.created_by.to_int64()) catch { _ => () }
  stmt.bind(index=11, s.created_by_name) catch { _ => () }
  stmt.bind(index=12, s.created_at_ms) catch { _ => () }
  stmt.bind(index=13, if s.revoked { 1L } else { 0L }) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_share_link step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::list_share_links(
  self : Store,
  userid : Int32,
  is_admin : Bool,
) -> Array[ShareLinkRecord] raise @plugin_kit.ApiFail {
  let sql = if is_admin {
    "SELECT id, token, title, project_ids_json, baseline_id, allow_member_view, password_salt, password_hash, expires_at_ms, created_by, created_by_name, created_at_ms, revoked FROM share_links WHERE revoked = 0 ORDER BY created_at_ms DESC"
  } else {
    "SELECT id, token, title, project_ids_json, baseline_id, allow_member_view, password_salt, password_hash, expires_at_ms, created_by, created_by_name, created_at_ms, revoked FROM share_links WHERE revoked = 0 AND created_by = ?1 ORDER BY created_at_ms DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_share_links: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if !is_admin {
    stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  }
  let out : Array[ShareLinkRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_share_row(stmt))
  }
  out
}

///|
pub fn Store::get_share_by_token(
  self : Store,
  token : String,
) -> ShareLinkRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, token, title, project_ids_json, baseline_id, allow_member_view, password_salt, password_hash, expires_at_ms, created_by, created_by_name, created_at_ms, revoked FROM share_links WHERE token = ?1 AND revoked = 0",
  ) catch {
    e => raise @plugin_kit.Internal("get_share_by_token: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, token) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_share_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_share_by_id(
  self : Store,
  id : String,
) -> ShareLinkRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, token, title, project_ids_json, baseline_id, allow_member_view, password_salt, password_hash, expires_at_ms, created_by, created_by_name, created_at_ms, revoked FROM share_links WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_share_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_share_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::delete_share_link(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM share_links WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_share_link: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.last_changes() > 0
}
