///|
/// SQLite WAL persistence layer, schema DDL, and Chinese demo seeding for Safety Incident.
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
fn col_double_opt(stmt : @sqlite3.Statement, index : Int32) -> Double? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Real(d) => Some(d)
    @sqlite3.Integer(i) => Some(i.to_double())
    @sqlite3.Text(s) =>
      Some(@string.parse_double(s) catch { _ => return None })
    _ => None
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
fn bind_double(stmt : @sqlite3.Statement, index : Int32, val : Double) -> Unit {
  stmt.bind(index~, @sqlite3.Real(val)) catch { _ => () }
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
  exec_sql(
    self.conn,
    (
      #|CREATE TABLE IF NOT EXISTS app_meta (
      #|  key TEXT PRIMARY KEY,
      #|  value TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS projects (
      #|  id TEXT PRIMARY KEY,
      #|  code TEXT NOT NULL UNIQUE,
      #|  name TEXT NOT NULL,
      #|  location TEXT NOT NULL DEFAULT '',
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  safety_manager_id INTEGER NOT NULL DEFAULT 0,
      #|  safety_manager_name TEXT NOT NULL DEFAULT '',
      #|  crews_json TEXT NOT NULL DEFAULT '[]',
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS workhour_records (
      #|  id TEXT PRIMARY KEY,
      #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      #|  period_month TEXT NOT NULL,
      #|  crew_name TEXT NOT NULL DEFAULT '',
      #|  hours_worked REAL NOT NULL,
      #|  headcount INTEGER NOT NULL DEFAULT 0,
      #|  note TEXT NOT NULL DEFAULT '',
      #|  recorded_by INTEGER NOT NULL DEFAULT 0,
      #|  recorded_by_name TEXT NOT NULL DEFAULT '',
      #|  recorded_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_workhours_proj ON workhour_records(project_id, period_month);
      #|
      #|CREATE TABLE IF NOT EXISTS incidents (
      #|  id TEXT PRIMARY KEY,
      #|  incident_no TEXT NOT NULL UNIQUE,
      #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
      #|  crew_name TEXT NOT NULL DEFAULT '',
      #|  title TEXT NOT NULL,
      #|  incident_type TEXT NOT NULL DEFAULT 'near_miss',
      #|  severity TEXT NOT NULL DEFAULT 'moderate',
      #|  status TEXT NOT NULL DEFAULT 'reported',
      #|  location TEXT NOT NULL DEFAULT '',
      #|  occurred_at TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  immediate_action TEXT NOT NULL DEFAULT '',
      #|  people_count INTEGER NOT NULL DEFAULT 0,
      #|  injury_level TEXT NOT NULL DEFAULT 'none',
      #|  recordable INTEGER NOT NULL DEFAULT 0,
      #|  reporter_id INTEGER NOT NULL DEFAULT 0,
      #|  reporter_name TEXT NOT NULL DEFAULT '',
      #|  safety_manager_id INTEGER NOT NULL DEFAULT 0,
      #|  safety_manager_name TEXT NOT NULL DEFAULT '',
      #|  related_incident_id TEXT NOT NULL DEFAULT '',
      #|  is_repeat INTEGER NOT NULL DEFAULT 0,
      #|  client_seq TEXT NOT NULL DEFAULT '',
      #|  device_id TEXT NOT NULL DEFAULT '',
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  closed_at TEXT NOT NULL DEFAULT '',
      #|  closed_by INTEGER NOT NULL DEFAULT 0,
      #|  closed_by_name TEXT NOT NULL DEFAULT '',
      #|  close_note TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_incidents_proj_status ON incidents(project_id, status);
      #|CREATE INDEX IF NOT EXISTS idx_incidents_sev_type ON incidents(severity, incident_type);
      #|CREATE INDEX IF NOT EXISTS idx_incidents_occurred ON incidents(occurred_at DESC);
      #|CREATE INDEX IF NOT EXISTS idx_incidents_client_seq ON incidents(client_seq);
      #|
      #|CREATE TABLE IF NOT EXISTS incident_people (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      #|  person_role TEXT NOT NULL DEFAULT 'injured',
      #|  person_userid INTEGER NOT NULL DEFAULT 0,
      #|  full_name TEXT NOT NULL,
      #|  crew_name TEXT NOT NULL DEFAULT '',
      #|  contact_phone TEXT NOT NULL DEFAULT '',
      #|  id_last4 TEXT NOT NULL DEFAULT '',
      #|  injury_level TEXT NOT NULL DEFAULT 'none',
      #|  body_part TEXT NOT NULL DEFAULT '',
      #|  medical_notes TEXT NOT NULL DEFAULT '',
      #|  hospital_name TEXT NOT NULL DEFAULT '',
      #|  lost_workdays INTEGER NOT NULL DEFAULT 0,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_incident_people_inc ON incident_people(incident_id);
      #|
      #|CREATE TABLE IF NOT EXISTS incident_people_acl (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL,
      #|  userid INTEGER NOT NULL,
      #|  user_name TEXT NOT NULL DEFAULT '',
      #|  role_scope TEXT NOT NULL DEFAULT 'medical',
      #|  granted_by INTEGER NOT NULL DEFAULT 0,
      #|  granted_by_name TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  UNIQUE(incident_id, userid)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS evidence (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      #|  evidence_type TEXT NOT NULL DEFAULT 'photo',
      #|  title TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  file_name TEXT NOT NULL,
      #|  file_ext TEXT NOT NULL DEFAULT '',
      #|  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      #|  file_size INTEGER NOT NULL DEFAULT 0,
      #|  stored_path TEXT NOT NULL,
      #|  sha256 TEXT NOT NULL DEFAULT '',
      #|  device_seq TEXT NOT NULL DEFAULT '',
      #|  captured_at TEXT NOT NULL DEFAULT '',
      #|  location_note TEXT NOT NULL DEFAULT '',
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_evidence_inc ON evidence(incident_id);
      #|
      #|CREATE TABLE IF NOT EXISTS scene_controls (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      #|  control_type TEXT NOT NULL DEFAULT 'isolation',
      #|  title TEXT NOT NULL,
      #|  zone TEXT NOT NULL DEFAULT '',
      #|  priority TEXT NOT NULL DEFAULT 'high',
      #|  status TEXT NOT NULL DEFAULT 'open',
      #|  owner_id INTEGER NOT NULL DEFAULT 0,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  due_at TEXT NOT NULL DEFAULT '',
      #|  completed_at TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  auto_generated INTEGER NOT NULL DEFAULT 0,
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_controls_inc ON scene_controls(incident_id);
      #|
      #|CREATE TABLE IF NOT EXISTS investigations (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL UNIQUE REFERENCES incidents(id) ON DELETE CASCADE,
      #|  lead_id INTEGER NOT NULL DEFAULT 0,
      #|  lead_name TEXT NOT NULL DEFAULT '',
      #|  team_members_json TEXT NOT NULL DEFAULT '[]',
      #|  methodology TEXT NOT NULL DEFAULT 'combined',
      #|  timeline_json TEXT NOT NULL DEFAULT '[]',
      #|  five_why_json TEXT NOT NULL DEFAULT '[]',
      #|  barriers_json TEXT NOT NULL DEFAULT '[]',
      #|  witness_summary TEXT NOT NULL DEFAULT '',
      #|  findings_summary TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  updated_by INTEGER NOT NULL DEFAULT 0,
      #|  updated_at TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS root_causes (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      #|  investigation_id TEXT NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
      #|  cause_category TEXT NOT NULL DEFAULT 'root',
      #|  factor_code TEXT NOT NULL DEFAULT 'procedure_gap',
      #|  description TEXT NOT NULL,
      #|  evidence_ref TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_root_causes_inc ON root_causes(incident_id);
      #|
      #|CREATE TABLE IF NOT EXISTS corrective_actions (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      #|  action_no TEXT NOT NULL,
      #|  hierarchy_type TEXT NOT NULL DEFAULT 'engineering',
      #|  title TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  verification_criteria TEXT NOT NULL DEFAULT '',
      #|  owner_id INTEGER NOT NULL DEFAULT 0,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  due_date TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'open',
      #|  reopen_count INTEGER NOT NULL DEFAULT 0,
      #|  evidence_note TEXT NOT NULL DEFAULT '',
      #|  completed_at TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_by_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_actions_inc ON corrective_actions(incident_id);
      #|
      #|CREATE TABLE IF NOT EXISTS verifications (
      #|  id TEXT PRIMARY KEY,
      #|  action_id TEXT NOT NULL REFERENCES corrective_actions(id) ON DELETE CASCADE,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      #|  result TEXT NOT NULL,
      #|  reason TEXT NOT NULL,
      #|  evidence_ref TEXT NOT NULL DEFAULT '',
      #|  verifier_id INTEGER NOT NULL DEFAULT 0,
      #|  verifier_name TEXT NOT NULL DEFAULT '',
      #|  verified_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_verifications_action ON verifications(action_id);
      #|
      #|CREATE TABLE IF NOT EXISTS regulatory_packets (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      #|  packet_no TEXT NOT NULL UNIQUE,
      #|  jurisdiction TEXT NOT NULL DEFAULT '市应急管理局 / 住建质安站',
      #|  report_type TEXT NOT NULL DEFAULT 'internal_brief',
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  anonymized_summary TEXT NOT NULL DEFAULT '',
      #|  facts_snapshot_json TEXT NOT NULL DEFAULT '{}',
      #|  evidence_manifest_json TEXT NOT NULL DEFAULT '[]',
      #|  prepared_by INTEGER NOT NULL DEFAULT 0,
      #|  prepared_by_name TEXT NOT NULL DEFAULT '',
      #|  reviewed_by INTEGER NOT NULL DEFAULT 0,
      #|  reviewed_by_name TEXT NOT NULL DEFAULT '',
      #|  generated_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_packets_inc ON regulatory_packets(incident_id);
      #|
      #|CREATE TABLE IF NOT EXISTS incident_addenda (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      #|  version_no INTEGER NOT NULL,
      #|  reason TEXT NOT NULL,
      #|  content TEXT NOT NULL,
      #|  author_id INTEGER NOT NULL DEFAULT 0,
      #|  author_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_addenda_inc ON incident_addenda(incident_id);
      #|
      #|CREATE TABLE IF NOT EXISTS severity_changes (
      #|  id TEXT PRIMARY KEY,
      #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      #|  from_severity TEXT NOT NULL,
      #|  to_severity TEXT NOT NULL,
      #|  direction TEXT NOT NULL,
      #|  basis TEXT NOT NULL,
      #|  approver_id INTEGER NOT NULL DEFAULT 0,
      #|  approver_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_sev_changes_inc ON severity_changes(incident_id);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_logs (
      #|  id TEXT PRIMARY KEY,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  action TEXT NOT NULL,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  detail_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
      #|
      #|CREATE TABLE IF NOT EXISTS idempotency_keys (
      #|  idem_key TEXT PRIMARY KEY,
      #|  endpoint TEXT NOT NULL,
      #|  status_code INTEGER NOT NULL,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS notification_dedup (
      #|  dedup_key TEXT PRIMARY KEY,
      #|  created_at TEXT NOT NULL
      #|);
    ),
  )
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM projects")
  let mut count = 0
  if (stmt.step() catch { _ => false }) {
    count = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  if count > 0 {
    return
  }

  // Projects: Project 1 has recorded workhours; Project 2 intentionally has no workhours to show "—" denominator rule
  exec_sql(
    self.conn,
    (
      #|INSERT INTO projects (id, code, name, location, timezone, safety_manager_id, safety_manager_name, crews_json, status, created_at) VALUES
      #|('proj_thzg', 'TH-2026', '天河智谷二期项目', '广州市天河区智谷大道 88 号', 'Asia/Shanghai', 102, '周敏', '["土建三班","机电安装一班","钢结构班","装饰二班"]', 'active', '2026-03-01T08:00:00Z'),
      #|('proj_zjh', 'ZJ-2026', '珠江新城综合体项目', '广州市天河区冼村路 16 号', 'Asia/Shanghai', 102, '周敏', '["幕墙施工班","混凝土二班","临边防护班"]', 'active', '2026-03-15T08:00:00Z');
      #|
      #|INSERT INTO workhour_records (id, project_id, period_month, crew_name, hours_worked, headcount, note, recorded_by, recorded_by_name, recorded_at) VALUES
      #|('wh_th_2604_1', 'proj_thzg', '2026-04', '土建三班', 28000, 46, '四月主体及地下室结构施工总工时', 102, '周敏', '2026-04-30T10:00:00Z'),
      #|('wh_th_2604_2', 'proj_thzg', '2026-04', '机电安装一班', 20000, 32, '四月机电桥架与配电施工总工时', 102, '周敏', '2026-04-30T10:05:00Z'),
      #|('wh_th_2605_1', 'proj_thzg', '2026-05', '土建三班', 32000, 50, '五月截至当前累计可用工时', 102, '周敏', '2026-05-04T09:00:00Z'),
      #|('wh_th_2605_2', 'proj_thzg', '2026-05', '机电安装一班', 20000, 34, '五月机电安装累计可用工时', 102, '周敏', '2026-05-04T09:05:00Z');
    ),
  )

  // Incidents (including mandatory PRD seed SI-TH-260503-004)
  exec_sql(
    self.conn,
    (
      #|INSERT INTO incidents (
      #|  id, incident_no, project_id, crew_name, title, incident_type, severity, status,
      #|  location, occurred_at, description, immediate_action, people_count, injury_level, recordable,
      #|  reporter_id, reporter_name, safety_manager_id, safety_manager_name,
      #|  related_incident_id, is_repeat, client_seq, device_id, version,
      #|  closed_at, closed_by, closed_by_name, close_note, created_at, updated_at
      #|) VALUES
      #|(
      #|  'inc_si_004', 'SI-TH-260503-004', 'proj_thzg', '土建三班',
      #|  'B2 地下室脚手架踏板断裂未遂', 'near_miss', 'major', 'investigating',
      #|  '负二层东区', '2026-05-03T01:35:00Z',
      #|  '土建三班作业人员在负二层东区 4.2m 高度脚手架搬运模板时，脚下木质跳板中部受潮腐朽突然断裂，作业人员安全带高挂有效拉住未坠落，无人员受伤。',
      #|  '现场立即停止负二层东区脚手架作业，拉设红色警戒带隔离，通知安全经理到场封存断裂踏板并拍照取证。',
      #|  2, 'none', 0,
      #|  203, '赵磊', 102, '周敏',
      #|  '', 0, 'seed-seq-004', 'ios-field-03', 3,
      #|  '', 0, '', '', '2026-05-03T01:42:00Z', '2026-05-03T06:20:00Z'
      #|),
      #|(
      #|  'inc_si_002', 'SI-TH-260501-002', 'proj_thzg', '机电安装一班',
      #|  'A2 栋三层临时配电箱电缆破损触电险情', 'injury', 'emergency', 'reopened',
      #|  'A2 栋三层西侧配电间', '2026-05-01T06:18:00Z',
      #|  '临时三级配电箱进线橡胶电缆在转角处被钢架压破绝缘层，作业人员开关箱门时右手轻微触电灼伤，漏电保护器动作跳闸。',
      #|  '立即切断上游二级箱总闸并挂牌上锁（LOTO），护送伤者前往合作医院急诊处理，疏散配电间周边作业人员。',
      #|  1, 'medical_treatment', 1,
      #|  205, '李明', 102, '周敏',
      #|  '', 0, 'seed-seq-002', 'android-field-07', 5,
      #|  '', 0, '', '', '2026-05-01T06:22:00Z', '2026-05-02T11:30:00Z'
      #|),
      #|(
      #|  'inc_si_001', 'SI-TH-260426-001', 'proj_thzg', '装饰二班',
      #|  '地下车库防水涂料施工通风不足环境事件', 'environmental', 'moderate', 'closed',
      #|  'B1 车库南区涂装作业面', '2026-04-26T07:10:00Z',
      #|  '聚氨酯防水涂料施工期间轴流风机临时断电 25 分钟，局部挥发性有机物气味超标，现场安全巡检仪报警后即刻暂停施工并撤离人员。',
      #|  '暂停涂装作业，恢复双路轴流送排风并复测 VOC 浓度至安全阈值以下。',
      #|  4, 'none', 0,
      #|  204, '陈工', 102, '周敏',
      #|  '', 0, 'seed-seq-001', 'ios-field-01', 4,
      #|  '2026-04-28T09:40:00Z', 102, '周敏', '已完成双回路风机改造、VOC 联锁监测及复测验证，异人复核确认关闭。',
      #|  '2026-04-26T07:18:00Z', '2026-04-28T09:40:00Z'
      #|),
      #|(
      #|  'inc_si_005', 'SI-ZJ-260504-001', 'proj_zjh', '临边防护班',
      #|  '负一层临边防护栏扣件松动未遂', 'near_miss', 'moderate', 'reported',
      #|  '珠江新城项目负一层北侧基坑临边', '2026-05-04T02:05:00Z',
      #|  '早班巡检发现北侧 12 米临边防护栏三处直角扣件滑丝松动，存在人员倚靠失稳风险，已临时加固并上报分级。',
      #|  '班组长现场安排双扣件临时紧固并设置警示反光锥。',
      #|  1, 'none', 0,
      #|  206, '孙涛', 102, '周敏',
      #|  'inc_si_004', 1, 'seed-seq-005', 'ios-field-11', 1,
      #|  '', 0, '', '', '2026-05-04T02:15:00Z', '2026-05-04T02:15:00Z'
      #|);
    ),
  )

  // Restricted injured person table (separate table, protected by incident_people_acl)
  exec_sql(
    self.conn,
    (
      #|INSERT INTO incident_people (
      #|  id, incident_id, person_role, person_userid, full_name, crew_name,
      #|  contact_phone, id_last4, injury_level, body_part, medical_notes,
      #|  hospital_name, lost_workdays, created_by, created_at
      #|) VALUES
      #|(
      #|  'ip_002_1', 'inc_si_002', 'injured', 301, '张建国', '机电安装一班',
      #|  '13800134521', '4521', 'medical_treatment', '右手掌',
      #|  '右手掌Ⅰ度电灼伤，心电图正常，已完成急诊清创包扎并留观 4 小时，建议休养观察 2 日。',
      #|  '中山大学附属第三医院急诊科', 2, 105, '2026-05-01T07:15:00Z'
      #|),
      #|(
      #|  'ip_004_1', 'inc_si_004', 'involved', 302, '王海峰', '土建三班',
      #|  '13900138812', '8812', 'none', '',
      #|  '安全带高挂有效拦截，体检无擦伤与惊厥症状，已完成心理安抚。',
      #|  '', 0, 105, '2026-05-03T02:10:00Z'
      #|);
      #|
      #|INSERT INTO incident_people_acl (id, incident_id, userid, user_name, role_scope, granted_by, granted_by_name, reason, created_at) VALUES
      #|('acl_med_global', '*', 105, '林医生', 'medical', 102, '周敏', '项目常驻医务与职业健康负责人全局授权', '2026-03-01T08:30:00Z'),
      #|('acl_hr_002', 'inc_si_002', 106, '陈人事', 'hr', 102, '周敏', 'A2 栋触电事件工伤申报与慰问专案授权', '2026-05-01T07:00:00Z');
    ),
  )

  // Evidence (4 photos for SI-TH-260503-004 matching PRD seed!)
  exec_sql(
    self.conn,
    (
      #|INSERT INTO evidence (
      #|  id, incident_id, evidence_type, title, description, file_name, file_ext,
      #|  mime_type, file_size, stored_path, sha256, device_seq, captured_at,
      #|  location_note, uploaded_by, uploaded_by_name, created_at
      #|) VALUES
      #|('ev_004_1', 'inc_si_004', 'photo', '断裂木跳板正面近景', '断裂截面可见明显受潮霉变与节疤', 'scaffold_plank_fracture_1.png', '.png', 'image/png', 1248, 'seed:0', 'a1b2c3d40001', 'ios-field-03-001', '2026-05-03T01:38:00Z', '负二层东区 B-4 轴脚手架', 203, '赵磊', '2026-05-03T01:42:00Z'),
      #|('ev_004_2', 'inc_si_004', 'photo', '脚手架连墙件与跨距全景', '横杆步距 1.5m，中部缺少加强防滑横杆', 'scaffold_span_overview_2.png', '.png', 'image/png', 1536, 'seed:1', 'a1b2c3d40002', 'ios-field-03-002', '2026-05-03T01:39:00Z', '负二层东区 B-4 轴', 203, '赵磊', '2026-05-03T01:42:00Z'),
      #|('ev_004_3', 'inc_si_004', 'photo', '安全带挂点与防护状态', '作业人员全身安全带双钩有效挂于上方独立生命线', 'harness_anchor_3.png', '.png', 'image/png', 1320, 'seed:2', 'a1b2c3d40003', 'ios-field-03-003', '2026-05-03T01:40:00Z', '负二层东区 4.2m 作业面', 203, '赵磊', '2026-05-03T01:43:00Z'),
      #|('ev_004_4', 'inc_si_004', 'photo', '现场警戒隔离带布设', '已按要求拉设红白警戒带并悬挂停用标识牌', 'isolation_barricade_4.png', '.png', 'image/png', 1412, 'seed:3', 'a1b2c3d40004', 'ios-field-03-004', '2026-05-03T01:45:00Z', '负二层东区通道口', 203, '赵磊', '2026-05-03T01:46:00Z'),
      #|('ev_002_1', 'inc_si_002', 'photo', '配电箱电缆绝缘破损点', '橡胶护套在钢架棱边处磨破露出铜芯', 'cable_damage_1.png', '.png', 'image/png', 1180, 'seed:0', 'b2c3d4e50001', 'android-field-07-001', '2026-05-01T06:24:00Z', 'A2 栋三层西侧配电间', 205, '李明', '2026-05-01T06:25:00Z'),
      #|('ev_001_1', 'inc_si_001', 'measurement', 'VOC 复测合格记录单', '双路风机运行 30 分钟后检测浓度 0.12 mg/m³（达标）', 'voc_retest_log.png', '.png', 'image/png', 1024, 'seed:2', 'c3d4e5f60001', 'ios-field-01-001', '2026-04-26T08:15:00Z', 'B1 车库南区', 204, '陈工', '2026-04-26T08:20:00Z');
    ),
  )

  // Scene Controls (including emergency auto-generated isolation on inc_si_002)
  exec_sql(
    self.conn,
    (
      #|INSERT INTO scene_controls (
      #|  id, incident_id, control_type, title, zone, priority, status,
      #|  owner_id, owner_name, due_at, completed_at, notes, auto_generated, created_by, created_at
      #|) VALUES
      #|('sc_004_1', 'inc_si_004', 'isolation', '负二层东区脚手架全面警戒隔离并悬挂红牌停用', '负二层东区 B-3 至 B-6 轴', 'urgent', 'completed', 102, '周敏', '2026-05-03T02:30:00Z', '2026-05-03T01:55:00Z', '已完成警戒带封控，禁止非调查人员进入。', 0, 102, '2026-05-03T01:48:00Z'),
      #|('sc_004_2', 'inc_si_004', 'barricade', '封存断裂跳板并排查同批次地下室木跳板', '负二层材料堆场', 'high', 'in_progress', 203, '赵磊', '2026-05-04T09:00:00Z', '', '已封存断裂样板，正在清点其余 18 块同批次踏板。', 0, 102, '2026-05-03T02:05:00Z'),
      #|('sc_002_auto', 'inc_si_002', 'isolation', '【紧急自动派发】立即断电隔离与现场警戒', 'A2 栋三层西侧配电间', 'urgent', 'completed', 102, '周敏', '2026-05-01T06:40:00Z', '2026-05-01T06:28:00Z', '紧急事件上报自动生成：已完成上游二级箱断电 LOTO 挂牌及人员撤离。', 1, 205, '2026-05-01T06:22:00Z'),
      #|('sc_001_1', 'inc_si_001', 'environmental_containment', '强制机械送排风并复测 VOC 浓度', 'B1 车库南区', 'high', 'completed', 204, '陈工', '2026-04-26T08:00:00Z', '2026-04-26T07:52:00Z', '风机已切换双路供电并完成浓度复测。', 0, 102, '2026-04-26T07:20:00Z');
    ),
  )

  // Investigations & Root Causes
  exec_sql(
    self.conn,
    (
      #|INSERT INTO investigations (
      #|  id, incident_id, lead_id, lead_name, team_members_json, methodology,
      #|  timeline_json, five_why_json, barriers_json, witness_summary, findings_summary,
      #|  status, version, updated_by, updated_at, created_at
      #|) VALUES
      #|(
      #|  'inv_004', 'inc_si_004', 103, '马工', '["马工(调查组长)","周敏(安全经理)","赵磊(土建三班)"]', 'combined',
      #|  '[{"at":"2026-05-03 09:10","event":"土建三班开始负二层东区模板倒运作业，班前检查未对踏板背面受潮情况逐块敲检","source":"班组交底单","verified":true},{"at":"2026-05-03 09:35","event":"两名作业人员站立于同一跨木跳板中部时，踏板沿腐朽节疤处突然断裂","source":"现场证人及断裂样板","verified":true},{"at":"2026-05-03 09:36","event":"安全带双钩高挂有效拦截坠落风险，现场立即撤离并警戒隔离","source":"照片 ev_004_3","verified":true}]',
      #|  '[{"step":1,"question":"为什么脚手架踏板发生断裂？","answer":"木质跳板中部受潮腐朽且存在贯通木节，抗弯承载力显著下降。"},{"step":2,"question":"为什么受潮腐朽的木跳板仍被铺设在地下室高空脚手架上？","answer":"地下室湿度长期高于 85%，木跳板周转超期未执行报废标准。"},{"step":3,"question":"为什么未改用防滑钢跳板或及时拦截不合格跳板？","answer":"地下室潮湿区域未在施工方案中强制禁用木跳板，进场验收缺少含水率与报废台账。"}]',
      #|  '[{"barrier":"个人防坠落保护（双钩安全带+独立生命线）","status":"intact","note":"有效拦截坠落，避免重伤事故"},{"barrier":"脚手架踏板材料选型（潮湿区应选镀锌钢跳板）","status":"missing","note":"地下室高湿环境仍沿用旧木跳板"},{"barrier":"班前架体验收与周转报废检验","status":"weak","note":"仅目视抽检正面，未查背面受潮及周转次数"}]',
      #|  '现场两名目击工人证实，断裂瞬间听见闷响，因严格执行高挂低用，身体仅下沉约 40cm 即被拉住。',
      #|  '核心结论：该未遂事件并非单纯作业人员违规，根本原因在于地下室高湿区域仍沿用超期周转木跳板且缺少强制钢跳板替换与周转报废控制屏障。',
      #|  'in_progress', 2, 103, '2026-05-03T06:20:00Z', '2026-05-03T03:00:00Z'
      #|),
      #|(
      #|  'inv_002', 'inc_si_002', 103, '马工', '["马工(调查组长)","周敏(安全经理)","刘电工(机电专责)"]', 'combined',
      #|  '[{"at":"2026-05-01 14:00","event":"临时电缆跨过钢架棱边敷设，未套绝缘波纹护管","source":"现场照片 ev_002_1","verified":true},{"at":"2026-05-01 14:18","event":"作业人员启闭配电箱门触及破损点轻微触电，漏保 0.03s 跳闸","source":"配电箱巡检记录","verified":true}]',
      #|  '[{"step":1,"question":"为什么作业人员发生触电？","answer":"配电箱进线电缆绝缘层在钢架转角处被挤压磨破。"},{"step":2,"question":"为什么电缆未做架空或套管保护？","answer":"临时用电交底未明确过通道钢架保护套管验收项，且缺少绝缘护角库存。"}]',
      #|  '[{"barrier":"漏电保护器（RCD 30mA）","status":"intact","note":"及时动作跳闸降低伤害等级"},{"barrier":"电缆过棱边绝缘护管与架空敷设","status":"missing","note":"未安装保护套管与绝缘挂钩"}]',
      #|  '同班组电工证实箱体接地完好、漏保即时跳闸。',
      #|  '需全面改用架空绝缘挂钩并补齐过通道钢套管，纳入每日临时用电专项复核。',
      #|  'completed', 2, 103, '2026-05-01T10:00:00Z', '2026-05-01T08:00:00Z'
      #|),
      #|(
      #|  'inv_001', 'inc_si_001', 103, '马工', '["马工(调查组长)","周敏(安全经理)"]', 'barrier_analysis',
      #|  '[{"at":"2026-04-26 15:10","event":"单回路轴流风机跳闸，VOC 浓度升高触发报警","source":"VOC 监测日志","verified":true}]',
      #|  '[{"step":1,"question":"为什么地下车库挥发性气味聚集？","answer":"单路轴流风机跳闸后无备用电源自动切换。"}]',
      #|  '[{"barrier":"便携式 VOC 报警仪","status":"intact","note":"及时报警组织撤离"},{"barrier":"双路冗余机械通风","status":"missing","note":"仅配置单路临时电源"}]',
      #|  '全部 4 名施工人员听见报警后 2 分钟内有序撤离，无头晕不适。',
      #|  '改造双回路送排风与 VOC 联锁停工机制，已完成验证关闭。',
      #|  'completed', 2, 103, '2026-04-27T06:00:00Z', '2026-04-26T10:00:00Z'
      #|);
      #|
      #|INSERT INTO root_causes (id, incident_id, investigation_id, cause_category, factor_code, description, evidence_ref, created_by, created_at) VALUES
      #|('rc_004_1', 'inc_si_004', 'inv_004', 'direct', 'equipment_integrity', '负二层东区木质脚手板中部受潮腐朽并存在贯通木节，承重瞬间折断', 'ev_004_1', 103, '2026-05-03T05:10:00Z'),
      #|('rc_004_2', 'inc_si_004', 'inv_004', 'root', 'engineering_design', '地下室高湿区域（湿度 >85%）未强制采用防滑镀锌钢跳板替代木跳板', 'ev_004_2', 103, '2026-05-03T05:15:00Z'),
      #|('rc_004_3', 'inc_si_004', 'inv_004', 'system', 'procedure_gap', '脚手架周转料具缺少批次台账、含水率/腐朽报废标准及班前双面抽检流程', 'ev_004_1', 103, '2026-05-03T05:20:00Z'),
      #|('rc_002_1', 'inc_si_002', 'inv_002', 'direct', 'equipment_integrity', '三级配电箱进线橡胶电缆被钢架棱边挤压破损露铜', 'ev_002_1', 103, '2026-05-01T09:00:00Z'),
      #|('rc_002_2', 'inc_si_002', 'inv_002', 'system', 'engineering_design', '楼层临时用电主干线未配备架空绝缘挂钩与过角保护套管标准料具', 'ev_002_1', 103, '2026-05-01T09:10:00Z'),
      #|('rc_001_1', 'inc_si_001', 'inv_001', 'root', 'engineering_design', '地下封闭涂装作业面机械通风缺少双电源冗余保障', 'ev_001_1', 103, '2026-04-27T05:00:00Z');
    ),
  )

  // Corrective Actions & Verifications (including a failed verification causing reopen on inc_si_002)
  exec_sql(
    self.conn,
    (
      #|INSERT INTO corrective_actions (
      #|  id, incident_id, action_no, hierarchy_type, title, description,
      #|  verification_criteria, owner_id, owner_name, due_date, status,
      #|  reopen_count, evidence_note, completed_at, created_by, created_by_name, created_at, updated_at
      #|) VALUES
      #|(
      #|  'ca_004_1', 'inc_si_004', 'CA-260503-01', 'engineering',
      #|  '地下室全部脚手架全面更换防滑镀锌钢跳板',
      #|  '将负一、负二层全部木质脚手板撤场报废，统一换装带防滑凸点与锁定扣件的镀锌钢跳板。',
      #|  '现场抽检 100% 跨距换装到位、双端钢丝绳/专用锁扣固定牢靠并附验收照片。',
      #|  203, '赵磊', '2026-05-08', 'in_progress',
      #|  0, '已进场钢跳板 60 块，正在换装东区主架。', '', 103, '马工', '2026-05-03T06:00:00Z', '2026-05-04T02:00:00Z'
      #|),
      #|(
      #|  'ca_004_2', 'inc_si_004', 'CA-260503-02', 'administrative',
      #|  '建立脚手架料具进场验收与每周双面巡检清单',
      #|  '制定架体跳板批次编号、周转期限和班前双面敲检制度，纳入每日班前会必检项。',
      #|  '发布制度文件并连续 7 天留存班组签字巡检台账。',
      #|  102, '周敏', '2026-05-10', 'open',
      #|  0, '', '', 103, '马工', '2026-05-03T06:05:00Z', '2026-05-03T06:05:00Z'
      #|),
      #|(
      #|  'ca_002_1', 'inc_si_002', 'CA-260501-01', 'engineering',
      #|  '全楼层临时电缆改造架空绝缘挂钩并加装过角护管',
      #|  'A2 栋全部临时配电箱进出线离地 ≥2.0m 架空敷设，穿越钢架处必须加装阻燃绝缘套管。',
      #|  '逐层绝缘电阻摇测 ≥1MΩ，无拖地及受压点，附全楼层复检记录。',
      #|  205, '李明', '2026-05-05', 'reopened',
      #|  1, '首次整改仅更换三层破损段电缆，四层仍有两处未架空，验证未通过已自动重开。', '', 103, '马工', '2026-05-01T10:15:00Z', '2026-05-02T11:30:00Z'
      #|),
      #|(
      #|  'ca_002_2', 'inc_si_002', 'CA-260501-02', 'ppe',
      #|  '机电班组配发耐压 1000V 绝缘手套与验电笔并强制启闭前验电',
      #|  '每名临电巡检电工配齐合格绝缘手套、绝缘鞋和声光验电笔。',
      #|  '领用签收台账齐全且现场抽查佩戴率 100%。',
      #|  205, '李明', '2026-05-04', 'verified',
      #|  0, '已完成全员领用与现场抽查。', '2026-05-02T08:00:00Z', 103, '马工', '2026-05-01T10:20:00Z', '2026-05-02T09:10:00Z'
      #|),
      #|(
      #|  'ca_001_1', 'inc_si_001', 'CA-260426-01', 'engineering',
      #|  'B1 车库涂装区增设双回路轴流送排风与备用供电箱',
      #|  '主备双路轴流风机自动切换并配置声光故障报警。',
      #|  '模拟主路断电后 5 秒内备路风机启动，VOC 持续 <0.2 mg/m³。',
      #|  204, '陈工', '2026-04-28', 'verified',
      #|  0, '双路风机联动测试通过。', '2026-04-27T14:00:00Z', 103, '马工', '2026-04-27T06:10:00Z', '2026-04-28T09:00:00Z'
      #|);
      #|
      #|INSERT INTO verifications (id, action_id, incident_id, result, reason, evidence_ref, verifier_id, verifier_name, verified_at) VALUES
      #|('ver_002_1', 'ca_002_1', 'inc_si_002', 'fail', '现场复验发现 A2 栋四层东侧仍有两段临时电缆直接搭靠钢架未加套管，不符合全楼层整改标准，自动重开整改并重开事件。', 'ev_002_1', 102, '周敏', '2026-05-02T11:30:00Z'),
      #|('ver_002_2', 'ca_002_2', 'inc_si_002', 'pass', '核对 12 名临电作业人员绝缘防护具检测合格证及现场佩戴记录，全部达标。', '', 102, '周敏', '2026-05-02T09:10:00Z'),
      #|('ver_001_1', 'ca_001_1', 'inc_si_001', 'pass', '现场断电演练备路风机 3 秒自动投入，VOC 实测 0.12 mg/m³，验证通过。', 'ev_001_1', 102, '周敏', '2026-04-28T09:00:00Z');
    ),
  )

  // Post-close append-only addendum & Regulatory Packet for closed incident SI-TH-260426-001
  exec_sql(
    self.conn,
    (
      #|INSERT INTO incident_addenda (id, incident_id, version_no, reason, content, author_id, author_name, created_at) VALUES
      #|('add_001_2', 'inc_si_001', 2, '补充月度第三方环保复测报告编号', '2026 年 5 月例行职业卫生检测报告（编号 GD-OH-2605-018）确认 B1 车库 VOC 均值 0.08 mg/m³，双路通风运行稳定，原始事件事实保持只读不变。', 102, '周敏', '2026-05-02T04:00:00Z');
      #|
      #|INSERT INTO regulatory_packets (
      #|  id, incident_id, packet_no, jurisdiction, report_type, status,
      #|  anonymized_summary, facts_snapshot_json, evidence_manifest_json,
      #|  prepared_by, prepared_by_name, reviewed_by, reviewed_by_name, generated_at, updated_at
      #|) VALUES
      #|(
      #|  'rp_001', 'inc_si_001', 'RP-TH-260428-001', '广州市天河区住建质安站', 'environmental_agency', 'ready',
      #|  '天河智谷二期项目 B1 车库涂装作业通风异常环境事件（编号 SI-TH-260426-001）：无人员伤亡，已严格脱敏隐藏全部个人信息；已完成双路风机工程整改并通过复测验证，供监管备查（需由授权人员人工复核后外报）。',
      #|  '{"incidentNo":"SI-TH-260426-001","project":"天河智谷二期项目","incidentType":"environmental","severity":"moderate","occurredAt":"2026-04-26T07:10:00Z","peopleCount":4,"injuryLevel":"none","rootCauseCount":1,"verifiedActions":1}',
      #|  '[{"id":"ev_001_1","title":"VOC 复测合格记录单","fileName":"voc_retest_log.png","sha256":"c3d4e5f60001"}]',
      #|  103, '马工', 102, '周敏', '2026-04-28T10:00:00Z', '2026-04-28T10:00:00Z'
      #|);
      #|
      #|INSERT INTO severity_changes (id, incident_id, from_severity, to_severity, direction, basis, approver_id, approver_name, created_at) VALUES
      #|('sc_chg_004', 'inc_si_004', 'moderate', 'major', 'upgrade', '现场核查发现跳板作业面高度达 4.2m，若无安全带高挂将导致高处坠落重伤，依据高潜在后果标准升级为较大（major）未遂事件。', 102, '周敏', '2026-05-03T02:00:00Z');
      #|
      #|INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_id, actor_name, detail_json, created_at) VALUES
      #|('aud_004_1', 'incident', 'inc_si_004', 'incident.reported', 203, '赵磊', '{"incidentNo":"SI-TH-260503-004","severity":"moderate"}', '2026-05-03T01:42:00Z'),
      #|('aud_004_2', 'incident', 'inc_si_004', 'incident.triaged', 102, '周敏', '{"from":"moderate","to":"major","reason":"高潜在后果升级"}', '2026-05-03T02:00:00Z'),
      #|('aud_002_1', 'incident', 'inc_si_002', 'control.auto_isolation', 205, '李明', '{"controlId":"sc_002_auto","severity":"emergency"}', '2026-05-01T06:22:00Z'),
      #|('aud_002_2', 'action', 'ca_002_1', 'verification.failed_auto_reopen', 102, '周敏', '{"incidentId":"inc_si_002","reopenCount":1}', '2026-05-02T11:30:00Z'),
      #|('aud_001_1', 'incident', 'inc_si_001', 'incident.closed', 102, '周敏', '{"reporterId":204,"closedBy":102}', '2026-04-28T09:40:00Z');
    ),
  )
}

///|
pub fn Store::get_meta(self : Store, key : String) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_meta WHERE key = ?")
  bind_str(stmt, 1, key)
  let mut out : String? = None
  if (stmt.step() catch { _ => false }) {
    out = Some(col_str(stmt, 0))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::set_meta(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let token = self.get_meta("bot_token").unwrap_or("")
  let name = self.get_meta("bot_name").unwrap_or(DEFAULT_BOT_NAME)
  let uid_raw = self.get_meta("bot_userid").unwrap_or("")
  let uid = if uid_raw == "" {
    None
  } else {
    let n = @string.parse_int(uid_raw) catch { _ => 0 }
    if n > 0 { Some(n) } else { None }
  }
  { userid: uid, token, name }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_meta("bot_token", cfg.token)
  self.set_meta("bot_name", cfg.name)
  match cfg.userid {
    Some(id) => self.set_meta("bot_userid", id.to_string())
    None => ()
  }
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let raw = self.get_meta("known_admins").unwrap_or("[]")
  let parsed = @json.parse(raw) catch { _ => Json::array([]) }
  let ids : Array[Int32] = []
  let mut exists = false
  if parsed is Array(arr) {
    for it in arr {
      if it is Number(n, ..) {
        let v = n.to_int()
        ids.push(v)
        if v == userid {
          exists = true
        }
      }
    }
  }
  if !exists {
    ids.push(userid)
    let encoded = Json::array(
      ids.map(fn(id) { Json::number(id.to_double()) }),
    ).stringify()
    self.set_meta("known_admins", encoded)
  }
}

///|
pub fn Store::claim_notification_dedup(
  self : Store,
  dedup_key : String,
) -> Bool raise @plugin_kit.ApiFail {
  let check = prepare_stmt(
    self.conn,
    "SELECT 1 FROM notification_dedup WHERE dedup_key = ?",
  )
  bind_str(check, 1, dedup_key)
  let exists = check.step() catch { _ => false }
  check.finalize() catch { _ => () }
  if exists {
    return false
  }
  let ins = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO notification_dedup(dedup_key, created_at) VALUES(?, ?)",
  )
  bind_str(ins, 1, dedup_key)
  bind_str(ins, 2, @plugin_kit.now_iso())
  step_and_finalize(ins)
  true
}

///|
pub fn Store::append_audit(
  self : Store,
  entity_type : String,
  entity_id : String,
  action : String,
  actor : AuthUser,
  detail_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_logs(id, entity_type, entity_id, action, actor_id, actor_name, detail_json, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, entity_type)
  bind_str(stmt, 3, entity_id)
  bind_str(stmt, 4, action)
  bind_int(stmt, 5, actor.userid)
  bind_str(stmt, 6, actor.nickname)
  bind_str(stmt, 7, detail_json)
  bind_str(stmt, 8, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::lookup_idempotency(
  self : Store,
  idem_key : String,
  endpoint : String,
) -> (Int32, Json)? raise @plugin_kit.ApiFail {
  let key = idem_key.trim().to_owned()
  if key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT status_code, response_json FROM idempotency_keys WHERE idem_key = ? AND endpoint = ?",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, endpoint)
  let mut out : (Int32, Json)? = None
  if (stmt.step() catch { _ => false }) {
    let code = col_int(stmt, 0)
    let raw = col_str(stmt, 1)
    let parsed = @json.parse(raw) catch { _ => Json::object(Map([])) }
    out = Some((code, parsed))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  endpoint : String,
  status_code : Int32,
  payload : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let key = idem_key.trim().to_owned()
  if key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR REPLACE INTO idempotency_keys(idem_key, endpoint, status_code, response_json, created_at) VALUES(?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, endpoint)
  bind_int(stmt, 3, status_code)
  bind_str(stmt, 4, payload.stringify())
  bind_str(stmt, 5, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}
