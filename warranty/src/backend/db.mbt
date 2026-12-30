///|
/// SQLite WAL persistence layer for Warranty Service:
/// Schema initialization, query helpers, row mappers, and realistic Chinese demo seed data.
pub struct Store {
  conn : @sqlite3.Connection
  mut seq : Int64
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
pub fn Store::next_id(self : Store, prefix : String) -> String {
  self.seq = self.seq + 1L
  make_id(prefix, self.seq)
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
  let store : Store = { conn, seq: 100L }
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
    #|CREATE TABLE IF NOT EXISTS warranty_policies (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  parent_policy_id TEXT NOT NULL DEFAULT '',
    #|  name TEXT NOT NULL,
    #|  product_category TEXT NOT NULL DEFAULT '',
    #|  product_model TEXT NOT NULL DEFAULT '',
    #|  region TEXT NOT NULL DEFAULT '全国',
    #|  channel TEXT NOT NULL DEFAULT '全渠道',
    #|  duration_months INTEGER NOT NULL DEFAULT 12,
    #|  usage_conditions TEXT NOT NULL DEFAULT '',
    #|  exclusions_json TEXT NOT NULL DEFAULT '[]',
    #|  max_auth_amount_cents INTEGER NOT NULL DEFAULT 100000,
    #|  max_visits INTEGER NOT NULL DEFAULT 2,
    #|  repeat_window_days INTEGER NOT NULL DEFAULT 90,
    #|  effective_from TEXT NOT NULL,
    #|  effective_to TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  is_frozen INTEGER NOT NULL DEFAULT 1,
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(code, version)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_policies_code ON warranty_policies(code, version);
    #|CREATE TABLE IF NOT EXISTS covered_assets (
    #|  id TEXT PRIMARY KEY,
    #|  serial_no TEXT NOT NULL UNIQUE,
    #|  batch_no TEXT NOT NULL DEFAULT '',
    #|  product_name TEXT NOT NULL,
    #|  product_model TEXT NOT NULL DEFAULT '',
    #|  product_category TEXT NOT NULL DEFAULT '',
    #|  supplier TEXT NOT NULL DEFAULT '',
    #|  region TEXT NOT NULL DEFAULT '华南区',
    #|  channel TEXT NOT NULL DEFAULT '线上旗舰店',
    #|  customer_name TEXT NOT NULL DEFAULT '',
    #|  customer_contact_masked TEXT NOT NULL DEFAULT '',
    #|  customer_contact_full TEXT NOT NULL DEFAULT '',
    #|  purchase_date TEXT NOT NULL DEFAULT '',
    #|  sales_proof_ref TEXT NOT NULL DEFAULT '',
    #|  policy_id TEXT NOT NULL DEFAULT '',
    #|  policy_version INTEGER NOT NULL DEFAULT 1,
    #|  warranty_expires_at TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  replaced_by_asset_id TEXT NOT NULL DEFAULT '',
    #|  replaces_asset_id TEXT NOT NULL DEFAULT '',
    #|  external_source_system TEXT NOT NULL DEFAULT '',
    #|  external_source_id TEXT NOT NULL DEFAULT '',
    #|  external_source_version TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_assets_serial ON covered_assets(serial_no);
    #|CREATE INDEX IF NOT EXISTS idx_assets_batch ON covered_assets(batch_no);
    #|CREATE TABLE IF NOT EXISTS claims (
    #|  id TEXT PRIMARY KEY,
    #|  claim_no TEXT NOT NULL UNIQUE,
    #|  asset_id TEXT NOT NULL DEFAULT '',
    #|  serial_no TEXT NOT NULL,
    #|  batch_no TEXT NOT NULL DEFAULT '',
    #|  product_name TEXT NOT NULL DEFAULT '',
    #|  product_model TEXT NOT NULL DEFAULT '',
    #|  supplier TEXT NOT NULL DEFAULT '',
    #|  region TEXT NOT NULL DEFAULT '华南区',
    #|  channel TEXT NOT NULL DEFAULT '',
    #|  customer_name TEXT NOT NULL DEFAULT '',
    #|  customer_contact_masked TEXT NOT NULL DEFAULT '',
    #|  customer_contact_full TEXT NOT NULL DEFAULT '',
    #|  purchase_date TEXT NOT NULL DEFAULT '',
    #|  fault_code TEXT NOT NULL DEFAULT '',
    #|  fault_symptom TEXT NOT NULL DEFAULT '',
    #|  service_mode TEXT NOT NULL DEFAULT 'onsite_repair',
    #|  status TEXT NOT NULL DEFAULT 'received',
    #|  eligibility_result TEXT NOT NULL DEFAULT 'pending',
    #|  eligibility_policy_id TEXT NOT NULL DEFAULT '',
    #|  eligibility_policy_version INTEGER NOT NULL DEFAULT 0,
    #|  is_repeat_fault INTEGER NOT NULL DEFAULT 0,
    #|  repeat_of_claim_id TEXT NOT NULL DEFAULT '',
    #|  repeat_of_claim_no TEXT NOT NULL DEFAULT '',
    #|  repeat_window_days INTEGER NOT NULL DEFAULT 90,
    #|  escalated INTEGER NOT NULL DEFAULT 0,
    #|  assignee_userid INTEGER NOT NULL DEFAULT 0,
    #|  assignee_name TEXT NOT NULL DEFAULT '',
    #|  external_source_system TEXT NOT NULL DEFAULT '',
    #|  external_source_id TEXT NOT NULL DEFAULT '',
    #|  external_source_version TEXT NOT NULL DEFAULT '',
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  received_at TEXT NOT NULL,
    #|  closed_at TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_claims_serial ON claims(serial_no);
    #|CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(status);
    #|CREATE INDEX IF NOT EXISTS idx_claims_policy ON claims(eligibility_policy_id);
    #|CREATE TABLE IF NOT EXISTS eligibility_checks (
    #|  id TEXT PRIMARY KEY,
    #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    #|  policy_id TEXT NOT NULL,
    #|  policy_version INTEGER NOT NULL,
    #|  policy_snapshot_json TEXT NOT NULL,
    #|  serial_no TEXT NOT NULL,
    #|  purchase_date TEXT NOT NULL DEFAULT '',
    #|  warranty_expires_at TEXT NOT NULL DEFAULT '',
    #|  proof_status TEXT NOT NULL DEFAULT 'missing',
    #|  proof_ref TEXT NOT NULL DEFAULT '',
    #|  exclusion_triggered INTEGER NOT NULL DEFAULT 0,
    #|  exclusion_detail TEXT NOT NULL DEFAULT '',
    #|  repeat_claim_id TEXT NOT NULL DEFAULT '',
    #|  verdict TEXT NOT NULL,
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  checked_by INTEGER NOT NULL DEFAULT 0,
    #|  checked_by_name TEXT NOT NULL DEFAULT '',
    #|  checked_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_elig_claim ON eligibility_checks(claim_id);
    #|CREATE TABLE IF NOT EXISTS authorizations (
    #|  id TEXT PRIMARY KEY,
    #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    #|  auth_no TEXT NOT NULL UNIQUE,
    #|  service_mode TEXT NOT NULL DEFAULT 'onsite_repair',
    #|  auth_type TEXT NOT NULL DEFAULT 'visit',
    #|  item_name TEXT NOT NULL,
    #|  part_code TEXT NOT NULL DEFAULT '',
    #|  approved_qty INTEGER NOT NULL DEFAULT 1,
    #|  used_qty INTEGER NOT NULL DEFAULT 0,
    #|  cancelled_qty INTEGER NOT NULL DEFAULT 0,
    #|  remaining_qty INTEGER NOT NULL DEFAULT 1,
    #|  approved_amount_cents INTEGER NOT NULL DEFAULT 0,
    #|  used_amount_cents INTEGER NOT NULL DEFAULT 0,
    #|  cancelled_amount_cents INTEGER NOT NULL DEFAULT 0,
    #|  remaining_amount_cents INTEGER NOT NULL DEFAULT 0,
    #|  customer_consent INTEGER NOT NULL DEFAULT 1,
    #|  customer_consent_at TEXT NOT NULL DEFAULT '',
    #|  requires_reapproval INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'approved',
    #|  superseded_by_id TEXT NOT NULL DEFAULT '',
    #|  approved_by INTEGER NOT NULL DEFAULT 0,
    #|  approved_by_name TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  CHECK(approved_qty = used_qty + cancelled_qty + remaining_qty),
    #|  CHECK(approved_amount_cents = used_amount_cents + cancelled_amount_cents + remaining_amount_cents)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_auth_claim ON authorizations(claim_id);
    #|CREATE TABLE IF NOT EXISTS repair_actions (
    #|  id TEXT PRIMARY KEY,
    #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    #|  authorization_id TEXT NOT NULL DEFAULT '',
    #|  revision_no INTEGER NOT NULL DEFAULT 1,
    #|  parent_action_id TEXT NOT NULL DEFAULT '',
    #|  fault_code TEXT NOT NULL DEFAULT '',
    #|  action_type TEXT NOT NULL DEFAULT 'repair',
    #|  action_detail TEXT NOT NULL,
    #|  part_name TEXT NOT NULL DEFAULT '',
    #|  part_serial_no TEXT NOT NULL DEFAULT '',
    #|  old_part_recovered INTEGER NOT NULL DEFAULT 0,
    #|  old_part_serial_no TEXT NOT NULL DEFAULT '',
    #|  consume_qty INTEGER NOT NULL DEFAULT 0,
    #|  labor_amount_cents INTEGER NOT NULL DEFAULT 0,
    #|  parts_amount_cents INTEGER NOT NULL DEFAULT 0,
    #|  test_result TEXT NOT NULL DEFAULT 'pending',
    #|  test_notes TEXT NOT NULL DEFAULT '',
    #|  waiver_reason TEXT NOT NULL DEFAULT '',
    #|  technician_userid INTEGER NOT NULL DEFAULT 0,
    #|  technician_name TEXT NOT NULL DEFAULT '',
    #|  performed_at TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_repair_claim ON repair_actions(claim_id);
    #|CREATE TABLE IF NOT EXISTS replacement_assets (
    #|  id TEXT PRIMARY KEY,
    #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    #|  authorization_id TEXT NOT NULL DEFAULT '',
    #|  old_asset_id TEXT NOT NULL DEFAULT '',
    #|  old_serial_no TEXT NOT NULL UNIQUE,
    #|  new_asset_id TEXT NOT NULL DEFAULT '',
    #|  new_serial_no TEXT NOT NULL UNIQUE,
    #|  old_unit_return_status TEXT NOT NULL DEFAULT 'pending',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  replaced_by INTEGER NOT NULL DEFAULT 0,
    #|  replaced_by_name TEXT NOT NULL DEFAULT '',
    #|  replaced_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_replace_claim ON replacement_assets(claim_id);
    #|CREATE TABLE IF NOT EXISTS customer_confirmations (
    #|  id TEXT PRIMARY KEY,
    #|  claim_id TEXT NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    #|  confirmed_by_name TEXT NOT NULL,
    #|  contact_channel TEXT NOT NULL DEFAULT 'phone',
    #|  confirmed INTEGER NOT NULL DEFAULT 1,
    #|  satisfaction_score INTEGER NOT NULL DEFAULT 5,
    #|  feedback TEXT NOT NULL DEFAULT '',
    #|  proof_attachment_id TEXT NOT NULL DEFAULT '',
    #|  recorded_by INTEGER NOT NULL DEFAULT 0,
    #|  recorded_by_name TEXT NOT NULL DEFAULT '',
    #|  confirmed_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_confirm_claim ON customer_confirmations(claim_id);
    #|CREATE TABLE IF NOT EXISTS claim_events (
    #|  id TEXT PRIMARY KEY,
    #|  claim_id TEXT NOT NULL DEFAULT '',
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  event_type TEXT NOT NULL,
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  summary TEXT NOT NULL,
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_events_claim ON claim_events(claim_id);
    #|CREATE TABLE IF NOT EXISTS attachments (
    #|  id TEXT PRIMARY KEY,
    #|  file_key TEXT NOT NULL UNIQUE,
    #|  claim_id TEXT NOT NULL DEFAULT '',
    #|  entity_type TEXT NOT NULL DEFAULT 'claim',
    #|  entity_id TEXT NOT NULL DEFAULT '',
    #|  filename TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL,
    #|  sha256 TEXT NOT NULL,
    #|  storage_path TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  scope_region TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_att_claim ON attachments(claim_id);
    #|CREATE INDEX IF NOT EXISTS idx_att_sha ON attachments(sha256);
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  idempotency_key TEXT PRIMARY KEY,
    #|  method TEXT NOT NULL,
    #|  path TEXT NOT NULL,
    #|  payload_sha256 TEXT NOT NULL,
    #|  status_code INTEGER NOT NULL,
    #|  response_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS outbox_notifications (
    #|  id TEXT PRIMARY KEY,
    #|  dedupe_key TEXT NOT NULL UNIQUE,
    #|  target_userid INTEGER NOT NULL DEFAULT 0,
    #|  event_type TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  body TEXT NOT NULL,
    #|  link_query TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  last_error TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS saved_views (
    #|  id TEXT PRIMARY KEY,
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  name TEXT NOT NULL,
    #|  scope TEXT NOT NULL DEFAULT 'claims',
    #|  filters_json TEXT NOT NULL DEFAULT '{}',
    #|  is_shared INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  role TEXT NOT NULL,
    #|  region_scope TEXT NOT NULL DEFAULT '',
    #|  can_export INTEGER NOT NULL DEFAULT 0,
    #|  can_view_sensitive INTEGER NOT NULL DEFAULT 0,
    #|  revoked_at TEXT NOT NULL DEFAULT '',
    #|  granted_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_roles_user ON role_bindings(userid);
  exec_sql(self.conn, ddl)
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let existing = scalar_i64(self.conn, "SELECT COUNT(*) FROM warranty_policies")
  if existing > 0L {
    return
  }
  let seed_sql =
    #|INSERT INTO warranty_policies (
    #|  id, code, version, parent_policy_id, name, product_category, product_model,
    #|  region, channel, duration_months, usage_conditions, exclusions_json,
    #|  max_auth_amount_cents, max_visits, repeat_window_days, effective_from,
    #|  effective_to, status, is_frozen, notes, created_by, created_at
    #|) VALUES
    #|('pol_hvac_24m_v1', 'POL-HVAC-24M', 1, '', '家用空调 24 个月整机保修政策', '空调', 'KFR-35GW / KFR-50GW',
    #| '华南区', '全渠道', 24, '家用正常供电与规范安装，保留正规购机发票或电子订单凭证',
    #| '["人为损坏","非授权拆机","雷击或电压异常","商用超负荷运行"]',
    #| 120000, 2, 90, '2025-01-01', '2026-05-31', 'superseded', 1,
    #| '按生效日冻结版本，已做资格判定的旧案件永久引用 v1 不追溯变更。', 1, '2025-01-01T00:00:00Z'),
    #|('pol_hvac_24m_v2', 'POL-HVAC-24M', 2, 'pol_hvac_24m_v1', '家用空调 36 个月延保升级政策（v2）', '空调', 'KFR-35GW / KFR-50GW',
    #| '华南区', '全渠道', 36, '2026-06-01 起新购机适用 36 个月整机保修，旧购机仍遵循原生效版本',
    #| '["人为损坏","非授权拆机","雷击或电压异常","商用超负荷运行"]',
    #| 150000, 3, 90, '2026-06-01', '', 'active', 1,
    #| '新版本仅作用于生效日后校验，绝不回写 v1 历史资格判定。', 1, '2026-05-01T08:00:00Z'),
    #|('pol_heat_18m_v1', 'POL-HEAT-18M', 1, '', '商用热泵 18 个月核心部件质保', '热泵设备', 'HP-120C',
    #| '华东区', '工程渠道', 18, '需经认证服务商调试并提交验收单',
    #| '["水质结垢未清洗","私改控制板","冻裂未排空"]',
    #| 350000, 3, 90, '2025-03-01', '', 'active', 1,
    #| '工程渠道核心部件 18 个月保修，上门前须完成远程诊断。', 1, '2025-03-01T09:00:00Z'),
    #|('pol_air_12m_v1', 'POL-AIR-12M', 1, '', '空气净化器 12 个月只换不修政策', '环境电器', 'AP-600Pro',
    #| '全国', '线上旗舰店', 12, '非滤网耗材类电机与传感器故障支持整机换新，旧机须回收核销',
    #| '["滤网耗材寿命耗尽","进水浸液","外观磕碰"]',
    #| 180000, 1, 90, '2025-01-01', '', 'active', 1,
    #| '换新后新序列与旧序列严格一对一绑定并回收旧机。', 1, '2025-01-01T09:30:00Z');
    #|
    #|INSERT INTO covered_assets (
    #|  id, serial_no, batch_no, product_name, product_model, product_category,
    #|  supplier, region, channel, customer_name, customer_contact_masked,
    #|  customer_contact_full, purchase_date, sales_proof_ref, policy_id,
    #|  policy_version, warranty_expires_at, status, replaced_by_asset_id,
    #|  replaces_asset_id, external_source_system, external_source_id,
    #|  external_source_version, created_at, updated_at
    #|) VALUES
    #|('ast_gree_8821', 'SN-GREE-8821', 'BATCH-2508-A', '变频挂式空调 1.5P', 'KFR-35GW/NhGc1B', '空调',
    #| '格林制冷华南厂', '华南区', '线上旗舰店', '陈婉仪', '138****8821', '13800138821',
    #| '2025-08-16', 'INV-20250816-8821', 'pol_hvac_24m_v1', 1, '2027-08-16', 'active', '', '',
    #| 'oms', 'ORD-20250816-8821', 'v1', '2025-08-16T10:20:00Z', '2025-08-16T10:20:00Z'),
    #|('ast_midea_5502', 'SN-MIDEA-5502', 'BATCH-2508-A', '变频立柜空调 2P', 'KFR-50LW/N8MHA1', '空调',
    #| '格林制冷华南厂', '华南区', '线下直营店', '林国强', '139****5502', '13922415502',
    #| '2025-09-10', 'INV-20250910-5502', 'pol_hvac_24m_v1', 1, '2027-09-10', 'active', '', '',
    #| 'oms', 'ORD-20250910-5502', 'v1', '2025-09-10T11:00:00Z', '2025-09-10T11:00:00Z'),
    #|('ast_gree_7710', 'SN-GREE-7710', 'BATCH-2506-C', '变频挂式空调 1.5P', 'KFR-35GW/NhGc1B', '空调',
    #| '格林制冷华南厂', '华南区', '线上旗舰店', '周明远', '136****7710', '13660127710',
    #| '2025-06-20', 'INV-20250620-7710', 'pol_hvac_24m_v1', 1, '2027-06-20', 'active', '', '',
    #| 'oms', 'ORD-20250620-7710', 'v1', '2025-06-20T09:15:00Z', '2025-06-20T09:15:00Z'),
    #|('ast_heat_4109', 'SN-HEAT-4109', 'BATCH-2510-E', '商用空气源热泵', 'HP-120C', '热泵设备',
    #| '华东热能精密厂', '华东区', '工程渠道', '星海酒店物业部', '135****4109', '13588714109',
    #| '2025-10-12', '', 'pol_heat_18m_v1', 1, '2027-04-12', 'active', '', '',
    #| 'fieldservice', 'FS-20260505-109', 'v2', '2025-10-12T14:00:00Z', '2025-10-12T14:00:00Z'),
    #|('ast_hvac_1102', 'SN-HVAC-1102', 'BATCH-2302-B', '定频挂式空调 1.5P', 'KFR-35GW/Old', '空调',
    #| '南粤机电装配厂', '华南区', '经销商', '赵建国', '137****1102', '13711091102',
    #| '2023-04-05', 'INV-20230405-1102', 'pol_hvac_24m_v1', 1, '2025-04-05', 'active', '', '',
    #| 'oms', 'ORD-20230405-1102', 'v1', '2023-04-05T16:00:00Z', '2023-04-05T16:00:00Z'),
    #|('ast_air_3301', 'SN-AIR-3301', 'BATCH-2511-P', '医用级空气净化器', 'AP-600Pro', '环境电器',
    #| '清风传感科技厂', '华北区', '线上旗舰店', '许嘉禾', '186****3301', '18610983301',
    #| '2025-11-18', 'INV-20251118-3301', 'pol_air_12m_v1', 1, '2026-11-18', 'replaced', 'ast_air_3301_r1', '',
    #| 'returns', 'RMA-20260420-019', 'v1', '2025-11-18T12:00:00Z', '2026-04-24T15:30:00Z'),
    #|('ast_air_3301_r1', 'SN-AIR-3301-R1', 'BATCH-2604-P', '医用级空气净化器（换新机）', 'AP-600Pro', '环境电器',
    #| '清风传感科技厂', '华北区', '线上旗舰店', '许嘉禾', '186****3301', '18610983301',
    #| '2025-11-18', 'INV-20251118-3301', 'pol_air_12m_v1', 1, '2026-11-18', 'active', '', 'ast_air_3301',
    #| 'returns', 'RMA-20260420-019', 'v1', '2026-04-24T15:30:00Z', '2026-04-24T15:30:00Z'),
    #|('ast_air_3308', 'SN-AIR-3308', 'BATCH-2511-P', '医用级空气净化器', 'AP-600Pro', '环境电器',
    #| '清风传感科技厂', '华东区', '线上旗舰店', '沈思敏', '188****3308', '18821043308',
    #| '2025-12-02', 'INV-20251202-3308', 'pol_air_12m_v1', 1, '2026-12-02', 'active', '', '',
    #| 'oms', 'ORD-20251202-3308', 'v1', '2025-12-02T10:00:00Z', '2025-12-02T10:00:00Z');
    #|
    #|INSERT INTO claims (
    #|  id, claim_no, asset_id, serial_no, batch_no, product_name, product_model,
    #|  supplier, region, channel, customer_name, customer_contact_masked,
    #|  customer_contact_full, purchase_date, fault_code, fault_symptom,
    #|  service_mode, status, eligibility_result, eligibility_policy_id,
    #|  eligibility_policy_version, is_repeat_fault, repeat_of_claim_id,
    #|  repeat_of_claim_no, repeat_window_days, escalated, assignee_userid,
    #|  assignee_name, external_source_system, external_source_id,
    #|  external_source_version, version, received_at, closed_at, created_by,
    #|  created_at, updated_at
    #|) VALUES
    #|('clm_260506_031', 'WR-260506-031', 'ast_gree_8821', 'SN-GREE-8821', 'BATCH-2508-A',
    #| '变频挂式空调 1.5P', 'KFR-35GW/NhGc1B', '格林制冷华南厂', '华南区', '线上旗舰店',
    #| '陈婉仪', '138****8821', '13800138821', '2025-08-16', 'E6',
    #| '室内机报 E6 通讯与外风机启动异常，远程重启复现，初步判定外机风机电容容值衰减',
    #| 'onsite_repair', 'authorized', 'in_warranty', 'pol_hvac_24m_v1', 1,
    #| 0, '', '', 90, 0, 1, '李工', 'fieldservice', 'FS-20260506-031', 'v1', 2,
    #| '2026-05-06T09:10:00Z', '', 1, '2026-05-06T09:10:00Z', '2026-05-06T10:30:00Z'),
    #|('clm_260318_009', 'WR-260318-009', 'ast_midea_5502', 'SN-MIDEA-5502', 'BATCH-2508-A',
    #| '变频立柜空调 2P', 'KFR-50LW/N8MHA1', '格林制冷华南厂', '华南区', '线下直营店',
    #| '林国强', '139****5502', '13922415502', '2025-09-10', 'E6',
    #| '制热运行 20 分钟后跳 E6 故障码，外机主板通讯指示灯闪烁',
    #| 'onsite_repair', 'closed', 'in_warranty', 'pol_hvac_24m_v1', 1,
    #| 0, '', '', 90, 0, 1, '王明', 'fieldservice', 'FS-20260318-009', 'v1', 5,
    #| '2026-03-18T08:30:00Z', '2026-03-19T16:30:00Z', 1, '2026-03-18T08:30:00Z', '2026-03-19T16:30:00Z'),
    #|('clm_260504_028', 'WR-260504-028', 'ast_midea_5502', 'SN-MIDEA-5502', 'BATCH-2508-A',
    #| '变频立柜空调 2P', 'KFR-50LW/N8MHA1', '格林制冷华南厂', '华南区', '线下直营店',
    #| '林国强', '139****5502', '13922415502', '2025-09-10', 'E6',
    #| '距离上次维修不足 48 天再次出现 E6 通讯告警，系统自动标记 90 天内重复故障并升级处理',
    #| 'onsite_repair', 'in_repair', 'in_warranty', 'pol_hvac_24m_v1', 1,
    #| 1, 'clm_260318_009', 'WR-260318-009', 90, 1, 1, '高级技术主管·周涛',
    #| 'fieldservice', 'FS-20260504-028', 'v1', 3,
    #| '2026-05-04T10:15:00Z', '', 1, '2026-05-04T10:15:00Z', '2026-05-05T14:20:00Z'),
    #|('clm_260505_029', 'WR-260505-029', 'ast_heat_4109', 'SN-HEAT-4109', 'BATCH-2510-E',
    #| '商用空气源热泵', 'HP-120C', '华东热能精密厂', '华东区', '工程渠道',
    #| '星海酒店物业部', '135****4109', '13588714109', '2025-10-12', 'P4',
    #| '压缩机排气温度保护 P4 报警，客户口述在保但尚未上传工程验收单与购机发票，待补证核验',
    #| 'remote_guide', 'verifying', 'pending_proof', 'pol_heat_18m_v1', 1,
    #| 0, '', '', 90, 0, 1, '客服专员·何欣', 'fieldservice', 'FS-20260505-109', 'v2', 1,
    #| '2026-05-05T11:00:00Z', '', 1, '2026-05-05T11:00:00Z', '2026-05-05T11:40:00Z'),
    #|('clm_260502_024', 'WR-260502-024', 'ast_hvac_1102', 'SN-HVAC-1102', 'BATCH-2302-B',
    #| '定频挂式空调 1.5P', 'KFR-35GW/Old', '南粤机电装配厂', '华南区', '经销商',
    #| '赵建国', '137****1102', '13711091102', '2023-04-05', 'F1',
    #| '制冷效率下降报 F1，经核对已超出 24 个月保修期且外机壳体有非授权拆机痕迹，判定保外',
    #| 'onsite_repair', 'ineligible', 'out_of_warranty', 'pol_hvac_24m_v1', 1,
    #| 0, '', '', 90, 0, 1, '客服专员·何欣', '', '', '', 2,
    #| '2026-05-02T14:20:00Z', '', 1, '2026-05-02T14:20:00Z', '2026-05-02T16:00:00Z'),
    #|('clm_260503_026', 'WR-260503-026', 'ast_air_3308', 'SN-AIR-3308', 'BATCH-2511-P',
    #| '医用级空气净化器', 'AP-600Pro', '清风传感科技厂', '华东区', '线上旗舰店',
    #| '沈思敏', '188****3308', '18821043308', '2025-12-02', 'S2',
    #| 'PM2.5 激光传感器读数漂移，已完成传感模组寄修更换与老化测试，待客户签收确认后关闭',
    #| 'mail_in', 'awaiting_customer', 'in_warranty', 'pol_air_12m_v1', 1,
    #| 0, '', '', 90, 0, 1, '维修中心·刘洋', 'returns', 'RMA-20260503-026', 'v1', 4,
    #| '2026-05-03T09:00:00Z', '', 1, '2026-05-03T09:00:00Z', '2026-05-05T17:10:00Z'),
    #|('clm_260410_012', 'WR-260410-012', 'ast_gree_7710', 'SN-GREE-7710', 'BATCH-2506-C',
    #| '变频挂式空调 1.5P', 'KFR-35GW/NhGc1B', '格林制冷华南厂', '华南区', '线上旗舰店',
    #| '周明远', '136****7710', '13660127710', '2025-06-20', 'E2',
    #| '内机蒸发器防冻结保护 E2，上门更换温度感温包并清洗滤网后测试通过，客户五星确认结案',
    #| 'onsite_repair', 'closed', 'in_warranty', 'pol_hvac_24m_v1', 1,
    #| 0, '', '', 90, 0, 1, '李工', 'fieldservice', 'FS-20260410-012', 'v1', 5,
    #| '2026-04-10T09:00:00Z', '2026-04-11T15:00:00Z', 1, '2026-04-10T09:00:00Z', '2026-04-11T15:00:00Z'),
    #|('clm_260422_019', 'WR-260422-019', 'ast_air_3301', 'SN-AIR-3301', 'BATCH-2511-P',
    #| '医用级空气净化器', 'AP-600Pro', '清风传感科技厂', '华北区', '线上旗舰店',
    #| '许嘉禾', '186****3301', '18610983301', '2025-11-18', 'M1',
    #| '直流无刷风机异响锁死，符合 12 个月只换不修条款，已完成一对一换新绑定与旧机回收签收',
    #| 'replacement', 'closed', 'in_warranty', 'pol_air_12m_v1', 1,
    #| 0, '', '', 90, 0, 1, '换新专员·苏宁', 'returns', 'RMA-20260420-019', 'v1', 5,
    #| '2026-04-22T10:00:00Z', '2026-04-24T18:00:00Z', 1, '2026-04-22T10:00:00Z', '2026-04-24T18:00:00Z');
    #|
    #|INSERT INTO eligibility_checks (
    #|  id, claim_id, policy_id, policy_version, policy_snapshot_json, serial_no,
    #|  purchase_date, warranty_expires_at, proof_status, proof_ref,
    #|  exclusion_triggered, exclusion_detail, repeat_claim_id, verdict, reason,
    #|  checked_by, checked_by_name, checked_at
    #|) VALUES
    #|('elg_031', 'clm_260506_031', 'pol_hvac_24m_v1', 1,
    #| '{"code":"POL-HVAC-24M","version":1,"name":"家用空调 24 个月整机保修政策","durationMonths":24,"repeatWindowDays":90,"effectiveFrom":"2025-01-01"}',
    #| 'SN-GREE-8821', '2025-08-16', '2027-08-16', 'verified', 'INV-20250816-8821',
    #| 0, '', '', 'in_warranty', '核验购机日期 2025-08-16 在 24 个月保修期内（至 2027-08-16），发票凭证齐全且未命中排除条款',
    #| 1, '质保核验员·陈静', '2026-05-06T09:35:00Z'),
    #|('elg_028', 'clm_260504_028', 'pol_hvac_24m_v1', 1,
    #| '{"code":"POL-HVAC-24M","version":1,"name":"家用空调 24 个月整机保修政策","durationMonths":24,"repeatWindowDays":90,"effectiveFrom":"2025-01-01"}',
    #| 'SN-MIDEA-5502', '2025-09-10', '2027-09-10', 'verified', 'INV-20250910-5502',
    #| 0, '', 'clm_260318_009', 'in_warranty', '保内有效；检测到 90 天内同序列同故障码 E6 历史案件 WR-260318-009，已自动关联并升级',
    #| 1, '质保核验员·陈静', '2026-05-04T10:40:00Z'),
    #|('elg_029', 'clm_260505_029', 'pol_heat_18m_v1', 1,
    #| '{"code":"POL-HEAT-18M","version":1,"name":"商用热泵 18 个月核心部件质保","durationMonths":18,"repeatWindowDays":90,"effectiveFrom":"2025-03-01"}',
    #| 'SN-HEAT-4109', '2025-10-12', '2027-04-12', 'missing', '',
    #| 0, '', '', 'pending_proof', '尚未上传工程调试验收单与购机发票，不可仅凭口述判定保内，需客户补证',
    #| 1, '客服专员·何欣', '2026-05-05T11:40:00Z'),
    #|('elg_024', 'clm_260502_024', 'pol_hvac_24m_v1', 1,
    #| '{"code":"POL-HVAC-24M","version":1,"name":"家用空调 24 个月整机保修政策","durationMonths":24,"repeatWindowDays":90,"effectiveFrom":"2025-01-01"}',
    #| 'SN-HVAC-1102', '2023-04-05', '2025-04-05', 'verified', 'INV-20230405-1102',
    #| 1, '非授权拆机且已超过 24 个月保修期（2025-04-05 到期）', '', 'out_of_warranty',
    #| '已过保且命中非授权拆机排除条款，判定为保外',
    #| 1, '客服专员·何欣', '2026-05-02T15:30:00Z');
    #|
    #|INSERT INTO authorizations (
    #|  id, claim_id, auth_no, service_mode, auth_type, item_name, part_code,
    #|  approved_qty, used_qty, cancelled_qty, remaining_qty,
    #|  approved_amount_cents, used_amount_cents, cancelled_amount_cents,
    #|  remaining_amount_cents, customer_consent, customer_consent_at,
    #|  requires_reapproval, status, superseded_by_id, approved_by,
    #|  approved_by_name, notes, created_at, updated_at
    #|) VALUES
    #|('auth_031_visit', 'clm_260506_031', 'AUTH-260506-01', 'onsite_repair', 'visit',
    #| '上门维修服务 1 次', 'SVC-ONSITE-STD', 1, 0, 0, 1,
    #| 30000, 0, 0, 30000, 1, '2026-05-06T10:15:00Z', 0, 'approved', '',
    #| 1, '保修主管·林峰', '授权上门检修 1 次，超次须重新审批',
    #| '2026-05-06T10:20:00Z', '2026-05-06T10:20:00Z'),
    #|('auth_031_part', 'clm_260506_031', 'AUTH-260506-02', 'onsite_repair', 'part',
    #| '更换风机电容 1 件', 'CAP-FAN-3.5UF', 1, 0, 0, 1,
    #| 12000, 0, 0, 12000, 1, '2026-05-06T10:15:00Z', 0, 'approved', '',
    #| 1, '保修主管·林峰', '授权更换原厂风机启动电容 1 件，旧件须现场回收拍照',
    #| '2026-05-06T10:25:00Z', '2026-05-06T10:25:00Z'),
    #|('auth_028_visit', 'clm_260504_028', 'AUTH-260504-01', 'onsite_repair', 'visit',
    #| '重复故障升级上门检测与主板更换', 'PCB-OUT-N8', 1, 1, 0, 0,
    #| 68000, 62000, 6000, 0, 1, '2026-05-04T11:30:00Z', 0, 'exhausted', '',
    #| 1, '保修主管·林峰', '90 天重复故障升级授权，已核销',
    #| '2026-05-04T11:35:00Z', '2026-05-05T14:20:00Z'),
    #|('auth_026_mail', 'clm_260503_026', 'AUTH-260503-01', 'mail_in', 'part',
    #| '寄修更换 PM2.5 激光传感模组', 'SEN-PM25-PRO', 1, 1, 0, 0,
    #| 24000, 24000, 0, 0, 1, '2026-05-03T11:00:00Z', 0, 'exhausted', '',
    #| 1, '保修主管·林峰', '已维修测试通过，待客户确认',
    #| '2026-05-03T11:05:00Z', '2026-05-05T16:40:00Z'),
    #|('auth_012_visit', 'clm_260410_012', 'AUTH-260410-01', 'onsite_repair', 'visit',
    #| '上门更换蒸发器感温包', 'SEN-EVAP-10K', 1, 1, 0, 0,
    #| 28000, 26000, 2000, 0, 1, '2026-04-10T10:00:00Z', 0, 'exhausted', '',
    #| 1, '保修主管·林峰', '已结案',
    #| '2026-04-10T10:10:00Z', '2026-04-11T15:00:00Z'),
    #|('auth_009_visit', 'clm_260318_009', 'AUTH-260318-01', 'onsite_repair', 'visit',
    #| '上门检修 E6 通讯线束', 'WIRE-COMM-N8', 1, 1, 0, 0,
    #| 32000, 32000, 0, 0, 1, '2026-03-18T10:00:00Z', 0, 'exhausted', '',
    #| 1, '保修主管·林峰', '首修已结案',
    #| '2026-03-18T10:05:00Z', '2026-03-19T16:30:00Z'),
    #|('auth_019_rep', 'clm_260422_019', 'AUTH-260422-01', 'replacement', 'replacement',
    #| '整机换新 AP-600Pro（一对一回收旧机）', 'AP-600PRO-UNIT', 1, 1, 0, 0,
    #| 145000, 145000, 0, 0, 1, '2026-04-22T14:00:00Z', 0, 'exhausted', '',
    #| 1, '保修主管·林峰', '换新完成并绑定序列',
    #| '2026-04-22T14:10:00Z', '2026-04-24T18:00:00Z');
    #|
    #|INSERT INTO repair_actions (
    #|  id, claim_id, authorization_id, revision_no, parent_action_id, fault_code,
    #|  action_type, action_detail, part_name, part_serial_no, old_part_recovered,
    #|  old_part_serial_no, consume_qty, labor_amount_cents, parts_amount_cents,
    #|  test_result, test_notes, waiver_reason, technician_userid, technician_name,
    #|  performed_at, created_at
    #|) VALUES
    #|('rep_009_1', 'clm_260318_009', 'auth_009_visit', 1, '', 'E6', 'repair',
    #| '重接外机通讯线束并更换通讯端子排，满载制热运行 30 分钟无报错',
    #| '通讯端子排', 'PART-WIRE-0091', 1, 'OLD-WIRE-0091', 1, 20000, 12000,
    #| 'passed', '制热 26℃ 连续运行 30 分钟通讯波形稳定', '', 1, '王明',
    #| '2026-03-19T11:20:00Z', '2026-03-19T11:25:00Z'),
    #|('rep_028_1', 'clm_260504_028', 'auth_028_visit', 1, '', 'E6', 'repair',
    #| '二次 E6 升级排查，定位外机主控板光耦虚焊，更换原厂新版外机主控板',
    #| '外机主控板 PCB', 'PART-PCB-260505', 1, 'OLD-PCB-250899', 1, 22000, 40000,
    #| 'passed', '连续高低温循环测试 45 分钟通过，待安排客户回访确认', '', 1, '周涛',
    #| '2026-05-05T14:10:00Z', '2026-05-05T14:20:00Z'),
    #|('rep_026_1', 'clm_260503_026', 'auth_026_mail', 1, '', 'S2', 'repair',
    #| '拆机清理风道并更换 PM2.5 激光颗粒物传感模组，标定零点',
    #| 'PM2.5 传感模组', 'PART-SEN-260505', 1, 'OLD-SEN-251188', 1, 9000, 15000,
    #| 'passed', '标准烟雾箱对比误差 < 3%，测试通过，已寄回待客户签收确认', '', 1, '刘洋',
    #| '2026-05-05T16:30:00Z', '2026-05-05T16:40:00Z'),
    #|('rep_012_1', 'clm_260410_012', 'auth_012_visit', 1, '', 'E2', 'repair',
    #| '更换内机蒸发器 10K 感温包，校准管温曲线，试机 30 分钟正常',
    #| '蒸发器感温包', 'PART-EVAP-260411', 1, 'OLD-EVAP-250612', 1, 18000, 8000,
    #| 'passed', '出风口温差 11.4℃，防冻结保护未触发，一次修复通过', '', 1, '李工',
    #| '2026-04-11T10:30:00Z', '2026-04-11T10:35:00Z');
    #|
    #|INSERT INTO replacement_assets (
    #|  id, claim_id, authorization_id, old_asset_id, old_serial_no,
    #|  new_asset_id, new_serial_no, old_unit_return_status, notes,
    #|  replaced_by, replaced_by_name, replaced_at
    #|) VALUES
    #|('rpl_019', 'clm_260422_019', 'auth_019_rep', 'ast_air_3301', 'SN-AIR-3301',
    #| 'ast_air_3301_r1', 'SN-AIR-3301-R1', 'received',
    #| '旧机 SN-AIR-3301 已回收至华北备件库核销，新机 SN-AIR-3301-R1 延用原保修到期日 2026-11-18',
    #| 1, '换新专员·苏宁', '2026-04-24T15:30:00Z');
    #|
    #|INSERT INTO customer_confirmations (
    #|  id, claim_id, confirmed_by_name, contact_channel, confirmed,
    #|  satisfaction_score, feedback, proof_attachment_id, recorded_by,
    #|  recorded_by_name, confirmed_at
    #|) VALUES
    #|('cnf_009', 'clm_260318_009', '林国强', 'phone', 1, 4, '机器恢复制热，服务响应及时', '', 1, '客服回访·何欣', '2026-03-19T16:15:00Z'),
    #|('cnf_012', 'clm_260410_012', '周明远', 'sms', 1, 5, '工程师准时上门，一次修好非常满意', '', 1, '客服回访·何欣', '2026-04-11T14:50:00Z'),
    #|('cnf_019', 'clm_260422_019', '许嘉禾', 'wechat', 1, 5, '换新机运行安静，旧机顺丰已取走', '', 1, '换新专员·苏宁', '2026-04-24T17:40:00Z');
    #|
    #|INSERT INTO claim_events (
    #|  id, claim_id, entity_type, entity_id, event_type, actor_userid,
    #|  actor_name, summary, payload_json, created_at
    #|) VALUES
    #|('evt_001', 'clm_260506_031', 'claim', 'clm_260506_031', 'claim.created', 1, '客服专员·何欣',
    #| '受理空调 SN-GREE-8821 报修案件 WR-260506-031（故障码 E6）', '{"serialNo":"SN-GREE-8821","faultCode":"E6"}', '2026-05-06T09:10:00Z'),
    #|('evt_002', 'clm_260506_031', 'eligibility', 'elg_031', 'eligibility.verified', 1, '质保核验员·陈静',
    #| '引用冻结政策 POL-HVAC-24M v1 完成资格校验：判定保内（保修至 2027-08-16）', '{"verdict":"in_warranty","policyVersion":1}', '2026-05-06T09:35:00Z'),
    #|('evt_003', 'clm_260506_031', 'authorization', 'auth_031_visit', 'authorization.granted', 1, '保修主管·林峰',
    #| '批准授权 AUTH-260506-01（上门维修 1 次）与 AUTH-260506-02（更换风机电容 1 件）', '{"visitQty":1,"partQty":1}', '2026-05-06T10:25:00Z'),
    #|('evt_004', 'clm_260504_028', 'claim', 'clm_260504_028', 'repeat_fault.escalated', 1, '系统规则引擎',
    #| '90 天内检测到同序列 SN-MIDEA-5502 同故障码 E6（关联 WR-260318-009），自动升级至技术主管', '{"repeatOf":"WR-260318-009","windowDays":90}', '2026-05-04T10:15:00Z'),
    #|('evt_005', 'clm_260422_019', 'replacement', 'rpl_019', 'replacement.bound', 1, '换新专员·苏宁',
    #| '完成整机换新一比一绑定：SN-AIR-3301 -> SN-AIR-3301-R1，旧机已回收', '{"oldSerial":"SN-AIR-3301","newSerial":"SN-AIR-3301-R1"}', '2026-04-24T15:30:00Z');
    #|
    #|INSERT INTO outbox_notifications (
    #|  id, dedupe_key, target_userid, event_type, title, body, link_query,
    #|  status, attempts, last_error, created_at, updated_at
    #|) VALUES
    #|('obx_001', 'repeat:clm_260504_028', 0, 'repeat_fault.escalated',
    #| '90天重复故障升级提醒 · WR-260504-028',
    #| '序列号 SN-MIDEA-5502 在 90 天窗口内再次出现 E6 故障（关联原案 WR-260318-009），已自动升级。',
    #| 'clm_260504_028', 'sent', 1, '', '2026-05-04T10:15:00Z', '2026-05-04T10:15:02Z'),
    #|('obx_002', 'auth:auth_031_visit', 0, 'authorization.granted',
    #| '保修授权已下发 · WR-260506-031',
    #| '空调 SN-GREE-8821（故障码 E6）已批准上门维修 1 次、更换风机电容 1 件，请安排工程师履约。',
    #| 'clm_260506_031', 'sent', 1, '', '2026-05-06T10:25:00Z', '2026-05-06T10:25:01Z'),
    #|('obx_003', 'proof:clm_260505_029', 0, 'eligibility.pending_proof',
    #| '待补证跟进提醒 · WR-260505-029',
    #| '商用热泵 SN-HEAT-4109 缺少验收单与发票凭证，请通知客户补充后重新核验资格。',
    #| 'clm_260505_029', 'failed', 1, '等待通知通道确认，可点击重试投递', '2026-05-05T11:40:00Z', '2026-05-05T11:41:00Z');
    #|
    #|INSERT INTO saved_views (
    #|  id, owner_userid, name, scope, filters_json, is_shared, created_at
    #|) VALUES
    #|('view_repeat_90d', 1, '90天重复故障升级', 'claims', '{"repeatOnly":true}', 1, '2026-05-01T00:00:00Z'),
    #|('view_pending_confirm', 1, '待客户确认结案', 'claims', '{"status":"awaiting_customer"}', 1, '2026-05-01T00:00:00Z'),
    #|('view_south_hvac', 1, '华南区空调保修', 'claims', '{"region":"华南区"}', 1, '2026-05-01T00:00:00Z');
  exec_sql(self.conn, seed_sql)
}

///|
pub fn Store::get_kv(self : Store, key : String) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_kv WHERE key = ?1") catch {
    _ => return ""
  }
  bind_str(stmt, 1, key)
  let mut out = ""
  let ok = stmt.step() catch { _ => false }
  if ok {
    out = col_str(stmt, 0)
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
    "INSERT INTO app_kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig {
  let id_str = self.get_kv("bot_id")
  let id = @string.parse_int(id_str) catch { _ => 0 }
  let name = self.get_kv("bot_name")
  let token = self.get_kv("bot_token")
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
  let raw = self.get_kv("known_admins")
  let list = @plugin_kit.parse_admin_ids(raw)
  if list.contains(userid) {
    return
  }
  list.push(userid)
  let parts : Array[String] = list.map(fn(u) { u.to_string() })
  self.set_kv("known_admins", parts.join(","))
}

///|
pub fn Store::list_known_admins(self : Store) -> Array[Int32] {
  @plugin_kit.parse_admin_ids(self.get_kv("known_admins"))
}

///|
pub fn Store::pending_badge_count(self : Store) -> Int32 {
  let c = scalar_i64(
    self.conn,
    "SELECT COUNT(*) FROM claims WHERE status IN ('received','verifying','authorized','in_repair','awaiting_customer','on_hold','reopened')",
  ) catch {
    _ => 0L
  }
  c.to_int()
}

///|
fn read_policy_row(stmt : @sqlite3.Statement) -> PolicyRecord {
  {
    id: col_str(stmt, 0),
    code: col_str(stmt, 1),
    version: col_int(stmt, 2),
    parent_policy_id: col_str(stmt, 3),
    name: col_str(stmt, 4),
    product_category: col_str(stmt, 5),
    product_model: col_str(stmt, 6),
    region: col_str(stmt, 7),
    channel: col_str(stmt, 8),
    duration_months: col_int(stmt, 9),
    usage_conditions: col_str(stmt, 10),
    exclusions: parse_json_str_array(col_str(stmt, 11)),
    max_auth_amount_cents: col_i64(stmt, 12),
    max_visits: col_int(stmt, 13),
    repeat_window_days: col_int(stmt, 14),
    effective_from: col_str(stmt, 15),
    effective_to: col_str(stmt, 16),
    status: col_str(stmt, 17),
    is_frozen: col_bool(stmt, 18),
    notes: col_str(stmt, 19),
    created_by: col_int(stmt, 20),
    created_at: col_str(stmt, 21),
  }
}

///|
fn read_asset_row(stmt : @sqlite3.Statement) -> CoveredAssetRecord {
  {
    id: col_str(stmt, 0),
    serial_no: col_str(stmt, 1),
    batch_no: col_str(stmt, 2),
    product_name: col_str(stmt, 3),
    product_model: col_str(stmt, 4),
    product_category: col_str(stmt, 5),
    supplier: col_str(stmt, 6),
    region: col_str(stmt, 7),
    channel: col_str(stmt, 8),
    customer_name: col_str(stmt, 9),
    customer_contact_masked: col_str(stmt, 10),
    customer_contact_full: col_str(stmt, 11),
    purchase_date: col_str(stmt, 12),
    sales_proof_ref: col_str(stmt, 13),
    policy_id: col_str(stmt, 14),
    policy_version: col_int(stmt, 15),
    warranty_expires_at: col_str(stmt, 16),
    status: col_str(stmt, 17),
    replaced_by_asset_id: col_str(stmt, 18),
    replaces_asset_id: col_str(stmt, 19),
    external_source_system: col_str(stmt, 20),
    external_source_id: col_str(stmt, 21),
    external_source_version: col_str(stmt, 22),
    created_at: col_str(stmt, 23),
    updated_at: col_str(stmt, 24),
  }
}

///|
fn read_claim_row(stmt : @sqlite3.Statement) -> ClaimRecord {
  {
    id: col_str(stmt, 0),
    claim_no: col_str(stmt, 1),
    asset_id: col_str(stmt, 2),
    serial_no: col_str(stmt, 3),
    batch_no: col_str(stmt, 4),
    product_name: col_str(stmt, 5),
    product_model: col_str(stmt, 6),
    supplier: col_str(stmt, 7),
    region: col_str(stmt, 8),
    channel: col_str(stmt, 9),
    customer_name: col_str(stmt, 10),
    customer_contact_masked: col_str(stmt, 11),
    customer_contact_full: col_str(stmt, 12),
    purchase_date: col_str(stmt, 13),
    fault_code: col_str(stmt, 14),
    fault_symptom: col_str(stmt, 15),
    service_mode: col_str(stmt, 16),
    status: col_str(stmt, 17),
    eligibility_result: col_str(stmt, 18),
    eligibility_policy_id: col_str(stmt, 19),
    eligibility_policy_version: col_int(stmt, 20),
    is_repeat_fault: col_bool(stmt, 21),
    repeat_of_claim_id: col_str(stmt, 22),
    repeat_of_claim_no: col_str(stmt, 23),
    repeat_window_days: col_int(stmt, 24),
    escalated: col_bool(stmt, 25),
    assignee_userid: col_int(stmt, 26),
    assignee_name: col_str(stmt, 27),
    external_source_system: col_str(stmt, 28),
    external_source_id: col_str(stmt, 29),
    external_source_version: col_str(stmt, 30),
    version: col_int(stmt, 31),
    received_at: col_str(stmt, 32),
    closed_at: col_str(stmt, 33),
    created_by: col_int(stmt, 34),
    created_at: col_str(stmt, 35),
    updated_at: col_str(stmt, 36),
  }
}

///|
fn read_eligibility_row(stmt : @sqlite3.Statement) -> EligibilityCheckRecord {
  {
    id: col_str(stmt, 0),
    claim_id: col_str(stmt, 1),
    policy_id: col_str(stmt, 2),
    policy_version: col_int(stmt, 3),
    policy_snapshot_json: col_str(stmt, 4),
    serial_no: col_str(stmt, 5),
    purchase_date: col_str(stmt, 6),
    warranty_expires_at: col_str(stmt, 7),
    proof_status: col_str(stmt, 8),
    proof_ref: col_str(stmt, 9),
    exclusion_triggered: col_bool(stmt, 10),
    exclusion_detail: col_str(stmt, 11),
    repeat_claim_id: col_str(stmt, 12),
    verdict: col_str(stmt, 13),
    reason: col_str(stmt, 14),
    checked_by: col_int(stmt, 15),
    checked_by_name: col_str(stmt, 16),
    checked_at: col_str(stmt, 17),
  }
}

///|
fn read_authorization_row(stmt : @sqlite3.Statement) -> AuthorizationRecord {
  {
    id: col_str(stmt, 0),
    claim_id: col_str(stmt, 1),
    auth_no: col_str(stmt, 2),
    service_mode: col_str(stmt, 3),
    auth_type: col_str(stmt, 4),
    item_name: col_str(stmt, 5),
    part_code: col_str(stmt, 6),
    approved_qty: col_int(stmt, 7),
    used_qty: col_int(stmt, 8),
    cancelled_qty: col_int(stmt, 9),
    remaining_qty: col_int(stmt, 10),
    approved_amount_cents: col_i64(stmt, 11),
    used_amount_cents: col_i64(stmt, 12),
    cancelled_amount_cents: col_i64(stmt, 13),
    remaining_amount_cents: col_i64(stmt, 14),
    customer_consent: col_bool(stmt, 15),
    customer_consent_at: col_str(stmt, 16),
    requires_reapproval: col_bool(stmt, 17),
    status: col_str(stmt, 18),
    superseded_by_id: col_str(stmt, 19),
    approved_by: col_int(stmt, 20),
    approved_by_name: col_str(stmt, 21),
    notes: col_str(stmt, 22),
    created_at: col_str(stmt, 23),
    updated_at: col_str(stmt, 24),
  }
}

///|
fn read_repair_row(stmt : @sqlite3.Statement) -> RepairActionRecord {
  {
    id: col_str(stmt, 0),
    claim_id: col_str(stmt, 1),
    authorization_id: col_str(stmt, 2),
    revision_no: col_int(stmt, 3),
    parent_action_id: col_str(stmt, 4),
    fault_code: col_str(stmt, 5),
    action_type: col_str(stmt, 6),
    action_detail: col_str(stmt, 7),
    part_name: col_str(stmt, 8),
    part_serial_no: col_str(stmt, 9),
    old_part_recovered: col_bool(stmt, 10),
    old_part_serial_no: col_str(stmt, 11),
    consume_qty: col_int(stmt, 12),
    labor_amount_cents: col_i64(stmt, 13),
    parts_amount_cents: col_i64(stmt, 14),
    test_result: col_str(stmt, 15),
    test_notes: col_str(stmt, 16),
    waiver_reason: col_str(stmt, 17),
    technician_userid: col_int(stmt, 18),
    technician_name: col_str(stmt, 19),
    performed_at: col_str(stmt, 20),
    created_at: col_str(stmt, 21),
  }
}

///|
fn read_replacement_row(stmt : @sqlite3.Statement) -> ReplacementAssetRecord {
  {
    id: col_str(stmt, 0),
    claim_id: col_str(stmt, 1),
    authorization_id: col_str(stmt, 2),
    old_asset_id: col_str(stmt, 3),
    old_serial_no: col_str(stmt, 4),
    new_asset_id: col_str(stmt, 5),
    new_serial_no: col_str(stmt, 6),
    old_unit_return_status: col_str(stmt, 7),
    notes: col_str(stmt, 8),
    replaced_by: col_int(stmt, 9),
    replaced_by_name: col_str(stmt, 10),
    replaced_at: col_str(stmt, 11),
  }
}

///|
fn read_confirmation_row(stmt : @sqlite3.Statement) -> CustomerConfirmationRecord {
  {
    id: col_str(stmt, 0),
    claim_id: col_str(stmt, 1),
    confirmed_by_name: col_str(stmt, 2),
    contact_channel: col_str(stmt, 3),
    confirmed: col_bool(stmt, 4),
    satisfaction_score: col_int(stmt, 5),
    feedback: col_str(stmt, 6),
    proof_attachment_id: col_str(stmt, 7),
    recorded_by: col_int(stmt, 8),
    recorded_by_name: col_str(stmt, 9),
    confirmed_at: col_str(stmt, 10),
  }
}

///|
fn read_event_row(stmt : @sqlite3.Statement) -> ClaimEventRecord {
  {
    id: col_str(stmt, 0),
    claim_id: col_str(stmt, 1),
    entity_type: col_str(stmt, 2),
    entity_id: col_str(stmt, 3),
    event_type: col_str(stmt, 4),
    actor_userid: col_int(stmt, 5),
    actor_name: col_str(stmt, 6),
    summary: col_str(stmt, 7),
    payload_json: col_str(stmt, 8),
    created_at: col_str(stmt, 9),
  }
}

///|
fn read_attachment_row(stmt : @sqlite3.Statement) -> AttachmentRecord {
  {
    id: col_str(stmt, 0),
    file_key: col_str(stmt, 1),
    claim_id: col_str(stmt, 2),
    entity_type: col_str(stmt, 3),
    entity_id: col_str(stmt, 4),
    filename: col_str(stmt, 5),
    mime_type: col_str(stmt, 6),
    size_bytes: col_int(stmt, 7),
    sha256: col_str(stmt, 8),
    storage_path: col_str(stmt, 9),
    uploaded_by: col_int(stmt, 10),
    uploaded_by_name: col_str(stmt, 11),
    scope_region: col_str(stmt, 12),
    created_at: col_str(stmt, 13),
  }
}

///|
fn read_outbox_row(stmt : @sqlite3.Statement) -> OutboxRecord {
  {
    id: col_str(stmt, 0),
    dedupe_key: col_str(stmt, 1),
    target_userid: col_int(stmt, 2),
    event_type: col_str(stmt, 3),
    title: col_str(stmt, 4),
    body: col_str(stmt, 5),
    link_query: col_str(stmt, 6),
    status: col_str(stmt, 7),
    attempts: col_int(stmt, 8),
    last_error: col_str(stmt, 9),
    created_at: col_str(stmt, 10),
    updated_at: col_str(stmt, 11),
  }
}

///|
fn read_saved_view_row(stmt : @sqlite3.Statement) -> SavedViewRecord {
  {
    id: col_str(stmt, 0),
    owner_userid: col_int(stmt, 1),
    name: col_str(stmt, 2),
    scope: col_str(stmt, 3),
    filters_json: col_str(stmt, 4),
    is_shared: col_bool(stmt, 5),
    created_at: col_str(stmt, 6),
  }
}

///|
fn read_role_row(stmt : @sqlite3.Statement) -> RoleBindingRecord {
  {
    id: col_str(stmt, 0),
    userid: col_int(stmt, 1),
    role: col_str(stmt, 2),
    region_scope: col_str(stmt, 3),
    can_export: col_bool(stmt, 4),
    can_view_sensitive: col_bool(stmt, 5),
    revoked_at: col_str(stmt, 6),
    granted_by: col_int(stmt, 7),
    created_at: col_str(stmt, 8),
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
    "SELECT id, userid, role, region_scope, can_export, can_view_sensitive, revoked_at, granted_by, created_at FROM role_bindings WHERE userid = ?1 ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  bind_int(stmt, 1, userid)
  try {
    while stmt.step() {
      out.push(read_role_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_role_bindings(
  self : Store,
) -> Array[RoleBindingRecord] raise @plugin_kit.ApiFail {
  let out : Array[RoleBindingRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, userid, role, region_scope, can_export, can_view_sensitive, revoked_at, granted_by, created_at FROM role_bindings ORDER BY created_at DESC",
  )
  try {
    while stmt.step() {
      out.push(read_role_row(stmt))
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("list_role_bindings failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::append_event(
  self : Store,
  claim_id : String,
  entity_type : String,
  entity_id : String,
  event_type : String,
  actor_userid : Int32,
  actor_name : String,
  summary : String,
  payload : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let id = self.next_id("evt")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO claim_events (id, claim_id, entity_type, entity_id, event_type, actor_userid, actor_name, summary, payload_json, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, claim_id)
  bind_str(stmt, 3, entity_type)
  bind_str(stmt, 4, entity_id)
  bind_str(stmt, 5, event_type)
  bind_int(stmt, 6, actor_userid)
  bind_str(stmt, 7, actor_name)
  bind_str(stmt, 8, summary)
  bind_str(stmt, 9, payload.stringify())
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::enqueue_outbox(
  self : Store,
  dedupe_key : String,
  target_userid : Int32,
  event_type : String,
  title : String,
  body : String,
  link_query : String,
) -> Unit {
  let id = self.next_id("obx")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO outbox_notifications (id, dedupe_key, target_userid, event_type, title, body, link_query, status, attempts, last_error, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,'pending',0,'',?8,?9)",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, dedupe_key)
  bind_int(stmt, 3, target_userid)
  bind_str(stmt, 4, event_type)
  bind_str(stmt, 5, title)
  bind_str(stmt, 6, body)
  bind_str(stmt, 7, link_query)
  bind_str(stmt, 8, now)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt) catch { _ => () }
}

///|
pub fn Store::list_outbox(
  self : Store,
  status~ : String = "",
  limit~ : Int32 = 50,
) -> Array[OutboxRecord] {
  let out : Array[OutboxRecord] = []
  let sql = if status != "" {
    "SELECT id, dedupe_key, target_userid, event_type, title, body, link_query, status, attempts, last_error, created_at, updated_at FROM outbox_notifications WHERE status = ?1 ORDER BY created_at DESC LIMIT ?2"
  } else {
    "SELECT id, dedupe_key, target_userid, event_type, title, body, link_query, status, attempts, last_error, created_at, updated_at FROM outbox_notifications ORDER BY created_at DESC LIMIT ?1"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return out }
  if status != "" {
    bind_str(stmt, 1, status)
    bind_int(stmt, 2, limit)
  } else {
    bind_int(stmt, 1, limit)
  }
  try {
    while stmt.step() {
      out.push(read_outbox_row(stmt))
    }
  } catch {
    _ => ()
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_outbox(self : Store, id : String) -> OutboxRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, dedupe_key, target_userid, event_type, title, body, link_query, status, attempts, last_error, created_at, updated_at FROM outbox_notifications WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let mut res : OutboxRecord? = None
  let ok = stmt.step() catch { _ => false }
  if ok {
    res = Some(read_outbox_row(stmt))
  }
  finish_stmt(stmt)
  res
}

///|
pub fn Store::mark_outbox_result(
  self : Store,
  id : String,
  status : String,
  last_error : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE outbox_notifications SET status = ?1, attempts = attempts + 1, last_error = ?2, updated_at = ?3 WHERE id = ?4",
  )
  bind_str(stmt, 1, status)
  bind_str(stmt, 2, last_error)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, id)
  step_and_finalize(stmt)
}

///|
pub fn Store::check_idempotency(
  self : Store,
  key : String,
  method_str : String,
  path : String,
  payload_hash : String,
) -> (Int32, Json)? raise @plugin_kit.ApiFail {
  if key.trim().to_owned() == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT method, path, payload_sha256, status_code, response_json FROM idempotency_keys WHERE idempotency_key = ?1",
  )
  bind_str(stmt, 1, key)
  let mut found : (String, String, String, Int32, String)? = None
  let ok = stmt.step() catch { _ => false }
  if ok {
    found = Some(
      (
        col_str(stmt, 0),
        col_str(stmt, 1),
        col_str(stmt, 2),
        col_int(stmt, 3),
        col_str(stmt, 4),
      ),
    )
  }
  finish_stmt(stmt)
  match found {
    None => None
    Some((m, p, h, sc, body_str)) => {
      if m != method_str || p != path || h != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_CONFLICT",
          "幂等键已被其他请求载荷占用，请更换 Idempotency-Key",
        )
      }
      let parsed = @json.parse(body_str) catch { _ => Json::object(Map([])) }
      Some((sc, parsed))
    }
  }
}

///|
pub fn Store::save_idempotency(
  self : Store,
  key : String,
  method_str : String,
  path : String,
  payload_hash : String,
  status_code : Int32,
  response : Json,
) -> Unit {
  if key.trim().to_owned() == "" {
    return
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (idempotency_key, method, path, payload_sha256, status_code, response_json, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, method_str)
  bind_str(stmt, 3, path)
  bind_str(stmt, 4, payload_hash)
  bind_int(stmt, 5, status_code)
  bind_str(stmt, 6, response.stringify())
  bind_str(stmt, 7, now)
  step_and_finalize(stmt) catch { _ => () }
}
