///|
/// SQLite WAL persistence layer, full C3 + §4.③ schema initialization,
/// idempotency & audit helpers, and Chinese demo seed data ("宁舟家居外贸").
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
fn Store::with_tx(
  self : Store,
  body : () -> Unit raise @plugin_kit.ApiFail,
) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    body()
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  exec_sql(self.conn, "COMMIT")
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
    let cnt = query_single_int(conn, "SELECT COUNT(1) FROM sample_requests")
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
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  user_id INTEGER NOT NULL,
      #|  role TEXT NOT NULL CHECK(role IN ('admin','sales','engineer','custodian','approver','address_viewer','viewer')),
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
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  scope TEXT NOT NULL,
      #|  idem_key TEXT NOT NULL,
      #|  payload_digest TEXT NOT NULL,
      #|  status_code INTEGER NOT NULL DEFAULT 200,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(workspace_id, domain_id, scope, idem_key)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS jobs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  kind TEXT NOT NULL,
      #|  dedupe_key TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed')),
      #|  lease_until TEXT NOT NULL DEFAULT '',
      #|  attempts INTEGER NOT NULL DEFAULT 0,
      #|  payload_json TEXT NOT NULL DEFAULT '{}',
      #|  result_json TEXT NOT NULL DEFAULT '{}',
      #|  error_message TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(workspace_id, domain_id, status, updated_at);
      #|
      #|CREATE TABLE IF NOT EXISTS outbox (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  dedupe_key TEXT NOT NULL,
      #|  topic TEXT NOT NULL,
      #|  payload_json TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('pending','delivered','failed','verify_pending')) DEFAULT 'pending',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  storage_key TEXT NOT NULL UNIQUE,
      #|  original_name TEXT NOT NULL,
      #|  mime_type TEXT NOT NULL,
      #|  size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0),
      #|  sha256_hex TEXT NOT NULL,
      #|  uploaded_by INTEGER NOT NULL,
      #|  classification TEXT NOT NULL DEFAULT 'standard',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS file_refs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  file_id TEXT NOT NULL REFERENCES files(id),
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  role TEXT NOT NULL DEFAULT 'attachment',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS import_runs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  kind TEXT NOT NULL,
      #|  source_filename TEXT NOT NULL DEFAULT '',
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
      #|
      #|CREATE TABLE IF NOT EXISTS import_rows (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  import_run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
      #|  row_no INTEGER NOT NULL,
      #|  source_key TEXT NOT NULL DEFAULT '',
      #|  raw_json TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('valid','error','committed','skipped')),
      #|  error_msg TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS export_runs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  kind TEXT NOT NULL,
      #|  filter_json TEXT NOT NULL DEFAULT '{}',
      #|  status TEXT NOT NULL CHECK(status IN ('ready','expired')),
      #|  content_text TEXT NOT NULL DEFAULT '',
      #|  row_count INTEGER NOT NULL DEFAULT 0,
      #|  created_by INTEGER NOT NULL,
      #|  expires_at TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS task_links (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  host_task_id INTEGER NOT NULL,
      #|  task_title TEXT NOT NULL,
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS retention_holds (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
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
      #|CREATE TABLE IF NOT EXISTS settings (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  key TEXT NOT NULL,
      #|  value_json TEXT NOT NULL,
      #|  updated_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, key)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS templates (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  kind TEXT NOT NULL,
      #|  active_version_no INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS template_versions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
      #|  version_no INTEGER NOT NULL,
      #|  schema_json TEXT NOT NULL,
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, template_id, version_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_locations (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  code TEXT NOT NULL,
      #|  cabinet TEXT NOT NULL,
      #|  shelf TEXT NOT NULL,
      #|  zone_type TEXT NOT NULL DEFAULT 'general' CHECK(zone_type IN ('general','golden','quarantine')),
      #|  capacity INTEGER NOT NULL DEFAULT 50 CHECK(capacity > 0),
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_requests (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  code TEXT NOT NULL,
      #|  title TEXT NOT NULL,
      #|  customer_ref TEXT NOT NULL,
      #|  customer_name TEXT NOT NULL,
      #|  product_ref TEXT NOT NULL,
      #|  product_name TEXT NOT NULL,
      #|  purpose TEXT NOT NULL DEFAULT 'pre_production',
      #|  owner_id INTEGER NOT NULL,
      #|  owner_name TEXT NOT NULL,
      #|  requested_on TEXT NOT NULL,
      #|  target_on TEXT NOT NULL,
      #|  target_qty INTEGER NOT NULL DEFAULT 1 CHECK(target_qty > 0),
      #|  internal_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK(internal_cost_minor >= 0),
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  status TEXT NOT NULL CHECK(status IN ('draft','clarifying','approved','sampling','customer_review','confirmed','closed','cancelled')),
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_req_status ON sample_requests(workspace_id, domain_id, status, target_on);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_spec_versions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  request_id TEXT NOT NULL REFERENCES sample_requests(id),
      #|  revision_no INTEGER NOT NULL CHECK(revision_no >= 1),
      #|  rev_label TEXT NOT NULL,
      #|  dimensions TEXT NOT NULL DEFAULT '',
      #|  material TEXT NOT NULL DEFAULT '',
      #|  color TEXT NOT NULL DEFAULT '',
      #|  tolerance TEXT NOT NULL DEFAULT '',
      #|  spec_json TEXT NOT NULL DEFAULT '{}',
      #|  diff_summary TEXT NOT NULL DEFAULT '',
      #|  change_reason TEXT NOT NULL DEFAULT '',
      #|  reference_manifest TEXT NOT NULL DEFAULT '[]',
      #|  digest_sha256 TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('draft','frozen','superseded')),
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  approved_by_name TEXT NOT NULL DEFAULT '',
      #|  approved_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, request_id, revision_no)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_spec_req ON sample_spec_versions(workspace_id, domain_id, request_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_builds (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  spec_version_id TEXT NOT NULL REFERENCES sample_spec_versions(id),
      #|  round_no INTEGER NOT NULL DEFAULT 1 CHECK(round_no >= 1),
      #|  source_type TEXT NOT NULL CHECK(source_type IN ('in_house','external_factory')),
      #|  source_ref TEXT NOT NULL DEFAULT '',
      #|  factory_name TEXT NOT NULL DEFAULT '',
      #|  planned_qty INTEGER NOT NULL CHECK(planned_qty > 0),
      #|  expected_on TEXT NOT NULL,
      #|  cost_estimate_minor INTEGER NOT NULL DEFAULT 0 CHECK(cost_estimate_minor >= 0),
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK(progress_pct >= 0 AND progress_pct <= 100),
      #|  delay_reason TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('planned','working','received','accepted','returned_for_rework')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_builds_spec ON sample_builds(workspace_id, domain_id, spec_version_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_receipts (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  build_id TEXT NOT NULL REFERENCES sample_builds(id),
      #|  received_qty INTEGER NOT NULL CHECK(received_qty >= 0),
      #|  accepted_qty INTEGER NOT NULL CHECK(accepted_qty >= 0),
      #|  rejected_qty INTEGER NOT NULL CHECK(rejected_qty >= 0),
      #|  rejected_note TEXT NOT NULL DEFAULT '',
      #|  evidence_ref TEXT NOT NULL DEFAULT '',
      #|  measured_json TEXT NOT NULL DEFAULT '{}',
      #|  inspected_by INTEGER NOT NULL,
      #|  inspected_by_name TEXT NOT NULL DEFAULT '',
      #|  inspected_at TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  CHECK(received_qty = accepted_qty + rejected_qty)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_units (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  unit_code TEXT NOT NULL,
      #|  spec_version_id TEXT NOT NULL REFERENCES sample_spec_versions(id),
      #|  receipt_id TEXT NOT NULL REFERENCES sample_receipts(id),
      #|  custody_status TEXT NOT NULL CHECK(custody_status IN (
      #|    'available','reserved','quarantine','sealed',
      #|    'on_loan','in_transit','at_customer','return_in_transit',
      #|    'customer_retained','scrapped','lost'
      #|  )),
      #|  location_id TEXT NOT NULL DEFAULT '' REFERENCES sample_locations(id),
      #|  current_holder_id INTEGER NOT NULL DEFAULT 0,
      #|  current_holder_name TEXT NOT NULL DEFAULT '',
      #|  condition TEXT NOT NULL DEFAULT 'good' CHECK(condition IN ('good','minor_wear','damaged','unusable')),
      #|  sealed INTEGER NOT NULL DEFAULT 0 CHECK(sealed IN (0, 1)),
      #|  measured_json TEXT NOT NULL DEFAULT '{}',
      #|  photo_file_id TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, unit_code)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_units_status ON sample_units(workspace_id, domain_id, custody_status, spec_version_id);
      #|
      #|CREATE TABLE IF NOT EXISTS unit_claims (
      #|  unit_id TEXT PRIMARY KEY REFERENCES sample_units(id),
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  claim_type TEXT NOT NULL CHECK(claim_type IN ('shipment','loan')),
      #|  claim_id TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS custody_events (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  unit_id TEXT NOT NULL REFERENCES sample_units(id),
      #|  event_key TEXT NOT NULL,
      #|  from_state TEXT NOT NULL,
      #|  to_state TEXT NOT NULL,
      #|  from_holder TEXT NOT NULL DEFAULT '',
      #|  to_holder TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  actor_id INTEGER NOT NULL,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(workspace_id, domain_id, event_key)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_custody_unit ON custody_events(workspace_id, domain_id, unit_id, created_at);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_shipments (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  code TEXT NOT NULL,
      #|  request_id TEXT NOT NULL REFERENCES sample_requests(id),
      #|  spec_version_id TEXT NOT NULL REFERENCES sample_spec_versions(id),
      #|  customer_ref TEXT NOT NULL,
      #|  customer_name TEXT NOT NULL,
      #|  address_ref TEXT NOT NULL DEFAULT '',
      #|  recipient_name TEXT NOT NULL DEFAULT '',
      #|  recipient_phone_masked TEXT NOT NULL DEFAULT '',
      #|  shipping_address TEXT NOT NULL DEFAULT '',
      #|  carrier TEXT NOT NULL DEFAULT '',
      #|  tracking_no TEXT NOT NULL DEFAULT '',
      #|  freight_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK(freight_cost_minor >= 0),
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  dispatched_at TEXT NOT NULL DEFAULT '',
      #|  delivered_at TEXT NOT NULL DEFAULT '',
      #|  physical_received_at TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('reserved','in_transit','delivered','received_by_customer','lost','cancelled')),
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_ship_status ON sample_shipments(workspace_id, domain_id, status, updated_at);
      #|
      #|CREATE TABLE IF NOT EXISTS shipment_items (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  shipment_id TEXT NOT NULL REFERENCES sample_shipments(id),
      #|  unit_id TEXT NOT NULL REFERENCES sample_units(id),
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(shipment_id, unit_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS tracking_events (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  shipment_id TEXT NOT NULL REFERENCES sample_shipments(id),
      #|  source_key TEXT NOT NULL,
      #|  occurred_at TEXT NOT NULL,
      #|  location TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('picked_up','in_transit','customs','out_for_delivery','delivered','exception')),
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(workspace_id, domain_id, shipment_id, source_key)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS customer_confirmations (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  spec_version_id TEXT NOT NULL REFERENCES sample_spec_versions(id),
      #|  shipment_id TEXT NOT NULL DEFAULT '',
      #|  grant_id TEXT NOT NULL DEFAULT '',
      #|  result TEXT NOT NULL CHECK(result IN ('accepted','accepted_with_conditions','rejected')),
      #|  conditions TEXT NOT NULL DEFAULT '',
      #|  comments TEXT NOT NULL DEFAULT '',
      #|  evidence_ref TEXT NOT NULL DEFAULT '',
      #|  spec_digest TEXT NOT NULL,
      #|  confirmed_by TEXT NOT NULL,
      #|  confirmed_at TEXT NOT NULL,
      #|  source TEXT NOT NULL CHECK(source IN ('manual','public_link')),
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_conf_spec ON customer_confirmations(workspace_id, domain_id, spec_version_id, confirmed_at);
      #|
      #|CREATE TABLE IF NOT EXISTS confirmation_grants (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  spec_version_id TEXT NOT NULL REFERENCES sample_spec_versions(id),
      #|  shipment_id TEXT NOT NULL DEFAULT '',
      #|  token_digest TEXT NOT NULL UNIQUE,
      #|  spec_digest TEXT NOT NULL,
      #|  consent_text TEXT NOT NULL,
      #|  allowed_actions TEXT NOT NULL DEFAULT 'accepted,accepted_with_conditions,rejected',
      #|  max_uses INTEGER NOT NULL DEFAULT 1 CHECK(max_uses >= 1),
      #|  use_count INTEGER NOT NULL DEFAULT 0 CHECK(use_count >= 0),
      #|  expires_at TEXT NOT NULL,
      #|  used_at TEXT NOT NULL DEFAULT '',
      #|  revoked_at TEXT NOT NULL DEFAULT '',
      #|  last_payload_digest TEXT NOT NULL DEFAULT '',
      #|  last_confirmation_id TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_grant_spec ON confirmation_grants(workspace_id, domain_id, spec_version_id, revoked_at);
      #|
      #|CREATE TABLE IF NOT EXISTS golden_samples (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  unit_id TEXT NOT NULL REFERENCES sample_units(id),
      #|  spec_version_id TEXT NOT NULL REFERENCES sample_spec_versions(id),
      #|  confirmation_id TEXT NOT NULL REFERENCES customer_confirmations(id),
      #|  seal_no TEXT NOT NULL,
      #|  seal_photo TEXT NOT NULL DEFAULT '',
      #|  custodian_id INTEGER NOT NULL,
      #|  custodian_name TEXT NOT NULL DEFAULT '',
      #|  usable_scope TEXT NOT NULL DEFAULT '大货生产对色与质检基准',
      #|  retain_until TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('sealed','unseal_requested','unsealed','replaced')),
      #|  replaces_id TEXT NOT NULL DEFAULT '',
      #|  unseal_requested_by INTEGER NOT NULL DEFAULT 0,
      #|  unseal_requested_by_name TEXT NOT NULL DEFAULT '',
      #|  unseal_purpose TEXT NOT NULL DEFAULT '',
      #|  unseal_target_state TEXT NOT NULL DEFAULT '',
      #|  unseal_reviewed_by INTEGER NOT NULL DEFAULT 0,
      #|  unseal_reviewed_by_name TEXT NOT NULL DEFAULT '',
      #|  unseal_reviewed_at TEXT NOT NULL DEFAULT '',
      #|  unseal_decision TEXT NOT NULL DEFAULT '',
      #|  unseal_note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, seal_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_loans (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  code TEXT NOT NULL,
      #|  borrower_id INTEGER NOT NULL,
      #|  borrower_name TEXT NOT NULL,
      #|  custodian_id INTEGER NOT NULL,
      #|  custodian_name TEXT NOT NULL DEFAULT '',
      #|  due_on TEXT NOT NULL,
      #|  purpose TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('active','partially_returned','returned','overdue')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_loans_status ON sample_loans(workspace_id, domain_id, status, due_on);
      #|
      #|CREATE TABLE IF NOT EXISTS loan_units (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  loan_id TEXT NOT NULL REFERENCES sample_loans(id),
      #|  unit_id TEXT NOT NULL REFERENCES sample_units(id),
      #|  returned_at TEXT NOT NULL DEFAULT '',
      #|  condition_after TEXT NOT NULL DEFAULT '' CHECK(condition_after IN ('','good','damaged','consumed','lost')),
      #|  return_notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(loan_id, unit_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_dispositions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  unit_id TEXT NOT NULL REFERENCES sample_units(id),
      #|  type TEXT NOT NULL CHECK(type IN ('scrap','customer_retain','loss','repair_release','loss_recovery')),
      #|  reason TEXT NOT NULL,
      #|  evidence_ref TEXT NOT NULL DEFAULT '',
      #|  requested_by INTEGER NOT NULL,
      #|  requested_by_name TEXT NOT NULL DEFAULT '',
      #|  approver_id INTEGER NOT NULL DEFAULT 0,
      #|  approver_name TEXT NOT NULL DEFAULT '',
      #|  decision TEXT NOT NULL DEFAULT '',
      #|  decision_note TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_disp_status ON sample_dispositions(workspace_id, domain_id, status, updated_at);
      #|
      #|CREATE TABLE IF NOT EXISTS sample_inventory_counts (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'samples',
      #|  code TEXT NOT NULL,
      #|  location_id TEXT NOT NULL DEFAULT '',
      #|  cutoff_at TEXT NOT NULL,
      #|  expected_units_json TEXT NOT NULL DEFAULT '[]',
      #|  counted_units_json TEXT NOT NULL DEFAULT '[]',
      #|  missing_units_json TEXT NOT NULL DEFAULT '[]',
      #|  surplus_units_json TEXT NOT NULL DEFAULT '[]',
      #|  manifest_json TEXT NOT NULL DEFAULT '{}',
      #|  status TEXT NOT NULL CHECK(status IN ('balanced','discrepancy_pending','reconciled')),
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  counted_by INTEGER NOT NULL,
      #|  counted_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
    ),
  )
}

///|
fn Store::record_audit(
  self : Store,
  actor_id : Int32,
  actor_name : String,
  action : String,
  entity_type : String,
  entity_id : String,
  before_version~ : Int32 = 0,
  after_version~ : Int32 = 1,
  reason~ : String = "",
  source~ : String = "ui",
  request_id~ : String = "",
  detail~ : Json = Json::object(Map([])),
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events (id, workspace_id, domain_id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, detail_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 4, actor_id)
  bind_str(stmt, 5, actor_name)
  bind_str(stmt, 6, action)
  bind_str(stmt, 7, entity_type)
  bind_str(stmt, 8, entity_id)
  bind_int(stmt, 9, before_version)
  bind_int(stmt, 10, after_version)
  bind_str(stmt, 11, reason)
  bind_str(stmt, 12, source)
  bind_str(stmt, 13, request_id)
  bind_str(stmt, 14, detail.stringify())
  bind_str(stmt, 15, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::record_custody_event(
  self : Store,
  unit_id : String,
  event_key : String,
  from_state : String,
  to_state : String,
  from_holder : String,
  to_holder : String,
  reason : String,
  actor_id : Int32,
  actor_name : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO custody_events (id, workspace_id, domain_id, unit_id, event_key, from_state, to_state, from_holder, to_holder, reason, actor_id, actor_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, next_id("cev"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, unit_id)
  bind_str(stmt, 5, event_key)
  bind_str(stmt, 6, from_state)
  bind_str(stmt, 7, to_state)
  bind_str(stmt, 8, from_holder)
  bind_str(stmt, 9, to_holder)
  bind_str(stmt, 10, reason)
  bind_int(stmt, 11, actor_id)
  bind_str(stmt, 12, actor_name)
  bind_str(stmt, 13, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::check_idempotency(
  self : Store,
  scope : String,
  idem_key : String,
  payload_digest : String,
) -> Json? raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_digest, response_json FROM idempotency_keys WHERE workspace_id = ? AND domain_id = ? AND scope = ? AND idem_key = ?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, scope)
  bind_str(stmt, 4, idem_key)
  let mut found = false
  let mut stored_digest = ""
  let mut stored_resp = ""
  if step_row(stmt) {
    found = true
    stored_digest = col_str(stmt, 0)
    stored_resp = col_str(stmt, 1)
  }
  stmt.finalize() catch { _ => () }
  if !found {
    return None
  }
  if stored_digest != payload_digest {
    raise @plugin_kit.Conflict(
      "IDEMPOTENCY_PAYLOAD_MISMATCH",
      "相同 Idempotency-Key 携带了不同请求载荷，已拒绝提交",
    )
  }
  Some(parse_json_or_empty_obj(stored_resp))
}

///|
fn Store::save_idempotency(
  self : Store,
  scope : String,
  idem_key : String,
  payload_digest : String,
  status_code : Int32,
  resp : Json,
) -> Unit raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (id, workspace_id, domain_id, scope, idem_key, payload_digest, status_code, response_json, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, next_id("idem"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, scope)
  bind_str(stmt, 5, idem_key)
  bind_str(stmt, 6, payload_digest)
  bind_int(stmt, 7, status_code)
  bind_str(stmt, 8, resp.stringify())
  bind_str(stmt, 9, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::seed_demo_data(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let t0 = "2027-03-01T09:00:00Z"
  let t1 = "2027-03-05T10:30:00Z"
  let t2 = "2027-03-08T14:20:00Z"
  let t3 = "2027-03-10T11:00:00Z"
  let t4 = "2027-03-14T16:15:00Z"
  let t5 = "2027-03-18T10:00:00Z"
  let t6 = "2027-03-22T15:40:00Z"

  // Spec digests
  let spec_a_json = "{\"dimensions\":\"30×20×15cm\",\"material\":\"600D牛津布 + 2.0mm灰板\",\"color\":\"灰色\",\"tolerance\":\"±3mm\",\"lining\":\"普通无纺布\"}"
  let spec_a_refs = "[{\"name\":\"SP-2027-021-RevA-图纸.pdf\",\"sha256\":\"demo_rev_a_001\"}]"
  let digest_a = compute_spec_digest(
    "req_sp2027_021",
    1,
    "A",
    "30×20×15cm",
    "600D牛津布 + 2.0mm灰板",
    "灰色",
    "±3mm",
    spec_a_json,
    spec_a_refs,
  )

  let spec_b_json = "{\"dimensions\":\"30×20×15cm\",\"material\":\"600D牛津布 + 2.5mm加厚灰板\",\"color\":\"松绿色\",\"tolerance\":\"±2mm\",\"lining\":\"防潮无纺布内衬\"}"
  let spec_b_refs = "[{\"name\":\"SP-2027-021-RevB-改版图纸.pdf\",\"sha256\":\"demo_rev_b_002\"},{\"name\":\"松绿色卡Pantone-5545C.png\",\"sha256\":\"demo_rev_b_color\"}]"
  let digest_b = compute_spec_digest(
    "req_sp2027_021",
    2,
    "B",
    "30×20×15cm",
    "600D牛津布 + 2.5mm加厚灰板",
    "松绿色",
    "±2mm",
    spec_b_json,
    spec_b_refs,
  )

  let spec_c_json = "{\"dimensions\":\"Ø7.2×22.5cm (500ml)\",\"material\":\"316不锈钢内胆 + 304外壳\",\"color\":\"哑光雾蓝\",\"tolerance\":\"±1mm\",\"lid\":\"食品级PP弹跳盖\"}"
  let spec_c_refs = "[{\"name\":\"SP-2027-024-RevA-3D图.pdf\",\"sha256\":\"demo_24_a_001\"}]"
  let digest_24a = compute_spec_digest(
    "req_sp2027_024",
    1,
    "A",
    "Ø7.2×22.5cm (500ml)",
    "316不锈钢内胆 + 304外壳",
    "哑光雾蓝",
    "±1mm",
    spec_c_json,
    spec_c_refs,
  )

  self.with_tx(fn() {
    // 1. Default settings (public confirmation default OFF globally unless explicit grant created)
    let st_s = prepare_stmt(
      self.conn,
      "INSERT INTO settings (id, workspace_id, domain_id, key, value_json, updated_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)",
    )
    bind_str(st_s, 1, "set_org")
    bind_str(st_s, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_s, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_s, 4, "organization")
    bind_str(
      st_s,
      5,
      "{\"org_name\":\"宁舟家居外贸\",\"default_currency\":\"CNY\",\"default_grant_ttl_hours\":72,\"allow_public_confirmation_grants\":true,\"public_link_default_enabled\":false,\"max_upload_mb\":20,\"workspace_quota_mb\":2048}",
    )
    bind_int(st_s, 6, 1004)
    bind_str(st_s, 7, t0)
    bind_str(st_s, 8, t0)
    step_and_finalize(st_s)

    // 2. Locations
    let locs : Array[(String, String, String, String, String, Int32, String)] = [
      (
        "loc_cab_a1",
        "CAB-A1",
        "A区样品柜",
        "1层·金样专柜",
        "golden",
        40,
        "双锁恒温金样留存柜（保管人：罗洁）",
      ),
      (
        "loc_cab_b2",
        "CAB-B2",
        "B区样品柜",
        "2层·常规周转",
        "general",
        80,
        "外贸常规打样与借还样品货架",
      ),
      (
        "loc_cab_q1",
        "CAB-Q1",
        "Q区隔离架",
        "1层·异常隔离",
        "quarantine",
        30,
        "拒收/破损/待处置隔离专区（严禁出借）",
      ),
    ]
    for loc in locs {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO sample_locations (id, workspace_id, domain_id, code, cabinet, shelf, zone_type, capacity, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      )
      bind_str(st, 1, loc.0)
      bind_str(st, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st, 3, DEFAULT_DOMAIN_ID)
      bind_str(st, 4, loc.1)
      bind_str(st, 5, loc.2)
      bind_str(st, 6, loc.3)
      bind_str(st, 7, loc.4)
      bind_int(st, 8, loc.5)
      bind_str(st, 9, loc.6)
      bind_str(st, 10, t0)
      bind_str(st, 11, t0)
      step_and_finalize(st)
    }

    // 3. Sample Requests: SP-2027-021 & SP-2027-024
    let st_r1 = prepare_stmt(
      self.conn,
      "INSERT INTO sample_requests (id, workspace_id, domain_id, code, title, customer_ref, customer_name, product_ref, product_name, purpose, owner_id, owner_name, requested_on, target_on, target_qty, internal_cost_minor, currency, status, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_r1, 1, "req_sp2027_021")
    bind_str(st_r1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_r1, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_r1, 4, "SP-2027-021")
    bind_str(st_r1, 5, "折叠收纳盒")
    bind_str(st_r1, 6, "CUST-NA-01")
    bind_str(st_r1, 7, "北岸商贸演示公司")
    bind_str(st_r1, 8, "SKU-BOX-FOLD-01")
    bind_str(st_r1, 9, "折叠收纳盒（家居导出款）")
    bind_str(st_r1, 10, "产前封样")
    bind_int(st_r1, 11, 1001)
    bind_str(st_r1, 12, "梁晴")
    bind_str(st_r1, 13, "2027-03-01")
    bind_str(st_r1, 14, "2027-03-20")
    bind_int(st_r1, 15, 3)
    bind_int64(st_r1, 16, 28000L) // 280.00 CNY internal cost — MUST NEVER leak to public page
    bind_str(st_r1, 17, "CNY")
    bind_str(st_r1, 18, "confirmed")
    bind_str(
      st_r1,
      19,
      "宁舟家居外贸 2027 春季主推款，北岸商贸演示公司定制松绿色加厚板材",
    )
    bind_str(st_r1, 20, t0)
    bind_str(st_r1, 21, t6)
    step_and_finalize(st_r1)

    let st_r2 = prepare_stmt(
      self.conn,
      "INSERT INTO sample_requests (id, workspace_id, domain_id, code, title, customer_ref, customer_name, product_ref, product_name, purpose, owner_id, owner_name, requested_on, target_on, target_qty, internal_cost_minor, currency, status, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_r2, 1, "req_sp2027_024")
    bind_str(st_r2, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_r2, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_r2, 4, "SP-2027-024")
    bind_str(st_r2, 5, "便携保温杯")
    bind_str(st_r2, 6, "CUST-XG-02")
    bind_str(st_r2, 7, "星港礼赠演示公司")
    bind_str(st_r2, 8, "SKU-MUG-500-B")
    bind_str(st_r2, 9, "便携保温杯 500ml 哑光雾蓝")
    bind_str(st_r2, 10, "展会选品与客户寄样")
    bind_int(st_r2, 11, 1001)
    bind_str(st_r2, 12, "梁晴")
    bind_str(st_r2, 13, "2027-03-12")
    bind_str(st_r2, 14, "2027-04-05")
    bind_int(st_r2, 15, 3)
    bind_int64(st_r2, 16, 42000L) // 420.00 CNY internal cost
    bind_str(st_r2, 17, "CNY")
    bind_str(st_r2, 18, "customer_review")
    bind_str(st_r2, 19, "星港礼赠演示公司定制色样，1 件寄样在途，2 件在库可借可寄")
    bind_str(st_r2, 20, t3)
    bind_str(st_r2, 21, t6)
    step_and_finalize(st_r2)

    // 4. Spec Versions: Rev A (superseded) & Rev B (frozen) for SP-2027-021; Rev A (frozen) for SP-2027-024
    let st_va = prepare_stmt(
      self.conn,
      "INSERT INTO sample_spec_versions (id, workspace_id, domain_id, request_id, revision_no, rev_label, dimensions, material, color, tolerance, spec_json, diff_summary, change_reason, reference_manifest, digest_sha256, status, approved_by, approved_by_name, approved_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_va, 1, "spec_021_a")
    bind_str(st_va, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_va, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_va, 4, "req_sp2027_021")
    bind_int(st_va, 5, 1)
    bind_str(st_va, 6, "A")
    bind_str(st_va, 7, "30×20×15cm")
    bind_str(st_va, 8, "600D牛津布 + 2.0mm灰板")
    bind_str(st_va, 9, "灰色")
    bind_str(st_va, 10, "±3mm")
    bind_str(st_va, 11, spec_a_json)
    bind_str(st_va, 12, "初版打样规格")
    bind_str(st_va, 13, "初始客户选品打样")
    bind_str(st_va, 14, spec_a_refs)
    bind_str(st_va, 15, digest_a)
    bind_str(st_va, 16, "superseded")
    bind_int(st_va, 17, 1002)
    bind_str(st_va, 18, "陶野")
    bind_str(st_va, 19, t0)
    bind_str(st_va, 20, t0)
    bind_str(st_va, 21, t1)
    step_and_finalize(st_va)

    let st_vb = prepare_stmt(
      self.conn,
      "INSERT INTO sample_spec_versions (id, workspace_id, domain_id, request_id, revision_no, rev_label, dimensions, material, color, tolerance, spec_json, diff_summary, change_reason, reference_manifest, digest_sha256, status, approved_by, approved_by_name, approved_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_vb, 1, "spec_021_b")
    bind_str(st_vb, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_vb, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_vb, 4, "req_sp2027_021")
    bind_int(st_vb, 5, 2)
    bind_str(st_vb, 6, "B")
    bind_str(st_vb, 7, "30×20×15cm")
    bind_str(st_vb, 8, "600D牛津布 + 2.5mm加厚灰板")
    bind_str(st_vb, 9, "松绿色")
    bind_str(st_vb, 10, "±2mm")
    bind_str(st_vb, 11, spec_b_json)
    bind_str(st_vb, 12, "灰板由 2.0mm 增厚至 2.5mm；外观色由灰色改为松绿色；公差收严至 ±2mm")
    bind_str(st_vb, 13, "响应北岸商贸演示公司 Rev A 有条件意见")
    bind_str(st_vb, 14, spec_b_refs)
    bind_str(st_vb, 15, digest_b)
    bind_str(st_vb, 16, "frozen")
    bind_int(st_vb, 17, 1002)
    bind_str(st_vb, 18, "陶野")
    bind_str(st_vb, 19, t1)
    bind_str(st_vb, 20, t1)
    bind_str(st_vb, 21, t1)
    step_and_finalize(st_vb)

    let st_v24 = prepare_stmt(
      self.conn,
      "INSERT INTO sample_spec_versions (id, workspace_id, domain_id, request_id, revision_no, rev_label, dimensions, material, color, tolerance, spec_json, diff_summary, change_reason, reference_manifest, digest_sha256, status, approved_by, approved_by_name, approved_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_v24, 1, "spec_024_a")
    bind_str(st_v24, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_v24, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_v24, 4, "req_sp2027_024")
    bind_int(st_v24, 5, 1)
    bind_str(st_v24, 6, "A")
    bind_str(st_v24, 7, "Ø7.2×22.5cm (500ml)")
    bind_str(st_v24, 8, "316不锈钢内胆 + 304外壳")
    bind_str(st_v24, 9, "哑光雾蓝")
    bind_str(st_v24, 10, "±1mm")
    bind_str(st_v24, 11, spec_c_json)
    bind_str(st_v24, 12, "初版礼赠款打样规格")
    bind_str(st_v24, 13, "新品开发打样")
    bind_str(st_v24, 14, spec_c_refs)
    bind_str(st_v24, 15, digest_24a)
    bind_str(st_v24, 16, "frozen")
    bind_int(st_v24, 17, 1002)
    bind_str(st_v24, 18, "陶野")
    bind_str(st_v24, 19, t3)
    bind_str(st_v24, 20, t3)
    bind_str(st_v24, 21, t3)
    step_and_finalize(st_v24)

    // 5. Builds & Receipts
    let st_b1 = prepare_stmt(
      self.conn,
      "INSERT INTO sample_builds (id, workspace_id, domain_id, spec_version_id, round_no, source_type, source_ref, factory_name, planned_qty, expected_on, cost_estimate_minor, currency, progress_pct, delay_reason, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_b1, 1, "bld_021_b1")
    bind_str(st_b1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_b1, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_b1, 4, "spec_021_b")
    bind_int(st_b1, 5, 1)
    bind_str(st_b1, 6, "external_factory")
    bind_str(st_b1, 7, "FAC-NB-021-B")
    bind_str(st_b1, 8, "鄞州箱包演示打样厂")
    bind_int(st_b1, 9, 3)
    bind_str(st_b1, 10, "2027-03-08")
    bind_int64(st_b1, 11, 24000L)
    bind_str(st_b1, 12, "CNY")
    bind_int(st_b1, 13, 100)
    bind_str(st_b1, 14, "")
    bind_str(st_b1, 15, "accepted")
    bind_str(st_b1, 16, t1)
    bind_str(st_b1, 17, t2)
    step_and_finalize(st_b1)

    let st_rc1 = prepare_stmt(
      self.conn,
      "INSERT INTO sample_receipts (id, workspace_id, domain_id, build_id, received_qty, accepted_qty, rejected_qty, rejected_note, evidence_ref, measured_json, inspected_by, inspected_by_name, inspected_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_rc1, 1, "rcpt_021_b1")
    bind_str(st_rc1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_rc1, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_rc1, 4, "bld_021_b1")
    bind_int(st_rc1, 5, 3)
    bind_int(st_rc1, 6, 3)
    bind_int(st_rc1, 7, 0)
    bind_str(st_rc1, 8, "")
    bind_str(st_rc1, 9, "EVD-RCPT-021-B-01")
    bind_str(st_rc1, 10, "{\"length_cm\":30.1,\"width_cm\":20.0,\"height_cm\":15.0,\"board_mm\":2.5}")
    bind_int(st_rc1, 11, 1002)
    bind_str(st_rc1, 12, "陶野")
    bind_str(st_rc1, 13, t2)
    bind_str(st_rc1, 14, t2)
    bind_str(st_rc1, 15, t2)
    step_and_finalize(st_rc1)

    let st_b2 = prepare_stmt(
      self.conn,
      "INSERT INTO sample_builds (id, workspace_id, domain_id, spec_version_id, round_no, source_type, source_ref, factory_name, planned_qty, expected_on, cost_estimate_minor, currency, progress_pct, delay_reason, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_b2, 1, "bld_024_a1")
    bind_str(st_b2, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_b2, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_b2, 4, "spec_024_a")
    bind_int(st_b2, 5, 1)
    bind_str(st_b2, 6, "in_house")
    bind_str(st_b2, 7, "IH-2027-024")
    bind_str(st_b2, 8, "宁舟内部研发样品间")
    bind_int(st_b2, 9, 4)
    bind_str(st_b2, 10, "2027-03-14")
    bind_int64(st_b2, 11, 36000L)
    bind_str(st_b2, 12, "CNY")
    bind_int(st_b2, 13, 100)
    bind_str(st_b2, 14, "")
    bind_str(st_b2, 15, "accepted")
    bind_str(st_b2, 16, t3)
    bind_str(st_b2, 17, t4)
    step_and_finalize(st_b2)

    let st_rc2 = prepare_stmt(
      self.conn,
      "INSERT INTO sample_receipts (id, workspace_id, domain_id, build_id, received_qty, accepted_qty, rejected_qty, rejected_note, evidence_ref, measured_json, inspected_by, inspected_by_name, inspected_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_rc2, 1, "rcpt_024_a1")
    bind_str(st_rc2, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_rc2, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_rc2, 4, "bld_024_a1")
    bind_int(st_rc2, 5, 4)
    bind_int(st_rc2, 6, 3)
    bind_int(st_rc2, 7, 1)
    bind_str(st_rc2, 8, "1 件喷涂哑光面有划痕，已拒收隔离，不生成可借实物码")
    bind_str(st_rc2, 9, "EVD-RCPT-024-A-01")
    bind_str(st_rc2, 10, "{\"height_cm\":22.5,\"diameter_cm\":7.2,\"capacity_ml\":500}")
    bind_int(st_rc2, 11, 1002)
    bind_str(st_rc2, 12, "陶野")
    bind_str(st_rc2, 13, t4)
    bind_str(st_rc2, 14, t4)
    bind_str(st_rc2, 15, t4)
    step_and_finalize(st_rc2)

    // 6. Physical Units:
    // SP021-B-01 (sealed golden sample), SP021-B-02 (customer_retained), SP021-B-03 (quarantine, damaged after photo loan)
    // SP024-A-01 (available), SP024-A-02 (available), SP024-A-03 (in_transit)
    let units : Array[(String, String, String, String, String, String, Int32, String, String, Int32, String)] = [
      (
        "unit_sp021_b01",
        "SP021-B-01",
        "spec_021_b",
        "rcpt_021_b1",
        "sealed",
        "loc_cab_a1",
        1003,
        "罗洁",
        "good",
        1,
        "北岸商贸无条件确认后封存金样（GS-2027-001）",
      ),
      (
        "unit_sp021_b02",
        "SP021-B-02",
        "spec_021_b",
        "rcpt_021_b1",
        "customer_retained",
        "loc_cab_b2",
        0,
        "北岸商贸演示公司",
        "good",
        0,
        "寄送北岸商贸演示公司实收并批准留样备查",
      ),
      (
        "unit_sp021_b03",
        "SP021-B-03",
        "spec_021_b",
        "rcpt_021_b1",
        "quarantine",
        "loc_cab_q1",
        1003,
        "罗洁",
        "damaged",
        0,
        "借给摄影同事沈默拍摄后归还发现边角灰板折损，已隔离待审批报废",
      ),
      (
        "unit_sp024_a01",
        "SP024-A-01",
        "spec_024_a",
        "rcpt_024_a1",
        "available",
        "loc_cab_b2",
        1003,
        "罗洁",
        "good",
        0,
        "在库可用，可寄样或内部借阅",
      ),
      (
        "unit_sp024_a02",
        "SP024-A-02",
        "spec_024_a",
        "rcpt_024_a1",
        "available",
        "loc_cab_b2",
        1003,
        "罗洁",
        "good",
        0,
        "在库可用，可寄样或内部借阅",
      ),
      (
        "unit_sp024_a03",
        "SP024-A-03",
        "spec_024_a",
        "rcpt_024_a1",
        "in_transit",
        "loc_cab_b2",
        0,
        "星港礼赠演示公司",
        "good",
        0,
        "已通过 SHP-2027-024-01 发运在途",
      ),
    ]
    for u in units {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO sample_units (id, workspace_id, domain_id, unit_code, spec_version_id, receipt_id, custody_status, location_id, current_holder_id, current_holder_name, condition, sealed, measured_json, photo_file_id, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      bind_str(st, 1, u.0)
      bind_str(st, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st, 3, DEFAULT_DOMAIN_ID)
      bind_str(st, 4, u.1)
      bind_str(st, 5, u.2)
      bind_str(st, 6, u.3)
      bind_str(st, 7, u.4)
      bind_str(st, 8, u.5)
      bind_int(st, 9, u.6)
      bind_str(st, 10, u.7)
      bind_str(st, 11, u.8)
      bind_int(st, 12, u.9)
      bind_str(st, 13, "{}")
      bind_str(st, 14, "")
      bind_str(st, 15, u.10)
      bind_str(st, 16, t2)
      bind_str(st, 17, t6)
      step_and_finalize(st)
    }

    // 7. Shipments & Active Claim for SP024-A-03
    let st_sh1 = prepare_stmt(
      self.conn,
      "INSERT INTO sample_shipments (id, workspace_id, domain_id, code, request_id, spec_version_id, customer_ref, customer_name, address_ref, recipient_name, recipient_phone_masked, shipping_address, carrier, tracking_no, freight_cost_minor, currency, dispatched_at, delivered_at, physical_received_at, status, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_sh1, 1, "shp_021_01")
    bind_str(st_sh1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_sh1, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_sh1, 4, "SHP-2027-021-01")
    bind_str(st_sh1, 5, "req_sp2027_021")
    bind_str(st_sh1, 6, "spec_021_b")
    bind_str(st_sh1, 7, "CUST-NA-01")
    bind_str(st_sh1, 8, "北岸商贸演示公司")
    bind_str(st_sh1, 9, "ADDR-NA-DEMO-01")
    bind_str(st_sh1, 10, "林采薇（演示收件人）")
    bind_str(st_sh1, 11, "138****4201")
    bind_str(st_sh1, 12, "浙江省宁波市演示区清河路 188 号 B 栋 4 层（虚构地址）")
    bind_str(st_sh1, 13, "顺丰演示速运")
    bind_str(st_sh1, 14, "SF9900210002")
    bind_int64(st_sh1, 15, 2600L)
    bind_str(st_sh1, 16, "CNY")
    bind_str(st_sh1, 17, t2)
    bind_str(st_sh1, 18, t3)
    bind_str(st_sh1, 19, t3)
    bind_str(st_sh1, 20, "received_by_customer")
    bind_str(st_sh1, 21, "附 Rev B 规格卡与松绿色卡")
    bind_int(st_sh1, 22, 1001)
    bind_str(st_sh1, 23, t2)
    bind_str(st_sh1, 24, t3)
    step_and_finalize(st_sh1)

    let st_shi1 = prepare_stmt(
      self.conn,
      "INSERT INTO shipment_items (id, workspace_id, domain_id, shipment_id, unit_id, created_at) VALUES (?,?,?,?,?,?)",
    )
    bind_str(st_shi1, 1, "shpi_021_01")
    bind_str(st_shi1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_shi1, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_shi1, 4, "shp_021_01")
    bind_str(st_shi1, 5, "unit_sp021_b02")
    bind_str(st_shi1, 6, t2)
    step_and_finalize(st_shi1)

    let st_te1 = prepare_stmt(
      self.conn,
      "INSERT INTO tracking_events (id, workspace_id, domain_id, shipment_id, source_key, occurred_at, location, status, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_te1, 1, "trk_021_01")
    bind_str(st_te1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_te1, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_te1, 4, "shp_021_01")
    bind_str(st_te1, 5, "SF9900210002-DELIV")
    bind_str(st_te1, 6, t3)
    bind_str(st_te1, 7, "宁波演示分拨中心")
    bind_str(st_te1, 8, "delivered")
    bind_str(st_te1, 9, "承运人显示前台签收")
    bind_int(st_te1, 10, 1003)
    bind_str(st_te1, 11, t3)
    step_and_finalize(st_te1)

    let st_sh2 = prepare_stmt(
      self.conn,
      "INSERT INTO sample_shipments (id, workspace_id, domain_id, code, request_id, spec_version_id, customer_ref, customer_name, address_ref, recipient_name, recipient_phone_masked, shipping_address, carrier, tracking_no, freight_cost_minor, currency, dispatched_at, delivered_at, physical_received_at, status, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_sh2, 1, "shp_024_01")
    bind_str(st_sh2, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_sh2, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_sh2, 4, "SHP-2027-024-01")
    bind_str(st_sh2, 5, "req_sp2027_024")
    bind_str(st_sh2, 6, "spec_024_a")
    bind_str(st_sh2, 7, "CUST-XG-02")
    bind_str(st_sh2, 8, "星港礼赠演示公司")
    bind_str(st_sh2, 9, "ADDR-XG-DEMO-02")
    bind_str(st_sh2, 10, "周明宇（演示收件人）")
    bind_str(st_sh2, 11, "139****7820")
    bind_str(st_sh2, 12, "上海市浦东演示区云帆路 66 号 9 楼（虚构地址）")
    bind_str(st_sh2, 13, "中通演示标快")
    bind_str(st_sh2, 14, "ZT8800240003")
    bind_int64(st_sh2, 15, 1800L)
    bind_str(st_sh2, 16, "CNY")
    bind_str(st_sh2, 17, t5)
    bind_str(st_sh2, 18, "")
    bind_str(st_sh2, 19, "")
    bind_str(st_sh2, 20, "in_transit")
    bind_str(st_sh2, 21, "附哑光雾蓝激光刻字样本")
    bind_int(st_sh2, 22, 1001)
    bind_str(st_sh2, 23, t5)
    bind_str(st_sh2, 24, t5)
    step_and_finalize(st_sh2)

    let st_shi2 = prepare_stmt(
      self.conn,
      "INSERT INTO shipment_items (id, workspace_id, domain_id, shipment_id, unit_id, created_at) VALUES (?,?,?,?,?,?)",
    )
    bind_str(st_shi2, 1, "shpi_024_01")
    bind_str(st_shi2, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_shi2, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_shi2, 4, "shp_024_01")
    bind_str(st_shi2, 5, "unit_sp024_a03")
    bind_str(st_shi2, 6, t5)
    step_and_finalize(st_shi2)

    let st_clm = prepare_stmt(
      self.conn,
      "INSERT INTO unit_claims (unit_id, workspace_id, domain_id, claim_type, claim_id, created_at) VALUES (?,?,?,?,?,?)",
    )
    bind_str(st_clm, 1, "unit_sp024_a03")
    bind_str(st_clm, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_clm, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_clm, 4, "shipment")
    bind_str(st_clm, 5, "shp_024_01")
    bind_str(st_clm, 6, t5)
    step_and_finalize(st_clm)

    // 8. Customer Confirmations: Rev A (accepted_with_conditions) & Rev B (accepted unconditional)
    let st_cf1 = prepare_stmt(
      self.conn,
      "INSERT INTO customer_confirmations (id, workspace_id, domain_id, spec_version_id, shipment_id, grant_id, result, conditions, comments, evidence_ref, spec_digest, confirmed_by, confirmed_at, source, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_cf1, 1, "conf_021_a")
    bind_str(st_cf1, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_cf1, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_cf1, 4, "spec_021_a")
    bind_str(st_cf1, 5, "")
    bind_str(st_cf1, 6, "")
    bind_str(st_cf1, 7, "accepted_with_conditions")
    bind_str(st_cf1, 8, "需将 2.0mm 灰板加厚至 2.5mm，并改色为松绿色后重新寄样确认")
    bind_str(st_cf1, 9, "折叠结构与车缝走线满意，但灰色偏深且支撑力略软")
    bind_str(st_cf1, 10, "MAIL-20270304-NORTHSHORE-01")
    bind_str(st_cf1, 11, digest_a)
    bind_str(st_cf1, 12, "林采薇（北岸商贸演示公司）")
    bind_str(st_cf1, 13, "2027-03-04T15:00:00Z")
    bind_str(st_cf1, 14, "manual")
    bind_int(st_cf1, 15, 1001)
    bind_str(st_cf1, 16, "2027-03-04T15:10:00Z")
    bind_str(st_cf1, 17, "2027-03-04T15:10:00Z")
    step_and_finalize(st_cf1)

    let st_cf2 = prepare_stmt(
      self.conn,
      "INSERT INTO customer_confirmations (id, workspace_id, domain_id, spec_version_id, shipment_id, grant_id, result, conditions, comments, evidence_ref, spec_digest, confirmed_by, confirmed_at, source, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_cf2, 1, "conf_021_b")
    bind_str(st_cf2, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_cf2, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_cf2, 4, "spec_021_b")
    bind_str(st_cf2, 5, "shp_021_01")
    bind_str(st_cf2, 6, "")
    bind_str(st_cf2, 7, "accepted")
    bind_str(st_cf2, 8, "")
    bind_str(st_cf2, 9, "松绿色与 2.5mm 加厚灰板手感达标，同意按 B 版封金样")
    bind_str(st_cf2, 10, "MAIL-20270311-NORTHSHORE-OK")
    bind_str(st_cf2, 11, digest_b)
    bind_str(st_cf2, 12, "林采薇（北岸商贸演示公司）")
    bind_str(st_cf2, 13, t3)
    bind_str(st_cf2, 14, "manual")
    bind_int(st_cf2, 15, 1001)
    bind_str(st_cf2, 16, t3)
    bind_str(st_cf2, 17, t3)
    step_and_finalize(st_cf2)

    // 9. Golden Sample for SP021-B-01
    let st_gs = prepare_stmt(
      self.conn,
      "INSERT INTO golden_samples (id, workspace_id, domain_id, unit_id, spec_version_id, confirmation_id, seal_no, seal_photo, custodian_id, custodian_name, usable_scope, retain_until, status, replaces_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_gs, 1, "gs_021_b01")
    bind_str(st_gs, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_gs, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_gs, 4, "unit_sp021_b01")
    bind_str(st_gs, 5, "spec_021_b")
    bind_str(st_gs, 6, "conf_021_b")
    bind_str(st_gs, 7, "GS-2027-001")
    bind_str(st_gs, 8, "SEAL-PHOTO-20270312-01")
    bind_int(st_gs, 9, 1003)
    bind_str(st_gs, 10, "罗洁")
    bind_str(st_gs, 11, "北岸商贸折叠收纳盒 B 版产前对色与 QC 基准金样")
    bind_str(st_gs, 12, "2028-03-31")
    bind_str(st_gs, 13, "sealed")
    bind_str(st_gs, 14, "")
    bind_str(st_gs, 15, t4)
    bind_str(st_gs, 16, t4)
    step_and_finalize(st_gs)

    // 10. Completed Loan (LN-2027-008) for SP021-B-03 returned damaged -> quarantine + pending scrap disposition
    let st_ln = prepare_stmt(
      self.conn,
      "INSERT INTO sample_loans (id, workspace_id, domain_id, code, borrower_id, borrower_name, custodian_id, custodian_name, due_on, purpose, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_ln, 1, "loan_021_008")
    bind_str(st_ln, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_ln, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_ln, 4, "LN-2027-008")
    bind_int(st_ln, 5, 1005)
    bind_str(st_ln, 6, "沈默（摄影组）")
    bind_int(st_ln, 7, 1003)
    bind_str(st_ln, 8, "罗洁")
    bind_str(st_ln, 9, "2027-03-21")
    bind_str(st_ln, 10, "电商详情页静物拍摄")
    bind_str(st_ln, 11, "returned")
    bind_str(st_ln, 12, t5)
    bind_str(st_ln, 13, t6)
    step_and_finalize(st_ln)

    let st_lu = prepare_stmt(
      self.conn,
      "INSERT INTO loan_units (id, workspace_id, domain_id, loan_id, unit_id, returned_at, condition_after, return_notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_lu, 1, "lunit_021_03")
    bind_str(st_lu, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_lu, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_lu, 4, "loan_021_008")
    bind_str(st_lu, 5, "unit_sp021_b03")
    bind_str(st_lu, 6, t6)
    bind_str(st_lu, 7, "damaged")
    bind_str(st_lu, 8, "布景搬运时压折左上边角灰板，无法复原，已转隔离架待报废审批")
    bind_str(st_lu, 9, t5)
    bind_str(st_lu, 10, t6)
    step_and_finalize(st_lu)

    // 11. Pending Scrap Disposition for SP021-B-03 (requested by custodian 罗洁 1003, pending approver 顾言 1004)
    let st_dp = prepare_stmt(
      self.conn,
      "INSERT INTO sample_dispositions (id, workspace_id, domain_id, unit_id, type, reason, evidence_ref, requested_by, requested_by_name, approver_id, approver_name, decision, decision_note, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st_dp, 1, "disp_021_003")
    bind_str(st_dp, 2, DEFAULT_WORKSPACE_ID)
    bind_str(st_dp, 3, DEFAULT_DOMAIN_ID)
    bind_str(st_dp, 4, "unit_sp021_b03")
    bind_str(st_dp, 5, "scrap")
    bind_str(st_dp, 6, "摄影归还压损边角灰板，不可修复复用，申请报废")
    bind_str(st_dp, 7, "PHOTO-DMG-SP021-B03")
    bind_int(st_dp, 8, 1003)
    bind_str(st_dp, 9, "罗洁")
    bind_int(st_dp, 10, 0)
    bind_str(st_dp, 11, "")
    bind_str(st_dp, 12, "")
    bind_str(st_dp, 13, "")
    bind_str(st_dp, 14, "pending")
    bind_str(st_dp, 15, t6)
    bind_str(st_dp, 16, t6)
    step_and_finalize(st_dp)

    // 12. Custody Event Chains (enables full SA-07 history reconstruction!)
    let events : Array[(String, String, String, String, String, String, String, Int32, String, String)] = [
      // SP021-B-01: '' -> available -> sealed
      ("unit_sp021_b01", "seed:b01:1", "", "available", "鄞州箱包演示打样厂", "罗洁", "B版验收通过入库", 1002, "陶野", t2),
      ("unit_sp021_b01", "seed:b01:2", "available", "sealed", "罗洁", "罗洁", "无条件确认后封存金样 GS-2027-001", 1003, "罗洁", t4),
      // SP021-B-02: '' -> available -> reserved -> in_transit -> at_customer -> customer_retained
      ("unit_sp021_b02", "seed:b02:1", "", "available", "鄞州箱包演示打样厂", "罗洁", "B版验收通过入库", 1002, "陶野", t2),
      ("unit_sp021_b02", "seed:b02:2", "available", "reserved", "罗洁", "梁晴", "创建寄样单 SHP-2027-021-01 预留", 1001, "梁晴", t2),
      ("unit_sp021_b02", "seed:b02:3", "reserved", "in_transit", "梁晴", "顺丰演示速运", "发运单号 SF9900210002", 1003, "罗洁", t2),
      ("unit_sp021_b02", "seed:b02:4", "in_transit", "at_customer", "顺丰演示速运", "北岸商贸演示公司", "客户确认实物签收", 1001, "梁晴", t3),
      ("unit_sp021_b02", "seed:b02:5", "at_customer", "customer_retained", "北岸商贸演示公司", "北岸商贸演示公司", "审批批准客户留样", 1004, "顾言", t4),
      // SP021-B-03: '' -> available -> on_loan -> quarantine
      ("unit_sp021_b03", "seed:b03:1", "", "available", "鄞州箱包演示打样厂", "罗洁", "B版验收通过入库", 1002, "陶野", t2),
      ("unit_sp021_b03", "seed:b03:2", "available", "on_loan", "罗洁", "沈默（摄影组）", "借样单 LN-2027-008 静物拍摄", 1003, "罗洁", t5),
      ("unit_sp021_b03", "seed:b03:3", "on_loan", "quarantine", "沈默（摄影组）", "罗洁", "归还破损转入隔离架", 1003, "罗洁", t6),
      // SP024-A-01, 02, 03
      ("unit_sp024_a01", "seed:24a01:1", "", "available", "宁舟内部研发样品间", "罗洁", "A版验收通过入库", 1002, "陶野", t4),
      ("unit_sp024_a02", "seed:24a02:1", "", "available", "宁舟内部研发样品间", "罗洁", "A版验收通过入库", 1002, "陶野", t4),
      ("unit_sp024_a03", "seed:24a03:1", "", "available", "宁舟内部研发样品间", "罗洁", "A版验收通过入库", 1002, "陶野", t4),
      ("unit_sp024_a03", "seed:24a03:2", "available", "reserved", "罗洁", "梁晴", "创建寄样单 SHP-2027-024-01 预留", 1001, "梁晴", t5),
      ("unit_sp024_a03", "seed:24a03:3", "reserved", "in_transit", "梁晴", "中通演示标快", "发运单号 ZT8800240003", 1003, "罗洁", t5),
    ]
    for ev in events {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO custody_events (id, workspace_id, domain_id, unit_id, event_key, from_state, to_state, from_holder, to_holder, reason, actor_id, actor_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      bind_str(st, 1, next_id("cev"))
      bind_str(st, 2, DEFAULT_WORKSPACE_ID)
      bind_str(st, 3, DEFAULT_DOMAIN_ID)
      bind_str(st, 4, ev.0)
      bind_str(st, 5, ev.1)
      bind_str(st, 6, ev.2)
      bind_str(st, 7, ev.3)
      bind_str(st, 8, ev.4)
      bind_str(st, 9, ev.5)
      bind_str(st, 10, ev.6)
      bind_int(st, 11, ev.7)
      bind_str(st, 12, ev.8)
      bind_str(st, 13, ev.9)
      step_and_finalize(st)
    }

    // 13. Seed Audit Events
    self.record_audit(
      1001,
      "梁晴",
      "seed_demo_initialized",
      "workspace",
      DEFAULT_WORKSPACE_ID,
      reason="初始化宁舟家居外贸演示样品数据（SP-2027-021 折叠收纳盒、SP-2027-024 便携保温杯）",
      source="system",
    )
  })
}
