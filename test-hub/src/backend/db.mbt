///|
/// SQLite WAL persistence layer for DooTask Test Hub.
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
/// Open SQLite database at `db_path`, configure WAL + PRAGMAs, run idempotent schema & optional demo seed.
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
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL;\n" +
    "PRAGMA synchronous = NORMAL;\n" +
    "PRAGMA foreign_keys = ON;\n" +
    "PRAGMA busy_timeout = 5000;",
  )
  let store : Store = { conn, }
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
fn Store::last_changes(self : Store) -> Int32 {
  let stmt = self.conn.prepare("SELECT changes()") catch { _ => return 0 }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch { _ => return 0 }
  if has {
    let n : Int64 = stmt.column(index=0) catch { _ => 0L }
    n.to_int()
  } else {
    0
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
    #|CREATE TABLE IF NOT EXISTS test_modules (
    #|  id TEXT PRIMARY KEY,
    #|  project_id INTEGER NOT NULL,
    #|  parent_id TEXT REFERENCES test_modules(id) ON DELETE SET NULL,
    #|  name TEXT NOT NULL,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_modules_project
    #|  ON test_modules(project_id, parent_id, sort_order ASC);
    #|CREATE TABLE IF NOT EXISTS test_cases (
    #|  id TEXT PRIMARY KEY,
    #|  project_id INTEGER NOT NULL,
    #|  case_code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  module_id TEXT REFERENCES test_modules(id) ON DELETE SET NULL,
    #|  priority TEXT NOT NULL DEFAULT 'P1',
    #|  case_type TEXT NOT NULL DEFAULT 'functional',
    #|  preconditions TEXT NOT NULL DEFAULT '',
    #|  steps_json TEXT NOT NULL DEFAULT '[]',
    #|  owner_id INTEGER NOT NULL DEFAULT 1,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  tags_json TEXT NOT NULL DEFAULT '[]',
    #|  created_by INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(project_id, case_code)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_cases_project_module
    #|  ON test_cases(project_id, module_id, priority);
    #|CREATE TABLE IF NOT EXISTS test_plans (
    #|  id TEXT PRIMARY KEY,
    #|  project_id INTEGER NOT NULL,
    #|  project_name TEXT NOT NULL DEFAULT '',
    #|  title TEXT NOT NULL,
    #|  version TEXT NOT NULL DEFAULT 'v1.0.0',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  owner_id INTEGER NOT NULL DEFAULT 1,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  due_date TEXT,
    #|  public_token TEXT UNIQUE,
    #|  created_by INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_plans_project_status
    #|  ON test_plans(project_id, status, updated_at DESC);
    #|CREATE TABLE IF NOT EXISTS test_plan_items (
    #|  id TEXT PRIMARY KEY,
    #|  plan_id TEXT NOT NULL REFERENCES test_plans(id) ON DELETE CASCADE,
    #|  source_case_id TEXT,
    #|  case_code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  module_name TEXT NOT NULL DEFAULT '',
    #|  module_path TEXT NOT NULL DEFAULT '',
    #|  priority TEXT NOT NULL DEFAULT 'P1',
    #|  case_type TEXT NOT NULL DEFAULT 'functional',
    #|  preconditions TEXT NOT NULL DEFAULT '',
    #|  steps_json TEXT NOT NULL DEFAULT '[]',
    #|  tags_json TEXT NOT NULL DEFAULT '[]',
    #|  status TEXT NOT NULL DEFAULT 'untested',
    #|  actual_result TEXT NOT NULL DEFAULT '',
    #|  step_results_json TEXT NOT NULL DEFAULT '[]',
    #|  linked_bugs_json TEXT NOT NULL DEFAULT '[]',
    #|  executed_by INTEGER,
    #|  executed_by_name TEXT NOT NULL DEFAULT '',
    #|  executed_at TEXT,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_plan_items_plan_status
    #|  ON test_plan_items(plan_id, status, sort_order ASC);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
pub fn Store::count_all_cases(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM test_cases") catch {
    e => raise @plugin_kit.Internal("count_all_cases: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_all_cases step: \{@debug.to_string(e)}")
  }
  if has {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c.to_int()
  } else {
    0
  }
}

///|
pub fn Store::count_all_plans(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM test_plans") catch {
    e => raise @plugin_kit.Internal("count_all_plans: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_all_plans step: \{@debug.to_string(e)}")
  }
  if has {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c.to_int()
  } else {
    0
  }
}

///|
fn Store::insert_module_raw(
  self : Store,
  id : String,
  project_id : Int32,
  parent_id : String,
  name : String,
  sort_order : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO test_modules (id, project_id, parent_id, name, sort_order, created_at, updated_at) " +
    "VALUES (?1, ?2, NULLIF(?3, ''), ?4, ?5, ?6, ?7)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_module: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, parent_id) catch { _ => () }
  stmt.bind(index=4, name) catch { _ => () }
  stmt.bind(index=5, sort_order.to_int64()) catch { _ => () }
  stmt.bind(index=6, created_at) catch { _ => () }
  stmt.bind(index=7, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_module step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_case_raw(
  self : Store,
  id : String,
  project_id : Int32,
  case_code : String,
  title : String,
  module_id : String,
  priority : String,
  case_type : String,
  preconditions : String,
  steps_json : String,
  owner_id : Int32,
  owner_name : String,
  owner_avatar : String,
  tags_json : String,
  created_by : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO test_cases (" +
    "id, project_id, case_code, title, module_id, priority, case_type, " +
    "preconditions, steps_json, owner_id, owner_name, owner_avatar, " +
    "tags_json, created_by, created_at, updated_at" +
    ") VALUES (?1,?2,?3,?4,NULLIF(?5,''),?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_case: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, case_code) catch { _ => () }
  stmt.bind(index=4, title) catch { _ => () }
  stmt.bind(index=5, module_id) catch { _ => () }
  stmt.bind(index=6, priority) catch { _ => () }
  stmt.bind(index=7, case_type) catch { _ => () }
  stmt.bind(index=8, preconditions) catch { _ => () }
  stmt.bind(index=9, steps_json) catch { _ => () }
  stmt.bind(index=10, owner_id.to_int64()) catch { _ => () }
  stmt.bind(index=11, owner_name) catch { _ => () }
  stmt.bind(index=12, owner_avatar) catch { _ => () }
  stmt.bind(index=13, tags_json) catch { _ => () }
  stmt.bind(index=14, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=15, created_at) catch { _ => () }
  stmt.bind(index=16, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_case step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_plan_raw(
  self : Store,
  id : String,
  project_id : Int32,
  project_name : String,
  title : String,
  version : String,
  description : String,
  status : String,
  owner_id : Int32,
  owner_name : String,
  owner_avatar : String,
  due_date : String,
  public_token : String,
  created_by : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO test_plans (" +
    "id, project_id, project_name, title, version, description, status, " +
    "owner_id, owner_name, owner_avatar, due_date, public_token, " +
    "created_by, created_at, updated_at" +
    ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,NULLIF(?11,''),NULLIF(?12,''),?13,?14,?15)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_plan: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, project_name) catch { _ => () }
  stmt.bind(index=4, title) catch { _ => () }
  stmt.bind(index=5, version) catch { _ => () }
  stmt.bind(index=6, description) catch { _ => () }
  stmt.bind(index=7, status) catch { _ => () }
  stmt.bind(index=8, owner_id.to_int64()) catch { _ => () }
  stmt.bind(index=9, owner_name) catch { _ => () }
  stmt.bind(index=10, owner_avatar) catch { _ => () }
  stmt.bind(index=11, due_date) catch { _ => () }
  stmt.bind(index=12, public_token) catch { _ => () }
  stmt.bind(index=13, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=14, created_at) catch { _ => () }
  stmt.bind(index=15, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_plan step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_plan_item_raw(
  self : Store,
  id : String,
  plan_id : String,
  source_case_id : String,
  case_code : String,
  title : String,
  module_name : String,
  module_path : String,
  priority : String,
  case_type : String,
  preconditions : String,
  steps_json : String,
  tags_json : String,
  status : String,
  actual_result : String,
  step_results_json : String,
  linked_bugs_json : String,
  executed_by : Int32,
  executed_by_name : String,
  executed_at : String,
  sort_order : Int32,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO test_plan_items (" +
    "id, plan_id, source_case_id, case_code, title, module_name, module_path, " +
    "priority, case_type, preconditions, steps_json, tags_json, " +
    "status, actual_result, step_results_json, linked_bugs_json, " +
    "executed_by, executed_by_name, executed_at, sort_order, updated_at" +
    ") VALUES (?1,?2,NULLIF(?3,''),?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,NULLIF(?17,0),?18,NULLIF(?19,''),?20,?21)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_plan_item: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, plan_id) catch { _ => () }
  stmt.bind(index=3, source_case_id) catch { _ => () }
  stmt.bind(index=4, case_code) catch { _ => () }
  stmt.bind(index=5, title) catch { _ => () }
  stmt.bind(index=6, module_name) catch { _ => () }
  stmt.bind(index=7, module_path) catch { _ => () }
  stmt.bind(index=8, priority) catch { _ => () }
  stmt.bind(index=9, case_type) catch { _ => () }
  stmt.bind(index=10, preconditions) catch { _ => () }
  stmt.bind(index=11, steps_json) catch { _ => () }
  stmt.bind(index=12, tags_json) catch { _ => () }
  stmt.bind(index=13, status) catch { _ => () }
  stmt.bind(index=14, actual_result) catch { _ => () }
  stmt.bind(index=15, step_results_json) catch { _ => () }
  stmt.bind(index=16, linked_bugs_json) catch { _ => () }
  stmt.bind(index=17, executed_by.to_int64()) catch { _ => () }
  stmt.bind(index=18, executed_by_name) catch { _ => () }
  stmt.bind(index=19, executed_at) catch { _ => () }
  stmt.bind(index=20, sort_order.to_int64()) catch { _ => () }
  stmt.bind(index=21, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("insert_plan_item step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::set_setting_raw(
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
priv struct DemoCaseSeed {
  id : String
  code : String
  title : String
  module_id : String
  module_name : String
  module_path : String
  priority : String
  case_type : String
  preconditions : String
  steps : Array[TestStep]
  owner_name : String
  tags : Array[String]
  exec_status : String
  actual_result : String
  linked_bugs : Array[LinkedBug]
}

///|
/// Idempotently seed 1 multi-level module tree (5 modules), 8 test cases, and 1 active release plan.
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_all_cases() > 0 || self.count_all_plans() > 0 {
    return
  }
  let now_iso = @plugin_kit.now_iso()
  let today = today_iso_date()
  let due_date = add_days_iso_date(today, 3)

  let demo_cases : Array[DemoCaseSeed] = [
    {
      id: "tc_demo_001",
      code: "TC-001",
      title: "账号密码正常登录并签发双 Token",
      module_id: "mod_demo_auth",
      module_name: "用户认证",
      module_path: "用户认证",
      priority: "P0",
      case_type: "functional",
      preconditions: "已存在启用状态的测试账号 qa_user@demo.com，密码符合复杂度策略。",
      steps: [
        {
          id: "s1",
          action: "打开登录页并输入正确邮箱与密码",
          expected: "输入框无格式报错，登录按钮可点击",
        },
        {
          id: "s2",
          action: "点击「登录」按钮",
          expected: "返回 HTTP 200，签发 AccessToken 与 RefreshToken 并进入工作台",
        },
        {
          id: "s3",
          action: "刷新当前页面",
          expected: "登录态保持有效，顶部正常展示用户信息",
        },
      ],
      owner_name: "陈欣（QA）",
      tags: ["冒烟", "登录", "核心链路"],
      exec_status: "passed",
      actual_result: "登录及刷新保活均正常，Token 有效期与签名校验通过。",
      linked_bugs: [],
    },
    {
      id: "tc_demo_002",
      code: "TC-002",
      title: "连续 5 次密码错误触发账号锁定与风控告警",
      module_id: "mod_demo_auth_sso",
      module_name: "SSO 与多端登录",
      module_path: "用户认证 / SSO 与多端登录",
      priority: "P1",
      case_type: "security",
      preconditions: "账号当前处于未锁定状态，风控阈值配置为 15 分钟内失败 5 次锁定。",
      steps: [
        {
          id: "s1",
          action: "连续 4 次提交错误密码",
          expected: "每次提示「密码错误」并告知剩余尝试次数",
        },
        {
          id: "s2",
          action: "第 5 次提交错误密码",
          expected: "返回 429 锁定提示，禁止继续登录 15 分钟",
        },
        {
          id: "s3",
          action: "立即使用正确密码尝试登录",
          expected: "依然被拦截并保持锁定提示",
        },
      ],
      owner_name: "陈欣（QA）",
      tags: ["风控", "安全"],
      exec_status: "passed",
      actual_result: "第 5 次失败后准确触发 15 分钟冷却，审计日志已落库。",
      linked_bugs: [],
    },
    {
      id: "tc_demo_003",
      code: "TC-003",
      title: "支付网关重复异步回调幂等性校验（防重复入账）",
      module_id: "mod_demo_pay",
      module_name: "订单支付",
      module_path: "订单支付",
      priority: "P0",
      case_type: "api",
      preconditions: "已创建待支付订单 ORD-20260901，金额 ¥1,280.00，支付通道回调密钥已配置。",
      steps: [
        {
          id: "s1",
          action: "发送第 1 次合法签名支付成功回调",
          expected: "订单状态变更为「已支付」，流水表新增 1 条入账记录",
        },
        {
          id: "s2",
          action: "并发重放 3 次相同 trade_no 的支付成功回调",
          expected: "接口返回成功 ACK，但不重复写账、不重复触发权益发放",
        },
        {
          id: "s3",
          action: "核对账务流水与积分余额",
          expected: "仅有 1 笔 ¥1,280.00 入账记录，无重复通知",
        },
      ],
      owner_name: "林致远（测试开发）",
      tags: ["支付", "幂等", "P0核心"],
      exec_status: "failed",
      actual_result: "并发 3 次回调在 50ms 窗口内穿透分布式锁，导致权益发放重复执行 2 次！已提 P0 缺陷单跟进修复。",
      linked_bugs: [
        {
          task_id: 8801,
          title: "[Bug] 支付回调高并发窗口重复发放权益（缺少唯一索引兜底）",
          completed: false,
          project_id: Some(DEMO_PROJECT_ID),
          linked_at: now_iso,
          synced_at: Some(now_iso),
        },
      ],
    },
    {
      id: "tc_demo_004",
      code: "TC-004",
      title: "优惠券叠加满减后实付金额精确到分且禁止负额",
      module_id: "mod_demo_pay",
      module_name: "订单支付",
      module_path: "订单支付",
      priority: "P1",
      case_type: "functional",
      preconditions: "账户拥有「满 200 减 50」与「无门槛 10 元」两张有效优惠券。",
      steps: [
        {
          id: "s1",
          action: "将总价 ¥209.90 商品加入结算页并勾选满减券",
          expected: "实付金额精确显示 ¥159.90，无浮点精度偏差",
        },
        {
          id: "s2",
          action: "将商品数量调整为 ¥19.90 并尝试叠加超过原价的抵扣券",
          expected: "最低实付金额兜底为 ¥0.01 或 ¥0.00，不出现负数",
        },
      ],
      owner_name: "林致远（测试开发）",
      tags: ["计价", "优惠券"],
      exec_status: "passed",
      actual_result: "采用分（整数）运算，边界值 ¥0.01 与 ¥159.90 均校验通过。",
      linked_bugs: [],
    },
    {
      id: "tc_demo_005",
      code: "TC-005",
      title: "部分退款原路退回失败时自动进入补偿重试队列",
      module_id: "mod_demo_pay_refund",
      module_name: "退款与对账",
      module_path: "订单支付 / 退款与对账",
      priority: "P1",
      case_type: "api",
      preconditions: "已存在可退款订单，沙箱环境配置上游支付渠道超时模拟开关。",
      steps: [
        {
          id: "s1",
          action: "发起 ¥200.00 部分退款请求",
          expected: "退款单状态进入「退款处理中」",
        },
        {
          id: "s2",
          action: "上游网关返回 504 Timeout",
          expected: "系统自动入队按 1m/5m/15m 指数退避重试，状态不错误回滚为成功",
        },
        {
          id: "s3",
          action: "恢复网关响应后观察第 1 次补偿",
          expected: "退款单自动更新为「已退款」并发送对账凭证",
        },
      ],
      owner_name: "林致远（测试开发）",
      tags: ["退款", "高可用"],
      exec_status: "blocked",
      actual_result: "测试环境微信沙箱证书今日过期导致退款通道不可达，等待运维更新证书后复测。",
      linked_bugs: [
        {
          task_id: 8802,
          title: "[环境阻塞] 更新预发环境支付沙箱商户证书",
          completed: false,
          project_id: Some(DEMO_PROJECT_ID),
          linked_at: now_iso,
          synced_at: Some(now_iso),
        },
      ],
    },
    {
      id: "tc_demo_006",
      code: "TC-006",
      title: "越权访问校验：普通成员不可读取他人项目私有接口",
      module_id: "mod_demo_sec",
      module_name: "权限安全",
      module_path: "权限安全",
      priority: "P0",
      case_type: "security",
      preconditions: "准备成员 A（项目 101 成员）与成员 B（非项目 101 成员）的合法 Bearer Token。",
      steps: [
        {
          id: "s1",
          action: "使用成员 B 的 Token 请求项目 101 的敏感配置导出接口",
          expected: "服务端返回 HTTP 403 Forbidden，响应体不泄露项目数据",
        },
        {
          id: "s2",
          action: "移除 Authorization 头直接请求内部接口",
          expected: "服务端严格返回 HTTP 401 Unauthorized",
        },
      ],
      owner_name: "周宁（安全测试）",
      tags: ["RBAC", "鉴权", "水平越权"],
      exec_status: "passed",
      actual_result: "跨项目访问返回 403，无 Token 返回 401，符合安全基线。",
      linked_bugs: [],
    },
    {
      id: "tc_demo_007",
      code: "TC-007",
      title: "上传接口严格拦截 .html / .svg / .exe 危险文件防 XSS",
      module_id: "mod_demo_sec",
      module_name: "权限安全",
      module_path: "权限安全",
      priority: "P1",
      case_type: "security",
      preconditions: "准备 payload.svg、test.html 及伪造扩展名为 .xlsx 的文本文件。",
      steps: [
        {
          id: "s1",
          action: "尝试上传 payload.svg 与 test.html 到导入接口",
          expected: "服务端返回 HTTP 400 并拒绝解析",
        },
        {
          id: "s2",
          action: "尝试将 HTML 文件改名为 fake.xlsx 后上传",
          expected: "服务端校验文件魔数失败并返回格式错误提示",
        },
      ],
      owner_name: "周宁（安全测试）",
      tags: ["上传安全", "XSS防护"],
      exec_status: "untested",
      actual_result: "",
      linked_bugs: [],
    },
    {
      id: "tc_demo_008",
      code: "TC-008",
      title: "iOS Safari 与移动端 390px 视口下核心表单零横向溢出",
      module_id: "mod_demo_auth_sso",
      module_name: "SSO 与多端登录",
      module_path: "用户认证 / SSO 与多端登录",
      priority: "P2",
      case_type: "compatibility",
      preconditions: "使用 390×844 移动端视口（含顶部刘海安全区与深色模式）打开应用。",
      steps: [
        {
          id: "s1",
          action: "依次切换三个一级标签页并滚动列表",
          expected: "页面无横向滚动条，表格自动转为色块卡片布局",
        },
        {
          id: "s2",
          action: "点击输入框与下拉选择器",
          expected: "输入框字号 16px 不触发 iOS 缩放，下拉弹层避让安全区与胶囊",
        },
      ],
      owner_name: "陈欣（QA）",
      tags: ["移动端", "深色模式", "兼容性"],
      exec_status: "untested",
      actual_result: "",
      linked_bugs: [],
    },
  ]

  self.with_immediate_tx(() => {
    if self.count_all_cases() > 0 || self.count_all_plans() > 0 {
      return
    }
    // 5-node multi-level module tree
    self.insert_module_raw(
      "mod_demo_auth",
      DEMO_PROJECT_ID,
      "",
      "用户认证",
      1,
      now_iso,
      now_iso,
    )
    self.insert_module_raw(
      "mod_demo_auth_sso",
      DEMO_PROJECT_ID,
      "mod_demo_auth",
      "SSO 与多端登录",
      1,
      now_iso,
      now_iso,
    )
    self.insert_module_raw(
      "mod_demo_pay",
      DEMO_PROJECT_ID,
      "",
      "订单支付",
      2,
      now_iso,
      now_iso,
    )
    self.insert_module_raw(
      "mod_demo_pay_refund",
      DEMO_PROJECT_ID,
      "mod_demo_pay",
      "退款与对账",
      1,
      now_iso,
      now_iso,
    )
    self.insert_module_raw(
      "mod_demo_sec",
      DEMO_PROJECT_ID,
      "",
      "权限安全",
      3,
      now_iso,
      now_iso,
    )

    // 8 structured test cases
    for c in demo_cases {
      let steps_json = Json::array(c.steps.map(s => s.to_json())).stringify()
      let tags_json = Json::array(c.tags.map(Json::string)).stringify()
      self.insert_case_raw(
        c.id,
        DEMO_PROJECT_ID,
        c.code,
        c.title,
        c.module_id,
        c.priority,
        c.case_type,
        c.preconditions,
        steps_json,
        1,
        c.owner_name,
        "",
        tags_json,
        1,
        now_iso,
        now_iso,
      )
    }

    // 1 active release regression test plan
    self.insert_plan_raw(
      "plan_demo_v250",
      DEMO_PROJECT_ID,
      DEMO_PROJECT_NAME,
      "v2.5.0 发版回归测试",
      "v2.5.0",
      "覆盖用户认证、订单支付与权限安全核心链路，发版前需保证 P0 零失败、核心模块通过率 ≥ 95%。",
      "active",
      1,
      "陈欣（QA）",
      "",
      due_date,
      "",
      1,
      now_iso,
      now_iso,
    )

    // 8 frozen plan execution snapshots
    for idx, c in demo_cases {
      let n = idx + 1
      let item_id = if n < 10 {
        "pit_demo_00\{n}"
      } else {
        "pit_demo_0\{n}"
      }
      let steps_json = Json::array(c.steps.map(s => s.to_json())).stringify()
      let tags_json = Json::array(c.tags.map(Json::string)).stringify()
      let step_results : Array[StepResult] = c.steps.map(s => {
        step_id: s.id,
        status: c.exec_status,
        actual: "",
      })
      let step_results_json = Json::array(step_results.map(r => r.to_json())).stringify()
      let linked_bugs_json = Json::array(c.linked_bugs.map(b => b.to_json())).stringify()
      let executed = c.exec_status != "untested"
      self.insert_plan_item_raw(
        item_id,
        "plan_demo_v250",
        c.id,
        c.code,
        c.title,
        c.module_name,
        c.module_path,
        c.priority,
        c.case_type,
        c.preconditions,
        steps_json,
        tags_json,
        c.exec_status,
        c.actual_result,
        step_results_json,
        linked_bugs_json,
        if executed { 1 } else { 0 },
        if executed { c.owner_name } else { "" },
        if executed { now_iso } else { "" },
        n,
        now_iso,
      )
    }

    self.set_setting_raw("case_seq_\{DEMO_PROJECT_ID}", "8")
  })
}

///|
// ---- Settings & Bot Config ----

pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  match self.get_setting_raw("bot_config") {
    None => { userid: None, token: None, name: DEFAULT_BOT_NAME }
    Some(raw) => {
      let parsed = @json.parse(raw) catch {
        _ => return { userid: None, token: None, name: DEFAULT_BOT_NAME }
      }
      match parsed {
        Object(m) => {
          let uid = match json_opt_int(m, "userid") {
            Some(id) if id > 0 => Some(id)
            _ => None
          }
          let tok = match json_opt_str(m, "token") {
            Some(s) if s != "" => Some(s)
            _ => None
          }
          let raw_name = json_str(m, "name", "").trim().to_owned()
          {
            userid: uid,
            token: tok,
            name: if raw_name == "" { DEFAULT_BOT_NAME } else { raw_name },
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
  let obj : Map[String, Json] = Map([])
  obj["userid"] = match cfg.userid {
    Some(id) if id > 0 => Json::number(id.to_double())
    _ => Json::null()
  }
  obj["token"] = match cfg.token {
    Some(t) if t != "" => Json::string(t)
    _ => Json::null()
  }
  obj["name"] = Json::string(cfg.name)
  self.set_setting_raw("bot_config", Json::object(obj).stringify())
}

///|
fn Store::next_project_case_seq_raw(
  self : Store,
  project_id : Int32,
) -> Int32 raise @plugin_kit.ApiFail {
  let key = "case_seq_\{project_id}"
  let current = match self.get_setting_raw(key) {
    Some(v) => @string.parse_int(v.trim().to_owned()) catch { _ => 0 }
    None => 0
  }
  let stmt = self.conn.prepare(
    "SELECT case_code FROM test_cases WHERE project_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("next_seq select: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id.to_int64()) catch { _ => () }
  let mut max_existing : Int32 = 0
  while (stmt.step() catch { _ => false }) {
    let code : String = stmt.column(index=0) catch { _ => "" }
    let seq = parse_case_code_seq(code)
    if seq > max_existing {
      max_existing = seq
    }
  }
  let next = (if current > max_existing { current } else { max_existing }) + 1
  self.set_setting_raw(key, next.to_string())
  next
}

///|
pub fn Store::list_local_projects_with_data(
  self : Store,
) -> Array[(Int32, String)] raise @plugin_kit.ApiFail {
  let map : Map[Int32, String] = Map([])
  let order : Array[Int32] = []

  let s1 = self.conn.prepare(
    "SELECT DISTINCT project_id, project_name FROM test_plans ORDER BY project_id ASC",
  ) catch {
    e => raise @plugin_kit.Internal("local_projects plans: \{@debug.to_string(e)}")
  }
  defer (s1.finalize() catch { _ => () })
  while (s1.step() catch { _ => false }) {
    let pid : Int64 = s1.column(index=0) catch { _ => 0L }
    let pname : String = s1.column(index=1) catch { _ => "" }
    let id = pid.to_int()
    if id > 0 && !map.contains(id) {
      map[id] = if pname != "" { pname } else { "项目 #\{id}" }
      order.push(id)
    }
  }

  let s2 = self.conn.prepare("SELECT DISTINCT project_id FROM test_cases") catch {
    e => raise @plugin_kit.Internal("local_projects cases: \{@debug.to_string(e)}")
  }
  defer (s2.finalize() catch { _ => () })
  while (s2.step() catch { _ => false }) {
    let pid : Int64 = s2.column(index=0) catch { _ => 0L }
    let id = pid.to_int()
    if id > 0 && !map.contains(id) {
      map[id] = "项目 #\{id}"
      order.push(id)
    }
  }

  let s3 = self.conn.prepare("SELECT DISTINCT project_id FROM test_modules") catch {
    e => raise @plugin_kit.Internal("local_projects mods: \{@debug.to_string(e)}")
  }
  defer (s3.finalize() catch { _ => () })
  while (s3.step() catch { _ => false }) {
    let pid : Int64 = s3.column(index=0) catch { _ => 0L }
    let id = pid.to_int()
    if id > 0 && !map.contains(id) {
      map[id] = "项目 #\{id}"
      order.push(id)
    }
  }

  let out : Array[(Int32, String)] = []
  for id in order {
    out.push((id, map.get(id).unwrap_or("项目 #\{id}")))
  }
  out
}

///|
// ---- Modules ----

fn read_module_row(stmt : @sqlite3.Statement) -> TestModule {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let project_id : Int64 = stmt.column(index=1) catch { _ => 0L }
  let parent_id_raw : String = stmt.column(index=2) catch { _ => "" }
  let name : String = stmt.column(index=3) catch { _ => "" }
  let sort_order : Int64 = stmt.column(index=4) catch { _ => 0L }
  let created_at : String = stmt.column(index=5) catch { _ => "" }
  let updated_at : String = stmt.column(index=6) catch { _ => "" }
  let case_count : Int64 = stmt.column(index=7) catch { _ => 0L }
  {
    id,
    project_id: project_id.to_int(),
    parent_id: if parent_id_raw == "" { None } else { Some(parent_id_raw) },
    name,
    sort_order: sort_order.to_int(),
    case_count: case_count.to_int(),
    created_at,
    updated_at,
  }
}

///|
pub fn Store::list_modules(
  self : Store,
  project_id : Int32,
) -> Array[TestModule] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT m.id, m.project_id, COALESCE(m.parent_id, ''), m.name, m.sort_order, m.created_at, m.updated_at, " +
    "(SELECT COUNT(*) FROM test_cases c WHERE c.module_id = m.id) AS case_count " +
    "FROM test_modules m WHERE m.project_id = ?1 ORDER BY m.sort_order ASC, m.created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_modules: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id.to_int64()) catch { _ => () }
  let out : Array[TestModule] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_module_row(stmt))
  }
  out
}

///|
pub fn Store::get_module_by_id(
  self : Store,
  id : String,
) -> TestModule? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT m.id, m.project_id, COALESCE(m.parent_id, ''), m.name, m.sort_order, m.created_at, m.updated_at, " +
    "(SELECT COUNT(*) FROM test_cases c WHERE c.module_id = m.id) AS case_count " +
    "FROM test_modules m WHERE m.id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_module_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch { _ => false }
  if has {
    Some(read_module_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::build_module_path_map(
  self : Store,
  project_id : Int32,
) -> Map[String, (String, String)] raise @plugin_kit.ApiFail {
  let modules = self.list_modules(project_id)
  let by_id : Map[String, TestModule] = Map([])
  for m in modules {
    by_id[m.id] = m
  }
  let out : Map[String, (String, String)] = Map([])
  for m in modules {
    let rev_parts : Array[String] = [m.name]
    let guard_seen : Map[String, Bool] = Map([])
    guard_seen[m.id] = true
    let mut cur_parent = m.parent_id
    while cur_parent is Some(pid) && !guard_seen.contains(pid) {
      guard_seen[pid] = true
      match by_id.get(pid) {
        Some(pm) => {
          rev_parts.push(pm.name)
          cur_parent = pm.parent_id
        }
        None => break
      }
    }
    let parts : Array[String] = []
    let mut i = rev_parts.length() - 1
    while i >= 0 {
      parts.push(rev_parts[i])
      i -= 1
    }
    out[m.id] = (m.name, parts.join(" / "))
  }
  out
}

///|
pub fn Store::collect_descendant_module_ids(
  self : Store,
  project_id : Int32,
  root_module_id : String,
) -> Array[String] raise @plugin_kit.ApiFail {
  let modules = self.list_modules(project_id)
  let children_map : Map[String, Array[String]] = Map([])
  for m in modules {
    if m.parent_id is Some(pid) {
      match children_map.get(pid) {
        Some(list) => list.push(m.id)
        None => children_map[pid] = [m.id]
      }
    }
  }
  let result : Array[String] = []
  let queue : Array[String] = [root_module_id]
  let seen : Map[String, Bool] = Map([])
  let mut head = 0
  while head < queue.length() {
    let id = queue[head]
    head += 1
    if seen.contains(id) {
      continue
    }
    seen[id] = true
    result.push(id)
    if children_map.get(id) is Some(kids) {
      for k in kids {
        queue.push(k)
      }
    }
  }
  result
}

///|
fn Store::create_module_raw(
  self : Store,
  project_id : Int32,
  parent_id : String?,
  name : String,
) -> TestModule raise @plugin_kit.ApiFail {
  let clean_name = name.trim().to_owned()
  if clean_name == "" {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "模块名称不能为空")
  }
  let pid_str = match parent_id {
    Some(p) if p.trim().to_owned() != "" => p.trim().to_owned()
    _ => ""
  }
  if pid_str != "" {
    match self.get_module_by_id(pid_str) {
      Some(pm) if pm.project_id == project_id => ()
      _ =>
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "父级模块不存在或不属于当前项目",
        )
    }
  }
  let stmt_max = self.conn.prepare(
    "SELECT COALESCE(MAX(sort_order), 0) FROM test_modules " +
    "WHERE project_id = ?1 AND ((parent_id IS NULL AND ?2 = '') OR parent_id = ?2)",
  ) catch {
    e => raise @plugin_kit.Internal("max_sort: \{@debug.to_string(e)}")
  }
  defer (stmt_max.finalize() catch { _ => () })
  stmt_max.bind(index=1, project_id.to_int64()) catch { _ => () }
  stmt_max.bind(index=2, pid_str) catch { _ => () }
  let max_sort : Int32 = if (stmt_max.step() catch { _ => false }) {
    let m : Int64 = stmt_max.column(index=0) catch { _ => 0L }
    m.to_int()
  } else {
    0
  }

  let id = "mod_\{self.random_hex_sync(6)}"
  let now_iso = @plugin_kit.now_iso()
  self.insert_module_raw(
    id,
    project_id,
    pid_str,
    clean_name,
    max_sort + 1,
    now_iso,
    now_iso,
  )
  {
    id,
    project_id,
    parent_id: if pid_str == "" { None } else { Some(pid_str) },
    name: clean_name,
    sort_order: max_sort + 1,
    case_count: 0,
    created_at: now_iso,
    updated_at: now_iso,
  }
}

///|
pub fn Store::create_module(
  self : Store,
  project_id : Int32,
  parent_id~ : String? = None,
  name : String,
) -> TestModule raise @plugin_kit.ApiFail {
  self.create_module_raw(project_id, parent_id, name)
}

///|
pub fn Store::update_module(
  self : Store,
  id : String,
  name? : String,
  parent_id_specified~ : Bool = false,
  parent_id~ : String? = None,
  sort_order? : Int32,
) -> TestModule? raise @plugin_kit.ApiFail {
  let existing = match self.get_module_by_id(id) {
    Some(m) => m
    None => return None
  }
  let next_name = match name {
    Some(n) => n.trim().to_owned()
    None => existing.name
  }
  if next_name == "" {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "模块名称不能为空")
  }
  let next_parent_opt = if parent_id_specified {
    match parent_id {
      Some(p) if p.trim().to_owned() != "" => Some(p.trim().to_owned())
      _ => None
    }
  } else {
    existing.parent_id
  }
  if next_parent_opt is Some(np) {
    if np == id {
      raise @plugin_kit.BadRequest("BAD_REQUEST", "模块不能将自身设为父级")
    }
    let descendants = self.collect_descendant_module_ids(existing.project_id, id)
    for d in descendants {
      if d == np {
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "不能将模块移动到其子模块下",
        )
      }
    }
    match self.get_module_by_id(np) {
      Some(pm) if pm.project_id == existing.project_id => ()
      _ => raise @plugin_kit.BadRequest("BAD_REQUEST", "目标父级模块不存在")
    }
  }
  let next_sort = sort_order.unwrap_or(existing.sort_order)
  let now_iso = @plugin_kit.now_iso()
  let parent_str = next_parent_opt.unwrap_or("")
  let stmt = self.conn.prepare(
    "UPDATE test_modules SET name = ?1, parent_id = NULLIF(?2, ''), sort_order = ?3, updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("update_module: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_name) catch { _ => () }
  stmt.bind(index=2, parent_str) catch { _ => () }
  stmt.bind(index=3, next_sort.to_int64()) catch { _ => () }
  stmt.bind(index=4, now_iso) catch { _ => () }
  stmt.bind(index=5, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_module step: \{@debug.to_string(e)}")
  }
  self.get_module_by_id(id)
}

///|
pub fn Store::delete_module(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let existing = match self.get_module_by_id(id) {
    Some(m) => m
    None => return false
  }
  let parent_str = existing.parent_id.unwrap_or("")
  let now_iso = @plugin_kit.now_iso()
  self.with_immediate_tx(() => {
    let s1 = self.conn.prepare(
      "UPDATE test_modules SET parent_id = NULLIF(?1, ''), updated_at = ?2 WHERE parent_id = ?3",
    ) catch {
      e => raise @plugin_kit.Internal("delete_module s1: \{@debug.to_string(e)}")
    }
    defer (s1.finalize() catch { _ => () })
    s1.bind(index=1, parent_str) catch { _ => () }
    s1.bind(index=2, now_iso) catch { _ => () }
    s1.bind(index=3, id) catch { _ => () }
    let _ = s1.step() catch { _ => false }

    let s2 = self.conn.prepare(
      "UPDATE test_cases SET module_id = NULLIF(?1, ''), updated_at = ?2 WHERE module_id = ?3",
    ) catch {
      e => raise @plugin_kit.Internal("delete_module s2: \{@debug.to_string(e)}")
    }
    defer (s2.finalize() catch { _ => () })
    s2.bind(index=1, parent_str) catch { _ => () }
    s2.bind(index=2, now_iso) catch { _ => () }
    s2.bind(index=3, id) catch { _ => () }
    let _ = s2.step() catch { _ => false }

    let s3 = self.conn.prepare("DELETE FROM test_modules WHERE id = ?1") catch {
      e => raise @plugin_kit.Internal("delete_module s3: \{@debug.to_string(e)}")
    }
    defer (s3.finalize() catch { _ => () })
    s3.bind(index=1, id) catch { _ => () }
    let _ = s3.step() catch { _ => false }
  })
  true
}

///|
fn split_module_path_segments(module_path : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder()
  for ch in module_path {
    if ch == '/' || ch == '\\' || ch == '>' || ch == '｜' || ch == '|' {
      let s = buf.to_string().trim().to_owned()
      if s != "" {
        out.push(s)
        if out.length() >= 4 {
          buf.reset()
          break
        }
      }
      buf.reset()
    } else {
      buf.write_char(ch)
    }
  }
  if out.length() < 4 {
    let tail = buf.to_string().trim().to_owned()
    if tail != "" {
      out.push(tail)
    }
  }
  out
}

///|
fn Store::ensure_module_by_path_raw(
  self : Store,
  project_id : Int32,
  module_path : String,
) -> String? raise @plugin_kit.ApiFail {
  let segments = split_module_path_segments(module_path)
  if segments.is_empty() {
    return None
  }
  let mut parent_id : String? = None
  for seg in segments {
    let pid_str = parent_id.unwrap_or("")
    let stmt = self.conn.prepare(
      "SELECT id FROM test_modules " +
      "WHERE project_id = ?1 AND ((parent_id IS NULL AND ?2 = '') OR parent_id = ?2) " +
      "AND LOWER(name) = LOWER(?3) LIMIT 1",
    ) catch {
      e => raise @plugin_kit.Internal("ensure_mod find: \{@debug.to_string(e)}")
    }
    stmt.bind(index=1, project_id.to_int64()) catch { _ => () }
    stmt.bind(index=2, pid_str) catch { _ => () }
    stmt.bind(index=3, seg) catch { _ => () }
    let found_id = if (stmt.step() catch { _ => false }) {
      let fid : String = stmt.column(index=0) catch { _ => "" }
      fid
    } else {
      ""
    }
    stmt.finalize() catch { _ => () }
    if found_id != "" {
      parent_id = Some(found_id)
    } else {
      let created = self.create_module_raw(project_id, parent_id, seg)
      parent_id = Some(created.id)
    }
  }
  parent_id
}

///|
// ---- Test Cases ----

const CASE_COLS : String = "id, project_id, case_code, title, COALESCE(module_id, ''), priority, case_type, preconditions, steps_json, owner_id, owner_name, owner_avatar, tags_json, created_by, created_at, updated_at"

///|
fn read_case_row(
  stmt : @sqlite3.Statement,
  mod_map : Map[String, (String, String)],
) -> TestCase {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let project_id : Int64 = stmt.column(index=1) catch { _ => 0L }
  let case_code : String = stmt.column(index=2) catch { _ => "" }
  let title : String = stmt.column(index=3) catch { _ => "" }
  let mod_id_raw : String = stmt.column(index=4) catch { _ => "" }
  let priority : String = stmt.column(index=5) catch { _ => "P1" }
  let case_type : String = stmt.column(index=6) catch { _ => "functional" }
  let preconditions : String = stmt.column(index=7) catch { _ => "" }
  let steps_json : String = stmt.column(index=8) catch { _ => "[]" }
  let owner_id : Int64 = stmt.column(index=9) catch { _ => 1L }
  let owner_name_raw : String = stmt.column(index=10) catch { _ => "" }
  let owner_avatar : String = stmt.column(index=11) catch { _ => "" }
  let tags_json : String = stmt.column(index=12) catch { _ => "[]" }
  let created_by : Int64 = stmt.column(index=13) catch { _ => 1L }
  let created_at : String = stmt.column(index=14) catch { _ => "" }
  let updated_at : String = stmt.column(index=15) catch { _ => "" }

  let module_id = if mod_id_raw == "" { None } else { Some(mod_id_raw) }
  let (module_name, module_path) = match module_id {
    Some(mid) => mod_map.get(mid).unwrap_or(("未分组", "未分组"))
    None => ("未分组", "未分组")
  }
  let oid = owner_id.to_int()
  {
    id,
    project_id: project_id.to_int(),
    case_code,
    title,
    module_id,
    module_name,
    module_path,
    priority: if priority == "" { "P1" } else { priority },
    case_type: if case_type == "" { "functional" } else { case_type },
    preconditions,
    steps: parse_steps_str(steps_json),
    owner_id: oid,
    owner_name: if owner_name_raw == "" {
      "用户#\{oid}"
    } else {
      owner_name_raw
    },
    owner_avatar,
    tags: parse_string_array_str(tags_json),
    created_by: created_by.to_int(),
    created_at,
    updated_at,
  }
}

///|
pub fn Store::list_cases(
  self : Store,
  project_id : Int32,
  module_id~ : String = "all",
  priority~ : String = "all",
  case_type~ : String = "all",
  keyword~ : String = "",
) -> Array[TestCase] raise @plugin_kit.ApiFail {
  let mod_map = self.build_module_path_map(project_id)
  let stmt = self.conn.prepare(
    "SELECT \{CASE_COLS} FROM test_cases WHERE project_id = ?1 ORDER BY case_code ASC, created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_cases: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, project_id.to_int64()) catch { _ => () }

  let allowed_mod_ids : Map[String, Bool] = Map([])
  let mut filter_by_mod_set = false
  let mut filter_unassigned = false
  if module_id != "" && module_id != "all" {
    if module_id == "unassigned" {
      filter_unassigned = true
    } else {
      filter_by_mod_set = true
      let ids = self.collect_descendant_module_ids(project_id, module_id)
      for mid in ids {
        allowed_mod_ids[mid] = true
      }
    }
  }

  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[TestCase] = []
  while (stmt.step() catch { _ => false }) {
    let tc = read_case_row(stmt, mod_map)
    if filter_unassigned {
      if tc.module_id is Some(_) {
        continue
      }
    } else if filter_by_mod_set {
      match tc.module_id {
        Some(mid) if allowed_mod_ids.contains(mid) => ()
        _ => continue
      }
    }
    if priority != "" && priority != "all" && tc.priority != priority {
      continue
    }
    if case_type != "" && case_type != "all" && tc.case_type != case_type {
      continue
    }
    if kw != "" {
      let mut matched = tc.case_code.to_lower().contains(kw) ||
        tc.title.to_lower().contains(kw) ||
        tc.module_path.to_lower().contains(kw) ||
        tc.owner_name.to_lower().contains(kw)
      if !matched {
        for tag in tc.tags {
          if tag.to_lower().contains(kw) {
            matched = true
            break
          }
        }
      }
      if !matched {
        continue
      }
    }
    out.push(tc)
  }
  out
}

///|
pub fn Store::get_case_by_id(
  self : Store,
  id : String,
) -> TestCase? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{CASE_COLS} FROM test_cases WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_case_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch { _ => false }
  if !has {
    return None
  }
  let pid : Int64 = stmt.column(index=1) catch { _ => 0L }
  let mod_map = self.build_module_path_map(pid.to_int())
  Some(read_case_row(stmt, mod_map))
}

///|
fn Store::create_case_in_tx(
  self : Store,
  project_id : Int32,
  module_id : String?,
  title : String,
  priority : String,
  case_type : String,
  preconditions : String,
  steps : Array[TestStep],
  owner_id : Int32,
  owner_name : String,
  owner_avatar : String,
  tags : Array[String],
  actor : AuthUser,
) -> String raise @plugin_kit.ApiFail {
  let clean_title = title.trim().to_owned()
  if clean_title == "" {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "用例标题不能为空")
  }
  let mut resolved_mod_str = match module_id {
    Some(m) if m.trim().to_owned() != "" => m.trim().to_owned()
    _ => ""
  }
  if resolved_mod_str != "" {
    match self.get_module_by_id(resolved_mod_str) {
      Some(m) if m.project_id == project_id => ()
      _ => resolved_mod_str = ""
    }
  }
  let id = "tc_\{self.random_hex_sync(8)}"
  let seq = self.next_project_case_seq_raw(project_id)
  let case_code = format_case_code(seq)
  let clean_steps = normalize_steps(steps)
  let clean_tags = normalize_tags(tags)
  let steps_json = Json::array(clean_steps.map(s => s.to_json())).stringify()
  let tags_json = Json::array(clean_tags.map(Json::string)).stringify()
  let now_iso = @plugin_kit.now_iso()
  let final_owner_name = if owner_name.trim().to_owned() == "" {
    actor.nickname
  } else {
    owner_name.trim().to_owned()
  }
  self.insert_case_raw(
    id,
    project_id,
    case_code,
    clean_title,
    resolved_mod_str,
    if is_valid_priority(priority) { priority } else { "P1" },
    if is_valid_case_type(case_type) { case_type } else { "functional" },
    preconditions.trim().to_owned(),
    steps_json,
    if owner_id > 0 { owner_id } else { actor.userid },
    final_owner_name,
    owner_avatar,
    tags_json,
    actor.userid,
    now_iso,
    now_iso,
  )
  id
}

///|
pub fn Store::create_case(
  self : Store,
  project_id : Int32,
  title : String,
  actor : AuthUser,
  module_id~ : String? = None,
  priority~ : String = "P1",
  case_type~ : String = "functional",
  preconditions~ : String = "",
  steps~ : Array[TestStep] = [],
  owner_id? : Int32,
  owner_name? : String,
  owner_avatar? : String,
  tags~ : Array[String] = [],
) -> TestCase raise @plugin_kit.ApiFail {
  let mut created_id = ""
  self.with_immediate_tx(() => {
    created_id = self.create_case_in_tx(
      project_id,
      module_id,
      title,
      priority,
      case_type,
      preconditions,
      steps,
      owner_id.unwrap_or(actor.userid),
      owner_name.unwrap_or(actor.nickname),
      owner_avatar.unwrap_or(actor.avatar),
      tags,
      actor,
    )
  })
  match self.get_case_by_id(created_id) {
    Some(tc) => tc
    None => raise @plugin_kit.Internal("Created test case not found")
  }
}

///|
pub fn Store::update_case(
  self : Store,
  id : String,
  title? : String,
  module_id_specified~ : Bool = false,
  module_id~ : String? = None,
  priority? : String,
  case_type? : String,
  preconditions? : String,
  steps? : Array[TestStep],
  owner_id? : Int32,
  owner_name? : String,
  owner_avatar? : String,
  tags? : Array[String],
) -> TestCase? raise @plugin_kit.ApiFail {
  let existing = match self.get_case_by_id(id) {
    Some(tc) => tc
    None => return None
  }
  let next_title = match title {
    Some(t) => t.trim().to_owned()
    None => existing.title
  }
  if next_title == "" {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "用例标题不能为空")
  }
  let next_mod_opt = if module_id_specified {
    match module_id {
      Some(m) if m.trim().to_owned() != "" => Some(m.trim().to_owned())
      _ => None
    }
  } else {
    existing.module_id
  }
  if next_mod_opt is Some(mid) {
    match self.get_module_by_id(mid) {
      Some(m) if m.project_id == existing.project_id => ()
      _ =>
        raise @plugin_kit.BadRequest(
          "BAD_REQUEST",
          "目标模块不存在或不属于当前项目",
        )
    }
  }
  let next_priority = match priority {
    Some(p) if is_valid_priority(p) => p
    _ => existing.priority
  }
  let next_type = match case_type {
    Some(ct) if is_valid_case_type(ct) => ct
    _ => existing.case_type
  }
  let next_pre = match preconditions {
    Some(p) => p.trim().to_owned()
    None => existing.preconditions
  }
  let next_steps = match steps {
    Some(s) => normalize_steps(s)
    None => existing.steps
  }
  let next_tags = match tags {
    Some(t) => normalize_tags(t)
    None => existing.tags
  }
  let next_owner_id = owner_id.unwrap_or(existing.owner_id)
  let next_owner_name = owner_name.unwrap_or(existing.owner_name)
  let next_owner_avatar = owner_avatar.unwrap_or(existing.owner_avatar)
  let now_iso = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE test_cases SET " +
    "title = ?1, module_id = NULLIF(?2, ''), priority = ?3, case_type = ?4, " +
    "preconditions = ?5, steps_json = ?6, owner_id = ?7, owner_name = ?8, " +
    "owner_avatar = ?9, tags_json = ?10, updated_at = ?11 WHERE id = ?12",
  ) catch {
    e => raise @plugin_kit.Internal("update_case: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_title) catch { _ => () }
  stmt.bind(index=2, next_mod_opt.unwrap_or("")) catch { _ => () }
  stmt.bind(index=3, next_priority) catch { _ => () }
  stmt.bind(index=4, next_type) catch { _ => () }
  stmt.bind(index=5, next_pre) catch { _ => () }
  stmt.bind(
    index=6,
    Json::array(next_steps.map(s => s.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=7, next_owner_id.to_int64()) catch { _ => () }
  stmt.bind(index=8, next_owner_name) catch { _ => () }
  stmt.bind(index=9, next_owner_avatar) catch { _ => () }
  stmt.bind(index=10, Json::array(next_tags.map(Json::string)).stringify()) catch {
    _ => ()
  }
  stmt.bind(index=11, now_iso) catch { _ => () }
  stmt.bind(index=12, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_case step: \{@debug.to_string(e)}")
  }
  self.get_case_by_id(id)
}

///|
pub fn Store::delete_case(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM test_cases WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_case: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_case step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
fn strip_copy_suffix(title : String) -> String {
  if title.has_suffix("（副本）") {
    title[:title.length() - 4].to_owned()
  } else {
    title
  }
}

///|
pub fn Store::duplicate_case(
  self : Store,
  id : String,
  actor : AuthUser,
) -> TestCase? raise @plugin_kit.ApiFail {
  let source = match self.get_case_by_id(id) {
    Some(c) => c
    None => return None
  }
  let base_title = strip_copy_suffix(source.title)
  let cloned_steps : Array[TestStep] = []
  for i, s in source.steps {
    cloned_steps.push({
      id: "stp_\{i + 1}",
      action: s.action,
      expected: s.expected,
    })
  }
  let created = self.create_case(
    source.project_id,
    "\{base_title}（副本）",
    actor,
    module_id=source.module_id,
    priority=source.priority,
    case_type=source.case_type,
    preconditions=source.preconditions,
    steps=cloned_steps,
    owner_id=source.owner_id,
    owner_name=source.owner_name,
    owner_avatar=source.owner_avatar,
    tags=source.tags,
  )
  Some(created)
}

///|
pub fn Store::batch_cases_action(
  self : Store,
  ids : Array[String],
  action : String,
  priority? : String,
  module_id~ : String? = None,
  project_id? : Int32,
) -> Int32 raise @plugin_kit.ApiFail {
  let seen : Map[String, Bool] = Map([])
  let clean_ids : Array[String] = []
  for id in ids {
    let t = id.trim().to_owned()
    if t != "" && !seen.contains(t) {
      seen[t] = true
      clean_ids.push(t)
    }
  }
  if clean_ids.is_empty() {
    return 0
  }
  let now_iso = @plugin_kit.now_iso()
  let mut total_affected : Int32 = 0

  if action == "delete" {
    self.with_immediate_tx(() => {
      for cid in clean_ids {
        let stmt = self.conn.prepare("DELETE FROM test_cases WHERE id = ?1") catch {
          e => raise @plugin_kit.Internal("batch_del: \{@debug.to_string(e)}")
        }
        stmt.bind(index=1, cid) catch { _ => () }
        let _ = stmt.step() catch { _ => false }
        stmt.finalize() catch { _ => () }
        total_affected += self.last_changes()
      }
    })
    return total_affected
  }

  if action == "update_priority" {
    let p = match priority {
      Some(v) if is_valid_priority(v) => v
      _ => raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请选择目标优先级")
    }
    self.with_immediate_tx(() => {
      for cid in clean_ids {
        let stmt = self.conn.prepare(
          "UPDATE test_cases SET priority = ?1, updated_at = ?2 WHERE id = ?3",
        ) catch {
          e => raise @plugin_kit.Internal("batch_prio: \{@debug.to_string(e)}")
        }
        stmt.bind(index=1, p) catch { _ => () }
        stmt.bind(index=2, now_iso) catch { _ => () }
        stmt.bind(index=3, cid) catch { _ => () }
        let _ = stmt.step() catch { _ => false }
        stmt.finalize() catch { _ => () }
        total_affected += self.last_changes()
      }
    })
    return total_affected
  }

  if action == "move_module" {
    let target_mod = match module_id {
      Some(m) if m.trim().to_owned() != "" => m.trim().to_owned()
      _ => ""
    }
    if target_mod != "" {
      match self.get_module_by_id(target_mod) {
        None => raise @plugin_kit.BadRequest("BAD_REQUEST", "目标模块不存在")
        Some(m) =>
          if project_id is Some(pid) && pid > 0 && m.project_id != pid {
            raise @plugin_kit.BadRequest(
              "BAD_REQUEST",
              "目标模块不属于当前项目",
            )
          }
      }
    }
    self.with_immediate_tx(() => {
      for cid in clean_ids {
        let stmt = self.conn.prepare(
          "UPDATE test_cases SET module_id = NULLIF(?1, ''), updated_at = ?2 WHERE id = ?3",
        ) catch {
          e => raise @plugin_kit.Internal("batch_move: \{@debug.to_string(e)}")
        }
        stmt.bind(index=1, target_mod) catch { _ => () }
        stmt.bind(index=2, now_iso) catch { _ => () }
        stmt.bind(index=3, cid) catch { _ => () }
        let _ = stmt.step() catch { _ => false }
        stmt.finalize() catch { _ => () }
        total_affected += self.last_changes()
      }
    })
    return total_affected
  }

  raise @plugin_kit.BadRequest("VALIDATION_ERROR", "不支持的批量操作")
}

///|
pub fn Store::bulk_import_cases(
  self : Store,
  project_id : Int32,
  default_module_id : String?,
  rows : Array[ImportCaseRow],
  actor : AuthUser,
) -> Array[TestCase] raise @plugin_kit.ApiFail {
  let created_ids : Array[String] = []
  self.with_immediate_tx(() => {
    for row in rows {
      let clean_title = row.title.trim().to_owned()
      if clean_title == "" {
        continue
      }
      let resolved_mod = if row.module_path.trim().to_owned() != "" {
        self.ensure_module_by_path_raw(project_id, row.module_path.trim().to_owned())
      } else {
        default_module_id
      }
      let cid = self.create_case_in_tx(
        project_id,
        resolved_mod,
        clean_title,
        row.priority,
        row.case_type,
        row.preconditions,
        row.steps,
        actor.userid,
        actor.nickname,
        actor.avatar,
        row.tags,
        actor,
      )
      created_ids.push(cid)
    }
  })

  let out : Array[TestCase] = []
  for cid in created_ids {
    if self.get_case_by_id(cid) is Some(tc) {
      out.push(tc)
    }
  }
  out
}

///|
// ---- Test Plans & Frozen Snapshots ----

const PLAN_COLS : String = "id, project_id, project_name, title, version, description, status, owner_id, owner_name, owner_avatar, COALESCE(due_date, ''), COALESCE(public_token, ''), created_by, created_at, updated_at"

///|
const PLAN_ITEM_COLS : String = "id, plan_id, COALESCE(source_case_id, ''), case_code, title, module_name, module_path, priority, case_type, preconditions, steps_json, tags_json, status, actual_result, step_results_json, linked_bugs_json, COALESCE(executed_by, 0), executed_by_name, COALESCE(executed_at, ''), sort_order, updated_at"

///|
fn read_plan_item_row(stmt : @sqlite3.Statement) -> TestPlanItem {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let plan_id : String = stmt.column(index=1) catch { _ => "" }
  let source_case_raw : String = stmt.column(index=2) catch { _ => "" }
  let case_code : String = stmt.column(index=3) catch { _ => "" }
  let title : String = stmt.column(index=4) catch { _ => "" }
  let module_name_raw : String = stmt.column(index=5) catch { _ => "" }
  let module_path_raw : String = stmt.column(index=6) catch { _ => "" }
  let priority : String = stmt.column(index=7) catch { _ => "P1" }
  let case_type : String = stmt.column(index=8) catch { _ => "functional" }
  let preconditions : String = stmt.column(index=9) catch { _ => "" }
  let steps_json : String = stmt.column(index=10) catch { _ => "[]" }
  let tags_json : String = stmt.column(index=11) catch { _ => "[]" }
  let status : String = stmt.column(index=12) catch { _ => "untested" }
  let actual_result : String = stmt.column(index=13) catch { _ => "" }
  let step_results_json : String = stmt.column(index=14) catch { _ => "[]" }
  let linked_bugs_json : String = stmt.column(index=15) catch { _ => "[]" }
  let executed_by_raw : Int64 = stmt.column(index=16) catch { _ => 0L }
  let executed_by_name : String = stmt.column(index=17) catch { _ => "" }
  let executed_at_raw : String = stmt.column(index=18) catch { _ => "" }
  let sort_order : Int64 = stmt.column(index=19) catch { _ => 0L }
  let updated_at : String = stmt.column(index=20) catch { _ => "" }

  let mod_name = if module_name_raw == "" { "未分组" } else { module_name_raw }
  let mod_path = if module_path_raw != "" {
    module_path_raw
  } else {
    mod_name
  }
  {
    id,
    plan_id,
    source_case_id: if source_case_raw == "" {
      None
    } else {
      Some(source_case_raw)
    },
    case_code,
    title,
    module_name: mod_name,
    module_path: mod_path,
    priority: if priority == "" { "P1" } else { priority },
    case_type: if case_type == "" { "functional" } else { case_type },
    preconditions,
    steps: parse_steps_str(steps_json),
    tags: parse_string_array_str(tags_json),
    status: if status == "" { "untested" } else { status },
    actual_result,
    step_results: parse_step_results_str(step_results_json),
    linked_bugs: parse_linked_bugs_str(linked_bugs_json),
    executed_by: if executed_by_raw > 0L {
      Some(executed_by_raw.to_int())
    } else {
      None
    },
    executed_by_name,
    executed_at: if executed_at_raw == "" { None } else { Some(executed_at_raw) },
    sort_order: sort_order.to_int(),
    updated_at,
  }
}

///|
fn Store::get_plan_items_raw(
  self : Store,
  plan_id : String,
) -> Array[TestPlanItem] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{PLAN_ITEM_COLS} FROM test_plan_items WHERE plan_id = ?1 ORDER BY sort_order ASC, case_code ASC",
  ) catch {
    e => raise @plugin_kit.Internal("get_plan_items: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, plan_id) catch { _ => () }
  let out : Array[TestPlanItem] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_plan_item_row(stmt))
  }
  out
}

///|
fn read_plan_row_base(
  stmt : @sqlite3.Statement,
) -> (
  String,
  Int32,
  String,
  String,
  String,
  String,
  String,
  Int32,
  String,
  String,
  String?,
  String?,
  Int32,
  String,
  String,
) {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let project_id : Int64 = stmt.column(index=1) catch { _ => 0L }
  let project_name_raw : String = stmt.column(index=2) catch { _ => "" }
  let title : String = stmt.column(index=3) catch { _ => "" }
  let version : String = stmt.column(index=4) catch { _ => "v1.0.0" }
  let description : String = stmt.column(index=5) catch { _ => "" }
  let status : String = stmt.column(index=6) catch { _ => "active" }
  let owner_id : Int64 = stmt.column(index=7) catch { _ => 1L }
  let owner_name_raw : String = stmt.column(index=8) catch { _ => "" }
  let owner_avatar : String = stmt.column(index=9) catch { _ => "" }
  let due_date_raw : String = stmt.column(index=10) catch { _ => "" }
  let public_token_raw : String = stmt.column(index=11) catch { _ => "" }
  let created_by : Int64 = stmt.column(index=12) catch { _ => 1L }
  let created_at : String = stmt.column(index=13) catch { _ => "" }
  let updated_at : String = stmt.column(index=14) catch { _ => "" }

  let pid = project_id.to_int()
  let oid = owner_id.to_int()
  (
    id,
    pid,
    if project_name_raw == "" { "项目 #\{pid}" } else { project_name_raw },
    title,
    version,
    description,
    if status == "" { "active" } else { status },
    oid,
    if owner_name_raw == "" { "用户#\{oid}" } else { owner_name_raw },
    owner_avatar,
    if due_date_raw == "" { None } else { Some(due_date_raw) },
    if public_token_raw == "" { None } else { Some(public_token_raw) },
    created_by.to_int(),
    created_at,
    updated_at,
  )
}

///|
fn build_plan_from_base(
  b : (
    String,
    Int32,
    String,
    String,
    String,
    String,
    String,
    Int32,
    String,
    String,
    String?,
    String?,
    Int32,
    String,
    String,
  ),
  items : Array[TestPlanItem],
  include_items : Bool,
) -> TestPlan {
  let stats = compute_plan_stats(items)
  {
    id: b.0,
    project_id: b.1,
    project_name: b.2,
    title: b.3,
    version: b.4,
    description: b.5,
    status: b.6,
    owner_id: b.7,
    owner_name: b.8,
    owner_avatar: b.9,
    due_date: b.10,
    public_token: b.11,
    created_by: b.12,
    created_at: b.13,
    updated_at: b.14,
    stats,
    items: if include_items { Some(items) } else { None },
  }
}

///|
pub fn Store::list_plans(
  self : Store,
  project_id? : Int32,
  status~ : String = "all",
  keyword~ : String = "",
) -> Array[TestPlan] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{PLAN_COLS} FROM test_plans " +
    "ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END, updated_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_plans: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })

  let bases : Array[
    (
      String,
      Int32,
      String,
      String,
      String,
      String,
      String,
      Int32,
      String,
      String,
      String?,
      String?,
      Int32,
      String,
      String,
    ),
  ] = []
  let kw = keyword.trim().to_owned().to_lower()

  while (stmt.step() catch { _ => false }) {
    let b = read_plan_row_base(stmt)
    if project_id is Some(pid) && pid > 0 && b.1 != pid {
      continue
    }
    if status != "" && status != "all" && b.6 != status {
      continue
    }
    if kw != "" {
      let matched = b.3.to_lower().contains(kw) ||
        b.4.to_lower().contains(kw) ||
        b.2.to_lower().contains(kw) ||
        b.8.to_lower().contains(kw)
      if !matched {
        continue
      }
    }
    bases.push(b)
  }

  let out : Array[TestPlan] = []
  for b in bases {
    let items = self.get_plan_items_raw(b.0)
    out.push(build_plan_from_base(b, items, false))
  }
  out
}

///|
pub fn Store::get_plan_by_id(
  self : Store,
  id : String,
  include_items~ : Bool = true,
) -> TestPlan? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{PLAN_COLS} FROM test_plans WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_plan_by_id: \{@debug.to_string(e)}")
  }
  let base_opt = {
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, id) catch { _ => () }
    if (stmt.step() catch { _ => false }) {
      Some(read_plan_row_base(stmt))
    } else {
      None
    }
  }
  match base_opt {
    None => None
    Some(b) => {
      let items = self.get_plan_items_raw(b.0)
      Some(build_plan_from_base(b, items, include_items))
    }
  }
}

///|
pub fn Store::create_plan(
  self : Store,
  project_id : Int32,
  title : String,
  version : String,
  actor : AuthUser,
  project_name~ : String = "",
  description~ : String = "",
  owner_id? : Int32,
  owner_name? : String,
  owner_avatar? : String,
  due_date~ : String? = None,
  selection_mode~ : String = "all",
  module_ids~ : Array[String] = [],
  priorities~ : Array[String] = [],
  case_ids~ : Array[String] = [],
) -> TestPlan raise @plugin_kit.ApiFail {
  let clean_title = title.trim().to_owned()
  if clean_title == "" {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "测试计划名称不能为空")
  }
  let clean_version = if version.trim().to_owned() == "" {
    "v1.0.0"
  } else {
    version.trim().to_owned()
  }

  let all_cases = self.list_cases(project_id)
  let selected : Array[TestCase] = []

  if selection_mode == "cases" && !case_ids.is_empty() {
    let id_set : Map[String, Bool] = Map([])
    for cid in case_ids {
      id_set[cid] = true
    }
    for c in all_cases {
      if id_set.contains(c.id) {
        selected.push(c)
      }
    }
  } else if selection_mode == "modules" && !module_ids.is_empty() {
    let expanded : Map[String, Bool] = Map([])
    for mid in module_ids {
      for did in self.collect_descendant_module_ids(project_id, mid) {
        expanded[did] = true
      }
    }
    for c in all_cases {
      if c.module_id is Some(mid) && expanded.contains(mid) {
        selected.push(c)
      }
    }
  } else if selection_mode == "priorities" && !priorities.is_empty() {
    let p_set : Map[String, Bool] = Map([])
    for p in priorities {
      p_set[p] = true
    }
    for c in all_cases {
      if p_set.contains(c.priority) {
        selected.push(c)
      }
    }
  } else {
    for c in all_cases {
      selected.push(c)
    }
  }

  if selected.is_empty() {
    raise @plugin_kit.BadRequest(
      "BAD_REQUEST",
      "所选条件下没有可纳入的测试用例，请先添加用例或调整筛选条件",
    )
  }

  let plan_id = "plan_\{self.random_hex_sync(8)}"
  let now_iso = @plugin_kit.now_iso()
  let final_proj_name = if project_name.trim().to_owned() == "" {
    "项目 #\{project_id}"
  } else {
    project_name.trim().to_owned()
  }
  let final_owner_id = owner_id.unwrap_or(actor.userid)
  let final_owner_name = match owner_name {
    Some(n) if n.trim().to_owned() != "" => n.trim().to_owned()
    _ => actor.nickname
  }
  let final_owner_avatar = owner_avatar.unwrap_or(actor.avatar)
  let due_str = match due_date {
    Some(d) if d.trim().to_owned() != "" => d.trim().to_owned()
    _ => ""
  }

  self.with_immediate_tx(() => {
    self.insert_plan_raw(
      plan_id,
      project_id,
      final_proj_name,
      clean_title,
      clean_version,
      description.trim().to_owned(),
      "active",
      final_owner_id,
      final_owner_name,
      final_owner_avatar,
      due_str,
      "",
      actor.userid,
      now_iso,
      now_iso,
    )

    for idx, c in selected {
      let item_id = "pit_\{self.random_hex_sync(8)}"
      let init_sr : Array[StepResult] = c.steps.map(s => {
        step_id: s.id,
        status: "untested",
        actual: "",
      })
      self.insert_plan_item_raw(
        item_id,
        plan_id,
        c.id,
        c.case_code,
        c.title,
        c.module_name,
        c.module_path,
        c.priority,
        c.case_type,
        c.preconditions,
        Json::array(c.steps.map(s => s.to_json())).stringify(),
        Json::array(c.tags.map(Json::string)).stringify(),
        "untested",
        "",
        Json::array(init_sr.map(r => r.to_json())).stringify(),
        "[]",
        0,
        "",
        "",
        idx + 1,
        now_iso,
      )
    }
  })

  match self.get_plan_by_id(plan_id, include_items=true) {
    Some(p) => p
    None => raise @plugin_kit.Internal("Created plan not found")
  }
}

///|
pub fn Store::update_plan(
  self : Store,
  id : String,
  title? : String,
  version? : String,
  description? : String,
  status? : String,
  owner_id? : Int32,
  owner_name? : String,
  owner_avatar? : String,
  due_date_specified~ : Bool = false,
  due_date~ : String? = None,
) -> TestPlan? raise @plugin_kit.ApiFail {
  let existing = match self.get_plan_by_id(id, include_items=false) {
    Some(p) => p
    None => return None
  }
  let next_title = match title {
    Some(t) => t.trim().to_owned()
    None => existing.title
  }
  if next_title == "" {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "测试计划名称不能为空")
  }
  let next_version = match version {
    Some(v) if v.trim().to_owned() != "" => v.trim().to_owned()
    _ => existing.version
  }
  let next_desc = match description {
    Some(d) => d.trim().to_owned()
    None => existing.description
  }
  let next_status = match status {
    Some(s) if is_valid_plan_status(s) => s
    _ => existing.status
  }
  let next_due = if due_date_specified {
    match due_date {
      Some(d) if d.trim().to_owned() != "" => d.trim().to_owned()
      _ => ""
    }
  } else {
    existing.due_date.unwrap_or("")
  }
  let now_iso = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE test_plans SET " +
    "title = ?1, version = ?2, description = ?3, status = ?4, " +
    "owner_id = ?5, owner_name = ?6, owner_avatar = ?7, due_date = NULLIF(?8, ''), updated_at = ?9 " +
    "WHERE id = ?10",
  ) catch {
    e => raise @plugin_kit.Internal("update_plan: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_title) catch { _ => () }
  stmt.bind(index=2, next_version) catch { _ => () }
  stmt.bind(index=3, next_desc) catch { _ => () }
  stmt.bind(index=4, next_status) catch { _ => () }
  stmt.bind(index=5, owner_id.unwrap_or(existing.owner_id).to_int64()) catch {
    _ => ()
  }
  stmt.bind(index=6, owner_name.unwrap_or(existing.owner_name)) catch { _ => () }
  stmt.bind(index=7, owner_avatar.unwrap_or(existing.owner_avatar)) catch {
    _ => ()
  }
  stmt.bind(index=8, next_due) catch { _ => () }
  stmt.bind(index=9, now_iso) catch { _ => () }
  stmt.bind(index=10, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_plan step: \{@debug.to_string(e)}")
  }
  self.get_plan_by_id(id, include_items=true)
}

///|
pub fn Store::delete_plan(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM test_plans WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_plan: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_plan step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
pub fn Store::update_plan_item(
  self : Store,
  plan_id : String,
  item_id : String,
  actor : AuthUser,
  status? : String,
  actual_result? : String,
  step_results? : Array[StepResult],
  linked_bugs? : Array[LinkedBug],
) -> (TestPlanItem, TestPlan)? raise @plugin_kit.ApiFail {
  let stmt_get = self.conn.prepare(
    "SELECT \{PLAN_ITEM_COLS} FROM test_plan_items WHERE id = ?1 AND plan_id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("get_plan_item: \{@debug.to_string(e)}")
  }
  let existing_opt = {
    defer (stmt_get.finalize() catch { _ => () })
    stmt_get.bind(index=1, item_id) catch { _ => () }
    stmt_get.bind(index=2, plan_id) catch { _ => () }
    if (stmt_get.step() catch { _ => false }) {
      Some(read_plan_item_row(stmt_get))
    } else {
      None
    }
  }
  let existing = match existing_opt {
    Some(x) => x
    None => return None
  }

  let now_iso = @plugin_kit.now_iso()
  let next_status = match status {
    Some(s) => normalize_exec_status(s)
    None => existing.status
  }
  let status_changed = status is Some(_) && next_status != existing.status
  let next_exec_by : Int32 = if next_status == "untested" {
    0
  } else if status_changed || existing.executed_by is None {
    actor.userid
  } else {
    existing.executed_by.unwrap_or(actor.userid)
  }
  let next_exec_name = if next_status == "untested" {
    ""
  } else if status_changed || existing.executed_by_name == "" {
    actor.nickname
  } else {
    existing.executed_by_name
  }
  let next_exec_at = if next_status == "untested" {
    ""
  } else if status_changed || existing.executed_at is None {
    now_iso
  } else {
    existing.executed_at.unwrap_or(now_iso)
  }

  let next_actual = actual_result.unwrap_or(existing.actual_result)
  let next_sr = step_results.unwrap_or(existing.step_results)
  let next_bugs : Array[LinkedBug] = match linked_bugs {
    None => existing.linked_bugs
    Some(list) => {
      let seen : Map[Int32, Bool] = Map([])
      let out : Array[LinkedBug] = []
      for b in list {
        if b.task_id <= 0 || seen.contains(b.task_id) {
          continue
        }
        seen[b.task_id] = true
        let raw_t = b.title.trim().to_owned()
        let title = if raw_t == "" {
          "任务 #\{b.task_id}"
        } else if raw_t.length() > 200 {
          raw_t[:200].to_owned()
        } else {
          raw_t
        }
        out.push({
          task_id: b.task_id,
          title,
          completed: b.completed,
          project_id: b.project_id,
          linked_at: if b.linked_at == "" { now_iso } else { b.linked_at },
          synced_at: match b.synced_at {
            Some(s) if s != "" => Some(s)
            _ => Some(now_iso)
          },
        })
      }
      out
    }
  }

  self.with_immediate_tx(() => {
    let s1 = self.conn.prepare(
      "UPDATE test_plan_items SET " +
      "status = ?1, actual_result = ?2, step_results_json = ?3, linked_bugs_json = ?4, " +
      "executed_by = NULLIF(?5, 0), executed_by_name = ?6, executed_at = NULLIF(?7, ''), updated_at = ?8 " +
      "WHERE id = ?9 AND plan_id = ?10",
    ) catch {
      e => raise @plugin_kit.Internal("update_plan_item: \{@debug.to_string(e)}")
    }
    defer (s1.finalize() catch { _ => () })
    s1.bind(index=1, next_status) catch { _ => () }
    s1.bind(index=2, next_actual) catch { _ => () }
    s1.bind(index=3, Json::array(next_sr.map(r => r.to_json())).stringify()) catch {
      _ => ()
    }
    s1.bind(index=4, Json::array(next_bugs.map(b => b.to_json())).stringify()) catch {
      _ => ()
    }
    s1.bind(index=5, next_exec_by.to_int64()) catch { _ => () }
    s1.bind(index=6, next_exec_name) catch { _ => () }
    s1.bind(index=7, next_exec_at) catch { _ => () }
    s1.bind(index=8, now_iso) catch { _ => () }
    s1.bind(index=9, item_id) catch { _ => () }
    s1.bind(index=10, plan_id) catch { _ => () }
    let _ = s1.step() catch { _ => false }

    let s2 = self.conn.prepare(
      "UPDATE test_plans SET updated_at = ?1 WHERE id = ?2",
    ) catch {
      e =>
        raise @plugin_kit.Internal("touch_plan: \{@debug.to_string(e)}")
    }
    defer (s2.finalize() catch { _ => () })
    s2.bind(index=1, now_iso) catch { _ => () }
    s2.bind(index=2, plan_id) catch { _ => () }
    let _ = s2.step() catch { _ => false }
  })

  let plan = match self.get_plan_by_id(plan_id, include_items=true) {
    Some(p) => p
    None => return None
  }
  let mut updated_item : TestPlanItem? = None
  if plan.items is Some(items) {
    for it in items {
      if it.id == item_id {
        updated_item = Some(it)
        break
      }
    }
  }
  match updated_item {
    Some(it) => Some((it, plan))
    None => None
  }
}

///|
pub fn Store::update_plan_item_bugs_synced(
  self : Store,
  plan_id : String,
  synced_map : Map[Int32, (String, Bool)],
) -> TestPlan? raise @plugin_kit.ApiFail {
  let plan = match self.get_plan_by_id(plan_id, include_items=true) {
    Some(p) => p
    None => return None
  }
  let items = match plan.items {
    Some(l) => l
    None => return Some(plan)
  }
  let now_iso = @plugin_kit.now_iso()
  self.with_immediate_tx(() => {
    for item in items {
      if item.linked_bugs.is_empty() {
        continue
      }
      let mut changed = false
      let next_bugs : Array[LinkedBug] = []
      for b in item.linked_bugs {
        match synced_map.get(b.task_id) {
          None => next_bugs.push(b)
          Some((remote_title, remote_completed)) => {
            changed = true
            next_bugs.push({
              task_id: b.task_id,
              title: if remote_title != "" { remote_title } else { b.title },
              completed: remote_completed,
              project_id: b.project_id,
              linked_at: b.linked_at,
              synced_at: Some(now_iso),
            })
          }
        }
      }
      if changed {
        let stmt = self.conn.prepare(
          "UPDATE test_plan_items SET linked_bugs_json = ?1, updated_at = ?2 WHERE id = ?3",
        ) catch {
          e => raise @plugin_kit.Internal("sync_bugs update: \{@debug.to_string(e)}")
        }
        stmt.bind(
          index=1,
          Json::array(next_bugs.map(b => b.to_json())).stringify(),
        ) catch {
          _ => ()
        }
        stmt.bind(index=2, now_iso) catch { _ => () }
        stmt.bind(index=3, item.id) catch { _ => () }
        let _ = stmt.step() catch { _ => false }
        stmt.finalize() catch { _ => () }
      }
    }
  })
  self.get_plan_by_id(plan_id, include_items=true)
}

///|
pub fn Store::toggle_plan_public_share(
  self : Store,
  plan_id : String,
  enable : Bool,
) -> TestPlan? raise @plugin_kit.ApiFail {
  let existing = match self.get_plan_by_id(plan_id, include_items=false) {
    Some(p) => p
    None => return None
  }
  let next_token = if enable {
    match existing.public_token {
      Some(t) if t != "" => t
      _ => self.random_hex_sync(16)
    }
  } else {
    ""
  }
  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "UPDATE test_plans SET public_token = NULLIF(?1, ''), updated_at = ?2 WHERE id = ?3",
  ) catch {
    e => raise @plugin_kit.Internal("toggle_share: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_token) catch { _ => () }
  stmt.bind(index=2, now_iso) catch { _ => () }
  stmt.bind(index=3, plan_id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.get_plan_by_id(plan_id, include_items=true)
}

///|
/// Sanitized public quality report: strictly exposes only non-sensitive aggregates and module health.
pub fn Store::get_public_report_by_token(
  self : Store,
  token : String,
) -> PublicQualityReport? raise @plugin_kit.ApiFail {
  if token.length() < 12 {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT \{PLAN_COLS} FROM test_plans WHERE public_token = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("public_report: \{@debug.to_string(e)}")
  }
  let base_opt = {
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, token) catch { _ => () }
    if (stmt.step() catch { _ => false }) {
      Some(read_plan_row_base(stmt))
    } else {
      None
    }
  }
  match base_opt {
    None => None
    Some(b) => {
      let items = self.get_plan_items_raw(b.0)
      Some({
        title: b.3,
        version: b.4,
        project_name: b.2,
        status: b.6,
        due_date: b.10,
        updated_at: b.14,
        stats: compute_plan_stats(items),
        module_health: compute_module_health(items),
      })
    }
  }
}

///|
pub fn Store::get_quality_report_summary_json(
  self : Store,
  project_id? : Int32,
  plan_id? : String,
) -> Json raise @plugin_kit.ApiFail {
  let plans = self.list_plans(project_id?, status="all")
  let mut total_executions : Int32 = 0
  let mut total_passed : Int32 = 0
  let mut total_effective : Int32 = 0
  let bug_map : Map[Int32, Bool] = Map([])
  let mut blocked_plans_count : Int32 = 0
  let mut active_plans : Int32 = 0

  let all_plan_items : Array[(TestPlan, Array[TestPlanItem])] = []
  for p in plans {
    let items = self.get_plan_items_raw(p.id)
    all_plan_items.push((p, items))
    total_executions += p.stats.total
    total_passed += p.stats.passed
    total_effective += p.stats.passed + p.stats.failed + p.stats.blocked
    if p.stats.verdict == "block" {
      blocked_plans_count += 1
    }
    if p.status == "active" {
      active_plans += 1
    }
    for item in items {
      for b in item.linked_bugs {
        if b.task_id > 0 {
          match bug_map.get(b.task_id) {
            None => bug_map[b.task_id] = b.completed
            Some(prev) => bug_map[b.task_id] = prev && b.completed
          }
        }
      }
    }
  }

  let mut unresolved_bugs : Int32 = 0
  for _, completed in bug_map {
    if !completed {
      unresolved_bugs += 1
    }
  }
  let overall_pass_rate = if total_effective > 0 {
    round_one_decimal(total_passed.to_double() / total_effective.to_double())
  } else {
    0.0
  }

  let selected_plan_id = match plan_id {
    Some(pid) if pid != "" => Some(pid)
    _ => if !plans.is_empty() { Some(plans[0].id) } else { None }
  }
  let selected_plan = match selected_plan_id {
    Some(pid) => self.get_plan_by_id(pid, include_items=true)
    None => None
  }

  let scope_items : Array[TestPlanItem] = match selected_plan {
    Some(sp) => sp.items.unwrap_or([])
    None => {
      let flat : Array[TestPlanItem] = []
      for pair in all_plan_items {
        for it in pair.1 {
          flat.push(it)
        }
      }
      flat
    }
  }
  let module_health = compute_module_health(scope_items)

  let blockers : Array[BlockerIssueItem] = []
  match selected_plan {
    Some(sp) =>
      for item in sp.items.unwrap_or([]) {
        if item.status == "failed" || item.status == "blocked" {
          blockers.push({
            plan_id: sp.id,
            plan_title: sp.title,
            version: sp.version,
            item_id: item.id,
            case_code: item.case_code,
            title: item.title,
            module_path: item.module_path,
            priority: item.priority,
            status: item.status,
            actual_result: item.actual_result,
            linked_bugs: item.linked_bugs,
          })
        }
      }
    None =>
      for pair in all_plan_items {
        let p = pair.0
        for item in pair.1 {
          if item.status == "failed" || item.status == "blocked" {
            blockers.push({
              plan_id: p.id,
              plan_title: p.title,
              version: p.version,
              item_id: item.id,
              case_code: item.case_code,
              title: item.title,
              module_path: item.module_path,
              priority: item.priority,
              status: item.status,
              actual_result: item.actual_result,
              linked_bugs: item.linked_bugs,
            })
          }
        }
      }
  }

  let prio_rank = fn(p : String) -> Int32 {
    match p {
      "P0" => 0
      "P1" => 1
      "P2" => 2
      _ => 3
    }
  }
  blockers.sort_by((a, b) => {
    let pd = prio_rank(a.priority) - prio_rank(b.priority)
    if pd != 0 {
      pd
    } else {
      (if a.status == "failed" { 0 } else { 1 }) -
      (if b.status == "failed" { 0 } else { 1 })
    }
  })

  let overview : Map[String, Json] = Map([])
  overview["totalPlans"] = Json::number(plans.length().to_double())
  overview["activePlans"] = Json::number(active_plans.to_double())
  overview["totalExecutions"] = Json::number(total_executions.to_double())
  overview["overallPassRate"] = Json::number(overall_pass_rate)
  overview["totalLinkedBugs"] = Json::number(bug_map.length().to_double())
  overview["unresolvedBugs"] = Json::number(unresolved_bugs.to_double())
  overview["blockedPlansCount"] = Json::number(blocked_plans_count.to_double())

  let root : Map[String, Json] = Map([])
  root["overview"] = Json::object(overview)
  root["plans"] = Json::array(plans.map(p => p.to_json()))
  root["selectedPlan"] = match selected_plan {
    Some(sp) => sp.to_json()
    None => Json::null()
  }
  root["moduleHealth"] = Json::array(module_health.map(m => m.to_json()))
  root["blockers"] = Json::array(blockers.map(b => b.to_json()))
  Json::object(root)
}

///|
pub fn Store::get_global_overview_counts(
  self : Store,
) -> (Int32, Int32, Int32) raise @plugin_kit.ApiFail {
  let plans = self.list_plans(status="active")
  let mut failed_or_blocked : Int32 = 0
  let mut blocked_release_plans : Int32 = 0
  for p in plans {
    failed_or_blocked += p.stats.failed + p.stats.blocked
    if p.stats.verdict == "block" {
      blocked_release_plans += 1
    }
  }
  (plans.length(), failed_or_blocked, blocked_release_plans)
}

///|
/// List all test cases across projects with resolved module paths for unified search.
pub fn Store::list_all_cases(
  self : Store,
) -> Array[TestCase] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{CASE_COLS} FROM test_cases ORDER BY updated_at DESC, case_code ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_all_cases: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })

  let mod_cache : Map[Int32, Map[String, (String, String)]] = Map([])
  let out : Array[TestCase] = []
  while (stmt.step() catch { _ => false }) {
    let pid_raw : Int64 = stmt.column(index=1) catch { _ => 0L }
    let pid = pid_raw.to_int()
    let mod_map = match mod_cache.get(pid) {
      Some(m) => m
      None => {
        let built = self.build_module_path_map(pid)
        mod_cache[pid] = built
        built
      }
    }
    out.push(read_case_row(stmt, mod_map))
  }
  out
}

///|
/// List all test plans with their frozen items for unified search.
pub fn Store::list_all_plans_with_items(
  self : Store,
) -> Array[(TestPlan, Array[TestPlanItem])] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{PLAN_COLS} FROM test_plans " +
    "ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END, updated_at DESC",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "list_all_plans_with_items: \{@debug.to_string(e)}",
      )
  }
  let bases : Array[
    (
      String,
      Int32,
      String,
      String,
      String,
      String,
      String,
      Int32,
      String,
      String,
      String?,
      String?,
      Int32,
      String,
      String,
    ),
  ] = []
  {
    defer (stmt.finalize() catch { _ => () })
    while (stmt.step() catch { _ => false }) {
      bases.push(read_plan_row_base(stmt))
    }
  }
  let out : Array[(TestPlan, Array[TestPlanItem])] = []
  for b in bases {
    let items = self.get_plan_items_raw(b.0)
    let plan = build_plan_from_base(b, items, false)
    out.push((plan, items))
  }
  out
}
