///|
/// SQLite WAL persistence layer for Standard Operating Procedures (SOP):
/// Full C3 + SOP domain schema, query helpers, and realistic Chinese demo seed data
/// ("青禾烘焙·虹桥店" / SOP-KD-001 开店食品操作 v1 & v2, 陈露/顾宁/谢芸/马辰).

///|
pub struct Store {
  conn : @sqlite3.Connection
  mut id_seq : Int64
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
fn col_i64(stmt : @sqlite3.Statement, index : Int32) -> Int64 {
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
  col_i64(stmt, index) != 0L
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
fn bind_i64(stmt : @sqlite3.Statement, index : Int32, val : Int64) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val)) catch { _ => () }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(if val { 1L } else { 0L })) catch { _ => () }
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
fn finish_stmt(stmt : @sqlite3.Statement) -> Unit {
  stmt.finalize() catch { _ => () }
}

///|
fn scalar_i64(
  conn : @sqlite3.Connection,
  sql : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, sql)
  let mut out = 0L
  try {
    if stmt.step() {
      out = col_i64(stmt, 0)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL scalar failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
fn Store::next_id(self : Store, prefix : String) -> String {
  self.id_seq = self.id_seq + 1L
  "\{prefix}-\{@plugin_kit.now_ms()}-\{self.id_seq}"
}

///|
pub fn Store::open(
  path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 8000;",
  )
  let store : Store = { conn, id_seq: 0L }
  store.init_schema()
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
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let ddl =
    #|CREATE TABLE IF NOT EXISTS app_kv (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  userid INTEGER NOT NULL,
    #|  nickname TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL,
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, domain_id, userid, role)
    #|);
    #|CREATE TABLE IF NOT EXISTS audit_events (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  actor_id INTEGER NOT NULL,
    #|  actor_name TEXT NOT NULL,
    #|  action TEXT NOT NULL,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  before_state TEXT NOT NULL DEFAULT '',
    #|  after_state TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  source TEXT NOT NULL DEFAULT 'ui',
    #|  request_id TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_audit_events_ws ON audit_events(workspace_id, domain_id, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  idem_key TEXT NOT NULL,
    #|  route TEXT NOT NULL,
    #|  actor_id INTEGER NOT NULL,
    #|  payload_hash TEXT NOT NULL,
    #|  status_code INTEGER NOT NULL,
    #|  response_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  PRIMARY KEY(idem_key, route, actor_id)
    #|);
    #|CREATE TABLE IF NOT EXISTS jobs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  kind TEXT NOT NULL,
    #|  dedupe_key TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('queued','running','succeeded','failed')),
    #|  progress INTEGER NOT NULL DEFAULT 0,
    #|  result_json TEXT NOT NULL DEFAULT '{}',
    #|  error_msg TEXT NOT NULL DEFAULT '',
    #|  lease_until TEXT NOT NULL DEFAULT '',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1
    #|);
    #|CREATE TABLE IF NOT EXISTS outbox (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  target_userid INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  body TEXT NOT NULL,
    #|  link_query TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('pending','sent','failed')),
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  last_error TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS files (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  storage_key TEXT NOT NULL UNIQUE,
    #|  original_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL,
    #|  sha256 TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1
    #|);
    #|CREATE TABLE IF NOT EXISTS file_refs (
    #|  id TEXT PRIMARY KEY,
    #|  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS import_runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  kind TEXT NOT NULL,
    #|  filename TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('previewed','committed','failed')),
    #|  total_rows INTEGER NOT NULL DEFAULT 0,
    #|  valid_rows INTEGER NOT NULL DEFAULT 0,
    #|  error_rows INTEGER NOT NULL DEFAULT 0,
    #|  committed_rows INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1
    #|);
    #|CREATE TABLE IF NOT EXISTS import_rows (
    #|  id TEXT PRIMARY KEY,
    #|  import_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
    #|  row_no INTEGER NOT NULL,
    #|  source_key TEXT NOT NULL,
    #|  payload_json TEXT NOT NULL,
    #|  valid INTEGER NOT NULL DEFAULT 1,
    #|  error_msg TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS export_runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  kind TEXT NOT NULL,
    #|  format TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('ready','expired','failed')),
    #|  filter_snapshot TEXT NOT NULL DEFAULT '{}',
    #|  download_token TEXT NOT NULL DEFAULT '',
    #|  expires_at TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1
    #|);
    #|CREATE TABLE IF NOT EXISTS task_links (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  host_task_id INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS retention_holds (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  reason TEXT NOT NULL,
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS templates (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  kind TEXT NOT NULL,
    #|  current_version_no INTEGER NOT NULL DEFAULT 1,
    #|  schema_json TEXT NOT NULL DEFAULT '{}',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, domain_id, code)
    #|);
    #|CREATE TABLE IF NOT EXISTS template_versions (
    #|  id TEXT PRIMARY KEY,
    #|  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
    #|  version_no INTEGER NOT NULL,
    #|  schema_json TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(template_id, version_no)
    #|);
    #|CREATE TABLE IF NOT EXISTS sites (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, code)
    #|);
    #|CREATE TABLE IF NOT EXISTS procedures (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT 'operations',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  wiki_ref TEXT NOT NULL DEFAULT '',
    #|  owner_id INTEGER NOT NULL,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('draft','active','archived')),
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, domain_id, code)
    #|);
    #|CREATE TABLE IF NOT EXISTS procedure_versions (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  procedure_id TEXT NOT NULL REFERENCES procedures(id) ON DELETE CASCADE,
    #|  version_no INTEGER NOT NULL,
    #|  revision_no INTEGER NOT NULL DEFAULT 1,
    #|  author_id INTEGER NOT NULL,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  reviewer_id INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  review_note TEXT NOT NULL DEFAULT '',
    #|  change_level TEXT NOT NULL CHECK(change_level IN ('initial','minor','major')),
    #|  change_summary TEXT NOT NULL DEFAULT '',
    #|  requires_reack INTEGER NOT NULL DEFAULT 1,
    #|  effective_at TEXT NOT NULL DEFAULT '',
    #|  withdrawn_at TEXT NOT NULL DEFAULT '',
    #|  withdraw_reason TEXT NOT NULL DEFAULT '',
    #|  replacement_note TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('draft','in_review','approved','scheduled','effective','superseded','withdrawn')),
    #|  content_digest TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(procedure_id, version_no)
    #|);
    #|CREATE TABLE IF NOT EXISTS steps (
    #|  id TEXT PRIMARY KEY,
    #|  version_id TEXT NOT NULL REFERENCES procedure_versions(id) ON DELETE CASCADE,
    #|  step_key TEXT NOT NULL,
    #|  position INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  role_key TEXT NOT NULL DEFAULT '',
    #|  reviewer_role_key TEXT NOT NULL DEFAULT '',
    #|  instructions TEXT NOT NULL DEFAULT '',
    #|  wiki_ref TEXT NOT NULL DEFAULT '',
    #|  image_url TEXT NOT NULL DEFAULT '',
    #|  critical INTEGER NOT NULL DEFAULT 0,
    #|  form_schema TEXT NOT NULL DEFAULT '{}',
    #|  signoff_mode TEXT NOT NULL CHECK(signoff_mode IN ('single','dual')),
    #|  expected_minutes INTEGER NOT NULL DEFAULT 5,
    #|  UNIQUE(version_id, step_key)
    #|);
    #|CREATE TABLE IF NOT EXISTS step_edges (
    #|  id TEXT PRIMARY KEY,
    #|  version_id TEXT NOT NULL REFERENCES procedure_versions(id) ON DELETE CASCADE,
    #|  from_key TEXT NOT NULL,
    #|  to_key TEXT NOT NULL,
    #|  condition_json TEXT NOT NULL DEFAULT '{}',
    #|  label TEXT NOT NULL DEFAULT '',
    #|  UNIQUE(version_id, from_key, to_key)
    #|);
    #|CREATE TABLE IF NOT EXISTS role_assignments (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  site_id TEXT NOT NULL REFERENCES sites(id),
    #|  role_key TEXT NOT NULL,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  valid_from TEXT NOT NULL,
    #|  valid_to TEXT NOT NULL,
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  is_delegate INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, site_id, role_key, user_id)
    #|);
    #|CREATE TABLE IF NOT EXISTS ack_requirements (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  version_id TEXT NOT NULL REFERENCES procedure_versions(id) ON DELETE CASCADE,
    #|  site_id TEXT NOT NULL REFERENCES sites(id),
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  role_key TEXT NOT NULL,
    #|  due_at TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('pending','acknowledged','exempted','expired')),
    #|  exempt_reason TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(version_id, site_id, user_id, role_key)
    #|);
    #|CREATE TABLE IF NOT EXISTS acknowledgements (
    #|  id TEXT PRIMARY KEY,
    #|  requirement_id TEXT NOT NULL REFERENCES ack_requirements(id) ON DELETE CASCADE,
    #|  version_id TEXT NOT NULL REFERENCES procedure_versions(id),
    #|  actor_id INTEGER NOT NULL,
    #|  content_digest TEXT NOT NULL,
    #|  ack_at TEXT NOT NULL,
    #|  UNIQUE(requirement_id, actor_id)
    #|);
    #|CREATE TABLE IF NOT EXISTS run_schedules (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  procedure_id TEXT NOT NULL REFERENCES procedures(id),
    #|  site_id TEXT NOT NULL REFERENCES sites(id),
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  recurrence TEXT NOT NULL CHECK(recurrence IN ('daily','weekly','shift')),
    #|  trigger_time TEXT NOT NULL DEFAULT '06:30',
    #|  owner_id INTEGER NOT NULL,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  next_at TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('active','paused')),
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1
    #|);
    #|CREATE TABLE IF NOT EXISTS runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  run_code TEXT NOT NULL,
    #|  procedure_id TEXT NOT NULL REFERENCES procedures(id),
    #|  version_id TEXT NOT NULL REFERENCES procedure_versions(id),
    #|  site_id TEXT NOT NULL REFERENCES sites(id),
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  business_date TEXT NOT NULL,
    #|  schedule_id TEXT NOT NULL DEFAULT '',
    #|  schedule_occurrence TEXT NOT NULL DEFAULT '',
    #|  owner_id INTEGER NOT NULL,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  final_reviewer_id INTEGER NOT NULL DEFAULT 0,
    #|  final_reviewer_name TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('planned','ready','running','paused','awaiting_review','completed','cancelled','aborted')),
    #|  pause_reason TEXT NOT NULL DEFAULT '',
    #|  pause_owner_id INTEGER NOT NULL DEFAULT 0,
    #|  pause_source TEXT NOT NULL DEFAULT '',
    #|  terminate_reason TEXT NOT NULL DEFAULT '',
    #|  started_at TEXT NOT NULL DEFAULT '',
    #|  completed_at TEXT NOT NULL DEFAULT '',
    #|  due_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, run_code)
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_runs_schedule_occ
    #|  ON runs(workspace_id, site_id, schedule_id, schedule_occurrence)
    #|  WHERE schedule_id <> '' AND schedule_occurrence <> '';
    #|CREATE INDEX IF NOT EXISTS idx_runs_ws_status ON runs(workspace_id, domain_id, status, due_at);
    #|CREATE TABLE IF NOT EXISTS run_assignees (
    #|  id TEXT PRIMARY KEY,
    #|  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    #|  role_key TEXT NOT NULL,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  assignment_snapshot TEXT NOT NULL DEFAULT '{}',
    #|  UNIQUE(run_id, role_key, user_id)
    #|);
    #|CREATE TABLE IF NOT EXISTS step_runs (
    #|  id TEXT PRIMARY KEY,
    #|  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    #|  step_key TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('pending','available','in_progress','submitted','verified','skipped','not_applicable')),
    #|  started_at TEXT NOT NULL DEFAULT '',
    #|  completed_at TEXT NOT NULL DEFAULT '',
    #|  executor_id INTEGER NOT NULL DEFAULT 0,
    #|  executor_name TEXT NOT NULL DEFAULT '',
    #|  values_json TEXT NOT NULL DEFAULT '{}',
    #|  values_history_json TEXT NOT NULL DEFAULT '[]',
    #|  condition_evidence TEXT NOT NULL DEFAULT '',
    #|  skip_reason TEXT NOT NULL DEFAULT '',
    #|  skip_approver_id INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(run_id, step_key)
    #|);
    #|CREATE TABLE IF NOT EXISTS step_signoffs (
    #|  id TEXT PRIMARY KEY,
    #|  step_run_id TEXT NOT NULL REFERENCES step_runs(id) ON DELETE CASCADE,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  kind TEXT NOT NULL CHECK(kind IN ('executor','reviewer')),
    #|  result TEXT NOT NULL CHECK(result IN ('submitted','verified','returned')),
    #|  note TEXT NOT NULL DEFAULT '',
    #|  signed_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS step_evidence (
    #|  id TEXT PRIMARY KEY,
    #|  step_run_id TEXT NOT NULL REFERENCES step_runs(id) ON DELETE CASCADE,
    #|  file_id TEXT NOT NULL,
    #|  filename TEXT NOT NULL DEFAULT '',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  uploaded_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS deviations (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    #|  step_key TEXT NOT NULL,
    #|  reason TEXT NOT NULL,
    #|  scope_note TEXT NOT NULL DEFAULT '',
    #|  requester_id INTEGER NOT NULL,
    #|  requester_name TEXT NOT NULL DEFAULT '',
    #|  approver_id INTEGER NOT NULL DEFAULT 0,
    #|  approver_name TEXT NOT NULL DEFAULT '',
    #|  review_note TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','expired')),
    #|  expires_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1
    #|);
    #|CREATE TABLE IF NOT EXISTS handoffs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    #|  role_key TEXT NOT NULL,
    #|  from_user INTEGER NOT NULL,
    #|  from_user_name TEXT NOT NULL DEFAULT '',
    #|  to_user INTEGER NOT NULL,
    #|  to_user_name TEXT NOT NULL DEFAULT '',
    #|  pending_manifest TEXT NOT NULL DEFAULT '[]',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('pending','accepted','cancelled')),
    #|  accepted_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1
    #|);
    #|CREATE TABLE IF NOT EXISTS run_amendments (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL,
    #|  domain_id TEXT NOT NULL,
    #|  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    #|  reason TEXT NOT NULL,
    #|  approver_id INTEGER NOT NULL,
    #|  approver_name TEXT NOT NULL DEFAULT '',
    #|  author_id INTEGER NOT NULL,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  delta_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
  exec_sql(self.conn, ddl)
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM procedures")
  if cnt > 0L {
    return
  }
  let now = @plugin_kit.now_iso()
  let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())

  // 1. Sites ("青禾烘焙·虹桥店")
  exec_sql(
    self.conn,
    "INSERT INTO sites(id,workspace_id,code,name,timezone,status,created_at,updated_at) VALUES " +
    "('site-hq','ws-qinghe','QH-HQ','青禾烘焙·虹桥店','Asia/Shanghai','active','\{now}','\{now}')," +
    "('site-ja','ws-qinghe','QH-JA','青禾烘焙·静安店','Asia/Shanghai','active','\{now}','\{now}');",
  )

  // 2. Role bindings (陈露 1001 店长/流程负责人, 顾宁 1002 早班烘焙师, 谢芸 1003 独立复核与发布人, 马辰 1004 代岗人员)
  exec_sql(
    self.conn,
    "INSERT INTO role_bindings(id,workspace_id,domain_id,userid,nickname,role,active,created_at,updated_at,row_version) VALUES " +
    "('rb-chen-owner','ws-qinghe','site-hq',1001,'陈露','procedure_owner',1,'\{now}','\{now}',1)," +
    "('rb-chen-admin','ws-qinghe','site-hq',1001,'陈露','sop_admin',1,'\{now}','\{now}',1)," +
    "('rb-gu-exec','ws-qinghe','site-hq',1002,'顾宁','role_executor',1,'\{now}','\{now}',1)," +
    "('rb-xie-pub','ws-qinghe','site-hq',1003,'谢芸','version_publisher',1,'\{now}','\{now}',1)," +
    "('rb-xie-rev','ws-qinghe','site-hq',1003,'谢芸','observation_reviewer',1,'\{now}','\{now}',1)," +
    "('rb-ma-exec','ws-qinghe','site-hq',1004,'马辰','role_executor',1,'\{now}','\{now}',1);",
  )

  // 3. Site role assignments (陈露 store_manager, 顾宁 morning_baker, 谢芸 quality_reviewer; 马辰 is backup_baker only initially)
  exec_sql(
    self.conn,
    "INSERT INTO role_assignments(id,workspace_id,domain_id,site_id,role_key,user_id,user_name,valid_from,valid_to,active,is_delegate,created_at,updated_at,row_version) VALUES " +
    "('ra-hq-mgr','ws-qinghe','site-hq','site-hq','store_manager',1001,'陈露','2026-01-01','2027-12-31',1,0,'\{now}','\{now}',1)," +
    "('ra-hq-baker','ws-qinghe','site-hq','site-hq','morning_baker',1002,'顾宁','2026-01-01','2027-12-31',1,0,'\{now}','\{now}',1)," +
    "('ra-hq-rev','ws-qinghe','site-hq','site-hq','quality_reviewer',1003,'谢芸','2026-01-01','2027-12-31',1,0,'\{now}','\{now}',1)," +
    "('ra-hq-backup','ws-qinghe','site-hq','site-hq','backup_baker',1004,'马辰','2026-01-01','2027-12-31',1,1,'\{now}','\{now}',1)," +
    "('ra-hq-close','ws-qinghe','site-hq','site-hq','closing_lead',1001,'陈露','2026-01-01','2027-12-31',1,0,'\{now}','\{now}',1);",
  )

  // 4. Procedures
  exec_sql(
    self.conn,
    "INSERT INTO procedures(id,workspace_id,domain_id,code,title,category,description,wiki_ref,owner_id,owner_name,status,created_at,updated_at,row_version) VALUES " +
    "('proc-kd-001','ws-qinghe','site-hq','SOP-KD-001','开店食品操作','食品安全','青禾烘焙门店每日开店前卫生、冷链温控、器具消毒与开店放行标准作业流程。','wiki://food-safety/opening-2026',1001,'陈露','active','\{now}','\{now}',1)," +
    "('proc-bd-002','ws-qinghe','site-hq','SOP-BD-002','闭店清洁与断电核查','门店运营','每日营业结束后设备断电、冷藏封存、台面消毒与安防闭店核查流程。','wiki://ops/closing-2026',1001,'陈露','active','\{now}','\{now}',1)," +
    "('proc-hx-003','ws-qinghe','site-hq','SOP-HX-003','烘焙炉换线预热','生产换线','早中班产品切换时烘焙炉清膛、温区校准与首盘试烤标准步骤（草稿）。','wiki://bakery/oven-changeover',1001,'陈露','draft','\{now}','\{now}',1);",
  )

  // 5. SOP-KD-001 v1 (superseded) & v2 (effective, major change: sanitize contact time 3 -> 5 min)
  let s1_schema = "{\"fields\":[{\"key\":\"photo_verified\",\"label\":\"工服与洗手留照确认\",\"type\":\"boolean\",\"required\":true},{\"key\":\"photo_note\",\"label\":\"留照备注\",\"type\":\"text\",\"required\":false}]}"
  let s2_schema = "{\"fields\":[{\"key\":\"temp_c\",\"label\":\"冷柜实测温度 (℃)\",\"type\":\"number\",\"unit\":\"℃\",\"min\":0,\"max\":4,\"required\":true}]}"
  let s3_schema = "{\"fields\":[{\"key\":\"disposal_note\",\"label\":\"异常处置与食材排查记录\",\"type\":\"text\",\"required\":true},{\"key\":\"recheck_temp_c\",\"label\":\"处置后复测温度 (℃)\",\"type\":\"number\",\"unit\":\"℃\",\"min\":0,\"max\":4,\"required\":true}]}"
  let s4_v1_schema = "{\"fields\":[{\"key\":\"contact_minutes\",\"label\":\"消毒液接触时间 (分钟)\",\"type\":\"number\",\"unit\":\"分钟\",\"min\":3,\"required\":true},{\"key\":\"sanitizer_batch\",\"label\":\"消毒液配比批次号\",\"type\":\"text\",\"required\":true}]}"
  let s4_v2_schema = "{\"fields\":[{\"key\":\"contact_minutes\",\"label\":\"消毒液接触时间 (分钟)\",\"type\":\"number\",\"unit\":\"分钟\",\"min\":5,\"required\":true},{\"key\":\"sanitizer_batch\",\"label\":\"消毒液配比批次号\",\"type\":\"text\",\"required\":true}]}"
  let s5_schema = "{\"fields\":[{\"key\":\"area_clean\",\"label\":\"操作台与动线巡视合格\",\"type\":\"boolean\",\"required\":true},{\"key\":\"opening_note\",\"label\":\"开店放行备注\",\"type\":\"text\",\"required\":false}]}"

  // Insert v1 & v2 versions
  let ins_ver = prepare_stmt(
    self.conn,
    "INSERT INTO procedure_versions(id,workspace_id,domain_id,procedure_id,version_no,revision_no,author_id,author_name,reviewer_id,reviewer_name,review_note,change_level,change_summary,requires_reack,effective_at,status,content_digest,created_at,updated_at,row_version) VALUES (?1,'ws-qinghe','site-hq',?2,?3,1,1001,'陈露',1003,'谢芸',?4,?5,?6,?7,?8,?9,?10,?11,?11,1)",
  )
  // v1
  bind_str(ins_ver, 1, "ver-kd-001-v1")
  bind_str(ins_ver, 2, "proc-kd-001")
  bind_int(ins_ver, 3, 1)
  bind_str(ins_ver, 4, "首版食品安全流程审核通过")
  bind_str(ins_ver, 5, "initial")
  bind_str(ins_ver, 6, "首版发布：涵盖洗手留照、冷柜 0-4℃ 温控、温度异常分支、器具消毒 3 分钟双签与开店确认。")
  bind_bool(ins_ver, 7, true)
  bind_str(ins_ver, 8, "2026-10-01T00:00:00Z")
  bind_str(ins_ver, 9, "superseded")
  bind_str(ins_ver, 10, "digest-kd-001-v1-init")
  bind_str(ins_ver, 11, now)
  let _ = ins_ver.step() catch { _ => false }
  ins_ver.reset() catch { _ => () }
  // v2
  bind_str(ins_ver, 1, "ver-kd-001-v2")
  bind_str(ins_ver, 2, "proc-kd-001")
  bind_int(ins_ver, 3, 2)
  bind_str(ins_ver, 4, "核验消毒接触时间升级至 5 分钟，批准发布并强制重签")
  bind_str(ins_ver, 5, "major")
  bind_str(ins_ver, 6, "重大变更：器具消毒接触时间由 3 分钟提高至 5 分钟，涉及食安关键控制点，要求全体相关岗位重新签收后方可开工。")
  bind_bool(ins_ver, 7, true)
  bind_str(ins_ver, 8, "2026-12-20T00:00:00Z")
  bind_str(ins_ver, 9, "effective")
  bind_str(ins_ver, 10, "digest-kd-001-v2-init")
  bind_str(ins_ver, 11, now)
  let _ = ins_ver.step() catch { _ => false }
  ins_ver.reset() catch { _ => () }
  // SOP-BD-002 v1 effective
  bind_str(ins_ver, 1, "ver-bd-002-v1")
  bind_str(ins_ver, 2, "proc-bd-002")
  bind_int(ins_ver, 3, 1)
  bind_str(ins_ver, 4, "闭店核查流程审核通过")
  bind_str(ins_ver, 5, "initial")
  bind_str(ins_ver, 6, "闭店设备断电与冷藏封存首版。")
  bind_bool(ins_ver, 7, true)
  bind_str(ins_ver, 8, "2026-11-01T00:00:00Z")
  bind_str(ins_ver, 9, "effective")
  bind_str(ins_ver, 10, "digest-bd-002-v1-init")
  bind_str(ins_ver, 11, now)
  let _ = ins_ver.step() catch { _ => false }
  ins_ver.reset() catch { _ => () }
  // SOP-HX-003 v1 draft
  bind_str(ins_ver, 1, "ver-hx-003-v1")
  bind_str(ins_ver, 2, "proc-hx-003")
  bind_int(ins_ver, 3, 1)
  bind_str(ins_ver, 4, "")
  bind_str(ins_ver, 5, "initial")
  bind_str(ins_ver, 6, "烘焙炉换线预热草稿，待完善步骤与提交审核。")
  bind_bool(ins_ver, 7, true)
  bind_str(ins_ver, 8, "")
  bind_str(ins_ver, 9, "draft")
  bind_str(ins_ver, 10, "")
  bind_str(ins_ver, 11, now)
  let _ = ins_ver.step() catch { _ => false }
  finish_stmt(ins_ver)

  // Insert steps for v1 and v2
  let ins_step = prepare_stmt(
    self.conn,
    "INSERT INTO steps(id,version_id,step_key,position,title,role_key,reviewer_role_key,instructions,wiki_ref,image_url,critical,form_schema,signoff_mode,expected_minutes) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'',?10,?11,?12,?13)",
  )
  let v1_steps : Array[(String, Int32, String, String, String, String, String, Bool, String, String, Int32)] = [
    ("wash_hands", 1, "洗手与工服穿戴留照", "morning_baker", "", "七步洗手法清洗双手并穿戴发帽、口罩与干净工服，上传现场留照。", "wiki://food-safety/handwash", true, s1_schema, "single", 3),
    ("check_fridge_temp", 2, "冷柜温度录入", "morning_baker", "", "使用校准温度计测量奶油与鲜奶冷柜核心温度；合格区间 0–4℃，超温立即触发异常分支并暂停开店。", "wiki://food-safety/cold-chain", true, s2_schema, "single", 3),
    ("temp_exception_action", 3, "温度异常处置与复测", "store_manager", "", "冷柜温度超出 0–4℃ 时立即隔离待检食材、排查门封与压缩机，待温度回落至 0–4℃ 后录入复测温度。", "wiki://food-safety/temp-escalation", true, s3_schema, "single", 15),
    ("sanitize_tools", 4, "器具消毒双签 (3 分钟)", "morning_baker", "quality_reviewer", "打蛋盆、裱花嘴与案板浸泡于合规消毒液不少于 3 分钟，完成后由独立观察复核人现场双签确认。", "wiki://food-safety/sanitization", true, s4_v1_schema, "dual", 6),
    ("opening_confirm", 5, "开店前最终确认", "store_manager", "", "核对前述关键步骤及双签记录均已齐备，确认烘焙区与陈列柜整洁后放行开店。", "wiki://food-safety/opening-release", true, s5_schema, "single", 4),
  ]
  for s in v1_steps {
    bind_str(ins_step, 1, "st-v1-\{s.0}")
    bind_str(ins_step, 2, "ver-kd-001-v1")
    bind_str(ins_step, 3, s.0)
    bind_int(ins_step, 4, s.1)
    bind_str(ins_step, 5, s.2)
    bind_str(ins_step, 6, s.3)
    bind_str(ins_step, 7, s.4)
    bind_str(ins_step, 8, s.5)
    bind_str(ins_step, 9, s.6)
    bind_bool(ins_step, 10, s.7)
    bind_str(ins_step, 11, s.8)
    bind_str(ins_step, 12, s.9)
    bind_int(ins_step, 13, s.10)
    let _ = ins_step.step() catch { _ => false }
    ins_step.reset() catch { _ => () }
  }

  let v2_steps : Array[(String, Int32, String, String, String, String, String, Bool, String, String, Int32)] = [
    ("wash_hands", 1, "洗手与工服穿戴留照", "morning_baker", "", "七步洗手法清洗双手并穿戴发帽、口罩与干净工服，上传现场留照。", "wiki://food-safety/handwash", true, s1_schema, "single", 3),
    ("check_fridge_temp", 2, "冷柜温度录入", "morning_baker", "", "使用校准温度计测量奶油与鲜奶冷柜核心温度；合格区间 0–4℃，超温立即触发异常分支并暂停开店。", "wiki://food-safety/cold-chain", true, s2_schema, "single", 3),
    ("temp_exception_action", 3, "温度异常处置与复测", "store_manager", "", "冷柜温度超出 0–4℃ 时立即隔离待检食材、排查门封与压缩机，待温度回落至 0–4℃ 后录入复测温度。", "wiki://food-safety/temp-escalation", true, s3_schema, "single", 15),
    ("sanitize_tools", 4, "器具消毒双签 (5 分钟)", "morning_baker", "quality_reviewer", "【v2 重大变更】打蛋盆、裱花嘴与案板浸泡于合规消毒液不少于 5 分钟（原 3 分钟），完成后由独立观察复核人现场双签确认。", "wiki://food-safety/sanitization-v2", true, s4_v2_schema, "dual", 8),
    ("opening_confirm", 5, "开店前最终确认", "store_manager", "", "核对前述关键步骤及双签记录均已齐备，确认烘焙区与陈列柜整洁后放行开店。", "wiki://food-safety/opening-release", true, s5_schema, "single", 4),
  ]
  for s in v2_steps {
    bind_str(ins_step, 1, "st-v2-\{s.0}")
    bind_str(ins_step, 2, "ver-kd-001-v2")
    bind_str(ins_step, 3, s.0)
    bind_int(ins_step, 4, s.1)
    bind_str(ins_step, 5, s.2)
    bind_str(ins_step, 6, s.3)
    bind_str(ins_step, 7, s.4)
    bind_str(ins_step, 8, s.5)
    bind_str(ins_step, 9, s.6)
    bind_bool(ins_step, 10, s.7)
    bind_str(ins_step, 11, s.8)
    bind_str(ins_step, 12, s.9)
    bind_int(ins_step, 13, s.10)
    let _ = ins_step.step() catch { _ => false }
    ins_step.reset() catch { _ => () }
  }

  // Steps for SOP-BD-002 v1 and SOP-HX-003 v1
  let extra_steps : Array[(String, String, String, Int32, String, String, String, Bool, String, String, Int32)] = [
    ("st-bd-1", "ver-bd-002-v1", "power_off_ovens", 1, "烘焙炉与醒发箱断电核查", "closing_lead", "关闭主电源与燃气阀并拍照留证。", true, "{\"fields\":[{\"key\":\"power_off\",\"label\":\"主电源已断开\",\"type\":\"boolean\",\"required\":true}]}", "single", 5),
    ("st-bd-2", "ver-bd-002-v1", "cold_seal", 2, "余料封存与台面消毒", "closing_lead", "封存半成品贴效期标签并完成台面擦拭。", false, "{\"fields\":[{\"key\":\"note\",\"label\":\"封存备注\",\"type\":\"text\",\"required\":false}]}", "single", 10),
    ("st-hx-1", "ver-hx-003-v1", "clean_chamber", 1, "清膛与烤盘撤离", "morning_baker", "清理炉膛碎屑并确认无异物残留。", true, "{\"fields\":[{\"key\":\"clean_ok\",\"label\":\"清膛完成\",\"type\":\"boolean\",\"required\":true}]}", "single", 5),
    ("st-hx-2", "ver-hx-003-v1", "preheat_check", 2, "温区校准至 195℃", "morning_baker", "预热 15 分钟并记录上下火实测温度。", true, "{\"fields\":[{\"key\":\"oven_temp\",\"label\":\"炉温 (℃)\",\"type\":\"number\",\"min\":185,\"max\":205,\"required\":true}]}", "single", 15),
  ]
  for s in extra_steps {
    bind_str(ins_step, 1, s.0)
    bind_str(ins_step, 2, s.1)
    bind_str(ins_step, 3, s.2)
    bind_int(ins_step, 4, s.3)
    bind_str(ins_step, 5, s.4)
    bind_str(ins_step, 6, s.5)
    bind_str(ins_step, 7, "")
    bind_str(ins_step, 8, s.6)
    bind_str(ins_step, 9, "")
    bind_bool(ins_step, 10, s.7)
    bind_str(ins_step, 11, s.8)
    bind_str(ins_step, 12, s.9)
    bind_int(ins_step, 13, s.10)
    let _ = ins_step.step() catch { _ => false }
    ins_step.reset() catch { _ => () }
  }
  finish_stmt(ins_step)

  // Insert edges for v1, v2, bd-002, hx-003
  let ins_edge = prepare_stmt(
    self.conn,
    "INSERT INTO step_edges(id,version_id,from_key,to_key,condition_json,label) VALUES (?1,?2,?3,?4,?5,?6)",
  )
  let cond_normal = "{\"field\":\"temp_c\",\"op\":\"between\",\"min\":0,\"max\":4}"
  let cond_exception = "{\"field\":\"temp_c\",\"op\":\"outside\",\"min\":0,\"max\":4,\"pause_run\":true}"
  let cond_recheck = "{\"field\":\"recheck_temp_c\",\"op\":\"between\",\"min\":0,\"max\":4}"
  for ver_id in ["ver-kd-001-v1", "ver-kd-001-v2"] {
    let edges_data : Array[(String, String, String, String, String)] = [
      ("e1", "wash_hands", "check_fridge_temp", "{\"op\":\"always\"}", "顺序"),
      ("e2", "check_fridge_temp", "sanitize_tools", cond_normal, "温度合格 (0–4℃)"),
      ("e3", "check_fridge_temp", "temp_exception_action", cond_exception, "温度异常 (<0 或 >4℃ 暂停)"),
      ("e4", "temp_exception_action", "sanitize_tools", cond_recheck, "复测合格恢复"),
      ("e5", "sanitize_tools", "opening_confirm", "{\"op\":\"always\"}", "双签通过"),
    ]
    for e in edges_data {
      bind_str(ins_edge, 1, "\{ver_id}-\{e.0}")
      bind_str(ins_edge, 2, ver_id)
      bind_str(ins_edge, 3, e.1)
      bind_str(ins_edge, 4, e.2)
      bind_str(ins_edge, 5, e.3)
      bind_str(ins_edge, 6, e.4)
      let _ = ins_edge.step() catch { _ => false }
      ins_edge.reset() catch { _ => () }
    }
  }
  bind_str(ins_edge, 1, "ver-bd-002-e1")
  bind_str(ins_edge, 2, "ver-bd-002-v1")
  bind_str(ins_edge, 3, "power_off_ovens")
  bind_str(ins_edge, 4, "cold_seal")
  bind_str(ins_edge, 5, "{\"op\":\"always\"}")
  bind_str(ins_edge, 6, "顺序")
  let _ = ins_edge.step() catch { _ => false }
  ins_edge.reset() catch { _ => () }
  bind_str(ins_edge, 1, "ver-hx-003-e1")
  bind_str(ins_edge, 2, "ver-hx-003-v1")
  bind_str(ins_edge, 3, "clean_chamber")
  bind_str(ins_edge, 4, "preheat_check")
  bind_str(ins_edge, 5, "{\"op\":\"always\"}")
  bind_str(ins_edge, 6, "顺序")
  let _ = ins_edge.step() catch { _ => false }
  finish_stmt(ins_edge)

  // Compute and persist real SHA-256 digests for v1, v2, bd-002
  for ver_id in ["ver-kd-001-v1", "ver-kd-001-v2", "ver-bd-002-v1"] {
    let steps = self.list_steps_for_version(ver_id)
    let edges = self.list_edges_for_version(ver_id)
    let (pcode, vno) = match ver_id {
      "ver-kd-001-v1" => ("SOP-KD-001", 1)
      "ver-kd-001-v2" => ("SOP-KD-001", 2)
      _ => ("SOP-BD-002", 1)
    }
    let dig = compute_version_digest(pcode, vno, steps, edges)
    let upd = prepare_stmt(
      self.conn,
      "UPDATE procedure_versions SET content_digest = ?1 WHERE id = ?2",
    )
    bind_str(upd, 1, dig)
    bind_str(upd, 2, ver_id)
    step_and_finalize(upd)
  }

  let v1_digest = self.get_version_digest("ver-kd-001-v1")
  let v2_digest = self.get_version_digest("ver-kd-001-v2")
  let bd_digest = self.get_version_digest("ver-bd-002-v1")

  // 6. Ack requirements & acknowledgements
  // v1: 陈露, 顾宁, 谢芸 all acknowledged!
  // v2: 陈露, 谢芸 acknowledged; 顾宁 PENDING (SO-02!); 马辰 NOT yet assigned/acknowledged!
  let ins_req = prepare_stmt(
    self.conn,
    "INSERT INTO ack_requirements(id,workspace_id,domain_id,version_id,site_id,user_id,user_name,role_key,due_at,status,exempt_reason,created_at,updated_at,row_version) VALUES (?1,'ws-qinghe','site-hq',?2,'site-hq',?3,?4,?5,?6,?7,'',?8,?8,1)",
  )
  let ins_ack = prepare_stmt(
    self.conn,
    "INSERT INTO acknowledgements(id,requirement_id,version_id,actor_id,content_digest,ack_at) VALUES (?1,?2,?3,?4,?5,?6)",
  )
  let ack_rows : Array[(String, String, Int32, String, String, String, String, String)] = [
    ("ack-v1-chen", "ver-kd-001-v1", 1001, "陈露", "store_manager", "2026-10-05T10:00:00Z", "acknowledged", v1_digest),
    ("ack-v1-gu", "ver-kd-001-v1", 1002, "顾宁", "morning_baker", "2026-10-05T10:00:00Z", "acknowledged", v1_digest),
    ("ack-v1-xie", "ver-kd-001-v1", 1003, "谢芸", "quality_reviewer", "2026-10-05T10:00:00Z", "acknowledged", v1_digest),
    ("ack-v2-chen", "ver-kd-001-v2", 1001, "陈露", "store_manager", "2026-12-30T10:00:00Z", "acknowledged", v2_digest),
    ("ack-v2-gu", "ver-kd-001-v2", 1002, "顾宁", "morning_baker", "2026-12-30T10:00:00Z", "pending", ""),
    ("ack-v2-xie", "ver-kd-001-v2", 1003, "谢芸", "quality_reviewer", "2026-12-30T10:00:00Z", "acknowledged", v2_digest),
    ("ack-bd-chen", "ver-bd-002-v1", 1001, "陈露", "closing_lead", "2026-11-05T10:00:00Z", "acknowledged", bd_digest),
  ]
  for r in ack_rows {
    bind_str(ins_req, 1, r.0)
    bind_str(ins_req, 2, r.1)
    bind_int(ins_req, 3, r.2)
    bind_str(ins_req, 4, r.3)
    bind_str(ins_req, 5, r.4)
    bind_str(ins_req, 6, r.5)
    bind_str(ins_req, 7, r.6)
    bind_str(ins_req, 8, now)
    let _ = ins_req.step() catch { _ => false }
    ins_req.reset() catch { _ => () }
    if r.6 == "acknowledged" {
      bind_str(ins_ack, 1, "sign-\{r.0}")
      bind_str(ins_ack, 2, r.0)
      bind_str(ins_ack, 3, r.1)
      bind_int(ins_ack, 4, r.2)
      bind_str(ins_ack, 5, r.7)
      bind_str(ins_ack, 6, now)
      let _ = ins_ack.step() catch { _ => false }
      ins_ack.reset() catch { _ => () }
    }
  }
  finish_stmt(ins_req)
  finish_stmt(ins_ack)

  // 7. Run schedule (daily 06:30 Asia/Shanghai)
  exec_sql(
    self.conn,
    "INSERT INTO run_schedules(id,workspace_id,domain_id,procedure_id,site_id,timezone,recurrence,trigger_time,owner_id,owner_name,next_at,status,created_at,updated_at,row_version) VALUES " +
    "('sched-hq-open','ws-qinghe','site-hq','proc-kd-001','site-hq','Asia/Shanghai','daily','06:30',1001,'陈露','\{today}T06:30:00+08:00','active','\{now}','\{now}',1);",
  )

  // 8. Seed Runs:
  // - 4 completed runs + 1 running v1 run (5 due non-cancelled => 4/5 = 80.0% completion rate!)
  // - 1 cancelled run (excluded from completion denominator, listed separately — SO-07!)
  let ins_run = prepare_stmt(
    self.conn,
    "INSERT INTO runs(id,workspace_id,domain_id,run_code,procedure_id,version_id,site_id,timezone,business_date,schedule_id,schedule_occurrence,owner_id,owner_name,final_reviewer_id,final_reviewer_name,status,pause_reason,pause_owner_id,pause_source,terminate_reason,started_at,completed_at,due_at,created_at,updated_at,row_version) VALUES (?1,'ws-qinghe','site-hq',?2,'proc-kd-001',?3,'site-hq','Asia/Shanghai',?4,?5,?6,1001,'陈露',?7,?8,?9,'',0,'',?10,?11,?12,?13,?14,?14,1)",
  )
  let runs_seed : Array[(String, String, String, String, String, String, Int32, String, String, String, String, String, String)] = [
    ("run-kd-hist-1", "RUN-20261224-01", "ver-kd-001-v1", "2026-12-24", "sched-hq-open", "2026-12-24@06:30", 1003, "谢芸", "completed", "", "2026-12-24T22:30:00Z", "2026-12-24T23:02:00Z", "2026-12-24T08:00:00+08:00"),
    ("run-kd-hist-2", "RUN-20261225-01", "ver-kd-001-v1", "2026-12-25", "sched-hq-open", "2026-12-25@06:30", 1003, "谢芸", "completed", "", "2026-12-25T22:31:00Z", "2026-12-25T23:05:00Z", "2026-12-25T08:00:00+08:00"),
    ("run-kd-hist-3", "RUN-20261226-01", "ver-kd-001-v1", "2026-12-26", "sched-hq-open", "2026-12-26@06:30", 1003, "谢芸", "completed", "", "2026-12-26T22:30:00Z", "2026-12-26T23:00:00Z", "2026-12-26T08:00:00+08:00"),
    ("run-kd-hist-4", "RUN-20261227-01", "ver-kd-001-v1", "2026-12-27", "sched-hq-open", "2026-12-27@06:30", 1003, "谢芸", "completed", "", "2026-12-27T22:32:00Z", "2026-12-27T23:08:00Z", "2026-12-27T08:00:00+08:00"),
    ("run-kd-v1-live", "RUN-20261229-01", "ver-kd-001-v1", today, "sched-hq-open", "\{today}@06:30", 0, "", "running", "", now, "", "\{today}T08:00:00+08:00"),
    ("run-kd-cancel-1", "RUN-20261228-01", "ver-kd-001-v1", "2026-12-28", "", "", 0, "", "cancelled", "商场停电检修当日未开店，取消早班执行单", "", "", "2026-12-28T08:00:00+08:00"),
  ]
  for r in runs_seed {
    bind_str(ins_run, 1, r.0)
    bind_str(ins_run, 2, r.1)
    bind_str(ins_run, 3, r.2)
    bind_str(ins_run, 4, r.3)
    bind_str(ins_run, 5, r.4)
    bind_str(ins_run, 6, r.5)
    bind_int(ins_run, 7, r.6)
    bind_str(ins_run, 8, r.7)
    bind_str(ins_run, 9, r.8)
    bind_str(ins_run, 10, r.9)
    bind_str(ins_run, 11, r.10)
    bind_str(ins_run, 12, r.11)
    bind_str(ins_run, 13, r.12)
    bind_str(ins_run, 14, now)
    let _ = ins_run.step() catch { _ => false }
    ins_run.reset() catch { _ => () }
  }
  finish_stmt(ins_run)

  // Assignees & step_runs for run-kd-v1-live (step 1 verified, step 2 available for live demo!)
  exec_sql(
    self.conn,
    "INSERT INTO run_assignees(id,run_id,role_key,user_id,user_name,assignment_snapshot) VALUES " +
    "('ras-live-1','run-kd-v1-live','morning_baker',1002,'顾宁','{\"site\":\"site-hq\",\"validTo\":\"2027-12-31\"}')," +
    "('ras-live-2','run-kd-v1-live','store_manager',1001,'陈露','{\"site\":\"site-hq\",\"validTo\":\"2027-12-31\"}')," +
    "('ras-live-3','run-kd-v1-live','quality_reviewer',1003,'谢芸','{\"site\":\"site-hq\",\"validTo\":\"2027-12-31\"}');",
  )

  let ins_sr = prepare_stmt(
    self.conn,
    "INSERT INTO step_runs(id,run_id,step_key,status,started_at,completed_at,executor_id,executor_name,values_json,values_history_json,condition_evidence,skip_reason,skip_approver_id,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'',0,?12,?12,1)",
  )
  let live_srs : Array[(String, String, String, String, String, String, Int32, String, String, String, String)] = [
    ("sr-live-1", "run-kd-v1-live", "wash_hands", "verified", now, now, 1002, "顾宁", "{\"photo_verified\":true,\"photo_note\":\"早班工服及七步洗手留照合格\"}", "[{\"values\":{\"photo_verified\":true},\"at\":\"\{now}\",\"actorId\":1002}]", ""),
    ("sr-live-2", "run-kd-v1-live", "check_fridge_temp", "available", "", "", 0, "", "{}", "[]", ""),
    ("sr-live-3", "run-kd-v1-live", "temp_exception_action", "pending", "", "", 0, "", "{}", "[]", ""),
    ("sr-live-4", "run-kd-v1-live", "sanitize_tools", "pending", "", "", 0, "", "{}", "[]", ""),
    ("sr-live-5", "run-kd-v1-live", "opening_confirm", "pending", "", "", 0, "", "{}", "[]", ""),
  ]
  for sr in live_srs {
    bind_str(ins_sr, 1, sr.0)
    bind_str(ins_sr, 2, sr.1)
    bind_str(ins_sr, 3, sr.2)
    bind_str(ins_sr, 4, sr.3)
    bind_str(ins_sr, 5, sr.4)
    bind_str(ins_sr, 6, sr.5)
    bind_int(ins_sr, 7, sr.6)
    bind_str(ins_sr, 8, sr.7)
    bind_str(ins_sr, 9, sr.8)
    bind_str(ins_sr, 10, sr.9)
    bind_str(ins_sr, 11, sr.10)
    bind_str(ins_sr, 12, now)
    let _ = ins_sr.step() catch { _ => false }
    ins_sr.reset() catch { _ => () }
  }
  // Seed completed step_runs for run-kd-hist-4 so amendment demo & audit trail work out of the box
  let hist_srs : Array[(String, String, String, String, String, Int32, String, String)] = [
    ("sr-h4-1", "run-kd-hist-4", "wash_hands", "verified", "2026-12-27T22:35:00Z", 1002, "顾宁", "{\"photo_verified\":true,\"photo_note\":\"洗手留照正常\"}"),
    ("sr-h4-2", "run-kd-hist-4", "check_fridge_temp", "verified", "2026-12-27T22:40:00Z", 1002, "顾宁", "{\"temp_c\":2.8}"),
    ("sr-h4-3", "run-kd-hist-4", "temp_exception_action", "not_applicable", "2026-12-27T22:40:00Z", 0, "", "{}"),
    ("sr-h4-4", "run-kd-hist-4", "sanitize_tools", "verified", "2026-12-27T22:55:00Z", 1002, "顾宁", "{\"contact_minutes\":3.5,\"sanitizer_batch\":\"XD-20261227-A\"}"),
    ("sr-h4-5", "run-kd-hist-4", "opening_confirm", "verified", "2026-12-27T23:08:00Z", 1001, "陈露", "{\"area_clean\":true,\"opening_note\":\"正常开店\"}"),
  ]
  for sr in hist_srs {
    bind_str(ins_sr, 1, sr.0)
    bind_str(ins_sr, 2, sr.1)
    bind_str(ins_sr, 3, sr.2)
    bind_str(ins_sr, 4, sr.3)
    bind_str(ins_sr, 5, sr.4)
    bind_str(ins_sr, 6, sr.4)
    bind_int(ins_sr, 7, sr.5)
    bind_str(ins_sr, 8, sr.6)
    bind_str(ins_sr, 9, sr.7)
    bind_str(ins_sr, 10, "[{\"values\":\{sr.7},\"at\":\"\{sr.4}\",\"actorId\":\{sr.5}}]")
    bind_str(ins_sr, 11, if sr.3 == "not_applicable" { "temp_c=2.8 在 0-4℃ 合格区间，异常分支不适用" } else { "" })
    bind_str(ins_sr, 12, now)
    let _ = ins_sr.step() catch { _ => false }
    ins_sr.reset() catch { _ => () }
  }
  finish_stmt(ins_sr)

  // Seed dual signoff record on hist-4 sanitize_tools
  exec_sql(
    self.conn,
    "INSERT INTO step_signoffs(id,step_run_id,user_id,user_name,kind,result,note,signed_at) VALUES " +
    "('so-h4-1','sr-h4-4',1002,'顾宁','executor','submitted','按 v1 浸泡 3.5 分钟','2026-12-27T22:50:00Z')," +
    "('so-h4-2','sr-h4-4',1003,'谢芸','reviewer','verified','现场复核浸泡时长与浓度合格','2026-12-27T22:55:00Z');",
  )

  // Seed a template for SOP CSV import
  exec_sql(
    self.conn,
    "INSERT INTO templates(id,workspace_id,domain_id,code,name,kind,current_version_no,schema_json,created_at,updated_at,row_version) VALUES " +
    "('tpl-sop-steps','ws-qinghe','site-hq','TPL-SOP-STEPS-V1','标准作业步骤导入模板','sop_steps',1,'{\"columns\":[\"step_key\",\"position\",\"title\",\"role_key\",\"critical\",\"signoff_mode\",\"instructions\"],\"maxRows\":10000}', '\{now}','\{now}',1);",
  )

  // Seed initial audit events
  exec_sql(
    self.conn,
    "INSERT INTO audit_events(id,workspace_id,domain_id,actor_id,actor_name,action,entity_type,entity_id,before_state,after_state,reason,source,request_id,created_at) VALUES " +
    "('evt-seed-1','ws-qinghe','site-hq',1003,'谢芸','publish_version','procedure_version','ver-kd-001-v2','approved','effective','重大变更：器具消毒接触时间 3 分钟 -> 5 分钟，触发全体重签','seed','seed-req-1','\{now}');",
  )
}

// ============================================================================
// Common KV, Bot, Role Bindings, Idempotency, Audit, Settings & Templates
// ============================================================================

///|
pub fn Store::kv_get(self : Store, key : String) -> String? {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_kv WHERE key = ?1") catch {
    _ => return None
  }
  bind_str(stmt, 1, key)
  let mut out : String? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(col_str(stmt, 0))
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::kv_set(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_kv(key,value,updated_at) VALUES (?1,?2,?3) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  bind_str(stmt, 3, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let raw = match self.kv_get("bot_config") {
    Some(s) => s
    None => return { id: 0, name: DEFAULT_BOT_NAME, token: "" }
  }
  match (@json.parse(raw) catch { _ => Json::null() }) {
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
  self.kv_set("bot_config", Json::object(m).stringify())
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let cur = self.list_known_admins()
  if cur.contains(userid) {
    return
  }
  cur.push(userid)
  let arr = Json::array(cur.map(fn(id) { Json::number(id.to_double()) }))
  self.kv_set("known_admins", arr.stringify())
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  let raw = match self.kv_get("known_admins") {
    Some(s) => s
    None => return []
  }
  match (@json.parse(raw) catch { _ => Json::null() }) {
    Array(items) => {
      let out : Array[Int32] = []
      for it in items {
        if it is Number(n, ..) {
          let v = n.to_int()
          if v > 0 {
            out.push(v)
          }
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBindingRecord] {
  let out : Array[RoleBindingRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,workspace_id,domain_id,userid,nickname,role,active,created_at FROM role_bindings WHERE userid = ?1 ORDER BY created_at ASC",
  ) catch {
    _ => return out
  }
  bind_int(stmt, 1, userid)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      workspace_id: col_str(stmt, 1),
      domain_id: col_str(stmt, 2),
      userid: col_int(stmt, 3),
      nickname: col_str(stmt, 4),
      role: col_str(stmt, 5),
      active: col_bool(stmt, 6),
      created_at: col_str(stmt, 7),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_all_role_bindings(self : Store) -> Array[RoleBindingRecord] {
  let out : Array[RoleBindingRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,workspace_id,domain_id,userid,nickname,role,active,created_at FROM role_bindings ORDER BY userid ASC, role ASC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      workspace_id: col_str(stmt, 1),
      domain_id: col_str(stmt, 2),
      userid: col_int(stmt, 3),
      nickname: col_str(stmt, 4),
      role: col_str(stmt, 5),
      active: col_bool(stmt, 6),
      created_at: col_str(stmt, 7),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::upsert_role_binding(
  self : Store,
  domain_id : String,
  userid : Int32,
  nickname : String,
  role : String,
  active : Bool,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let id = self.next_id("rb")
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings(id,workspace_id,domain_id,userid,nickname,role,active,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8,1) " +
    "ON CONFLICT(workspace_id,domain_id,userid,role) DO UPDATE SET nickname=excluded.nickname, active=excluded.active, updated_at=excluded.updated_at, row_version=row_version+1",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_int(stmt, 4, userid)
  bind_str(stmt, 5, nickname)
  bind_str(stmt, 6, role)
  bind_bool(stmt, 7, active)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  route : String,
  actor_id : Int32,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE idem_key = ?1 AND route = ?2 AND actor_id = ?3",
  )
  bind_str(stmt, 1, idem_key)
  bind_str(stmt, 2, route)
  bind_int(stmt, 3, actor_id)
  let mut found : (String, Int32, String)? = None
  if (stmt.step() catch { _ => false }) {
    found = Some((col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2)))
  }
  finish_stmt(stmt)
  match found {
    None => None
    Some((stored_hash, status, body)) => {
      if stored_hash != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_CONFLICT",
          "相同的 Idempotency-Key 携带了不同的请求载荷",
        )
      }
      Some((status, body))
    }
  }
}

///|
pub fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  route : String,
  actor_id : Int32,
  payload_hash : String,
  status_code : Int32,
  response_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys(idem_key,route,actor_id,payload_hash,status_code,response_json,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
  )
  bind_str(stmt, 1, idem_key)
  bind_str(stmt, 2, route)
  bind_int(stmt, 3, actor_id)
  bind_str(stmt, 4, payload_hash)
  bind_int(stmt, 5, status_code)
  bind_str(stmt, 6, response_json)
  bind_str(stmt, 7, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::log_audit(
  self : Store,
  domain_id : String,
  actor : AuthUser,
  action : String,
  entity_type : String,
  entity_id : String,
  before_state : String,
  after_state : String,
  reason~ : String = "",
  source~ : String = "ui",
  request_id~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events(id,workspace_id,domain_id,actor_id,actor_name,action,entity_type,entity_id,before_state,after_state,reason,source,request_id,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
  )
  bind_str(stmt, 1, self.next_id("evt"))
  bind_str(stmt, 2, actor.workspace_id)
  bind_str(stmt, 3, domain_id)
  bind_int(stmt, 4, actor.userid)
  bind_str(stmt, 5, actor.nickname)
  bind_str(stmt, 6, action)
  bind_str(stmt, 7, entity_type)
  bind_str(stmt, 8, entity_id)
  bind_str(stmt, 9, before_state)
  bind_str(stmt, 10, after_state)
  bind_str(stmt, 11, reason)
  bind_str(stmt, 12, source)
  bind_str(stmt, 13, request_id)
  bind_str(stmt, 14, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::list_audit_events(
  self : Store,
  limit~ : Int32 = 50,
  entity_type~ : String = "",
  entity_id~ : String = "",
) -> Array[AuditEventRecord] {
  let lim = if limit <= 0 || limit > 100 { 50 } else { limit }
  let out : Array[AuditEventRecord] = []
  let sql = if entity_type != "" && entity_id != "" {
    "SELECT id,workspace_id,domain_id,actor_id,actor_name,action,entity_type,entity_id,before_state,after_state,reason,source,request_id,created_at FROM audit_events WHERE entity_type = ?1 AND entity_id = ?2 ORDER BY created_at DESC LIMIT ?3"
  } else if entity_type != "" {
    "SELECT id,workspace_id,domain_id,actor_id,actor_name,action,entity_type,entity_id,before_state,after_state,reason,source,request_id,created_at FROM audit_events WHERE entity_type = ?1 ORDER BY created_at DESC LIMIT ?2"
  } else {
    "SELECT id,workspace_id,domain_id,actor_id,actor_name,action,entity_type,entity_id,before_state,after_state,reason,source,request_id,created_at FROM audit_events ORDER BY created_at DESC LIMIT ?1"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return out }
  if entity_type != "" && entity_id != "" {
    bind_str(stmt, 1, entity_type)
    bind_str(stmt, 2, entity_id)
    bind_int(stmt, 3, lim)
  } else if entity_type != "" {
    bind_str(stmt, 1, entity_type)
    bind_int(stmt, 2, lim)
  } else {
    bind_int(stmt, 1, lim)
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      workspace_id: col_str(stmt, 1),
      domain_id: col_str(stmt, 2),
      actor_id: col_int(stmt, 3),
      actor_name: col_str(stmt, 4),
      action: col_str(stmt, 5),
      entity_type: col_str(stmt, 6),
      entity_id: col_str(stmt, 7),
      before_state: col_str(stmt, 8),
      after_state: col_str(stmt, 9),
      reason: col_str(stmt, 10),
      source: col_str(stmt, 11),
      request_id: col_str(stmt, 12),
      created_at: col_str(stmt, 13),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::enqueue_outbox(
  self : Store,
  domain_id : String,
  target_userid : Int32,
  title : String,
  body : String,
  link_query~ : String = "",
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO outbox(id,workspace_id,domain_id,target_userid,title,body,link_query,status,attempts,last_error,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,'pending',0,'',?8,?8)",
  ) catch {
    _ => return
  }
  let now = @plugin_kit.now_iso()
  bind_str(stmt, 1, self.next_id("obx"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_int(stmt, 4, target_userid)
  bind_str(stmt, 5, title)
  bind_str(stmt, 6, body)
  bind_str(stmt, 7, link_query)
  bind_str(stmt, 8, now)
  let _ = stmt.step() catch { _ => false }
  finish_stmt(stmt)
}

///|
pub fn Store::list_outbox(
  self : Store,
  status~ : String = "pending",
  limit~ : Int32 = 20,
) -> Array[OutboxRecord] {
  let out : Array[OutboxRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,target_userid,title,body,link_query,status,attempts,last_error,created_at FROM outbox WHERE status = ?1 ORDER BY created_at ASC LIMIT ?2",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, status)
  bind_int(stmt, 2, limit)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      target_userid: col_int(stmt, 1),
      title: col_str(stmt, 2),
      body: col_str(stmt, 3),
      link_query: col_str(stmt, 4),
      status: col_str(stmt, 5),
      attempts: col_int(stmt, 6),
      last_error: col_str(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::mark_outbox_result(
  self : Store,
  id : String,
  status : String,
  last_error : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE outbox SET status = ?1, attempts = attempts + 1, last_error = ?2, updated_at = ?3 WHERE id = ?4",
  )
  bind_str(stmt, 1, status)
  bind_str(stmt, 2, last_error)
  bind_str(stmt, 3, @plugin_kit.now_iso())
  bind_str(stmt, 4, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::cleanup_expired_exports(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE export_runs SET status = 'expired', updated_at = ?1 WHERE status = 'ready' AND expires_at < ?1",
  )
  bind_str(stmt, 1, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::list_sites(self : Store) -> Array[SiteRecord] {
  let out : Array[SiteRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,workspace_id,code,name,timezone,status FROM sites ORDER BY code ASC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      workspace_id: col_str(stmt, 1),
      code: col_str(stmt, 2),
      name: col_str(stmt, 3),
      timezone: col_str(stmt, 4),
      status: col_str(stmt, 5),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::site_name(self : Store, site_id : String) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT name FROM sites WHERE id = ?1") catch {
    _ => return site_id
  }
  bind_str(stmt, 1, site_id)
  let mut out = site_id
  if (stmt.step() catch { _ => false }) {
    out = col_str(stmt, 0)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_version_digest(self : Store, version_id : String) -> String {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT content_digest FROM procedure_versions WHERE id = ?1",
  ) catch {
    _ => return ""
  }
  bind_str(stmt, 1, version_id)
  let mut out = ""
  if (stmt.step() catch { _ => false }) {
    out = col_str(stmt, 0)
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::workspace_storage_bytes(self : Store) -> Int64 {
  scalar_i64(self.conn, "SELECT COALESCE(SUM(size_bytes), 0) FROM files") catch {
    _ => 0L
  }
}

///|
pub fn Store::save_file_record(
  self : Store,
  domain_id : String,
  storage_key : String,
  original_name : String,
  mime_type : String,
  size_bytes : Int64,
  sha256 : String,
  actor : AuthUser,
) -> FileRecord raise @plugin_kit.ApiFail {
  let used = self.workspace_storage_bytes()
  if used + size_bytes > WORKSPACE_QUOTA_BYTES {
    raise @plugin_kit.PayloadTooLarge(
      "工作区附件存储配额已满（上限 2 GB），请清理后再上传",
    )
  }
  let id = self.next_id("file")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO files(id,workspace_id,domain_id,storage_key,original_name,mime_type,size_bytes,sha256,uploaded_by,uploaded_by_name,created_at,updated_at,row_version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?11,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, actor.workspace_id)
  bind_str(stmt, 3, domain_id)
  bind_str(stmt, 4, storage_key)
  bind_str(stmt, 5, original_name)
  bind_str(stmt, 6, mime_type)
  bind_i64(stmt, 7, size_bytes)
  bind_str(stmt, 8, sha256)
  bind_int(stmt, 9, actor.userid)
  bind_str(stmt, 10, actor.nickname)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)
  {
    id,
    workspace_id: actor.workspace_id,
    domain_id,
    storage_key,
    original_name,
    mime_type,
    size_bytes,
    sha256,
    uploaded_by: actor.userid,
    uploaded_by_name: actor.nickname,
    created_at: now,
  }
}

///|
pub fn Store::get_file_record(
  self : Store,
  file_id : String,
) -> FileRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,workspace_id,domain_id,storage_key,original_name,mime_type,size_bytes,sha256,uploaded_by,uploaded_by_name,created_at FROM files WHERE id = ?1",
  )
  bind_str(stmt, 1, file_id)
  if !(stmt.step() catch { _ => false }) {
    finish_stmt(stmt)
    raise @plugin_kit.NotFound("附件不存在")
  }
  let rec : FileRecord = {
    id: col_str(stmt, 0),
    workspace_id: col_str(stmt, 1),
    domain_id: col_str(stmt, 2),
    storage_key: col_str(stmt, 3),
    original_name: col_str(stmt, 4),
    mime_type: col_str(stmt, 5),
    size_bytes: col_i64(stmt, 6),
    sha256: col_str(stmt, 7),
    uploaded_by: col_int(stmt, 8),
    uploaded_by_name: col_str(stmt, 9),
    created_at: col_str(stmt, 10),
  }
  finish_stmt(stmt)
  rec
}

///|
pub fn Store::pending_badge_count_for_user(self : Store, userid : Int32) -> Int32 {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM ack_requirements WHERE user_id = ?1 AND status = 'pending'",
  ) catch {
    _ => return 0
  }
  bind_int(stmt, 1, userid)
  let mut cnt = 0
  if (stmt.step() catch { _ => false }) {
    cnt = col_int(stmt, 0)
  }
  finish_stmt(stmt)
  cnt
}
