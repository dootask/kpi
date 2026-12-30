///|
/// SQLite WAL persistence layer for Access Review:
/// Full C3 + Access Review domain schema, query helpers, and rich Chinese demo seed data
/// ("远航贸易" / 2027 Q1 权限复核 / ERP-DEMO 快照 Q1-BASE:
///  陈琳、离职员工顾峰双继承路径[采购组+历史导出组]、外部顾问白岚限期只读、
///  无主服务账号 svc-report-demo、经理周明自身审批权限及替补卢燕、IT 姚森、复验人叶乔、审计沈宁 + 隔离财务域).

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
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  userid INTEGER NOT NULL,
    #|  nickname TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL CHECK(role IN ('system_admin','campaign_owner','manager','resource_owner','it_executor','verifier','auditor')),
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, domain_id, userid, role)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_rb_user ON role_bindings(workspace_id, userid, active);
    #|
    #|CREATE TABLE IF NOT EXISTS access_templates (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT '*',
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  kind TEXT NOT NULL DEFAULT 'snapshot_csv',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, code)
    #|);
    #|CREATE TABLE IF NOT EXISTS access_template_versions (
    #|  id TEXT PRIMARY KEY,
    #|  template_id TEXT NOT NULL REFERENCES access_templates(id) ON DELETE CASCADE,
    #|  version_no INTEGER NOT NULL,
    #|  content_json TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(template_id, version_no)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS audit_events (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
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
    #|CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_events(workspace_id, domain_id, entity_type, entity_id, created_at);
    #|
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  id TEXT PRIMARY KEY,
    #|  idem_key TEXT NOT NULL,
    #|  route TEXT NOT NULL,
    #|  actor_id INTEGER NOT NULL,
    #|  payload_hash TEXT NOT NULL,
    #|  status_code INTEGER NOT NULL,
    #|  response_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(idem_key, route, actor_id)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS jobs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  kind TEXT NOT NULL,
    #|  dedup_key TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('pending','running','completed','failed')),
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  result_json TEXT NOT NULL DEFAULT '{}',
    #|  error_message TEXT NOT NULL DEFAULT '',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  lease_until TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS outbox (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  dedup_key TEXT NOT NULL,
    #|  target_userid INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  body TEXT NOT NULL,
    #|  link_query TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('pending','sent','failed')) DEFAULT 'pending',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  last_error TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(workspace_id, dedup_key)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS files (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  storage_key TEXT NOT NULL,
    #|  original_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL,
    #|  sha256 TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS file_refs (
    #|  id TEXT PRIMARY KEY,
    #|  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS import_runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  kind TEXT NOT NULL,
    #|  source_key TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('previewed','committed','failed')),
    #|  total_rows INTEGER NOT NULL DEFAULT 0,
    #|  valid_rows INTEGER NOT NULL DEFAULT 0,
    #|  error_rows INTEGER NOT NULL DEFAULT 0,
    #|  summary_json TEXT NOT NULL DEFAULT '{}',
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS import_rows (
    #|  id TEXT PRIMARY KEY,
    #|  import_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
    #|  row_no INTEGER NOT NULL,
    #|  source_key TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('valid','error','committed','skipped')),
    #|  error_message TEXT NOT NULL DEFAULT '',
    #|  payload_json TEXT NOT NULL DEFAULT '{}'
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS export_runs (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  kind TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('ready','expired','failed')),
    #|  filters_json TEXT NOT NULL DEFAULT '{}',
    #|  row_count INTEGER NOT NULL DEFAULT 0,
    #|  download_token TEXT NOT NULL DEFAULT '',
    #|  content_text TEXT NOT NULL DEFAULT '',
    #|  expires_at TEXT NOT NULL,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS task_links (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  host_task_id INTEGER NOT NULL,
    #|  title TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS retention_holds (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  reason TEXT NOT NULL,
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS review_systems (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  code TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  source_policy TEXT NOT NULL DEFAULT 'full_export_required',
    #|  status TEXT NOT NULL CHECK(status IN ('draft','active','archived')) DEFAULT 'active',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, code)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_systems_dom ON review_systems(workspace_id, domain_id, status);
    #|
    #|CREATE TABLE IF NOT EXISTS snapshots (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  system_id TEXT NOT NULL REFERENCES review_systems(id) ON DELETE RESTRICT,
    #|  external_key TEXT NOT NULL,
    #|  captured_at TEXT NOT NULL,
    #|  coverage_manifest TEXT NOT NULL DEFAULT 'full_system',
    #|  covered_departments_json TEXT NOT NULL DEFAULT '[]',
    #|  is_complete INTEGER NOT NULL DEFAULT 1,
    #|  status TEXT NOT NULL CHECK(status IN ('preview','committed','superseded')) DEFAULT 'committed',
    #|  grant_count INTEGER NOT NULL DEFAULT 0,
    #|  missing_field_count INTEGER NOT NULL DEFAULT 0,
    #|  orphan_count INTEGER NOT NULL DEFAULT 0,
    #|  terminated_count INTEGER NOT NULL DEFAULT 0,
    #|  expiring_count INTEGER NOT NULL DEFAULT 0,
    #|  file_digest TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, system_id, external_key)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_snapshots_sys ON snapshots(workspace_id, domain_id, system_id, captured_at);
    #|
    #|CREATE TABLE IF NOT EXISTS principals (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  system_id TEXT NOT NULL REFERENCES review_systems(id) ON DELETE RESTRICT,
    #|  external_account_id TEXT NOT NULL,
    #|  display_name TEXT NOT NULL,
    #|  principal_type TEXT NOT NULL CHECK(principal_type IN ('employee','external','service_account','orphan')),
    #|  host_user_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  department TEXT NOT NULL DEFAULT '',
    #|  employment_status TEXT NOT NULL CHECK(employment_status IN ('active','terminated','expiring','unknown')) DEFAULT 'active',
    #|  account_expires_at TEXT NOT NULL DEFAULT '',
    #|  last_active_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, system_id, external_account_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_principals_sys ON principals(workspace_id, domain_id, system_id, principal_type);
    #|
    #|CREATE TABLE IF NOT EXISTS entitlements (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  system_id TEXT NOT NULL REFERENCES review_systems(id) ON DELETE RESTRICT,
    #|  resource_key TEXT NOT NULL,
    #|  permission_key TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  risk_level TEXT NOT NULL CHECK(risk_level IN ('low','medium','high','critical')) DEFAULT 'low',
    #|  resource_owner_id INTEGER NOT NULL DEFAULT 0,
    #|  resource_owner_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, system_id, resource_key, permission_key)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS snapshot_grants (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
    #|  principal_id TEXT NOT NULL REFERENCES principals(id) ON DELETE RESTRICT,
    #|  entitlement_id TEXT NOT NULL REFERENCES entitlements(id) ON DELETE RESTRICT,
    #|  effective_key TEXT NOT NULL,
    #|  grant_path TEXT NOT NULL,
    #|  grant_fingerprint TEXT NOT NULL,
    #|  source_key TEXT NOT NULL,
    #|  last_active_at TEXT NOT NULL DEFAULT '',
    #|  valid_until TEXT NOT NULL DEFAULT '',
    #|  missing_fields_json TEXT NOT NULL DEFAULT '[]',
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(snapshot_id, source_key)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_sg_snap_eff ON snapshot_grants(snapshot_id, effective_key);
    #|
    #|CREATE TABLE IF NOT EXISTS campaigns (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  period_label TEXT NOT NULL DEFAULT '2027-Q1',
    #|  system_id TEXT NOT NULL REFERENCES review_systems(id) ON DELETE RESTRICT,
    #|  baseline_snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE RESTRICT,
    #|  scope_json TEXT NOT NULL DEFAULT '{}',
    #|  two_stage INTEGER NOT NULL DEFAULT 1,
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  default_manager_id INTEGER NOT NULL DEFAULT 0,
    #|  default_manager_name TEXT NOT NULL DEFAULT '',
    #|  default_resource_owner_id INTEGER NOT NULL DEFAULT 0,
    #|  default_resource_owner_name TEXT NOT NULL DEFAULT '',
    #|  cutoff_at TEXT NOT NULL,
    #|  due_at TEXT NOT NULL,
    #|  status TEXT NOT NULL CHECK(status IN ('draft','ready','running','collecting_execution','verifying','closed','cancelled','aborted')) DEFAULT 'draft',
    #|  frozen_grant_count INTEGER NOT NULL DEFAULT 0,
    #|  parent_campaign_id TEXT NOT NULL DEFAULT '',
    #|  is_supplemental INTEGER NOT NULL DEFAULT 0,
    #|  abort_reason TEXT NOT NULL DEFAULT '',
    #|  closed_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(workspace_id, code)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_campaigns_dom ON campaigns(workspace_id, domain_id, status, due_at);
    #|
    #|CREATE TABLE IF NOT EXISTS campaign_snapshots (
    #|  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    #|  snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE RESTRICT,
    #|  role TEXT NOT NULL CHECK(role IN ('baseline','drift','verification')) DEFAULT 'baseline',
    #|  attached_at TEXT NOT NULL,
    #|  PRIMARY KEY(campaign_id, snapshot_id)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS review_items (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    #|  grant_id TEXT NOT NULL REFERENCES snapshot_grants(id) ON DELETE RESTRICT,
    #|  effective_key TEXT NOT NULL,
    #|  grant_paths_json TEXT NOT NULL DEFAULT '[]',
    #|  principal_id TEXT NOT NULL REFERENCES principals(id) ON DELETE RESTRICT,
    #|  entitlement_id TEXT NOT NULL REFERENCES entitlements(id) ON DELETE RESTRICT,
    #|  stage TEXT NOT NULL CHECK(stage IN ('manager','resource_owner','conflict_resolution','supplemental')) DEFAULT 'manager',
    #|  reviewer_id INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  substitute_reviewer_id INTEGER NOT NULL DEFAULT 0,
    #|  substitute_reviewer_name TEXT NOT NULL DEFAULT '',
    #|  routing_status TEXT NOT NULL CHECK(routing_status IN ('ready','needs_owner','self_review_blocked')) DEFAULT 'ready',
    #|  status TEXT NOT NULL CHECK(status IN ('pending','decided','conflict','reopened')) DEFAULT 'pending',
    #|  final_decision TEXT NOT NULL DEFAULT '',
    #|  target_permission TEXT NOT NULL DEFAULT '',
    #|  valid_until TEXT NOT NULL DEFAULT '',
    #|  exception_status TEXT NOT NULL DEFAULT '',
    #|  exception_supplement_created INTEGER NOT NULL DEFAULT 0,
    #|  stage1_decision TEXT NOT NULL DEFAULT '',
    #|  stage1_decider_id INTEGER NOT NULL DEFAULT 0,
    #|  stage1_decider_name TEXT NOT NULL DEFAULT '',
    #|  stage1_reason TEXT NOT NULL DEFAULT '',
    #|  stage2_decision TEXT NOT NULL DEFAULT '',
    #|  stage2_decider_id INTEGER NOT NULL DEFAULT 0,
    #|  stage2_decider_name TEXT NOT NULL DEFAULT '',
    #|  stage2_reason TEXT NOT NULL DEFAULT '',
    #|  is_high_risk INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(campaign_id, grant_id, stage)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_ri_campaign ON review_items(workspace_id, domain_id, campaign_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_ri_reviewer ON review_items(workspace_id, reviewer_id, substitute_reviewer_id, status);
    #|
    #|CREATE TABLE IF NOT EXISTS decisions (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  item_id TEXT NOT NULL REFERENCES review_items(id) ON DELETE CASCADE,
    #|  revision_no INTEGER NOT NULL,
    #|  stage TEXT NOT NULL DEFAULT 'manager',
    #|  decision TEXT NOT NULL CHECK(decision IN ('retain','revoke','downgrade','exception')),
    #|  target_permission TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL,
    #|  decider_id INTEGER NOT NULL,
    #|  decider_name TEXT NOT NULL DEFAULT '',
    #|  valid_until TEXT NOT NULL DEFAULT '',
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  invalidated_reason TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(item_id, revision_no)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS delegations (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  item_id TEXT NOT NULL REFERENCES review_items(id) ON DELETE CASCADE,
    #|  from_id INTEGER NOT NULL,
    #|  from_name TEXT NOT NULL DEFAULT '',
    #|  to_id INTEGER NOT NULL,
    #|  to_name TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS execution_lists (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    #|  code TEXT NOT NULL,
    #|  item_count INTEGER NOT NULL DEFAULT 0,
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS revocation_tasks (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    #|  item_id TEXT NOT NULL REFERENCES review_items(id) ON DELETE CASCADE,
    #|  decision_id TEXT NOT NULL REFERENCES decisions(id) ON DELETE RESTRICT,
    #|  principal_id TEXT NOT NULL REFERENCES principals(id) ON DELETE RESTRICT,
    #|  entitlement_id TEXT NOT NULL REFERENCES entitlements(id) ON DELETE RESTRICT,
    #|  effective_key TEXT NOT NULL,
    #|  action_type TEXT NOT NULL CHECK(action_type IN ('revoke','downgrade')),
    #|  target_permission TEXT NOT NULL DEFAULT '',
    #|  required_paths_json TEXT NOT NULL DEFAULT '[]',
    #|  removed_paths_json TEXT NOT NULL DEFAULT '[]',
    #|  executor_id INTEGER NOT NULL DEFAULT 0,
    #|  executor_name TEXT NOT NULL DEFAULT '',
    #|  external_ticket TEXT NOT NULL DEFAULT '',
    #|  execution_list_id TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL CHECK(status IN ('pending','dispatched','reported_done','verified','failed')) DEFAULT 'pending',
    #|  latest_verification_result TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  row_version INTEGER NOT NULL DEFAULT 1,
    #|  UNIQUE(campaign_id, item_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_rev_camp ON revocation_tasks(workspace_id, domain_id, campaign_id, status);
    #|
    #|CREATE TABLE IF NOT EXISTS execution_attempts (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  task_id TEXT NOT NULL REFERENCES revocation_tasks(id) ON DELETE CASCADE,
    #|  executor_id INTEGER NOT NULL,
    #|  executor_name TEXT NOT NULL DEFAULT '',
    #|  removed_paths_json TEXT NOT NULL DEFAULT '[]',
    #|  result TEXT NOT NULL CHECK(result IN ('reported_done','partial','failed')),
    #|  external_ticket TEXT NOT NULL DEFAULT '',
    #|  evidence_file_id TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  executed_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS verification_results (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  task_id TEXT NOT NULL REFERENCES revocation_tasks(id) ON DELETE CASCADE,
    #|  snapshot_id TEXT NOT NULL DEFAULT '',
    #|  verifier_id INTEGER NOT NULL,
    #|  verifier_name TEXT NOT NULL DEFAULT '',
    #|  remaining_paths_json TEXT NOT NULL DEFAULT '[]',
    #|  result TEXT NOT NULL CHECK(result IN ('verified','failed','unknown')),
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  evidence_file_id TEXT NOT NULL DEFAULT '',
    #|  verified_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS drift_items (
    #|  id TEXT PRIMARY KEY,
    #|  workspace_id TEXT NOT NULL DEFAULT 'ws-yuanhang',
    #|  domain_id TEXT NOT NULL DEFAULT 'erp_core',
    #|  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    #|  baseline_snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE RESTRICT,
    #|  new_snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE RESTRICT,
    #|  new_grant_id TEXT NOT NULL REFERENCES snapshot_grants(id) ON DELETE CASCADE,
    #|  previous_grant_id TEXT NOT NULL DEFAULT '',
    #|  kind TEXT NOT NULL CHECK(kind IN ('added','changed','escalated')) DEFAULT 'added',
    #|  status TEXT NOT NULL CHECK(status IN ('detected','supplement_created','dismissed')) DEFAULT 'detected',
    #|  supplemental_campaign_id TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(campaign_id, new_snapshot_id, new_grant_id)
    #|);
  exec_sql(self.conn, ddl)
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM review_systems")
  if cnt > 0L {
    return
  }
  let now = "2027-01-15T09:00:00Z"
  let seed_sql =
    #|INSERT INTO app_kv(key, value) VALUES
    #|  ('org_name', '远航贸易'),
    #|  ('timezone', 'Asia/Shanghai'),
    #|  ('expiring_window_days', '45'),
    #|  ('require_two_stage_high_risk', 'true'),
    #|  ('require_evidence_high_risk', 'true'),
    #|  ('mask_pii_for_auditor', 'true');
    #|
    #|INSERT INTO role_bindings(id, workspace_id, domain_id, userid, nickname, role, active, created_at, updated_at) VALUES
    #|  ('rb-luyan-admin', 'ws-yuanhang', 'erp_core', 1001, '卢燕', 'system_admin', 1, '2027-01-02T09:00:00Z', '2027-01-02T09:00:00Z'),
    #|  ('rb-luyan-co', 'ws-yuanhang', 'erp_core', 1001, '卢燕', 'campaign_owner', 1, '2027-01-02T09:00:00Z', '2027-01-02T09:00:00Z'),
    #|  ('rb-luyan-ro', 'ws-yuanhang', 'erp_core', 1001, '卢燕', 'resource_owner', 1, '2027-01-02T09:00:00Z', '2027-01-02T09:00:00Z'),
    #|  ('rb-zhouming-mgr', 'ws-yuanhang', 'erp_core', 1002, '周明', 'manager', 1, '2027-01-02T09:00:00Z', '2027-01-02T09:00:00Z'),
    #|  ('rb-yaosen-it', 'ws-yuanhang', 'erp_core', 1003, '姚森', 'it_executor', 1, '2027-01-02T09:00:00Z', '2027-01-02T09:00:00Z'),
    #|  ('rb-yeqiao-ver', 'ws-yuanhang', 'erp_core', 1004, '叶乔', 'verifier', 1, '2027-01-02T09:00:00Z', '2027-01-02T09:00:00Z'),
    #|  ('rb-shenning-aud', 'ws-yuanhang', 'erp_core', 1005, '沈宁', 'auditor', 1, '2027-01-02T09:00:00Z', '2027-01-02T09:00:00Z'),
    #|  ('rb-fangzhou-fin', 'ws-yuanhang', 'finance_isolated', 1009, '方舟', 'auditor', 1, '2027-01-02T09:00:00Z', '2027-01-02T09:00:00Z');
    #|
    #|INSERT INTO review_systems(id, workspace_id, domain_id, code, name, description, owner_id, owner_name, source_policy, status, created_at, updated_at, row_version) VALUES
    #|  ('sys-erp-demo', 'ws-yuanhang', 'erp_core', 'ERP-DEMO', '远航贸易核心 ERP', '采购、供应商对账、大额审批与经营报表核心系统（演示环境，无凭据存储）', 1001, '卢燕', 'full_export_required', 'active', '2027-01-05T08:00:00Z', '2027-01-05T08:00:00Z', 1),
    #|  ('sys-bi-fin', 'ws-yuanhang', 'finance_isolated', 'BI-FIN', '财务核算隔离分析库', '财务隔离域敏感总账与审计底表系统', 1009, '方舟', 'full_export_required', 'active', '2027-01-05T08:00:00Z', '2027-01-05T08:00:00Z', 1);
    #|
    #|INSERT INTO snapshots(id, workspace_id, domain_id, system_id, external_key, captured_at, coverage_manifest, covered_departments_json, is_complete, status, grant_count, missing_field_count, orphan_count, terminated_count, expiring_count, file_digest, created_by, created_at, updated_at, row_version) VALUES
    #|  ('snap-q1-base', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'Q1-BASE', '2027-01-10T02:00:00Z', 'ERP-DEMO 全量权限导出（含采购部、外部顾问、服务账号）', '["采购部","外部顾问","平台服务"]', 1, 'committed', 6, 1, 1, 1, 1, 'sha256-q1-base-demo-01', 1001, '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('snap-fin-base', 'ws-yuanhang', 'finance_isolated', 'sys-bi-fin', 'FIN-Q1-BASE', '2027-01-10T02:00:00Z', 'BI-FIN 财务域全量快照', '["财务部"]', 1, 'committed', 1, 0, 0, 0, 0, 'sha256-fin-base-demo-01', 1009, '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1);
    #|
    #|INSERT INTO principals(id, workspace_id, domain_id, system_id, external_account_id, display_name, principal_type, host_user_id, owner_id, owner_name, department, employment_status, account_expires_at, last_active_at, created_at, updated_at, row_version) VALUES
    #|  ('pr-chenlin', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'yh-chenlin', '陈琳', 'employee', 1006, 1002, '周明', '采购部', 'active', '', '2027-01-09T11:20:00Z', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('pr-gufeng', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'yh-gufeng', '顾峰（已离职）', 'employee', 1007, 1002, '周明', '采购部', 'terminated', '2026-12-31', '2026-12-28T17:40:00Z', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('pr-bailan', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'ext-bailan', '白岚（外部顾问）', 'external', 1008, 1002, '周明', '外部顾问', 'expiring', '2027-02-15', '2027-01-08T15:10:00Z', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('pr-svc-report', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'svc-report-demo', 'svc-report-demo（报表服务账号）', 'service_account', 0, 0, '', '平台服务', 'active', '', '2027-01-10T01:00:00Z', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('pr-zhouming', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'yh-zhouming', '周明', 'employee', 1002, 1002, '周明', '采购部', 'active', '', '2027-01-09T18:05:00Z', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('pr-fin-fangzhou', 'ws-yuanhang', 'finance_isolated', 'sys-bi-fin', 'fin-fangzhou', '方舟', 'employee', 1009, 1009, '方舟', '财务部', 'active', '', '2027-01-09T10:00:00Z', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1);
    #|
    #|INSERT INTO entitlements(id, workspace_id, domain_id, system_id, resource_key, permission_key, title, risk_level, resource_owner_id, resource_owner_name, created_at, updated_at, row_version) VALUES
    #|  ('ent-po-read', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'erp.purchase_order', 'read', '采购订单只读', 'low', 1001, '卢燕', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('ent-export-sens', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'erp.ledger_export', 'export_all', '高敏业务与明细导出', 'high', 1001, '卢燕', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('ent-vendor-read', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'erp.vendor_recon', 'read_limited', '供应商对账限期只读', 'medium', 1001, '卢燕', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('ent-report-read', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'erp.ops_report', 'batch_read', '经营报表定时拉取', 'medium', 1001, '卢燕', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('ent-po-approve', 'ws-yuanhang', 'erp_core', 'sys-erp-demo', 'erp.purchase_order', 'approve_high', '大额采购审批权限', 'high', 1001, '卢燕', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1),
    #|  ('ent-fin-gl', 'ws-yuanhang', 'finance_isolated', 'sys-bi-fin', 'bi.general_ledger', 'export_raw', '总账明细导出', 'critical', 1009, '方舟', '2027-01-10T02:05:00Z', '2027-01-10T02:05:00Z', 1);
    #|
    #|INSERT INTO snapshot_grants(id, workspace_id, domain_id, snapshot_id, principal_id, entitlement_id, effective_key, grant_path, grant_fingerprint, source_key, last_active_at, valid_until, missing_fields_json, created_at) VALUES
    #|  ('sg-q1-chenlin', 'ws-yuanhang', 'erp_core', 'snap-q1-base', 'pr-chenlin', 'ent-po-read', 'sys-erp-demo::pr-chenlin::ent-po-read', 'direct:采购专员岗位', 'fp-q1-chenlin-po-read', 'Q1-BASE-001', '2027-01-09T11:20:00Z', '', '[]', '2027-01-10T02:05:00Z'),
    #|  ('sg-q1-gufeng-p1', 'ws-yuanhang', 'erp_core', 'snap-q1-base', 'pr-gufeng', 'ent-export-sens', 'sys-erp-demo::pr-gufeng::ent-export-sens', 'group:采购组', 'fp-q1-gufeng-export-p1', 'Q1-BASE-002A', '2026-12-28T17:40:00Z', '', '[]', '2027-01-10T02:05:00Z'),
    #|  ('sg-q1-gufeng-p2', 'ws-yuanhang', 'erp_core', 'snap-q1-base', 'pr-gufeng', 'ent-export-sens', 'sys-erp-demo::pr-gufeng::ent-export-sens', 'group:历史导出组', 'fp-q1-gufeng-export-p2', 'Q1-BASE-002B', '2026-11-15T09:10:00Z', '', '[]', '2027-01-10T02:05:00Z'),
    #|  ('sg-q1-bailan', 'ws-yuanhang', 'erp_core', 'snap-q1-base', 'pr-bailan', 'ent-vendor-read', 'sys-erp-demo::pr-bailan::ent-vendor-read', 'direct:外部顾问项目授权', 'fp-q1-bailan-vendor', 'Q1-BASE-003', '2027-01-08T15:10:00Z', '2027-02-15', '[]', '2027-01-10T02:05:00Z'),
    #|  ('sg-q1-svc', 'ws-yuanhang', 'erp_core', 'snap-q1-base', 'pr-svc-report', 'ent-report-read', 'sys-erp-demo::pr-svc-report::ent-report-read', 'service:定时报表集成', 'fp-q1-svc-report', 'Q1-BASE-004', '2027-01-10T01:00:00Z', '', '["owner_id"]', '2027-01-10T02:05:00Z'),
    #|  ('sg-q1-zhouming', 'ws-yuanhang', 'erp_core', 'snap-q1-base', 'pr-zhouming', 'ent-po-approve', 'sys-erp-demo::pr-zhouming::ent-po-approve', 'role:采购部经理审批组', 'fp-q1-zhouming-approve', 'Q1-BASE-005', '2027-01-09T18:05:00Z', '', '[]', '2027-01-10T02:05:00Z'),
    #|  ('sg-fin-001', 'ws-yuanhang', 'finance_isolated', 'snap-fin-base', 'pr-fin-fangzhou', 'ent-fin-gl', 'sys-bi-fin::pr-fin-fangzhou::ent-fin-gl', 'direct:财务审计', 'fp-fin-001', 'FIN-BASE-001', '2027-01-09T10:00:00Z', '', '[]', '2027-01-10T02:05:00Z');
    #|
    #|INSERT INTO campaigns(id, workspace_id, domain_id, code, title, period_label, system_id, baseline_snapshot_id, scope_json, two_stage, owner_id, owner_name, default_manager_id, default_manager_name, default_resource_owner_id, default_resource_owner_name, cutoff_at, due_at, status, frozen_grant_count, parent_campaign_id, is_supplemental, abort_reason, closed_at, created_at, updated_at, row_version) VALUES
    #|  ('cmp-2027-q1', 'ws-yuanhang', 'erp_core', 'AR-2027-Q1', '远航贸易 2027 Q1 核心 ERP 权限复核', '2027-Q1', 'sys-erp-demo', 'snap-q1-base', '{"systemCode":"ERP-DEMO","riskLevels":["low","medium","high","critical"]}', 1, 1001, '卢燕', 1002, '周明', 1001, '卢燕', '2027-01-10T02:00:00Z', '2027-01-31', 'running', 5, '', 0, '', '', '2027-01-10T09:00:00Z', '2027-01-15T09:00:00Z', 2),
    #|  ('cmp-2027-q2-draft', 'ws-yuanhang', 'erp_core', 'AR-2027-Q2', '远航贸易 2027 Q2 权限复核预演草稿', '2027-Q2', 'sys-erp-demo', 'snap-q1-base', '{"systemCode":"ERP-DEMO","riskLevels":["medium","high","critical"]}', 1, 1001, '卢燕', 1002, '周明', 1001, '卢燕', '2027-04-01T00:00:00Z', '2027-04-30', 'draft', 0, '', 0, '', '', '2027-01-14T10:00:00Z', '2027-01-14T10:00:00Z', 1);
    #|
    #|INSERT INTO campaign_snapshots(campaign_id, snapshot_id, role, attached_at) VALUES
    #|  ('cmp-2027-q1', 'snap-q1-base', 'baseline', '2027-01-10T09:00:00Z'),
    #|  ('cmp-2027-q2-draft', 'snap-q1-base', 'baseline', '2027-01-14T10:00:00Z');
    #|
    #|INSERT INTO review_items(id, workspace_id, domain_id, campaign_id, grant_id, effective_key, grant_paths_json, principal_id, entitlement_id, stage, reviewer_id, reviewer_name, substitute_reviewer_id, substitute_reviewer_name, routing_status, status, final_decision, target_permission, valid_until, exception_status, exception_supplement_created, stage1_decision, stage1_decider_id, stage1_decider_name, stage1_reason, stage2_decision, stage2_decider_id, stage2_decider_name, stage2_reason, is_high_risk, created_at, updated_at, row_version) VALUES
    #|  ('ri-q1-chenlin', 'ws-yuanhang', 'erp_core', 'cmp-2027-q1', 'sg-q1-chenlin', 'sys-erp-demo::pr-chenlin::ent-po-read', '["direct:采购专员岗位"]', 'pr-chenlin', 'ent-po-read', 'manager', 1002, '周明', 0, '', 'ready', 'decided', 'retain', '', '', '', 0, 'retain', 1002, '周明', '在岗采购专员日常订单核对必需权限', '', 0, '', '', 0, '2027-01-10T09:00:00Z', '2027-01-12T10:15:00Z', 2),
    #|  ('ri-q1-gufeng', 'ws-yuanhang', 'erp_core', 'cmp-2027-q1', 'sg-q1-gufeng-p1', 'sys-erp-demo::pr-gufeng::ent-export-sens', '["group:采购组","group:历史导出组"]', 'pr-gufeng', 'ent-export-sens', 'resource_owner', 1002, '周明', 0, '', 'ready', 'decided', 'revoke', '', '', '', 0, 'revoke', 1002, '周明', '员工已于 2026-12-31 离职，须彻底撤销两条继承路径导出权限', 'revoke', 1001, '卢燕', '确认高敏导出权限两条组继承路径均需清理', 1, '2027-01-10T09:00:00Z', '2027-01-12T11:30:00Z', 3),
    #|  ('ri-q1-bailan', 'ws-yuanhang', 'erp_core', 'cmp-2027-q1', 'sg-q1-bailan', 'sys-erp-demo::pr-bailan::ent-vendor-read', '["direct:外部顾问项目授权"]', 'pr-bailan', 'ent-vendor-read', 'manager', 1002, '周明', 0, '', 'ready', 'decided', 'exception', '', '2027-02-15', 'approved', 0, 'exception', 1002, '周明', '年结供应商对账项目延续至 2027-02-15，限期只读例外', '', 0, '', '', 0, '2027-01-10T09:00:00Z', '2027-01-13T14:20:00Z', 2),
    #|  ('ri-q1-svc', 'ws-yuanhang', 'erp_core', 'cmp-2027-q1', 'sg-q1-svc', 'sys-erp-demo::pr-svc-report::ent-report-read', '["service:定时报表集成"]', 'pr-svc-report', 'ent-report-read', 'manager', 0, '', 0, '', 'needs_owner', 'pending', '', '', '', '', 0, '', 0, '', '', '', 0, '', '', 0, '2027-01-10T09:00:00Z', '2027-01-10T09:00:00Z', 1),
    #|  ('ri-q1-zhouming', 'ws-yuanhang', 'erp_core', 'cmp-2027-q1', 'sg-q1-zhouming', 'sys-erp-demo::pr-zhouming::ent-po-approve', '["role:采购部经理审批组"]', 'pr-zhouming', 'ent-po-approve', 'resource_owner', 1002, '周明', 1001, '卢燕', 'ready', 'pending', '', '', '', '', 0, '', 0, '', '', '', 0, '', '', 1, '2027-01-10T09:00:00Z', '2027-01-10T09:30:00Z', 2);
    #|
    #|INSERT INTO decisions(id, workspace_id, domain_id, item_id, revision_no, stage, decision, target_permission, reason, decider_id, decider_name, valid_until, is_active, invalidated_reason, created_at) VALUES
    #|  ('dec-q1-chenlin-1', 'ws-yuanhang', 'erp_core', 'ri-q1-chenlin', 1, 'manager', 'retain', '', '在岗采购专员日常订单核对必需权限', 1002, '周明', '', 1, '', '2027-01-12T10:15:00Z'),
    #|  ('dec-q1-gufeng-1', 'ws-yuanhang', 'erp_core', 'ri-q1-gufeng', 1, 'manager', 'revoke', '', '员工已于 2026-12-31 离职，须彻底撤销两条继承路径导出权限', 1002, '周明', '', 1, '', '2027-01-12T11:10:00Z'),
    #|  ('dec-q1-gufeng-2', 'ws-yuanhang', 'erp_core', 'ri-q1-gufeng', 2, 'resource_owner', 'revoke', '', '确认高敏导出权限两条组继承路径均需清理', 1001, '卢燕', '', 1, '', '2027-01-12T11:30:00Z'),
    #|  ('dec-q1-bailan-1', 'ws-yuanhang', 'erp_core', 'ri-q1-bailan', 1, 'manager', 'exception', '', '年结供应商对账项目延续至 2027-02-15，限期只读例外', 1002, '周明', '2027-02-15', 1, '', '2027-01-13T14:20:00Z');
    #|
    #|INSERT INTO delegations(id, workspace_id, domain_id, item_id, from_id, from_name, to_id, to_name, reason, created_at) VALUES
    #|  ('del-q1-zhouming', 'ws-yuanhang', 'erp_core', 'ri-q1-zhouming', 1002, '周明', 1001, '卢燕', '严禁部门经理自审本人大额审批权限，由替补负责人卢燕接办复核', '2027-01-10T09:30:00Z');
    #|
    #|INSERT INTO execution_lists(id, workspace_id, domain_id, campaign_id, code, item_count, note, created_by, created_by_name, created_at) VALUES
    #|  ('exl-q1-01', 'ws-yuanhang', 'erp_core', 'cmp-2027-q1', 'EXL-2027-Q1-01', 1, '2027 Q1 首批离职员工高敏导出权限回收清单（含双继承路径）', 1001, '卢燕', '2027-01-12T12:00:00Z');
    #|
    #|INSERT INTO revocation_tasks(id, workspace_id, domain_id, campaign_id, item_id, decision_id, principal_id, entitlement_id, effective_key, action_type, target_permission, required_paths_json, removed_paths_json, executor_id, executor_name, external_ticket, execution_list_id, status, latest_verification_result, created_at, updated_at, row_version) VALUES
    #|  ('rev-q1-gufeng', 'ws-yuanhang', 'erp_core', 'cmp-2027-q1', 'ri-q1-gufeng', 'dec-q1-gufeng-2', 'pr-gufeng', 'ent-export-sens', 'sys-erp-demo::pr-gufeng::ent-export-sens', 'revoke', '', '["group:采购组","group:历史导出组"]', '["group:采购组"]', 1003, '姚森', 'ITSM-2027-0188', 'exl-q1-01', 'dispatched', '', '2027-01-12T12:00:00Z', '2027-01-13T09:40:00Z', 2);
    #|
    #|INSERT INTO execution_attempts(id, workspace_id, domain_id, task_id, executor_id, executor_name, removed_paths_json, result, external_ticket, evidence_file_id, notes, executed_at) VALUES
    #|  ('exa-q1-gufeng-1', 'ws-yuanhang', 'erp_core', 'rev-q1-gufeng', 1003, '姚森', '["group:采购组"]', 'partial', 'ITSM-2027-0188', '', '已先移出「采购组」，「历史导出组」待排查同步脚本后清理', '2027-01-13T09:40:00Z');
    #|
    #|INSERT INTO access_templates(id, workspace_id, domain_id, code, name, kind, created_at, updated_at) VALUES
    #|  ('tpl-snap-csv', 'ws-yuanhang', '*', 'TPL-SNAPSHOT-CSV', '标准权限快照 CSV 导入模板（UTF-8 BOM）', 'snapshot_csv', '2027-01-05T08:00:00Z', '2027-01-05T08:00:00Z'),
    #|  ('tpl-q-review', 'ws-yuanhang', '*', 'TPL-QUARTERLY-REVIEW', '季度双阶段高敏权限复核模板', 'campaign_policy', '2027-01-05T08:00:00Z', '2027-01-05T08:00:00Z');
    #|
    #|INSERT INTO access_template_versions(id, template_id, version_no, content_json, created_by, created_at) VALUES
    #|  ('tplv-snap-1', 'tpl-snap-csv', 1, '{"columns":["source_key","external_account_id","display_name","principal_type","host_user_id","owner_id","owner_name","department","employment_status","account_expires_at","resource_key","permission_key","entitlement_title","risk_level","grant_path","last_active_at","valid_until"],"forbiddenColumns":["password","passwd","secret","token","private_key"]}', 1001, '2027-01-05T08:00:00Z'),
    #|  ('tplv-q-1', 'tpl-q-review', 1, '{"twoStage":true,"highRiskBatchRetain":false,"selfReviewBlocked":true,"requireCompleteSnapshotForVerify":true}', 1001, '2027-01-05T08:00:00Z');
    #|
    #|INSERT INTO audit_events(id, workspace_id, domain_id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at) VALUES
    #|  ('ae-seed-1', 'ws-yuanhang', 'erp_core', 'snapshot', 'snap-q1-base', 1001, '卢燕', 'snapshot.commit', '{}', '{"externalKey":"Q1-BASE","grantCount":6,"terminatedCount":1,"orphanCount":1,"expiringCount":1}', '导入远航贸易 ERP-DEMO 2027 Q1 基准权限快照', 'seed', 'seed-req-1', '2027-01-10T02:05:00Z'),
    #|  ('ae-seed-2', 'ws-yuanhang', 'erp_core', 'campaign', 'cmp-2027-q1', 1001, '卢燕', 'campaign.start', '{"status":"draft"}', '{"status":"running","frozenGrantCount":5}', '启动 2027 Q1 核心 ERP 双阶段权限复核', 'seed', 'seed-req-2', '2027-01-10T09:00:00Z'),
    #|  ('ae-seed-3', 'ws-yuanhang', 'erp_core', 'review_item', 'ri-q1-zhouming', 1001, '卢燕', 'review_item.delegate', '{"reviewerId":1002}', '{"substituteReviewerId":1001}', '自审回避：周明大额审批权限由替补卢燕接办', 'seed', 'seed-req-3', '2027-01-10T09:30:00Z'),
    #|  ('ae-seed-4', 'ws-yuanhang', 'erp_core', 'revocation_task', 'rev-q1-gufeng', 1003, '姚森', 'revocation.dispatch', '{"status":"pending"}', '{"status":"dispatched","externalTicket":"ITSM-2027-0188"}', '领办离职员工顾峰双路径高敏导出撤权任务', 'seed', 'seed-req-4', '2027-01-12T12:05:00Z');
  let _ = now
  exec_sql(self.conn, seed_sql)
}

///|
/// KV & Role Binding & Audit & Idempotency & Outbox helpers
pub fn Store::get_kv(self : Store, key : String, default_val : String) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_kv WHERE key = ?") catch {
    _ => return default_val
  }
  bind_str(stmt, 1, key)
  let mut out = default_val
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
pub fn Store::set_kv(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let id_s = self.get_kv("bot_id", "0")
  let id = @string.parse_int(id_s) catch { _ => 0 }
  let name = self.get_kv("bot_name", DEFAULT_BOT_NAME)
  let token = self.get_kv("bot_token", "")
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
  let cur = self.get_kv("known_admins", "")
  let ids = @plugin_kit.parse_admin_ids(cur)
  if !ids.contains(userid) {
    ids.push(userid)
    let parts = ids.map(fn(x) { x.to_string() })
    self.set_kv("known_admins", parts.join(","))
  }
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  @plugin_kit.parse_admin_ids(self.get_kv("known_admins", ""))
}

///|
pub fn Store::get_user_role_bindings(
  self : Store,
  userid : Int32,
) -> Array[RoleBinding] {
  let out : Array[RoleBinding] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, userid, nickname, role, active, created_at, updated_at FROM role_bindings WHERE workspace_id = ? AND userid = ?",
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
        updated_at: col_str(stmt, 8),
      })
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_role_bindings(self : Store) -> Array[RoleBinding] {
  let out : Array[RoleBinding] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, workspace_id, domain_id, userid, nickname, role, active, created_at, updated_at FROM role_bindings WHERE workspace_id = ? ORDER BY userid ASC, role ASC",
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
        updated_at: col_str(stmt, 8),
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
) -> RoleBinding raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let id = self.next_id("rb")
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO role_bindings(id, workspace_id, domain_id, userid, nickname, role, active, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(workspace_id, domain_id, userid, role) DO UPDATE SET nickname = excluded.nickname, active = excluded.active, updated_at = excluded.updated_at",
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
  {
    id,
    workspace_id: DEFAULT_WORKSPACE_ID,
    domain_id,
    userid,
    nickname,
    role,
    active,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::append_audit(
  self : Store,
  domain_id : String,
  entity_type : String,
  entity_id : String,
  actor : AuthUser,
  action : String,
  before_json : String,
  after_json : String,
  reason : String,
  req_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let id = self.next_id("ae")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events(id, workspace_id, domain_id, entity_type, entity_id, actor_id, actor_name, action, before_json, after_json, reason, source, request_id, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, actor.workspace_id)
  bind_str(stmt, 3, domain_id)
  bind_str(stmt, 4, entity_type)
  bind_str(stmt, 5, entity_id)
  bind_int(stmt, 6, actor.userid)
  bind_str(stmt, 7, actor.nickname)
  bind_str(stmt, 8, action)
  bind_str(stmt, 9, before_json)
  bind_str(stmt, 10, after_json)
  bind_str(stmt, 11, reason)
  bind_str(stmt, 12, if actor.is_ai_agent { "ai" } else { "api" })
  bind_str(stmt, 13, req_id)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::enqueue_outbox(
  self : Store,
  domain_id : String,
  dedup_key : String,
  target_userid : Int32,
  title : String,
  body : String,
  link_query : String,
) -> Unit {
  if target_userid <= 0 {
    return
  }
  let now = @plugin_kit.now_iso()
  let id = self.next_id("obx")
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO outbox(id, workspace_id, domain_id, dedup_key, target_userid, title, body, link_query, status, attempts, last_error, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, '', ?, ?)",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, domain_id)
  bind_str(stmt, 4, dedup_key)
  bind_int(stmt, 5, target_userid)
  bind_str(stmt, 6, title)
  bind_str(stmt, 7, body)
  bind_str(stmt, 8, link_query)
  bind_str(stmt, 9, now)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt) catch { _ => () }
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
    "SELECT id, workspace_id, domain_id, dedup_key, target_userid, title, body, link_query, status, attempts, last_error, created_at FROM outbox WHERE status = ? AND attempts < 5 ORDER BY created_at ASC LIMIT ?",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, status)
  bind_int(stmt, 2, limit)
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        workspace_id: col_str(stmt, 1),
        domain_id: col_str(stmt, 2),
        dedup_key: col_str(stmt, 3),
        target_userid: col_int(stmt, 4),
        title: col_str(stmt, 5),
        body: col_str(stmt, 6),
        link_query: col_str(stmt, 7),
        status: col_str(stmt, 8),
        attempts: col_int(stmt, 9),
        last_error: col_str(stmt, 10),
        created_at: col_str(stmt, 11),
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
  err_msg : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE outbox SET status = ?, attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, status)
  bind_str(stmt, 2, err_msg)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, id)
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
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  match found {
    None => None
    Some((saved_hash, code, resp)) => {
      if saved_hash != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_PAYLOAD_MISMATCH",
          "相同 Idempotency-Key 使用了不同的请求载荷",
        )
      }
      Some((code, resp))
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
  let id = self.next_id("idem")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys(id, idem_key, route, actor_id, payload_hash, status_code, response_json, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, idem_key)
  bind_str(stmt, 3, route)
  bind_int(stmt, 4, actor_id)
  bind_str(stmt, 5, payload_hash)
  bind_int(stmt, 6, status_code)
  bind_str(stmt, 7, response_json)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::pending_badge_count(self : Store) -> Int32 {
  let ri = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM review_items WHERE status IN ('pending','conflict','reopened')",
  ) catch {
    _ => 0L
  }
  let rv = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM revocation_tasks WHERE status IN ('pending','dispatched','reported_done','failed')",
  ) catch {
    _ => 0L
  }
  (ri + rv).to_int()
}

///|
pub fn Store::cleanup_expired_exports(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE export_runs SET status = 'expired', content_text = '' WHERE status = 'ready' AND expires_at < ?",
  )
  bind_str(stmt, 1, now)
  step_and_finalize(stmt)
}
