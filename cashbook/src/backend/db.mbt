///|
/// SQLite WAL persistence layer, schema with foreign keys & partial unique
/// constraints, and rich Chinese demo seed data ("拾光便利·苏州一店") for Cashbook.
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
      let msg = @debug.to_string(e)
      if msg.contains("UNIQUE constraint") {
        raise @plugin_kit.Conflict("UNIQUE_CONFLICT", "记录已存在或违反唯一性约束")
      }
      if msg.contains("CHECK constraint") {
        raise @plugin_kit.BadRequest("CONSERVATION_VIOLATION", "数据不满足数值或守恒约束")
      }
      raise @plugin_kit.Internal("SQL step failed: \{msg}")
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
fn sql_changes(conn : @sqlite3.Connection) -> Int32 raise @plugin_kit.ApiFail {
  query_single_int(conn, "SELECT changes()")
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
  let store : Store = { conn, }
  store.init_schema()
  if !skip_seed {
    store.seed_demo_if_empty()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::begin_immediate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
}

///|
fn Store::commit_tx(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "COMMIT;")
}

///|
fn Store::rollback_tx(self : Store) -> Unit {
  exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
}

///|
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    (
      #|CREATE TABLE IF NOT EXISTS cash_locations (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  site_id TEXT NOT NULL DEFAULT 'SZ01',
      #|  site_name TEXT NOT NULL DEFAULT '拾光便利·苏州一店',
      #|  location_type TEXT NOT NULL DEFAULT 'till' CHECK(location_type IN ('till','safe','treasury')),
      #|  currency TEXT NOT NULL,
      #|  custodian_id INTEGER NOT NULL DEFAULT 0,
      #|  custodian_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS denominations (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  currency TEXT NOT NULL,
      #|  value_minor INTEGER NOT NULL CHECK(value_minor > 0),
      #|  label TEXT NOT NULL,
      #|  kind TEXT NOT NULL DEFAULT 'note' CHECK(kind IN ('note','coin')),
      #|  valid_from TEXT NOT NULL DEFAULT '2020-01-01',
      #|  valid_to TEXT NOT NULL DEFAULT '2099-12-31',
      #|  sort_order INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(workspace_id, domain_id, currency, value_minor, valid_from)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS shifts (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  location_id TEXT NOT NULL REFERENCES cash_locations(id),
      #|  business_date TEXT NOT NULL,
      #|  sequence INTEGER NOT NULL DEFAULT 1,
      #|  shift_name TEXT NOT NULL DEFAULT '',
      #|  opened_by INTEGER NOT NULL DEFAULT 0,
      #|  opened_by_name TEXT NOT NULL DEFAULT '',
      #|  prev_shift_id TEXT NOT NULL DEFAULT '',
      #|  opening_minor INTEGER NOT NULL DEFAULT 0 CHECK(opening_minor >= 0),
      #|  opening_source TEXT NOT NULL DEFAULT 'initial_float' CHECK(opening_source IN ('prev_handoff','initial_float')),
      #|  cutoff_seq INTEGER NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL CHECK(status IN ('planned','open','counting','awaiting_review','closed','cancelled')),
      #|  closed_minor INTEGER NOT NULL DEFAULT 0,
      #|  closed_at TEXT NOT NULL DEFAULT '',
      #|  closed_by INTEGER NOT NULL DEFAULT 0,
      #|  closed_by_name TEXT NOT NULL DEFAULT '',
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE UNIQUE INDEX IF NOT EXISTS idx_shifts_one_active_per_location
      #|  ON shifts(workspace_id, domain_id, location_id)
      #|  WHERE status IN ('open','counting','awaiting_review');
      #|
      #|CREATE INDEX IF NOT EXISTS idx_shifts_loc_date
      #|  ON shifts(workspace_id, domain_id, location_id, business_date DESC, sequence DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS location_balances (
      #|  location_id TEXT PRIMARY KEY REFERENCES cash_locations(id),
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  currency TEXT NOT NULL,
      #|  balance_minor INTEGER NOT NULL DEFAULT 0,
      #|  last_seq INTEGER NOT NULL DEFAULT 0,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS cash_entries (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  shift_id TEXT NOT NULL REFERENCES shifts(id),
      #|  location_id TEXT NOT NULL REFERENCES cash_locations(id),
      #|  seq INTEGER NOT NULL,
      #|  kind TEXT NOT NULL CHECK(kind IN ('receipt','refund','cash_payout','float_in','safe_drop','transfer_out','transfer_in','reversal','adjustment','amendment')),
      #|  amount_minor INTEGER NOT NULL CHECK(amount_minor != 0),
      #|  currency TEXT NOT NULL,
      #|  source_system TEXT NOT NULL DEFAULT 'manual',
      #|  source_key TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  voucher_no TEXT NOT NULL DEFAULT '',
      #|  file_id TEXT NOT NULL DEFAULT '',
      #|  reverses_id TEXT NOT NULL DEFAULT '',
      #|  approval_id TEXT NOT NULL DEFAULT '',
      #|  posted_by INTEGER NOT NULL DEFAULT 0,
      #|  posted_by_name TEXT NOT NULL DEFAULT '',
      #|  posted_at TEXT NOT NULL,
      #|  business_date TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_entries_source_dedup
      #|  ON cash_entries(workspace_id, domain_id, source_system, source_key, kind)
      #|  WHERE source_key != '';
      #|
      #|CREATE INDEX IF NOT EXISTS idx_cash_entries_shift_seq
      #|  ON cash_entries(shift_id, seq);
      #|
      #|CREATE TABLE IF NOT EXISTS cash_reversal_requests (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  original_entry_id TEXT NOT NULL REFERENCES cash_entries(id),
      #|  shift_id TEXT NOT NULL REFERENCES shifts(id),
      #|  location_id TEXT NOT NULL REFERENCES cash_locations(id),
      #|  amount_minor INTEGER NOT NULL CHECK(amount_minor != 0),
      #|  currency TEXT NOT NULL,
      #|  reason TEXT NOT NULL,
      #|  requester_id INTEGER NOT NULL,
      #|  requester_name TEXT NOT NULL DEFAULT '',
      #|  reviewer_id INTEGER NOT NULL DEFAULT 0,
      #|  reviewer_name TEXT NOT NULL DEFAULT '',
      #|  review_note TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      #|  reversal_entry_id TEXT NOT NULL DEFAULT '',
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS counts (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  shift_id TEXT NOT NULL REFERENCES shifts(id),
      #|  location_id TEXT NOT NULL REFERENCES cash_locations(id),
      #|  count_type TEXT NOT NULL DEFAULT 'closing' CHECK(count_type IN ('closing','spot_check')),
      #|  round_no INTEGER NOT NULL DEFAULT 1,
      #|  cutoff_seq INTEGER NOT NULL DEFAULT 0,
      #|  bag_seal_no TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','recount','accepted')),
      #|  counted_by INTEGER NOT NULL DEFAULT 0,
      #|  counted_by_name TEXT NOT NULL DEFAULT '',
      #|  expected_minor INTEGER NOT NULL DEFAULT 0,
      #|  actual_minor INTEGER NOT NULL DEFAULT 0,
      #|  difference_minor INTEGER NOT NULL DEFAULT 0,
      #|  denom_snapshot_json TEXT NOT NULL DEFAULT '[]',
      #|  sealed_at TEXT NOT NULL DEFAULT '',
      #|  recount_reason TEXT NOT NULL DEFAULT '',
      #|  recount_by INTEGER NOT NULL DEFAULT 0,
      #|  recount_by_name TEXT NOT NULL DEFAULT '',
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(shift_id, round_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS count_lines (
      #|  id TEXT PRIMARY KEY,
      #|  count_id TEXT NOT NULL REFERENCES counts(id) ON DELETE CASCADE,
      #|  denomination_minor INTEGER NOT NULL CHECK(denomination_minor > 0),
      #|  quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
      #|  subtotal_minor INTEGER NOT NULL DEFAULT 0,
      #|  UNIQUE(count_id, denomination_minor)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS handoff_signatures (
      #|  id TEXT PRIMARY KEY,
      #|  count_id TEXT NOT NULL REFERENCES counts(id) ON DELETE CASCADE,
      #|  signer_id INTEGER NOT NULL,
      #|  signer_name TEXT NOT NULL DEFAULT '',
      #|  kind TEXT NOT NULL CHECK(kind IN ('handover','receiver')),
      #|  note TEXT NOT NULL DEFAULT '',
      #|  signed_at TEXT NOT NULL,
      #|  UNIQUE(count_id, kind)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS differences (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  count_id TEXT NOT NULL REFERENCES counts(id),
      #|  shift_id TEXT NOT NULL REFERENCES shifts(id),
      #|  location_id TEXT NOT NULL REFERENCES cash_locations(id),
      #|  currency TEXT NOT NULL,
      #|  expected_minor INTEGER NOT NULL,
      #|  actual_minor INTEGER NOT NULL,
      #|  difference_minor INTEGER NOT NULL,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  evidence_note TEXT NOT NULL DEFAULT '',
      #|  file_id TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','investigating','approved_adjustment','explained_no_adjustment','resolved')),
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS adjustment_requests (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  difference_id TEXT NOT NULL REFERENCES differences(id),
      #|  shift_id TEXT NOT NULL REFERENCES shifts(id),
      #|  location_id TEXT NOT NULL REFERENCES cash_locations(id),
      #|  currency TEXT NOT NULL,
      #|  amount_minor INTEGER NOT NULL CHECK(amount_minor != 0),
      #|  reason TEXT NOT NULL,
      #|  requester_id INTEGER NOT NULL,
      #|  requester_name TEXT NOT NULL DEFAULT '',
      #|  reviewer_id INTEGER NOT NULL DEFAULT 0,
      #|  reviewer_name TEXT NOT NULL DEFAULT '',
      #|  review_note TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      #|  entry_id TEXT NOT NULL DEFAULT '',
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS transfers (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  code TEXT NOT NULL,
      #|  source_location_id TEXT NOT NULL REFERENCES cash_locations(id),
      #|  dest_location_id TEXT NOT NULL REFERENCES cash_locations(id),
      #|  source_shift_id TEXT NOT NULL DEFAULT '',
      #|  currency TEXT NOT NULL,
      #|  bag_seal_no TEXT NOT NULL DEFAULT '',
      #|  sent_minor INTEGER NOT NULL CHECK(sent_minor > 0),
      #|  received_minor INTEGER NOT NULL DEFAULT 0 CHECK(received_minor >= 0),
      #|  returned_minor INTEGER NOT NULL DEFAULT 0 CHECK(returned_minor >= 0),
      #|  loss_minor INTEGER NOT NULL DEFAULT 0 CHECK(loss_minor >= 0),
      #|  outstanding_minor INTEGER NOT NULL DEFAULT 0 CHECK(outstanding_minor >= 0),
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','sent','partially_received','received','returning','returned','disposition_pending','closed')),
      #|  sender_id INTEGER NOT NULL DEFAULT 0,
      #|  sender_name TEXT NOT NULL DEFAULT '',
      #|  receiver_id INTEGER NOT NULL DEFAULT 0,
      #|  receiver_name TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(workspace_id, domain_id, code),
      #|  CHECK(source_location_id != dest_location_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS transfer_events (
      #|  id TEXT PRIMARY KEY,
      #|  transfer_id TEXT NOT NULL REFERENCES transfers(id) ON DELETE CASCADE,
      #|  kind TEXT NOT NULL CHECK(kind IN ('created','sent','received','returned','loss_reported','loss_approved','loss_rejected')),
      #|  amount_minor INTEGER NOT NULL DEFAULT 0,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  evidence_ref TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS shift_amendments (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  original_shift_id TEXT NOT NULL REFERENCES shifts(id),
      #|  current_shift_id TEXT NOT NULL REFERENCES shifts(id),
      #|  location_id TEXT NOT NULL REFERENCES cash_locations(id),
      #|  currency TEXT NOT NULL,
      #|  amount_minor INTEGER NOT NULL CHECK(amount_minor != 0),
      #|  reason TEXT NOT NULL,
      #|  entry_id TEXT NOT NULL REFERENCES cash_entries(id),
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS role_bindings (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  user_id INTEGER NOT NULL,
      #|  user_name TEXT NOT NULL DEFAULT '',
      #|  role TEXT NOT NULL CHECK(role IN ('supervisor','cashier','reviewer')),
      #|  location_scope TEXT NOT NULL DEFAULT '*',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_events (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  action TEXT NOT NULL,
      #|  target_type TEXT NOT NULL,
      #|  target_id TEXT NOT NULL,
      #|  before_json TEXT NOT NULL DEFAULT '{}',
      #|  after_json TEXT NOT NULL DEFAULT '{}',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  source TEXT NOT NULL DEFAULT 'api',
      #|  request_id TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_audit_events_created
      #|  ON audit_events(workspace_id, domain_id, created_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS idempotency_keys (
      #|  key TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  payload_hash TEXT NOT NULL,
      #|  status_code INTEGER NOT NULL DEFAULT 200,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS jobs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  kind TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('queued','running','completed','failed')),
      #|  payload_json TEXT NOT NULL DEFAULT '{}',
      #|  result_json TEXT NOT NULL DEFAULT '{}',
      #|  error_message TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS outbox (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  event_type TEXT NOT NULL,
      #|  payload_json TEXT NOT NULL DEFAULT '{}',
      #|  status TEXT NOT NULL DEFAULT 'pending',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS files (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  filename TEXT NOT NULL,
      #|  content_type TEXT NOT NULL,
      #|  size_bytes INTEGER NOT NULL DEFAULT 0,
      #|  storage_path TEXT NOT NULL,
      #|  sha256 TEXT NOT NULL DEFAULT '',
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS file_refs (
      #|  id TEXT PRIMARY KEY,
      #|  file_id TEXT NOT NULL REFERENCES files(id),
      #|  target_type TEXT NOT NULL,
      #|  target_id TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS import_runs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  shift_id TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('previewed','committed','failed')),
      #|  total_rows INTEGER NOT NULL DEFAULT 0,
      #|  valid_rows INTEGER NOT NULL DEFAULT 0,
      #|  error_rows INTEGER NOT NULL DEFAULT 0,
      #|  skipped_rows INTEGER NOT NULL DEFAULT 0,
      #|  summary_json TEXT NOT NULL DEFAULT '{}',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS import_rows (
      #|  id TEXT PRIMARY KEY,
      #|  run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
      #|  row_no INTEGER NOT NULL,
      #|  raw_json TEXT NOT NULL DEFAULT '{}',
      #|  status TEXT NOT NULL CHECK(status IN ('valid','duplicate','error','committed')),
      #|  error_code TEXT NOT NULL DEFAULT '',
      #|  error_message TEXT NOT NULL DEFAULT '',
      #|  entry_id TEXT NOT NULL DEFAULT ''
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS export_runs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  kind TEXT NOT NULL,
      #|  filters_json TEXT NOT NULL DEFAULT '{}',
      #|  status TEXT NOT NULL DEFAULT 'ready',
      #|  content_text TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS task_links (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  target_type TEXT NOT NULL,
      #|  target_id TEXT NOT NULL,
      #|  external_task_id INTEGER NOT NULL,
      #|  task_title TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS retention_holds (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  scope TEXT NOT NULL,
      #|  reason TEXT NOT NULL,
      #|  active INTEGER NOT NULL DEFAULT 1,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS settings (
      #|  key TEXT PRIMARY KEY,
      #|  value_json TEXT NOT NULL,
      #|  updated_by INTEGER NOT NULL DEFAULT 0,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS templates (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cashbook',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  kind TEXT NOT NULL DEFAULT 'denomination',
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS template_versions (
      #|  id TEXT PRIMARY KEY,
      #|  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
      #|  version_no INTEGER NOT NULL DEFAULT 1,
      #|  schema_json TEXT NOT NULL DEFAULT '{}',
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(template_id, version_no)
      #|);
    ),
  )
}

///|
fn Store::record_audit(
  self : Store,
  actor : AuthUser,
  action : String,
  target_type : String,
  target_id : String,
  before_json~ : String = "{}",
  after_json~ : String = "{}",
  reason~ : String = "",
  source~ : String = "api",
  request_id~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events (id, actor_id, actor_name, action, target_type, target_id, before_json, after_json, reason, source, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_int(stmt, 2, actor.userid)
  bind_str(stmt, 3, actor.nickname)
  bind_str(stmt, 4, action)
  bind_str(stmt, 5, target_type)
  bind_str(stmt, 6, target_id)
  bind_str(stmt, 7, before_json)
  bind_str(stmt, 8, after_json)
  bind_str(stmt, 9, reason)
  bind_str(stmt, 10, source)
  bind_str(stmt, 11, request_id)
  bind_str(stmt, 12, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::check_idempotency(
  self : Store,
  key : String,
  payload_hash : String,
) -> Json? raise @plugin_kit.ApiFail {
  if key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, response_json FROM idempotency_keys WHERE key = ?",
  )
  bind_str(stmt, 1, key)
  let mut found : (String, String)? = None
  try {
    if stmt.step() {
      found = Some((col_str(stmt, 0), col_str(stmt, 1)))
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
    Some((stored_hash, resp_str)) => {
      if stored_hash != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_PAYLOAD_MISMATCH",
          "幂等键已被不同请求载荷占用",
        )
      }
      let parsed = @json.parse(resp_str) catch {
        _ => Json::object(Map([]))
      }
      Some(parsed)
    }
  }
}

///|
fn Store::save_idempotency(
  self : Store,
  key : String,
  payload_hash : String,
  status_code : Int32,
  resp : Json,
) -> Unit raise @plugin_kit.ApiFail {
  if key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR REPLACE INTO idempotency_keys (key, payload_hash, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, payload_hash)
  bind_int(stmt, 3, status_code)
  bind_str(stmt, 4, resp.stringify())
  bind_str(stmt, 5, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::seed_demo_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = query_single_int(self.conn, "SELECT COUNT(*) FROM cash_locations")
  if cnt > 0 {
    return
  }
  let now = "2027-02-01T08:30:00Z"
  let prev_time = "2027-01-31T22:15:00Z"
  exec_sql(
    self.conn,
    (
      #|BEGIN IMMEDIATE;
      #|
      #|INSERT INTO settings (key, value_json, updated_by, updated_at) VALUES
      #|  ('general', '{"site_name":"拾光便利·苏州一店","site_id":"SZ01","timezone":"Asia/Shanghai","default_currency":"CNY","allow_negative_balance":false,"max_backdate_days":3,"require_dual_sign":true,"blind_count_enforced":true}', 303, '2027-02-01T08:00:00Z');
      #|
      #|INSERT INTO role_bindings (id, user_id, user_name, role, location_scope, created_at) VALUES
      #|  ('rb_301', 301, '杜晓', 'cashier', 'SZ01-A', '2027-01-01T00:00:00Z'),
      #|  ('rb_302', 302, '孟涵', 'cashier', 'SZ01-A', '2027-01-01T00:00:00Z'),
      #|  ('rb_303', 303, '陆琪', 'supervisor', '*', '2027-01-01T00:00:00Z'),
      #|  ('rb_304', 304, '顾妍', 'reviewer', '*', '2027-01-01T00:00:00Z');
      #|
      #|INSERT INTO cash_locations (id, code, name, site_id, site_name, location_type, currency, custodian_id, custodian_name, status, row_version, created_at, updated_at) VALUES
      #|  ('loc_sz01_a', 'SZ01-A', '苏州一店 · 1号收银钱箱', 'SZ01', '拾光便利·苏州一店', 'till', 'CNY', 301, '杜晓', 'active', 1, '2027-01-01T00:00:00Z', '2027-02-01T08:30:00Z'),
      #|  ('loc_sz01_safe', 'SZ01-SAFE', '苏州一店 · 门店保险箱', 'SZ01', '拾光便利·苏州一店', 'safe', 'CNY', 303, '陆琪', 'active', 1, '2027-01-01T00:00:00Z', '2027-02-01T08:30:00Z'),
      #|  ('loc_hq_treasury', 'HQ-FIN-CNY', '总部财务现金库', 'HQ', '拾光便利·总部财务', 'treasury', 'CNY', 304, '顾妍', 'active', 1, '2027-01-01T00:00:00Z', '2027-02-01T08:30:00Z'),
      #|  ('loc_sz01_usd', 'SZ01-USD', '苏州一店 · 外币备用箱 (USD)', 'SZ01', '拾光便利·苏州一店', 'till', 'USD', 303, '陆琪', 'active', 1, '2027-01-01T00:00:00Z', '2027-02-01T08:30:00Z');
      #|
      #|INSERT INTO denominations (id, currency, value_minor, label, kind, valid_from, valid_to, sort_order, created_at) VALUES
      #|  ('den_cny_10000', 'CNY', 10000, '¥100 纸币', 'note', '2020-01-01', '2099-12-31', 1, '2027-01-01T00:00:00Z'),
      #|  ('den_cny_5000', 'CNY', 5000, '¥50 纸币', 'note', '2020-01-01', '2099-12-31', 2, '2027-01-01T00:00:00Z'),
      #|  ('den_cny_2000', 'CNY', 2000, '¥20 纸币', 'note', '2020-01-01', '2099-12-31', 3, '2027-01-01T00:00:00Z'),
      #|  ('den_cny_1000', 'CNY', 1000, '¥10 纸币', 'note', '2020-01-01', '2099-12-31', 4, '2027-01-01T00:00:00Z'),
      #|  ('den_cny_500', 'CNY', 500, '¥5 纸币', 'note', '2020-01-01', '2099-12-31', 5, '2027-01-01T00:00:00Z'),
      #|  ('den_cny_100', 'CNY', 100, '¥1 硬币/纸币', 'coin', '2020-01-01', '2099-12-31', 6, '2027-01-01T00:00:00Z'),
      #|  ('den_cny_50', 'CNY', 50, '¥0.5 硬币', 'coin', '2020-01-01', '2099-12-31', 7, '2027-01-01T00:00:00Z'),
      #|  ('den_cny_10', 'CNY', 10, '¥0.1 硬币', 'coin', '2020-01-01', '2099-12-31', 8, '2027-01-01T00:00:00Z'),
      #|  ('den_usd_10000', 'USD', 10000, '$100 Note', 'note', '2020-01-01', '2099-12-31', 1, '2027-01-01T00:00:00Z'),
      #|  ('den_usd_5000', 'USD', 5000, '$50 Note', 'note', '2020-01-01', '2099-12-31', 2, '2027-01-01T00:00:00Z'),
      #|  ('den_usd_2000', 'USD', 2000, '$20 Note', 'note', '2020-01-01', '2099-12-31', 3, '2027-01-01T00:00:00Z'),
      #|  ('den_usd_1000', 'USD', 1000, '$10 Note', 'note', '2020-01-01', '2099-12-31', 4, '2027-01-01T00:00:00Z'),
      #|  ('den_usd_500', 'USD', 500, '$5 Note', 'note', '2020-01-01', '2099-12-31', 5, '2027-01-01T00:00:00Z'),
      #|  ('den_usd_100', 'USD', 100, '$1 Note', 'note', '2020-01-01', '2099-12-31', 6, '2027-01-01T00:00:00Z');
      #|
      #|INSERT INTO templates (id, code, name, kind, currency, created_at, updated_at) VALUES
      #|  ('tpl_cny_std', 'CNY-STD', '人民币标准券别盘点模板', 'denomination', 'CNY', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z'),
      #|  ('tpl_usd_std', 'USD-STD', '美元外币备用金盘点模板', 'denomination', 'USD', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z');
      #|
      #|INSERT INTO template_versions (id, template_id, version_no, schema_json, status, created_by, created_at) VALUES
      #|  ('tplv_cny_1', 'tpl_cny_std', 1, '{"denominations":[10000,5000,2000,1000,500,100,50,10]}', 'active', 303, '2027-01-01T00:00:00Z'),
      #|  ('tplv_usd_1', 'tpl_usd_std', 1, '{"denominations":[10000,5000,2000,1000,500,100]}', 'active', 303, '2027-01-01T00:00:00Z');
      #|
      #|INSERT INTO shifts (id, location_id, business_date, sequence, shift_name, opened_by, opened_by_name, prev_shift_id, opening_minor, opening_source, cutoff_seq, status, closed_minor, closed_at, closed_by, closed_by_name, row_version, created_at, updated_at) VALUES
      #|  ('shift_sz01_a_prev', 'loc_sz01_a', '2027-01-31', 2, '2027-01-31 晚班', 302, '孟涵', '', 100000, 'initial_float', 0, 'closed', 100000, '2027-01-31T22:15:00Z', 302, '孟涵', 2, '2027-01-31T14:00:00Z', '2027-01-31T22:15:00Z'),
      #|  ('shift_sz01_a_am', 'loc_sz01_a', '2027-02-01', 1, '2027-02-01 早班', 301, '杜晓', 'shift_sz01_a_prev', 100000, 'prev_handoff', 4, 'counting', 0, '', 0, '', 2, '2027-02-01T07:55:00Z', '2027-02-01T14:05:00Z'),
      #|  ('shift_sz01_safe_am', 'loc_sz01_safe', '2027-02-01', 1, '2027-02-01 保险箱日班', 303, '陆琪', '', 400000, 'initial_float', 2, 'open', 0, '', 0, '', 1, '2027-02-01T08:00:00Z', '2027-02-01T13:30:00Z'),
      #|  ('shift_sz01_usd_am', 'loc_sz01_usd', '2027-02-01', 1, '2027-02-01 外币备用班', 303, '陆琪', '', 20000, 'initial_float', 0, 'open', 0, '', 0, '', 1, '2027-02-01T08:00:00Z', '2027-02-01T08:00:00Z');
      #|
      #|INSERT INTO cash_entries (id, shift_id, location_id, seq, kind, amount_minor, currency, source_system, source_key, reason, voucher_no, posted_by, posted_by_name, posted_at, business_date, created_at) VALUES
      #|  ('ent_sz01_01', 'shift_sz01_a_am', 'loc_sz01_a', 1, 'receipt', 250000, 'CNY', 'pos', 'POS-20270201-001', '早班门店零售收现汇总', 'VCH-0201-01', 301, '杜晓', '2027-02-01T11:30:00Z', '2027-02-01', '2027-02-01T11:30:00Z'),
      #|  ('ent_sz01_02', 'shift_sz01_a_am', 'loc_sz01_a', 2, 'refund', -20000, 'CNY', 'pos', 'POS-20270201-R01', '顾客整箱饮品退货现金退款', 'VCH-0201-02', 301, '杜晓', '2027-02-01T12:15:00Z', '2027-02-01', '2027-02-01T12:15:00Z'),
      #|  ('ent_sz01_03', 'shift_sz01_a_am', 'loc_sz01_a', 3, 'cash_payout', -50000, 'CNY', 'expense', 'EXP-20270201-08', '生鲜早配临时运费现金支付', 'VCH-0201-03', 301, '杜晓', '2027-02-01T12:40:00Z', '2027-02-01', '2027-02-01T12:40:00Z'),
      #|  ('ent_sz01_04', 'shift_sz01_a_am', 'loc_sz01_a', 4, 'safe_drop', -150000, 'CNY', 'safe_drop', 'DROP-20270201-01', '午间超限现钞向门店保险箱缴存', 'BAG-DROP-0201A', 301, '杜晓', '2027-02-01T13:10:00Z', '2027-02-01', '2027-02-01T13:10:00Z'),
      #|  ('ent_safe_01', 'shift_sz01_safe_am', 'loc_sz01_safe', 1, 'float_in', 150000, 'CNY', 'safe_drop', 'DROP-IN-20270201-01', '收到 1号钱箱午间缴存现钞', 'BAG-DROP-0201A', 303, '陆琪', '2027-02-01T13:12:00Z', '2027-02-01', '2027-02-01T13:12:00Z'),
      #|  ('ent_safe_02', 'shift_sz01_safe_am', 'loc_sz01_safe', 2, 'transfer_out', -50000, 'CNY', 'transfer', 'TRF-20270201-01-OUT', '向总部财务缴存备付现钞', 'SEAL-HQ-0201', 303, '陆琪', '2027-02-01T13:30:00Z', '2027-02-01', '2027-02-01T13:30:00Z');
      #|
      #|INSERT INTO location_balances (location_id, currency, balance_minor, last_seq, updated_at) VALUES
      #|  ('loc_sz01_a', 'CNY', 130000, 4, '2027-02-01T13:10:00Z'),
      #|  ('loc_sz01_safe', 'CNY', 500000, 2, '2027-02-01T13:30:00Z'),
      #|  ('loc_hq_treasury', 'CNY', 248000, 1, '2027-02-01T13:45:00Z'),
      #|  ('loc_sz01_usd', 'USD', 20000, 0, '2027-02-01T08:00:00Z');
      #|
      #|INSERT INTO counts (id, shift_id, location_id, count_type, round_no, cutoff_seq, bag_seal_no, status, counted_by, counted_by_name, expected_minor, actual_minor, difference_minor, denom_snapshot_json, sealed_at, row_version, created_at, updated_at) VALUES
      #|  ('cnt_prev_r1', 'shift_sz01_a_prev', 'loc_sz01_a', 'closing', 1, 0, 'BAG-SZ01-0131B', 'accepted', 302, '孟涵', 100000, 100000, 0, '[{"value_minor":10000,"quantity":10}]', '2027-01-31T22:10:00Z', 2, '2027-01-31T22:00:00Z', '2027-01-31T22:15:00Z'),
      #|  ('cnt_sz01_a_r1', 'shift_sz01_a_am', 'loc_sz01_a', 'closing', 1, 4, 'BAG-SZ01-0201A', 'draft', 301, '杜晓', 130000, 130000, 0, '[]', '', 1, '2027-02-01T14:00:00Z', '2027-02-01T14:05:00Z'),
      #|  ('cnt_safe_spot_r1', 'shift_sz01_safe_am', 'loc_sz01_safe', 'spot_check', 1, 2, 'BAG-SAFE-0201S', 'submitted', 303, '陆琪', 500000, 499000, -1000, '[{"value_minor":10000,"quantity":49},{"value_minor":5000,"quantity":1},{"value_minor":2000,"quantity":2}]', '2027-02-01T13:50:00Z', 2, '2027-02-01T13:45:00Z', '2027-02-01T13:50:00Z');
      #|
      #|INSERT INTO count_lines (id, count_id, denomination_minor, quantity, subtotal_minor) VALUES
      #|  ('cl_prev_100', 'cnt_prev_r1', 10000, 10, 100000),
      #|  ('cl_a_r1_100', 'cnt_sz01_a_r1', 10000, 10, 100000),
      #|  ('cl_a_r1_50', 'cnt_sz01_a_r1', 5000, 5, 25000),
      #|  ('cl_a_r1_20', 'cnt_sz01_a_r1', 2000, 2, 4000),
      #|  ('cl_a_r1_10', 'cnt_sz01_a_r1', 1000, 1, 1000),
      #|  ('cl_safe_100', 'cnt_safe_spot_r1', 10000, 49, 490000),
      #|  ('cl_safe_50', 'cnt_safe_spot_r1', 5000, 1, 5000),
      #|  ('cl_safe_20', 'cnt_safe_spot_r1', 2000, 2, 4000);
      #|
      #|INSERT INTO handoff_signatures (id, count_id, signer_id, signer_name, kind, note, signed_at) VALUES
      #|  ('sig_prev_ho', 'cnt_prev_r1', 302, '孟涵', 'handover', '2027-01-31 晚班实盘交出 1,000.00 元', '2027-01-31T22:12:00Z'),
      #|  ('sig_prev_rc', 'cnt_prev_r1', 301, '杜晓', 'receiver', '次日早班点收无误', '2027-01-31T22:14:00Z');
      #|
      #|INSERT INTO differences (id, count_id, shift_id, location_id, currency, expected_minor, actual_minor, difference_minor, reason, evidence_note, status, row_version, created_at, updated_at) VALUES
      #|  ('diff_demo_short10', 'cnt_safe_spot_r1', 'shift_sz01_safe_am', 'loc_sz01_safe', 'CNY', 500000, 499000, -1000, '午间抽盘少一张 10 元纸币（演示短款）', '已复核监控与零钱袋，待独立复核人批准盘亏调整', 'investigating', 1, '2027-02-01T13:52:00Z', '2027-02-01T13:52:00Z');
      #|
      #|INSERT INTO adjustment_requests (id, difference_id, shift_id, location_id, currency, amount_minor, reason, requester_id, requester_name, status, row_version, created_at, updated_at) VALUES
      #|  ('adj_demo_short10', 'diff_demo_short10', 'shift_sz01_safe_am', 'loc_sz01_safe', 'CNY', -1000, '抽盘实盘少 10.00 元，申请盘亏调整入账', 303, '陆琪', 'pending', 1, '2027-02-01T13:55:00Z', '2027-02-01T13:55:00Z');
      #|
      #|INSERT INTO transfers (id, code, source_location_id, dest_location_id, source_shift_id, currency, bag_seal_no, sent_minor, received_minor, returned_minor, loss_minor, outstanding_minor, status, sender_id, sender_name, receiver_id, receiver_name, note, row_version, created_at, updated_at) VALUES
      #|  ('trf_demo_transit', 'TRF-20270201-01', 'loc_sz01_safe', 'loc_hq_treasury', 'shift_sz01_safe_am', 'CNY', 'SEAL-HQ-0201', 50000, 48000, 0, 0, 2000, 'partially_received', 303, '陆琪', 304, '顾妍', '苏州一店保险箱向总部财务缴存 500.00 元，已清点实收 480.00 元，余 20.00 元在途待退回/核实', 2, '2027-02-01T13:30:00Z', '2027-02-01T13:45:00Z');
      #|
      #|INSERT INTO transfer_events (id, transfer_id, kind, amount_minor, actor_id, actor_name, note, evidence_ref, created_at) VALUES
      #|  ('trfe_01', 'trf_demo_transit', 'created', 50000, 303, '陆琪', '创建保险箱缴存移交单', 'SEAL-HQ-0201', '2027-02-01T13:28:00Z'),
      #|  ('trfe_02', 'trf_demo_transit', 'sent', 50000, 303, '陆琪', '封袋发出 500.00 元，源余额扣减并记入在途', 'SEAL-HQ-0201', '2027-02-01T13:30:00Z'),
      #|  ('trfe_03', 'trf_demo_transit', 'received', 48000, 304, '顾妍', '总部财务点收 480.00 元，短收 20.00 元保留在途', 'REC-HQ-0201', '2027-02-01T13:45:00Z');
      #|
      #|INSERT INTO audit_events (id, actor_id, actor_name, action, target_type, target_id, after_json, reason, source, created_at) VALUES
      #|  ('aud_seed_01', 301, '杜晓', 'shift.open', 'shift', 'shift_sz01_a_am', '{"opening_minor":100000,"opening_source":"prev_handoff"}', '承接 2027-01-31 晚班期初实物 1,000.00 元开班', 'seed', '2027-02-01T07:55:00Z'),
      #|  ('aud_seed_02', 301, '杜晓', 'count.start', 'count', 'cnt_sz01_a_r1', '{"round_no":1,"cutoff_seq":4,"bag_seal_no":"BAG-SZ01-0201A"}', '发起早班首轮盲盘，账面余额已对收银端隐藏', 'seed', '2027-02-01T14:00:00Z'),
      #|  ('aud_seed_03', 303, '陆琪', 'transfer.send', 'transfer', 'trf_demo_transit', '{"sent_minor":50000,"outstanding_minor":2000}', '保险箱向总部财务移交 500.00 元', 'seed', '2027-02-01T13:30:00Z');
      #|
      #|COMMIT;
    ),
  )
  let _ = now
  let _ = prev_time
}
