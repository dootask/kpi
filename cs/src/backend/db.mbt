///|
/// SQLite WAL persistence layer, schema initialization, and rich Chinese demo
/// seed data ("启程软件服务") for Customer Success & Renewal Health (cs).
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
fn col_double(stmt : @sqlite3.Statement, index : Int32) -> Double {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Real(d) => d
    @sqlite3.Integer(i) => i.to_double()
    @sqlite3.Text(s) => @string.parse_double(s) catch { _ => 0.0 }
    _ => 0.0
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
fn bind_double(stmt : @sqlite3.Statement, index : Int32, val : Double) -> Unit {
  stmt.bind(index~, @sqlite3.Real(val)) catch { _ => () }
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
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    (
      #|CREATE TABLE IF NOT EXISTS customers (
      #|  id TEXT PRIMARY KEY,
      #|  workspace_id TEXT NOT NULL DEFAULT 'default',
      #|  domain_id TEXT NOT NULL DEFAULT 'cs',
      #|  code TEXT NOT NULL,
      #|  source TEXT NOT NULL,
      #|  external_key TEXT NOT NULL,
      #|  name TEXT NOT NULL,
      #|  segment TEXT NOT NULL CHECK(segment IN ('enterprise','growth','smb')),
      #|  csm_id INTEGER NOT NULL DEFAULT 0,
      #|  csm_name TEXT NOT NULL DEFAULT '',
      #|  backup_csm_id INTEGER NOT NULL DEFAULT 0,
      #|  backup_csm_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('draft','onboarding','adopting','live','at_risk','paused','churned','merged')),
      #|  merged_into TEXT REFERENCES customers(id),
      #|  success_goal TEXT NOT NULL DEFAULT '',
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(workspace_id, domain_id, source, external_key)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS customer_aliases (
      #|  id TEXT PRIMARY KEY,
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  alias_code TEXT NOT NULL,
      #|  alias_name TEXT NOT NULL,
      #|  source_customer_id TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS service_instances (
      #|  id TEXT PRIMARY KEY,
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  product_key TEXT NOT NULL,
      #|  product_name TEXT NOT NULL DEFAULT '',
      #|  start_on TEXT NOT NULL,
      #|  end_on TEXT NOT NULL,
      #|  contract_ref TEXT NOT NULL DEFAULT '',
      #|  currency TEXT NOT NULL DEFAULT 'CNY',
      #|  reference_amount_minor INTEGER NOT NULL DEFAULT 0,
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','expired','churned')),
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS contacts (
      #|  id TEXT PRIMARY KEY,
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  name TEXT NOT NULL,
      #|  role TEXT NOT NULL DEFAULT '',
      #|  phone TEXT NOT NULL DEFAULT '',
      #|  email TEXT NOT NULL DEFAULT '',
      #|  is_key INTEGER NOT NULL DEFAULT 0,
      #|  visibility TEXT NOT NULL DEFAULT 'restricted' CHECK(visibility IN ('restricted','team')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS success_plans (
      #|  id TEXT PRIMARY KEY,
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  template_version TEXT NOT NULL DEFAULT 'onboarding-v1',
      #|  goal TEXT NOT NULL,
      #|  owner_id INTEGER NOT NULL DEFAULT 0,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('draft','active','completed','aborted')),
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS milestones (
      #|  id TEXT PRIMARY KEY,
      #|  plan_id TEXT NOT NULL REFERENCES success_plans(id),
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  milestone_key TEXT NOT NULL,
      #|  title TEXT NOT NULL,
      #|  baseline TEXT NOT NULL DEFAULT '',
      #|  target TEXT NOT NULL DEFAULT '',
      #|  original_due_on TEXT NOT NULL,
      #|  due_on TEXT NOT NULL,
      #|  status TEXT NOT NULL CHECK(status IN ('pending','working','submitted','verified')),
      #|  internal_owner_id INTEGER NOT NULL DEFAULT 0,
      #|  internal_owner_name TEXT NOT NULL DEFAULT '',
      #|  customer_owner_name TEXT NOT NULL DEFAULT '',
      #|  evidence_ref TEXT NOT NULL DEFAULT '',
      #|  outcome_summary TEXT NOT NULL DEFAULT '',
      #|  variance_note TEXT NOT NULL DEFAULT '',
      #|  linked_task_id TEXT NOT NULL DEFAULT '',
      #|  submitted_by INTEGER NOT NULL DEFAULT 0,
      #|  submitted_by_name TEXT NOT NULL DEFAULT '',
      #|  submitted_at TEXT NOT NULL DEFAULT '',
      #|  verified_by INTEGER NOT NULL DEFAULT 0,
      #|  verified_by_name TEXT NOT NULL DEFAULT '',
      #|  verified_at TEXT NOT NULL DEFAULT '',
      #|  extension_count INTEGER NOT NULL DEFAULT 0,
      #|  extension_reason TEXT NOT NULL DEFAULT '',
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS touchpoints (
      #|  id TEXT PRIMARY KEY,
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  kind TEXT NOT NULL,
      #|  occurred_at TEXT NOT NULL,
      #|  summary TEXT NOT NULL,
      #|  next_on TEXT NOT NULL DEFAULT '',
      #|  author_id INTEGER NOT NULL DEFAULT 0,
      #|  author_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS cs_actions (
      #|  id TEXT PRIMARY KEY,
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  milestone_id TEXT NOT NULL DEFAULT '',
      #|  title TEXT NOT NULL,
      #|  owner_id INTEGER NOT NULL DEFAULT 0,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  due_on TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','done','cancelled')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS scorecard_versions (
      #|  id TEXT PRIMARY KEY,
      #|  segment TEXT NOT NULL,
      #|  version_no INTEGER NOT NULL,
      #|  title TEXT NOT NULL DEFAULT '',
      #|  weight_activity INTEGER NOT NULL,
      #|  weight_adoption INTEGER NOT NULL,
      #|  weight_support INTEGER NOT NULL,
      #|  weight_feedback INTEGER NOT NULL,
      #|  green_min INTEGER NOT NULL DEFAULT 80,
      #|  yellow_min INTEGER NOT NULL DEFAULT 60,
      #|  freshness_activity_days INTEGER NOT NULL DEFAULT 30,
      #|  freshness_adoption_days INTEGER NOT NULL DEFAULT 30,
      #|  freshness_support_days INTEGER NOT NULL DEFAULT 30,
      #|  freshness_feedback_days INTEGER NOT NULL DEFAULT 60,
      #|  min_coverage_pct INTEGER NOT NULL DEFAULT 80,
      #|  status TEXT NOT NULL CHECK(status IN ('draft','published','archived')),
      #|  published_by INTEGER NOT NULL DEFAULT 0,
      #|  published_by_name TEXT NOT NULL DEFAULT '',
      #|  published_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(segment, version_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS metric_observations (
      #|  id TEXT PRIMARY KEY,
      #|  service_id TEXT NOT NULL REFERENCES service_instances(id),
      #|  metric_key TEXT NOT NULL CHECK(metric_key IN ('activity','adoption','support','feedback')),
      #|  period TEXT NOT NULL,
      #|  value_scaled REAL NOT NULL,
      #|  source_key TEXT NOT NULL,
      #|  quality TEXT NOT NULL DEFAULT 'verified',
      #|  revision_no INTEGER NOT NULL DEFAULT 1,
      #|  observed_at TEXT NOT NULL,
      #|  note TEXT NOT NULL DEFAULT '',
      #|  recorded_by INTEGER NOT NULL DEFAULT 0,
      #|  recorded_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(service_id, source_key, revision_no)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS health_snapshots (
      #|  id TEXT PRIMARY KEY,
      #|  service_id TEXT NOT NULL REFERENCES service_instances(id),
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  as_of TEXT NOT NULL,
      #|  scorecard_version_id TEXT NOT NULL REFERENCES scorecard_versions(id),
      #|  score_scaled REAL NOT NULL,
      #|  coverage_scaled REAL NOT NULL,
      #|  estimated INTEGER NOT NULL DEFAULT 0,
      #|  band TEXT NOT NULL CHECK(band IN ('green','yellow','red','unknown')),
      #|  explanation_json TEXT NOT NULL,
      #|  owner_snapshot_id INTEGER NOT NULL DEFAULT 0,
      #|  owner_snapshot_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(service_id, as_of, scorecard_version_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS signals (
      #|  id TEXT PRIMARY KEY,
      #|  service_id TEXT NOT NULL REFERENCES service_instances(id),
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  rule_key TEXT NOT NULL,
      #|  episode_no INTEGER NOT NULL DEFAULT 1,
      #|  state TEXT NOT NULL CHECK(state IN ('open','acknowledged','resolved')),
      #|  severity TEXT NOT NULL DEFAULT 'warning',
      #|  title TEXT NOT NULL,
      #|  detail TEXT NOT NULL DEFAULT '',
      #|  acknowledged_by INTEGER NOT NULL DEFAULT 0,
      #|  acknowledged_by_name TEXT NOT NULL DEFAULT '',
      #|  acknowledged_at TEXT NOT NULL DEFAULT '',
      #|  next_action TEXT NOT NULL DEFAULT '',
      #|  next_on TEXT NOT NULL DEFAULT '',
      #|  opened_at TEXT NOT NULL,
      #|  resolved_at TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS playbooks (
      #|  id TEXT PRIMARY KEY,
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  trigger_signal_id TEXT NOT NULL REFERENCES signals(id),
      #|  title TEXT NOT NULL,
      #|  reason TEXT NOT NULL,
      #|  owner_id INTEGER NOT NULL DEFAULT 0,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  next_contact_on TEXT NOT NULL DEFAULT '',
      #|  escalation_path TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','aborted')),
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS renewal_cycles (
      #|  id TEXT PRIMARY KEY,
      #|  service_id TEXT NOT NULL REFERENCES service_instances(id),
      #|  customer_id TEXT NOT NULL REFERENCES customers(id),
      #|  cycle_key TEXT NOT NULL,
      #|  due_on TEXT NOT NULL,
      #|  owner_id INTEGER NOT NULL DEFAULT 0,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL CHECK(status IN ('upcoming','engaging','pending_confirmation','renewed','churned','deferred')),
      #|  intent TEXT NOT NULL DEFAULT 'unknown',
      #|  blocker TEXT NOT NULL DEFAULT '',
      #|  external_contract_ref TEXT NOT NULL DEFAULT '',
      #|  confirmation_mode TEXT NOT NULL DEFAULT '',
      #|  confirmed_by INTEGER NOT NULL DEFAULT 0,
      #|  confirmed_by_name TEXT NOT NULL DEFAULT '',
      #|  secondary_confirmer_id INTEGER NOT NULL DEFAULT 0,
      #|  secondary_confirmer_name TEXT NOT NULL DEFAULT '',
      #|  revisit_on TEXT NOT NULL DEFAULT '',
      #|  outcome_reason TEXT NOT NULL DEFAULT '',
      #|  next_cycle_id TEXT NOT NULL DEFAULT '',
      #|  row_version INTEGER NOT NULL DEFAULT 1,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(service_id, cycle_key)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS renewal_events (
      #|  id TEXT PRIMARY KEY,
      #|  cycle_id TEXT NOT NULL REFERENCES renewal_cycles(id),
      #|  kind TEXT NOT NULL,
      #|  occurred_at TEXT NOT NULL,
      #|  intent TEXT NOT NULL DEFAULT '',
      #|  blocker TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  source_ref TEXT NOT NULL DEFAULT '',
      #|  next_on TEXT NOT NULL DEFAULT '',
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS renewal_reminders (
      #|  id TEXT PRIMARY KEY,
      #|  cycle_id TEXT NOT NULL REFERENCES renewal_cycles(id),
      #|  threshold_days INTEGER NOT NULL,
      #|  recipient_id INTEGER NOT NULL,
      #|  sent_at TEXT NOT NULL,
      #|  UNIQUE(cycle_id, threshold_days, recipient_id)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS import_runs (
      #|  id TEXT PRIMARY KEY,
      #|  kind TEXT NOT NULL,
      #|  status TEXT NOT NULL,
      #|  total_rows INTEGER NOT NULL,
      #|  valid_rows INTEGER NOT NULL,
      #|  error_rows INTEGER NOT NULL,
      #|  payload_json TEXT NOT NULL,
      #|  errors_json TEXT NOT NULL,
      #|  actor_id INTEGER NOT NULL,
      #|  actor_name TEXT NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  committed_at TEXT NOT NULL DEFAULT ''
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS idempotency_keys (
      #|  idem_key TEXT PRIMARY KEY,
      #|  scope TEXT NOT NULL,
      #|  payload_hash TEXT NOT NULL,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_events (
      #|  id TEXT PRIMARY KEY,
      #|  actor_id INTEGER NOT NULL,
      #|  actor_name TEXT NOT NULL,
      #|  action TEXT NOT NULL,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  before_version INTEGER NOT NULL DEFAULT 0,
      #|  after_version INTEGER NOT NULL DEFAULT 0,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  source TEXT NOT NULL DEFAULT 'api',
      #|  request_id TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS cs_settings (
      #|  key TEXT PRIMARY KEY,
      #|  value_json TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_customers_ws_status ON customers(workspace_id, domain_id, status);
      #|CREATE INDEX IF NOT EXISTS idx_services_customer ON service_instances(customer_id, end_on);
      #|CREATE INDEX IF NOT EXISTS idx_milestones_plan ON milestones(plan_id, status, due_on);
      #|CREATE INDEX IF NOT EXISTS idx_obs_service_metric ON metric_observations(service_id, metric_key, observed_at);
      #|CREATE INDEX IF NOT EXISTS idx_snaps_service_asof ON health_snapshots(service_id, as_of);
      #|CREATE INDEX IF NOT EXISTS idx_signals_state ON signals(service_id, rule_key, state);
      #|CREATE INDEX IF NOT EXISTS idx_renewals_status_due ON renewal_cycles(status, due_on);
    ),
  )
}

///|
fn Store::seed_demo_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = query_single_int(self.conn, "SELECT COUNT(1) FROM customers")
  if cnt > 0 {
    return
  }
  exec_sql(
    self.conn,
    (
      #|INSERT INTO cs_settings(key, value_json, updated_at) VALUES
      #|  ('workspace_org', '{"org_name":"启程软件服务","renewal_reminder_days":[90,60,30],"low_activity_threshold":60,"low_activity_consecutive_periods":2}', '2026-12-01T08:00:00Z');
      #|
      #|INSERT INTO scorecard_versions(
      #|  id, segment, version_no, title,
      #|  weight_activity, weight_adoption, weight_support, weight_feedback,
      #|  green_min, yellow_min,
      #|  freshness_activity_days, freshness_adoption_days, freshness_support_days, freshness_feedback_days,
      #|  min_coverage_pct, status, published_by, published_by_name, published_at, created_at, updated_at
      #|) VALUES
      #|  ('sc_ent_v1', 'enterprise', 1, '大客户标准健康评分卡 v1', 40, 25, 20, 15, 80, 60, 30, 30, 30, 60, 80, 'published', 101, '梁雪', '2026-11-01T08:00:00Z', '2026-11-01T08:00:00Z', '2026-11-01T08:00:00Z'),
      #|  ('sc_growth_v1', 'growth', 1, '成长型客户健康评分卡 v1', 40, 25, 20, 15, 80, 60, 30, 30, 30, 60, 80, 'published', 101, '梁雪', '2026-11-01T08:00:00Z', '2026-11-01T08:00:00Z', '2026-11-01T08:00:00Z'),
      #|  ('sc_smb_v1', 'smb', 1, '标准版客户健康评分卡 v1', 40, 25, 20, 15, 80, 60, 30, 30, 30, 60, 80, 'published', 101, '梁雪', '2026-11-01T08:00:00Z', '2026-11-01T08:00:00Z', '2026-11-01T08:00:00Z');
      #|
      #|INSERT INTO customers(
      #|  id, code, source, external_key, name, segment,
      #|  csm_id, csm_name, backup_csm_id, backup_csm_name,
      #|  status, merged_into, success_goal, row_version, created_at, updated_at
      #|) VALUES
      #|  ('cust_jinhe', 'CS-2026-001', 'contracts', 'CTR-JH-2026-001', '锦禾商贸', 'enterprise', 201, '苏澄', 101, '梁雪', 'live', NULL, '实现 30 人项目协作周活稳定运行并完成首轮价值复盘', 1, '2026-07-01T08:00:00Z', '2026-12-20T08:00:00Z'),
      #|  ('cust_lanyu', 'CS-2026-002', 'contracts', 'CTR-LY-2026-014', '蓝屿设备', 'growth', 201, '苏澄', 101, '梁雪', 'at_risk', NULL, '补齐外勤活跃埋点并提升区域调度使用率至 75%', 1, '2026-05-01T08:00:00Z', '2026-12-19T08:00:00Z'),
      #|  ('cust_xingqiao', 'CS-2026-003', 'contracts', 'CTR-XQ-2026-008', '星桥教育', 'enterprise', 201, '苏澄', 101, '梁雪', 'live', NULL, '保障秋季学期教研协同稳定运行并顺利完成年度续约', 1, '2026-01-05T08:00:00Z', '2026-12-22T08:00:00Z'),
      #|  ('cust_yunxiu', 'CS-2026-004', 'contracts', 'CTR-YX-2026-022', '云岫智造', 'smb', 201, '苏澄', 101, '梁雪', 'at_risk', NULL, '恢复车间班组日常报工活跃度，消除续约流失风险', 1, '2026-04-01T08:00:00Z', '2026-12-21T08:00:00Z');
      #|
      #|INSERT INTO service_instances(
      #|  id, customer_id, product_key, product_name, start_on, end_on, contract_ref,
      #|  currency, reference_amount_minor, status, row_version, created_at, updated_at
      #|) VALUES
      #|  ('svc_jinhe_collab', 'cust_jinhe', 'project-collab', '项目协作企业版（50 席）', '2026-07-01', '2027-06-30', 'CTR-JH-2026-001', 'CNY', 3600000, 'active', 1, '2026-07-01T08:00:00Z', '2026-12-20T08:00:00Z'),
      #|  ('svc_lanyu_ops', 'cust_lanyu', 'field-ops', '外勤交付与协作套件', '2026-05-01', '2027-04-30', 'CTR-LY-2026-014', 'CNY', 2400000, 'active', 1, '2026-05-01T08:00:00Z', '2026-12-19T08:00:00Z'),
      #|  ('svc_xingqiao_edu', 'cust_xingqiao', 'campus-suite', '教研协同平台（主校区）', '2026-01-01', '2026-12-31', 'CTR-XQ-2026-008', 'CNY', 4800000, 'active', 1, '2026-01-05T08:00:00Z', '2026-12-22T08:00:00Z'),
      #|  ('svc_xingqiao_intl', 'cust_xingqiao', 'campus-suite-global', '教研协同平台（海外分校）', '2026-03-01', '2027-02-28', 'CTR-XQ-2026-009', 'USD', 850000, 'active', 1, '2026-03-01T08:00:00Z', '2026-12-22T08:00:00Z'),
      #|  ('svc_yunxiu_mes', 'cust_yunxiu', 'lite-collab', '轻量化产线协同版', '2026-04-01', '2027-03-31', 'CTR-YX-2026-022', 'CNY', 1800000, 'active', 1, '2026-04-01T08:00:00Z', '2026-12-21T08:00:00Z');
      #|
      #|INSERT INTO contacts(
      #|  id, customer_id, name, role, phone, email, is_key, visibility, created_at, updated_at
      #|) VALUES
      #|  ('ct_jinhe_1', 'cust_jinhe', '周明远', '信息中心主任', '13812346210', 'zhoumy@jinhe-demo.invalid', 1, 'restricted', '2026-07-01T08:00:00Z', '2026-07-01T08:00:00Z'),
      #|  ('ct_jinhe_2', 'cust_jinhe', '林雅', '运营主管', '13912348820', 'linya@jinhe-demo.invalid', 0, 'team', '2026-07-01T08:00:00Z', '2026-07-01T08:00:00Z'),
      #|  ('ct_lanyu_1', 'cust_lanyu', '郑川', '设备运维总监', '13700005519', 'zhengchuan@lanyu-demo.invalid', 1, 'restricted', '2026-05-01T08:00:00Z', '2026-05-01T08:00:00Z'),
      #|  ('ct_xingqiao_1', 'cust_xingqiao', '许晴', '教务信息化负责人', '13600009081', 'xuqing@xingqiao-demo.invalid', 1, 'restricted', '2026-01-05T08:00:00Z', '2026-01-05T08:00:00Z'),
      #|  ('ct_yunxiu_1', 'cust_yunxiu', '韩立', '生产运营经理', '13500007742', 'hanli@yunxiu-demo.invalid', 1, 'restricted', '2026-04-01T08:00:00Z', '2026-04-01T08:00:00Z');
      #|
      #|INSERT INTO success_plans(
      #|  id, customer_id, template_version, goal, owner_id, owner_name, status, row_version, created_at, updated_at
      #|) VALUES
      #|  ('plan_jinhe_01', 'cust_jinhe', 'onboarding-v1', '90 天内核心项目组稳定采用并完成首次月度价值复盘', 201, '苏澄', 'active', 1, '2026-11-15T08:00:00Z', '2026-12-20T08:00:00Z'),
      #|  ('plan_lanyu_01', 'cust_lanyu', 'adoption-v1', '打通外勤活跃指标并完成华东片区试点落地', 201, '苏澄', 'active', 1, '2026-11-20T08:00:00Z', '2026-12-19T08:00:00Z'),
      #|  ('plan_xingqiao_01', 'cust_xingqiao', 'renewal-value-v1', '完成年度教研协同价值复盘与续约前置确认', 201, '苏澄', 'completed', 1, '2026-09-01T08:00:00Z', '2026-11-25T08:00:00Z');
      #|
      #|INSERT INTO milestones(
      #|  id, plan_id, customer_id, milestone_key, title, baseline, target,
      #|  original_due_on, due_on, status, internal_owner_id, internal_owner_name, customer_owner_name,
      #|  evidence_ref, outcome_summary, variance_note, linked_task_id,
      #|  submitted_by, submitted_by_name, submitted_at, verified_by, verified_by_name, verified_at,
      #|  extension_count, extension_reason, row_version, created_at, updated_at
      #|) VALUES
      #|  ('ms_jinhe_01', 'plan_jinhe_01', 'cust_jinhe', 'adopt_30_users', '30 人启用项目协作', '初始活跃 4 人', '30 人连续两周活跃使用项目协作', '2027-02-15', '2027-02-15', 'working', 201, '苏澄', '周明远', '', '', '', 'TASK-JH-301', 0, '', '', 0, '', '', 0, '', 1, '2026-11-15T08:00:00Z', '2026-12-20T08:00:00Z'),
      #|  ('ms_jinhe_02', 'plan_jinhe_01', 'cust_jinhe', 'first_monthly_qbr', '完成首次月度价值复盘', '尚未建立复盘节奏', '双方签署首月价值复盘纪要并确认下阶段采用目标', '2027-03-10', '2027-03-10', 'pending', 201, '苏澄', '林雅', '', '', '', '', 0, '', '', 0, '', '', 0, '', 1, '2026-11-15T08:00:00Z', '2026-12-20T08:00:00Z'),
      #|  ('ms_lanyu_01', 'plan_lanyu_01', 'cust_lanyu', 'telemetry_ready', '接入外勤活跃度指标回传', '缺少活跃埋点数据', '每日稳定回传活跃度观察值，覆盖度恢复至 100%', '2027-01-15', '2027-01-25', 'working', 201, '苏澄', '郑川', '', '', '客户内网网关调整顺延 10 天', '', 0, '', '', 0, '', '', 1, '客户侧安全网关排期延后', 2, '2026-11-20T08:00:00Z', '2026-12-19T08:00:00Z'),
      #|  ('ms_xingqiao_01', 'plan_xingqiao_01', 'cust_xingqiao', 'annual_value_report', '输出年度教研协同价值报告', '教案流转周期 5 天', '教案协同周期压缩至 1.8 天并获教务处确认', '2026-11-20', '2026-11-20', 'verified', 201, '苏澄', '许晴', 'DOC-XQ-QBR-2026Q4', '教务处复核确认教案协同耗时下降 64%', '', 'TASK-XQ-118', 201, '苏澄', '2026-11-18T09:00:00Z', 301, '冯远', '2026-11-19T14:30:00Z', 0, '', 2, '2026-09-01T08:00:00Z', '2026-11-19T14:30:00Z');
      #|
      #|INSERT INTO metric_observations(
      #|  id, service_id, metric_key, period, value_scaled, source_key, quality, revision_no, observed_at, note, recorded_by, recorded_by_name, created_at
      #|) VALUES
      #|  ('obs_jh_act', 'svc_jinhe_collab', 'activity', '2026-12', 80.0, 'jinhe_act_202612', 'verified', 1, '2026-12-20T08:00:00Z', '月活跃账号占比 80%', 201, '苏澄', '2026-12-20T08:00:00Z'),
      #|  ('obs_jh_adp', 'svc_jinhe_collab', 'adoption', '2026-12', 60.0, 'jinhe_adp_202612', 'verified', 1, '2026-12-20T08:00:00Z', '关键流程模块采用率 60%', 201, '苏澄', '2026-12-20T08:00:00Z'),
      #|  ('obs_jh_sup', 'svc_jinhe_collab', 'support', '2026-12', 100.0, 'jinhe_sup_202612', 'verified', 1, '2026-12-20T08:00:00Z', '无严重升级工单，支持健康 100 分', 201, '苏澄', '2026-12-20T08:00:00Z'),
      #|  ('obs_jh_fbk', 'svc_jinhe_collab', 'feedback', '2026-12', 80.0, 'jinhe_fbk_202612', 'verified', 1, '2026-12-20T08:00:00Z', '阶段访谈满意度 80 分', 201, '苏澄', '2026-12-20T08:00:00Z'),
      #|
      #|  ('obs_ly_adp', 'svc_lanyu_ops', 'adoption', '2026-12', 55.0, 'lanyu_adp_202612', 'manual', 1, '2026-12-19T08:00:00Z', '调度看板启用 55%', 201, '苏澄', '2026-12-19T08:00:00Z'),
      #|  ('obs_ly_sup', 'svc_lanyu_ops', 'support', '2026-12', 70.0, 'lanyu_sup_202612', 'verified', 1, '2026-12-19T08:00:00Z', '工单响应平稳 70 分', 201, '苏澄', '2026-12-19T08:00:00Z'),
      #|  ('obs_ly_fbk', 'svc_lanyu_ops', 'feedback', '2026-12', 75.0, 'lanyu_fbk_202612', 'manual', 1, '2026-12-19T08:00:00Z', '客户回访 75 分（活跃数据暂缺）', 201, '苏澄', '2026-12-19T08:00:00Z'),
      #|
      #|  ('obs_xq_act', 'svc_xingqiao_edu', 'activity', '2026-12', 88.0, 'xq_act_202612', 'verified', 1, '2026-12-22T08:00:00Z', '教研组日活稳定 88%', 201, '苏澄', '2026-12-22T08:00:00Z'),
      #|  ('obs_xq_adp', 'svc_xingqiao_edu', 'adoption', '2026-12', 84.0, 'xq_adp_202612', 'verified', 1, '2026-12-22T08:00:00Z', '核心教研协作采用 84%', 201, '苏澄', '2026-12-22T08:00:00Z'),
      #|  ('obs_xq_sup', 'svc_xingqiao_edu', 'support', '2026-12', 90.0, 'xq_sup_202612', 'verified', 1, '2026-12-22T08:00:00Z', '支持负担低 90 分', 201, '苏澄', '2026-12-22T08:00:00Z'),
      #|  ('obs_xq_fbk', 'svc_xingqiao_edu', 'feedback', '2026-12', 86.0, 'xq_fbk_202612', 'verified', 1, '2026-12-22T08:00:00Z', '季度回访 86 分', 201, '苏澄', '2026-12-22T08:00:00Z'),
      #|
      #|  ('obs_yx_act_11', 'svc_yunxiu_mes', 'activity', '2026-11', 42.0, 'yx_act_202611', 'verified', 1, '2026-11-25T08:00:00Z', '11 月产线活跃偏低', 201, '苏澄', '2026-11-25T08:00:00Z'),
      #|  ('obs_yx_act_12', 'svc_yunxiu_mes', 'activity', '2026-12', 38.0, 'yx_act_202612', 'verified', 1, '2026-12-21T08:00:00Z', '连续第二期低活跃', 201, '苏澄', '2026-12-21T08:00:00Z'),
      #|  ('obs_yx_adp', 'svc_yunxiu_mes', 'adoption', '2026-12', 52.0, 'yx_adp_202612', 'verified', 1, '2026-12-21T08:00:00Z', '关键流程采用不足', 201, '苏澄', '2026-12-21T08:00:00Z'),
      #|  ('obs_yx_sup', 'svc_yunxiu_mes', 'support', '2026-12', 60.0, 'yx_sup_202612', 'verified', 1, '2026-12-21T08:00:00Z', '移动端反馈工单偏多', 201, '苏澄', '2026-12-21T08:00:00Z'),
      #|  ('obs_yx_fbk', 'svc_yunxiu_mes', 'feedback', '2026-12', 55.0, 'yx_fbk_202612', 'manual', 1, '2026-12-21T08:00:00Z', '客户希望优化车间录入体验', 201, '苏澄', '2026-12-21T08:00:00Z');
      #|
      #|INSERT INTO health_snapshots(
      #|  id, service_id, customer_id, as_of, scorecard_version_id,
      #|  score_scaled, coverage_scaled, estimated, band, explanation_json,
      #|  owner_snapshot_id, owner_snapshot_name, created_at
      #|) VALUES
      #|  ('snap_jinhe_001', 'svc_jinhe_collab', 'cust_jinhe', '2026-12-20T08:00:00Z', 'sc_ent_v1', 79.0, 100.0, 0, 'yellow', '{"summary":"活跃80×40%(32)+采用60×25%(15)+支持100×20%(20)+反馈80×15%(12)=79.0，覆盖度100%","missing":[],"stale":[]}', 201, '苏澄', '2026-12-20T08:00:00Z'),
      #|  ('snap_lanyu_001', 'svc_lanyu_ops', 'cust_lanyu', '2026-12-19T08:00:00Z', 'sc_growth_v1', 0.0, 60.0, 0, 'unknown', '{"summary":"缺失活跃度指标，有效覆盖度60%低于80%门禁，判为unknown不评健康灯","missing":["activity"],"stale":[]}', 201, '苏澄', '2026-12-19T08:00:00Z'),
      #|  ('snap_xingqiao_001', 'svc_xingqiao_edu', 'cust_xingqiao', '2026-12-22T08:00:00Z', 'sc_ent_v1', 87.1, 100.0, 0, 'green', '{"summary":"活跃88×40%+采用84×25%+支持90×20%+反馈86×15%=87.1，覆盖度100%","missing":[],"stale":[]}', 201, '苏澄', '2026-12-22T08:00:00Z'),
      #|  ('snap_yunxiu_001', 'svc_yunxiu_mes', 'cust_yunxiu', '2026-12-21T08:00:00Z', 'sc_smb_v1', 48.45, 100.0, 0, 'red', '{"summary":"活跃38×40%+采用52×25%+支持60×20%+反馈55×15%=48.45，连续低活跃触发红灯","missing":[],"stale":[]}', 201, '苏澄', '2026-12-21T08:00:00Z');
      #|
      #|INSERT INTO signals(
      #|  id, service_id, customer_id, rule_key, episode_no, state, severity,
      #|  title, detail, acknowledged_by, acknowledged_by_name, acknowledged_at,
      #|  next_action, next_on, opened_at, resolved_at, created_at, updated_at
      #|) VALUES
      #|  ('sig_lanyu_missing', 'svc_lanyu_ops', 'cust_lanyu', 'missing_activity_data', 1, 'open', 'warning', '蓝屿设备缺失活跃度指标数据', '覆盖度仅 60%（< 80% 门禁），当前无法可靠评估健康等级，需尽快恢复埋点数据回传。', 0, '', '', '', '', '2026-12-19T08:05:00Z', '', '2026-12-19T08:05:00Z', '2026-12-19T08:05:00Z'),
      #|  ('sig_yunxiu_low_act', 'svc_yunxiu_mes', 'cust_yunxiu', 'consecutive_low_activity', 1, 'acknowledged', 'critical', '云岫智造连续两期活跃度低于 60 分', '2026-11(42 分) 与 2026-12(38 分) 连续低活跃，已合并为 Episode #1 并由苏澄认领，待恢复达标后关闭。', 201, '苏澄', '2026-12-21T10:00:00Z', '与产线主管联合开展移动端提效培训', '2027-01-05', '2026-12-21T08:10:00Z', '', '2026-12-21T08:10:00Z', '2026-12-21T10:00:00Z');
      #|
      #|INSERT INTO playbooks(
      #|  id, customer_id, trigger_signal_id, title, reason, owner_id, owner_name,
      #|  next_contact_on, escalation_path, status, created_at, updated_at
      #|) VALUES
      #|  ('pb_yunxiu_01', 'cust_yunxiu', 'sig_yunxiu_low_act', '云岫智造车间活跃度挽回计划', '连续两期低活跃，需现场排查录入阻塞并优化班组模板', 201, '苏澄', '2027-01-05', '两周内活跃仍低于 55 分则升级至主管梁雪联合拜访', 'active', '2026-12-21T10:15:00Z', '2026-12-21T10:15:00Z');
      #|
      #|INSERT INTO renewal_cycles(
      #|  id, service_id, customer_id, cycle_key, due_on, owner_id, owner_name,
      #|  status, intent, blocker, external_contract_ref, confirmation_mode,
      #|  confirmed_by, confirmed_by_name, secondary_confirmer_id, secondary_confirmer_name,
      #|  revisit_on, outcome_reason, next_cycle_id, row_version, created_at, updated_at
      #|) VALUES
      #|  ('ren_jinhe_2027', 'svc_jinhe_collab', 'cust_jinhe', '2027-H1', '2027-06-30', 201, '苏澄', 'upcoming', 'positive', '待确认二期增购席位预算', '', '', 0, '', 0, '', '', '', '', 1, '2026-12-01T08:00:00Z', '2026-12-20T08:00:00Z'),
      #|  ('ren_lanyu_2027', 'svc_lanyu_ops', 'cust_lanyu', '2027-Q2', '2027-04-30', 201, '苏澄', 'engaging', 'at_risk', '活跃度数据缺失，客户希望先验证华东区调度提效', '', '', 0, '', 0, '', '', '', '', 1, '2026-12-01T08:00:00Z', '2026-12-19T08:00:00Z'),
      #|  ('ren_xingqiao_2026', 'svc_xingqiao_edu', 'cust_xingqiao', '2026-Q4', '2026-12-31', 201, '苏澄', 'pending_confirmation', 'positive', '校方采购审批已走至终审，待盖章回传正式续签合同编号', '', '', 0, '', 0, '', '', '', '', 1, '2026-10-01T08:00:00Z', '2026-12-22T08:00:00Z'),
      #|  ('ren_xingqiao_intl_2027', 'svc_xingqiao_intl', 'cust_xingqiao', '2027-Q1', '2027-02-28', 201, '苏澄', 'engaging', 'positive', '海外分校同步走年度预算批复', '', '', 0, '', 0, '', '', '', '', 1, '2026-11-15T08:00:00Z', '2026-12-22T08:00:00Z'),
      #|  ('ren_yunxiu_2027', 'svc_yunxiu_mes', 'cust_yunxiu', '2027-Q1', '2027-03-31', 201, '苏澄', 'engaging', 'at_risk', '车间低活跃风险尚未解除，存在缩减席位可能', '', '', 0, '', 0, '', '', '', '', 1, '2026-11-20T08:00:00Z', '2026-12-21T08:00:00Z');
      #|
      #|INSERT INTO renewal_events(
      #|  id, cycle_id, kind, occurred_at, intent, blocker, reason, source_ref, next_on, actor_id, actor_name, created_at
      #|) VALUES
      #|  ('rev_xq_1', 'ren_xingqiao_2026', 'followup', '2026-12-22T09:00:00Z', 'positive', '待采购盖章回传合同号', '教务处与信息办口头确认续约，已提交采购合同审批', '', '2027-01-06', 201, '苏澄', '2026-12-22T09:00:00Z'),
      #|  ('rev_jh_1', 'ren_jinhe_2027', 'followup', '2026-12-20T10:30:00Z', 'positive', '待确认增购席位', '信息中心周明远对协作上线进展满意，预计 Q1 复盘后启动续约', '', '2027-01-20', 201, '苏澄', '2026-12-20T10:30:00Z');
      #|
      #|INSERT INTO touchpoints(
      #|  id, customer_id, kind, occurred_at, summary, next_on, author_id, author_name, created_at
      #|) VALUES
      #|  ('tp_jinhe_01', 'cust_jinhe', 'qbr', '2026-12-20T09:30:00Z', '与周明远、林雅核对项目协作上线节奏，明确 30 人周活里程碑验收口径。', '2027-01-12', 201, '苏澄', '2026-12-20T09:30:00Z'),
      #|  ('tp_lanyu_01', 'cust_lanyu', 'escalation', '2026-12-19T14:00:00Z', '与郑川对齐外勤活跃埋点回传阻断原因，客户安全网关预计 1 月中旬放行。', '2027-01-08', 201, '苏澄', '2026-12-19T14:00:00Z'),
      #|  ('tp_xingqiao_01', 'cust_xingqiao', 'meeting', '2026-12-22T09:00:00Z', '确认主校区续约审批进展及海外分校续约排期。', '2027-01-06', 201, '苏澄', '2026-12-22T09:00:00Z');
      #|
      #|INSERT INTO cs_actions(
      #|  id, customer_id, milestone_id, title, owner_id, owner_name, due_on, status, created_at, updated_at
      #|) VALUES
      #|  ('act_jinhe_01', 'cust_jinhe', 'ms_jinhe_01', '整理锦禾商贸项目模板并安排第二批 15 人培训', 201, '苏澄', '2027-01-15', 'open', '2026-12-20T09:40:00Z', '2026-12-20T09:40:00Z'),
      #|  ('act_lanyu_01', 'cust_lanyu', 'ms_lanyu_01', '协助蓝屿运维团队联调活跃指标 Webhook', 201, '苏澄', '2027-01-10', 'open', '2026-12-19T14:10:00Z', '2026-12-19T14:10:00Z');
      #|
      #|INSERT INTO audit_events(
      #|  id, actor_id, actor_name, action, entity_type, entity_id, before_version, after_version, reason, source, request_id, created_at
      #|) VALUES
      #|  ('aud_seed_1', 101, '梁雪', 'scorecard.publish', 'scorecard', 'sc_ent_v1', 0, 1, '初始化启程软件服务默认大客户健康评分卡', 'seed', 'seed-init', '2026-11-01T08:00:00Z'),
      #|  ('aud_seed_2', 301, '冯远', 'milestone.verify', 'milestone', 'ms_xingqiao_01', 1, 2, '核验星桥教育年度价值报告 DOC-XQ-QBR-2026Q4 通过', 'seed', 'seed-init', '2026-11-19T14:30:00Z');
    ),
  )
}
