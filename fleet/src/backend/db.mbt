///|
/// SQLite WAL persistence layer for DooTask Enterprise Fleet & Vehicle Management.
/// Features strict BEGIN IMMEDIATE transaction locks for vehicle dispatch conflict prevention,
/// odometer progression validation, monthly vehicle cost analytics, and idempotent demo seeding.

///|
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
      e => raise @plugin_kit.Internal("SQL prepare failed: \{@debug.to_string(e)}")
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
fn step_once(stmt : @sqlite3.Statement) -> Bool raise @plugin_kit.ApiFail {
  stmt.step() catch {
    e => raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
  }
}

///|
fn finish_stmt(stmt : @sqlite3.Statement) -> Unit {
  stmt.finalize() catch { _ => () }
}

///|
fn Store::with_immediate_tx(
  self : Store,
  body : () -> Unit raise @plugin_kit.ApiFail,
) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    body()
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
}

///|
pub fn Store::open(
  db_path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  let store : Store = { conn, }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
  )
  store.migrate()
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
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let ddl =
    #|CREATE TABLE IF NOT EXISTS vehicles (
    #|  id TEXT PRIMARY KEY,
    #|  plate_no TEXT NOT NULL UNIQUE,
    #|  brand TEXT NOT NULL DEFAULT '',
    #|  model TEXT NOT NULL DEFAULT '',
    #|  vehicle_type TEXT NOT NULL DEFAULT 'sedan',
    #|  fuel_type TEXT NOT NULL DEFAULT 'petrol',
    #|  seats INTEGER NOT NULL DEFAULT 5,
    #|  color TEXT NOT NULL DEFAULT '',
    #|  vin TEXT NOT NULL DEFAULT '',
    #|  current_odometer INTEGER NOT NULL DEFAULT 0,
    #|  inspection_due_date TEXT NOT NULL DEFAULT '',
    #|  compulsory_insurance_due TEXT NOT NULL DEFAULT '',
    #|  commercial_insurance_due TEXT NOT NULL DEFAULT '',
    #|  next_maintenance_date TEXT NOT NULL DEFAULT '',
    #|  next_maintenance_km INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'available',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS trip_requests (
    #|  id TEXT PRIMARY KEY,
    #|  request_no TEXT NOT NULL UNIQUE,
    #|  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
    #|  applicant_id INTEGER NOT NULL,
    #|  applicant_name TEXT NOT NULL DEFAULT '',
    #|  applicant_avatar TEXT NOT NULL DEFAULT '',
    #|  department TEXT NOT NULL DEFAULT '',
    #|  start_at INTEGER NOT NULL,
    #|  end_at INTEGER NOT NULL,
    #|  origin TEXT NOT NULL DEFAULT '',
    #|  destination TEXT NOT NULL DEFAULT '',
    #|  purpose TEXT NOT NULL DEFAULT '',
    #|  passengers INTEGER NOT NULL DEFAULT 1,
    #|  need_driver INTEGER NOT NULL DEFAULT 0,
    #|  driver_name TEXT NOT NULL DEFAULT '',
    #|  project_id INTEGER NOT NULL DEFAULT 0,
    #|  project_name TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  approver_id INTEGER NOT NULL DEFAULT 0,
    #|  approver_name TEXT NOT NULL DEFAULT '',
    #|  approval_note TEXT NOT NULL DEFAULT '',
    #|  approved_at INTEGER NOT NULL DEFAULT 0,
    #|  checkout_at INTEGER NOT NULL DEFAULT 0,
    #|  checkout_by INTEGER NOT NULL DEFAULT 0,
    #|  start_odometer INTEGER NOT NULL DEFAULT 0,
    #|  checkout_note TEXT NOT NULL DEFAULT '',
    #|  return_at INTEGER NOT NULL DEFAULT 0,
    #|  return_by INTEGER NOT NULL DEFAULT 0,
    #|  end_odometer INTEGER NOT NULL DEFAULT 0,
    #|  trip_distance_km INTEGER NOT NULL DEFAULT 0,
    #|  parking_fee REAL NOT NULL DEFAULT 0,
    #|  toll_fee REAL NOT NULL DEFAULT 0,
    #|  fuel_fee REAL NOT NULL DEFAULT 0,
    #|  vehicle_condition TEXT NOT NULL DEFAULT 'normal',
    #|  return_note TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE INDEX IF NOT EXISTS idx_trips_vehicle_time ON trip_requests(vehicle_id, status, start_at, end_at);
    #|CREATE INDEX IF NOT EXISTS idx_trips_applicant ON trip_requests(applicant_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_trips_status ON trip_requests(status, start_at);
    #|
    #|CREATE TABLE IF NOT EXISTS trip_attachments (
    #|  id TEXT PRIMARY KEY,
    #|  trip_id TEXT NOT NULL REFERENCES trip_requests(id) ON DELETE CASCADE,
    #|  stage TEXT NOT NULL DEFAULT 'return',
    #|  filename TEXT NOT NULL,
    #|  mime TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL DEFAULT 0,
    #|  stored_path TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE INDEX IF NOT EXISTS idx_trip_attachments_trip ON trip_attachments(trip_id);
    #|
    #|CREATE TABLE IF NOT EXISTS cost_records (
    #|  id TEXT PRIMARY KEY,
    #|  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
    #|  record_type TEXT NOT NULL DEFAULT 'fuel',
    #|  record_date TEXT NOT NULL,
    #|  amount REAL NOT NULL DEFAULT 0,
    #|  odometer INTEGER NOT NULL DEFAULT 0,
    #|  energy_qty REAL NOT NULL DEFAULT 0,
    #|  vendor TEXT NOT NULL DEFAULT '',
    #|  driver_id INTEGER NOT NULL DEFAULT 0,
    #|  driver_name TEXT NOT NULL DEFAULT '',
    #|  violation_points INTEGER NOT NULL DEFAULT 0,
    #|  trip_id TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE INDEX IF NOT EXISTS idx_cost_vehicle_date ON cost_records(vehicle_id, record_date);
    #|
    #|CREATE TABLE IF NOT EXISTS fleet_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(self.conn, ddl)
}

///|
fn Store::count_vehicles(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM vehicles")
  defer finish_stmt(stmt)
  if step_once(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_vehicles() > 0 {
    return
  }
  let now = @plugin_kit.now_ms()
  let day_ms : Int64 = 86_400_000L
  let today_ymd = format_date_cn(now)
  let today_base_ms = match parse_ymd_ms(today_ymd) {
    Some(ms) => ms - 8L * 3_600_000L // UTC+8 00:00 in UTC ms
    None => now
  }

  let date_plus = fn(days : Int32) -> String {
    format_date_cn(now + days.to_int64() * day_ms)
  }
  let today_hm = fn(day_offset : Int32, hour : Int32, minute : Int32) -> Int64 {
    today_base_ms +
    day_offset.to_int64() * day_ms +
    hour.to_int64() * 3_600_000L +
    minute.to_int64() * 60_000L
  }

  let month_prefix = format_month_cn(now)
  let cost_day = fn(day : String) -> String { "\{month_prefix}-\{day}" }

  self.with_immediate_tx(fn() {
    // 4 distinct company vehicles: MPV (insurance due in 12d), EV sedan (km near maintenance threshold), SUV (in_use), Van (maintenance + inspection due in 25d)
    let v_sql =
      #|INSERT INTO vehicles (
      #|  id, plate_no, brand, model, vehicle_type, fuel_type, seats, color, vin,
      #|  current_odometer, inspection_due_date, compulsory_insurance_due,
      #|  commercial_insurance_due, next_maintenance_date, next_maintenance_km,
      #|  status, notes, created_at, updated_at
      #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

    let seed_vehicles : Array[
      (
        String,
        String,
        String,
        String,
        String,
        String,
        Int32,
        String,
        String,
        Int32,
        String,
        String,
        String,
        String,
        Int32,
        String,
        String,
      ),
    ] = [
      (
        "veh-gl8-01",
        "京A·88901",
        "别克",
        "GL8 陆尊 653T",
        "mpv",
        "petrol",
        7,
        "珍珠白",
        "LSGGL82W8NA018891",
        42800,
        date_plus(185),
        date_plus(12),
        date_plus(12),
        date_plus(65),
        48000,
        "available",
        "高管接送与大客户商务接待主力车，配 ETC 与行车记录仪",
      ),
      (
        "veh-han-02",
        "京AD·66218",
        "比亚迪",
        "汉 EV 创世版",
        "sedan",
        "ev",
        5,
        "玄空黑",
        "LGXCE4CB4N0662180",
        19450,
        date_plus(240),
        date_plus(145),
        date_plus(145),
        date_plus(45),
        20000,
        "available",
        "市区通勤与政务办事首选纯电车，地库 B2-18 专属充电桩",
      ),
      (
        "veh-l7-03",
        "京A·51732",
        "理想",
        "L7 Pro 增程版",
        "suv",
        "hybrid",
        5,
        "银色金属漆",
        "HLX23B1C8P0517329",
        28600,
        date_plus(310),
        date_plus(210),
        date_plus(210),
        date_plus(90),
        35000,
        "in_use",
        "跨城出差与客户现场交付主力增程 SUV",
      ),
      (
        "veh-van-04",
        "京A·39045",
        "福田",
        "风景 G7 物流版",
        "van",
        "diesel",
        6,
        "极地白",
        "LVBV3JBB5ME390452",
        68200,
        date_plus(25),
        date_plus(110),
        date_plus(110),
        date_plus(50),
        75000,
        "maintenance",
        "展会物料与行政物资转运车，目前在 4S 店检修制动系统",
      ),
    ]

    for v in seed_vehicles {
      let stmt = prepare_stmt(self.conn, v_sql)
      defer finish_stmt(stmt)
      bind_str(stmt, 1, v.0)
      bind_str(stmt, 2, v.1)
      bind_str(stmt, 3, v.2)
      bind_str(stmt, 4, v.3)
      bind_str(stmt, 5, v.4)
      bind_str(stmt, 6, v.5)
      bind_int(stmt, 7, v.6)
      bind_str(stmt, 8, v.7)
      bind_str(stmt, 9, v.8)
      bind_int(stmt, 10, v.9)
      bind_str(stmt, 11, v.10)
      bind_str(stmt, 12, v.11)
      bind_str(stmt, 13, v.12)
      bind_str(stmt, 14, v.13)
      bind_int(stmt, 15, v.14)
      bind_str(stmt, 16, v.15)
      bind_str(stmt, 17, v.16)
      bind_int64(stmt, 18, now - 10L * day_ms)
      bind_int64(stmt, 19, now)
      let _ = step_once(stmt)
    }

    // 5 realistic trips: in_use, approved, pending x2, returned
    let t_sql =
      #|INSERT INTO trip_requests (
      #|  id, request_no, vehicle_id, applicant_id, applicant_name, applicant_avatar,
      #|  department, start_at, end_at, origin, destination, purpose, passengers,
      #|  need_driver, driver_name, project_id, project_name, status,
      #|  approver_id, approver_name, approval_note, approved_at,
      #|  checkout_at, checkout_by, start_odometer, checkout_note,
      #|  return_at, return_by, end_odometer, trip_distance_km,
      #|  parking_fee, toll_fee, fuel_fee, vehicle_condition, return_note,
      #|  created_at, updated_at
      #|) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

    // 1. in_use today on L7
    {
      let stmt = prepare_stmt(self.conn, t_sql)
      defer finish_stmt(stmt)
      bind_str(stmt, 1, "trip-demo-01")
      bind_str(stmt, 2, "FL-2026-0001")
      bind_str(stmt, 3, "veh-l7-03")
      bind_int(stmt, 4, 101)
      bind_str(stmt, 5, "陈志远")
      bind_str(stmt, 6, "交付实施部")
      bind_int64(stmt, 7, today_hm(0, 9, 0))
      bind_int64(stmt, 8, today_hm(0, 17, 30))
      bind_str(stmt, 9, "公司总部南门")
      bind_str(stmt, 10, "亦庄经开区客户数据中心")
      bind_str(stmt, 11, "Q4 私有化部署项目现场验收与培训")
      bind_int(stmt, 12, 3)
      bind_int(stmt, 13, 0)
      bind_str(stmt, 14, "陈志远")
      bind_str(stmt, 15, "华北政企交付项目")
      bind_str(stmt, 16, "in_use")
      bind_int(stmt, 17, 1)
      bind_str(stmt, 18, "行政车队管理员")
      bind_str(stmt, 19, "已派车，请注意高速行车安全")
      bind_int64(stmt, 20, now - day_ms)
      bind_int64(stmt, 21, today_hm(0, 8, 50))
      bind_int(stmt, 22, 101)
      bind_int(stmt, 23, 28600)
      bind_str(stmt, 24, "已领钥匙及油卡，电量 92%，外观完好")
      bind_int64(stmt, 25, 0L)
      bind_int(stmt, 26, 0)
      bind_int(stmt, 27, 0)
      bind_int(stmt, 28, 0)
      bind_double(stmt, 29, 0.0)
      bind_double(stmt, 30, 0.0)
      bind_double(stmt, 31, 0.0)
      bind_str(stmt, 32, "normal")
      bind_str(stmt, 33, "")
      bind_int64(stmt, 34, now - 2L * day_ms)
      bind_int64(stmt, 35, today_hm(0, 8, 50))
      let _ = step_once(stmt)
    }

    // 2. approved today afternoon on GL8
    {
      let stmt = prepare_stmt(self.conn, t_sql)
      defer finish_stmt(stmt)
      bind_str(stmt, 1, "trip-demo-02")
      bind_str(stmt, 2, "FL-2026-0002")
      bind_str(stmt, 3, "veh-gl8-01")
      bind_int(stmt, 4, 102)
      bind_str(stmt, 5, "林思琪")
      bind_str(stmt, 6, "大客户销售部")
      bind_int64(stmt, 7, today_hm(0, 14, 0))
      bind_int64(stmt, 8, today_hm(0, 18, 0))
      bind_str(stmt, 9, "公司总部地库")
      bind_str(stmt, 10, "首都国际机场 T3 航站楼")
      bind_str(stmt, 11, "接机并护送华东集团考察团至总部参访")
      bind_int(stmt, 12, 5)
      bind_int(stmt, 13, 1)
      bind_str(stmt, 14, "王师傅（专职司机）")
      bind_str(stmt, 15, "年度战略大客户签约")
      bind_str(stmt, 16, "approved")
      bind_int(stmt, 17, 1)
      bind_str(stmt, 18, "行政车队管理员")
      bind_str(stmt, 19, "已安排王师傅提前 30 分钟发车")
      bind_int64(stmt, 20, now - 4L * 3_600_000L)
      bind_int64(stmt, 21, 0L)
      bind_int(stmt, 22, 0)
      bind_int(stmt, 23, 0)
      bind_str(stmt, 24, "")
      bind_int64(stmt, 25, 0L)
      bind_int(stmt, 26, 0)
      bind_int(stmt, 27, 0)
      bind_int(stmt, 28, 0)
      bind_double(stmt, 29, 0.0)
      bind_double(stmt, 30, 0.0)
      bind_double(stmt, 31, 0.0)
      bind_str(stmt, 32, "normal")
      bind_str(stmt, 33, "")
      bind_int64(stmt, 34, now - day_ms)
      bind_int64(stmt, 35, now - 4L * 3_600_000L)
      let _ = step_once(stmt)
    }

    // 3. pending tomorrow morning on Han EV
    {
      let stmt = prepare_stmt(self.conn, t_sql)
      defer finish_stmt(stmt)
      bind_str(stmt, 1, "trip-demo-03")
      bind_str(stmt, 2, "FL-2026-0003")
      bind_str(stmt, 3, "veh-han-02")
      bind_int(stmt, 4, 103)
      bind_str(stmt, 5, "周明轩")
      bind_str(stmt, 6, "法务合规部")
      bind_int64(stmt, 7, today_hm(1, 9, 30))
      bind_int64(stmt, 8, today_hm(1, 12, 30))
      bind_str(stmt, 9, "公司总部")
      bind_str(stmt, 10, "朝阳区政务服务中心")
      bind_str(stmt, 11, "办理高新企业资质及工商变更材料递交")
      bind_int(stmt, 12, 2)
      bind_int(stmt, 13, 0)
      bind_str(stmt, 14, "周明轩")
      bind_str(stmt, 15, "")
      bind_str(stmt, 16, "pending")
      bind_int(stmt, 17, 0)
      bind_str(stmt, 18, "")
      bind_str(stmt, 19, "")
      bind_int64(stmt, 20, 0L)
      bind_int64(stmt, 21, 0L)
      bind_int(stmt, 22, 0)
      bind_int(stmt, 23, 0)
      bind_str(stmt, 24, "")
      bind_int64(stmt, 25, 0L)
      bind_int(stmt, 26, 0)
      bind_int(stmt, 27, 0)
      bind_int(stmt, 28, 0)
      bind_double(stmt, 29, 0.0)
      bind_double(stmt, 30, 0.0)
      bind_double(stmt, 31, 0.0)
      bind_str(stmt, 32, "normal")
      bind_str(stmt, 33, "")
      bind_int64(stmt, 34, now - 2L * 3_600_000L)
      bind_int64(stmt, 35, now - 2L * 3_600_000L)
      let _ = step_once(stmt)
    }

    // 4. pending tomorrow afternoon on GL8
    {
      let stmt = prepare_stmt(self.conn, t_sql)
      defer finish_stmt(stmt)
      bind_str(stmt, 1, "trip-demo-04")
      bind_str(stmt, 2, "FL-2026-0004")
      bind_str(stmt, 3, "veh-gl8-01")
      bind_int(stmt, 4, 104)
      bind_str(stmt, 5, "赵雨桐")
      bind_str(stmt, 6, "市场品牌部")
      bind_int64(stmt, 7, today_hm(1, 13, 30))
      bind_int64(stmt, 8, today_hm(1, 17, 30))
      bind_str(stmt, 9, "公司总部")
      bind_str(stmt, 10, "国家会议中心二期")
      bind_str(stmt, 11, "行业峰会展位踩点与演讲嘉宾接驳")
      bind_int(stmt, 12, 4)
      bind_int(stmt, 13, 1)
      bind_str(stmt, 14, "")
      bind_str(stmt, 15, "年度产品发布会")
      bind_str(stmt, 16, "pending")
      bind_int(stmt, 17, 0)
      bind_str(stmt, 18, "")
      bind_str(stmt, 19, "")
      bind_int64(stmt, 20, 0L)
      bind_int64(stmt, 21, 0L)
      bind_int(stmt, 22, 0)
      bind_int(stmt, 23, 0)
      bind_str(stmt, 24, "")
      bind_int64(stmt, 25, 0L)
      bind_int(stmt, 26, 0)
      bind_int(stmt, 27, 0)
      bind_int(stmt, 28, 0)
      bind_double(stmt, 29, 0.0)
      bind_double(stmt, 30, 0.0)
      bind_double(stmt, 31, 0.0)
      bind_str(stmt, 32, "normal")
      bind_str(stmt, 33, "")
      bind_int64(stmt, 34, now - 3_600_000L)
      bind_int64(stmt, 35, now - 3_600_000L)
      let _ = step_once(stmt)
    }

    // 5. returned yesterday on Han EV (130 km, parking + toll fees)
    {
      let stmt = prepare_stmt(self.conn, t_sql)
      defer finish_stmt(stmt)
      bind_str(stmt, 1, "trip-demo-05")
      bind_str(stmt, 2, "FL-2026-0005")
      bind_str(stmt, 3, "veh-han-02")
      bind_int(stmt, 4, 105)
      bind_str(stmt, 5, "孙浩然")
      bind_str(stmt, 6, "供应链采购部")
      bind_int64(stmt, 7, today_hm(-1, 9, 0))
      bind_int64(stmt, 8, today_hm(-1, 15, 0))
      bind_str(stmt, 9, "公司总部")
      bind_str(stmt, 10, "顺义智能制造产业园")
      bind_str(stmt, 11, "硬件供应商产线年度审核与样品回运")
      bind_int(stmt, 12, 2)
      bind_int(stmt, 13, 0)
      bind_str(stmt, 14, "孙浩然")
      bind_str(stmt, 15, "智能硬件供应链升级")
      bind_str(stmt, 16, "returned")
      bind_int(stmt, 17, 1)
      bind_str(stmt, 18, "行政车队管理员")
      bind_str(stmt, 19, "同意派车")
      bind_int64(stmt, 20, now - 3L * day_ms)
      bind_int64(stmt, 21, today_hm(-1, 8, 55))
      bind_int(stmt, 22, 105)
      bind_int(stmt, 23, 19320)
      bind_str(stmt, 24, "满电出发")
      bind_int64(stmt, 25, today_hm(-1, 15, 10))
      bind_int(stmt, 26, 105)
      bind_int(stmt, 27, 19450)
      bind_int(stmt, 28, 130)
      bind_double(stmt, 29, 35.0)
      bind_double(stmt, 30, 48.0)
      bind_double(stmt, 31, 0.0)
      bind_str(stmt, 32, "normal")
      bind_str(stmt, 33, "已停回 B2-18 并插枪慢充，车身整洁无异常")
      bind_int64(stmt, 34, now - 4L * day_ms)
      bind_int64(stmt, 35, today_hm(-1, 15, 10))
      let _ = step_once(stmt)
    }

    // 6 cost records (fuel/charge/maintenance/violation) in current month
    let c_sql =
      #|INSERT INTO cost_records (
      #|  id, vehicle_id, record_type, record_date, amount, odometer, energy_qty,
      #|  vendor, driver_id, driver_name, violation_points, trip_id, notes,
      #|  created_by, created_by_name, created_at, updated_at
      #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '行政车队管理员', ?, ?)

    let seed_costs : Array[
      (
        String,
        String,
        String,
        String,
        Double,
        Int32,
        Double,
        String,
        Int32,
        String,
        Int32,
        String,
        String,
      ),
    ] = [
      (
        "cost-demo-01",
        "veh-gl8-01",
        "fuel",
        cost_day("03"),
        520.0,
        42410,
        64.5,
        "中石化京密路加油站",
        102,
        "王师傅",
        0,
        "",
        "95# 汽油加满（公务油卡结算）",
      ),
      (
        "cost-demo-02",
        "veh-han-02",
        "charge",
        cost_day("06"),
        118.5,
        19280,
        72.0,
        "特来电望京超充站",
        105,
        "孙浩然",
        0,
        "",
        "外出快充补能",
      ),
      (
        "cost-demo-03",
        "veh-l7-03",
        "fuel",
        cost_day("10"),
        380.0,
        28250,
        48.0,
        "中石油亦庄加油站",
        101,
        "陈志远",
        0,
        "",
        "跨城出差前加满 95# 汽油",
      ),
      (
        "cost-demo-04",
        "veh-gl8-01",
        "maintenance",
        cost_day("12"),
        1280.0,
        42650,
        0.0,
        "上汽通用别克朝阳 4S 店",
        1,
        "行政车队管理员",
        0,
        "",
        "更换全合成机油、机滤、空气滤芯及四轮定位",
      ),
      (
        "cost-demo-05",
        "veh-van-04",
        "maintenance",
        cost_day("18"),
        1860.0,
        68200,
        0.0,
        "福田商用车授权维修中心",
        1,
        "行政车队管理员",
        0,
        "",
        "前刹车片更换、制动液循环与底盘紧固",
      ),
      (
        "cost-demo-06",
        "veh-l7-03",
        "violation",
        cost_day("20"),
        200.0,
        28490,
        0.0,
        "北京交管 12123",
        101,
        "陈志远",
        0,
        "",
        "客户园区外围临时违停罚款（已由责任部门核销）",
      ),
    ]

    for c in seed_costs {
      let stmt = prepare_stmt(self.conn, c_sql)
      defer finish_stmt(stmt)
      bind_str(stmt, 1, c.0)
      bind_str(stmt, 2, c.1)
      bind_str(stmt, 3, c.2)
      bind_str(stmt, 4, c.3)
      bind_double(stmt, 5, c.4)
      bind_int(stmt, 6, c.5)
      bind_double(stmt, 7, c.6)
      bind_str(stmt, 8, c.7)
      bind_int(stmt, 9, c.8)
      bind_str(stmt, 10, c.9)
      bind_int(stmt, 11, c.10)
      bind_str(stmt, 12, c.11)
      bind_str(stmt, 13, c.12)
      bind_int64(stmt, 14, now - 2L * day_ms)
      bind_int64(stmt, 15, now - 2L * day_ms)
      let _ = step_once(stmt)
    }
  })
}

// =============================================================================
// Settings & Admin Tracking
// =============================================================================

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM fleet_settings WHERE key = ?",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, key)
  if step_once(stmt) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO fleet_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  let _ = step_once(stmt)
}

///|
pub fn Store::get_settings(
  self : Store,
  default_alert_dialog_id : Int32,
) -> FleetSettings raise @plugin_kit.ApiFail {
  let dialog_id = match self.get_setting("alert_dialog_id") {
    Some(s) => @string.parse_int(s.trim().to_owned()) catch {
      _ => default_alert_dialog_id
    }
    None => default_alert_dialog_id
  }
  let dialog_name = self.get_setting("alert_dialog_name").unwrap_or("")
  let days_before = match self.get_setting("alert_days_before") {
    Some(s) => {
      let n = @string.parse_int(s.trim().to_owned()) catch {
        _ => DEFAULT_ALERT_DAYS
      }
      if n > 0 { n } else { DEFAULT_ALERT_DAYS }
    }
    None => DEFAULT_ALERT_DAYS
  }
  let km_before = match self.get_setting("alert_km_before") {
    Some(s) => {
      let n = @string.parse_int(s.trim().to_owned()) catch {
        _ => DEFAULT_ALERT_KM
      }
      if n > 0 { n } else { DEFAULT_ALERT_KM }
    }
    None => DEFAULT_ALERT_KM
  }
  let last_digest = self.get_setting("last_alert_digest_date").unwrap_or("")
  {
    alert_dialog_id: dialog_id,
    alert_dialog_name: dialog_name,
    alert_days_before: days_before,
    alert_km_before: km_before,
    last_alert_digest_date: last_digest,
  }
}

///|
pub fn Store::update_settings(
  self : Store,
  alert_dialog_id : Int32,
  alert_dialog_name : String,
  alert_days_before : Int32,
  alert_km_before : Int32,
) -> FleetSettings raise @plugin_kit.ApiFail {
  let days = if alert_days_before < 1 {
    1
  } else if alert_days_before > 180 {
    180
  } else {
    alert_days_before
  }
  let km = if alert_km_before < 100 {
    100
  } else if alert_km_before > 10000 {
    10000
  } else {
    alert_km_before
  }
  let dlg_id = if alert_dialog_id > 0 { alert_dialog_id } else { 0 }
  self.set_setting("alert_dialog_id", dlg_id.to_string())
  self.set_setting("alert_dialog_name", alert_dialog_name.trim().to_owned())
  self.set_setting("alert_days_before", days.to_string())
  self.set_setting("alert_km_before", km.to_string())
  self.get_settings(dlg_id)
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let ids = self.get_known_admin_ids()
  if ids.contains(userid) {
    return
  }
  ids.push(userid)
  let buf = StringBuilder::new()
  for i, id in ids {
    if i > 0 {
      buf.write_string(",")
    }
    buf.write_string(id.to_string())
  }
  self.set_setting("known_admin_ids", buf.to_string())
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  match self.get_setting("known_admin_ids") {
    None => []
    Some(s) => @plugin_kit.parse_admin_ids(s)
  }
}

// =============================================================================
// Vehicles CRUD
// =============================================================================

///|
fn read_vehicle_row(stmt : @sqlite3.Statement) -> Vehicle {
  {
    id: col_str(stmt, 0),
    plate_no: col_str(stmt, 1),
    brand: col_str(stmt, 2),
    model: col_str(stmt, 3),
    vehicle_type: col_str(stmt, 4),
    fuel_type: col_str(stmt, 5),
    seats: col_int(stmt, 6),
    color: col_str(stmt, 7),
    vin: col_str(stmt, 8),
    current_odometer: col_int(stmt, 9),
    inspection_due_date: col_str(stmt, 10),
    compulsory_insurance_due: col_str(stmt, 11),
    commercial_insurance_due: col_str(stmt, 12),
    next_maintenance_date: col_str(stmt, 13),
    next_maintenance_km: col_int(stmt, 14),
    status: col_str(stmt, 15),
    notes: col_str(stmt, 16),
    created_at: col_int64(stmt, 17),
    updated_at: col_int64(stmt, 18),
  }
}

///|
const VEHICLE_SELECT_COLS : String = "id, plate_no, brand, model, vehicle_type, fuel_type, seats, color, vin, current_odometer, inspection_due_date, compulsory_insurance_due, commercial_insurance_due, next_maintenance_date, next_maintenance_km, status, notes, created_at, updated_at"

///|
pub fn Store::list_vehicles(
  self : Store,
  status_filter~ : String = "all",
) -> Array[Vehicle] raise @plugin_kit.ApiFail {
  let sql = if status_filter != "" && status_filter != "all" {
    "SELECT \{VEHICLE_SELECT_COLS} FROM vehicles WHERE status = ? ORDER BY CASE status WHEN 'available' THEN 1 WHEN 'in_use' THEN 2 WHEN 'maintenance' THEN 3 ELSE 4 END, created_at ASC"
  } else {
    "SELECT \{VEHICLE_SELECT_COLS} FROM vehicles ORDER BY CASE status WHEN 'available' THEN 1 WHEN 'in_use' THEN 2 WHEN 'maintenance' THEN 3 ELSE 4 END, created_at ASC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  defer finish_stmt(stmt)
  if status_filter != "" && status_filter != "all" {
    bind_str(stmt, 1, status_filter)
  }
  let out : Array[Vehicle] = []
  while step_once(stmt) {
    out.push(read_vehicle_row(stmt))
  }
  out
}

///|
pub fn Store::get_vehicle(
  self : Store,
  id : String,
) -> Vehicle? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{VEHICLE_SELECT_COLS} FROM vehicles WHERE id = ?",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, id)
  if step_once(stmt) {
    Some(read_vehicle_row(stmt))
  } else {
    None
  }
}

///|
fn Store::find_vehicle_by_plate(
  self : Store,
  plate_no : String,
  exclude_id~ : String = "",
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM vehicles WHERE UPPER(plate_no) = UPPER(?) AND id != ? LIMIT 1",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, plate_no)
  bind_str(stmt, 2, exclude_id)
  if step_once(stmt) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
pub fn Store::create_vehicle(
  self : Store,
  id : String,
  plate_no : String,
  brand : String,
  model : String,
  vehicle_type : String,
  fuel_type : String,
  seats : Int32,
  color : String,
  vin : String,
  current_odometer : Int32,
  inspection_due_date : String,
  compulsory_insurance_due : String,
  commercial_insurance_due : String,
  next_maintenance_date : String,
  next_maintenance_km : Int32,
  status : String,
  notes : String,
) -> Vehicle raise @plugin_kit.ApiFail {
  let plate = normalize_plate_no(plate_no)
  if plate == "" {
    raise @plugin_kit.BadRequest("INVALID_PLATE", "车牌号不能为空")
  }
  if brand.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_BRAND", "车辆品牌不能为空")
  }
  if seats < 1 || seats > 60 {
    raise @plugin_kit.BadRequest("INVALID_SEATS", "座位数需在 1 ~ 60 之间")
  }
  if current_odometer < 0 {
    raise @plugin_kit.BadRequest("INVALID_ODOMETER", "当前里程不能为负数")
  }
  if self.find_vehicle_by_plate(plate) is Some(_) {
    raise @plugin_kit.Conflict("PLATE_EXISTS", "车牌号 \{plate} 已存在")
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO vehicles (id, plate_no, brand, model, vehicle_type, fuel_type, seats, color, vin, current_odometer, inspection_due_date, compulsory_insurance_due, commercial_insurance_due, next_maintenance_date, next_maintenance_km, status, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, plate)
  bind_str(stmt, 3, brand.trim().to_owned())
  bind_str(stmt, 4, model.trim().to_owned())
  bind_str(stmt, 5, normalize_vehicle_type(vehicle_type))
  bind_str(stmt, 6, normalize_fuel_type(fuel_type))
  bind_int(stmt, 7, seats)
  bind_str(stmt, 8, color.trim().to_owned())
  bind_str(stmt, 9, vin.trim().to_owned().to_upper())
  bind_int(stmt, 10, current_odometer)
  bind_str(stmt, 11, inspection_due_date.trim().to_owned())
  bind_str(stmt, 12, compulsory_insurance_due.trim().to_owned())
  bind_str(stmt, 13, commercial_insurance_due.trim().to_owned())
  bind_str(stmt, 14, next_maintenance_date.trim().to_owned())
  bind_int(stmt, 15, if next_maintenance_km > 0 { next_maintenance_km } else { 0 })
  bind_str(stmt, 16, normalize_vehicle_status(status))
  bind_str(stmt, 17, notes.trim().to_owned())
  bind_int64(stmt, 18, now)
  bind_int64(stmt, 19, now)
  let _ = step_once(stmt)
  self.get_vehicle(id).unwrap()
}

///|
pub fn Store::update_vehicle(
  self : Store,
  id : String,
  plate_no : String,
  brand : String,
  model : String,
  vehicle_type : String,
  fuel_type : String,
  seats : Int32,
  color : String,
  vin : String,
  current_odometer : Int32,
  inspection_due_date : String,
  compulsory_insurance_due : String,
  commercial_insurance_due : String,
  next_maintenance_date : String,
  next_maintenance_km : Int32,
  status : String,
  notes : String,
) -> Vehicle raise @plugin_kit.ApiFail {
  let _ = match self.get_vehicle(id) {
    Some(v) => v
    None => raise @plugin_kit.NotFound("车辆档案不存在")
  }
  let plate = normalize_plate_no(plate_no)
  if plate == "" {
    raise @plugin_kit.BadRequest("INVALID_PLATE", "车牌号不能为空")
  }
  if brand.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_BRAND", "车辆品牌不能为空")
  }
  if current_odometer < 0 {
    raise @plugin_kit.BadRequest("INVALID_ODOMETER", "当前里程不能为负数")
  }
  if self.find_vehicle_by_plate(plate, exclude_id=id) is Some(_) {
    raise @plugin_kit.Conflict("PLATE_EXISTS", "车牌号 \{plate} 已被其他车辆占用")
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE vehicles SET plate_no=?, brand=?, model=?, vehicle_type=?, fuel_type=?, seats=?, color=?, vin=?, current_odometer=?, inspection_due_date=?, compulsory_insurance_due=?, commercial_insurance_due=?, next_maintenance_date=?, next_maintenance_km=?, status=?, notes=?, updated_at=? WHERE id=?",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, plate)
  bind_str(stmt, 2, brand.trim().to_owned())
  bind_str(stmt, 3, model.trim().to_owned())
  bind_str(stmt, 4, normalize_vehicle_type(vehicle_type))
  bind_str(stmt, 5, normalize_fuel_type(fuel_type))
  bind_int(stmt, 6, if seats < 1 { 5 } else { seats })
  bind_str(stmt, 7, color.trim().to_owned())
  bind_str(stmt, 8, vin.trim().to_owned().to_upper())
  bind_int(stmt, 9, current_odometer)
  bind_str(stmt, 10, inspection_due_date.trim().to_owned())
  bind_str(stmt, 11, compulsory_insurance_due.trim().to_owned())
  bind_str(stmt, 12, commercial_insurance_due.trim().to_owned())
  bind_str(stmt, 13, next_maintenance_date.trim().to_owned())
  bind_int(stmt, 14, if next_maintenance_km > 0 { next_maintenance_km } else { 0 })
  bind_str(stmt, 15, normalize_vehicle_status(status))
  bind_str(stmt, 16, notes.trim().to_owned())
  bind_int64(stmt, 17, now)
  bind_str(stmt, 18, id)
  let _ = step_once(stmt)
  self.get_vehicle(id).unwrap()
}

///|
pub fn Store::delete_vehicle(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let _ = match self.get_vehicle(id) {
    Some(v) => v
    None => raise @plugin_kit.NotFound("车辆档案不存在")
  }
  let check_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM trip_requests WHERE vehicle_id = ? AND status IN ('pending', 'approved', 'in_use')",
  )
  defer finish_stmt(check_stmt)
  bind_str(check_stmt, 1, id)
  if step_once(check_stmt) && col_int(check_stmt, 0) > 0 {
    raise @plugin_kit.Conflict(
      "VEHICLE_HAS_ACTIVE_TRIPS",
      "该车辆仍有待审批、已派车或出车中的派车单，请先处理或将车辆置为停用",
    )
  }
  self.with_immediate_tx(fn() {
    let s1 = prepare_stmt(self.conn, "DELETE FROM cost_records WHERE vehicle_id = ?")
    defer finish_stmt(s1)
    bind_str(s1, 1, id)
    let _ = step_once(s1)

    let s2 = prepare_stmt(self.conn, "DELETE FROM trip_requests WHERE vehicle_id = ?")
    defer finish_stmt(s2)
    bind_str(s2, 1, id)
    let _ = step_once(s2)

    let s3 = prepare_stmt(self.conn, "DELETE FROM vehicles WHERE id = ?")
    defer finish_stmt(s3)
    bind_str(s3, 1, id)
    let _ = step_once(s3)
  })
}

// =============================================================================
// Trip Requests + Strict Conflict Lock (BEGIN IMMEDIATE) + Checkout / Return
// =============================================================================

///|
const TRIP_JOIN_SELECT : String = "SELECT t.id, t.request_no, t.vehicle_id, v.plate_no, v.brand, v.model, v.vehicle_type, v.status, v.current_odometer, t.applicant_id, t.applicant_name, t.applicant_avatar, t.department, t.start_at, t.end_at, t.origin, t.destination, t.purpose, t.passengers, t.need_driver, t.driver_name, t.project_id, t.project_name, t.status, t.approver_id, t.approver_name, t.approval_note, t.approved_at, t.checkout_at, t.checkout_by, t.start_odometer, t.checkout_note, t.return_at, t.return_by, t.end_odometer, t.trip_distance_km, t.parking_fee, t.toll_fee, t.fuel_fee, t.vehicle_condition, t.return_note, t.created_at, t.updated_at FROM trip_requests t JOIN vehicles v ON v.id = t.vehicle_id"

///|
fn read_trip_row(stmt : @sqlite3.Statement) -> TripRequest {
  {
    id: col_str(stmt, 0),
    request_no: col_str(stmt, 1),
    vehicle_id: col_str(stmt, 2),
    plate_no: col_str(stmt, 3),
    vehicle_brand: col_str(stmt, 4),
    vehicle_model: col_str(stmt, 5),
    vehicle_type: col_str(stmt, 6),
    vehicle_status: col_str(stmt, 7),
    vehicle_current_odometer: col_int(stmt, 8),
    applicant_id: col_int(stmt, 9),
    applicant_name: col_str(stmt, 10),
    applicant_avatar: col_str(stmt, 11),
    department: col_str(stmt, 12),
    start_at: col_int64(stmt, 13),
    end_at: col_int64(stmt, 14),
    origin: col_str(stmt, 15),
    destination: col_str(stmt, 16),
    purpose: col_str(stmt, 17),
    passengers: col_int(stmt, 18),
    need_driver: col_int(stmt, 19) != 0,
    driver_name: col_str(stmt, 20),
    project_id: col_int(stmt, 21),
    project_name: col_str(stmt, 22),
    status: col_str(stmt, 23),
    approver_id: col_int(stmt, 24),
    approver_name: col_str(stmt, 25),
    approval_note: col_str(stmt, 26),
    approved_at: col_int64(stmt, 27),
    checkout_at: col_int64(stmt, 28),
    checkout_by: col_int(stmt, 29),
    start_odometer: col_int(stmt, 30),
    checkout_note: col_str(stmt, 31),
    return_at: col_int64(stmt, 32),
    return_by: col_int(stmt, 33),
    end_odometer: col_int(stmt, 34),
    trip_distance_km: col_int(stmt, 35),
    parking_fee: col_double(stmt, 36),
    toll_fee: col_double(stmt, 37),
    fuel_fee: col_double(stmt, 38),
    vehicle_condition: col_str(stmt, 39),
    return_note: col_str(stmt, 40),
    created_at: col_int64(stmt, 41),
    updated_at: col_int64(stmt, 42),
  }
}

///|
pub fn Store::get_trip(
  self : Store,
  id : String,
) -> TripRequest? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "\{TRIP_JOIN_SELECT} WHERE t.id = ?")
  defer finish_stmt(stmt)
  bind_str(stmt, 1, id)
  if step_once(stmt) {
    Some(read_trip_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_trips(
  self : Store,
  status_filter~ : String = "all",
  vehicle_id~ : String = "",
  applicant_id~ : Int32 = 0,
  from_ms~ : Int64 = 0L,
  to_ms~ : Int64 = 0L,
  keyword~ : String = "",
) -> Array[TripRequest] raise @plugin_kit.ApiFail {
  let conds : Array[String] = []
  let str_params : Array[String] = []
  let int_params : Array[(Int32, Int64)] = [] // (kind: 0=int, 1=int64, val)

  // Build simple dynamic SQL with ordered binds
  let binds : Array[@sqlite3.Value] = []
  if status_filter != "" && status_filter != "all" {
    conds.push("t.status = ?")
    binds.push(@sqlite3.Text(status_filter))
  }
  if vehicle_id != "" && vehicle_id != "all" {
    conds.push("t.vehicle_id = ?")
    binds.push(@sqlite3.Text(vehicle_id))
  }
  if applicant_id > 0 {
    conds.push("t.applicant_id = ?")
    binds.push(@sqlite3.Integer(applicant_id.to_int64()))
  }
  if from_ms > 0L && to_ms > 0L {
    conds.push("t.end_at > ? AND t.start_at < ?")
    binds.push(@sqlite3.Integer(from_ms))
    binds.push(@sqlite3.Integer(to_ms))
  } else if from_ms > 0L {
    conds.push("t.end_at >= ?")
    binds.push(@sqlite3.Integer(from_ms))
  } else if to_ms > 0L {
    conds.push("t.start_at <= ?")
    binds.push(@sqlite3.Integer(to_ms))
  }
  let kw = keyword.trim().to_owned()
  if kw != "" {
    let pat = "%\{kw}%"
    conds.push(
      "(t.request_no LIKE ? OR t.applicant_name LIKE ? OR t.destination LIKE ? OR t.purpose LIKE ? OR v.plate_no LIKE ? OR v.brand LIKE ? OR v.model LIKE ?)",
    )
    for _ in 0..<7 {
      binds.push(@sqlite3.Text(pat))
    }
  }
  ignore(str_params)
  ignore(int_params)

  let where_clause = if conds.length() > 0 {
    " WHERE " + conds.join(" AND ")
  } else {
    ""
  }
  let sql = "\{TRIP_JOIN_SELECT}\{where_clause} ORDER BY CASE t.status WHEN 'pending' THEN 1 WHEN 'in_use' THEN 2 WHEN 'approved' THEN 3 WHEN 'returned' THEN 4 ELSE 5 END, t.start_at DESC"
  let stmt = prepare_stmt(self.conn, sql)
  defer finish_stmt(stmt)
  for i, val in binds {
    stmt.bind(index=(i + 1).to_int(), val) catch { _ => () }
  }
  let out : Array[TripRequest] = []
  while step_once(stmt) {
    out.push(read_trip_row(stmt))
  }
  out
}

///|
fn Store::assert_vehicle_bookable_and_no_conflict(
  self : Store,
  vehicle_id : String,
  start_at : Int64,
  end_at : Int64,
  exclude_trip_id~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  if end_at <= start_at {
    raise @plugin_kit.BadRequest(
      "INVALID_TIME_RANGE",
      "还车时间必须晚于出车时间",
    )
  }
  let v = match self.get_vehicle(vehicle_id) {
    Some(v) => v
    None => raise @plugin_kit.NotFound("所选车辆不存在")
  }
  if v.status == "maintenance" || v.status == "retired" {
    let reason = if v.status == "maintenance" { "维修中" } else { "已停用" }
    raise @plugin_kit.Conflict(
      "VEHICLE_UNAVAILABLE",
      "车辆 \{v.plate_no} 当前处于\{reason}状态，禁止预约或派车",
    )
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT request_no, applicant_name, start_at, end_at FROM trip_requests WHERE vehicle_id = ? AND id != ? AND status IN ('approved', 'in_use') AND start_at < ? AND end_at > ? ORDER BY start_at ASC LIMIT 1",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, vehicle_id)
  bind_str(stmt, 2, exclude_trip_id)
  bind_int64(stmt, 3, end_at)
  bind_int64(stmt, 4, start_at)
  if step_once(stmt) {
    let c_no = col_str(stmt, 0)
    let c_user = col_str(stmt, 1)
    let c_start = format_datetime_cn(col_int64(stmt, 2))
    let c_end = format_datetime_cn(col_int64(stmt, 3))
    raise @plugin_kit.Conflict(
      "VEHICLE_CONFLICT",
      "车辆 \{v.plate_no} 在该时段与派车单 \{c_no}（用车人：\{c_user}，\{c_start} ~ \{c_end}）时间冲突",
    )
  }
}

///|
fn Store::next_request_no(self : Store, now : Int64) -> String raise @plugin_kit.ApiFail {
  let ymd = format_date_cn(now)
  let ym = if ymd.length() >= 7 {
    ymd[:4].to_owned() + ymd[5:7].to_owned()
  } else {
    "202612"
  }
  let prefix = "FL-\{ym}-"
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM trip_requests WHERE request_no LIKE ?",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, "\{prefix}%")
  let mut seq : Int32 = 1
  if step_once(stmt) {
    seq = col_int(stmt, 0) + 1
  }
  let mut candidate = ""
  for attempt in 0..<50 {
    let n = seq + attempt
    let padded = if n < 10 {
      "000\{n}"
    } else if n < 100 {
      "00\{n}"
    } else if n < 1000 {
      "0\{n}"
    } else {
      "\{n}"
    }
    candidate = "\{prefix}\{padded}"
    let chk = prepare_stmt(
      self.conn,
      "SELECT 1 FROM trip_requests WHERE request_no = ? LIMIT 1",
    )
    defer finish_stmt(chk)
    bind_str(chk, 1, candidate)
    if !step_once(chk) {
      return candidate
    }
  }
  "\{prefix}\{now}"
}

///|
pub fn Store::create_trip(
  self : Store,
  id : String,
  vehicle_id : String,
  applicant : AuthUser,
  department : String,
  start_at : Int64,
  end_at : Int64,
  origin : String,
  destination : String,
  purpose : String,
  passengers : Int32,
  need_driver : Bool,
  driver_name : String,
  project_id : Int32,
  project_name : String,
) -> TripRequest raise @plugin_kit.ApiFail {
  if origin.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_ORIGIN", "请填写出发地")
  }
  if destination.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_DESTINATION", "请填写目的地")
  }
  if purpose.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_PURPOSE", "请填写用车事由")
  }
  let now = @plugin_kit.now_ms()
  self.with_immediate_tx(fn() {
    self.assert_vehicle_bookable_and_no_conflict(vehicle_id, start_at, end_at)
    let req_no = self.next_request_no(now)
    let resolved_driver = if driver_name.trim().to_owned() != "" {
      driver_name.trim().to_owned()
    } else if need_driver {
      ""
    } else {
      applicant.nickname
    }
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO trip_requests (id, request_no, vehicle_id, applicant_id, applicant_name, applicant_avatar, department, start_at, end_at, origin, destination, purpose, passengers, need_driver, driver_name, project_id, project_name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
    )
    defer finish_stmt(stmt)
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, req_no)
    bind_str(stmt, 3, vehicle_id)
    bind_int(stmt, 4, applicant.userid)
    bind_str(stmt, 5, applicant.nickname)
    bind_str(stmt, 6, applicant.avatar)
    bind_str(stmt, 7, department.trim().to_owned())
    bind_int64(stmt, 8, start_at)
    bind_int64(stmt, 9, end_at)
    bind_str(stmt, 10, origin.trim().to_owned())
    bind_str(stmt, 11, destination.trim().to_owned())
    bind_str(stmt, 12, purpose.trim().to_owned())
    bind_int(stmt, 13, if passengers < 1 { 1 } else { passengers })
    bind_int(stmt, 14, if need_driver { 1 } else { 0 })
    bind_str(stmt, 15, resolved_driver)
    bind_int(stmt, 16, if project_id > 0 { project_id } else { 0 })
    bind_str(stmt, 17, project_name.trim().to_owned())
    bind_int64(stmt, 18, now)
    bind_int64(stmt, 19, now)
    let _ = step_once(stmt)
  })
  self.get_trip(id).unwrap()
}

///|
pub fn Store::approve_trip(
  self : Store,
  trip_id : String,
  approver : AuthUser,
  reassign_vehicle_id~ : String = "",
  driver_name~ : String = "",
  approval_note~ : String = "",
) -> TripRequest raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  self.with_immediate_tx(fn() {
    let trip = match self.get_trip(trip_id) {
      Some(t) => t
      None => raise @plugin_kit.NotFound("派车单不存在")
    }
    if trip.status != "pending" && trip.status != "approved" {
      raise @plugin_kit.BadRequest(
        "INVALID_STATUS",
        "仅待审批或已派车状态的单据可审批/改派",
      )
    }
    let target_vid = if reassign_vehicle_id.trim().to_owned() != "" {
      reassign_vehicle_id.trim().to_owned()
    } else {
      trip.vehicle_id
    }
    self.assert_vehicle_bookable_and_no_conflict(
      target_vid,
      trip.start_at,
      trip.end_at,
      exclude_trip_id=trip_id,
    )
    let resolved_driver = if driver_name.trim().to_owned() != "" {
      driver_name.trim().to_owned()
    } else {
      trip.driver_name
    }
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE trip_requests SET vehicle_id=?, driver_name=?, status='approved', approver_id=?, approver_name=?, approval_note=?, approved_at=?, updated_at=? WHERE id=?",
    )
    defer finish_stmt(stmt)
    bind_str(stmt, 1, target_vid)
    bind_str(stmt, 2, resolved_driver)
    bind_int(stmt, 3, approver.userid)
    bind_str(stmt, 4, approver.nickname)
    bind_str(stmt, 5, approval_note.trim().to_owned())
    bind_int64(stmt, 6, now)
    bind_int64(stmt, 7, now)
    bind_str(stmt, 8, trip_id)
    let _ = step_once(stmt)
  })
  self.get_trip(trip_id).unwrap()
}

///|
pub fn Store::reject_trip(
  self : Store,
  trip_id : String,
  approver : AuthUser,
  approval_note : String,
) -> TripRequest raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  self.with_immediate_tx(fn() {
    let trip = match self.get_trip(trip_id) {
      Some(t) => t
      None => raise @plugin_kit.NotFound("派车单不存在")
    }
    if trip.status != "pending" && trip.status != "approved" {
      raise @plugin_kit.BadRequest("INVALID_STATUS", "当前状态不可驳回")
    }
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE trip_requests SET status='rejected', approver_id=?, approver_name=?, approval_note=?, approved_at=?, updated_at=? WHERE id=?",
    )
    defer finish_stmt(stmt)
    bind_int(stmt, 1, approver.userid)
    bind_str(stmt, 2, approver.nickname)
    bind_str(stmt, 3, approval_note.trim().to_owned())
    bind_int64(stmt, 4, now)
    bind_int64(stmt, 5, now)
    bind_str(stmt, 6, trip_id)
    let _ = step_once(stmt)
  })
  self.get_trip(trip_id).unwrap()
}

///|
pub fn Store::cancel_trip(
  self : Store,
  trip_id : String,
  actor : AuthUser,
) -> TripRequest raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  self.with_immediate_tx(fn() {
    let trip = match self.get_trip(trip_id) {
      Some(t) => t
      None => raise @plugin_kit.NotFound("派车单不存在")
    }
    if !actor.is_admin && trip.applicant_id != actor.userid {
      raise @plugin_kit.Forbidden("无权取消他人的用车申请")
    }
    if trip.status != "pending" && trip.status != "approved" {
      raise @plugin_kit.BadRequest("INVALID_STATUS", "仅待审批或已派车待出车状态可取消")
    }
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE trip_requests SET status='cancelled', updated_at=? WHERE id=?",
    )
    defer finish_stmt(stmt)
    bind_int64(stmt, 1, now)
    bind_str(stmt, 2, trip_id)
    let _ = step_once(stmt)
  })
  self.get_trip(trip_id).unwrap()
}

///|
pub fn Store::checkout_trip(
  self : Store,
  trip_id : String,
  actor : AuthUser,
  start_odometer : Int32?,
  checkout_note : String,
) -> TripRequest raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  self.with_immediate_tx(fn() {
    let trip = match self.get_trip(trip_id) {
      Some(t) => t
      None => raise @plugin_kit.NotFound("派车单不存在")
    }
    if !actor.is_admin && trip.applicant_id != actor.userid {
      raise @plugin_kit.Forbidden("仅申请人或车队管理员可办理出车领钥匙")
    }
    if trip.status != "approved" {
      raise @plugin_kit.BadRequest("INVALID_STATUS", "仅已派车单据可办理出车领钥匙")
    }
    let v = match self.get_vehicle(trip.vehicle_id) {
      Some(v) => v
      None => raise @plugin_kit.NotFound("关联车辆不存在")
    }
    if v.status == "maintenance" || v.status == "retired" {
      raise @plugin_kit.Conflict(
        "VEHICLE_UNAVAILABLE",
        "车辆 \{v.plate_no} 当前不可出车",
      )
    }
    let odo = match start_odometer {
      Some(val) if val >= 0 => val
      Some(_) =>
        raise @plugin_kit.BadRequest("INVALID_ODOMETER", "起始里程不能为负数")
      None => v.current_odometer
    }
    let s1 = prepare_stmt(
      self.conn,
      "UPDATE trip_requests SET status='in_use', checkout_at=?, checkout_by=?, start_odometer=?, checkout_note=?, updated_at=? WHERE id=?",
    )
    defer finish_stmt(s1)
    bind_int64(s1, 1, now)
    bind_int(s1, 2, actor.userid)
    bind_int(s1, 3, odo)
    bind_str(s1, 4, checkout_note.trim().to_owned())
    bind_int64(s1, 5, now)
    bind_str(s1, 6, trip_id)
    let _ = step_once(s1)

    let next_v_odo = if odo > v.current_odometer { odo } else { v.current_odometer }
    let s2 = prepare_stmt(
      self.conn,
      "UPDATE vehicles SET status='in_use', current_odometer=?, updated_at=? WHERE id=?",
    )
    defer finish_stmt(s2)
    bind_int(s2, 1, next_v_odo)
    bind_int64(s2, 2, now)
    bind_str(s2, 3, v.id)
    let _ = step_once(s2)
  })
  self.get_trip(trip_id).unwrap()
}

///|
pub fn Store::return_trip(
  self : Store,
  trip_id : String,
  actor : AuthUser,
  end_odometer : Int32,
  parking_fee : Double,
  toll_fee : Double,
  fuel_fee : Double,
  vehicle_condition : String,
  return_note : String,
) -> TripRequest raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let cond = normalize_vehicle_condition(vehicle_condition)
  if parking_fee < 0.0 || toll_fee < 0.0 || fuel_fee < 0.0 {
    raise @plugin_kit.BadRequest("INVALID_FEE", "停车/过路/油电费用不能为负数")
  }
  self.with_immediate_tx(fn() {
    let trip = match self.get_trip(trip_id) {
      Some(t) => t
      None => raise @plugin_kit.NotFound("派车单不存在")
    }
    if !actor.is_admin && trip.applicant_id != actor.userid {
      raise @plugin_kit.Forbidden("仅申请人或车队管理员可办理还车登记")
    }
    if trip.status != "in_use" {
      raise @plugin_kit.BadRequest("INVALID_STATUS", "仅出车中单据可办理归还登记")
    }
    if end_odometer < trip.start_odometer {
      raise @plugin_kit.BadRequest(
        "INVALID_ODOMETER",
        "结束里程（\{end_odometer} km）不得小于起始里程（\{trip.start_odometer} km）",
      )
    }
    let distance_km = end_odometer - trip.start_odometer

    let s1 = prepare_stmt(
      self.conn,
      "UPDATE trip_requests SET status='returned', return_at=?, return_by=?, end_odometer=?, trip_distance_km=?, parking_fee=?, toll_fee=?, fuel_fee=?, vehicle_condition=?, return_note=?, updated_at=? WHERE id=?",
    )
    defer finish_stmt(s1)
    bind_int64(s1, 1, now)
    bind_int(s1, 2, actor.userid)
    bind_int(s1, 3, end_odometer)
    bind_int(s1, 4, distance_km)
    bind_double(s1, 5, round2(parking_fee))
    bind_double(s1, 6, round2(toll_fee))
    bind_double(s1, 7, round2(fuel_fee))
    bind_str(s1, 8, cond)
    bind_str(s1, 9, return_note.trim().to_owned())
    bind_int64(s1, 10, now)
    bind_str(s1, 11, trip_id)
    let _ = step_once(s1)

    // Determine next vehicle status & odometer
    let other_active = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM trip_requests WHERE vehicle_id = ? AND id != ? AND status = 'in_use'",
    )
    defer finish_stmt(other_active)
    bind_str(other_active, 1, trip.vehicle_id)
    bind_str(other_active, 2, trip_id)
    let still_in_use = step_once(other_active) && col_int(other_active, 0) > 0

    let next_v_status = if cond == "damaged" {
      "maintenance"
    } else if still_in_use {
      "in_use"
    } else {
      "available"
    }
    let next_v_odo = if end_odometer > trip.vehicle_current_odometer {
      end_odometer
    } else {
      trip.vehicle_current_odometer
    }
    let s2 = prepare_stmt(
      self.conn,
      "UPDATE vehicles SET status=?, current_odometer=?, updated_at=? WHERE id=?",
    )
    defer finish_stmt(s2)
    bind_str(s2, 1, next_v_status)
    bind_int(s2, 2, next_v_odo)
    bind_int64(s2, 3, now)
    bind_str(s2, 4, trip.vehicle_id)
    let _ = step_once(s2)
  })
  self.get_trip(trip_id).unwrap()
}

// =============================================================================
// Trip Attachments (Checkout / Return Photo Evidence)
// =============================================================================

///|
fn read_attachment_row(stmt : @sqlite3.Statement) -> TripAttachment {
  {
    id: col_str(stmt, 0),
    trip_id: col_str(stmt, 1),
    stage: col_str(stmt, 2),
    filename: col_str(stmt, 3),
    mime: col_str(stmt, 4),
    size_bytes: col_int(stmt, 5),
    stored_path: col_str(stmt, 6),
    uploaded_by: col_int(stmt, 7),
    created_at: col_int64(stmt, 8),
  }
}

///|
pub fn Store::insert_attachment(
  self : Store,
  att : TripAttachment,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO trip_attachments (id, trip_id, stage, filename, mime, size_bytes, stored_path, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, att.id)
  bind_str(stmt, 2, att.trip_id)
  bind_str(stmt, 3, att.stage)
  bind_str(stmt, 4, att.filename)
  bind_str(stmt, 5, att.mime)
  bind_int(stmt, 6, att.size_bytes)
  bind_str(stmt, 7, att.stored_path)
  bind_int(stmt, 8, att.uploaded_by)
  bind_int64(stmt, 9, att.created_at)
  let _ = step_once(stmt)
}

///|
pub fn Store::list_attachments(
  self : Store,
  trip_id : String,
) -> Array[TripAttachment] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, trip_id, stage, filename, mime, size_bytes, stored_path, uploaded_by, created_at FROM trip_attachments WHERE trip_id = ? ORDER BY created_at ASC",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, trip_id)
  let out : Array[TripAttachment] = []
  while step_once(stmt) {
    out.push(read_attachment_row(stmt))
  }
  out
}

///|
pub fn Store::get_attachment(
  self : Store,
  id : String,
) -> TripAttachment? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, trip_id, stage, filename, mime, size_bytes, stored_path, uploaded_by, created_at FROM trip_attachments WHERE id = ?",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, id)
  if step_once(stmt) {
    Some(read_attachment_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::delete_attachment(
  self : Store,
  id : String,
) -> TripAttachment? raise @plugin_kit.ApiFail {
  let found = self.get_attachment(id)
  match found {
    None => None
    Some(att) => {
      let stmt = prepare_stmt(
        self.conn,
        "DELETE FROM trip_attachments WHERE id = ?",
      )
      defer finish_stmt(stmt)
      bind_str(stmt, 1, id)
      let _ = step_once(stmt)
      Some(att)
    }
  }
}

// =============================================================================
// Cost Records (Fuel, Charge, Maintenance, Violation, Insurance) & Analytics
// =============================================================================

///|
const COST_JOIN_SELECT : String = "SELECT c.id, c.vehicle_id, v.plate_no, v.brand, v.model, c.record_type, c.record_date, c.amount, c.odometer, c.energy_qty, c.vendor, c.driver_id, c.driver_name, c.violation_points, c.trip_id, c.notes, c.created_by, c.created_by_name, c.created_at, c.updated_at FROM cost_records c JOIN vehicles v ON v.id = c.vehicle_id"

///|
fn read_cost_row(stmt : @sqlite3.Statement) -> CostRecord {
  {
    id: col_str(stmt, 0),
    vehicle_id: col_str(stmt, 1),
    plate_no: col_str(stmt, 2),
    vehicle_brand: col_str(stmt, 3),
    vehicle_model: col_str(stmt, 4),
    record_type: col_str(stmt, 5),
    record_date: col_str(stmt, 6),
    amount: col_double(stmt, 7),
    odometer: col_int(stmt, 8),
    energy_qty: col_double(stmt, 9),
    vendor: col_str(stmt, 10),
    driver_id: col_int(stmt, 11),
    driver_name: col_str(stmt, 12),
    violation_points: col_int(stmt, 13),
    trip_id: col_str(stmt, 14),
    notes: col_str(stmt, 15),
    created_by: col_int(stmt, 16),
    created_by_name: col_str(stmt, 17),
    created_at: col_int64(stmt, 18),
    updated_at: col_int64(stmt, 19),
  }
}

///|
pub fn Store::get_cost_record(
  self : Store,
  id : String,
) -> CostRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "\{COST_JOIN_SELECT} WHERE c.id = ?")
  defer finish_stmt(stmt)
  bind_str(stmt, 1, id)
  if step_once(stmt) {
    Some(read_cost_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_cost_records(
  self : Store,
  month~ : String = "",
  vehicle_id~ : String = "",
  record_type~ : String = "all",
) -> Array[CostRecord] raise @plugin_kit.ApiFail {
  let conds : Array[String] = []
  let binds : Array[@sqlite3.Value] = []
  if month.trim().to_owned() != "" && month != "all" {
    conds.push("c.record_date LIKE ?")
    binds.push(@sqlite3.Text("\{month.trim().to_owned()}%"))
  }
  if vehicle_id != "" && vehicle_id != "all" {
    conds.push("c.vehicle_id = ?")
    binds.push(@sqlite3.Text(vehicle_id))
  }
  if record_type != "" && record_type != "all" {
    conds.push("c.record_type = ?")
    binds.push(@sqlite3.Text(record_type))
  }
  let where_clause = if conds.length() > 0 {
    " WHERE " + conds.join(" AND ")
  } else {
    ""
  }
  let stmt = prepare_stmt(
    self.conn,
    "\{COST_JOIN_SELECT}\{where_clause} ORDER BY c.record_date DESC, c.created_at DESC",
  )
  defer finish_stmt(stmt)
  for i, v in binds {
    stmt.bind(index=(i + 1).to_int(), v) catch { _ => () }
  }
  let out : Array[CostRecord] = []
  while step_once(stmt) {
    out.push(read_cost_row(stmt))
  }
  out
}

///|
pub fn Store::create_cost_record(
  self : Store,
  id : String,
  vehicle_id : String,
  record_type : String,
  record_date : String,
  amount : Double,
  odometer : Int32,
  energy_qty : Double,
  vendor : String,
  driver_id : Int32,
  driver_name : String,
  violation_points : Int32,
  trip_id : String,
  notes : String,
  actor : AuthUser,
) -> CostRecord raise @plugin_kit.ApiFail {
  let v = match self.get_vehicle(vehicle_id) {
    Some(v) => v
    None => raise @plugin_kit.NotFound("所选车辆不存在")
  }
  if record_date.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_DATE", "请选择费用发生日期")
  }
  if amount < 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "费用金额不能为负数")
  }
  let now = @plugin_kit.now_ms()
  self.with_immediate_tx(fn() {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO cost_records (id, vehicle_id, record_type, record_date, amount, odometer, energy_qty, vendor, driver_id, driver_name, violation_points, trip_id, notes, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    defer finish_stmt(stmt)
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, vehicle_id)
    bind_str(stmt, 3, normalize_cost_type(record_type))
    bind_str(stmt, 4, record_date.trim().to_owned())
    bind_double(stmt, 5, round2(amount))
    bind_int(stmt, 6, if odometer > 0 { odometer } else { 0 })
    bind_double(stmt, 7, if energy_qty > 0.0 { round2(energy_qty) } else { 0.0 })
    bind_str(stmt, 8, vendor.trim().to_owned())
    bind_int(stmt, 9, if driver_id > 0 { driver_id } else { 0 })
    bind_str(stmt, 10, driver_name.trim().to_owned())
    bind_int(stmt, 11, if violation_points > 0 { violation_points } else { 0 })
    bind_str(stmt, 12, trip_id.trim().to_owned())
    bind_str(stmt, 13, notes.trim().to_owned())
    bind_int(stmt, 14, actor.userid)
    bind_str(stmt, 15, actor.nickname)
    bind_int64(stmt, 16, now)
    bind_int64(stmt, 17, now)
    let _ = step_once(stmt)

    // Update vehicle current_odometer if record odometer is newer
    if odometer > v.current_odometer {
      let u = prepare_stmt(
        self.conn,
        "UPDATE vehicles SET current_odometer=?, updated_at=? WHERE id=?",
      )
      defer finish_stmt(u)
      bind_int(u, 1, odometer)
      bind_int64(u, 2, now)
      bind_str(u, 3, v.id)
      let _ = step_once(u)
    }
  })
  self.get_cost_record(id).unwrap()
}

///|
pub fn Store::update_cost_record(
  self : Store,
  id : String,
  vehicle_id : String,
  record_type : String,
  record_date : String,
  amount : Double,
  odometer : Int32,
  energy_qty : Double,
  vendor : String,
  driver_id : Int32,
  driver_name : String,
  violation_points : Int32,
  notes : String,
) -> CostRecord raise @plugin_kit.ApiFail {
  let _ = match self.get_cost_record(id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("费用记录不存在")
  }
  let _ = match self.get_vehicle(vehicle_id) {
    Some(v) => v
    None => raise @plugin_kit.NotFound("所选车辆不存在")
  }
  if amount < 0.0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "费用金额不能为负数")
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE cost_records SET vehicle_id=?, record_type=?, record_date=?, amount=?, odometer=?, energy_qty=?, vendor=?, driver_id=?, driver_name=?, violation_points=?, notes=?, updated_at=? WHERE id=?",
  )
  defer finish_stmt(stmt)
  bind_str(stmt, 1, vehicle_id)
  bind_str(stmt, 2, normalize_cost_type(record_type))
  bind_str(stmt, 3, record_date.trim().to_owned())
  bind_double(stmt, 4, round2(amount))
  bind_int(stmt, 5, if odometer > 0 { odometer } else { 0 })
  bind_double(stmt, 6, if energy_qty > 0.0 { round2(energy_qty) } else { 0.0 })
  bind_str(stmt, 7, vendor.trim().to_owned())
  bind_int(stmt, 8, if driver_id > 0 { driver_id } else { 0 })
  bind_str(stmt, 9, driver_name.trim().to_owned())
  bind_int(stmt, 10, if violation_points > 0 { violation_points } else { 0 })
  bind_str(stmt, 11, notes.trim().to_owned())
  bind_int64(stmt, 12, now)
  bind_str(stmt, 13, id)
  let _ = step_once(stmt)
  self.get_cost_record(id).unwrap()
}

///|
pub fn Store::delete_cost_record(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let _ = match self.get_cost_record(id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("费用记录不存在")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM cost_records WHERE id = ?")
  defer finish_stmt(stmt)
  bind_str(stmt, 1, id)
  let _ = step_once(stmt)
}

///|
/// Compute per-vehicle monthly total operating cost and cost per 100 km.
/// `month` is "YYYY-MM" (or empty/"all" for all time).
pub fn Store::compute_vehicle_monthly_costs(
  self : Store,
  month : String,
) -> Array[VehicleMonthlyCost] raise @plugin_kit.ApiFail {
  let m = month.trim().to_owned()
  let vehicles = self.list_vehicles()
  let costs = self.list_cost_records(month=m)
  let all_trips = self.list_trips(status_filter="returned")

  let out : Array[VehicleMonthlyCost] = []
  for v in vehicles {
    let mut fuel_cost = 0.0
    let mut maintenance_cost = 0.0
    let mut violation_cost = 0.0
    let mut other_cost = 0.0
    let mut violation_points : Int32 = 0

    for c in costs {
      if c.vehicle_id != v.id {
        continue
      }
      match c.record_type {
        "fuel" | "charge" => fuel_cost = fuel_cost + c.amount
        "maintenance" => maintenance_cost = maintenance_cost + c.amount
        "violation" => {
          violation_cost = violation_cost + c.amount
          violation_points = violation_points + c.violation_points
        }
        _ => other_cost = other_cost + c.amount
      }
    }

    let mut trip_count : Int32 = 0
    let mut total_distance_km : Int32 = 0
    let mut trip_fees_cost = 0.0
    for t in all_trips {
      if t.vehicle_id != v.id {
        continue
      }
      if m != "" && m != "all" {
        let ref_ms = if t.return_at > 0L { t.return_at } else { t.start_at }
        if format_month_cn(ref_ms) != m {
          continue
        }
      }
      trip_count = trip_count + 1
      total_distance_km = total_distance_km + t.trip_distance_km
      trip_fees_cost = trip_fees_cost + t.parking_fee + t.toll_fee + t.fuel_fee
    }

    let total_cost = round2(
      fuel_cost + maintenance_cost + violation_cost + other_cost + trip_fees_cost,
    )
    let cost_per_100km = calc_cost_per_100km(total_cost, total_distance_km)

    out.push({
      vehicle_id: v.id,
      plate_no: v.plate_no,
      vehicle_label: v.label(),
      vehicle_type: v.vehicle_type,
      fuel_type: v.fuel_type,
      current_odometer: v.current_odometer,
      month: if m == "" { "all" } else { m },
      trip_count,
      total_distance_km,
      fuel_cost: round2(fuel_cost),
      maintenance_cost: round2(maintenance_cost),
      violation_cost: round2(violation_cost),
      other_cost: round2(other_cost),
      trip_fees_cost: round2(trip_fees_cost),
      total_cost,
      cost_per_100km,
      violation_points,
    })
  }
  out
}

// =============================================================================
// Alerts, KPI, and Badge Counts
// =============================================================================

///|
/// Returns (all_alerts, unique_alerted_vehicle_count).
pub fn Store::list_all_alerts(
  self : Store,
  now_ms : Int64,
) -> (Array[VehicleAlert], Int32) raise @plugin_kit.ApiFail {
  let settings = self.get_settings(0)
  let vehicles = self.list_vehicles()
  let all : Array[VehicleAlert] = []
  let mut alerted_vehicles : Int32 = 0
  for v in vehicles {
    let va = compute_vehicle_alerts(
      v,
      now_ms,
      days_before=settings.alert_days_before,
      km_before=settings.alert_km_before,
    )
    if va.length() > 0 {
      alerted_vehicles = alerted_vehicles + 1
      for item in va {
        all.push(item)
      }
    }
  }
  (all, alerted_vehicles)
}

///|
pub fn Store::compute_kpi(
  self : Store,
  now_ms : Int64,
) -> DashboardKpi raise @plugin_kit.ApiFail {
  let vehicles = self.list_vehicles()
  let mut avail : Int32 = 0
  for v in vehicles {
    if v.status == "available" {
      avail = avail + 1
    }
  }
  let (alerts, alert_vehicle_count) = self.list_all_alerts(now_ms)

  let today_ymd = format_date_cn(now_ms)
  let today_start = match parse_ymd_ms(today_ymd) {
    Some(ms) => ms - 8L * 3_600_000L
    None => now_ms
  }
  let today_end = today_start + 86_400_000L

  let trips = self.list_trips()
  let mut pending_cnt : Int32 = 0
  let mut in_use_cnt : Int32 = 0
  let mut today_sched_cnt : Int32 = 0
  for t in trips {
    if t.status == "pending" {
      pending_cnt = pending_cnt + 1
    } else if t.status == "in_use" {
      in_use_cnt = in_use_cnt + 1
    }
    if (t.status == "approved" || t.status == "in_use") &&
      t.start_at < today_end &&
      t.end_at > today_start {
      today_sched_cnt = today_sched_cnt + 1
    }
  }

  let cur_month = format_month_cn(now_ms)
  let monthly = self.compute_vehicle_monthly_costs(cur_month)
  let mut month_cost = 0.0
  let mut month_km : Int32 = 0
  for m in monthly {
    month_cost = month_cost + m.total_cost
    month_km = month_km + m.total_distance_km
  }

  {
    pending_approval_count: pending_cnt,
    in_use_count: in_use_cnt,
    today_scheduled_count: today_sched_cnt,
    available_vehicles: avail,
    total_vehicles: vehicles.length(),
    alert_vehicle_count,
    alert_item_count: alerts.length(),
    month_total_cost: round2(month_cost),
    month_distance_km: month_km,
  }
}

///|
pub fn Store::get_badge_relevant_user_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT applicant_id FROM trip_requests WHERE applicant_id > 0",
  )
  defer finish_stmt(stmt)
  let out : Array[Int32] = []
  while step_once(stmt) {
    let uid = col_int(stmt, 0)
    if uid > 0 && !out.contains(uid) {
      out.push(uid)
    }
  }
  out
}

///|
pub fn Store::count_user_badge(
  self : Store,
  userid : Int32,
  is_admin : Bool,
  _alert_vehicle_count : Int32,
) -> Int32 raise @plugin_kit.ApiFail {
  if is_admin {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM trip_requests WHERE status = 'pending'",
    )
    defer finish_stmt(stmt)
    if step_once(stmt) { col_int(stmt, 0) } else { 0 }
  } else {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM trip_requests WHERE applicant_id = ? AND status = 'in_use'",
    )
    defer finish_stmt(stmt)
    bind_int(stmt, 1, userid)
    if step_once(stmt) { col_int(stmt, 0) } else { 0 }
  }
}
