///|
/// SQLite WAL persistence layer for Internal Audit:
/// Full C3 + Audit domain schema, query helpers, and realistic Chinese demo seed data
/// ("海岚精密制造" / NS-2027-001 采购付款内审).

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
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  userid INTEGER NOT NULL,
    #|  nickname TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL CHECK(role IN ('audit_admin','audit_head','lead_auditor','auditor','reviewer','risk_acceptor','auditee')),
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, domain_id, userid, role)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_role_bindings_user ON role_bindings(workspace_id, userid, active);
    #|
    #|CREATE TABLE IF NOT EXISTS audit_templates (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  kind TEXT NOT NULL DEFAULT 'program',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, code)
    #|);
    #|CREATE TABLE IF NOT EXISTS audit_template_versions (
    #|  id TEXT PRIMARY KEY,
    #|  template_id TEXT NOT NULL REFERENCES audit_templates(id) ON DELETE CASCADE,
    #|  version_no INTEGER NOT NULL,
    #|  content_json TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(template_id, version_no)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS audit_events (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  actor_id INTEGER NOT NULL,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  action TEXT NOT NULL,
    #|  before_json TEXT NOT NULL DEFAULT '{}',
    #|  after_json TEXT NOT NULL DEFAULT '{}',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  source TEXT NOT NULL DEFAULT 'api',
    #|  request_id TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_audit_events_ws ON audit_events(workspace_id, created_at DESC);
    #|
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
    #|
    #|CREATE TABLE IF NOT EXISTS jobs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  kind TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('pending','running','completed','failed')),
    #|  dedupe_key TEXT NOT NULL DEFAULT '',
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  result_json TEXT NOT NULL DEFAULT '{}',
    #|  error_msg TEXT NOT NULL DEFAULT '',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  lease_until TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS outbox (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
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
    #|
    #|CREATE TABLE IF NOT EXISTS files (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  storage_key TEXT NOT NULL UNIQUE,
    #|  filename TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0),
    #|  sha256 TEXT NOT NULL,
    #|  classification TEXT NOT NULL DEFAULT 'restricted',
    #|  uploaded_by INTEGER NOT NULL,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS file_refs (
    #|  id TEXT PRIMARY KEY,
    #|  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  revision_no INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS import_runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  kind TEXT NOT NULL DEFAULT 'population',
    #|  project_id TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('previewed','committed','failed')),
    #|  total_rows INTEGER NOT NULL DEFAULT 0,
    #|  valid_rows INTEGER NOT NULL DEFAULT 0,
    #|  error_rows INTEGER NOT NULL DEFAULT 0,
    #|  committed_entity_id TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS import_rows (
    #|  id TEXT PRIMARY KEY,
    #|  run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
    #|  row_no INTEGER NOT NULL,
    #|  source_key TEXT NOT NULL,
    #|  payload_json TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('valid','error')),
    #|  error_msg TEXT NOT NULL DEFAULT ''
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS export_runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  kind TEXT NOT NULL,
    #|  project_id TEXT NOT NULL DEFAULT '',
    #|  filter_json TEXT NOT NULL DEFAULT '{}',
    #|  status TEXT NOT NULL CHECK(status IN ('ready','expired','failed')),
    #|  file_token TEXT NOT NULL DEFAULT '',
    #|  filename TEXT NOT NULL DEFAULT '',
    #|  expires_at TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS task_links (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  host_task_id INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS retention_holds (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  reason TEXT NOT NULL,
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS audit_plans (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'internal_audit',
    #|  year INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  owner_id INTEGER NOT NULL,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('draft','approved','active','closed')),
    #|  budget_hours INTEGER NOT NULL DEFAULT 0,
    #|  original_end_date TEXT NOT NULL DEFAULT '',
    #|  current_end_date TEXT NOT NULL DEFAULT '',
    #|  adjustment_reason TEXT NOT NULL DEFAULT '',
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS audit_projects (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  plan_id TEXT REFERENCES audit_plans(id) ON DELETE SET NULL,
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  theme TEXT NOT NULL DEFAULT '',
    #|  department TEXT NOT NULL DEFAULT '',
    #|  risk_level TEXT NOT NULL CHECK(risk_level IN ('low','medium','high','critical')),
    #|  scope_json TEXT NOT NULL DEFAULT '{}',
    #|  conflict_user_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  budget_hours INTEGER NOT NULL DEFAULT 80,
    #|  lead_id INTEGER NOT NULL,
    #|  lead_name TEXT NOT NULL DEFAULT '',
    #|  reviewer_id INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  original_due_date TEXT NOT NULL DEFAULT '',
    #|  due_date TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('draft','approved','fieldwork','review','reported','followup','closed','aborted')),
    #|  abort_reason TEXT NOT NULL DEFAULT '',
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, code)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_projects_ws_status ON audit_projects(workspace_id, domain_id, status, due_date);
    #|
    #|CREATE TABLE IF NOT EXISTS audit_program_versions (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  project_id TEXT NOT NULL REFERENCES audit_projects(id) ON DELETE CASCADE,
    #|  version_no INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  criteria_json TEXT NOT NULL DEFAULT '[]',
    #|  frozen_at TEXT NOT NULL,
    #|  frozen_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(project_id, version_no)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS populations (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  project_id TEXT NOT NULL REFERENCES audit_projects(id) ON DELETE CASCADE,
    #|  version_no INTEGER NOT NULL,
    #|  name TEXT NOT NULL,
    #|  row_count INTEGER NOT NULL CHECK(row_count >= 0),
    #|  totals_by_currency_json TEXT NOT NULL DEFAULT '{}',
    #|  total_minor INTEGER NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  digest TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(project_id, version_no)
    #|);
    #|CREATE TABLE IF NOT EXISTS population_rows (
    #|  id TEXT PRIMARY KEY,
    #|  population_id TEXT NOT NULL REFERENCES populations(id) ON DELETE CASCADE,
    #|  source_key TEXT NOT NULL,
    #|  amount_minor INTEGER NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  stratum TEXT NOT NULL DEFAULT '常规',
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  UNIQUE(population_id, source_key)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS sample_sets (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  project_id TEXT NOT NULL REFERENCES audit_projects(id) ON DELETE CASCADE,
    #|  population_id TEXT NOT NULL REFERENCES populations(id) ON DELETE RESTRICT,
    #|  method TEXT NOT NULL CHECK(method IN ('random','stratified','judgmental')),
    #|  seed INTEGER NOT NULL DEFAULT 0,
    #|  algorithm_version TEXT NOT NULL DEFAULT 'SPLITMIX64-v1',
    #|  selected_count INTEGER NOT NULL CHECK(selected_count > 0),
    #|  strata_json TEXT NOT NULL DEFAULT '{}',
    #|  justification TEXT NOT NULL DEFAULT '',
    #|  frozen_by INTEGER NOT NULL DEFAULT 0,
    #|  frozen_at TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS sample_items (
    #|  id TEXT PRIMARY KEY,
    #|  set_id TEXT NOT NULL REFERENCES sample_sets(id) ON DELETE CASCADE,
    #|  row_id TEXT NOT NULL REFERENCES population_rows(id) ON DELETE RESTRICT,
    #|  source_key TEXT NOT NULL,
    #|  amount_minor INTEGER NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  stratum TEXT NOT NULL DEFAULT '',
    #|  selection_reason TEXT NOT NULL DEFAULT '',
    #|  UNIQUE(set_id, row_id)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS evidence_requests (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  project_id TEXT NOT NULL REFERENCES audit_projects(id) ON DELETE CASCADE,
    #|  sample_id TEXT NOT NULL DEFAULT '',
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  assignee_id INTEGER NOT NULL,
    #|  assignee_name TEXT NOT NULL DEFAULT '',
    #|  due_date TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('open','submitted','returned','accepted')),
    #|  return_reason TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_ev_req_assignee ON evidence_requests(workspace_id, assignee_id, status, due_date);
    #|
    #|CREATE TABLE IF NOT EXISTS evidence_items (
    #|  id TEXT PRIMARY KEY,
    #|  request_id TEXT NOT NULL REFERENCES evidence_requests(id) ON DELETE CASCADE,
    #|  revision_no INTEGER NOT NULL,
    #|  file_id TEXT NOT NULL DEFAULT '',
    #|  filename TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL DEFAULT 0,
    #|  sha256 TEXT NOT NULL DEFAULT '',
    #|  classification TEXT NOT NULL DEFAULT 'restricted',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  submitted_by INTEGER NOT NULL,
    #|  submitted_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(request_id, revision_no)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS workpapers (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  project_id TEXT NOT NULL REFERENCES audit_projects(id) ON DELETE CASCADE,
    #|  program_version_id TEXT NOT NULL DEFAULT '',
    #|  sample_id TEXT NOT NULL DEFAULT '',
    #|  ref_code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  procedure_text TEXT NOT NULL DEFAULT '',
    #|  expected_result TEXT NOT NULL DEFAULT '',
    #|  execution_notes TEXT NOT NULL DEFAULT '',
    #|  conclusion TEXT NOT NULL DEFAULT 'pending',
    #|  status TEXT NOT NULL CHECK(status IN ('draft','submitted','accepted')),
    #|  revision_no INTEGER NOT NULL DEFAULT 1,
    #|  performer_id INTEGER NOT NULL,
    #|  performer_name TEXT NOT NULL DEFAULT '',
    #|  reviewer_id INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  review_note TEXT NOT NULL DEFAULT '',
    #|  locked_evidence_json TEXT NOT NULL DEFAULT '[]',
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(project_id, ref_code)
    #|);
    #|CREATE TABLE IF NOT EXISTS workpaper_evidence (
    #|  id TEXT PRIMARY KEY,
    #|  workpaper_id TEXT NOT NULL REFERENCES workpapers(id) ON DELETE CASCADE,
    #|  evidence_id TEXT NOT NULL REFERENCES evidence_items(id) ON DELETE RESTRICT,
    #|  revision_no INTEGER NOT NULL DEFAULT 1,
    #|  file_sha256 TEXT NOT NULL DEFAULT '',
    #|  page_ref TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS findings (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  project_id TEXT NOT NULL REFERENCES audit_projects(id) ON DELETE CASCADE,
    #|  workpaper_id TEXT NOT NULL DEFAULT '',
    #|  sample_id TEXT NOT NULL DEFAULT '',
    #|  code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  facts TEXT NOT NULL DEFAULT '',
    #|  criteria TEXT NOT NULL DEFAULT '',
    #|  impact TEXT NOT NULL DEFAULT '',
    #|  recommendation TEXT NOT NULL DEFAULT '',
    #|  severity TEXT NOT NULL CHECK(severity IN ('low','medium','high','critical')),
    #|  fact_status TEXT NOT NULL CHECK(fact_status IN ('pending','confirmed','disputed')),
    #|  status TEXT NOT NULL CHECK(status IN ('draft','fact_check','issued','remediating','verification','closed','reopened')),
    #|  auditee_id INTEGER NOT NULL DEFAULT 0,
    #|  auditee_name TEXT NOT NULL DEFAULT '',
    #|  risk_accepted INTEGER NOT NULL DEFAULT 0,
    #|  risk_acceptance_id TEXT NOT NULL DEFAULT '',
    #|  closed_at TEXT NOT NULL DEFAULT '',
    #|  reopen_count INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(project_id, code)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_findings_ws_status ON findings(workspace_id, domain_id, status, severity);
    #|
    #|CREATE TABLE IF NOT EXISTS finding_responses (
    #|  id TEXT PRIMARY KEY,
    #|  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
    #|  author_id INTEGER NOT NULL,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  kind TEXT NOT NULL CHECK(kind IN ('confirm','objection','supplement')),
    #|  text TEXT NOT NULL,
    #|  revision_no INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(finding_id, revision_no)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS actions (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
    #|  project_id TEXT NOT NULL REFERENCES audit_projects(id) ON DELETE CASCADE,
    #|  title TEXT NOT NULL,
    #|  action_type TEXT NOT NULL CHECK(action_type IN ('interim','long_term')),
    #|  owner_id INTEGER NOT NULL,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  original_due TEXT NOT NULL,
    #|  current_due TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('open','submitted','verified','cancelled')),
    #|  completion_note TEXT NOT NULL DEFAULT '',
    #|  evidence_file_id TEXT NOT NULL DEFAULT '',
    #|  submitted_at TEXT NOT NULL DEFAULT '',
    #|  verified_at TEXT NOT NULL DEFAULT '',
    #|  verified_by INTEGER NOT NULL DEFAULT 0,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_actions_ws_due ON actions(workspace_id, owner_id, status, original_due);
    #|
    #|CREATE TABLE IF NOT EXISTS action_extensions (
    #|  id TEXT PRIMARY KEY,
    #|  action_id TEXT NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
    #|  previous_due TEXT NOT NULL,
    #|  new_due TEXT NOT NULL,
    #|  reason TEXT NOT NULL,
    #|  approved_by INTEGER NOT NULL,
    #|  approved_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS verifications (
    #|  id TEXT PRIMARY KEY,
    #|  action_id TEXT NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
    #|  verifier_id INTEGER NOT NULL,
    #|  verifier_name TEXT NOT NULL DEFAULT '',
    #|  result TEXT NOT NULL CHECK(result IN ('passed','failed')),
    #|  note TEXT NOT NULL DEFAULT '',
    #|  evidence_id TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS risk_acceptances (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
    #|  approver_id INTEGER NOT NULL,
    #|  approver_name TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL,
    #|  expires_on TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('active','expired','revoked')),
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS finding_reopens (
    #|  id TEXT PRIMARY KEY,
    #|  finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
    #|  reason TEXT NOT NULL,
    #|  evidence_id TEXT NOT NULL DEFAULT '',
    #|  actor_id INTEGER NOT NULL,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  prior_conclusion TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS report_versions (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-hailan',
    #|  domain_id TEXT NOT NULL DEFAULT 'procurement',
    #|  project_id TEXT NOT NULL REFERENCES audit_projects(id) ON DELETE CASCADE,
    #|  version_no INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  scope_limitations TEXT NOT NULL DEFAULT '',
    #|  management_response TEXT NOT NULL DEFAULT '',
    #|  manifest_json TEXT NOT NULL DEFAULT '{}',
    #|  status TEXT NOT NULL CHECK(status IN ('draft','released')),
    #|  released_by INTEGER NOT NULL DEFAULT 0,
    #|  released_by_name TEXT NOT NULL DEFAULT '',
    #|  released_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(project_id, version_no)
    #|);
  exec_sql(self.conn, ddl)
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let count = scalar_i64(self.conn, "SELECT COUNT(*) FROM audit_projects")
  if count > 0L {
    return
  }
  let now = "2026-12-26T09:00:00Z"

  // Settings & organization metadata
  self.set_kv(
    "settings",
    "{\"organization\":\"海岚精密制造\",\"timezone\":\"Asia/Shanghai\",\"defaultCurrency\":\"CNY\",\"maxUploadMb\":20,\"workspaceQuotaGb\":2,\"retentionDays\":1825,\"samplingAlgorithm\":\"SPLITMIX64-v1\"}",
  )

  // Role bindings (林澄=1001 主审/负责人, 周衡=1002 复核人/风险接受人, 赵敏=1003 采购被审整改人, 陈砚=1004 研发无权员工不授审计角)
  let seed_roles : Array[(String, String, Int32, String, String)] = [
    ("rb-1001-head", "internal_audit", 1001, "林澄", "audit_head"),
    ("rb-1001-lead", "internal_audit", 1001, "林澄", "lead_auditor"),
    ("rb-1002-rev", "internal_audit", 1002, "周衡", "reviewer"),
    ("rb-1002-ra", "internal_audit", 1002, "周衡", "risk_acceptor"),
    ("rb-1003-auditee", "procurement", 1003, "赵敏", "auditee"),
  ]
  for r in seed_roles {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO role_bindings (id, workspace_id, domain_id, userid, nickname, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)",
    )
    bind_str(stmt, 1, r.0)
    bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
    bind_str(stmt, 3, r.1)
    bind_int(stmt, 4, r.2)
    bind_str(stmt, 5, r.3)
    bind_str(stmt, 6, r.4)
    bind_str(stmt, 7, now)
    bind_str(stmt, 8, now)
    step_and_finalize(stmt)
  }

  // Audit Program Template
  exec_sql(
    self.conn,
    "INSERT OR IGNORE INTO audit_templates (id, workspace_id, domain_id, code, name, kind, created_at, updated_at) VALUES ('tpl-p2p', 'ws-hailan', '*', 'TPL-P2P-2027', '采购至付款（P2P）标准内审程序模板', 'program', '2026-12-01T08:00:00Z', '2026-12-01T08:00:00Z');",
  )
  exec_sql(
    self.conn,
    "INSERT OR IGNORE INTO audit_template_versions (id, template_id, version_no, content_json, created_by, created_at) VALUES ('tplv-p2p-1', 'tpl-p2p', 1, '{\"steps\":[\"核验采购订单、入库验收单与发票三单匹配一致性\",\"抽查付款审批是否符合分级授权矩阵\",\"复核供应商主数据变更与银行账户变更双人复核记录\"]}', 1001, '2026-12-01T08:00:00Z');",
  )

  // Annual Plan 2027
  let plan_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_plans (id, workspace_id, domain_id, year, title, owner_id, owner_name, status, budget_hours, original_end_date, current_end_date, adjustment_reason, row_version, created_at, updated_at) VALUES (?, ?, 'internal_audit', 2027, ?, 1001, '林澄', 'active', 480, '2027-12-20', '2027-12-20', '', 1, ?, ?)",
  )
  bind_str(plan_stmt, 1, "plan-2027")
  bind_str(plan_stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(plan_stmt, 3, "海岚精密制造 2027 年度内审计划")
  bind_str(plan_stmt, 4, now)
  bind_str(plan_stmt, 5, now)
  step_and_finalize(plan_stmt)

  // Project 1: NS-2027-001 采购付款内审 (procurement domain)
  let p1_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_projects (id, workspace_id, domain_id, plan_id, code, name, theme, department, risk_level, scope_json, conflict_user_ids_json, budget_hours, lead_id, lead_name, reviewer_id, reviewer_name, original_due_date, due_date, status, abort_reason, row_version, created_at, updated_at) VALUES ('prj-ns-2027-001', ?, 'procurement', 'plan-2027', 'NS-2027-001', '采购付款内审', '采购验收与付款授权控制', '采购部', 'high', '{\"entity\":\"海岚精密制造\",\"period\":\"2026-07-01 ~ 2026-12-31\",\"controls\":[\"P2P-01 三单匹配\",\"P2P-02 分级付款授权\",\"P2P-03 供应商主数据双签\"]}', '[1003]', 160, 1001, '林澄', 1002, '周衡', '2027-02-28', '2027-02-28', 'followup', '', 4, ?, ?)",
  )
  bind_str(p1_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(p1_stmt, 2, now)
  bind_str(p1_stmt, 3, now)
  step_and_finalize(p1_stmt)

  // Frozen Program Version v1 for Project 1
  exec_sql(
    self.conn,
    "INSERT INTO audit_program_versions (id, workspace_id, domain_id, project_id, version_no, title, criteria_json, frozen_at, frozen_by, created_at) VALUES ('prog-ns1-v1', 'ws-hailan', 'procurement', 'prj-ns-2027-001', 1, '采购付款内审标准程序 v1', '[\"《采购与付款内部控制手册 v3.2》第4.2条 三单匹配\",\"《费用及付款授权矩阵 2026版》\",\"《供应商准入与变更管理办法》\"]', '2026-11-15T09:30:00Z', 1001, '2026-11-15T09:30:00Z');",
  )

  // Population v1: 100 rows, exact total = 120,000,000 minor units (CNY 1,200,000.00), including CG-0088 重复验收签字
  let pop_rows : Array[PopulationRowRecord] = []
  let mut running_total : Int64 = 0L
  for i in 1..<=100 {
    let key = if i < 10 {
      "CG-000\{i}"
    } else if i < 100 {
      "CG-00\{i}"
    } else {
      "CG-0\{i}"
    }
    let (amt, stratum, vendor, desc) = if i == 88 {
      (
        4_850_000L, // CNY 48,500.00
        "重点关注-重复签字预警",
        "苏南精密轴承有限公司",
        "CG-0088 重复验收签字（同批次入库单两次签字请款）",
      )
    } else if i <= 15 {
      (
        2_400_000L, // CNY 24,000.00 x 15 = 360,000.00
        "大额采购",
        "华东特种钢材供应中心",
        "精密数控刀具与特种合金采购付款",
      )
    } else if i <= 45 {
      (
        1_200_000L, // CNY 12,000.00 x 30 = 360,000.00
        "中额采购",
        "长三角工业耗材有限公司",
        "车间辅料与冷却液月度结算",
      )
    } else if i < 100 {
      (
        780_000L, // CNY 7,800.00 x 53 = 413,400.00
        "常规采购",
        "江南标准紧固件厂",
        "标准件常规补货采购付款",
      )
    } else {
      // i == 100: balance exactly to 120,000,000 minor units (CNY 1,200,000.00)
      (
        120_000_000L - running_total,
        "常规采购",
        "江南标准紧固件厂",
        "年末备品备件尾款结算",
      )
    }
    running_total = running_total + amt
    let payload : Map[String, Json] = Map([])
    payload["voucherNo"] = Json::string(key)
    payload["vendor"] = Json::string(vendor)
    payload["summary"] = Json::string(desc)
    payload["payDate"] = Json::string(
      if i <= 50 { "2026-09-18" } else { "2026-10-22" },
    )
    pop_rows.push({
      id: "pr-v1-\{key}",
      population_id: "pop-ns1-v1",
      source_key: key,
      amount_minor: amt,
      currency: "CNY",
      stratum,
      payload_json: Json::object(payload).stringify(),
    })
  }
  let (totals_json, total_minor, primary_cur) = aggregate_totals_by_currency(
    pop_rows,
  )
  let pop_digest = compute_population_digest(pop_rows)
  let pop_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO populations (id, workspace_id, domain_id, project_id, version_no, name, row_count, totals_by_currency_json, total_minor, currency, digest, created_by, created_at) VALUES ('pop-ns1-v1', ?, 'procurement', 'prj-ns-2027-001', 1, '2026 H2 采购付款总体（100笔）', 100, ?, ?, ?, ?, 1001, '2026-11-16T10:00:00Z')",
  )
  bind_str(pop_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(pop_stmt, 2, totals_json)
  bind_i64(pop_stmt, 3, total_minor)
  bind_str(pop_stmt, 4, primary_cur)
  bind_str(pop_stmt, 5, pop_digest)
  step_and_finalize(pop_stmt)

  for r in pop_rows {
    let rs = prepare_stmt(
      self.conn,
      "INSERT INTO population_rows (id, population_id, source_key, amount_minor, currency, stratum, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(rs, 1, r.id)
    bind_str(rs, 2, r.population_id)
    bind_str(rs, 3, r.source_key)
    bind_i64(rs, 4, r.amount_minor)
    bind_str(rs, 5, r.currency)
    bind_str(rs, 6, r.stratum)
    bind_str(rs, 7, r.payload_json)
    step_and_finalize(rs)
  }

  // Freeze Sample Set v1: deterministic stratified sampling seed=202701, 10 items (includes CG-0088!)
  let sampled = compute_audit_sample(pop_rows, "stratified", 202701L, 10)
  let ss_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO sample_sets (id, workspace_id, domain_id, project_id, population_id, method, seed, algorithm_version, selected_count, strata_json, justification, frozen_by, frozen_at, created_at) VALUES ('ss-ns1-v1', ?, 'procurement', 'prj-ns-2027-001', 'pop-ns1-v1', 'stratified', 202701, ?, ?, '{\"mode\":\"proportional\"}', '按金额与预警层级分层抽样 10 笔', 1001, '2026-11-16T10:30:00Z', '2026-11-16T10:30:00Z')",
  )
  bind_str(ss_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(ss_stmt, 2, SAMPLING_ALGORITHM_VERSION)
  bind_int(ss_stmt, 3, sampled.length())
  step_and_finalize(ss_stmt)

  let mut cg88_sample_id = ""
  for idx, s in sampled {
    let sid = "si-ns1-\{idx + 1}"
    if s.row.source_key == "CG-0088" {
      cg88_sample_id = sid
    }
    let si = prepare_stmt(
      self.conn,
      "INSERT INTO sample_items (id, set_id, row_id, source_key, amount_minor, currency, stratum, selection_reason) VALUES (?, 'ss-ns1-v1', ?, ?, ?, ?, ?, ?)",
    )
    bind_str(si, 1, sid)
    bind_str(si, 2, s.row.id)
    bind_str(si, 3, s.row.source_key)
    bind_i64(si, 4, s.row.amount_minor)
    bind_str(si, 5, s.row.currency)
    bind_str(si, 6, s.row.stratum)
    bind_str(si, 7, s.selection_reason)
    step_and_finalize(si)
  }
  if cg88_sample_id == "" {
    cg88_sample_id = "si-ns1-1"
  }

  // Evidence Requests (assigned to 赵敏=1003)
  let er1 = prepare_stmt(
    self.conn,
    "INSERT INTO evidence_requests (id, workspace_id, domain_id, project_id, sample_id, title, description, assignee_id, assignee_name, due_date, status, return_reason, created_by, row_version, created_at, updated_at) VALUES ('er-ns1-1', ?, 'procurement', 'prj-ns-2027-001', ?, 'CG-0088 采购订单、入库验收单与付款审批单', '请提供苏南精密轴承 48,500 元批次的完整三单与签字原件扫描件', 1003, '赵敏', '2026-11-25', 'accepted', '', 1001, 2, '2026-11-17T09:00:00Z', '2026-11-22T15:00:00Z')",
  )
  bind_str(er1, 1, DEFAULT_WORKSPACE_ID)
  bind_str(er1, 2, cg88_sample_id)
  step_and_finalize(er1)

  exec_sql(
    self.conn,
    "INSERT INTO evidence_items (id, request_id, revision_no, file_id, filename, size_bytes, sha256, classification, note, submitted_by, submitted_by_name, created_at) VALUES ('ev-ns1-1-v1', 'er-ns1-1', 1, '', 'CG-0088_验收单扫描件_v1.pdf', 324180, '7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26', 'restricted', '首次提交入库验收单与发票', 1003, '赵敏', '2026-11-20T14:10:00Z');",
  )
  exec_sql(
    self.conn,
    "INSERT INTO evidence_items (id, request_id, revision_no, file_id, filename, size_bytes, sha256, classification, note, submitted_by, submitted_by_name, created_at) VALUES ('ev-ns1-1-v2', 'er-ns1-1', 2, '', 'CG-0088_补件说明与仓库台账_v2.pdf', 418920, '2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae', 'restricted', '补充仓库出入库流水与二次签字情况说明', 1003, '赵敏', '2026-11-22T10:30:00Z');",
  )

  let er2 = prepare_stmt(
    self.conn,
    "INSERT INTO evidence_requests (id, workspace_id, domain_id, project_id, sample_id, title, description, assignee_id, assignee_name, due_date, status, return_reason, created_by, row_version, created_at, updated_at) VALUES ('er-ns1-2', ?, 'procurement', 'prj-ns-2027-001', 'si-ns1-2', '2026 H2 急采审批授权补录台账', '请提供小额急采超 1 万元审批留痕与事后双签记录', 1003, '赵敏', '2027-01-10', 'open', '', 1001, 1, '2026-12-20T09:00:00Z', '2026-12-20T09:00:00Z')",
  )
  bind_str(er2, 1, DEFAULT_WORKSPACE_ID)
  step_and_finalize(er2)

  // Workpapers (3 accepted workpapers by 林澄=1001, reviewed by 周衡=1002)
  let wp1 = prepare_stmt(
    self.conn,
    "INSERT INTO workpapers (id, workspace_id, domain_id, project_id, program_version_id, sample_id, ref_code, title, procedure_text, expected_result, execution_notes, conclusion, status, revision_no, performer_id, performer_name, reviewer_id, reviewer_name, review_note, locked_evidence_json, row_version, created_at, updated_at) VALUES ('wp-ns1-01', ?, 'procurement', 'prj-ns-2027-001', 'prog-ns1-v1', ?, 'WP-001', '采购验收三单匹配穿行与抽样测试', '抽取 10 笔采购付款样本，核对采购订单、入库验收单与发票编号、数量、金额及签字唯一性', '100% 样本三单匹配且无重复验收签字', '样本 CG-0088 存在同一入库单被重复验收签字并触发重复请款风险（金额 CNY 48,500.00），其余 9 笔三单一致', 'exception', 'accepted', 1, 1001, '林澄', 1002, '周衡', '证据链完整，锁定 v1/v2 证据哈希，同意转发现', '[{\"evidenceId\":\"ev-ns1-1-v1\",\"revisionNo\":1,\"sha256\":\"7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26\",\"pageRef\":\"P2-P4\"}]', 2, '2026-11-23T10:00:00Z', '2026-11-25T16:00:00Z')",
  )
  bind_str(wp1, 1, DEFAULT_WORKSPACE_ID)
  bind_str(wp1, 2, cg88_sample_id)
  step_and_finalize(wp1)

  exec_sql(
    self.conn,
    "INSERT INTO workpaper_evidence (id, workpaper_id, evidence_id, revision_no, file_sha256, page_ref, created_at) VALUES ('wpe-1', 'wp-ns1-01', 'ev-ns1-1-v1', 1, '7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26', 'P2-P4', '2026-11-23T10:05:00Z');",
  )

  let wp2 = prepare_stmt(
    self.conn,
    "INSERT INTO workpapers (id, workspace_id, domain_id, project_id, program_version_id, sample_id, ref_code, title, procedure_text, expected_result, execution_notes, conclusion, status, revision_no, performer_id, performer_name, reviewer_id, reviewer_name, review_note, locked_evidence_json, row_version, created_at, updated_at) VALUES ('wp-ns1-02', ?, 'procurement', 'prj-ns-2027-001', 'prog-ns1-v1', 'si-ns1-2', 'WP-002', '付款分级审批授权合规性复核', '对照《费用及付款授权矩阵 2026版》核验样本付款审批链条', '所有付款均经对应金额层级授权人签批', '发现 2 笔紧急采购拆单规避部门总监审批，事后未补录双签', 'exception', 'accepted', 1, 1001, '林澄', 1002, '周衡', '复核无异议，纳入中风险发现', '[]', 2, '2026-11-24T09:00:00Z', '2026-11-26T11:30:00Z')",
  )
  bind_str(wp2, 1, DEFAULT_WORKSPACE_ID)
  step_and_finalize(wp2)

  let wp3 = prepare_stmt(
    self.conn,
    "INSERT INTO workpapers (id, workspace_id, domain_id, project_id, program_version_id, sample_id, ref_code, title, procedure_text, expected_result, execution_notes, conclusion, status, revision_no, performer_id, performer_name, reviewer_id, reviewer_name, review_note, locked_evidence_json, row_version, created_at, updated_at) VALUES ('wp-ns1-03', ?, 'procurement', 'prj-ns-2027-001', 'prog-ns1-v1', 'si-ns1-3', 'WP-003', '供应商主数据与银行账号变更抽查', '检查抽样期内新增及变更银行账号的供应商准入资料与复核留痕', '所有银行账户变更均经过采购与财务双人核验', '抽查样本全部具备完整开户许可与财务复核签字，控制有效', 'effective', 'accepted', 1, 1001, '林澄', 1002, '周衡', '测试充分，结论有效', '[]', 2, '2026-11-24T14:00:00Z', '2026-11-26T15:00:00Z')",
  )
  bind_str(wp3, 1, DEFAULT_WORKSPACE_ID)
  step_and_finalize(wp3)

  // Findings (2 findings: FD-001 high, FD-002 medium)
  let fd1 = prepare_stmt(
    self.conn,
    "INSERT INTO findings (id, workspace_id, domain_id, project_id, workpaper_id, sample_id, code, title, facts, criteria, impact, recommendation, severity, fact_status, status, auditee_id, auditee_name, risk_accepted, risk_acceptance_id, closed_at, reopen_count, created_by, row_version, created_at, updated_at) VALUES ('fd-ns1-01', ?, 'procurement', 'prj-ns-2027-001', 'wp-ns1-01', ?, 'FD-2027-001', '采购验收单重复签字与三单匹配缺口（CG-0088）', '样本 CG-0088（苏南精密轴承，CNY 48,500.00）同一入库批次存在两次人工验收签字，ERP 付款单未校验入库单号唯一性。', '《采购与付款内部控制手册 v3.2》第 4.2 条：单张入库验收单仅允许关联一次付款核销。', '可能导致重复付款及存货成本虚增。', '1) 立即拦截并核销重复入库单号；2) 在 ERP 系统启用入库单号唯一校验规则。', 'high', 'confirmed', 'remediating', 1003, '赵敏', 0, '', '', 0, 1001, 2, '2026-11-27T10:00:00Z', '2026-12-01T09:00:00Z')",
  )
  bind_str(fd1, 1, DEFAULT_WORKSPACE_ID)
  bind_str(fd1, 2, cg88_sample_id)
  step_and_finalize(fd1)

  exec_sql(
    self.conn,
    "INSERT INTO finding_responses (id, finding_id, author_id, author_name, kind, text, revision_no, created_at) VALUES ('fr-1', 'fd-ns1-01', 1003, '赵敏', 'confirm', '确认事实无误，已冻结该供应商重复请款单并排期改造 ERP 校验逻辑。', 1, '2026-11-28T16:20:00Z');",
  )

  let fd2 = prepare_stmt(
    self.conn,
    "INSERT INTO findings (id, workspace_id, domain_id, project_id, workpaper_id, sample_id, code, title, facts, criteria, impact, recommendation, severity, fact_status, status, auditee_id, auditee_name, risk_accepted, risk_acceptance_id, closed_at, reopen_count, created_by, row_version, created_at, updated_at) VALUES ('fd-ns1-02', ?, 'procurement', 'prj-ns-2027-001', 'wp-ns1-02', 'si-ns1-2', 'FD-2027-002', '小额急采付款拆单超授权未补录双签', '抽样发现 2 笔紧急采购拆分为 1 万元以下规避部门总监审批，事后 7 个工作日内未完成补签归档。', '《费用及付款授权矩阵 2026版》第 3.1 条：同一供应商 7 日内累计超 1 万元须总监复批。', '存在越权采购与预算失控风险。', '建立急采月度汇总复核清单并上线同供应商 7 日累计金额提醒。', 'medium', 'confirmed', 'remediating', 1003, '赵敏', 0, '', '', 0, 1001, 2, '2026-11-27T11:00:00Z', '2026-12-01T09:00:00Z')",
  )
  bind_str(fd2, 1, DEFAULT_WORKSPACE_ID)
  step_and_finalize(fd2)

  // Actions (3 actions matching AU-04 exact denominator: 1 on-time verified, 1 late verified, 1 extended open => 1/3)
  // ACT-001: original_due 2026-12-10, verified_at 2026-12-08 (ON-TIME VERIFIED)
  exec_sql(
    self.conn,
    "INSERT INTO actions (id, workspace_id, domain_id, finding_id, project_id, title, action_type, owner_id, owner_name, original_due, current_due, status, completion_note, evidence_file_id, submitted_at, verified_at, verified_by, row_version, created_at, updated_at) VALUES ('act-ns1-01', 'ws-hailan', 'procurement', 'fd-ns1-01', 'prj-ns-2027-001', '拦截并作废 CG-0088 重复验收单并核对应付账款余额', 'interim', 1003, '赵敏', '2026-12-10', '2026-12-10', 'verified', '已于财务系统作废重复单据并附应付余额调节表', '', '2026-12-07T14:00:00Z', '2026-12-08T16:30:00Z', 1002, 3, '2026-12-01T10:00:00Z', '2026-12-08T16:30:00Z');",
  )
  exec_sql(
    self.conn,
    "INSERT INTO verifications (id, action_id, verifier_id, verifier_name, result, note, evidence_id, created_at) VALUES ('ver-1', 'act-ns1-01', 1002, '周衡', 'passed', '已核对财务作废凭证及对账单，临时控制生效', '', '2026-12-08T16:30:00Z');",
  )

  // ACT-002: original_due 2026-12-15, verified_at 2026-12-22 (LATE VERIFIED -> NOT on-time!)
  exec_sql(
    self.conn,
    "INSERT INTO actions (id, workspace_id, domain_id, finding_id, project_id, title, action_type, owner_id, owner_name, original_due, current_due, status, completion_note, evidence_file_id, submitted_at, verified_at, verified_by, row_version, created_at, updated_at) VALUES ('act-ns1-02', 'ws-hailan', 'procurement', 'fd-ns1-01', 'prj-ns-2027-001', 'ERP 上线入库验收单号唯一性强制校验与自动拦截', 'long_term', 1003, '赵敏', '2026-12-15', '2026-12-15', 'verified', 'ERP 补丁已上线，实测重复录入入库单号已被系统硬拦截', '', '2026-12-20T11:00:00Z', '2026-12-22T15:00:00Z', 1002, 3, '2026-12-01T10:00:00Z', '2026-12-22T15:00:00Z');",
  )
  exec_sql(
    self.conn,
    "INSERT INTO verifications (id, action_id, verifier_id, verifier_name, result, note, evidence_id, created_at) VALUES ('ver-2', 'act-ns1-02', 1002, '周衡', 'passed', '抽测系统拦截截图有效，但晚于原期限完成', '', '2026-12-22T15:00:00Z');",
  )

  // ACT-003: original_due 2026-12-20, extended to 2027-01-15, status=open (APPROVED EXTENSION, NOT COMPLETED)
  exec_sql(
    self.conn,
    "INSERT INTO actions (id, workspace_id, domain_id, finding_id, project_id, title, action_type, owner_id, owner_name, original_due, current_due, status, completion_note, evidence_file_id, submitted_at, verified_at, verified_by, row_version, created_at, updated_at) VALUES ('act-ns1-03', 'ws-hailan', 'procurement', 'fd-ns1-02', 'prj-ns-2027-001', '上线同供应商 7 日累计急采金额自动预警与总监补签流程', 'long_term', 1003, '赵敏', '2026-12-20', '2027-01-15', 'open', '', '', '', '', 0, 2, '2026-12-01T10:00:00Z', '2026-12-18T11:00:00Z');",
  )
  exec_sql(
    self.conn,
    "INSERT INTO action_extensions (id, action_id, previous_due, new_due, reason, approved_by, approved_by_name, created_at) VALUES ('ext-1', 'act-ns1-03', '2026-12-20', '2027-01-15', '受年末财务关账窗口限制，审批规则发版延至元旦后首周窗口', 1001, '林澄', '2026-12-18T11:00:00Z');",
  )

  // Released Report Version v1
  let rep_manifest = "{\"projectCode\":\"NS-2027-001\",\"programVersion\":1,\"populationVersion\":1,\"sampleCount\":10,\"workpaperCount\":3,\"findings\":[\"FD-2027-001\",\"FD-2027-002\"],\"evidenceDigests\":[{\"id\":\"ev-ns1-1-v1\",\"sha256\":\"7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26\"}]}"
  let rep_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO report_versions (id, workspace_id, domain_id, project_id, version_no, title, scope_limitations, management_response, manifest_json, status, released_by, released_by_name, released_at, created_at) VALUES ('rep-ns1-v1', ?, 'procurement', 'prj-ns-2027-001', 1, '海岚精密制造采购付款专项内审报告 v1', '本次抽样覆盖 2026 H2 采购付款总体（100 笔，CNY 1,200,000.00），不构成法定财务报表审计意见。', '采购部已接受全部两项发现并落实临时拦截及 ERP 改造计划。', ?, 'released', 1002, '周衡', '2026-12-01T17:00:00Z', '2026-12-01T17:00:00Z')",
  )
  bind_str(rep_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(rep_stmt, 2, rep_manifest)
  step_and_finalize(rep_stmt)

  // Project 2: NS-2027-002 研发费用资本化专项审计 (rnd domain - isolated from 赵敏)
  let p2_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_projects (id, workspace_id, domain_id, plan_id, code, name, theme, department, risk_level, scope_json, conflict_user_ids_json, budget_hours, lead_id, lead_name, reviewer_id, reviewer_name, original_due_date, due_date, status, abort_reason, row_version, created_at, updated_at) VALUES ('prj-ns-2027-002', ?, 'rnd', 'plan-2027', 'NS-2027-002', '研发费用资本化专项审计', '研发项目工时归集与资本化节点判断', '研发部', 'medium', '{\"entity\":\"海岚精密制造\",\"period\":\"2026-01-01 ~ 2026-12-31\",\"controls\":[\"RD-01 立项节点评审\",\"RD-02 研发工时分摊\"]}', '[1004]', 120, 1001, '林澄', 1002, '周衡', '2027-03-31', '2027-03-31', 'fieldwork', '', 2, ?, ?)",
  )
  bind_str(p2_stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(p2_stmt, 2, now)
  bind_str(p2_stmt, 3, now)
  step_and_finalize(p2_stmt)

  exec_sql(
    self.conn,
    "INSERT INTO audit_program_versions (id, workspace_id, domain_id, project_id, version_no, title, criteria_json, frozen_at, frozen_by, created_at) VALUES ('prog-ns2-v1', 'ws-hailan', 'rnd', 'prj-ns-2027-002', 1, '研发费用资本化内审程序 v1', '[\"《研发费用归集与资本化核算制度》\"]', '2026-12-10T09:00:00Z', 1001, '2026-12-10T09:00:00Z');",
  )

  exec_sql(
    self.conn,
    "INSERT INTO workpapers (id, workspace_id, domain_id, project_id, program_version_id, sample_id, ref_code, title, procedure_text, expected_result, execution_notes, conclusion, status, revision_no, performer_id, performer_name, reviewer_id, reviewer_name, review_note, locked_evidence_json, row_version, created_at, updated_at) VALUES ('wp-ns2-01', 'ws-hailan', 'rnd', 'prj-ns-2027-002', 'prog-ns2-v1', '', 'WP-R01', '研发工时分摊底稿（草稿）', '抽核 2026 Q4 研发工时单与项目结项报告一致性', '工时归属项目与立项批复一致', '初步核查中，待补充研发测试评审纪要', 'pending', 'draft', 1, 1001, '林澄', 1002, '周衡', '', '[]', 1, '2026-12-22T10:00:00Z', '2026-12-22T10:00:00Z');",
  )

  exec_sql(
    self.conn,
    "INSERT INTO findings (id, workspace_id, domain_id, project_id, workpaper_id, sample_id, code, title, facts, criteria, impact, recommendation, severity, fact_status, status, auditee_id, auditee_name, risk_accepted, risk_acceptance_id, closed_at, reopen_count, created_by, row_version, created_at, updated_at) VALUES ('fd-ns2-01', 'ws-hailan', 'rnd', 'prj-ns-2027-002', 'wp-ns2-01', '', 'FD-2027-R01', '研发阶段资本化评审纪要归档延迟（内部草稿）', '部分项目技术可行性评审纪要晚于财务资本化入账日期。', '《研发费用核算指引》', '可能影响研发费用资本化时点准确性。', '要求资本化入账前完成评审签批单归档。', 'medium', 'pending', 'draft', 0, '', 0, '', '', 0, 1001, 1, '2026-12-23T11:00:00Z', '2026-12-23T11:00:00Z');",
  )

  // Initial Audit Events
  exec_sql(
    self.conn,
    "INSERT INTO audit_events (id, workspace_id, domain_id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at) VALUES ('ae-seed-1', 'ws-hailan', 'procurement', 'report', 'rep-ns1-v1', 1002, '周衡', 'report.release', '{}', '{\"versionNo\":1,\"status\":\"released\"}', '全部底稿复核通过，冻结发布 v1 报告', 'seed', 'seed-init', '2026-12-01T17:00:00Z');",
  )
  exec_sql(
    self.conn,
    "INSERT INTO audit_events (id, workspace_id, domain_id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at) VALUES ('ae-seed-2', 'ws-hailan', 'procurement', 'action', 'act-ns1-03', 1001, '林澄', 'action.extension.approve', '{\"currentDue\":\"2026-12-20\"}', '{\"currentDue\":\"2027-01-15\",\"originalDue\":\"2026-12-20\"}', '受年末财务关账窗口限制，审批规则发版延至元旦后首周窗口', 'seed', 'seed-init', '2026-12-18T11:00:00Z');",
  )
}

///|
pub fn Store::get_kv(self : Store, key : String) -> String? {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_kv WHERE key = ?") catch {
    _ => return None
  }
  bind_str(stmt, 1, key)
  let mut res : String? = None
  try {
    if stmt.step() {
      res = Some(col_str(stmt, 0))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  res
}

///|
pub fn Store::set_kv(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  match self.get_kv("bot_config") {
    Some(raw) =>
      match parse_json_or_object(raw) {
        Object(m) =>
          {
            id: json_int(m, "id", 0),
            name: json_str(m, "name", DEFAULT_BOT_NAME),
            token: json_str(m, "token", ""),
          }
        _ => { id: 0, name: DEFAULT_BOT_NAME, token: "" }
      }
    None => { id: 0, name: DEFAULT_BOT_NAME, token: "" }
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
  self.set_kv("bot_config", Json::object(m).stringify())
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
  let arr = existing.map(fn(id) { Json::number(id.to_double()) })
  self.set_kv("known_admins", Json::array(arr).stringify())
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  match self.get_kv("known_admins") {
    Some(raw) => parse_int_array_json(raw)
    None => []
  }
}

///|
pub fn Store::pending_badge_count(self : Store) -> Int32 {
  let open_actions = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM actions WHERE status IN ('open', 'submitted')",
  ) catch {
    _ => 0L
  }
  let pending_wp = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM workpapers WHERE status = 'submitted'",
  ) catch {
    _ => 0L
  }
  (open_actions + pending_wp).to_int()
}

///|
pub fn Store::record_audit_event(
  self : Store,
  domain_id : String,
  entity_type : String,
  entity_id : String,
  actor_id : Int32,
  actor_name : String,
  action : String,
  before_json~ : String = "{}",
  after_json~ : String = "{}",
  reason~ : String = "",
  source~ : String = "api",
  request_id~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let id = self.next_id("ae")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events (id, workspace_id, domain_id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_str(stmt, 4, entity_type)
  bind_str(stmt, 5, entity_id)
  bind_int(stmt, 6, actor_id)
  bind_str(stmt, 7, actor_name)
  bind_str(stmt, 8, action)
  bind_str(stmt, 9, before_json)
  bind_str(stmt, 10, after_json)
  bind_str(stmt, 11, reason)
  bind_str(stmt, 12, source)
  bind_str(stmt, 13, request_id)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::enqueue_outbox(
  self : Store,
  domain_id : String,
  target_userid : Int32,
  title : String,
  body : String,
  link_query~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  if target_userid <= 0 {
    return
  }
  let id = self.next_id("ob")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO outbox (id, workspace_id, domain_id, target_userid, title, body, link_query, status, attempts, last_error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, '', ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_int(stmt, 4, target_userid)
  bind_str(stmt, 5, title)
  bind_str(stmt, 6, body)
  bind_str(stmt, 7, link_query)
  bind_str(stmt, 8, now)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_outbox(
  self : Store,
  status~ : String = "pending",
  limit~ : Int32 = 20,
) -> Array[OutboxRecord] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, target_userid, title, body, link_query, status, attempts, last_error, created_at FROM outbox WHERE status = ? ORDER BY created_at ASC LIMIT ?",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, status)
  bind_int(stmt, 2, limit)
  let out : Array[OutboxRecord] = []
  try {
    while stmt.step() {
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
  } catch {
    _ => ()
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
    "UPDATE outbox SET status = ?, attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, status)
  bind_str(stmt, 2, last_error)
  bind_str(stmt, 3, @plugin_kit.now_iso())
  bind_str(stmt, 4, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::cleanup_expired_exports(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE export_runs SET status = 'expired' WHERE status = 'ready' AND expires_at < ?",
  )
  bind_str(stmt, 1, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  route : String,
  actor_id : Int32,
  payload_hash : String,
) -> (Int32, Json)? raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE idem_key = ? AND route = ? AND actor_id = ?",
  )
  bind_str(stmt, 1, idem_key)
  bind_str(stmt, 2, route)
  bind_int(stmt, 3, actor_id)
  let mut found : (String, Int32, String)? = None
  try {
    if stmt.step() {
      found = Some((col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2)))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("Idempotency lookup failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  match found {
    None => None
    Some((saved_hash, status_code, resp_raw)) => {
      if saved_hash != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_CONFLICT",
          "相同 Idempotency-Key 使用了不同的请求载荷",
        )
      }
      Some((status_code, parse_json_or_object(resp_raw)))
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
    "INSERT OR IGNORE INTO idempotency_keys (idem_key, route, actor_id, payload_hash, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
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
