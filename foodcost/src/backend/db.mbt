///|
/// SQLite WAL persistence layer, full C3 + §1.③ schema initialization,
/// idempotency & audit helpers, and Chinese demo seed data ("山海小馆·杭州店").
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
    let cnt = query_single_int(conn, "SELECT COUNT(1) FROM sites")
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  user_id INTEGER NOT NULL,
      #|  role TEXT NOT NULL CHECK(role IN ('admin','chef','cost_accountant','reviewer','store_manager','viewer')),
      #|  site_id TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, user_id, role, site_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_events (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  kind TEXT NOT NULL,
      #|  site_id TEXT NOT NULL DEFAULT '',
      #|  period_id TEXT NOT NULL DEFAULT '',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  import_run_id TEXT NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
      #|  row_no INTEGER NOT NULL,
      #|  source_key TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('valid','error','duplicate','committed','blocked')),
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  default_currency TEXT NOT NULL DEFAULT 'CNY',
      #|  default_cost_basis TEXT NOT NULL DEFAULT 'tax_included',
      #|  default_timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  variance_alert_pct_bps INTEGER NOT NULL DEFAULT 300,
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
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  kind TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, kind, name)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS template_versions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
      #|  version_no INTEGER NOT NULL,
      #|  columns_json TEXT NOT NULL DEFAULT '[]',
      #|  sample_csv TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, template_id, version_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS sites (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  manager_id INTEGER NOT NULL DEFAULT 0,
      #|  manager_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS ingredients (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  code TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  category TEXT NOT NULL DEFAULT 'protein',
      #|  cost_category TEXT NOT NULL DEFAULT 'food' CHECK(cost_category IN ('food','packaging','other_variable')),
      #|  brand_spec TEXT NOT NULL DEFAULT '',
      #|  purchase_unit TEXT NOT NULL DEFAULT 'kg',
      #|  base_unit TEXT NOT NULL CHECK(base_unit IN ('g','ml','pcs')),
      #|  quantity_scale INTEGER NOT NULL DEFAULT 1000,
      #|  default_yield_scaled INTEGER NOT NULL DEFAULT 10000 CHECK(default_yield_scaled > 0 AND default_yield_scaled <= 10000),
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft','active','archived')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, code)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS unit_conversions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
      #|  from_unit TEXT NOT NULL,
      #|  to_unit TEXT NOT NULL,
      #|  numerator INTEGER NOT NULL CHECK(numerator > 0),
      #|  denominator INTEGER NOT NULL CHECK(denominator > 0),
      #|  valid_from TEXT NOT NULL DEFAULT '',
      #|  valid_to TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_uconv_ing ON unit_conversions(workspace_id, domain_id, ingredient_id, from_unit, to_unit);
      #|
      #|CREATE TABLE IF NOT EXISTS yield_versions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
      #|  version_no INTEGER NOT NULL,
      #|  net_yield_scaled INTEGER NOT NULL CHECK(net_yield_scaled > 0 AND net_yield_scaled <= 10000),
      #|  effective_on TEXT NOT NULL,
      #|  test_source TEXT NOT NULL DEFAULT '',
      #|  season_tag TEXT NOT NULL DEFAULT '',
      #|  recorded_by INTEGER NOT NULL DEFAULT 0,
      #|  recorded_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, ingredient_id, version_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS recipe_versions (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  dish_code TEXT NOT NULL,
      #|  dish_name TEXT NOT NULL,
      #|  channel TEXT NOT NULL DEFAULT 'dine_in' CHECK(channel IN ('dine_in','delivery','both','subrecipe')),
      #|  is_subrecipe INTEGER NOT NULL DEFAULT 0,
      #|  version_no INTEGER NOT NULL,
      #|  revision_no INTEGER NOT NULL DEFAULT 1,
      #|  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
      #|  output_quantity_milli INTEGER NOT NULL CHECK(output_quantity_milli > 0),
      #|  output_unit TEXT NOT NULL DEFAULT 'portion',
      #|  effective_from TEXT NOT NULL DEFAULT '',
      #|  effective_to TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','reviewing','approved','active','superseded')),
      #|  submitted_by INTEGER NOT NULL DEFAULT 0,
      #|  submitted_by_name TEXT NOT NULL DEFAULT '',
      #|  reviewed_by INTEGER NOT NULL DEFAULT 0,
      #|  reviewed_by_name TEXT NOT NULL DEFAULT '',
      #|  review_comment TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, site_id, dish_code, version_no)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_recipes_lookup ON recipe_versions(workspace_id, domain_id, site_id, dish_code, status);
      #|
      #|CREATE TABLE IF NOT EXISTS recipe_lines (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  recipe_version_id TEXT NOT NULL REFERENCES recipe_versions(id) ON DELETE CASCADE,
      #|  line_no INTEGER NOT NULL DEFAULT 1,
      #|  ingredient_id TEXT NOT NULL DEFAULT '',
      #|  subrecipe_version_id TEXT NOT NULL DEFAULT '',
      #|  net_quantity_milli INTEGER NOT NULL CHECK(net_quantity_milli > 0),
      #|  input_unit TEXT NOT NULL DEFAULT 'g',
      #|  yield_version_id TEXT NOT NULL DEFAULT '',
      #|  yield_override_scaled INTEGER NOT NULL DEFAULT 0,
      #|  cost_category TEXT NOT NULL DEFAULT 'food' CHECK(cost_category IN ('food','packaging','other_variable')),
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  CHECK((ingredient_id != '' AND subrecipe_version_id = '') OR (ingredient_id = '' AND subrecipe_version_id != ''))
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_rlines_rv ON recipe_lines(workspace_id, domain_id, recipe_version_id);
      #|
      #|CREATE TABLE IF NOT EXISTS menu_prices (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  dish_code TEXT NOT NULL,
      #|  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
      #|  price_minor INTEGER NOT NULL CHECK(price_minor >= 0),
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  tax_basis TEXT NOT NULL DEFAULT 'tax_included' CHECK(tax_basis IN ('tax_included','tax_excluded')),
      #|  effective_on TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, site_id, dish_code, tax_basis, effective_on)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS cost_periods (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
      #|  name TEXT NOT NULL DEFAULT '',
      #|  start_on TEXT NOT NULL,
      #|  end_on TEXT NOT NULL,
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  cost_basis TEXT NOT NULL DEFAULT 'tax_included' CHECK(cost_basis IN ('tax_included','tax_excluded')),
      #|  freight_included INTEGER NOT NULL DEFAULT 1,
      #|  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reconciling','reviewing','closed')),
      #|  submitted_by INTEGER NOT NULL DEFAULT 0,
      #|  submitted_by_name TEXT NOT NULL DEFAULT '',
      #|  closed_by INTEGER NOT NULL DEFAULT 0,
      #|  closed_by_name TEXT NOT NULL DEFAULT '',
      #|  closed_at TEXT NOT NULL DEFAULT '',
      #|  exception_disclosed INTEGER NOT NULL DEFAULT 0,
      #|  exception_note TEXT NOT NULL DEFAULT '',
      #|  source_watermark_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, site_id, start_on, end_on)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_periods_site ON cost_periods(workspace_id, domain_id, site_id, status, end_on);
      #|
      #|CREATE TABLE IF NOT EXISTS stock_snapshots (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  period_id TEXT NOT NULL REFERENCES cost_periods(id) ON DELETE CASCADE,
      #|  kind TEXT NOT NULL CHECK(kind IN ('opening','closing')),
      #|  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
      #|  quantity_milli INTEGER NOT NULL CHECK(quantity_milli >= 0),
      #|  unit TEXT NOT NULL DEFAULT 'g',
      #|  cost_minor INTEGER NOT NULL DEFAULT -1,
      #|  counted_by INTEGER NOT NULL DEFAULT 0,
      #|  counted_by_name TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, period_id, kind, ingredient_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS receipt_costs (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  period_id TEXT NOT NULL REFERENCES cost_periods(id) ON DELETE CASCADE,
      #|  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
      #|  quantity_milli INTEGER NOT NULL CHECK(quantity_milli > 0),
      #|  unit TEXT NOT NULL DEFAULT 'g',
      #|  cost_minor INTEGER NOT NULL CHECK(cost_minor >= 0),
      #|  tax_basis TEXT NOT NULL DEFAULT 'tax_included',
      #|  freight_minor INTEGER NOT NULL DEFAULT 0,
      #|  source_system TEXT NOT NULL DEFAULT 'manual',
      #|  source_key TEXT NOT NULL,
      #|  received_on TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, period_id, source_system, source_key)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS quantity_flows (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  period_id TEXT NOT NULL REFERENCES cost_periods(id) ON DELETE CASCADE,
      #|  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
      #|  kind TEXT NOT NULL CHECK(kind IN ('transfer_in','transfer_out','purchase_return')),
      #|  quantity_milli INTEGER NOT NULL CHECK(quantity_milli > 0),
      #|  unit TEXT NOT NULL DEFAULT 'g',
      #|  cost_minor INTEGER NOT NULL DEFAULT 0,
      #|  source_system TEXT NOT NULL DEFAULT 'manual',
      #|  source_key TEXT NOT NULL,
      #|  occurred_on TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, period_id, source_system, source_key, kind)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS dish_mappings (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  site_id TEXT NOT NULL DEFAULT '',
      #|  source_code TEXT NOT NULL,
      #|  source_name TEXT NOT NULL DEFAULT '',
      #|  dish_code TEXT NOT NULL,
      #|  multiplier_milli INTEGER NOT NULL DEFAULT 1000 CHECK(multiplier_milli > 0),
      #|  valid_from TEXT NOT NULL DEFAULT '',
      #|  valid_to TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_dish_map ON dish_mappings(workspace_id, domain_id, source_code);
      #|
      #|CREATE TABLE IF NOT EXISTS sales_rows (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
      #|  period_id TEXT NOT NULL DEFAULT '',
      #|  source_system TEXT NOT NULL DEFAULT 'pos_csv',
      #|  source_key TEXT NOT NULL,
      #|  occurred_at TEXT NOT NULL,
      #|  business_date TEXT NOT NULL,
      #|  source_dish_code TEXT NOT NULL,
      #|  source_dish_name TEXT NOT NULL DEFAULT '',
      #|  dish_code TEXT NOT NULL DEFAULT '',
      #|  channel TEXT NOT NULL DEFAULT 'dine_in',
      #|  order_kind TEXT NOT NULL DEFAULT 'normal' CHECK(order_kind IN ('normal','refund_after_prep','cancel_before_prep','complimentary')),
      #|  quantity_milli INTEGER NOT NULL CHECK(quantity_milli >= 0),
      #|  prepared_quantity_milli INTEGER NOT NULL CHECK(prepared_quantity_milli >= 0),
      #|  unit_price_minor INTEGER NOT NULL DEFAULT 0,
      #|  recipe_version_id TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'imported' CHECK(status IN ('imported','mapped','validated','included','blocked')),
      #|  block_reason TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, site_id, source_system, source_key)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_sales_site_date ON sales_rows(workspace_id, domain_id, site_id, business_date, status);
      #|
      #|CREATE TABLE IF NOT EXISTS known_uses (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  period_id TEXT NOT NULL REFERENCES cost_periods(id) ON DELETE CASCADE,
      #|  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
      #|  kind TEXT NOT NULL CHECK(kind IN ('waste','staff_meal','tasting','promo_sample')),
      #|  quantity_milli INTEGER NOT NULL CHECK(quantity_milli > 0),
      #|  unit TEXT NOT NULL DEFAULT 'g',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  evidence_id TEXT NOT NULL DEFAULT '',
      #|  occurred_on TEXT NOT NULL DEFAULT '',
      #|  recorded_by INTEGER NOT NULL DEFAULT 0,
      #|  recorded_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS cost_snapshots (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  period_id TEXT NOT NULL REFERENCES cost_periods(id) ON DELETE RESTRICT,
      #|  recipe_version_id TEXT NOT NULL REFERENCES recipe_versions(id) ON DELETE RESTRICT,
      #|  dish_code TEXT NOT NULL,
      #|  dish_name TEXT NOT NULL,
      #|  food_cost_minor INTEGER NOT NULL,
      #|  packaging_cost_minor INTEGER NOT NULL DEFAULT 0,
      #|  other_var_cost_minor INTEGER NOT NULL DEFAULT 0,
      #|  unit_cost_minor INTEGER NOT NULL,
      #|  rounding_residual_minor INTEGER NOT NULL DEFAULT 0,
      #|  menu_price_minor INTEGER NOT NULL DEFAULT 0,
      #|  food_cost_rate_bps INTEGER NOT NULL DEFAULT -1,
      #|  cost_known INTEGER NOT NULL DEFAULT 1,
      #|  calc_version TEXT NOT NULL DEFAULT 'v1',
      #|  source_manifest_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, period_id, recipe_version_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS usage_variances (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  period_id TEXT NOT NULL REFERENCES cost_periods(id) ON DELETE CASCADE,
      #|  ingredient_id TEXT NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
      #|  opening_milli INTEGER NOT NULL DEFAULT 0,
      #|  receipts_milli INTEGER NOT NULL DEFAULT 0,
      #|  transfer_in_milli INTEGER NOT NULL DEFAULT 0,
      #|  purchase_return_milli INTEGER NOT NULL DEFAULT 0,
      #|  transfer_out_milli INTEGER NOT NULL DEFAULT 0,
      #|  closing_milli INTEGER NOT NULL DEFAULT 0,
      #|  actual_milli INTEGER NOT NULL DEFAULT 0,
      #|  theory_milli INTEGER NOT NULL DEFAULT 0,
      #|  known_milli INTEGER NOT NULL DEFAULT 0,
      #|  unexplained_milli INTEGER NOT NULL DEFAULT 0,
      #|  unit_price_known INTEGER NOT NULL DEFAULT 1,
      #|  unit_price_per_base_str TEXT NOT NULL DEFAULT '',
      #|  actual_cost_minor INTEGER NOT NULL DEFAULT 0,
      #|  theory_cost_minor INTEGER NOT NULL DEFAULT 0,
      #|  known_cost_minor INTEGER NOT NULL DEFAULT 0,
      #|  unexplained_cost_minor INTEGER NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','needs_investigation','reviewed')),
      #|  review_reason TEXT NOT NULL DEFAULT '',
      #|  evidence_id TEXT NOT NULL DEFAULT '',
      #|  reviewed_by INTEGER NOT NULL DEFAULT 0,
      #|  reviewed_by_name TEXT NOT NULL DEFAULT '',
      #|  reviewed_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  UNIQUE(workspace_id, domain_id, period_id, ingredient_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS period_adjustments (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'ws_default',
      #|  domain_id TEXT NOT NULL DEFAULT 'foodcost',
      #|  original_period_id TEXT NOT NULL REFERENCES cost_periods(id) ON DELETE RESTRICT,
      #|  current_period_id TEXT NOT NULL REFERENCES cost_periods(id) ON DELETE RESTRICT,
      #|  ingredient_id TEXT NOT NULL DEFAULT '',
      #|  delta_quantity_milli INTEGER NOT NULL DEFAULT 0,
      #|  delta_cost_minor INTEGER NOT NULL DEFAULT 0,
      #|  reason TEXT NOT NULL,
      #|  delta_manifest_json TEXT NOT NULL DEFAULT '{}',
      #|  reviewer_id INTEGER NOT NULL,
      #|  reviewer_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  row_version INTEGER NOT NULL DEFAULT 1
      #|);
    ),
  )
}

///|
pub fn Store::write_audit(
  self : Store,
  actor : AuthUser,
  action : String,
  entity_type : String,
  entity_id : String,
  before_version~ : Int32 = 0,
  after_version~ : Int32 = 0,
  reason~ : String = "",
  source~ : String = "api",
  request_id~ : String = "",
  detail~ : Json = Json::object(Map([])),
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events(id,workspace_id,domain_id,actor_id,actor_name,action,entity_type,entity_id,before_version,after_version,reason,source,request_id,detail_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_int(stmt, 4, actor.userid)
  bind_str(stmt, 5, actor.nickname)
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
/// C3 Idempotency check: returns Some((status, json)) if replayed with identical payload;
/// raises 409 Conflict if same key was used with a different payload.
pub fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  scope : String,
  payload_hash : String,
) -> (Int32, Json)? raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE workspace_id=? AND domain_id=? AND idem_key=? AND scope=?",
  )
  bind_str(stmt, 1, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 2, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 3, idem_key)
  bind_str(stmt, 4, scope)
  let mut found : (String, Int32, String)? = None
  if step_row(stmt) {
    found = Some((col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2)))
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => None
    Some((saved_hash, code, resp_str)) => {
      if saved_hash != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_CONFLICT",
          "相同 Idempotency-Key 携带了不同的请求载荷，操作已拒绝",
        )
      }
      let parsed = @json.parse(resp_str) catch { _ => Json::object(Map([])) }
      Some((code, parsed))
    }
  }
}

///|
pub fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  scope : String,
  payload_hash : String,
  status_code : Int32,
  response : Json,
) -> Unit raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys(id,workspace_id,domain_id,idem_key,scope,payload_hash,status_code,response_json,created_at,updated_at,row_version) VALUES(?,?,?,?,?,?,?,?,?,?,1)",
  )
  bind_str(stmt, 1, next_id("idem"))
  bind_str(stmt, 2, DEFAULT_WORKSPACE_ID)
  bind_str(stmt, 3, DEFAULT_DOMAIN_ID)
  bind_str(stmt, 4, idem_key)
  bind_str(stmt, 5, scope)
  bind_str(stmt, 6, payload_hash)
  bind_int(stmt, 7, status_code)
  bind_str(stmt, 8, response.stringify())
  bind_str(stmt, 9, now)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
}

///|
/// Rich Chinese demo seed data:
/// - "山海小馆·杭州店" (site_hz_shanhai) + "山海小馆·上海静安店" (site_sh_shanhai)
/// - 厨师长方远 (301), 成本员吴杉 (302), 复核人许恬 (303), 门店主管周衡 (304)
/// - DC-001 香煎鸡腿饭: 160g net chicken @ 80% yield = 200g gross @ 20.00 CNY/kg = 4.00 CNY
///   + 2.00 CNY other ingredients = 6.00 CNY standard food cost, menu price 20.00 CNY -> 30.00%
/// - 2027-03 period (period_2027_03_hz): opening 10kg, receipt 20kg, closing 8kg -> actual 22kg (440 CNY),
///   100 prepared sales -> theory 20kg (400 CNY), known uses 1kg waste + 0.5kg staff_meal = 1.5kg (30 CNY),
///   unexplained = 0.5kg (10 CNY).
pub fn Store::seed_demo_data(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now = "2027-03-31T09:00:00Z"
  exec_sql(
    self.conn,
    (
      #|INSERT INTO app_settings(id,workspace_id,domain_id,default_currency,default_cost_basis,default_timezone,variance_alert_pct_bps,retention_days,config_json,created_at,updated_at,row_version)
      #|VALUES('cfg_default','ws_default','foodcost','CNY','tax_included','Asia/Shanghai',300,365,'{"allow_negative_variance":true,"rounding_mode":"half_up"}','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1);
      #|
      #|INSERT INTO templates(id,workspace_id,domain_id,kind,name,description,created_at,updated_at,row_version) VALUES
      #|('tpl_sales','ws_default','foodcost','sales','POS 销售导入标准模板','含订单来源键、发生时间、门店菜码、销量、已出餐量与退单类型','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('tpl_receipts','ws_default','foodcost','receipts','采购收货成本副本模板','含来源键、原料编码、数量、单位与含税成本','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('tpl_ingredients','ws_default','foodcost','ingredients','原料与净料率主数据模板','含原料编码、名称、基础单位、默认净料率与规格','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1);
      #|
      #|INSERT INTO template_versions(id,workspace_id,domain_id,template_id,version_no,columns_json,sample_csv,created_at,updated_at,row_version) VALUES
      #|('tplv_sales_1','ws_default','foodcost','tpl_sales',1,'["source_key","occurred_at","source_dish_code","source_dish_name","quantity","prepared_quantity","order_kind","channel","unit_price_yuan"]','source_key,occurred_at,source_dish_code,source_dish_name,quantity,prepared_quantity,order_kind,channel,unit_price_yuan\nPOS-202703-001,2027-03-10T12:15:00Z,DC-001,香煎鸡腿饭,10,10,normal,dine_in,20.00\nPOS-202703-002,2027-03-12T18:30:00Z,DC-001,香煎鸡腿饭,2,2,refund_after_prep,delivery,20.00','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('tplv_receipts_1','ws_default','foodcost','tpl_receipts',1,'["source_key","ingredient_code","quantity","unit","cost_yuan","received_on"]','source_key,ingredient_code,quantity,unit,cost_yuan,received_on\nPO-202703-01,ING-001,20,kg,400.00,2027-03-05','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('tplv_ing_1','ws_default','foodcost','tpl_ingredients',1,'["code","name","category","cost_category","base_unit","purchase_unit","yield_pct","brand_spec"]','code,name,category,cost_category,base_unit,purchase_unit,yield_pct,brand_spec\nING-001,去骨鸡腿肉,protein,food,g,kg,80,冰鲜琵琶腿 2kg/袋','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1);
      #|
      #|INSERT INTO role_bindings(id,workspace_id,domain_id,user_id,role,site_id,created_at,updated_at,row_version) VALUES
      #|('rb_fangyuan','ws_default','foodcost',301,'chef','site_hz_shanhai','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('rb_wushan','ws_default','foodcost',302,'cost_accountant','site_hz_shanhai','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('rb_xutian','ws_default','foodcost',303,'reviewer','site_hz_shanhai','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('rb_zhouheng','ws_default','foodcost',304,'store_manager','site_hz_shanhai','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1);
      #|
      #|INSERT INTO sites(id,workspace_id,domain_id,code,name,timezone,currency,manager_id,manager_name,status,created_at,updated_at,row_version) VALUES
      #|('site_hz_shanhai','ws_default','foodcost','HZ-01','山海小馆·杭州店','Asia/Shanghai','CNY',304,'周衡','active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1),
      #|('site_sh_shanhai','ws_default','foodcost','SH-01','山海小馆·上海静安店','Asia/Shanghai','CNY',305,'陈澜','active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1);
      #|
      #|INSERT INTO ingredients(id,workspace_id,domain_id,code,name,category,cost_category,brand_spec,purchase_unit,base_unit,quantity_scale,default_yield_scaled,status,created_at,updated_at,row_version) VALUES
      #|('ing_chicken','ws_default','foodcost','ING-001','去骨鸡腿肉','protein','food','圣农冰鲜去骨鸡腿 2kg/袋','kg','g',1000,8000,'active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1),
      #|('ing_side_mix','ws_default','foodcost','ING-002','五常香米与配菜组合','grain','food','五常稻花香25kg/袋+时蔬配料','kg','g',1000,10000,'active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1),
      #|('ing_soy_base','ws_default','foodcost','ING-003','酿造生抽基底','seasoning','food','海天特级生抽 1.9L/桶','l','ml',1000,10000,'active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1),
      #|('ing_oil','ws_default','foodcost','ING-004','非转基因菜籽油','oil','food','金龙鱼菜籽油 5L/桶','l','ml',1000,10000,'active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1),
      #|('ing_beef','ws_default','foodcost','ING-005','谷饲精选牛腩','protein','food','澳洲原切牛腩 5kg/箱','kg','g',1000,7500,'active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1),
      #|('ing_box','ws_default','foodcost','ING-006','外卖环保双格餐盒','packaging','packaging','1000ml 可降解餐盒 50套/箱','box','pcs',1000,10000,'active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1),
      #|('ing_milk','ws_default','foodcost','ING-007','低温鲜牛奶','dairy','food','鲜奶 1L/盒（无密度换算演示）','l','ml',1000,10000,'active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1),
      #|('ing_truffle','ws_default','foodcost','ING-008','黑松露酱（缺价演示）','seasoning','food','进口黑松露酱 500g/瓶','g','g',1000,10000,'active','2027-01-01T00:00:00Z','2027-03-31T09:00:00Z',1);
      #|
      #|INSERT INTO unit_conversions(id,workspace_id,domain_id,ingredient_id,from_unit,to_unit,numerator,denominator,valid_from,valid_to,note,created_at,updated_at,row_version) VALUES
      #|('uc_chicken_bag','ws_default','foodcost','ing_chicken','bag','g',2000,1,'2027-01-01','','1袋去骨鸡腿肉=2000g','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('uc_oil_density','ws_default','foodcost','ing_oil','l','g',920,1,'2027-01-01','','菜籽油专属密度 1L=920g','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('uc_oil_g_ml','ws_default','foodcost','ing_oil','g','ml',1000,920,'2027-01-01','','菜籽油专属密度 920g=1000ml','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('uc_box_pack','ws_default','foodcost','ing_box','box','pcs',50,1,'2027-01-01','','1箱餐盒=50套','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1);
      #|
      #|INSERT INTO yield_versions(id,workspace_id,domain_id,ingredient_id,version_no,net_yield_scaled,effective_on,test_source,season_tag,recorded_by,recorded_by_name,created_at,updated_at,row_version) VALUES
      #|('yv_chicken_1','ws_default','foodcost','ing_chicken',1,8000,'2027-01-01','2027-01-05 厨师长方远实测：20kg 毛鸡腿修筋去皮出净肉 16kg','全年标准',301,'方远','2027-01-05T08:00:00Z','2027-01-05T08:00:00Z',1),
      #|('yv_side_1','ws_default','foodcost','ing_side_mix',1,10000,'2027-01-01','标准配菜净料直配 100%','全年标准',301,'方远','2027-01-05T08:00:00Z','2027-01-05T08:00:00Z',1),
      #|('yv_beef_1','ws_default','foodcost','ing_beef',1,7500,'2027-01-01','牛腩焯水修油实测出成率 75%','春季实测',301,'方远','2027-01-05T08:00:00Z','2027-01-05T08:00:00Z',1),
      #|('yv_oil_1','ws_default','foodcost','ing_oil',1,10000,'2027-01-01','桶装油净料率 100%','全年标准',301,'方远','2027-01-05T08:00:00Z','2027-01-05T08:00:00Z',1),
      #|('yv_soy_1','ws_default','foodcost','ing_soy_base',1,10000,'2027-01-01','生抽净料率 100%','全年标准',301,'方远','2027-01-05T08:00:00Z','2027-01-05T08:00:00Z',1);
      #|
      #|INSERT INTO recipe_versions(id,workspace_id,domain_id,dish_code,dish_name,channel,is_subrecipe,version_no,revision_no,site_id,output_quantity_milli,output_unit,effective_from,effective_to,status,submitted_by,submitted_by_name,reviewed_by,reviewed_by_name,review_comment,notes,created_at,updated_at,row_version) VALUES
      #|('rv_sauce_v1','ws_default','foodcost','SR-001','秘制照烧汁（半成品）','subrecipe',1,1,1,'site_hz_shanhai',1000000,'ml','2027-01-01','','active',301,'方远',303,'许恬','核验通过，按 1000ml 批次产出分摊','一次熬制产出 1000ml 照烧汁','2027-01-06T08:00:00Z','2027-01-06T10:00:00Z',1),
      #|('rv_dc001_v1','ws_default','foodcost','DC-001','香煎鸡腿饭','dine_in',0,1,1,'site_hz_shanhai',1000,'portion','2027-01-01','','active',301,'方远',303,'许恬','标准卡复核通过：净鸡肉160g/80%=毛200g，食材成本6.00元','招牌主食：净鸡腿肉 160g + 五常香米配菜 200g','2027-01-06T09:00:00Z','2027-01-06T11:00:00Z',1),
      #|('rv_dc002_v1','ws_default','foodcost','DC-002','招牌黑椒牛腩饭（外卖）','delivery',0,1,1,'site_hz_shanhai',1000,'portion','2027-01-01','','active',301,'方远',303,'许恬','半成品照烧汁与外卖餐盒成本已分列','含半成品 SR-001 照烧汁 40ml + 外卖环保餐盒 1 套','2027-01-10T09:00:00Z','2027-01-10T11:00:00Z',1),
      #|('rv_dc001_sh_v1','ws_default','foodcost','DC-001','香煎鸡腿饭','dine_in',0,1,1,'site_sh_shanhai',1000,'portion','2027-01-01','','active',301,'方远',303,'许恬','上海店同步配方版','上海静安店基准版','2027-01-12T09:00:00Z','2027-01-12T11:00:00Z',1);
      #|
      #|INSERT INTO recipe_lines(id,workspace_id,domain_id,recipe_version_id,line_no,ingredient_id,subrecipe_version_id,net_quantity_milli,input_unit,yield_version_id,yield_override_scaled,cost_category,note,created_at,updated_at,row_version) VALUES
      #|('rl_sauce_1','ws_default','foodcost','rv_sauce_v1',1,'ing_soy_base','',800000,'ml','yv_soy_1',0,'food','生抽基底 800ml','2027-01-06T08:00:00Z','2027-01-06T08:00:00Z',1),
      #|('rl_sauce_2','ws_default','foodcost','rv_sauce_v1',2,'ing_oil','',200000,'ml','yv_oil_1',0,'food','提香菜籽油 200ml','2027-01-06T08:00:00Z','2027-01-06T08:00:00Z',1),
      #|('rl_dc001_1','ws_default','foodcost','rv_dc001_v1',1,'ing_chicken','',160000,'g','yv_chicken_1',0,'food','净鸡腿肉 160g（80%净料率折毛料200g）','2027-01-06T09:00:00Z','2027-01-06T09:00:00Z',1),
      #|('rl_dc001_2','ws_default','foodcost','rv_dc001_v1',2,'ing_side_mix','',200000,'g','yv_side_1',0,'food','五常香米与配菜组合 200g（标准成本2.00元）','2027-01-06T09:00:00Z','2027-01-06T09:00:00Z',1),
      #|('rl_dc002_1','ws_default','foodcost','rv_dc002_v1',1,'ing_beef','',120000,'g','yv_beef_1',0,'food','净牛腩 120g（75%净料率折毛料160g）','2027-01-10T09:00:00Z','2027-01-10T09:00:00Z',1),
      #|('rl_dc002_2','ws_default','foodcost','rv_dc002_v1',2,'ing_side_mix','',200000,'g','yv_side_1',0,'food','香米配菜 200g','2027-01-10T09:00:00Z','2027-01-10T09:00:00Z',1),
      #|('rl_dc002_3','ws_default','foodcost','rv_dc002_v1',3,'','rv_sauce_v1',40000,'ml','',0,'food','半成品照烧汁 40ml','2027-01-10T09:00:00Z','2027-01-10T09:00:00Z',1),
      #|('rl_dc002_4','ws_default','foodcost','rv_dc002_v1',4,'ing_box','',1000,'pcs','',0,'packaging','外卖双格餐盒 1 套','2027-01-10T09:00:00Z','2027-01-10T09:00:00Z',1),
      #|('rl_dc001_sh_1','ws_default','foodcost','rv_dc001_sh_v1',1,'ing_chicken','',160000,'g','yv_chicken_1',0,'food','上海店净鸡腿肉 160g','2027-01-12T09:00:00Z','2027-01-12T09:00:00Z',1),
      #|('rl_dc001_sh_2','ws_default','foodcost','rv_dc001_sh_v1',2,'ing_side_mix','',200000,'g','yv_side_1',0,'food','上海店香米配菜 200g','2027-01-12T09:00:00Z','2027-01-12T09:00:00Z',1);
      #|
      #|INSERT INTO menu_prices(id,workspace_id,domain_id,dish_code,site_id,price_minor,currency,tax_basis,effective_on,created_at,updated_at,row_version) VALUES
      #|('mp_dc001_hz','ws_default','foodcost','DC-001','site_hz_shanhai',2000,'CNY','tax_included','2027-01-01','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('mp_dc002_hz','ws_default','foodcost','DC-002','site_hz_shanhai',3600,'CNY','tax_included','2027-01-01','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('mp_dc001_sh','ws_default','foodcost','DC-001','site_sh_shanhai',2400,'CNY','tax_included','2027-01-01','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1);
      #|
      #|INSERT INTO dish_mappings(id,workspace_id,domain_id,site_id,source_code,source_name,dish_code,multiplier_milli,valid_from,valid_to,created_at,updated_at,row_version) VALUES
      #|('dm_pos_001','ws_default','foodcost','site_hz_shanhai','POS-CHICKEN-01','招牌香煎鸡腿饭(堂食)','DC-001',1000,'2027-01-01','','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1),
      #|('dm_pos_002','ws_default','foodcost','site_hz_shanhai','POS-BEEF-DLV','黑椒牛腩饭(外卖)','DC-002',1000,'2027-01-01','','2027-01-01T00:00:00Z','2027-01-01T00:00:00Z',1);
      #|
      #|INSERT INTO cost_periods(id,workspace_id,domain_id,site_id,name,start_on,end_on,currency,cost_basis,freight_included,status,submitted_by,submitted_by_name,closed_by,closed_by_name,closed_at,exception_disclosed,exception_note,source_watermark_json,created_at,updated_at,row_version) VALUES
      #|('period_2027_03_hz','ws_default','foodcost','site_hz_shanhai','2027年3月 · 山海小馆·杭州店','2027-03-01','2027-03-31','CNY','tax_included',1,'reconciling',0,'',0,'','',0,'','{}','2027-03-01T00:00:00Z','2027-03-31T08:00:00Z',1),
      #|('period_2027_04_hz','ws_default','foodcost','site_hz_shanhai','2027年4月 · 山海小馆·杭州店','2027-04-01','2027-04-30','CNY','tax_included',1,'open',0,'',0,'','',0,'','{}','2027-04-01T00:00:00Z','2027-04-01T00:00:00Z',1),
      #|('period_2027_03_sh','ws_default','foodcost','site_sh_shanhai','2027年3月 · 山海小馆·上海静安店','2027-03-01','2027-03-31','CNY','tax_included',1,'reconciling',0,'',0,'','',0,'','{}','2027-03-01T00:00:00Z','2027-03-31T08:00:00Z',1);
      #|
      #|INSERT INTO stock_snapshots(id,workspace_id,domain_id,period_id,kind,ingredient_id,quantity_milli,unit,cost_minor,counted_by,counted_by_name,note,created_at,updated_at,row_version) VALUES
      #|('ss_hz_open_chick','ws_default','foodcost','period_2027_03_hz','opening','ing_chicken',10000000,'g',20000,302,'吴杉','3月期初盘点 10kg @ 20.00元/kg','2027-03-01T08:00:00Z','2027-03-01T08:00:00Z',1),
      #|('ss_hz_close_chick','ws_default','foodcost','period_2027_03_hz','closing','ing_chicken',8000000,'g',16000,302,'吴杉','3月期末盘点 8kg','2027-03-31T22:00:00Z','2027-03-31T22:00:00Z',1),
      #|('ss_hz_open_side','ws_default','foodcost','period_2027_03_hz','opening','ing_side_mix',10000000,'g',10000,302,'吴杉','3月期初香米配菜 10kg @ 10.00元/kg','2027-03-01T08:00:00Z','2027-03-01T08:00:00Z',1),
      #|('ss_hz_close_side','ws_default','foodcost','period_2027_03_hz','closing','ing_side_mix',10000000,'g',10000,302,'吴杉','3月期末香米配菜 10kg','2027-03-31T22:00:00Z','2027-03-31T22:00:00Z',1),
      #|('ss_hz_open_beef','ws_default','foodcost','period_2027_03_hz','opening','ing_beef',5000000,'g',30000,302,'吴杉','3月期初牛腩 5kg @ 60.00元/kg','2027-03-01T08:00:00Z','2027-03-01T08:00:00Z',1),
      #|('ss_hz_close_beef','ws_default','foodcost','period_2027_03_hz','closing','ing_beef',5000000,'g',30000,302,'吴杉','3月期末牛腩 5kg','2027-03-31T22:00:00Z','2027-03-31T22:00:00Z',1),
      #|('ss_hz_open_soy','ws_default','foodcost','period_2027_03_hz','opening','ing_soy_base',5000000,'ml',7500,302,'吴杉','生抽期初 5L @ 15.00元/L','2027-03-01T08:00:00Z','2027-03-01T08:00:00Z',1),
      #|('ss_hz_close_soy','ws_default','foodcost','period_2027_03_hz','closing','ing_soy_base',5000000,'ml',7500,302,'吴杉','生抽期末 5L','2027-03-31T22:00:00Z','2027-03-31T22:00:00Z',1),
      #|('ss_hz_open_oil','ws_default','foodcost','period_2027_03_hz','opening','ing_oil',5000000,'ml',7500,302,'吴杉','菜籽油期初 5L @ 15.00元/L','2027-03-01T08:00:00Z','2027-03-01T08:00:00Z',1),
      #|('ss_hz_close_oil','ws_default','foodcost','period_2027_03_hz','closing','ing_oil',5000000,'ml',7500,302,'吴杉','菜籽油期末 5L','2027-03-31T22:00:00Z','2027-03-31T22:00:00Z',1),
      #|('ss_hz_open_box','ws_default','foodcost','period_2027_03_hz','opening','ing_box',200000,'pcs',30000,302,'吴杉','餐盒期初 200套 @ 1.50元/套','2027-03-01T08:00:00Z','2027-03-01T08:00:00Z',1),
      #|('ss_hz_close_box','ws_default','foodcost','period_2027_03_hz','closing','ing_box',200000,'pcs',30000,302,'吴杉','餐盒期末 200套','2027-03-31T22:00:00Z','2027-03-31T22:00:00Z',1),
      #|('ss_sh_open_chick','ws_default','foodcost','period_2027_03_sh','opening','ing_chicken',12000000,'g',26400,305,'陈澜','上海店鸡肉期初 12kg @ 22.00元/kg','2027-03-01T08:00:00Z','2027-03-01T08:00:00Z',1),
      #|('ss_sh_close_chick','ws_default','foodcost','period_2027_03_sh','closing','ing_chicken',10000000,'g',22000,305,'陈澜','上海店鸡肉期末 10kg','2027-03-31T22:00:00Z','2027-03-31T22:00:00Z',1),
      #|('ss_sh_open_side','ws_default','foodcost','period_2027_03_sh','opening','ing_side_mix',10000000,'g',11000,305,'陈澜','上海店香米配菜期初 10kg @ 11.00元/kg','2027-03-01T08:00:00Z','2027-03-01T08:00:00Z',1),
      #|('ss_sh_close_side','ws_default','foodcost','period_2027_03_sh','closing','ing_side_mix',8000000,'g',8800,305,'陈澜','上海店香米配菜期末 8kg','2027-03-31T22:00:00Z','2027-03-31T22:00:00Z',1);
      #|
      #|INSERT INTO receipt_costs(id,workspace_id,domain_id,period_id,ingredient_id,quantity_milli,unit,cost_minor,tax_basis,freight_minor,source_system,source_key,received_on,note,created_at,updated_at,row_version) VALUES
      #|('rc_hz_chick_1','ws_default','foodcost','period_2027_03_hz','ing_chicken',20000000,'g',40000,'tax_included',0,'procurement_copy','PO-HZ-202703-001','2027-03-08','3月采购去骨鸡腿肉 20kg @ 20.00元/kg','2027-03-08T10:00:00Z','2027-03-08T10:00:00Z',1),
      #|('rc_hz_side_1','ws_default','foodcost','period_2027_03_hz','ing_side_mix',20000000,'g',20000,'tax_included',0,'procurement_copy','PO-HZ-202703-002','2027-03-09','3月采购五常香米与配菜 20kg @ 10.00元/kg','2027-03-09T10:00:00Z','2027-03-09T10:00:00Z',1),
      #|('rc_sh_chick_1','ws_default','foodcost','period_2027_03_sh','ing_chicken',15000000,'g',33000,'tax_included',0,'procurement_copy','PO-SH-202703-001','2027-03-10','上海店采购鸡腿肉 15kg @ 22.00元/kg','2027-03-10T10:00:00Z','2027-03-10T10:00:00Z',1);
      #|
      #|INSERT INTO sales_rows(id,workspace_id,domain_id,site_id,period_id,source_system,source_key,occurred_at,business_date,source_dish_code,source_dish_name,dish_code,channel,order_kind,quantity_milli,prepared_quantity_milli,unit_price_minor,recipe_version_id,status,block_reason,created_at,updated_at,row_version) VALUES
      #|('sr_hz_001','ws_default','foodcost','site_hz_shanhai','period_2027_03_hz','pos_csv','POS-HZ-202703-001','2027-03-10T12:00:00Z','2027-03-10','DC-001','香煎鸡腿饭','DC-001','dine_in','normal',100000,100000,2000,'rv_dc001_v1','included','','2027-03-10T22:00:00Z','2027-03-10T22:00:00Z',1),
      #|('sr_sh_001','ws_default','foodcost','site_sh_shanhai','period_2027_03_sh','pos_csv','POS-SH-202703-001','2027-03-15T12:00:00Z','2027-03-15','DC-001','香煎鸡腿饭','DC-001','dine_in','normal',80000,80000,2400,'rv_dc001_sh_v1','included','','2027-03-15T22:00:00Z','2027-03-15T22:00:00Z',1);
      #|
      #|INSERT INTO known_uses(id,workspace_id,domain_id,period_id,ingredient_id,kind,quantity_milli,unit,reason,evidence_id,occurred_on,recorded_by,recorded_by_name,created_at,updated_at,row_version) VALUES
      #|('ku_hz_waste_1','ws_default','foodcost','period_2027_03_hz','ing_chicken','waste',1000000,'g','冷库除霜异常致 1kg 鸡腿肉变质报损','ev_hz_waste_01','2027-03-18',301,'方远','2027-03-18T15:00:00Z','2027-03-18T15:00:00Z',1),
      #|('ku_hz_staff_1','ws_default','foodcost','period_2027_03_hz','ing_chicken','staff_meal',500000,'g','3月中旬门店晚班员工餐领用 0.5kg','ev_hz_staff_01','2027-03-20',304,'周衡','2027-03-20T17:00:00Z','2027-03-20T17:00:00Z',1);
      #|
      #|INSERT INTO audit_events(id,workspace_id,domain_id,actor_id,actor_name,action,entity_type,entity_id,before_version,after_version,reason,source,request_id,detail_json,created_at) VALUES
      #|('aud_seed_1','ws_default','foodcost',301,'方远','recipe.activate','recipe_version','rv_dc001_v1',0,1,'首发标准菜谱生效：香煎鸡腿饭 DC-001 v1','seed','req_seed_1','{"dish_code":"DC-001","site_id":"site_hz_shanhai"}','2027-01-06T11:00:00Z'),
      #|('aud_seed_2','ws_default','foodcost',302,'吴杉','period.open','cost_period','period_2027_03_hz',0,1,'开启2027年3月成本核算期间','seed','req_seed_2','{"site_id":"site_hz_shanhai","currency":"CNY"}','2027-03-01T08:00:00Z');
    ),
  )
  let _ = now
}
