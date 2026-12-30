///|
/// SQLite WAL persistence layer, full C3 + §3.③ schema, idempotency,
/// immutable audit events, outbox, and Chinese demo seed data ("星桥艺术中心").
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
      e =>
        raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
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
fn col_int64(stmt : @sqlite3.Statement, index : Int32) -> Int64 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => i
    @sqlite3.Real(d) => d.to_int64()
    @sqlite3.Text(s) => @string.parse_int64(s) catch { _ => 0L }
    _ => 0L
  }
}

///|
fn col_bool(stmt : @sqlite3.Statement, index : Int32) -> Bool {
  col_int(stmt, index) != 0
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
fn bind_int64(stmt : @sqlite3.Statement, index : Int32, val : Int64) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val)) catch { _ => () }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  bind_int(stmt, index, if val { 1 } else { 0 })
}

///|
fn step_row(stmt : @sqlite3.Statement) -> Bool raise @plugin_kit.ApiFail {
  stmt.step() catch {
    e => raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
  }
}

///|
fn step_and_finalize(
  stmt : @sqlite3.Statement,
) -> Unit raise @plugin_kit.ApiFail {
  try {
    while stmt.step() {
      ()
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch {
    e =>
      raise @plugin_kit.Internal("SQL finalize failed: \{@debug.to_string(e)}")
  }
}

///|
fn query_single_int(
  conn : @sqlite3.Connection,
  sql : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, sql)
  let mut out = 0
  try {
    if stmt.step() {
      out = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn changes_count(conn : @sqlite3.Connection) -> Int32 {
  query_single_int(conn, "SELECT changes()") catch { _ => 0 }
}

///|
let id_counter : Ref[Int64] = { val: 100L }

///|
pub fn next_id(prefix : String) -> String {
  id_counter.val = id_counter.val + 1L
  "\{prefix}_\{@plugin_kit.now_ms()}_\{id_counter.val}"
}

///|
pub fn Store::open(
  db_path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite DB: \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    (
      #|PRAGMA journal_mode = WAL;
      #|PRAGMA synchronous = NORMAL;
      #|PRAGMA foreign_keys = ON;
      #|PRAGMA busy_timeout = 5000;
    ),
  )
  init_schema(conn)
  let store : Store = { conn, }
  if !skip_seed {
    let cnt = query_single_int(conn, "SELECT COUNT(1) FROM campuses")
    if cnt == 0 {
      store.seed_demo_data()
    }
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::begin_tx(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE")
}

///|
fn Store::commit_tx(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "COMMIT")
}

///|
fn Store::rollback_tx(self : Store) -> Unit {
  exec_sql(self.conn, "ROLLBACK") catch { _ => () }
}

///|
fn init_schema(conn : @sqlite3.Connection) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    conn,
    (
      #|CREATE TABLE IF NOT EXISTS role_bindings (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  user_id INTEGER NOT NULL,
      #|  role TEXT NOT NULL CHECK(role IN ('admin','academic','teacher','reviewer','guardian_viewer','guardian','viewer')),
      #|  campus_id TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, user_id, role, campus_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_events (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  actor_id INTEGER NOT NULL,
      #|  actor_name TEXT NOT NULL,
      #|  action TEXT NOT NULL,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  before_version INTEGER NOT NULL DEFAULT 0,
      #|  after_version INTEGER NOT NULL DEFAULT 0,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  source TEXT NOT NULL DEFAULT 'ui',
      #|  request_id TEXT NOT NULL DEFAULT '',
      #|  detail_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_events(workspace_id, domain_id, entity_type, entity_id, created_at);
      #|
      #|CREATE TABLE IF NOT EXISTS idempotency_keys (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  idem_key TEXT NOT NULL,
      #|  scope TEXT NOT NULL,
      #|  payload_hash TEXT NOT NULL,
      #|  status_code INTEGER NOT NULL,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, idem_key, scope)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS jobs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  job_type TEXT NOT NULL,
      #|  dedup_key TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('queued','running','succeeded','failed')),
      #|  progress INTEGER NOT NULL DEFAULT 0,
      #|  payload_json TEXT NOT NULL DEFAULT '{}',
      #|  result_json TEXT NOT NULL DEFAULT '{}',
      #|  error_message TEXT NOT NULL DEFAULT '',
      #|  attempts INTEGER NOT NULL DEFAULT 0,
      #|  lease_until TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS outbox (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  event_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  payload_json TEXT NOT NULL DEFAULT '{}',
      #|  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','needs_verify','failed')),
      #|  attempts INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS files (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  storage_key TEXT NOT NULL UNIQUE,
      #|  original_name TEXT NOT NULL,
      #|  mime_type TEXT NOT NULL,
      #|  size_bytes INTEGER NOT NULL,
      #|  sha256 TEXT NOT NULL,
      #|  uploaded_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS file_refs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS import_runs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  kind TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('previewed','committed','failed')),
      #|  total_rows INTEGER NOT NULL DEFAULT 0,
      #|  valid_rows INTEGER NOT NULL DEFAULT 0,
      #|  error_rows INTEGER NOT NULL DEFAULT 0,
      #|  skipped_rows INTEGER NOT NULL DEFAULT 0,
      #|  summary_json TEXT NOT NULL DEFAULT '{}',
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS import_rows (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  import_run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
      #|  row_no INTEGER NOT NULL,
      #|  source_key TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('valid','error','duplicate','committed')),
      #|  raw_json TEXT NOT NULL DEFAULT '{}',
      #|  error_msg TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS export_runs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  kind TEXT NOT NULL,
      #|  filter_json TEXT NOT NULL DEFAULT '{}',
      #|  status TEXT NOT NULL CHECK(status IN ('ready','expired','failed')),
      #|  filename TEXT NOT NULL,
      #|  content_text TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS task_links (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  host_task_id INTEGER NOT NULL,
      #|  title TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS retention_holds (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  reason TEXT NOT NULL,
      #|  active INTEGER NOT NULL DEFAULT 1,
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS app_settings (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  institution_name TEXT NOT NULL DEFAULT '星桥艺术中心',
      #|  default_timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  travel_buffer_minutes INTEGER NOT NULL DEFAULT 90,
      #|  leave_cutoff_hours INTEGER NOT NULL DEFAULT 2,
      #|  low_balance_minutes INTEGER NOT NULL DEFAULT 90,
      #|  require_guardian_ack INTEGER NOT NULL DEFAULT 0,
      #|  retention_days INTEGER NOT NULL DEFAULT 0,
      #|  config_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS templates (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  kind TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS template_versions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
      #|  version_no INTEGER NOT NULL,
      #|  schema_json TEXT NOT NULL DEFAULT '{}',
      #|  sample_csv TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(template_id, version_no)
      #|);
    ),
  )

  exec_sql(
    conn,
    (
      #|CREATE TABLE IF NOT EXISTS campuses (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  city TEXT NOT NULL DEFAULT '',
      #|  address TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS rooms (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  capacity INTEGER NOT NULL CHECK(capacity > 0),
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, campus_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS teachers (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  host_user_id INTEGER NOT NULL,
      #|  name TEXT NOT NULL,
      #|  qualification_json TEXT NOT NULL DEFAULT '[]',
      #|  primary_campus_id TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','departed','inactive')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, host_user_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS students (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','graduated','archived')),
      #|  campus_id TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS guardians (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      #|  host_user_id INTEGER NOT NULL DEFAULT 0,
      #|  guardian_name TEXT NOT NULL,
      #|  contact_ref TEXT NOT NULL DEFAULT '',
      #|  relationship TEXT NOT NULL DEFAULT 'guardian',
      #|  verified_scope TEXT NOT NULL DEFAULT 'schedule,attendance,leave,ledger',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_guardians_user ON guardians(workspace_id, domain_id, host_user_id);
      #|CREATE INDEX IF NOT EXISTS idx_guardians_student ON guardians(workspace_id, domain_id, student_id);
      #|
      #|CREATE TABLE IF NOT EXISTS courses (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  standard_minutes INTEGER NOT NULL CHECK(standard_minutes > 0),
      #|  qualification_rule TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS classes (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
      #|  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
      #|  default_room_id TEXT NOT NULL DEFAULT '',
      #|  default_teacher_id TEXT NOT NULL DEFAULT '',
      #|  capacity INTEGER NOT NULL CHECK(capacity > 0),
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','enrolling','active','completed','closed')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS enrollments (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      #|  start_on TEXT NOT NULL,
      #|  end_on TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','transferred','withdrawn','completed')),
      #|  transferred_to_id TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_enrollments_class ON enrollments(workspace_id, domain_id, class_id, status);
      #|CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments(workspace_id, domain_id, student_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS consumption_policies (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  version_no INTEGER NOT NULL,
      #|  name TEXT NOT NULL,
      #|  late_rule TEXT NOT NULL DEFAULT 'charge_standard' CHECK(late_rule IN ('charge_standard','actual')),
      #|  leave_rule TEXT NOT NULL DEFAULT 'approved_free' CHECK(leave_rule IN ('approved_free','charge_standard')),
      #|  absence_rule TEXT NOT NULL DEFAULT 'charge_standard' CHECK(absence_rule IN ('charge_standard','no_charge')),
      #|  rounding TEXT NOT NULL DEFAULT 'exact_minute',
      #|  require_guardian_ack INTEGER NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft','active','superseded')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, version_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS sessions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
      #|  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
      #|  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
      #|  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE RESTRICT,
      #|  teacher_snapshot_name TEXT NOT NULL DEFAULT '',
      #|  original_teacher_id TEXT NOT NULL DEFAULT '',
      #|  original_teacher_name TEXT NOT NULL DEFAULT '',
      #|  start_at TEXT NOT NULL,
      #|  end_at TEXT NOT NULL,
      #|  start_ms INTEGER NOT NULL,
      #|  end_ms INTEGER NOT NULL,
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  policy_version INTEGER NOT NULL DEFAULT 1,
      #|  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','published','in_progress','attendance_pending','settled','cancelled','rescheduled')),
      #|  replaces_session_id TEXT NOT NULL DEFAULT '',
      #|  cancel_reason TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  CHECK(end_ms > start_ms)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_sessions_time ON sessions(workspace_id, domain_id, status, start_ms, end_ms);
      #|CREATE INDEX IF NOT EXISTS idx_sessions_teacher ON sessions(workspace_id, domain_id, teacher_id, start_ms);
      #|CREATE INDEX IF NOT EXISTS idx_sessions_room ON sessions(workspace_id, domain_id, room_id, start_ms);
      #|
      #|CREATE TABLE IF NOT EXISTS session_students (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      #|  attendance_scope TEXT NOT NULL DEFAULT 'regular' CHECK(attendance_scope IN ('regular','makeup','trial')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(session_id, student_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS resource_blocks (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  resource_type TEXT NOT NULL CHECK(resource_type IN ('teacher','room')),
      #|  resource_id TEXT NOT NULL,
      #|  start_at TEXT NOT NULL,
      #|  end_at TEXT NOT NULL,
      #|  start_ms INTEGER NOT NULL,
      #|  end_ms INTEGER NOT NULL,
      #|  source_ref TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  CHECK(end_ms > start_ms)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS schedule_runs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  rule_json TEXT NOT NULL,
      #|  timezone TEXT NOT NULL,
      #|  preview_digest TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('previewed','committed','failed')),
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS schedule_changes (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE RESTRICT,
      #|  change_type TEXT NOT NULL CHECK(change_type IN ('reschedule','substitute','cancel')),
      #|  old_json TEXT NOT NULL DEFAULT '{}',
      #|  new_json TEXT NOT NULL DEFAULT '{}',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS attendance (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE RESTRICT,
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      #|  result TEXT NOT NULL CHECK(result IN ('present','late','early_leave','excused_leave','unexcused_absent','makeup_present')),
      #|  actual_minutes INTEGER NOT NULL DEFAULT 0 CHECK(actual_minutes >= 0),
      #|  charged_minutes INTEGER NOT NULL DEFAULT 0 CHECK(charged_minutes >= 0),
      #|  recorded_by INTEGER NOT NULL DEFAULT 0,
      #|  confirmed_by INTEGER NOT NULL DEFAULT 0,
      #|  acknowledged_by INTEGER NOT NULL DEFAULT 0,
      #|  acknowledged_at TEXT NOT NULL DEFAULT '',
      #|  settlement_version INTEGER NOT NULL DEFAULT 1,
      #|  note TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','confirmed','settled','settlement_pending')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(session_id, student_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS hour_packages (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      #|  course_scope TEXT NOT NULL,
      #|  campus_scope TEXT NOT NULL DEFAULT '',
      #|  granted_minutes INTEGER NOT NULL CHECK(granted_minutes >= 0),
      #|  available_minutes INTEGER NOT NULL CHECK(available_minutes >= 0),
      #|  frozen_minutes INTEGER NOT NULL DEFAULT 0 CHECK(frozen_minutes >= 0),
      #|  expired_minutes INTEGER NOT NULL DEFAULT 0 CHECK(expired_minutes >= 0),
      #|  restricted_minutes INTEGER NOT NULL DEFAULT 0 CHECK(restricted_minutes >= 0),
      #|  expires_on TEXT NOT NULL,
      #|  source_ref TEXT NOT NULL DEFAULT '',
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','frozen','depleted','expired')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_packages_student ON hour_packages(workspace_id, domain_id, student_id, status, expires_on);
      #|
      #|CREATE TABLE IF NOT EXISTS hour_ledger (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  package_id TEXT NOT NULL REFERENCES hour_packages(id) ON DELETE RESTRICT,
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      #|  event_key TEXT NOT NULL,
      #|  kind TEXT NOT NULL CHECK(kind IN ('grant','gift','adjust_add','adjust_deduct','consume','reversal','reversal_restricted','freeze_out','freeze_in','unfreeze_out','unfreeze_in','expire_avail','expire_frozen','extend_restricted','transfer_convert')),
      #|  sub_account TEXT NOT NULL DEFAULT 'available' CHECK(sub_account IN ('available','frozen','expired','restricted')),
      #|  delta_minutes INTEGER NOT NULL,
      #|  attendance_id TEXT NOT NULL DEFAULT '',
      #|  reverses_id TEXT NOT NULL DEFAULT '',
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, event_key)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_ledger_student ON hour_ledger(workspace_id, domain_id, student_id, created_at);
      #|
      #|CREATE TABLE IF NOT EXISTS hour_allocations (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  attendance_id TEXT NOT NULL REFERENCES attendance(id) ON DELETE RESTRICT,
      #|  package_id TEXT NOT NULL REFERENCES hour_packages(id) ON DELETE RESTRICT,
      #|  settlement_version INTEGER NOT NULL DEFAULT 1,
      #|  ledger_id TEXT NOT NULL DEFAULT '',
      #|  minutes INTEGER NOT NULL CHECK(minutes > 0),
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','reversed')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(attendance_id, package_id, settlement_version)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS leave_requests (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      #|  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE RESTRICT,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  charge_policy TEXT NOT NULL DEFAULT 'no_charge' CHECK(charge_policy IN ('no_charge','charge_standard')),
      #|  submitted_by INTEGER NOT NULL DEFAULT 0,
      #|  submitted_at TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled')),
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  review_note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS makeup_links (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  original_attendance_id TEXT NOT NULL REFERENCES attendance(id) ON DELETE RESTRICT,
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      #|  makeup_session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE RESTRICT,
      #|  charge_policy TEXT NOT NULL CHECK(charge_policy IN ('free_makeup','charge_once')),
      #|  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','completed','cancelled')),
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(original_attendance_id, makeup_session_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS hour_adjustment_requests (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      #|  package_id TEXT NOT NULL DEFAULT '',
      #|  kind TEXT NOT NULL CHECK(kind IN ('gift','adjust_add','adjust_deduct','freeze','unfreeze','expire','transfer_convert','extend_restricted')),
      #|  delta_minutes INTEGER NOT NULL,
      #|  reason TEXT NOT NULL,
      #|  requested_by INTEGER NOT NULL,
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  review_note TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS settlement_exceptions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'classes',
      #|  attendance_id TEXT NOT NULL REFERENCES attendance(id) ON DELETE RESTRICT,
      #|  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      #|  required_minutes INTEGER NOT NULL DEFAULT 0,
      #|  available_minutes INTEGER NOT NULL DEFAULT 0,
      #|  reason TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','waived')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
    ),
  )
}

///|
fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  scope : String,
  payload : Map[String, Json],
) -> Json? raise @plugin_kit.ApiFail {
  let k = idem_key.trim().to_owned()
  if k == "" {
    return None
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(Json::object(payload).stringify()),
  )
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, response_json FROM idempotency_keys WHERE workspace_id = ? AND domain_id = ? AND idem_key = ? AND scope = ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, k)
  bind_str(stmt, 4, scope)
  let mut found : (String, String)? = None
  if step_row(stmt) {
    found = Some((col_str(stmt, 0), col_str(stmt, 1)))
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => None
    Some((saved_hash, resp_raw)) => {
      if saved_hash != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_PAYLOAD_MISMATCH",
          "相同的 Idempotency-Key 使用了不同的请求载荷",
        )
      }
      let parsed = @json.parse(resp_raw) catch {
        _ => Json::object(Map([]))
      }
      Some(parsed)
    }
  }
}

///|
fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  scope : String,
  payload : Map[String, Json],
  status_code : Int32,
  resp : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let k = idem_key.trim().to_owned()
  if k == "" {
    return
  }
  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode(Json::object(payload).stringify()),
  )
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (id, workspace_id, domain_id, idem_key, scope, payload_hash, status_code, response_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, next_id("idem"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, k)
  bind_str(stmt, 5, scope)
  bind_str(stmt, 6, payload_hash)
  bind_int(stmt, 7, status_code)
  bind_str(stmt, 8, resp.stringify())
  bind_str(stmt, 9, now)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
}

///|
fn Store::append_audit(
  self : Store,
  user : AuthUser,
  action : String,
  entity_type : String,
  entity_id : String,
  before_version~ : Int32 = 0,
  after_version~ : Int32 = 1,
  reason~ : String = "",
  request_id~ : String = "",
  detail~ : Json = Json::object(Map([])),
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events (id, workspace_id, domain_id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 4, user.userid)
  bind_str(stmt, 5, user.nickname)
  bind_str(stmt, 6, action)
  bind_str(stmt, 7, entity_type)
  bind_str(stmt, 8, entity_id)
  bind_int(stmt, 9, before_version)
  bind_int(stmt, 10, after_version)
  bind_str(stmt, 11, reason)
  bind_str(stmt, 12, if user.is_ai { "ai" } else { "ui" })
  bind_str(stmt, 13, request_id)
  bind_str(stmt, 14, detail.stringify())
  bind_str(stmt, 15, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::append_outbox(
  self : Store,
  event_type : String,
  entity_id : String,
  payload : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO outbox (id, workspace_id, domain_id, event_type, entity_id, payload_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
  )
  bind_str(stmt, 1, next_id("out"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, event_type)
  bind_str(stmt, 5, entity_id)
  bind_str(stmt, 6, payload.stringify())
  bind_str(stmt, 7, now)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)
}

///|
fn Store::get_travel_buffer_minutes(self : Store) -> Int32 {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT travel_buffer_minutes FROM app_settings WHERE id = 'default' LIMIT 1",
  ) catch {
    _ => return DEFAULT_TRAVEL_BUFFER_MINUTES
  }
  let mut buf = DEFAULT_TRAVEL_BUFFER_MINUTES
  if (stmt.step() catch { _ => false }) {
    let v = col_int(stmt, 0)
    if v >= 0 {
      buf = v
    }
  }
  stmt.finalize() catch { _ => () }
  buf
}

///|
/// Check if a workspace user is a guardian of any student, and return linked student IDs.
pub fn Store::guardian_student_ids(
  self : Store,
  host_user_id : Int32,
) -> Array[String] {
  let out : Array[String] = []
  if host_user_id <= 0 {
    return out
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT student_id FROM guardians WHERE workspace_id = ? AND domain_id = ? AND host_user_id = ?",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 3, host_user_id)
  while (stmt.step() catch { _ => false }) {
    out.push(col_str(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Find teacher ID mapped to a host_user_id (if any).
pub fn Store::teacher_id_for_user(
  self : Store,
  host_user_id : Int32,
) -> String? {
  if host_user_id <= 0 {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM teachers WHERE workspace_id = ? AND domain_id = ? AND host_user_id = ? LIMIT 1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 3, host_user_id)
  let mut found : String? = None
  if (stmt.step() catch { _ => false }) {
    found = Some(col_str(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
/// Rich Chinese demo seed data:
/// 星桥艺术中心（上海静安校区 / 苏州园区校区），教务江澜、老师秦雨、复核宋薇，
/// CL-P01 少儿钢琴基础 A 班（45 分钟、上海琴房 A 容量 4 人），
/// 2027-03-01 周一 09:00–09:45（UTC 01:00–01:45）课次，
/// 林小禾 450 分钟、陈子墨 90 分钟、许安宁 30 分钟，各监护人严格隔离。
fn Store::seed_demo_data(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now = "2027-02-20T09:00:00Z"
  exec_sql(
    self.conn,
    (
      #|INSERT INTO app_settings (id, institution_name, default_timezone, travel_buffer_minutes, leave_cutoff_hours, low_balance_minutes, require_guardian_ack, created_at, updated_at)
      #|VALUES ('default', '星桥艺术中心', 'Asia/Shanghai', 90, 2, 90, 0, '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO campuses (id, code, name, timezone, city, address, status, created_at, updated_at) VALUES
      #|('cmp_sh', 'SH-01', '上海静安校区', 'Asia/Shanghai', '上海', '静安区南京西路 88 号 3 层', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('cmp_sz', 'SZ-01', '苏州园区校区', 'Asia/Shanghai', '苏州', '工业园区星海街 128 号 2 层', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO rooms (id, campus_id, code, name, capacity, status, created_at, updated_at) VALUES
      #|('rm_sh_a', 'cmp_sh', 'SH-PA', '上海琴房 A', 4, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('rm_sh_b', 'cmp_sh', 'SH-VB', '上海声乐教室 B', 8, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('rm_sz_a', 'cmp_sz', 'SZ-PA', '苏州琴房 A', 4, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO teachers (id, host_user_id, name, qualification_json, primary_campus_id, status, created_at, updated_at) VALUES
      #|('tch_qinyu', 201, '秦雨', '["piano_junior","music_theory"]', 'cmp_sh', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('tch_zhou', 202, '周明', '["piano_junior","vocal_junior"]', 'cmp_sh', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('tch_lin', 203, '林岚', '["vocal_junior"]', 'cmp_sz', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO courses (id, code, name, standard_minutes, qualification_rule, status, created_at, updated_at) VALUES
      #|('crs_piano_45', 'PIANO-45', '少儿钢琴基础（45 分钟）', 45, 'piano_junior', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('crs_vocal_60', 'VOCAL-60', '青少年声乐进阶（60 分钟）', 60, 'vocal_junior', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO consumption_policies (id, version_no, name, late_rule, leave_rule, absence_rule, rounding, require_guardian_ack, status, created_at, updated_at) VALUES
      #|('pol_v1', 1, '星桥标准消课规则 v1（批准请假免扣/未请假缺席扣标准时长）', 'charge_standard', 'approved_free', 'charge_standard', 'exact_minute', 0, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO classes (id, code, name, course_id, campus_id, default_room_id, default_teacher_id, capacity, status, created_at, updated_at) VALUES
      #|('cls_p01', 'CL-P01', '少儿钢琴基础 A 班', 'crs_piano_45', 'cmp_sh', 'rm_sh_a', 'tch_qinyu', 4, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('cls_v01', 'CL-V01', '青少年声乐合唱班', 'crs_vocal_60', 'cmp_sh', 'rm_sh_b', 'tch_zhou', 8, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('cls_p02', 'CL-P02', '苏州钢琴启蒙班', 'crs_piano_45', 'cmp_sz', 'rm_sz_a', 'tch_qinyu', 4, 'enrolling', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO students (id, code, name, status, campus_id, note, created_at, updated_at) VALUES
      #|('stu_lin', 'ST-2027-001', '林小禾', 'active', 'cmp_sh', '钢琴启蒙一年级，节拍感良好', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('stu_chen', 'ST-2027-002', '陈子墨', 'active', 'cmp_sh', '周末常有家庭安排，请假需提前报备', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('stu_xu', 'ST-2027-003', '许安宁', 'active', 'cmp_sh', '当前余额偏低，需关注续课审批', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('stu_zhao', 'ST-2027-004', '赵清扬', 'active', 'cmp_sh', '声乐进阶班学员', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO guardians (id, student_id, host_user_id, guardian_name, contact_ref, relationship, verified_scope, created_at, updated_at) VALUES
      #|('grd_lin', 'stu_lin', 301, '林女士', '13800011001', '母亲', 'schedule,attendance,leave,ledger', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('grd_chen', 'stu_chen', 302, '陈先生', '13800011002', '父亲', 'schedule,attendance,leave,ledger', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('grd_xu', 'stu_xu', 303, '许女士', '13800011003', '母亲', 'schedule,attendance,leave,ledger', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('grd_zhao', 'stu_zhao', 304, '赵先生', '13800011004', '父亲', 'schedule,attendance,leave,ledger', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO enrollments (id, class_id, student_id, start_on, end_on, status, created_at, updated_at) VALUES
      #|('enr_lin', 'cls_p01', 'stu_lin', '2027-02-20', '2027-12-31', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('enr_chen', 'cls_p01', 'stu_chen', '2027-02-20', '2027-12-31', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('enr_xu', 'cls_p01', 'stu_xu', '2027-02-20', '2027-12-31', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('enr_zhao', 'cls_v01', 'stu_zhao', '2027-02-20', '2027-12-31', 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO hour_packages (id, student_id, course_scope, campus_scope, granted_minutes, available_minutes, frozen_minutes, expired_minutes, restricted_minutes, expires_on, source_ref, approved_by, status, created_at, updated_at) VALUES
      #|('pkg_lin_1', 'stu_lin', 'crs_piano_45', 'cmp_sh', 450, 450, 0, 0, 0, '2027-12-31', 'OPENING-2027-001', 102, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('pkg_chen_1', 'stu_chen', 'crs_piano_45', 'cmp_sh', 90, 90, 0, 0, 0, '2027-09-30', 'OPENING-2027-002', 102, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('pkg_xu_1', 'stu_xu', 'crs_piano_45', 'cmp_sh', 30, 30, 0, 0, 0, '2027-08-31', 'OPENING-2027-003', 102, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('pkg_zhao_1', 'stu_zhao', 'crs_vocal_60', 'cmp_sh', 360, 360, 0, 0, 0, '2027-12-31', 'OPENING-2027-004', 102, 'active', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO hour_ledger (id, package_id, student_id, event_key, kind, sub_account, delta_minutes, approved_by, reason, created_at, updated_at) VALUES
      #|('ldg_seed_1', 'pkg_lin_1', 'stu_lin', 'seed:pkg_lin_1', 'grant', 'available', 450, 102, '期初核准导入（10 课时 × 45 分钟）', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('ldg_seed_2', 'pkg_chen_1', 'stu_chen', 'seed:pkg_chen_1', 'grant', 'available', 90, 102, '期初核准导入（2 课时 × 45 分钟）', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('ldg_seed_3', 'pkg_xu_1', 'stu_xu', 'seed:pkg_xu_1', 'grant', 'available', 30, 102, '期初核准导入（残余 30 分钟）', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('ldg_seed_4', 'pkg_zhao_1', 'stu_zhao', 'seed:pkg_zhao_1', 'grant', 'available', 360, 102, '期初核准导入（6 课时 × 60 分钟）', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
    ),
  )

  // Seed sessions using exact epoch ms for 2027-03-01 Mon 09:00-09:45 Asia/Shanghai (01:00-01:45 UTC)
  let s1_start = @plugin_kit.datetime_to_unix_ms(2027, 3, 1, hour=1, minute=0)
  let s1_end = @plugin_kit.datetime_to_unix_ms(2027, 3, 1, hour=1, minute=45)
  let s2_start = @plugin_kit.datetime_to_unix_ms(2027, 3, 3, hour=1, minute=0)
  let s2_end = @plugin_kit.datetime_to_unix_ms(2027, 3, 3, hour=1, minute=45)
  let s3_start = @plugin_kit.datetime_to_unix_ms(2027, 3, 1, hour=6, minute=0)
  let s3_end = @plugin_kit.datetime_to_unix_ms(2027, 3, 1, hour=7, minute=0)
  let s4_start = @plugin_kit.datetime_to_unix_ms(2027, 3, 2, hour=2, minute=0)
  let s4_end = @plugin_kit.datetime_to_unix_ms(2027, 3, 2, hour=2, minute=45)

  let ins_ses = prepare_stmt(
    self.conn,
    "INSERT INTO sessions (id, class_id, campus_id, room_id, teacher_id, teacher_snapshot_name, original_teacher_id, original_teacher_name, start_at, end_at, start_ms, end_ms, timezone, policy_version, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Asia/Shanghai', 1, ?, ?, ?)",
  )
  let rows : Array[(String, String, String, String, String, String, Int64, Int64, String)] = [
    ("ses_p01_1", "cls_p01", "cmp_sh", "rm_sh_a", "tch_qinyu", "秦雨", s1_start, s1_end, "published"),
    ("ses_p01_2", "cls_p01", "cmp_sh", "rm_sh_a", "tch_qinyu", "秦雨", s2_start, s2_end, "published"),
    ("ses_v01_1", "cls_v01", "cmp_sh", "rm_sh_b", "tch_zhou", "周明", s3_start, s3_end, "published"),
    ("ses_p02_1", "cls_p02", "cmp_sz", "rm_sz_a", "tch_qinyu", "秦雨", s4_start, s4_end, "planned"),
  ]
  for r in rows {
    ins_ses.reset() catch { _ => () }
    bind_str(ins_ses, 1, r.0)
    bind_str(ins_ses, 2, r.1)
    bind_str(ins_ses, 3, r.2)
    bind_str(ins_ses, 4, r.3)
    bind_str(ins_ses, 5, r.4)
    bind_str(ins_ses, 6, r.5)
    bind_str(ins_ses, 7, r.4)
    bind_str(ins_ses, 8, r.5)
    bind_str(ins_ses, 9, format_utc_sec(r.6))
    bind_str(ins_ses, 10, format_utc_sec(r.7))
    bind_int64(ins_ses, 11, r.6)
    bind_int64(ins_ses, 12, r.7)
    bind_str(ins_ses, 13, r.8)
    bind_str(ins_ses, 14, now)
    bind_str(ins_ses, 15, now)
    let _ = step_row(ins_ses)
  }
  ins_ses.finalize() catch { _ => () }

  exec_sql(
    self.conn,
    (
      #|INSERT INTO session_students (id, session_id, student_id, attendance_scope, created_at, updated_at) VALUES
      #|('ss_1', 'ses_p01_1', 'stu_lin', 'regular', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('ss_2', 'ses_p01_1', 'stu_chen', 'regular', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('ss_3', 'ses_p01_1', 'stu_xu', 'regular', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('ss_4', 'ses_p01_2', 'stu_lin', 'regular', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('ss_5', 'ses_p01_2', 'stu_chen', 'regular', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('ss_6', 'ses_p01_2', 'stu_xu', 'regular', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('ss_7', 'ses_v01_1', 'stu_zhao', 'regular', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO leave_requests (id, student_id, session_id, reason, charge_policy, submitted_by, submitted_at, status, approved_by, review_note, created_at, updated_at) VALUES
      #|('lv_chen_1', 'stu_chen', 'ses_p01_1', '家庭出行提前请假（24 小时前报备）', 'no_charge', 302, '2027-02-28T08:00:00Z', 'pending', 0, '', '2027-02-28T08:00:00Z', '2027-02-28T08:00:00Z');
      #|
      #|INSERT INTO templates (id, kind, name, description, created_at, updated_at) VALUES
      #|('tpl_students', 'students', '学员与监护授权导入模板', '含最小必要学员档案、监护人关系与授权范围', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('tpl_opening_hours', 'hour_packages', '期初课时包核准导入模板', '按分钟整数导入期初课时，仅作教务核准依据非收款凭证', '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO template_versions (id, template_id, version_no, schema_json, sample_csv, created_by, created_at, updated_at) VALUES
      #|('tplv_1', 'tpl_students', 1, '{"columns":["code","name","campus_code","guardian_name","relationship","contact_ref"]}', 'code,name,campus_code,guardian_name,relationship,contact_ref\nST-2027-005,周予安,SH-01,周女士,母亲,13800011005', 101, '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z'),
      #|('tplv_2', 'tpl_opening_hours', 1, '{"columns":["student_code","course_code","granted_minutes","expires_on","source_ref"]}', 'student_code,course_code,granted_minutes,expires_on,source_ref\nST-2027-003,PIANO-45,45,2027-12-31,OPENING-2027-009', 102, '2027-02-20T09:00:00Z', '2027-02-20T09:00:00Z');
      #|
      #|INSERT INTO audit_events (id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, detail_json, created_at) VALUES
      #|('aud_seed_1', 101, '江澜', 'seed_initialized', 'institution', 'xingqiao', 0, 1, '星桥艺术中心初始演示数据已就绪（教务江澜 / 老师秦雨 / 复核宋薇）', 'system', '{"campuses":2,"classes":3,"students":4}', '2027-02-20T09:00:00Z');
    ),
  )
}
