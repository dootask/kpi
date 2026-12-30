///|
/// SQLite WAL persistence layer, full C3 + §5.③ schema initialization,
/// idempotency & audit helpers, and Chinese demo seed data ("澜川设备制造").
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
fn query_single_int64(
  conn : @sqlite3.Connection,
  sql : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, sql)
  let mut out = 0L
  try {
    if stmt.step() {
      out = col_int64(stmt, 0)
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
    let cnt = query_single_int(conn, "SELECT COUNT(1) FROM policy_terms")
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
fn init_schema(conn : @sqlite3.Connection) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    conn,
    (
      #|CREATE TABLE IF NOT EXISTS role_bindings (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  user_id INTEGER NOT NULL,
      #|  role TEXT NOT NULL CHECK(role IN ('admin','handler','document_owner','reviewer','finance','privacy_authorized','viewer')),
      #|  scope_ref TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, user_id, role, scope_ref)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_events (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  idem_key TEXT NOT NULL,
      #|  endpoint TEXT NOT NULL,
      #|  payload_hash TEXT NOT NULL,
      #|  response_status INTEGER NOT NULL,
      #|  response_body TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(workspace_id, domain_id, idem_key, endpoint)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS jobs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  kind TEXT NOT NULL,
      #|  dedupe_key TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed')),
      #|  progress INTEGER NOT NULL DEFAULT 0,
      #|  result_json TEXT NOT NULL DEFAULT '{}',
      #|  error_message TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_jobs_dedupe ON jobs(workspace_id, domain_id, kind, dedupe_key);
      #|
      #|CREATE TABLE IF NOT EXISTS outbox (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  event_type TEXT NOT NULL,
      #|  dedupe_key TEXT NOT NULL,
      #|  payload_json TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('pending','sent','pending_verify','failed')),
      #|  attempts INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, dedupe_key)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS files (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  storage_key TEXT NOT NULL,
      #|  filename TEXT NOT NULL,
      #|  mime_type TEXT NOT NULL,
      #|  size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0),
      #|  sha256 TEXT NOT NULL,
      #|  classification TEXT NOT NULL DEFAULT 'standard' CHECK(classification IN ('standard','injury_sensitive','beneficiary_sensitive','medical_sensitive')),
      #|  uploaded_by INTEGER NOT NULL,
      #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
      #|  is_temp_export INTEGER NOT NULL DEFAULT 0,
      #|  expires_at TEXT NOT NULL DEFAULT '',
      #|  deleted_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_files_ws ON files(workspace_id, domain_id, deleted_at);
      #|
      #|CREATE TABLE IF NOT EXISTS file_refs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, file_id, entity_type, entity_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS import_runs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  kind TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('previewed','committed','failed')),
      #|  total_rows INTEGER NOT NULL DEFAULT 0,
      #|  valid_rows INTEGER NOT NULL DEFAULT 0,
      #|  error_rows INTEGER NOT NULL DEFAULT 0,
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS import_rows (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  import_run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
      #|  row_no INTEGER NOT NULL,
      #|  source_key TEXT NOT NULL DEFAULT '',
      #|  raw_json TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('valid','error','committed','skipped')),
      #|  error_message TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS export_runs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  kind TEXT NOT NULL,
      #|  filter_json TEXT NOT NULL DEFAULT '{}',
      #|  include_sensitive INTEGER NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL CHECK(status IN ('completed','failed')),
      #|  csv_content TEXT NOT NULL DEFAULT '',
      #|  row_count INTEGER NOT NULL DEFAULT 0,
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS task_links (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  reason TEXT NOT NULL,
      #|  placed_by INTEGER NOT NULL,
      #|  placed_by_name TEXT NOT NULL DEFAULT '',
      #|  active INTEGER NOT NULL DEFAULT 1,
      #|  released_by INTEGER NOT NULL DEFAULT 0,
      #|  released_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_retention_active ON retention_holds(workspace_id, domain_id, entity_type, entity_id, active);
      #|
      #|CREATE TABLE IF NOT EXISTS app_settings (
      #|  key TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  value_json TEXT NOT NULL,
      #|  updated_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS policy_terms (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  policy_code TEXT NOT NULL,
      #|  term_no INTEGER NOT NULL DEFAULT 1 CHECK(term_no >= 1),
      #|  policy_name TEXT NOT NULL DEFAULT '',
      #|  insurer TEXT NOT NULL,
      #|  broker TEXT NOT NULL DEFAULT '',
      #|  insured_ref TEXT NOT NULL,
      #|  subject_summary TEXT NOT NULL DEFAULT '',
      #|  beneficiary_sensitive TEXT NOT NULL DEFAULT '',
      #|  start_at TEXT NOT NULL,
      #|  end_at TEXT NOT NULL,
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  report_window_hours INTEGER NOT NULL DEFAULT 48,
      #|  report_channel_notes TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','verified','active','expired','cancelled')),
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  verified_by INTEGER NOT NULL DEFAULT 0,
      #|  verified_by_name TEXT NOT NULL DEFAULT '',
      #|  verified_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, policy_code, term_no)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_policy_status ON policy_terms(workspace_id, domain_id, status, end_at);
      #|
      #|CREATE TABLE IF NOT EXISTS coverages (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  policy_term_id TEXT NOT NULL REFERENCES policy_terms(id) ON DELETE RESTRICT,
      #|  coverage_type TEXT NOT NULL,
      #|  coverage_name TEXT NOT NULL DEFAULT '',
      #|  per_event_limit_minor INTEGER NOT NULL CHECK(per_event_limit_minor >= 0),
      #|  aggregate_limit_minor INTEGER NOT NULL CHECK(aggregate_limit_minor >= 0),
      #|  sublimit_json TEXT NOT NULL DEFAULT '{}',
      #|  deductible_json TEXT NOT NULL DEFAULT '{"mode":"fixed_before_ratio","fixed_minor":0}',
      #|  payout_ratio_scaled INTEGER NOT NULL DEFAULT 10000 CHECK(payout_ratio_scaled >= 0 AND payout_ratio_scaled <= 10000),
      #|  wording_ref TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_coverages_term ON coverages(workspace_id, domain_id, policy_term_id);
      #|
      #|CREATE TABLE IF NOT EXISTS endorsements (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  policy_term_id TEXT NOT NULL REFERENCES policy_terms(id) ON DELETE RESTRICT,
      #|  coverage_id TEXT NOT NULL DEFAULT '',
      #|  version_no INTEGER NOT NULL CHECK(version_no >= 1),
      #|  endorsement_no TEXT NOT NULL DEFAULT '',
      #|  effective_at TEXT NOT NULL,
      #|  delta_json TEXT NOT NULL DEFAULT '{}',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  evidence_file_id TEXT NOT NULL DEFAULT '',
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  approved_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, policy_term_id, version_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS incidents (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  code TEXT NOT NULL,
      #|  title TEXT NOT NULL,
      #|  occurred_at TEXT NOT NULL,
      #|  reported_at TEXT NOT NULL DEFAULT '',
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  location_redacted TEXT NOT NULL DEFAULT '',
      #|  subject_ref TEXT NOT NULL DEFAULT '',
      #|  cause_summary TEXT NOT NULL DEFAULT '',
      #|  initial_loss_minor INTEGER NOT NULL DEFAULT 0 CHECK(initial_loss_minor >= 0),
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  has_injury INTEGER NOT NULL DEFAULT 0,
      #|  injury_summary_sensitive TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','claimed','closed')),
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS claims (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_code TEXT NOT NULL,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE RESTRICT,
      #|  coverage_id TEXT NOT NULL REFERENCES coverages(id) ON DELETE RESTRICT,
      #|  insurer TEXT NOT NULL DEFAULT '',
      #|  external_case_no TEXT NOT NULL DEFAULT '',
      #|  report_channel TEXT NOT NULL DEFAULT '',
      #|  report_evidence_ref TEXT NOT NULL DEFAULT '',
      #|  coverage_check_status TEXT NOT NULL DEFAULT 'in_coverage',
      #|  coverage_check_notes TEXT NOT NULL DEFAULT '',
      #|  allocation_notes TEXT NOT NULL DEFAULT '',
      #|  owner_id INTEGER NOT NULL DEFAULT 0,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','reported','collecting','submitted','supplementing','assessing','offered','accepted','paying','settled','disputed','denied','withdrawn','closed','reopened')),
      #|  closure_type TEXT NOT NULL DEFAULT '' CHECK(closure_type IN ('','settled','denied','withdrawn')),
      #|  closure_reason TEXT NOT NULL DEFAULT '',
      #|  closed_at TEXT NOT NULL DEFAULT '',
      #|  closed_by INTEGER NOT NULL DEFAULT 0,
      #|  closed_by_name TEXT NOT NULL DEFAULT '',
      #|  waiver_minor INTEGER NOT NULL DEFAULT 0 CHECK(waiver_minor >= 0),
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, claim_code)
      #|);
      #|CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_insurer_ext ON claims(workspace_id, domain_id, insurer, external_case_no) WHERE external_case_no != '';
      #|CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(workspace_id, domain_id, status, updated_at);
      #|
      #|CREATE TABLE IF NOT EXISTS claim_loss_items (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
      #|  category TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  claimed_minor INTEGER NOT NULL CHECK(claimed_minor >= 0),
      #|  eligible_minor INTEGER NOT NULL CHECK(eligible_minor >= 0),
      #|  evidence_ref TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS requirement_versions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  coverage_type TEXT NOT NULL,
      #|  template_name TEXT NOT NULL DEFAULT '',
      #|  version_no INTEGER NOT NULL DEFAULT 1 CHECK(version_no >= 1),
      #|  checklist_json TEXT NOT NULL DEFAULT '[]',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, coverage_type, version_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS claim_documents (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  requirement_key TEXT NOT NULL,
      #|  title TEXT NOT NULL DEFAULT '',
      #|  revision_no INTEGER NOT NULL DEFAULT 1 CHECK(revision_no >= 1),
      #|  copy_type TEXT NOT NULL DEFAULT 'copy' CHECK(copy_type IN ('original','copy','electronic')),
      #|  file_id TEXT NOT NULL DEFAULT '',
      #|  file_name TEXT NOT NULL DEFAULT '',
      #|  file_sha256 TEXT NOT NULL DEFAULT '',
      #|  classification TEXT NOT NULL DEFAULT 'standard' CHECK(classification IN ('standard','injury_sensitive','beneficiary_sensitive','medical_sensitive')),
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','checked','submitted','accepted','rejected')),
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
      #|  checked_by INTEGER NOT NULL DEFAULT 0,
      #|  checked_by_name TEXT NOT NULL DEFAULT '',
      #|  checked_at TEXT NOT NULL DEFAULT '',
      #|  check_notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, claim_id, requirement_key, revision_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS submissions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  submitted_at TEXT NOT NULL,
      #|  channel TEXT NOT NULL,
      #|  external_receipt TEXT NOT NULL DEFAULT '',
      #|  manifest_json TEXT NOT NULL,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  submitted_by INTEGER NOT NULL DEFAULT 0,
      #|  submitted_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS supplement_requests (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  external_key TEXT NOT NULL,
      #|  received_at TEXT NOT NULL,
      #|  due_at TEXT NOT NULL,
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  insurer_message TEXT NOT NULL DEFAULT '',
      #|  requested_items_json TEXT NOT NULL DEFAULT '[]',
      #|  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','fulfilled','overdue','cancelled')),
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, claim_id, external_key)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS claim_deadlines (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  kind TEXT NOT NULL CHECK(kind IN ('report','submission','supplement','dispute','statutory_review','payout_followup')),
      #|  title TEXT NOT NULL DEFAULT '',
      #|  original_due_at TEXT NOT NULL,
      #|  due_at TEXT NOT NULL,
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  holiday_rule TEXT NOT NULL DEFAULT 'calendar_days',
      #|  rule_basis TEXT NOT NULL,
      #|  verified_by INTEGER NOT NULL DEFAULT 0,
      #|  verified_by_name TEXT NOT NULL DEFAULT '',
      #|  last_verified_on TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'due' CHECK(status IN ('due','fulfilled','extended','overdue')),
      #|  extension_history_json TEXT NOT NULL DEFAULT '[]',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_deadlines_due ON claim_deadlines(workspace_id, domain_id, status, due_at);
      #|
      #|CREATE TABLE IF NOT EXISTS estimates (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  calc_version TEXT NOT NULL DEFAULT 'v1',
      #|  terms_snapshot TEXT NOT NULL,
      #|  input_json TEXT NOT NULL,
      #|  result_json TEXT NOT NULL,
      #|  manual_required INTEGER NOT NULL DEFAULT 0,
      #|  estimated_minor INTEGER,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS settlements (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  revision_no INTEGER NOT NULL DEFAULT 1 CHECK(revision_no >= 1),
      #|  approved_minor INTEGER NOT NULL CHECK(approved_minor >= 0),
      #|  fee_minor INTEGER NOT NULL DEFAULT 0 CHECK(fee_minor >= 0),
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  insurer_document_id TEXT NOT NULL,
      #|  deductions_json TEXT NOT NULL DEFAULT '[]',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  drafted_by INTEGER NOT NULL DEFAULT 0,
      #|  drafted_by_name TEXT NOT NULL DEFAULT '',
      #|  confirmed_by INTEGER NOT NULL DEFAULT 0,
      #|  confirmed_by_name TEXT NOT NULL DEFAULT '',
      #|  confirmed_at TEXT NOT NULL DEFAULT '',
      #|  exception_reason TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','internally_reviewed','confirmed','pending_limit_exception','adjusted')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, claim_id, revision_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS limit_ledger (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  coverage_id TEXT NOT NULL REFERENCES coverages(id) ON DELETE RESTRICT,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE RESTRICT,
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  settlement_id TEXT NOT NULL DEFAULT '',
      #|  sublimit_category TEXT NOT NULL DEFAULT '',
      #|  event_key TEXT NOT NULL,
      #|  delta_minor INTEGER NOT NULL,
      #|  kind TEXT NOT NULL CHECK(kind IN ('settlement_consume','settlement_adjustment','authorized_limit_restore')),
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, event_key)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_limit_ledger_cov ON limit_ledger(workspace_id, domain_id, coverage_id, incident_id);
      #|
      #|CREATE TABLE IF NOT EXISTS receipts (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  settlement_id TEXT NOT NULL DEFAULT '',
      #|  source_key TEXT NOT NULL,
      #|  bank_reference TEXT NOT NULL DEFAULT '',
      #|  received_on TEXT NOT NULL,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  amount_minor INTEGER NOT NULL,
      #|  kind TEXT NOT NULL DEFAULT 'payout' CHECK(kind IN ('payout','fee','recovery','reversal')),
      #|  reverses_receipt_id TEXT NOT NULL DEFAULT '',
      #|  evidence_ref TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  recorded_by INTEGER NOT NULL DEFAULT 0,
      #|  recorded_by_name TEXT NOT NULL DEFAULT '',
      #|  confirmed_by INTEGER NOT NULL DEFAULT 0,
      #|  confirmed_by_name TEXT NOT NULL DEFAULT '',
      #|  confirmed_at TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'recorded' CHECK(status IN ('recorded','verified','pending_allocation_exception','reversed')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, source_key)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_receipts_claim ON receipts(workspace_id, domain_id, claim_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS receipt_allocations (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  receipt_id TEXT NOT NULL REFERENCES receipts(id) ON DELETE RESTRICT,
      #|  settlement_id TEXT NOT NULL REFERENCES settlements(id) ON DELETE RESTRICT,
      #|  amount_minor INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS claim_disputes (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  dispute_type TEXT NOT NULL DEFAULT 'reconsideration' CHECK(dispute_type IN ('reconsideration','mediation','arbitration','litigation','legal_handoff')),
      #|  reason TEXT NOT NULL,
      #|  external_case_ref TEXT NOT NULL DEFAULT '',
      #|  next_deadline_at TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_review','resolved','escalated')),
      #|  opened_by INTEGER NOT NULL DEFAULT 0,
      #|  opened_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS claim_reopens (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'insurance',
      #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE RESTRICT,
      #|  previous_closure_type TEXT NOT NULL DEFAULT '',
      #|  previous_closure_reason TEXT NOT NULL DEFAULT '',
      #|  new_evidence_ref TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL,
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  approved_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
    ),
  )
}

///|
/// Idempotency lookup: returns Some((status, json_body)) if key already used with same payload.
/// Raises 409 Conflict if key was used with a different payload hash (C3).
pub fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  endpoint : String,
  payload_hash : String,
) -> (Int32, Json)? raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, response_status, response_body FROM idempotency_keys WHERE workspace_id = ?1 AND domain_id = ?2 AND idem_key = ?3 AND endpoint = ?4",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE)
  bind_str(stmt, 2, DEFAULT_DOMAIN)
  bind_str(stmt, 3, idem_key)
  bind_str(stmt, 4, endpoint)
  let mut found : (String, Int32, String)? = None
  try {
    if stmt.step() {
      found = Some((col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2)))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Idempotency lookup failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => None
    Some((stored_hash, status, body)) => {
      if stored_hash != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_PAYLOAD_MISMATCH",
          "幂等键已被不同请求载荷使用，请更换 Idempotency-Key 后重试",
        )
      }
      let parsed = @json.parse(body) catch { _ => Json::object(Map([])) }
      Some((status, parsed))
    }
  }
}

///|
pub fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  endpoint : String,
  payload_hash : String,
  status : Int32,
  body : Json,
) -> Unit raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys(id, workspace_id, domain_id, idem_key, endpoint, payload_hash, response_status, response_body, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
  )
  bind_str(stmt, 1, next_id("idem"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE)
  bind_str(stmt, 3, DEFAULT_DOMAIN)
  bind_str(stmt, 4, idem_key)
  bind_str(stmt, 5, endpoint)
  bind_str(stmt, 6, payload_hash)
  bind_int(stmt, 7, status)
  bind_str(stmt, 8, body.stringify())
  bind_str(stmt, 9, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
/// Append-only audit event logger (C2/C3). Never writes secrets or raw sensitive medical attachments.
pub fn Store::write_audit(
  self : Store,
  actor : AuthUser,
  action : String,
  entity_type : String,
  entity_id : String,
  before_version~ : Int32 = 0,
  after_version~ : Int32 = 0,
  reason~ : String = "",
  source~ : String = "ui",
  request_id~ : String = "",
  detail~ : Json = Json::object(Map([])),
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events(id, workspace_id, domain_id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, detail_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE)
  bind_str(stmt, 3, DEFAULT_DOMAIN)
  bind_int(stmt, 4, actor.userid)
  bind_str(stmt, 5, actor.nickname)
  bind_str(stmt, 6, action)
  bind_str(stmt, 7, entity_type)
  bind_str(stmt, 8, entity_id)
  bind_int(stmt, 9, before_version)
  bind_int(stmt, 10, after_version)
  bind_str(stmt, 11, reason)
  bind_str(stmt, 12, if actor.is_ai { "ai" } else { source })
  bind_str(stmt, 13, if request_id == "" { next_id("req") } else { request_id })
  bind_str(stmt, 14, detail.stringify())
  bind_str(stmt, 15, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
/// Seed comprehensive Chinese demo dataset ("澜川设备制造", BX-2027-C01, SG-2027-004, etc.)
/// per §5.⑥. All personas, policies, and incidents are fictional demo records.
pub fn Store::seed_demo_data(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now = "2027-03-15T09:00:00Z"
  exec_sql(
    self.conn,
    (
      #|BEGIN IMMEDIATE;
      #|
      #|INSERT INTO app_settings(key, workspace_id, domain_id, value_json, updated_by, created_at, updated_at, row_version) VALUES
      #|('workspace_defaults', 'ws_default', 'insurance', '{"default_timezone":"Asia/Shanghai","default_currency":"CNY","storage_quota_bytes":2147483648,"single_file_max_bytes":20971520,"retention_days":1825,"estimate_disclaimer":"估算待保险人核定（系统测算仅供参考，不替代保险条款及专业法律意见）"}', 101, '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', 1);
      #|
      #|INSERT INTO requirement_versions(id, workspace_id, domain_id, coverage_type, template_name, version_no, checklist_json, created_by, created_at, updated_at, row_version) VALUES
      #|('reqv_prop_v1', 'ws_default', 'insurance', 'property', '财产综合险理赔材料清单', 1, '[{"key":"claim_form","title":"出险通知及索赔申请书","required":true,"copy_type":"original","classification":"standard"},{"key":"scene_photos","title":"事故现场全景及受损明细照片","required":true,"copy_type":"electronic","classification":"standard"},{"key":"loss_list","title":"受损财产清单及原值/维修报价凭证","required":true,"copy_type":"copy","classification":"standard"},{"key":"cause_report","title":"物业/消防/气象或设备检修原因证明","required":true,"copy_type":"copy","classification":"standard"}]', 101, '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', 1),
      #|('reqv_veh_v1', 'ws_default', 'insurance', 'vehicle', '企业车辆险理赔材料清单', 1, '[{"key":"traffic_cert","title":"交通事故责任认定书","required":true,"copy_type":"copy","classification":"standard"},{"key":"repair_invoice","title":"维修清单及定损单","required":true,"copy_type":"original","classification":"standard"},{"key":"driver_license","title":"行驶证及驾驶证复印件（脱敏）","required":true,"copy_type":"copy","classification":"standard"}]', 101, '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', 1),
      #|('reqv_emp_v1', 'ws_default', 'insurance', 'employer_liability', '雇主责任/团体险理赔材料清单', 1, '[{"key":"incident_report","title":"工伤/事故经过说明","required":true,"copy_type":"original","classification":"standard"},{"key":"medical_summary","title":"必要医疗摘要凭证（限权）","required":true,"copy_type":"copy","classification":"injury_sensitive"},{"key":"beneficiary_auth","title":"受益人收款及授权证明（限权）","required":true,"copy_type":"copy","classification":"beneficiary_sensitive"}]', 101, '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', 1);
      #|
      #|INSERT INTO policy_terms(id, workspace_id, domain_id, policy_code, term_no, policy_name, insurer, broker, insured_ref, subject_summary, beneficiary_sensitive, start_at, end_at, timezone, currency, report_window_hours, report_channel_notes, status, created_by, created_by_name, verified_by, verified_by_name, verified_at, created_at, updated_at, row_version) VALUES
      #|('pol_bx2027_c01', 'ws_default', 'insurance', 'BX-2027-C01', 1, '2027年度企业财产综合险', '东海财产保险（演示）', '华衡保险经纪', '澜川设备制造有限公司', '苏州一、二号成品库厂房、货架、包装设备与存货', '第一受益人：澜川设备制造有限公司（主账户尾号 8812）', '2027-01-01T00:00:00Z', '2027-12-31T23:59:59Z', 'Asia/Shanghai', 'CNY', 48, '400-800-0001 / 经纪人理赔专窗', 'active', 101, '袁宁', 103, '沈熙', '2027-01-02T08:30:00Z', '2027-01-01T08:00:00Z', '2027-03-15T09:00:00Z', 2),
      #|('pol_bx2026_c00', 'ws_default', 'insurance', 'BX-2026-C00', 1, '2026年度企业财产综合险（已届满）', '东海财产保险（演示）', '华衡保险经纪', '澜川设备制造有限公司', '苏州厂区2026年度厂房及仓储设备', '第一受益人：澜川设备制造有限公司', '2026-01-01T00:00:00Z', '2026-12-31T23:59:59Z', 'Asia/Shanghai', 'CNY', 48, '400-800-0001', 'expired', 101, '袁宁', 103, '沈熙', '2026-01-02T08:30:00Z', '2026-01-01T08:00:00Z', '2027-01-01T00:05:00Z', 2),
      #|('pol_bx2027_e02', 'ws_default', 'insurance', 'BX-2027-E02', 1, '2027年度雇主责任与团体意外险', '安诚人寿与责任险（演示）', '华衡保险经纪', '澜川设备制造有限公司', '装配车间及仓储物流岗位员工', '指定受益信息：依劳动合同及法定顺位（限隐私授权人员查看）', '2027-01-01T00:00:00Z', '2027-12-31T23:59:59Z', 'Asia/Shanghai', 'CNY', 24, '团体险专属理赔邮箱及热线', 'active', 101, '袁宁', 103, '沈熙', '2027-01-03T10:00:00Z', '2027-01-01T09:00:00Z', '2027-03-10T10:00:00Z', 2);
      #|
      #|INSERT INTO coverages(id, workspace_id, domain_id, policy_term_id, coverage_type, coverage_name, per_event_limit_minor, aggregate_limit_minor, sublimit_json, deductible_json, payout_ratio_scaled, wording_ref, created_at, updated_at, row_version) VALUES
      #|('cov_bx2027_prop', 'ws_default', 'insurance', 'pol_bx2027_c01', 'property', '财产综合险主险（含水损与雷击）', 5000000, 5000000, '{"water_damage":5000000,"electrical_surge":2000000}', '{"mode":"fixed_before_ratio","fixed_minor":100000}', 8000, '条款2027-C01 第5条至第14条', '2027-01-01T08:00:00Z', '2027-01-01T08:00:00Z', 1),
      #|('cov_bx2026_prop', 'ws_default', 'insurance', 'pol_bx2026_c00', 'property', '2026财产综合险主险', 4000000, 4000000, '{"water_damage":4000000}', '{"mode":"fixed_before_ratio","fixed_minor":100000}', 8000, '条款2026-C00', '2026-01-01T08:00:00Z', '2026-01-01T08:00:00Z', 1),
      #|('cov_bx2027_emp', 'ws_default', 'insurance', 'pol_bx2027_e02', 'employer_liability', '雇主责任医疗与误工（阶梯复杂免赔）', 3000000, 10000000, '{"medical":1000000}', '{"mode":"tiered_coinsurance_manual","fixed_minor":50000}', 9000, '条款2027-E02 附表三阶梯自负', '2027-01-01T09:00:00Z', '2027-01-01T09:00:00Z', 1);
      #|
      #|INSERT INTO endorsements(id, workspace_id, domain_id, policy_term_id, coverage_id, version_no, endorsement_no, effective_at, delta_json, reason, evidence_file_id, approved_by, approved_by_name, created_at, updated_at, row_version) VALUES
      #|('end_bx2027_v1', 'ws_default', 'insurance', 'pol_bx2027_c01', 'cov_bx2027_prop', 1, 'PD-2027-001', '2027-02-01T00:00:00Z', '{"note":"新增二号成品库东区货架标的清单，限额维持 50,000.00 CNY 不变"}', '扩充成品库东区标的明细', '', 103, '沈熙', '2027-02-01T09:00:00Z', '2027-02-01T09:00:00Z', 1);
      #|
      #|INSERT INTO incidents(id, workspace_id, domain_id, code, title, occurred_at, reported_at, timezone, location_redacted, subject_ref, cause_summary, initial_loss_minor, currency, has_injury, injury_summary_sensitive, status, created_by, created_by_name, created_at, updated_at, row_version) VALUES
      #|('inc_sg2027_001', 'ws_default', 'insurance', 'SG-2027-001', '一号装配库管网爆裂浸水', '2027-01-18T06:20:00Z', '2027-01-18T09:00:00Z', 'Asia/Shanghai', '苏州一号装配库北侧', '包装台与成品纸箱批号P2701', '寒潮致消防支管接头冻裂浸湿成品区', 2600000, 'CNY', 0, '', 'closed', 101, '袁宁', '2027-01-18T09:30:00Z', '2027-02-20T16:00:00Z', 3),
      #|('inc_sg2027_004', 'ws_default', 'insurance', 'SG-2027-004', '仓库水损', '2027-03-10T02:30:00Z', '2027-03-10T08:15:00Z', 'Asia/Shanghai', '苏州二号成品库东区', '二号库货架电机与成品包装线（资产号 AST-204）', '暴雨导致屋面排水倒灌，造成二号成品库东区设备与存货水损', 5200000, 'CNY', 0, '', 'claimed', 101, '袁宁', '2027-03-10T08:30:00Z', '2027-03-15T09:00:00Z', 2),
      #|('inc_sg2027_005', 'ws_default', 'insurance', 'SG-2027-005', '配电室雷击浪涌受损', '2027-03-14T11:40:00Z', '2027-03-14T14:00:00Z', 'Asia/Shanghai', '苏州厂区配电室二层', '变频控制柜（资产号 AST-311）', '雷雨天气外部电网浪涌击穿控制模块', 800000, 'CNY', 0, '', 'claimed', 101, '袁宁', '2027-03-14T14:30:00Z', '2027-03-15T08:00:00Z', 1),
      #|('inc_sg2027_006', 'ws_default', 'insurance', 'SG-2027-006', '厂外短驳搬运争议受损', '2027-02-25T07:10:00Z', '2027-02-28T10:00:00Z', 'Asia/Shanghai', '厂区外物流中转点（脱敏）', '叉车搬运途中受潮机壳', '保险人初审认为属厂区外运输除外条款，企业已提起复议与证据保全', 1500000, 'CNY', 0, '', 'claimed', 101, '袁宁', '2027-02-28T10:30:00Z', '2027-03-12T15:00:00Z', 2),
      #|('inc_sg2027_007', 'ws_default', 'insurance', 'SG-2027-007', '装配工位操作滑倒扭伤', '2027-03-08T03:00:00Z', '2027-03-08T05:00:00Z', 'Asia/Shanghai', '苏州三号装配线（脱敏）', '装配岗位作业员（脱敏编号 EMP-088）', '地面油渍清理交接间隙滑倒，已送医处置', 1200000, 'CNY', 1, '【隐私受限】演示摘要：右踝韧带拉伤门诊固定，无真实病历，仅授权隐私专员林汐可见。', 'claimed', 101, '袁宁', '2027-03-08T06:00:00Z', '2027-03-11T09:00:00Z', 1);
      #|
      #|INSERT INTO claims(id, workspace_id, domain_id, claim_code, incident_id, coverage_id, insurer, external_case_no, report_channel, report_evidence_ref, coverage_check_status, coverage_check_notes, allocation_notes, owner_id, owner_name, status, closure_type, closure_reason, closed_at, closed_by, closed_by_name, waiver_minor, created_by, created_by_name, created_at, updated_at, row_version) VALUES
      #|('clm_prior_2027_01', 'ws_default', 'insurance', 'LP-2027-001', 'inc_sg2027_001', 'cov_bx2027_prop', '东海财产保险（演示）', 'DH-2027-011801', '经纪人理赔专窗', '报案回执号 REC-0118', 'in_coverage', '事发在 BX-2027-C01 保障期内', '', 101, '袁宁', 'closed', 'settled', '保险人核赔 20,000.00 CNY 已全额到账核验并结清应收', '2027-02-20T16:00:00Z', 103, '沈熙', 0, 101, '袁宁', '2027-01-18T10:00:00Z', '2027-02-20T16:00:00Z', 4),
      #|('clm_sg2027_004', 'ws_default', 'insurance', 'LP-2027-004', 'inc_sg2027_004', 'cov_bx2027_prop', '东海财产保险（演示）', 'DH-2027-031004', '400热线 + 经纪人专窗', '报案回执号 REC-0310', 'in_coverage', '事发 2027-03-10 在 BX-2027-C01 保障期内，48小时内按期报案', '', 101, '袁宁', 'assessing', '', '', '', 0, '', 0, 101, '袁宁', '2027-03-10T09:00:00Z', '2027-03-15T09:00:00Z', 3),
      #|('clm_sg2027_005', 'ws_default', 'insurance', 'LP-2027-005', 'inc_sg2027_005', 'cov_bx2027_prop', '东海财产保险（演示）', 'DH-2027-031405', '经纪人专窗', '报案回执号 REC-0314', 'in_coverage', '与 LP-2027-004 共用 BX-2027-C01 累计限额 50,000.00 CNY', '', 101, '袁宁', 'assessing', '', '', '', 0, '', 0, 101, '袁宁', '2027-03-14T15:00:00Z', '2027-03-15T08:30:00Z', 2),
      #|('clm_sg2027_006', 'ws_default', 'insurance', 'LP-2027-006', 'inc_sg2027_006', 'cov_bx2027_prop', '东海财产保险（演示）', 'DH-2027-022806', '经纪人专窗', '报案回执号 REC-0228', 'in_coverage', '晚报超48小时提示待专业确认；因厂外运输除外意见已提起争议复议并开启证据保全', '', 101, '袁宁', 'disputed', '', '', '', 0, '', 0, 101, '袁宁', '2027-02-28T11:00:00Z', '2027-03-12T15:00:00Z', 3),
      #|('clm_sg2027_007', 'ws_default', 'insurance', 'LP-2027-007', 'inc_sg2027_007', 'cov_bx2027_emp', '安诚人寿与责任险（演示）', 'AC-2027-030807', '团体险专属邮箱', '报案回执号 AC-0308', 'in_coverage', '适用阶梯复杂免赔条款，须人工核赔且含限权伤情证据', '', 101, '袁宁', 'collecting', '', '', '', 0, '', 0, 101, '袁宁', '2027-03-08T06:30:00Z', '2027-03-11T09:00:00Z', 2);
      #|
      #|INSERT INTO claim_loss_items(id, workspace_id, domain_id, claim_id, category, description, claimed_minor, eligible_minor, evidence_ref, created_at, updated_at, row_version) VALUES
      #|('li_001_a', 'ws_default', 'insurance', 'clm_prior_2027_01', 'water_damage', '一号装配库受潮包装台与成品纸箱', 2600000, 2600000, '定损清单 #001', '2027-01-18T10:30:00Z', '2027-01-18T10:30:00Z', 1),
      #|('li_004_a', 'ws_default', 'insurance', 'clm_sg2027_004', 'water_damage', '二号成品库东区货架与包装线电机水损维修', 3400000, 3200000, '设备维修报价单 WX-2027-04', '2027-03-10T10:00:00Z', '2027-03-12T10:00:00Z', 1),
      #|('li_004_b', 'ws_default', 'insurance', 'clm_sg2027_004', 'water_damage', '受损成品库存清理及包材重置', 1800000, 1800000, '仓储盘点损毁明细 CK-2027-04', '2027-03-10T10:05:00Z', '2027-03-12T10:00:00Z', 1),
      #|('li_005_a', 'ws_default', 'insurance', 'clm_sg2027_005', 'electrical_surge', '变频控制柜主板及浪涌保护器更换', 800000, 725000, '电工检测及报价单 DG-2027-05', '2027-03-14T15:30:00Z', '2027-03-14T15:30:00Z', 1),
      #|('li_006_a', 'ws_default', 'insurance', 'clm_sg2027_006', 'water_damage', '短驳受潮机壳返修费用', 1500000, 1200000, '厂区物流说明 WL-2027-06', '2027-02-28T11:30:00Z', '2027-02-28T11:30:00Z', 1),
      #|('li_007_a', 'ws_default', 'insurance', 'clm_sg2027_007', 'medical', '门诊处置及合理误工估算（人工核赔）', 1200000, 1200000, '限权摘要 REF-007', '2027-03-08T07:00:00Z', '2027-03-08T07:00:00Z', 1);
      #|
      #|INSERT INTO settlements(id, workspace_id, domain_id, claim_id, revision_no, approved_minor, fee_minor, currency, insurer_document_id, deductions_json, reason, drafted_by, drafted_by_name, confirmed_by, confirmed_by_name, confirmed_at, exception_reason, status, created_at, updated_at, row_version) VALUES
      #|('stl_prior_2027_01', 'ws_default', 'insurance', 'clm_prior_2027_01', 1, 2000000, 0, 'CNY', 'DH-STL-2027-0118', '[{"label":"免赔额及非承保包材扣减","amount_minor":600000}]', '东海财险2027年2月正式核赔决定书：确认赔付 20,000.00 CNY', 101, '袁宁', 103, '沈熙', '2027-02-12T10:00:00Z', '', 'confirmed', '2027-02-10T14:00:00Z', '2027-02-12T10:00:00Z', 2);
      #|
      #|INSERT INTO limit_ledger(id, workspace_id, domain_id, coverage_id, incident_id, claim_id, settlement_id, sublimit_category, event_key, delta_minor, kind, reason, actor_id, created_at, updated_at, row_version) VALUES
      #|('ll_prior_2027_01', 'ws_default', 'insurance', 'cov_bx2027_prop', 'inc_sg2027_001', 'clm_prior_2027_01', 'stl_prior_2027_01', 'water_damage', 'stl_confirm:stl_prior_2027_01', 2000000, 'settlement_consume', '既往案件 LP-2027-001 双人确认核赔占额 20,000.00 CNY', 103, '2027-02-12T10:00:00Z', '2027-02-12T10:00:00Z', 1);
      #|
      #|INSERT INTO receipts(id, workspace_id, domain_id, claim_id, settlement_id, source_key, bank_reference, received_on, currency, amount_minor, kind, reverses_receipt_id, evidence_ref, reason, recorded_by, recorded_by_name, confirmed_by, confirmed_by_name, confirmed_at, status, created_at, updated_at, row_version) VALUES
      #|('rcp_prior_2027_01', 'ws_default', 'insurance', 'clm_prior_2027_01', 'stl_prior_2027_01', 'BANK-20270218-DH001', '工行苏州工业园区支行回单 #20270218-01', '2027-02-18', 'CNY', 2000000, 'payout', '', '银行进账回单凭证', 'LP-2027-001 赔款全额到账核验', 101, '袁宁', 104, '莫岚', '2027-02-19T09:00:00Z', 'verified', '2027-02-18T16:00:00Z', '2027-02-19T09:00:00Z', 2);
      #|
      #|INSERT INTO receipt_allocations(id, workspace_id, domain_id, receipt_id, settlement_id, amount_minor, created_at, updated_at, row_version) VALUES
      #|('ral_prior_2027_01', 'ws_default', 'insurance', 'rcp_prior_2027_01', 'stl_prior_2027_01', 2000000, '2027-02-19T09:00:00Z', '2027-02-19T09:00:00Z', 1);
      #|
      #|INSERT INTO files(id, workspace_id, domain_id, storage_key, filename, mime_type, size_bytes, sha256, classification, uploaded_by, uploaded_by_name, is_temp_export, expires_at, deleted_at, created_at, updated_at, row_version) VALUES
      #|('file_004_form_v1', 'ws_default', 'insurance', 'seed/form_v1.pdf', 'SG-2027-004_出险索赔申请书_v1.pdf', 'application/pdf', 184320, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'standard', 102, '卫青', 0, '', '', '2027-03-11T09:00:00Z', '2027-03-11T09:00:00Z', 1),
      #|('file_004_loss_v1', 'ws_default', 'insurance', 'seed/loss_v1.pdf', 'SG-2027-004_受损财产及维修报价清单_v1.pdf', 'application/pdf', 245760, '8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4', 'standard', 102, '卫青', 0, '', '', '2027-03-11T09:10:00Z', '2027-03-11T09:10:00Z', 1),
      #|('file_004_loss_v2', 'ws_default', 'insurance', 'seed/loss_v2.pdf', 'SG-2027-004_补件修订_电机拆检明细_v2.pdf', 'application/pdf', 312000, '2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae', 'standard', 102, '卫青', 0, '', '', '2027-03-14T10:00:00Z', '2027-03-14T10:00:00Z', 1),
      #|('file_006_dispute', 'ws_default', 'insurance', 'seed/dispute_006.pdf', 'SG-2027-006_厂区外短驳争议复议证据.pdf', 'application/pdf', 198000, '4e07408562bedb8b60ce05c1decfe3ad16b72230967de01f640b7e4729b49fce', 'standard', 102, '卫青', 0, '', '', '2027-03-12T14:00:00Z', '2027-03-12T14:00:00Z', 1),
      #|('file_007_injury', 'ws_default', 'insurance', 'seed/injury_007.pdf', 'SG-2027-007_医疗摘要凭证_限权.pdf', 'application/pdf', 96000, '6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b', 'injury_sensitive', 105, '林汐', 0, '', '', '2027-03-09T11:00:00Z', '2027-03-09T11:00:00Z', 1);
      #|
      #|INSERT INTO claim_documents(id, workspace_id, domain_id, claim_id, requirement_key, title, revision_no, copy_type, file_id, file_name, file_sha256, classification, status, uploaded_by, uploaded_by_name, checked_by, checked_by_name, checked_at, check_notes, created_at, updated_at, row_version) VALUES
      #|('doc_004_form_v1', 'ws_default', 'insurance', 'clm_sg2027_004', 'claim_form', '出险通知及索赔申请书', 1, 'original', 'file_004_form_v1', 'SG-2027-004_出险索赔申请书_v1.pdf', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'standard', 'submitted', 102, '卫青', 103, '沈熙', '2027-03-11T11:00:00Z', '签章及事故日期核对一致', '2027-03-11T09:00:00Z', '2027-03-12T09:00:00Z', 3),
      #|('doc_004_loss_v1', 'ws_default', 'insurance', 'clm_sg2027_004', 'loss_list', '受损财产及维修报价清单', 1, 'copy', 'file_004_loss_v1', 'SG-2027-004_受损财产及维修报价清单_v1.pdf', '8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4', 'standard', 'submitted', 102, '卫青', 103, '沈熙', '2027-03-11T11:05:00Z', '首批提交清单冻结保留', '2027-03-11T09:10:00Z', '2027-03-12T09:00:00Z', 3),
      #|('doc_004_loss_v2', 'ws_default', 'insurance', 'clm_sg2027_004', 'loss_list', '补件修订：电机拆检及二级报价明细', 2, 'copy', 'file_004_loss_v2', 'SG-2027-004_补件修订_电机拆检明细_v2.pdf', '2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae', 'standard', 'checked', 102, '卫青', 103, '沈熙', '2027-03-14T15:00:00Z', '按补件单 SUP-2027-004 补充修订，不覆盖首交 v1', '2027-03-14T10:00:00Z', '2027-03-14T15:00:00Z', 2),
      #|('doc_006_dispute_v1', 'ws_default', 'insurance', 'clm_sg2027_006', 'cause_report', '厂区外短驳争议复议证据', 1, 'copy', 'file_006_dispute', 'SG-2027-006_厂区外短驳争议复议证据.pdf', '4e07408562bedb8b60ce05c1decfe3ad16b72230967de01f640b7e4729b49fce', 'standard', 'submitted', 102, '卫青', 103, '沈熙', '2027-03-12T14:30:00Z', '已纳入争议保全冻结', '2027-03-12T14:00:00Z', '2027-03-12T15:00:00Z', 2),
      #|('doc_007_injury_v1', 'ws_default', 'insurance', 'clm_sg2027_007', 'medical_summary', '必要医疗摘要凭证（限权）', 1, 'copy', 'file_007_injury', 'SG-2027-007_医疗摘要凭证_限权.pdf', '6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b', 'injury_sensitive', 'checked', 105, '林汐', 103, '沈熙', '2027-03-09T14:00:00Z', '仅伤情授权人员可见', '2027-03-09T11:00:00Z', '2027-03-09T14:00:00Z', 2);
      #|
      #|INSERT INTO file_refs(id, workspace_id, domain_id, file_id, entity_type, entity_id, created_at, updated_at, row_version) VALUES
      #|('fref_004_1', 'ws_default', 'insurance', 'file_004_form_v1', 'claim', 'clm_sg2027_004', '2027-03-11T09:00:00Z', '2027-03-11T09:00:00Z', 1),
      #|('fref_004_2', 'ws_default', 'insurance', 'file_004_loss_v1', 'claim', 'clm_sg2027_004', '2027-03-11T09:10:00Z', '2027-03-11T09:10:00Z', 1),
      #|('fref_004_3', 'ws_default', 'insurance', 'file_004_loss_v2', 'claim', 'clm_sg2027_004', '2027-03-14T10:00:00Z', '2027-03-14T10:00:00Z', 1),
      #|('fref_006_1', 'ws_default', 'insurance', 'file_006_dispute', 'claim', 'clm_sg2027_006', '2027-03-12T14:00:00Z', '2027-03-12T14:00:00Z', 1),
      #|('fref_007_1', 'ws_default', 'insurance', 'file_007_injury', 'claim', 'clm_sg2027_007', '2027-03-09T11:00:00Z', '2027-03-09T11:00:00Z', 1);
      #|
      #|INSERT INTO submissions(id, workspace_id, domain_id, claim_id, submitted_at, channel, external_receipt, manifest_json, notes, submitted_by, submitted_by_name, created_at, updated_at, row_version) VALUES
      #|('sub_004_first', 'ws_default', 'insurance', 'clm_sg2027_004', '2027-03-12T09:00:00Z', '经纪人理赔专窗（电子邮件回执）', 'SUB-DH-20270312-04', '[{"document_id":"doc_004_form_v1","requirement_key":"claim_form","revision_no":1,"file_name":"SG-2027-004_出险索赔申请书_v1.pdf"},{"document_id":"doc_004_loss_v1","requirement_key":"loss_list","revision_no":1,"file_name":"SG-2027-004_受损财产及维修报价清单_v1.pdf"}]', '首批索赔材料提交回执，清单永久冻结留痕', 101, '袁宁', '2027-03-12T09:00:00Z', '2027-03-12T09:00:00Z', 1);
      #|
      #|INSERT INTO supplement_requests(id, workspace_id, domain_id, claim_id, external_key, received_at, due_at, timezone, insurer_message, requested_items_json, status, created_by, created_by_name, created_at, updated_at, row_version) VALUES
      #|('sup_004_01', 'ws_default', 'insurance', 'clm_sg2027_004', 'SUP-2027-004', '2027-03-13T06:00:00Z', '2027-03-22T10:00:00Z', 'Asia/Shanghai', '请补充包装线电机拆检照片及第三方维修二级报价明细，并附物业降雨倒灌说明。', '["loss_list","cause_report"]', 'open', 101, '袁宁', '2027-03-13T06:30:00Z', '2027-03-13T06:30:00Z', 1);
      #|
      #|INSERT INTO claim_deadlines(id, workspace_id, domain_id, claim_id, kind, title, original_due_at, due_at, timezone, holiday_rule, rule_basis, verified_by, verified_by_name, last_verified_on, status, extension_history_json, created_at, updated_at, row_version) VALUES
      #|('dl_004_sup', 'ws_default', 'insurance', 'clm_sg2027_004', 'supplement', '仓库水损补件提交截止', '2027-03-22T10:00:00Z', '2027-03-22T10:00:00Z', 'Asia/Shanghai', '顺延至下一个中国大陆工作日', '东海财险补件通知书 SUP-2027-004（10个自然日）', 103, '沈熙', '2027-03-13', 'due', '[]', '2027-03-13T06:35:00Z', '2027-03-13T06:35:00Z', 1),
      #|('dl_006_dispute', 'ws_default', 'insurance', 'clm_sg2027_006', 'dispute', '厂外短驳争议复议补证截止', '2027-03-20T10:00:00Z', '2027-03-28T10:00:00Z', 'Asia/Shanghai', '日历日（人工核对法定节假日）', '保险人复议通知函 FY-2027-006（已获批延期8天）', 103, '沈熙', '2027-03-12', 'extended', '[{"from_due_at":"2027-03-20T10:00:00Z","to_due_at":"2027-03-28T10:00:00Z","reason":"等待第三方物流中转站出具监控核实函，保险人已邮件同意延期","approved_by":"沈熙","extended_at":"2027-03-12T15:00:00Z"}]', '2027-03-05T09:00:00Z', '2027-03-12T15:00:00Z', 2),
      #|('dl_005_sub', 'ws_default', 'insurance', 'clm_sg2027_005', 'submission', '配电室雷击浪涌首批索赔提交', '2027-03-25T10:00:00Z', '2027-03-25T10:00:00Z', 'Asia/Shanghai', '顺延至下一个中国大陆工作日', 'BX-2027-C01 条款第14条（事故后15日内提交初步索赔清单）', 103, '沈熙', '2027-03-15', 'due', '[]', '2027-03-15T08:30:00Z', '2027-03-15T08:30:00Z', 1);
      #|
      #|INSERT INTO claim_disputes(id, workspace_id, domain_id, claim_id, dispute_type, reason, external_case_ref, next_deadline_at, status, opened_by, opened_by_name, created_at, updated_at, row_version) VALUES
      #|('dsp_006_01', 'ws_default', 'insurance', 'clm_sg2027_006', 'reconsideration', '保险人以厂区外运输除外拟拒赔，企业主张系仓库装卸延伸作业，已提交复议申请并保留转法务权利', 'FY-2027-006', '2027-03-28T10:00:00Z', 'open', 101, '袁宁', '2027-03-12T15:00:00Z', '2027-03-12T15:00:00Z', 1);
      #|
      #|INSERT INTO retention_holds(id, workspace_id, domain_id, entity_type, entity_id, reason, placed_by, placed_by_name, active, released_by, released_at, created_at, updated_at, row_version) VALUES
      #|('hold_006_01', 'ws_default', 'insurance', 'claim', 'clm_sg2027_006', '争议复议证据冻结保全（FY-2027-006），禁止任何清理任务删除相关材料', 103, '沈熙', 1, 0, '', '2027-03-12T15:00:00Z', '2027-03-12T15:00:00Z', 1);
      #|
      #|INSERT INTO estimates(id, workspace_id, domain_id, claim_id, calc_version, terms_snapshot, input_json, result_json, manual_required, estimated_minor, created_by, created_by_name, created_at, updated_at, row_version) VALUES
      #|('est_004_seed', 'ws_default', 'insurance', 'clm_sg2027_004', 'v1', '{"policy_code":"BX-2027-C01","coverage_id":"cov_bx2027_prop","aggregate_limit_minor":5000000,"aggregate_used_minor":2000000,"aggregate_remaining_minor":3000000}', '{"eligible_minor":5000000,"fixed_deductible_minor":100000,"payout_ratio_scaled":8000}', '{"manual_assessment_required":false,"estimated_minor":3000000,"estimated_display":"30000.00","before_cap_minor":3920000,"effective_cap_minor":3000000,"binding_cap_reason":"aggregate_limit","formula_display":"min((max(0, 50000.00 - 1000.00) × 80% = 39200.00), 剩余额度 30000.00) = 30000.00 CNY","disclaimer":"估算待保险人核定（系统测算仅供参考，不替代保险条款及专业法律意见，不占用保单限额）"}', 0, 3000000, 101, '袁宁', '2027-03-12T10:30:00Z', '2027-03-12T10:30:00Z', 1);
      #|
      #|INSERT INTO audit_events(id, workspace_id, domain_id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, detail_json, created_at) VALUES
      #|('aud_seed_1', 'ws_default', 'insurance', 103, '沈熙', 'verify_policy', 'policy_term', 'pol_bx2027_c01', 1, 2, '核对 BX-2027-C01 原单条款与累计限额 50,000.00 CNY', 'seed', 'req_seed_1', '{}', '2027-01-02T08:30:00Z'),
      #|('aud_seed_2', 'ws_default', 'insurance', 103, '沈熙', 'confirm_settlement', 'settlement', 'stl_prior_2027_01', 1, 2, '双人复核既往案件 LP-2027-001 核赔 20,000.00 CNY 并原子占额', 'seed', 'req_seed_2', '{"approved_minor":2000000}', '2027-02-12T10:00:00Z'),
      #|('aud_seed_3', 'ws_default', 'insurance', 104, '莫岚', 'verify_receipt', 'receipt', 'rcp_prior_2027_01', 1, 2, '核验银行回单到账 20,000.00 CNY，结清应收，不重复占额', 'seed', 'req_seed_3', '{"amount_minor":2000000}', '2027-02-19T09:00:00Z');
      #|
      #|COMMIT;
    ),
  )
  let _ = now
}
