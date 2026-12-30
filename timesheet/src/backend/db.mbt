///|
/// SQLite WAL persistence layer for DooTask Timesheet & Workload.
/// 100% schema-compatible with v0.3.1 `timesheet.db` for seamless in-place upgrades.
pub struct Store {
  conn : @sqlite3.Connection
  timezone : String
  weekly_capacity : Double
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
pub fn Store::open(
  db_path : String,
  timezone~ : String = DEFAULT_TIMEZONE,
  weekly_capacity~ : Double = 40.0,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL;\n" +
    "PRAGMA synchronous = NORMAL;\n" +
    "PRAGMA foreign_keys = ON;\n" +
    "PRAGMA busy_timeout = 5000;",
  )
  let cap = if weekly_capacity <= 0.0 || weekly_capacity > 168.0 {
    40.0
  } else {
    round1(weekly_capacity)
  }
  let store : Store = { conn, timezone, weekly_capacity: cap }
  store.migrate()
  if !skip_seed {
    store.seed_if_empty()
    store.seed_budgets_if_empty()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
pub fn Store::journal_mode(self : Store) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("PRAGMA journal_mode") catch {
    e => raise @plugin_kit.Internal("journal_mode: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("journal_mode step: \{@debug.to_string(e)}")
  }
  if has {
    stmt.column(index=0) catch { _ => "" }
  } else {
    ""
  }
}

///|
fn Store::last_changes(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT changes()") catch {
    e => raise @plugin_kit.Internal("changes: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("changes step: \{@debug.to_string(e)}")
  }
  if has {
    let n : Int64 = stmt.column(index=0) catch { _ => 0L }
    n.to_int()
  } else {
    0
  }
}

///|
fn Store::random_hex(
  self : Store,
  num_bytes : Int32,
) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT lower(hex(randomblob(?1)))") catch {
    e => raise @plugin_kit.Internal("random_hex: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, num_bytes.to_int64()) catch {
    e => raise @plugin_kit.Internal("random_hex bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("random_hex step: \{@debug.to_string(e)}")
  }
  if has {
    stmt.column(index=0) catch { _ => "000000000000" }
  } else {
    "000000000000"
  }
}

///|
fn Store::new_entry_id(self : Store) -> String raise @plugin_kit.ApiFail {
  let hex = self.random_hex(6)
  "te_\{hex}"
}

///|
fn Store::table_columns(
  self : Store,
  table : String,
) -> Map[String, Bool] raise @plugin_kit.ApiFail {
  let cols : Map[String, Bool] = Map([])
  let stmt = self.conn.prepare("PRAGMA table_info(\{table})") catch {
    e => raise @plugin_kit.Internal("table_info: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("table_info step: \{@debug.to_string(e)}")
  }) {
    let name : String = stmt.column(index=1) catch { _ => "" }
    if name != "" {
      cols[name] = true
    }
  }
  cols
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    "CREATE TABLE IF NOT EXISTS timesheets (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  userid INTEGER NOT NULL,\n" +
    "  user_name TEXT NOT NULL DEFAULT '',\n" +
    "  user_avatar TEXT NOT NULL DEFAULT '',\n" +
    "  week_start TEXT NOT NULL,\n" +
    "  status TEXT NOT NULL DEFAULT 'draft',\n" +
    "  submitted_at TEXT,\n" +
    "  reviewed_by INTEGER,\n" +
    "  reviewer_name TEXT,\n" +
    "  reviewed_at TEXT,\n" +
    "  reject_reason TEXT NOT NULL DEFAULT '',\n" +
    "  created_at TEXT NOT NULL,\n" +
    "  updated_at TEXT NOT NULL,\n" +
    "  UNIQUE(userid, week_start)\n" +
    ");\n" +
    "CREATE INDEX IF NOT EXISTS idx_timesheets_week_status ON timesheets(week_start, status);\n" +
    "CREATE INDEX IF NOT EXISTS idx_timesheets_status_updated ON timesheets(status, updated_at DESC);\n" +
    "CREATE TABLE IF NOT EXISTS time_entries (\n" +
    "  id TEXT PRIMARY KEY,\n" +
    "  timesheet_id TEXT NOT NULL REFERENCES timesheets(id) ON DELETE CASCADE,\n" +
    "  userid INTEGER NOT NULL,\n" +
    "  project_id INTEGER NOT NULL DEFAULT 0,\n" +
    "  project_name TEXT NOT NULL DEFAULT '',\n" +
    "  task_id INTEGER NOT NULL DEFAULT 0,\n" +
    "  task_name TEXT NOT NULL DEFAULT '',\n" +
    "  work_date TEXT NOT NULL,\n" +
    "  hours REAL NOT NULL DEFAULT 0,\n" +
    "  billable INTEGER NOT NULL DEFAULT 1,\n" +
    "  note TEXT NOT NULL DEFAULT '',\n" +
    "  created_at TEXT NOT NULL,\n" +
    "  updated_at TEXT NOT NULL\n" +
    ");\n" +
    "CREATE INDEX IF NOT EXISTS idx_entries_timesheet_date ON time_entries(timesheet_id, work_date);\n" +
    "CREATE INDEX IF NOT EXISTS idx_entries_date_project ON time_entries(work_date, project_id);\n" +
    "CREATE INDEX IF NOT EXISTS idx_entries_user_date ON time_entries(userid, work_date);\n" +
    "CREATE TABLE IF NOT EXISTS running_timers (\n" +
    "  userid INTEGER PRIMARY KEY,\n" +
    "  project_id INTEGER NOT NULL DEFAULT 0,\n" +
    "  project_name TEXT NOT NULL DEFAULT '',\n" +
    "  task_id INTEGER NOT NULL DEFAULT 0,\n" +
    "  task_name TEXT NOT NULL DEFAULT '',\n" +
    "  note TEXT NOT NULL DEFAULT '',\n" +
    "  billable INTEGER NOT NULL DEFAULT 1,\n" +
    "  started_at TEXT NOT NULL,\n" +
    "  updated_at TEXT NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS sys_settings (\n" +
    "  key TEXT PRIMARY KEY,\n" +
    "  value TEXT NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS project_budgets (\n" +
    "  project_id TEXT PRIMARY KEY,\n" +
    "  project_name TEXT NOT NULL,\n" +
    "  budget_hours REAL NOT NULL,\n" +
    "  cost_rate REAL NOT NULL DEFAULT 0,\n" +
    "  billable_rate REAL NOT NULL DEFAULT 0,\n" +
    "  alert_threshold_pct INTEGER NOT NULL DEFAULT 80,\n" +
    "  owner_user_id INTEGER,\n" +
    "  alert_warn_sent_at TEXT,\n" +
    "  alert_exceed_sent_at TEXT,\n" +
    "  updated_by INTEGER,\n" +
    "  updated_at TEXT NOT NULL\n" +
    ");\n" +
    "CREATE TABLE IF NOT EXISTS work_calendar_overrides (\n" +
    "  date TEXT PRIMARY KEY,\n" +
    "  kind TEXT NOT NULL,\n" +
    "  name TEXT NOT NULL DEFAULT '',\n" +
    "  hours REAL NOT NULL DEFAULT 0,\n" +
    "  created_by INTEGER,\n" +
    "  updated_at TEXT NOT NULL\n" +
    ");",
  )

  // Idempotent migration for v0.3.0+ columns on legacy timesheets tables
  let cols = self.table_columns("timesheets")
  if !cols.contains("approver_user_id") {
    exec_sql(
      self.conn,
      "ALTER TABLE timesheets ADD COLUMN approver_user_id INTEGER;",
    )
  }
  if !cols.contains("department_name") {
    exec_sql(
      self.conn,
      "ALTER TABLE timesheets ADD COLUMN department_name TEXT NOT NULL DEFAULT '';",
    )
  }
  exec_sql(
    self.conn,
    "CREATE INDEX IF NOT EXISTS idx_timesheets_approver_status ON timesheets(approver_user_id, status);",
  )
}

///|
fn Store::count_table(
  self : Store,
  table : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM \{table}") catch {
    e => raise @plugin_kit.Internal("count \{table}: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("count \{table} step: \{@debug.to_string(e)}")
  }
  if has {
    stmt.column(index=0) catch { _ => 0L }
  } else {
    0L
  }
}

///|
fn Store::insert_seed_sheet(
  self : Store,
  id : String,
  userid : Int32,
  user_name : String,
  week_start : String,
  status : String,
  submitted_at : String,
  reviewed_by : Int32,
  reviewer_name : String,
  reviewed_at : String,
  now_iso : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO timesheets (" +
    "id, userid, user_name, user_avatar, week_start, status, " +
    "submitted_at, reviewed_by, reviewer_name, reviewed_at, reject_reason, " +
    "created_at, updated_at" +
    ") VALUES (?1, ?2, ?3, '', ?4, ?5, NULLIF(?6, ''), NULLIF(?7, 0), NULLIF(?8, ''), NULLIF(?9, ''), '', ?10, ?11)",
  ) catch {
    e => raise @plugin_kit.Internal("seed sheet: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, userid.to_int64()) catch { _ => () }
  stmt.bind(index=3, user_name) catch { _ => () }
  stmt.bind(index=4, week_start) catch { _ => () }
  stmt.bind(index=5, status) catch { _ => () }
  stmt.bind(index=6, submitted_at) catch { _ => () }
  stmt.bind(index=7, reviewed_by.to_int64()) catch { _ => () }
  stmt.bind(index=8, reviewer_name) catch { _ => () }
  stmt.bind(index=9, reviewed_at) catch { _ => () }
  stmt.bind(index=10, now_iso) catch { _ => () }
  stmt.bind(index=11, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("seed sheet step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_seed_entry(
  self : Store,
  id : String,
  ts_id : String,
  userid : Int32,
  project_id : Int32,
  project_name : String,
  task_id : Int32,
  task_name : String,
  work_date : String,
  hours : Double,
  billable : Bool,
  note : String,
  now_iso : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO time_entries (" +
    "id, timesheet_id, userid, project_id, project_name, " +
    "task_id, task_name, work_date, hours, billable, note, " +
    "created_at, updated_at" +
    ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
  ) catch {
    e => raise @plugin_kit.Internal("seed entry: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, ts_id) catch { _ => () }
  stmt.bind(index=3, userid.to_int64()) catch { _ => () }
  stmt.bind(index=4, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=5, project_name) catch { _ => () }
  stmt.bind(index=6, task_id.to_int64()) catch { _ => () }
  stmt.bind(index=7, task_name) catch { _ => () }
  stmt.bind(index=8, work_date) catch { _ => () }
  stmt.bind(index=9, hours) catch { _ => () }
  stmt.bind(index=10, if billable { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=11, note) catch { _ => () }
  stmt.bind(index=12, now_iso) catch { _ => () }
  stmt.bind(index=13, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("seed entry step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("timesheets") > 0L {
    return
  }
  let now_iso = @plugin_kit.now_iso()
  let this_week = get_week_start(
    today_ymd(timezone=self.timezone),
    timezone=self.timezone,
  )
  let last_week = add_days_ymd(this_week, -7)
  let two_weeks_ago = add_days_ymd(this_week, -14)
  let three_weeks_ago = add_days_ymd(this_week, -21)

  let p1_name = "核心协作平台研发"
  let p2_name = "客户成功与定制交付"
  let mut seq : Int32 = 1

  let add_entry = (
    ts_id : String,
    uid : Int32,
    pid : Int32,
    pname : String,
    tid : Int32,
    tname : String,
    ws : String,
    day_off : Int32,
    hours : Double,
    billable : Bool,
    note : String,
  ) => {
    let eid = "te_seed_\{seq}"
    seq += 1
    self.insert_seed_entry(
      eid,
      ts_id,
      uid,
      pid,
      pname,
      tid,
      tname,
      add_days_ymd(ws, day_off),
      hours,
      billable,
      note,
      now_iso,
    )
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  errdefer (exec_sql(self.conn, "ROLLBACK;") catch { _ => () })
  // 1. Current week
    let ts1 = "ts_1_\{this_week}"
    self.insert_seed_sheet(ts1, 1, "演示管理员", this_week, "draft", "", 0, "", "", now_iso)
    add_entry(ts1, 1, 1001, p1_name, 5001, "工时模块架构与接口设计", this_week, 0, 6.0, true, "完成数据模型与 API 路由规范")
    add_entry(ts1, 1, 1001, p1_name, 5001, "工时模块架构与接口设计", this_week, 1, 5.5, true, "联调计时器与周网格保存")
    add_entry(ts1, 1, 1001, p1_name, 5001, "工时模块架构与接口设计", this_week, 2, 4.0, true, "优化移动端卡片录入体验")
    add_entry(ts1, 1, 1002, p2_name, 5011, "重点客户部署方案评审", this_week, 0, 2.0, true, "同步私有化部署需求")
    add_entry(ts1, 1, 1002, p2_name, 5011, "重点客户部署方案评审", this_week, 1, 2.5, true, "输出交付里程碑排期")

    let ts102 = "ts_102_\{this_week}"
    self.insert_seed_sheet(ts102, 102, "林晨", this_week, "draft", "", 0, "", "", now_iso)
    add_entry(ts102, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", this_week, 0, 9.0, true, "实现沉浸式顶栏与安全区适配")
    add_entry(ts102, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", this_week, 1, 9.0, true, "开发周工时网格与快捷键")
    add_entry(ts102, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", this_week, 2, 8.5, true, "窄屏响应式卡片重构")
    add_entry(ts102, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", this_week, 3, 9.5, true, "深浅色主题 token 校准")
    add_entry(ts102, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", this_week, 4, 8.0, true, "联调与回归测试")

    let ts103 = "ts_103_\{this_week}"
    self.insert_seed_sheet(ts103, 103, "周敏", this_week, "submitted", now_iso, 0, "", "", now_iso)
    add_entry(ts103, 103, 1002, p2_name, 5012, "企业客户工时报表定制", this_week, 0, 7.5, true, "梳理客户人天核算口径")
    add_entry(ts103, 103, 1002, p2_name, 5012, "企业客户工时报表定制", this_week, 1, 8.0, true, "配置跨项目统计报表")
    add_entry(ts103, 103, 1002, p2_name, 5012, "企业客户工时报表定制", this_week, 2, 7.5, true, "客户验收演示与反馈整理")
    add_entry(ts103, 103, 1002, p2_name, 5012, "企业客户工时报表定制", this_week, 3, 7.0, true, "调整导出字段")
    add_entry(ts103, 103, 1002, p2_name, 5012, "企业客户工时报表定制", this_week, 4, 7.0, true, "编写交付手册")

    let ts104 = "ts_104_\{this_week}"
    self.insert_seed_sheet(ts104, 104, "陈宇", this_week, "draft", "", 0, "", "", now_iso)
    add_entry(ts104, 104, 1001, p1_name, 5003, "自动化测试与 CI 流水线", this_week, 0, 6.0, false, "编写核心业务单测")
    add_entry(ts104, 104, 1001, p1_name, 5003, "自动化测试与 CI 流水线", this_week, 1, 6.0, false, "补充边界条件校验")
    add_entry(ts104, 104, 1001, p1_name, 5003, "自动化测试与 CI 流水线", this_week, 2, 8.0, false, "构建镜像验证流程")

    // 2. Last week submitted
    let ts102_prev = "ts_102_\{last_week}"
    self.insert_seed_sheet(ts102_prev, 102, "林晨", last_week, "submitted", now_iso, 0, "", "", now_iso)
    add_entry(ts102_prev, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", last_week, 0, 8.0, true, "组件库封装")
    add_entry(ts102_prev, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", last_week, 1, 8.0, true, "计时器交互实现")
    add_entry(ts102_prev, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", last_week, 2, 8.0, true, "周视图原型验证")
    add_entry(ts102_prev, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", last_week, 3, 8.0, true, "审批抽屉实现")
    add_entry(ts102_prev, 102, 1001, p1_name, 5002, "核心前端交互与深浅色适配", last_week, 4, 8.0, true, "自测与细节打磨")

    let ts104_prev = "ts_104_\{last_week}"
    self.insert_seed_sheet(ts104_prev, 104, "陈宇", last_week, "submitted", now_iso, 0, "", "", now_iso)
    add_entry(ts104_prev, 104, 1002, p2_name, 5013, "数据迁移与历史工时校验", last_week, 0, 6.0, true, "核对历史项目清单")
    add_entry(ts104_prev, 104, 1002, p2_name, 5013, "数据迁移与历史工时校验", last_week, 1, 8.0, true, "编写迁移核验脚本")
    add_entry(ts104_prev, 104, 1002, p2_name, 5013, "数据迁移与历史工时校验", last_week, 2, 6.0, true, "抽样校验工时汇总")
    add_entry(ts104_prev, 104, 1002, p2_name, 5013, "数据迁移与历史工时校验", last_week, 3, 8.0, true, "修复边界时区偏差")
    add_entry(ts104_prev, 104, 1002, p2_name, 5013, "数据迁移与历史工时校验", last_week, 4, 6.0, true, "整理迁移报告")

    // 3. History 2 weeks approved
    let hist_weeks : Array[(String, Double)] = [
      (two_weeks_ago, 8.0),
      (three_weeks_ago, 7.5),
    ]
    for hw in hist_weeks {
      let w = hw.0
      let hb = hw.1
      let tid102 = "ts_102_\{w}"
      self.insert_seed_sheet(tid102, 102, "林晨", w, "approved", now_iso, 1, "演示管理员", now_iso, now_iso)
      add_entry(tid102, 102, 1001, p1_name, 5004, "插件脚手架与基础设施建设", w, 0, hb, true, "搭建工程基础框架")
      add_entry(tid102, 102, 1001, p1_name, 5004, "插件脚手架与基础设施建设", w, 1, hb, true, "完善鉴权与数据库封装")
      add_entry(tid102, 102, 1001, p1_name, 5004, "插件脚手架与基础设施建设", w, 2, hb, true, "对接主程序项目任务接口")
      add_entry(tid102, 102, 1001, p1_name, 5004, "插件脚手架与基础设施建设", w, 3, hb, true, "接入机器人通知通道")
      add_entry(tid102, 102, 1001, p1_name, 5004, "插件脚手架与基础设施建设", w, 4, hb, true, "性能与日志排查")

      let tid103 = "ts_103_\{w}"
      self.insert_seed_sheet(tid103, 103, "周敏", w, "approved", now_iso, 1, "演示管理员", now_iso, now_iso)
      add_entry(tid103, 103, 1002, p2_name, 5014, "客户调研与方案设计", w, 0, 6.0, true, "访谈研发与项目经理")
      add_entry(tid103, 103, 1002, p2_name, 5014, "客户调研与方案设计", w, 1, 8.0, true, "输出工时审批原型")
      add_entry(tid103, 103, 1002, p2_name, 5014, "客户调研与方案设计", w, 2, 8.0, true, "评审资源负荷指标")
      add_entry(tid103, 103, 1002, p2_name, 5014, "客户调研与方案设计", w, 3, 8.0, true, "细化异常工时提醒策略")
      add_entry(tid103, 103, 1002, p2_name, 5014, "客户调研与方案设计", w, 4, 6.0, true, "内部评审定稿")
    }

    exec_sql(self.conn, "COMMIT;")
}

///|
fn Store::seed_budgets_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("project_budgets") > 0L {
    return
  }
  let h1 = self.get_project_all_time_hours("1001")
  let h2 = self.get_project_all_time_hours("1002")
  if h1 <= 0.0 && h2 <= 0.0 {
    return
  }
  let b1_raw = if h1 > 0.0 {
    ((h1 / 0.85 / 8.0 + 0.5).to_int() * 8).to_double()
  } else {
    200.0
  }
  let budget1 = if b1_raw < 80.0 { 80.0 } else { b1_raw }
  let b2_raw = if h2 > 0.0 {
    ((h2 / 0.58 / 8.0 + 0.5).to_int() * 8).to_double()
  } else {
    240.0
  }
  let budget2 = if b2_raw < 80.0 { 80.0 } else { b2_raw }
  let now_iso = @plugin_kit.now_iso()

  let insert_b = (
    pid : String,
    pname : String,
    bh : Double,
    cr : Double,
    br : Double,
  ) => {
    let stmt = self.conn.prepare(
      "INSERT OR IGNORE INTO project_budgets (" +
      "project_id, project_name, budget_hours, cost_rate, billable_rate, " +
      "alert_threshold_pct, owner_user_id, alert_warn_sent_at, alert_exceed_sent_at, " +
      "updated_by, updated_at" +
      ") VALUES (?1, ?2, ?3, ?4, ?5, 80, 1, NULL, NULL, 1, ?6)",
    ) catch {
      e => raise @plugin_kit.Internal("seed budget: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, pid) catch { _ => () }
    stmt.bind(index=2, pname) catch { _ => () }
    stmt.bind(index=3, bh) catch { _ => () }
    stmt.bind(index=4, cr) catch { _ => () }
    stmt.bind(index=5, br) catch { _ => () }
    stmt.bind(index=6, now_iso) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  }

  insert_b("1001", "核心协作平台研发", budget1, 220.0, 420.0)
  insert_b("1002", "客户成功与定制交付", budget2, 200.0, 460.0)
}

///|
// ==================== sys_settings ====================

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT value FROM sys_settings WHERE key = ?1") catch {
    e => raise @plugin_kit.Internal("get_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_setting step: \{@debug.to_string(e)}")
  }
  if has {
    let v : String = stmt.column(index=0) catch { _ => "" }
    Some(v)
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
  let stmt = self.conn.prepare(
    "INSERT INTO sys_settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ) catch {
    e => raise @plugin_kit.Internal("set_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  stmt.bind(index=2, value) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("set_setting step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let userid : Int32? = match self.get_setting("bot_userid") {
    Some(raw) => {
      let n = @string.parse_int(raw.trim().to_owned()) catch { _ => 0 }
      if n > 0 { Some(n) } else { None }
    }
    None => None
  }
  let token = self.get_setting("bot_token").unwrap_or("").trim().to_owned()
  let name = match self.get_setting("bot_name") {
    Some(n) if n.trim().to_owned() != "" => n.trim().to_owned()
    _ => DEFAULT_BOT_NAME
  }
  { userid, token, name }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  if cfg.userid is Some(uid) && uid > 0 {
    self.set_setting("bot_userid", uid.to_string())
  }
  self.set_setting("bot_token", cfg.token)
  self.set_setting(
    "bot_name",
    if cfg.name != "" { cfg.name } else { DEFAULT_BOT_NAME },
  )
}

///|
pub fn Store::get_reminder_config(
  self : Store,
) -> ReminderConfig raise @plugin_kit.ApiFail {
  let def : ReminderConfig = {
    enabled: false,
    day_of_week: 5,
    time: "17:00",
    min_hours: 32.0,
    last_sent_week: None,
    last_sent_at: None,
  }
  let raw = match self.get_setting("reminder_config") {
    Some(s) if s.trim().to_owned() != "" => s
    _ => return def
  }
  let parsed = @json.parse(raw) catch { _ => return def }
  match parsed {
    Object(m) => {
      let dow = json_int(m, "dayOfWeek", 5)
      let valid_dow = if dow >= 1 && dow <= 7 { dow } else { 5 }
      let time_raw = json_str(m, "time", "17:00")
      let valid_time = if is_valid_hhmm(time_raw) { time_raw } else { "17:00" }
      let mh = json_double(m, "minHours", 32.0)
      let valid_mh = if mh.is_nan() || mh.is_inf() || mh < 0.0 || mh > 168.0 {
        32.0
      } else {
        mh
      }
      {
        enabled: json_bool(m, "enabled", false),
        day_of_week: valid_dow,
        time: valid_time,
        min_hours: valid_mh,
        last_sent_week: json_opt_str(m, "lastSentWeek"),
        last_sent_at: json_opt_str(m, "lastSentAt"),
      }
    }
    _ => def
  }
}

///|
pub fn Store::save_reminder_config(
  self : Store,
  cfg : ReminderConfig,
) -> ReminderConfig raise @plugin_kit.ApiFail {
  let dow = if cfg.day_of_week >= 1 && cfg.day_of_week <= 7 {
    cfg.day_of_week
  } else {
    5
  }
  let time_str = if is_valid_hhmm(cfg.time) { cfg.time } else { "17:00" }
  let min_h = if cfg.min_hours.is_nan() ||
    cfg.min_hours.is_inf() ||
    cfg.min_hours < 0.0 ||
    cfg.min_hours > 168.0 {
    32.0
  } else {
    round2(cfg.min_hours)
  }
  let next : ReminderConfig = {
    enabled: cfg.enabled,
    day_of_week: dow,
    time: time_str,
    min_hours: min_h,
    last_sent_week: cfg.last_sent_week,
    last_sent_at: cfg.last_sent_at,
  }
  self.set_setting("reminder_config", next.to_json().stringify())
  next
}

///|
pub fn Store::record_known_admin_id(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let ids = self.get_known_admin_ids()
  if !ids.contains(userid) {
    ids.push(userid)
    let arr = Json::array(ids.map(id => Json::number(id.to_double())))
    self.set_setting("known_admin_ids", arr.stringify())
  }
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let out : Array[Int32] = []
  let raw = match self.get_setting("known_admin_ids") {
    Some(s) if s.trim().to_owned() != "" => s
    _ => return out
  }
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for item in arr {
      if item is Number(n, ..) {
        let id = n.to_int()
        if id > 0 && !out.contains(id) {
          out.push(id)
        }
      }
    }
  }
  out
}

///|
// ==================== Work Calendar Overrides ====================

///|
fn read_calendar_row(stmt : @sqlite3.Statement) -> WorkCalendarOverride {
  let date : String = stmt.column(index=0) catch { _ => "" }
  let kind_raw : String = stmt.column(index=1) catch { _ => "holiday" }
  let name : String = stmt.column(index=2) catch { _ => "" }
  let hours : Double = stmt.column(index=3) catch { _ => 0.0 }
  let created_raw : Int64 = stmt.column(index=4) catch { _ => 0L }
  let updated_at : String = stmt.column(index=5) catch { _ => "" }
  {
    date,
    kind: if kind_raw == "workday" { "workday" } else { "holiday" },
    name,
    hours: round2(hours),
    created_by: if created_raw > 0L { Some(created_raw.to_int()) } else { None },
    updated_at,
  }
}

///|
pub fn Store::list_calendar_overrides(
  self : Store,
  year? : Int32,
) -> Array[WorkCalendarOverride] raise @plugin_kit.ApiFail {
  let out : Array[WorkCalendarOverride] = []
  match year {
    Some(y) if y >= 2000 && y <= 2100 => {
      let stmt = self.conn.prepare(
        "SELECT date, kind, name, hours, COALESCE(created_by, 0), updated_at " +
        "FROM work_calendar_overrides WHERE date LIKE ?1 ORDER BY date ASC",
      ) catch {
        e => raise @plugin_kit.Internal("list_calendar: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, "\{y}-%") catch { _ => () }
      while (stmt.step() catch {
        e =>
          raise @plugin_kit.Internal("list_calendar step: \{@debug.to_string(e)}")
      }) {
        out.push(read_calendar_row(stmt))
      }
    }
    _ => {
      let stmt = self.conn.prepare(
        "SELECT date, kind, name, hours, COALESCE(created_by, 0), updated_at " +
        "FROM work_calendar_overrides ORDER BY date ASC",
      ) catch {
        e => raise @plugin_kit.Internal("list_calendar: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      while (stmt.step() catch {
        e =>
          raise @plugin_kit.Internal("list_calendar step: \{@debug.to_string(e)}")
      }) {
        out.push(read_calendar_row(stmt))
      }
    }
  }
  out
}

///|
pub fn Store::list_calendar_overrides_for_dates(
  self : Store,
  dates : Array[String],
) -> Array[WorkCalendarOverride] raise @plugin_kit.ApiFail {
  if dates.length() == 0 {
    return []
  }
  let start_d = dates[0]
  let end_d = dates[dates.length() - 1]
  let stmt = self.conn.prepare(
    "SELECT date, kind, name, hours, COALESCE(created_by, 0), updated_at " +
    "FROM work_calendar_overrides WHERE date >= ?1 AND date <= ?2 ORDER BY date ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_cal_dates: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, start_d) catch { _ => () }
  stmt.bind(index=2, end_d) catch { _ => () }
  let out : Array[WorkCalendarOverride] = []
  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("list_cal_dates step: \{@debug.to_string(e)}")
  }) {
    let ov = read_calendar_row(stmt)
    if dates.contains(ov.date) {
      out.push(ov)
    }
  }
  out
}

///|
pub fn Store::upsert_calendar_override(
  self : Store,
  date_raw : String,
  kind_raw : String,
  name_raw : String,
  hours_opt : Double?,
  created_by : Int32?,
) -> WorkCalendarOverride raise @plugin_kit.ApiFail {
  let date = date_raw.trim().to_owned()
  if !is_valid_ymd(date) {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的日期格式（需为 YYYY-MM-DD）")
  }
  let kind = if kind_raw == "workday" { "workday" } else { "holiday" }
  let default_hours = if kind == "workday" { 8.0 } else { 0.0 }
  let hours = match hours_opt {
    Some(h) if !h.is_nan() && !h.is_inf() => round_hours(h)
    _ => default_hours
  }
  let trimmed_name = name_raw.trim().to_owned()
  let name = if trimmed_name != "" {
    trimmed_name
  } else if kind == "workday" {
    "调休补班"
  } else {
    "法定节假日"
  }
  let now_iso = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "INSERT INTO work_calendar_overrides (date, kind, name, hours, created_by, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, NULLIF(?5, 0), ?6) " +
    "ON CONFLICT(date) DO UPDATE SET " +
    "kind = excluded.kind, name = excluded.name, hours = excluded.hours, " +
    "created_by = excluded.created_by, updated_at = excluded.updated_at",
  ) catch {
    e => raise @plugin_kit.Internal("upsert_calendar: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, date) catch { _ => () }
  stmt.bind(index=2, kind) catch { _ => () }
  stmt.bind(index=3, name) catch { _ => () }
  stmt.bind(index=4, hours) catch { _ => () }
  stmt.bind(index=5, created_by.unwrap_or(0).to_int64()) catch { _ => () }
  stmt.bind(index=6, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("upsert_calendar step: \{@debug.to_string(e)}")
  }

  let q = self.conn.prepare(
    "SELECT date, kind, name, hours, COALESCE(created_by, 0), updated_at " +
    "FROM work_calendar_overrides WHERE date = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_calendar: \{@debug.to_string(e)}")
  }
  defer (q.finalize() catch { _ => () })
  q.bind(index=1, date) catch { _ => () }
  let _ = q.step() catch {
    e => raise @plugin_kit.Internal("get_calendar step: \{@debug.to_string(e)}")
  }
  read_calendar_row(q)
}

///|
pub fn Store::delete_calendar_override(
  self : Store,
  date : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "DELETE FROM work_calendar_overrides WHERE date = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("delete_calendar: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, date.trim().to_owned()) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_calendar step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
pub fn preset_2026_holidays() -> Array[(String, String, String, Double)] {
  [
    ("2026-01-01", "holiday", "元旦", 0.0),
    ("2026-01-02", "holiday", "元旦调休", 0.0),
    ("2026-01-04", "workday", "元旦补班", 8.0),
    ("2026-02-16", "holiday", "春节（除夕）", 0.0),
    ("2026-02-17", "holiday", "春节", 0.0),
    ("2026-02-18", "holiday", "春节", 0.0),
    ("2026-02-19", "holiday", "春节", 0.0),
    ("2026-02-20", "holiday", "春节", 0.0),
    ("2026-02-14", "workday", "春节补班", 8.0),
    ("2026-02-28", "workday", "春节补班", 8.0),
    ("2026-04-06", "holiday", "清明节", 0.0),
    ("2026-05-01", "holiday", "劳动节", 0.0),
    ("2026-05-04", "holiday", "劳动节调休", 0.0),
    ("2026-05-05", "holiday", "劳动节调休", 0.0),
    ("2026-05-09", "workday", "劳动节补班", 8.0),
    ("2026-06-19", "holiday", "端午节", 0.0),
    ("2026-09-25", "holiday", "中秋节", 0.0),
    ("2026-10-01", "holiday", "国庆节", 0.0),
    ("2026-10-02", "holiday", "国庆节", 0.0),
    ("2026-10-05", "holiday", "国庆节调休", 0.0),
    ("2026-10-06", "holiday", "国庆节调休", 0.0),
    ("2026-10-07", "holiday", "国庆节调休", 0.0),
    ("2026-09-20", "workday", "国庆补班", 8.0),
    ("2026-10-10", "workday", "国庆补班", 8.0),
  ]
}

///|
pub fn Store::import_preset_2026_calendar(
  self : Store,
  created_by : Int32?,
) -> (Int32, Int32) raise @plugin_kit.ApiFail {
  let presets = preset_2026_holidays()
  let now_iso = @plugin_kit.now_iso()
  let mut inserted : Int32 = 0
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  errdefer (exec_sql(self.conn, "ROLLBACK;") catch { _ => () })
  for item in presets {
    let stmt = self.conn.prepare(
      "INSERT OR IGNORE INTO work_calendar_overrides (date, kind, name, hours, created_by, updated_at) " +
      "VALUES (?1, ?2, ?3, ?4, NULLIF(?5, 0), ?6)",
    ) catch {
      e => raise @plugin_kit.Internal("preset cal: \{@debug.to_string(e)}")
    }
    stmt.bind(index=1, item.0) catch { _ => () }
    stmt.bind(index=2, item.1) catch { _ => () }
    stmt.bind(index=3, item.2) catch { _ => () }
    stmt.bind(index=4, item.3) catch { _ => () }
    stmt.bind(index=5, created_by.unwrap_or(0).to_int64()) catch { _ => () }
    stmt.bind(index=6, now_iso) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
    stmt.finalize() catch { _ => () }
    inserted += self.last_changes()
  }
  exec_sql(self.conn, "COMMIT;")
  (inserted, presets.length())
}

///|
pub fn Store::get_effective_weekly_capacity(
  self : Store,
  week_start_input : String,
) -> EffectiveWeekCapacity raise @plugin_kit.ApiFail {
  let ws = get_week_start(week_start_input, timezone=self.timezone)
  let week_days = get_week_days(ws)
  let overrides = self.list_calendar_overrides_for_dates(week_days)
  calculate_effective_weekly_capacity(ws, self.weekly_capacity, overrides)
}

///|
// ==================== Project Budgets ====================

///|
fn read_budget_row(stmt : @sqlite3.Statement) -> ProjectBudget {
  let project_id : String = stmt.column(index=0) catch { _ => "" }
  let project_name : String = stmt.column(index=1) catch { _ => "" }
  let budget_hours = round2(stmt.column(index=2) catch { _ => 0.0 })
  let cost_rate = round2(stmt.column(index=3) catch { _ => 0.0 })
  let billable_rate = round2(stmt.column(index=4) catch { _ => 0.0 })
  let thresh : Int64 = stmt.column(index=5) catch { _ => 80L }
  let owner_raw : Int64 = stmt.column(index=6) catch { _ => 0L }
  let warn_raw : String = stmt.column(index=7) catch { _ => "" }
  let exceed_raw : String = stmt.column(index=8) catch { _ => "" }
  let updated_by_raw : Int64 = stmt.column(index=9) catch { _ => 0L }
  let updated_at : String = stmt.column(index=10) catch { _ => "" }
  {
    project_id,
    project_name,
    budget_hours,
    budget_person_days: round2(budget_hours / 8.0),
    cost_rate,
    billable_rate,
    alert_threshold_pct: if thresh > 0L { thresh.to_int() } else { 80 },
    owner_user_id: if owner_raw > 0L { Some(owner_raw.to_int()) } else { None },
    alert_warn_sent_at: if warn_raw != "" { Some(warn_raw) } else { None },
    alert_exceed_sent_at: if exceed_raw != "" { Some(exceed_raw) } else { None },
    updated_by: if updated_by_raw > 0L { Some(updated_by_raw.to_int()) } else { None },
    updated_at,
  }
}

///|
pub fn Store::get_project_all_time_hours_map(
  self : Store,
) -> Map[String, Double] raise @plugin_kit.ApiFail {
  let map : Map[String, Double] = Map([])
  let stmt = self.conn.prepare(
    "SELECT CAST(project_id AS TEXT) AS pid, COALESCE(SUM(hours), 0) AS total " +
    "FROM time_entries WHERE hours > 0 GROUP BY project_id",
  ) catch {
    e => raise @plugin_kit.Internal("all_time_hours_map: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("all_time_hours_map step: \{@debug.to_string(e)}")
  }) {
    let pid : String = stmt.column(index=0) catch { _ => "" }
    let total : Double = stmt.column(index=1) catch { _ => 0.0 }
    if pid != "" {
      map[pid] = round2(total)
    }
  }
  map
}

///|
pub fn Store::get_project_all_time_hours(
  self : Store,
  project_id : String,
) -> Double raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT COALESCE(SUM(hours), 0) FROM time_entries WHERE CAST(project_id AS TEXT) = ?1 AND hours > 0",
  ) catch {
    e => raise @plugin_kit.Internal("all_time_hours: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id.trim().to_owned()) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("all_time_hours step: \{@debug.to_string(e)}")
  }
  if has {
    let total : Double = stmt.column(index=0) catch { _ => 0.0 }
    round2(total)
  } else {
    0.0
  }
}

///|
pub fn Store::get_project_budget(
  self : Store,
  project_id : String,
) -> ProjectBudget? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT project_id, project_name, budget_hours, cost_rate, billable_rate, " +
    "alert_threshold_pct, COALESCE(owner_user_id, 0), COALESCE(alert_warn_sent_at, ''), " +
    "COALESCE(alert_exceed_sent_at, ''), COALESCE(updated_by, 0), updated_at " +
    "FROM project_budgets WHERE project_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_budget: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id.trim().to_owned()) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_budget step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_budget_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_project_budgets(
  self : Store,
) -> Array[ProjectBudgetOverview] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT project_id, project_name, budget_hours, cost_rate, billable_rate, " +
    "alert_threshold_pct, COALESCE(owner_user_id, 0), COALESCE(alert_warn_sent_at, ''), " +
    "COALESCE(alert_exceed_sent_at, ''), COALESCE(updated_by, 0), updated_at " +
    "FROM project_budgets ORDER BY updated_at DESC, project_name ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_budgets: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let budgets : Array[ProjectBudget] = []
  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("list_budgets step: \{@debug.to_string(e)}")
  }) {
    budgets.push(read_budget_row(stmt))
  }
  let all_time_map = self.get_project_all_time_hours_map()
  let out : Array[ProjectBudgetOverview] = []
  for b in budgets {
    let all_time = all_time_map.get(b.project_id).unwrap_or(0.0)
    let burn_pct = if b.budget_hours > 0.0 {
      round1(all_time / b.budget_hours * 100.0)
    } else {
      0.0
    }
    let remaining = round2(b.budget_hours - all_time)
    let status = classify_budget_status(Some(burn_pct), Some(b.alert_threshold_pct))
    out.push({
      budget: b,
      all_time_hours: all_time,
      burn_pct,
      remaining_hours: remaining,
      budget_status: status,
      estimated_cost: round2(all_time * b.cost_rate),
      estimated_revenue: round2(all_time * b.billable_rate),
    })
  }
  out
}

///|
pub fn Store::upsert_project_budget(
  self : Store,
  project_id_raw : String,
  project_name_raw : String,
  budget_hours_raw : Double,
  cost_rate_raw : Double,
  billable_rate_raw : Double,
  alert_threshold_pct : Int32,
  owner_user_id : Int32?,
  updated_by : Int32?,
) -> ProjectBudgetOverview raise @plugin_kit.ApiFail {
  let project_id = project_id_raw.trim().to_owned()
  if project_id == "" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的项目 ID")
  }
  let pname_trim = project_name_raw.trim().to_owned()
  let project_name = if pname_trim != "" { pname_trim } else { "项目#\{project_id}" }
  if budget_hours_raw.is_nan() || budget_hours_raw.is_inf() || budget_hours_raw <= 0.0 || budget_hours_raw > 100000.0 {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "预算工时必须大于 0")
  }
  let budget_hours = round2(budget_hours_raw)
  if alert_threshold_pct < 10 || alert_threshold_pct > 100 {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "预警阈值需在 10% ~ 100% 之间")
  }
  let cost_rate = if cost_rate_raw.is_nan() || cost_rate_raw.is_inf() || cost_rate_raw < 0.0 {
    0.0
  } else {
    round2(cost_rate_raw)
  }
  let billable_rate = if billable_rate_raw.is_nan() || billable_rate_raw.is_inf() || billable_rate_raw < 0.0 {
    0.0
  } else {
    round2(billable_rate_raw)
  }
  let clean_owner : Int32 = match owner_user_id {
    Some(id) if id > 0 => id
    _ => 0
  }

  let existing = self.get_project_budget(project_id)
  let all_time = self.get_project_all_time_hours(project_id)
  let new_burn = if budget_hours > 0.0 {
    round1(all_time / budget_hours * 100.0)
  } else {
    0.0
  }

  let mut next_warn = match existing {
    Some(e) => e.alert_warn_sent_at.unwrap_or("")
    None => ""
  }
  let mut next_exceed = match existing {
    Some(e) => e.alert_exceed_sent_at.unwrap_or("")
    None => ""
  }
  if new_burn < alert_threshold_pct.to_double() {
    next_warn = ""
    next_exceed = ""
  } else if new_burn < 100.0 {
    next_exceed = ""
  }

  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT INTO project_budgets (" +
    "project_id, project_name, budget_hours, cost_rate, billable_rate, " +
    "alert_threshold_pct, owner_user_id, alert_warn_sent_at, alert_exceed_sent_at, " +
    "updated_by, updated_at" +
    ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULLIF(?7, 0), NULLIF(?8, ''), NULLIF(?9, ''), NULLIF(?10, 0), ?11) " +
    "ON CONFLICT(project_id) DO UPDATE SET " +
    "project_name = excluded.project_name, budget_hours = excluded.budget_hours, " +
    "cost_rate = excluded.cost_rate, billable_rate = excluded.billable_rate, " +
    "alert_threshold_pct = excluded.alert_threshold_pct, owner_user_id = excluded.owner_user_id, " +
    "alert_warn_sent_at = excluded.alert_warn_sent_at, alert_exceed_sent_at = excluded.alert_exceed_sent_at, " +
    "updated_by = excluded.updated_by, updated_at = excluded.updated_at",
  ) catch {
    e => raise @plugin_kit.Internal("upsert_budget: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id) catch { _ => () }
  stmt.bind(index=2, project_name) catch { _ => () }
  stmt.bind(index=3, budget_hours) catch { _ => () }
  stmt.bind(index=4, cost_rate) catch { _ => () }
  stmt.bind(index=5, billable_rate) catch { _ => () }
  stmt.bind(index=6, alert_threshold_pct.to_int64()) catch { _ => () }
  stmt.bind(index=7, clean_owner.to_int64()) catch { _ => () }
  stmt.bind(index=8, next_warn) catch { _ => () }
  stmt.bind(index=9, next_exceed) catch { _ => () }
  stmt.bind(index=10, updated_by.unwrap_or(0).to_int64()) catch { _ => () }
  stmt.bind(index=11, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("upsert_budget step: \{@debug.to_string(e)}")
  }

  let saved = match self.get_project_budget(project_id) {
    Some(b) => b
    None => raise @plugin_kit.Internal("Failed to load saved budget")
  }
  {
    budget: saved,
    all_time_hours: all_time,
    burn_pct: new_burn,
    remaining_hours: round2(saved.budget_hours - all_time),
    budget_status: classify_budget_status(Some(new_burn), Some(saved.alert_threshold_pct)),
    estimated_cost: round2(all_time * saved.cost_rate),
    estimated_revenue: round2(all_time * saved.billable_rate),
  }
}

///|
pub fn Store::delete_project_budget(
  self : Store,
  project_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM project_budgets WHERE project_id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_budget: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id.trim().to_owned()) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_budget step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
pub fn Store::mark_budget_alert_sent(
  self : Store,
  project_id : String,
  level : String,
  sent_at_iso~ : String = @plugin_kit.now_iso(),
) -> Unit raise @plugin_kit.ApiFail {
  if level == "exceeded" {
    let stmt = self.conn.prepare(
      "UPDATE project_budgets SET alert_exceed_sent_at = ?1, alert_warn_sent_at = COALESCE(alert_warn_sent_at, ?2) WHERE project_id = ?3",
    ) catch {
      e => raise @plugin_kit.Internal("mark_alert: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, sent_at_iso) catch { _ => () }
    stmt.bind(index=2, sent_at_iso) catch { _ => () }
    stmt.bind(index=3, project_id) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  } else {
    let stmt = self.conn.prepare(
      "UPDATE project_budgets SET alert_warn_sent_at = ?1 WHERE project_id = ?2",
    ) catch {
      e => raise @plugin_kit.Internal("mark_alert: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, sent_at_iso) catch { _ => () }
    stmt.bind(index=2, project_id) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  }
}

///|
pub fn Store::evaluate_budget_alert(
  self : Store,
  project_id : String,
) -> BudgetAlertInfo? raise @plugin_kit.ApiFail {
  let budget = match self.get_project_budget(project_id) {
    Some(b) if b.budget_hours > 0.0 => b
    _ => return None
  }
  let all_time = self.get_project_all_time_hours(project_id)
  let burn_pct = round1(all_time / budget.budget_hours * 100.0)
  if burn_pct >= 100.0 && budget.alert_exceed_sent_at is None {
    return Some({ level: "exceeded", budget, all_time_hours: all_time, burn_pct })
  }
  if burn_pct >= budget.alert_threshold_pct.to_double() && budget.alert_warn_sent_at is None {
    return Some({ level: "warning", budget, all_time_hours: all_time, burn_pct })
  }
  None
}

///|
// ==================== Timesheets & Entries ====================

///|
fn read_timesheet_row(stmt : @sqlite3.Statement) -> TimesheetRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let userid : Int64 = stmt.column(index=1) catch { _ => 0L }
  let user_name : String = stmt.column(index=2) catch { _ => "" }
  let user_avatar : String = stmt.column(index=3) catch { _ => "" }
  let week_start : String = stmt.column(index=4) catch { _ => "" }
  let status : String = stmt.column(index=5) catch { _ => "draft" }
  let submitted_raw : String = stmt.column(index=6) catch { _ => "" }
  let reviewed_by_raw : Int64 = stmt.column(index=7) catch { _ => 0L }
  let reviewer_raw : String = stmt.column(index=8) catch { _ => "" }
  let reviewed_at_raw : String = stmt.column(index=9) catch { _ => "" }
  let reject_reason : String = stmt.column(index=10) catch { _ => "" }
  let approver_raw : Int64 = stmt.column(index=11) catch { _ => 0L }
  let department_name : String = stmt.column(index=12) catch { _ => "" }
  let created_at : String = stmt.column(index=13) catch { _ => "" }
  let updated_at : String = stmt.column(index=14) catch { _ => "" }
  {
    id,
    userid: userid.to_int(),
    user_name,
    user_avatar,
    week_start,
    status,
    submitted_at: if submitted_raw != "" { Some(submitted_raw) } else { None },
    reviewed_by: if reviewed_by_raw > 0L { Some(reviewed_by_raw.to_int()) } else { None },
    reviewer_name: if reviewer_raw != "" { Some(reviewer_raw) } else { None },
    reviewed_at: if reviewed_at_raw != "" { Some(reviewed_at_raw) } else { None },
    reject_reason,
    approver_user_id: if approver_raw > 0L { Some(approver_raw.to_int()) } else { None },
    department_name,
    created_at,
    updated_at,
  }
}

///|
const SELECT_TIMESHEET_COLS : String = "SELECT id, userid, user_name, user_avatar, week_start, status, " +
  "COALESCE(submitted_at, ''), COALESCE(reviewed_by, 0), COALESCE(reviewer_name, ''), " +
  "COALESCE(reviewed_at, ''), COALESCE(reject_reason, ''), COALESCE(approver_user_id, 0), " +
  "COALESCE(department_name, ''), created_at, updated_at FROM timesheets"

///|
fn read_entry_row(stmt : @sqlite3.Statement) -> TimeEntry {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let timesheet_id : String = stmt.column(index=1) catch { _ => "" }
  let userid : Int64 = stmt.column(index=2) catch { _ => 0L }
  let project_id : Int64 = stmt.column(index=3) catch { _ => 0L }
  let project_name : String = stmt.column(index=4) catch { _ => "" }
  let task_id : Int64 = stmt.column(index=5) catch { _ => 0L }
  let task_name : String = stmt.column(index=6) catch { _ => "" }
  let work_date : String = stmt.column(index=7) catch { _ => "" }
  let hours : Double = stmt.column(index=8) catch { _ => 0.0 }
  let billable_raw : Int64 = stmt.column(index=9) catch { _ => 1L }
  let note : String = stmt.column(index=10) catch { _ => "" }
  let created_at : String = stmt.column(index=11) catch { _ => "" }
  let updated_at : String = stmt.column(index=12) catch { _ => "" }
  {
    id,
    timesheet_id,
    userid: userid.to_int(),
    project_id: project_id.to_int(),
    project_name,
    task_id: task_id.to_int(),
    task_name,
    work_date,
    hours: round_hours(hours),
    billable: billable_raw != 0L,
    note,
    created_at,
    updated_at,
  }
}

///|
const SELECT_ENTRY_COLS : String = "SELECT id, timesheet_id, userid, project_id, project_name, " +
  "task_id, task_name, work_date, hours, billable, COALESCE(note, ''), created_at, updated_at FROM time_entries"

///|
pub fn Store::get_timesheet_by_id(
  self : Store,
  id : String,
) -> TimesheetRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("\{SELECT_TIMESHEET_COLS} WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("get_ts_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_ts_by_id step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_timesheet_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_timesheet_by_user_week(
  self : Store,
  userid : Int32,
  week_start : String,
) -> TimesheetRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "\{SELECT_TIMESHEET_COLS} WHERE userid = ?1 AND week_start = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("get_ts_user_week: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  stmt.bind(index=2, week_start) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_ts_user_week step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_timesheet_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::ensure_timesheet(
  self : Store,
  user : AuthUser,
  week_start_input : String,
) -> TimesheetRecord raise @plugin_kit.ApiFail {
  let week_start = get_week_start(week_start_input, timezone=self.timezone)
  match self.get_timesheet_by_user_week(user.userid, week_start) {
    Some(existing) => {
      let next_name = if user.nickname.trim().to_owned() != "" {
        user.nickname.trim().to_owned()
      } else {
        existing.user_name
      }
      let next_avatar = if user.avatar != "" {
        user.avatar
      } else {
        existing.user_avatar
      }
      if next_name != existing.user_name || next_avatar != existing.user_avatar {
        let stmt = self.conn.prepare(
          "UPDATE timesheets SET user_name = ?1, user_avatar = ?2 WHERE id = ?3",
        ) catch {
          e => raise @plugin_kit.Internal("sync_user: \{@debug.to_string(e)}")
        }
        defer (stmt.finalize() catch { _ => () })
        stmt.bind(index=1, next_name) catch { _ => () }
        stmt.bind(index=2, next_avatar) catch { _ => () }
        stmt.bind(index=3, existing.id) catch { _ => () }
        let _ = stmt.step() catch { _ => false }
        return { ..existing, user_name: next_name, user_avatar: next_avatar }
      }
      existing
    }
    None => {
      let id = "ts_\{user.userid}_\{week_start}"
      let now_iso = @plugin_kit.now_iso()
      let uname = if user.nickname.trim().to_owned() != "" {
        user.nickname.trim().to_owned()
      } else {
        "用户#\{user.userid}"
      }
      let stmt = self.conn.prepare(
        "INSERT INTO timesheets (" +
        "id, userid, user_name, user_avatar, week_start, status, " +
        "submitted_at, reviewed_by, reviewer_name, reviewed_at, reject_reason, " +
        "created_at, updated_at" +
        ") VALUES (?1, ?2, ?3, ?4, ?5, 'draft', NULL, NULL, NULL, NULL, '', ?6, ?7)",
      ) catch {
        e => raise @plugin_kit.Internal("create_ts: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, id) catch { _ => () }
      stmt.bind(index=2, user.userid.to_int64()) catch { _ => () }
      stmt.bind(index=3, uname) catch { _ => () }
      stmt.bind(index=4, user.avatar) catch { _ => () }
      stmt.bind(index=5, week_start) catch { _ => () }
      stmt.bind(index=6, now_iso) catch { _ => () }
      stmt.bind(index=7, now_iso) catch { _ => () }
      let _ = stmt.step() catch {
        e => raise @plugin_kit.Internal("create_ts step: \{@debug.to_string(e)}")
      }
      match self.get_timesheet_by_id(id) {
        Some(ts) => ts
        None => raise @plugin_kit.Internal("Failed to read created timesheet")
      }
    }
  }
}

///|
pub fn Store::list_entries_for_timesheet(
  self : Store,
  timesheet_id : String,
) -> Array[TimeEntry] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "\{SELECT_ENTRY_COLS} WHERE timesheet_id = ?1 ORDER BY project_name ASC, task_name ASC, work_date ASC, created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_entries: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, timesheet_id) catch { _ => () }
  let out : Array[TimeEntry] = []
  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("list_entries step: \{@debug.to_string(e)}")
  }) {
    out.push(read_entry_row(stmt))
  }
  out
}

///|
pub fn Store::build_weekly_timesheet_response(
  self : Store,
  user : AuthUser,
  week_input : String?,
) -> WeeklyTimesheetResponse raise @plugin_kit.ApiFail {
  let target = match week_input {
    Some(w) if w.trim().to_owned() != "" => w.trim().to_owned()
    _ => today_ymd(timezone=self.timezone)
  }
  let week_start = get_week_start(target, timezone=self.timezone)
  let week_days = get_week_days(week_start)
  let timesheet = self.ensure_timesheet(user, week_start)
  let entries = self.list_entries_for_timesheet(timesheet.id)
  let cal = self.get_effective_weekly_capacity(week_start)

  let daily_totals : Map[String, Double] = Map([])
  for d in week_days {
    daily_totals[d] = 0.0
  }

  let row_map : Map[String, TimesheetRow] = Map([])
  let row_order : Array[String] = []
  let mut total_hours = 0.0
  let mut billable_hours = 0.0

  for e in entries {
    let key = make_row_key(e.project_id, e.project_name, e.task_id, e.task_name)
    let row = match row_map.get(key) {
      Some(r) => r
      None => {
        let r : TimesheetRow = {
          row_key: key,
          project_id: e.project_id,
          project_name: e.project_name,
          task_id: e.task_id,
          task_name: e.task_name,
          billable: e.billable,
          days: Map([]),
          total_hours: 0.0,
        }
        row_map[key] = r
        row_order.push(key)
        r
      }
    }
    row.days[e.work_date] = {
      id: Some(e.id),
      hours: e.hours,
      note: e.note,
      billable: e.billable,
    }
    row.total_hours = round2(row.total_hours + e.hours)
    if daily_totals.contains(e.work_date) {
      let cur = daily_totals.get(e.work_date).unwrap_or(0.0)
      daily_totals[e.work_date] = round2(cur + e.hours)
    }
    total_hours = round2(total_hours + e.hours)
    if e.billable {
      billable_hours = round2(billable_hours + e.hours)
    }
  }

  let rows : Array[TimesheetRow] = []
  for k in row_order {
    if row_map.get(k) is Some(r) {
      rows.push(r)
    }
  }

  {
    timesheet,
    week_start,
    week_end: get_week_end(week_start),
    week_days,
    entries,
    rows,
    daily_totals,
    total_hours,
    billable_hours,
    weekly_capacity: cal.effective_weekly_capacity,
    base_weekly_capacity: cal.base_weekly_capacity,
    holiday_count: cal.holiday_count,
    makeup_workday_count: cal.makeup_workday_count,
    calendar_overrides: cal.overrides,
    locked: is_timesheet_locked(timesheet.status),
  }
}

///|
fn Store::touch_timesheet(
  self : Store,
  timesheet_id : String,
  now_iso : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE timesheets SET updated_at = ?1 WHERE id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("touch_ts: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now_iso) catch { _ => () }
  stmt.bind(index=2, timesheet_id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
fn Store::find_cell_entry(
  self : Store,
  timesheet_id : String,
  project_id : Int32,
  project_name : String,
  task_id : Int32,
  task_name : String,
  work_date : String,
) -> TimeEntry? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "\{SELECT_ENTRY_COLS} WHERE timesheet_id = ?1 AND project_id = ?2 AND project_name = ?3 AND task_id = ?4 AND task_name = ?5 AND work_date = ?6 LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("find_cell: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, timesheet_id) catch { _ => () }
  stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, project_name) catch { _ => () }
  stmt.bind(index=4, task_id.to_int64()) catch { _ => () }
  stmt.bind(index=5, task_name) catch { _ => () }
  stmt.bind(index=6, work_date) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("find_cell step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_entry_row(stmt))
  } else {
    None
  }
}

///|
fn Store::get_entry_by_id(
  self : Store,
  id : String,
) -> TimeEntry? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("\{SELECT_ENTRY_COLS} WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("get_entry: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_entry step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_entry_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::upsert_time_entry(
  self : Store,
  user : AuthUser,
  week_start_opt : String?,
  project_id : Int32,
  project_name_raw : String,
  task_id : Int32,
  task_name_raw : String,
  work_date : String,
  hours_raw : Double,
  billable : Bool,
  note_raw : String,
  keep_zero_row : Bool,
) -> TimeEntry? raise @plugin_kit.ApiFail {
  if !is_valid_ymd(work_date) {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "无效的工作日期")
  }
  let target_week = match week_start_opt {
    Some(w) if is_valid_ymd(w) => w
    _ => work_date
  }
  let week_start = get_week_start(target_week, timezone=self.timezone)
  let timesheet = self.ensure_timesheet(user, week_start)
  if is_timesheet_locked(timesheet.status) {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "本周工时已提交或已通过，当前锁定不可编辑",
    )
  }

  let p_trim = project_name_raw.trim().to_owned()
  let project_name = if p_trim != "" { p_trim } else { "未归类项目" }
  let t_trim = task_name_raw.trim().to_owned()
  let task_name = if t_trim != "" { t_trim } else { "常规工作" }
  let hours = round_hours(hours_raw)
  let note = note_raw.trim().to_owned()
  let now_iso = @plugin_kit.now_iso()

  match
    self.find_cell_entry(
      timesheet.id,
      project_id,
      project_name,
      task_id,
      task_name,
      work_date,
    ) {
    Some(existing) => {
      if hours == 0.0 && note == "" && !keep_zero_row {
        let sib_stmt = self.conn.prepare(
          "SELECT COUNT(*) FROM time_entries " +
          "WHERE timesheet_id = ?1 AND project_id = ?2 AND project_name = ?3 AND task_id = ?4 AND task_name = ?5 AND id != ?6",
        ) catch {
          e => raise @plugin_kit.Internal("sibling_cnt: \{@debug.to_string(e)}")
        }
        defer (sib_stmt.finalize() catch { _ => () })
        sib_stmt.bind(index=1, timesheet.id) catch { _ => () }
        sib_stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
        sib_stmt.bind(index=3, project_name) catch { _ => () }
        sib_stmt.bind(index=4, task_id.to_int64()) catch { _ => () }
        sib_stmt.bind(index=5, task_name) catch { _ => () }
        sib_stmt.bind(index=6, existing.id) catch { _ => () }
        let sib_cnt : Int64 = if (sib_stmt.step() catch { _ => false }) {
          sib_stmt.column(index=0) catch { _ => 0L }
        } else {
          0L
        }
        if sib_cnt > 0L {
          let del = self.conn.prepare("DELETE FROM time_entries WHERE id = ?1") catch {
            e => raise @plugin_kit.Internal("del_cell: \{@debug.to_string(e)}")
          }
          defer (del.finalize() catch { _ => () })
          del.bind(index=1, existing.id) catch { _ => () }
          let _ = del.step() catch { _ => false }
          self.touch_timesheet(timesheet.id, now_iso)
          return None
        }
      }

      let upd = self.conn.prepare(
        "UPDATE time_entries SET hours = ?1, billable = ?2, note = ?3, updated_at = ?4 WHERE id = ?5",
      ) catch {
        e => raise @plugin_kit.Internal("upd_entry: \{@debug.to_string(e)}")
      }
      defer (upd.finalize() catch { _ => () })
      upd.bind(index=1, hours) catch { _ => () }
      upd.bind(index=2, if billable { 1L } else { 0L }) catch { _ => () }
      upd.bind(index=3, note) catch { _ => () }
      upd.bind(index=4, now_iso) catch { _ => () }
      upd.bind(index=5, existing.id) catch { _ => () }
      let _ = upd.step() catch {
        e => raise @plugin_kit.Internal("upd_entry step: \{@debug.to_string(e)}")
      }
      self.touch_timesheet(timesheet.id, now_iso)
      self.get_entry_by_id(existing.id)
    }
    None => {
      let id = self.new_entry_id()
      let ins = self.conn.prepare(
        "INSERT INTO time_entries (" +
        "id, timesheet_id, userid, project_id, project_name, " +
        "task_id, task_name, work_date, hours, billable, note, " +
        "created_at, updated_at" +
        ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
      ) catch {
        e => raise @plugin_kit.Internal("ins_entry: \{@debug.to_string(e)}")
      }
      defer (ins.finalize() catch { _ => () })
      ins.bind(index=1, id) catch { _ => () }
      ins.bind(index=2, timesheet.id) catch { _ => () }
      ins.bind(index=3, user.userid.to_int64()) catch { _ => () }
      ins.bind(index=4, project_id.to_int64()) catch { _ => () }
      ins.bind(index=5, project_name) catch { _ => () }
      ins.bind(index=6, task_id.to_int64()) catch { _ => () }
      ins.bind(index=7, task_name) catch { _ => () }
      ins.bind(index=8, work_date) catch { _ => () }
      ins.bind(index=9, hours) catch { _ => () }
      ins.bind(index=10, if billable { 1L } else { 0L }) catch { _ => () }
      ins.bind(index=11, note) catch { _ => () }
      ins.bind(index=12, now_iso) catch { _ => () }
      ins.bind(index=13, now_iso) catch { _ => () }
      let _ = ins.step() catch {
        e => raise @plugin_kit.Internal("ins_entry step: \{@debug.to_string(e)}")
      }
      self.touch_timesheet(timesheet.id, now_iso)
      self.get_entry_by_id(id)
    }
  }
}

///|
pub fn Store::delete_timesheet_row(
  self : Store,
  user : AuthUser,
  week_start_input : String,
  project_id : Int32,
  project_name : String,
  task_id : Int32,
  task_name : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let week_start = get_week_start(week_start_input, timezone=self.timezone)
  let timesheet = self.ensure_timesheet(user, week_start)
  if is_timesheet_locked(timesheet.status) {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "本周工时已锁定，无法删除工时行")
  }
  let stmt = self.conn.prepare(
    "DELETE FROM time_entries " +
    "WHERE timesheet_id = ?1 AND project_id = ?2 AND project_name = ?3 AND task_id = ?4 AND task_name = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("del_row: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, timesheet.id) catch { _ => () }
  stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, project_name.trim().to_owned()) catch { _ => () }
  stmt.bind(index=4, task_id.to_int64()) catch { _ => () }
  stmt.bind(index=5, task_name.trim().to_owned()) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("del_row step: \{@debug.to_string(e)}")
  }
  let deleted = self.last_changes()
  self.touch_timesheet(timesheet.id, @plugin_kit.now_iso())
  deleted
}

///|
pub fn Store::copy_previous_week_rows(
  self : Store,
  user : AuthUser,
  target_week_input : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let target_week = get_week_start(target_week_input, timezone=self.timezone)
  let prev_week = add_days_ymd(target_week, -7)
  let target_sheet = self.ensure_timesheet(user, target_week)
  if is_timesheet_locked(target_sheet.status) {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "本周工时已锁定，无法复制上周排期")
  }
  let prev_sheet = match self.get_timesheet_by_user_week(user.userid, prev_week) {
    Some(s) => s
    None => return 0
  }

  let stmt = self.conn.prepare(
    "SELECT project_id, project_name, task_id, task_name, MAX(billable) AS billable " +
    "FROM time_entries WHERE timesheet_id = ?1 GROUP BY project_id, project_name, task_id, task_name",
  ) catch {
    e => raise @plugin_kit.Internal("copy_prev_sel: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, prev_sheet.id) catch { _ => () }
  let prev_rows : Array[(Int32, String, Int32, String, Bool)] = []
  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("copy_prev_sel step: \{@debug.to_string(e)}")
  }) {
    let pid : Int64 = stmt.column(index=0) catch { _ => 0L }
    let pname : String = stmt.column(index=1) catch { _ => "" }
    let tid : Int64 = stmt.column(index=2) catch { _ => 0L }
    let tname : String = stmt.column(index=3) catch { _ => "" }
    let bill : Int64 = stmt.column(index=4) catch { _ => 1L }
    prev_rows.push((pid.to_int(), pname, tid.to_int(), tname, bill != 0L))
  }
  if prev_rows.length() == 0 {
    return 0
  }

  let existing = self.list_entries_for_timesheet(target_sheet.id)
  let existing_keys : Map[String, Bool] = Map([])
  for e in existing {
    existing_keys[make_row_key(e.project_id, e.project_name, e.task_id, e.task_name)] = true
  }

  let now_iso = @plugin_kit.now_iso()
  let mut copied : Int32 = 0
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  errdefer (exec_sql(self.conn, "ROLLBACK;") catch { _ => () })
  for r in prev_rows {
    let key = make_row_key(r.0, r.1, r.2, r.3)
    if existing_keys.contains(key) {
      continue
    }
    let eid = self.new_entry_id()
    let ins = self.conn.prepare(
      "INSERT INTO time_entries (" +
      "id, timesheet_id, userid, project_id, project_name, " +
      "task_id, task_name, work_date, hours, billable, note, created_at, updated_at" +
      ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?9, '', ?10, ?11)",
    ) catch {
      e => raise @plugin_kit.Internal("copy_prev_ins: \{@debug.to_string(e)}")
    }
    ins.bind(index=1, eid) catch { _ => () }
    ins.bind(index=2, target_sheet.id) catch { _ => () }
    ins.bind(index=3, user.userid.to_int64()) catch { _ => () }
    ins.bind(index=4, r.0.to_int64()) catch { _ => () }
    ins.bind(index=5, r.1) catch { _ => () }
    ins.bind(index=6, r.2.to_int64()) catch { _ => () }
    ins.bind(index=7, r.3) catch { _ => () }
    ins.bind(index=8, target_week) catch { _ => () }
    ins.bind(index=9, if r.4 { 1L } else { 0L }) catch { _ => () }
    ins.bind(index=10, now_iso) catch { _ => () }
    ins.bind(index=11, now_iso) catch { _ => () }
    let _ = ins.step() catch { _ => false }
    ins.finalize() catch { _ => () }
    copied += 1
  }
  if copied > 0 {
    self.touch_timesheet(target_sheet.id, now_iso)
  }
  exec_sql(self.conn, "COMMIT;")
  copied
}

///|
// ==================== Running Timer ====================

///|
pub fn Store::get_running_timer(
  self : Store,
  userid : Int32,
) -> RunningTimer? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT userid, project_id, project_name, task_id, task_name, COALESCE(note, ''), billable, started_at, updated_at " +
    "FROM running_timers WHERE userid = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_timer: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_timer step: \{@debug.to_string(e)}")
  }
  if !has {
    return None
  }
  let uid : Int64 = stmt.column(index=0) catch { _ => 0L }
  let pid : Int64 = stmt.column(index=1) catch { _ => 0L }
  let pname : String = stmt.column(index=2) catch { _ => "" }
  let tid : Int64 = stmt.column(index=3) catch { _ => 0L }
  let tname : String = stmt.column(index=4) catch { _ => "" }
  let note : String = stmt.column(index=5) catch { _ => "" }
  let bill : Int64 = stmt.column(index=6) catch { _ => 1L }
  let started_at : String = stmt.column(index=7) catch { _ => "" }
  let updated_at : String = stmt.column(index=8) catch { _ => "" }
  Some({
    userid: uid.to_int(),
    project_id: pid.to_int(),
    project_name: pname,
    task_id: tid.to_int(),
    task_name: tname,
    note,
    billable: bill != 0L,
    started_at,
    updated_at,
  })
}

///|
pub fn Store::start_running_timer(
  self : Store,
  user : AuthUser,
  project_id : Int32,
  project_name_raw : String,
  task_id : Int32,
  task_name_raw : String,
  note_raw : String,
  billable : Bool,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> RunningTimer raise @plugin_kit.ApiFail {
  if self.get_running_timer(user.userid) is Some(_) {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "已有正在运行的计时器，请先停止或取消当前计时",
    )
  }
  let today = today_ymd(now_ms~, timezone=self.timezone)
  let this_week = self.ensure_timesheet(user, today)
  if is_timesheet_locked(this_week.status) {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "本周工时已提交或已通过，无法启动新计时",
    )
  }
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let p_trim = project_name_raw.trim().to_owned()
  let project_name = if p_trim != "" { p_trim } else { "未归类项目" }
  let t_trim = task_name_raw.trim().to_owned()
  let task_name = if t_trim != "" { t_trim } else { "即时计时工作" }
  let note = note_raw.trim().to_owned()

  let stmt = self.conn.prepare(
    "INSERT INTO running_timers (" +
    "userid, project_id, project_name, task_id, task_name, note, billable, started_at, updated_at" +
    ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
  ) catch {
    e => raise @plugin_kit.Internal("start_timer: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user.userid.to_int64()) catch { _ => () }
  stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, project_name) catch { _ => () }
  stmt.bind(index=4, task_id.to_int64()) catch { _ => () }
  stmt.bind(index=5, task_name) catch { _ => () }
  stmt.bind(index=6, note) catch { _ => () }
  stmt.bind(index=7, if billable { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=8, now_iso) catch { _ => () }
  stmt.bind(index=9, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("start_timer step: \{@debug.to_string(e)}")
  }

  match self.get_running_timer(user.userid) {
    Some(t) => t
    None => raise @plugin_kit.Internal("Failed to read started timer")
  }
}

///|
pub fn Store::stop_running_timer(
  self : Store,
  user : AuthUser,
  note_override : String?,
  billable_override : Bool?,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (RunningTimer, Double, TimeEntry) raise @plugin_kit.ApiFail {
  let timer = match self.get_running_timer(user.userid) {
    Some(t) => t
    None => raise @plugin_kit.BadRequest("BAD_REQUEST", "当前没有运行中的计时器")
  }
  let elapsed_sec : Int64 = match @plugin_kit.parse_iso_to_ms(timer.started_at) {
    Some(started_ms) => {
      let diff = (now_ms - started_ms) / 1000L
      if diff < 0L { 0L } else { diff }
    }
    None => 0L
  }
  let added_hours = seconds_to_billable_hours(elapsed_sec)
  let work_date = today_ymd(now_ms~, timezone=self.timezone)
  let week_start = get_week_start(work_date, timezone=self.timezone)
  let sheet = self.ensure_timesheet(user, week_start)
  if is_timesheet_locked(sheet.status) {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "本周工时已提交或已通过，请先撤回或联系管理员解锁后再结算计时",
    )
  }

  let final_note = match note_override {
    Some(n) => n.trim().to_owned()
    None => timer.note.trim().to_owned()
  }
  let final_billable = billable_override.unwrap_or(timer.billable)
  let existing = self.find_cell_entry(
    sheet.id,
    timer.project_id,
    timer.project_name,
    timer.task_id,
    timer.task_name,
    work_date,
  )
  let prev_hours = match existing {
    Some(e) => e.hours
    None => 0.0
  }
  let merged_hours = round_hours(prev_hours + added_hours)
  let merged_note = match existing {
    Some(e) if e.note != "" && final_note != "" && e.note != final_note =>
      "\{e.note}；\{final_note}"
    Some(e) => if final_note != "" { final_note } else { e.note }
    None => final_note
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  errdefer (exec_sql(self.conn, "ROLLBACK;") catch { _ => () })
  let saved = self.upsert_time_entry(
    user,
    Some(week_start),
    timer.project_id,
    timer.project_name,
    timer.task_id,
    timer.task_name,
    work_date,
    merged_hours,
    final_billable,
    merged_note,
    true,
  )
  let entry = match saved {
    Some(e) => e
    None => raise @plugin_kit.Internal("结算计时器写入工时失败")
  }
  let del = self.conn.prepare("DELETE FROM running_timers WHERE userid = ?1") catch {
    e => raise @plugin_kit.Internal("del_timer: \{@debug.to_string(e)}")
  }
  defer (del.finalize() catch { _ => () })
  del.bind(index=1, user.userid.to_int64()) catch { _ => () }
  let _ = del.step() catch { _ => false }
  exec_sql(self.conn, "COMMIT;")
  (timer, added_hours, entry)
}

///|
pub fn Store::cancel_running_timer(
  self : Store,
  userid : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM running_timers WHERE userid = ?1") catch {
    e => raise @plugin_kit.Internal("cancel_timer: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("cancel_timer step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
// ==================== Workflow & Approvals ====================

///|
pub fn Store::submit_timesheet(
  self : Store,
  user : AuthUser,
  week_input : String,
  approver_user_id : Int32?,
  department_name : String,
) -> (TimesheetRecord, Double) raise @plugin_kit.ApiFail {
  let week_start = get_week_start(week_input, timezone=self.timezone)
  let sheet = self.ensure_timesheet(user, week_start)
  if sheet.status == "submitted" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "本周周报已提交，正在等待审批")
  }
  if sheet.status == "approved" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "本周周报已审批通过，无需重复提交")
  }

  let entries = self.list_entries_for_timesheet(sheet.id)
  let mut total_hours = 0.0
  for e in entries {
    total_hours = round2(total_hours + e.hours)
  }
  if total_hours <= 0.0 {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "本周尚未填写有效工时（总工时需大于 0 小时）",
    )
  }

  let approver_val : Int32 = match approver_user_id {
    Some(id) if id > 0 => id
    _ => 0
  }
  let dept = department_name.trim().to_owned()
  let now_iso = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE timesheets SET status = 'submitted', submitted_at = ?1, reject_reason = '', " +
    "approver_user_id = NULLIF(?2, 0), department_name = ?3, updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("submit_ts: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now_iso) catch { _ => () }
  stmt.bind(index=2, approver_val.to_int64()) catch { _ => () }
  stmt.bind(index=3, dept) catch { _ => () }
  stmt.bind(index=4, now_iso) catch { _ => () }
  stmt.bind(index=5, sheet.id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("submit_ts step: \{@debug.to_string(e)}")
  }

  let updated = match self.get_timesheet_by_id(sheet.id) {
    Some(ts) => ts
    None => raise @plugin_kit.Internal("Failed to read submitted timesheet")
  }
  (updated, total_hours)
}

///|
pub fn Store::withdraw_timesheet(
  self : Store,
  user : AuthUser,
  week_input : String,
) -> TimesheetRecord raise @plugin_kit.ApiFail {
  let week_start = get_week_start(week_input, timezone=self.timezone)
  let sheet = self.ensure_timesheet(user, week_start)
  if sheet.status != "submitted" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "仅「待审批」状态的周报支持撤回")
  }
  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "UPDATE timesheets SET status = 'draft', updated_at = ?1 WHERE id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("withdraw_ts: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now_iso) catch { _ => () }
  stmt.bind(index=2, sheet.id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("withdraw_ts step: \{@debug.to_string(e)}")
  }
  match self.get_timesheet_by_id(sheet.id) {
    Some(ts) => ts
    None => raise @plugin_kit.Internal("Failed to read withdrawn timesheet")
  }
}

///|
pub fn Store::count_pending_approvals(
  self : Store,
  approver_user_id? : Int32,
) -> Int32 raise @plugin_kit.ApiFail {
  match approver_user_id {
    Some(aid) if aid > 0 => {
      let stmt = self.conn.prepare(
        "SELECT COUNT(*) FROM timesheets WHERE status = 'submitted' AND approver_user_id = ?1",
      ) catch {
        e => raise @plugin_kit.Internal("count_pending: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, aid.to_int64()) catch { _ => () }
      if (stmt.step() catch { _ => false }) {
        let c : Int64 = stmt.column(index=0) catch { _ => 0L }
        c.to_int()
      } else {
        0
      }
    }
    _ => {
      let stmt = self.conn.prepare(
        "SELECT COUNT(*) FROM timesheets WHERE status = 'submitted'",
      ) catch {
        e => raise @plugin_kit.Internal("count_pending: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      if (stmt.step() catch { _ => false }) {
        let c : Int64 = stmt.column(index=0) catch { _ => 0L }
        c.to_int()
      } else {
        0
      }
    }
  }
}

///|
pub fn Store::has_assigned_approvals(
  self : Store,
  userid : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return false
  }
  let stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM timesheets WHERE approver_user_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("has_approvals: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c > 0L
  } else {
    false
  }
}

///|
pub fn Store::list_distinct_approver_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT DISTINCT approver_user_id FROM timesheets WHERE approver_user_id IS NOT NULL AND approver_user_id > 0",
  ) catch {
    e => raise @plugin_kit.Internal("distinct_approvers: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[Int32] = []
  while (stmt.step() catch { _ => false }) {
    let id : Int64 = stmt.column(index=0) catch { _ => 0L }
    if id > 0L {
      out.push(id.to_int())
    }
  }
  out
}

///|
pub fn Store::list_approvals(
  self : Store,
  status_filter? : String,
  week_filter? : String,
  approver_user_id? : Int32,
) -> Array[ApprovalItem] raise @plugin_kit.ApiFail {
  let clauses : Array[String] = []
  let bind_vals : Array[String] = []
  let mut bind_approver : Int32? = None

  let st = status_filter.unwrap_or("").trim().to_owned()
  if st == "submitted" || st == "approved" || st == "rejected" {
    bind_vals.push(st)
    clauses.push("status = ?\{bind_vals.length()}")
  } else {
    clauses.push("status IN ('submitted', 'approved', 'rejected')")
  }

  match week_filter {
    Some(w) if w.trim().to_owned() != "" => {
      bind_vals.push(get_week_start(w, timezone=self.timezone))
      clauses.push("week_start = ?\{bind_vals.length()}")
    }
    _ => ()
  }

  let mut approver_param_idx : Int32 = 0
  if approver_user_id is Some(aid) && aid > 0 {
    bind_approver = Some(aid)
    approver_param_idx = bind_vals.length() + 1
    clauses.push("approver_user_id = ?\{approver_param_idx}")
  }

  let where_sql = if clauses.length() > 0 {
    " WHERE " + clauses.join(" AND ")
  } else {
    ""
  }
  let sql = "\{SELECT_TIMESHEET_COLS}\{where_sql} ORDER BY CASE status WHEN 'submitted' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, week_start DESC, updated_at DESC"
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_approvals: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  for i in 0..<bind_vals.length() {
    stmt.bind(index=i + 1, bind_vals[i]) catch { _ => () }
  }
  if bind_approver is Some(aid) && approver_param_idx > 0 {
    stmt.bind(index=approver_param_idx, aid.to_int64()) catch { _ => () }
  }

  let sheets : Array[TimesheetRecord] = []
  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("list_approvals step: \{@debug.to_string(e)}")
  }) {
    sheets.push(read_timesheet_row(stmt))
  }

  let out : Array[ApprovalItem] = []
  for ts in sheets {
    let cap = self.get_effective_weekly_capacity(ts.week_start).effective_weekly_capacity
    let entries = self.list_entries_for_timesheet(ts.id)
    let week_days = get_week_days(ts.week_start)
    let daily_totals : Map[String, Double] = Map([])
    for d in week_days {
      daily_totals[d] = 0.0
    }
    let proj_map : Map[String, ProjectBreakdownItem] = Map([])
    let mut total_hours = 0.0
    let mut billable_hours = 0.0

    for e in entries {
      total_hours = round2(total_hours + e.hours)
      if e.billable {
        billable_hours = round2(billable_hours + e.hours)
      }
      if daily_totals.contains(e.work_date) {
        let cur = daily_totals.get(e.work_date).unwrap_or(0.0)
        daily_totals[e.work_date] = round2(cur + e.hours)
      }
      let pk = "\{e.project_id}::\{e.project_name}"
      let cur_p = match proj_map.get(pk) {
        Some(p) => p
        None => {
          let p : ProjectBreakdownItem = {
            project_id: e.project_id,
            project_name: e.project_name,
            hours: 0.0,
            billable_hours: 0.0,
          }
          proj_map[pk] = p
          p
        }
      }
      cur_p.hours = round2(cur_p.hours + e.hours)
      if e.billable {
        cur_p.billable_hours = round2(cur_p.billable_hours + e.hours)
      }
    }

    let breakdown : Array[ProjectBreakdownItem] = []
    proj_map.each((_, v) => breakdown.push(v))
    breakdown.sort_by((a, b) => b.hours.compare(a.hours))

    out.push({
      timesheet: ts,
      total_hours,
      billable_hours,
      weekly_capacity: cap,
      daily_totals,
      project_breakdown: breakdown,
      entries,
    })
  }
  out
}

///|
pub fn Store::review_timesheet(
  self : Store,
  timesheet_id : String,
  reviewer : AuthUser,
  action : String,
  reason : String?,
) -> TimesheetRecord raise @plugin_kit.ApiFail {
  let sheet = match self.get_timesheet_by_id(timesheet_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("周报记录不存在")
  }
  let now_iso = @plugin_kit.now_iso()

  if action == "approve" {
    if sheet.status != "submitted" {
      raise @plugin_kit.BadRequest("BAD_REQUEST", "仅「待审批」状态的周报可执行通过操作")
    }
    let stmt = self.conn.prepare(
      "UPDATE timesheets SET status = 'approved', reviewed_by = ?1, reviewer_name = ?2, " +
      "reviewed_at = ?3, reject_reason = '', updated_at = ?4 WHERE id = ?5",
    ) catch {
      e => raise @plugin_kit.Internal("approve_ts: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, reviewer.userid.to_int64()) catch { _ => () }
    stmt.bind(index=2, reviewer.nickname) catch { _ => () }
    stmt.bind(index=3, now_iso) catch { _ => () }
    stmt.bind(index=4, now_iso) catch { _ => () }
    stmt.bind(index=5, sheet.id) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("approve_ts step: \{@debug.to_string(e)}")
    }
  } else if action == "reject" {
    if sheet.status != "submitted" {
      raise @plugin_kit.BadRequest("BAD_REQUEST", "仅「待审批」状态的周报可执行驳回操作")
    }
    let clean_reason = reason.unwrap_or("").trim().to_owned()
    if clean_reason == "" {
      raise @plugin_kit.BadRequest("BAD_REQUEST", "驳回周报时必须填写驳回原因")
    }
    let stmt = self.conn.prepare(
      "UPDATE timesheets SET status = 'rejected', reviewed_by = ?1, reviewer_name = ?2, " +
      "reviewed_at = ?3, reject_reason = ?4, updated_at = ?5 WHERE id = ?6",
    ) catch {
      e => raise @plugin_kit.Internal("reject_ts: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, reviewer.userid.to_int64()) catch { _ => () }
    stmt.bind(index=2, reviewer.nickname) catch { _ => () }
    stmt.bind(index=3, now_iso) catch { _ => () }
    stmt.bind(index=4, clean_reason) catch { _ => () }
    stmt.bind(index=5, now_iso) catch { _ => () }
    stmt.bind(index=6, sheet.id) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("reject_ts step: \{@debug.to_string(e)}")
    }
  } else {
    // unlock -> draft
    if sheet.status == "draft" {
      raise @plugin_kit.BadRequest("BAD_REQUEST", "该周报已是草稿状态，无需解锁")
    }
    let stmt = self.conn.prepare(
      "UPDATE timesheets SET status = 'draft', reviewed_by = ?1, reviewer_name = ?2, " +
      "reviewed_at = ?3, reject_reason = '', updated_at = ?4 WHERE id = ?5",
    ) catch {
      e => raise @plugin_kit.Internal("unlock_ts: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, reviewer.userid.to_int64()) catch { _ => () }
    stmt.bind(index=2, reviewer.nickname) catch { _ => () }
    stmt.bind(index=3, now_iso) catch { _ => () }
    stmt.bind(index=4, now_iso) catch { _ => () }
    stmt.bind(index=5, sheet.id) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("unlock_ts step: \{@debug.to_string(e)}")
    }
  }

  match self.get_timesheet_by_id(sheet.id) {
    Some(ts) => ts
    None => raise @plugin_kit.Internal("Failed to read reviewed timesheet")
  }
}

///|
// ==================== Workload & Project Reports ====================

///|
pub fn Store::get_workload_report(
  self : Store,
  week_input : String,
  only_user_id? : Int32,
) -> WorkloadReport raise @plugin_kit.ApiFail {
  let week_start = get_week_start(week_input, timezone=self.timezone)
  let week_end = get_week_end(week_start)
  let cal = self.get_effective_weekly_capacity(week_start)
  let capacity = cal.effective_weekly_capacity

  let sheets : Array[TimesheetRecord] = []
  match only_user_id {
    Some(uid) if uid > 0 => {
      let stmt = self.conn.prepare(
        "\{SELECT_TIMESHEET_COLS} WHERE week_start = ?1 AND userid = ?2 ORDER BY user_name ASC",
      ) catch {
        e => raise @plugin_kit.Internal("wl_sheets: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, week_start) catch { _ => () }
      stmt.bind(index=2, uid.to_int64()) catch { _ => () }
      while (stmt.step() catch { _ => false }) {
        sheets.push(read_timesheet_row(stmt))
      }
    }
    _ => {
      let stmt = self.conn.prepare(
        "\{SELECT_TIMESHEET_COLS} WHERE week_start = ?1 ORDER BY user_name ASC",
      ) catch {
        e => raise @plugin_kit.Internal("wl_sheets: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, week_start) catch { _ => () }
      while (stmt.step() catch { _ => false }) {
        sheets.push(read_timesheet_row(stmt))
      }
    }
  }

  let members : Array[MemberWorkload] = []
  for ts in sheets {
    let entries = self.list_entries_for_timesheet(ts.id)
    let mut total_h = 0.0
    let mut billable_h = 0.0
    let proj_map : Map[String, MemberWorkloadProject] = Map([])
    for e in entries {
      total_h = round2(total_h + e.hours)
      if e.billable {
        billable_h = round2(billable_h + e.hours)
      }
      let pk = "\{e.project_id}::\{e.project_name}"
      let cur = match proj_map.get(pk) {
        Some(p) => p
        None => {
          let p : MemberWorkloadProject = {
            project_id: e.project_id,
            project_name: e.project_name,
            hours: 0.0,
          }
          proj_map[pk] = p
          p
        }
      }
      cur.hours = round2(cur.hours + e.hours)
    }

    let util_pct = if capacity > 0.0 {
      round1(total_h / capacity * 100.0)
    } else {
      0.0
    }
    let wl_status = if capacity <= 0.0 {
      "normal"
    } else {
      classify_workload(util_pct)
    }
    let projs : Array[MemberWorkloadProject] = []
    proj_map.each((_, v) => projs.push(v))
    projs.sort_by((a, b) => b.hours.compare(a.hours))

    members.push({
      userid: ts.userid,
      user_name: if ts.user_name != "" { ts.user_name } else { "用户#\{ts.userid}" },
      user_avatar: ts.user_avatar,
      week_start,
      status: ts.status,
      total_hours: total_h,
      billable_hours: billable_h,
      capacity,
      utilization_pct: util_pct,
      workload_status: wl_status,
      projects: projs,
    })
  }

  members.sort_by((a, b) => b.utilization_pct.compare(a.utilization_pct))

  let mut sum_hours = 0.0
  let mut sum_util = 0.0
  let mut overloaded : Int32 = 0
  let mut saturated : Int32 = 0
  let mut low : Int32 = 0
  for m in members {
    sum_hours = round2(sum_hours + m.total_hours)
    sum_util += m.utilization_pct
    if m.workload_status == "overloaded" {
      overloaded += 1
    } else if m.workload_status == "saturated" {
      saturated += 1
    } else if m.workload_status == "low" {
      low += 1
    }
  }
  let avg_util = if members.length() > 0 {
    round1(sum_util / members.length().to_double())
  } else {
    0.0
  }

  {
    week_start,
    week_end,
    capacity,
    base_capacity: cal.base_weekly_capacity,
    holiday_count: cal.holiday_count,
    makeup_workday_count: cal.makeup_workday_count,
    members,
    summary: {
      member_count: members.length(),
      total_hours: sum_hours,
      avg_utilization_pct: avg_util,
      overloaded_count: overloaded,
      saturated_count: saturated,
      low_count: low,
    },
  }
}

///|
priv struct ProjAcc {
  project_id : Int32
  project_name : String
  mut total_hours : Double
  mut billable_hours : Double
  members : Map[Int32, ProjectMemberSummary]
}

///|
pub fn Store::get_project_report(
  self : Store,
  start_date : String,
  end_date : String,
  only_user_id? : Int32,
) -> ProjectReport raise @plugin_kit.ApiFail {
  let proj_map : Map[String, ProjAcc] = Map([])
  let mut grand_total = 0.0
  let mut grand_billable = 0.0

  let process_stmt = (stmt : @sqlite3.Statement) => {
    while (stmt.step() catch { _ => false }) {
      let uid : Int64 = stmt.column(index=0) catch { _ => 0L }
      let pid : Int64 = stmt.column(index=1) catch { _ => 0L }
      let pname_raw : String = stmt.column(index=2) catch { _ => "" }
      let hours_raw : Double = stmt.column(index=3) catch { _ => 0.0 }
      let bill_raw : Int64 = stmt.column(index=4) catch { _ => 1L }
      let uname_raw : String = stmt.column(index=5) catch { _ => "" }
      let uavatar : String = stmt.column(index=6) catch { _ => "" }

      let h = round_hours(hours_raw)
      let is_bill = bill_raw != 0L
      grand_total = round2(grand_total + h)
      if is_bill {
        grand_billable = round2(grand_billable + h)
      }

      let pname = if pname_raw != "" { pname_raw } else { "未归类项目" }
      let pk = "\{pid}::\{pname}"
      let proj = match proj_map.get(pk) {
        Some(p) => p
        None => {
          let p : ProjAcc = {
            project_id: pid.to_int(),
            project_name: pname,
            total_hours: 0.0,
            billable_hours: 0.0,
            members: Map([]),
          }
          proj_map[pk] = p
          p
        }
      }
      proj.total_hours = round2(proj.total_hours + h)
      if is_bill {
        proj.billable_hours = round2(proj.billable_hours + h)
      }

      let uid32 = uid.to_int()
      let m = match proj.members.get(uid32) {
        Some(existing) => existing
        None => {
          let nm : ProjectMemberSummary = {
            userid: uid32,
            user_name: if uname_raw != "" { uname_raw } else { "用户#\{uid32}" },
            user_avatar: uavatar,
            hours: 0.0,
            billable_hours: 0.0,
          }
          proj.members[uid32] = nm
          nm
        }
      }
      m.hours = round2(m.hours + h)
      if is_bill {
        m.billable_hours = round2(m.billable_hours + h)
      }
    }
  }

  match only_user_id {
    Some(uid) if uid > 0 => {
      let stmt = self.conn.prepare(
        "SELECT e.userid, e.project_id, e.project_name, e.hours, e.billable, t.user_name, t.user_avatar " +
        "FROM time_entries e JOIN timesheets t ON t.id = e.timesheet_id " +
        "WHERE e.work_date >= ?1 AND e.work_date <= ?2 AND e.userid = ?3 AND e.hours > 0 " +
        "ORDER BY e.project_name ASC",
      ) catch {
        e => raise @plugin_kit.Internal("proj_report: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, start_date) catch { _ => () }
      stmt.bind(index=2, end_date) catch { _ => () }
      stmt.bind(index=3, uid.to_int64()) catch { _ => () }
      process_stmt(stmt)
    }
    _ => {
      let stmt = self.conn.prepare(
        "SELECT e.userid, e.project_id, e.project_name, e.hours, e.billable, t.user_name, t.user_avatar " +
        "FROM time_entries e JOIN timesheets t ON t.id = e.timesheet_id " +
        "WHERE e.work_date >= ?1 AND e.work_date <= ?2 AND e.hours > 0 " +
        "ORDER BY e.project_name ASC",
      ) catch {
        e => raise @plugin_kit.Internal("proj_report: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, start_date) catch { _ => () }
      stmt.bind(index=2, end_date) catch { _ => () }
      process_stmt(stmt)
    }
  }

  let budgets = self.list_project_budgets()
  let budget_by_id : Map[String, ProjectBudgetOverview] = Map([])
  for b in budgets {
    budget_by_id[b.budget.project_id] = b
  }
  let all_time_map = self.get_project_all_time_hours_map()

  let mut total_est_cost = 0.0
  let mut total_est_rev = 0.0
  let mut has_rates = false
  let projects : Array[ProjectReportItem] = []

  proj_map.each((_, p) => {
    let non_billable = round2(p.total_hours - p.billable_hours)
    let pid_str = p.project_id.to_string()
    let b_opt = budget_by_id.get(pid_str)
    let all_time = all_time_map.get(pid_str).unwrap_or(p.total_hours)
    let budget_hours : Double? = match b_opt {
      Some(b) => Some(b.budget.budget_hours)
      None => None
    }
    let budget_days : Double? = match b_opt {
      Some(b) => Some(b.budget.budget_person_days)
      None => None
    }
    let burn_pct : Double? = match budget_hours {
      Some(bh) if bh > 0.0 => Some(round1(all_time / bh * 100.0))
      _ => None
    }
    let remaining_hours : Double? = match budget_hours {
      Some(bh) => Some(round2(bh - all_time))
      None => None
    }
    let thresh_opt : Int32? = match b_opt {
      Some(b) => Some(b.budget.alert_threshold_pct)
      None => None
    }
    let owner_opt : Int32? = match b_opt {
      Some(b) => b.budget.owner_user_id
      None => None
    }
    let budget_status = classify_budget_status(burn_pct, thresh_opt)
    let cost_rate = match b_opt {
      Some(b) => b.budget.cost_rate
      None => 0.0
    }
    let billable_rate = match b_opt {
      Some(b) => b.budget.billable_rate
      None => 0.0
    }
    let est_cost = round2(p.total_hours * cost_rate)
    let est_rev = round2(p.billable_hours * billable_rate)
    if cost_rate > 0.0 || billable_rate > 0.0 {
      has_rates = true
    }
    total_est_cost = round2(total_est_cost + est_cost)
    total_est_rev = round2(total_est_rev + est_rev)

    let mems : Array[ProjectMemberSummary] = []
    p.members.each((_, mv) => mems.push(mv))
    mems.sort_by((a, b) => b.hours.compare(a.hours))

    let bill_pct = if p.total_hours > 0.0 {
      round1(p.billable_hours / p.total_hours * 100.0)
    } else {
      0.0
    }

    projects.push({
      project_id: p.project_id,
      project_name: p.project_name,
      total_hours: p.total_hours,
      man_days: round2(p.total_hours / 8.0),
      billable_hours: p.billable_hours,
      non_billable_hours: non_billable,
      billable_pct: bill_pct,
      member_count: mems.length(),
      budget_hours,
      budget_person_days: budget_days,
      all_time_hours: all_time,
      burn_pct,
      remaining_hours,
      budget_status,
      cost_rate,
      billable_rate,
      estimated_cost: est_cost,
      estimated_revenue: est_rev,
      alert_threshold_pct: thresh_opt,
      owner_user_id: owner_opt,
      members: mems,
    })
  })

  projects.sort_by((a, b) => b.total_hours.compare(a.total_hours))

  let mut alert_count : Int32 = 0
  for b in budgets {
    if b.budget_status == "warning" || b.budget_status == "exceeded" {
      alert_count += 1
    }
  }

  let grand_bill_pct = if grand_total > 0.0 {
    round1(grand_billable / grand_total * 100.0)
  } else {
    0.0
  }

  {
    start_date,
    end_date,
    total_hours: grand_total,
    total_man_days: round2(grand_total / 8.0),
    billable_hours: grand_billable,
    billable_pct: grand_bill_pct,
    budget_summary: {
      budgeted_project_count: budgets.length(),
      alert_project_count: alert_count,
      total_estimated_cost: total_est_cost,
      total_estimated_revenue: total_est_rev,
      has_rates,
    },
    projects,
  }
}

///|
pub fn Store::import_tasks_to_week(
  self : Store,
  user : AuthUser,
  week_start_input : String,
  items : Array[ImportTaskInput],
) -> (Int32, Int32, Array[Int32]) raise @plugin_kit.ApiFail {
  let week_start = get_week_start(week_start_input, timezone=self.timezone)
  let week_days = get_week_days(week_start)
  let sheet = self.ensure_timesheet(user, week_start)
  if is_timesheet_locked(sheet.status) {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "本周工时已提交或已通过，当前锁定不可导入任务",
    )
  }

  let today = today_ymd(timezone=self.timezone)
  let fallback_day = if week_days.contains(today) { today } else { week_start }
  let existing = self.list_entries_for_timesheet(sheet.id)
  let existing_keys : Map[String, Bool] = Map([])
  for e in existing {
    existing_keys[make_row_key(e.project_id, e.project_name, e.task_id, e.task_name)] = true
  }

  let mut imported : Int32 = 0
  let mut skipped : Int32 = 0
  let touched : Array[Int32] = []

  for raw in items {
    let pname_trim = raw.project_name.trim().to_owned()
    let pname = if pname_trim != "" { pname_trim } else { "未归类项目" }
    let tname = raw.task_title.trim().to_owned()
    if tname == "" {
      continue
    }
    let row_key = make_row_key(raw.project_id, pname, raw.task_id, tname)
    let def_hours = round_hours(raw.default_hours)
    let target_day = match raw.default_day {
      Some(d) if week_days.contains(d) => d
      _ => fallback_day
    }

    if existing_keys.contains(row_key) && def_hours <= 0.0 {
      skipped += 1
      continue
    }

    let _ = self.upsert_time_entry(
      user,
      Some(week_start),
      raw.project_id,
      pname,
      raw.task_id,
      tname,
      target_day,
      def_hours,
      raw.billable,
      "",
      true,
    )
    existing_keys[row_key] = true
    imported += 1
    if raw.project_id > 0 && def_hours > 0.0 && !touched.contains(raw.project_id) {
      touched.push(raw.project_id)
    }
  }

  (imported, skipped, touched)
}

///|
pub fn Store::list_export_detail_rows(
  self : Store,
  start_date : String,
  end_date : String,
  only_user_id? : Int32,
) -> Array[ExportDetailRow] raise @plugin_kit.ApiFail {
  let budgets = self.list_project_budgets()
  let budget_by_id : Map[String, ProjectBudgetOverview] = Map([])
  for b in budgets {
    budget_by_id[b.budget.project_id] = b
  }

  let out : Array[ExportDetailRow] = []
  let collect = (stmt : @sqlite3.Statement) => {
    while (stmt.step() catch { _ => false }) {
      let work_date : String = stmt.column(index=0) catch { _ => "" }
      let uid : Int64 = stmt.column(index=1) catch { _ => 0L }
      let uname_raw : String = stmt.column(index=2) catch { _ => "" }
      let dept : String = stmt.column(index=3) catch { _ => "" }
      let pid : Int64 = stmt.column(index=4) catch { _ => 0L }
      let pname_raw : String = stmt.column(index=5) catch { _ => "" }
      let tid : Int64 = stmt.column(index=6) catch { _ => 0L }
      let tname : String = stmt.column(index=7) catch { _ => "" }
      let hours = round_hours(stmt.column(index=8) catch { _ => 0.0 })
      let bill_raw : Int64 = stmt.column(index=9) catch { _ => 1L }
      let note : String = stmt.column(index=10) catch { _ => "" }
      let status : String = stmt.column(index=11) catch { _ => "draft" }

      let billable = bill_raw != 0L
      let b_opt = budget_by_id.get(pid.to_string())
      let cost_rate = match b_opt {
        Some(b) => b.budget.cost_rate
        None => 0.0
      }
      let billable_rate = match b_opt {
        Some(b) => b.budget.billable_rate
        None => 0.0
      }
      let uid32 = uid.to_int()
      out.push({
        work_date,
        userid: uid32,
        user_name: if uname_raw != "" { uname_raw } else { "用户#\{uid32}" },
        department_name: dept,
        project_id: pid.to_int(),
        project_name: if pname_raw != "" { pname_raw } else { "未归类项目" },
        task_id: tid.to_int(),
        task_name: tname,
        hours,
        billable,
        cost_rate,
        billable_rate,
        estimated_cost: round2(hours * cost_rate),
        estimated_revenue: if billable { round2(hours * billable_rate) } else { 0.0 },
        note,
        status,
      })
    }
  }

  match only_user_id {
    Some(uid) if uid > 0 => {
      let stmt = self.conn.prepare(
        "SELECT e.work_date, e.userid, t.user_name, COALESCE(t.department_name, ''), " +
        "e.project_id, e.project_name, e.task_id, e.task_name, e.hours, e.billable, " +
        "COALESCE(e.note, ''), t.status " +
        "FROM time_entries e JOIN timesheets t ON t.id = e.timesheet_id " +
        "WHERE e.work_date >= ?1 AND e.work_date <= ?2 AND e.userid = ?3 AND e.hours > 0 " +
        "ORDER BY e.work_date ASC, t.user_name ASC, e.project_name ASC",
      ) catch {
        e => raise @plugin_kit.Internal("export_details: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, start_date) catch { _ => () }
      stmt.bind(index=2, end_date) catch { _ => () }
      stmt.bind(index=3, uid.to_int64()) catch { _ => () }
      collect(stmt)
    }
    _ => {
      let stmt = self.conn.prepare(
        "SELECT e.work_date, e.userid, t.user_name, COALESCE(t.department_name, ''), " +
        "e.project_id, e.project_name, e.task_id, e.task_name, e.hours, e.billable, " +
        "COALESCE(e.note, ''), t.status " +
        "FROM time_entries e JOIN timesheets t ON t.id = e.timesheet_id " +
        "WHERE e.work_date >= ?1 AND e.work_date <= ?2 AND e.hours > 0 " +
        "ORDER BY e.work_date ASC, t.user_name ASC, e.project_name ASC",
      ) catch {
        e => raise @plugin_kit.Internal("export_details: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, start_date) catch { _ => () }
      stmt.bind(index=2, end_date) catch { _ => () }
      collect(stmt)
    }
  }
  out
}

///|
pub fn Store::find_members_needing_reminder(
  self : Store,
  week_start_input : String,
  min_hours : Double,
) -> Array[ReminderMember] raise @plugin_kit.ApiFail {
  let week_start = get_week_start(week_start_input, timezone=self.timezone)
  let stmt = self.conn.prepare(
    "SELECT userid, MAX(user_name) AS user_name FROM timesheets GROUP BY userid",
  ) catch {
    e => raise @plugin_kit.Internal("known_users: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let known : Array[(Int32, String)] = []
  while (stmt.step() catch { _ => false }) {
    let uid : Int64 = stmt.column(index=0) catch { _ => 0L }
    let uname : String = stmt.column(index=1) catch { _ => "" }
    if uid > 0L {
      known.push((uid.to_int(), uname))
    }
  }

  let result : Array[ReminderMember] = []
  for u in known {
    let uid = u.0
    let uname = if u.1 != "" { u.1 } else { "用户#\{uid}" }
    match self.get_timesheet_by_user_week(uid, week_start) {
      None =>
        result.push({
          userid: uid,
          user_name: uname,
          status: "missing",
          logged_hours: 0.0,
        })
      Some(sheet) => {
        let sum_stmt = self.conn.prepare(
          "SELECT COALESCE(SUM(hours), 0) FROM time_entries WHERE timesheet_id = ?1",
        ) catch {
          e => raise @plugin_kit.Internal("sum_hours: \{@debug.to_string(e)}")
        }
        defer (sum_stmt.finalize() catch { _ => () })
        sum_stmt.bind(index=1, sheet.id) catch { _ => () }
        let logged = if (sum_stmt.step() catch { _ => false }) {
          round2(sum_stmt.column(index=0) catch { _ => 0.0 })
        } else {
          0.0
        }
        if sheet.status == "draft" ||
          sheet.status == "rejected" ||
          logged < min_hours {
          result.push({
            userid: uid,
            user_name: if sheet.user_name != "" { sheet.user_name } else { uname },
            status: sheet.status,
            logged_hours: logged,
          })
        }
      }
    }
  }
  result
}
