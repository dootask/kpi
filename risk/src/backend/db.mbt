///|
/// SQLite WAL persistence layer for Risk Control:
/// Full C3 + Risk Control domain schema, query helpers, and realistic Chinese demo seed data
/// ("澄川食品" / 供应链域 FX-001 核心包材单一供应商 & FX-002 旺季原料断供 / 共享备供控制 / KRI 单一来源采购占比 + 隔离财务域).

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
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  userid INTEGER NOT NULL,
    #|  nickname TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL CHECK(role IN ('risk_admin','risk_owner','control_executor','reviewer','risk_acceptor')),
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, domain_id, userid, role)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_rb_user ON role_bindings(workspace_id, userid, active);
    #|
    #|CREATE TABLE IF NOT EXISTS risk_templates (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  kind TEXT NOT NULL DEFAULT 'risk_register',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, code)
    #|);
    #|CREATE TABLE IF NOT EXISTS risk_template_versions (
    #|  id TEXT PRIMARY KEY,
    #|  template_id TEXT NOT NULL REFERENCES risk_templates(id) ON DELETE CASCADE,
    #|  version_no INTEGER NOT NULL,
    #|  content_json TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(template_id, version_no)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS audit_events (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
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
    #|CREATE INDEX IF NOT EXISTS idx_audit_events_domain ON audit_events(workspace_id, domain_id, created_at DESC);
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
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  kind TEXT NOT NULL,
    #|  dedup_key TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'completed',
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  result_json TEXT NOT NULL DEFAULT '{}',
    #|  error_text TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS outbox (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  target_userid INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  body TEXT NOT NULL,
    #|  link_query TEXT NOT NULL DEFAULT '',
    #|  dedup_key TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  last_error TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_dedup ON outbox(workspace_id, dedup_key) WHERE dedup_key != '';
    #|
    #|CREATE TABLE IF NOT EXISTS files (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  file_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL,
    #|  sha256 TEXT NOT NULL,
    #|  storage_key TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS file_refs (
    #|  id TEXT PRIMARY KEY,
    #|  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(file_id, entity_type, entity_id)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS import_runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  kind TEXT NOT NULL CHECK(kind IN ('risks','observations')),
    #|  target_id TEXT NOT NULL DEFAULT '',
    #|  file_name TEXT NOT NULL DEFAULT '',
    #|  total_rows INTEGER NOT NULL DEFAULT 0,
    #|  valid_rows INTEGER NOT NULL DEFAULT 0,
    #|  error_rows INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'previewed',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS import_rows (
    #|  id TEXT PRIMARY KEY,
    #|  import_run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
    #|  row_no INTEGER NOT NULL,
    #|  source_key TEXT NOT NULL DEFAULT '',
    #|  payload_json TEXT NOT NULL,
    #|  valid INTEGER NOT NULL DEFAULT 1,
    #|  error_msg TEXT NOT NULL DEFAULT ''
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS export_runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  kind TEXT NOT NULL,
    #|  filter_json TEXT NOT NULL DEFAULT '{}',
    #|  file_path TEXT NOT NULL DEFAULT '',
    #|  download_token TEXT NOT NULL DEFAULT '',
    #|  row_count INTEGER NOT NULL DEFAULT 0,
    #|  expires_at TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS task_links (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  host_task_id INTEGER NOT NULL,
    #|  title TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, entity_type, entity_id, host_task_id)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS retention_holds (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  reason TEXT NOT NULL,
    #|  retention_days INTEGER NOT NULL DEFAULT 2555,
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS matrix_versions (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  version_no INTEGER NOT NULL,
    #|  axes_json TEXT NOT NULL DEFAULT '{}',
    #|  bands_json TEXT NOT NULL DEFAULT '{"lowMax":4,"mediumMax":9,"highMax":16}',
    #|  aggregation TEXT NOT NULL DEFAULT 'max' CHECK(aggregation IN ('max')),
    #|  effective_date TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','superseded')),
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, domain_id, code, version_no)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_matrix_domain_status ON matrix_versions(workspace_id, domain_id, status, effective_date);
    #|
    #|CREATE TABLE IF NOT EXISTS appetite_rules (
    #|  id TEXT PRIMARY KEY,
    #|  matrix_version_id TEXT NOT NULL REFERENCES matrix_versions(id) ON DELETE CASCADE,
    #|  category TEXT NOT NULL,
    #|  maximum_band TEXT NOT NULL CHECK(maximum_band IN ('low','medium','high','critical')),
    #|  UNIQUE(matrix_version_id, category)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS risks (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  objective TEXT NOT NULL DEFAULT '',
    #|  event_desc TEXT NOT NULL DEFAULT '',
    #|  cause TEXT NOT NULL DEFAULT '',
    #|  consequence TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT 'supply_chain',
    #|  entity_name TEXT NOT NULL DEFAULT '澄川食品',
    #|  source_ref TEXT NOT NULL DEFAULT '',
    #|  applicable_period TEXT NOT NULL DEFAULT '2027',
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','monitoring','closed','merged')),
    #|  merged_into TEXT NOT NULL DEFAULT '',
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, domain_id, code)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_risks_domain_status ON risks(workspace_id, domain_id, status, updated_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS risk_aliases (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    #|  alias_code TEXT NOT NULL,
    #|  source_risk_id TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, domain_id, alias_code)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS assessments (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    #|  period TEXT NOT NULL,
    #|  revision_no INTEGER NOT NULL DEFAULT 1,
    #|  matrix_version_id TEXT NOT NULL REFERENCES matrix_versions(id),
    #|  inherent_l INTEGER NOT NULL CHECK(inherent_l BETWEEN 1 AND 5),
    #|  inherent_i INTEGER NOT NULL CHECK(inherent_i BETWEEN 1 AND 5),
    #|  inherent_score INTEGER NOT NULL,
    #|  inherent_band TEXT NOT NULL,
    #|  impact_finance INTEGER NOT NULL DEFAULT 1,
    #|  impact_compliance INTEGER NOT NULL DEFAULT 1,
    #|  impact_operations INTEGER NOT NULL DEFAULT 1,
    #|  residual_l INTEGER NOT NULL CHECK(residual_l BETWEEN 1 AND 5),
    #|  residual_i INTEGER NOT NULL CHECK(residual_i BETWEEN 1 AND 5),
    #|  residual_score INTEGER NOT NULL,
    #|  residual_band TEXT NOT NULL,
    #|  residual_impact_finance INTEGER NOT NULL DEFAULT 1,
    #|  residual_impact_compliance INTEGER NOT NULL DEFAULT 1,
    #|  residual_impact_operations INTEGER NOT NULL DEFAULT 1,
    #|  control_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  evidence_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  rationale TEXT NOT NULL DEFAULT '',
    #|  assessor_id INTEGER NOT NULL DEFAULT 0,
    #|  assessor_name TEXT NOT NULL DEFAULT '',
    #|  reviewer_id INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  review_comment TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','approved','returned')),
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, risk_id, period, revision_no)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_assessments_risk ON assessments(risk_id, status, updated_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS controls (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  control_type TEXT NOT NULL DEFAULT 'preventive' CHECK(control_type IN ('preventive','detective')),
    #|  frequency TEXT NOT NULL DEFAULT 'quarterly' CHECK(frequency IN ('monthly','quarterly','semiannual','annual')),
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  effectiveness TEXT NOT NULL DEFAULT 'untested' CHECK(effectiveness IN ('untested','effective','ineffective')),
    #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired')),
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, domain_id, code)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS risk_controls (
    #|  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    #|  control_id TEXT NOT NULL REFERENCES controls(id) ON DELETE CASCADE,
    #|  coverage_note TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  PRIMARY KEY(risk_id, control_id)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS control_runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  control_id TEXT NOT NULL REFERENCES controls(id) ON DELETE CASCADE,
    #|  period TEXT NOT NULL,
    #|  due_date TEXT NOT NULL,
    #|  evidence_manifest TEXT NOT NULL DEFAULT '[]',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  submitted_by INTEGER NOT NULL DEFAULT 0,
    #|  submitted_by_name TEXT NOT NULL DEFAULT '',
    #|  submitted_at TEXT NOT NULL DEFAULT '',
    #|  result TEXT NOT NULL DEFAULT 'pending' CHECK(result IN ('pending','passed','failed')),
    #|  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','submitted','passed','failed')),
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, control_id, period)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_control_runs_domain ON control_runs(workspace_id, domain_id, period, status);
    #|
    #|CREATE TABLE IF NOT EXISTS control_tests (
    #|  id TEXT PRIMARY KEY,
    #|  run_id TEXT NOT NULL REFERENCES control_runs(id) ON DELETE CASCADE,
    #|  tester_id INTEGER NOT NULL,
    #|  tester_name TEXT NOT NULL DEFAULT '',
    #|  result TEXT NOT NULL CHECK(result IN ('passed','failed')),
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS indicators (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  unit TEXT NOT NULL DEFAULT '%',
    #|  direction TEXT NOT NULL DEFAULT 'above' CHECK(direction IN ('above','below','range')),
    #|  upper_limit_scaled INTEGER NOT NULL DEFAULT 6000,
    #|  lower_limit_scaled INTEGER NOT NULL DEFAULT 0,
    #|  recovery_limit_scaled INTEGER NOT NULL DEFAULT 5500,
    #|  consecutive_periods INTEGER NOT NULL DEFAULT 2 CHECK(consecutive_periods >= 1),
    #|  threshold_version INTEGER NOT NULL DEFAULT 1,
    #|  freshness_days INTEGER NOT NULL DEFAULT 35,
    #|  missing_policy TEXT NOT NULL DEFAULT 'hold_state' CHECK(missing_policy IN ('hold_state','flag_missing')),
    #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, domain_id, code)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS risk_indicators (
    #|  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    #|  indicator_id TEXT NOT NULL REFERENCES indicators(id) ON DELETE CASCADE,
    #|  created_at TEXT NOT NULL,
    #|  PRIMARY KEY(risk_id, indicator_id)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS observations (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  indicator_id TEXT NOT NULL REFERENCES indicators(id) ON DELETE CASCADE,
    #|  period TEXT NOT NULL,
    #|  revision_no INTEGER NOT NULL DEFAULT 1,
    #|  has_value INTEGER NOT NULL DEFAULT 1,
    #|  value_scaled INTEGER NOT NULL DEFAULT 0,
    #|  quality TEXT NOT NULL DEFAULT 'verified' CHECK(quality IN ('verified','estimated','missing','unknown')),
    #|  source_key TEXT NOT NULL DEFAULT '',
    #|  observed_at TEXT NOT NULL DEFAULT '',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  recorded_by INTEGER NOT NULL DEFAULT 0,
    #|  recorded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, indicator_id, period, revision_no)
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_obs_source_key ON observations(workspace_id, indicator_id, source_key) WHERE source_key != '';
    #|CREATE INDEX IF NOT EXISTS idx_obs_ind_period ON observations(indicator_id, period, revision_no DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS alerts (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  indicator_id TEXT NOT NULL REFERENCES indicators(id) ON DELETE CASCADE,
    #|  episode_no INTEGER NOT NULL,
    #|  threshold_version INTEGER NOT NULL DEFAULT 1,
    #|  opened_period TEXT NOT NULL DEFAULT '',
    #|  opened_at TEXT NOT NULL,
    #|  closed_period TEXT NOT NULL DEFAULT '',
    #|  closed_at TEXT NOT NULL DEFAULT '',
    #|  acknowledged_by INTEGER NOT NULL DEFAULT 0,
    #|  acknowledged_by_name TEXT NOT NULL DEFAULT '',
    #|  acknowledged_at TEXT NOT NULL DEFAULT '',
    #|  ack_note TEXT NOT NULL DEFAULT '',
    #|  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','acknowledged','closed')),
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, indicator_id, episode_no)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_alerts_domain_state ON alerts(workspace_id, domain_id, state);
    #|
    #|CREATE TABLE IF NOT EXISTS responses (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    #|  response_type TEXT NOT NULL CHECK(response_type IN ('avoid','reduce','transfer','accept')),
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  due_date TEXT NOT NULL,
    #|  proof_note TEXT NOT NULL DEFAULT '',
    #|  proof_file_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  verifier_id INTEGER NOT NULL DEFAULT 0,
    #|  verifier_name TEXT NOT NULL DEFAULT '',
    #|  verify_note TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','submitted','verified','returned')),
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_responses_risk ON responses(risk_id, status);
    #|
    #|CREATE TABLE IF NOT EXISTS risk_acceptances (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    #|  assessment_id TEXT NOT NULL REFERENCES assessments(id),
    #|  requested_by INTEGER NOT NULL DEFAULT 0,
    #|  requested_by_name TEXT NOT NULL DEFAULT '',
    #|  approver_id INTEGER NOT NULL DEFAULT 0,
    #|  approver_name TEXT NOT NULL DEFAULT '',
    #|  expires_on TEXT NOT NULL,
    #|  review_frequency TEXT NOT NULL DEFAULT 'quarterly',
    #|  rationale TEXT NOT NULL DEFAULT '',
    #|  decision_reason TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','approved','rejected','expired','revoked')),
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_acceptances_risk ON risk_acceptances(risk_id, status, expires_on);
    #|
    #|CREATE TABLE IF NOT EXISTS reviews (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-chengchuan',
    #|  domain_id TEXT NOT NULL DEFAULT 'supply_chain',
    #|  risk_id TEXT NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    #|  trigger_key TEXT NOT NULL DEFAULT '',
    #|  due_date TEXT NOT NULL,
    #|  outcome TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed')),
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_trigger ON reviews(workspace_id, trigger_key) WHERE trigger_key != '';
  exec_sql(self.conn, ddl)
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM risks")
  if cnt > 0L {
    return
  }
  let now = "2027-01-15T09:00:00Z"
  let seed_sql =
    #|INSERT OR IGNORE INTO app_kv(key, value) VALUES
    #|  ('org_name', '澄川食品'),
    #|  ('timezone', 'Asia/Shanghai'),
    #|  ('default_period', '2027-Q1'),
    #|  ('retention_days', '2555');
    #|
    #|INSERT OR IGNORE INTO role_bindings(id, workspace_id, domain_id, userid, nickname, role, active, created_at, updated_at) VALUES
    #|  ('rb-xulan', 'ws-chengchuan', 'supply_chain', 2001, '许岚', 'risk_owner', 1, '2027-01-01T08:00:00Z', '2027-01-01T08:00:00Z'),
    #|  ('rb-sunyue', 'ws-chengchuan', 'supply_chain', 2002, '孙越', 'control_executor', 1, '2027-01-01T08:00:00Z', '2027-01-01T08:00:00Z'),
    #|  ('rb-hanjing-rev', 'ws-chengchuan', 'supply_chain', 2003, '韩静', 'reviewer', 1, '2027-01-01T08:00:00Z', '2027-01-01T08:00:00Z'),
    #|  ('rb-hanjing-acc', 'ws-chengchuan', 'supply_chain', 2003, '韩静', 'risk_acceptor', 1, '2027-01-01T08:00:00Z', '2027-01-01T08:00:00Z'),
    #|  ('rb-shenche', 'ws-chengchuan', 'finance', 2004, '沈澈', 'risk_owner', 1, '2027-01-01T08:00:00Z', '2027-01-01T08:00:00Z'),
    #|  ('rb-zhouyuan', 'ws-chengchuan', '*', 2005, '周远', 'risk_admin', 1, '2027-01-01T08:00:00Z', '2027-01-01T08:00:00Z');
    #|
    #|INSERT OR IGNORE INTO matrix_versions(id, workspace_id, domain_id, code, name, version_no, axes_json, bands_json, aggregation, effective_date, status, row_version, created_at, updated_at) VALUES
    #|  ('mtx-sc-v1', 'ws-chengchuan', 'supply_chain', 'MTX-SC', '澄川供应链 5×5 风险矩阵 v1', 1,
    #|   '{"likelihood":["罕见","不太可能","可能","很可能","几乎必然"],"impact":["轻微","较小","中等","重大","灾难"]}',
    #|   '{"lowMax":4,"mediumMax":9,"highMax":16}', 'max', '2026-01-01', 'published', 1, '2026-01-01T08:00:00Z', '2026-01-01T08:00:00Z'),
    #|  ('mtx-fin-v1', 'ws-chengchuan', 'finance', 'MTX-FIN', '澄川财务域 5×5 风险矩阵 v1', 1,
    #|   '{"likelihood":["罕见","不太可能","可能","很可能","几乎必然"],"impact":["轻微","较小","中等","重大","灾难"]}',
    #|   '{"lowMax":4,"mediumMax":9,"highMax":16}', 'max', '2026-01-01', 'published', 1, '2026-01-01T08:00:00Z', '2026-01-01T08:00:00Z');
    #|
    #|INSERT OR IGNORE INTO appetite_rules(id, matrix_version_id, category, maximum_band) VALUES
    #|  ('apr-sc-1', 'mtx-sc-v1', 'supply_chain', 'medium'),
    #|  ('apr-sc-2', 'mtx-sc-v1', 'operational', 'medium'),
    #|  ('apr-sc-3', 'mtx-sc-v1', 'compliance', 'low'),
    #|  ('apr-sc-4', 'mtx-sc-v1', 'safety', 'low'),
    #|  ('apr-fin-1', 'mtx-fin-v1', 'financial', 'medium');
    #|
    #|INSERT OR IGNORE INTO risks(id, workspace_id, domain_id, code, title, objective, event_desc, cause, consequence, category, entity_name, source_ref, applicable_period, owner_id, owner_name, status, merged_into, row_version, created_at, updated_at) VALUES
    #|  ('rsk-fx-001', 'ws-chengchuan', 'supply_chain', 'FX-001', '核心包材单一供应商',
    #|   '保障烘焙与冷链饮品主产线 99.5% 包装连续交付',
    #|   '核心铝箔复合包材唯一主供工厂因设备检修或环保限产中断供货超过 7 天',
    #|   '华东产区 68% 核心包材长期集中于单一供应商，备供认证产线尚未达产',
    #|   '主产线停机、旺季商超订单违约罚款及渠道缺货损失超 420 万元',
    #|   'supply_chain', '澄川食品·华东供应链中心', 'SC-2027-REVIEW', '2027-Q1',
    #|   2001, '许岚', 'monitoring', '', 2, '2027-01-05T09:00:00Z', '2027-01-12T10:30:00Z'),
    #|  ('rsk-fx-002', 'ws-chengchuan', 'supply_chain', 'FX-002', '旺季原料断供',
    #|   '确保中秋及春节旺季乳脂与坚果核心原料库存安全',
    #|   '旺季前夕港口清关延迟叠加主供产能挤兑导致关键原料安全库存跌破 5 天',
    #|   '备选供应商小批试产周期偏长，季节性锁价协议覆盖率不足',
    #|   '核心 SKU 被迫限产或高价现货采购，毛利率下滑 3.5 个百分点',
    #|   'supply_chain', '澄川食品·采购计划部', 'SC-2027-PEAK', '2027-Q1',
    #|   2001, '许岚', 'active', '', 1, '2027-01-06T09:00:00Z', '2027-01-12T11:00:00Z'),
    #|  ('rsk-fx-003', 'ws-chengchuan', 'supply_chain', 'FX-003', '冷链干线温控偏差',
    #|   '保持跨省冷藏成品 0–4℃ 全程温控达标率 ≥ 99.8%',
    #|   '华南干线第三方承运车辆制冷机故障未及时触发在途告警',
    #|   '车载温感探头校准逾期且调度中心缺证未闭环复核',
    #|   '整车低温甜品报废、客户拒收及食品安全合规通报风险',
    #|   'operational', '澄川食品·冷链物流部', 'SC-2027-COLD', '2027-Q1',
    #|   2001, '许岚', 'active', '', 1, '2027-01-08T09:00:00Z', '2027-01-14T15:00:00Z'),
    #|  ('rsk-fin-001', 'ws-chengchuan', 'finance', 'CW-001', '重点商超账期集中逾期',
    #|   '维持季度经营性现金流回款率 ≥ 94%',
    #|   '区域连锁渠道回款延期超 45 天引起短期营运资金紧张',
    #|   '授信额度季度复核滞后且对账差异未及时对冲',
    #|   '应收账款减值计提上升与短贷利息增加',
    #|   'financial', '澄川食品·财务资金部', 'FIN-2027-AR', '2027-Q1',
    #|   2004, '沈澈', 'active', '', 1, '2027-01-07T09:00:00Z', '2027-01-10T10:00:00Z');
    #|
    #|INSERT OR IGNORE INTO controls(id, workspace_id, domain_id, code, title, control_type, frequency, owner_id, owner_name, description, effectiveness, status, row_version, created_at, updated_at) VALUES
    #|  ('ctl-backup-01', 'ws-chengchuan', 'supply_chain', 'CTL-SC-01', '合格备选供应商资质审核与小批试产验证',
    #|   'preventive', 'quarterly', 2002, '孙越',
    #|   '每季度核验核心包材及旺季原料二供产能、质检报告与小批试产记录，确保 72 小时内可切换供货。',
    #|   'effective', 'active', 2, '2027-01-05T09:30:00Z', '2027-01-11T16:00:00Z'),
    #|  ('ctl-cold-02', 'ws-chengchuan', 'supply_chain', 'CTL-SC-02', '冷链干线温感校准与异常报警日巡复核',
    #|   'detective', 'quarterly', 2002, '孙越',
    #|   '每季度抽检在途冷链车厢温控探头校准证书并核验超温报警 15 分钟响应记录。',
    #|   'untested', 'active', 1, '2027-01-08T09:30:00Z', '2027-01-08T09:30:00Z');
    #|
    #|INSERT OR IGNORE INTO risk_controls(risk_id, control_id, coverage_note, created_at) VALUES
    #|  ('rsk-fx-001', 'ctl-backup-01', '核心包材二供切换保障', '2027-01-05T09:35:00Z'),
    #|  ('rsk-fx-002', 'ctl-backup-01', '共享同一备供审核控制保障旺季原料切换', '2027-01-06T09:35:00Z'),
    #|  ('rsk-fx-003', 'ctl-cold-02', '干线温控异常侦测控制', '2027-01-08T09:35:00Z');
    #|
    #|INSERT OR IGNORE INTO control_runs(id, workspace_id, domain_id, control_id, period, due_date, evidence_manifest, notes, submitted_by, submitted_by_name, submitted_at, result, status, row_version, created_at, updated_at) VALUES
    #|  ('run-sc-01-2027q1', 'ws-chengchuan', 'supply_chain', 'ctl-backup-01', '2027-Q1', '2027-03-20',
    #|   '["ev-backup-audit-2027q1.pdf","ev-trial-run-log.xlsx"]',
    #|   '已完成华东二供 5 吨包材试产与旺季原料二供产能核验，质检全项合格。',
    #|   2002, '孙越', '2027-01-10T14:20:00Z', 'passed', 'passed', 3, '2027-01-05T10:00:00Z', '2027-01-11T16:00:00Z'),
    #|  ('run-sc-02-2027q1', 'ws-chengchuan', 'supply_chain', 'ctl-cold-02', '2027-Q1', '2027-03-15',
    #|   '[]', '', 0, '', '', 'pending', 'pending', 1, '2027-01-08T10:00:00Z', '2027-01-08T10:00:00Z');
    #|
    #|INSERT OR IGNORE INTO control_tests(id, run_id, tester_id, tester_name, result, reason, created_at) VALUES
    #|  ('tst-sc-01-2027q1', 'run-sc-01-2027q1', 2003, '韩静', 'passed', '抽验二供试产批次与质检放行单一致，切换时效满足 72 小时要求。', '2027-01-11T16:00:00Z');
    #|
    #|INSERT OR IGNORE INTO assessments(id, workspace_id, domain_id, risk_id, period, revision_no, matrix_version_id, inherent_l, inherent_i, inherent_score, inherent_band, impact_finance, impact_compliance, impact_operations, residual_l, residual_i, residual_score, residual_band, residual_impact_finance, residual_impact_compliance, residual_impact_operations, control_ids_json, evidence_ids_json, rationale, assessor_id, assessor_name, reviewer_id, reviewer_name, review_comment, status, row_version, created_at, updated_at) VALUES
    #|  ('asm-fx-001-2027q1', 'ws-chengchuan', 'supply_chain', 'rsk-fx-001', '2027-Q1', 1, 'mtx-sc-v1',
    #|   4, 5, 20, 'critical', 5, 3, 5,
    #|   2, 4, 8, 'medium', 4, 2, 4,
    #|   '["ctl-backup-01"]', '["ev-backup-audit-2027q1.pdf"]',
    #|   '固有风险极高（4×5=20）；CTL-SC-01 备选供应商审核及小批试产独立测试通过后，断供可能性由 4 降至 2，剩余评估为 2×4=8（中）。',
    #|   2001, '许岚', 2003, '韩静', '核验 CTL-SC-01 当期测试通过证据充分，批准剩余评估 8 分。', 'approved', 2, '2027-01-11T17:00:00Z', '2027-01-12T10:30:00Z'),
    #|  ('asm-fx-002-2027q1', 'ws-chengchuan', 'supply_chain', 'rsk-fx-002', '2027-Q1', 1, 'mtx-sc-v1',
    #|   4, 4, 16, 'high', 4, 2, 4,
    #|   3, 3, 9, 'medium', 3, 2, 3,
    #|   '["ctl-backup-01"]', '["ev-backup-audit-2027q1.pdf"]',
    #|   '共享 CTL-SC-01 备供审核控制已生效，但旺季锁价覆盖仍在进行中，剩余暂评 3×3=9（中）。',
    #|   2001, '许岚', 2003, '韩静', '同意 2027-Q1 阶段性剩余评估，后续跟踪锁价协议签署。', 'approved', 2, '2027-01-11T17:30:00Z', '2027-01-12T11:00:00Z'),
    #|  ('asm-fx-003-2027q1', 'ws-chengchuan', 'supply_chain', 'rsk-fx-003', '2027-Q1', 1, 'mtx-sc-v1',
    #|   3, 4, 12, 'high', 3, 4, 4,
    #|   3, 4, 12, 'high', 3, 4, 4,
    #|   '[]', '[]',
    #|   '冷链校准控制 CTL-SC-02 本期尚未提交证据，暂按固有敞口保留 12 分（高）并推进整改。',
    #|   2001, '许岚', 2003, '韩静', '缺证期间不得降分，批准维持剩余 12 分并列为高风险跟踪。', 'approved', 2, '2027-01-13T10:00:00Z', '2027-01-14T15:00:00Z'),
    #|  ('asm-fin-001-2027q1', 'ws-chengchuan', 'finance', 'rsk-fin-001', '2027-Q1', 1, 'mtx-fin-v1',
    #|   3, 4, 12, 'high', 4, 2, 2,
    #|   3, 3, 9, 'medium', 3, 2, 2,
    #|   '[]', '[]',
    #|   '财务域季度应收账期评估基线。',
    #|   2004, '沈澈', 2005, '周远', '批准财务域基线评估。', 'approved', 2, '2027-01-09T10:00:00Z', '2027-01-10T10:00:00Z');
    #|
    #|INSERT OR IGNORE INTO indicators(id, workspace_id, domain_id, code, name, unit, direction, upper_limit_scaled, lower_limit_scaled, recovery_limit_scaled, consecutive_periods, threshold_version, freshness_days, missing_policy, status, row_version, created_at, updated_at) VALUES
    #|  ('kri-sc-01', 'ws-chengchuan', 'supply_chain', 'KRI-SC-01', '单一来源采购占比', '%', 'above', 6000, 0, 5500, 2, 1, 35, 'hold_state', 'active', 1, '2027-01-05T10:00:00Z', '2027-01-15T08:00:00Z'),
    #|  ('kri-sc-02', 'ws-chengchuan', 'supply_chain', 'KRI-SC-02', '冷链温控超标车次占比', '%', 'above', 150, 0, 100, 2, 1, 35, 'hold_state', 'active', 1, '2027-01-08T10:00:00Z', '2027-01-15T08:00:00Z');
    #|
    #|INSERT OR IGNORE INTO risk_indicators(risk_id, indicator_id, created_at) VALUES
    #|  ('rsk-fx-001', 'kri-sc-01', '2027-01-05T10:05:00Z'),
    #|  ('rsk-fx-002', 'kri-sc-01', '2027-01-06T10:05:00Z'),
    #|  ('rsk-fx-003', 'kri-sc-02', '2027-01-08T10:05:00Z');
    #|
    #|INSERT OR IGNORE INTO observations(id, workspace_id, domain_id, indicator_id, period, revision_no, has_value, value_scaled, quality, source_key, observed_at, note, recorded_by, recorded_by_name, created_at) VALUES
    #|  ('obs-sc-01-202611', 'ws-chengchuan', 'supply_chain', 'kri-sc-01', '2026-11', 1, 1, 6200, 'verified', 'kri-sc-01:2026-11', '2026-12-01T08:00:00Z', '单月包材集中采购偏高，首次超 60%', 2001, '许岚', '2026-12-01T08:00:00Z'),
    #|  ('obs-sc-01-202612', 'ws-chengchuan', 'supply_chain', 'kri-sc-01', '2026-12', 1, 1, 6400, 'verified', 'kri-sc-01:2026-12', '2027-01-02T08:00:00Z', '连续两期超 60%，触发 KRI 警报', 2001, '许岚', '2027-01-02T08:00:00Z'),
    #|  ('obs-sc-01-202701', 'ws-chengchuan', 'supply_chain', 'kri-sc-01', '2027-01', 1, 0, 0, 'missing', 'kri-sc-01:2027-01', '2027-01-15T08:00:00Z', 'ERP 采购月结尚未关账，暂报缺数（保持警报不误恢复）', 2001, '许岚', '2027-01-15T08:00:00Z'),
    #|  ('obs-sc-02-202701', 'ws-chengchuan', 'supply_chain', 'kri-sc-02', '2027-01', 1, 1, 80, 'verified', 'kri-sc-02:2027-01', '2027-01-14T08:00:00Z', '当月冷链温控超标车次占比 0.80%，处于安全区间', 2002, '孙越', '2027-01-14T08:00:00Z');
    #|
    #|INSERT OR IGNORE INTO alerts(id, workspace_id, domain_id, indicator_id, episode_no, threshold_version, opened_period, opened_at, closed_period, closed_at, acknowledged_by, acknowledged_by_name, acknowledged_at, ack_note, state, row_version, created_at, updated_at) VALUES
    #|  ('alt-sc-01-ep1', 'ws-chengchuan', 'supply_chain', 'kri-sc-01', 1, 1, '2026-12', '2027-01-02T08:00:00Z', '', '', 0, '', '', '', 'open', 1, '2027-01-02T08:00:00Z', '2027-01-02T08:00:00Z');
    #|
    #|INSERT OR IGNORE INTO responses(id, workspace_id, domain_id, risk_id, response_type, title, description, owner_id, owner_name, due_date, proof_note, proof_file_ids_json, verifier_id, verifier_name, verify_note, status, row_version, created_at, updated_at) VALUES
    #|  ('rsp-sc-001', 'ws-chengchuan', 'supply_chain', 'rsk-fx-002', 'reduce', '签署两家旺季原料二供框架锁价协议',
    #|   '将乳脂及坚果二供采购配额提升至 35% 以上，降低单一来源采购占比至 55% 以下。',
    #|   2001, '许岚', '2027-04-30', '', '[]', 0, '', '', 'open', 1, '2027-01-12T12:00:00Z', '2027-01-12T12:00:00Z'),
    #|  ('rsp-sc-002', 'ws-chengchuan', 'supply_chain', 'rsk-fx-003', 'reduce', '完成华南冷链干线 28 台温感探头季度校准',
    #|   '补齐第三方承运商校准证书并接入 15 分钟自动超温预警工单。',
    #|   2002, '孙越', '2027-03-31', '', '[]', 0, '', '', 'open', 1, '2027-01-14T15:30:00Z', '2027-01-14T15:30:00Z');
    #|
    #|INSERT OR IGNORE INTO risk_acceptances(id, workspace_id, domain_id, risk_id, assessment_id, requested_by, requested_by_name, approver_id, approver_name, expires_on, review_frequency, rationale, decision_reason, status, row_version, created_at, updated_at) VALUES
    #|  ('acc-sc-001', 'ws-chengchuan', 'supply_chain', 'rsk-fx-003', 'asm-fx-003-2027q1', 2001, '许岚', 2003, '韩静', '2027-06-30', 'quarterly',
    #|   '承运商探头批量送检窗口期为 2 个月，期间维持每日人工抽测并限时接受剩余 12 分高敞口（不降分）。',
    #|   '风险委员会批准阶段性限时接受至 2027-06-30，期间保留原分并在热图显式标注。',
    #|   'approved', 2, '2027-01-14T16:00:00Z', '2027-01-14T17:00:00Z');
    #|
    #|INSERT OR IGNORE INTO risk_templates(id, workspace_id, domain_id, code, name, kind, created_at, updated_at) VALUES
    #|  ('tpl-risk-csv', 'ws-chengchuan', '*', 'TPL-RISK-CSV', '风险登记册 CSV 导入模板', 'risk_register', '2027-01-01T08:00:00Z', '2027-01-01T08:00:00Z'),
    #|  ('tpl-kri-csv', 'ws-chengchuan', '*', 'TPL-KRI-CSV', 'KRI 观察值月度导入模板', 'kri_observations', '2027-01-01T08:00:00Z', '2027-01-01T08:00:00Z');
    #|
    #|INSERT OR IGNORE INTO risk_template_versions(id, template_id, version_no, content_json, created_by, created_at) VALUES
    #|  ('tplv-risk-1', 'tpl-risk-csv', 1, '{"columns":["code","title","category","objective","event_desc","cause","consequence","owner_id","owner_name","applicable_period"],"sampleCsv":"code,title,category,objective,event_desc,cause,consequence,owner_id,owner_name,applicable_period\\nFX-004,冷库备电切换延迟,operational,保障冷库断电30秒内切换,主电源故障备电未启动,柴油发电机月检漏项,库存半成品解冻报废,2001,许岚,2027-Q1"}', 2005, '2027-01-01T08:00:00Z'),
    #|  ('tplv-kri-1', 'tpl-kri-csv', 1, '{"columns":["period","value_percent","quality","source_key","note"],"sampleCsv":"period,value_percent,quality,source_key,note\\n2027-02,54.0,verified,kri-sc-01:2027-02,二供放量后降至恢复阈值以下"}', 2005, '2027-01-01T08:00:00Z');
  exec_sql(self.conn, seed_sql)
  self.append_audit(
    "supply_chain",
    "workspace",
    DEFAULT_WORKSPACE_ID,
    2005,
    "周远",
    "seed_initialized",
    "{}",
    "{\"org\":\"澄川食品\",\"risks\":[\"FX-001\",\"FX-002\",\"FX-003\"],\"isolatedFinanceRisk\":\"CW-001\"}",
    "初始化演示组织数据",
    "system",
    "seed-init",
    now_override=now,
  ) catch {
    _ => ()
  }
}

///|
pub fn Store::kv_get(self : Store, key : String, def : String) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_kv WHERE key = ?1") catch {
    _ => return def
  }
  bind_str(stmt, 1, key)
  let mut out = def
  try {
    if stmt.step() {
      out = col_str(stmt, 0)
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::kv_set(
  self : Store,
  key : String,
  val : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_kv(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, val)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let id_str = self.kv_get("bot_id", "0")
  let id = @string.parse_int(id_str) catch { _ => 0 }
  {
    id,
    name: self.kv_get("bot_name", DEFAULT_BOT_NAME),
    token: self.kv_get("bot_token", ""),
  }
}

///|
pub fn Store::save_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.kv_set("bot_id", cfg.id.to_string())
  self.kv_set("bot_name", cfg.name)
  self.kv_set("bot_token", cfg.token)
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let cur = self.kv_get("known_admins", "")
  let key = userid.to_string()
  let parts : Array[String] = []
  let mut found = false
  for p in cur.split(",") {
    let s = p.trim().to_owned()
    if s != "" {
      if s == key {
        found = true
      }
      parts.push(s)
    }
  }
  if !found {
    parts.push(key)
    self.kv_set("known_admins", parts.join(","))
  }
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  let cur = self.kv_get("known_admins", "")
  let out : Array[Int32] = []
  for p in cur.split(",") {
    let s = p.trim().to_owned()
    if s != "" {
      let id = @string.parse_int(s) catch { _ => 0 }
      if id > 0 {
        out.push(id)
      }
    }
  }
  out
}

///|
pub fn Store::pending_badge_count(self : Store) -> Int32 {
  let open_alerts = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM alerts WHERE state IN ('open','acknowledged')",
  ) catch {
    _ => 0L
  }
  let pending_reviews = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM reviews WHERE status = 'pending'",
  ) catch {
    _ => 0L
  }
  (open_alerts + pending_reviews).to_int()
}

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBindingRecord] {
  let out : Array[RoleBindingRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, userid, nickname, role, active, created_at FROM role_bindings WHERE workspace_id = ?1 AND userid = ?2",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_int(stmt, 2, userid)
  try {
    while stmt.step() {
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
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_all_role_bindings(self : Store) -> Array[RoleBindingRecord] {
  let out : Array[RoleBindingRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, userid, nickname, role, active, created_at FROM role_bindings WHERE workspace_id = ?1 ORDER BY domain_id, userid, role",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  try {
    while stmt.step() {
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
  } catch {
    _ => ()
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
  let now = now_iso_utc()
  let id = self.next_id("rb")
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings(id, workspace_id, domain_id, userid, nickname, role, active, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) ON CONFLICT(workspace_id, domain_id, userid, role) DO UPDATE SET nickname = excluded.nickname, active = excluded.active, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_int(stmt, 4, userid)
  bind_str(stmt, 5, nickname)
  bind_str(stmt, 6, role)
  bind_bool(stmt, 7, active)
  bind_str(stmt, 8, now)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::append_audit(
  self : Store,
  domain_id : String,
  entity_type : String,
  entity_id : String,
  actor_id : Int32,
  actor_name : String,
  action : String,
  before_json : String,
  after_json : String,
  reason : String,
  source : String,
  request_id : String,
  now_override~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let id = self.next_id("aud")
  let ts = if now_override == "" { now_iso_utc() } else { now_override }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events(id, workspace_id, domain_id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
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
  bind_str(stmt, 14, ts)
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
  let mut found = false
  let mut prev_hash = ""
  let mut status_code : Int32 = 200
  let mut resp_json = ""
  try {
    if stmt.step() {
      found = true
      prev_hash = col_str(stmt, 0)
      status_code = col_int(stmt, 1)
      resp_json = col_str(stmt, 2)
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
  if prev_hash != payload_hash {
    raise @plugin_kit.Conflict(
      "IDEMPOTENCY_PAYLOAD_MISMATCH",
      "相同 Idempotency-Key 不允许提交不同请求载荷",
    )
  }
  Some((status_code, resp_json))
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
    "INSERT OR IGNORE INTO idempotency_keys(idem_key, route, actor_id, payload_hash, status_code, response_json, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
  )
  bind_str(stmt, 1, idem_key)
  bind_str(stmt, 2, route)
  bind_int(stmt, 3, actor_id)
  bind_str(stmt, 4, payload_hash)
  bind_int(stmt, 5, status_code)
  bind_str(stmt, 6, response_json)
  bind_str(stmt, 7, now_iso_utc())
  step_and_finalize(stmt)
}

///|
pub fn Store::enqueue_outbox(
  self : Store,
  domain_id : String,
  target_userid : Int32,
  title : String,
  body : String,
  link_query : String,
  dedup_key : String,
) -> Unit raise @plugin_kit.ApiFail {
  if target_userid <= 0 {
    return
  }
  let now = now_iso_utc()
  let id = self.next_id("obx")
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO outbox(id, workspace_id, domain_id, target_userid, title, body, link_query, dedup_key, status, attempts, last_error, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'pending',0,'',?9,?10)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_int(stmt, 4, target_userid)
  bind_str(stmt, 5, title)
  bind_str(stmt, 6, body)
  bind_str(stmt, 7, link_query)
  bind_str(stmt, 8, dedup_key)
  bind_str(stmt, 9, now)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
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
    "SELECT id, target_userid, title, body, link_query, dedup_key, status, attempts, last_error, created_at FROM outbox WHERE workspace_id = ?1 AND status = ?2 AND attempts < 5 ORDER BY created_at ASC LIMIT ?3",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, status)
  bind_int(stmt, 3, limit)
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        target_userid: col_int(stmt, 1),
        title: col_str(stmt, 2),
        body: col_str(stmt, 3),
        link_query: col_str(stmt, 4),
        dedup_key: col_str(stmt, 5),
        status: col_str(stmt, 6),
        attempts: col_int(stmt, 7),
        last_error: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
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
    "UPDATE outbox SET status = ?1, attempts = attempts + 1, last_error = ?2, updated_at = ?3 WHERE id = ?4",
  )
  bind_str(stmt, 1, status)
  bind_str(stmt, 2, last_error)
  bind_str(stmt, 3, now_iso_utc())
  bind_str(stmt, 4, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::cleanup_expired_exports(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now = now_iso_utc()
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM export_runs WHERE expires_at < ?1",
  )
  bind_str(stmt, 1, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::workspace_storage_bytes(self : Store) -> Int64 {
  scalar_i64(self.conn, "SELECT COALESCE(SUM(size_bytes), 0) FROM files") catch {
    _ => 0L
  }
}
