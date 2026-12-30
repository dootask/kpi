///|
/// SQLite WAL persistence layer for DooTask Helpdesk.
/// 100% schema-compatible with v0.3.1 `helpdesk.db` for seamless in-place upgrades.
pub struct Store {
  conn : @sqlite3.Connection
  agent_user_ids : Array[Int32]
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
pub fn Store::open(
  db_path : String,
  agent_user_ids~ : Array[Int32] = [],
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
  let store : Store = { conn, agent_user_ids }
  store.init_schema()
  store.migrate_schema()
  store.ensure_defaults()
  if !skip_seed {
    store.seed_tickets_if_empty()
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
      raise @plugin_kit.Internal("journal_mode prepare: \{@debug.to_string(e)}")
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
  stmt.bind(index=1, num_bytes.to_int64()) catch { _ => () }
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
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS queues (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  color TEXT NOT NULL DEFAULT '#84C56A',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS sla_policies (
    #|  priority TEXT PRIMARY KEY,
    #|  first_response_minutes INTEGER NOT NULL,
    #|  resolution_minutes INTEGER NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS canned_responses (
    #|  id TEXT PRIMARY KEY,
    #|  title TEXT NOT NULL,
    #|  content TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT '通用',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS tickets (
    #|  id TEXT PRIMARY KEY,
    #|  ticket_no TEXT NOT NULL UNIQUE,
    #|  track_token TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  priority TEXT NOT NULL DEFAULT 'normal',
    #|  queue_id TEXT NOT NULL,
    #|  source TEXT NOT NULL DEFAULT 'internal',
    #|  requester_type TEXT NOT NULL DEFAULT 'internal',
    #|  requester_id INTEGER,
    #|  requester_name TEXT NOT NULL DEFAULT '',
    #|  requester_email TEXT NOT NULL DEFAULT '',
    #|  requester_avatar TEXT NOT NULL DEFAULT '',
    #|  assignee_id INTEGER,
    #|  assignee_name TEXT NOT NULL DEFAULT '',
    #|  assignee_avatar TEXT NOT NULL DEFAULT '',
    #|  attachments_json TEXT NOT NULL DEFAULT '[]',
    #|  first_response_due_at TEXT NOT NULL,
    #|  first_responded_at TEXT,
    #|  resolution_due_at TEXT NOT NULL,
    #|  resolved_at TEXT,
    #|  closed_at TEXT,
    #|  sla_fr_warned_at TEXT,
    #|  sla_fr_breached_at TEXT,
    #|  sla_res_warned_at TEXT,
    #|  sla_res_breached_at TEXT,
    #|  csat_score INTEGER,
    #|  csat_comment TEXT NOT NULL DEFAULT '',
    #|  csat_submitted_at TEXT,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_tickets_status_updated
    #|  ON tickets(status, updated_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_tickets_assignee_status
    #|  ON tickets(assignee_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_tickets_requester
    #|  ON tickets(requester_id, created_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_tickets_queue
    #|  ON tickets(queue_id);
    #|CREATE TABLE IF NOT EXISTS ticket_comments (
    #|  id TEXT PRIMARY KEY,
    #|  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    #|  visibility TEXT NOT NULL DEFAULT 'public',
    #|  author_type TEXT NOT NULL DEFAULT 'agent',
    #|  author_id INTEGER,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  author_avatar TEXT NOT NULL DEFAULT '',
    #|  content TEXT NOT NULL,
    #|  attachments_json TEXT NOT NULL DEFAULT '[]',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_comments_ticket_created
    #|  ON ticket_comments(ticket_id, created_at ASC);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS uploaded_files (
    #|  id TEXT PRIMARY KEY,
    #|  ticket_id TEXT,
    #|  kind TEXT NOT NULL,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS ticket_task_links (
    #|  id TEXT PRIMARY KEY,
    #|  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    #|  task_id INTEGER NOT NULL,
    #|  task_title TEXT NOT NULL DEFAULT '',
    #|  project_id INTEGER,
    #|  project_name TEXT NOT NULL DEFAULT '',
    #|  linked_by INTEGER,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(ticket_id, task_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_task_links_ticket
    #|  ON ticket_task_links(ticket_id, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS faq_articles (
    #|  id TEXT PRIMARY KEY,
    #|  title TEXT NOT NULL,
    #|  content TEXT NOT NULL,
    #|  keywords TEXT NOT NULL DEFAULT '',
    #|  queue_id TEXT,
    #|  published INTEGER NOT NULL DEFAULT 1,
    #|  helpful_count INTEGER NOT NULL DEFAULT 0,
    #|  usage_count INTEGER NOT NULL DEFAULT 0,
    #|  updated_by INTEGER,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_faq_published_updated
    #|  ON faq_articles(published, updated_at DESC);
  exec_sql(self.conn, schema)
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
          e =>
            raise @plugin_kit.Internal("table_info step: \{@debug.to_string(e)}")
        }) {
    let name : String = stmt.column(index=1) catch { _ => "" }
    if name != "" {
      cols[name] = true
    }
  }
  cols
}

///|
fn Store::migrate_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let queue_cols = self.table_columns("queues")
  if !queue_cols.contains("assign_mode") {
    exec_sql(
      self.conn,
      "ALTER TABLE queues ADD COLUMN assign_mode TEXT NOT NULL DEFAULT 'manual';",
    )
  }
  if !queue_cols.contains("agent_user_ids") {
    exec_sql(
      self.conn,
      "ALTER TABLE queues ADD COLUMN agent_user_ids TEXT NOT NULL DEFAULT '[]';",
    )
  }
  if !queue_cols.contains("last_assigned_user_id") {
    exec_sql(
      self.conn,
      "ALTER TABLE queues ADD COLUMN last_assigned_user_id INTEGER;",
    )
  }

  let ticket_cols = self.table_columns("tickets")
  if !ticket_cols.contains("merged_into_id") {
    exec_sql(self.conn, "ALTER TABLE tickets ADD COLUMN merged_into_id TEXT;")
  }
  if !ticket_cols.contains("merged_into_code") {
    exec_sql(self.conn, "ALTER TABLE tickets ADD COLUMN merged_into_code TEXT;")
  }
  exec_sql(
    self.conn,
    "CREATE INDEX IF NOT EXISTS idx_tickets_merged_into ON tickets(merged_into_id);",
  )
}

///|
fn Store::count_table(
  self : Store,
  table : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM \{table}") catch {
    e => raise @plugin_kit.Internal("count \{table}: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("count \{table} step: \{@debug.to_string(e)}")
  }
  if has {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c.to_int()
  } else {
    0
  }
}

///|
fn Store::ensure_defaults(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now_iso = @plugin_kit.now_iso()

  for p in all_default_sla_policies() {
    let stmt = self.conn.prepare(
      "INSERT OR IGNORE INTO sla_policies (priority, first_response_minutes, resolution_minutes) VALUES (?1, ?2, ?3)",
    ) catch {
      e => raise @plugin_kit.Internal("seed sla: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, p.priority) catch { _ => () }
    stmt.bind(index=2, p.first_response_minutes.to_int64()) catch { _ => () }
    stmt.bind(index=3, p.resolution_minutes.to_int64()) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  }

  if self.count_table("queues") == 0 {
    let defaults = [
      ("q_tech", "技术故障", "系统报错、接口异常、功能故障排查", "#F04A4A", 1L),
      (
        "q_account",
        "账号与权限",
        "登录异常、角色授权、SSO 与组织架构同步",
        "#2F7AE5",
        2L,
      ),
      (
        "q_consult",
        "需求咨询",
        "产品使用指导、功能建议与定制集成咨询",
        "#84C56A",
        3L,
      ),
      (
        "q_billing",
        "账单与商务",
        "企业授权、发票开具、续费与商务合作",
        "#F5A524",
        4L,
      ),
    ]
    for d in defaults {
      let stmt = self.conn.prepare(
        "INSERT INTO queues (id, name, description, color, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
      ) catch {
        e => raise @plugin_kit.Internal("seed queue: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, d.0) catch { _ => () }
      stmt.bind(index=2, d.1) catch { _ => () }
      stmt.bind(index=3, d.2) catch { _ => () }
      stmt.bind(index=4, d.3) catch { _ => () }
      stmt.bind(index=5, d.4) catch { _ => () }
      stmt.bind(index=6, now_iso) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }
  }

  if self.count_table("canned_responses") == 0 {
    let defaults = [
      (
        "cr_received",
        "已收到并开始排查",
        "您好，我们已收到您的工单并分配给工程师处理。当前正在定位问题根因，有进展将第一时间同步您。",
        "首次响应",
      ),
      (
        "cr_need_info",
        "补充复现步骤与截图",
        "您好，为了更快为您定位问题，请帮忙补充以下信息：\n1. 操作发生的大致时间\n2. 浏览器或客户端版本号\n3. 报错截图或完整错误提示",
        "排查沟通",
      ),
      (
        "cr_fixed",
        "问题已修复请验证",
        "您好，相关问题已完成修复并上线，请刷新页面或重启客户端后验证。如确认正常，欢迎在下方为我们进行满意度评价；若仍有疑问请直接追问。",
        "结单回复",
      ),
      (
        "cr_permission",
        "权限已开通指引",
        "您好，您申请的对应权限已审批并开通，请重新登录后即可生效。如有其他权限调整需求请随时告知。",
        "账号权限",
      ),
    ]
    for d in defaults {
      let stmt = self.conn.prepare(
        "INSERT INTO canned_responses (id, title, content, category, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
      ) catch {
        e => raise @plugin_kit.Internal("seed canned: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, d.0) catch { _ => () }
      stmt.bind(index=2, d.1) catch { _ => () }
      stmt.bind(index=3, d.2) catch { _ => () }
      stmt.bind(index=4, d.3) catch { _ => () }
      stmt.bind(index=5, now_iso) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }
  }

  if self.get_setting("portal_settings") is None {
    let obj : Map[String, Json] = Map([])
    obj["enabled"] = Json::boolean(true)
    obj["title"] = Json::string("自助服务与工单提交门户")
    obj["subtitle"] = Json::string(
      "无需登录即可提交支持请求，并通过专属查询码实时跟踪处理进展。",
    )
    obj["defaultQueueId"] = Json::string("q_tech")
    self.set_setting_ignore("portal_settings", Json::object(obj).stringify())
  }

  if self.count_table("faq_articles") == 0 {
    let faqs = [
      (
        "faq_reset_pwd",
        "如何重置登录密码与解锁账号",
        "1. 在登录页点击「忘记密码」，输入绑定的企业邮箱获取 6 位验证码即可自助重置。\n2. 若连续输错密码 5 次触发临时锁定，请等待 15 分钟自动解锁，或联系团队管理员在「系统管理 → 成员管理」中一键解锁。",
        "密码,重置,登录,解锁,账号,忘记密码,password,login",
        "q_account",
        12L,
        5L,
      ),
      (
        "faq_pdf_font",
        "导出 PDF 中文乱码或格式异常排查",
        "1. 请确认服务端容器已安装中文字体包（如 fonts-noto-cjk）并在导出前刷新页面。\n2. 若使用浏览器「打印另存为 PDF」，建议切换至最新版 Chrome / Edge 并勾选「背景图形」。\n3. 如仍有异常，请提供导出时间与样例截图，我们将协助核查模板渲染日志。",
        "PDF,导出,乱码,中文,字体,报表,格式,export",
        "q_tech",
        8L,
        3L,
      ),
      (
        "faq_mobile_push",
        "移动端收不到推送通知排查步骤",
        "1. 检查手机系统「设置 → 通知」中是否已允许应用发送横幅与锁屏通知。\n2. 安卓设备请将应用加入电池优化白名单并允许后台自启动；iOS 设备请确认未开启专注/勿扰模式。\n3. 在移动端「我的 → 消息通知」中确认未开启「桌面在线时静音移动端」。",
        "推送,通知,iOS,Android,移动端,收不到,延迟,App,push",
        "q_tech",
        15L,
        4L,
      ),
      (
        "faq_perm_apply",
        "如何申请开通项目/知识库权限",
        "1. 项目成员权限：请联系对应项目的负责人，在项目右上角「设置 → 成员管理」中直接邀请加入。\n2. 知识库与 SSO 权限：请确认所属部门已同步至组织架构；如需跨部门只读或编辑权限，请在工单中注明目标空间名称与所需角色（只读/编辑/管理）。",
        "权限,项目,知识库,SSO,GitLab,开通,申请,成员,permission",
        "q_account",
        6L,
        2L,
      ),
    ]
    for f in faqs {
      let stmt = self.conn.prepare(
        "INSERT INTO faq_articles (id, title, content, keywords, queue_id, published, helpful_count, usage_count, updated_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, NULL, ?8, ?9)",
      ) catch {
        e => raise @plugin_kit.Internal("seed faq: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, f.0) catch { _ => () }
      stmt.bind(index=2, f.1) catch { _ => () }
      stmt.bind(index=3, f.2) catch { _ => () }
      stmt.bind(index=4, f.3) catch { _ => () }
      stmt.bind(index=5, f.4) catch { _ => () }
      stmt.bind(index=6, f.5) catch { _ => () }
      stmt.bind(index=7, f.6) catch { _ => () }
      stmt.bind(index=8, now_iso) catch { _ => () }
      stmt.bind(index=9, now_iso) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }
  }
}

///|
fn offset_minutes_iso(base_ms : Int64, delta_minutes : Int64) -> String {
  @plugin_kit.format_iso_ms(base_ms + delta_minutes * 60_000L)
}

///|
fn Store::insert_seed_ticket(
  self : Store,
  id : String,
  ticket_no : String,
  track_token : String,
  title : String,
  description : String,
  status : String,
  priority : String,
  queue_id : String,
  source : String,
  requester_type : String,
  requester_id : Int32, // -1 -> NULL
  requester_name : String,
  requester_email : String,
  assignee_id : Int32, // -1 -> NULL
  assignee_name : String,
  first_response_due_at : String,
  first_responded_at : String, // "" -> NULL
  resolution_due_at : String,
  resolved_at : String, // "" -> NULL
  closed_at : String, // "" -> NULL
  csat_score : Int32, // -1 -> NULL
  csat_comment : String,
  csat_submitted_at : String, // "" -> NULL
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO tickets (" +
    "id, ticket_no, track_token, title, description, status, priority, queue_id, " +
    "source, requester_type, requester_id, requester_name, requester_email, requester_avatar, " +
    "assignee_id, assignee_name, assignee_avatar, attachments_json, " +
    "first_response_due_at, first_responded_at, resolution_due_at, resolved_at, closed_at, " +
    "csat_score, csat_comment, csat_submitted_at, created_at, updated_at" +
    ") VALUES (" +
    "?1,?2,?3,?4,?5,?6,?7,?8," +
    "?9,?10,NULLIF(?11,-1),?12,?13,''," +
    "NULLIF(?14,-1),?15,'','[]'," +
    "?16,NULLIF(?17,''),?18,NULLIF(?19,''),NULLIF(?20,'')," +
    "NULLIF(?21,-1),?22,NULLIF(?23,''),?24,?25)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_seed_ticket: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, ticket_no) catch { _ => () }
  stmt.bind(index=3, track_token) catch { _ => () }
  stmt.bind(index=4, title) catch { _ => () }
  stmt.bind(index=5, description) catch { _ => () }
  stmt.bind(index=6, status) catch { _ => () }
  stmt.bind(index=7, priority) catch { _ => () }
  stmt.bind(index=8, queue_id) catch { _ => () }
  stmt.bind(index=9, source) catch { _ => () }
  stmt.bind(index=10, requester_type) catch { _ => () }
  stmt.bind(index=11, requester_id.to_int64()) catch { _ => () }
  stmt.bind(index=12, requester_name) catch { _ => () }
  stmt.bind(index=13, requester_email) catch { _ => () }
  stmt.bind(index=14, assignee_id.to_int64()) catch { _ => () }
  stmt.bind(index=15, assignee_name) catch { _ => () }
  stmt.bind(index=16, first_response_due_at) catch { _ => () }
  stmt.bind(index=17, first_responded_at) catch { _ => () }
  stmt.bind(index=18, resolution_due_at) catch { _ => () }
  stmt.bind(index=19, resolved_at) catch { _ => () }
  stmt.bind(index=20, closed_at) catch { _ => () }
  stmt.bind(index=21, csat_score.to_int64()) catch { _ => () }
  stmt.bind(index=22, csat_comment) catch { _ => () }
  stmt.bind(index=23, csat_submitted_at) catch { _ => () }
  stmt.bind(index=24, created_at) catch { _ => () }
  stmt.bind(index=25, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_seed_ticket step: \{@debug.to_string(e)}",
      )
  }
}

///|
fn Store::insert_comment_row(
  self : Store,
  id : String,
  ticket_id : String,
  visibility : String,
  author_type : String,
  author_id : Int32, // -1 -> NULL
  author_name : String,
  author_avatar : String,
  content : String,
  attachments_json : String,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO ticket_comments (" +
    "id, ticket_id, visibility, author_type, author_id, author_name, author_avatar, content, attachments_json, created_at" +
    ") VALUES (?1,?2,?3,?4,NULLIF(?5,-1),?6,?7,?8,?9,?10)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_comment: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, ticket_id) catch { _ => () }
  stmt.bind(index=3, visibility) catch { _ => () }
  stmt.bind(index=4, author_type) catch { _ => () }
  stmt.bind(index=5, author_id.to_int64()) catch { _ => () }
  stmt.bind(index=6, author_name) catch { _ => () }
  stmt.bind(index=7, author_avatar) catch { _ => () }
  stmt.bind(index=8, content) catch { _ => () }
  stmt.bind(index=9, attachments_json) catch { _ => () }
  stmt.bind(index=10, created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("insert_comment step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::seed_tickets_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("tickets") > 0 {
    return
  }
  let now_ms = @plugin_kit.now_ms()
  self.with_immediate_tx(() => {
    if self.count_table("tickets") > 0 {
      return
    }
    // 1. External portal ticket (demo-track-1001, 1 public + 1 internal comment)
    self.insert_seed_ticket(
      "tkt_demo_1001",
      "HD-1001",
      "demo-track-1001",
      "企业微信回调同步组织架构偶尔超时",
      "我们在工作区配置了企业微信通讯录同步，每天早上 9 点全量同步时偶尔提示网关超时（504），手动点一次又能成功，麻烦协助排查日志。",
      "open",
      "high",
      "q_tech",
      "portal",
      "external",
      -1,
      "林晨（星辰科技）",
      "linchen@star-tech.example.com",
      1,
      "系统坐席",
      offset_minutes_iso(now_ms, 35L),
      offset_minutes_iso(now_ms, -15L),
      offset_minutes_iso(now_ms, 420L),
      "",
      "",
      -1,
      "",
      "",
      offset_minutes_iso(now_ms, -25L),
      offset_minutes_iso(now_ms, -10L),
    )
    self.insert_comment_row(
      "cmt_demo_1001_1",
      "tkt_demo_1001",
      "public",
      "agent",
      1,
      "系统坐席",
      "",
      "您好林先生，已收到您反馈的组织架构同步超时问题。我们正在查看早高峰定时同步任务的网关超时配置，预计 2 小时内给出排查结论。",
      "[]",
      offset_minutes_iso(now_ms, -15L),
    )
    self.insert_comment_row(
      "cmt_demo_1001_2",
      "tkt_demo_1001",
      "internal",
      "agent",
      1,
      "系统坐席",
      "",
      "【内部备注】已检查租户规模约 1800 人，怀疑 nginx proxy_read_timeout 仅 60s，需联系后端研发确认异步分批队列。",
      "[]",
      offset_minutes_iso(now_ms, -10L),
    )

    // 2. In-progress P0 ticket with SLA warning (< 20% remaining)
    self.insert_seed_ticket(
      "tkt_demo_1002",
      "HD-1002",
      "demo-track-1002",
      "生产环境导出月度报表 PDF 出现中文乱码",
      "财务部反馈今天上午导出 11 月费用统计 PDF 时，表头中文全部变成方块，英文和数字显示正常，下午 3 点前需要提交董事会。",
      "in_progress",
      "urgent",
      "q_tech",
      "internal",
      "internal",
      2,
      "周敏",
      "zhoumin@company.local",
      1,
      "系统坐席",
      offset_minutes_iso(now_ms, -180L),
      offset_minutes_iso(now_ms, -195L),
      offset_minutes_iso(now_ms, 25L),
      "",
      "",
      -1,
      "",
      "",
      offset_minutes_iso(now_ms, -215L),
      offset_minutes_iso(now_ms, -20L),
    )
    self.insert_comment_row(
      "cmt_demo_1002_1",
      "tkt_demo_1002",
      "public",
      "agent",
      1,
      "系统坐席",
      "",
      "已紧急定位：最新容器镜像缺少中文字体包（fonts-noto-cjk），研发正在热更新镜像，预计 20 分钟内恢复。",
      "[]",
      offset_minutes_iso(now_ms, -195L),
    )
    self.insert_comment_row(
      "cmt_demo_1002_2",
      "tkt_demo_1002",
      "internal",
      "agent",
      1,
      "系统坐席",
      "",
      "【内部备注】已同步运维团队构建补丁包，建议同步转一个研发任务补齐 CI 字体检查。",
      "[]",
      offset_minutes_iso(now_ms, -20L),
    )

    // 3. Pending customer ticket
    self.insert_seed_ticket(
      "tkt_demo_1003",
      "HD-1003",
      "demo-track-1003",
      "新入职研发同事开通 GitLab SSO 与项目只读权限",
      "新同事张浩（zhanghao@company.local）已入职，需开通代码库 SSO 登录及「核心产品」项目成员权限。",
      "pending_customer",
      "normal",
      "q_account",
      "internal",
      "internal",
      3,
      "陈宇",
      "chenyu@company.local",
      1,
      "系统坐席",
      offset_minutes_iso(now_ms, -600L),
      offset_minutes_iso(now_ms, -720L),
      offset_minutes_iso(now_ms, 720L),
      "",
      "",
      -1,
      "",
      "",
      offset_minutes_iso(now_ms, -780L),
      offset_minutes_iso(now_ms, -120L),
    )
    self.insert_comment_row(
      "cmt_demo_1003_1",
      "tkt_demo_1003",
      "public",
      "agent",
      1,
      "系统坐席",
      "",
      "您好，GitLab SSO 账号已初始化完成，请确认张浩是否需要同时加入「移动端子项目」仓库组？",
      "[]",
      offset_minutes_iso(now_ms, -720L),
    )

    // 4. Resolved ticket with 5-star CSAT
    self.insert_seed_ticket(
      "tkt_demo_1004",
      "HD-1004",
      "demo-track-1004",
      "咨询年度企业版增购 50 个席位与增值税专票开具",
      "我们团队近期扩编，计划在现有年度订阅基础上增购 50 个席位，请问按剩余周期折算的费用如何计算，以及开票需要提供哪些资料？",
      "resolved",
      "normal",
      "q_billing",
      "portal",
      "external",
      -1,
      "王雪（云帆互联）",
      "wangxue@yunfan.example.com",
      1,
      "系统坐席",
      offset_minutes_iso(now_ms, -2600L),
      offset_minutes_iso(now_ms, -2800L),
      offset_minutes_iso(now_ms, -1440L),
      offset_minutes_iso(now_ms, -2100L),
      "",
      5,
      "响应非常迅速，报价单和开票指引清晰明了，点赞！",
      offset_minutes_iso(now_ms, -1900L),
      offset_minutes_iso(now_ms, -2880L),
      offset_minutes_iso(now_ms, -1900L),
    )
    self.insert_comment_row(
      "cmt_demo_1004_1",
      "tkt_demo_1004",
      "public",
      "agent",
      1,
      "系统坐席",
      "",
      "您好王女士，增购席位按剩余服务天数折算，已将正式报价单与专票信息模板发至您的邮箱，确认后即可为您即时扩容。",
      "[]",
      offset_minutes_iso(now_ms, -2800L),
    )

    // 5. Unassigned P0 SLA breached ticket
    self.insert_seed_ticket(
      "tkt_demo_1005",
      "HD-1005",
      "demo-track-1005",
      "移动端 iOS App 推送通知偶发延迟超过 10 分钟",
      "多名销售同事反馈 iOS 端在后台静默 1 小时后，新消息推送会延迟 10-15 分钟才弹出，重启 App 后正常。",
      "open",
      "urgent",
      "q_tech",
      "internal",
      "internal",
      4,
      "赵琳",
      "zhaolin@company.local",
      -1,
      "",
      offset_minutes_iso(now_ms, -20L),
      "",
      offset_minutes_iso(now_ms, 190L),
      "",
      "",
      -1,
      "",
      "",
      offset_minutes_iso(now_ms, -50L),
      offset_minutes_iso(now_ms, -50L),
    )

    // 6. Closed ticket with 4-star CSAT
    self.insert_seed_ticket(
      "tkt_demo_1006",
      "HD-1006",
      "demo-track-1006",
      "希望支持将工单自动同步到项目看板的自定义列",
      "目前一键转为任务非常好用，想咨询后续是否支持按工单队列自动匹配默认项目和看板列？",
      "closed",
      "low",
      "q_consult",
      "internal",
      "internal",
      5,
      "刘洋",
      "liuyang@company.local",
      1,
      "系统坐席",
      offset_minutes_iso(now_ms, -5000L),
      offset_minutes_iso(now_ms, -5400L),
      offset_minutes_iso(now_ms, -1400L),
      offset_minutes_iso(now_ms, -4200L),
      offset_minutes_iso(now_ms, -3800L),
      4,
      "需求已记录，期待后续版本上线。",
      offset_minutes_iso(now_ms, -3900L),
      offset_minutes_iso(now_ms, -5500L),
      offset_minutes_iso(now_ms, -3800L),
    )
    self.insert_comment_row(
      "cmt_demo_1006_1",
      "tkt_demo_1006",
      "public",
      "agent",
      1,
      "系统坐席",
      "",
      "感谢建议！该需求已纳入 Q2 路由规划，届时将支持按队列配置默认协作项目与自动化规则。",
      "[]",
      offset_minutes_iso(now_ms, -5400L),
    )

    self.set_setting("ticket_seq", "1006")
  })
}

///|
// ---- sys_settings helpers ----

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
    Some(stmt.column(index=0) catch { _ => "" })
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
fn Store::set_setting_ignore(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO sys_settings (key, value) VALUES (?1, ?2)",
  ) catch {
    e =>
      raise @plugin_kit.Internal("set_setting_ignore: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  stmt.bind(index=2, value) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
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
  let obj : Map[String, Json] = Map([])
  obj["userid"] = match cfg.userid {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["token"] = match cfg.token {
    Some(t) => Json::string(t)
    None => Json::null()
  }
  obj["name"] = Json::string(cfg.name)
  self.set_setting("bot_config", Json::object(obj).stringify())
}

///|
pub fn Store::get_known_admin_agent_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  match self.get_setting("known_admin_agent_ids") {
    None => []
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return [] }
      match parsed {
        Array(items) => {
          let seen : Map[Int32, Bool] = Map([])
          let out : Array[Int32] = []
          for item in items {
            let v : Int32 = match item {
              Number(n, ..) => n.to_int()
              String(s) => parse_int32(s).unwrap_or(0)
              _ => 0
            }
            if v > 0 && !seen.contains(v) {
              seen[v] = true
              out.push(v)
            }
          }
          out
        }
        _ => []
      }
    }
  }
}

///|
pub fn Store::record_known_admin_agent_id(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let existing = self.get_known_admin_agent_ids()
  for id in existing {
    if id == userid {
      return
    }
  }
  existing.push(userid)
  let trimmed = if existing.length() > 30 {
    existing[existing.length() - 30:].to_owned()
  } else {
    existing
  }
  let arr = Json::array(trimmed.map(id => Json::number(id.to_double())))
  self.set_setting("known_admin_agent_ids", arr.stringify())
}

///|
pub fn Store::get_portal_settings(
  self : Store,
) -> PortalSettings raise @plugin_kit.ApiFail {
  let defaults : PortalSettings = {
    enabled: true,
    title: "自助服务与工单提交门户",
    subtitle: "无需登录即可提交支持请求，并通过专属查询码实时跟踪处理进展。",
    default_queue_id: "q_tech",
    logo_url: "",
  }
  match self.get_setting("portal_settings") {
    None => defaults
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return defaults }
      match parsed {
        Object(m) => {
          let enabled = match m.get("enabled") {
            Some(False) => false
            _ => true
          }
          let title = match json_opt_str(m, "title") {
            Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
            _ => defaults.title
          }
          let subtitle = match json_opt_str(m, "subtitle") {
            Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
            _ => defaults.subtitle
          }
          let default_queue_id = match json_opt_str(m, "defaultQueueId") {
            Some(s) if s != "" => s
            _ => defaults.default_queue_id
          }
          let logo_url = match json_opt_str(m, "logoUrl") {
            Some(s) => s.trim().to_owned()
            None => ""
          }
          { enabled, title, subtitle, default_queue_id, logo_url }
        }
        _ => defaults
      }
    }
  }
}

///|
pub fn Store::update_portal_settings(
  self : Store,
  body : Map[String, Json],
) -> PortalSettings raise @plugin_kit.ApiFail {
  let cur = self.get_portal_settings()
  let enabled = match json_opt_bool(body, "enabled") {
    Some(b) => b
    None => cur.enabled
  }
  let title = match json_opt_str(body, "title") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => cur.title
  }
  let subtitle = match json_opt_str(body, "subtitle") {
    Some(s) => s.trim().to_owned()
    None => cur.subtitle
  }
  let default_queue_id = match json_opt_str(body, "defaultQueueId") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => cur.default_queue_id
  }
  let logo_url = match json_opt_str(body, "logoUrl") {
    Some(s) => s.trim().to_owned()
    None => cur.logo_url
  }
  let next : PortalSettings = {
    enabled,
    title,
    subtitle,
    default_queue_id,
    logo_url,
  }
  self.set_setting("portal_settings", next.to_json().stringify())
  next
}

///|
// ---- Queues ----

fn parse_int_array_json(raw : String) -> Array[Int32] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let raw_ids : Array[Int32] = []
      for item in items {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 {
              raw_ids.push(v)
            }
          }
          String(s) =>
            if parse_int32(s) is Some(v) && v > 0 {
              raw_ids.push(v)
            }
          _ => ()
        }
      }
      normalize_candidate_ids(raw_ids)
    }
    _ => []
  }
}

///|
fn read_queue_row(stmt : @sqlite3.Statement) -> QueueItem {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let name : String = stmt.column(index=1) catch { _ => "" }
  let description : String = stmt.column(index=2) catch { _ => "" }
  let color : String = stmt.column(index=3) catch { _ => "#84C56A" }
  let sort_order : Int64 = stmt.column(index=4) catch { _ => 0L }
  let raw_mode : String = stmt.column(index=5) catch { _ => "manual" }
  let agents_raw : String = stmt.column(index=6) catch { _ => "[]" }
  let last_uid : Int64 = stmt.column(index=7) catch { _ => -1L }
  let created_at : String = stmt.column(index=8) catch { _ => "" }
  {
    id,
    name,
    description,
    color: if color == "" { "#84C56A" } else { color },
    sort_order: sort_order.to_int(),
    assign_mode: if is_valid_assign_mode(raw_mode) { raw_mode } else { "manual" },
    agent_user_ids: parse_int_array_json(agents_raw),
    last_assigned_user_id: if last_uid > 0L { Some(last_uid.to_int()) } else { None },
    created_at,
  }
}

///|
const QUEUE_SELECT : String = "SELECT id, name, description, color, sort_order, COALESCE(assign_mode, 'manual'), COALESCE(agent_user_ids, '[]'), COALESCE(last_assigned_user_id, -1), created_at FROM queues"

///|
pub fn Store::list_queues(
  self : Store,
) -> Array[QueueItem] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "\{QUEUE_SELECT} ORDER BY sort_order ASC, created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_queues: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[QueueItem] = []
  while (stmt.step() catch {
          e =>
            raise @plugin_kit.Internal(
              "list_queues step: \{@debug.to_string(e)}",
            )
        }) {
    out.push(read_queue_row(stmt))
  }
  out
}

///|
pub fn Store::get_queue_by_id(
  self : Store,
  id : String,
) -> QueueItem? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("\{QUEUE_SELECT} WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("get_queue_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_queue_by_id step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_queue_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_queue(
  self : Store,
  name : String,
  description~ : String = "",
  color~ : String = "#84C56A",
  assign_mode~ : String = "manual",
  agent_user_ids~ : Array[Int32] = [],
) -> QueueItem raise @plugin_kit.ApiFail {
  let id = "q_" + self.random_hex_sync(6)
  let now_iso = @plugin_kit.now_iso()
  let max_stmt = self.conn.prepare(
    "SELECT COALESCE(MAX(sort_order), 0) FROM queues",
  ) catch {
    e => raise @plugin_kit.Internal("max_order: \{@debug.to_string(e)}")
  }
  let mut max_order : Int32 = 0
  if (max_stmt.step() catch { _ => false }) {
    let m : Int64 = max_stmt.column(index=0) catch { _ => 0L }
    max_order = m.to_int()
  }
  max_stmt.finalize() catch { _ => () }

  let mode = if is_valid_assign_mode(assign_mode) { assign_mode } else { "manual" }
  let agents = normalize_candidate_ids(agent_user_ids)
  let agents_json = Json::array(
    agents.map(uid => Json::number(uid.to_double())),
  ).stringify()
  let clean_color = if color.trim().to_owned() == "" {
    "#84C56A"
  } else {
    color.trim().to_owned()
  }

  let stmt = self.conn.prepare(
    "INSERT INTO queues (id, name, description, color, sort_order, assign_mode, agent_user_ids, last_assigned_user_id, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,NULL,?8)",
  ) catch {
    e => raise @plugin_kit.Internal("create_queue: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, name.trim().to_owned()) catch { _ => () }
  stmt.bind(index=3, description.trim().to_owned()) catch { _ => () }
  stmt.bind(index=4, clean_color) catch { _ => () }
  stmt.bind(index=5, (max_order + 1).to_int64()) catch { _ => () }
  stmt.bind(index=6, mode) catch { _ => () }
  stmt.bind(index=7, agents_json) catch { _ => () }
  stmt.bind(index=8, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_queue step: \{@debug.to_string(e)}")
  }
  {
    id,
    name: name.trim().to_owned(),
    description: description.trim().to_owned(),
    color: clean_color,
    sort_order: max_order + 1,
    assign_mode: mode,
    agent_user_ids: agents,
    last_assigned_user_id: None,
    created_at: now_iso,
  }
}

///|
pub fn Store::update_queue(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> QueueItem? raise @plugin_kit.ApiFail {
  let existing = match self.get_queue_by_id(id) {
    Some(q) => q
    None => return None
  }
  let name = match json_opt_str(body, "name") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.name
  }
  let description = match json_opt_str(body, "description") {
    Some(s) => s.trim().to_owned()
    None => existing.description
  }
  let color = match json_opt_str(body, "color") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.color
  }
  let assign_mode = match json_opt_str(body, "assignMode") {
    Some(s) if is_valid_assign_mode(s) => s
    _ => existing.assign_mode
  }
  let agent_user_ids = match json_int_array(body, "agentUserIds") {
    Some(ids) => normalize_candidate_ids(ids)
    None => existing.agent_user_ids
  }
  let agents_json = Json::array(
    agent_user_ids.map(uid => Json::number(uid.to_double())),
  ).stringify()

  let stmt = self.conn.prepare(
    "UPDATE queues SET name = ?1, description = ?2, color = ?3, assign_mode = ?4, agent_user_ids = ?5 WHERE id = ?6",
  ) catch {
    e => raise @plugin_kit.Internal("update_queue: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, name) catch { _ => () }
  stmt.bind(index=2, description) catch { _ => () }
  stmt.bind(index=3, color) catch { _ => () }
  stmt.bind(index=4, assign_mode) catch { _ => () }
  stmt.bind(index=5, agents_json) catch { _ => () }
  stmt.bind(index=6, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_queue step: \{@debug.to_string(e)}")
  }
  Some({
    ..existing,
    name,
    description,
    color,
    assign_mode,
    agent_user_ids,
  })
}

///|
pub fn Store::delete_queue(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  if self.count_table("queues") <= 1 {
    raise @plugin_kit.BadRequest("MIN_QUEUE_REQUIRED", "至少需要保留一个分类队列")
  }
  let fb_stmt = self.conn.prepare(
    "SELECT id FROM queues WHERE id != ?1 ORDER BY sort_order ASC LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("delete_queue fb: \{@debug.to_string(e)}")
  }
  fb_stmt.bind(index=1, id) catch { _ => () }
  let fallback_id : String = if (fb_stmt.step() catch { _ => false }) {
    fb_stmt.column(index=0) catch { _ => "" }
  } else {
    ""
  }
  fb_stmt.finalize() catch { _ => () }
  if fallback_id == "" {
    return false
  }
  let mut deleted = false
  self.with_immediate_tx(() => {
    let upd = self.conn.prepare(
      "UPDATE tickets SET queue_id = ?1 WHERE queue_id = ?2",
    ) catch {
      e =>
        raise @plugin_kit.Internal("delete_queue upd: \{@debug.to_string(e)}")
    }
    defer (upd.finalize() catch { _ => () })
    upd.bind(index=1, fallback_id) catch { _ => () }
    upd.bind(index=2, id) catch { _ => () }
    let _ = upd.step() catch { _ => false }

    let del = self.conn.prepare("DELETE FROM queues WHERE id = ?1") catch {
      e =>
        raise @plugin_kit.Internal("delete_queue del: \{@debug.to_string(e)}")
    }
    defer (del.finalize() catch { _ => () })
    del.bind(index=1, id) catch { _ => () }
    let _ = del.step() catch { _ => false }
    deleted = (self.conn.changes() catch { _ => 0 }) > 0
  })
  deleted
}

///|
/// Transactionally pick an agent for `queue_id` and update `queues.last_assigned_user_id`.
pub fn Store::auto_assign_for_queue(
  self : Store,
  queue_id : String,
) -> AutoAssignResult? raise @plugin_kit.ApiFail {
  let mut result : AutoAssignResult? = None
  self.with_immediate_tx(() => {
    let q = match self.get_queue_by_id(queue_id) {
      Some(v) => v
      None => return
    }
    if q.assign_mode == "manual" {
      return
    }
    let candidates = if !q.agent_user_ids.is_empty() {
      q.agent_user_ids
    } else {
      let combined : Array[Int32] = []
      for id in self.agent_user_ids {
        combined.push(id)
      }
      for id in self.get_known_admin_agent_ids() {
        combined.push(id)
      }
      normalize_candidate_ids(combined)
    }
    if candidates.is_empty() {
      return
    }

    let picked : Int32? = if q.assign_mode == "round_robin" {
      pick_round_robin(candidates, q.last_assigned_user_id)
    } else if q.assign_mode == "least_loaded" {
      let loads : Map[Int32, Int32] = Map([])
      let lstmt = self.conn.prepare(
        "SELECT assignee_id, COUNT(*) FROM tickets WHERE status IN ('open', 'in_progress', 'pending_customer') AND assignee_id IS NOT NULL GROUP BY assignee_id",
      ) catch {
        e => raise @plugin_kit.Internal("load counts: \{@debug.to_string(e)}")
      }
      defer (lstmt.finalize() catch { _ => () })
      while (lstmt.step() catch { _ => false }) {
        let uid : Int64 = lstmt.column(index=0) catch { _ => 0L }
        let cnt : Int64 = lstmt.column(index=1) catch { _ => 0L }
        if uid > 0L {
          loads[uid.to_int()] = cnt.to_int()
        }
      }
      pick_least_loaded(candidates, loads, q.last_assigned_user_id)
    } else {
      None
    }

    if picked is Some(uid) {
      let ustmt = self.conn.prepare(
        "UPDATE queues SET last_assigned_user_id = ?1 WHERE id = ?2",
      ) catch {
        e =>
          raise @plugin_kit.Internal("update cursor: \{@debug.to_string(e)}")
      }
      defer (ustmt.finalize() catch { _ => () })
      ustmt.bind(index=1, uid.to_int64()) catch { _ => () }
      ustmt.bind(index=2, q.id) catch { _ => () }
      let _ = ustmt.step() catch { _ => false }
      result = Some({ assignee_id: uid, strategy: q.assign_mode })
    }
  })
  result
}

///|
// ---- SLA Policies ----

pub fn Store::list_sla_policies(
  self : Store,
) -> Array[SlaPolicy] raise @plugin_kit.ApiFail {
  let map : Map[String, SlaPolicy] = Map([])
  let stmt = self.conn.prepare(
    "SELECT priority, first_response_minutes, resolution_minutes FROM sla_policies",
  ) catch {
    e => raise @plugin_kit.Internal("list_sla: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    let p : String = stmt.column(index=0) catch { _ => "" }
    let fr : Int64 = stmt.column(index=1) catch { _ => 60L }
    let res : Int64 = stmt.column(index=2) catch { _ => 480L }
    if p != "" {
      map[p] = {
        priority: p,
        first_response_minutes: fr.to_int(),
        resolution_minutes: res.to_int(),
      }
    }
  }
  let order = ["urgent", "high", "normal", "low"]
  order.map(p => map.get(p).unwrap_or(default_sla_policy(p)))
}

///|
pub fn Store::get_sla_policy(
  self : Store,
  priority : String,
) -> SlaPolicy raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT priority, first_response_minutes, resolution_minutes FROM sla_policies WHERE priority = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_sla: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, priority) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    let p : String = stmt.column(index=0) catch { _ => priority }
    let fr : Int64 = stmt.column(index=1) catch { _ => 240L }
    let res : Int64 = stmt.column(index=2) catch { _ => 1440L }
    {
      priority: p,
      first_response_minutes: fr.to_int(),
      resolution_minutes: res.to_int(),
    }
  } else {
    default_sla_policy(priority)
  }
}

///|
pub fn Store::update_sla_policies(
  self : Store,
  policies : Array[SlaPolicy],
) -> Array[SlaPolicy] raise @plugin_kit.ApiFail {
  self.with_immediate_tx(() => {
    for p in policies {
      if !is_valid_priority(p.priority) {
        continue
      }
      let fr = if p.first_response_minutes < 5 {
        5
      } else if p.first_response_minutes > 43200 {
        43200
      } else {
        p.first_response_minutes
      }
      let res = if p.resolution_minutes < fr {
        fr
      } else if p.resolution_minutes > 129600 {
        129600
      } else {
        p.resolution_minutes
      }
      let stmt = self.conn.prepare(
        "INSERT OR REPLACE INTO sla_policies (priority, first_response_minutes, resolution_minutes) VALUES (?1, ?2, ?3)",
      ) catch {
        e => raise @plugin_kit.Internal("update_sla: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, p.priority) catch { _ => () }
      stmt.bind(index=2, fr.to_int64()) catch { _ => () }
      stmt.bind(index=3, res.to_int64()) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }
  })
  self.list_sla_policies()
}

///|
// ---- Canned Responses ----

pub fn Store::list_canned_responses(
  self : Store,
) -> Array[CannedResponse] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, title, content, category, created_at FROM canned_responses ORDER BY created_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_canned: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[CannedResponse] = []
  while (stmt.step() catch { _ => false }) {
    let id : String = stmt.column(index=0) catch { _ => "" }
    let title : String = stmt.column(index=1) catch { _ => "" }
    let content : String = stmt.column(index=2) catch { _ => "" }
    let category : String = stmt.column(index=3) catch { _ => "通用" }
    let created_at : String = stmt.column(index=4) catch { _ => "" }
    out.push({ id, title, content, category, created_at })
  }
  out
}

///|
pub fn Store::create_canned_response(
  self : Store,
  title : String,
  content : String,
  category~ : String = "通用",
) -> CannedResponse raise @plugin_kit.ApiFail {
  let id = "cr_" + self.random_hex_sync(6)
  let now_iso = @plugin_kit.now_iso()
  let clean_cat = if category.trim().to_owned() == "" {
    "通用"
  } else {
    category.trim().to_owned()
  }
  let item : CannedResponse = {
    id,
    title: title.trim().to_owned(),
    content: content.trim().to_owned(),
    category: clean_cat,
    created_at: now_iso,
  }
  let stmt = self.conn.prepare(
    "INSERT INTO canned_responses (id, title, content, category, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
  ) catch {
    e => raise @plugin_kit.Internal("create_canned: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, item.id) catch { _ => () }
  stmt.bind(index=2, item.title) catch { _ => () }
  stmt.bind(index=3, item.content) catch { _ => () }
  stmt.bind(index=4, item.category) catch { _ => () }
  stmt.bind(index=5, item.created_at) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  item
}

///|
pub fn Store::update_canned_response(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> CannedResponse? raise @plugin_kit.ApiFail {
  let sel = self.conn.prepare(
    "SELECT id, title, content, category, created_at FROM canned_responses WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_canned: \{@debug.to_string(e)}")
  }
  sel.bind(index=1, id) catch { _ => () }
  if !(sel.step() catch { _ => false }) {
    sel.finalize() catch { _ => () }
    return None
  }
  let cur_title : String = sel.column(index=1) catch { _ => "" }
  let cur_content : String = sel.column(index=2) catch { _ => "" }
  let cur_cat : String = sel.column(index=3) catch { _ => "通用" }
  let created_at : String = sel.column(index=4) catch { _ => "" }
  sel.finalize() catch { _ => () }

  let title = match json_opt_str(body, "title") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => cur_title
  }
  let content = match json_opt_str(body, "content") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => cur_content
  }
  let category = match json_opt_str(body, "category") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => cur_cat
  }
  let upd = self.conn.prepare(
    "UPDATE canned_responses SET title = ?1, content = ?2, category = ?3 WHERE id = ?4",
  ) catch {
    e => raise @plugin_kit.Internal("update_canned: \{@debug.to_string(e)}")
  }
  defer (upd.finalize() catch { _ => () })
  upd.bind(index=1, title) catch { _ => () }
  upd.bind(index=2, content) catch { _ => () }
  upd.bind(index=3, category) catch { _ => () }
  upd.bind(index=4, id) catch { _ => () }
  let _ = upd.step() catch { _ => false }
  Some({ id, title, content, category, created_at })
}

///|
pub fn Store::delete_canned_response(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM canned_responses WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_canned: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  (self.conn.changes() catch { _ => 0 }) > 0
}

///|
// ---- FAQs ----

const FAQ_SELECT : String = "SELECT id, title, content, keywords, COALESCE(queue_id, ''), published, helpful_count, usage_count, COALESCE(updated_by, -1), created_at, updated_at FROM faq_articles"

///|
fn read_faq_row(stmt : @sqlite3.Statement) -> FaqArticle {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let title : String = stmt.column(index=1) catch { _ => "" }
  let content : String = stmt.column(index=2) catch { _ => "" }
  let keywords : String = stmt.column(index=3) catch { _ => "" }
  let qid : String = stmt.column(index=4) catch { _ => "" }
  let pub_i : Int64 = stmt.column(index=5) catch { _ => 1L }
  let helpful : Int64 = stmt.column(index=6) catch { _ => 0L }
  let usage : Int64 = stmt.column(index=7) catch { _ => 0L }
  let upd_by : Int64 = stmt.column(index=8) catch { _ => -1L }
  let created_at : String = stmt.column(index=9) catch { _ => "" }
  let updated_at : String = stmt.column(index=10) catch { _ => "" }
  {
    id,
    title,
    content,
    keywords,
    queue_id: if qid == "" { None } else { Some(qid) },
    published: pub_i == 1L,
    helpful_count: helpful.to_int(),
    usage_count: usage.to_int(),
    updated_by: if upd_by > 0L { Some(upd_by.to_int()) } else { None },
    created_at,
    updated_at,
  }
}

///|
pub fn Store::list_faqs(
  self : Store,
  published_only~ : Bool = false,
) -> Array[FaqArticle] raise @plugin_kit.ApiFail {
  let sql = if published_only {
    "\{FAQ_SELECT} WHERE published = 1 ORDER BY helpful_count DESC, updated_at DESC"
  } else {
    "\{FAQ_SELECT} ORDER BY updated_at DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_faqs: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[FaqArticle] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_faq_row(stmt))
  }
  out
}

///|
pub fn Store::get_faq_by_id(
  self : Store,
  id : String,
) -> FaqArticle? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("\{FAQ_SELECT} WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("get_faq: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_faq_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_faq(
  self : Store,
  title : String,
  content : String,
  keywords~ : String = "",
  queue_id~ : String? = None,
  published~ : Bool = true,
  updated_by~ : Int32? = None,
) -> FaqArticle raise @plugin_kit.ApiFail {
  let id = "faq_" + self.random_hex_sync(6)
  let now_iso = @plugin_kit.now_iso()
  let q_val = queue_id.unwrap_or("")
  let ub_val = updated_by.unwrap_or(-1)
  let stmt = self.conn.prepare(
    "INSERT INTO faq_articles (id, title, content, keywords, queue_id, published, helpful_count, usage_count, updated_by, created_at, updated_at) VALUES (?1,?2,?3,?4,NULLIF(?5,''),?6,0,0,NULLIF(?7,-1),?8,?9)",
  ) catch {
    e => raise @plugin_kit.Internal("create_faq: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, title.trim().to_owned()) catch { _ => () }
  stmt.bind(index=3, content.trim().to_owned()) catch { _ => () }
  stmt.bind(index=4, keywords.trim().to_owned()) catch { _ => () }
  stmt.bind(index=5, q_val) catch { _ => () }
  stmt.bind(index=6, if published { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=7, ub_val.to_int64()) catch { _ => () }
  stmt.bind(index=8, now_iso) catch { _ => () }
  stmt.bind(index=9, now_iso) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.get_faq_by_id(id).unwrap()
}

///|
pub fn Store::update_faq(
  self : Store,
  id : String,
  body : Map[String, Json],
  updated_by~ : Int32? = None,
) -> FaqArticle? raise @plugin_kit.ApiFail {
  let existing = match self.get_faq_by_id(id) {
    Some(f) => f
    None => return None
  }
  let now_iso = @plugin_kit.now_iso()
  let title = match json_opt_str(body, "title") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.title
  }
  let content = match json_opt_str(body, "content") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.content
  }
  let keywords = match json_opt_str(body, "keywords") {
    Some(s) => s.trim().to_owned()
    None => existing.keywords
  }
  let queue_id : String? = match body.get("queueId") {
    Some(Null) => None
    Some(String(s)) =>
      if s.trim().to_owned() == "" { None } else { Some(s.trim().to_owned()) }
    _ => existing.queue_id
  }
  let published = match json_opt_bool(body, "published") {
    Some(b) => b
    None => existing.published
  }
  let ub = match updated_by {
    Some(u) => Some(u)
    None => existing.updated_by
  }
  let stmt = self.conn.prepare(
    "UPDATE faq_articles SET title = ?1, content = ?2, keywords = ?3, queue_id = NULLIF(?4,''), published = ?5, updated_by = NULLIF(?6,-1), updated_at = ?7 WHERE id = ?8",
  ) catch {
    e => raise @plugin_kit.Internal("update_faq: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, title) catch { _ => () }
  stmt.bind(index=2, content) catch { _ => () }
  stmt.bind(index=3, keywords) catch { _ => () }
  stmt.bind(index=4, queue_id.unwrap_or("")) catch { _ => () }
  stmt.bind(index=5, if published { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=6, ub.unwrap_or(-1).to_int64()) catch { _ => () }
  stmt.bind(index=7, now_iso) catch { _ => () }
  stmt.bind(index=8, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.get_faq_by_id(id)
}

///|
pub fn Store::delete_faq(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM faq_articles WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_faq: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  (self.conn.changes() catch { _ => 0 }) > 0
}

///|
pub fn Store::increment_faq_helpful(
  self : Store,
  id : String,
) -> FaqArticle? raise @plugin_kit.ApiFail {
  let existing = match self.get_faq_by_id(id) {
    Some(f) if f.published => f
    _ => return None
  }
  let stmt = self.conn.prepare(
    "UPDATE faq_articles SET helpful_count = helpful_count + 1 WHERE id = ?1 AND published = 1",
  ) catch {
    e => raise @plugin_kit.Internal("inc_faq_helpful: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, existing.id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.get_faq_by_id(existing.id)
}

///|
pub fn Store::increment_faq_usage(
  self : Store,
  id : String,
) -> FaqArticle? raise @plugin_kit.ApiFail {
  let existing = match self.get_faq_by_id(id) {
    Some(f) => f
    None => return None
  }
  let stmt = self.conn.prepare(
    "UPDATE faq_articles SET usage_count = usage_count + 1 WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("inc_faq_usage: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, existing.id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.get_faq_by_id(existing.id)
}

///|
pub fn Store::suggest_public_faqs(
  self : Store,
  query : String,
  queue_id : String?,
) -> Array[FaqArticle] raise @plugin_kit.ApiFail {
  let candidates = self.list_faqs(published_only=true)
  rank_public_faqs(candidates, query, queue_id)
}

///|
// ---- Uploaded files ----

pub fn Store::insert_uploaded_file(
  self : Store,
  rec : StoredFileRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO uploaded_files (id, ticket_id, kind, original_name, stored_name, mime_type, size, created_at) VALUES (?1, NULLIF(?2,''), ?3, ?4, ?5, ?6, ?7, ?8)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_upload: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, rec.id) catch { _ => () }
  stmt.bind(index=2, rec.ticket_id.unwrap_or("")) catch { _ => () }
  stmt.bind(index=3, rec.kind) catch { _ => () }
  stmt.bind(index=4, rec.original_name) catch { _ => () }
  stmt.bind(index=5, rec.stored_name) catch { _ => () }
  stmt.bind(index=6, rec.mime_type) catch { _ => () }
  stmt.bind(index=7, rec.size.to_int64()) catch { _ => () }
  stmt.bind(index=8, rec.created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("insert_upload step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_uploaded_file(
  self : Store,
  id : String,
) -> StoredFileRecord? raise @plugin_kit.ApiFail {
  if !is_valid_upload_id(id) {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT id, COALESCE(ticket_id, ''), kind, original_name, stored_name, mime_type, size, created_at FROM uploaded_files WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_upload: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  let tid : String = stmt.column(index=1) catch { _ => "" }
  let sz : Int64 = stmt.column(index=6) catch { _ => 0L }
  Some({
    id: stmt.column(index=0) catch { _ => "" },
    ticket_id: if tid == "" { None } else { Some(tid) },
    kind: stmt.column(index=2) catch { _ => "file" },
    original_name: stmt.column(index=3) catch { _ => "" },
    stored_name: stmt.column(index=4) catch { _ => "" },
    mime_type: stmt.column(index=5) catch { _ => "application/octet-stream" },
    size: sz.to_int(),
    created_at: stmt.column(index=7) catch { _ => "" },
  })
}

///|
// ---- Tickets & Comments ----

const TICKET_COLS : String = "t.id, t.ticket_no, t.track_token, t.title, t.description, t.status, t.priority, t.queue_id, t.source, t.requester_type, COALESCE(t.requester_id, -1), t.requester_name, t.requester_email, t.requester_avatar, COALESCE(t.assignee_id, -1), t.assignee_name, t.assignee_avatar, t.attachments_json, t.first_response_due_at, COALESCE(t.first_responded_at, ''), t.resolution_due_at, COALESCE(t.resolved_at, ''), COALESCE(t.closed_at, ''), COALESCE(t.csat_score, -1), t.csat_comment, COALESCE(t.csat_submitted_at, ''), COALESCE(t.merged_into_id, ''), COALESCE(t.merged_into_code, ''), t.created_at, t.updated_at"

///|
fn Store::build_queue_map(
  self : Store,
) -> Map[String, (String, String)] raise @plugin_kit.ApiFail {
  let map : Map[String, (String, String)] = Map([])
  for q in self.list_queues() {
    map[q.id] = (q.name, q.color)
  }
  map
}

///|
fn read_ticket_row(
  stmt : @sqlite3.Statement,
  queue_map : Map[String, (String, String)],
  now_ms : Int64,
  has_comment_count : Bool,
) -> Ticket {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let ticket_no : String = stmt.column(index=1) catch { _ => "" }
  let track_token : String = stmt.column(index=2) catch { _ => "" }
  let title : String = stmt.column(index=3) catch { _ => "" }
  let description : String = stmt.column(index=4) catch { _ => "" }
  let status : String = stmt.column(index=5) catch { _ => "open" }
  let priority : String = stmt.column(index=6) catch { _ => "normal" }
  let queue_id : String = stmt.column(index=7) catch { _ => "q_tech" }
  let source : String = stmt.column(index=8) catch { _ => "internal" }
  let requester_type : String = stmt.column(index=9) catch { _ => "internal" }
  let req_id_i : Int64 = stmt.column(index=10) catch { _ => -1L }
  let requester_name : String = stmt.column(index=11) catch { _ => "" }
  let requester_email : String = stmt.column(index=12) catch { _ => "" }
  let requester_avatar : String = stmt.column(index=13) catch { _ => "" }
  let asg_id_i : Int64 = stmt.column(index=14) catch { _ => -1L }
  let assignee_name : String = stmt.column(index=15) catch { _ => "" }
  let assignee_avatar : String = stmt.column(index=16) catch { _ => "" }
  let att_raw : String = stmt.column(index=17) catch { _ => "[]" }
  let fr_due : String = stmt.column(index=18) catch { _ => "" }
  let fr_done_s : String = stmt.column(index=19) catch { _ => "" }
  let res_due : String = stmt.column(index=20) catch { _ => "" }
  let res_done_s : String = stmt.column(index=21) catch { _ => "" }
  let closed_s : String = stmt.column(index=22) catch { _ => "" }
  let csat_i : Int64 = stmt.column(index=23) catch { _ => -1L }
  let csat_comment : String = stmt.column(index=24) catch { _ => "" }
  let csat_sub_s : String = stmt.column(index=25) catch { _ => "" }
  let merged_id_s : String = stmt.column(index=26) catch { _ => "" }
  let merged_code_s : String = stmt.column(index=27) catch { _ => "" }
  let created_at : String = stmt.column(index=28) catch { _ => "" }
  let updated_at : String = stmt.column(index=29) catch { _ => "" }
  let comment_cnt : Int64 = if has_comment_count {
    stmt.column(index=30) catch { _ => 0L }
  } else {
    0L
  }

  let (q_name, q_color) = queue_map.get(queue_id).unwrap_or(("默认队列", "#84C56A"))
  let first_responded_at = if fr_done_s == "" { None } else { Some(fr_done_s) }
  let resolved_at = if res_done_s == "" { None } else { Some(res_done_s) }
  let closed_at = if closed_s == "" { None } else { Some(closed_s) }
  let sla_status = evaluate_ticket_sla(
    status,
    created_at,
    fr_due,
    first_responded_at,
    res_due,
    resolved_at,
    now_ms~,
  )

  {
    id,
    ticket_no,
    track_token,
    title,
    description,
    status,
    priority,
    queue_id,
    queue_name: q_name,
    queue_color: q_color,
    source,
    requester_type,
    requester_id: if req_id_i > 0L { Some(req_id_i.to_int()) } else { None },
    requester_name,
    requester_email,
    requester_avatar,
    assignee_id: if asg_id_i > 0L { Some(asg_id_i.to_int()) } else { None },
    assignee_name,
    assignee_avatar,
    attachments: parse_attachments_json(att_raw),
    first_response_due_at: fr_due,
    first_responded_at,
    resolution_due_at: res_due,
    resolved_at,
    closed_at,
    csat_score: if csat_i > 0L { Some(csat_i.to_int()) } else { None },
    csat_comment,
    csat_submitted_at: if csat_sub_s == "" { None } else { Some(csat_sub_s) },
    merged_into_id: if merged_id_s == "" { None } else { Some(merged_id_s) },
    merged_into_code: if merged_code_s == "" { None } else { Some(merged_code_s) },
    sla_status,
    comment_count: comment_cnt.to_int(),
    created_at,
    updated_at,
  }
}

///|
fn Store::next_ticket_no(self : Store) -> String raise @plugin_kit.ApiFail {
  let cur = match self.get_setting("ticket_seq") {
    Some(s) => parse_int32(s).unwrap_or(1000)
    None => 1000
  }
  let next = cur + 1
  self.set_setting("ticket_seq", next.to_string())
  "HD-\{next}"
}

///|
pub fn Store::get_ticket_by_id(
  self : Store,
  id : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Ticket? raise @plugin_kit.ApiFail {
  let qmap = self.build_queue_map()
  let stmt = self.conn.prepare(
    "SELECT \{TICKET_COLS}, (SELECT COUNT(*) FROM ticket_comments c WHERE c.ticket_id = t.id) FROM tickets t WHERE t.id = ?1 OR t.ticket_no = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("get_ticket: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_ticket_row(stmt, qmap, now_ms, true))
  } else {
    None
  }
}

///|
pub fn Store::list_tickets(
  self : Store,
  user : AuthUser,
  view~ : String = "",
  status~ : String = "all",
  priority~ : String = "all",
  queue_id~ : String = "all",
  keyword~ : String = "",
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Array[Ticket], TicketCounts) raise @plugin_kit.ApiFail {
  let qmap = self.build_queue_map()
  let comment_filter = if user.is_agent {
    ""
  } else {
    " AND c.visibility = 'public'"
  }
  let sql = if user.is_agent {
    "SELECT \{TICKET_COLS}, (SELECT COUNT(*) FROM ticket_comments c WHERE c.ticket_id = t.id\{comment_filter}) FROM tickets t ORDER BY t.updated_at DESC"
  } else {
    "SELECT \{TICKET_COLS}, (SELECT COUNT(*) FROM ticket_comments c WHERE c.ticket_id = t.id\{comment_filter}) FROM tickets t WHERE t.requester_id = ?1 ORDER BY t.updated_at DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_tickets: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if !user.is_agent {
    stmt.bind(index=1, user.userid.to_int64()) catch { _ => () }
  }
  let all_tickets : Array[Ticket] = []
  while (stmt.step() catch { _ => false }) {
    all_tickets.push(read_ticket_row(stmt, qmap, now_ms, true))
  }

  let mut cnt_mine : Int32 = 0
  let mut cnt_unassigned : Int32 = 0
  let mut cnt_sla_risk : Int32 = 0
  let mut cnt_submitted : Int32 = 0
  for tk in all_tickets {
    let active = is_active_status(tk.status)
    if active && tk.assignee_id == Some(user.userid) {
      cnt_mine += 1
    }
    if active && tk.assignee_id is None {
      cnt_unassigned += 1
    }
    if active &&
      (tk.sla_status.overall == "warning" ||
        tk.sla_status.overall == "breached") {
      cnt_sla_risk += 1
    }
    if tk.requester_id == Some(user.userid) {
      cnt_submitted += 1
    }
  }
  let counts : TicketCounts = {
    all: all_tickets.length(),
    mine: cnt_mine,
    unassigned: cnt_unassigned,
    sla_risk: cnt_sla_risk,
    submitted: cnt_submitted,
  }

  let eff_view = if view == "" {
    if user.is_agent { "all" } else { "submitted" }
  } else {
    view
  }
  let kw_lower = keyword.trim().to_owned().to_lower()
  let filtered : Array[Ticket] = []
  for tk in all_tickets {
    let active = is_active_status(tk.status)
    let pass_view = match eff_view {
      "mine" => active && tk.assignee_id == Some(user.userid)
      "unassigned" => active && tk.assignee_id is None
      "sla_risk" =>
        active &&
        (tk.sla_status.overall == "warning" ||
          tk.sla_status.overall == "breached")
      "submitted" => tk.requester_id == Some(user.userid)
      _ => true
    }
    if !pass_view {
      continue
    }
    if status != "" && status != "all" && tk.status != status {
      continue
    }
    if priority != "" && priority != "all" && tk.priority != priority {
      continue
    }
    if queue_id != "" && queue_id != "all" && tk.queue_id != queue_id {
      continue
    }
    if kw_lower != "" {
      let hit = tk.ticket_no.to_lower().contains(kw_lower) ||
        tk.title.to_lower().contains(kw_lower) ||
        tk.description.to_lower().contains(kw_lower) ||
        tk.requester_name.to_lower().contains(kw_lower) ||
        tk.requester_email.to_lower().contains(kw_lower)
      if !hit {
        continue
      }
    }
    filtered.push(tk)
  }

  (filtered, counts)
}

///|
fn read_comment_row(stmt : @sqlite3.Statement) -> TicketComment {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let ticket_id : String = stmt.column(index=1) catch { _ => "" }
  let visibility : String = stmt.column(index=2) catch { _ => "public" }
  let author_type : String = stmt.column(index=3) catch { _ => "agent" }
  let author_id_i : Int64 = stmt.column(index=4) catch { _ => -1L }
  let author_name : String = stmt.column(index=5) catch { _ => "" }
  let author_avatar : String = stmt.column(index=6) catch { _ => "" }
  let content : String = stmt.column(index=7) catch { _ => "" }
  let att_raw : String = stmt.column(index=8) catch { _ => "[]" }
  let created_at : String = stmt.column(index=9) catch { _ => "" }
  {
    id,
    ticket_id,
    visibility,
    author_type,
    author_id: if author_id_i > 0L { Some(author_id_i.to_int()) } else { None },
    author_name,
    author_avatar,
    content,
    attachments: parse_attachments_json(att_raw),
    created_at,
  }
}

///|
pub fn Store::get_ticket_comments(
  self : Store,
  ticket_id : String,
  include_internal : Bool,
) -> Array[TicketComment] raise @plugin_kit.ApiFail {
  let sql = if include_internal {
    "SELECT id, ticket_id, visibility, author_type, COALESCE(author_id, -1), author_name, author_avatar, content, attachments_json, created_at FROM ticket_comments WHERE ticket_id = ?1 ORDER BY created_at ASC"
  } else {
    "SELECT id, ticket_id, visibility, author_type, COALESCE(author_id, -1), author_name, author_avatar, content, attachments_json, created_at FROM ticket_comments WHERE ticket_id = ?1 AND visibility = 'public' ORDER BY created_at ASC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("get_comments: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, ticket_id) catch { _ => () }
  let out : Array[TicketComment] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_comment_row(stmt))
  }
  out
}

///|
pub fn Store::create_ticket(
  self : Store,
  title : String,
  description : String,
  priority~ : String = "normal",
  queue_id~ : String = "",
  source~ : String = "internal",
  requester_type~ : String = "internal",
  requester_id~ : Int32? = None,
  requester_name~ : String = "访客",
  requester_email~ : String = "",
  requester_avatar~ : String = "",
  assignee_id~ : Int32? = None,
  assignee_name~ : String = "",
  assignee_avatar~ : String = "",
  attachments~ : Array[UploadedFileRef] = [],
) -> Ticket raise @plugin_kit.ApiFail {
  let queues = self.list_queues()
  let resolved_qid = if queue_id != "" &&
    self.get_queue_by_id(queue_id) is Some(q) {
    q.id
  } else if !queues.is_empty() {
    queues[0].id
  } else {
    "q_tech"
  }
  let eff_prio = if is_valid_priority(priority) { priority } else { "normal" }
  let policy = self.get_sla_policy(eff_prio)
  let id = "tkt_" + self.random_hex_sync(8)
  let track_token = self.random_hex_sync(12)
  let now_iso = @plugin_kit.now_iso()
  let (fr_due, res_due) = compute_sla_deadlines(now_iso, policy)
  let req_name_clean = if requester_name.trim().to_owned() == "" {
    "访客"
  } else {
    requester_name.trim().to_owned()
  }

  self.with_immediate_tx(() => {
    let ticket_no = self.next_ticket_no()
    let stmt = self.conn.prepare(
      "INSERT INTO tickets (" +
      "id, ticket_no, track_token, title, description, status, priority, queue_id, " +
      "source, requester_type, requester_id, requester_name, requester_email, requester_avatar, " +
      "assignee_id, assignee_name, assignee_avatar, attachments_json, " +
      "first_response_due_at, first_responded_at, resolution_due_at, resolved_at, closed_at, " +
      "csat_score, csat_comment, csat_submitted_at, created_at, updated_at" +
      ") VALUES (" +
      "?1,?2,?3,?4,?5,'open',?6,?7," +
      "?8,?9,NULLIF(?10,-1),?11,?12,?13," +
      "NULLIF(?14,-1),?15,?16,?17," +
      "?18,NULL,?19,NULL,NULL," +
      "NULL,'',NULL,?20,?21)",
    ) catch {
      e => raise @plugin_kit.Internal("create_ticket: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, id) catch { _ => () }
    stmt.bind(index=2, ticket_no) catch { _ => () }
    stmt.bind(index=3, track_token) catch { _ => () }
    stmt.bind(index=4, title.trim().to_owned()) catch { _ => () }
    stmt.bind(index=5, description.trim().to_owned()) catch { _ => () }
    stmt.bind(index=6, eff_prio) catch { _ => () }
    stmt.bind(index=7, resolved_qid) catch { _ => () }
    stmt.bind(index=8, source) catch { _ => () }
    stmt.bind(index=9, requester_type) catch { _ => () }
    stmt.bind(index=10, requester_id.unwrap_or(-1).to_int64()) catch { _ => () }
    stmt.bind(index=11, req_name_clean) catch { _ => () }
    stmt.bind(index=12, requester_email.trim().to_owned()) catch { _ => () }
    stmt.bind(index=13, requester_avatar) catch { _ => () }
    stmt.bind(index=14, assignee_id.unwrap_or(-1).to_int64()) catch { _ => () }
    stmt.bind(index=15, assignee_name) catch { _ => () }
    stmt.bind(index=16, assignee_avatar) catch { _ => () }
    stmt.bind(index=17, attachments_to_json(attachments).stringify()) catch {
      _ => ()
    }
    stmt.bind(index=18, fr_due) catch { _ => () }
    stmt.bind(index=19, res_due) catch { _ => () }
    stmt.bind(index=20, now_iso) catch { _ => () }
    stmt.bind(index=21, now_iso) catch { _ => () }
    let _ = stmt.step() catch {
      e =>
        raise @plugin_kit.Internal("create_ticket step: \{@debug.to_string(e)}")
    }
  })

  self.get_ticket_by_id(id).unwrap()
}

///|
pub fn Store::update_ticket(
  self : Store,
  id : String,
  title~ : String? = None,
  description~ : String? = None,
  status~ : String? = None,
  priority~ : String? = None,
  queue_id~ : String? = None,
  has_assignee_patch~ : Bool = false,
  assignee_id~ : Int32? = None,
  assignee_name~ : String? = None,
  assignee_avatar~ : String? = None,
) -> Ticket? raise @plugin_kit.ApiFail {
  let existing = match self.get_ticket_by_id(id) {
    Some(t) => t
    None => return None
  }
  if status is Some(ns) && !can_transition_status(existing.status, ns) {
    raise @plugin_kit.BadRequest(
      "INVALID_STATUS_TRANSITION",
      "不允许从 \{existing.status} 流转到 \{ns}",
    )
  }

  let now_iso = @plugin_kit.now_iso()
  let next_status = status.unwrap_or(existing.status)
  let next_priority = priority.unwrap_or(existing.priority)
  let next_queue = queue_id.unwrap_or(existing.queue_id)

  let (fr_due, res_due) = if next_priority != existing.priority {
    let policy = self.get_sla_policy(next_priority)
    compute_sla_deadlines(existing.created_at, policy)
  } else {
    (existing.first_response_due_at, existing.resolution_due_at)
  }

  let mut resolved_at = existing.resolved_at
  let mut closed_at = existing.closed_at
  if next_status == "resolved" {
    if resolved_at is None {
      resolved_at = Some(now_iso)
    }
  } else if next_status == "closed" {
    if resolved_at is None {
      resolved_at = Some(now_iso)
    }
    if closed_at is None {
      closed_at = Some(now_iso)
    }
  } else if next_status == "open" || next_status == "in_progress" {
    resolved_at = None
    closed_at = None
  }

  let next_asg_id = if has_assignee_patch {
    assignee_id
  } else {
    existing.assignee_id
  }
  let next_asg_name = if has_assignee_patch && assignee_id is None {
    ""
  } else {
    assignee_name.unwrap_or(existing.assignee_name)
  }
  let next_asg_avatar = if has_assignee_patch && assignee_id is None {
    ""
  } else {
    assignee_avatar.unwrap_or(existing.assignee_avatar)
  }

  let next_title = match title {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.title
  }
  let next_desc = match description {
    Some(s) => s.trim().to_owned()
    None => existing.description
  }

  let stmt = self.conn.prepare(
    "UPDATE tickets SET title=?1, description=?2, status=?3, priority=?4, queue_id=?5, " +
    "assignee_id=NULLIF(?6,-1), assignee_name=?7, assignee_avatar=?8, " +
    "first_response_due_at=?9, resolution_due_at=?10, resolved_at=NULLIF(?11,''), closed_at=NULLIF(?12,''), updated_at=?13 " +
    "WHERE id=?14",
  ) catch {
    e => raise @plugin_kit.Internal("update_ticket: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_title) catch { _ => () }
  stmt.bind(index=2, next_desc) catch { _ => () }
  stmt.bind(index=3, next_status) catch { _ => () }
  stmt.bind(index=4, next_priority) catch { _ => () }
  stmt.bind(index=5, next_queue) catch { _ => () }
  stmt.bind(index=6, next_asg_id.unwrap_or(-1).to_int64()) catch { _ => () }
  stmt.bind(index=7, next_asg_name) catch { _ => () }
  stmt.bind(index=8, next_asg_avatar) catch { _ => () }
  stmt.bind(index=9, fr_due) catch { _ => () }
  stmt.bind(index=10, res_due) catch { _ => () }
  stmt.bind(index=11, resolved_at.unwrap_or("")) catch { _ => () }
  stmt.bind(index=12, closed_at.unwrap_or("")) catch { _ => () }
  stmt.bind(index=13, now_iso) catch { _ => () }
  stmt.bind(index=14, existing.id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("update_ticket step: \{@debug.to_string(e)}")
  }
  self.get_ticket_by_id(existing.id)
}

///|
pub fn Store::delete_ticket(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "DELETE FROM tickets WHERE id = ?1 OR ticket_no = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("delete_ticket: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  (self.conn.changes() catch { _ => 0 }) > 0
}

///|
pub fn Store::list_merged_from_tickets(
  self : Store,
  ticket_id : String,
) -> Array[MergedTicketRef] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, ticket_no, title, created_at FROM tickets WHERE merged_into_id = ?1 ORDER BY created_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_merged_from: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, ticket_id) catch { _ => () }
  let out : Array[MergedTicketRef] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: stmt.column(index=0) catch { _ => "" },
      code: stmt.column(index=1) catch { _ => "" },
      title: stmt.column(index=2) catch { _ => "" },
      created_at: stmt.column(index=3) catch { _ => "" },
    })
  }
  out
}

///|
/// Atomically merge a duplicate source ticket into a primary target ticket in a single SQLite transaction.
/// Strictly prevents self-merge, re-merging already-merged tickets, and merging into merged tickets.
/// Writes a safe public notice to source (NEVER leaking primary `trackToken` or internal notes),
/// and writes an internal summary note to primary.
pub fn Store::merge_ticket_into_target(
  self : Store,
  source_id : String,
  target_id : String,
  operator_id : Int32,
  operator_name : String,
  operator_avatar~ : String = "",
  public_note~ : String = "",
) -> (Ticket, Ticket) raise @plugin_kit.ApiFail {
  let mut src_final_id = ""
  let mut tgt_final_id = ""

  self.with_immediate_tx(() => {
    let source = match self.get_ticket_by_id(source_id) {
      Some(t) => t
      None => raise @plugin_kit.BadRequest("NOT_FOUND", "待合并的源工单不存在")
    }
    let target = match self.get_ticket_by_id(target_id) {
      Some(t) => t
      None => raise @plugin_kit.BadRequest("NOT_FOUND", "目标主工单不存在")
    }
    if source.id == target.id {
      raise @plugin_kit.BadRequest("SELF_MERGE", "不能将工单合并到自身")
    }
    if source.merged_into_id is Some(mid) {
      let code = source.merged_into_code.unwrap_or(mid)
      raise @plugin_kit.BadRequest(
        "ALREADY_MERGED",
        "该工单已合并至 \{code}，不可重复合并",
      )
    }
    if target.merged_into_id is Some(_) {
      raise @plugin_kit.BadRequest(
        "TARGET_MERGED",
        "目标工单 \{target.ticket_no} 本身已被合并，请选择有效主工单",
      )
    }

    let now_iso = @plugin_kit.now_iso()
    src_final_id = source.id
    tgt_final_id = target.id

    // 1. Close duplicate source ticket and mark merged_into_id / merged_into_code
    let u1 = self.conn.prepare(
      "UPDATE tickets SET status='closed', merged_into_id=?1, merged_into_code=?2, resolved_at=COALESCE(resolved_at, ?3), closed_at=COALESCE(closed_at, ?4), updated_at=?5 WHERE id=?6",
    ) catch {
      e => raise @plugin_kit.Internal("merge u1: \{@debug.to_string(e)}")
    }
    defer (u1.finalize() catch { _ => () })
    u1.bind(index=1, target.id) catch { _ => () }
    u1.bind(index=2, target.ticket_no) catch { _ => () }
    u1.bind(index=3, now_iso) catch { _ => () }
    u1.bind(index=4, now_iso) catch { _ => () }
    u1.bind(index=5, now_iso) catch { _ => () }
    u1.bind(index=6, source.id) catch { _ => () }
    let _ = u1.step() catch {
      e => raise @plugin_kit.Internal("merge u1 step: \{@debug.to_string(e)}")
    }

    // 2. Public notice on source ticket (never leaks primary trackToken or internal notes)
    let pub_msg = if public_note.trim().to_owned() != "" {
      public_note.trim().to_owned()
    } else {
      "本工单已合并至主工单 \{target.ticket_no}（\{target.title}）统一跟进处理。"
    }
    let pub_cmt_id = "cmt_" + self.random_hex_sync(8)
    self.insert_comment_row(
      pub_cmt_id,
      source.id,
      "public",
      "agent",
      operator_id,
      operator_name,
      operator_avatar,
      pub_msg,
      "[]",
      now_iso,
    )

    // 3. Internal summary note on primary target ticket
    let desc_trimmed = source.description.trim().to_owned()
    let excerpt = if desc_trimmed == "" {
      "（无详细描述）"
    } else if desc_trimmed.length() > 600 {
      desc_trimmed[:600].to_owned()
    } else {
      desc_trimmed
    }
    let internal_msg = "已合并重复工单 \{source.ticket_no}（\{source.title}，提交人：\{source.requester_name}）到此工单\n\n【原工单正文摘要】\n\{excerpt}"
    let int_cmt_id = "cmt_" + self.random_hex_sync(8)
    self.insert_comment_row(
      int_cmt_id,
      target.id,
      "internal",
      "agent",
      operator_id,
      operator_name,
      operator_avatar,
      internal_msg,
      "[]",
      now_iso,
    )

    let u2 = self.conn.prepare("UPDATE tickets SET updated_at = ?1 WHERE id = ?2") catch {
      e => raise @plugin_kit.Internal("merge u2: \{@debug.to_string(e)}")
    }
    defer (u2.finalize() catch { _ => () })
    u2.bind(index=1, now_iso) catch { _ => () }
    u2.bind(index=2, target.id) catch { _ => () }
    let _ = u2.step() catch { _ => false }
  })

  (
    self.get_ticket_by_id(src_final_id).unwrap(),
    self.get_ticket_by_id(tgt_final_id).unwrap(),
  )
}

///|
pub fn Store::add_ticket_comment(
  self : Store,
  ticket_id : String,
  visibility : String,
  author_type : String,
  author_id : Int32?,
  author_name : String,
  author_avatar~ : String = "",
  content : String,
  attachments~ : Array[UploadedFileRef] = [],
) -> (TicketComment, Ticket) raise @plugin_kit.ApiFail {
  let ticket = match self.get_ticket_by_id(ticket_id) {
    Some(t) => t
    None => raise @plugin_kit.NotFound("工单不存在")
  }
  let cmt_id = "cmt_" + self.random_hex_sync(8)
  let now_iso = @plugin_kit.now_iso()
  let clean_name = if author_name.trim().to_owned() == "" {
    "访客"
  } else {
    author_name.trim().to_owned()
  }
  let att_json = attachments_to_json(attachments).stringify()

  self.with_immediate_tx(() => {
    self.insert_comment_row(
      cmt_id,
      ticket.id,
      visibility,
      author_type,
      author_id.unwrap_or(-1),
      clean_name,
      author_avatar,
      content.trim().to_owned(),
      att_json,
      now_iso,
    )

    if author_type == "agent" && visibility == "public" {
      let next_status = if ticket.status == "open" {
        "in_progress"
      } else {
        ticket.status
      }
      let stmt = self.conn.prepare(
        "UPDATE tickets SET first_responded_at = COALESCE(first_responded_at, ?1), status = ?2, updated_at = ?3 WHERE id = ?4",
      ) catch {
        e => raise @plugin_kit.Internal("comment upd1: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, now_iso) catch { _ => () }
      stmt.bind(index=2, next_status) catch { _ => () }
      stmt.bind(index=3, now_iso) catch { _ => () }
      stmt.bind(index=4, ticket.id) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    } else if (author_type == "guest" || author_type == "requester") &&
      ticket.status == "pending_customer" {
      let stmt = self.conn.prepare(
        "UPDATE tickets SET status = 'in_progress', updated_at = ?1 WHERE id = ?2",
      ) catch {
        e => raise @plugin_kit.Internal("comment upd2: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, now_iso) catch { _ => () }
      stmt.bind(index=2, ticket.id) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    } else {
      let stmt = self.conn.prepare(
        "UPDATE tickets SET updated_at = ?1 WHERE id = ?2",
      ) catch {
        e => raise @plugin_kit.Internal("comment upd3: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, now_iso) catch { _ => () }
      stmt.bind(index=2, ticket.id) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }
  })

  let cstmt = self.conn.prepare(
    "SELECT id, ticket_id, visibility, author_type, COALESCE(author_id, -1), author_name, author_avatar, content, attachments_json, created_at FROM ticket_comments WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("fetch comment: \{@debug.to_string(e)}")
  }
  defer (cstmt.finalize() catch { _ => () })
  cstmt.bind(index=1, cmt_id) catch { _ => () }
  let _ = cstmt.step() catch { _ => false }
  let comment = read_comment_row(cstmt)
  (comment, self.get_ticket_by_id(ticket.id).unwrap())
}

///|
pub fn Store::submit_ticket_csat(
  self : Store,
  ticket_id : String,
  score : Int32,
  comment : String,
) -> Ticket? raise @plugin_kit.ApiFail {
  let existing = match self.get_ticket_by_id(ticket_id) {
    Some(t) => t
    None => return None
  }
  if existing.status != "resolved" && existing.status != "closed" {
    raise @plugin_kit.BadRequest(
      "CSAT_NOT_ALLOWED",
      "仅已解决或已关闭的工单支持满意度评价",
    )
  }
  let safe_score = if score < 1 { 1 } else if score > 5 { 5 } else { score }
  let trimmed = comment.trim().to_owned()
  let safe_comment = if trimmed.length() > 500 {
    trimmed[:500].to_owned()
  } else {
    trimmed
  }
  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "UPDATE tickets SET csat_score = ?1, csat_comment = ?2, csat_submitted_at = ?3, updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("submit_csat: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, safe_score.to_int64()) catch { _ => () }
  stmt.bind(index=2, safe_comment) catch { _ => () }
  stmt.bind(index=3, now_iso) catch { _ => () }
  stmt.bind(index=4, now_iso) catch { _ => () }
  stmt.bind(index=5, existing.id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.get_ticket_by_id(existing.id)
}

///|
/// Public tracker view: strictly returns ONLY `visibility = 'public'` comments
/// and NEVER exposes internal notes, internal IDs, or primary trackTokens.
pub fn Store::get_public_ticket_by_token(
  self : Store,
  token : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> PublicTicketView? raise @plugin_kit.ApiFail {
  let qmap = self.build_queue_map()
  let stmt = self.conn.prepare(
    "SELECT \{TICKET_COLS} FROM tickets t WHERE t.track_token = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_public_ticket: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, token.trim().to_owned()) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  let tk = read_ticket_row(stmt, qmap, now_ms, false)
  let public_comments = self.get_ticket_comments(tk.id, false)
  Some({
    ticket_no: tk.ticket_no,
    track_token: tk.track_token,
    title: tk.title,
    description: tk.description,
    status: tk.status,
    priority: tk.priority,
    queue_name: tk.queue_name,
    queue_color: tk.queue_color,
    requester_name: tk.requester_name,
    requester_email: tk.requester_email,
    assignee_name: if tk.assignee_name == "" { "待分配" } else { tk.assignee_name },
    attachments: tk.attachments,
    first_response_due_at: tk.first_response_due_at,
    first_responded_at: tk.first_responded_at,
    resolution_due_at: tk.resolution_due_at,
    resolved_at: tk.resolved_at,
    closed_at: tk.closed_at,
    csat_score: tk.csat_score,
    csat_comment: tk.csat_comment,
    csat_submitted_at: tk.csat_submitted_at,
    merged_into_code: tk.merged_into_code,
    sla_status: tk.sla_status,
    comments: public_comments,
    created_at: tk.created_at,
    updated_at: tk.updated_at,
  })
}

///|
pub fn Store::lookup_public_ticket(
  self : Store,
  ticket_no : String,
  track_token : String,
) -> PublicTicketView? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT track_token FROM tickets WHERE UPPER(ticket_no) = UPPER(?1) AND track_token = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("lookup_public: \{@debug.to_string(e)}")
  }
  stmt.bind(index=1, ticket_no.trim().to_owned()) catch { _ => () }
  stmt.bind(index=2, track_token.trim().to_owned()) catch { _ => () }
  let matched : String? = if (stmt.step() catch { _ => false }) {
    Some(stmt.column(index=0) catch { _ => "" })
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  match matched {
    Some(tok) if tok != "" => self.get_public_ticket_by_token(tok)
    _ => None
  }
}

///|
pub fn Store::get_ticket_internal_id_by_track_token(
  self : Store,
  token : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id FROM tickets WHERE track_token = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_tid_by_tok: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, token.trim().to_owned()) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(stmt.column(index=0) catch { _ => "" })
  } else {
    None
  }
}

///|
pub fn Store::count_agent_pending_tickets(
  self : Store,
  agent_user_id : Int32,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM tickets WHERE status IN ('open', 'in_progress', 'pending_customer') AND (assignee_id = ?1 OR assignee_id IS NULL)",
  ) catch {
    e => raise @plugin_kit.Internal("count_pending: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, agent_user_id.to_int64()) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c.to_int()
  } else {
    0
  }
}

///|
pub fn Store::get_known_assignee_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT DISTINCT assignee_id FROM tickets WHERE assignee_id IS NOT NULL AND assignee_id > 0",
  ) catch {
    e => raise @plugin_kit.Internal("known_assignees: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[Int32] = []
  while (stmt.step() catch { _ => false }) {
    let uid : Int64 = stmt.column(index=0) catch { _ => 0L }
    if uid > 0L {
      out.push(uid.to_int())
    }
  }
  out
}

///|
// ---- Task Links ----

pub fn Store::list_ticket_task_links(
  self : Store,
  ticket_id : String,
) -> Array[TicketTaskLink] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, ticket_id, task_id, task_title, COALESCE(project_id, -1), project_name, COALESCE(linked_by, -1), created_at FROM ticket_task_links WHERE ticket_id = ?1 ORDER BY created_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_task_links: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, ticket_id) catch { _ => () }
  let out : Array[TicketTaskLink] = []
  while (stmt.step() catch { _ => false }) {
    let tid : Int64 = stmt.column(index=2) catch { _ => 0L }
    let pid : Int64 = stmt.column(index=4) catch { _ => -1L }
    let lby : Int64 = stmt.column(index=6) catch { _ => -1L }
    out.push({
      id: stmt.column(index=0) catch { _ => "" },
      ticket_id: stmt.column(index=1) catch { _ => "" },
      task_id: tid.to_int(),
      task_title: stmt.column(index=3) catch { _ => "" },
      project_id: if pid > 0L { Some(pid.to_int()) } else { None },
      project_name: stmt.column(index=5) catch { _ => "" },
      linked_by: if lby > 0L { Some(lby.to_int()) } else { None },
      created_at: stmt.column(index=7) catch { _ => "" },
    })
  }
  out
}

///|
pub fn Store::link_ticket_task(
  self : Store,
  ticket_id : String,
  task_id : Int32,
  task_title : String,
  project_id : Int32?,
  project_name : String,
  linked_by : Int32?,
) -> (TicketTaskLink, Bool) raise @plugin_kit.ApiFail {
  let sel = self.conn.prepare(
    "SELECT id, created_at, COALESCE(linked_by, -1) FROM ticket_task_links WHERE ticket_id = ?1 AND task_id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("link_task sel: \{@debug.to_string(e)}")
  }
  sel.bind(index=1, ticket_id) catch { _ => () }
  sel.bind(index=2, task_id.to_int64()) catch { _ => () }
  if (sel.step() catch { _ => false }) {
    let eid : String = sel.column(index=0) catch { _ => "" }
    let created_at : String = sel.column(index=1) catch { _ => "" }
    let lby : Int64 = sel.column(index=2) catch { _ => -1L }
    sel.finalize() catch { _ => () }

    let upd = self.conn.prepare(
      "UPDATE ticket_task_links SET task_title = ?1, project_id = NULLIF(?2,-1), project_name = ?3 WHERE id = ?4",
    ) catch {
      e => raise @plugin_kit.Internal("link_task upd: \{@debug.to_string(e)}")
    }
    defer (upd.finalize() catch { _ => () })
    upd.bind(index=1, task_title) catch { _ => () }
    upd.bind(index=2, project_id.unwrap_or(-1).to_int64()) catch { _ => () }
    upd.bind(index=3, project_name) catch { _ => () }
    upd.bind(index=4, eid) catch { _ => () }
    let _ = upd.step() catch { _ => false }
    return (
      {
        id: eid,
        ticket_id,
        task_id,
        task_title,
        project_id,
        project_name,
        linked_by: if lby > 0L { Some(lby.to_int()) } else { None },
        created_at,
      },
      false,
    )
  }
  sel.finalize() catch { _ => () }

  let id = "ttl_" + self.random_hex_sync(8)
  let now_iso = @plugin_kit.now_iso()
  let ins = self.conn.prepare(
    "INSERT INTO ticket_task_links (id, ticket_id, task_id, task_title, project_id, project_name, linked_by, created_at) VALUES (?1,?2,?3,?4,NULLIF(?5,-1),?6,NULLIF(?7,-1),?8)",
  ) catch {
    e => raise @plugin_kit.Internal("link_task ins: \{@debug.to_string(e)}")
  }
  defer (ins.finalize() catch { _ => () })
  ins.bind(index=1, id) catch { _ => () }
  ins.bind(index=2, ticket_id) catch { _ => () }
  ins.bind(index=3, task_id.to_int64()) catch { _ => () }
  ins.bind(index=4, task_title) catch { _ => () }
  ins.bind(index=5, project_id.unwrap_or(-1).to_int64()) catch { _ => () }
  ins.bind(index=6, project_name) catch { _ => () }
  ins.bind(index=7, linked_by.unwrap_or(-1).to_int64()) catch { _ => () }
  ins.bind(index=8, now_iso) catch { _ => () }
  let _ = ins.step() catch { _ => false }
  (
    {
      id,
      ticket_id,
      task_id,
      task_title,
      project_id,
      project_name,
      linked_by,
      created_at: now_iso,
    },
    true,
  )
}

///|
pub fn Store::unlink_ticket_task(
  self : Store,
  ticket_id : String,
  task_id : Int32,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "DELETE FROM ticket_task_links WHERE ticket_id = ?1 AND task_id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("unlink_task: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, ticket_id) catch { _ => () }
  stmt.bind(index=2, task_id.to_int64()) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  (self.conn.changes() catch { _ => 0 }) > 0
}

///|
// ---- Analytics Summary ----

pub fn Store::get_analytics_summary(
  self : Store,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> AnalyticsSummary raise @plugin_kit.ApiFail {
  let queues = self.list_queues()
  let qmap = self.build_queue_map()
  let stmt = self.conn.prepare("SELECT \{TICKET_COLS} FROM tickets t") catch {
    e => raise @plugin_kit.Internal("analytics: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let tickets : Array[Ticket] = []
  while (stmt.step() catch { _ => false }) {
    tickets.push(read_ticket_row(stmt, qmap, now_ms, false))
  }

  let total_tickets = tickets.length()
  let mut open_tickets : Int32 = 0
  let mut in_progress_tickets : Int32 = 0
  let mut pending_customer_tickets : Int32 = 0
  let mut resolved_tickets : Int32 = 0
  let mut closed_tickets : Int32 = 0
  let mut sla_risk_count : Int32 = 0
  let mut fr_eval : Int32 = 0
  let mut fr_met : Int32 = 0
  let mut res_eval : Int32 = 0
  let mut res_met : Int32 = 0
  let mut res_time_count : Int32 = 0
  let mut res_time_sum : Double = 0.0
  let mut csat_count : Int32 = 0
  let mut csat_sum : Int32 = 0

  let queue_counts : Map[String, Int32] = Map([])
  let prio_counts : Map[String, Int32] = Map([])
  let workload_map : Map[Int32, AgentWorkloadStat] = Map([])

  for t in tickets {
    match t.status {
      "open" => open_tickets += 1
      "in_progress" => in_progress_tickets += 1
      "pending_customer" => pending_customer_tickets += 1
      "resolved" => resolved_tickets += 1
      "closed" => closed_tickets += 1
      _ => ()
    }
    if is_active_status(t.status) &&
      (t.sla_status.overall == "warning" || t.sla_status.overall == "breached") {
      sla_risk_count += 1
    }
    if t.sla_status.first_response == "met" ||
      t.sla_status.first_response == "breached" {
      fr_eval += 1
      if t.sla_status.first_response == "met" {
        fr_met += 1
      }
    }
    if t.sla_status.resolution == "met" ||
      t.sla_status.resolution == "breached" {
      res_eval += 1
      if t.sla_status.resolution == "met" {
        res_met += 1
      }
    }
    if t.resolved_at is Some(rat) {
      match
        (
          @plugin_kit.parse_iso_to_ms(t.created_at),
          @plugin_kit.parse_iso_to_ms(rat),
        ) {
        (Some(c_ms), Some(r_ms)) => {
          let mins = (r_ms - c_ms).to_double() / 60_000.0
          res_time_sum += if mins < 1.0 { 1.0 } else { mins }
          res_time_count += 1
        }
        _ => ()
      }
    }
    if t.csat_score is Some(sc) {
      csat_count += 1
      csat_sum += sc
    }
    queue_counts[t.queue_id] = queue_counts.get(t.queue_id).unwrap_or(0) + 1
    prio_counts[t.priority] = prio_counts.get(t.priority).unwrap_or(0) + 1

    if t.assignee_id is Some(uid) && uid > 0 {
      let cur = workload_map
        .get(uid)
        .unwrap_or({
          userid: uid,
          nickname: if t.assignee_name == "" { "坐席#\{uid}" } else { t.assignee_name },
          avatar: t.assignee_avatar,
          active_count: 0,
          resolved_count: 0,
          total_count: 0,
        })
      let is_done = t.status == "resolved" || t.status == "closed"
      workload_map[uid] = {
        ..cur,
        active_count: cur.active_count + (if is_done { 0 } else { 1 }),
        resolved_count: cur.resolved_count + (if is_done { 1 } else { 0 }),
        total_count: cur.total_count + 1,
      }
    }
  }

  let pending_tickets = open_tickets +
    in_progress_tickets +
    pending_customer_tickets
  let first_response_sla_rate : Int32 = if fr_eval > 0 {
    (fr_met.to_double() / fr_eval.to_double() * 100.0 + 0.5).to_int()
  } else {
    100
  }
  let resolution_sla_rate : Int32 = if res_eval > 0 {
    (res_met.to_double() / res_eval.to_double() * 100.0 + 0.5).to_int()
  } else {
    100
  }
  let avg_resolution_minutes : Int32 = if res_time_count > 0 {
    (res_time_sum / res_time_count.to_double() + 0.5).to_int()
  } else {
    0
  }
  let avg_csat_score : Double? = if csat_count > 0 {
    let tenths = (csat_sum.to_double() / csat_count.to_double() * 10.0 + 0.5).to_int()
    Some(tenths.to_double() / 10.0)
  } else {
    None
  }

  let by_queue : Array[QueueStat] = queues.map(q => {
    queue_id: q.id,
    queue_name: q.name,
    color: q.color,
    count: queue_counts.get(q.id).unwrap_or(0),
  })

  let by_priority : Array[PriorityStat] = ["urgent", "high", "normal", "low"].map(
    p => { priority: p, count: prio_counts.get(p).unwrap_or(0) },
  )

  let trend_7d : Array[TrendPoint] = []
  let day_ms : Int64 = 86_400_000L
  for offset in 0..<7 {
    let d_ms = now_ms - (6 - offset).to_int64() * day_ms
    let key = @plugin_kit.format_date_utc(d_ms)
    let mut created_cnt : Int32 = 0
    let mut resolved_cnt : Int32 = 0
    for t in tickets {
      if t.created_at.has_prefix(key) {
        created_cnt += 1
      }
      if t.resolved_at is Some(rat) && rat.has_prefix(key) {
        resolved_cnt += 1
      }
    }
    trend_7d.push({ date: key, created: created_cnt, resolved: resolved_cnt })
  }

  let agent_workload : Array[AgentWorkloadStat] = []
  for _, v in workload_map {
    agent_workload.push(v)
  }
  agent_workload.sort_by((a, b) => b.total_count.compare(a.total_count))

  {
    total_tickets,
    pending_tickets,
    open_tickets,
    in_progress_tickets,
    pending_customer_tickets,
    resolved_tickets,
    closed_tickets,
    sla_risk_count,
    first_response_sla_rate,
    resolution_sla_rate,
    avg_resolution_minutes,
    avg_csat_score,
    csat_count,
    by_queue,
    by_priority,
    trend_7d,
    agent_workload,
  }
}

///|
// ---- SLA Scan Row Helper ----

pub(all) struct SlaScanRow {
  id : String
  ticket_no : String
  title : String
  status : String
  priority : String
  assignee_id : Int32?
  created_at : String
  first_response_due_at : String
  first_responded_at : String?
  resolution_due_at : String
  resolved_at : String?
  sla_fr_warned_at : String?
  sla_fr_breached_at : String?
  sla_res_warned_at : String?
  sla_res_breached_at : String?
}

///|
pub fn Store::list_open_tickets_for_sla_scan(
  self : Store,
) -> Array[SlaScanRow] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, ticket_no, title, status, priority, COALESCE(assignee_id, -1), " +
    "created_at, first_response_due_at, COALESCE(first_responded_at, ''), " +
    "resolution_due_at, COALESCE(resolved_at, ''), " +
    "COALESCE(sla_fr_warned_at, ''), COALESCE(sla_fr_breached_at, ''), " +
    "COALESCE(sla_res_warned_at, ''), COALESCE(sla_res_breached_at, '') " +
    "FROM tickets WHERE status IN ('open', 'in_progress')",
  ) catch {
    e => raise @plugin_kit.Internal("sla_scan list: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[SlaScanRow] = []
  while (stmt.step() catch { _ => false }) {
    let aid : Int64 = stmt.column(index=5) catch { _ => -1L }
    let opt = (idx : Int) => {
      let s : String = stmt.column(index=idx) catch { _ => "" }
      if s == "" { None } else { Some(s) }
    }
    out.push({
      id: stmt.column(index=0) catch { _ => "" },
      ticket_no: stmt.column(index=1) catch { _ => "" },
      title: stmt.column(index=2) catch { _ => "" },
      status: stmt.column(index=3) catch { _ => "open" },
      priority: stmt.column(index=4) catch { _ => "normal" },
      assignee_id: if aid > 0L { Some(aid.to_int()) } else { None },
      created_at: stmt.column(index=6) catch { _ => "" },
      first_response_due_at: stmt.column(index=7) catch { _ => "" },
      first_responded_at: opt(8),
      resolution_due_at: stmt.column(index=9) catch { _ => "" },
      resolved_at: opt(10),
      sla_fr_warned_at: opt(11),
      sla_fr_breached_at: opt(12),
      sla_res_warned_at: opt(13),
      sla_res_breached_at: opt(14),
    })
  }
  out
}

///|
pub fn Store::mark_sla_alert_sent(
  self : Store,
  ticket_id : String,
  column : String,
  now_iso : String,
) -> Unit raise @plugin_kit.ApiFail {
  let valid_col = match column {
    "sla_fr_warned_at"
    | "sla_fr_breached_at"
    | "sla_res_warned_at"
    | "sla_res_breached_at" => column
    _ => return
  }
  let stmt = self.conn.prepare(
    "UPDATE tickets SET \{valid_col} = ?1 WHERE id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("mark_sla_alert: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now_iso) catch { _ => () }
  stmt.bind(index=2, ticket_id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}
