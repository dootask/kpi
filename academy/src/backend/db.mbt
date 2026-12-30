///|
/// SQLite WAL persistence layer for DooTask Academy.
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
/// Cryptographic random hex backed by SQLite `randomblob` (OS CSPRNG).
pub fn Store::random_hex_sync(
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
fn Store::random_cert_code_sync(
  self : Store,
  issued_at_ms : Int64,
) -> String raise @plugin_kit.ApiFail {
  let dt = @plugin_kit.unix_ms_to_datetime(issued_at_ms)
  let hex = self.random_hex_sync(4).to_upper()
  let suffix = if hex.length() >= 6 { hex[:6].to_owned() } else { hex }
  "CERT-\{dt.year}-\{suffix}"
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
    #|CREATE TABLE IF NOT EXISTS courses (
    #|  id TEXT PRIMARY KEY,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT '通用培训',
    #|  cover_color TEXT NOT NULL DEFAULT '#84c56a',
    #|  cover_icon TEXT NOT NULL DEFAULT 'book',
    #|  required INTEGER NOT NULL DEFAULT 1,
    #|  estimated_minutes INTEGER NOT NULL DEFAULT 30,
    #|  linked_exam_id TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'published',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS course_chapters (
    #|  id TEXT PRIMARY KEY,
    #|  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    #|  title TEXT NOT NULL,
    #|  content_md TEXT NOT NULL DEFAULT '',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  duration_minutes INTEGER NOT NULL DEFAULT 10,
    #|  required INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_chapters_course
    #|  ON course_chapters(course_id, sort_order ASC);
    #|CREATE TABLE IF NOT EXISTS course_attachments (
    #|  id TEXT PRIMARY KEY,
    #|  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    #|  chapter_id TEXT NOT NULL DEFAULT '',
    #|  filename TEXT NOT NULL,
    #|  ext TEXT NOT NULL,
    #|  mime TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  stored_path TEXT NOT NULL,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_attachments_course
    #|  ON course_attachments(course_id, chapter_id);
    #|CREATE TABLE IF NOT EXISTS course_assignments (
    #|  id TEXT PRIMARY KEY,
    #|  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    #|  target_type TEXT NOT NULL,
    #|  target_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  target_names_json TEXT NOT NULL DEFAULT '[]',
    #|  due_at INTEGER,
    #|  assigned_by INTEGER NOT NULL DEFAULT 0,
    #|  assigned_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_assignments_course
    #|  ON course_assignments(course_id);
    #|CREATE TABLE IF NOT EXISTS chapter_progress (
    #|  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    #|  chapter_id TEXT NOT NULL REFERENCES course_chapters(id) ON DELETE CASCADE,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  completed INTEGER NOT NULL DEFAULT 0,
    #|  study_seconds INTEGER NOT NULL DEFAULT 0,
    #|  completed_at INTEGER,
    #|  updated_at INTEGER NOT NULL,
    #|  PRIMARY KEY (chapter_id, user_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_progress_course_user
    #|  ON chapter_progress(course_id, user_id);
    #|CREATE TABLE IF NOT EXISTS questions (
    #|  id TEXT PRIMARY KEY,
    #|  q_type TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT '综合知识',
    #|  difficulty TEXT NOT NULL DEFAULT 'medium',
    #|  stem TEXT NOT NULL,
    #|  options_json TEXT NOT NULL DEFAULT '[]',
    #|  answer_json TEXT NOT NULL DEFAULT '""',
    #|  explanation TEXT NOT NULL DEFAULT '',
    #|  default_score REAL NOT NULL DEFAULT 10.0,
    #|  partial_credit_rule TEXT NOT NULL DEFAULT 'half',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_questions_filter
    #|  ON questions(category, q_type, difficulty);
    #|CREATE TABLE IF NOT EXISTS exams (
    #|  id TEXT PRIMARY KEY,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT '企业认证',
    #|  mode TEXT NOT NULL DEFAULT 'fixed',
    #|  question_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  random_rules_json TEXT NOT NULL DEFAULT '[]',
    #|  shuffle_options INTEGER NOT NULL DEFAULT 1,
    #|  duration_minutes INTEGER NOT NULL DEFAULT 30,
    #|  pass_score REAL NOT NULL DEFAULT 60.0,
    #|  total_score REAL NOT NULL DEFAULT 100.0,
    #|  max_attempts INTEGER NOT NULL DEFAULT 3,
    #|  max_tab_switches INTEGER NOT NULL DEFAULT 5,
    #|  force_submit_on_switch INTEGER NOT NULL DEFAULT 0,
    #|  answer_policy TEXT NOT NULL DEFAULT 'immediate',
    #|  start_at INTEGER,
    #|  end_at INTEGER,
    #|  linked_course_id TEXT NOT NULL DEFAULT '',
    #|  partial_credit_rule TEXT NOT NULL DEFAULT 'half',
    #|  cert_enabled INTEGER NOT NULL DEFAULT 1,
    #|  cert_title TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'published',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS exam_attempts (
    #|  id TEXT PRIMARY KEY,
    #|  exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'in_progress',
    #|  paper_json TEXT NOT NULL,
    #|  answers_json TEXT NOT NULL DEFAULT '{}',
    #|  flags_json TEXT NOT NULL DEFAULT '[]',
    #|  grading_json TEXT NOT NULL DEFAULT '{}',
    #|  objective_score REAL NOT NULL DEFAULT 0.0,
    #|  subjective_score REAL NOT NULL DEFAULT 0.0,
    #|  total_score REAL NOT NULL DEFAULT 0.0,
    #|  max_score REAL NOT NULL DEFAULT 100.0,
    #|  passed INTEGER NOT NULL DEFAULT 0,
    #|  tab_switches INTEGER NOT NULL DEFAULT 0,
    #|  force_submitted INTEGER NOT NULL DEFAULT 0,
    #|  started_at INTEGER NOT NULL,
    #|  deadline_at INTEGER NOT NULL,
    #|  submitted_at INTEGER,
    #|  graded_at INTEGER,
    #|  graded_by INTEGER NOT NULL DEFAULT 0,
    #|  graded_by_name TEXT NOT NULL DEFAULT '',
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_attempts_exam_user
    #|  ON exam_attempts(exam_id, user_id, started_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_attempts_status
    #|  ON exam_attempts(status, submitted_at DESC);
    #|CREATE TABLE IF NOT EXISTS wrong_questions (
    #|  user_id INTEGER NOT NULL,
    #|  question_id TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT '',
    #|  q_type TEXT NOT NULL DEFAULT '',
    #|  difficulty TEXT NOT NULL DEFAULT 'medium',
    #|  stem TEXT NOT NULL,
    #|  options_json TEXT NOT NULL DEFAULT '[]',
    #|  correct_answer_json TEXT NOT NULL DEFAULT '""',
    #|  last_user_answer_json TEXT NOT NULL DEFAULT '""',
    #|  explanation TEXT NOT NULL DEFAULT '',
    #|  wrong_count INTEGER NOT NULL DEFAULT 1,
    #|  mastered INTEGER NOT NULL DEFAULT 0,
    #|  last_wrong_at INTEGER NOT NULL,
    #|  PRIMARY KEY (user_id, question_id)
    #|);
    #|CREATE TABLE IF NOT EXISTS certificates (
    #|  id TEXT PRIMARY KEY,
    #|  cert_code TEXT NOT NULL UNIQUE,
    #|  exam_id TEXT NOT NULL,
    #|  exam_title TEXT NOT NULL,
    #|  course_id TEXT NOT NULL DEFAULT '',
    #|  course_title TEXT NOT NULL DEFAULT '',
    #|  attempt_id TEXT NOT NULL,
    #|  user_id INTEGER NOT NULL,
    #|  holder_name TEXT NOT NULL,
    #|  cert_title TEXT NOT NULL,
    #|  score REAL NOT NULL,
    #|  max_score REAL NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'valid',
    #|  issued_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_certs_user
    #|  ON certificates(user_id, issued_at DESC);
    #|CREATE TABLE IF NOT EXISTS app_meta (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
fn Store::count_table(
  self : Store,
  table : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM \{table}") catch {
    e => raise @plugin_kit.Internal("count_table prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_table step: \{@debug.to_string(e)}")
  }
  if has {
    let n : Int64 = stmt.column(index=0) catch { _ => 0L }
    n.to_int()
  } else {
    0
  }
}

///|
pub fn Store::get_meta(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT value FROM app_meta WHERE key = ?1") catch {
    e => raise @plugin_kit.Internal("get_meta prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => return None }
  let has = stmt.step() catch { _ => return None }
  if has {
    Some(stmt.column(index=0) catch { _ => "" })
  } else {
    None
  }
}

///|
pub fn Store::set_meta(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO app_meta(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ) catch {
    e => raise @plugin_kit.Internal("set_meta prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch {
    e => raise @plugin_kit.Internal("set_meta bind1: \{@debug.to_string(e)}")
  }
  stmt.bind(index=2, value) catch {
    e => raise @plugin_kit.Internal("set_meta bind2: \{@debug.to_string(e)}")
  }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("set_meta step: \{@debug.to_string(e)}")
  }
}

///|
/// Idempotent first-launch demo seed:
/// - 2 practical enterprise courses with multi-chapter Markdown content
/// - 12 realistic questions across all 5 types (single, multiple, judge, blank, essay)
/// - 2 exams (1 course-linked unlocking exam + 1 open exam ready to take & earn certificate)
/// - 1 graded demo attempt + 1 pending manual review essay attempt + 1 verifiable demo certificate
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("courses") > 0 || self.count_table("questions") > 0 {
    return
  }
  let now = @plugin_kit.now_ms()
  let due_14d = now + 14L * 86_400_000L
  let demo_cert_code = self.random_cert_code_sync(now)

  self.with_immediate_tx(() => {
    // 1. Courses
    let c_stmt = self.conn.prepare(
      "INSERT INTO courses(id, title, description, category, cover_color, cover_icon, required, estimated_minutes, linked_exam_id, status, created_by, created_by_name, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
    ) catch {
      e => raise @plugin_kit.Internal("seed course prepare: \{@debug.to_string(e)}")
    }
    defer (c_stmt.finalize() catch { _ => () })

    let courses_data : Array[(String, String, String, String, String, String, Int64, Int64, String)] = [
      (
        "course-sec-101",
        "信息安全与数据合规必修",
        "面向全员的企业信息安全基线课程，覆盖数据分级分类、账号最小权限、社工钓鱼防范与应急上报流程。学完必修章节后自动解锁认证考核。",
        "信息安全",
        "#2f7ae5",
        "shield",
        1L,
        25L,
        "exam-sec-cert",
      ),
      (
        "course-collab-102",
        "高效协作规范",
        "掌握任务拆解、看板推进、高质量异步沟通与会议纪要沉淀标准，提升跨部门协同效率。",
        "效率协作",
        "#84c56a",
        "rocket",
        0L,
        20L,
        "exam-collab-fast",
      ),
    ]
    for c in courses_data {
      c_stmt.reset() catch { _ => () }
      c_stmt.bind(index=1, c.0) catch { _ => () }
      c_stmt.bind(index=2, c.1) catch { _ => () }
      c_stmt.bind(index=3, c.2) catch { _ => () }
      c_stmt.bind(index=4, c.3) catch { _ => () }
      c_stmt.bind(index=5, c.4) catch { _ => () }
      c_stmt.bind(index=6, c.5) catch { _ => () }
      c_stmt.bind(index=7, c.6) catch { _ => () }
      c_stmt.bind(index=8, c.7) catch { _ => () }
      c_stmt.bind(index=9, c.8) catch { _ => () }
      c_stmt.bind(index=10, "published") catch { _ => () }
      c_stmt.bind(index=11, 1L) catch { _ => () }
      c_stmt.bind(index=12, "培训管理员") catch { _ => () }
      c_stmt.bind(index=13, now) catch { _ => () }
      c_stmt.bind(index=14, now) catch { _ => () }
      let _ = c_stmt.step() catch {
        e => raise @plugin_kit.Internal("seed course step: \{@debug.to_string(e)}")
      }
    }

    // 2. Chapters
    let ch_stmt = self.conn.prepare(
      "INSERT INTO course_chapters(id, course_id, title, content_md, sort_order, duration_minutes, required, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
    ) catch {
      e => raise @plugin_kit.Internal("seed chapter prepare: \{@debug.to_string(e)}")
    }
    defer (ch_stmt.finalize() catch { _ => () })

    let chapters_data : Array[(String, String, String, String, Int64, Int64, Int64)] = [
      (
        "ch-sec-1",
        "course-sec-101",
        "第一章：数据分级分类与敏感信息保护",
        "## 核心原则\n\n企业数据按敏感程度分为 **公开（L1）、内部（L2）、机密（L3）、绝密（L4）** 四个等级：\n\n- **L4 绝密数据**：客户核心隐私、支付密钥、生产数据库凭证、未公开财务财报。\n- **严禁外传**：禁止通过个人微信、私人网盘、未经加密的公共邮件传输 L3/L4 数据。\n- **脱敏展示**：对外汇报或截图分享前，必须对手机号、身份证号、Token 与客户姓名做脱敏处理。\n\n> 提示：数据导出遵循「最小必要」原则，用后及时清理本地临时文件。",
        1L,
        8L,
        1L,
      ),
      (
        "ch-sec-2",
        "course-sec-101",
        "第二章：最小权限原则与钓鱼邮件防范",
        "## 账号与权限基线\n\n1. **最小权限原则（Least Privilege）**：仅申请并保留完成本职工作所需的最小系统权限，转岗或离职即时回收。\n2. **强口令与 MFA**：密码长度不少于 12 位并启用双因素认证（2FA），严禁多平台复用同一密码。\n3. **钓鱼邮件识别三步法**：\n   - 核验发件人真实域名，警惕高仿拼写；\n   - 遇到“紧急重置密码 / 财务打款”要求，务必通过内部办公软件或电话二次核验；\n   - 不随意点击不明短链或下载 `.exe` / `.html` / 含宏 Office 附件。",
        2L,
        9L,
        1L,
      ),
      (
        "ch-sec-3",
        "course-sec-101",
        "第三章：安全事件应急响应与上报流程（选修）",
        "## 黄金 30 分钟处置指南\n\n一旦发现账号异常登录、可疑外联或疑似数据泄露：\n\n1. **立即隔离**：断开涉事终端网络或立刻吊销泄漏的 API Token / 重置密码；\n2. **保留现场**：切勿直接清空日志或格式化磁盘，截图留存可疑邮件头与访问记录；\n3. **15 分钟内上报**：通过内部安全应急通道上报信息安全团队，配合溯源止损。",
        3L,
        8L,
        0L,
      ),
      (
        "ch-collab-1",
        "course-collab-102",
        "第一章：任务拆解、SMART 目标与单一责任人",
        "## 让每项任务可执行、可验收\n\n- **单一主责人**：每条任务应明确 1 位第一责任人（DRI），避免“多人负责等于无人负责”。\n- **SMART 原则**：\n  - **S（Specific）** 具体明确\n  - **M（Measurable）** 可衡量、有验收标准\n  - **A（Achievable）** 可达成\n  - **R（Relevant）** 与项目目标强相关\n  - **T（Time-bound）** 明确截止日期\n- **变更透明**：需求范围或依赖阻塞影响排期时，第一时间在任务评论区同步风险并调整计划。",
        1L,
        10L,
        1L,
      ),
      (
        "ch-collab-2",
        "course-collab-102",
        "第二章：高质量异步沟通与会议纪要沉淀",
        "## 减少无效打扰，提升协作密度\n\n- **拒绝“在吗”式低效开场**：首次发起沟通时一次性说清「背景 + 当前卡点 + 期望协助项 + 期望时间」。\n- **会议纪要三件套**：每场评审会或周会结束后 2 小时内沉淀：**关键结论、待办事项（含责任人与截止时间）、未决风险**。\n- **善用文档与看板**：重要决策沉淀至项目文档或任务卡片，避免仅停留在聊天记录中。",
        2L,
        10L,
        1L,
      ),
    ]
    for ch in chapters_data {
      ch_stmt.reset() catch { _ => () }
      ch_stmt.bind(index=1, ch.0) catch { _ => () }
      ch_stmt.bind(index=2, ch.1) catch { _ => () }
      ch_stmt.bind(index=3, ch.2) catch { _ => () }
      ch_stmt.bind(index=4, ch.3) catch { _ => () }
      ch_stmt.bind(index=5, ch.4) catch { _ => () }
      ch_stmt.bind(index=6, ch.5) catch { _ => () }
      ch_stmt.bind(index=7, ch.6) catch { _ => () }
      ch_stmt.bind(index=8, now) catch { _ => () }
      ch_stmt.bind(index=9, now) catch { _ => () }
      let _ = ch_stmt.step() catch {
        e => raise @plugin_kit.Internal("seed chapter step: \{@debug.to_string(e)}")
      }
    }

    // 3. Default study plan assignment for Course 1 (all employees)
    let a_stmt = self.conn.prepare(
      "INSERT INTO course_assignments(id, course_id, target_type, target_ids_json, target_names_json, due_at, assigned_by, assigned_by_name, created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
    ) catch {
      e => raise @plugin_kit.Internal("seed assign prepare: \{@debug.to_string(e)}")
    }
    defer (a_stmt.finalize() catch { _ => () })
    a_stmt.bind(index=1, "assign-sec-all") catch { _ => () }
    a_stmt.bind(index=2, "course-sec-101") catch { _ => () }
    a_stmt.bind(index=3, "all") catch { _ => () }
    a_stmt.bind(index=4, "[]") catch { _ => () }
    a_stmt.bind(index=5, "[]") catch { _ => () }
    a_stmt.bind(index=6, due_14d) catch { _ => () }
    a_stmt.bind(index=7, 1L) catch { _ => () }
    a_stmt.bind(index=8, "培训管理员") catch { _ => () }
    a_stmt.bind(index=9, now) catch { _ => () }
    let _ = a_stmt.step() catch {
      e => raise @plugin_kit.Internal("seed assign step: \{@debug.to_string(e)}")
    }

    // 4. 12 Questions covering all 5 types (single, multiple, judge, blank, essay)
    let q_stmt = self.conn.prepare(
      "INSERT INTO questions(id, q_type, category, difficulty, stem, options_json, answer_json, explanation, default_score, partial_credit_rule, created_by, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)",
    ) catch {
      e => raise @plugin_kit.Internal("seed question prepare: \{@debug.to_string(e)}")
    }
    defer (q_stmt.finalize() catch { _ => () })

    let questions_data : Array[(String, String, String, String, String, String, String, String, Double, String)] = [
      (
        "q-sec-01",
        "single",
        "信息安全",
        "easy",
        "根据企业数据分级规范，以下哪项数据属于 L4 绝密/核心敏感数据？",
        "[{\"key\":\"A\",\"text\":\"公司官网公开的产品介绍文档\"},{\"key\":\"B\",\"text\":\"生产环境数据库访问密钥与客户隐私明细\"},{\"key\":\"C\",\"text\":\"内部团建活动通知\"},{\"key\":\"D\",\"text\":\"开源组件的版本清单\"}]",
        "\"B\"",
        "生产数据库密钥、支付凭证与客户个人隐私属于最高敏感等级（L4），严禁明文存储或外传。",
        10.0,
        "half",
      ),
      (
        "q-sec-02",
        "single",
        "信息安全",
        "medium",
        "收到一封自称“IT 运维中心”要求点击外部链接立即验证密码的邮件，最安全的处理方式是？",
        "[{\"key\":\"A\",\"text\":\"先点击链接查看页面是否逼真\"},{\"key\":\"B\",\"text\":\"直接回复邮件询问对方工号\"},{\"key\":\"C\",\"text\":\"不点击链接，通过公司官方协作通道向 IT 运维二次核实并举报\"},{\"key\":\"D\",\"text\":\"转发给全员群提醒大家注意\"}]",
        "\"C\"",
        "钓鱼邮件常伪造发件人与高仿登录页，切勿点击链接，应走独立官方渠道二次核实并上报安全团队。",
        10.0,
        "half",
      ),
      (
        "q-sec-03",
        "multiple",
        "信息安全",
        "medium",
        "以下哪些做法符合企业账号与密码安全规范？（多选）",
        "[{\"key\":\"A\",\"text\":\"为关键业务系统启用双因素认证（2FA/MFA）\"},{\"key\":\"B\",\"text\":\"不同系统使用独立的 12 位以上高强度密码\"},{\"key\":\"C\",\"text\":\"将公共测试账号密码贴在工位显示器上便于交接\"},{\"key\":\"D\",\"text\":\"离开工位时及时锁定电脑屏幕\"}]",
        "[\"A\",\"B\",\"D\"]",
        "启用 MFA、使用独立强密码以及离开锁屏均为基本安全基线；张贴明文密码存在严重泄漏风险。",
        15.0,
        "half",
      ),
      (
        "q-sec-04",
        "multiple",
        "信息安全",
        "hard",
        "发现疑似 API 密钥意外提交到外部代码仓库时，应立即执行哪些应急步骤？（多选）",
        "[{\"key\":\"A\",\"text\":\"第一时间吊销并轮换已泄漏的密钥\"},{\"key\":\"B\",\"text\":\"核查泄漏时间窗口内的审计访问日志\"},{\"key\":\"C\",\"text\":\"15 分钟内上报信息安全应急通道\"},{\"key\":\"D\",\"text\":\"仅删除本地文件后保持沉默\"}]",
        "[\"A\",\"B\",\"C\"]",
        "仅删除文件无法消除历史提交风险，必须立即轮换密钥、排查审计日志并按规定上报。",
        15.0,
        "half",
      ),
      (
        "q-sec-05",
        "judge",
        "信息安全",
        "easy",
        "为了周末居家加班方便，可以将公司客户明细表导出后发送到个人微信或私人网盘。",
        "[{\"key\":\"T\",\"text\":\"正确\"},{\"key\":\"F\",\"text\":\"错误\"}]",
        "\"F\"",
        "严禁通过个人即时通讯工具或私人网盘传输公司机密与客户敏感数据，应使用企业合规远程接入方案。",
        10.0,
        "half",
      ),
      (
        "q-sec-06",
        "blank",
        "信息安全",
        "medium",
        "企业系统权限分配应遵循的国际通行核心原则是「______」原则（填写四个字，如：最小权限）。",
        "[]",
        "[\"最小权限\",\"最小权限原则\",\"Least Privilege\"]",
        "最小权限原则（Least Privilege）要求用户仅拥有完成本职工作所需的最小必要权限。",
        10.0,
        "half",
      ),
      (
        "q-sec-07",
        "essay",
        "信息安全",
        "hard",
        "请结合你的日常岗位工作，简述至少 3 条防范公司敏感数据外泄的具体落地措施。",
        "[]",
        "\"参考要点：1）传输加密与禁止个人网盘外传；2）对外分享与截图脱敏；3）启用 MFA 与最小权限申请；4）定期清理本地敏感导出文件。\"",
        "人工阅卷题：结合岗位实际给出可执行、可验证的防护动作即可得高分。",
        30.0,
        "half",
      ),
      (
        "q-col-01",
        "single",
        "效率协作",
        "easy",
        "在项目中拆分任务并指派负责人时，最能保障落地问责的做法是？",
        "[{\"key\":\"A\",\"text\":\"不指派负责人，谁有空谁领\"},{\"key\":\"B\",\"text\":\"明确 1 位第一责任人（DRI），并填写验收标准与截止时间\"},{\"key\":\"C\",\"text\":\"把全组 10 个人都设为主责人\"},{\"key\":\"D\",\"text\":\"只在口头同步，不建任务卡片\"}]",
        "\"B\"",
        "单一第一责任人（DRI）配合明确截止日期和验收标准，能最大程度避免责任模糊与延期。",
        20.0,
        "half",
      ),
      (
        "q-col-02",
        "multiple",
        "效率协作",
        "medium",
        "一份高质量的会议纪要或评审结论应包含以下哪些核心要素？（多选）",
        "[{\"key\":\"A\",\"text\":\"已达成的关键决策与结论\"},{\"key\":\"B\",\"text\":\"待办事项清单（明确责任人与截止日期）\"},{\"key\":\"C\",\"text\":\"当前未决问题与阻塞风险\"},{\"key\":\"D\",\"text\":\"逐字记录所有参会者的寒暄内容\"}]",
        "[\"A\",\"B\",\"C\"]",
        "会议纪要聚焦结论、行动项（Owner + DDL）与风险，避免冗长流水账。",
        20.0,
        "half",
      ),
      (
        "q-col-03",
        "judge",
        "效率协作",
        "easy",
        "在群聊或私聊寻求同事协助时，应一次性说清背景、卡点与期望协助事项，避免只发送“在吗”。",
        "[{\"key\":\"T\",\"text\":\"正确\"},{\"key\":\"F\",\"text\":\"错误\"}]",
        "\"T\"",
        "一次性提供完整上下文能大幅降低往返沟通延迟，是高效异步协作的核心习惯。",
        20.0,
        "half",
      ),
      (
        "q-col-04",
        "blank",
        "效率协作",
        "easy",
        "目标管理 SMART 原则中，字母 M 代表______（填写中文三个字，如：可衡量）。",
        "[]",
        "[\"可衡量\",\"可量化\",\"Measurable\"]",
        "SMART 分别代表 Specific（具体）、Measurable（可衡量）、Achievable（可达成）、Relevant（相关）、Time-bound（有时限）。",
        20.0,
        "half",
      ),
      (
        "q-col-05",
        "single",
        "效率协作",
        "medium",
        "当项目执行中出现需求变更并影响原定上线排期时，首要协作动作是？",
        "[{\"key\":\"A\",\"text\":\"先默默加班赶工，延期了再通知\"},{\"key\":\"B\",\"text\":\"第一时间在任务与项目群同步影响范围，对齐优先级或调整排期\"},{\"key\":\"C\",\"text\":\"直接忽略新增需求\"},{\"key\":\"D\",\"text\":\"等周会时再口头提及\"}]",
        "\"B\"",
        "尽早暴露排期与范围风险，有助于团队及时做资源协调或优先级取舍。",
        20.0,
        "half",
      ),
    ]
    for q in questions_data {
      q_stmt.reset() catch { _ => () }
      q_stmt.bind(index=1, q.0) catch { _ => () }
      q_stmt.bind(index=2, q.1) catch { _ => () }
      q_stmt.bind(index=3, q.2) catch { _ => () }
      q_stmt.bind(index=4, q.3) catch { _ => () }
      q_stmt.bind(index=5, q.4) catch { _ => () }
      q_stmt.bind(index=6, q.5) catch { _ => () }
      q_stmt.bind(index=7, q.6) catch { _ => () }
      q_stmt.bind(index=8, q.7) catch { _ => () }
      q_stmt.bind(index=9, q.8) catch { _ => () }
      q_stmt.bind(index=10, q.9) catch { _ => () }
      q_stmt.bind(index=11, 1L) catch { _ => () }
      q_stmt.bind(index=12, now) catch { _ => () }
      q_stmt.bind(index=13, now) catch { _ => () }
      let _ = q_stmt.step() catch {
        e => raise @plugin_kit.Internal("seed question step: \{@debug.to_string(e)}")
      }
    }

    // 5. 2 Exams: 1 course-linked + essay manual review, 1 direct open objective exam for instant cert
    let e_stmt = self.conn.prepare(
      "INSERT INTO exams(id, title, description, category, mode, question_ids_json, random_rules_json, shuffle_options, duration_minutes, pass_score, total_score, max_attempts, max_tab_switches, force_submit_on_switch, answer_policy, start_at, end_at, linked_course_id, partial_credit_rule, cert_enabled, cert_title, status, created_by, created_by_name, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26)",
    ) catch {
      e => raise @plugin_kit.Internal("seed exam prepare: \{@debug.to_string(e)}")
    }
    defer (e_stmt.finalize() catch { _ => () })

    let sec_refs = "[{\"questionId\":\"q-sec-01\",\"score\":10},{\"questionId\":\"q-sec-02\",\"score\":10},{\"questionId\":\"q-sec-03\",\"score\":15},{\"questionId\":\"q-sec-04\",\"score\":15},{\"questionId\":\"q-sec-05\",\"score\":10},{\"questionId\":\"q-sec-06\",\"score\":10},{\"questionId\":\"q-sec-07\",\"score\":30}]"
    let col_refs = "[{\"questionId\":\"q-col-01\",\"score\":20},{\"questionId\":\"q-col-02\",\"score\":20},{\"questionId\":\"q-col-03\",\"score\":20},{\"questionId\":\"q-col-04\",\"score\":20},{\"questionId\":\"q-col-05\",\"score\":20}]"

    // Exam 1: Linked to course-sec-101 (学考联动 + 含简答题人工阅卷)
    e_stmt.bind(index=1, "exam-sec-cert") catch { _ => () }
    e_stmt.bind(index=2, "信息安全与数据合规认证考核") catch { _ => () }
    e_stmt.bind(
      index=3,
      "学考联动认证考试：需先完成《信息安全与数据合规必修》全部必修章节后自动解锁。含 6 道客观题（70分）与 1 道简答题（30分，交卷后由讲师人工阅卷）。",
    ) catch { _ => () }
    e_stmt.bind(index=4, "信息安全") catch { _ => () }
    e_stmt.bind(index=5, "fixed") catch { _ => () }
    e_stmt.bind(index=6, sec_refs) catch { _ => () }
    e_stmt.bind(index=7, "[]") catch { _ => () }
    e_stmt.bind(index=8, 1L) catch { _ => () }
    e_stmt.bind(index=9, 30L) catch { _ => () }
    e_stmt.bind(index=10, 60.0) catch { _ => () }
    e_stmt.bind(index=11, 100.0) catch { _ => () }
    e_stmt.bind(index=12, 3L) catch { _ => () }
    e_stmt.bind(index=13, 5L) catch { _ => () }
    e_stmt.bind(index=14, 0L) catch { _ => () }
    e_stmt.bind(index=15, "immediate") catch { _ => () }
    e_stmt.bind(index=16, 0L) catch { _ => () }
    e_stmt.bind(index=17, due_14d) catch { _ => () }
    e_stmt.bind(index=18, "course-sec-101") catch { _ => () }
    e_stmt.bind(index=19, "half") catch { _ => () }
    e_stmt.bind(index=20, 1L) catch { _ => () }
    e_stmt.bind(index=21, "企业信息安全与数据合规认证") catch { _ => () }
    e_stmt.bind(index=22, "published") catch { _ => () }
    e_stmt.bind(index=23, 1L) catch { _ => () }
    e_stmt.bind(index=24, "培训管理员") catch { _ => () }
    e_stmt.bind(index=25, now) catch { _ => () }
    e_stmt.bind(index=26, now) catch { _ => () }
    let _ = e_stmt.step() catch {
      e => raise @plugin_kit.Internal("seed exam1 step: \{@debug.to_string(e)}")
    }

    // Exam 2: Open immediately for direct exam-taking & instant certificate demo
    e_stmt.reset() catch { _ => () }
    e_stmt.bind(index=1, "exam-collab-fast") catch { _ => () }
    e_stmt.bind(index=2, "高效协作实战测评") catch { _ => () }
    e_stmt.bind(
      index=3,
      "开放体验考核：无需前置解锁，包含单选、多选（漏选得半分）、判断与填空题，交卷秒级判分，≥ 60 分即刻颁发电子结业证书。",
    ) catch { _ => () }
    e_stmt.bind(index=4, "效率协作") catch { _ => () }
    e_stmt.bind(index=5, "fixed") catch { _ => () }
    e_stmt.bind(index=6, col_refs) catch { _ => () }
    e_stmt.bind(index=7, "[]") catch { _ => () }
    e_stmt.bind(index=8, 1L) catch { _ => () }
    e_stmt.bind(index=9, 15L) catch { _ => () }
    e_stmt.bind(index=10, 60.0) catch { _ => () }
    e_stmt.bind(index=11, 100.0) catch { _ => () }
    e_stmt.bind(index=12, 5L) catch { _ => () }
    e_stmt.bind(index=13, 5L) catch { _ => () }
    e_stmt.bind(index=14, 0L) catch { _ => () }
    e_stmt.bind(index=15, "immediate") catch { _ => () }
    e_stmt.bind(index=16, 0L) catch { _ => () }
    e_stmt.bind(index=17, 0L) catch { _ => () }
    e_stmt.bind(index=18, "") catch { _ => () }
    e_stmt.bind(index=19, "half") catch { _ => () }
    e_stmt.bind(index=20, 1L) catch { _ => () }
    e_stmt.bind(index=21, "高效协作达人认证") catch { _ => () }
    e_stmt.bind(index=22, "published") catch { _ => () }
    e_stmt.bind(index=23, 1L) catch { _ => () }
    e_stmt.bind(index=24, "培训管理员") catch { _ => () }
    e_stmt.bind(index=25, now) catch { _ => () }
    e_stmt.bind(index=26, now) catch { _ => () }
    let _ = e_stmt.step() catch {
      e => raise @plugin_kit.Internal("seed exam2 step: \{@debug.to_string(e)}")
    }

    // 6. Demo learner chapter progress & 2 demo attempts (1 graded + cert, 1 pending manual review)
    let p_stmt = self.conn.prepare(
      "INSERT INTO chapter_progress(course_id, chapter_id, user_id, user_name, completed, study_seconds, completed_at, updated_at) VALUES(?1,?2,?3,?4,1,?5,?6,?7)",
    ) catch {
      e => raise @plugin_kit.Internal("seed progress prepare: \{@debug.to_string(e)}")
    }
    defer (p_stmt.finalize() catch { _ => () })
    let prog_rows : Array[(String, String, Int64, String, Int64)] = [
      ("course-collab-102", "ch-collab-1", 9001L, "陈思远", 620L),
      ("course-collab-102", "ch-collab-2", 9001L, "陈思远", 540L),
      ("course-sec-101", "ch-sec-1", 9002L, "林晓雨", 490L),
      ("course-sec-101", "ch-sec-2", 9002L, "林晓雨", 580L),
    ]
    for pr in prog_rows {
      p_stmt.reset() catch { _ => () }
      p_stmt.bind(index=1, pr.0) catch { _ => () }
      p_stmt.bind(index=2, pr.1) catch { _ => () }
      p_stmt.bind(index=3, pr.2) catch { _ => () }
      p_stmt.bind(index=4, pr.3) catch { _ => () }
      p_stmt.bind(index=5, pr.4) catch { _ => () }
      p_stmt.bind(index=6, now - 3_600_000L) catch { _ => () }
      p_stmt.bind(index=7, now - 3_600_000L) catch { _ => () }
      let _ = p_stmt.step() catch { _ => false }
    }

    // Graded demo attempt for 陈思远 (90/100, partial credit on q-col-02)
    let demo_paper_1 =
      "[{\"questionId\":\"q-col-01\",\"qType\":\"single\",\"category\":\"效率协作\",\"difficulty\":\"easy\",\"stem\":\"在项目中拆分任务并指派负责人时，最能保障落地问责的做法是？\",\"options\":[{\"key\":\"A\",\"text\":\"不指派负责人，谁有空谁领\"},{\"key\":\"B\",\"text\":\"明确 1 位第一责任人（DRI），并填写验收标准与截止时间\"},{\"key\":\"C\",\"text\":\"把全组 10 个人都设为主责人\"},{\"key\":\"D\",\"text\":\"只在口头同步，不建任务卡片\"}],\"correctAnswer\":\"B\",\"explanation\":\"单一第一责任人（DRI）配合明确截止日期和验收标准，能最大程度避免责任模糊与延期。\",\"score\":20,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-col-02\",\"qType\":\"multiple\",\"category\":\"效率协作\",\"difficulty\":\"medium\",\"stem\":\"一份高质量的会议纪要或评审结论应包含以下哪些核心要素？（多选）\",\"options\":[{\"key\":\"A\",\"text\":\"已达成的关键决策与结论\"},{\"key\":\"B\",\"text\":\"待办事项清单（明确责任人与截止日期）\"},{\"key\":\"C\",\"text\":\"当前未决问题与阻塞风险\"},{\"key\":\"D\",\"text\":\"逐字记录所有参会者的寒暄内容\"}],\"correctAnswer\":[\"A\",\"B\",\"C\"],\"explanation\":\"会议纪要聚焦结论、行动项（Owner + DDL）与风险，避免冗长流水账。\",\"score\":20,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-col-03\",\"qType\":\"judge\",\"category\":\"效率协作\",\"difficulty\":\"easy\",\"stem\":\"在群聊或私聊寻求同事协助时，应一次性说清背景、卡点与期望协助事项，避免只发送“在吗”。\",\"options\":[{\"key\":\"T\",\"text\":\"正确\"},{\"key\":\"F\",\"text\":\"错误\"}],\"correctAnswer\":\"T\",\"explanation\":\"一次性提供完整上下文能大幅降低往返沟通延迟，是高效异步协作的核心习惯。\",\"score\":20,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-col-04\",\"qType\":\"blank\",\"category\":\"效率协作\",\"difficulty\":\"easy\",\"stem\":\"目标管理 SMART 原则中，字母 M 代表______（填写中文三个字，如：可衡量）。\",\"options\":[],\"correctAnswer\":[\"可衡量\",\"可量化\",\"Measurable\"],\"explanation\":\"SMART 分别代表 Specific、Measurable、Achievable、Relevant、Time-bound。\",\"score\":20,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-col-05\",\"qType\":\"single\",\"category\":\"效率协作\",\"difficulty\":\"medium\",\"stem\":\"当项目执行中出现需求变更并影响原定排期时，首要协作动作是？\",\"options\":[{\"key\":\"A\",\"text\":\"先默默加班赶工，延期了再通知\"},{\"key\":\"B\",\"text\":\"第一时间在任务与项目群同步影响范围，对齐优先级或调整排期\"},{\"key\":\"C\",\"text\":\"直接忽略新增需求\"},{\"key\":\"D\",\"text\":\"等周会时再口头提及\"}],\"correctAnswer\":\"B\",\"explanation\":\"尽早暴露排期与范围风险，有助于团队及时做资源协调或优先级取舍。\",\"score\":20,\"partialCreditRule\":\"half\"}]"
    let demo_ans_1 = "{\"q-col-01\":\"B\",\"q-col-02\":[\"A\",\"B\"],\"q-col-03\":\"T\",\"q-col-04\":\"可衡量\",\"q-col-05\":\"B\"}"
    let demo_grade_1 = "{\"q-col-01\":{\"awarded\":20,\"maxScore\":20,\"correct\":true,\"partial\":false,\"needsManual\":false,\"comment\":\"\"},\"q-col-02\":{\"awarded\":10,\"maxScore\":20,\"correct\":false,\"partial\":true,\"needsManual\":false,\"comment\":\"\"},\"q-col-03\":{\"awarded\":20,\"maxScore\":20,\"correct\":true,\"partial\":false,\"needsManual\":false,\"comment\":\"\"},\"q-col-04\":{\"awarded\":20,\"maxScore\":20,\"correct\":true,\"partial\":false,\"needsManual\":false,\"comment\":\"\"},\"q-col-05\":{\"awarded\":20,\"maxScore\":20,\"correct\":true,\"partial\":false,\"needsManual\":false,\"comment\":\"\"}}"

    let att_stmt = self.conn.prepare(
      "INSERT INTO exam_attempts(id, exam_id, user_id, user_name, status, paper_json, answers_json, flags_json, grading_json, objective_score, subjective_score, total_score, max_score, passed, tab_switches, force_submitted, started_at, deadline_at, submitted_at, graded_at, graded_by, graded_by_name, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23)",
    ) catch {
      e => raise @plugin_kit.Internal("seed attempt prepare: \{@debug.to_string(e)}")
    }
    defer (att_stmt.finalize() catch { _ => () })

    att_stmt.bind(index=1, "att-demo-001") catch { _ => () }
    att_stmt.bind(index=2, "exam-collab-fast") catch { _ => () }
    att_stmt.bind(index=3, 9001L) catch { _ => () }
    att_stmt.bind(index=4, "陈思远") catch { _ => () }
    att_stmt.bind(index=5, "graded") catch { _ => () }
    att_stmt.bind(index=6, demo_paper_1) catch { _ => () }
    att_stmt.bind(index=7, demo_ans_1) catch { _ => () }
    att_stmt.bind(index=8, "[]") catch { _ => () }
    att_stmt.bind(index=9, demo_grade_1) catch { _ => () }
    att_stmt.bind(index=10, 90.0) catch { _ => () }
    att_stmt.bind(index=11, 0.0) catch { _ => () }
    att_stmt.bind(index=12, 90.0) catch { _ => () }
    att_stmt.bind(index=13, 100.0) catch { _ => () }
    att_stmt.bind(index=14, 1L) catch { _ => () }
    att_stmt.bind(index=15, 0L) catch { _ => () }
    att_stmt.bind(index=16, 0L) catch { _ => () }
    att_stmt.bind(index=17, now - 7_200_000L) catch { _ => () }
    att_stmt.bind(index=18, now - 6_300_000L) catch { _ => () }
    att_stmt.bind(index=19, now - 6_800_000L) catch { _ => () }
    att_stmt.bind(index=20, now - 6_800_000L) catch { _ => () }
    att_stmt.bind(index=21, 0L) catch { _ => () }
    att_stmt.bind(index=22, "系统自动判分") catch { _ => () }
    att_stmt.bind(index=23, now - 6_800_000L) catch { _ => () }
    let _ = att_stmt.step() catch {
      e => raise @plugin_kit.Internal("seed attempt1 step: \{@debug.to_string(e)}")
    }

    // Pending review demo attempt for 林晓雨 on exam-sec-cert (objective 62.5 + 1 essay waiting manual grading)
    let demo_paper_2 =
      "[{\"questionId\":\"q-sec-01\",\"qType\":\"single\",\"category\":\"信息安全\",\"difficulty\":\"easy\",\"stem\":\"根据企业数据分级规范，以下哪项数据属于 L4 绝密/核心敏感数据？\",\"options\":[{\"key\":\"A\",\"text\":\"公司官网公开的产品介绍文档\"},{\"key\":\"B\",\"text\":\"生产环境数据库访问密钥与客户隐私明细\"},{\"key\":\"C\",\"text\":\"内部团建活动通知\"},{\"key\":\"D\",\"text\":\"开源组件的版本清单\"}],\"correctAnswer\":\"B\",\"explanation\":\"生产数据库密钥与客户隐私属于最高敏感等级。\",\"score\":10,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-sec-02\",\"qType\":\"single\",\"category\":\"信息安全\",\"difficulty\":\"medium\",\"stem\":\"收到一封自称“IT 运维中心”要求点击外部链接立即验证密码的邮件，最安全的处理方式是？\",\"options\":[{\"key\":\"A\",\"text\":\"先点击链接查看页面是否逼真\"},{\"key\":\"B\",\"text\":\"直接回复邮件询问对方工号\"},{\"key\":\"C\",\"text\":\"不点击链接，通过公司官方协作通道向 IT 运维二次核实并举报\"},{\"key\":\"D\",\"text\":\"转发给全员群提醒大家注意\"}],\"correctAnswer\":\"C\",\"explanation\":\"应走独立官方渠道二次核实。\",\"score\":10,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-sec-03\",\"qType\":\"multiple\",\"category\":\"信息安全\",\"difficulty\":\"medium\",\"stem\":\"以下哪些做法符合企业账号与密码安全规范？（多选）\",\"options\":[{\"key\":\"A\",\"text\":\"为关键业务系统启用双因素认证（2FA/MFA）\"},{\"key\":\"B\",\"text\":\"不同系统使用独立的 12 位以上高强度密码\"},{\"key\":\"C\",\"text\":\"将公共测试账号密码贴在工位显示器上便于交接\"},{\"key\":\"D\",\"text\":\"离开工位时及时锁定电脑屏幕\"}],\"correctAnswer\":[\"A\",\"B\",\"D\"],\"explanation\":\"启用 MFA、独立强密码和离开锁屏为安全基线。\",\"score\":15,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-sec-04\",\"qType\":\"multiple\",\"category\":\"信息安全\",\"difficulty\":\"hard\",\"stem\":\"发现疑似 API 密钥意外提交到外部代码仓库时，应立即执行哪些应急步骤？（多选）\",\"options\":[{\"key\":\"A\",\"text\":\"第一时间吊销并轮换已泄漏的密钥\"},{\"key\":\"B\",\"text\":\"核查泄漏时间窗口内的审计访问日志\"},{\"key\":\"C\",\"text\":\"15 分钟内上报信息安全应急通道\"},{\"key\":\"D\",\"text\":\"仅删除本地文件后保持沉默\"}],\"correctAnswer\":[\"A\",\"B\",\"C\"],\"explanation\":\"必须立即轮换密钥、核查日志并上报。\",\"score\":15,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-sec-05\",\"qType\":\"judge\",\"category\":\"信息安全\",\"difficulty\":\"easy\",\"stem\":\"为了周末居家加班方便，可以将公司客户明细表导出后发送到个人微信或私人网盘。\",\"options\":[{\"key\":\"T\",\"text\":\"正确\"},{\"key\":\"F\",\"text\":\"错误\"}],\"correctAnswer\":\"F\",\"explanation\":\"严禁通过个人网盘外传公司敏感数据。\",\"score\":10,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-sec-06\",\"qType\":\"blank\",\"category\":\"信息安全\",\"difficulty\":\"medium\",\"stem\":\"企业系统权限分配应遵循的国际通行核心原则是「______」原则（填写四个字，如：最小权限）。\",\"options\":[],\"correctAnswer\":[\"最小权限\",\"最小权限原则\",\"Least Privilege\"],\"explanation\":\"最小权限原则要求仅申请必要权限。\",\"score\":10,\"partialCreditRule\":\"half\"}," +
      "{\"questionId\":\"q-sec-07\",\"qType\":\"essay\",\"category\":\"信息安全\",\"difficulty\":\"hard\",\"stem\":\"请结合你的日常岗位工作，简述至少 3 条防范公司敏感数据外泄的具体落地措施。\",\"options\":[],\"correctAnswer\":\"参考要点：传输加密、截图脱敏、MFA 与最小权限、及时清理本地导出文件。\",\"explanation\":\"人工阅卷题。\",\"score\":30,\"partialCreditRule\":\"half\"}]"
    let demo_ans_2 = "{\"q-sec-01\":\"B\",\"q-sec-02\":\"C\",\"q-sec-03\":[\"A\",\"B\"],\"q-sec-04\":[\"A\",\"B\",\"C\"],\"q-sec-05\":\"F\",\"q-sec-06\":\"最小权限\",\"q-sec-07\":\"1. 所有客户报表仅在公司内网查阅，绝不上传个人网盘或微信；2. 对外演示或截图前对客户姓名和手机号统一打码脱敏；3. 账号启用 2FA 并每季度清理不再需要的系统权限。\"}"
    let demo_grade_2 = "{\"q-sec-01\":{\"awarded\":10,\"maxScore\":10,\"correct\":true,\"partial\":false,\"needsManual\":false,\"comment\":\"\"},\"q-sec-02\":{\"awarded\":10,\"maxScore\":10,\"correct\":true,\"partial\":false,\"needsManual\":false,\"comment\":\"\"},\"q-sec-03\":{\"awarded\":7.5,\"maxScore\":15,\"correct\":false,\"partial\":true,\"needsManual\":false,\"comment\":\"\"},\"q-sec-04\":{\"awarded\":15,\"maxScore\":15,\"correct\":true,\"partial\":false,\"needsManual\":false,\"comment\":\"\"},\"q-sec-05\":{\"awarded\":10,\"maxScore\":10,\"correct\":true,\"partial\":false,\"needsManual\":false,\"comment\":\"\"},\"q-sec-06\":{\"awarded\":10,\"maxScore\":10,\"correct\":true,\"partial\":false,\"needsManual\":false,\"comment\":\"\"},\"q-sec-07\":{\"awarded\":0,\"maxScore\":30,\"correct\":false,\"partial\":false,\"needsManual\":true,\"comment\":\"\"}}"

    att_stmt.reset() catch { _ => () }
    att_stmt.bind(index=1, "att-demo-002") catch { _ => () }
    att_stmt.bind(index=2, "exam-sec-cert") catch { _ => () }
    att_stmt.bind(index=3, 9002L) catch { _ => () }
    att_stmt.bind(index=4, "林晓雨") catch { _ => () }
    att_stmt.bind(index=5, "pending_review") catch { _ => () }
    att_stmt.bind(index=6, demo_paper_2) catch { _ => () }
    att_stmt.bind(index=7, demo_ans_2) catch { _ => () }
    att_stmt.bind(index=8, "[]") catch { _ => () }
    att_stmt.bind(index=9, demo_grade_2) catch { _ => () }
    att_stmt.bind(index=10, 62.5) catch { _ => () }
    att_stmt.bind(index=11, 0.0) catch { _ => () }
    att_stmt.bind(index=12, 62.5) catch { _ => () }
    att_stmt.bind(index=13, 100.0) catch { _ => () }
    att_stmt.bind(index=14, 0L) catch { _ => () }
    att_stmt.bind(index=15, 1L) catch { _ => () }
    att_stmt.bind(index=16, 0L) catch { _ => () }
    att_stmt.bind(index=17, now - 3_000_000L) catch { _ => () }
    att_stmt.bind(index=18, now - 1_200_000L) catch { _ => () }
    att_stmt.bind(index=19, now - 1_800_000L) catch { _ => () }
    att_stmt.bind(index=20, 0L) catch { _ => () }
    att_stmt.bind(index=21, 0L) catch { _ => () }
    att_stmt.bind(index=22, "") catch { _ => () }
    att_stmt.bind(index=23, now - 1_800_000L) catch { _ => () }
    let _ = att_stmt.step() catch {
      e => raise @plugin_kit.Internal("seed attempt2 step: \{@debug.to_string(e)}")
    }

    // 7. 1 Verifiable Demo Certificate for 陈思远
    let cert_stmt = self.conn.prepare(
      "INSERT INTO certificates(id, cert_code, exam_id, exam_title, course_id, course_title, attempt_id, user_id, holder_name, cert_title, score, max_score, status, issued_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
    ) catch {
      e => raise @plugin_kit.Internal("seed cert prepare: \{@debug.to_string(e)}")
    }
    defer (cert_stmt.finalize() catch { _ => () })
    cert_stmt.bind(index=1, "cert-demo-001") catch { _ => () }
    cert_stmt.bind(index=2, demo_cert_code) catch { _ => () }
    cert_stmt.bind(index=3, "exam-collab-fast") catch { _ => () }
    cert_stmt.bind(index=4, "高效协作实战测评") catch { _ => () }
    cert_stmt.bind(index=5, "course-collab-102") catch { _ => () }
    cert_stmt.bind(index=6, "高效协作规范") catch { _ => () }
    cert_stmt.bind(index=7, "att-demo-001") catch { _ => () }
    cert_stmt.bind(index=8, 9001L) catch { _ => () }
    cert_stmt.bind(index=9, "陈思远") catch { _ => () }
    cert_stmt.bind(index=10, "高效协作达人认证") catch { _ => () }
    cert_stmt.bind(index=11, 90.0) catch { _ => () }
    cert_stmt.bind(index=12, 100.0) catch { _ => () }
    cert_stmt.bind(index=13, "valid") catch { _ => () }
    cert_stmt.bind(index=14, now - 6_800_000L) catch { _ => () }
    let _ = cert_stmt.step() catch {
      e => raise @plugin_kit.Internal("seed cert step: \{@debug.to_string(e)}")
    }
  })
}

// ============================================================
// Course, Chapter, Attachment, Assignment & Progress Queries
// ============================================================

///|
pub fn Store::list_course_assignments(
  self : Store,
  course_id : String,
) -> Array[CourseAssignment] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, course_id, target_type, target_ids_json, target_names_json, due_at, assigned_by, assigned_by_name, created_at FROM course_assignments WHERE course_id = ?1 ORDER BY created_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_assignments prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, course_id) catch { _ => () }
  let out : Array[CourseAssignment] = []
  while (stmt.step() catch { _ => false }) {
    let ids_raw : String = stmt.column(index=3) catch { _ => "[]" }
    let names_raw : String = stmt.column(index=4) catch { _ => "[]" }
    let ids_parsed = @json.parse(ids_raw) catch { _ => Json::array([]) }
    let target_ids : Array[Int32] = match ids_parsed {
      Array(arr) => {
        let a : Array[Int32] = []
        for x in arr {
          if x is Number(n, ..) {
            a.push(n.to_int())
          }
        }
        a
      }
      _ => []
    }
    let due_raw : Int64 = stmt.column(index=5) catch { _ => 0L }
    let due_opt : Int64? = if due_raw > 0L { Some(due_raw) } else { None }
    out.push({
      id: stmt.column(index=0) catch { _ => "" },
      course_id: stmt.column(index=1) catch { _ => "" },
      target_type: stmt.column(index=2) catch { _ => "all" },
      target_ids,
      target_names: parse_target_refs_json(names_raw),
      due_at: due_opt,
      assigned_by: (stmt.column(index=6) catch { _ => 0L }).to_int(),
      assigned_by_name: stmt.column(index=7) catch { _ => "" },
      created_at: stmt.column(index=8) catch { _ => 0L },
    })
  }
  out
}

///|
pub fn Store::list_course_attachments(
  self : Store,
  course_id : String,
) -> Array[CourseAttachment] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, course_id, chapter_id, filename, ext, mime, size, stored_path, uploaded_by, created_at FROM course_attachments WHERE course_id = ?1 ORDER BY created_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_attachments prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, course_id) catch { _ => () }
  let out : Array[CourseAttachment] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: stmt.column(index=0) catch { _ => "" },
      course_id: stmt.column(index=1) catch { _ => "" },
      chapter_id: stmt.column(index=2) catch { _ => "" },
      filename: stmt.column(index=3) catch { _ => "" },
      ext: stmt.column(index=4) catch { _ => "" },
      mime: stmt.column(index=5) catch { _ => "" },
      size: (stmt.column(index=6) catch { _ => 0L }).to_int(),
      stored_path: stmt.column(index=7) catch { _ => "" },
      uploaded_by: (stmt.column(index=8) catch { _ => 0L }).to_int(),
      created_at: stmt.column(index=9) catch { _ => 0L },
    })
  }
  out
}

///|
pub fn Store::get_attachment(
  self : Store,
  att_id : String,
) -> CourseAttachment? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, course_id, chapter_id, filename, ext, mime, size, stored_path, uploaded_by, created_at FROM course_attachments WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_attachment prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, att_id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some({
      id: stmt.column(index=0) catch { _ => "" },
      course_id: stmt.column(index=1) catch { _ => "" },
      chapter_id: stmt.column(index=2) catch { _ => "" },
      filename: stmt.column(index=3) catch { _ => "" },
      ext: stmt.column(index=4) catch { _ => "" },
      mime: stmt.column(index=5) catch { _ => "" },
      size: (stmt.column(index=6) catch { _ => 0L }).to_int(),
      stored_path: stmt.column(index=7) catch { _ => "" },
      uploaded_by: (stmt.column(index=8) catch { _ => 0L }).to_int(),
      created_at: stmt.column(index=9) catch { _ => 0L },
    })
  } else {
    None
  }
}

///|
pub fn Store::insert_attachment(
  self : Store,
  att : CourseAttachment,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO course_attachments(id, course_id, chapter_id, filename, ext, mime, size, stored_path, uploaded_by, created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_attachment prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, att.id) catch { _ => () }
  stmt.bind(index=2, att.course_id) catch { _ => () }
  stmt.bind(index=3, att.chapter_id) catch { _ => () }
  stmt.bind(index=4, att.filename) catch { _ => () }
  stmt.bind(index=5, att.ext) catch { _ => () }
  stmt.bind(index=6, att.mime) catch { _ => () }
  stmt.bind(index=7, att.size.to_int64()) catch { _ => () }
  stmt.bind(index=8, att.stored_path) catch { _ => () }
  stmt.bind(index=9, att.uploaded_by.to_int64()) catch { _ => () }
  stmt.bind(index=10, att.created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_attachment step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::delete_attachment(
  self : Store,
  att_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM course_attachments WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_attachment prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, att_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_attachment step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
pub fn Store::list_course_chapters(
  self : Store,
  course_id : String,
  user_id : Int32,
) -> Array[CourseChapter] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT c.id, c.course_id, c.title, c.content_md, c.sort_order, c.duration_minutes, c.required, c.created_at, c.updated_at, COALESCE(p.completed, 0), COALESCE(p.study_seconds, 0), p.completed_at FROM course_chapters c LEFT JOIN chapter_progress p ON p.chapter_id = c.id AND p.user_id = ?2 WHERE c.course_id = ?1 ORDER BY c.sort_order ASC, c.created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_chapters prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, course_id) catch { _ => () }
  stmt.bind(index=2, user_id.to_int64()) catch { _ => () }
  let all_atts = self.list_course_attachments(course_id)
  let out : Array[CourseChapter] = []
  while (stmt.step() catch { _ => false }) {
    let cid : String = stmt.column(index=0) catch { _ => "" }
    let comp_raw : Int64 = stmt.column(index=11) catch { _ => 0L }
    let comp_at : Int64? = if comp_raw > 0L { Some(comp_raw) } else { None }
    let ch_atts : Array[CourseAttachment] = []
    for a in all_atts {
      if a.chapter_id == cid {
        ch_atts.push(a)
      }
    }
    out.push({
      id: cid,
      course_id: stmt.column(index=1) catch { _ => "" },
      title: stmt.column(index=2) catch { _ => "" },
      content_md: stmt.column(index=3) catch { _ => "" },
      sort_order: (stmt.column(index=4) catch { _ => 0L }).to_int(),
      duration_minutes: (stmt.column(index=5) catch { _ => 10L }).to_int(),
      required: (stmt.column(index=6) catch { _ => 1L }) != 0L,
      created_at: stmt.column(index=7) catch { _ => 0L },
      updated_at: stmt.column(index=8) catch { _ => 0L },
      completed: (stmt.column(index=9) catch { _ => 0L }) != 0L,
      study_seconds: (stmt.column(index=10) catch { _ => 0L }).to_int(),
      completed_at: comp_at,
      attachments: ch_atts,
    })
  }
  out
}

///|
/// Compute per-learner completion status for a course (from chapter_progress + explicitly assigned users).
pub fn Store::get_course_learner_statuses(
  self : Store,
  course_id : String,
) -> Array[LearnerCourseStatus] raise @plugin_kit.ApiFail {
  let chapters = self.list_course_chapters(course_id, 0)
  let total_ch = chapters.length()
  let mut req_ch = 0
  let req_set : Map[String, Bool] = Map([])
  for ch in chapters {
    if ch.required {
      req_ch += 1
      req_set[ch.id] = true
    }
  }

  let stmt = self.conn.prepare(
    "SELECT chapter_id, user_id, user_name, completed, study_seconds, updated_at FROM chapter_progress WHERE course_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("learner_statuses prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, course_id) catch { _ => () }

  let user_names : Map[Int32, String] = Map([])
  let comp_counts : Map[Int32, Int32] = Map([])
  let req_comp_counts : Map[Int32, Int32] = Map([])
  let study_secs : Map[Int32, Int32] = Map([])
  let last_at : Map[Int32, Int64] = Map([])

  while (stmt.step() catch { _ => false }) {
    let ch_id : String = stmt.column(index=0) catch { _ => "" }
    let uid = (stmt.column(index=1) catch { _ => 0L }).to_int()
    let uname : String = stmt.column(index=2) catch { _ => "" }
    let comp = (stmt.column(index=3) catch { _ => 0L }) != 0L
    let secs = (stmt.column(index=4) catch { _ => 0L }).to_int()
    let upd : Int64 = stmt.column(index=5) catch { _ => 0L }
    if uid <= 0 {
      continue
    }
    if uname != "" {
      user_names[uid] = uname
    } else if !user_names.contains(uid) {
      user_names[uid] = "用户#\{uid}"
    }
    study_secs[uid] = study_secs.get(uid).unwrap_or(0) + secs
    let prev_upd = last_at.get(uid).unwrap_or(0L)
    if upd > prev_upd {
      last_at[uid] = upd
    }
    if comp {
      comp_counts[uid] = comp_counts.get(uid).unwrap_or(0) + 1
      if req_set.contains(ch_id) {
        req_comp_counts[uid] = req_comp_counts.get(uid).unwrap_or(0) + 1
      }
    }
  }

  // Also include explicitly assigned users even if they have 0 progress
  let assigns = self.list_course_assignments(course_id)
  for a in assigns {
    if a.target_type == "users" {
      for t in a.target_names {
        if !user_names.contains(t.id) {
          user_names[t.id] = t.name
        }
      }
      for uid in a.target_ids {
        if !user_names.contains(uid) {
          user_names[uid] = "用户#\{uid}"
        }
      }
    }
  }

  let out : Array[LearnerCourseStatus] = []
  for uid, uname in user_names {
    let c = comp_counts.get(uid).unwrap_or(0)
    let rc = req_comp_counts.get(uid).unwrap_or(0)
    let pct = if total_ch > 0 { c * 100 / total_ch } else { 0 }
    let done = if req_ch > 0 { rc >= req_ch } else if total_ch > 0 { c >= total_ch } else { false }
    out.push({
      user_id: uid,
      user_name: uname,
      completed_chapters: c,
      required_completed: rc,
      total_chapters: total_ch,
      required_chapters: req_ch,
      percent: pct,
      study_seconds: study_secs.get(uid).unwrap_or(0),
      completed: done,
      last_study_at: last_at.get(uid),
    })
  }
  out.sort_by((a, b) => b.percent.compare(a.percent))
  out
}

///|
/// Check whether a user has completed all required chapters of a course (for course-exam unlock).
pub fn Store::is_course_required_completed(
  self : Store,
  course_id : String,
  user_id : Int32,
) -> (Bool, Int32, Int32) raise @plugin_kit.ApiFail {
  let chapters = self.list_course_chapters(course_id, user_id)
  let mut req_total = 0
  let mut req_done = 0
  for ch in chapters {
    if ch.required {
      req_total += 1
      if ch.completed {
        req_done += 1
      }
    }
  }
  if req_total == 0 {
    return (true, 0, 0)
  }
  (req_done >= req_total, req_done, req_total)
}

///|
fn Store::get_exam_title_by_id(self : Store, exam_id : String) -> String {
  if exam_id == "" {
    return ""
  }
  let stmt = self.conn.prepare("SELECT title FROM exams WHERE id = ?1") catch {
    _ => return ""
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, exam_id) catch { _ => return "" }
  if (stmt.step() catch { _ => false }) {
    stmt.column(index=0) catch { _ => "" }
  } else {
    ""
  }
}

///|
pub fn Store::get_course_title_by_id(self : Store, course_id : String) -> String {
  if course_id == "" {
    return ""
  }
  let stmt = self.conn.prepare("SELECT title FROM courses WHERE id = ?1") catch {
    _ => return ""
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, course_id) catch { _ => return "" }
  if (stmt.step() catch { _ => false }) {
    stmt.column(index=0) catch { _ => "" }
  } else {
    ""
  }
}

///|
pub fn Store::list_courses(
  self : Store,
  user_id : Int32,
  include_draft~ : Bool = false,
) -> Array[CourseSummary] raise @plugin_kit.ApiFail {
  let sql = if include_draft {
    "SELECT id, title, description, category, cover_color, cover_icon, required, estimated_minutes, linked_exam_id, status, created_by, created_by_name, created_at, updated_at FROM courses ORDER BY required DESC, updated_at DESC"
  } else {
    "SELECT id, title, description, category, cover_color, cover_icon, required, estimated_minutes, linked_exam_id, status, created_by, created_by_name, created_at, updated_at FROM courses WHERE status = 'published' ORDER BY required DESC, updated_at DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_courses prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })

  let raw_rows : Array[(String, String, String, String, String, String, Bool, Int32, String, String, Int32, String, Int64, Int64)] = []
  while (stmt.step() catch { _ => false }) {
    raw_rows.push((
      stmt.column(index=0) catch { _ => "" },
      stmt.column(index=1) catch { _ => "" },
      stmt.column(index=2) catch { _ => "" },
      stmt.column(index=3) catch { _ => "通用培训" },
      stmt.column(index=4) catch { _ => "#84c56a" },
      stmt.column(index=5) catch { _ => "book" },
      (stmt.column(index=6) catch { _ => 1L }) != 0L,
      (stmt.column(index=7) catch { _ => 30L }).to_int(),
      stmt.column(index=8) catch { _ => "" },
      stmt.column(index=9) catch { _ => "published" },
      (stmt.column(index=10) catch { _ => 0L }).to_int(),
      stmt.column(index=11) catch { _ => "" },
      stmt.column(index=12) catch { _ => 0L },
      stmt.column(index=13) catch { _ => 0L },
    ))
  }

  let out : Array[CourseSummary] = []
  for r in raw_rows {
    let cid = r.0
    let chapters = self.list_course_chapters(cid, user_id)
    let total_ch = chapters.length()
    let mut req_ch = 0
    let mut my_done = 0
    let mut my_req_done = 0
    let mut my_secs = 0
    for ch in chapters {
      if ch.required {
        req_ch += 1
        if ch.completed {
          my_req_done += 1
        }
      }
      if ch.completed {
        my_done += 1
      }
      my_secs += ch.study_seconds
    }
    let my_pct = if total_ch > 0 { my_done * 100 / total_ch } else { 0 }
    let unlocked = if req_ch > 0 { my_req_done >= req_ch } else { true }
    let learners = self.get_course_learner_statuses(cid)
    let learner_count = learners.length()
    let mut comp_learners = 0
    for l in learners {
      if l.completed {
        comp_learners += 1
      }
    }
    let overall_rate = if learner_count > 0 {
      comp_learners * 100 / learner_count
    } else {
      0
    }
    let assigns = self.list_course_assignments(cid)
    out.push({
      id: cid,
      title: r.1,
      description: r.2,
      category: r.3,
      cover_color: r.4,
      cover_icon: r.5,
      required: r.6,
      estimated_minutes: r.7,
      linked_exam_id: r.8,
      linked_exam_title: self.get_exam_title_by_id(r.8),
      status: r.9,
      created_by: r.10,
      created_by_name: r.11,
      created_at: r.12,
      updated_at: r.13,
      total_chapters: total_ch,
      required_chapters: req_ch,
      my_completed_chapters: my_done,
      my_completed_required: my_req_done,
      my_percent: my_pct,
      my_study_seconds: my_secs,
      exam_unlocked: unlocked,
      learner_count,
      completed_learner_count: comp_learners,
      overall_completion_rate: overall_rate,
      assignments: assigns,
    })
  }
  out
}

///|
pub fn Store::get_course_summary(
  self : Store,
  course_id : String,
  user_id : Int32,
) -> CourseSummary? raise @plugin_kit.ApiFail {
  let all = self.list_courses(user_id, include_draft=true)
  for c in all {
    if c.id == course_id {
      return Some(c)
    }
  }
  None
}

///|
pub fn Store::create_course(
  self : Store,
  title : String,
  description : String,
  category : String,
  cover_color : String,
  cover_icon : String,
  required : Bool,
  estimated_minutes : Int32,
  linked_exam_id : String,
  status : String,
  user : AuthUser,
) -> String raise @plugin_kit.ApiFail {
  let id = "course-" + self.random_hex_sync(6)
  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "INSERT INTO courses(id, title, description, category, cover_color, cover_icon, required, estimated_minutes, linked_exam_id, status, created_by, created_by_name, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
  ) catch {
    e => raise @plugin_kit.Internal("create_course prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, title) catch { _ => () }
  stmt.bind(index=3, description) catch { _ => () }
  stmt.bind(index=4, category) catch { _ => () }
  stmt.bind(index=5, cover_color) catch { _ => () }
  stmt.bind(index=6, cover_icon) catch { _ => () }
  stmt.bind(index=7, if required { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=8, estimated_minutes.to_int64()) catch { _ => () }
  stmt.bind(index=9, linked_exam_id) catch { _ => () }
  stmt.bind(index=10, status) catch { _ => () }
  stmt.bind(index=11, user.userid.to_int64()) catch { _ => () }
  stmt.bind(index=12, user.nickname) catch { _ => () }
  stmt.bind(index=13, now) catch { _ => () }
  stmt.bind(index=14, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_course step: \{@debug.to_string(e)}")
  }
  id
}

///|
pub fn Store::update_course(
  self : Store,
  course_id : String,
  body : Map[String, Json],
) -> Bool raise @plugin_kit.ApiFail {
  let cur = match self.get_course_summary(course_id, 0) {
    Some(c) => c
    None => return false
  }
  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "UPDATE courses SET title=?2, description=?3, category=?4, cover_color=?5, cover_icon=?6, required=?7, estimated_minutes=?8, linked_exam_id=?9, status=?10, updated_at=?11 WHERE id=?1",
  ) catch {
    e => raise @plugin_kit.Internal("update_course prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, course_id) catch { _ => () }
  stmt.bind(index=2, json_str(body, "title", cur.title)) catch { _ => () }
  stmt.bind(index=3, json_str(body, "description", cur.description)) catch { _ => () }
  stmt.bind(index=4, json_str(body, "category", cur.category)) catch { _ => () }
  stmt.bind(index=5, json_str(body, "coverColor", cur.cover_color)) catch { _ => () }
  stmt.bind(index=6, json_str(body, "coverIcon", cur.cover_icon)) catch { _ => () }
  stmt.bind(
    index=7,
    if json_bool(body, "required", cur.required) { 1L } else { 0L },
  ) catch { _ => () }
  stmt.bind(
    index=8,
    json_int(body, "estimatedMinutes", cur.estimated_minutes).to_int64(),
  ) catch { _ => () }
  stmt.bind(index=9, json_str(body, "linkedExamId", cur.linked_exam_id)) catch { _ => () }
  stmt.bind(index=10, json_str(body, "status", cur.status)) catch { _ => () }
  stmt.bind(index=11, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_course step: \{@debug.to_string(e)}")
  }
  true
}

///|
pub fn Store::delete_course(
  self : Store,
  course_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM courses WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_course prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, course_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_course step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
pub fn Store::create_chapter(
  self : Store,
  course_id : String,
  title : String,
  content_md : String,
  sort_order : Int32,
  duration_minutes : Int32,
  required : Bool,
) -> String raise @plugin_kit.ApiFail {
  let id = "ch-" + self.random_hex_sync(6)
  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "INSERT INTO course_chapters(id, course_id, title, content_md, sort_order, duration_minutes, required, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
  ) catch {
    e => raise @plugin_kit.Internal("create_chapter prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, course_id) catch { _ => () }
  stmt.bind(index=3, title) catch { _ => () }
  stmt.bind(index=4, content_md) catch { _ => () }
  stmt.bind(index=5, sort_order.to_int64()) catch { _ => () }
  stmt.bind(index=6, duration_minutes.to_int64()) catch { _ => () }
  stmt.bind(index=7, if required { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=8, now) catch { _ => () }
  stmt.bind(index=9, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_chapter step: \{@debug.to_string(e)}")
  }
  id
}

///|
pub fn Store::update_chapter(
  self : Store,
  chapter_id : String,
  body : Map[String, Json],
) -> Bool raise @plugin_kit.ApiFail {
  let stmt_get = self.conn.prepare(
    "SELECT title, content_md, sort_order, duration_minutes, required FROM course_chapters WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_chapter prepare: \{@debug.to_string(e)}")
  }
  defer (stmt_get.finalize() catch { _ => () })
  stmt_get.bind(index=1, chapter_id) catch { _ => () }
  if !(stmt_get.step() catch { _ => false }) {
    return false
  }
  let cur_title : String = stmt_get.column(index=0) catch { _ => "" }
  let cur_md : String = stmt_get.column(index=1) catch { _ => "" }
  let cur_ord = (stmt_get.column(index=2) catch { _ => 0L }).to_int()
  let cur_dur = (stmt_get.column(index=3) catch { _ => 10L }).to_int()
  let cur_req = (stmt_get.column(index=4) catch { _ => 1L }) != 0L

  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "UPDATE course_chapters SET title=?2, content_md=?3, sort_order=?4, duration_minutes=?5, required=?6, updated_at=?7 WHERE id=?1",
  ) catch {
    e => raise @plugin_kit.Internal("update_chapter prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, chapter_id) catch { _ => () }
  stmt.bind(index=2, json_str(body, "title", cur_title)) catch { _ => () }
  stmt.bind(index=3, json_str(body, "contentMd", cur_md)) catch { _ => () }
  stmt.bind(index=4, json_int(body, "sortOrder", cur_ord).to_int64()) catch { _ => () }
  stmt.bind(
    index=5,
    json_int(body, "durationMinutes", cur_dur).to_int64(),
  ) catch { _ => () }
  stmt.bind(
    index=6,
    if json_bool(body, "required", cur_req) { 1L } else { 0L },
  ) catch { _ => () }
  stmt.bind(index=7, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_chapter step: \{@debug.to_string(e)}")
  }
  true
}

///|
pub fn Store::delete_chapter(
  self : Store,
  chapter_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM course_chapters WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_chapter prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, chapter_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_chapter step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
pub fn Store::upsert_chapter_progress(
  self : Store,
  course_id : String,
  chapter_id : String,
  user : AuthUser,
  completed : Bool,
  add_seconds : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let add_safe = if add_seconds > 0 { add_seconds } else { 0 }
  let stmt = self.conn.prepare(
    "INSERT INTO chapter_progress(course_id, chapter_id, user_id, user_name, completed, study_seconds, completed_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT(chapter_id, user_id) DO UPDATE SET user_name=excluded.user_name, completed=excluded.completed, study_seconds=chapter_progress.study_seconds + excluded.study_seconds, completed_at=CASE WHEN excluded.completed=1 THEN COALESCE(chapter_progress.completed_at, excluded.updated_at) ELSE NULL END, updated_at=excluded.updated_at",
  ) catch {
    e => raise @plugin_kit.Internal("upsert_progress prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, course_id) catch { _ => () }
  stmt.bind(index=2, chapter_id) catch { _ => () }
  stmt.bind(index=3, user.userid.to_int64()) catch { _ => () }
  stmt.bind(index=4, user.nickname) catch { _ => () }
  stmt.bind(index=5, if completed { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=6, add_safe.to_int64()) catch { _ => () }
  stmt.bind(index=7, if completed { now } else { 0L }) catch { _ => () }
  stmt.bind(index=8, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("upsert_progress step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::create_assignment(
  self : Store,
  course_id : String,
  target_type : String,
  target_ids : Array[Int32],
  target_names : Array[TargetRef],
  due_at : Int64?,
  user : AuthUser,
) -> String raise @plugin_kit.ApiFail {
  let id = "assign-" + self.random_hex_sync(6)
  let now = @plugin_kit.now_ms()
  let ids_json = Json::array(target_ids.map(i => Json::number(i.to_double()))).stringify()
  let names_json = Json::array(target_names.map(t => t.to_json())).stringify()
  let stmt = self.conn.prepare(
    "INSERT INTO course_assignments(id, course_id, target_type, target_ids_json, target_names_json, due_at, assigned_by, assigned_by_name, created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
  ) catch {
    e => raise @plugin_kit.Internal("create_assignment prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, course_id) catch { _ => () }
  stmt.bind(index=3, target_type) catch { _ => () }
  stmt.bind(index=4, ids_json) catch { _ => () }
  stmt.bind(index=5, names_json) catch { _ => () }
  stmt.bind(index=6, due_at.unwrap_or(0L)) catch { _ => () }
  stmt.bind(index=7, user.userid.to_int64()) catch { _ => () }
  stmt.bind(index=8, user.nickname) catch { _ => () }
  stmt.bind(index=9, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_assignment step: \{@debug.to_string(e)}")
  }
  id
}

///|
pub fn Store::delete_assignment(
  self : Store,
  assign_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM course_assignments WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_assignment prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, assign_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_assignment step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

// ============================================================
// Question Bank Queries
// ============================================================

///|
pub fn Store::list_questions(
  self : Store,
  category~ : String = "",
  q_type~ : String = "",
  difficulty~ : String = "",
  keyword~ : String = "",
) -> Array[QuestionItem] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, q_type, category, difficulty, stem, options_json, answer_json, explanation, default_score, partial_credit_rule, created_by, created_at, updated_at FROM questions ORDER BY updated_at DESC, created_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_questions prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[QuestionItem] = []
  while (stmt.step() catch { _ => false }) {
    let qt : String = stmt.column(index=1) catch { _ => "single" }
    let cat : String = stmt.column(index=2) catch { _ => "综合知识" }
    let diff : String = stmt.column(index=3) catch { _ => "medium" }
    let stem : String = stmt.column(index=4) catch { _ => "" }
    if category != "" && cat != category {
      continue
    }
    if q_type != "" && qt != q_type {
      continue
    }
    if difficulty != "" && diff != difficulty {
      continue
    }
    if kw != "" && !stem.to_lower().contains(kw) && !cat.to_lower().contains(kw) {
      continue
    }
    let opts_raw : String = stmt.column(index=5) catch { _ => "[]" }
    let ans_raw : String = stmt.column(index=6) catch { _ => "\"\"" }
    let ans = @json.parse(ans_raw) catch { _ => Json::string(ans_raw) }
    out.push({
      id: stmt.column(index=0) catch { _ => "" },
      q_type: qt,
      category: cat,
      difficulty: diff,
      stem,
      options: parse_options_json(opts_raw),
      answer: ans,
      explanation: stmt.column(index=7) catch { _ => "" },
      default_score: stmt.column(index=8) catch { _ => 10.0 },
      partial_credit_rule: stmt.column(index=9) catch { _ => "half" },
      created_by: (stmt.column(index=10) catch { _ => 0L }).to_int(),
      created_at: stmt.column(index=11) catch { _ => 0L },
      updated_at: stmt.column(index=12) catch { _ => 0L },
    })
  }
  out
}

///|
pub fn Store::get_question(
  self : Store,
  id : String,
) -> QuestionItem? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, q_type, category, difficulty, stem, options_json, answer_json, explanation, default_score, partial_credit_rule, created_by, created_at, updated_at FROM questions WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_question prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    let opts_raw : String = stmt.column(index=5) catch { _ => "[]" }
    let ans_raw : String = stmt.column(index=6) catch { _ => "\"\"" }
    Some({
      id: stmt.column(index=0) catch { _ => "" },
      q_type: stmt.column(index=1) catch { _ => "single" },
      category: stmt.column(index=2) catch { _ => "综合知识" },
      difficulty: stmt.column(index=3) catch { _ => "medium" },
      stem: stmt.column(index=4) catch { _ => "" },
      options: parse_options_json(opts_raw),
      answer: @json.parse(ans_raw) catch { _ => Json::string(ans_raw) },
      explanation: stmt.column(index=7) catch { _ => "" },
      default_score: stmt.column(index=8) catch { _ => 10.0 },
      partial_credit_rule: stmt.column(index=9) catch { _ => "half" },
      created_by: (stmt.column(index=10) catch { _ => 0L }).to_int(),
      created_at: stmt.column(index=11) catch { _ => 0L },
      updated_at: stmt.column(index=12) catch { _ => 0L },
    })
  } else {
    None
  }
}

///|
pub fn Store::create_question(
  self : Store,
  q_type : String,
  category : String,
  difficulty : String,
  stem : String,
  options : Array[QuestionOption],
  answer : Json,
  explanation : String,
  default_score : Double,
  partial_credit_rule : String,
  user_id : Int32,
) -> QuestionItem raise @plugin_kit.ApiFail {
  let id = "q-" + self.random_hex_sync(6)
  let now = @plugin_kit.now_ms()
  let opts_json = Json::array(options.map(o => o.to_json())).stringify()
  let ans_json = answer.stringify()
  let stmt = self.conn.prepare(
    "INSERT INTO questions(id, q_type, category, difficulty, stem, options_json, answer_json, explanation, default_score, partial_credit_rule, created_by, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)",
  ) catch {
    e => raise @plugin_kit.Internal("create_question prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, q_type) catch { _ => () }
  stmt.bind(index=3, category) catch { _ => () }
  stmt.bind(index=4, difficulty) catch { _ => () }
  stmt.bind(index=5, stem) catch { _ => () }
  stmt.bind(index=6, opts_json) catch { _ => () }
  stmt.bind(index=7, ans_json) catch { _ => () }
  stmt.bind(index=8, explanation) catch { _ => () }
  stmt.bind(index=9, default_score) catch { _ => () }
  stmt.bind(index=10, partial_credit_rule) catch { _ => () }
  stmt.bind(index=11, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=12, now) catch { _ => () }
  stmt.bind(index=13, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_question step: \{@debug.to_string(e)}")
  }
  {
    id,
    q_type,
    category,
    difficulty,
    stem,
    options,
    answer,
    explanation,
    default_score,
    partial_credit_rule,
    created_by: user_id,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::update_question(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> QuestionItem? raise @plugin_kit.ApiFail {
  let cur = match self.get_question(id) {
    Some(q) => q
    None => return None
  }
  let qt = match body.get("qType") {
    Some(String(s)) => normalize_q_type(s)
    _ => cur.q_type
  }
  let cat = json_str(body, "category", cur.category)
  let diff = match body.get("difficulty") {
    Some(String(s)) => normalize_difficulty(s)
    _ => cur.difficulty
  }
  let stem = json_str(body, "stem", cur.stem)
  let opts = match body.get("options") {
    Some(j) => parse_options_from_json(j)
    None => cur.options
  }
  let ans = body.get("answer").unwrap_or(cur.answer)
  let expl = json_str(body, "explanation", cur.explanation)
  let score = json_double(body, "defaultScore", cur.default_score)
  let rule = match body.get("partialCreditRule") {
    Some(String(s)) => normalize_partial_rule(s)
    _ => cur.partial_credit_rule
  }
  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "UPDATE questions SET q_type=?2, category=?3, difficulty=?4, stem=?5, options_json=?6, answer_json=?7, explanation=?8, default_score=?9, partial_credit_rule=?10, updated_at=?11 WHERE id=?1",
  ) catch {
    e => raise @plugin_kit.Internal("update_question prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, qt) catch { _ => () }
  stmt.bind(index=3, cat) catch { _ => () }
  stmt.bind(index=4, diff) catch { _ => () }
  stmt.bind(index=5, stem) catch { _ => () }
  stmt.bind(index=6, Json::array(opts.map(o => o.to_json())).stringify()) catch { _ => () }
  stmt.bind(index=7, ans.stringify()) catch { _ => () }
  stmt.bind(index=8, expl) catch { _ => () }
  stmt.bind(index=9, score) catch { _ => () }
  stmt.bind(index=10, rule) catch { _ => () }
  stmt.bind(index=11, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_question step: \{@debug.to_string(e)}")
  }
  Some({
    ..cur,
    q_type: qt,
    category: cat,
    difficulty: diff,
    stem,
    options: opts,
    answer: ans,
    explanation: expl,
    default_score: score,
    partial_credit_rule: rule,
    updated_at: now,
  })
}

///|
pub fn Store::delete_question(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM questions WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_question prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_question step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

// ============================================================
// Exam & Attempt Queries
// ============================================================

///|
fn read_exam_row(stmt : @sqlite3.Statement) -> ExamRecord {
  let q_raw : String = stmt.column(index=5) catch { _ => "[]" }
  let r_raw : String = stmt.column(index=6) catch { _ => "[]" }
  let start_raw : Int64 = stmt.column(index=15) catch { _ => 0L }
  let start_opt : Int64? = if start_raw > 0L { Some(start_raw) } else { None }
  let end_raw : Int64 = stmt.column(index=16) catch { _ => 0L }
  let end_opt : Int64? = if end_raw > 0L { Some(end_raw) } else { None }
  {
    id: stmt.column(index=0) catch { _ => "" },
    title: stmt.column(index=1) catch { _ => "" },
    description: stmt.column(index=2) catch { _ => "" },
    category: stmt.column(index=3) catch { _ => "企业认证" },
    mode: stmt.column(index=4) catch { _ => "fixed" },
    question_refs: parse_fixed_refs_json(q_raw),
    random_rules: parse_random_rules_json(r_raw),
    shuffle_options: (stmt.column(index=7) catch { _ => 1L }) != 0L,
    duration_minutes: (stmt.column(index=8) catch { _ => 30L }).to_int(),
    pass_score: stmt.column(index=9) catch { _ => 60.0 },
    total_score: stmt.column(index=10) catch { _ => 100.0 },
    max_attempts: (stmt.column(index=11) catch { _ => 3L }).to_int(),
    max_tab_switches: (stmt.column(index=12) catch { _ => 5L }).to_int(),
    force_submit_on_switch: (stmt.column(index=13) catch { _ => 0L }) != 0L,
    answer_policy: stmt.column(index=14) catch { _ => "immediate" },
    start_at: start_opt,
    end_at: end_opt,
    linked_course_id: stmt.column(index=17) catch { _ => "" },
    partial_credit_rule: stmt.column(index=18) catch { _ => "half" },
    cert_enabled: (stmt.column(index=19) catch { _ => 1L }) != 0L,
    cert_title: stmt.column(index=20) catch { _ => "" },
    status: stmt.column(index=21) catch { _ => "published" },
    created_by: (stmt.column(index=22) catch { _ => 0L }).to_int(),
    created_by_name: stmt.column(index=23) catch { _ => "" },
    created_at: stmt.column(index=24) catch { _ => 0L },
    updated_at: stmt.column(index=25) catch { _ => 0L },
  }
}

///|
pub fn Store::list_exams(
  self : Store,
  include_draft~ : Bool = false,
) -> Array[ExamRecord] raise @plugin_kit.ApiFail {
  let sql = if include_draft {
    "SELECT id, title, description, category, mode, question_ids_json, random_rules_json, shuffle_options, duration_minutes, pass_score, total_score, max_attempts, max_tab_switches, force_submit_on_switch, answer_policy, start_at, end_at, linked_course_id, partial_credit_rule, cert_enabled, cert_title, status, created_by, created_by_name, created_at, updated_at FROM exams ORDER BY updated_at DESC"
  } else {
    "SELECT id, title, description, category, mode, question_ids_json, random_rules_json, shuffle_options, duration_minutes, pass_score, total_score, max_attempts, max_tab_switches, force_submit_on_switch, answer_policy, start_at, end_at, linked_course_id, partial_credit_rule, cert_enabled, cert_title, status, created_by, created_by_name, created_at, updated_at FROM exams WHERE status != 'draft' ORDER BY updated_at DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_exams prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[ExamRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_exam_row(stmt))
  }
  out
}

///|
pub fn Store::get_exam(
  self : Store,
  exam_id : String,
) -> ExamRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, title, description, category, mode, question_ids_json, random_rules_json, shuffle_options, duration_minutes, pass_score, total_score, max_attempts, max_tab_switches, force_submit_on_switch, answer_policy, start_at, end_at, linked_course_id, partial_credit_rule, cert_enabled, cert_title, status, created_by, created_by_name, created_at, updated_at FROM exams WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_exam prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, exam_id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_exam_row(stmt))
  } else {
    None
  }
}

///|
fn calc_exam_total_score(
  mode : String,
  refs : Array[FixedQuestionRef],
  rules : Array[RandomRule],
) -> Double {
  let mut total = 0.0
  if mode == "random" {
    for r in rules {
      total += r.count.to_double() * r.score_per_question
    }
  } else {
    for r in refs {
      total += r.score
    }
  }
  if total > 0.0 { round_score(total) } else { 100.0 }
}

///|
pub fn Store::create_exam(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> ExamRecord raise @plugin_kit.ApiFail {
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "考试名称不能为空")
  }
  let id = "exam-" + self.random_hex_sync(6)
  let now = @plugin_kit.now_ms()
  let mode = if json_str(body, "mode", "fixed") == "random" {
    "random"
  } else {
    "fixed"
  }
  let refs = match body.get("questionRefs") {
    Some(j) => parse_fixed_refs_from_json(j)
    None => []
  }
  let rules = match body.get("randomRules") {
    Some(j) => parse_random_rules_from_json(j)
    None => []
  }
  let total_score = calc_exam_total_score(mode, refs, rules)
  let pass_score = json_double(body, "passScore", round_score(total_score * 0.6))
  let duration = json_int(body, "durationMinutes", 30)
  let max_attempts = json_int(body, "maxAttempts", 3)
  let max_tab = json_int(body, "maxTabSwitches", 5)
  let force_sw = json_bool(body, "forceSubmitOnSwitch", false)
  let shuffle_opts = json_bool(body, "shuffleOptions", true)
  let policy = if json_str(body, "answerPolicy", "immediate") == "after_deadline" {
    "after_deadline"
  } else {
    "immediate"
  }
  let start_at = json_int64_opt(body, "startAt")
  let end_at = json_int64_opt(body, "endAt")
  let linked_course = json_str(body, "linkedCourseId", "").trim().to_owned()
  let partial_rule = normalize_partial_rule(
    json_str(body, "partialCreditRule", "half"),
  )
  let cert_enabled = json_bool(body, "certEnabled", true)
  let cert_title = {
    let ct = json_str(body, "certTitle", "").trim().to_owned()
    if ct == "" { title } else { ct }
  }
  let status = json_str(body, "status", "published")
  let desc = json_str(body, "description", "")
  let cat = json_str(body, "category", "企业认证")

  let stmt = self.conn.prepare(
    "INSERT INTO exams(id, title, description, category, mode, question_ids_json, random_rules_json, shuffle_options, duration_minutes, pass_score, total_score, max_attempts, max_tab_switches, force_submit_on_switch, answer_policy, start_at, end_at, linked_course_id, partial_credit_rule, cert_enabled, cert_title, status, created_by, created_by_name, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26)",
  ) catch {
    e => raise @plugin_kit.Internal("create_exam prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, title) catch { _ => () }
  stmt.bind(index=3, desc) catch { _ => () }
  stmt.bind(index=4, cat) catch { _ => () }
  stmt.bind(index=5, mode) catch { _ => () }
  stmt.bind(index=6, Json::array(refs.map(r => r.to_json())).stringify()) catch { _ => () }
  stmt.bind(index=7, Json::array(rules.map(r => r.to_json())).stringify()) catch { _ => () }
  stmt.bind(index=8, if shuffle_opts { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, duration.to_int64()) catch { _ => () }
  stmt.bind(index=10, pass_score) catch { _ => () }
  stmt.bind(index=11, total_score) catch { _ => () }
  stmt.bind(index=12, max_attempts.to_int64()) catch { _ => () }
  stmt.bind(index=13, max_tab.to_int64()) catch { _ => () }
  stmt.bind(index=14, if force_sw { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=15, policy) catch { _ => () }
  stmt.bind(index=16, start_at.unwrap_or(0L)) catch { _ => () }
  stmt.bind(index=17, end_at.unwrap_or(0L)) catch { _ => () }
  stmt.bind(index=18, linked_course) catch { _ => () }
  stmt.bind(index=19, partial_rule) catch { _ => () }
  stmt.bind(index=20, if cert_enabled { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=21, cert_title) catch { _ => () }
  stmt.bind(index=22, status) catch { _ => () }
  stmt.bind(index=23, user.userid.to_int64()) catch { _ => () }
  stmt.bind(index=24, user.nickname) catch { _ => () }
  stmt.bind(index=25, now) catch { _ => () }
  stmt.bind(index=26, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_exam step: \{@debug.to_string(e)}")
  }

  // Sync linked course pointer if specified
  if linked_course != "" {
    let u = self.conn.prepare(
      "UPDATE courses SET linked_exam_id = ?2, updated_at = ?3 WHERE id = ?1",
    ) catch { _ => return self.get_exam(id).unwrap() }
    defer (u.finalize() catch { _ => () })
    u.bind(index=1, linked_course) catch { _ => () }
    u.bind(index=2, id) catch { _ => () }
    u.bind(index=3, now) catch { _ => () }
    let _ = u.step() catch { _ => false }
  }
  self.get_exam(id).unwrap()
}

///|
pub fn Store::update_exam(
  self : Store,
  exam_id : String,
  body : Map[String, Json],
) -> ExamRecord? raise @plugin_kit.ApiFail {
  let cur = match self.get_exam(exam_id) {
    Some(e) => e
    None => return None
  }
  let now = @plugin_kit.now_ms()
  let mode = json_str(body, "mode", cur.mode)
  let refs = match body.get("questionRefs") {
    Some(j) => parse_fixed_refs_from_json(j)
    None => cur.question_refs
  }
  let rules = match body.get("randomRules") {
    Some(j) => parse_random_rules_from_json(j)
    None => cur.random_rules
  }
  let total_score = calc_exam_total_score(mode, refs, rules)
  let start_at = if body.contains("startAt") {
    json_int64_opt(body, "startAt")
  } else {
    cur.start_at
  }
  let end_at = if body.contains("endAt") {
    json_int64_opt(body, "endAt")
  } else {
    cur.end_at
  }
  let stmt = self.conn.prepare(
    "UPDATE exams SET title=?2, description=?3, category=?4, mode=?5, question_ids_json=?6, random_rules_json=?7, shuffle_options=?8, duration_minutes=?9, pass_score=?10, total_score=?11, max_attempts=?12, max_tab_switches=?13, force_submit_on_switch=?14, answer_policy=?15, start_at=?16, end_at=?17, linked_course_id=?18, partial_credit_rule=?19, cert_enabled=?20, cert_title=?21, status=?22, updated_at=?23 WHERE id=?1",
  ) catch {
    e => raise @plugin_kit.Internal("update_exam prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, exam_id) catch { _ => () }
  stmt.bind(index=2, json_str(body, "title", cur.title)) catch { _ => () }
  stmt.bind(index=3, json_str(body, "description", cur.description)) catch { _ => () }
  stmt.bind(index=4, json_str(body, "category", cur.category)) catch { _ => () }
  stmt.bind(index=5, mode) catch { _ => () }
  stmt.bind(index=6, Json::array(refs.map(r => r.to_json())).stringify()) catch { _ => () }
  stmt.bind(index=7, Json::array(rules.map(r => r.to_json())).stringify()) catch { _ => () }
  stmt.bind(
    index=8,
    if json_bool(body, "shuffleOptions", cur.shuffle_options) { 1L } else { 0L },
  ) catch { _ => () }
  stmt.bind(
    index=9,
    json_int(body, "durationMinutes", cur.duration_minutes).to_int64(),
  ) catch { _ => () }
  stmt.bind(index=10, json_double(body, "passScore", cur.pass_score)) catch { _ => () }
  stmt.bind(index=11, total_score) catch { _ => () }
  stmt.bind(
    index=12,
    json_int(body, "maxAttempts", cur.max_attempts).to_int64(),
  ) catch { _ => () }
  stmt.bind(
    index=13,
    json_int(body, "maxTabSwitches", cur.max_tab_switches).to_int64(),
  ) catch { _ => () }
  stmt.bind(
    index=14,
    if json_bool(body, "forceSubmitOnSwitch", cur.force_submit_on_switch) {
      1L
    } else {
      0L
    },
  ) catch { _ => () }
  stmt.bind(index=15, json_str(body, "answerPolicy", cur.answer_policy)) catch { _ => () }
  stmt.bind(index=16, start_at.unwrap_or(0L)) catch { _ => () }
  stmt.bind(index=17, end_at.unwrap_or(0L)) catch { _ => () }
  stmt.bind(index=18, json_str(body, "linkedCourseId", cur.linked_course_id)) catch { _ => () }
  stmt.bind(
    index=19,
    normalize_partial_rule(
      json_str(body, "partialCreditRule", cur.partial_credit_rule),
    ),
  ) catch { _ => () }
  stmt.bind(
    index=20,
    if json_bool(body, "certEnabled", cur.cert_enabled) { 1L } else { 0L },
  ) catch { _ => () }
  stmt.bind(index=21, json_str(body, "certTitle", cur.cert_title)) catch { _ => () }
  stmt.bind(index=22, json_str(body, "status", cur.status)) catch { _ => () }
  stmt.bind(index=23, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_exam step: \{@debug.to_string(e)}")
  }
  self.get_exam(exam_id)
}

///|
pub fn Store::delete_exam(
  self : Store,
  exam_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM exams WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_exam prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, exam_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_exam step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
fn Store::read_attempt_row(
  self : Store,
  stmt : @sqlite3.Statement,
) -> AttemptRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let exam_id : String = stmt.column(index=1) catch { _ => "" }
  let paper_raw : String = stmt.column(index=5) catch { _ => "[]" }
  let ans_raw : String = stmt.column(index=6) catch { _ => "{}" }
  let flags_raw : String = stmt.column(index=7) catch { _ => "[]" }
  let grade_raw : String = stmt.column(index=8) catch { _ => "{}" }
  let ans_map : Map[String, Json] = match (@json.parse(ans_raw) catch { _ => Json::null() }) {
    Object(m) => m
    _ => Map([])
  }
  let flags : Array[String] = match (@json.parse(flags_raw) catch { _ => Json::null() }) {
    Array(arr) => {
      let a : Array[String] = []
      for x in arr {
        if x is String(s) {
          a.push(s)
        }
      }
      a
    }
    _ => []
  }
  let sub_raw : Int64 = stmt.column(index=18) catch { _ => 0L }
  let sub_at : Int64? = if sub_raw > 0L { Some(sub_raw) } else { None }
  let gr_raw : Int64 = stmt.column(index=19) catch { _ => 0L }
  let gr_at : Int64? = if gr_raw > 0L { Some(gr_raw) } else { None }
  let cert_code = self.get_cert_code_by_attempt(id)
  {
    id,
    exam_id,
    exam_title: self.get_exam_title_by_id(exam_id),
    user_id: (stmt.column(index=2) catch { _ => 0L }).to_int(),
    user_name: stmt.column(index=3) catch { _ => "" },
    status: stmt.column(index=4) catch { _ => "in_progress" },
    paper: parse_paper_json(paper_raw),
    answers: ans_map,
    flags,
    grading: parse_grading_json(grade_raw),
    objective_score: stmt.column(index=9) catch { _ => 0.0 },
    subjective_score: stmt.column(index=10) catch { _ => 0.0 },
    total_score: stmt.column(index=11) catch { _ => 0.0 },
    max_score: stmt.column(index=12) catch { _ => 100.0 },
    passed: (stmt.column(index=13) catch { _ => 0L }) != 0L,
    tab_switches: (stmt.column(index=14) catch { _ => 0L }).to_int(),
    force_submitted: (stmt.column(index=15) catch { _ => 0L }) != 0L,
    started_at: stmt.column(index=16) catch { _ => 0L },
    deadline_at: stmt.column(index=17) catch { _ => 0L },
    submitted_at: sub_at,
    graded_at: gr_at,
    graded_by: (stmt.column(index=20) catch { _ => 0L }).to_int(),
    graded_by_name: stmt.column(index=21) catch { _ => "" },
    updated_at: stmt.column(index=22) catch { _ => 0L },
    cert_code,
  }
}

///|
fn Store::get_cert_code_by_attempt(self : Store, attempt_id : String) -> String {
  let stmt = self.conn.prepare(
    "SELECT cert_code FROM certificates WHERE attempt_id = ?1 LIMIT 1",
  ) catch { _ => return "" }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, attempt_id) catch { _ => return "" }
  if (stmt.step() catch { _ => false }) {
    stmt.column(index=0) catch { _ => "" }
  } else {
    ""
  }
}

///|
pub fn Store::get_attempt(
  self : Store,
  attempt_id : String,
) -> AttemptRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, exam_id, user_id, user_name, status, paper_json, answers_json, flags_json, grading_json, objective_score, subjective_score, total_score, max_score, passed, tab_switches, force_submitted, started_at, deadline_at, submitted_at, graded_at, graded_by, graded_by_name, updated_at FROM exam_attempts WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_attempt prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, attempt_id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(self.read_attempt_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_user_exam_attempts(
  self : Store,
  exam_id : String,
  user_id : Int32,
) -> Array[AttemptRecord] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, exam_id, user_id, user_name, status, paper_json, answers_json, flags_json, grading_json, objective_score, subjective_score, total_score, max_score, passed, tab_switches, force_submitted, started_at, deadline_at, submitted_at, graded_at, graded_by, graded_by_name, updated_at FROM exam_attempts WHERE exam_id = ?1 AND user_id = ?2 ORDER BY started_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_user_attempts prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, exam_id) catch { _ => () }
  stmt.bind(index=2, user_id.to_int64()) catch { _ => () }
  let out : Array[AttemptRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(self.read_attempt_row(stmt))
  }
  out
}

///|
pub fn Store::list_all_attempts(
  self : Store,
  status_filter~ : String = "",
) -> Array[AttemptRecord] raise @plugin_kit.ApiFail {
  let sql = if status_filter != "" {
    "SELECT id, exam_id, user_id, user_name, status, paper_json, answers_json, flags_json, grading_json, objective_score, subjective_score, total_score, max_score, passed, tab_switches, force_submitted, started_at, deadline_at, submitted_at, graded_at, graded_by, graded_by_name, updated_at FROM exam_attempts WHERE status = ?1 ORDER BY updated_at DESC"
  } else {
    "SELECT id, exam_id, user_id, user_name, status, paper_json, answers_json, flags_json, grading_json, objective_score, subjective_score, total_score, max_score, passed, tab_switches, force_submitted, started_at, deadline_at, submitted_at, graded_at, graded_by, graded_by_name, updated_at FROM exam_attempts ORDER BY updated_at DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_all_attempts prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if status_filter != "" {
    stmt.bind(index=1, status_filter) catch { _ => () }
  }
  let out : Array[AttemptRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(self.read_attempt_row(stmt))
  }
  out
}

///|
pub fn Store::create_attempt(
  self : Store,
  exam : ExamRecord,
  user : AuthUser,
  paper : Array[PaperQuestion],
) -> AttemptRecord raise @plugin_kit.ApiFail {
  let id = "att-" + self.random_hex_sync(6)
  let now = @plugin_kit.now_ms()
  let mut deadline = now + exam.duration_minutes.to_int64() * 60_000L
  if exam.end_at is Some(end_ts) && end_ts > now && end_ts < deadline {
    deadline = end_ts
  }
  let mut max_score = 0.0
  for q in paper {
    max_score += q.score
  }
  max_score = round_score(max_score)
  let paper_json = Json::array(
    paper.map(q => q.to_json(reveal_answer=true)),
  ).stringify()

  let stmt = self.conn.prepare(
    "INSERT INTO exam_attempts(id, exam_id, user_id, user_name, status, paper_json, answers_json, flags_json, grading_json, objective_score, subjective_score, total_score, max_score, passed, tab_switches, force_submitted, started_at, deadline_at, updated_at) VALUES(?1,?2,?3,?4,'in_progress',?5,'{}','[]','{}',0,0,0,?6,0,0,0,?7,?8,?9)",
  ) catch {
    e => raise @plugin_kit.Internal("create_attempt prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, exam.id) catch { _ => () }
  stmt.bind(index=3, user.userid.to_int64()) catch { _ => () }
  stmt.bind(index=4, user.nickname) catch { _ => () }
  stmt.bind(index=5, paper_json) catch { _ => () }
  stmt.bind(index=6, max_score) catch { _ => () }
  stmt.bind(index=7, now) catch { _ => () }
  stmt.bind(index=8, deadline) catch { _ => () }
  stmt.bind(index=9, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_attempt step: \{@debug.to_string(e)}")
  }
  self.get_attempt(id).unwrap()
}

///|
pub fn Store::save_attempt_draft(
  self : Store,
  attempt_id : String,
  answers : Map[String, Json],
  flags : Array[String],
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let ans_json = Json::object(answers).stringify()
  let flags_json = Json::array(flags.map(f => Json::string(f))).stringify()
  let stmt = self.conn.prepare(
    "UPDATE exam_attempts SET answers_json=?2, flags_json=?3, updated_at=?4 WHERE id=?1 AND status='in_progress'",
  ) catch {
    e => raise @plugin_kit.Internal("save_draft prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, attempt_id) catch { _ => () }
  stmt.bind(index=2, ans_json) catch { _ => () }
  stmt.bind(index=3, flags_json) catch { _ => () }
  stmt.bind(index=4, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("save_draft step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::increment_tab_switch(
  self : Store,
  attempt_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "UPDATE exam_attempts SET tab_switches = tab_switches + 1, updated_at = ?2 WHERE id = ?1 AND status = 'in_progress'",
  ) catch {
    e => raise @plugin_kit.Internal("inc_tab_switch prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, attempt_id) catch { _ => () }
  stmt.bind(index=2, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("inc_tab_switch step: \{@debug.to_string(e)}")
  }
  match self.get_attempt(attempt_id) {
    Some(a) => a.tab_switches
    None => 0
  }
}

///|
pub fn Store::record_wrong_question(
  self : Store,
  user_id : Int32,
  q : PaperQuestion,
  user_answer : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let opts_json = Json::array(q.options.map(o => o.to_json())).stringify()
  let stmt = self.conn.prepare(
    "INSERT INTO wrong_questions(user_id, question_id, category, q_type, difficulty, stem, options_json, correct_answer_json, last_user_answer_json, explanation, wrong_count, mastered, last_wrong_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,1,0,?11) ON CONFLICT(user_id, question_id) DO UPDATE SET last_user_answer_json=excluded.last_user_answer_json, wrong_count=wrong_questions.wrong_count + 1, mastered=0, last_wrong_at=excluded.last_wrong_at",
  ) catch {
    e => raise @plugin_kit.Internal("record_wrong prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, q.question_id) catch { _ => () }
  stmt.bind(index=3, q.category) catch { _ => () }
  stmt.bind(index=4, q.q_type) catch { _ => () }
  stmt.bind(index=5, q.difficulty) catch { _ => () }
  stmt.bind(index=6, q.stem) catch { _ => () }
  stmt.bind(index=7, opts_json) catch { _ => () }
  stmt.bind(index=8, q.correct_answer.stringify()) catch { _ => () }
  stmt.bind(index=9, user_answer.stringify()) catch { _ => () }
  stmt.bind(index=10, q.explanation) catch { _ => () }
  stmt.bind(index=11, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("record_wrong step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::finalize_attempt_submission(
  self : Store,
  attempt_id : String,
  answers : Map[String, Json],
  flags : Array[String],
  grading : Map[String, QuestionGradeResult],
  objective_score : Double,
  status : String,
  passed : Bool,
  force_submitted : Bool,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let ans_json = Json::object(answers).stringify()
  let flags_json = Json::array(flags.map(f => Json::string(f))).stringify()
  let g_map : Map[String, Json] = Map([])
  for k, v in grading {
    g_map[k] = v.to_json()
  }
  let grade_json = Json::object(g_map).stringify()
  let stmt = self.conn.prepare(
    "UPDATE exam_attempts SET status=?2, answers_json=?3, flags_json=?4, grading_json=?5, objective_score=?6, subjective_score=0, total_score=?6, passed=?7, force_submitted=?8, submitted_at=?9, graded_at=?10, graded_by_name=?11, updated_at=?9 WHERE id=?1",
  ) catch {
    e => raise @plugin_kit.Internal("finalize_submit prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, attempt_id) catch { _ => () }
  stmt.bind(index=2, status) catch { _ => () }
  stmt.bind(index=3, ans_json) catch { _ => () }
  stmt.bind(index=4, flags_json) catch { _ => () }
  stmt.bind(index=5, grade_json) catch { _ => () }
  stmt.bind(index=6, objective_score) catch { _ => () }
  stmt.bind(index=7, if passed { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=8, if force_submitted { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, now) catch { _ => () }
  if status == "graded" {
    stmt.bind(index=10, now) catch { _ => () }
    stmt.bind(index=11, "系统自动判分") catch { _ => () }
  } else {
    stmt.bind(index=10, 0L) catch { _ => () }
    stmt.bind(index=11, "") catch { _ => () }
  }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("finalize_submit step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::save_manual_grading(
  self : Store,
  attempt_id : String,
  grading : Map[String, QuestionGradeResult],
  subjective_score : Double,
  total_score : Double,
  passed : Bool,
  grader : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let g_map : Map[String, Json] = Map([])
  for k, v in grading {
    g_map[k] = v.to_json()
  }
  let grade_json = Json::object(g_map).stringify()
  let stmt = self.conn.prepare(
    "UPDATE exam_attempts SET status='graded', grading_json=?2, subjective_score=?3, total_score=?4, passed=?5, graded_at=?6, graded_by=?7, graded_by_name=?8, updated_at=?6 WHERE id=?1",
  ) catch {
    e => raise @plugin_kit.Internal("save_manual_grading prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, attempt_id) catch { _ => () }
  stmt.bind(index=2, grade_json) catch { _ => () }
  stmt.bind(index=3, subjective_score) catch { _ => () }
  stmt.bind(index=4, total_score) catch { _ => () }
  stmt.bind(index=5, if passed { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=6, now) catch { _ => () }
  stmt.bind(index=7, grader.userid.to_int64()) catch { _ => () }
  stmt.bind(index=8, grader.nickname) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("save_manual_grading step: \{@debug.to_string(e)}")
  }
}

// ============================================================
// Wrong Questions Notebook
// ============================================================

///|
pub fn Store::list_wrong_questions(
  self : Store,
  user_id : Int32,
  category~ : String = "",
  include_mastered~ : Bool = false,
) -> Array[WrongQuestionRecord] raise @plugin_kit.ApiFail {
  let sql = if include_mastered {
    "SELECT user_id, question_id, category, q_type, difficulty, stem, options_json, correct_answer_json, last_user_answer_json, explanation, wrong_count, mastered, last_wrong_at FROM wrong_questions WHERE user_id = ?1 ORDER BY mastered ASC, last_wrong_at DESC"
  } else {
    "SELECT user_id, question_id, category, q_type, difficulty, stem, options_json, correct_answer_json, last_user_answer_json, explanation, wrong_count, mastered, last_wrong_at FROM wrong_questions WHERE user_id = ?1 AND mastered = 0 ORDER BY last_wrong_at DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_wrong prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  let out : Array[WrongQuestionRecord] = []
  while (stmt.step() catch { _ => false }) {
    let cat : String = stmt.column(index=2) catch { _ => "" }
    if category != "" && cat != category {
      continue
    }
    let opts_raw : String = stmt.column(index=6) catch { _ => "[]" }
    let ca_raw : String = stmt.column(index=7) catch { _ => "\"\"" }
    let ua_raw : String = stmt.column(index=8) catch { _ => "\"\"" }
    out.push({
      user_id: (stmt.column(index=0) catch { _ => 0L }).to_int(),
      question_id: stmt.column(index=1) catch { _ => "" },
      category: cat,
      q_type: stmt.column(index=3) catch { _ => "single" },
      difficulty: stmt.column(index=4) catch { _ => "medium" },
      stem: stmt.column(index=5) catch { _ => "" },
      options: parse_options_json(opts_raw),
      correct_answer: @json.parse(ca_raw) catch { _ => Json::string(ca_raw) },
      last_user_answer: @json.parse(ua_raw) catch { _ => Json::string(ua_raw) },
      explanation: stmt.column(index=9) catch { _ => "" },
      wrong_count: (stmt.column(index=10) catch { _ => 1L }).to_int(),
      mastered: (stmt.column(index=11) catch { _ => 0L }) != 0L,
      last_wrong_at: stmt.column(index=12) catch { _ => 0L },
    })
  }
  out
}

///|
pub fn Store::set_wrong_question_mastered(
  self : Store,
  user_id : Int32,
  question_id : String,
  mastered : Bool,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE wrong_questions SET mastered = ?3 WHERE user_id = ?1 AND question_id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("master_wrong prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, question_id) catch { _ => () }
  stmt.bind(index=3, if mastered { 1L } else { 0L }) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("master_wrong step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

// ============================================================
// Certificates
// ============================================================

///|
fn read_cert_row(stmt : @sqlite3.Statement) -> CertificateRecord {
  {
    id: stmt.column(index=0) catch { _ => "" },
    cert_code: stmt.column(index=1) catch { _ => "" },
    exam_id: stmt.column(index=2) catch { _ => "" },
    exam_title: stmt.column(index=3) catch { _ => "" },
    course_id: stmt.column(index=4) catch { _ => "" },
    course_title: stmt.column(index=5) catch { _ => "" },
    attempt_id: stmt.column(index=6) catch { _ => "" },
    user_id: (stmt.column(index=7) catch { _ => 0L }).to_int(),
    holder_name: stmt.column(index=8) catch { _ => "" },
    cert_title: stmt.column(index=9) catch { _ => "" },
    score: stmt.column(index=10) catch { _ => 0.0 },
    max_score: stmt.column(index=11) catch { _ => 100.0 },
    status: stmt.column(index=12) catch { _ => "valid" },
    issued_at: stmt.column(index=13) catch { _ => 0L },
  }
}

///|
pub fn Store::insert_certificate(
  self : Store,
  cert_code : String,
  exam : ExamRecord,
  attempt : AttemptRecord,
  issued_at : Int64,
) -> CertificateRecord raise @plugin_kit.ApiFail {
  // Check if certificate already exists for this attempt
  let check = self.conn.prepare(
    "SELECT id, cert_code, exam_id, exam_title, course_id, course_title, attempt_id, user_id, holder_name, cert_title, score, max_score, status, issued_at FROM certificates WHERE attempt_id = ?1 LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("check_cert prepare: \{@debug.to_string(e)}")
  }
  defer (check.finalize() catch { _ => () })
  check.bind(index=1, attempt.id) catch { _ => () }
  if (check.step() catch { _ => false }) {
    return read_cert_row(check)
  }

  let id = "cert-" + self.random_hex_sync(6)
  let course_title = self.get_course_title_by_id(exam.linked_course_id)
  let cert_title = if exam.cert_title != "" { exam.cert_title } else { exam.title }
  let stmt = self.conn.prepare(
    "INSERT INTO certificates(id, cert_code, exam_id, exam_title, course_id, course_title, attempt_id, user_id, holder_name, cert_title, score, max_score, status, issued_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'valid',?13)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_cert prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, cert_code) catch { _ => () }
  stmt.bind(index=3, exam.id) catch { _ => () }
  stmt.bind(index=4, exam.title) catch { _ => () }
  stmt.bind(index=5, exam.linked_course_id) catch { _ => () }
  stmt.bind(index=6, course_title) catch { _ => () }
  stmt.bind(index=7, attempt.id) catch { _ => () }
  stmt.bind(index=8, attempt.user_id.to_int64()) catch { _ => () }
  stmt.bind(index=9, attempt.user_name) catch { _ => () }
  stmt.bind(index=10, cert_title) catch { _ => () }
  stmt.bind(index=11, attempt.total_score) catch { _ => () }
  stmt.bind(index=12, attempt.max_score) catch { _ => () }
  stmt.bind(index=13, issued_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_cert step: \{@debug.to_string(e)}")
  }
  {
    id,
    cert_code,
    exam_id: exam.id,
    exam_title: exam.title,
    course_id: exam.linked_course_id,
    course_title,
    attempt_id: attempt.id,
    user_id: attempt.user_id,
    holder_name: attempt.user_name,
    cert_title,
    score: attempt.total_score,
    max_score: attempt.max_score,
    status: "valid",
    issued_at,
  }
}

///|
pub fn Store::list_certificates(
  self : Store,
  user_id? : Int32,
) -> Array[CertificateRecord] raise @plugin_kit.ApiFail {
  let sql = match user_id {
    Some(_) =>
      "SELECT id, cert_code, exam_id, exam_title, course_id, course_title, attempt_id, user_id, holder_name, cert_title, score, max_score, status, issued_at FROM certificates WHERE user_id = ?1 ORDER BY issued_at DESC"
    None =>
      "SELECT id, cert_code, exam_id, exam_title, course_id, course_title, attempt_id, user_id, holder_name, cert_title, score, max_score, status, issued_at FROM certificates ORDER BY issued_at DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_certs prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if user_id is Some(uid) {
    stmt.bind(index=1, uid.to_int64()) catch { _ => () }
  }
  let out : Array[CertificateRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_cert_row(stmt))
  }
  out
}

///|
pub fn Store::get_certificate_by_code(
  self : Store,
  code : String,
) -> CertificateRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, cert_code, exam_id, exam_title, course_id, course_title, attempt_id, user_id, holder_name, cert_title, score, max_score, status, issued_at FROM certificates WHERE upper(cert_code) = upper(?1) LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("get_cert_code prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, code.trim().to_owned()) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_cert_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_certificate_by_id(
  self : Store,
  id : String,
) -> CertificateRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, cert_code, exam_id, exam_title, course_id, course_title, attempt_id, user_id, holder_name, cert_title, score, max_score, status, issued_at FROM certificates WHERE id = ?1 LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("get_cert_id prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_cert_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::set_certificate_status(
  self : Store,
  id : String,
  status : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE certificates SET status = ?2 WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("set_cert_status prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, status) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("set_cert_status step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

// ============================================================
// Badge Counters & Analytics Dashboard
// ============================================================

///|
/// Compute menu badge counts for a user:
/// (pending_required_courses, pending_exams, pending_review_for_admin)
pub fn Store::get_user_badge_counts(
  self : Store,
  user_id : Int32,
  is_admin : Bool,
) -> (Int32, Int32, Int32) raise @plugin_kit.ApiFail {
  let courses = self.list_courses(user_id, include_draft=false)
  let mut pending_courses = 0
  for c in courses {
    if c.required && c.required_chapters > 0 && c.my_completed_required < c.required_chapters {
      pending_courses += 1
    }
  }
  let exams = self.list_exams(include_draft=false)
  let mut pending_exams = 0
  for e in exams {
    if e.status != "published" {
      continue
    }
    let my_atts = self.list_user_exam_attempts(e.id, user_id)
    let mut passed_or_review = false
    for a in my_atts {
      if a.passed || a.status == "pending_review" {
        passed_or_review = true
        break
      }
    }
    if !passed_or_review {
      pending_exams += 1
    }
  }
  let pending_reviews = if is_admin {
    let pr = self.list_all_attempts(status_filter="pending_review")
    pr.length()
  } else {
    0
  }
  (pending_courses, pending_exams, pending_reviews)
}

///|
/// Compute global analytics dashboard payload.
pub fn Store::get_analytics(self : Store) -> Json raise @plugin_kit.ApiFail {
  let attempts = self.list_all_attempts()
  let certs = self.list_certificates()
  let courses = self.list_courses(0, include_draft=false)
  let exams = self.list_exams(include_draft=true)

  let mut total_attempts = 0
  let mut graded_attempts = 0
  let mut pending_reviews = 0
  let mut passed_count = 0
  let mut score_sum = 0.0
  let mut b_0_59 = 0
  let mut b_60_69 = 0
  let mut b_70_79 = 0
  let mut b_80_89 = 0
  let mut b_90_100 = 0

  let wrong_counts : Map[String, Int32] = Map([])
  let wrong_meta : Map[String, (String, String, String)] = Map([]) // (stem, category, q_type)
  let exam_stats_map : Map[String, (Int32, Int32, Double)] = Map([]) // (graded, passed, score_sum)

  for a in attempts {
    total_attempts += 1
    if a.status == "pending_review" {
      pending_reviews += 1
    }
    if a.status == "graded" {
      graded_attempts += 1
      let pct = if a.max_score > 0.0 {
        a.total_score * 100.0 / a.max_score
      } else {
        0.0
      }
      score_sum += pct
      if a.passed {
        passed_count += 1
      }
      if pct < 60.0 {
        b_0_59 += 1
      } else if pct < 70.0 {
        b_60_69 += 1
      } else if pct < 80.0 {
        b_70_79 += 1
      } else if pct < 90.0 {
        b_80_89 += 1
      } else {
        b_90_100 += 1
      }

      let prev = exam_stats_map.get(a.exam_id).unwrap_or((0, 0, 0.0))
      exam_stats_map[a.exam_id] = (
        prev.0 + 1,
        prev.1 + (if a.passed { 1 } else { 0 }),
        prev.2 + a.total_score,
      )
    }

    if a.status == "graded" || a.status == "pending_review" {
      for pq in a.paper {
        match a.grading.get(pq.question_id) {
          Some(g) if !g.needs_manual && !g.correct => {
            wrong_counts[pq.question_id] = wrong_counts.get(pq.question_id).unwrap_or(0) + 1
            wrong_meta[pq.question_id] = (pq.stem, pq.category, pq.q_type)
          }
          _ => ()
        }
      }
    }
  }

  let pass_rate = if graded_attempts > 0 {
    passed_count * 100 / graded_attempts
  } else {
    0
  }
  let avg_score = if graded_attempts > 0 {
    round_score(score_sum / graded_attempts.to_double())
  } else {
    0.0
  }

  let mut course_rate_sum = 0
  for c in courses {
    course_rate_sum += c.overall_completion_rate
  }
  let avg_course_completion = if courses.length() > 0 {
    course_rate_sum / courses.length()
  } else {
    0
  }

  // Top frequently missed questions
  let top_wrong_pairs : Array[(String, Int32)] = []
  for qid, cnt in wrong_counts {
    top_wrong_pairs.push((qid, cnt))
  }
  top_wrong_pairs.sort_by((a, b) => b.1.compare(a.1))
  let top_wrong_json : Array[Json] = []
  let max_top = if top_wrong_pairs.length() > 8 { 8 } else { top_wrong_pairs.length() }
  for i in 0..<max_top {
    let (qid, cnt) = top_wrong_pairs[i]
    let meta = wrong_meta.get(qid).unwrap_or(("", "", "single"))
    let item : Map[String, Json] = Map([])
    item["questionId"] = Json::string(qid)
    item["stem"] = Json::string(meta.0)
    item["category"] = Json::string(meta.1)
    item["qType"] = Json::string(meta.2)
    item["wrongCount"] = Json::number(cnt.to_double())
    top_wrong_json.push(Json::object(item))
  }

  // Per-exam breakdown
  let exam_breakdown : Array[Json] = []
  for ex in exams {
    let st = exam_stats_map.get(ex.id).unwrap_or((0, 0, 0.0))
    let obj : Map[String, Json] = Map([])
    obj["examId"] = Json::string(ex.id)
    obj["title"] = Json::string(ex.title)
    obj["gradedCount"] = Json::number(st.0.to_double())
    obj["passedCount"] = Json::number(st.1.to_double())
    obj["passRate"] = Json::number(
      (if st.0 > 0 { st.1 * 100 / st.0 } else { 0 }).to_double(),
    )
    obj["avgScore"] = Json::number(
      if st.0 > 0 { round_score(st.2 / st.0.to_double()) } else { 0.0 },
    )
    obj["totalScore"] = Json::number(ex.total_score)
    exam_breakdown.push(Json::object(obj))
  }

  // Distribution array
  let dist_items : Array[(String, Int32)] = [
    ("0-59", b_0_59),
    ("60-69", b_60_69),
    ("70-79", b_70_79),
    ("80-89", b_80_89),
    ("90-100", b_90_100),
  ]
  let dist_json : Array[Json] = []
  for d in dist_items {
    let o : Map[String, Json] = Map([])
    o["bucket"] = Json::string(d.0)
    o["count"] = Json::number(d.1.to_double())
    dist_json.push(Json::object(o))
  }

  // Lightweight attempt rows for Excel export Sheet 1
  let export_attempts : Array[Json] = []
  for a in attempts {
    let o : Map[String, Json] = Map([])
    o["id"] = Json::string(a.id)
    o["examId"] = Json::string(a.exam_id)
    o["examTitle"] = Json::string(a.exam_title)
    o["userId"] = Json::number(a.user_id.to_double())
    o["userName"] = Json::string(a.user_name)
    o["status"] = Json::string(a.status)
    o["objectiveScore"] = Json::number(a.objective_score)
    o["subjectiveScore"] = Json::number(a.subjective_score)
    o["totalScore"] = Json::number(a.total_score)
    o["maxScore"] = Json::number(a.max_score)
    o["passed"] = Json::boolean(a.passed)
    o["tabSwitches"] = Json::number(a.tab_switches.to_double())
    o["forceSubmitted"] = Json::boolean(a.force_submitted)
    o["certCode"] = Json::string(a.cert_code)
    o["submittedAt"] = match a.submitted_at {
      Some(ts) => Json::string(@plugin_kit.format_iso_ms(ts))
      None => Json::string("")
    }
    export_attempts.push(Json::object(o))
  }

  let summary : Map[String, Json] = Map([])
  summary["totalAttempts"] = Json::number(total_attempts.to_double())
  summary["gradedAttempts"] = Json::number(graded_attempts.to_double())
  summary["pendingReviews"] = Json::number(pending_reviews.to_double())
  summary["passRate"] = Json::number(pass_rate.to_double())
  summary["avgScore"] = Json::number(avg_score)
  summary["totalCerts"] = Json::number(certs.length().to_double())
  summary["avgCourseCompletionRate"] = Json::number(
    avg_course_completion.to_double(),
  )
  summary["totalCourses"] = Json::number(courses.length().to_double())
  summary["totalExams"] = Json::number(exams.length().to_double())

  let root : Map[String, Json] = Map([])
  root["summary"] = Json::object(summary)
  root["scoreDistribution"] = Json::array(dist_json)
  root["topWrongQuestions"] = Json::array(top_wrong_json)
  root["examBreakdown"] = Json::array(exam_breakdown)
  root["attempts"] = Json::array(export_attempts)
  root["certificates"] = Json::array(certs.map(c => c.to_json()))
  Json::object(root)
}

// ============================================================
// Federated Unified Search Queries (Contract §1.5)
// ============================================================

///|
pub fn Store::list_unified_search_courses(
  self : Store,
  include_draft~ : Bool = false,
) -> Array[UnifiedSearchCourseRow] raise @plugin_kit.ApiFail {
  let sql =
    #|SELECT
    #|  c.id,
    #|  c.title,
    #|  c.description,
    #|  c.category,
    #|  c.required,
    #|  c.estimated_minutes,
    #|  c.linked_exam_id,
    #|  COALESCE(e.title, ''),
    #|  c.status,
    #|  c.created_by_name,
    #|  c.updated_at,
    #|  COALESCE((SELECT GROUP_CONCAT(ch.title, ' ') FROM course_chapters ch WHERE ch.course_id = c.id), ''),
    #|  (SELECT COUNT(*) FROM course_chapters ch WHERE ch.course_id = c.id)
    #|FROM courses c
    #|LEFT JOIN exams e ON e.id = c.linked_exam_id AND (?1 = 1 OR e.status IN ('published', 'closed'))
    #|WHERE (?1 = 1 OR c.status = 'published')
    #|ORDER BY c.updated_at DESC
  let stmt = self.conn.prepare(sql) catch {
    e =>
      raise @plugin_kit.Internal(
        "list_unified_search_courses prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, if include_draft { 1L } else { 0L }) catch { _ => () }
  let out : Array[UnifiedSearchCourseRow] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: stmt.column(index=0) catch { _ => "" },
      title: stmt.column(index=1) catch { _ => "" },
      description: stmt.column(index=2) catch { _ => "" },
      category: stmt.column(index=3) catch { _ => "通用培训" },
      required: (stmt.column(index=4) catch { _ => 1L }) != 0L,
      estimated_minutes: (stmt.column(index=5) catch { _ => 30L }).to_int(),
      linked_exam_id: stmt.column(index=6) catch { _ => "" },
      linked_exam_title: stmt.column(index=7) catch { _ => "" },
      status: stmt.column(index=8) catch { _ => "published" },
      created_by_name: stmt.column(index=9) catch { _ => "" },
      updated_at: stmt.column(index=10) catch { _ => 0L },
      chapter_titles: stmt.column(index=11) catch { _ => "" },
      chapter_count: (stmt.column(index=12) catch { _ => 0L }).to_int(),
    })
  }
  out
}

///|
pub fn Store::list_unified_search_exams(
  self : Store,
  include_draft~ : Bool = false,
) -> Array[UnifiedSearchExamRow] raise @plugin_kit.ApiFail {
  let sql =
    #|SELECT
    #|  e.id,
    #|  e.title,
    #|  e.description,
    #|  e.category,
    #|  e.mode,
    #|  e.duration_minutes,
    #|  e.pass_score,
    #|  e.total_score,
    #|  e.linked_course_id,
    #|  COALESCE(c.title, ''),
    #|  e.cert_enabled,
    #|  e.cert_title,
    #|  e.status,
    #|  e.created_by_name,
    #|  e.updated_at
    #|FROM exams e
    #|LEFT JOIN courses c ON c.id = e.linked_course_id AND (?1 = 1 OR c.status = 'published')
    #|WHERE (?1 = 1 OR e.status IN ('published', 'closed'))
    #|ORDER BY e.updated_at DESC
  let stmt = self.conn.prepare(sql) catch {
    e =>
      raise @plugin_kit.Internal(
        "list_unified_search_exams prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, if include_draft { 1L } else { 0L }) catch { _ => () }
  let out : Array[UnifiedSearchExamRow] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: stmt.column(index=0) catch { _ => "" },
      title: stmt.column(index=1) catch { _ => "" },
      description: stmt.column(index=2) catch { _ => "" },
      category: stmt.column(index=3) catch { _ => "企业认证" },
      mode: stmt.column(index=4) catch { _ => "fixed" },
      duration_minutes: (stmt.column(index=5) catch { _ => 30L }).to_int(),
      pass_score: stmt.column(index=6) catch { _ => 60.0 },
      total_score: stmt.column(index=7) catch { _ => 100.0 },
      linked_course_id: stmt.column(index=8) catch { _ => "" },
      linked_course_title: stmt.column(index=9) catch { _ => "" },
      cert_enabled: (stmt.column(index=10) catch { _ => 1L }) != 0L,
      cert_title: stmt.column(index=11) catch { _ => "" },
      status: stmt.column(index=12) catch { _ => "published" },
      created_by_name: stmt.column(index=13) catch { _ => "" },
      updated_at: stmt.column(index=14) catch { _ => 0L },
    })
  }
  out
}
