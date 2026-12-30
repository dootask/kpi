///|
/// SQLite WAL persistence layer for DooTask Bookings.
pub struct Store {
  conn : @sqlite3.Connection
  default_timezone : String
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
/// Open SQLite database at `db_path`, configure WAL + PRAGMAs, run idempotent schema & optional seed.
pub fn Store::open(
  db_path : String,
  default_timezone~ : String = DEFAULT_TIMEZONE,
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
  let store : Store = {
    conn,
    default_timezone: resolve_timezone(default_timezone),
  }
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
    e => raise @plugin_kit.Internal("journal_mode prepare: \{@debug.to_string(e)}")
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
fn Store::random_hex_sync(
  self : Store,
  num_bytes : Int32,
) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT lower(hex(randomblob(?1)))") catch {
    e => raise @plugin_kit.Internal("random_hex prepare: \{@debug.to_string(e)}")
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
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS event_types (
    #|  id TEXT PRIMARY KEY,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  duration_minutes INTEGER NOT NULL DEFAULT 30,
    #|  buffer_before_minutes INTEGER NOT NULL DEFAULT 0,
    #|  buffer_after_minutes INTEGER NOT NULL DEFAULT 10,
    #|  daily_limit INTEGER NOT NULL DEFAULT 8,
    #|  min_notice_hours INTEGER NOT NULL DEFAULT 2,
    #|  max_advance_days INTEGER NOT NULL DEFAULT 30,
    #|  meeting_type TEXT NOT NULL DEFAULT 'online',
    #|  meeting_location TEXT NOT NULL DEFAULT '',
    #|  assignment_mode TEXT NOT NULL DEFAULT 'individual',
    #|  owner_id INTEGER NOT NULL DEFAULT 1,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  host_users_json TEXT NOT NULL DEFAULT '[]',
    #|  custom_questions_json TEXT NOT NULL DEFAULT '[]',
    #|  color TEXT NOT NULL DEFAULT '#84c56a',
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  created_by INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_event_types_owner
    #|  ON event_types(owner_id, is_active);
    #|CREATE TABLE IF NOT EXISTS availability_schedules (
    #|  user_id INTEGER PRIMARY KEY,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  weekly_hours_json TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS availability_exceptions (
    #|  id TEXT PRIMARY KEY,
    #|  user_id INTEGER NOT NULL,
    #|  date TEXT NOT NULL,
    #|  is_unavailable INTEGER NOT NULL DEFAULT 1,
    #|  slots_json TEXT NOT NULL DEFAULT '[]',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(user_id, date)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_avail_exceptions_user_date
    #|  ON availability_exceptions(user_id, date);
    #|CREATE TABLE IF NOT EXISTS bookings (
    #|  id TEXT PRIMARY KEY,
    #|  booking_code TEXT NOT NULL UNIQUE,
    #|  manage_token TEXT NOT NULL UNIQUE,
    #|  event_type_id TEXT NOT NULL REFERENCES event_types(id) ON DELETE RESTRICT,
    #|  event_title TEXT NOT NULL,
    #|  event_slug TEXT NOT NULL,
    #|  duration_minutes INTEGER NOT NULL,
    #|  buffer_before_minutes INTEGER NOT NULL DEFAULT 0,
    #|  buffer_after_minutes INTEGER NOT NULL DEFAULT 0,
    #|  meeting_type TEXT NOT NULL DEFAULT 'online',
    #|  meeting_location TEXT NOT NULL DEFAULT '',
    #|  host_user_id INTEGER NOT NULL,
    #|  host_user_name TEXT NOT NULL DEFAULT '',
    #|  host_user_avatar TEXT NOT NULL DEFAULT '',
    #|  guest_name TEXT NOT NULL,
    #|  guest_contact TEXT NOT NULL,
    #|  guest_email TEXT NOT NULL DEFAULT '',
    #|  guest_phone TEXT NOT NULL DEFAULT '',
    #|  guest_notes TEXT NOT NULL DEFAULT '',
    #|  answers_json TEXT NOT NULL DEFAULT '{}',
    #|  host_notes TEXT NOT NULL DEFAULT '',
    #|  start_time TEXT NOT NULL,
    #|  end_time TEXT NOT NULL,
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  status TEXT NOT NULL DEFAULT 'confirmed',
    #|  cancel_reason TEXT NOT NULL DEFAULT '',
    #|  cancelled_by TEXT NOT NULL DEFAULT '',
    #|  reminder_sent_at TEXT,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_bookings_host_status_start
    #|  ON bookings(host_user_id, status, start_time);
    #|CREATE INDEX IF NOT EXISTS idx_bookings_event_status_start
    #|  ON bookings(event_type_id, status, start_time);
    #|CREATE INDEX IF NOT EXISTS idx_bookings_status_start
    #|  ON bookings(status, start_time);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
pub fn Store::count_event_types(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM event_types") catch {
    e => raise @plugin_kit.Internal("count_event_types: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_event_types step: \{@debug.to_string(e)}")
  }
  if has {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c.to_int()
  } else {
    0
  }
}

///|
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_event_types() > 0 {
    return
  }
  let tz = self.default_timezone
  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let today_parts = get_zoned_parts(now_ms, timezone=tz)
  let today = today_parts.iso_date
  let year = today[:4].to_owned()

  let today_later_start_ms = ((now_ms + 2L * 3_600_000L) / 3_600_000L) *
    3_600_000L
  let today_later_end_ms = today_later_start_ms + 30L * 60_000L

  let tomorrow_iso = add_days_iso_date(today, 1)
  let tomorrow_start_ms = zoned_local_to_utc_ms(
    tomorrow_iso,
    "10:00",
    timezone=tz,
  )
  let tomorrow_end_ms = tomorrow_start_ms + 45L * 60_000L

  let plus3_iso = add_days_iso_date(today, 3)
  let plus3_start_ms = zoned_local_to_utc_ms(plus3_iso, "15:00", timezone=tz)
  let plus3_end_ms = plus3_start_ms + 15L * 60_000L

  let yesterday_iso = add_days_iso_date(today, -1)
  let yesterday_start_ms = zoned_local_to_utc_ms(
    yesterday_iso,
    "14:30",
    timezone=tz,
  )
  let yesterday_end_ms = yesterday_start_ms + 30L * 60_000L

  let holiday_date = add_days_iso_date(today, 12)
  let weekly_json = weekly_hours_to_json(default_weekly_hours()).stringify()

  self.with_immediate_tx(() => {
    if self.count_event_types() > 0 {
      return
    }
    // 1. Default availability schedules
    self.insert_avail_ignore(1, "张明（解决方案顾问）", tz, weekly_json, now_iso)
    self.insert_avail_ignore(2, "陈思远（技术面试官）", tz, weekly_json, now_iso)
    self.insert_avail_ignore(3, "林晓雨（客户成功经理）", tz, weekly_json, now_iso)

    // 2. Sample exception day
    self.insert_exception_ignore(
      "exc_demo_001",
      1,
      holiday_date,
      true,
      "[]",
      "季度客户峰会外出（全天不可约）",
      now_iso,
    )

    // 3. Three sample event types
    let hosts_demo_1 = Json::array([
      UserLite::{
        userid: 1,
        nickname: "张明（解决方案顾问）",
        email: "",
        avatar: "",
      }.to_json(),
      UserLite::{
        userid: 3,
        nickname: "林晓雨（客户成功经理）",
        email: "",
        avatar: "",
      }.to_json(),
    ]).stringify()
    let qs_demo_1 = Json::array([
      CustomQuestion::{
        id: "q_company",
        label: "公司 / 团队名称",
        qtype: "text",
        required: true,
        placeholder: "例如：星辰科技有限公司",
        options: [],
      }.to_json(),
      CustomQuestion::{
        id: "q_scale",
        label: "团队人数规模",
        qtype: "select",
        required: true,
        placeholder: "",
        options: ["50人以内", "50-200人", "200-1000人", "1000人以上"],
      }.to_json(),
      CustomQuestion::{
        id: "q_focus",
        label: "重点关注的业务场景",
        qtype: "textarea",
        required: false,
        placeholder: "例如：私有化部署、IM 协同、审批或 AI 助手集成",
        options: [],
      }.to_json(),
    ]).stringify()

    self.insert_event_type_row(
      "evt_demo_001",
      "product-demo-30m",
      "30分钟产品演示",
      "面向企业客户与团队负责人，30 分钟深度演示企业协同办公、私有化部署与插件生态方案。",
      30,
      5,
      10,
      8,
      1,
      30,
      "online",
      "https://meet.example.com/demo-room",
      "round_robin",
      1,
      "张明（解决方案顾问）",
      "",
      hosts_demo_1,
      qs_demo_1,
      "#84c56a",
      true,
      tz,
      1,
      now_iso,
      now_iso,
    )

    let hosts_demo_2 = Json::array([
      UserLite::{
        userid: 2,
        nickname: "陈思远（技术面试官）",
        email: "",
        avatar: "",
      }.to_json(),
      UserLite::{
        userid: 1,
        nickname: "张明（解决方案顾问）",
        email: "",
        avatar: "",
      }.to_json(),
    ]).stringify()
    let qs_demo_2 = Json::array([
      CustomQuestion::{
        id: "q_role",
        label: "应聘岗位方向",
        qtype: "select",
        required: true,
        placeholder: "",
        options: [
          "全栈工程师 (TS/Node)",
          "前端资深工程师",
          "后端架构师 (Go)",
          "AI 应用工程师",
        ],
      }.to_json(),
      CustomQuestion::{
        id: "q_portfolio",
        label: "GitHub / 作品集或简历链接",
        qtype: "text",
        required: false,
        placeholder: "https://github.com/...",
        options: [],
      }.to_json(),
    ]).stringify()

    self.insert_event_type_row(
      "evt_demo_002",
      "tech-interview-45m",
      "45分钟技术面",
      "研发岗位一线技术面试（含架构设计、工程实践与代码思路探讨），请提前 5 分钟调试麦克风与屏幕共享。",
      45,
      10,
      15,
      4,
      2,
      21,
      "online",
      "https://meet.example.com/interview-tech",
      "round_robin",
      2,
      "陈思远（技术面试官）",
      "",
      hosts_demo_2,
      qs_demo_2,
      "#2f7ae5",
      true,
      tz,
      1,
      now_iso,
      now_iso,
    )

    let hosts_demo_3 = Json::array([
      UserLite::{
        userid: 1,
        nickname: "张明（解决方案顾问）",
        email: "",
        avatar: "",
      }.to_json(),
    ]).stringify()
    let qs_demo_3 = Json::array([
      CustomQuestion::{
        id: "q_topic",
        label: "本次咨询核心问题",
        qtype: "text",
        required: true,
        placeholder: "简述您想了解或排查的问题",
        options: [],
      }.to_json(),
    ]).stringify()

    self.insert_event_type_row(
      "evt_demo_003",
      "quick-consult-15m",
      "15分钟快速咨询",
      "适合老客户技术支持排查、版本升级答疑或商务报价快速沟通，支持电话直连或线上快会。",
      15,
      0,
      5,
      12,
      1,
      14,
      "phone",
      "400-820-6688 转 802（预约成功后顾问将准时致电）",
      "individual",
      1,
      "张明（解决方案顾问）",
      "",
      hosts_demo_3,
      qs_demo_3,
      "#f5a524",
      true,
      tz,
      1,
      now_iso,
      now_iso,
    )

    // 4. Four sample bookings
    let ans_1 : Map[String, String] = Map([])
    ans_1["q_company"] = "星辰智能科技"
    ans_1["q_scale"] = "200-1000人"
    ans_1["q_focus"] = "私有化部署、权限隔离与审批流集成"
    self.insert_booking_row(
      "bk_demo_001",
      "BK-\{year}0001",
      "mng_demo_token_0001_a8f9c2e1",
      "evt_demo_001",
      "30分钟产品演示",
      "product-demo-30m",
      30,
      5,
      10,
      "online",
      "https://meet.example.com/demo-room",
      1,
      "张明（解决方案顾问）",
      "",
      "周晨曦",
      "zhouchenxi@xingchen.io",
      "zhouchenxi@xingchen.io",
      "138-0013-8801",
      "希望重点看私有化 Docker 部署和 SSO 单点登录方案。",
      answers_to_json(ans_1).stringify(),
      "客户预算明确，会前已同步发送产品白皮书。",
      @plugin_kit.format_iso_ms(today_later_start_ms),
      @plugin_kit.format_iso_ms(today_later_end_ms),
      tz,
      "confirmed",
      "",
      "",
      "",
      now_iso,
      now_iso,
    )

    let ans_2 : Map[String, String] = Map([])
    ans_2["q_role"] = "全栈工程师 (TS/Node)"
    ans_2["q_portfolio"] = "https://github.com/lujiahe-dev"
    self.insert_booking_row(
      "bk_demo_002",
      "BK-\{year}0002",
      "mng_demo_token_0002_b7d4e6f2",
      "evt_demo_002",
      "45分钟技术面",
      "tech-interview-45m",
      45,
      10,
      15,
      "online",
      "https://meet.example.com/interview-tech",
      2,
      "陈思远（技术面试官）",
      "",
      "陆嘉禾",
      "lujiahe.dev@gmail.com",
      "lujiahe.dev@gmail.com",
      "139-2201-7742",
      "已准备好个人开源项目演示环境。",
      answers_to_json(ans_2).stringify(),
      "简历通过初筛，重点考察 TypeScript 工程化与 SQLite/容器实战经验。",
      @plugin_kit.format_iso_ms(tomorrow_start_ms),
      @plugin_kit.format_iso_ms(tomorrow_end_ms),
      tz,
      "confirmed",
      "",
      "",
      "",
      now_iso,
      now_iso,
    )

    let ans_3 : Map[String, String] = Map([])
    ans_3["q_topic"] = "升级 1.11 应用令牌迁移清单"
    self.insert_booking_row(
      "bk_demo_003",
      "BK-\{year}0003",
      "mng_demo_token_0003_c5a3d8b9",
      "evt_demo_003",
      "15分钟快速咨询",
      "quick-consult-15m",
      15,
      0,
      5,
      "phone",
      "400-820-6688 转 802（预约成功后顾问将准时致电）",
      1,
      "张明（解决方案顾问）",
      "",
      "何明远",
      "136-5509-1024",
      "",
      "136-5509-1024",
      "咨询企业版从 1.10 升级到 1.11 插件协议的注意事项。",
      answers_to_json(ans_3).stringify(),
      "",
      @plugin_kit.format_iso_ms(plus3_start_ms),
      @plugin_kit.format_iso_ms(plus3_end_ms),
      tz,
      "confirmed",
      "",
      "",
      "",
      now_iso,
      now_iso,
    )

    let ans_4 : Map[String, String] = Map([])
    ans_4["q_company"] = "云帆互联科技"
    ans_4["q_scale"] = "50-200人"
    ans_4["q_focus"] = "项目管理、日程预约与合同台账"
    let yesterday_start_iso = @plugin_kit.format_iso_ms(yesterday_start_ms)
    self.insert_booking_row(
      "bk_demo_004",
      "BK-\{year}0004",
      "mng_demo_token_0004_d9e1f4c7",
      "evt_demo_001",
      "30分钟产品演示",
      "product-demo-30m",
      30,
      5,
      10,
      "online",
      "https://meet.example.com/demo-room",
      3,
      "林晓雨（客户成功经理）",
      "",
      "苏婉晴",
      "suwanqing@yunfan.cn",
      "suwanqing@yunfan.cn",
      "137-8890-3312",
      "云帆互联采购部，评估年度协同工具替换。",
      answers_to_json(ans_4).stringify(),
      "已完成演示，客户非常满意预约与合同插件，下周二提交正式报价单。",
      yesterday_start_iso,
      @plugin_kit.format_iso_ms(yesterday_end_ms),
      tz,
      "completed",
      "",
      "",
      yesterday_start_iso,
      now_iso,
      now_iso,
    )

    self.set_setting("booking_seq_\{year}", "4")
  })
}

///|
fn Store::insert_avail_ignore(
  self : Store,
  user_id : Int32,
  user_name : String,
  timezone : String,
  weekly_json : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO availability_schedules (user_id, user_name, timezone, weekly_hours_json, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_avail: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, user_name) catch { _ => () }
  stmt.bind(index=3, timezone) catch { _ => () }
  stmt.bind(index=4, weekly_json) catch { _ => () }
  stmt.bind(index=5, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_avail step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_exception_ignore(
  self : Store,
  id : String,
  user_id : Int32,
  date : String,
  is_unavailable : Bool,
  slots_json : String,
  reason : String,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO availability_exceptions (id, user_id, date, is_unavailable, slots_json, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_exc: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, date) catch { _ => () }
  stmt.bind(index=4, if is_unavailable { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=5, slots_json) catch { _ => () }
  stmt.bind(index=6, reason) catch { _ => () }
  stmt.bind(index=7, created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_exc step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_event_type_row(
  self : Store,
  id : String,
  slug : String,
  title : String,
  description : String,
  duration_minutes : Int32,
  buffer_before_minutes : Int32,
  buffer_after_minutes : Int32,
  daily_limit : Int32,
  min_notice_hours : Int32,
  max_advance_days : Int32,
  meeting_type : String,
  meeting_location : String,
  assignment_mode : String,
  owner_id : Int32,
  owner_name : String,
  owner_avatar : String,
  host_users_json : String,
  custom_questions_json : String,
  color : String,
  is_active : Bool,
  timezone : String,
  created_by : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO event_types (" +
    "id, slug, title, description, duration_minutes, buffer_before_minutes, buffer_after_minutes, " +
    "daily_limit, min_notice_hours, max_advance_days, meeting_type, meeting_location, assignment_mode, " +
    "owner_id, owner_name, owner_avatar, host_users_json, custom_questions_json, color, is_active, " +
    "timezone, created_by, created_at, updated_at" +
    ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_event_type: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, slug) catch { _ => () }
  stmt.bind(index=3, title) catch { _ => () }
  stmt.bind(index=4, description) catch { _ => () }
  stmt.bind(index=5, duration_minutes.to_int64()) catch { _ => () }
  stmt.bind(index=6, buffer_before_minutes.to_int64()) catch { _ => () }
  stmt.bind(index=7, buffer_after_minutes.to_int64()) catch { _ => () }
  stmt.bind(index=8, daily_limit.to_int64()) catch { _ => () }
  stmt.bind(index=9, min_notice_hours.to_int64()) catch { _ => () }
  stmt.bind(index=10, max_advance_days.to_int64()) catch { _ => () }
  stmt.bind(index=11, meeting_type) catch { _ => () }
  stmt.bind(index=12, meeting_location) catch { _ => () }
  stmt.bind(index=13, assignment_mode) catch { _ => () }
  stmt.bind(index=14, owner_id.to_int64()) catch { _ => () }
  stmt.bind(index=15, owner_name) catch { _ => () }
  stmt.bind(index=16, owner_avatar) catch { _ => () }
  stmt.bind(index=17, host_users_json) catch { _ => () }
  stmt.bind(index=18, custom_questions_json) catch { _ => () }
  stmt.bind(index=19, color) catch { _ => () }
  stmt.bind(index=20, if is_active { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=21, timezone) catch { _ => () }
  stmt.bind(index=22, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=23, created_at) catch { _ => () }
  stmt.bind(index=24, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_event_type step: \{@debug.to_string(e)}",
      )
  }
}

///|
fn Store::insert_booking_row(
  self : Store,
  id : String,
  booking_code : String,
  manage_token : String,
  event_type_id : String,
  event_title : String,
  event_slug : String,
  duration_minutes : Int32,
  buffer_before_minutes : Int32,
  buffer_after_minutes : Int32,
  meeting_type : String,
  meeting_location : String,
  host_user_id : Int32,
  host_user_name : String,
  host_user_avatar : String,
  guest_name : String,
  guest_contact : String,
  guest_email : String,
  guest_phone : String,
  guest_notes : String,
  answers_json : String,
  host_notes : String,
  start_time : String,
  end_time : String,
  timezone : String,
  status : String,
  cancel_reason : String,
  cancelled_by : String,
  reminder_sent_at : String,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO bookings (" +
    "id, booking_code, manage_token, event_type_id, event_title, event_slug, " +
    "duration_minutes, buffer_before_minutes, buffer_after_minutes, meeting_type, meeting_location, " +
    "host_user_id, host_user_name, host_user_avatar, guest_name, guest_contact, guest_email, guest_phone, guest_notes, " +
    "answers_json, host_notes, start_time, end_time, timezone, status, cancel_reason, cancelled_by, reminder_sent_at, " +
    "created_at, updated_at" +
    ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,NULLIF(?28,''),?29,?30)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_booking: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, booking_code) catch { _ => () }
  stmt.bind(index=3, manage_token) catch { _ => () }
  stmt.bind(index=4, event_type_id) catch { _ => () }
  stmt.bind(index=5, event_title) catch { _ => () }
  stmt.bind(index=6, event_slug) catch { _ => () }
  stmt.bind(index=7, duration_minutes.to_int64()) catch { _ => () }
  stmt.bind(index=8, buffer_before_minutes.to_int64()) catch { _ => () }
  stmt.bind(index=9, buffer_after_minutes.to_int64()) catch { _ => () }
  stmt.bind(index=10, meeting_type) catch { _ => () }
  stmt.bind(index=11, meeting_location) catch { _ => () }
  stmt.bind(index=12, host_user_id.to_int64()) catch { _ => () }
  stmt.bind(index=13, host_user_name) catch { _ => () }
  stmt.bind(index=14, host_user_avatar) catch { _ => () }
  stmt.bind(index=15, guest_name) catch { _ => () }
  stmt.bind(index=16, guest_contact) catch { _ => () }
  stmt.bind(index=17, guest_email) catch { _ => () }
  stmt.bind(index=18, guest_phone) catch { _ => () }
  stmt.bind(index=19, guest_notes) catch { _ => () }
  stmt.bind(index=20, answers_json) catch { _ => () }
  stmt.bind(index=21, host_notes) catch { _ => () }
  stmt.bind(index=22, start_time) catch { _ => () }
  stmt.bind(index=23, end_time) catch { _ => () }
  stmt.bind(index=24, timezone) catch { _ => () }
  stmt.bind(index=25, status) catch { _ => () }
  stmt.bind(index=26, cancel_reason) catch { _ => () }
  stmt.bind(index=27, cancelled_by) catch { _ => () }
  stmt.bind(index=28, reminder_sent_at) catch { _ => () }
  stmt.bind(index=29, created_at) catch { _ => () }
  stmt.bind(index=30, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_booking step: \{@debug.to_string(e)}")
  }
}

///|
fn read_event_type_row(stmt : @sqlite3.Statement) -> EventType {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let slug : String = stmt.column(index=1) catch { _ => "" }
  let title : String = stmt.column(index=2) catch { _ => "" }
  let description : String = stmt.column(index=3) catch { _ => "" }
  let dur : Int64 = stmt.column(index=4) catch { _ => 30L }
  let buf_b : Int64 = stmt.column(index=5) catch { _ => 0L }
  let buf_a : Int64 = stmt.column(index=6) catch { _ => 10L }
  let daily : Int64 = stmt.column(index=7) catch { _ => 8L }
  let notice : Int64 = stmt.column(index=8) catch { _ => 2L }
  let max_adv : Int64 = stmt.column(index=9) catch { _ => 30L }
  let mtype : String = stmt.column(index=10) catch { _ => "online" }
  let mloc : String = stmt.column(index=11) catch { _ => "" }
  let amode : String = stmt.column(index=12) catch { _ => "individual" }
  let owner_id : Int64 = stmt.column(index=13) catch { _ => 1L }
  let owner_name : String = stmt.column(index=14) catch { _ => "" }
  let owner_avatar : String = stmt.column(index=15) catch { _ => "" }
  let hosts_json : String = stmt.column(index=16) catch { _ => "[]" }
  let qs_json : String = stmt.column(index=17) catch { _ => "[]" }
  let color : String = stmt.column(index=18) catch { _ => "#84c56a" }
  let active : Int64 = stmt.column(index=19) catch { _ => 1L }
  let tz : String = stmt.column(index=20) catch { _ => DEFAULT_TIMEZONE }
  let created_by : Int64 = stmt.column(index=21) catch { _ => 1L }
  let created_at : String = stmt.column(index=22) catch { _ => "" }
  let updated_at : String = stmt.column(index=23) catch { _ => "" }

  let parsed_hosts = parse_user_lite_array(hosts_json)
  let oid = owner_id.to_int()
  let host_users = if !parsed_hosts.is_empty() {
    parsed_hosts
  } else {
    [
      {
        userid: oid,
        nickname: if owner_name == "" { "用户#\{oid}" } else { owner_name },
        email: "",
        avatar: owner_avatar,
      },
    ]
  }
  {
    id,
    slug,
    title,
    description,
    duration_minutes: dur.to_int(),
    buffer_before_minutes: buf_b.to_int(),
    buffer_after_minutes: buf_a.to_int(),
    daily_limit: daily.to_int(),
    min_notice_hours: notice.to_int(),
    max_advance_days: max_adv.to_int(),
    meeting_type: if mtype == "" { "online" } else { mtype },
    meeting_location: mloc,
    assignment_mode: if amode == "" { "individual" } else { amode },
    owner_id: oid,
    owner_name,
    owner_avatar,
    host_users,
    custom_questions: parse_custom_questions(qs_json),
    color: if color == "" { "#84c56a" } else { color },
    is_active: active == 1L,
    timezone: if tz == "" { DEFAULT_TIMEZONE } else { tz },
    created_by: created_by.to_int(),
    created_at,
    updated_at,
    upcoming_count: None,
  }
}

///|
const EVENT_TYPE_COLS : String = "id, slug, title, description, duration_minutes, buffer_before_minutes, buffer_after_minutes, daily_limit, min_notice_hours, max_advance_days, meeting_type, meeting_location, assignment_mode, owner_id, owner_name, owner_avatar, host_users_json, custom_questions_json, color, is_active, timezone, created_by, created_at, updated_at"

///|
const BOOKING_COLS : String = "id, booking_code, manage_token, event_type_id, event_title, event_slug, duration_minutes, buffer_before_minutes, buffer_after_minutes, meeting_type, meeting_location, host_user_id, host_user_name, host_user_avatar, guest_name, guest_contact, guest_email, guest_phone, guest_notes, answers_json, host_notes, start_time, end_time, timezone, status, cancel_reason, cancelled_by, COALESCE(reminder_sent_at, ''), created_at, updated_at"

///|
fn read_booking_row(stmt : @sqlite3.Statement) -> Booking {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let booking_code : String = stmt.column(index=1) catch { _ => "" }
  let manage_token : String = stmt.column(index=2) catch { _ => "" }
  let event_type_id : String = stmt.column(index=3) catch { _ => "" }
  let event_title : String = stmt.column(index=4) catch { _ => "" }
  let event_slug : String = stmt.column(index=5) catch { _ => "" }
  let dur : Int64 = stmt.column(index=6) catch { _ => 30L }
  let buf_b : Int64 = stmt.column(index=7) catch { _ => 0L }
  let buf_a : Int64 = stmt.column(index=8) catch { _ => 0L }
  let mtype : String = stmt.column(index=9) catch { _ => "online" }
  let mloc : String = stmt.column(index=10) catch { _ => "" }
  let host_uid : Int64 = stmt.column(index=11) catch { _ => 1L }
  let host_name : String = stmt.column(index=12) catch { _ => "" }
  let host_avatar : String = stmt.column(index=13) catch { _ => "" }
  let guest_name : String = stmt.column(index=14) catch { _ => "" }
  let guest_contact : String = stmt.column(index=15) catch { _ => "" }
  let guest_email : String = stmt.column(index=16) catch { _ => "" }
  let guest_phone : String = stmt.column(index=17) catch { _ => "" }
  let guest_notes : String = stmt.column(index=18) catch { _ => "" }
  let answers_json : String = stmt.column(index=19) catch { _ => "{}" }
  let host_notes : String = stmt.column(index=20) catch { _ => "" }
  let start_time : String = stmt.column(index=21) catch { _ => "" }
  let end_time : String = stmt.column(index=22) catch { _ => "" }
  let tz : String = stmt.column(index=23) catch { _ => DEFAULT_TIMEZONE }
  let status : String = stmt.column(index=24) catch { _ => "confirmed" }
  let cancel_reason : String = stmt.column(index=25) catch { _ => "" }
  let cancelled_by : String = stmt.column(index=26) catch { _ => "" }
  let rem_str : String = stmt.column(index=27) catch { _ => "" }
  let created_at : String = stmt.column(index=28) catch { _ => "" }
  let updated_at : String = stmt.column(index=29) catch { _ => "" }
  {
    id,
    booking_code,
    manage_token,
    event_type_id,
    event_title,
    event_slug,
    duration_minutes: dur.to_int(),
    buffer_before_minutes: buf_b.to_int(),
    buffer_after_minutes: buf_a.to_int(),
    meeting_type: if mtype == "" { "online" } else { mtype },
    meeting_location: mloc,
    host_user_id: host_uid.to_int(),
    host_user_name: host_name,
    host_user_avatar: host_avatar,
    guest_name,
    guest_contact,
    guest_email,
    guest_phone,
    guest_notes,
    answers: parse_answers_map(answers_json),
    host_notes,
    start_time,
    end_time,
    timezone: if tz == "" { DEFAULT_TIMEZONE } else { tz },
    status: if status == "" { "confirmed" } else { status },
    cancel_reason,
    cancelled_by,
    reminder_sent_at: if rem_str == "" { None } else { Some(rem_str) },
    created_at,
    updated_at,
  }
}

///|
// ---- Settings / Bot Config ----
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
    let val : String = stmt.column(index=0) catch { _ => "" }
    Some(val)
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
    "INSERT OR REPLACE INTO sys_settings (key, value) VALUES (?1, ?2)",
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
  match self.get_setting("bot_config") {
    None => { userid: None, token: None, name: DEFAULT_BOT_NAME }
    Some(raw) => {
      let parsed = @json.parse(raw) catch {
        _ => return { userid: None, token: None, name: DEFAULT_BOT_NAME }
      }
      match parsed {
        Object(m) => {
          let uid = json_opt_int(m, "userid")
          let tok = match json_opt_str(m, "token") {
            Some(s) if s != "" => Some(s)
            _ => None
          }
          let name = json_str(m, "name", DEFAULT_BOT_NAME)
          {
            userid: uid,
            token: tok,
            name: if name == "" { DEFAULT_BOT_NAME } else { name },
          }
        }
        _ => { userid: None, token: None, name: DEFAULT_BOT_NAME }
      }
    }
  }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_setting("bot_config", cfg.to_json().stringify())
}

///|
// ---- Event Types ----
pub fn Store::list_event_types_for_user(
  self : Store,
  user : AuthUser,
) -> Array[EventType] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{EVENT_TYPE_COLS} FROM event_types ORDER BY is_active DESC, created_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_event_types: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let all : Array[EventType] = []
  while (stmt.step() catch {
          e => raise @plugin_kit.Internal("step: \{@debug.to_string(e)}")
        }) {
    all.push(read_event_type_row(stmt))
  }

  let now_iso = @plugin_kit.now_iso()
  let cnt_stmt = self.conn.prepare(
    "SELECT event_type_id, COUNT(*) FROM bookings WHERE status = 'confirmed' AND end_time >= ?1 GROUP BY event_type_id",
  ) catch {
    e => raise @plugin_kit.Internal("upcoming count: \{@debug.to_string(e)}")
  }
  defer (cnt_stmt.finalize() catch { _ => () })
  cnt_stmt.bind(index=1, now_iso) catch { _ => () }
  let counts : Map[String, Int32] = Map([])
  while (cnt_stmt.step() catch { _ => false }) {
    let eid : String = cnt_stmt.column(index=0) catch { _ => "" }
    let c : Int64 = cnt_stmt.column(index=1) catch { _ => 0L }
    counts[eid] = c.to_int()
  }

  let out : Array[EventType] = []
  for ev in all {
    ev.upcoming_count = Some(counts.get(ev.id).unwrap_or(0))
    if user.is_admin || can_manage_event_type(user, ev) {
      out.push(ev)
    }
  }
  out
}

///|
pub fn Store::get_event_type_by_id(
  self : Store,
  id : String,
) -> EventType? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{EVENT_TYPE_COLS} FROM event_types WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_event_type_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_event_type_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_event_type_by_slug(
  self : Store,
  slug : String,
) -> EventType? raise @plugin_kit.ApiFail {
  let clean = slug.trim().to_owned().to_lower()
  let stmt = self.conn.prepare(
    "SELECT \{EVENT_TYPE_COLS} FROM event_types WHERE slug = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal("get_event_type_by_slug: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, clean) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_event_type_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_event_type(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> EventType raise @plugin_kit.ApiFail {
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" || title.length() > 120 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写预约类型名称")
  }
  let raw_slug = json_str(body, "slug", "")
  let slug = normalize_slug(raw_slug)
  if slug.length() < 2 {
    raise @plugin_kit.BadRequest(
      "VALIDATION_ERROR",
      "公开链接标识 slug 至少需要 2 个字母或数字",
    )
  }
  if self.get_event_type_by_slug(slug) is Some(_) {
    raise @plugin_kit.BadRequest(
      "SLUG_EXISTS",
      "公开链接标识「\{slug}」已被占用",
    )
  }
  let duration = json_int(body, "durationMinutes", 30)
  if !is_allowed_duration(duration) {
    raise @plugin_kit.BadRequest(
      "VALIDATION_ERROR",
      "时长仅支持 15 / 30 / 45 / 60 / 90 分钟",
    )
  }
  let buf_before = {
    let v = json_int(body, "bufferBeforeMinutes", 0)
    if v < 0 { 0 } else if v > 120 { 120 } else { v }
  }
  let buf_after = {
    let v = json_int(body, "bufferAfterMinutes", 10)
    if v < 0 { 0 } else if v > 120 { 120 } else { v }
  }
  let daily_limit = {
    let v = json_int(body, "dailyLimit", 8)
    if v < 0 { 0 } else if v > 100 { 100 } else { v }
  }
  let min_notice = {
    let v = json_int(body, "minNoticeHours", 2)
    if v < 0 { 0 } else if v > 168 { 168 } else { v }
  }
  let max_advance = {
    let v = json_int(body, "maxAdvanceDays", 30)
    if v < 1 { 1 } else if v > 180 { 180 } else { v }
  }
  let raw_mtype = json_str(body, "meetingType", "online")
  let meeting_type = match raw_mtype {
    "online" | "phone" | "in_person" => raw_mtype
    _ => raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的会议方式")
  }
  let raw_amode = json_str(body, "assignmentMode", "individual")
  let assignment_mode = match raw_amode {
    "individual" | "round_robin" => raw_amode
    _ => raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的分配模式")
  }

  let self_user : UserLite = {
    userid: user.userid,
    nickname: user.nickname,
    email: user.email,
    avatar: user.avatar,
  }
  let parsed_hosts : Array[UserLite] = match body.get("hostUsers") {
    Some(arr) => dedupe_host_users(parse_user_lite_array(arr.stringify()))
    None => []
  }
  let host_users = if assignment_mode == "round_robin" && !parsed_hosts.is_empty() {
    parsed_hosts
  } else {
    [self_user]
  }
  let primary_host = host_users[0]

  let custom_questions : Array[CustomQuestion] = match
    body.get("customQuestions") {
    Some(arr) => parse_custom_questions(arr.stringify())
    None => []
  }
  let description = json_str(body, "description", "").trim().to_owned()
  let meeting_location = json_str(body, "meetingLocation", "").trim().to_owned()
  let color_raw = json_str(body, "color", "#84c56a").trim().to_owned()
  let color = if color_raw == "" { "#84c56a" } else { color_raw }
  let is_active = json_bool(body, "isActive", true)
  let raw_tz = json_str(body, "timezone", "")
  let tz = resolve_timezone(raw_tz, fallback=self.default_timezone)

  let id = "evt_\{self.random_hex_sync(8)}"
  let now_iso = @plugin_kit.now_iso()
  self.insert_event_type_row(
    id,
    slug,
    title,
    description,
    duration,
    buf_before,
    buf_after,
    daily_limit,
    min_notice,
    max_advance,
    meeting_type,
    meeting_location,
    assignment_mode,
    primary_host.userid,
    primary_host.nickname,
    primary_host.avatar,
    Json::array(host_users.map(u => u.to_json())).stringify(),
    Json::array(custom_questions.map(q => q.to_json())).stringify(),
    color,
    is_active,
    tz,
    user.userid,
    now_iso,
    now_iso,
  )
  match self.get_event_type_by_id(id) {
    Some(ev) => ev
    None => raise @plugin_kit.Internal("Failed to load created event type")
  }
}

///|
pub fn Store::update_event_type(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> EventType? raise @plugin_kit.ApiFail {
  let existing = match self.get_event_type_by_id(id) {
    Some(ev) => ev
    None => return None
  }

  let next_slug = match json_opt_str(body, "slug") {
    None => existing.slug
    Some(raw) => {
      let norm = normalize_slug(raw)
      if norm.length() < 2 {
        raise @plugin_kit.BadRequest(
          "VALIDATION_ERROR",
          "公开链接标识 slug 至少需要 2 个字母或数字",
        )
      }
      if norm != existing.slug {
        match self.get_event_type_by_slug(norm) {
          Some(other) if other.id != id =>
            raise @plugin_kit.BadRequest(
              "SLUG_EXISTS",
              "公开链接标识「\{norm}」已被占用",
            )
          _ => ()
        }
      }
      norm
    }
  }

  let next_title = match json_opt_str(body, "title") {
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写预约类型名称")
      }
      t
    }
    None => existing.title
  }
  let next_desc = match json_opt_str(body, "description") {
    Some(s) => s.trim().to_owned()
    None => existing.description
  }
  let next_dur = match json_opt_int(body, "durationMinutes") {
    Some(d) => {
      if !is_allowed_duration(d) {
        raise @plugin_kit.BadRequest(
          "VALIDATION_ERROR",
          "时长仅支持 15 / 30 / 45 / 60 / 90 分钟",
        )
      }
      d
    }
    None => existing.duration_minutes
  }
  let next_buf_b = match json_opt_int(body, "bufferBeforeMinutes") {
    Some(v) => if v < 0 { 0 } else { v }
    None => existing.buffer_before_minutes
  }
  let next_buf_a = match json_opt_int(body, "bufferAfterMinutes") {
    Some(v) => if v < 0 { 0 } else { v }
    None => existing.buffer_after_minutes
  }
  let next_daily = match json_opt_int(body, "dailyLimit") {
    Some(v) => if v < 0 { 0 } else { v }
    None => existing.daily_limit
  }
  let next_notice = match json_opt_int(body, "minNoticeHours") {
    Some(v) => if v < 0 { 0 } else { v }
    None => existing.min_notice_hours
  }
  let next_max_adv = match json_opt_int(body, "maxAdvanceDays") {
    Some(v) => if v < 1 { 1 } else { v }
    None => existing.max_advance_days
  }
  let next_mtype = match json_opt_str(body, "meetingType") {
    Some(s) =>
      match s {
        "online" | "phone" | "in_person" => s
        _ => raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的会议方式")
      }
    None => existing.meeting_type
  }
  let next_mloc = match json_opt_str(body, "meetingLocation") {
    Some(s) => s.trim().to_owned()
    None => existing.meeting_location
  }
  let next_mode = match json_opt_str(body, "assignmentMode") {
    Some(s) =>
      match s {
        "individual" | "round_robin" => s
        _ => raise @plugin_kit.BadRequest("VALIDATION_ERROR", "无效的分配模式")
      }
    None => existing.assignment_mode
  }
  let mut next_hosts = match body.get("hostUsers") {
    Some(arr) => dedupe_host_users(parse_user_lite_array(arr.stringify()))
    None => existing.host_users
  }
  if next_hosts.is_empty() {
    next_hosts = [
      {
        userid: existing.owner_id,
        nickname: existing.owner_name,
        email: "",
        avatar: existing.owner_avatar,
      },
    ]
  }
  if next_mode == "individual" && next_hosts.length() > 1 {
    next_hosts = [next_hosts[0]]
  }
  let primary = next_hosts[0]
  let next_qs = match body.get("customQuestions") {
    Some(arr) => parse_custom_questions(arr.stringify())
    None => existing.custom_questions
  }
  let next_color = match json_opt_str(body, "color") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.color
  }
  let next_active = match json_opt_bool(body, "isActive") {
    Some(b) => b
    None => existing.is_active
  }
  let next_tz = match json_opt_str(body, "timezone") {
    Some(s) if is_valid_timezone(s) => s.trim().to_owned()
    _ => existing.timezone
  }
  let now_iso = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE event_types SET " +
    "slug=?1, title=?2, description=?3, duration_minutes=?4, buffer_before_minutes=?5, " +
    "buffer_after_minutes=?6, daily_limit=?7, min_notice_hours=?8, max_advance_days=?9, " +
    "meeting_type=?10, meeting_location=?11, assignment_mode=?12, owner_id=?13, owner_name=?14, " +
    "owner_avatar=?15, host_users_json=?16, custom_questions_json=?17, color=?18, is_active=?19, " +
    "timezone=?20, updated_at=?21 WHERE id=?22",
  ) catch {
    e => raise @plugin_kit.Internal("update_event_type: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_slug) catch { _ => () }
  stmt.bind(index=2, next_title) catch { _ => () }
  stmt.bind(index=3, next_desc) catch { _ => () }
  stmt.bind(index=4, next_dur.to_int64()) catch { _ => () }
  stmt.bind(index=5, next_buf_b.to_int64()) catch { _ => () }
  stmt.bind(index=6, next_buf_a.to_int64()) catch { _ => () }
  stmt.bind(index=7, next_daily.to_int64()) catch { _ => () }
  stmt.bind(index=8, next_notice.to_int64()) catch { _ => () }
  stmt.bind(index=9, next_max_adv.to_int64()) catch { _ => () }
  stmt.bind(index=10, next_mtype) catch { _ => () }
  stmt.bind(index=11, next_mloc) catch { _ => () }
  stmt.bind(index=12, next_mode) catch { _ => () }
  stmt.bind(index=13, primary.userid.to_int64()) catch { _ => () }
  stmt.bind(index=14, primary.nickname) catch { _ => () }
  stmt.bind(index=15, primary.avatar) catch { _ => () }
  stmt.bind(
    index=16,
    Json::array(next_hosts.map(u => u.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=17,
    Json::array(next_qs.map(q => q.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=18, next_color) catch { _ => () }
  stmt.bind(index=19, if next_active { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=20, next_tz) catch { _ => () }
  stmt.bind(index=21, now_iso) catch { _ => () }
  stmt.bind(index=22, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "update_event_type step: \{@debug.to_string(e)}",
      )
  }
  self.get_event_type_by_id(id)
}

///|
pub fn Store::delete_event_type(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let cnt_stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM bookings WHERE event_type_id = ?1 AND status = 'confirmed'",
  ) catch {
    e => raise @plugin_kit.Internal("delete_event_type cnt: \{@debug.to_string(e)}")
  }
  defer (cnt_stmt.finalize() catch { _ => () })
  cnt_stmt.bind(index=1, id) catch { _ => () }
  let active_cnt : Int64 = if (cnt_stmt.step() catch { _ => false }) {
    cnt_stmt.column(index=0) catch { _ => 0L }
  } else {
    0L
  }
  if active_cnt > 0L {
    raise @plugin_kit.BadRequest(
      "HAS_ACTIVE_BOOKINGS",
      "该预约类型下仍有 \{active_cnt} 条未完成的预约，请先停用或处理完相关预约后再删除",
    )
  }

  let mut deleted = false
  self.with_immediate_tx(() => {
    let s1 = self.conn.prepare("DELETE FROM bookings WHERE event_type_id = ?1") catch {
      e => raise @plugin_kit.Internal("del bookings: \{@debug.to_string(e)}")
    }
    defer (s1.finalize() catch { _ => () })
    s1.bind(index=1, id) catch { _ => () }
    let _ = s1.step() catch {
      e => raise @plugin_kit.Internal("del bookings step: \{@debug.to_string(e)}")
    }

    let s2 = self.conn.prepare("DELETE FROM event_types WHERE id = ?1") catch {
      e => raise @plugin_kit.Internal("del event_type: \{@debug.to_string(e)}")
    }
    defer (s2.finalize() catch { _ => () })
    s2.bind(index=1, id) catch { _ => () }
    let _ = s2.step() catch {
      e => raise @plugin_kit.Internal("del event_type step: \{@debug.to_string(e)}")
    }
    deleted = true
  })
  deleted
}

///|
// ---- Availability ----
pub fn Store::get_availability_for_user(
  self : Store,
  user_id : Int32,
  fallback_name~ : String = "",
) -> AvailabilitySchedule raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT user_id, user_name, timezone, weekly_hours_json, updated_at FROM availability_schedules WHERE user_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_avail: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_avail step: \{@debug.to_string(e)}")
  }
  let def_name = if fallback_name != "" {
    fallback_name
  } else {
    "用户#\{user_id}"
  }
  if !has {
    return {
      user_id,
      user_name: def_name,
      timezone: self.default_timezone,
      weekly_hours: default_weekly_hours(),
      updated_at: @plugin_kit.now_iso(),
    }
  }
  let uid : Int64 = stmt.column(index=0) catch { _ => user_id.to_int64() }
  let uname : String = stmt.column(index=1) catch { _ => "" }
  let tz : String = stmt.column(index=2) catch { _ => self.default_timezone }
  let wh_json : String = stmt.column(index=3) catch { _ => "{}" }
  let updated_at : String = stmt.column(index=4) catch { _ => "" }
  {
    user_id: uid.to_int(),
    user_name: if uname != "" { uname } else { def_name },
    timezone: resolve_timezone(tz, fallback=self.default_timezone),
    weekly_hours: parse_weekly_hours(wh_json),
    updated_at,
  }
}

///|
pub fn Store::save_availability_for_user(
  self : Store,
  user_id : Int32,
  user_name : String,
  timezone : String,
  weekly_hours : Map[String, Array[TimeRange]],
) -> AvailabilitySchedule raise @plugin_kit.ApiFail {
  if !is_valid_timezone(timezone) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "不支持的时区标识")
  }
  let tz = timezone.trim().to_owned()
  let now_iso = @plugin_kit.now_iso()
  let normalized : Map[String, Array[TimeRange]] = Map([])
  for d in 0..<=6 {
    let key = d.to_string()
    let list = weekly_hours.get(key).unwrap_or([])
    let valid : Array[TimeRange] = []
    for r in list {
      if parse_time_to_minutes(r.start) is Some(sm) &&
        parse_time_to_minutes(r.end) is Some(em) &&
        em > sm {
        valid.push({ start: r.start.trim().to_owned(), end: r.end.trim().to_owned() })
      }
    }
    valid.sort_by((a, b) => a.start.compare(b.start))
    normalized[key] = valid
  }

  let stmt = self.conn.prepare(
    "INSERT INTO availability_schedules (user_id, user_name, timezone, weekly_hours_json, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5) " +
    "ON CONFLICT(user_id) DO UPDATE SET " +
    "user_name = excluded.user_name, timezone = excluded.timezone, " +
    "weekly_hours_json = excluded.weekly_hours_json, updated_at = excluded.updated_at",
  ) catch {
    e => raise @plugin_kit.Internal("save_avail: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, user_name) catch { _ => () }
  stmt.bind(index=3, tz) catch { _ => () }
  stmt.bind(index=4, weekly_hours_to_json(normalized).stringify()) catch {
    _ => ()
  }
  stmt.bind(index=5, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("save_avail step: \{@debug.to_string(e)}")
  }
  self.get_availability_for_user(user_id, fallback_name=user_name)
}

///|
fn read_exception_row(stmt : @sqlite3.Statement) -> AvailabilityException {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let uid : Int64 = stmt.column(index=1) catch { _ => 0L }
  let date : String = stmt.column(index=2) catch { _ => "" }
  let unavail : Int64 = stmt.column(index=3) catch { _ => 1L }
  let slots_json : String = stmt.column(index=4) catch { _ => "[]" }
  let reason : String = stmt.column(index=5) catch { _ => "" }
  let created_at : String = stmt.column(index=6) catch { _ => "" }
  {
    id,
    user_id: uid.to_int(),
    date,
    is_unavailable: unavail == 1L,
    slots: parse_time_ranges_str(slots_json),
    reason,
    created_at,
  }
}

///|
pub fn Store::list_exceptions_for_user(
  self : Store,
  user_id : Int32,
) -> Array[AvailabilityException] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, user_id, date, is_unavailable, slots_json, reason, created_at FROM availability_exceptions WHERE user_id = ?1 ORDER BY date ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_exc: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  let out : Array[AvailabilityException] = []
  while (stmt.step() catch {
          e => raise @plugin_kit.Internal("list_exc step: \{@debug.to_string(e)}")
        }) {
    out.push(read_exception_row(stmt))
  }
  out
}

///|
pub fn Store::get_user_exception_for_date(
  self : Store,
  user_id : Int32,
  date : String,
) -> AvailabilityException? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, user_id, date, is_unavailable, slots_json, reason, created_at FROM availability_exceptions WHERE user_id = ?1 AND date = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("get_exc: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, date) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_exc step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_exception_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::upsert_exception_for_user(
  self : Store,
  user_id : Int32,
  date : String,
  is_unavailable~ : Bool = true,
  slots~ : Array[TimeRange] = [],
  reason~ : String = "",
) -> AvailabilityException raise @plugin_kit.ApiFail {
  let clean_date = date.trim().to_owned()
  if !is_valid_iso_date(clean_date) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "日期格式必须为 YYYY-MM-DD")
  }
  let now_iso = @plugin_kit.now_iso()
  let id = "exc_\{self.random_hex_sync(8)}"
  let slots_json = if is_unavailable {
    "[]"
  } else {
    Json::array(slots.map(s => s.to_json())).stringify()
  }
  let stmt = self.conn.prepare(
    "INSERT INTO availability_exceptions (id, user_id, date, is_unavailable, slots_json, reason, created_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) " +
    "ON CONFLICT(user_id, date) DO UPDATE SET " +
    "is_unavailable = excluded.is_unavailable, slots_json = excluded.slots_json, reason = excluded.reason",
  ) catch {
    e => raise @plugin_kit.Internal("upsert_exc: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, clean_date) catch { _ => () }
  stmt.bind(index=4, if is_unavailable { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=5, slots_json) catch { _ => () }
  stmt.bind(index=6, reason.trim().to_owned()) catch { _ => () }
  stmt.bind(index=7, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("upsert_exc step: \{@debug.to_string(e)}")
  }
  match self.get_user_exception_for_date(user_id, clean_date) {
    Some(exc) => exc
    None => raise @plugin_kit.Internal("Failed to read upserted exception")
  }
}

///|
pub fn Store::delete_exception_for_user(
  self : Store,
  user_id : Int32,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  // Check existence first
  let check = self.conn.prepare(
    "SELECT id FROM availability_exceptions WHERE id = ?1 AND user_id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("check_exc: \{@debug.to_string(e)}")
  }
  defer (check.finalize() catch { _ => () })
  check.bind(index=1, id) catch { _ => () }
  check.bind(index=2, user_id.to_int64()) catch { _ => () }
  if !(check.step() catch { _ => false }) {
    return false
  }
  let stmt = self.conn.prepare(
    "DELETE FROM availability_exceptions WHERE id = ?1 AND user_id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("del_exc: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, user_id.to_int64()) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("del_exc step: \{@debug.to_string(e)}")
  }
  true
}

///|
// ---- Multi-host & Round-Robin Slots Calculation ----
fn Store::get_host_confirmed_bookings_around_date(
  self : Store,
  host_user_id : Int32,
  date : String,
) -> Array[ExistingBookingInterval] raise @plugin_kit.ApiFail {
  let from_iso = "\{add_days_iso_date(date, -2)}T00:00:00.000Z"
  let to_iso = "\{add_days_iso_date(date, 2)}T23:59:59.999Z"
  let stmt = self.conn.prepare(
    "SELECT id, start_time, end_time, buffer_before_minutes, buffer_after_minutes, status, event_type_id " +
    "FROM bookings WHERE host_user_id = ?1 AND status = 'confirmed' AND end_time >= ?2 AND start_time <= ?3",
  ) catch {
    e => raise @plugin_kit.Internal("host_bookings: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, host_user_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, from_iso) catch { _ => () }
  stmt.bind(index=3, to_iso) catch { _ => () }
  let out : Array[ExistingBookingInterval] = []
  while (stmt.step() catch { _ => false }) {
    let id : String = stmt.column(index=0) catch { _ => "" }
    let st : String = stmt.column(index=1) catch { _ => "" }
    let et : String = stmt.column(index=2) catch { _ => "" }
    let bb : Int64 = stmt.column(index=3) catch { _ => 0L }
    let ba : Int64 = stmt.column(index=4) catch { _ => 0L }
    let status : String = stmt.column(index=5) catch { _ => "confirmed" }
    let eid : String = stmt.column(index=6) catch { _ => "" }
    out.push({
      id,
      start_time: st,
      end_time: et,
      buffer_before_minutes: bb.to_int(),
      buffer_after_minutes: ba.to_int(),
      status,
      event_type_id: eid,
    })
  }
  out
}

///|
fn candidate_hosts(ev : EventType) -> Array[UserLite] {
  if ev.assignment_mode == "round_robin" && !ev.host_users.is_empty() {
    return ev.host_users
  }
  [
    {
      userid: ev.owner_id,
      nickname: if ev.owner_name != "" {
        ev.owner_name
      } else {
        "用户#\{ev.owner_id}"
      },
      email: "",
      avatar: ev.owner_avatar,
    },
  ]
}

///|
pub fn Store::compute_event_type_day_slots_with_hosts(
  self : Store,
  event_type : EventType,
  date : String,
  restrict_to_host_id? : Int32,
  exclude_booking_id~ : String = "",
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Array[TimeSlot], Map[String, Map[Int32, Bool]]) raise @plugin_kit.ApiFail {
  if !event_type.is_active && restrict_to_host_id is None {
    return ([], Map([]))
  }
  let all_candidates = candidate_hosts(event_type)
  let effective_hosts : Array[UserLite] = match restrict_to_host_id {
    None => all_candidates
    Some(hid) => {
      let filtered = all_candidates.filter(h => h.userid == hid)
      if !filtered.is_empty() {
        filtered
      } else {
        [{ userid: hid, nickname: "用户#\{hid}", email: "", avatar: "" }]
      }
    }
  }

  let slot_map : Map[String, TimeSlot] = Map([])
  let slot_hosts_map : Map[String, Map[Int32, Bool]] = Map([])

  for host in effective_hosts {
    let sched = self.get_availability_for_user(
      host.userid,
      fallback_name=host.nickname,
    )
    let exc = self.get_user_exception_for_date(host.userid, date)
    let existing = self.get_host_confirmed_bookings_around_date(
      host.userid,
      date,
    )
    let tz = resolve_timezone(
      event_type.timezone,
      fallback=resolve_timezone(sched.timezone, fallback=self.default_timezone),
    )
    let user_slots = compute_user_day_slots(
      date,
      tz,
      event_type.duration_minutes,
      event_type.buffer_before_minutes,
      event_type.buffer_after_minutes,
      event_type.min_notice_hours,
      event_type.max_advance_days,
      event_type.daily_limit,
      sched.weekly_hours,
      exc,
      existing,
      event_type_id=event_type.id,
      exclude_booking_id~,
      now_ms~,
    )
    for s in user_slots {
      if !slot_map.contains(s.start_time) {
        slot_map[s.start_time] = s
      }
      let hosts_set = match slot_hosts_map.get(s.start_time) {
        Some(m) => m
        None => {
          let m : Map[Int32, Bool] = Map([])
          slot_hosts_map[s.start_time] = m
          m
        }
      }
      hosts_set[host.userid] = true
    }
  }

  let slots : Array[TimeSlot] = []
  for _, s in slot_map {
    slots.push(s)
  }
  slots.sort_by((a, b) => a.start_time.compare(b.start_time))
  (slots, slot_hosts_map)
}

///|
fn Store::allocate_booking_code(
  self : Store,
  year : String,
) -> String raise @plugin_kit.ApiFail {
  let key = "booking_seq_\{year}"
  let cur = match self.get_setting(key) {
    Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
    None => 0
  }
  let next = cur + 1
  self.set_setting(key, next.to_string())
  "BK-\{year}\{pad4(next)}"
}

///|
fn Store::get_recent_confirmed_counts(
  self : Store,
  host_ids : Array[Int32],
  now_ms : Int64,
) -> Map[Int32, Int32] raise @plugin_kit.ApiFail {
  let out : Map[Int32, Int32] = Map([])
  for id in host_ids {
    out[id] = 0
  }
  if host_ids.is_empty() {
    return out
  }
  let since_iso = @plugin_kit.format_iso_ms(now_ms - 30L * 86_400_000L)
  let stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM bookings WHERE host_user_id = ?1 AND status IN ('confirmed', 'completed') AND created_at >= ?2",
  ) catch {
    e => raise @plugin_kit.Internal("recent_counts: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  for id in host_ids {
    stmt.reset() catch { _ => () }
    stmt.bind(index=1, id.to_int64()) catch { _ => () }
    stmt.bind(index=2, since_iso) catch { _ => () }
    if (stmt.step() catch { _ => false }) {
      let c : Int64 = stmt.column(index=0) catch { _ => 0L }
      out[id] = c.to_int()
    }
  }
  out
}

///|
/// Transactional (`BEGIN IMMEDIATE`) booking creation with anti-oversell check & Round-Robin assignment.
pub fn Store::create_booking_transactional(
  self : Store,
  slug : String,
  start_time : String,
  guest_name : String,
  guest_contact : String,
  guest_notes~ : String = "",
  answers~ : Map[String, String] = Map([]),
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Booking raise @plugin_kit.ApiFail {
  let clean_name = guest_name.trim().to_owned()
  let clean_contact = guest_contact.trim().to_owned()
  if clean_name == "" {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写您的姓名")
  }
  if clean_contact.length() < 3 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写邮箱或手机号")
  }
  let start_ms = match @plugin_kit.parse_iso_to_ms(start_time) {
    Some(ms) => ms
    None =>
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "预约开始时间格式无效")
  }
  let normalized_start = @plugin_kit.format_iso_ms(start_ms)

  let mut created_id = ""
  self.with_immediate_tx(() => {
    let ev = match self.get_event_type_by_slug(slug) {
      Some(e) if e.is_active => e
      _ =>
        raise @plugin_kit.NotFound("该预约类型不存在或已暂停预约")
    }
    let tz = resolve_timezone(ev.timezone, fallback=self.default_timezone)
    let date_in_tz = get_zoned_parts(start_ms, timezone=tz).iso_date

    // Validate required custom questions
    for q in ev.custom_questions {
      if q.required {
        let ans = answers.get(q.id).unwrap_or("").trim().to_owned()
        if ans == "" {
          raise @plugin_kit.BadRequest(
            "VALIDATION_ERROR",
            "请填写必填项：\{q.label}",
          )
        }
      }
    }

    let (slots, slot_hosts_map) = self.compute_event_type_day_slots_with_hosts(
      ev,
      date_in_tz,
      now_ms~,
    )
    let mut matched : TimeSlot? = None
    for s in slots {
      if s.start_time == normalized_start {
        matched = Some(s)
        break
      }
    }
    let avail_hosts = match slot_hosts_map.get(normalized_start) {
      Some(m) if !m.is_empty() => m
      _ =>
        raise @plugin_kit.Conflict(
          "SLOT_CONFLICT",
          "该时间槽已被预约或不可用，请刷新后选择其他时段",
        )
    }
    let matched_slot = match matched {
      Some(s) => s
      None =>
        raise @plugin_kit.Conflict(
          "SLOT_CONFLICT",
          "该时间槽已被预约或不可用，请刷新后选择其他时段",
        )
    }

    let candidates = candidate_hosts(ev)
    let chosen : UserLite? = if ev.assignment_mode == "round_robin" &&
      candidates.length() > 1 {
      let counts = self.get_recent_confirmed_counts(
        candidates.map(c => c.userid),
        now_ms,
      )
      pick_round_robin_host(candidates, avail_hosts, counts)
    } else {
      let mut found : UserLite? = None
      for c in candidates {
        if avail_hosts.contains(c.userid) {
          found = Some(c)
          break
        }
      }
      found
    }

    let host = match chosen {
      Some(h) => h
      None =>
        raise @plugin_kit.Conflict(
          "SLOT_CONFLICT",
          "当前时段所有接待人均已有安排，请选择其他时间",
        )
    }

    let year = date_in_tz[:4].to_owned()
    let booking_code = self.allocate_booking_code(year)
    let id = "bk_\{self.random_hex_sync(8)}"
    let manage_token = "mng_\{self.random_hex_sync(16)}"
    let now_iso = @plugin_kit.format_iso_ms(now_ms)
    let is_email = clean_contact.contains("@")

    self.insert_booking_row(
      id,
      booking_code,
      manage_token,
      ev.id,
      ev.title,
      ev.slug,
      ev.duration_minutes,
      ev.buffer_before_minutes,
      ev.buffer_after_minutes,
      ev.meeting_type,
      ev.meeting_location,
      host.userid,
      host.nickname,
      host.avatar,
      clean_name,
      clean_contact,
      if is_email { clean_contact } else { "" },
      if is_email { "" } else { clean_contact },
      guest_notes.trim().to_owned(),
      answers_to_json(answers).stringify(),
      "",
      matched_slot.start_time,
      matched_slot.end_time,
      tz,
      "confirmed",
      "",
      "",
      "",
      now_iso,
      now_iso,
    )
    created_id = id
  })

  match self.get_booking_by_id(created_id) {
    Some(b) => b
    None => raise @plugin_kit.Internal("Failed to load created booking")
  }
}

///|
/// Transactional (`BEGIN IMMEDIATE`) reschedule excluding the booking itself.
pub fn Store::reschedule_booking_transactional(
  self : Store,
  booking_id : String,
  new_start_time : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Booking raise @plugin_kit.ApiFail {
  let start_ms = match @plugin_kit.parse_iso_to_ms(new_start_time) {
    Some(ms) => ms
    None =>
      raise @plugin_kit.BadRequest("VALIDATION_ERROR", "新的预约时间格式无效")
  }
  let normalized_start = @plugin_kit.format_iso_ms(start_ms)

  self.with_immediate_tx(() => {
    let existing = match self.get_booking_by_id(booking_id) {
      Some(b) => b
      None => raise @plugin_kit.NotFound("预约记录不存在")
    }
    if existing.status != "confirmed" {
      raise @plugin_kit.BadRequest(
        "VALIDATION_ERROR",
        "仅「已确认」状态的预约支持改期",
      )
    }
    let ev = match self.get_event_type_by_id(existing.event_type_id) {
      Some(e) => e
      None => raise @plugin_kit.BadRequest("VALIDATION_ERROR", "关联的预约类型不存在")
    }
    let tz = resolve_timezone(
      existing.timezone,
      fallback=resolve_timezone(ev.timezone, fallback=self.default_timezone),
    )
    let date_in_tz = get_zoned_parts(start_ms, timezone=tz).iso_date
    let (slots, _) = self.compute_event_type_day_slots_with_hosts(
      ev,
      date_in_tz,
      restrict_to_host_id=existing.host_user_id,
      exclude_booking_id=existing.id,
      now_ms~,
    )
    let mut matched : TimeSlot? = None
    for s in slots {
      if s.start_time == normalized_start {
        matched = Some(s)
        break
      }
    }
    let matched_slot = match matched {
      Some(s) => s
      None =>
        raise @plugin_kit.Conflict(
          "SLOT_CONFLICT",
          "所选新时间槽与已有日程冲突或不可用，请重新选择",
        )
    }

    let now_iso = @plugin_kit.format_iso_ms(now_ms)
    let stmt = self.conn.prepare(
      "UPDATE bookings SET start_time = ?1, end_time = ?2, reminder_sent_at = NULL, updated_at = ?3 WHERE id = ?4",
    ) catch {
      e => raise @plugin_kit.Internal("reschedule update: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, matched_slot.start_time) catch { _ => () }
    stmt.bind(index=2, matched_slot.end_time) catch { _ => () }
    stmt.bind(index=3, now_iso) catch { _ => () }
    stmt.bind(index=4, existing.id) catch { _ => () }
    let _ = stmt.step() catch {
      e =>
        raise @plugin_kit.Internal("reschedule step: \{@debug.to_string(e)}")
    }
  })

  match self.get_booking_by_id(booking_id) {
    Some(b) => b
    None => raise @plugin_kit.Internal("Failed to load rescheduled booking")
  }
}

///|
// ---- Booking Reads & Mutations ----
pub fn Store::get_booking_by_id(
  self : Store,
  id : String,
) -> Booking? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{BOOKING_COLS} FROM bookings WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_booking_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_booking_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_booking_by_manage_token(
  self : Store,
  token : String,
) -> Booking? raise @plugin_kit.ApiFail {
  let clean = token.trim().to_owned()
  if clean.length() < 8 {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT \{BOOKING_COLS} FROM bookings WHERE manage_token = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_booking_by_manage_token: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, clean) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_booking_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::update_booking_status(
  self : Store,
  id : String,
  status : String,
  cancel_reason~ : String = "",
  cancelled_by~ : String = "host",
) -> Booking? raise @plugin_kit.ApiFail {
  if self.get_booking_by_id(id) is None {
    return None
  }
  let now_iso = @plugin_kit.now_iso()
  if status == "cancelled" {
    let stmt = self.conn.prepare(
      "UPDATE bookings SET status = 'cancelled', cancel_reason = ?1, cancelled_by = ?2, updated_at = ?3 WHERE id = ?4",
    ) catch {
      e => raise @plugin_kit.Internal("cancel booking: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, cancel_reason.trim().to_owned()) catch { _ => () }
    stmt.bind(index=2, cancelled_by) catch { _ => () }
    stmt.bind(index=3, now_iso) catch { _ => () }
    stmt.bind(index=4, id) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("cancel step: \{@debug.to_string(e)}")
    }
  } else {
    let stmt = self.conn.prepare(
      "UPDATE bookings SET status = 'completed', updated_at = ?1 WHERE id = ?2",
    ) catch {
      e => raise @plugin_kit.Internal("complete booking: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, now_iso) catch { _ => () }
    stmt.bind(index=2, id) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("complete step: \{@debug.to_string(e)}")
    }
  }
  self.get_booking_by_id(id)
}

///|
pub fn Store::update_booking_host_notes(
  self : Store,
  id : String,
  host_notes : String,
) -> Booking? raise @plugin_kit.ApiFail {
  if self.get_booking_by_id(id) is None {
    return None
  }
  let stmt = self.conn.prepare(
    "UPDATE bookings SET host_notes = ?1, updated_at = ?2 WHERE id = ?3",
  ) catch {
    e => raise @plugin_kit.Internal("update notes: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, host_notes.trim().to_owned()) catch { _ => () }
  stmt.bind(index=2, @plugin_kit.now_iso()) catch { _ => () }
  stmt.bind(index=3, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update notes step: \{@debug.to_string(e)}")
  }
  self.get_booking_by_id(id)
}

///|
pub fn Store::list_bookings_for_user(
  self : Store,
  user : AuthUser,
  tab~ : String = "upcoming",
  scope~ : String = "",
  event_type_id~ : String = "all",
  kpi_filter~ : String = "all",
  keyword~ : String = "",
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Array[Booking], BookingsKpi, BookingTabCounts) raise @plugin_kit.ApiFail {
  let tz = self.default_timezone
  let today_iso = get_zoned_parts(now_ms, timezone=tz).iso_date
  let month_prefix = today_iso[:7].to_owned()
  let next7_end_iso = add_days_iso_date(today_iso, 7)

  let use_all = user.is_admin && scope != "mine"
  let scoped : Array[Booking] = []
  if use_all {
    let stmt = self.conn.prepare(
      "SELECT \{BOOKING_COLS} FROM bookings ORDER BY start_time ASC",
    ) catch {
      e => raise @plugin_kit.Internal("list_bookings: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    while (stmt.step() catch { _ => false }) {
      scoped.push(read_booking_row(stmt))
    }
  } else {
    let stmt = self.conn.prepare(
      "SELECT \{BOOKING_COLS} FROM bookings WHERE host_user_id = ?1 ORDER BY start_time ASC",
    ) catch {
      e => raise @plugin_kit.Internal("list_bookings mine: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, user.userid.to_int64()) catch { _ => () }
    while (stmt.step() catch { _ => false }) {
      scoped.push(read_booking_row(stmt))
    }
  }

  let mut today_pending : Int32 = 0
  let mut next_7_days : Int32 = 0
  let mut this_month_total : Int32 = 0
  let mut cancelled_count : Int32 = 0
  let mut upcoming_cnt : Int32 = 0
  let mut completed_cnt : Int32 = 0

  for b in scoped {
    let b_ms = @plugin_kit.parse_iso_to_ms(b.start_time).unwrap_or(0L)
    let b_tz = resolve_timezone(b.timezone, fallback=tz)
    let b_date = get_zoned_parts(b_ms, timezone=b_tz).iso_date
    if b.status == "confirmed" {
      upcoming_cnt += 1
      if b_date == today_iso {
        today_pending += 1
      }
      if b_date >= today_iso && b_date <= next7_end_iso {
        next_7_days += 1
      }
    } else if b.status == "completed" {
      completed_cnt += 1
    } else if b.status == "cancelled" {
      cancelled_count += 1
    }
    if b_date.has_prefix(month_prefix) {
      this_month_total += 1
    }
  }

  let total_cnt : Int32 = scoped.length()
  let cancel_rate : Double = if total_cnt > 0 {
    let tenths = ((cancelled_count.to_double() / total_cnt.to_double()) * 1000.0 +
      0.5).to_int()
    tenths.to_double() / 10.0
  } else {
    0.0
  }

  let kpi : BookingsKpi = {
    today_pending,
    next_7_days,
    this_month_total,
    cancel_rate,
    cancelled_count,
    total_count: total_cnt,
  }
  let counts : BookingTabCounts = {
    upcoming: upcoming_cnt,
    completed: completed_cnt,
    cancelled: cancelled_count,
    all: total_cnt,
  }

  let kw = keyword.trim().to_owned().to_lower()
  let filtered : Array[Booking] = []
  for b in scoped {
    let b_ms = @plugin_kit.parse_iso_to_ms(b.start_time).unwrap_or(0L)
    let b_tz = resolve_timezone(b.timezone, fallback=tz)
    let b_date = get_zoned_parts(b_ms, timezone=b_tz).iso_date

    let pass_tab = if kpi_filter != "" && kpi_filter != "all" {
      match kpi_filter {
        "today" => b.status == "confirmed" && b_date == today_iso
        "next7" =>
          b.status == "confirmed" &&
          b_date >= today_iso &&
          b_date <= next7_end_iso
        "month" => b_date.has_prefix(month_prefix)
        "cancelled" => b.status == "cancelled"
        _ => true
      }
    } else {
      match tab {
        "upcoming" => b.status == "confirmed"
        "completed" => b.status == "completed"
        "cancelled" => b.status == "cancelled"
        _ => true
      }
    }
    if !pass_tab {
      continue
    }
    if event_type_id != "" &&
      event_type_id != "all" &&
      b.event_type_id != event_type_id {
      continue
    }
    if kw != "" {
      let hit = b.booking_code.to_lower().contains(kw) ||
        b.event_title.to_lower().contains(kw) ||
        b.guest_name.to_lower().contains(kw) ||
        b.guest_contact.to_lower().contains(kw) ||
        b.host_user_name.to_lower().contains(kw)
      if !hit {
        continue
      }
    }
    filtered.push(b)
  }

  if tab == "completed" || tab == "cancelled" {
    filtered.sort_by((a, b) => b.start_time.compare(a.start_time))
  } else {
    filtered.sort_by((a, b) => a.start_time.compare(b.start_time))
  }
  (filtered, kpi, counts)
}

///|
pub fn Store::count_today_pending_for_user(
  self : Store,
  user_id : Int32,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Int32 raise @plugin_kit.ApiFail {
  let tz = self.default_timezone
  let today_iso = get_zoned_parts(now_ms, timezone=tz).iso_date
  let stmt = self.conn.prepare(
    "SELECT start_time, timezone FROM bookings WHERE host_user_id = ?1 AND status = 'confirmed'",
  ) catch {
    e => raise @plugin_kit.Internal("count_today: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  let mut cnt : Int32 = 0
  while (stmt.step() catch { _ => false }) {
    let st : String = stmt.column(index=0) catch { _ => "" }
    let btz : String = stmt.column(index=1) catch { _ => tz }
    match @plugin_kit.parse_iso_to_ms(st) {
      Some(ms) => {
        let d = get_zoned_parts(
          ms,
          timezone=resolve_timezone(btz, fallback=tz),
        ).iso_date
        if d == today_iso {
          cnt += 1
        }
      }
      None => ()
    }
  }
  cnt
}

///|
/// Atomically claim confirmed bookings starting within the next 15 minutes whose reminder has not been sent.
pub fn Store::claim_due_pre_meeting_reminders(
  self : Store,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Array[Booking] raise @plugin_kit.ApiFail {
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let horizon_iso = @plugin_kit.format_iso_ms(now_ms + 15L * 60_000L)
  let claimed : Array[Booking] = []

  self.with_immediate_tx(() => {
    let stmt = self.conn.prepare(
      "SELECT \{BOOKING_COLS} FROM bookings " +
      "WHERE status = 'confirmed' AND reminder_sent_at IS NULL AND start_time > ?1 AND start_time <= ?2 " +
      "ORDER BY start_time ASC",
    ) catch {
      e => raise @plugin_kit.Internal("claim_reminders: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, now_iso) catch { _ => () }
    stmt.bind(index=2, horizon_iso) catch { _ => () }
    while (stmt.step() catch { _ => false }) {
      let row = read_booking_row(stmt)
      claimed.push({ ..row, reminder_sent_at: Some(now_iso) })
    }
    if !claimed.is_empty() {
      let upd = self.conn.prepare(
        "UPDATE bookings SET reminder_sent_at = ?1, updated_at = ?2 WHERE id = ?3",
      ) catch {
        e => raise @plugin_kit.Internal("claim_upd: \{@debug.to_string(e)}")
      }
      defer (upd.finalize() catch { _ => () })
      for b in claimed {
        upd.reset() catch { _ => () }
        upd.bind(index=1, now_iso) catch { _ => () }
        upd.bind(index=2, now_iso) catch { _ => () }
        upd.bind(index=3, b.id) catch { _ => () }
        let _ = upd.step() catch { _ => false }
      }
    }
  })

  claimed
}
