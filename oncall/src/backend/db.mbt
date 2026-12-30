///|
/// SQLite WAL persistence layer for DooTask On-Call & Shift Center.
/// 100% schema-compatible with v0.1.0 `oncall.db` for seamless in-place upgrades.
pub struct Store {
  conn : @sqlite3.Connection
  timezone : String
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
  let store : Store = { conn, timezone }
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
    stmt.column(index=0) catch { _ => "00000000" }
  } else {
    "00000000"
  }
}

///|
fn Store::new_id(
  self : Store,
  prefix : String,
) -> String raise @plugin_kit.ApiFail {
  let hex = self.random_hex(6)
  "\{prefix}_\{hex}"
}

///|
fn slugify_raw(input : String) -> String {
  let lower = input.trim().to_owned().to_lower()
  let buf = StringBuilder()
  let mut prev_dash = true
  for ch in lower {
    let is_alnum = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
    if is_alnum {
      buf.write_char(ch)
      prev_dash = false
    } else if !prev_dash {
      buf.write_char('-')
      prev_dash = true
    }
  }
  let mut s = buf.to_string()
  while s.has_prefix("-") {
    s = s[1:].to_owned()
  }
  while s.has_suffix("-") {
    s = s[:s.length() - 1].to_owned()
  }
  s
}

///|
fn Store::slugify(
  self : Store,
  input : String,
) -> String raise @plugin_kit.ApiFail {
  let cleaned = slugify_raw(input)
  if cleaned != "" {
    cleaned
  } else {
    let suffix = self.random_hex(3)
    "group-\{suffix}"
  }
}

///|
fn Store::with_immediate_tx(
  self : Store,
  body : () -> Unit raise @plugin_kit.ApiFail,
) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  errdefer {
    exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
  }
  body()
  exec_sql(self.conn, "COMMIT;")
}

///|
/// Idempotent schema initialization — 100% identical to v0.1.0 `db.ts`.
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS schedules (
    #|  id TEXT PRIMARY KEY,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  color TEXT NOT NULL DEFAULT '#84c56a',
    #|  rotation_type TEXT NOT NULL DEFAULT 'weekly',
    #|  has_backup INTEGER NOT NULL DEFAULT 1,
    #|  skip_weekends INTEGER NOT NULL DEFAULT 0,
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS shift_templates (
    #|  id TEXT PRIMARY KEY,
    #|  schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  name TEXT NOT NULL,
    #|  start_time TEXT NOT NULL,
    #|  end_time TEXT NOT NULL,
    #|  sort_order INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_shifts_schedule
    #|  ON shift_templates(schedule_id, sort_order);
    #|CREATE TABLE IF NOT EXISTS rotation_members (
    #|  id TEXT PRIMARY KEY,
    #|  schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  userid INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  user_avatar TEXT NOT NULL DEFAULT '',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  UNIQUE(schedule_id, userid)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_members_schedule
    #|  ON rotation_members(schedule_id, sort_order);
    #|CREATE TABLE IF NOT EXISTS duty_assignments (
    #|  id TEXT PRIMARY KEY,
    #|  schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  shift_id TEXT NOT NULL REFERENCES shift_templates(id) ON DELETE CASCADE,
    #|  duty_date TEXT NOT NULL,
    #|  primary_userid INTEGER NOT NULL,
    #|  primary_name TEXT NOT NULL DEFAULT '',
    #|  primary_avatar TEXT NOT NULL DEFAULT '',
    #|  backup_userid INTEGER,
    #|  backup_name TEXT NOT NULL DEFAULT '',
    #|  backup_avatar TEXT NOT NULL DEFAULT '',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  source TEXT NOT NULL DEFAULT 'manual',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(schedule_id, shift_id, duty_date)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_assignments_date
    #|  ON duty_assignments(duty_date, schedule_id);
    #|CREATE INDEX IF NOT EXISTS idx_assignments_schedule_date
    #|  ON duty_assignments(schedule_id, duty_date);
    #|CREATE TABLE IF NOT EXISTS swap_requests (
    #|  id TEXT PRIMARY KEY,
    #|  type TEXT NOT NULL,
    #|  schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  source_assignment_id TEXT NOT NULL REFERENCES duty_assignments(id) ON DELETE CASCADE,
    #|  target_assignment_id TEXT REFERENCES duty_assignments(id) ON DELETE SET NULL,
    #|  requester_userid INTEGER NOT NULL,
    #|  requester_name TEXT NOT NULL DEFAULT '',
    #|  requester_avatar TEXT NOT NULL DEFAULT '',
    #|  target_userid INTEGER NOT NULL,
    #|  target_name TEXT NOT NULL DEFAULT '',
    #|  target_avatar TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL DEFAULT 'primary',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  decision_note TEXT NOT NULL DEFAULT '',
    #|  decided_by INTEGER,
    #|  decided_at TEXT,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_swaps_target_status
    #|  ON swap_requests(target_userid, status, created_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_swaps_status_created
    #|  ON swap_requests(status, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS handovers (
    #|  id TEXT PRIMARY KEY,
    #|  schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    #|  assignment_id TEXT REFERENCES duty_assignments(id) ON DELETE SET NULL,
    #|  duty_date TEXT NOT NULL,
    #|  shift_name TEXT NOT NULL DEFAULT '',
    #|  author_userid INTEGER NOT NULL,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  author_avatar TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'normal',
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  items_json TEXT NOT NULL DEFAULT '[]',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_handovers_date
    #|  ON handovers(duty_date DESC, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
pub fn Store::count_schedules(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM schedules") catch {
    e => raise @plugin_kit.Internal("count_schedules: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_schedules step: \{@debug.to_string(e)}")
  }
  if has {
    let n : Int64 = stmt.column(index=0) catch { _ => 0L }
    n.to_int()
  } else {
    0
  }
}

///|
fn Store::insert_schedule_raw(
  self : Store,
  id : String,
  slug : String,
  name : String,
  description : String,
  color : String,
  rotation_type : String,
  has_backup : Bool,
  skip_weekends : Bool,
  active : Bool,
  created_by : Int32?,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO schedules (id, slug, name, description, color, rotation_type, has_backup, skip_weekends, active, created_by, created_at, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULLIF(?10, 0), ?11, ?12)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_schedule: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, slug) catch { _ => () }
  stmt.bind(index=3, name) catch { _ => () }
  stmt.bind(index=4, description) catch { _ => () }
  stmt.bind(index=5, color) catch { _ => () }
  stmt.bind(index=6, rotation_type) catch { _ => () }
  stmt.bind(index=7, if has_backup { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=8, if skip_weekends { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, if active { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=10, created_by.unwrap_or(0).to_int64()) catch { _ => () }
  stmt.bind(index=11, created_at) catch { _ => () }
  stmt.bind(index=12, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_schedule step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_shift_raw(
  self : Store,
  id : String,
  schedule_id : String,
  name : String,
  start_time : String,
  end_time : String,
  sort_order : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO shift_templates (id, schedule_id, name, start_time, end_time, sort_order) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_shift: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, schedule_id) catch { _ => () }
  stmt.bind(index=3, name) catch { _ => () }
  stmt.bind(index=4, start_time) catch { _ => () }
  stmt.bind(index=5, end_time) catch { _ => () }
  stmt.bind(index=6, sort_order.to_int64()) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_shift step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_member_raw(
  self : Store,
  id : String,
  schedule_id : String,
  userid : Int32,
  user_name : String,
  user_avatar : String,
  sort_order : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO rotation_members (id, schedule_id, userid, user_name, user_avatar, sort_order) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_member: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, schedule_id) catch { _ => () }
  stmt.bind(index=3, userid.to_int64()) catch { _ => () }
  stmt.bind(index=4, user_name) catch { _ => () }
  stmt.bind(index=5, user_avatar) catch { _ => () }
  stmt.bind(index=6, sort_order.to_int64()) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_member step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_assignment_raw(
  self : Store,
  id : String,
  schedule_id : String,
  shift_id : String,
  duty_date : String,
  primary_userid : Int32,
  primary_name : String,
  primary_avatar : String,
  backup_userid : Int32?,
  backup_name : String,
  backup_avatar : String,
  note : String,
  source : String,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO duty_assignments (" +
    "id, schedule_id, shift_id, duty_date, primary_userid, primary_name, primary_avatar, " +
    "backup_userid, backup_name, backup_avatar, note, source, created_at, updated_at" +
    ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULLIF(?8, 0), ?9, ?10, ?11, ?12, ?13, ?14)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_assignment: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, schedule_id) catch { _ => () }
  stmt.bind(index=3, shift_id) catch { _ => () }
  stmt.bind(index=4, duty_date) catch { _ => () }
  stmt.bind(index=5, primary_userid.to_int64()) catch { _ => () }
  stmt.bind(index=6, primary_name) catch { _ => () }
  stmt.bind(index=7, primary_avatar) catch { _ => () }
  stmt.bind(index=8, backup_userid.unwrap_or(0).to_int64()) catch { _ => () }
  stmt.bind(index=9, backup_name) catch { _ => () }
  stmt.bind(index=10, backup_avatar) catch { _ => () }
  stmt.bind(index=11, note) catch { _ => () }
  stmt.bind(index=12, source) catch { _ => () }
  stmt.bind(index=13, created_at) catch { _ => () }
  stmt.bind(index=14, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("insert_assignment step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_swap_raw(
  self : Store,
  id : String,
  req_type : String,
  schedule_id : String,
  source_assignment_id : String,
  target_assignment_id : String?,
  requester_userid : Int32,
  requester_name : String,
  requester_avatar : String,
  target_userid : Int32,
  target_name : String,
  target_avatar : String,
  role : String,
  reason : String,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO swap_requests (" +
    "id, type, schedule_id, source_assignment_id, target_assignment_id, " +
    "requester_userid, requester_name, requester_avatar, " +
    "target_userid, target_name, target_avatar, " +
    "role, reason, status, decision_note, decided_by, decided_at, created_at, updated_at" +
    ") VALUES (?1, ?2, ?3, ?4, NULLIF(?5, ''), ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'pending', '', NULL, NULL, ?14, ?15)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_swap: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, req_type) catch { _ => () }
  stmt.bind(index=3, schedule_id) catch { _ => () }
  stmt.bind(index=4, source_assignment_id) catch { _ => () }
  stmt.bind(index=5, target_assignment_id.unwrap_or("")) catch { _ => () }
  stmt.bind(index=6, requester_userid.to_int64()) catch { _ => () }
  stmt.bind(index=7, requester_name) catch { _ => () }
  stmt.bind(index=8, requester_avatar) catch { _ => () }
  stmt.bind(index=9, target_userid.to_int64()) catch { _ => () }
  stmt.bind(index=10, target_name) catch { _ => () }
  stmt.bind(index=11, target_avatar) catch { _ => () }
  stmt.bind(index=12, role) catch { _ => () }
  stmt.bind(index=13, reason) catch { _ => () }
  stmt.bind(index=14, created_at) catch { _ => () }
  stmt.bind(index=15, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_swap step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_handover_raw(
  self : Store,
  id : String,
  schedule_id : String,
  assignment_id : String?,
  duty_date : String,
  shift_name : String,
  author_userid : Int32,
  author_name : String,
  author_avatar : String,
  status : String,
  summary : String,
  items_json : String,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO handovers (" +
    "id, schedule_id, assignment_id, duty_date, shift_name, " +
    "author_userid, author_name, author_avatar, " +
    "status, summary, items_json, created_at, updated_at" +
    ") VALUES (?1, ?2, NULLIF(?3, ''), ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_handover: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, schedule_id) catch { _ => () }
  stmt.bind(index=3, assignment_id.unwrap_or("")) catch { _ => () }
  stmt.bind(index=4, duty_date) catch { _ => () }
  stmt.bind(index=5, shift_name) catch { _ => () }
  stmt.bind(index=6, author_userid.to_int64()) catch { _ => () }
  stmt.bind(index=7, author_name) catch { _ => () }
  stmt.bind(index=8, author_avatar) catch { _ => () }
  stmt.bind(index=9, status) catch { _ => () }
  stmt.bind(index=10, summary) catch { _ => () }
  stmt.bind(index=11, items_json) catch { _ => () }
  stmt.bind(index=12, created_at) catch { _ => () }
  stmt.bind(index=13, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_handover step: \{@debug.to_string(e)}")
  }
}

///|
/// Idempotent first-run demo data matching v0.1.0 `seedIfEmpty`.
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_schedules() > 0 {
    return
  }
  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let today = today_ymd(now_ms~, timezone=self.timezone)
  let this_week = get_week_start(today)
  let yesterday = add_days_ymd(today, -1)

  let users : Array[(Int32, String, String)] = [
    (1, "演示管理员", ""),
    (102, "林晨", ""),
    (103, "周敏", ""),
    (104, "陈宇", ""),
  ]

  self.with_immediate_tx(() => {
    if self.count_schedules() > 0 {
      return
    }

    // 1. 线上运维 On-Call（7x24 主备按周轮转）
    let s1 = "sched_ops_oncall"
    let sh1 = "shift_ops_24h"
    self.insert_schedule_raw(
      s1,
      "ops-oncall",
      "线上运维 On-Call",
      "核心服务 7×24 主/备值守，负责线上告警响应与紧急故障处置",
      "#84c56a",
      "weekly",
      true,
      false,
      true,
      Some(1),
      now_iso,
      now_iso,
    )
    self.insert_shift_raw(sh1, s1, "全天值守", "00:00", "24:00", 0)
    for idx in 0..<users.length() {
      let (uid, uname, uava) = users[idx]
      self.insert_member_raw("mem_ops_\{idx + 1}", s1, uid, uname, uava, idx)
    }

    // 2. 客服早晚班排班（工作日按天轮转，双班次）
    let s2 = "sched_cs_shifts"
    let sh2a = "shift_cs_day"
    let sh2b = "shift_cs_eve"
    self.insert_schedule_raw(
      s2,
      "cs-shifts",
      "客服早晚班排班",
      "客户支持早晚双班轮值，覆盖工作日 09:00-24:00 实时响应",
      "#2f7ae5",
      "daily",
      false,
      true,
      true,
      Some(1),
      now_iso,
      now_iso,
    )
    self.insert_shift_raw(sh2a, s2, "早班", "09:00", "18:00", 0)
    self.insert_shift_raw(sh2b, s2, "晚班", "18:00", "24:00", 1)
    let cs_members = [users[1], users[2], users[3], users[0]]
    for idx in 0..<cs_members.length() {
      let (uid, uname, uava) = cs_members[idx]
      self.insert_member_raw("mem_cs_\{idx + 1}", s2, uid, uname, uava, idx)
    }

    // 覆盖本周 + 下周（共 14 天）
    let mut seq : Int32 = 1
    let mut sample_swap_source_id : String? = None
    let mut today_ops_assign_id : String? = None

    for day_offset in 0..<14 {
      let date = add_days_ymd(this_week, day_offset)
      let week_idx = day_offset / 7
      let (p_id, p_name, p_ava) = users[(week_idx + 1) % users.length()]
      let (b_id, b_name, b_ava) = users[(week_idx + 2) % users.length()]
      let ops_id = "asgn_seed_\{seq}"
      seq += 1
      self.insert_assignment_raw(
        ops_id,
        s1,
        sh1,
        date,
        p_id,
        p_name,
        p_ava,
        Some(b_id),
        b_name,
        b_ava,
        if day_offset == 0 {
          "本周发布窗口期，请关注数据库慢查询告警"
        } else {
          ""
        },
        "auto",
        now_iso,
        now_iso,
      )
      if date == today {
        today_ops_assign_id = Some(ops_id)
      }
      if sample_swap_source_id is None && date >= today && p_id != users[0].0 {
        sample_swap_source_id = Some(ops_id)
      }

      if !is_weekend_ymd(date) {
        let (d_id, d_name, d_ava) = cs_members[(day_offset * 2) %
          cs_members.length()]
        let (e_id, e_name, e_ava) = cs_members[(day_offset * 2 + 1) %
          cs_members.length()]
        let id_a = "asgn_seed_\{seq}"
        seq += 1
        self.insert_assignment_raw(
          id_a,
          s2,
          sh2a,
          date,
          d_id,
          d_name,
          d_ava,
          None,
          "",
          "",
          "",
          "auto",
          now_iso,
          now_iso,
        )
        let id_b = "asgn_seed_\{seq}"
        seq += 1
        self.insert_assignment_raw(
          id_b,
          s2,
          sh2b,
          date,
          e_id,
          e_name,
          e_ava,
          None,
          "",
          "",
          "",
          "auto",
          now_iso,
          now_iso,
        )
      }
    }

    if sample_swap_source_id is Some(src_id) {
      self.insert_swap_raw(
        "swap_seed_1",
        "cover",
        s1,
        src_id,
        None,
        users[1].0,
        users[1].1,
        users[1].2,
        users[0].0,
        users[0].1,
        users[0].2,
        "primary",
        "当日下午需参加客户现场保障会议，麻烦协助代班一天，感谢！",
        now_iso,
        now_iso,
      )
    }

    let ho_items = Json::array([
      HandoverItem::{
        id: "hi_1",
        title: "排查 Redis 订单缓存大 Key 并优化 TTL",
        detail: "重点检查 order:session:* 前缀，确认是否存在未设置过期时间的写入路径。",
        done: false,
        task_created: false,
      }.to_json(),
      HandoverItem::{
        id: "hi_2",
        title: "核对备份集群定时快照校验日志",
        detail: "确认今晨 04:00 异地快照校验通过。",
        done: true,
        task_created: false,
      }.to_json(),
    ]).stringify()

    self.insert_handover_raw(
      "ho_seed_1",
      s1,
      today_ops_assign_id,
      today,
      "全天值守",
      users[1].0,
      users[1].1,
      users[1].2,
      "followup",
      "今日凌晨 02:15 触发 Redis 内存水位 82% 告警，已临时清理过期缓存键降至 61%，需后续排查大 Key 来源并调整淘汰策略。",
      ho_items,
      now_iso,
      now_iso,
    )

    self.insert_handover_raw(
      "ho_seed_2",
      s2,
      None,
      yesterday,
      "晚班",
      users[2].0,
      users[2].1,
      users[2].2,
      "normal",
      "晚班共处理 18 条客户工单，均在 SLA 时限内闭环，无未解决紧急故障。",
      "[]",
      now_iso,
      now_iso,
    )
  })
}

// ============================================================
// sys_settings
// ============================================================

///|
fn Store::get_setting_raw(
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
fn Store::set_setting_raw(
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
  let fallback : BotConfig = { userid: None, token: "", name: DEFAULT_BOT_NAME }
  match self.get_setting_raw("bot_config") {
    None => fallback
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return fallback }
      match parsed {
        Object(m) => {
          let uid = match json_opt_int(m, "userid") {
            Some(n) if n > 0 => Some(n)
            _ => None
          }
          let token = json_str(m, "token", "")
          let name = json_str(m, "name", DEFAULT_BOT_NAME)
          {
            userid: uid,
            token,
            name: if name == "" { DEFAULT_BOT_NAME } else { name },
          }
        }
        _ => fallback
      }
    }
  }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_setting_raw("bot_config", cfg.to_json().stringify())
}

///|
pub fn Store::get_reminder_config(
  self : Store,
) -> ReminderConfig raise @plugin_kit.ApiFail {
  let fallback : ReminderConfig = {
    enabled: false,
    mode: "daily",
    daily_time: "08:30",
    minutes_before: 30,
    last_sent_at: None,
  }
  match self.get_setting_raw("reminder_config") {
    None => fallback
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return fallback }
      match parsed {
        Object(m) => {
          let enabled = json_bool(m, "enabled", false)
          let mode = if json_str(m, "mode", "daily") == "before_shift" {
            "before_shift"
          } else {
            "daily"
          }
          let daily_time = json_str(m, "dailyTime", "08:30")
          let minutes_before = json_int(m, "minutesBefore", 30)
          let last_sent_at = match json_opt_str(m, "lastSentAt") {
            Some(s) if s != "" => Some(s)
            _ => None
          }
          { enabled, mode, daily_time, minutes_before, last_sent_at }
        }
        _ => fallback
      }
    }
  }
}

///|
pub fn Store::set_reminder_config(
  self : Store,
  cfg : ReminderConfig,
) -> ReminderConfig raise @plugin_kit.ApiFail {
  let mode = if cfg.mode == "before_shift" { "before_shift" } else { "daily" }
  let daily_time = if is_valid_time_str(cfg.daily_time) &&
    cfg.daily_time != "24:00" {
    cfg.daily_time
  } else {
    "08:30"
  }
  let raw_min = if cfg.minutes_before <= 0 { 30 } else { cfg.minutes_before }
  let minutes_before = if raw_min < 5 {
    5
  } else if raw_min > 240 {
    240
  } else {
    raw_min
  }
  let next : ReminderConfig = {
    enabled: cfg.enabled,
    mode,
    daily_time,
    minutes_before,
    last_sent_at: cfg.last_sent_at,
  }
  self.set_setting_raw("reminder_config", next.to_json().stringify())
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
  let list : Array[Int32] = match self.get_setting_raw("known_admin_ids") {
    None => []
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => Json::array([]) }
      match parsed {
        Array(arr) => {
          let out : Array[Int32] = []
          for item in arr {
            if item is Number(n, ..) {
              let v = n.to_int()
              if v > 0 {
                out.push(v)
              }
            }
          }
          out
        }
        _ => []
      }
    }
  }
  if list.contains(userid) {
    return
  }
  list.push(userid)
  let json_arr = Json::array(list.map(n => Json::number(n.to_double())))
  self.set_setting_raw("known_admin_ids", json_arr.stringify())
}

///|
pub fn Store::has_reminder_been_sent(
  self : Store,
  dedup_key : String,
) -> Bool raise @plugin_kit.ApiFail {
  match self.get_setting_raw("reminder_sent_log") {
    None => false
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return false }
      match parsed {
        Object(m) =>
          match m.get(dedup_key) {
            Some(String(s)) if s != "" => true
            _ => false
          }
        _ => false
      }
    }
  }
}

///|
pub fn Store::mark_reminder_sent(
  self : Store,
  dedup_key : String,
  now_iso : String,
) -> Unit raise @plugin_kit.ApiFail {
  let map : Map[String, Json] = match
    self.get_setting_raw("reminder_sent_log") {
    None => Map([])
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => Json::object(Map([])) }
      match parsed {
        Object(m) => m
        _ => Map([])
      }
    }
  }
  let entries : Array[(String, Json)] = []
  for k, v in map {
    entries.push((k, v))
  }
  let next_map : Map[String, Json] = Map([])
  let start_idx = if entries.length() > 300 { entries.length() - 250 } else { 0 }
  for i in start_idx..<entries.length() {
    let (k, v) = entries[i]
    next_map[k] = v
  }
  next_map[dedup_key] = Json::string(now_iso)
  self.set_setting_raw("reminder_sent_log", Json::object(next_map).stringify())
}

// ============================================================
// Schedules
// ============================================================

///|
pub fn Store::list_schedules(
  self : Store,
  include_inactive~ : Bool = false,
) -> Array[ScheduleGroup] raise @plugin_kit.ApiFail {
  let sql = if include_inactive {
    "SELECT id, slug, name, description, color, rotation_type, has_backup, skip_weekends, active, COALESCE(created_by, 0), created_at, updated_at FROM schedules ORDER BY created_at ASC"
  } else {
    "SELECT id, slug, name, description, color, rotation_type, has_backup, skip_weekends, active, COALESCE(created_by, 0), created_at, updated_at FROM schedules WHERE active = 1 ORDER BY created_at ASC"
  }

  let shift_map : Map[String, Array[ShiftTemplate]] = Map([])
  let st_shifts = self.conn.prepare(
    "SELECT id, schedule_id, name, start_time, end_time, sort_order FROM shift_templates ORDER BY sort_order ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_shifts: \{@debug.to_string(e)}")
  }
  defer (st_shifts.finalize() catch { _ => () })
  while (st_shifts.step() catch {
          e =>
            raise @plugin_kit.Internal("list_shifts step: \{@debug.to_string(e)}")
        }) {
    let id : String = st_shifts.column(index=0) catch { _ => "" }
    let sid : String = st_shifts.column(index=1) catch { _ => "" }
    let name : String = st_shifts.column(index=2) catch { _ => "" }
    let start_time : String = st_shifts.column(index=3) catch { _ => "" }
    let end_time : String = st_shifts.column(index=4) catch { _ => "" }
    let sort_order : Int64 = st_shifts.column(index=5) catch { _ => 0L }
    let arr = match shift_map.get(sid) {
      Some(a) => a
      None => {
        let a : Array[ShiftTemplate] = []
        shift_map[sid] = a
        a
      }
    }
    arr.push({
      id,
      schedule_id: sid,
      name,
      start_time,
      end_time,
      sort_order: sort_order.to_int(),
    })
  }

  let member_map : Map[String, Array[RotationMember]] = Map([])
  let st_mems = self.conn.prepare(
    "SELECT id, schedule_id, userid, user_name, user_avatar, sort_order FROM rotation_members ORDER BY sort_order ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_members: \{@debug.to_string(e)}")
  }
  defer (st_mems.finalize() catch { _ => () })
  while (st_mems.step() catch {
          e =>
            raise @plugin_kit.Internal(
              "list_members step: \{@debug.to_string(e)}",
            )
        }) {
    let id : String = st_mems.column(index=0) catch { _ => "" }
    let sid : String = st_mems.column(index=1) catch { _ => "" }
    let userid : Int64 = st_mems.column(index=2) catch { _ => 0L }
    let user_name : String = st_mems.column(index=3) catch { _ => "" }
    let user_avatar : String = st_mems.column(index=4) catch { _ => "" }
    let sort_order : Int64 = st_mems.column(index=5) catch { _ => 0L }
    let arr = match member_map.get(sid) {
      Some(a) => a
      None => {
        let a : Array[RotationMember] = []
        member_map[sid] = a
        a
      }
    }
    arr.push({
      id,
      schedule_id: sid,
      userid: userid.to_int(),
      user_name,
      user_avatar,
      sort_order: sort_order.to_int(),
    })
  }

  let out : Array[ScheduleGroup] = []
  let st = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_schedules: \{@debug.to_string(e)}")
  }
  defer (st.finalize() catch { _ => () })
  while (st.step() catch {
          e =>
            raise @plugin_kit.Internal(
              "list_schedules step: \{@debug.to_string(e)}",
            )
        }) {
    let id : String = st.column(index=0) catch { _ => "" }
    let slug : String = st.column(index=1) catch { _ => "" }
    let name : String = st.column(index=2) catch { _ => "" }
    let description : String = st.column(index=3) catch { _ => "" }
    let color : String = st.column(index=4) catch { _ => "#84c56a" }
    let rtype : String = st.column(index=5) catch { _ => "weekly" }
    let has_backup : Int64 = st.column(index=6) catch { _ => 1L }
    let skip_weekends : Int64 = st.column(index=7) catch { _ => 0L }
    let active : Int64 = st.column(index=8) catch { _ => 1L }
    let created_by_raw : Int64 = st.column(index=9) catch { _ => 0L }
    let created_at : String = st.column(index=10) catch { _ => "" }
    let updated_at : String = st.column(index=11) catch { _ => "" }
    out.push({
      id,
      slug,
      name,
      description,
      color,
      rotation_type: if rtype == "daily" { "daily" } else { "weekly" },
      has_backup: has_backup != 0L,
      skip_weekends: skip_weekends != 0L,
      active: active != 0L,
      created_by: if created_by_raw > 0L {
        Some(created_by_raw.to_int())
      } else {
        None
      },
      created_at,
      updated_at,
      shifts: shift_map.get(id).unwrap_or([]),
      members: member_map.get(id).unwrap_or([]),
    })
  }
  out
}

///|
pub fn Store::find_schedule_by_id_or_slug(
  self : Store,
  id_or_slug : String,
) -> ScheduleGroup? raise @plugin_kit.ApiFail {
  let all = self.list_schedules(include_inactive=true)
  for s in all {
    if s.id == id_or_slug || s.slug == id_or_slug {
      return Some(s)
    }
  }
  None
}

///|
fn Store::slug_exists(
  self : Store,
  slug : String,
  exclude_id~ : String? = None,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = match exclude_id {
    Some(eid) => {
      let s = self.conn.prepare(
        "SELECT 1 FROM schedules WHERE slug = ?1 AND id != ?2",
      ) catch {
        e => raise @plugin_kit.Internal("slug_exists: \{@debug.to_string(e)}")
      }
      s.bind(index=1, slug) catch { _ => () }
      s.bind(index=2, eid) catch { _ => () }
      s
    }
    None => {
      let s = self.conn.prepare("SELECT 1 FROM schedules WHERE slug = ?1") catch {
        e => raise @plugin_kit.Internal("slug_exists: \{@debug.to_string(e)}")
      }
      s.bind(index=1, slug) catch { _ => () }
      s
    }
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.step() catch {
    e => raise @plugin_kit.Internal("slug_exists step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::create_schedule(
  self : Store,
  input : UpsertScheduleInput,
  created_by : Int32,
) -> ScheduleGroup raise @plugin_kit.ApiFail {
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "排班组名称不能为空")
  }
  let valid_shifts : Array[ShiftTemplateInput] = []
  for s in input.shifts {
    let sn = s.name.trim().to_owned()
    if sn != "" && is_valid_time_str(s.start_time) && is_valid_time_str(s.end_time) {
      valid_shifts.push({
        id: s.id,
        name: sn,
        start_time: s.start_time.trim().to_owned(),
        end_time: s.end_time.trim().to_owned(),
      })
    }
  }
  if valid_shifts.length() == 0 {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "至少需要配置一个有效的班次模板")
  }

  let now = @plugin_kit.now_iso()
  let id = self.new_id("sched")
  let base_slug_input = match input.slug {
    Some(s) if s.trim().to_owned() != "" => s
    _ => name
  }
  let mut slug = self.slugify(base_slug_input)
  if self.slug_exists(slug) {
    let suffix = self.random_hex(2)
    slug = "\{slug}-\{suffix}"
  }

  let color = {
    let c = input.color.trim().to_owned()
    if c == "" { "#84c56a" } else { c }
  }
  let rtype = if input.rotation_type == "daily" { "daily" } else { "weekly" }

  self.with_immediate_tx(() => {
    self.insert_schedule_raw(
      id,
      slug,
      name,
      input.description.trim().to_owned(),
      color,
      rtype,
      input.has_backup,
      input.skip_weekends,
      input.active,
      Some(created_by),
      now,
      now,
    )
    for idx in 0..<valid_shifts.length() {
      let sh = valid_shifts[idx]
      let sid = self.new_id("shift")
      self.insert_shift_raw(sid, id, sh.name, sh.start_time, sh.end_time, idx)
    }
    let seen : Map[Int32, Bool] = Map([])
    let mut order : Int32 = 0
    for m in input.members {
      if m.userid <= 0 || seen.contains(m.userid) {
        continue
      }
      seen[m.userid] = true
      let mid = self.new_id("mem")
      let uname = {
        let u = m.user_name.trim().to_owned()
        if u == "" { "用户#\{m.userid}" } else { u }
      }
      self.insert_member_raw(mid, id, m.userid, uname, m.user_avatar, order)
      order += 1
    }
  })

  match self.find_schedule_by_id_or_slug(id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("Failed to read created schedule")
  }
}

///|
pub fn Store::update_schedule(
  self : Store,
  id : String,
  input : UpsertScheduleInput,
) -> ScheduleGroup? raise @plugin_kit.ApiFail {
  let existing = match self.find_schedule_by_id_or_slug(id) {
    Some(s) => s
    None => return None
  }
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "排班组名称不能为空")
  }
  let next_slug = match input.slug {
    Some(s) if s.trim().to_owned() != "" => self.slugify(s)
    _ => existing.slug
  }
  if self.slug_exists(next_slug, exclude_id=Some(existing.id)) {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "排班组标识（slug）已存在，请更换",
    )
  }

  let valid_shifts : Array[ShiftTemplateInput] = []
  for s in input.shifts {
    let sn = s.name.trim().to_owned()
    if sn != "" && is_valid_time_str(s.start_time) && is_valid_time_str(s.end_time) {
      valid_shifts.push({
        id: s.id,
        name: sn,
        start_time: s.start_time.trim().to_owned(),
        end_time: s.end_time.trim().to_owned(),
      })
    }
  }
  if valid_shifts.length() == 0 {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "至少需要保留一个有效的班次模板")
  }

  let now = @plugin_kit.now_iso()
  let color = {
    let c = input.color.trim().to_owned()
    if c == "" { existing.color } else { c }
  }
  let rtype = if input.rotation_type == "daily" { "daily" } else { "weekly" }

  self.with_immediate_tx(() => {
    let upd = self.conn.prepare(
      "UPDATE schedules SET slug = ?1, name = ?2, description = ?3, color = ?4, " +
      "rotation_type = ?5, has_backup = ?6, skip_weekends = ?7, active = ?8, updated_at = ?9 WHERE id = ?10",
    ) catch {
      e => raise @plugin_kit.Internal("update_schedule: \{@debug.to_string(e)}")
    }
    defer (upd.finalize() catch { _ => () })
    upd.bind(index=1, next_slug) catch { _ => () }
    upd.bind(index=2, name) catch { _ => () }
    upd.bind(index=3, input.description.trim().to_owned()) catch { _ => () }
    upd.bind(index=4, color) catch { _ => () }
    upd.bind(index=5, rtype) catch { _ => () }
    upd.bind(index=6, if input.has_backup { 1L } else { 0L }) catch { _ => () }
    upd.bind(index=7, if input.skip_weekends { 1L } else { 0L }) catch { _ => () }
    upd.bind(index=8, if input.active { 1L } else { 0L }) catch { _ => () }
    upd.bind(index=9, now) catch { _ => () }
    upd.bind(index=10, existing.id) catch { _ => () }
    let _ = upd.step() catch {
      e =>
        raise @plugin_kit.Internal("update_schedule step: \{@debug.to_string(e)}")
    }

    // Preserve existing shift IDs so duty_assignments remain linked
    let existing_shift_ids : Map[String, Bool] = Map([])
    for s in existing.shifts {
      existing_shift_ids[s.id] = true
    }
    let keep_ids : Map[String, Bool] = Map([])

    for idx in 0..<valid_shifts.length() {
      let sh = valid_shifts[idx]
      match sh.id {
        Some(sid) if existing_shift_ids.contains(sid) => {
          keep_ids[sid] = true
          let ust = self.conn.prepare(
            "UPDATE shift_templates SET name = ?1, start_time = ?2, end_time = ?3, sort_order = ?4 WHERE id = ?5 AND schedule_id = ?6",
          ) catch {
            e =>
              raise @plugin_kit.Internal("upd_shift: \{@debug.to_string(e)}")
          }
          defer (ust.finalize() catch { _ => () })
          ust.bind(index=1, sh.name) catch { _ => () }
          ust.bind(index=2, sh.start_time) catch { _ => () }
          ust.bind(index=3, sh.end_time) catch { _ => () }
          ust.bind(index=4, idx.to_int64()) catch { _ => () }
          ust.bind(index=5, sid) catch { _ => () }
          ust.bind(index=6, existing.id) catch { _ => () }
          let _ = ust.step() catch {
            e =>
              raise @plugin_kit.Internal(
                "upd_shift step: \{@debug.to_string(e)}",
              )
          }
        }
        _ => {
          let sid = self.new_id("shift")
          keep_ids[sid] = true
          self.insert_shift_raw(
            sid,
            existing.id,
            sh.name,
            sh.start_time,
            sh.end_time,
            idx,
          )
        }
      }
    }

    for old_id, _ in existing_shift_ids {
      if !keep_ids.contains(old_id) {
        let dst = self.conn.prepare("DELETE FROM shift_templates WHERE id = ?1") catch {
          e => raise @plugin_kit.Internal("del_shift: \{@debug.to_string(e)}")
        }
        defer (dst.finalize() catch { _ => () })
        dst.bind(index=1, old_id) catch { _ => () }
        let _ = dst.step() catch {
          e =>
            raise @plugin_kit.Internal("del_shift step: \{@debug.to_string(e)}")
        }
      }
    }

    let dm = self.conn.prepare(
      "DELETE FROM rotation_members WHERE schedule_id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("del_members: \{@debug.to_string(e)}")
    }
    defer (dm.finalize() catch { _ => () })
    dm.bind(index=1, existing.id) catch { _ => () }
    let _ = dm.step() catch {
      e => raise @plugin_kit.Internal("del_members step: \{@debug.to_string(e)}")
    }

    let seen : Map[Int32, Bool] = Map([])
    let mut order : Int32 = 0
    for m in input.members {
      if m.userid <= 0 || seen.contains(m.userid) {
        continue
      }
      seen[m.userid] = true
      let mid = self.new_id("mem")
      let uname = {
        let u = m.user_name.trim().to_owned()
        if u == "" { "用户#\{m.userid}" } else { u }
      }
      self.insert_member_raw(
        mid,
        existing.id,
        m.userid,
        uname,
        m.user_avatar,
        order,
      )
      order += 1
    }
  })

  self.find_schedule_by_id_or_slug(existing.id)
}

///|
pub fn Store::delete_schedule(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM schedules WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_schedule: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("delete_schedule step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

// ============================================================
// Duty Assignments
// ============================================================

///|
const ASSIGNMENT_SELECT_COLS : String = "a.id, a.schedule_id, s.name, s.slug, s.color, a.shift_id, t.name, t.start_time, t.end_time, a.duty_date, a.primary_userid, a.primary_name, a.primary_avatar, COALESCE(a.backup_userid, 0), a.backup_name, a.backup_avatar, a.note, a.source, a.created_at, a.updated_at"

///|
fn read_assignment_row(stmt : @sqlite3.Statement) -> DutyAssignment {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let schedule_id : String = stmt.column(index=1) catch { _ => "" }
  let schedule_name : String = stmt.column(index=2) catch { _ => "" }
  let schedule_slug : String = stmt.column(index=3) catch { _ => "" }
  let schedule_color : String = stmt.column(index=4) catch { _ => "" }
  let shift_id : String = stmt.column(index=5) catch { _ => "" }
  let shift_name : String = stmt.column(index=6) catch { _ => "" }
  let start_time : String = stmt.column(index=7) catch { _ => "" }
  let end_time : String = stmt.column(index=8) catch { _ => "" }
  let duty_date : String = stmt.column(index=9) catch { _ => "" }
  let primary_uid : Int64 = stmt.column(index=10) catch { _ => 0L }
  let primary_name : String = stmt.column(index=11) catch { _ => "" }
  let primary_avatar : String = stmt.column(index=12) catch { _ => "" }
  let backup_uid_raw : Int64 = stmt.column(index=13) catch { _ => 0L }
  let backup_name : String = stmt.column(index=14) catch { _ => "" }
  let backup_avatar : String = stmt.column(index=15) catch { _ => "" }
  let note : String = stmt.column(index=16) catch { _ => "" }
  let source : String = stmt.column(index=17) catch { _ => "manual" }
  let created_at : String = stmt.column(index=18) catch { _ => "" }
  let updated_at : String = stmt.column(index=19) catch { _ => "" }
  {
    id,
    schedule_id,
    schedule_name,
    schedule_slug,
    schedule_color,
    shift_id,
    shift_name,
    start_time,
    end_time,
    duty_date,
    primary_userid: primary_uid.to_int(),
    primary_name,
    primary_avatar,
    backup_userid: if backup_uid_raw > 0L {
      Some(backup_uid_raw.to_int())
    } else {
      None
    },
    backup_name,
    backup_avatar,
    note,
    source: if source == "" { "manual" } else { source },
    created_at,
    updated_at,
  }
}

///|
pub fn Store::list_assignments(
  self : Store,
  start_date : String,
  end_date : String,
  schedule_id~ : String? = None,
) -> Array[DutyAssignment] raise @plugin_kit.ApiFail {
  let stmt = match schedule_id {
    Some(sid) if sid != "" => {
      let s = self.conn.prepare(
        "SELECT \{ASSIGNMENT_SELECT_COLS} " +
        "FROM duty_assignments a " +
        "JOIN schedules s ON s.id = a.schedule_id " +
        "JOIN shift_templates t ON t.id = a.shift_id " +
        "WHERE a.duty_date >= ?1 AND a.duty_date <= ?2 AND a.schedule_id = ?3 " +
        "ORDER BY a.duty_date ASC, s.created_at ASC, t.sort_order ASC",
      ) catch {
        e => raise @plugin_kit.Internal("list_assignments: \{@debug.to_string(e)}")
      }
      s.bind(index=1, start_date) catch { _ => () }
      s.bind(index=2, end_date) catch { _ => () }
      s.bind(index=3, sid) catch { _ => () }
      s
    }
    _ => {
      let s = self.conn.prepare(
        "SELECT \{ASSIGNMENT_SELECT_COLS} " +
        "FROM duty_assignments a " +
        "JOIN schedules s ON s.id = a.schedule_id " +
        "JOIN shift_templates t ON t.id = a.shift_id " +
        "WHERE a.duty_date >= ?1 AND a.duty_date <= ?2 " +
        "ORDER BY a.duty_date ASC, s.created_at ASC, t.sort_order ASC",
      ) catch {
        e => raise @plugin_kit.Internal("list_assignments: \{@debug.to_string(e)}")
      }
      s.bind(index=1, start_date) catch { _ => () }
      s.bind(index=2, end_date) catch { _ => () }
      s
    }
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[DutyAssignment] = []
  while (stmt.step() catch {
          e =>
            raise @plugin_kit.Internal(
              "list_assignments step: \{@debug.to_string(e)}",
            )
        }) {
    out.push(read_assignment_row(stmt))
  }
  out
}

///|
pub fn Store::get_assignment_by_id(
  self : Store,
  id : String,
) -> DutyAssignment? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{ASSIGNMENT_SELECT_COLS} " +
    "FROM duty_assignments a " +
    "JOIN schedules s ON s.id = a.schedule_id " +
    "JOIN shift_templates t ON t.id = a.shift_id " +
    "WHERE a.id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_assignment: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_assignment step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_assignment_row(stmt))
  } else {
    None
  }
}

///|
fn Store::upsert_assignment_inner(
  self : Store,
  input : UpsertAssignmentInput,
) -> String raise @plugin_kit.ApiFail {
  if !is_valid_ymd(input.duty_date) {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "日期格式无效（应为 YYYY-MM-DD）",
    )
  }
  let now = @plugin_kit.now_iso()
  let find_stmt = self.conn.prepare(
    "SELECT id FROM duty_assignments WHERE schedule_id = ?1 AND shift_id = ?2 AND duty_date = ?3",
  ) catch {
    e => raise @plugin_kit.Internal("find_existing_asgn: \{@debug.to_string(e)}")
  }
  defer (find_stmt.finalize() catch { _ => () })
  find_stmt.bind(index=1, input.schedule_id) catch { _ => () }
  find_stmt.bind(index=2, input.shift_id) catch { _ => () }
  find_stmt.bind(index=3, input.duty_date) catch { _ => () }
  let existing_id : String? = if (find_stmt.step() catch { _ => false }) {
    let eid : String = find_stmt.column(index=0) catch { _ => "" }
    if eid != "" { Some(eid) } else { None }
  } else {
    None
  }

  let primary_name = {
    let n = input.primary_name.trim().to_owned()
    if n == "" { "用户#\{input.primary_userid}" } else { n }
  }
  let backup_uid = match input.backup_userid {
    Some(b) if b > 0 => Some(b)
    _ => None
  }
  let backup_name = match backup_uid {
    Some(b) => {
      let n = input.backup_name.trim().to_owned()
      if n == "" { "用户#\{b}" } else { n }
    }
    None => ""
  }
  let backup_avatar = match backup_uid {
    Some(_) => input.backup_avatar
    None => ""
  }
  let note = input.note.trim().to_owned()
  let source = if input.source == "" { "manual" } else { input.source }

  match existing_id {
    Some(id) => {
      let upd = self.conn.prepare(
        "UPDATE duty_assignments SET primary_userid = ?1, primary_name = ?2, primary_avatar = ?3, " +
        "backup_userid = NULLIF(?4, 0), backup_name = ?5, backup_avatar = ?6, note = ?7, source = ?8, updated_at = ?9 " +
        "WHERE id = ?10",
      ) catch {
        e => raise @plugin_kit.Internal("upd_asgn: \{@debug.to_string(e)}")
      }
      defer (upd.finalize() catch { _ => () })
      upd.bind(index=1, input.primary_userid.to_int64()) catch { _ => () }
      upd.bind(index=2, primary_name) catch { _ => () }
      upd.bind(index=3, input.primary_avatar) catch { _ => () }
      upd.bind(index=4, backup_uid.unwrap_or(0).to_int64()) catch { _ => () }
      upd.bind(index=5, backup_name) catch { _ => () }
      upd.bind(index=6, backup_avatar) catch { _ => () }
      upd.bind(index=7, note) catch { _ => () }
      upd.bind(index=8, source) catch { _ => () }
      upd.bind(index=9, now) catch { _ => () }
      upd.bind(index=10, id) catch { _ => () }
      let _ = upd.step() catch {
        e => raise @plugin_kit.Internal("upd_asgn step: \{@debug.to_string(e)}")
      }
      id
    }
    None => {
      let id = self.new_id("asgn")
      self.insert_assignment_raw(
        id,
        input.schedule_id,
        input.shift_id,
        input.duty_date,
        input.primary_userid,
        primary_name,
        input.primary_avatar,
        backup_uid,
        backup_name,
        backup_avatar,
        note,
        source,
        now,
        now,
      )
      id
    }
  }
}

///|
pub fn Store::upsert_assignment(
  self : Store,
  input : UpsertAssignmentInput,
) -> DutyAssignment raise @plugin_kit.ApiFail {
  let id = self.upsert_assignment_inner(input)
  match self.get_assignment_by_id(id) {
    Some(a) => a
    None => raise @plugin_kit.Internal("Failed to read upserted assignment")
  }
}

///|
pub fn Store::delete_assignment(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM duty_assignments WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_assignment: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "delete_assignment step: \{@debug.to_string(e)}",
      )
  }
  self.last_changes() > 0
}

///|
pub fn Store::preview_or_apply_auto_rotation(
  self : Store,
  schedule_id : String,
  start_date : String,
  end_date : String,
  start_member_index~ : Int32 = 0,
  mode~ : String = "fill_empty",
  preview~ : Bool = false,
) -> AutoGenerateResult raise @plugin_kit.ApiFail {
  let schedule = match self.find_schedule_by_id_or_slug(schedule_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("排班组不存在")
  }
  if !is_valid_ymd(start_date) || !is_valid_ymd(end_date) {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "起止日期格式无效")
  }
  if start_date > end_date {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "开始日期不能晚于结束日期")
  }

  let existing_list = self.list_assignments(
    start_date,
    end_date,
    schedule_id=Some(schedule.id),
  )
  let existing_map : Map[String, DutyAssignment] = Map([])
  for item in existing_list {
    existing_map["\{item.shift_id}:\{item.duty_date}"] = item
  }

  let items = generate_rotation_preview(
    schedule,
    start_date,
    end_date,
    start_member_index~,
    mode~,
    existing_map~,
  )

  let mut created : Int32 = 0
  let mut overwritten : Int32 = 0
  let mut skipped : Int32 = 0
  for it in items {
    if it.action == "create" {
      created += 1
    } else if it.action == "overwrite" {
      overwritten += 1
    } else {
      skipped += 1
    }
  }

  if !preview {
    self.with_immediate_tx(() => {
      for it in items {
        if it.action == "skip" {
          continue
        }
        let _ = self.upsert_assignment_inner({
          schedule_id: it.schedule_id,
          shift_id: it.shift_id,
          duty_date: it.duty_date,
          primary_userid: it.primary_userid,
          primary_name: it.primary_name,
          primary_avatar: it.primary_avatar,
          backup_userid: it.backup_userid,
          backup_name: it.backup_name,
          backup_avatar: it.backup_avatar,
          note: "",
          source: "auto",
        })
      }
    })
  }

  { items, created, overwritten, skipped }
}

///|
/// Open ecosystem API core: query active primary/backup responders at `at_ms`.
/// Returns `(timestamp_iso, items, not_found)`.
pub fn Store::query_current_oncall(
  self : Store,
  schedule~ : String? = None,
  at_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (String, Array[CurrentOncallEntry], Bool) raise @plugin_kit.ApiFail {
  let ts = @plugin_kit.format_iso_ms(at_ms)
  let today = today_ymd(now_ms=at_ms, timezone=self.timezone)
  let yesterday = add_days_ymd(today, -1)

  let target_schedules : Array[ScheduleGroup] = match schedule {
    Some(s) if s.trim().to_owned() != "" =>
      match self.find_schedule_by_id_or_slug(s.trim().to_owned()) {
        Some(found) => [found]
        None => return (ts, [], true)
      }
    _ => self.list_schedules(include_inactive=false)
  }

  let sched_filter : String? = if target_schedules.length() == 1 {
    Some(target_schedules[0].id)
  } else {
    None
  }
  let assignments = self.list_assignments(
    yesterday,
    today,
    schedule_id=sched_filter,
  )
  let items = resolve_current_oncall(
    target_schedules,
    assignments,
    now_ms=at_ms,
    timezone=self.timezone,
  )
  (ts, items, false)
}

// ============================================================
// Swap / Cover Requests (atomic transaction on approve)
// ============================================================

///|
const SWAP_SELECT_SQL : String = "SELECT sr.id, sr.type, sr.schedule_id, s.name, sr.source_assignment_id, sa.duty_date, st.name, st.start_time, st.end_time, COALESCE(sr.target_assignment_id, ''), COALESCE(ta.duty_date, ''), COALESCE(tt.name, ''), sr.requester_userid, sr.requester_name, sr.requester_avatar, sr.target_userid, sr.target_name, sr.target_avatar, sr.role, sr.reason, sr.status, sr.decision_note, COALESCE(sr.decided_by, 0), COALESCE(sr.decided_at, ''), sr.created_at, sr.updated_at FROM swap_requests sr JOIN schedules s ON s.id = sr.schedule_id JOIN duty_assignments sa ON sa.id = sr.source_assignment_id JOIN shift_templates st ON st.id = sa.shift_id LEFT JOIN duty_assignments ta ON ta.id = sr.target_assignment_id LEFT JOIN shift_templates tt ON tt.id = ta.shift_id"

///|
fn read_swap_row(stmt : @sqlite3.Statement) -> SwapRequestRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let rtype : String = stmt.column(index=1) catch { _ => "cover" }
  let schedule_id : String = stmt.column(index=2) catch { _ => "" }
  let schedule_name : String = stmt.column(index=3) catch { _ => "" }
  let source_assignment_id : String = stmt.column(index=4) catch { _ => "" }
  let source_duty_date : String = stmt.column(index=5) catch { _ => "" }
  let source_shift_name : String = stmt.column(index=6) catch { _ => "" }
  let source_start_time : String = stmt.column(index=7) catch { _ => "" }
  let source_end_time : String = stmt.column(index=8) catch { _ => "" }
  let target_asgn_raw : String = stmt.column(index=9) catch { _ => "" }
  let target_date_raw : String = stmt.column(index=10) catch { _ => "" }
  let target_shift_raw : String = stmt.column(index=11) catch { _ => "" }
  let requester_uid : Int64 = stmt.column(index=12) catch { _ => 0L }
  let requester_name : String = stmt.column(index=13) catch { _ => "" }
  let requester_avatar : String = stmt.column(index=14) catch { _ => "" }
  let target_uid : Int64 = stmt.column(index=15) catch { _ => 0L }
  let target_name : String = stmt.column(index=16) catch { _ => "" }
  let target_avatar : String = stmt.column(index=17) catch { _ => "" }
  let role : String = stmt.column(index=18) catch { _ => "primary" }
  let reason : String = stmt.column(index=19) catch { _ => "" }
  let status : String = stmt.column(index=20) catch { _ => "pending" }
  let decision_note : String = stmt.column(index=21) catch { _ => "" }
  let decided_by_raw : Int64 = stmt.column(index=22) catch { _ => 0L }
  let decided_at_raw : String = stmt.column(index=23) catch { _ => "" }
  let created_at : String = stmt.column(index=24) catch { _ => "" }
  let updated_at : String = stmt.column(index=25) catch { _ => "" }
  {
    id,
    req_type: if rtype == "swap" { "swap" } else { "cover" },
    schedule_id,
    schedule_name,
    source_assignment_id,
    source_duty_date,
    source_shift_name,
    source_start_time,
    source_end_time,
    target_assignment_id: if target_asgn_raw != "" {
      Some(target_asgn_raw)
    } else {
      None
    },
    target_duty_date: if target_date_raw != "" {
      Some(target_date_raw)
    } else {
      None
    },
    target_shift_name: if target_shift_raw != "" {
      Some(target_shift_raw)
    } else {
      None
    },
    requester_userid: requester_uid.to_int(),
    requester_name,
    requester_avatar,
    target_userid: target_uid.to_int(),
    target_name,
    target_avatar,
    role: if role == "backup" { "backup" } else { "primary" },
    reason,
    status,
    decision_note,
    decided_by: if decided_by_raw > 0L {
      Some(decided_by_raw.to_int())
    } else {
      None
    },
    decided_at: if decided_at_raw != "" { Some(decided_at_raw) } else { None },
    created_at,
    updated_at,
  }
}

///|
pub fn Store::list_swap_requests(
  self : Store,
  status~ : String = "all",
  userid~ : Int32? = None,
) -> Array[SwapRequestRecord] raise @plugin_kit.ApiFail {
  let filter_status = status != "" && status != "all"
  let filter_user = match userid {
    Some(u) if u > 0 => Some(u)
    _ => None
  }
  let stmt = match (filter_status, filter_user) {
    (true, Some(u)) => {
      let s = self.conn.prepare(
        "\{SWAP_SELECT_SQL} WHERE sr.status = ?1 AND (sr.requester_userid = ?2 OR sr.target_userid = ?3) ORDER BY sr.created_at DESC LIMIT 100",
      ) catch {
        e => raise @plugin_kit.Internal("list_swaps: \{@debug.to_string(e)}")
      }
      s.bind(index=1, status) catch { _ => () }
      s.bind(index=2, u.to_int64()) catch { _ => () }
      s.bind(index=3, u.to_int64()) catch { _ => () }
      s
    }
    (true, None) => {
      let s = self.conn.prepare(
        "\{SWAP_SELECT_SQL} WHERE sr.status = ?1 ORDER BY sr.created_at DESC LIMIT 100",
      ) catch {
        e => raise @plugin_kit.Internal("list_swaps: \{@debug.to_string(e)}")
      }
      s.bind(index=1, status) catch { _ => () }
      s
    }
    (false, Some(u)) => {
      let s = self.conn.prepare(
        "\{SWAP_SELECT_SQL} WHERE (sr.requester_userid = ?1 OR sr.target_userid = ?2) ORDER BY sr.created_at DESC LIMIT 100",
      ) catch {
        e => raise @plugin_kit.Internal("list_swaps: \{@debug.to_string(e)}")
      }
      s.bind(index=1, u.to_int64()) catch { _ => () }
      s.bind(index=2, u.to_int64()) catch { _ => () }
      s
    }
    (false, None) =>
      self.conn.prepare(
        "\{SWAP_SELECT_SQL} ORDER BY sr.created_at DESC LIMIT 100",
      ) catch {
        e => raise @plugin_kit.Internal("list_swaps: \{@debug.to_string(e)}")
      }
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[SwapRequestRecord] = []
  while (stmt.step() catch {
          e =>
            raise @plugin_kit.Internal("list_swaps step: \{@debug.to_string(e)}")
        }) {
    out.push(read_swap_row(stmt))
  }
  out
}

///|
pub fn Store::get_swap_request_by_id(
  self : Store,
  id : String,
) -> SwapRequestRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("\{SWAP_SELECT_SQL} WHERE sr.id = ?1") catch {
    e => raise @plugin_kit.Internal("get_swap: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_swap step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_swap_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::count_pending_swaps_for_user(
  self : Store,
  userid : Int32,
) -> Int32 raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return 0
  }
  let stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM swap_requests WHERE target_userid = ?1 AND status = 'pending'",
  ) catch {
    e => raise @plugin_kit.Internal("count_swaps: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_swaps step: \{@debug.to_string(e)}")
  }
  if has {
    let n : Int64 = stmt.column(index=0) catch { _ => 0L }
    n.to_int()
  } else {
    0
  }
}

///|
pub fn Store::create_swap_request(
  self : Store,
  input : CreateSwapInput,
) -> SwapRequestRecord raise @plugin_kit.ApiFail {
  let source = match self.get_assignment_by_id(input.source_assignment_id) {
    Some(a) => a
    None => raise @plugin_kit.NotFound("源排班记录不存在")
  }
  let role = if input.role == "backup" { "backup" } else { "primary" }
  let has_slot_owner = if role == "backup" {
    source.backup_userid is Some(_)
  } else {
    source.primary_userid > 0
  }
  if !has_slot_owner {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "该班次未设置对应的主/备值班人",
    )
  }
  if input.target_userid == input.requester_userid {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "不能向自己发起换班或代班申请",
    )
  }

  let req_type = if input.req_type == "swap" { "swap" } else { "cover" }
  let target_assign_id : String? = if req_type == "swap" {
    match input.target_assignment_id {
      None | Some("") =>
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "互换班次必须选择对方的排班记录",
        )
      Some(tid) => {
        let target_asgn = match self.get_assignment_by_id(tid) {
          Some(a) => a
          None => raise @plugin_kit.BadRequest("BAD_REQUEST", "目标排班记录不存在")
        }
        if target_asgn.id == source.id {
          raise @plugin_kit.BadRequest(
            "BAD_REQUEST",
            "不能与同一条排班记录互换",
          )
        }
        Some(target_asgn.id)
      }
    }
  } else {
    None
  }

  let now = @plugin_kit.now_iso()
  let id = self.new_id("swap")
  let req_name = {
    let n = input.requester_name.trim().to_owned()
    if n == "" { "用户#\{input.requester_userid}" } else { n }
  }
  let tgt_name = {
    let n = input.target_name.trim().to_owned()
    if n == "" { "用户#\{input.target_userid}" } else { n }
  }
  self.insert_swap_raw(
    id,
    req_type,
    source.schedule_id,
    source.id,
    target_assign_id,
    input.requester_userid,
    req_name,
    input.requester_avatar,
    input.target_userid,
    tgt_name,
    input.target_avatar,
    role,
    input.reason.trim().to_owned(),
    now,
    now,
  )

  match self.get_swap_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to read created swap request")
  }
}

///|
fn Store::update_assignment_primary_for_swap(
  self : Store,
  assignment_id : String,
  userid : Int32,
  name : String,
  avatar : String,
  now : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE duty_assignments SET primary_userid = ?1, primary_name = ?2, primary_avatar = ?3, source = 'swap', updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("swap_upd_primary: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  stmt.bind(index=2, name) catch { _ => () }
  stmt.bind(index=3, avatar) catch { _ => () }
  stmt.bind(index=4, now) catch { _ => () }
  stmt.bind(index=5, assignment_id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("swap_upd_primary step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::update_assignment_backup_for_swap(
  self : Store,
  assignment_id : String,
  userid : Int32?,
  name : String,
  avatar : String,
  now : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE duty_assignments SET backup_userid = NULLIF(?1, 0), backup_name = ?2, backup_avatar = ?3, source = 'swap', updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("swap_upd_backup: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.unwrap_or(0).to_int64()) catch { _ => () }
  stmt.bind(index=2, name) catch { _ => () }
  stmt.bind(index=3, avatar) catch { _ => () }
  stmt.bind(index=4, now) catch { _ => () }
  stmt.bind(index=5, assignment_id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("swap_upd_backup step: \{@debug.to_string(e)}")
  }
}

///|
/// Atomically approve a swap or cover request and update `duty_assignments`.
pub fn Store::approve_swap_request(
  self : Store,
  id : String,
  decided_by : Int32,
  is_admin : Bool,
) -> SwapRequestRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()

  self.with_immediate_tx(() => {
    let req = match self.get_swap_request_by_id(id) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("换班/代班申请不存在")
    }
    if req.status != "pending" {
      raise @plugin_kit.BadRequest("BAD_REQUEST", "该申请已处理，无法重复操作")
    }
    if !is_admin && req.target_userid != decided_by {
      raise @plugin_kit.Forbidden("仅目标值班同事或管理员可同意此申请")
    }
    let source = match self.get_assignment_by_id(req.source_assignment_id) {
      Some(a) => a
      None => raise @plugin_kit.BadRequest("BAD_REQUEST", "源排班记录已被删除")
    }

    if req.req_type == "cover" {
      if req.role == "backup" {
        self.update_assignment_backup_for_swap(
          source.id,
          Some(req.target_userid),
          req.target_name,
          req.target_avatar,
          now,
        )
      } else {
        self.update_assignment_primary_for_swap(
          source.id,
          req.target_userid,
          req.target_name,
          req.target_avatar,
          now,
        )
      }
    } else {
      let tid = match req.target_assignment_id {
        Some(t) if t != "" => t
        _ =>
          raise @plugin_kit.BadRequest(
            "BAD_REQUEST",
            "缺少互换的目标排班记录",
          )
      }
      let target = match self.get_assignment_by_id(tid) {
        Some(a) => a
        None =>
          raise @plugin_kit.BadRequest("BAD_REQUEST", "目标排班记录已被删除")
      }
      if req.role == "backup" {
        let s_uid = source.backup_userid.unwrap_or(req.requester_userid)
        let s_name = if source.backup_name != "" {
          source.backup_name
        } else {
          req.requester_name
        }
        let s_ava = if source.backup_avatar != "" {
          source.backup_avatar
        } else {
          req.requester_avatar
        }
        let t_uid = target.backup_userid.unwrap_or(req.target_userid)
        let t_name = if target.backup_name != "" {
          target.backup_name
        } else {
          req.target_name
        }
        let t_ava = if target.backup_avatar != "" {
          target.backup_avatar
        } else {
          req.target_avatar
        }
        self.update_assignment_backup_for_swap(
          source.id,
          Some(t_uid),
          t_name,
          t_ava,
          now,
        )
        self.update_assignment_backup_for_swap(
          target.id,
          Some(s_uid),
          s_name,
          s_ava,
          now,
        )
      } else {
        self.update_assignment_primary_for_swap(
          source.id,
          target.primary_userid,
          target.primary_name,
          target.primary_avatar,
          now,
        )
        self.update_assignment_primary_for_swap(
          target.id,
          source.primary_userid,
          source.primary_name,
          source.primary_avatar,
          now,
        )
      }
    }

    let upd = self.conn.prepare(
      "UPDATE swap_requests SET status = 'approved', decided_by = ?1, decided_at = ?2, updated_at = ?3 WHERE id = ?4",
    ) catch {
      e => raise @plugin_kit.Internal("approve_swap_upd: \{@debug.to_string(e)}")
    }
    defer (upd.finalize() catch { _ => () })
    upd.bind(index=1, decided_by.to_int64()) catch { _ => () }
    upd.bind(index=2, now) catch { _ => () }
    upd.bind(index=3, now) catch { _ => () }
    upd.bind(index=4, id) catch { _ => () }
    let _ = upd.step() catch {
      e =>
        raise @plugin_kit.Internal("approve_swap_upd step: \{@debug.to_string(e)}")
    }
  })

  match self.get_swap_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to read approved swap")
  }
}

///|
pub fn Store::reject_swap_request(
  self : Store,
  id : String,
  decided_by : Int32,
  is_admin : Bool,
  decision_note~ : String = "",
) -> SwapRequestRecord raise @plugin_kit.ApiFail {
  let req = match self.get_swap_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("换班/代班申请不存在")
  }
  if req.status != "pending" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "该申请已处理")
  }
  if !is_admin && req.target_userid != decided_by {
    raise @plugin_kit.Forbidden("仅目标值班同事或管理员可拒绝此申请")
  }
  let now = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "UPDATE swap_requests SET status = 'rejected', decision_note = ?1, decided_by = ?2, decided_at = ?3, updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("reject_swap: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, decision_note.trim().to_owned()) catch { _ => () }
  stmt.bind(index=2, decided_by.to_int64()) catch { _ => () }
  stmt.bind(index=3, now) catch { _ => () }
  stmt.bind(index=4, now) catch { _ => () }
  stmt.bind(index=5, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("reject_swap step: \{@debug.to_string(e)}")
  }
  match self.get_swap_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to read rejected swap")
  }
}

///|
pub fn Store::cancel_swap_request(
  self : Store,
  id : String,
  actor_userid : Int32,
  is_admin : Bool,
) -> SwapRequestRecord raise @plugin_kit.ApiFail {
  let req = match self.get_swap_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("换班/代班申请不存在")
  }
  if req.status != "pending" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "仅待处理申请可撤回")
  }
  if !is_admin && req.requester_userid != actor_userid {
    raise @plugin_kit.Forbidden("仅发起人或管理员可撤回此申请")
  }
  let now = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "UPDATE swap_requests SET status = 'cancelled', updated_at = ?1 WHERE id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("cancel_swap: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now) catch { _ => () }
  stmt.bind(index=2, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("cancel_swap step: \{@debug.to_string(e)}")
  }
  match self.get_swap_request_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to read cancelled swap")
  }
}

// ============================================================
// Handover Logs
// ============================================================

///|
fn parse_handover_items(raw : String) -> Array[HandoverItem] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(arr) => {
      let out : Array[HandoverItem] = []
      let mut idx : Int32 = 1
      for elem in arr {
        if elem is Object(m) {
          let title = json_str(m, "title", "").trim().to_owned()
          if title == "" {
            continue
          }
          let id = {
            let s = json_str(m, "id", "").trim().to_owned()
            if s == "" { "hi_\{idx}" } else { s }
          }
          idx += 1
          let detail = json_str(m, "detail", "").trim().to_owned()
          let done = json_bool(m, "done", false)
          let task_created = json_bool(m, "taskCreated", false)
          out.push({ id, title, detail, done, task_created })
        }
      }
      out
    }
    _ => []
  }
}

///|
const HANDOVER_SELECT_COLS : String = "h.id, h.schedule_id, s.name, s.color, COALESCE(h.assignment_id, ''), h.duty_date, h.shift_name, h.author_userid, h.author_name, h.author_avatar, h.status, h.summary, h.items_json, h.created_at, h.updated_at"

///|
fn read_handover_row(stmt : @sqlite3.Statement) -> HandoverRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let schedule_id : String = stmt.column(index=1) catch { _ => "" }
  let schedule_name : String = stmt.column(index=2) catch { _ => "" }
  let schedule_color : String = stmt.column(index=3) catch { _ => "#84c56a" }
  let asgn_raw : String = stmt.column(index=4) catch { _ => "" }
  let duty_date : String = stmt.column(index=5) catch { _ => "" }
  let shift_name : String = stmt.column(index=6) catch { _ => "" }
  let author_uid : Int64 = stmt.column(index=7) catch { _ => 0L }
  let author_name : String = stmt.column(index=8) catch { _ => "" }
  let author_avatar : String = stmt.column(index=9) catch { _ => "" }
  let status : String = stmt.column(index=10) catch { _ => "normal" }
  let summary : String = stmt.column(index=11) catch { _ => "" }
  let items_json : String = stmt.column(index=12) catch { _ => "[]" }
  let created_at : String = stmt.column(index=13) catch { _ => "" }
  let updated_at : String = stmt.column(index=14) catch { _ => "" }
  {
    id,
    schedule_id,
    schedule_name,
    schedule_color,
    assignment_id: if asgn_raw != "" { Some(asgn_raw) } else { None },
    duty_date,
    shift_name,
    author_userid: author_uid.to_int(),
    author_name,
    author_avatar,
    status: if status == "" { "normal" } else { status },
    summary,
    items: parse_handover_items(items_json),
    created_at,
    updated_at,
  }
}

///|
pub fn Store::list_handovers(
  self : Store,
  schedule_id~ : String? = None,
) -> Array[HandoverRecord] raise @plugin_kit.ApiFail {
  let stmt = match schedule_id {
    Some(sid) if sid != "" => {
      let s = self.conn.prepare(
        "SELECT \{HANDOVER_SELECT_COLS} FROM handovers h JOIN schedules s ON s.id = h.schedule_id WHERE h.schedule_id = ?1 ORDER BY h.duty_date DESC, h.created_at DESC LIMIT 100",
      ) catch {
        e => raise @plugin_kit.Internal("list_handovers: \{@debug.to_string(e)}")
      }
      s.bind(index=1, sid) catch { _ => () }
      s
    }
    _ =>
      self.conn.prepare(
        "SELECT \{HANDOVER_SELECT_COLS} FROM handovers h JOIN schedules s ON s.id = h.schedule_id ORDER BY h.duty_date DESC, h.created_at DESC LIMIT 100",
      ) catch {
        e => raise @plugin_kit.Internal("list_handovers: \{@debug.to_string(e)}")
      }
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[HandoverRecord] = []
  while (stmt.step() catch {
          e =>
            raise @plugin_kit.Internal(
              "list_handovers step: \{@debug.to_string(e)}",
            )
        }) {
    out.push(read_handover_row(stmt))
  }
  out
}

///|
pub fn Store::get_handover_by_id(
  self : Store,
  id : String,
) -> HandoverRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{HANDOVER_SELECT_COLS} FROM handovers h JOIN schedules s ON s.id = h.schedule_id WHERE h.id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_handover: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_handover step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_handover_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_handover(
  self : Store,
  input : CreateHandoverInput,
) -> HandoverRecord raise @plugin_kit.ApiFail {
  if !is_valid_ymd(input.duty_date) {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "日期格式无效")
  }
  let now = @plugin_kit.now_iso()
  let id = self.new_id("ho")
  let normalized_items : Array[Json] = []
  for it in input.items {
    let title = it.title.trim().to_owned()
    if title == "" {
      continue
    }
    let item_id = if it.id.trim().to_owned() != "" {
      it.id.trim().to_owned()
    } else {
      self.new_id("hi")
    }
    normalized_items.push(
      HandoverItem::{
        id: item_id,
        title,
        detail: it.detail.trim().to_owned(),
        done: it.done,
        task_created: false,
      }.to_json(),
    )
  }
  let author_name = {
    let n = input.author_name.trim().to_owned()
    if n == "" { "用户#\{input.author_userid}" } else { n }
  }
  self.insert_handover_raw(
    id,
    input.schedule_id,
    input.assignment_id,
    input.duty_date,
    input.shift_name.trim().to_owned(),
    input.author_userid,
    author_name,
    input.author_avatar,
    input.status,
    input.summary.trim().to_owned(),
    Json::array(normalized_items).stringify(),
    now,
    now,
  )
  match self.get_handover_by_id(id) {
    Some(h) => h
    None => raise @plugin_kit.Internal("Failed to read created handover")
  }
}

///|
pub fn Store::update_handover(
  self : Store,
  id : String,
  status~ : String? = None,
  summary~ : String? = None,
  items~ : Array[HandoverItem]? = None,
) -> HandoverRecord? raise @plugin_kit.ApiFail {
  let existing = match self.get_handover_by_id(id) {
    Some(h) => h
    None => return None
  }
  let now = @plugin_kit.now_iso()
  let next_status = match status {
    Some("warning") => "warning"
    Some("followup") => "followup"
    Some("normal") => "normal"
    _ => existing.status
  }
  let next_summary = match summary {
    Some(s) => s.trim().to_owned()
    None => existing.summary
  }
  let next_items_json = match items {
    Some(list) => {
      let arr : Array[Json] = []
      for it in list {
        let title = it.title.trim().to_owned()
        if title == "" {
          continue
        }
        let item_id = if it.id.trim().to_owned() != "" {
          it.id.trim().to_owned()
        } else {
          self.new_id("hi")
        }
        arr.push(
          HandoverItem::{
            id: item_id,
            title,
            detail: it.detail.trim().to_owned(),
            done: it.done,
            task_created: it.task_created,
          }.to_json(),
        )
      }
      Json::array(arr).stringify()
    }
    None => Json::array(existing.items.map(it => it.to_json())).stringify()
  }

  let stmt = self.conn.prepare(
    "UPDATE handovers SET status = ?1, summary = ?2, items_json = ?3, updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("update_handover: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_status) catch { _ => () }
  stmt.bind(index=2, next_summary) catch { _ => () }
  stmt.bind(index=3, next_items_json) catch { _ => () }
  stmt.bind(index=4, now) catch { _ => () }
  stmt.bind(index=5, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("update_handover step: \{@debug.to_string(e)}")
  }
  self.get_handover_by_id(id)
}

///|
pub fn Store::delete_handover(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM handovers WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_handover: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("delete_handover step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}
