///|
/// SQLite WAL persistence layer, schema initialization, and Chinese demo seeding
/// for Permit to Work (PTW).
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
fn bind_double(stmt : @sqlite3.Statement, index : Int32, val : Double) -> Unit {
  stmt.bind(index~, @sqlite3.Real(val)) catch { _ => () }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  bind_int(stmt, index, if val { 1 } else { 0 })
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
  store.seed_permit_types_if_empty()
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
      #|CREATE TABLE IF NOT EXISTS app_settings (
      #|  key TEXT PRIMARY KEY,
      #|  value TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS known_admins (
      #|  userid INTEGER PRIMARY KEY,
      #|  seen_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS idempotency_keys (
      #|  key TEXT PRIMARY KEY,
      #|  method TEXT NOT NULL,
      #|  path TEXT NOT NULL,
      #|  response_status INTEGER NOT NULL,
      #|  response_body TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS offline_sync_receipts (
      #|  device_seq TEXT PRIMARY KEY,
      #|  action TEXT NOT NULL,
      #|  permit_id TEXT NOT NULL DEFAULT '',
      #|  result_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS permit_types (
      #|  id TEXT PRIMARY KEY,
      #|  code TEXT NOT NULL UNIQUE,
      #|  name TEXT NOT NULL,
      #|  name_en TEXT NOT NULL,
      #|  risk_level TEXT NOT NULL DEFAULT 'high',
      #|  max_duration_hours INTEGER NOT NULL DEFAULT 8,
      #|  max_extension_hours INTEGER NOT NULL DEFAULT 4,
      #|  require_gas_test INTEGER NOT NULL DEFAULT 0,
      #|  require_isolation INTEGER NOT NULL DEFAULT 1,
      #|  suspend_reconfirm_minutes INTEGER NOT NULL DEFAULT 120,
      #|  exclusive_group TEXT NOT NULL DEFAULT 'general',
      #|  required_roles_json TEXT NOT NULL DEFAULT '["applicant","guardian","site_lead","safety_officer"]',
      #|  default_hazards_json TEXT NOT NULL DEFAULT '[]',
      #|  default_controls_json TEXT NOT NULL DEFAULT '[]',
      #|  sort_order INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS permits (
      #|  id TEXT PRIMARY KEY,
      #|  permit_no TEXT NOT NULL UNIQUE,
      #|  permit_group_id TEXT NOT NULL,
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  is_latest INTEGER NOT NULL DEFAULT 1,
      #|  parent_permit_id TEXT NOT NULL DEFAULT '',
      #|  supersede_reason TEXT NOT NULL DEFAULT '',
      #|  project_id TEXT NOT NULL,
      #|  project_name TEXT NOT NULL,
      #|  area_id TEXT NOT NULL,
      #|  area_name TEXT NOT NULL,
      #|  equipment_name TEXT NOT NULL DEFAULT '',
      #|  work_team TEXT NOT NULL DEFAULT '',
      #|  permit_type_code TEXT NOT NULL REFERENCES permit_types(code),
      #|  risk_level TEXT NOT NULL DEFAULT 'high',
      #|  title TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  applicant_id INTEGER NOT NULL DEFAULT 0,
      #|  applicant_name TEXT NOT NULL DEFAULT '',
      #|  guardian_id INTEGER NOT NULL DEFAULT 0,
      #|  guardian_name TEXT NOT NULL DEFAULT '',
      #|  site_lead_id INTEGER NOT NULL DEFAULT 0,
      #|  site_lead_name TEXT NOT NULL DEFAULT '',
      #|  safety_officer_id INTEGER NOT NULL DEFAULT 0,
      #|  safety_officer_name TEXT NOT NULL DEFAULT '',
      #|  emergency_contact TEXT NOT NULL DEFAULT '',
      #|  emergency_phone TEXT NOT NULL DEFAULT '',
      #|  qualification_no TEXT NOT NULL DEFAULT '',
      #|  qualification_valid_until TEXT NOT NULL DEFAULT '',
      #|  planned_start_at TEXT NOT NULL,
      #|  planned_end_at TEXT NOT NULL,
      #|  actual_start_at TEXT NOT NULL DEFAULT '',
      #|  actual_end_at TEXT NOT NULL DEFAULT '',
      #|  max_valid_until TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  conflict_waived INTEGER NOT NULL DEFAULT 0,
      #|  conflict_waiver_reason TEXT NOT NULL DEFAULT '',
      #|  conflict_waived_by INTEGER NOT NULL DEFAULT 0,
      #|  conflict_waived_by_name TEXT NOT NULL DEFAULT '',
      #|  suspended_at TEXT NOT NULL DEFAULT '',
      #|  suspend_reason TEXT NOT NULL DEFAULT '',
      #|  reconfirm_required INTEGER NOT NULL DEFAULT 0,
      #|  reconfirmed_at TEXT NOT NULL DEFAULT '',
      #|  reconfirmed_by INTEGER NOT NULL DEFAULT 0,
      #|  reconfirmed_by_name TEXT NOT NULL DEFAULT '',
      #|  ppe_checked INTEGER NOT NULL DEFAULT 0,
      #|  weather_ok INTEGER NOT NULL DEFAULT 0,
      #|  pre_start_checked_at TEXT NOT NULL DEFAULT '',
      #|  close_people_cleared INTEGER NOT NULL DEFAULT 0,
      #|  close_tools_cleared INTEGER NOT NULL DEFAULT 0,
      #|  close_residual_risk_note TEXT NOT NULL DEFAULT '',
      #|  closed_by INTEGER NOT NULL DEFAULT 0,
      #|  closed_by_name TEXT NOT NULL DEFAULT '',
      #|  closed_at TEXT NOT NULL DEFAULT '',
      #|  revoked_by INTEGER NOT NULL DEFAULT 0,
      #|  revoked_by_name TEXT NOT NULL DEFAULT '',
      #|  revoked_at TEXT NOT NULL DEFAULT '',
      #|  revoke_reason TEXT NOT NULL DEFAULT '',
      #|  verify_code TEXT NOT NULL UNIQUE,
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  source_key TEXT NOT NULL DEFAULT '',
      #|  revision_lock INTEGER NOT NULL DEFAULT 1,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_permits_area_type ON permits(area_id, permit_type_code, status);
      #|CREATE INDEX IF NOT EXISTS idx_permits_project ON permits(project_id, status, planned_start_at DESC);
      #|CREATE INDEX IF NOT EXISTS idx_permits_group ON permits(permit_group_id, version DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS hazards (
      #|  id TEXT PRIMARY KEY,
      #|  permit_id TEXT NOT NULL REFERENCES permits(id) ON DELETE CASCADE,
      #|  code TEXT NOT NULL DEFAULT '',
      #|  category TEXT NOT NULL DEFAULT 'general',
      #|  description TEXT NOT NULL,
      #|  severity TEXT NOT NULL DEFAULT 'high',
      #|  identified_by TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_hazards_permit ON hazards(permit_id);
      #|
      #|CREATE TABLE IF NOT EXISTS controls (
      #|  id TEXT PRIMARY KEY,
      #|  permit_id TEXT NOT NULL REFERENCES permits(id) ON DELETE CASCADE,
      #|  hazard_id TEXT NOT NULL DEFAULT '',
      #|  title TEXT NOT NULL,
      #|  measure_type TEXT NOT NULL DEFAULT 'admin',
      #|  required INTEGER NOT NULL DEFAULT 1,
      #|  completed INTEGER NOT NULL DEFAULT 0,
      #|  verified_by INTEGER NOT NULL DEFAULT 0,
      #|  verified_by_name TEXT NOT NULL DEFAULT '',
      #|  verified_at TEXT NOT NULL DEFAULT '',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_controls_permit ON controls(permit_id);
      #|
      #|CREATE TABLE IF NOT EXISTS isolations (
      #|  id TEXT PRIMARY KEY,
      #|  permit_id TEXT NOT NULL REFERENCES permits(id) ON DELETE CASCADE,
      #|  point_no TEXT NOT NULL,
      #|  equipment_tag TEXT NOT NULL DEFAULT '',
      #|  energy_type TEXT NOT NULL DEFAULT 'electrical',
      #|  isolation_method TEXT NOT NULL DEFAULT '',
      #|  lock_tag_no TEXT NOT NULL DEFAULT '',
      #|  energy_state TEXT NOT NULL DEFAULT 'isolated',
      #|  status TEXT NOT NULL DEFAULT 'planned',
      #|  photo_id TEXT NOT NULL DEFAULT '',
      #|  photo_url TEXT NOT NULL DEFAULT '',
      #|  verified_by INTEGER NOT NULL DEFAULT 0,
      #|  verified_by_name TEXT NOT NULL DEFAULT '',
      #|  verified_at TEXT NOT NULL DEFAULT '',
      #|  removed_by INTEGER NOT NULL DEFAULT 0,
      #|  removed_by_name TEXT NOT NULL DEFAULT '',
      #|  removed_at TEXT NOT NULL DEFAULT '',
      #|  residual_risk_recorded INTEGER NOT NULL DEFAULT 0,
      #|  residual_risk_note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_isolations_permit ON isolations(permit_id);
      #|
      #|CREATE TABLE IF NOT EXISTS gas_tests (
      #|  id TEXT PRIMARY KEY,
      #|  permit_id TEXT NOT NULL REFERENCES permits(id) ON DELETE CASCADE,
      #|  tested_at TEXT NOT NULL,
      #|  valid_until TEXT NOT NULL,
      #|  oxygen_pct REAL NOT NULL DEFAULT 20.9,
      #|  lel_pct REAL NOT NULL DEFAULT 0.0,
      #|  h2s_ppm REAL NOT NULL DEFAULT 0.0,
      #|  co_ppm REAL NOT NULL DEFAULT 0.0,
      #|  detector_no TEXT NOT NULL DEFAULT '',
      #|  tester_id INTEGER NOT NULL DEFAULT 0,
      #|  tester_name TEXT NOT NULL DEFAULT '',
      #|  result TEXT NOT NULL DEFAULT 'pass',
      #|  note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_gas_tests_permit ON gas_tests(permit_id, tested_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS signatures (
      #|  id TEXT PRIMARY KEY,
      #|  permit_id TEXT NOT NULL REFERENCES permits(id) ON DELETE CASCADE,
      #|  role TEXT NOT NULL,
      #|  signer_id INTEGER NOT NULL DEFAULT 0,
      #|  signer_name TEXT NOT NULL DEFAULT '',
      #|  decision TEXT NOT NULL DEFAULT 'approved',
      #|  signed_at TEXT NOT NULL,
      #|  on_site_verified INTEGER NOT NULL DEFAULT 1,
      #|  comment TEXT NOT NULL DEFAULT '',
      #|  signature_hash TEXT NOT NULL DEFAULT '',
      #|  UNIQUE(permit_id, role, signer_id)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_signatures_permit ON signatures(permit_id);
      #|
      #|CREATE TABLE IF NOT EXISTS extensions (
      #|  id TEXT PRIMARY KEY,
      #|  permit_id TEXT NOT NULL REFERENCES permits(id) ON DELETE CASCADE,
      #|  new_permit_id TEXT NOT NULL DEFAULT '',
      #|  old_end_at TEXT NOT NULL,
      #|  new_end_at TEXT NOT NULL,
      #|  extended_hours REAL NOT NULL DEFAULT 0.0,
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  requested_by INTEGER NOT NULL DEFAULT 0,
      #|  requested_by_name TEXT NOT NULL DEFAULT '',
      #|  approved_by INTEGER NOT NULL DEFAULT 0,
      #|  approved_by_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'approved',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_extensions_permit ON extensions(permit_id);
      #|
      #|CREATE TABLE IF NOT EXISTS handover_logs (
      #|  id TEXT PRIMARY KEY,
      #|  permit_id TEXT NOT NULL REFERENCES permits(id) ON DELETE CASCADE,
      #|  handover_type TEXT NOT NULL DEFAULT 'shift_handover',
      #|  from_user_id INTEGER NOT NULL DEFAULT 0,
      #|  from_user_name TEXT NOT NULL DEFAULT '',
      #|  to_user_id INTEGER NOT NULL DEFAULT 0,
      #|  to_user_name TEXT NOT NULL DEFAULT '',
      #|  role_changed TEXT NOT NULL DEFAULT '',
      #|  new_permit_id TEXT NOT NULL DEFAULT '',
      #|  summary TEXT NOT NULL DEFAULT '',
      #|  open_items TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_handover_permit ON handover_logs(permit_id);
      #|
      #|CREATE TABLE IF NOT EXISTS permit_events (
      #|  id TEXT PRIMARY KEY,
      #|  permit_id TEXT NOT NULL REFERENCES permits(id) ON DELETE CASCADE,
      #|  event_type TEXT NOT NULL,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  from_status TEXT NOT NULL DEFAULT '',
      #|  to_status TEXT NOT NULL DEFAULT '',
      #|  detail_json TEXT NOT NULL DEFAULT '{}',
      #|  idempotency_key TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_events_permit ON permit_events(permit_id, created_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS permit_attachments (
      #|  id TEXT PRIMARY KEY,
      #|  permit_id TEXT NOT NULL REFERENCES permits(id) ON DELETE CASCADE,
      #|  category TEXT NOT NULL DEFAULT 'isolation_photo',
      #|  filename TEXT NOT NULL,
      #|  stored_path TEXT NOT NULL,
      #|  mime_type TEXT NOT NULL,
      #|  size_bytes INTEGER NOT NULL DEFAULT 0,
      #|  sha256 TEXT NOT NULL DEFAULT '',
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_attachments_permit ON permit_attachments(permit_id);
    ),
  )
}

///|
fn Store::count_table(self : Store, table : String) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM \{table}")
  let mut cnt = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Count query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  cnt
}

///|
fn Store::seed_permit_types_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("permit_types") > 0 {
    return
  }
  let now = "2026-05-01T00:00:00Z"
  let insert_sql =
    #|INSERT INTO permit_types (
    #|  id, code, name, name_en, risk_level, max_duration_hours, max_extension_hours,
    #|  require_gas_test, require_isolation, suspend_reconfirm_minutes, exclusive_group,
    #|  required_roles_json, default_hazards_json, default_controls_json, sort_order, created_at
    #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  let types : Array[
    (
      String,
      String,
      String,
      String,
      String,
      Int32,
      Int32,
      Bool,
      Bool,
      Int32,
      String,
      String,
      String,
      String,
      Int32,
    ),
  ] = [
    (
      "pt_hot_work",
      "hot_work",
      "动火作业",
      "Hot Work",
      "critical",
      8,
      4,
      true,
      true,
      120,
      "hot_work",
      "[\"applicant\",\"guardian\",\"site_lead\",\"safety_officer\"]",
      "[\"焊接火花引燃周边可燃物或油气\",\"电气线路短路或接地不良\",\"机房烟感误报与气体灭火误触发\"]",
      "[\"清理动火点 10 米范围内可燃物并铺设防火毯\",\"现场配置 2 具以上 4kg 干粉灭火器及接火盆\",\"作业前完成可燃气体与氧含量检测（LEL 0%）\",\"专职监护人全程在场，作业后留守观察 30 分钟\"]",
      1,
    ),
    (
      "pt_height",
      "working_at_height",
      "高处作业",
      "Working at Height",
      "high",
      12,
      4,
      false,
      false,
      120,
      "height",
      "[\"applicant\",\"guardian\",\"site_lead\",\"safety_officer\"]",
      "[\"高空坠落与临边防护缺失\",\"工具或构件高空坠物伤人\",\"大风或雨雾导致脚手架湿滑\"]",
      "[\"佩戴五点式安全带并高挂低用，独立生命线验收合格\",\"作业下方设置警戒区与专人看护\",\"所有手持工具系挂防坠绳，五级以上大风停止作业\"]",
      2,
    ),
    (
      "pt_confined",
      "confined_space",
      "有限空间作业",
      "Confined Space",
      "critical",
      8,
      2,
      true,
      true,
      120,
      "confined_space",
      "[\"applicant\",\"guardian\",\"site_lead\",\"safety_officer\"]",
      "[\"缺氧窒息或硫化氢/一氧化碳中毒\",\"外部介质误注入或水位突然上涨\",\"应急救援通道受阻\"]",
      "[\"严格执行先通风、再检测、后作业，持续机械送风\",\"完成全部进水/进气阀门隔离挂牌（LOTO）\",\"洞口配备三脚架、救援绞盘、空气呼吸器与对讲机\"]",
      3,
    ),
    (
      "pt_electrical",
      "temp_electrical",
      "临时用电作业",
      "Temporary Electrical",
      "high",
      24,
      8,
      false,
      true,
      120,
      "electrical",
      "[\"applicant\",\"guardian\",\"site_lead\",\"safety_officer\"]",
      "[\"触电电击或电弧灼伤\",\"漏电保护失效或电缆破损过载\"]",
      "[\"执行三级配电两级漏电保护，一机一闸一漏一箱\",\"停电验电挂接地线并悬挂禁止合闸警示牌\",\"持证电工接线并检测绝缘电阻合格\"]",
      4,
    ),
    (
      "pt_lifting",
      "lifting",
      "吊装作业",
      "Lifting Operation",
      "high",
      8,
      4,
      false,
      false,
      120,
      "lifting",
      "[\"applicant\",\"guardian\",\"site_lead\",\"safety_officer\"]",
      "[\"吊物坠落、钢丝绳断裂或超载倾覆\",\"回转半径内碰撞高压线或建筑结构\"]",
      "[\"核验司索与起重机操作特种作业证件及吊具检验报告\",\"试吊离地 200mm 检查制动与平衡后再正式起吊\",\"拉设警戒线，严禁任何人员在吊臂与吊物下方通行\"]",
      5,
    ),
    (
      "pt_excavation",
      "excavation",
      "挖掘作业",
      "Excavation",
      "high",
      24,
      8,
      false,
      true,
      120,
      "excavation",
      "[\"applicant\",\"guardian\",\"site_lead\",\"safety_officer\"]",
      "[\"基坑边坡坍塌或临近管网受损\",\"挖断地下高压电缆或燃气管线\"]",
      "[\"核对地下管网物探图并人工探沟确认管线走向\",\"按深度要求放坡或支护，坑边 1.5m 内禁堆重物\",\"设置上下爬梯、夜间警示灯与排水抽水泵\"]",
      6,
    ),
  ]
  for t in types {
    let stmt = prepare_stmt(self.conn, insert_sql)
    bind_str(stmt, 1, t.0)
    bind_str(stmt, 2, t.1)
    bind_str(stmt, 3, t.2)
    bind_str(stmt, 4, t.3)
    bind_str(stmt, 5, t.4)
    bind_int(stmt, 6, t.5)
    bind_int(stmt, 7, t.6)
    bind_bool(stmt, 8, t.7)
    bind_bool(stmt, 9, t.8)
    bind_int(stmt, 10, t.9)
    bind_str(stmt, 11, t.10)
    bind_str(stmt, 12, t.11)
    bind_str(stmt, 13, t.12)
    bind_str(stmt, 14, t.13)
    bind_int(stmt, 15, t.14)
    bind_str(stmt, 16, now)
    step_and_finalize(stmt)
  }
}

///|
fn Store::seed_demo_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("permits") > 0 {
    return
  }

  // Hero PRD seed: PTW-TH-260504-009 (B1 机房动火, 申请人周强, 监护人李雪, 09:00-13:00 Asia/Shanghai, 3 isolation points, O2 20.8% & LEL 0%)
  // Plus 5 realistic permits covering awaiting_signoff (missing safety officer), suspended (>2h), issued, closed, expired.
  exec_sql(
    self.conn,
    (
      #|INSERT INTO permits (
      #|  id, permit_no, permit_group_id, version, is_latest, parent_permit_id, supersede_reason,
      #|  project_id, project_name, area_id, area_name, equipment_name, work_team,
      #|  permit_type_code, risk_level, title, description,
      #|  applicant_id, applicant_name, guardian_id, guardian_name, site_lead_id, site_lead_name, safety_officer_id, safety_officer_name,
      #|  emergency_contact, emergency_phone, qualification_no, qualification_valid_until,
      #|  planned_start_at, planned_end_at, actual_start_at, actual_end_at, max_valid_until,
      #|  status, conflict_waived, conflict_waiver_reason, conflict_waived_by, conflict_waived_by_name,
      #|  suspended_at, suspend_reason, reconfirm_required, reconfirmed_at, reconfirmed_by, reconfirmed_by_name,
      #|  ppe_checked, weather_ok, pre_start_checked_at,
      #|  close_people_cleared, close_tools_cleared, close_residual_risk_note, closed_by, closed_by_name, closed_at,
      #|  revoked_by, revoked_by_name, revoked_at, revoke_reason,
      #|  verify_code, timezone, source_key, revision_lock, created_by, created_at, updated_at
      #|) VALUES
      #|(
      #|  'ptw_th_260504_009', 'PTW-TH-260504-009', 'grp_th_260504_009', 1, 1, '', '',
      #|  'prj_thzg_02', '天河智谷二期', 'area_b1_mech', 'B1 机房', '柴油发电机排烟管支架 #2', '机电安装二班',
      #|  'hot_work', 'critical', 'B1 机房柴油发电机排烟管支架焊接动火作业', 'B1 机房北侧柴油发电机排烟管吊架加固电焊作业，涉及明火与切割，已隔离供油阀门、馈线开关及气体灭火联动回路。',
      #|  301, '周强', 302, '李雪', 101, '陈志远', 102, '王建国',
      #|  '陈志远', '13826109901', 'TZ-HJ-2025-88412', '2027-08-31',
      #|  '2026-05-04T01:00:00Z', '2026-05-04T05:00:00Z', '2026-05-04T01:05:00Z', '', '2026-05-04T09:00:00Z',
      #|  'active', 0, '', 0, '',
      #|  '', '', 0, '', 0, '',
      #|  1, 1, '2026-05-04T01:02:00Z',
      #|  0, 0, '', 0, '', '',
      #|  0, '', '', '',
      #|  'PTW-VERIFY-260504-009', 'Asia/Shanghai', 'seed:ptw-009', 4, 301, '2026-05-04T00:10:00Z', '2026-05-04T01:05:00Z'
      #|),
      #|(
      #|  'ptw_th_260504_010', 'PTW-TH-260504-010', 'grp_th_260504_010', 1, 1, '', '',
      #|  'prj_thzg_02', '天河智谷二期', 'area_a3_facade', 'A3 楼外幕墙', 'A3 东立面 14F 玻璃幕墙吊篮', '幕墙安装一班',
      #|  'working_at_height', 'high', 'A3 楼东立面 14 层单元幕墙补胶与压块紧固', '高空电动吊篮作业，需核验独立生命线与安全员最终联签后方可签发。',
      #|  303, '刘浩', 304, '林敏', 101, '陈志远', 102, '王建国',
      #|  '陈志远', '13826109901', 'TZ-GC-2025-44109', '2027-06-30',
      #|  '2026-05-04T06:00:00Z', '2026-05-04T10:00:00Z', '', '', '2026-05-04T18:00:00Z',
      #|  'awaiting_signoff', 0, '', 0, '',
      #|  '', '', 0, '', 0, '',
      #|  0, 0, '',
      #|  0, 0, '', 0, '', '',
      #|  0, '', '', '',
      #|  'PTW-VERIFY-260504-010', 'Asia/Shanghai', 'seed:ptw-010', 2, 303, '2026-05-04T00:35:00Z', '2026-05-04T01:15:00Z'
      #|),
      #|(
      #|  'ptw_th_260504_011', 'PTW-TH-260504-011', 'grp_th_260504_011', 1, 1, '', '',
      #|  'prj_thzg_02', '天河智谷二期', 'area_b2_sump', 'B2 集水坑', '负二层东区 2# 集水坑潜污泵', '给排水检修班',
      #|  'confined_space', 'critical', 'B2 东区集水坑清淤与潜污泵浮球更换', '进入地下集水坑开展潜污泵浮球液位开关检修，作业中途因轴流风机异响已暂停超 2 小时，复工前须安全员重新复核气体与通风。',
      #|  305, '赵磊', 302, '李雪', 101, '陈志远', 102, '王建国',
      #|  '王建国', '13922184402', 'TZ-YX-2025-77210', '2027-04-30',
      #|  '2026-05-04T00:30:00Z', '2026-05-04T06:30:00Z', '2026-05-04T00:40:00Z', '', '2026-05-04T08:30:00Z',
      #|  'suspended', 0, '', 0, '',
      #|  '2026-05-04T01:30:00Z', '轴流送风机轴承异响停机，需更换备用风机并重新测气', 1, '', 0, '',
      #|  1, 1, '2026-05-04T00:36:00Z',
      #|  0, 0, '', 0, '', '',
      #|  0, '', '', '',
      #|  'PTW-VERIFY-260504-011', 'Asia/Shanghai', 'seed:ptw-011', 5, 305, '2026-05-03T23:50:00Z', '2026-05-04T01:30:00Z'
      #|),
      #|(
      #|  'ptw_th_260504_012', 'PTW-TH-260504-012', 'grp_th_260504_012', 1, 1, '', '',
      #|  'prj_zjs_01', '珠江新城配套中学', 'area_east_trench', '东区主电缆沟', '3# 配电箱临时电源接入点', '临电运维班',
      #|  'temp_electrical', 'high', '东区主电缆沟施工临电三级箱搭接作业', '教学楼东侧施工配电干线接入三级漏保箱，已完成停电验电与联签签发，待现场核对 PPE 后激活。',
      #|  306, '孙伟', 307, '黄婷', 103, '郭明', 102, '王建国',
      #|  '郭明', '13711092231', 'TZ-DG-2025-33018', '2028-01-15',
      #|  '2026-05-04T05:30:00Z', '2026-05-04T11:30:00Z', '', '', '2026-05-05T05:30:00Z',
      #|  'issued', 0, '', 0, '',
      #|  '', '', 0, '', 0, '',
      #|  0, 0, '',
      #|  0, 0, '', 0, '', '',
      #|  0, '', '', '',
      #|  'PTW-VERIFY-260504-012', 'Asia/Shanghai', 'seed:ptw-012', 3, 306, '2026-05-04T00:20:00Z', '2026-05-04T01:40:00Z'
      #|),
      #|(
      #|  'ptw_th_260503_007', 'PTW-TH-260503-007', 'grp_th_260503_007', 1, 1, '', '',
      #|  'prj_thzg_02', '天河智谷二期', 'area_a1_roof', 'A1 楼屋面', '25T 汽车吊与冷水机组模块 #3', '重型吊装班',
      #|  'lifting', 'high', 'A1 楼屋面冷水机组模块吊装就位', '已顺利完成吊装就位，人员工具清点完毕，警戒设施收回并完成安全员关闭复核。',
      #|  308, '何涛', 304, '林敏', 101, '陈志远', 102, '王建国',
      #|  '陈志远', '13826109901', 'TZ-QZ-2025-11902', '2027-11-30',
      #|  '2026-05-03T01:00:00Z', '2026-05-03T05:00:00Z', '2026-05-03T01:08:00Z', '2026-05-03T04:42:00Z', '2026-05-03T09:00:00Z',
      #|  'closed', 0, '', 0, '',
      #|  '', '', 0, '', 0, '',
      #|  1, 1, '2026-05-03T01:04:00Z',
      #|  1, 1, '', 102, '王建国', '2026-05-03T04:50:00Z',
      #|  0, '', '', '',
      #|  'PTW-VERIFY-260503-007', 'Asia/Shanghai', 'seed:ptw-007', 6, 308, '2026-05-02T09:00:00Z', '2026-05-03T04:50:00Z'
      #|),
      #|(
      #|  'ptw_th_260502_003', 'PTW-TH-260502-003', 'grp_th_260502_003', 1, 1, '', '',
      #|  'prj_zjs_01', '珠江新城配套中学', 'area_south_pipe', '南门管网区', '雨污分流检查井沟槽', '土建三班',
      #|  'excavation', 'high', '南门管网区 DN400 排水沟槽开挖', '因连续降雨未能在有效时间窗内开工，许可已自然过期，不可直接激活。',
      #|  309, '马俊', 307, '黄婷', 103, '郭明', 102, '王建国',
      #|  '郭明', '13711092231', 'TZ-WJ-2025-55201', '2027-09-20',
      #|  '2026-05-02T01:00:00Z', '2026-05-02T09:00:00Z', '', '', '2026-05-03T01:00:00Z',
      #|  'expired', 0, '', 0, '',
      #|  '', '', 0, '', 0, '',
      #|  0, 0, '',
      #|  0, 0, '', 0, '', '',
      #|  0, '', '', '',
      #|  'PTW-VERIFY-260502-003', 'Asia/Shanghai', 'seed:ptw-003', 3, 309, '2026-05-01T10:00:00Z', '2026-05-02T09:05:00Z'
      #|);
      #|
      #|INSERT INTO hazards (id, permit_id, code, category, description, severity, identified_by, created_at) VALUES
      #|('hz_009_1', 'ptw_th_260504_009', 'HZ-01', 'fire', '电焊高温焊渣飞溅引燃柴油发电机周边油污或保温层', 'critical', '周强', '2026-05-04T00:12:00Z'),
      #|('hz_009_2', 'ptw_th_260504_009', 'HZ-02', 'electrical', 'B1 机房配电柜邻近带电母排，存在误触或电焊接地回路风险', 'high', '李雪', '2026-05-04T00:15:00Z'),
      #|('hz_009_3', 'ptw_th_260504_009', 'HZ-03', 'fire_suppression', '焊接烟尘可能触发七氟丙烷气体灭火系统误喷', 'critical', '王建国', '2026-05-04T00:22:00Z'),
      #|('hz_010_1', 'ptw_th_260504_010', 'HZ-01', 'fall', '14 层外幕墙电动吊篮高处坠落及工具坠落风险', 'high', '刘浩', '2026-05-04T00:38:00Z'),
      #|('hz_011_1', 'ptw_th_260504_011', 'HZ-01', 'toxic_gas', '地下集水坑淤泥发酵可能释放硫化氢并导致缺氧', 'critical', '赵磊', '2026-05-03T23:55:00Z'),
      #|('hz_012_1', 'ptw_th_260504_012', 'HZ-01', 'electrical', '电缆沟潮湿环境触电与带负荷拉闸电弧风险', 'high', '孙伟', '2026-05-04T00:25:00Z');
      #|
      #|INSERT INTO controls (id, permit_id, hazard_id, title, measure_type, required, completed, verified_by, verified_by_name, verified_at, note, created_at) VALUES
      #|('ctl_009_1', 'ptw_th_260504_009', 'hz_009_1', '清理动火点 10 米内可燃物，铺设阻燃防火毯与金属接火盆', 'engineering', 1, 1, 302, '李雪', '2026-05-04T00:35:00Z', '已清理并拍照存档', '2026-05-04T00:12:00Z'),
      #|('ctl_009_2', 'ptw_th_260504_009', 'hz_009_1', '现场配置 2 具 4kg 干粉灭火器及消防水带，确认压力指针在绿区', 'ppe', 1, 1, 302, '李雪', '2026-05-04T00:36:00Z', '有效期至 2027-03', '2026-05-04T00:12:00Z'),
      #|('ctl_009_3', 'ptw_th_260504_009', 'hz_009_2', '焊机二次线就近可靠接地，隔离点上锁挂牌完成零能量核验', 'isolation', 1, 1, 102, '王建国', '2026-05-04T00:48:00Z', '3 处隔离点全部锁闭确认', '2026-05-04T00:12:00Z'),
      #|('ctl_009_4', 'ptw_th_260504_009', 'hz_009_3', 'B1 机房气体灭火切换至手动模式并由专人值守中控室', 'admin', 1, 1, 102, '王建国', '2026-05-04T00:50:00Z', '消防主机手动确认回执 #FM-04', '2026-05-04T00:12:00Z'),
      #|('ctl_010_1', 'ptw_th_260504_010', 'hz_010_1', '独立安全绳与自锁器经拉拔核验，作业人员双钩安全带高挂低用', 'ppe', 1, 1, 304, '林敏', '2026-05-04T01:02:00Z', '已检查合格', '2026-05-04T00:38:00Z'),
      #|('ctl_010_2', 'ptw_th_260504_010', 'hz_010_1', '地面 8 米半径警戒围挡及高空坠物警示牌设置完毕', 'admin', 1, 1, 101, '陈志远', '2026-05-04T01:06:00Z', '一楼通道已临时改道', '2026-05-04T00:38:00Z'),
      #|('ctl_011_1', 'ptw_th_260504_011', 'hz_011_1', '强排风机持续通风 30 分钟以上，气体检测合格方可下坑', 'monitoring', 1, 1, 102, '王建国', '2026-05-04T00:20:00Z', '初始测气通过，暂停后需复测', '2026-05-03T23:55:00Z'),
      #|('ctl_012_1', 'ptw_th_260504_012', 'hz_012_1', '总箱断开上级空开、验电无电压并悬挂禁止合闸牌', 'isolation', 1, 1, 102, '王建国', '2026-05-04T01:28:00Z', '验电笔复核通过', '2026-05-04T00:25:00Z');
      #|
      #|INSERT INTO isolations (
      #|  id, permit_id, point_no, equipment_tag, energy_type, isolation_method, lock_tag_no,
      #|  energy_state, status, photo_id, photo_url, verified_by, verified_by_name, verified_at,
      #|  removed_by, removed_by_name, removed_at, residual_risk_recorded, residual_risk_note, created_at
      #|) VALUES
      #|('iso_009_1', 'ptw_th_260504_009', 'ISO-B1-01', 'DG-02 柴油发电机供油总阀', 'chemical', '关闭截止阀并加装阀锁盲板', 'LOTO-B1-209A', 'zero_energy_verified', 'verified', '', '', 102, '王建国', '2026-05-04T00:42:00Z', 0, '', '', 0, '', '2026-05-04T00:18:00Z'),
      #|('iso_009_2', 'ptw_th_260504_009', 'ISO-B1-02', 'B1-AP2 配电柜馈线断路器', 'electrical', '分闸断电、验电并挂红锁警示牌', 'LOTO-B1-209B', 'zero_energy_verified', 'verified', '', '', 102, '王建国', '2026-05-04T00:45:00Z', 0, '', '', 0, '', '2026-05-04T00:18:00Z'),
      #|('iso_009_3', 'ptw_th_260504_009', 'ISO-B1-03', 'B1-GAS 气体灭火自动联动回路', 'pneumatic', '切至手动隔离态并挂牌锁闭钥匙箱', 'LOTO-B1-209C', 'zero_energy_verified', 'verified', '', '', 102, '王建国', '2026-05-04T00:47:00Z', 0, '', '', 0, '', '2026-05-04T00:18:00Z'),
      #|('iso_011_1', 'ptw_th_260504_011', 'ISO-B2-01', 'B2 东区雨水进水总阀', 'hydraulic', '关阀上锁并挂牌', 'LOTO-B2-111A', 'zero_energy_verified', 'verified', '', '', 102, '王建国', '2026-05-04T00:18:00Z', 0, '', '', 0, '', '2026-05-04T00:05:00Z'),
      #|('iso_011_2', 'ptw_th_260504_011', 'ISO-B2-02', '2# 潜污泵控制箱电源开关', 'electrical', '断电挂锁并验电', 'LOTO-B2-111B', 'zero_energy_verified', 'verified', '', '', 102, '王建国', '2026-05-04T00:19:00Z', 0, '', '', 0, '', '2026-05-04T00:05:00Z'),
      #|('iso_012_1', 'ptw_th_260504_012', 'ISO-E1-01', '3# 二级配电箱出线开关', 'electrical', '断开空开上锁挂牌', 'LOTO-E1-012A', 'zero_energy_verified', 'verified', '', '', 102, '王建国', '2026-05-04T01:26:00Z', 0, '', '', 0, '', '2026-05-04T00:30:00Z');
      #|
      #|INSERT INTO gas_tests (
      #|  id, permit_id, tested_at, valid_until, oxygen_pct, lel_pct, h2s_ppm, co_ppm,
      #|  detector_no, tester_id, tester_name, result, note, created_at
      #|) VALUES
      #|('gas_009_1', 'ptw_th_260504_009', '2026-05-04T00:40:00Z', '2026-05-04T05:00:00Z', 20.8, 0.0, 0.0, 1.0, 'MSA-ALTAIR-4XR-09', 302, '李雪', 'pass', 'B1 机房焊接点及油管周边三点采样均合格', '2026-05-04T00:41:00Z'),
      #|('gas_011_1', 'ptw_th_260504_011', '2026-05-04T00:22:00Z', '2026-05-04T04:22:00Z', 20.6, 0.0, 0.5, 2.0, 'MSA-ALTAIR-4XR-12', 302, '李雪', 'pass', '坑顶与坑底双点实测合格，复工前需重新采样', '2026-05-04T00:23:00Z');
      #|
      #|INSERT INTO signatures (id, permit_id, role, signer_id, signer_name, decision, signed_at, on_site_verified, comment, signature_hash) VALUES
      #|('sig_009_1', 'ptw_th_260504_009', 'applicant', 301, '周强', 'approved', '2026-05-04T00:15:00Z', 1, '已落实动火安全交底与焊机接地', 'sha256_seed_009_1'),
      #|('sig_009_2', 'ptw_th_260504_009', 'guardian', 302, '李雪', 'approved', '2026-05-04T00:42:00Z', 1, '灭火器材与气体检测已核验，全程监护', 'sha256_seed_009_2'),
      #|('sig_009_3', 'ptw_th_260504_009', 'site_lead', 101, '陈志远', 'approved', '2026-05-04T00:48:00Z', 1, '同意按 09:00-13:00 时间窗施工', 'sha256_seed_009_3'),
      #|('sig_009_4', 'ptw_th_260504_009', 'safety_officer', 102, '王建国', 'approved', '2026-05-04T00:52:00Z', 1, '3 个隔离点与气测合格，准予签发', 'sha256_seed_009_4'),
      #|('sig_010_1', 'ptw_th_260504_010', 'applicant', 303, '刘浩', 'approved', '2026-05-04T00:40:00Z', 1, '吊篮日检已完成', 'sha256_seed_010_1'),
      #|('sig_010_2', 'ptw_th_260504_010', 'guardian', 304, '林敏', 'approved', '2026-05-04T01:03:00Z', 1, '防坠生命线已复查', 'sha256_seed_010_2'),
      #|('sig_010_3', 'ptw_th_260504_010', 'site_lead', 101, '陈志远', 'approved', '2026-05-04T01:10:00Z', 1, '等待安全员现场联签', 'sha256_seed_010_3'),
      #|('sig_011_1', 'ptw_th_260504_011', 'applicant', 305, '赵磊', 'approved', '2026-05-04T00:02:00Z', 1, '装备齐备', 'sha256_seed_011_1'),
      #|('sig_011_2', 'ptw_th_260504_011', 'guardian', 302, '李雪', 'approved', '2026-05-04T00:24:00Z', 1, '洞口监护就位', 'sha256_seed_011_2'),
      #|('sig_011_3', 'ptw_th_260504_011', 'site_lead', 101, '陈志远', 'approved', '2026-05-04T00:26:00Z', 1, '同意有限空间作业', 'sha256_seed_011_3'),
      #|('sig_011_4', 'ptw_th_260504_011', 'safety_officer', 102, '王建国', 'approved', '2026-05-04T00:28:00Z', 1, '审批通过', 'sha256_seed_011_4'),
      #|('sig_012_1', 'ptw_th_260504_012', 'applicant', 306, '孙伟', 'approved', '2026-05-04T00:28:00Z', 1, '电工证有效', 'sha256_seed_012_1'),
      #|('sig_012_2', 'ptw_th_260504_012', 'guardian', 307, '黄婷', 'approved', '2026-05-04T01:12:00Z', 1, '验电监护确认', 'sha256_seed_012_2'),
      #|('sig_012_3', 'ptw_th_260504_012', 'site_lead', 103, '郭明', 'approved', '2026-05-04T01:20:00Z', 1, '同意接入', 'sha256_seed_012_3'),
      #|('sig_012_4', 'ptw_th_260504_012', 'safety_officer', 102, '王建国', 'approved', '2026-05-04T01:32:00Z', 1, '隔离挂牌无误，已签发', 'sha256_seed_012_4');
      #|
      #|INSERT INTO permit_events (id, permit_id, event_type, actor_id, actor_name, from_status, to_status, detail_json, idempotency_key, created_at) VALUES
      #|('evt_009_1', 'ptw_th_260504_009', 'created', 301, '周强', '', 'draft', '{"note":"提交 B1 机房动火作业申请"}', '', '2026-05-04T00:10:00Z'),
      #|('evt_009_2', 'ptw_th_260504_009', 'gas_test_recorded', 302, '李雪', 'risk_review', 'risk_review', '{"oxygenPct":20.8,"lelPct":0.0,"result":"pass"}', '', '2026-05-04T00:41:00Z'),
      #|('evt_009_3', 'ptw_th_260504_009', 'issued', 102, '王建国', 'awaiting_signoff', 'issued', '{"note":"四角色联签完毕、3 处隔离与气测通过，正式签发"}', 'seed-issue-009', '2026-05-04T00:55:00Z'),
      #|('evt_009_4', 'ptw_th_260504_009', 'activated', 302, '李雪', 'issued', 'active', '{"ppeChecked":true,"weatherOk":true,"note":"现场核对 PPE 与灭火器后正式动火"}', '', '2026-05-04T01:05:00Z'),
      #|('evt_010_1', 'ptw_th_260504_010', 'created', 303, '刘浩', '', 'draft', '{"note":"创建 A3 外幕墙高处作业申请"}', '', '2026-05-04T00:35:00Z'),
      #|('evt_010_2', 'ptw_th_260504_010', 'signed', 101, '陈志远', 'risk_review', 'awaiting_signoff', '{"role":"site_lead","note":"待安全员联签"}', '', '2026-05-04T01:10:00Z'),
      #|('evt_011_1', 'ptw_th_260504_011', 'issued', 102, '王建国', 'awaiting_signoff', 'issued', '{"note":"签发有限空间作业许可"}', '', '2026-05-04T00:30:00Z'),
      #|('evt_011_2', 'ptw_th_260504_011', 'suspended', 302, '李雪', 'active', 'suspended', '{"reason":"轴流送风机轴承异响停机，需更换备用风机并重新测气"}', '', '2026-05-04T01:30:00Z'),
      #|('evt_012_1', 'ptw_th_260504_012', 'issued', 102, '王建国', 'awaiting_signoff', 'issued', '{"note":"临电联签通过已签发"}', '', '2026-05-04T01:40:00Z'),
      #|('evt_007_1', 'ptw_th_260503_007', 'closed', 102, '王建国', 'active', 'closed', '{"note":"人员工具清点完毕，关闭归档"}', '', '2026-05-03T04:50:00Z'),
      #|('evt_003_1', 'ptw_th_260502_003', 'expired', 0, '系统', 'issued', 'expired', '{"note":"有效时间窗已结束，许可自动失效"}', '', '2026-05-02T09:05:00Z');
    ),
  )
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO known_admins(userid, seen_at) VALUES(?, ?) ON CONFLICT(userid) DO UPDATE SET seen_at=excluded.seen_at",
  )
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::get_known_admins(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT userid FROM known_admins")
  let out : Array[Int32] = []
  try {
    while stmt.step() {
      let id = col_int(stmt, 0)
      if id > 0 {
        out.push(id)
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Failed to list known_admins: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM app_settings WHERE key = ?",
  )
  bind_str(stmt, 1, key)
  let mut out : String? = None
  try {
    if stmt.step() {
      out = Some(col_str(stmt, 0))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get_setting failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let raw = match self.get_setting("bot_config") {
    Some(v) => v
    None => return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  let parsed = @json.parse(raw) catch {
    _ => return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  match parsed {
    Object(m) => {
      let uid = json_int(m, "userid", 0)
      {
        userid: if uid > 0 { Some(uid) } else { None },
        token: json_str(m, "token", ""),
        name: json_str(m, "name", DEFAULT_BOT_NAME),
      }
    }
    _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let obj : Map[String, Json] = Map([])
  if cfg.userid is Some(uid) {
    obj["userid"] = Json::number(uid.to_double())
  }
  obj["token"] = Json::string(cfg.token)
  obj["name"] = Json::string(cfg.name)
  self.set_setting("bot_config", Json::object(obj).stringify())
}
