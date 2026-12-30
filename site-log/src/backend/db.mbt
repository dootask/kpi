///|
/// SQLite WAL persistence layer and Chinese demo seeding for Site Log.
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
      #|CREATE TABLE IF NOT EXISTS projects (
      #|  id TEXT PRIMARY KEY,
      #|  code TEXT NOT NULL UNIQUE,
      #|  name TEXT NOT NULL,
      #|  section_name TEXT NOT NULL DEFAULT '',
      #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
      #|  weather_source TEXT NOT NULL DEFAULT '气象站实况',
      #|  manager_id INTEGER NOT NULL DEFAULT 0,
      #|  manager_name TEXT NOT NULL DEFAULT '',
      #|  supervisor_id INTEGER NOT NULL DEFAULT 0,
      #|  supervisor_name TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  member_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS areas (
      #|  id TEXT PRIMARY KEY,
      #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      #|  code TEXT NOT NULL DEFAULT '',
      #|  name TEXT NOT NULL,
      #|  area_type TEXT NOT NULL DEFAULT 'building_floor',
      #|  sort_order INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_areas_project ON areas(project_id, sort_order);
      #|
      #|CREATE TABLE IF NOT EXISTS daily_logs (
      #|  id TEXT PRIMARY KEY,
      #|  log_no TEXT NOT NULL UNIQUE,
      #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      #|  log_date TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'draft',
      #|  version INTEGER NOT NULL DEFAULT 1,
      #|  weather_condition TEXT NOT NULL DEFAULT 'cloudy',
      #|  temp_min_c REAL NOT NULL DEFAULT 18.0,
      #|  temp_max_c REAL NOT NULL DEFAULT 26.0,
      #|  wind_level TEXT NOT NULL DEFAULT '3级',
      #|  work_start_time TEXT NOT NULL DEFAULT '07:30',
      #|  work_end_time TEXT NOT NULL DEFAULT '17:30',
      #|  stoppage_minutes INTEGER NOT NULL DEFAULT 0,
      #|  stoppage_reason TEXT NOT NULL DEFAULT '',
      #|  weather_stop_authorized_by INTEGER NOT NULL DEFAULT 0,
      #|  weather_stop_authorized_name TEXT NOT NULL DEFAULT '',
      #|  weather_stop_authorized_at TEXT NOT NULL DEFAULT '',
      #|  summary TEXT NOT NULL DEFAULT '',
      #|  safety_notes TEXT NOT NULL DEFAULT '',
      #|  author_id INTEGER NOT NULL DEFAULT 0,
      #|  author_name TEXT NOT NULL DEFAULT '',
      #|  collaborators_json TEXT NOT NULL DEFAULT '[]',
      #|  submitted_by INTEGER NOT NULL DEFAULT 0,
      #|  submitted_name TEXT NOT NULL DEFAULT '',
      #|  submitted_at TEXT NOT NULL DEFAULT '',
      #|  reviewed_by INTEGER NOT NULL DEFAULT 0,
      #|  reviewed_name TEXT NOT NULL DEFAULT '',
      #|  reviewed_at TEXT NOT NULL DEFAULT '',
      #|  locked_by INTEGER NOT NULL DEFAULT 0,
      #|  locked_name TEXT NOT NULL DEFAULT '',
      #|  locked_at TEXT NOT NULL DEFAULT '',
      #|  pdf_snapshot_hash TEXT NOT NULL DEFAULT '',
      #|  source_key TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(project_id, log_date)
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_daily_logs_proj_date ON daily_logs(project_id, log_date DESC);
      #|CREATE INDEX IF NOT EXISTS idx_daily_logs_status ON daily_logs(status, log_date DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS crew_entries (
      #|  id TEXT PRIMARY KEY,
      #|  log_id TEXT NOT NULL REFERENCES daily_logs(id) ON DELETE CASCADE,
      #|  area_id TEXT NOT NULL DEFAULT '',
      #|  area_name TEXT NOT NULL DEFAULT '',
      #|  team_name TEXT NOT NULL,
      #|  trade TEXT NOT NULL DEFAULT '',
      #|  headcount INTEGER NOT NULL DEFAULT 0,
      #|  work_hours REAL NOT NULL DEFAULT 0,
      #|  overtime_hours REAL NOT NULL DEFAULT 0,
      #|  leader_name TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_crew_log ON crew_entries(log_id);
      #|
      #|CREATE TABLE IF NOT EXISTS equipment_entries (
      #|  id TEXT PRIMARY KEY,
      #|  log_id TEXT NOT NULL REFERENCES daily_logs(id) ON DELETE CASCADE,
      #|  area_id TEXT NOT NULL DEFAULT '',
      #|  area_name TEXT NOT NULL DEFAULT '',
      #|  equipment_name TEXT NOT NULL,
      #|  model_spec TEXT NOT NULL DEFAULT '',
      #|  quantity INTEGER NOT NULL DEFAULT 1,
      #|  run_hours REAL NOT NULL DEFAULT 0,
      #|  idle_hours REAL NOT NULL DEFAULT 0,
      #|  operator_name TEXT NOT NULL DEFAULT '',
      #|  fuel_or_power TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_equipment_log ON equipment_entries(log_id);
      #|
      #|CREATE TABLE IF NOT EXISTS material_deliveries (
      #|  id TEXT PRIMARY KEY,
      #|  log_id TEXT NOT NULL REFERENCES daily_logs(id) ON DELETE CASCADE,
      #|  area_id TEXT NOT NULL DEFAULT '',
      #|  area_name TEXT NOT NULL DEFAULT '',
      #|  material_name TEXT NOT NULL,
      #|  spec TEXT NOT NULL DEFAULT '',
      #|  quantity REAL NOT NULL DEFAULT 0,
      #|  unit TEXT NOT NULL,
      #|  base_unit TEXT NOT NULL,
      #|  conversion_factor REAL NOT NULL DEFAULT 1.0,
      #|  base_quantity REAL NOT NULL DEFAULT 0,
      #|  supplier_name TEXT NOT NULL DEFAULT '',
      #|  batch_no TEXT NOT NULL DEFAULT '',
      #|  inspected_status TEXT NOT NULL DEFAULT 'passed',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_material_log ON material_deliveries(log_id);
      #|
      #|CREATE TABLE IF NOT EXISTS progress_entries (
      #|  id TEXT PRIMARY KEY,
      #|  log_id TEXT NOT NULL REFERENCES daily_logs(id) ON DELETE CASCADE,
      #|  area_id TEXT NOT NULL DEFAULT '',
      #|  area_name TEXT NOT NULL DEFAULT '',
      #|  work_item TEXT NOT NULL,
      #|  quantity REAL NOT NULL DEFAULT 0,
      #|  unit TEXT NOT NULL,
      #|  planned_quantity REAL NOT NULL DEFAULT 0,
      #|  source_ref TEXT NOT NULL DEFAULT '',
      #|  location_detail TEXT NOT NULL DEFAULT '',
      #|  completion_pct REAL NOT NULL DEFAULT 0,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_progress_log ON progress_entries(log_id);
      #|
      #|CREATE TABLE IF NOT EXISTS observations (
      #|  id TEXT PRIMARY KEY,
      #|  log_id TEXT NOT NULL REFERENCES daily_logs(id) ON DELETE CASCADE,
      #|  area_id TEXT NOT NULL DEFAULT '',
      #|  area_name TEXT NOT NULL DEFAULT '',
      #|  obs_type TEXT NOT NULL DEFAULT 'side_station',
      #|  title TEXT NOT NULL,
      #|  content TEXT NOT NULL DEFAULT '',
      #|  inspector_id INTEGER NOT NULL DEFAULT 0,
      #|  inspector_name TEXT NOT NULL DEFAULT '',
      #|  conclusion TEXT NOT NULL DEFAULT 'normal',
      #|  directive_ref TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_observations_log ON observations(log_id);
      #|
      #|CREATE TABLE IF NOT EXISTS obstacles (
      #|  id TEXT PRIMARY KEY,
      #|  obstacle_no TEXT NOT NULL UNIQUE,
      #|  log_id TEXT NOT NULL REFERENCES daily_logs(id) ON DELETE CASCADE,
      #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      #|  area_id TEXT NOT NULL DEFAULT '',
      #|  area_name TEXT NOT NULL DEFAULT '',
      #|  category TEXT NOT NULL DEFAULT 'weather',
      #|  severity TEXT NOT NULL DEFAULT 'medium',
      #|  title TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  owner_id INTEGER NOT NULL DEFAULT 0,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  due_date TEXT NOT NULL DEFAULT '',
      #|  escalation_rule TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'open',
      #|  impact_hours REAL NOT NULL DEFAULT 0,
      #|  resolution_notes TEXT NOT NULL DEFAULT '',
      #|  resolved_at TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_obstacles_proj ON obstacles(project_id, status);
      #|CREATE INDEX IF NOT EXISTS idx_obstacles_log ON obstacles(log_id);
      #|
      #|CREATE TABLE IF NOT EXISTS log_photos (
      #|  id TEXT PRIMARY KEY,
      #|  log_id TEXT NOT NULL REFERENCES daily_logs(id) ON DELETE CASCADE,
      #|  area_id TEXT NOT NULL DEFAULT '',
      #|  area_name TEXT NOT NULL DEFAULT '',
      #|  filename TEXT NOT NULL,
      #|  stored_path TEXT NOT NULL,
      #|  mime_type TEXT NOT NULL DEFAULT 'image/png',
      #|  file_size INTEGER NOT NULL DEFAULT 0,
      #|  sha256_digest TEXT NOT NULL,
      #|  device_id TEXT NOT NULL DEFAULT '',
      #|  device_seq TEXT NOT NULL DEFAULT '',
      #|  captured_at TEXT NOT NULL DEFAULT '',
      #|  geo_lat REAL NOT NULL DEFAULT 0,
      #|  geo_lng REAL NOT NULL DEFAULT 0,
      #|  geo_accuracy_m REAL NOT NULL DEFAULT 0,
      #|  caption TEXT NOT NULL DEFAULT '',
      #|  category TEXT NOT NULL DEFAULT 'progress',
      #|  sort_order INTEGER NOT NULL DEFAULT 0,
      #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
      #|  uploaded_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_photos_log ON log_photos(log_id, sort_order);
      #|
      #|CREATE TABLE IF NOT EXISTS log_reviews (
      #|  id TEXT PRIMARY KEY,
      #|  log_id TEXT NOT NULL REFERENCES daily_logs(id) ON DELETE CASCADE,
      #|  action TEXT NOT NULL,
      #|  from_status TEXT NOT NULL DEFAULT '',
      #|  to_status TEXT NOT NULL DEFAULT '',
      #|  log_version INTEGER NOT NULL DEFAULT 1,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  actor_role TEXT NOT NULL DEFAULT '',
      #|  comment TEXT NOT NULL DEFAULT '',
      #|  amend_date TEXT NOT NULL DEFAULT '',
      #|  original_log_date TEXT NOT NULL DEFAULT '',
      #|  field_name TEXT NOT NULL DEFAULT '',
      #|  old_value TEXT NOT NULL DEFAULT '',
      #|  new_value TEXT NOT NULL DEFAULT '',
      #|  reason TEXT NOT NULL DEFAULT '',
      #|  approver_id INTEGER NOT NULL DEFAULT 0,
      #|  approver_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_reviews_log ON log_reviews(log_id, created_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS idempotency_keys (
      #|  idem_key TEXT PRIMARY KEY,
      #|  endpoint TEXT NOT NULL,
      #|  status_code INTEGER NOT NULL,
      #|  response_json TEXT NOT NULL,
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS audit_events (
      #|  id TEXT PRIMARY KEY,
      #|  entity_type TEXT NOT NULL,
      #|  entity_id TEXT NOT NULL,
      #|  action TEXT NOT NULL,
      #|  actor_id INTEGER NOT NULL DEFAULT 0,
      #|  actor_name TEXT NOT NULL DEFAULT '',
      #|  detail_json TEXT NOT NULL DEFAULT '{}',
      #|  created_at TEXT NOT NULL
      #|);
      #|CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_events(entity_type, entity_id, created_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS outbox_events (
      #|  id TEXT PRIMARY KEY,
      #|  topic TEXT NOT NULL,
      #|  payload_json TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'pending',
      #|  created_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS offline_sync_events (
      #|  device_id TEXT NOT NULL,
      #|  device_seq INTEGER NOT NULL,
      #|  action TEXT NOT NULL,
      #|  log_id TEXT NOT NULL,
      #|  result_json TEXT NOT NULL,
      #|  synced_at TEXT NOT NULL,
      #|  PRIMARY KEY(device_id, device_seq)
      #|);
    ),
  )
}

///|
fn Store::count_projects(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM projects")
  let mut cnt : Int32 = 0
  try {
    if stmt.step() {
      cnt = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  cnt
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_projects() > 0 {
    return
  }
  // Seed projects, areas, daily logs (including PRD mandatory 天河智谷二期 2026-04-28 / A3 楼 12 层 /
  // 混凝土班 18 人 / 泵车 2 小时 / 浇筑 42 m³ / 午后暴雨停工 55 分钟 / 照片 6 张 / 阻碍 OBS-260428-03),
  // plus locked+amended log, draft log, returned log, and submitted second-project log.
  let p0_hash = @plugin_kit.sha256_hex(make_seed_png(0))
  let p1_hash = @plugin_kit.sha256_hex(make_seed_png(1))
  let p2_hash = @plugin_kit.sha256_hex(make_seed_png(2))
  let p3_hash = @plugin_kit.sha256_hex(make_seed_png(3))
  let p4_hash = @plugin_kit.sha256_hex(make_seed_png(4))
  let p5_hash = @plugin_kit.sha256_hex(make_seed_png(5))
  let p0_len = make_seed_png(0).length()
  let p1_len = make_seed_png(1).length()
  let p2_len = make_seed_png(2).length()
  let p3_len = make_seed_png(3).length()
  let p4_len = make_seed_png(4).length()
  let p5_len = make_seed_png(5).length()
  let locked_snap = @plugin_kit.sha256_hex(
    @utf8.encode("site-log-snapshot-v1|log_th_260427|LOG-TH-260427|2026-04-27"),
  )

  exec_sql(
    self.conn,
    (
      #|BEGIN TRANSACTION;
      #|
      #|INSERT INTO projects (id, code, name, section_name, timezone, weather_source, manager_id, manager_name, supervisor_id, supervisor_name, status, member_ids_json, created_by, created_at, updated_at)
      #|VALUES
      #|  ('prj_thzg_02', 'PRJ-THZG-02', '天河智谷二期', '一标段主体结构', 'Asia/Shanghai', '广州天河气象自动站', 101, '陈志远', 102, '周明华', 'active', '[]', 101, '2026-03-01T08:00:00Z', '2026-04-29T09:00:00Z'),
      #|  ('prj_zjzx_01', 'PRJ-ZJZX-01', '珠江新城配套中学', '二标段机电与装修', 'Asia/Shanghai', '广州天河气象自动站', 103, '林海峰', 104, '吴建军', 'active', '[]', 103, '2026-03-10T08:00:00Z', '2026-04-28T18:30:00Z');
      #|
      #|INSERT INTO areas (id, project_id, code, name, area_type, sort_order, created_at)
      #|VALUES
      #|  ('area_th_a3_12', 'prj_thzg_02', 'A3-12F', 'A3 楼 12 层', 'floor', 1, '2026-03-01T08:05:00Z'),
      #|  ('area_th_a3_11', 'prj_thzg_02', 'A3-11F', 'A3 楼 11 层', 'floor', 2, '2026-03-01T08:05:00Z'),
      #|  ('area_th_b1', 'prj_thzg_02', 'B1-GAR', 'B1 地下室车库', 'basement', 3, '2026-03-01T08:05:00Z'),
      #|  ('area_th_a2_rf', 'prj_thzg_02', 'A2-RF', 'A2 楼屋面层', 'roof', 4, '2026-03-01T08:05:00Z'),
      #|  ('area_zj_t3', 'prj_zjzx_01', 'T1-3F', '教学楼 3 层', 'floor', 1, '2026-03-10T08:05:00Z'),
      #|  ('area_zj_gym', 'prj_zjzx_01', 'GYM-01', '风雨操场钢构区', 'zone', 2, '2026-03-10T08:05:00Z');
      #|
      #|INSERT INTO daily_logs (id, log_no, project_id, log_date, status, version, weather_condition, temp_min_c, temp_max_c, wind_level, work_start_time, work_end_time, stoppage_minutes, stoppage_reason, weather_stop_authorized_by, weather_stop_authorized_name, weather_stop_authorized_at, summary, safety_notes, author_id, author_name, collaborators_json, submitted_by, submitted_name, submitted_at, reviewed_by, reviewed_name, reviewed_at, locked_by, locked_name, locked_at, pdf_snapshot_hash, source_key, created_at, updated_at)
      #|VALUES
      #|  ('log_th_260428', 'LOG-TH-260428', 'prj_thzg_02', '2026-04-28', 'reviewed', 2, 'heavy_rain', 22.0, 29.0, '5级', '07:00', '18:00', 55, '午后暴雨黄色预警停工 55 分钟（14:15–15:10），已停止露天泵送并覆盖塑料薄膜防冲刷', 101, '陈志远', '2026-04-28T06:18:00Z', '完成 A3 楼 12 层核心筒及梁板 C35 混凝土浇筑 42 m³；午后暴雨授权停工 55 分钟后完成雨后排水复检。', '暴雨前完成临电箱断电防雨遮盖，高处作业平台停工清场，无安全事故。', 105, '张伟', '["张伟","李强"]', 105, '张伟', '2026-04-28T10:30:00Z', 102, '周明华', '2026-04-28T11:20:00Z', 0, '', '', '', 'seed:log_th_260428', '2026-04-28T00:10:00Z', '2026-04-28T11:20:00Z'),
      #|  ('log_th_260429', 'LOG-TH-260429', 'prj_thzg_02', '2026-04-29', 'draft', 1, 'cloudy', 21.0, 28.0, '3级', '07:30', '17:30', 0, '', 0, '', '', 'A3 楼 12 层混凝土覆膜养护及东侧悬挑板积水抽排；A3 楼 11 层满堂架局部拆除准备。', '作业前进行班前安全交底，临边洞口防护栏杆复查合格。', 105, '张伟', '["张伟"]', 0, '', '', 0, '', '', 0, '', '', '', 'seed:log_th_260429', '2026-04-29T00:15:00Z', '2026-04-29T04:00:00Z'),
      #|  ('log_th_260426', 'LOG-TH-260426', 'prj_thzg_02', '2026-04-26', 'returned', 2, 'sunny', 20.0, 27.0, '2级', '07:30', '18:00', 0, '', 0, '', '', 'A3 楼 11 层墙柱钢筋绑扎及水电预埋管线敷设，待补齐隐蔽验收照片后重提。', '动火作业按规范持证监护，灭火器点检完好。', 105, '张伟', '["张伟"]', 105, '张伟', '2026-04-26T10:00:00Z', 102, '周明华', '2026-04-26T11:15:00Z', 0, '', '', '', 'seed:log_th_260426', '2026-04-26T00:20:00Z', '2026-04-26T11:15:00Z'),
      #|  ('log_zj_260428', 'LOG-ZJ-260428', 'prj_zjzx_01', '2026-04-28', 'submitted', 1, 'rain', 22.0, 28.0, '4级', '08:00', '17:30', 30, '阵雨暂停室外吊装 30 分钟，室内桥架照常作业', 103, '林海峰', '2026-04-28T06:30:00Z', '教学楼 3 层强弱电桥架安装完成 86 m，风雨操场钢构焊缝无损探伤抽检 12 处。', '高空剪叉车限载检查合格，雨天停止屋面焊工作业。', 106, '王明', '["王明"]', 106, '王明', '2026-04-28T10:15:00Z', 0, '', '', 0, '', '', '', 'seed:log_zj_260428', '2026-04-28T00:30:00Z', '2026-04-28T10:15:00Z');
      #|
      #|INSERT INTO crew_entries (id, log_id, area_id, area_name, team_name, trade, headcount, work_hours, overtime_hours, leader_name, notes, created_by, created_at)
      #|VALUES
      #|  ('crew_th_28_1', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '混凝土班', '混凝土工', 18, 9.0, 1.0, '刘德华班长', '负责核心筒及梁板连续浇筑与振捣收面', 105, '2026-04-28T01:00:00Z'),
      #|  ('crew_th_28_2', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '钢筋班', '钢筋工', 14, 8.5, 0.0, '赵铁柱', '浇筑全程跟班看筋及插筋偏位校正', 105, '2026-04-28T01:05:00Z'),
      #|  ('crew_th_28_3', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '木工班', '模板工', 12, 8.5, 0.0, '孙国栋', '浇筑过程模板支撑体系监测与看模', 105, '2026-04-28T01:10:00Z'),
      #|  ('crew_th_29_1', 'log_th_260429', 'area_th_a3_12', 'A3 楼 12 层', '养护及架子班', '普工/架子工', 10, 8.0, 0.0, '马建国', '洒水覆膜养护与积水抽排', 105, '2026-04-29T01:00:00Z'),
      #|  ('crew_th_26_1', 'log_th_260426', 'area_th_a3_11', 'A3 楼 11 层', '钢筋班', '钢筋工', 16, 9.0, 0.0, '赵铁柱', 'A3 楼 11 层剪力墙及梁筋绑扎', 105, '2026-04-26T01:00:00Z'),
      #|  ('crew_zj_28_1', 'log_zj_260428', 'area_zj_t3', '教学楼 3 层', '机电安装一班', '电工', 12, 8.0, 0.0, '黄志强', '走廊及教室强弱电桥架支吊架安装', 106, '2026-04-28T01:20:00Z');
      #|
      #|INSERT INTO equipment_entries (id, log_id, area_id, area_name, equipment_name, model_spec, quantity, run_hours, idle_hours, operator_name, fuel_or_power, notes, created_by, created_at)
      #|VALUES
      #|  ('eq_th_28_1', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '汽车泵车', '56m 臂架泵车', 1, 2.0, 0.9, '陈师傅', '柴油 68L', '午后暴雨停泵避险 55 分钟，泵送压力稳定', 105, '2026-04-28T02:00:00Z'),
      #|  ('eq_th_28_2', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '塔式起重机', 'TC6513', 1, 7.5, 1.0, '郑伟', '三相电', '吊运辅材及养护薄膜', 105, '2026-04-28T02:10:00Z'),
      #|  ('eq_th_28_3', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '插入式振捣棒', 'ZN50', 4, 6.0, 0.5, '混凝土班', '380V', '一备三用，运行正常', 105, '2026-04-28T02:15:00Z'),
      #|  ('eq_zj_28_1', 'log_zj_260428', 'area_zj_t3', '教学楼 3 层', '电动剪叉式升降机', 'GTJZ10', 2, 6.5, 1.0, '机电一班', '蓄电池', '室内桥架安装登高作业', 106, '2026-04-28T02:30:00Z');
      #|
      #|INSERT INTO material_deliveries (id, log_id, area_id, area_name, material_name, spec, quantity, unit, base_unit, conversion_factor, base_quantity, supplier_name, batch_no, inspected_status, notes, created_by, created_at)
      #|VALUES
      #|  ('mat_th_28_1', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '预拌商品混凝土', 'C35 P6 泵送', 42.0, 'm³', 'L', 1000.0, 42000.0, '广建砼业有限公司', 'TH-C35-260428A', 'passed', '坍落度实测 165mm，符合配合比要求', 105, '2026-04-28T02:00:00Z'),
      #|  ('mat_th_28_2', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '热轧带肋钢筋', 'HRB400E Φ16', 6.5, 't', 'kg', 1000.0, 6500.0, '粤钢建材供应链', 'YG-260428-16', 'passed', '质保书及复检取样齐全', 105, '2026-04-28T03:00:00Z'),
      #|  ('mat_zj_28_1', 'log_zj_260428', 'area_zj_t3', '教学楼 3 层', '镀锌槽式电缆桥架', '200×100×1.2mm', 120.0, 'm', 'mm', 1000.0, 120000.0, '华南机电桥架厂', 'HN-QJ-0428', 'passed', '镀锌层厚度抽检合格', 106, '2026-04-28T03:10:00Z');
      #|
      #|INSERT INTO progress_entries (id, log_id, area_id, area_name, work_item, quantity, unit, planned_quantity, source_ref, location_detail, completion_pct, notes, created_by, created_at)
      #|VALUES
      #|  ('prog_th_28_1', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '核心筒及梁板 C35 混凝土浇筑', 42.0, 'm³', 45.0, '商砼过磅小票 #260428-01~06', 'A3 楼 12 层 1-6 轴交 A-D 轴', 93.3, '余 3 m³ 东侧悬挑板待雨后补浇收边', 105, '2026-04-28T09:00:00Z'),
      #|  ('prog_th_28_2', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', '构造柱预留插筋校核', 28.0, '处', 28.0, '现场实测记录表 #CL-0428', 'A3 楼 12 层核心筒外围', 100.0, '偏位均在 ±3mm 内', 105, '2026-04-28T09:10:00Z'),
      #|  ('prog_th_29_1', 'log_th_260429', 'area_th_a3_12', 'A3 楼 12 层', '混凝土覆膜养护及东侧积水抽排', 380.0, 'm²', 420.0, '现场巡查计量 #YH-0429', 'A3 楼 12 层楼面全区', 90.5, '东侧悬挑区域持续抽排中', 105, '2026-04-29T03:30:00Z'),
      #|  ('prog_zj_28_1', 'log_zj_260428', 'area_zj_t3', '教学楼 3 层', '走廊强弱电桥架安装', 86.0, 'm', 90.0, '机电安装计量单 #ME-0428', '教学楼 3 层西走廊', 95.6, '转角三通处预留接驳口', 106, '2026-04-28T09:30:00Z');
      #|
      #|INSERT INTO observations (id, log_id, area_id, area_name, obs_type, title, content, inspector_id, inspector_name, conclusion, directive_ref, created_by, created_at)
      #|VALUES
      #|  ('obs_th_28_1', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', 'side_station', 'A3 楼 12 层 C35 混凝土浇筑全程旁站', '全过程核验浇筑振捣顺序、坍落度实测 165mm，未发生漏振与涨模；14:15 暴雨预警下达后督促及时覆膜保护新浇面。', 102, '周明华', 'normal', 'PZ-TH-260428-01', 102, '2026-04-28T08:40:00Z'),
      #|  ('obs_th_28_2', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', 'witness_sampling', 'C35 混凝土标养及同条件试块见证取样', '现场随机留置标准养护试块 3 组、同条件养护试块 1 组，编号 TH-12F-01~04，已贴唯一封签送标养室。', 102, '周明华', 'normal', 'JZ-TH-260428-02', 102, '2026-04-28T08:50:00Z'),
      #|  ('obs_th_28_3', 'log_th_260428', 'area_th_a3_12', 'A3 楼 12 层', 'verbal_directive', '雨后东侧悬挑板施工缝凿毛清理指令', '要求施工班组在明晨复工前对雨前暂停浇筑的施工缝进行高压水枪冲刷及凿毛验收，经监理签认后方可续浇。', 102, '周明华', 'follow_up', 'ZL-TH-260428-01', 102, '2026-04-28T09:15:00Z');
      #|
      #|INSERT INTO obstacles (id, obstacle_no, log_id, project_id, area_id, area_name, category, severity, title, description, owner_id, owner_name, due_date, escalation_rule, status, impact_hours, resolution_notes, resolved_at, created_by, created_at, updated_at)
      #|VALUES
      #|  ('ob_th_28_03', 'OBS-260428-03', 'log_th_260428', 'prj_thzg_02', 'area_th_a3_12', 'A3 楼 12 层', 'weather', 'high', '午后暴雨致东侧悬挑板积水与收边延误', '14:15 突发暴雨导致 A3 楼 12 层东侧悬挑板 3 m³ 混凝土暂停浇筑，模板低洼处积水需抽排并按规范处理施工缝。', 105, '张伟', '2026-04-29', '逾期 4 小时自动升级至项目经理陈志远', 'open', 2.5, '', '', 105, '2026-04-28T07:30:00Z', '2026-04-28T09:20:00Z'),
      #|  ('ob_zj_28_05', 'OBS-260428-05', 'log_zj_260428', 'prj_zjzx_01', 'area_zj_gym', '风雨操场钢构区', 'material', 'medium', '防火涂料底漆二批次延迟到场', '供应商受暴雨高速管制影响，原定 16:00 到场的 1.2 t 膨胀型防火底漆延后至次日上午送达。', 106, '王明', '2026-04-30', '逾期 8 小时升级至项目经理林海峰', 'in_progress', 4.0, '已协调备用货车明早 07:30 优先发车', '', 106, '2026-04-28T08:00:00Z', '2026-04-28T09:40:00Z');
      #|
      #|INSERT INTO log_reviews (id, log_id, action, from_status, to_status, log_version, actor_id, actor_name, actor_role, comment, amend_date, original_log_date, field_name, old_value, new_value, reason, approver_id, approver_name, created_at)
      #|VALUES
      #|  ('rev_th_28_ws', 'log_th_260428', 'weather_stop', 'draft', 'draft', 1, 101, '陈志远', 'manager', '暴雨黄色预警生效，授权停工 55 分钟', '', '2026-04-28', 'stoppage_minutes', '0', '55', '午后暴雨黄色预警停工保护现场', 101, '陈志远', '2026-04-28T06:18:00Z'),
      #|  ('rev_th_28_sub', 'log_th_260428', 'submit', 'draft', 'submitted', 2, 105, '张伟', 'engineer', '已核对混凝土方量小票、6 张现场照片与旁站记录，提交审核', '', '2026-04-28', '', '', '', '', 0, '', '2026-04-28T10:30:00Z'),
      #|  ('rev_th_28_rev', 'log_th_260428', 'review', 'submitted', 'reviewed', 2, 102, '周明华', 'supervisor', '旁站记录与浇筑计量核对无误，OBS-260428-03 持续跟踪至明日关闭', '', '2026-04-28', '', '', '', '', 102, '周明华', '2026-04-28T11:20:00Z'),
      #|  ('rev_th_26_ret', 'log_th_260426', 'return', 'submitted', 'returned', 2, 102, '周明华', 'supervisor', '请补充 A3 楼 11 层隐蔽验收照片及实测完成量来源编号后重新提交', '', '2026-04-26', '', '', '', '', 102, '周明华', '2026-04-26T11:15:00Z');
      #|
      #|COMMIT;
    ),
  )

  // Insert locked + post-lock amended daily log (2026-04-27) & 6 real PNG photos for 2026-04-28
  let stmt_lock = prepare_stmt(
    self.conn,
    (
      #|INSERT INTO daily_logs (id, log_no, project_id, log_date, status, version, weather_condition, temp_min_c, temp_max_c, wind_level, work_start_time, work_end_time, stoppage_minutes, stoppage_reason, weather_stop_authorized_by, weather_stop_authorized_name, weather_stop_authorized_at, summary, safety_notes, author_id, author_name, collaborators_json, submitted_by, submitted_name, submitted_at, reviewed_by, reviewed_name, reviewed_at, locked_by, locked_name, locked_at, pdf_snapshot_hash, source_key, created_at, updated_at)
      #|VALUES ('log_th_260427', 'LOG-TH-260427', 'prj_thzg_02', '2026-04-27', 'locked', 2, 'sunny', 20.0, 28.0, '2级', '07:30', '18:00', 0, '', 0, '', '', '完成 A3 楼 12 层模板支设验收与钢筋隐蔽验收，具备次日混凝土浇筑条件。', '高支模专项验收签字通过，无违章作业。', 105, '张伟', '["张伟","李强"]', 105, '张伟', '2026-04-27T10:20:00Z', 102, '周明华', '2026-04-27T11:00:00Z', 101, '陈志远', '2026-04-27T12:00:00Z', ?1, 'seed:log_th_260427', '2026-04-27T00:15:00Z', '2026-04-28T02:00:00Z')
    ),
  )
  bind_str(stmt_lock, 1, locked_snap)
  step_and_finalize(stmt_lock)

  exec_sql(
    self.conn,
    (
      #|INSERT INTO crew_entries (id, log_id, area_id, area_name, team_name, trade, headcount, work_hours, overtime_hours, leader_name, notes, created_by, created_at)
      #|VALUES ('crew_th_27_1', 'log_th_260427', 'area_th_a3_12', 'A3 楼 12 层', '模板木工班', '模板工', 16, 9.0, 0.5, '孙国栋', '完成梁板模板支设及标高复测', 105, '2026-04-27T01:10:00Z');
      #|
      #|INSERT INTO progress_entries (id, log_id, area_id, area_name, work_item, quantity, unit, planned_quantity, source_ref, location_detail, completion_pct, notes, created_by, created_at)
      #|VALUES ('prog_th_27_1', 'log_th_260427', 'area_th_a3_12', 'A3 楼 12 层', '梁板模板支设及标高复测', 420.0, 'm²', 420.0, '隐蔽验收单 #YB-260427', 'A3 楼 12 层全区', 100.0, '监理验收一次通过', 105, '2026-04-27T09:00:00Z');
      #|
      #|INSERT INTO material_deliveries (id, log_id, area_id, area_name, material_name, spec, quantity, unit, base_unit, conversion_factor, base_quantity, supplier_name, batch_no, inspected_status, notes, created_by, created_at)
      #|VALUES ('mat_th_27_1', 'log_th_260427', 'area_th_a3_12', 'A3 楼 12 层', '热轧带肋钢筋', 'HRB400E Φ12', 5.2, 't', 'kg', 1000.0, 5200.0, '粤钢建材供应链', 'YG-260427-12', 'passed', '原单登记 5.2 t（已于 2026-04-28 补录复核为 5.8 t）', 105, '2026-04-27T03:00:00Z');
      #|
      #|INSERT INTO log_reviews (id, log_id, action, from_status, to_status, log_version, actor_id, actor_name, actor_role, comment, amend_date, original_log_date, field_name, old_value, new_value, reason, approver_id, approver_name, created_at)
      #|VALUES
      #|  ('rev_th_27_lock', 'log_th_260427', 'lock', 'reviewed', 'locked', 2, 101, '陈志远', 'manager', '验收闭环，锁定归档生成 PDF 快照', '', '2026-04-27', '', '', '', '', 101, '陈志远', '2026-04-27T12:00:00Z'),
      #|  ('rev_th_27_amend', 'log_th_260427', 'amend', 'locked', 'locked', 2, 105, '张伟', 'engineer', '补录：地磅复核单更正 Φ12 钢筋进场净重', '2026-04-28', '2026-04-27', 'material_deliveries.HRB400E_Φ12', '5.2 t (5200 kg)', '5.8 t (5800 kg)', '地磅复核单 #DB-260427-09 复称核增 0.6 t，按锁后补录流程归档', 101, '陈志远', '2026-04-28T02:00:00Z');
    ),
  )

  // Insert 6 distinct site photos for 天河智谷二期 2026-04-28 + 3 for 2026-04-27 + 2 for 2026-04-29 (demonstrates photo gap detection!)
  let photos_data : Array[
    (String, String, String, String, String, String, Int32, String, String, String, String, Double, String, String, Int32),
  ] = [
    ("ph_th_28_1", "log_th_260428", "area_th_a3_12", "A3 楼 12 层", "a3_12f_pump_setup.png", "seed:0", p0_len, p0_hash, "PAD-A3-01", "SEQ-260428-001", "2026-04-28T08:12:00+08:00", 3.8, "56m 汽车泵车就位与布管检查", "progress", 1),
    ("ph_th_28_2", "log_th_260428", "area_th_a3_12", "A3 楼 12 层", "a3_12f_slump_test.png", "seed:1", p1_len, p1_hash, "PAD-A3-01", "SEQ-260428-002", "2026-04-28T09:05:00+08:00", 4.2, "监理旁站 C35 坍落度实测 165mm", "material", 2),
    ("ph_th_28_3", "log_th_260428", "area_th_a3_12", "A3 楼 12 层", "a3_12f_pouring_core.png", "seed:2", p2_len, p2_hash, "PAD-A3-01", "SEQ-260428-003", "2026-04-28T11:20:00+08:00", 3.5, "核心筒剪力墙分层浇筑振捣", "progress", 3),
    ("ph_th_28_4", "log_th_260428", "area_th_a3_12", "A3 楼 12 层", "a3_12f_rain_cover.png", "seed:3", p3_len, p3_hash, "PAD-A3-01", "SEQ-260428-004", "2026-04-28T14:18:00+08:00", 5.1, "午后暴雨停工期间薄膜防雨覆盖", "weather", 4),
    ("ph_th_28_5", "log_th_260428", "area_th_a3_12", "A3 楼 12 层", "a3_12f_east_ponding.png", "seed:4", p4_len, p4_hash, "PAD-A3-01", "SEQ-260428-005", "2026-04-28T15:16:00+08:00", 4.6, "OBS-260428-03 东侧悬挑板积水与施工缝现状", "obstacle", 5),
    ("ph_th_28_6", "log_th_260428", "area_th_a3_12", "A3 楼 12 层", "a3_12f_cube_samples.png", "seed:5", p5_len, p5_hash, "PAD-A3-01", "SEQ-260428-006", "2026-04-28T16:40:00+08:00", 3.2, "见证取样标养与同条件试块封签留置", "concealed", 6),
    ("ph_th_27_1", "log_th_260427", "area_th_a3_12", "A3 楼 12 层", "a3_12f_formwork_ok.png", "seed:0", p0_len, p0_hash, "PAD-A3-01", "SEQ-260427-001", "2026-04-27T10:15:00+08:00", 4.0, "高支模立杆间距及剪刀撑验收", "concealed", 1),
    ("ph_th_27_2", "log_th_260427", "area_th_a3_12", "A3 楼 12 层", "a3_12f_rebar_check.png", "seed:1", p1_len, p1_hash, "PAD-A3-01", "SEQ-260427-002", "2026-04-27T14:20:00+08:00", 3.9, "梁柱节点加密区箍筋隐蔽验收", "concealed", 2),
    ("ph_th_27_3", "log_th_260427", "area_th_a3_12", "A3 楼 12 层", "a3_12f_pre_pour_clean.png", "seed:2", p2_len, p2_hash, "PAD-A3-01", "SEQ-260427-003", "2026-04-27T17:10:00+08:00", 4.1, "浇筑前模内垃圾清理验收合格", "safety", 3),
    ("ph_zj_28_1", "log_zj_260428", "area_zj_t3", "教学楼 3 层", "zj_t3_cable_tray.png", "seed:3", p3_len, p3_hash, "PAD-ZJ-02", "SEQ-ZJ-001", "2026-04-28T11:30:00+08:00", 5.5, "教学楼 3 层西走廊强弱电桥架支吊架", "progress", 1),
  ]

  for ph in photos_data {
    let stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO log_photos (id, log_id, area_id, area_name, filename, stored_path, mime_type, file_size, sha256_digest, device_id, device_seq, captured_at, geo_lat, geo_lng, geo_accuracy_m, caption, category, sort_order, uploaded_by, uploaded_name, created_at)
        #|VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'image/png', ?7, ?8, ?9, ?10, ?11, 23.1684, 113.4126, ?12, ?13, ?14, ?15, 105, '张伟', '2026-04-28T09:30:00Z')
      ),
    )
    bind_str(stmt, 1, ph.0)
    bind_str(stmt, 2, ph.1)
    bind_str(stmt, 3, ph.2)
    bind_str(stmt, 4, ph.3)
    bind_str(stmt, 5, ph.4)
    bind_str(stmt, 6, ph.5)
    bind_int(stmt, 7, ph.6)
    bind_str(stmt, 8, ph.7)
    bind_str(stmt, 9, ph.8)
    bind_str(stmt, 10, ph.9)
    bind_str(stmt, 11, ph.10)
    bind_double(stmt, 12, ph.11)
    bind_str(stmt, 13, ph.12)
    bind_str(stmt, 14, ph.13)
    bind_int(stmt, 15, ph.14)
    step_and_finalize(stmt)
  }

  // Initial audit trail entries
  self.append_audit(
    "daily_log",
    "log_th_260428",
    "seed_initialized",
    101,
    "陈志远",
    "{\"logNo\":\"LOG-TH-260428\",\"project\":\"天河智谷二期\"}",
  )
  self.append_audit(
    "daily_log",
    "log_th_260427",
    "amend",
    105,
    "张伟",
    "{\"amendDate\":\"2026-04-28\",\"originalDate\":\"2026-04-27\",\"field\":\"HRB400E_Φ12\"}",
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
    "INSERT INTO known_admins (userid, seen_at) VALUES (?1, ?2) ON CONFLICT(userid) DO UPDATE SET seen_at = excluded.seen_at",
  )
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::list_known_admins(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT userid FROM known_admins")
  let out : Array[Int32] = []
  try {
    while stmt.step() {
      out.push(col_int(stmt, 0))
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
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT key, value FROM app_settings WHERE key IN ('bot_userid', 'bot_token', 'bot_name')",
  )
  let mut uid : Int32? = None
  let mut token = ""
  let mut name = DEFAULT_BOT_NAME
  try {
    while stmt.step() {
      let k = col_str(stmt, 0)
      let v = col_str(stmt, 1)
      if k == "bot_userid" {
        let n = @string.parse_int(v) catch { _ => 0 }
        if n > 0 {
          uid = Some(n)
        }
      } else if k == "bot_token" {
        token = v
      } else if k == "bot_name" && v != "" {
        name = v
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  { userid: uid, token, name }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let pairs : Array[(String, String)] = [
    ("bot_token", cfg.token),
    ("bot_name", cfg.name),
  ]
  if cfg.userid is Some(u) {
    pairs.push(("bot_userid", u.to_string()))
  }
  for pair in pairs {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO app_settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    bind_str(stmt, 1, pair.0)
    bind_str(stmt, 2, pair.1)
    step_and_finalize(stmt)
  }
}

///|
pub fn Store::append_audit(
  self : Store,
  entity_type : String,
  entity_id : String,
  action : String,
  actor_id : Int32,
  actor_name : String,
  detail_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events (id, entity_type, entity_id, action, actor_id, actor_name, detail_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, entity_type)
  bind_str(stmt, 3, entity_id)
  bind_str(stmt, 4, action)
  bind_int(stmt, 5, actor_id)
  bind_str(stmt, 6, actor_name)
  bind_str(stmt, 7, detail_json)
  bind_str(stmt, 8, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::enqueue_outbox(
  self : Store,
  topic : String,
  payload_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO outbox_events (id, topic, payload_json, status, created_at) VALUES (?1, ?2, ?3, 'pending', ?4)",
  )
  bind_str(stmt, 1, next_id("out"))
  bind_str(stmt, 2, topic)
  bind_str(stmt, 3, payload_json)
  bind_str(stmt, 4, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
pub fn Store::get_idempotency(
  self : Store,
  key : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  let k = key.trim().to_owned()
  if k == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT status_code, response_json FROM idempotency_keys WHERE idem_key = ?1",
  )
  bind_str(stmt, 1, k)
  let mut res : (Int32, String)? = None
  try {
    if stmt.step() {
      res = Some((col_int(stmt, 0), col_str(stmt, 1)))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL query failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::save_idempotency(
  self : Store,
  key : String,
  endpoint : String,
  status_code : Int32,
  response_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  let k = key.trim().to_owned()
  if k == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (idem_key, endpoint, status_code, response_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
  )
  bind_str(stmt, 1, k)
  bind_str(stmt, 2, endpoint)
  bind_int(stmt, 3, status_code)
  bind_str(stmt, 4, response_json)
  bind_str(stmt, 5, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}
