///|
/// SQLite WAL persistence layer for DooTask Recruiting.
pub struct Store {
  conn : @sqlite3.Connection
  uploads_dir : String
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
        raise @plugin_kit.Internal(
          "SQL prepare failed: \{@debug.to_string(e)}",
        )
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
            raise @plugin_kit.Internal(
              "SQL exec failed: \{@debug.to_string(e)}",
            )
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
fn col_opt_i32(stmt : @sqlite3.Statement, index : Int32) -> Int32? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(n) => Some(n.to_int())
    _ => None
  }
}

///|
fn col_opt_str(stmt : @sqlite3.Statement, index : Int32) -> String? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Text(s) => Some(s)
    _ => None
  }
}

///|
fn bind_opt_i32(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : Int32?,
) -> Unit raise @sqlite3.SqliteError {
  match val {
    Some(n) => stmt.bind(index~, @sqlite3.Integer(n.to_int64()))
    None => stmt.bind(index~, @sqlite3.Null)
  }
}

///|
fn bind_opt_str(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : String?,
) -> Unit raise @sqlite3.SqliteError {
  match val {
    Some(s) => stmt.bind(index~, @sqlite3.Text(s))
    None => stmt.bind(index~, @sqlite3.Null)
  }
}

///|
/// Open SQLite database at `db_path`, configure WAL + PRAGMAs, run idempotent schema & optional seed.
pub fn Store::open(
  db_path : String,
  uploads_dir~ : String = "/app/data/uploads",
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
  let store : Store = { conn, uploads_dir }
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
    e =>
      raise @plugin_kit.Internal(
        "journal_mode prepare: \{@debug.to_string(e)}",
      )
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
pub fn Store::random_hex_sync(
  self : Store,
  num_bytes : Int32,
) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT lower(hex(randomblob(?1)))") catch {
    e =>
      raise @plugin_kit.Internal("random_hex prepare: \{@debug.to_string(e)}")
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
    #|CREATE TABLE IF NOT EXISTS jobs (
    #|  id TEXT PRIMARY KEY,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  department_id INTEGER,
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  location TEXT NOT NULL DEFAULT '',
    #|  salary_range TEXT NOT NULL DEFAULT '',
    #|  employment_type TEXT NOT NULL DEFAULT 'full_time',
    #|  headcount INTEGER NOT NULL DEFAULT 1,
    #|  description_md TEXT NOT NULL DEFAULT '',
    #|  owner_id INTEGER NOT NULL DEFAULT 1,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  interviewer_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  interviewers_json TEXT NOT NULL DEFAULT '[]',
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  public_enabled INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, updated_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_jobs_slug ON jobs(slug);
    #|
    #|CREATE TABLE IF NOT EXISTS candidates (
    #|  id TEXT PRIMARY KEY,
    #|  application_code TEXT NOT NULL UNIQUE,
    #|  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    #|  name TEXT NOT NULL,
    #|  phone TEXT NOT NULL DEFAULT '',
    #|  email TEXT NOT NULL DEFAULT '',
    #|  expected_salary TEXT NOT NULL DEFAULT '',
    #|  source TEXT NOT NULL DEFAULT 'portal',
    #|  intro TEXT NOT NULL DEFAULT '',
    #|  stage TEXT NOT NULL DEFAULT 'new',
    #|  reject_reason TEXT NOT NULL DEFAULT '',
    #|  resume_file_id TEXT,
    #|  resume_file_name TEXT NOT NULL DEFAULT '',
    #|  resume_file_size INTEGER NOT NULL DEFAULT 0,
    #|  resume_mime_type TEXT NOT NULL DEFAULT '',
    #|  owner_id INTEGER NOT NULL DEFAULT 1,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_candidates_job_stage ON candidates(job_id, stage);
    #|CREATE INDEX IF NOT EXISTS idx_candidates_stage ON candidates(stage, updated_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS interviews (
    #|  id TEXT PRIMARY KEY,
    #|  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    #|  job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    #|  round_name TEXT NOT NULL DEFAULT '一面',
    #|  scheduled_at TEXT NOT NULL,
    #|  location_or_link TEXT NOT NULL DEFAULT '',
    #|  interviewer_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  interviewers_json TEXT NOT NULL DEFAULT '[]',
    #|  status TEXT NOT NULL DEFAULT 'scheduled',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_interviews_candidate ON interviews(candidate_id, scheduled_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_interviews_scheduled ON interviews(status, scheduled_at ASC);
    #|
    #|CREATE TABLE IF NOT EXISTS evaluations (
    #|  id TEXT PRIMARY KEY,
    #|  interview_id TEXT REFERENCES interviews(id) ON DELETE SET NULL,
    #|  candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
    #|  reviewer_id INTEGER NOT NULL,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  reviewer_avatar TEXT NOT NULL DEFAULT '',
    #|  score_skill INTEGER NOT NULL DEFAULT 4,
    #|  score_communication INTEGER NOT NULL DEFAULT 4,
    #|  score_culture INTEGER NOT NULL DEFAULT 4,
    #|  recommendation TEXT NOT NULL DEFAULT 'recommend',
    #|  comment TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_evaluations_candidate ON evaluations(candidate_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS uploaded_files (
    #|  id TEXT PRIMARY KEY,
    #|  candidate_id TEXT,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
pub fn Store::count_jobs(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM jobs") catch {
    e => raise @plugin_kit.Internal("count_jobs: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_jobs step: \{@debug.to_string(e)}")
  }
  if has {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c.to_int()
  } else {
    0
  }
}

///|
fn Store::insert_job_row(
  self : Store,
  id : String,
  slug : String,
  title : String,
  department_id : Int32?,
  department_name : String,
  location : String,
  salary_range : String,
  employment_type : String,
  headcount : Int32,
  description_md : String,
  owner_id : Int32,
  owner_name : String,
  owner_avatar : String,
  interviewer_ids_json : String,
  interviewers_json : String,
  status : String,
  public_enabled : Bool,
  created_by : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO jobs (id, slug, title, department_id, department_name, location, salary_range, employment_type, headcount, description_md, owner_id, owner_name, owner_avatar, interviewer_ids_json, interviewers_json, status, public_enabled, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_job prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    stmt.bind(index=2, slug)
    stmt.bind(index=3, title)
    bind_opt_i32(stmt, 4, department_id)
    stmt.bind(index=5, department_name)
    stmt.bind(index=6, location)
    stmt.bind(index=7, salary_range)
    stmt.bind(index=8, employment_type)
    stmt.bind(index=9, headcount.to_int64())
    stmt.bind(index=10, description_md)
    stmt.bind(index=11, owner_id.to_int64())
    stmt.bind(index=12, owner_name)
    stmt.bind(index=13, owner_avatar)
    stmt.bind(index=14, interviewer_ids_json)
    stmt.bind(index=15, interviewers_json)
    stmt.bind(index=16, status)
    stmt.bind(index=17, if public_enabled { 1L } else { 0L })
    stmt.bind(index=18, created_by.to_int64())
    stmt.bind(index=19, created_at)
    stmt.bind(index=20, updated_at)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("insert_job exec: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_candidate_row(
  self : Store,
  id : String,
  application_code : String,
  job_id : String,
  name : String,
  phone : String,
  email : String,
  expected_salary : String,
  source : String,
  intro : String,
  stage : String,
  reject_reason : String,
  resume_file_id : String?,
  resume_file_name : String,
  resume_file_size : Int32,
  resume_mime_type : String,
  owner_id : Int32,
  owner_name : String,
  owner_avatar : String,
  notes : String,
  created_by : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO candidates (id, application_code, job_id, name, phone, email, expected_salary, source, intro, stage, reject_reason, resume_file_id, resume_file_name, resume_file_size, resume_mime_type, owner_id, owner_name, owner_avatar, notes, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22)",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_candidate prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    stmt.bind(index=2, application_code)
    stmt.bind(index=3, job_id)
    stmt.bind(index=4, name)
    stmt.bind(index=5, phone)
    stmt.bind(index=6, email)
    stmt.bind(index=7, expected_salary)
    stmt.bind(index=8, source)
    stmt.bind(index=9, intro)
    stmt.bind(index=10, stage)
    stmt.bind(index=11, reject_reason)
    bind_opt_str(stmt, 12, resume_file_id)
    stmt.bind(index=13, resume_file_name)
    stmt.bind(index=14, resume_file_size.to_int64())
    stmt.bind(index=15, resume_mime_type)
    stmt.bind(index=16, owner_id.to_int64())
    stmt.bind(index=17, owner_name)
    stmt.bind(index=18, owner_avatar)
    stmt.bind(index=19, notes)
    stmt.bind(index=20, created_by.to_int64())
    stmt.bind(index=21, created_at)
    stmt.bind(index=22, updated_at)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_candidate exec: \{@debug.to_string(e)}",
      )
  }
}

///|
fn Store::insert_interview_row(
  self : Store,
  id : String,
  candidate_id : String,
  job_id : String,
  round_name : String,
  scheduled_at : String,
  location_or_link : String,
  interviewer_ids_json : String,
  interviewers_json : String,
  status : String,
  notes : String,
  created_by : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO interviews (id, candidate_id, job_id, round_name, scheduled_at, location_or_link, interviewer_ids_json, interviewers_json, status, notes, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_interview prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    stmt.bind(index=2, candidate_id)
    stmt.bind(index=3, job_id)
    stmt.bind(index=4, round_name)
    stmt.bind(index=5, scheduled_at)
    stmt.bind(index=6, location_or_link)
    stmt.bind(index=7, interviewer_ids_json)
    stmt.bind(index=8, interviewers_json)
    stmt.bind(index=9, status)
    stmt.bind(index=10, notes)
    stmt.bind(index=11, created_by.to_int64())
    stmt.bind(index=12, created_at)
    stmt.bind(index=13, updated_at)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_interview exec: \{@debug.to_string(e)}",
      )
  }
}

///|
fn Store::insert_evaluation_row(
  self : Store,
  id : String,
  interview_id : String?,
  candidate_id : String,
  reviewer_id : Int32,
  reviewer_name : String,
  reviewer_avatar : String,
  score_skill : Int32,
  score_communication : Int32,
  score_culture : Int32,
  recommendation : String,
  comment : String,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO evaluations (id, interview_id, candidate_id, reviewer_id, reviewer_name, reviewer_avatar, score_skill, score_communication, score_culture, recommendation, comment, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_evaluation prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    bind_opt_str(stmt, 2, interview_id)
    stmt.bind(index=3, candidate_id)
    stmt.bind(index=4, reviewer_id.to_int64())
    stmt.bind(index=5, reviewer_name)
    stmt.bind(index=6, reviewer_avatar)
    stmt.bind(index=7, score_skill.to_int64())
    stmt.bind(index=8, score_communication.to_int64())
    stmt.bind(index=9, score_culture.to_int64())
    stmt.bind(index=10, recommendation)
    stmt.bind(index=11, comment)
    stmt.bind(index=12, created_at)
    stmt.bind(index=13, updated_at)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_evaluation exec: \{@debug.to_string(e)}",
      )
  }
}

///|
pub fn Store::insert_uploaded_file(
  self : Store,
  id : String,
  candidate_id : String?,
  original_name : String,
  stored_name : String,
  mime_type : String,
  size : Int32,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO uploaded_files (id, candidate_id, original_name, stored_name, mime_type, size, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_uploaded_file prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    bind_opt_str(stmt, 2, candidate_id)
    stmt.bind(index=3, original_name)
    stmt.bind(index=4, stored_name)
    stmt.bind(index=5, mime_type)
    stmt.bind(index=6, size.to_int64())
    stmt.bind(index=7, created_at)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_uploaded_file exec: \{@debug.to_string(e)}",
      )
  }
}

///|
fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR REPLACE INTO sys_settings (key, value) VALUES (?1, ?2)",
  ) catch {
    e =>
      raise @plugin_kit.Internal("set_setting prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, key)
    stmt.bind(index=2, value)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("set_setting exec: \{@debug.to_string(e)}")
  }
}

///|
fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT value FROM sys_settings WHERE key = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal("get_setting prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch {
    e => raise @plugin_kit.Internal("get_setting bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_setting step: \{@debug.to_string(e)}")
  }
  if has {
    Some(stmt.column(index=0) catch { _ => "" })
  } else {
    None
  }
}

///|
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_jobs() > 0 {
    return
  }
  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let dt = @plugin_kit.unix_ms_to_datetime(now_ms + 8L * 3_600_000L)
  let year = dt.year.to_string()

  let pdf1 = build_sample_pdf_bytes(
    "Lin Chen - Senior Full-Stack Engineer Resume",
    "React 19 / TypeScript / Node.js / Go / Distributed Systems - 7 Years Experience",
  )
  let pdf2 = build_sample_pdf_bytes(
    "Zhou Sihan - Product Manager Resume",
    "Enterprise SaaS / Collaboration Tools / B2B Growth - 6 Years Experience",
  )

  self.with_immediate_tx(() => {
    if self.count_jobs() > 0 {
      return
    }

    let iv_tech = Json::array([
      UserLite::{
        userid: 1,
        nickname: "陈志远（技术招聘）",
        email: "",
        avatar: "",
      }.to_json(),
    ]).stringify()
    let iv_hr = Json::array([
      UserLite::{
        userid: 1,
        nickname: "林语桐（HRBP）",
        email: "",
        avatar: "",
      }.to_json(),
    ]).stringify()

    let desc1 = [
      "### 岗位职责",
      "- 负责企业协作平台核心应用与工作台架构设计与研发落地；",
      "- 主导 React / TypeScript 前端体验优化与后端微服务性能治理；",
      "- 推动工程质量、自动化测试与 DevOps 交付效率持续提升。",
      "",
      "### 任职要求",
      "- 5 年以上全栈开发经验，精通 **React 19 / TypeScript / Tailwind CSS** 与后端工程实践；",
      "- 熟悉关系型数据库设计、容器化部署与 Web 安全（XSS / CSRF / 权限隔离）；",
      "- 具备良好的架构抽象能力与跨团队协作意识，有开源或 SaaS 协作产品经验加分。",
    ].join("\n")

    let desc2 = [
      "### 岗位职责",
      "- 负责企业效率套件（项目协作、OKR、招聘与流程自动化）的产品规划与迭代；",
      "- 深入一线客户场景，完成需求调研、PRD 撰写与交互原型评审；",
      "- 建立核心业务指标体系，持续跟踪功能采用率与客户留存。",
      "",
      "### 任职要求",
      "- 3 年以上 B2B SaaS 或协同办公类产品经理经验；",
      "- 对交互细节与信息架构有高要求，能高效协同设计与研发团队交付高质量版本；",
      "- 具备清晰的数据分析与商业化落地思维。",
    ].join("\n")

    let desc3 = [
      "### 岗位职责",
      "- 负责中大型企业客户的上线实施、关键人培训与年度续费推进；",
      "- 梳理客户行业最佳实践，协助产品团队沉淀高频反馈与升级方案；",
      "- 协同销售团队发掘增购与跨部门扩展机会，达成高净留存率（NDR）。",
      "",
      "### 任职要求",
      "- 3 年以上企服 SaaS 客户成功或项目交付经验；",
      "- 具备出色的方案宣讲、沟通协调与风险预警能力；",
      "- 熟悉协同办公、项目管理或 HR SaaS 生态者优先。",
    ].join("\n")

    // 3 open jobs
    self.insert_job_row(
      "job_demo_001",
      "senior-fullstack-engineer",
      "高级全栈工程师",
      Some(10),
      "研发中心",
      "上海 / 远程混合",
      "30K-48K · 15薪",
      "full_time",
      2,
      desc1,
      1,
      "陈志远（技术招聘）",
      "",
      "[1]",
      iv_tech,
      "open",
      true,
      1,
      format_iso_offset_days(now_ms, -14),
      now_iso,
    )
    self.insert_job_row(
      "job_demo_002",
      "product-manager",
      "产品经理",
      Some(20),
      "产品与设计部",
      "北京 / 上海",
      "25K-38K · 14薪",
      "full_time",
      1,
      desc2,
      1,
      "林语桐（HRBP）",
      "",
      "[1]",
      iv_hr,
      "open",
      true,
      1,
      format_iso_offset_days(now_ms, -12),
      now_iso,
    )
    self.insert_job_row(
      "job_demo_003",
      "customer-success-manager",
      "客户成功经理",
      Some(30),
      "商业化与增长部",
      "深圳",
      "18K-28K + 绩效奖金",
      "full_time",
      2,
      desc3,
      1,
      "林语桐（HRBP）",
      "",
      "[1]",
      iv_hr,
      "open",
      true,
      1,
      format_iso_offset_days(now_ms, -9),
      now_iso,
    )

    // 2 sample resume records
    self.insert_uploaded_file(
      "upl_demo_resume_001",
      Some("cnd_demo_001"),
      "林晨-高级全栈工程师简历.pdf",
      "upl_demo_resume_001.pdf",
      "application/pdf",
      pdf1.length(),
      format_iso_offset_days(now_ms, -1),
    )
    self.insert_uploaded_file(
      "upl_demo_resume_002",
      Some("cnd_demo_003"),
      "周思涵-产品经理作品集与简历.pdf",
      "upl_demo_resume_002.pdf",
      "application/pdf",
      pdf2.length(),
      format_iso_offset_days(now_ms, -4),
    )

    // 6 cross-stage candidates
    self.insert_candidate_row(
      "cnd_demo_001",
      "RC-\{year}0001",
      "job_demo_001",
      "林晨",
      "138-1024-5678",
      "linchen.dev@example.com",
      "38K",
      "portal",
      "7 年全栈研发经验，曾主导千人级协作文档与低代码表单平台前端及 BFF 架构升级，熟悉 React 19、TypeScript、Node.js 与 SQLite/PostgreSQL 性能调优。",
      "new",
      "",
      Some("upl_demo_resume_001"),
      "林晨-高级全栈工程师简历.pdf",
      pdf1.length(),
      "application/pdf",
      1,
      "陈志远（技术招聘）",
      "",
      "官网门户自主投递，技术栈与岗位高度契合，建议优先安排初筛。",
      0,
      format_iso_offset_days(now_ms, -1, hour=11, minute=20),
      format_iso_offset_days(now_ms, -1, hour=11, minute=20),
    )
    self.insert_candidate_row(
      "cnd_demo_002",
      "RC-\{year}0002",
      "job_demo_003",
      "沈佳宁",
      "139-2208-3341",
      "shenjianing@example.com",
      "22K",
      "referral",
      "4 年企服 SaaS 客户成功经验，独立负责 60+ 中大型制造与互联网客户年度续费，平均 NDR 118%。",
      "screening",
      "",
      None,
      "",
      0,
      "",
      1,
      "林语桐（HRBP）",
      "",
      "内部同事推荐，已通过简历初筛，待敲定一面时间。",
      1,
      format_iso_offset_days(now_ms, -3, hour=15, minute=0),
      format_iso_offset_days(now_ms, -2, hour=10, minute=0),
    )
    self.insert_candidate_row(
      "cnd_demo_003",
      "RC-\{year}0003",
      "job_demo_002",
      "周思涵",
      "136-8890-4521",
      "zhousihan.pm@example.com",
      "32K",
      "portal",
      "6 年企业协作与审批流 SaaS 产品经理，主导 0-1 搭建多端插件开放生态与自动化工作流模块，对 B 端体验一致性有深度沉淀。",
      "interview_1",
      "",
      Some("upl_demo_resume_002"),
      "周思涵-产品经理作品集与简历.pdf",
      pdf2.length(),
      "application/pdf",
      1,
      "林语桐（HRBP）",
      "",
      "作品集逻辑清晰，已安排本周业务一面。",
      0,
      format_iso_offset_days(now_ms, -5, hour=9, minute=30),
      format_iso_offset_days(now_ms, -1, hour=16, minute=10),
    )
    self.insert_candidate_row(
      "cnd_demo_004",
      "RC-\{year}0004",
      "job_demo_001",
      "陆明轩",
      "137-6612-9087",
      "lumingxuan@example.com",
      "42K",
      "direct",
      "8 年全栈与架构经验，擅长高并发即时通讯、Electron 桌面端与微服务治理，带过 6 人前端小组。",
      "interview_2",
      "",
      None,
      "",
      0,
      "",
      1,
      "陈志远（技术招聘）",
      "",
      "一面算法与系统设计表现优秀，已推进至技术复试。",
      1,
      format_iso_offset_days(now_ms, -7, hour=14, minute=0),
      format_iso_offset_days(now_ms, -1, hour=18, minute=0),
    )
    self.insert_candidate_row(
      "cnd_demo_005",
      "RC-\{year}0005",
      "job_demo_003",
      "许知夏",
      "158-0091-7762",
      "xuzhixia@example.com",
      "25K",
      "agency",
      "5 年企业数字化项目交付与大客户成功负责人，具备强数据分析和跨部门推动力。",
      "offer",
      "",
      None,
      "",
      0,
      "",
      1,
      "林语桐（HRBP）",
      "",
      "三轮面试全票通过，已发送正式 Offer，预计下周确认入职日期。",
      1,
      format_iso_offset_days(now_ms, -10, hour=10, minute=0),
      format_iso_offset_days(now_ms, -1, hour=11, minute=0),
    )
    self.insert_candidate_row(
      "cnd_demo_006",
      "RC-\{year}0006",
      "job_demo_001",
      "顾承泽",
      "186-2103-4490",
      "guchengze@example.com",
      "36K",
      "referral",
      "6 年 React + Node.js 工程专家，开源社区活跃贡献者，擅长模块化架构与设计系统建设。",
      "hired",
      "",
      None,
      "",
      0,
      "",
      1,
      "陈志远（技术招聘）",
      "",
      "已完成入职报到，分配至核心协作研发团队。",
      1,
      format_iso_offset_days(now_ms, -13, hour=16, minute=30),
      format_iso_offset_days(now_ms, -2, hour=9, minute=0),
    )

    // 4 sample interviews
    self.insert_interview_row(
      "itv_demo_001",
      "cnd_demo_003",
      "job_demo_002",
      "产品一面",
      format_local_datetime_offset_days(now_ms, 1, hour=14, minute=30),
      "https://meet.example.com/pm-round1",
      "[1]",
      iv_hr,
      "scheduled",
      "重点考察 B 端复杂表单与跨端产品抽象能力",
      1,
      format_iso_offset_days(now_ms, -1, hour=16, minute=15),
      format_iso_offset_days(now_ms, -1, hour=16, minute=15),
    )
    self.insert_interview_row(
      "itv_demo_002",
      "cnd_demo_004",
      "job_demo_001",
      "技术一面",
      format_local_datetime_offset_days(now_ms, -3, hour=15, minute=0),
      "上海总部 3F 会议室 B",
      "[1]",
      iv_tech,
      "completed",
      "架构设计与 React 性能深度访谈",
      1,
      format_iso_offset_days(now_ms, -5, hour=10, minute=0),
      format_iso_offset_days(now_ms, -3, hour=17, minute=0),
    )
    self.insert_interview_row(
      "itv_demo_003",
      "cnd_demo_004",
      "job_demo_001",
      "技术复试",
      format_local_datetime_offset_days(now_ms, 0, hour=16, minute=0),
      "https://meet.example.com/tech-round2",
      "[1]",
      iv_tech,
      "scheduled",
      "系统稳定性、安全边界与团队协作深度评估",
      1,
      format_iso_offset_days(now_ms, -1, hour=18, minute=5),
      format_iso_offset_days(now_ms, -1, hour=18, minute=5),
    )
    self.insert_interview_row(
      "itv_demo_004",
      "cnd_demo_005",
      "job_demo_003",
      "业务终面",
      format_local_datetime_offset_days(now_ms, -4, hour=10, minute=30),
      "深圳南山会议室 201",
      "[1]",
      iv_hr,
      "completed",
      "客户成功案例复盘与续费策略演练",
      1,
      format_iso_offset_days(now_ms, -6, hour=11, minute=0),
      format_iso_offset_days(now_ms, -4, hour=12, minute=0),
    )

    // 3 sample structured evaluations
    self.insert_evaluation_row(
      "evl_demo_001",
      Some("itv_demo_002"),
      "cnd_demo_004",
      1,
      "陈志远（技术招聘）",
      "",
      5,
      4,
      5,
      "strong_yes",
      "工程基础非常扎实，对前后端边界、缓存一致性与安全防护都有一线实战思考，手写状态机与并发控制题一次通过，强烈推荐进入复试。",
      format_iso_offset_days(now_ms, -3, hour=17, minute=15),
      format_iso_offset_days(now_ms, -3, hour=17, minute=15),
    )
    self.insert_evaluation_row(
      "evl_demo_002",
      Some("itv_demo_004"),
      "cnd_demo_005",
      1,
      "林语桐（HRBP）",
      "",
      5,
      5,
      4,
      "strong_yes",
      "沟通极具亲和力且数据意识强，能把客户健康度模型讲得很透彻，建议直接进入发 Offer 环节。",
      format_iso_offset_days(now_ms, -4, hour=12, minute=30),
      format_iso_offset_days(now_ms, -4, hour=12, minute=30),
    )
    self.insert_evaluation_row(
      "evl_demo_003",
      None,
      "cnd_demo_006",
      1,
      "陈志远（技术招聘）",
      "",
      5,
      5,
      5,
      "strong_yes",
      "全栈综合能力均衡，组件抽象与工程洁癖非常契合团队文化，最终顺利录用入职。",
      format_iso_offset_days(now_ms, -10, hour=17, minute=0),
      format_iso_offset_days(now_ms, -10, hour=17, minute=0),
    )

    self.set_setting("app_code_seq_\{year}", "6")
  })
}

///|
/// Ensure seeded sample PDF files exist on disk if the seeded records are in the DB.
pub async fn Store::ensure_seed_resume_files(self : Store) -> Unit noraise {
  @fs.mkdir(
    self.uploads_dir,
    permission=0o755,
    recursive=true,
    allow_exist=true,
  ) catch {
    _ => return
  }
  let p1 = "\{self.uploads_dir}/upl_demo_resume_001.pdf"
  let exists1 = @fs.exists(p1) catch { _ => false }
  if !exists1 {
    if (self.get_uploaded_file_record("upl_demo_resume_001") catch {
        _ => None
      }) is Some(_) {
      let pdf1 = build_sample_pdf_bytes(
        "Lin Chen - Senior Full-Stack Engineer Resume",
        "React 19 / TypeScript / Node.js / Go / Distributed Systems - 7 Years Experience",
      )
      @fs.write_file(p1, pdf1) catch { _ => () }
    }
  }
  let p2 = "\{self.uploads_dir}/upl_demo_resume_002.pdf"
  let exists2 = @fs.exists(p2) catch { _ => false }
  if !exists2 {
    if (self.get_uploaded_file_record("upl_demo_resume_002") catch {
        _ => None
      }) is Some(_) {
      let pdf2 = build_sample_pdf_bytes(
        "Zhou Sihan - Product Manager Resume",
        "Enterprise SaaS / Collaboration Tools / B2B Growth - 6 Years Experience",
      )
      @fs.write_file(p2, pdf2) catch { _ => () }
    }
  }
}

// ---- Uploaded file storage ----

///|
pub fn Store::get_uploaded_file_record(
  self : Store,
  id : String,
) -> UploadedFileRecord? raise @plugin_kit.ApiFail {
  if !is_valid_file_id(id) {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT id, candidate_id, original_name, stored_name, mime_type, size, created_at FROM uploaded_files WHERE id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_uploaded_file_record prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_uploaded_file_record bind: \{@debug.to_string(e)}",
      )
  }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "get_uploaded_file_record step: \{@debug.to_string(e)}",
      )
  }
  if !has {
    return None
  }
  let sz : Int64 = stmt.column(index=5) catch { _ => 0L }
  Some({
    id: stmt.column(index=0) catch { _ => "" },
    candidate_id: col_opt_str(stmt, 1),
    original_name: stmt.column(index=2) catch { _ => "" },
    stored_name: stmt.column(index=3) catch { _ => "" },
    mime_type: stmt.column(index=4) catch { _ => "" },
    size: sz.to_int(),
    created_at: stmt.column(index=6) catch { _ => "" },
  })
}

///|
pub fn Store::resolve_upload_path(
  self : Store,
  record : UploadedFileRecord,
) -> String? {
  let name = record.stored_name.trim().to_owned()
  if name == "" ||
    name.contains("/") ||
    name.contains("\\") ||
    name.contains("..") {
    return None
  }
  Some("\{self.uploads_dir}/\{name}")
}

///|
pub async fn Store::save_resume_bytes(
  self : Store,
  filename : String,
  content_type : String,
  data : Bytes,
  candidate_id~ : String? = None,
) -> UploadedFileRecord raise @plugin_kit.ApiFail {
  if data.length() <= 0 {
    raise @plugin_kit.BadRequest("INVALID_RESUME", "简历文件内容为空")
  }
  if data.length() > MAX_RESUME_BYTES {
    raise @plugin_kit.BadRequest("INVALID_RESUME", "简历文件不能超过 10MB")
  }
  let validated = match
    @plugin_kit.validate_upload(
      filename,
      content_type,
      data,
      allowed_exts=[".pdf", ".doc", ".docx"],
      max_bytes=MAX_RESUME_BYTES,
    ) {
    Ok(v) => v
    Err(e) => raise @plugin_kit.BadRequest("INVALID_RESUME", @plugin_kit.api_fail_message(e))
  }
  let canonical_mime = resolve_canonical_resume_mime(validated.ext)
  let id = "upl_\{self.random_hex_sync(10)}"
  let stored_name = "\{id}\{validated.ext}"
  @fs.mkdir(
    self.uploads_dir,
    permission=0o755,
    recursive=true,
    allow_exist=true,
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to create uploads directory: \{e}",
      )
  }
  let full_path = "\{self.uploads_dir}/\{stored_name}"
  @fs.write_file(full_path, data) catch {
    e => raise @plugin_kit.Internal("Failed to save resume file: \{e}")
  }
  let now = @plugin_kit.now_iso()
  self.insert_uploaded_file(
    id,
    candidate_id,
    validated.filename,
    stored_name,
    canonical_mime,
    data.length(),
    now,
  )
  {
    id,
    candidate_id,
    original_name: validated.filename,
    stored_name,
    mime_type: canonical_mime,
    size: data.length(),
    created_at: now,
  }
}

// ---- Jobs ----

///|
fn Store::load_job_stats_map(
  self : Store,
) -> Map[String, JobStats] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT job_id, stage, COUNT(*) FROM candidates GROUP BY job_id, stage",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "load_job_stats prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  let map : Map[String, JobStats] = Map([])
  while (stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("load_job_stats step: \{@debug.to_string(e)}")
  }) {
    let jid : String = stmt.column(index=0) catch { _ => "" }
    let stage : String = stmt.column(index=1) catch { _ => "" }
    let cnt64 : Int64 = stmt.column(index=2) catch { _ => 0L }
    let cnt = cnt64.to_int()
    let cur = map.get(jid).unwrap_or(empty_job_stats())
    let next : JobStats = {
      total_candidates: cur.total_candidates + cnt,
      new_count: cur.new_count + (if stage == "new" { cnt } else { 0 }),
      active_count: cur.active_count +
      (if stage != "rejected" && stage != "hired" { cnt } else { 0 }),
      offer_count: cur.offer_count + (if stage == "offer" { cnt } else { 0 }),
      hired_count: cur.hired_count + (if stage == "hired" { cnt } else { 0 }),
      rejected_count: cur.rejected_count +
      (if stage == "rejected" { cnt } else { 0 }),
    }
    map[jid] = next
  }
  map
}

///|
fn read_job_row(
  stmt : @sqlite3.Statement,
  stats_map : Map[String, JobStats],
) -> Job {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let slug : String = stmt.column(index=1) catch { _ => "" }
  let title : String = stmt.column(index=2) catch { _ => "" }
  let department_id = col_opt_i32(stmt, 3)
  let department_name : String = stmt.column(index=4) catch { _ => "" }
  let location : String = stmt.column(index=5) catch { _ => "" }
  let salary_range : String = stmt.column(index=6) catch { _ => "" }
  let employment_type : String = stmt.column(index=7) catch { _ => "full_time" }
  let hc64 : Int64 = stmt.column(index=8) catch { _ => 1L }
  let description_md : String = stmt.column(index=9) catch { _ => "" }
  let owner_id64 : Int64 = stmt.column(index=10) catch { _ => 1L }
  let owner_name : String = stmt.column(index=11) catch { _ => "" }
  let owner_avatar : String = stmt.column(index=12) catch { _ => "" }
  let iv_ids_json : String = stmt.column(index=13) catch { _ => "[]" }
  let ivs_json : String = stmt.column(index=14) catch { _ => "[]" }
  let status : String = stmt.column(index=15) catch { _ => "open" }
  let pub64 : Int64 = stmt.column(index=16) catch { _ => 1L }
  let created_by64 : Int64 = stmt.column(index=17) catch { _ => 1L }
  let created_at : String = stmt.column(index=18) catch { _ => "" }
  let updated_at : String = stmt.column(index=19) catch { _ => "" }
  {
    id,
    slug,
    title,
    department_id,
    department_name,
    location,
    salary_range,
    employment_type,
    headcount: hc64.to_int(),
    description_md,
    owner_id: owner_id64.to_int(),
    owner_name,
    owner_avatar,
    interviewer_ids: parse_int_array_json(iv_ids_json),
    interviewers: parse_user_lite_array_json(ivs_json),
    status,
    public_enabled: pub64 != 0L,
    created_by: created_by64.to_int(),
    created_at,
    updated_at,
    stats: stats_map.get(id).unwrap_or(empty_job_stats()),
  }
}

///|
pub fn Store::list_jobs(
  self : Store,
  status~ : String = "all",
  department_name~ : String = "all",
  keyword~ : String = "",
) -> Array[Job] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, slug, title, department_id, department_name, location, salary_range, employment_type, headcount, description_md, owner_id, owner_name, owner_avatar, interviewer_ids_json, interviewers_json, status, public_enabled, created_by, created_at, updated_at FROM jobs ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, updated_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_jobs prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let stats_map = self.load_job_stats_map()
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[Job] = []
  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("list_jobs step: \{@debug.to_string(e)}")
  }) {
    let job = read_job_row(stmt, stats_map)
    if status != "" && status != "all" && job.status != status {
      continue
    }
    if department_name != "" &&
      department_name != "all" &&
      job.department_name != department_name {
      continue
    }
    if kw != "" {
      let hay = "\{job.title} \{job.department_name} \{job.location} \{job.slug}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push(job)
  }
  out
}

///|
pub fn Store::get_job_by_id(
  self : Store,
  id : String,
) -> Job? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, slug, title, department_id, department_name, location, salary_range, employment_type, headcount, description_md, owner_id, owner_name, owner_avatar, interviewer_ids_json, interviewers_json, status, public_enabled, created_by, created_at, updated_at FROM jobs WHERE id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_job_by_id prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch {
    e =>
      raise @plugin_kit.Internal("get_job_by_id bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_job_by_id step: \{@debug.to_string(e)}")
  }
  if !has {
    return None
  }
  Some(read_job_row(stmt, self.load_job_stats_map()))
}

///|
pub fn Store::get_job_by_slug(
  self : Store,
  slug : String,
) -> Job? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, slug, title, department_id, department_name, location, salary_range, employment_type, headcount, description_md, owner_id, owner_name, owner_avatar, interviewer_ids_json, interviewers_json, status, public_enabled, created_by, created_at, updated_at FROM jobs WHERE slug = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_job_by_slug prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, slug) catch {
    e =>
      raise @plugin_kit.Internal("get_job_by_slug bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_job_by_slug step: \{@debug.to_string(e)}")
  }
  if !has {
    return None
  }
  Some(read_job_row(stmt, self.load_job_stats_map()))
}

///|
fn Store::ensure_unique_slug(
  self : Store,
  desired : String,
  exclude_job_id~ : String? = None,
) -> String raise @plugin_kit.ApiFail {
  let mut base = sanitize_slug(desired)
  if base == "" {
    base = "job-\{self.random_hex_sync(3)}"
  }
  let mut candidate = base
  for i in 0..<20 {
    let existing = self.get_job_by_slug(candidate)
    match existing {
      None => return candidate
      Some(j) =>
        match exclude_job_id {
          Some(eid) if j.id == eid => return candidate
          _ => candidate = "\{base}-\{i + 2}"
        }
    }
  }
  "\{base}-\{self.random_hex_sync(2)}"
}

///|
pub fn Store::create_job(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> Job raise @plugin_kit.ApiFail {
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" || title.length() > 120 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写职位名称")
  }
  let emp = json_str(body, "employmentType", "full_time")
  if !is_valid_employment_type(emp) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "雇佣类型不合法")
  }
  let status = json_str(body, "status", "open")
  if !is_valid_job_status(status) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "职位状态不合法")
  }
  let raw_hc = json_int(body, "headcount", 1)
  if raw_hc < 1 || raw_hc > 999 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "招聘人数需在 1-999 之间")
  }
  let desc = json_str(body, "descriptionMd", "")
  if desc.length() > 20000 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "职位描述过长")
  }

  let id = "job_\{self.random_hex_sync(8)}"
  let raw_slug = json_str(body, "slug", "").trim().to_owned()
  let desired_slug = if raw_slug != "" {
    raw_slug
  } else {
    slugify_title(title, id[id.length() - 6:].to_owned())
  }
  let slug = self.ensure_unique_slug(desired_slug)

  let dept_id = match body.get("departmentId") {
    Some(Null) | None => None
    _ =>
      match json_opt_int(body, "departmentId") {
        Some(n) if n > 0 => Some(n)
        _ => None
      }
  }
  let dept_name = json_str(body, "departmentName", "").trim().to_owned()
  let location = json_str(body, "location", "").trim().to_owned()
  let salary_range = json_str(body, "salaryRange", "").trim().to_owned()

  let owner_id = match json_opt_int(body, "ownerId") {
    Some(n) if n > 0 => n
    _ => actor.userid
  }
  let raw_owner_name = json_str(body, "ownerName", "").trim().to_owned()
  let owner_name = if raw_owner_name != "" {
    raw_owner_name
  } else if actor.nickname != "" {
    actor.nickname
  } else {
    "用户#\{owner_id}"
  }
  let owner_avatar = match json_opt_str(body, "ownerAvatar") {
    Some(s) => s
    None => actor.avatar
  }

  let interviewers = match body.get("interviewers") {
    Some(arr) => parse_user_lite_from_json(arr)
    None => []
  }
  let interviewer_ids = interviewers.map(u => u.userid)
  let public_enabled = json_bool(body, "publicEnabled", true)
  let now = @plugin_kit.now_iso()

  self.insert_job_row(
    id,
    slug,
    title,
    dept_id,
    dept_name,
    location,
    salary_range,
    emp,
    raw_hc,
    desc,
    owner_id,
    owner_name,
    owner_avatar,
    Json::array(interviewer_ids.map(n => Json::number(n.to_double()))).stringify(),
    Json::array(interviewers.map(u => u.to_json())).stringify(),
    status,
    public_enabled,
    actor.userid,
    now,
    now,
  )

  match self.get_job_by_id(id) {
    Some(j) => j
    None => raise @plugin_kit.Internal("Created job not found")
  }
}

///|
pub fn Store::update_job(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> Job? raise @plugin_kit.ApiFail {
  let existing = match self.get_job_by_id(id) {
    Some(j) => j
    None => return None
  }

  let title = match json_opt_str(body, "title") {
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" || t.length() > 120 {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "职位名称不能为空")
      }
      t
    }
    None => existing.title
  }
  let slug = match json_opt_str(body, "slug") {
    Some(s) if s.trim().to_owned() != "" =>
      self.ensure_unique_slug(s, exclude_job_id=Some(id))
    _ => existing.slug
  }
  let department_id = if body.contains("departmentId") {
    match body.get("departmentId") {
      Some(Null) => None
      _ =>
        match json_opt_int(body, "departmentId") {
          Some(n) if n > 0 => Some(n)
          _ => None
        }
    }
  } else {
    existing.department_id
  }
  let department_name = match json_opt_str(body, "departmentName") {
    Some(s) => s.trim().to_owned()
    None => existing.department_name
  }
  let location = match json_opt_str(body, "location") {
    Some(s) => s.trim().to_owned()
    None => existing.location
  }
  let salary_range = match json_opt_str(body, "salaryRange") {
    Some(s) => s.trim().to_owned()
    None => existing.salary_range
  }
  let employment_type = match json_opt_str(body, "employmentType") {
    Some(s) => {
      if !is_valid_employment_type(s) {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "雇佣类型不合法")
      }
      s
    }
    None => existing.employment_type
  }
  let headcount = match json_opt_int(body, "headcount") {
    Some(n) => {
      if n < 1 || n > 999 {
        raise @plugin_kit.BadRequest(
          "VALIDATION_ERROR",
          "招聘人数需在 1-999 之间",
        )
      }
      n
    }
    None => existing.headcount
  }
  let description_md = match json_opt_str(body, "descriptionMd") {
    Some(s) => s
    None => existing.description_md
  }
  let owner_id = match json_opt_int(body, "ownerId") {
    Some(n) if n > 0 => n
    _ => existing.owner_id
  }
  let owner_name = match json_opt_str(body, "ownerName") {
    Some(s) => s.trim().to_owned()
    None => existing.owner_name
  }
  let owner_avatar = match json_opt_str(body, "ownerAvatar") {
    Some(s) => s
    None => existing.owner_avatar
  }
  let interviewers = match body.get("interviewers") {
    Some(arr) => parse_user_lite_from_json(arr)
    None => existing.interviewers
  }
  let interviewer_ids = interviewers.map(u => u.userid)
  let status = match json_opt_str(body, "status") {
    Some(s) => {
      if !is_valid_job_status(s) {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "职位状态不合法")
      }
      s
    }
    None => existing.status
  }
  let public_enabled = match json_opt_bool(body, "publicEnabled") {
    Some(b) => b
    None => existing.public_enabled
  }
  let now = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE jobs SET slug = ?1, title = ?2, department_id = ?3, department_name = ?4, location = ?5, salary_range = ?6, employment_type = ?7, headcount = ?8, description_md = ?9, owner_id = ?10, owner_name = ?11, owner_avatar = ?12, interviewer_ids_json = ?13, interviewers_json = ?14, status = ?15, public_enabled = ?16, updated_at = ?17 WHERE id = ?18",
  ) catch {
    e => raise @plugin_kit.Internal("update_job prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, slug)
    stmt.bind(index=2, title)
    bind_opt_i32(stmt, 3, department_id)
    stmt.bind(index=4, department_name)
    stmt.bind(index=5, location)
    stmt.bind(index=6, salary_range)
    stmt.bind(index=7, employment_type)
    stmt.bind(index=8, headcount.to_int64())
    stmt.bind(index=9, description_md)
    stmt.bind(index=10, owner_id.to_int64())
    stmt.bind(index=11, owner_name)
    stmt.bind(index=12, owner_avatar)
    stmt.bind(
      index=13,
      Json::array(interviewer_ids.map(n => Json::number(n.to_double()))).stringify(),
    )
    stmt.bind(
      index=14,
      Json::array(interviewers.map(u => u.to_json())).stringify(),
    )
    stmt.bind(index=15, status)
    stmt.bind(index=16, if public_enabled { 1L } else { 0L })
    stmt.bind(index=17, now)
    stmt.bind(index=18, id)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("update_job exec: \{@debug.to_string(e)}")
  }
  self.get_job_by_id(id)
}

///|
pub fn Store::delete_job(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM jobs WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_job prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("delete_job exec: \{@debug.to_string(e)}")
  }
  true
}

///|
pub fn Store::list_public_open_jobs(
  self : Store,
  department~ : String = "all",
  employment_type~ : String = "all",
  keyword~ : String = "",
) -> Array[PublicJobSummary] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT slug, title, department_name, location, salary_range, employment_type, headcount, description_md, updated_at FROM jobs WHERE status = 'open' AND public_enabled = 1 ORDER BY updated_at DESC",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "list_public_open_jobs prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[PublicJobSummary] = []
  while (stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "list_public_open_jobs step: \{@debug.to_string(e)}",
      )
  }) {
    let slug : String = stmt.column(index=0) catch { _ => "" }
    let title : String = stmt.column(index=1) catch { _ => "" }
    let dept : String = stmt.column(index=2) catch { _ => "" }
    let loc : String = stmt.column(index=3) catch { _ => "" }
    let salary : String = stmt.column(index=4) catch { _ => "" }
    let emp : String = stmt.column(index=5) catch { _ => "full_time" }
    let hc64 : Int64 = stmt.column(index=6) catch { _ => 1L }
    let desc : String = stmt.column(index=7) catch { _ => "" }
    let updated : String = stmt.column(index=8) catch { _ => "" }
    if department != "" && department != "all" && dept != department {
      continue
    }
    if employment_type != "" &&
      employment_type != "all" &&
      emp != employment_type {
      continue
    }
    if kw != "" {
      let hay = "\{title} \{dept} \{loc}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push({
      slug,
      title,
      department_name: dept,
      location: loc,
      salary_range: salary,
      employment_type: emp,
      headcount: hc64.to_int(),
      summary: summarize_markdown(desc, max_len=110),
      updated_at: updated,
    })
  }
  out
}

///|
pub fn Store::get_public_open_job_by_slug(
  self : Store,
  slug : String,
) -> PublicJobDetail? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT slug, title, department_name, location, salary_range, employment_type, headcount, description_md, updated_at FROM jobs WHERE slug = ?1 AND status = 'open' AND public_enabled = 1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_public_open_job prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, slug) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_public_open_job bind: \{@debug.to_string(e)}",
      )
  }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "get_public_open_job step: \{@debug.to_string(e)}",
      )
  }
  if !has {
    return None
  }
  let hc64 : Int64 = stmt.column(index=6) catch { _ => 1L }
  let desc : String = stmt.column(index=7) catch { _ => "" }
  Some({
    slug: stmt.column(index=0) catch { _ => "" },
    title: stmt.column(index=1) catch { _ => "" },
    department_name: stmt.column(index=2) catch { _ => "" },
    location: stmt.column(index=3) catch { _ => "" },
    salary_range: stmt.column(index=4) catch { _ => "" },
    employment_type: stmt.column(index=5) catch { _ => "full_time" },
    headcount: hc64.to_int(),
    summary: summarize_markdown(desc, max_len=140),
    description_md: desc,
    updated_at: stmt.column(index=8) catch { _ => "" },
  })
}

// ---- Candidates, Interviews, Evaluations ----

///|
priv struct CandidateEnrichMaps {
  interview_count : Map[String, Int32]
  next_interview_at : Map[String, String]
  interview_interviewer_ids : Map[String, Array[Int32]]
  evaluation_count : Map[String, Int32]
  avg_score : Map[String, Double]
  latest_recommendation : Map[String, String]
}

///|
fn Store::load_candidate_enrich_maps(
  self : Store,
) -> CandidateEnrichMaps raise @plugin_kit.ApiFail {
  let interview_count : Map[String, Int32] = Map([])
  let next_interview_at : Map[String, String] = Map([])
  let interview_interviewer_ids : Map[String, Array[Int32]] = Map([])

  let iv_stmt = self.conn.prepare(
    "SELECT candidate_id, scheduled_at, status, interviewer_ids_json FROM interviews ORDER BY scheduled_at ASC",
  ) catch {
    e =>
      raise @plugin_kit.Internal("enrich interviews prepare: \{@debug.to_string(e)}")
  }
  defer (iv_stmt.finalize() catch { _ => () })
  while (iv_stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("enrich interviews step: \{@debug.to_string(e)}")
  }) {
    let cid : String = iv_stmt.column(index=0) catch { _ => "" }
    let sched : String = iv_stmt.column(index=1) catch { _ => "" }
    let st : String = iv_stmt.column(index=2) catch { _ => "" }
    let ids_json : String = iv_stmt.column(index=3) catch { _ => "[]" }
    if st != "cancelled" {
      interview_count[cid] = interview_count.get(cid).unwrap_or(0) + 1
    }
    if st == "scheduled" && !next_interview_at.contains(cid) {
      next_interview_at[cid] = sched
    }
    let parsed_ids = parse_int_array_json(ids_json)
    let cur_ids = interview_interviewer_ids.get(cid).unwrap_or([])
    for uid in parsed_ids {
      if !array_contains_i32(cur_ids, uid) {
        cur_ids.push(uid)
      }
    }
    interview_interviewer_ids[cid] = cur_ids
  }

  let eval_sum : Map[String, (Double, Int32)] = Map([])
  let latest_recommendation : Map[String, String] = Map([])

  let ev_stmt = self.conn.prepare(
    "SELECT candidate_id, score_skill, score_communication, score_culture, recommendation FROM evaluations ORDER BY created_at DESC",
  ) catch {
    e =>
      raise @plugin_kit.Internal("enrich evals prepare: \{@debug.to_string(e)}")
  }
  defer (ev_stmt.finalize() catch { _ => () })
  while (ev_stmt.step() catch {
    e => raise @plugin_kit.Internal("enrich evals step: \{@debug.to_string(e)}")
  }) {
    let cid : String = ev_stmt.column(index=0) catch { _ => "" }
    let s1 : Int64 = ev_stmt.column(index=1) catch { _ => 4L }
    let s2 : Int64 = ev_stmt.column(index=2) catch { _ => 4L }
    let s3 : Int64 = ev_stmt.column(index=3) catch { _ => 4L }
    let rec : String = ev_stmt.column(index=4) catch { _ => "recommend" }
    let score = compute_avg_score(s1.to_int(), s2.to_int(), s3.to_int())
    let (sum, cnt) = eval_sum.get(cid).unwrap_or((0.0, 0))
    eval_sum[cid] = (sum + score, cnt + 1)
    if !latest_recommendation.contains(cid) {
      latest_recommendation[cid] = rec
    }
  }

  let evaluation_count : Map[String, Int32] = Map([])
  let avg_score : Map[String, Double] = Map([])
  for cid, pair in eval_sum {
    let (sum, cnt) = pair
    evaluation_count[cid] = cnt
    avg_score[cid] = round1(sum / cnt.to_double())
  }

  {
    interview_count,
    next_interview_at,
    interview_interviewer_ids,
    evaluation_count,
    avg_score,
    latest_recommendation,
  }
}

///|
fn read_candidate_joined_row(
  stmt : @sqlite3.Statement,
  enrich : CandidateEnrichMaps,
  interviews~ : Array[InterviewRecord]? = None,
  evaluations~ : Array[EvaluationRecord]? = None,
) -> (Candidate, Int32, Array[Int32]) {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let application_code : String = stmt.column(index=1) catch { _ => "" }
  let job_id : String = stmt.column(index=2) catch { _ => "" }
  let name : String = stmt.column(index=3) catch { _ => "" }
  let phone : String = stmt.column(index=4) catch { _ => "" }
  let email : String = stmt.column(index=5) catch { _ => "" }
  let expected_salary : String = stmt.column(index=6) catch { _ => "" }
  let source : String = stmt.column(index=7) catch { _ => "portal" }
  let intro : String = stmt.column(index=8) catch { _ => "" }
  let stage : String = stmt.column(index=9) catch { _ => "new" }
  let reject_reason : String = stmt.column(index=10) catch { _ => "" }
  let resume_file_id = col_opt_str(stmt, 11)
  let resume_file_name : String = stmt.column(index=12) catch { _ => "" }
  let resume_file_size64 : Int64 = stmt.column(index=13) catch { _ => 0L }
  let resume_mime_type : String = stmt.column(index=14) catch { _ => "" }
  let owner_id64 : Int64 = stmt.column(index=15) catch { _ => 1L }
  let owner_name : String = stmt.column(index=16) catch { _ => "" }
  let owner_avatar : String = stmt.column(index=17) catch { _ => "" }
  let notes : String = stmt.column(index=18) catch { _ => "" }
  let created_by64 : Int64 = stmt.column(index=19) catch { _ => 0L }
  let created_at : String = stmt.column(index=20) catch { _ => "" }
  let updated_at : String = stmt.column(index=21) catch { _ => "" }
  let job_title : String = stmt.column(index=22) catch { _ => "" }
  let job_department_name : String = stmt.column(index=23) catch { _ => "" }
  let job_owner_id64 : Int64 = stmt.column(index=24) catch { _ => 1L }
  let job_iv_ids_json : String = stmt.column(index=25) catch { _ => "[]" }

  let cand : Candidate = {
    id,
    application_code,
    job_id,
    job_title,
    job_department_name,
    name,
    phone,
    email,
    expected_salary,
    source,
    intro,
    stage,
    reject_reason,
    has_resume: resume_file_id is Some(_),
    resume_file_id,
    resume_file_name,
    resume_file_size: resume_file_size64.to_int(),
    resume_mime_type,
    owner_id: owner_id64.to_int(),
    owner_name,
    owner_avatar,
    notes,
    created_by: created_by64.to_int(),
    created_at,
    updated_at,
    interview_count: enrich.interview_count.get(id).unwrap_or(0),
    next_interview_at: enrich.next_interview_at.get(id),
    evaluation_count: enrich.evaluation_count.get(id).unwrap_or(0),
    avg_score: enrich.avg_score.get(id),
    latest_recommendation: enrich.latest_recommendation.get(id),
    interviews,
    evaluations,
  }
  (cand, job_owner_id64.to_int(), parse_int_array_json(job_iv_ids_json))
}

///|
fn read_interview_row(stmt : @sqlite3.Statement) -> InterviewRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let candidate_id : String = stmt.column(index=1) catch { _ => "" }
  let job_id : String = stmt.column(index=2) catch { _ => "" }
  let round_name : String = stmt.column(index=3) catch { _ => "" }
  let scheduled_at : String = stmt.column(index=4) catch { _ => "" }
  let location_or_link : String = stmt.column(index=5) catch { _ => "" }
  let iv_ids_json : String = stmt.column(index=6) catch { _ => "[]" }
  let ivs_json : String = stmt.column(index=7) catch { _ => "[]" }
  let status : String = stmt.column(index=8) catch { _ => "scheduled" }
  let notes : String = stmt.column(index=9) catch { _ => "" }
  let created_by64 : Int64 = stmt.column(index=10) catch { _ => 1L }
  let created_at : String = stmt.column(index=11) catch { _ => "" }
  let updated_at : String = stmt.column(index=12) catch { _ => "" }
  {
    id,
    candidate_id,
    job_id,
    round_name,
    scheduled_at,
    location_or_link,
    interviewer_ids: parse_int_array_json(iv_ids_json),
    interviewers: parse_user_lite_array_json(ivs_json),
    status,
    notes,
    created_by: created_by64.to_int(),
    created_at,
    updated_at,
  }
}

///|
fn read_evaluation_row(stmt : @sqlite3.Statement) -> EvaluationRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let interview_id = col_opt_str(stmt, 1)
  let candidate_id : String = stmt.column(index=2) catch { _ => "" }
  let reviewer_id64 : Int64 = stmt.column(index=3) catch { _ => 1L }
  let reviewer_name : String = stmt.column(index=4) catch { _ => "" }
  let reviewer_avatar : String = stmt.column(index=5) catch { _ => "" }
  let s1 : Int64 = stmt.column(index=6) catch { _ => 4L }
  let s2 : Int64 = stmt.column(index=7) catch { _ => 4L }
  let s3 : Int64 = stmt.column(index=8) catch { _ => 4L }
  let recommendation : String = stmt.column(index=9) catch { _ => "recommend" }
  let comment : String = stmt.column(index=10) catch { _ => "" }
  let created_at : String = stmt.column(index=11) catch { _ => "" }
  let updated_at : String = stmt.column(index=12) catch { _ => "" }
  let sk = s1.to_int()
  let sc = s2.to_int()
  let scu = s3.to_int()
  {
    id,
    interview_id,
    candidate_id,
    reviewer_id: reviewer_id64.to_int(),
    reviewer_name,
    reviewer_avatar,
    score_skill: sk,
    score_communication: sc,
    score_culture: scu,
    avg_score: compute_avg_score(sk, sc, scu),
    recommendation,
    comment,
    created_at,
    updated_at,
  }
}

///|
pub fn Store::list_candidates_for_user(
  self : Store,
  user : AuthUser,
  job_id~ : String = "all",
  stage~ : String = "all",
  source~ : String = "all",
  keyword~ : String = "",
) -> (Array[Candidate], StageCountMap) raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT c.id, c.application_code, c.job_id, c.name, c.phone, c.email, c.expected_salary, c.source, c.intro, c.stage, c.reject_reason, c.resume_file_id, c.resume_file_name, c.resume_file_size, c.resume_mime_type, c.owner_id, c.owner_name, c.owner_avatar, c.notes, c.created_by, c.created_at, c.updated_at, j.title, j.department_name, j.owner_id, j.interviewer_ids_json FROM candidates c JOIN jobs j ON j.id = c.job_id ORDER BY c.updated_at DESC",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "list_candidates prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  let enrich = self.load_candidate_enrich_maps()
  let stage_counts = empty_stage_counts()
  let items : Array[Candidate] = []
  let kw = keyword.trim().to_owned().to_lower()

  while (stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("list_candidates step: \{@debug.to_string(e)}")
  }) {
    let (cand, job_owner_id, job_iv_ids) = read_candidate_joined_row(
      stmt, enrich,
    )
    let iv_ids = enrich.interview_interviewer_ids.get(cand.id).unwrap_or([])
    if !can_access_candidate(
      user,
      cand.owner_id,
      cand.created_by,
      job_owner_id,
      job_iv_ids,
      iv_ids,
    ) {
      continue
    }
    stage_counts.inc(cand.stage)
    if job_id != "" && job_id != "all" && cand.job_id != job_id {
      continue
    }
    if stage != "" && stage != "all" && cand.stage != stage {
      continue
    }
    if source != "" && source != "all" && cand.source != source {
      continue
    }
    if kw != "" {
      let hay = "\{cand.name} \{cand.application_code} \{cand.phone} \{cand.email} \{cand.job_title} \{cand.intro} \{cand.notes}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    items.push(cand)
  }
  (items, stage_counts)
}

///|
pub fn Store::get_candidate_detail(
  self : Store,
  id : String,
) -> CandidateDetailAccess? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT c.id, c.application_code, c.job_id, c.name, c.phone, c.email, c.expected_salary, c.source, c.intro, c.stage, c.reject_reason, c.resume_file_id, c.resume_file_name, c.resume_file_size, c.resume_mime_type, c.owner_id, c.owner_name, c.owner_avatar, c.notes, c.created_by, c.created_at, c.updated_at, j.title, j.department_name, j.owner_id, j.interviewer_ids_json FROM candidates c JOIN jobs j ON j.id = c.job_id WHERE c.id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_candidate_detail prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_candidate_detail bind: \{@debug.to_string(e)}",
      )
  }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "get_candidate_detail step: \{@debug.to_string(e)}",
      )
  }
  if !has {
    return None
  }
  let enrich = self.load_candidate_enrich_maps()

  let interviews : Array[InterviewRecord] = []
  let iv_stmt = self.conn.prepare(
    "SELECT id, candidate_id, job_id, round_name, scheduled_at, location_or_link, interviewer_ids_json, interviewers_json, status, notes, created_by, created_at, updated_at FROM interviews WHERE candidate_id = ?1 ORDER BY scheduled_at DESC",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_candidate interviews prepare: \{@debug.to_string(e)}",
      )
  }
  defer (iv_stmt.finalize() catch { _ => () })
  iv_stmt.bind(index=1, id) catch { _ => () }
  while (iv_stmt.step() catch { _ => false }) {
    interviews.push(read_interview_row(iv_stmt))
  }

  let evaluations : Array[EvaluationRecord] = []
  let ev_stmt = self.conn.prepare(
    "SELECT id, interview_id, candidate_id, reviewer_id, reviewer_name, reviewer_avatar, score_skill, score_communication, score_culture, recommendation, comment, created_at, updated_at FROM evaluations WHERE candidate_id = ?1 ORDER BY created_at DESC",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_candidate evals prepare: \{@debug.to_string(e)}",
      )
  }
  defer (ev_stmt.finalize() catch { _ => () })
  ev_stmt.bind(index=1, id) catch { _ => () }
  while (ev_stmt.step() catch { _ => false }) {
    evaluations.push(read_evaluation_row(ev_stmt))
  }

  let (cand, job_owner_id, job_iv_ids) = read_candidate_joined_row(
    stmt,
    enrich,
    interviews=Some(interviews),
    evaluations=Some(evaluations),
  )
  Some({
    candidate: cand,
    job_owner_id,
    job_interviewer_ids: job_iv_ids,
    interview_interviewer_ids: enrich.interview_interviewer_ids
      .get(id)
      .unwrap_or([]),
  })
}

///|
pub fn Store::get_candidate_by_resume_file_id(
  self : Store,
  file_id : String,
) -> CandidateDetailAccess? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id FROM candidates WHERE resume_file_id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_candidate_by_resume prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, file_id) catch { _ => () }
  let has = stmt.step() catch { _ => false }
  if !has {
    return None
  }
  let cid : String = stmt.column(index=0) catch { _ => "" }
  self.get_candidate_detail(cid)
}

///|
pub fn Store::generate_application_code(
  self : Store,
) -> String raise @plugin_kit.ApiFail {
  let now_ms = @plugin_kit.now_ms()
  let dt = @plugin_kit.unix_ms_to_datetime(now_ms + 8L * 3_600_000L)
  let year = dt.year.to_string()
  let key = "app_code_seq_\{year}"
  let mut code = ""
  self.with_immediate_tx(() => {
    let cur = match self.get_setting(key) {
      Some(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
      None => 0
    }
    let next = cur + 1
    self.set_setting(key, next.to_string())
    code = "RC-\{year}\{pad4(next)}"
  })
  code
}

///|
pub fn Store::create_candidate(
  self : Store,
  job_id : String,
  name : String,
  phone~ : String = "",
  email~ : String = "",
  expected_salary~ : String = "",
  source~ : String = "portal",
  intro~ : String = "",
  stage~ : String = "new",
  notes~ : String = "",
  resume_file_id~ : String? = None,
  resume_file_name~ : String = "",
  resume_file_size~ : Int32 = 0,
  resume_mime_type~ : String = "",
  owner_id? : Int32,
  owner_name? : String,
  owner_avatar? : String,
  created_by~ : Int32 = 0,
) -> Candidate raise @plugin_kit.ApiFail {
  let job = match self.get_job_by_id(job_id) {
    Some(j) => j
    None => raise @plugin_kit.NotFound("所选职位不存在")
  }
  let clean_name = name.trim().to_owned()
  if clean_name == "" || clean_name.length() > 80 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "请填写候选人姓名")
  }
  let clean_source = if is_valid_source(source) { source } else { "portal" }
  let clean_stage = if is_valid_stage(stage) { stage } else { "new" }

  let id = "cnd_\{self.random_hex_sync(8)}"
  let application_code = self.generate_application_code()
  let now = @plugin_kit.now_iso()

  let oid = owner_id.unwrap_or(job.owner_id)
  let oname = match owner_name {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => job.owner_name
  }
  let oavatar = owner_avatar.unwrap_or(job.owner_avatar)

  self.insert_candidate_row(
    id,
    application_code,
    job.id,
    clean_name,
    phone.trim().to_owned(),
    email.trim().to_owned(),
    expected_salary.trim().to_owned(),
    clean_source,
    intro.trim().to_owned(),
    clean_stage,
    "",
    resume_file_id,
    resume_file_name,
    resume_file_size,
    resume_mime_type,
    oid,
    oname,
    oavatar,
    notes.trim().to_owned(),
    created_by,
    now,
    now,
  )

  if resume_file_id is Some(fid) {
    let ustmt = self.conn.prepare(
      "UPDATE uploaded_files SET candidate_id = ?1 WHERE id = ?2",
    ) catch {
      e =>
        raise @plugin_kit.Internal(
          "link upload prepare: \{@debug.to_string(e)}",
        )
    }
    defer (ustmt.finalize() catch { _ => () })
    try {
      ustmt.bind(index=1, id)
      ustmt.bind(index=2, fid)
      let _ = ustmt.step()
    } catch {
      _ => ()
    }
  }

  match self.get_candidate_detail(id) {
    Some(d) => d.candidate
    None => raise @plugin_kit.Internal("Created candidate not found")
  }
}

///|
pub fn Store::update_candidate(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> Candidate? raise @plugin_kit.ApiFail {
  let existing = match self.get_candidate_detail(id) {
    Some(d) => d.candidate
    None => return None
  }

  let name = match json_opt_str(body, "name") {
    Some(s) => {
      let t = s.trim().to_owned()
      if t == "" || t.length() > 80 {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "候选人姓名不能为空")
      }
      t
    }
    None => existing.name
  }
  let phone = match json_opt_str(body, "phone") {
    Some(s) => s.trim().to_owned()
    None => existing.phone
  }
  let email = match json_opt_str(body, "email") {
    Some(s) => s.trim().to_owned()
    None => existing.email
  }
  let expected_salary = match json_opt_str(body, "expectedSalary") {
    Some(s) => s.trim().to_owned()
    None => existing.expected_salary
  }
  let source = match json_opt_str(body, "source") {
    Some(s) => {
      if !is_valid_source(s) {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "来源渠道不合法")
      }
      s
    }
    None => existing.source
  }
  let intro = match json_opt_str(body, "intro") {
    Some(s) => s.trim().to_owned()
    None => existing.intro
  }
  let stage = match json_opt_str(body, "stage") {
    Some(s) => {
      if !is_valid_stage(s) {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "候选人阶段不合法")
      }
      s
    }
    None => existing.stage
  }
  let reject_reason = if stage == "rejected" {
    match json_opt_str(body, "rejectReason") {
      Some(s) => s.trim().to_owned()
      None => existing.reject_reason
    }
  } else {
    match json_opt_str(body, "rejectReason") {
      Some(s) => s.trim().to_owned()
      None => ""
    }
  }
  let notes = match json_opt_str(body, "notes") {
    Some(s) => s.trim().to_owned()
    None => existing.notes
  }
  let owner_id = match json_opt_int(body, "ownerId") {
    Some(n) if n > 0 => n
    _ => existing.owner_id
  }
  let owner_name = match json_opt_str(body, "ownerName") {
    Some(s) => s.trim().to_owned()
    None => existing.owner_name
  }
  let owner_avatar = match json_opt_str(body, "ownerAvatar") {
    Some(s) => s
    None => existing.owner_avatar
  }
  let now = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE candidates SET name = ?1, phone = ?2, email = ?3, expected_salary = ?4, source = ?5, intro = ?6, stage = ?7, reject_reason = ?8, notes = ?9, owner_id = ?10, owner_name = ?11, owner_avatar = ?12, updated_at = ?13 WHERE id = ?14",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "update_candidate prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, name)
    stmt.bind(index=2, phone)
    stmt.bind(index=3, email)
    stmt.bind(index=4, expected_salary)
    stmt.bind(index=5, source)
    stmt.bind(index=6, intro)
    stmt.bind(index=7, stage)
    stmt.bind(index=8, reject_reason)
    stmt.bind(index=9, notes)
    stmt.bind(index=10, owner_id.to_int64())
    stmt.bind(index=11, owner_name)
    stmt.bind(index=12, owner_avatar)
    stmt.bind(index=13, now)
    stmt.bind(index=14, id)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal(
        "update_candidate exec: \{@debug.to_string(e)}",
      )
  }
  match self.get_candidate_detail(id) {
    Some(d) => Some(d.candidate)
    None => None
  }
}

///|
pub fn Store::update_candidate_resume(
  self : Store,
  id : String,
  file_id : String,
  file_name : String,
  file_size : Int32,
  mime_type : String,
) -> Candidate? raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "UPDATE candidates SET resume_file_id = ?1, resume_file_name = ?2, resume_file_size = ?3, resume_mime_type = ?4, updated_at = ?5 WHERE id = ?6",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "update_candidate_resume prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, file_id)
    stmt.bind(index=2, file_name)
    stmt.bind(index=3, file_size.to_int64())
    stmt.bind(index=4, mime_type)
    stmt.bind(index=5, now)
    stmt.bind(index=6, id)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal(
        "update_candidate_resume exec: \{@debug.to_string(e)}",
      )
  }
  match self.get_candidate_detail(id) {
    Some(d) => Some(d.candidate)
    None => None
  }
}

///|
pub fn Store::delete_candidate(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM candidates WHERE id = ?1") catch {
    e =>
      raise @plugin_kit.Internal(
        "delete_candidate prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal(
        "delete_candidate exec: \{@debug.to_string(e)}",
      )
  }
  true
}

///|
pub fn Store::create_interview(
  self : Store,
  candidate_id : String,
  round_name : String,
  scheduled_at : String,
  location_or_link : String,
  interviewers : Array[UserLite],
  notes : String,
  actor : AuthUser,
) -> InterviewRecord raise @plugin_kit.ApiFail {
  let detail = match self.get_candidate_detail(candidate_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("候选人不存在")
  }
  let id = "itv_\{self.random_hex_sync(8)}"
  let now = @plugin_kit.now_iso()
  let clean_round = {
    let r = round_name.trim().to_owned()
    if r == "" { "一面" } else { r }
  }
  let iv_ids = interviewers.map(u => u.userid)

  self.insert_interview_row(
    id,
    detail.candidate.id,
    detail.candidate.job_id,
    clean_round,
    scheduled_at.trim().to_owned(),
    location_or_link.trim().to_owned(),
    Json::array(iv_ids.map(n => Json::number(n.to_double()))).stringify(),
    Json::array(interviewers.map(u => u.to_json())).stringify(),
    "scheduled",
    notes.trim().to_owned(),
    actor.userid,
    now,
    now,
  )

  if detail.candidate.stage == "new" || detail.candidate.stage == "screening" {
    let ustmt = self.conn.prepare(
      "UPDATE candidates SET stage = 'interview_1', updated_at = ?1 WHERE id = ?2",
    ) catch {
      e =>
        raise @plugin_kit.Internal(
          "advance stage prepare: \{@debug.to_string(e)}",
        )
    }
    defer (ustmt.finalize() catch { _ => () })
    try {
      ustmt.bind(index=1, now)
      ustmt.bind(index=2, detail.candidate.id)
      let _ = ustmt.step()
    } catch {
      _ => ()
    }
  } else {
    let ustmt = self.conn.prepare(
      "UPDATE candidates SET updated_at = ?1 WHERE id = ?2",
    ) catch {
      e =>
        raise @plugin_kit.Internal(
          "touch candidate prepare: \{@debug.to_string(e)}",
        )
    }
    defer (ustmt.finalize() catch { _ => () })
    try {
      ustmt.bind(index=1, now)
      ustmt.bind(index=2, detail.candidate.id)
      let _ = ustmt.step()
    } catch {
      _ => ()
    }
  }

  let stmt = self.conn.prepare(
    "SELECT id, candidate_id, job_id, round_name, scheduled_at, location_or_link, interviewer_ids_json, interviewers_json, status, notes, created_by, created_at, updated_at FROM interviews WHERE id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_interview prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  read_interview_row(stmt)
}

///|
pub fn Store::update_interview(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> InterviewRecord? raise @plugin_kit.ApiFail {
  let gstmt = self.conn.prepare(
    "SELECT id, candidate_id, job_id, round_name, scheduled_at, location_or_link, interviewer_ids_json, interviewers_json, status, notes, created_by, created_at, updated_at FROM interviews WHERE id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_interview prepare: \{@debug.to_string(e)}",
      )
  }
  defer (gstmt.finalize() catch { _ => () })
  gstmt.bind(index=1, id) catch { _ => () }
  let has = gstmt.step() catch { _ => false }
  if !has {
    return None
  }
  let existing = read_interview_row(gstmt)

  let status = match json_opt_str(body, "status") {
    Some(s) => {
      if !is_valid_interview_status(s) {
        raise @plugin_kit.BadRequest("VALIDATION_ERROR", "面试状态不合法")
      }
      s
    }
    None => existing.status
  }
  let scheduled_at = match json_opt_str(body, "scheduledAt") {
    Some(s) => s.trim().to_owned()
    None => existing.scheduled_at
  }
  let location_or_link = match json_opt_str(body, "locationOrLink") {
    Some(s) => s.trim().to_owned()
    None => existing.location_or_link
  }
  let notes = match json_opt_str(body, "notes") {
    Some(s) => s.trim().to_owned()
    None => existing.notes
  }
  let now = @plugin_kit.now_iso()

  let ustmt = self.conn.prepare(
    "UPDATE interviews SET status = ?1, scheduled_at = ?2, location_or_link = ?3, notes = ?4, updated_at = ?5 WHERE id = ?6",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "update_interview prepare: \{@debug.to_string(e)}",
      )
  }
  defer (ustmt.finalize() catch { _ => () })
  try {
    ustmt.bind(index=1, status)
    ustmt.bind(index=2, scheduled_at)
    ustmt.bind(index=3, location_or_link)
    ustmt.bind(index=4, notes)
    ustmt.bind(index=5, now)
    ustmt.bind(index=6, id)
    let _ = ustmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal(
        "update_interview exec: \{@debug.to_string(e)}",
      )
  }

  let rstmt = self.conn.prepare(
    "SELECT id, candidate_id, job_id, round_name, scheduled_at, location_or_link, interviewer_ids_json, interviewers_json, status, notes, created_by, created_at, updated_at FROM interviews WHERE id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "reload_interview prepare: \{@debug.to_string(e)}",
      )
  }
  defer (rstmt.finalize() catch { _ => () })
  rstmt.bind(index=1, id) catch { _ => () }
  let ok = rstmt.step() catch { _ => false }
  if ok {
    Some(read_interview_row(rstmt))
  } else {
    None
  }
}

///|
pub fn Store::create_evaluation(
  self : Store,
  candidate_id : String,
  interview_id : String?,
  score_skill : Int32,
  score_communication : Int32,
  score_culture : Int32,
  recommendation : String,
  comment : String,
  actor : AuthUser,
) -> EvaluationRecord raise @plugin_kit.ApiFail {
  let detail = match self.get_candidate_detail(candidate_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("候选人不存在")
  }
  if score_skill < 1 ||
    score_skill > 5 ||
    score_communication < 1 ||
    score_communication > 5 ||
    score_culture < 1 ||
    score_culture > 5 {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "面评评分必须在 1-5 之间")
  }
  if !is_valid_recommendation(recommendation) {
    raise @plugin_kit.BadRequest("VALIDATION_ERROR", "推荐结论不合法")
  }

  let id = "evl_\{self.random_hex_sync(8)}"
  let now = @plugin_kit.now_iso()
  let clean_iv_id = match interview_id {
    Some(s) if s.trim().to_owned() != "" => Some(s.trim().to_owned())
    _ => None
  }

  self.insert_evaluation_row(
    id,
    clean_iv_id,
    detail.candidate.id,
    actor.userid,
    actor.nickname,
    actor.avatar,
    score_skill,
    score_communication,
    score_culture,
    recommendation,
    comment.trim().to_owned(),
    now,
    now,
  )

  if clean_iv_id is Some(iv_id) {
    let istmt = self.conn.prepare(
      "UPDATE interviews SET status = 'completed', updated_at = ?1 WHERE id = ?2 AND candidate_id = ?3",
    ) catch {
      e =>
        raise @plugin_kit.Internal(
          "complete_interview prepare: \{@debug.to_string(e)}",
        )
    }
    defer (istmt.finalize() catch { _ => () })
    try {
      istmt.bind(index=1, now)
      istmt.bind(index=2, iv_id)
      istmt.bind(index=3, detail.candidate.id)
      let _ = istmt.step()
    } catch {
      _ => ()
    }
  }

  let cstmt = self.conn.prepare(
    "UPDATE candidates SET updated_at = ?1 WHERE id = ?2",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "touch_candidate prepare: \{@debug.to_string(e)}",
      )
  }
  defer (cstmt.finalize() catch { _ => () })
  try {
    cstmt.bind(index=1, now)
    cstmt.bind(index=2, detail.candidate.id)
    let _ = cstmt.step()
  } catch {
    _ => ()
  }

  let rstmt = self.conn.prepare(
    "SELECT id, interview_id, candidate_id, reviewer_id, reviewer_name, reviewer_avatar, score_skill, score_communication, score_culture, recommendation, comment, created_at, updated_at FROM evaluations WHERE id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal("get_eval prepare: \{@debug.to_string(e)}")
  }
  defer (rstmt.finalize() catch { _ => () })
  rstmt.bind(index=1, id) catch { _ => () }
  let _ = rstmt.step() catch { _ => false }
  read_evaluation_row(rstmt)
}

// ---- Badges, Analytics & Bot Config ----

///|
pub fn Store::count_pending_new_for_user(
  self : Store,
  userid : Int32,
  is_admin : Bool,
) -> Int32 raise @plugin_kit.ApiFail {
  if is_admin {
    let stmt = self.conn.prepare(
      "SELECT COUNT(*) FROM candidates WHERE stage = 'new'",
    ) catch {
      e =>
        raise @plugin_kit.Internal(
          "count_pending_new prepare: \{@debug.to_string(e)}",
        )
    }
    defer (stmt.finalize() catch { _ => () })
    let has = stmt.step() catch { _ => false }
    if has {
      let c : Int64 = stmt.column(index=0) catch { _ => 0L }
      return c.to_int()
    }
    return 0
  }
  let stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM candidates c JOIN jobs j ON j.id = c.job_id WHERE c.stage = 'new' AND (c.owner_id = ?1 OR j.owner_id = ?2)",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "count_pending_new user prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  stmt.bind(index=2, userid.to_int64()) catch { _ => () }
  let has = stmt.step() catch { _ => false }
  if has {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c.to_int()
  } else {
    0
  }
}

///|
pub fn Store::get_known_recruiter_user_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let out : Array[Int32] = []
  let s1 = self.conn.prepare("SELECT DISTINCT owner_id FROM jobs") catch {
    e =>
      raise @plugin_kit.Internal(
        "known_recruiters jobs prepare: \{@debug.to_string(e)}",
      )
  }
  defer (s1.finalize() catch { _ => () })
  while (s1.step() catch { _ => false }) {
    let id64 : Int64 = s1.column(index=0) catch { _ => 0L }
    let id = id64.to_int()
    if id > 0 && !array_contains_i32(out, id) {
      out.push(id)
    }
  }
  let s2 = self.conn.prepare("SELECT DISTINCT owner_id FROM candidates") catch {
    e =>
      raise @plugin_kit.Internal(
        "known_recruiters cands prepare: \{@debug.to_string(e)}",
      )
  }
  defer (s2.finalize() catch { _ => () })
  while (s2.step() catch { _ => false }) {
    let id64 : Int64 = s2.column(index=0) catch { _ => 0L }
    let id = id64.to_int()
    if id > 0 && !array_contains_i32(out, id) {
      out.push(id)
    }
  }
  out
}

///|
pub fn Store::get_analytics_for_user(
  self : Store,
  user : AuthUser,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> AnalyticsResponse raise @plugin_kit.ApiFail {
  let jobs = self.list_jobs()
  let (candidates, _) = self.list_candidates_for_user(user)
  let visible_ids : Map[String, Bool] = Map([])
  for c in candidates {
    visible_ids[c.id] = true
  }

  let scheduled_times : Array[String] = []
  let stmt = self.conn.prepare(
    "SELECT candidate_id, scheduled_at FROM interviews WHERE status = 'scheduled'",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "analytics scheduled prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let cid : String = stmt.column(index=0) catch { _ => "" }
    let dt : String = stmt.column(index=1) catch { _ => "" }
    if visible_ids.contains(cid) {
      scheduled_times.push(dt)
    }
  }

  compute_analytics_data(jobs, candidates, scheduled_times, now_ms~)
}

///|
pub fn Store::get_bot_config(
  self : Store,
) -> BotConfig raise @plugin_kit.ApiFail {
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
            Some(t) if t.trim().to_owned() != "" => Some(t)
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
