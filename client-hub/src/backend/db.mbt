///|
/// SQLite WAL persistence layer for Client Hub.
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
fn bind_all(
  stmt : @sqlite3.Statement,
  vals : Array[@sqlite3.Value],
) -> Unit raise @plugin_kit.ApiFail {
  for i in 0..<vals.length() {
    stmt.bind(index=i + 1, vals[i]) catch {
      e =>
        raise @plugin_kit.Internal(
          "SQL bind failed at \{i + 1}: \{@debug.to_string(e)}",
        )
    }
  }
}

///|
fn step_stmt(stmt : @sqlite3.Statement) -> Bool raise @plugin_kit.ApiFail {
  stmt.step() catch {
    e => raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
  }
}

///|
fn finalize_stmt(stmt : @sqlite3.Statement) -> Unit {
  stmt.finalize() catch { _ => () }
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
pub fn Store::open(
  db_path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite DB '\{db_path}': \{@debug.to_string(e)}",
      )
  }
  let schema_sql =
    #|PRAGMA journal_mode=WAL;
    #|PRAGMA foreign_keys=ON;
    #|PRAGMA busy_timeout=5000;
    #|
    #|CREATE TABLE IF NOT EXISTS projects (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  client_name TEXT NOT NULL,
    #|  contact_name TEXT NOT NULL DEFAULT '',
    #|  contact_email TEXT NOT NULL DEFAULT '',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  welcome_message TEXT NOT NULL DEFAULT '',
    #|  accent_color TEXT NOT NULL DEFAULT '#2A74E8',
    #|  status TEXT NOT NULL DEFAULT 'delivering',
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  share_token TEXT NOT NULL UNIQUE,
    #|  portal_enabled INTEGER NOT NULL DEFAULT 1,
    #|  passcode_hash TEXT NOT NULL DEFAULT '',
    #|  expires_at TEXT NOT NULL DEFAULT '',
    #|  portal_visits INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
    #|CREATE INDEX IF NOT EXISTS idx_projects_token ON projects(share_token);
    #|
    #|CREATE TABLE IF NOT EXISTS milestones (
    #|  id TEXT PRIMARY KEY,
    #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  due_date TEXT NOT NULL DEFAULT '',
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'not_started',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  accepted_by TEXT NOT NULL DEFAULT '',
    #|  acceptance_note TEXT NOT NULL DEFAULT '',
    #|  signature_type TEXT NOT NULL DEFAULT '',
    #|  signature_data TEXT NOT NULL DEFAULT '',
    #|  accepted_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_milestones_project ON milestones(project_id, sort_order);
    #|
    #|CREATE TABLE IF NOT EXISTS deliverables (
    #|  id TEXT PRIMARY KEY,
    #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    #|  milestone_id TEXT NOT NULL DEFAULT '',
    #|  package_name TEXT NOT NULL DEFAULT '',
    #|  title TEXT NOT NULL,
    #|  version TEXT NOT NULL DEFAULT 'v1.0',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  kind TEXT NOT NULL DEFAULT 'file',
    #|  file_name TEXT NOT NULL DEFAULT '',
    #|  stored_name TEXT NOT NULL DEFAULT '',
    #|  mime_type TEXT NOT NULL DEFAULT '',
    #|  file_size INTEGER NOT NULL DEFAULT 0,
    #|  external_url TEXT NOT NULL DEFAULT '',
    #|  download_count INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_deliverables_project ON deliverables(project_id, created_at);
    #|
    #|CREATE TABLE IF NOT EXISTS download_logs (
    #|  id TEXT PRIMARY KEY,
    #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    #|  deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE CASCADE,
    #|  deliverable_title TEXT NOT NULL,
    #|  file_name TEXT NOT NULL,
    #|  actor_type TEXT NOT NULL DEFAULT 'client',
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  visitor_ip TEXT NOT NULL DEFAULT '',
    #|  user_agent TEXT NOT NULL DEFAULT '',
    #|  downloaded_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_download_logs_project ON download_logs(project_id, downloaded_at);
    #|
    #|CREATE TABLE IF NOT EXISTS project_updates (
    #|  id TEXT PRIMARY KEY,
    #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    #|  title TEXT NOT NULL,
    #|  content TEXT NOT NULL,
    #|  visibility TEXT NOT NULL DEFAULT 'client',
    #|  kind TEXT NOT NULL DEFAULT 'progress',
    #|  author_id INTEGER NOT NULL DEFAULT 0,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_updates_project ON project_updates(project_id, created_at);
    #|
    #|CREATE TABLE IF NOT EXISTS comments (
    #|  id TEXT PRIMARY KEY,
    #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    #|  milestone_id TEXT NOT NULL DEFAULT '',
    #|  author_role TEXT NOT NULL DEFAULT 'client',
    #|  author_id INTEGER NOT NULL DEFAULT 0,
    #|  author_name TEXT NOT NULL,
    #|  content TEXT NOT NULL,
    #|  is_read_by_team INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_comments_project ON comments(project_id, created_at);
    #|
    #|CREATE TABLE IF NOT EXISTS project_templates (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT 'custom',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  accent_color TEXT NOT NULL DEFAULT '#2A74E8',
    #|  welcome_message TEXT NOT NULL DEFAULT '',
    #|  milestones_json TEXT NOT NULL DEFAULT '[]',
    #|  requests_json TEXT NOT NULL DEFAULT '[]',
    #|  is_builtin INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS client_requests (
    #|  id TEXT PRIMARY KEY,
    #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  kind TEXT NOT NULL DEFAULT 'file_upload',
    #|  required INTEGER NOT NULL DEFAULT 1,
    #|  due_date TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  submitted_by TEXT NOT NULL DEFAULT '',
    #|  submitted_note TEXT NOT NULL DEFAULT '',
    #|  file_name TEXT NOT NULL DEFAULT '',
    #|  stored_name TEXT NOT NULL DEFAULT '',
    #|  mime_type TEXT NOT NULL DEFAULT '',
    #|  file_size INTEGER NOT NULL DEFAULT 0,
    #|  submitted_at TEXT NOT NULL DEFAULT '',
    #|  review_note TEXT NOT NULL DEFAULT '',
    #|  reviewed_by_id INTEGER NOT NULL DEFAULT 0,
    #|  reviewed_by_name TEXT NOT NULL DEFAULT '',
    #|  reviewed_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_client_requests_project ON client_requests(project_id, sort_order);
    #|
    #|CREATE TABLE IF NOT EXISTS portal_visits (
    #|  id TEXT PRIMARY KEY,
    #|  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    #|  visitor_name TEXT NOT NULL DEFAULT '',
    #|  visitor_ip TEXT NOT NULL DEFAULT '',
    #|  user_agent TEXT NOT NULL DEFAULT '',
    #|  visited_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_portal_visits_project ON portal_visits(project_id, visited_at);
  exec_sql(conn, schema_sql)
  ensure_column(conn, "projects", "last_visit_at", "TEXT NOT NULL DEFAULT ''")
  let store : Store = { conn, }
  store.ensure_builtin_templates()
  if !skip_seed {
    if store.count_projects() == 0 {
      store.seed_demo_data()
    }
    store.seed_upgrade_demo_data()
  }
  store
}

///|
fn ensure_column(
  conn : @sqlite3.Connection,
  table : String,
  column : String,
  col_ddl : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, "PRAGMA table_info(\{table})")
  defer finalize_stmt(stmt)
  let mut exists = false
  while step_stmt(stmt) {
    if col_str(stmt, 1) == column {
      exists = true
      break
    }
  }
  if !exists {
    exec_sql(conn, "ALTER TABLE \{table} ADD COLUMN \{column} \{col_ddl};")
  }
}

///|
fn Store::ensure_builtin_templates(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let ins = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO project_templates (id, name, category, description, accent_color, welcome_message, milestones_json, requests_json, is_builtin, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, '系统预设', ?, ?)",
  )
  defer finalize_stmt(ins)

  let sw_ms = serialize_template_milestones([
    {
      title: "阶段一：需求调研与原型交互确认",
      description: "完成业务流程梳理、核心功能清单定稿与交互原型评审确认。",
      offset_days: 7,
    },
    {
      title: "阶段二：系统架构设计与核心模块研发",
      description: "完成前后端接口联调、核心业务模块开发与单元测试交付。",
      offset_days: 21,
    },
    {
      title: "阶段三：集成测试与客户 UAT 验收",
      description: "开放预发测试环境，提供测试报告并协助客户完成全流程 UAT 签字。",
      offset_days: 35,
    },
    {
      title: "阶段四：生产部署上线与运维手册移交",
      description: "完成正式环境割接上线、源码与部署文档移交及操作培训。",
      offset_days: 42,
    },
  ])
  let sw_req = serialize_template_requests([
    {
      title: "提供现有业务流程说明与样本数据",
      description: "请上传当前业务流程图、字段字典及脱敏样本数据，以便快速对齐需求。",
      kind: "file_upload",
      required: true,
      offset_days: 3,
    },
    {
      title: "提供测试环境服务器与第三方接口凭证",
      description: "上传或填写预发环境网络白名单、短信/支付等第三方沙箱配置文档。",
      kind: "file_upload",
      required: true,
      offset_days: 10,
    },
    {
      title: "确认高保真原型与功能范围基线",
      description: "审阅原型交付包后确认核心范围无遗漏，进入研发阶段。",
      kind: "confirm_only",
      required: true,
      offset_days: 7,
    },
    {
      title: "提供上线域名解析与 SSL 证书文件",
      description: "用于正式环境 HTTPS 接入与生产安全验收。",
      kind: "file_upload",
      required: false,
      offset_days: 32,
    },
  ])

  let brand_ms = serialize_template_milestones([
    {
      title: "阶段一：品牌策略定位与情绪板定稿",
      description: "明确品牌核心气质、视觉参考方向与官网信息架构规划。",
      offset_days: 5,
    },
    {
      title: "阶段二：主视觉标识与 VI 基础规范",
      description: "交付新版 Logo 组合规范、标准色板、字体阶梯与辅助图形体系。",
      offset_days: 14,
    },
    {
      title: "阶段三：官网全端高保真视觉与交互终稿",
      description: "完成桌面端与移动端核心页面高保真视觉稿及关键动效演示。",
      offset_days: 25,
    },
    {
      title: "阶段四：前端响应式落地与品牌资产移交",
      description: "交付官网代码与可编辑设计源文件包，完成 SEO 与性能体检。",
      offset_days: 35,
    },
  ])
  let brand_req = serialize_template_requests([
    {
      title: "上传企业现有 Logo 矢量源文件与 VI 资料",
      description: "请提供 AI/SVG/PDF 格式的现有品牌标识及历史宣传册参考。",
      kind: "file_upload",
      required: true,
      offset_days: 2,
    },
    {
      title: "提供产品高清图库与官网核心文案素材",
      description: "包含公司简介、核心产品卖点、团队照片与标杆客户案例文案。",
      kind: "file_upload",
      required: true,
      offset_days: 8,
    },
    {
      title: "确认品牌主色调与视觉探索方向",
      description: "在情绪板提案中选定最终深化的视觉风格方案。",
      kind: "confirm_only",
      required: true,
      offset_days: 5,
    },
    {
      title: "提供官网域名备案与上线部署账号",
      description: "用于官网预发布预览与正式上线切换。",
      kind: "file_upload",
      required: false,
      offset_days: 28,
    },
  ])

  let consult_ms = serialize_template_milestones([
    {
      title: "阶段一：现状诊断调研与高管访谈纪要",
      description: "完成组织现状盘点、关键指标基线梳理与核心痛点诊断报告。",
      offset_days: 7,
    },
    {
      title: "阶段二：组织架构与核心流程优化蓝图",
      description: "交付目标组织设计、权责矩阵（RACI）及核心业务流程重构方案。",
      offset_days: 18,
    },
    {
      title: "阶段三：试点部门辅导推行与制度落地",
      description: "开展试点工作坊、制度宣贯与关键绩效指标试运行跟踪。",
      offset_days: 30,
    },
    {
      title: "阶段四：项目成果复盘与管理手册移交",
      description: "输出完整管理制度汇编、推行复盘报告与后续演进路线图。",
      offset_days: 45,
    },
  ])
  let consult_req = serialize_template_requests([
    {
      title: "提供现行组织架构图与核心岗位说明书",
      description: "请上传最新部门编制、汇报关系及关键岗位职责说明文件。",
      kind: "file_upload",
      required: true,
      offset_days: 3,
    },
    {
      title: "提供近 12 个月经营与运营基线数据",
      description: "用于诊断分析与优化收益测算（可提供脱敏统计报表）。",
      kind: "file_upload",
      required: true,
      offset_days: 5,
    },
    {
      title: "确认高管与骨干访谈名单及日程表",
      description: "核对首轮 1 对 1 深度访谈对象清单与时间安排。",
      kind: "confirm_only",
      required: true,
      offset_days: 4,
    },
    {
      title: "确认试点推行部门与关键负责人",
      description: "明确蓝图方案落地试点的业务单元与内部对接人。",
      kind: "confirm_only",
      required: true,
      offset_days: 20,
    },
  ])

  let event_ms = serialize_template_milestones([
    {
      title: "阶段一：活动创意策划方案与主视觉定稿",
      description: "确定活动主题、整体议程框架、主视觉 KV 与物料延展规范。",
      offset_days: 5,
    },
    {
      title: "阶段二：场地勘察与舞美搭建施工图确认",
      description: "完成场地动线规划、主舞台 3D 效果图、音视频及灯光配置确认。",
      offset_days: 15,
    },
    {
      title: "阶段三：嘉宾流程彩排与现场物料验收",
      description: "完成全流程带妆联排、大屏播放素材校验及签到物料清点验收。",
      offset_days: 25,
    },
    {
      title: "阶段四：现场执行保障与活动复盘报告",
      description: "保障活动圆满落地，并于会后交付高清图文直播资产与结项复盘报告。",
      offset_days: 30,
    },
  ])
  let event_req = serialize_template_requests([
    {
      title: "上传主办方及合作方 Logo 矢量文件包",
      description: "用于主视觉背景板、签到墙、胸卡及手册印刷排版。",
      kind: "file_upload",
      required: true,
      offset_days: 3,
    },
    {
      title: "提交特邀嘉宾名单与签到分组明细表",
      description: "请上传包含 VIP 席位、演讲顺序与接待需求的 Excel 表格。",
      kind: "file_upload",
      required: true,
      offset_days: 14,
    },
    {
      title: "确认最终活动流程表与主持人串词终稿",
      description: "确认各环节精确时间轴、发言人头衔与大屏切换节点。",
      kind: "confirm_only",
      required: true,
      offset_days: 20,
    },
    {
      title: "提供场地报批与进场搭建许可资料",
      description: "用于协调场馆物业办理施工证、用电申请与安全备案。",
      kind: "file_upload",
      required: false,
      offset_days: 16,
    },
  ])

  let templates : Array[Array[@sqlite3.Value]] = [
    [
      @sqlite3.Text("tpl-builtin-software"),
      @sqlite3.Text("软件/系统外包交付"),
      @sqlite3.Text("software"),
      @sqlite3.Text("适用于定制软件、SaaS 实施与企业中台项目，内置 4 阶段研发验收节点与客户环境资料清单。"),
      @sqlite3.Text("#2A74E8"),
      @sqlite3.Text("欢迎访问项目交付门户！您可以在此追踪各阶段研发进度、上传配合资料、下载测试文档并在线签署 UAT 验收确认。"),
      @sqlite3.Text(sw_ms),
      @sqlite3.Text(sw_req),
      @sqlite3.Text(now),
      @sqlite3.Text(now),
    ],
    [
      @sqlite3.Text("tpl-builtin-brand"),
      @sqlite3.Text("品牌视觉与官网设计"),
      @sqlite3.Text("brand"),
      @sqlite3.Text("适用于品牌全案升级、VI 规范与响应式官网建设，涵盖策略、视觉、交互与资产移交全周期。"),
      @sqlite3.Text("#7C3AED"),
      @sqlite3.Text("欢迎进入专属品牌设计门户！您可以在此审阅视觉提案与官网高保真稿件、提交企业素材并在线完成阶段定稿确认。"),
      @sqlite3.Text(brand_ms),
      @sqlite3.Text(brand_req),
      @sqlite3.Text(now),
      @sqlite3.Text(now),
    ],
    [
      @sqlite3.Text("tpl-builtin-consulting"),
      @sqlite3.Text("企业管理咨询项目"),
      @sqlite3.Text("consulting"),
      @sqlite3.Text("适用于组织诊断、流程再造与数字化转型咨询，内置调研资料收集清单与阶段汇报签收节点。"),
      @sqlite3.Text("#0EA5A4"),
      @sqlite3.Text("您好，欢迎使用咨询项目协作门户。所有调研访谈纪要、阶段诊断报告与落地蓝图将按版本归档于此，便于审阅与资料交接。"),
      @sqlite3.Text(consult_ms),
      @sqlite3.Text(consult_req),
      @sqlite3.Text(now),
      @sqlite3.Text(now),
    ],
    [
      @sqlite3.Text("tpl-builtin-event"),
      @sqlite3.Text("大型活动策划执行"),
      @sqlite3.Text("event"),
      @sqlite3.Text("适用于峰会、新品发布会与年会全案策划，覆盖创意提案、舞美搭建、嘉宾物料收集与复盘归档。"),
      @sqlite3.Text("#EA580C"),
      @sqlite3.Text("欢迎进入活动筹备专属门户！您可以在此核对主视觉与搭建方案、上传嘉宾名单与赞助商物料，并实时掌握彩排与执行进展。"),
      @sqlite3.Text(event_ms),
      @sqlite3.Text(event_req),
      @sqlite3.Text(now),
      @sqlite3.Text(now),
    ],
  ]

  for row in templates {
    bind_all(ins, row)
    let _ = step_stmt(ins)
    ins.reset() catch { _ => () }
  }
}

///|
fn Store::project_exists(
  self : Store,
  project_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM projects WHERE id = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  step_stmt(stmt)
}

///|
fn Store::count_requests_for_project(
  self : Store,
  project_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM client_requests WHERE project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::count_visits_for_project(
  self : Store,
  project_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM portal_visits WHERE project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
/// Idempotently seed client_requests and portal_visits for demo projects (safe for existing 0.1.0 DB upgrades).
fn Store::seed_upgrade_demo_data(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let d1 = @plugin_kit.format_iso_ms(now - 86_400_000L * 10L)
  let d2 = @plugin_kit.format_iso_ms(now - 86_400_000L * 4L)
  let d3 = @plugin_kit.format_iso_ms(now - 3_600_000L * 6L)
  let d4 = @plugin_kit.format_iso_ms(now - 3_600_000L * 2L)
  let due_past = @plugin_kit.format_date_utc(now - 86_400_000L * 3L)
  let due_soon = @plugin_kit.format_date_utc(now + 86_400_000L * 4L)
  let due_next = @plugin_kit.format_date_utc(now + 86_400_000L * 10L)

  let ins_req = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO client_requests (id, project_id, title, description, kind, required, due_date, status, sort_order, submitted_by, submitted_note, file_name, stored_name, mime_type, file_size, submitted_at, review_note, reviewed_by_id, reviewed_by_name, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(ins_req)

  if self.project_exists("prj-yunfan-01") &&
    self.count_requests_for_project("prj-yunfan-01") == 0 {
    let rows : Array[Array[@sqlite3.Value]] = [
      [
        @sqlite3.Text("req-yf-1"),
        @sqlite3.Text("prj-yunfan-01"),
        @sqlite3.Text("提供企业 Logo 矢量源文件与标准字体包"),
        @sqlite3.Text("用于官网页头、页脚与品牌延展视觉规范制作，请上传 SVG/AI 或压缩说明文档。"),
        @sqlite3.Text("file_upload"),
        @sqlite3.Integer(1L),
        @sqlite3.Text(due_past),
        @sqlite3.Text("approved"),
        @sqlite3.Integer(1L),
        @sqlite3.Text("林嘉言"),
        @sqlite3.Text("已整理品牌资产说明与字体授权清单，请查收。"),
        @sqlite3.Text("yunfan-brand-assets-brief.md"),
        @sqlite3.Text("seed-yunfan-brand-assets-brief.md"),
        @sqlite3.Text("text/markdown; charset=utf-8"),
        @sqlite3.Integer(640L),
        @sqlite3.Text(d2),
        @sqlite3.Text("源文件与字体授权齐全，已核验收齐。"),
        @sqlite3.Integer(1L),
        @sqlite3.Text("陈默"),
        @sqlite3.Text(d2),
        @sqlite3.Text(d1),
        @sqlite3.Text(d2),
      ],
      [
        @sqlite3.Text("req-yf-2"),
        @sqlite3.Text("prj-yunfan-01"),
        @sqlite3.Text("提交官网产品核心卖点文案与标杆客户案例"),
        @sqlite3.Text("请提供首页、产品矩阵页及 3 个行业案例的最终对外审定文案。"),
        @sqlite3.Text("file_upload"),
        @sqlite3.Integer(1L),
        @sqlite3.Text(due_soon),
        @sqlite3.Text("submitted"),
        @sqlite3.Integer(2L),
        @sqlite3.Text("林嘉言"),
        @sqlite3.Text("市场部已定稿 3 个核心案例与产品亮点文案，麻烦团队核验字数与排版适配。"),
        @sqlite3.Text("yunfan-copy-draft.md"),
        @sqlite3.Text("seed-yunfan-copy-draft.md"),
        @sqlite3.Text("text/markdown; charset=utf-8"),
        @sqlite3.Integer(780L),
        @sqlite3.Text(d4),
        @sqlite3.Text(""),
        @sqlite3.Integer(0L),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(d1),
        @sqlite3.Text(d4),
      ],
      [
        @sqlite3.Text("req-yf-3"),
        @sqlite3.Text("prj-yunfan-01"),
        @sqlite3.Text("提供官网生产域名解析权限与上线备案信息"),
        @sqlite3.Text("用于阶段三前端部署与 HTTPS 证书配置，请上传域名解析说明或联系人授权单。"),
        @sqlite3.Text("file_upload"),
        @sqlite3.Integer(1L),
        @sqlite3.Text(due_next),
        @sqlite3.Text("pending"),
        @sqlite3.Integer(3L),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Integer(0L),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Integer(0L),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(d2),
        @sqlite3.Text(d2),
      ],
    ]
    for row in rows {
      bind_all(ins_req, row)
      let _ = step_stmt(ins_req)
      ins_req.reset() catch { _ => () }
    }
  }

  if self.project_exists("prj-huarui-02") &&
    self.count_requests_for_project("prj-huarui-02") == 0 {
    let rows : Array[Array[@sqlite3.Value]] = [
      [
        @sqlite3.Text("req-hr-1"),
        @sqlite3.Text("prj-huarui-02"),
        @sqlite3.Text("确认全球 12 个中心仓编码与时区映射口径"),
        @sqlite3.Text("请确认仓储系统导出口径与财务结账周期一致。"),
        @sqlite3.Text("confirm_only"),
        @sqlite3.Integer(1L),
        @sqlite3.Text(due_past),
        @sqlite3.Text("approved"),
        @sqlite3.Integer(1L),
        @sqlite3.Text("周志远"),
        @sqlite3.Text("已由运营与财务部门联合确认口径无误。"),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Integer(0L),
        @sqlite3.Text(d2),
        @sqlite3.Text("确认记录已归档。"),
        @sqlite3.Integer(1L),
        @sqlite3.Text("苏晴"),
        @sqlite3.Text(d2),
        @sqlite3.Text(d1),
        @sqlite3.Text(d2),
      ],
      [
        @sqlite3.Text("req-hr-2"),
        @sqlite3.Text("prj-huarui-02"),
        @sqlite3.Text("提供 ERP 预发环境 Webhook 密钥与白名单 IP"),
        @sqlite3.Text("用于阶段二实时库存预警消息联调，请上传加密配置清单。"),
        @sqlite3.Text("file_upload"),
        @sqlite3.Integer(1L),
        @sqlite3.Text(due_soon),
        @sqlite3.Text("pending"),
        @sqlite3.Integer(2L),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Integer(0L),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Integer(0L),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(d2),
        @sqlite3.Text(d2),
      ],
    ]
    for row in rows {
      bind_all(ins_req, row)
      let _ = step_stmt(ins_req)
      ins_req.reset() catch { _ => () }
    }
  }

  if self.project_exists("prj-qinghe-03") &&
    self.count_requests_for_project("prj-qinghe-03") == 0 {
    let rows : Array[Array[@sqlite3.Value]] = [
      [
        @sqlite3.Text("req-qh-1"),
        @sqlite3.Text("prj-qinghe-03"),
        @sqlite3.Text("提供小程序主体资质与微信支付商户号配置"),
        @sqlite3.Text("用于会员权益充值与预约扣费功能联调。"),
        @sqlite3.Text("file_upload"),
        @sqlite3.Integer(1L),
        @sqlite3.Text(due_past),
        @sqlite3.Text("approved"),
        @sqlite3.Integer(1L),
        @sqlite3.Text("唐思远"),
        @sqlite3.Text("已完成资质与商户号参数提交。"),
        @sqlite3.Text("yunfan-brand-assets-brief.md"),
        @sqlite3.Text("seed-yunfan-brand-assets-brief.md"),
        @sqlite3.Text("text/markdown; charset=utf-8"),
        @sqlite3.Integer(640L),
        @sqlite3.Text(d1),
        @sqlite3.Text("配置校验通过。"),
        @sqlite3.Integer(1L),
        @sqlite3.Text("陈默"),
        @sqlite3.Text(d1),
        @sqlite3.Text(d1),
        @sqlite3.Text(d1),
      ],
      [
        @sqlite3.Text("req-qh-2"),
        @sqlite3.Text("prj-qinghe-03"),
        @sqlite3.Text("确认正式版小程序上线发布与运维交接完成"),
        @sqlite3.Text("确认所有源码权限、监控告警与值班联系人已顺利交接。"),
        @sqlite3.Text("confirm_only"),
        @sqlite3.Integer(1L),
        @sqlite3.Text(due_past),
        @sqlite3.Text("approved"),
        @sqlite3.Integer(2L),
        @sqlite3.Text("唐思远"),
        @sqlite3.Text("已核对交接清单，全部就绪。"),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Text(""),
        @sqlite3.Integer(0L),
        @sqlite3.Text(d2),
        @sqlite3.Text("结项资料收齐归档。"),
        @sqlite3.Integer(1L),
        @sqlite3.Text("陈默"),
        @sqlite3.Text(d2),
        @sqlite3.Text(d1),
        @sqlite3.Text(d2),
      ],
    ]
    for row in rows {
      bind_all(ins_req, row)
      let _ = step_stmt(ins_req)
      ins_req.reset() catch { _ => () }
    }
  }

  // Seed demo portal_visits & backfill last_visit_at if empty
  let ins_visit = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO portal_visits (id, project_id, visitor_name, visitor_ip, user_agent, visited_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(ins_visit)

  let upd_last = prepare_stmt(
    self.conn,
    "UPDATE projects SET last_visit_at = ? WHERE id = ? AND last_visit_at = ''",
  )
  defer finalize_stmt(upd_last)

  let visit_seeds : Array[(String, String, String, String, String, String)] = [
    (
      "vis-yf-1",
      "prj-yunfan-01",
      "林嘉言",
      "203.0.113.24",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0",
      d3,
    ),
    (
      "vis-yf-2",
      "prj-yunfan-01",
      "林嘉言",
      "203.0.113.24",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
      d4,
    ),
    (
      "vis-hr-1",
      "prj-huarui-02",
      "周志远",
      "198.51.100.18",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/131.0",
      d3,
    ),
    (
      "vis-qh-1",
      "prj-qinghe-03",
      "唐思远",
      "192.0.2.42",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1",
      d2,
    ),
  ]
  for v in visit_seeds {
    let (vid, pid, vname, vip, vua, vat) = v
    if self.project_exists(pid) {
      if self.count_visits_for_project(pid) == 0 || vid == "vis-yf-2" {
        bind_all(ins_visit, [
          @sqlite3.Text(vid),
          @sqlite3.Text(pid),
          @sqlite3.Text(vname),
          @sqlite3.Text(vip),
          @sqlite3.Text(vua),
          @sqlite3.Text(vat),
        ])
        let _ = step_stmt(ins_visit)
        ins_visit.reset() catch { _ => () }
      }
      bind_all(upd_last, [@sqlite3.Text(vat), @sqlite3.Text(pid)])
      let _ = step_stmt(upd_last)
      upd_last.reset() catch { _ => () }
    }
  }
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::count_projects(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM projects")
  defer finalize_stmt(stmt)
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::seed_demo_data(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let d1 = @plugin_kit.format_iso_ms(now - 86_400_000L * 14L)
  let d2 = @plugin_kit.format_iso_ms(now - 86_400_000L * 6L)
  let d3 = @plugin_kit.format_iso_ms(now - 86_400_000L * 2L)
  let d4 = @plugin_kit.format_iso_ms(now - 3_600_000L * 8L)
  let d5 = @plugin_kit.format_iso_ms(now - 3_600_000L * 2L)
  let due_past = @plugin_kit.format_date_utc(now - 86_400_000L * 5L)
  let due_soon = @plugin_kit.format_date_utc(now + 86_400_000L * 3L)
  let due_next = @plugin_kit.format_date_utc(now + 86_400_000L * 14L)
  let exp_future = @plugin_kit.format_date_utc(now + 86_400_000L * 90L)

  // Project 1 passcode: "2026"
  let p1_hash = hash_passcode_with_salt("chseed2026salt01", "2026")

  let insert_proj = prepare_stmt(
    self.conn,
    "INSERT INTO projects (id, name, client_name, contact_name, contact_email, description, welcome_message, accent_color, status, owner_id, owner_name, share_token, portal_enabled, passcode_hash, expires_at, portal_visits, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(insert_proj)

  // Project 1: Accepting, passcode protected ("2026")
  bind_all(insert_proj, [
    @sqlite3.Text("prj-yunfan-01"),
    @sqlite3.Text("云帆智能官网改版与品牌设计"),
    @sqlite3.Text("星辰云帆科技"),
    @sqlite3.Text("林嘉言"),
    @sqlite3.Text("lin.jiayan@yunfan.example"),
    @sqlite3.Text("包含品牌视觉升级、官网全端响应式设计与前端交互交付"),
    @sqlite3.Text("欢迎进入星辰云帆专属项目门户。您可以在此审阅最新设计交付物、在线完成里程碑签字验收并与交付团队直接沟通。"),
    @sqlite3.Text("#2A74E8"),
    @sqlite3.Text("accepting"),
    @sqlite3.Integer(1L),
    @sqlite3.Text("陈默"),
    @sqlite3.Text("demo-yunfan-2026"),
    @sqlite3.Integer(1L),
    @sqlite3.Text(p1_hash),
    @sqlite3.Text(exp_future),
    @sqlite3.Integer(28L),
    @sqlite3.Integer(1L),
    @sqlite3.Text("陈默"),
    @sqlite3.Text(d1),
    @sqlite3.Text(d5),
  ])
  let _ = step_stmt(insert_proj)
  insert_proj.reset() catch { _ => () }

  // Project 2: Delivering, direct login-free portal
  bind_all(insert_proj, [
    @sqlite3.Text("prj-huarui-02"),
    @sqlite3.Text("华睿供应链数据中台二期实施"),
    @sqlite3.Text("华睿国际物流集团"),
    @sqlite3.Text("周志远"),
    @sqlite3.Text("zhou.zy@huarui.example"),
    @sqlite3.Text("覆盖全球仓网实时库存大屏、预警规则引擎与 ERP 双向接口联调"),
    @sqlite3.Text("您好，这里是华睿供应链二期项目交付门户。所有阶段文档与接口规范均按版本归档，欢迎随时查阅与反馈。"),
    @sqlite3.Text("#0EA5A4"),
    @sqlite3.Text("delivering"),
    @sqlite3.Integer(1L),
    @sqlite3.Text("苏晴"),
    @sqlite3.Text("demo-huarui-data"),
    @sqlite3.Integer(1L),
    @sqlite3.Text(""),
    @sqlite3.Text(exp_future),
    @sqlite3.Integer(19L),
    @sqlite3.Integer(1L),
    @sqlite3.Text("苏晴"),
    @sqlite3.Text(d1),
    @sqlite3.Text(d4),
  ])
  let _ = step_stmt(insert_proj)
  insert_proj.reset() catch { _ => () }

  // Project 3: Completed
  bind_all(insert_proj, [
    @sqlite3.Text("prj-qinghe-03"),
    @sqlite3.Text("青禾新能源小程序全案交付"),
    @sqlite3.Text("青禾绿能科技"),
    @sqlite3.Text("唐思远"),
    @sqlite3.Text("tang.sy@qinghe.example"),
    @sqlite3.Text("充电桩预约、会员权益与售后工单小程序端到端研发与运维移交"),
    @sqlite3.Text("感谢青禾绿能团队的信任！项目已完成全部里程碑验收，归档交付包与运维手册可随时在此下载。"),
    @sqlite3.Text("#16A34A"),
    @sqlite3.Text("completed"),
    @sqlite3.Integer(1L),
    @sqlite3.Text("陈默"),
    @sqlite3.Text("demo-qinghe-miniapp"),
    @sqlite3.Integer(1L),
    @sqlite3.Text(""),
    @sqlite3.Text(""),
    @sqlite3.Integer(42L),
    @sqlite3.Integer(1L),
    @sqlite3.Text("陈默"),
    @sqlite3.Text(d1),
    @sqlite3.Text(d3),
  ])
  let _ = step_stmt(insert_proj)

  // Seed milestones
  let insert_ms = prepare_stmt(
    self.conn,
    "INSERT INTO milestones (id, project_id, title, description, due_date, owner_id, owner_name, status, sort_order, accepted_by, acceptance_note, signature_type, signature_data, accepted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(insert_ms)

  let ms_rows : Array[Array[@sqlite3.Value]] = [
    [
      @sqlite3.Text("ms-yf-1"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("阶段一：品牌视觉升级与设计规范"),
      @sqlite3.Text("输出新版 Logo 应用规范、色板体系、字体阶梯与关键图形组件库。"),
      @sqlite3.Text(due_past),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text("approved"),
      @sqlite3.Integer(1L),
      @sqlite3.Text("林嘉言"),
      @sqlite3.Text("品牌视觉方向符合预期，色彩与组件规范清晰，同意进入官网高保真阶段。"),
      @sqlite3.Text("typed"),
      @sqlite3.Text("林嘉言 · 星辰云帆科技"),
      @sqlite3.Text(d2),
      @sqlite3.Text(d1),
      @sqlite3.Text(d2),
    ],
    [
      @sqlite3.Text("ms-yf-2"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("阶段二：官网高保真原型与交互终稿"),
      @sqlite3.Text("涵盖首页、产品矩阵、客户案例、关于我们及移动端响应式高保真稿件与动效标注。"),
      @sqlite3.Text(due_soon),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text("pending_acceptance"),
      @sqlite3.Integer(2L),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(d2),
      @sqlite3.Text(d4),
    ],
    [
      @sqlite3.Text("ms-yf-3"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("阶段三：前端响应式研发与上线交付"),
      @sqlite3.Text("完成多端适配开发、SEO 结构化数据优化、性能体检与生产部署。"),
      @sqlite3.Text(due_next),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text("in_progress"),
      @sqlite3.Integer(3L),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(d2),
      @sqlite3.Text(d3),
    ],
    [
      @sqlite3.Text("ms-hr-1"),
      @sqlite3.Text("prj-huarui-02"),
      @sqlite3.Text("阶段一：数据架构蓝图与指标口径定稿"),
      @sqlite3.Text("确认全球 12 个中心仓的库存汇总模型、延迟 SLA 与权限矩阵。"),
      @sqlite3.Text(due_past),
      @sqlite3.Integer(1L),
      @sqlite3.Text("苏晴"),
      @sqlite3.Text("approved"),
      @sqlite3.Integer(1L),
      @sqlite3.Text("周志远"),
      @sqlite3.Text("指标口径已由供应链与财务双部门确认无误。"),
      @sqlite3.Text("typed"),
      @sqlite3.Text("周志远"),
      @sqlite3.Text(d2),
      @sqlite3.Text(d1),
      @sqlite3.Text(d2),
    ],
    [
      @sqlite3.Text("ms-hr-2"),
      @sqlite3.Text("prj-huarui-02"),
      @sqlite3.Text("阶段二：实时库存大屏与预警中心验收"),
      @sqlite3.Text("交付可视化实时监控大屏、缺货预警推送及异常单据追踪模块。"),
      @sqlite3.Text(due_soon),
      @sqlite3.Integer(1L),
      @sqlite3.Text("苏晴"),
      @sqlite3.Text("pending_acceptance"),
      @sqlite3.Integer(2L),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(d2),
      @sqlite3.Text(d4),
    ],
    [
      @sqlite3.Text("ms-hr-3"),
      @sqlite3.Text("prj-huarui-02"),
      @sqlite3.Text("阶段三：压力测试报告与正式割接"),
      @sqlite3.Text("完成万级并发查询压测、容灾演练与运维培训。"),
      @sqlite3.Text(due_next),
      @sqlite3.Integer(1L),
      @sqlite3.Text("苏晴"),
      @sqlite3.Text("not_started"),
      @sqlite3.Integer(3L),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(d2),
      @sqlite3.Text(d2),
    ],
    [
      @sqlite3.Text("ms-qh-1"),
      @sqlite3.Text("prj-qinghe-03"),
      @sqlite3.Text("阶段一：小程序交互与视觉定稿"),
      @sqlite3.Text("完成充电地图、预约下单与权益中心全流程原型确认。"),
      @sqlite3.Text(due_past),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text("approved"),
      @sqlite3.Integer(1L),
      @sqlite3.Text("唐思远"),
      @sqlite3.Text("设计清爽易用，确认定稿。"),
      @sqlite3.Text("typed"),
      @sqlite3.Text("唐思远"),
      @sqlite3.Text(d2),
      @sqlite3.Text(d1),
      @sqlite3.Text(d2),
    ],
    [
      @sqlite3.Text("ms-qh-2"),
      @sqlite3.Text("prj-qinghe-03"),
      @sqlite3.Text("阶段二：正式发版与运维手册移交"),
      @sqlite3.Text("通过线上审核并完成源码仓库、部署文档与监控告警移交。"),
      @sqlite3.Text(due_past),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text("approved"),
      @sqlite3.Integer(2L),
      @sqlite3.Text("唐思远"),
      @sqlite3.Text("全量功能验收通过，项目正式结项。"),
      @sqlite3.Text("typed"),
      @sqlite3.Text("唐思远 · 青禾绿能"),
      @sqlite3.Text(d3),
      @sqlite3.Text(d2),
      @sqlite3.Text(d3),
    ],
  ]
  for row in ms_rows {
    bind_all(insert_ms, row)
    let _ = step_stmt(insert_ms)
    insert_ms.reset() catch { _ => () }
  }

  // Seed deliverables
  let insert_del = prepare_stmt(
    self.conn,
    "INSERT INTO deliverables (id, project_id, milestone_id, package_name, title, version, description, kind, file_name, stored_name, mime_type, file_size, external_url, download_count, uploaded_by, uploaded_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(insert_del)

  let del_rows : Array[Array[@sqlite3.Value]] = [
    [
      @sqlite3.Text("del-yf-1"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("ms-yf-1"),
      @sqlite3.Text("品牌视觉规范包"),
      @sqlite3.Text("云帆品牌标识与色彩规范图谱"),
      @sqlite3.Text("v2.0"),
      @sqlite3.Text("包含主视觉标识、标准色阶、安全留白与深浅底适配示范。"),
      @sqlite3.Text("file"),
      @sqlite3.Text("yunfan-brand-guide-v2.svg"),
      @sqlite3.Text("seed-yunfan-brand-guide-v2.svg"),
      @sqlite3.Text("image/svg+xml"),
      @sqlite3.Integer(1280L),
      @sqlite3.Text(""),
      @sqlite3.Integer(4L),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text(d2),
    ],
    [
      @sqlite3.Text("del-yf-2"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("ms-yf-2"),
      @sqlite3.Text("官网高保真交付包"),
      @sqlite3.Text("官网核心页面交互与验收清单"),
      @sqlite3.Text("v2.1"),
      @sqlite3.Text("汇总首页、产品页、案例库及移动端断点规格说明，供本次验收核对。"),
      @sqlite3.Text("file"),
      @sqlite3.Text("yunfan-homepage-spec-v2.1.md"),
      @sqlite3.Text("seed-yunfan-homepage-spec-v2.1.md"),
      @sqlite3.Text("text/markdown; charset=utf-8"),
      @sqlite3.Integer(960L),
      @sqlite3.Text(""),
      @sqlite3.Integer(2L),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text(d4),
    ],
    [
      @sqlite3.Text("del-yf-3"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("ms-yf-2"),
      @sqlite3.Text("官网高保真交付包"),
      @sqlite3.Text("在线交互原型演示链接"),
      @sqlite3.Text("v2.1"),
      @sqlite3.Text("可直接在浏览器体验首页动效、导航切换与产品详情页交互。"),
      @sqlite3.Text("link"),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Text(""),
      @sqlite3.Integer(0L),
      @sqlite3.Text("https://example.com/demos/yunfan-website-v2"),
      @sqlite3.Integer(5L),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text(d4),
    ],
    [
      @sqlite3.Text("del-hr-1"),
      @sqlite3.Text("prj-huarui-02"),
      @sqlite3.Text("ms-hr-2"),
      @sqlite3.Text("数据中台交付文档包"),
      @sqlite3.Text("实时库存指标口径与接口契约"),
      @sqlite3.Text("v1.2"),
      @sqlite3.Text("定义 12 个中心仓实时汇总字段、预警阈值与 Webhook 推送格式。"),
      @sqlite3.Text("file"),
      @sqlite3.Text("huarui-inventory-api-v1.2.md"),
      @sqlite3.Text("seed-huarui-inventory-api-v1.2.md"),
      @sqlite3.Text("text/markdown; charset=utf-8"),
      @sqlite3.Integer(1040L),
      @sqlite3.Text(""),
      @sqlite3.Integer(3L),
      @sqlite3.Integer(1L),
      @sqlite3.Text("苏晴"),
      @sqlite3.Text(d3),
    ],
    [
      @sqlite3.Text("del-qh-1"),
      @sqlite3.Text("prj-qinghe-03"),
      @sqlite3.Text("ms-qh-2"),
      @sqlite3.Text("结项移交资料包"),
      @sqlite3.Text("小程序运维与发布交接手册"),
      @sqlite3.Text("v1.0"),
      @sqlite3.Text("包含版本发布流程、监控告警清单与常见故障应急预案。"),
      @sqlite3.Text("file"),
      @sqlite3.Text("qinghe-handover-manual-v1.0.md"),
      @sqlite3.Text("seed-qinghe-handover-manual-v1.0.md"),
      @sqlite3.Text("text/markdown; charset=utf-8"),
      @sqlite3.Integer(820L),
      @sqlite3.Text(""),
      @sqlite3.Integer(6L),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text(d3),
    ],
  ]
  for row in del_rows {
    bind_all(insert_del, row)
    let _ = step_stmt(insert_del)
    insert_del.reset() catch { _ => () }
  }

  // Seed download logs
  let insert_dl = prepare_stmt(
    self.conn,
    "INSERT INTO download_logs (id, project_id, deliverable_id, deliverable_title, file_name, actor_type, actor_name, visitor_ip, user_agent, downloaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(insert_dl)

  let dl_rows : Array[Array[@sqlite3.Value]] = [
    [
      @sqlite3.Text("dl-seed-1"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("del-yf-1"),
      @sqlite3.Text("云帆品牌标识与色彩规范图谱"),
      @sqlite3.Text("yunfan-brand-guide-v2.svg"),
      @sqlite3.Text("client"),
      @sqlite3.Text("林嘉言"),
      @sqlite3.Text("203.0.113.24"),
      @sqlite3.Text("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"),
      @sqlite3.Text(d3),
    ],
    [
      @sqlite3.Text("dl-seed-2"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("del-yf-2"),
      @sqlite3.Text("官网核心页面交互与验收清单"),
      @sqlite3.Text("yunfan-homepage-spec-v2.1.md"),
      @sqlite3.Text("client"),
      @sqlite3.Text("林嘉言"),
      @sqlite3.Text("203.0.113.24"),
      @sqlite3.Text("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"),
      @sqlite3.Text(d4),
    ],
    [
      @sqlite3.Text("dl-seed-3"),
      @sqlite3.Text("prj-huarui-02"),
      @sqlite3.Text("del-hr-1"),
      @sqlite3.Text("实时库存指标口径与接口契约"),
      @sqlite3.Text("huarui-inventory-api-v1.2.md"),
      @sqlite3.Text("client"),
      @sqlite3.Text("周志远"),
      @sqlite3.Text("198.51.100.18"),
      @sqlite3.Text("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"),
      @sqlite3.Text(d4),
    ],
  ]
  for row in dl_rows {
    bind_all(insert_dl, row)
    let _ = step_stmt(insert_dl)
    insert_dl.reset() catch { _ => () }
  }

  // Seed updates (both client-visible and internal-only!)
  let insert_upd = prepare_stmt(
    self.conn,
    "INSERT INTO project_updates (id, project_id, title, content, visibility, kind, author_id, author_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(insert_upd)

  let upd_rows : Array[Array[@sqlite3.Value]] = [
    [
      @sqlite3.Text("upd-yf-1"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("第 3 周交付周报：官网高保真稿件已就绪，请审阅验收"),
      @sqlite3.Text("本周已完成官网 5 个核心页面的桌面与移动端高保真视觉稿，并同步上传了验收清单与交互演示链接。欢迎在「交付里程碑」中查看并完成阶段二在线签字验收。"),
      @sqlite3.Text("client"),
      @sqlite3.Text("progress"),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text(d4),
    ],
    [
      @sqlite3.Text("upd-yf-2"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("内部备忘：前端开发排期与性能基线预演"),
      @sqlite3.Text("仅内部可见：客户预计本周五前完成阶段二签字，前端团队下周一启动首页动效与 CMS 字段对接，首屏 LCP 目标控制在 1.5s 以内。"),
      @sqlite3.Text("internal"),
      @sqlite3.Text("progress"),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text(d4),
    ],
    [
      @sqlite3.Text("upd-hr-1"),
      @sqlite3.Text("prj-huarui-02"),
      @sqlite3.Text("实时库存大屏联调完成，开放预发环境体验"),
      @sqlite3.Text("12 个中心仓实时聚合流已稳定运行 72 小时，零延迟告警。请在阶段二里程碑审阅大屏功能与接口文档。"),
      @sqlite3.Text("client"),
      @sqlite3.Text("delivery"),
      @sqlite3.Integer(1L),
      @sqlite3.Text("苏晴"),
      @sqlite3.Text(d3),
    ],
    [
      @sqlite3.Text("upd-qh-1"),
      @sqlite3.Text("prj-qinghe-03"),
      @sqlite3.Text("项目正式结项归档"),
      @sqlite3.Text("全部里程碑已获客户签字确认，交付文件包已永久归档在本门户中。"),
      @sqlite3.Text("client"),
      @sqlite3.Text("acceptance"),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text(d3),
    ],
  ]
  for row in upd_rows {
    bind_all(insert_upd, row)
    let _ = step_stmt(insert_upd)
    insert_upd.reset() catch { _ => () }
  }

  // Seed two-way comments
  let insert_cmt = prepare_stmt(
    self.conn,
    "INSERT INTO comments (id, project_id, milestone_id, author_role, author_id, author_name, content, is_read_by_team, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(insert_cmt)

  let cmt_rows : Array[Array[@sqlite3.Value]] = [
    [
      @sqlite3.Text("cmt-yf-1"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("ms-yf-2"),
      @sqlite3.Text("team"),
      @sqlite3.Integer(1L),
      @sqlite3.Text("陈默"),
      @sqlite3.Text("林总您好，官网高保真原型和验收清单已经上传到交付文件包，重点优化了产品对比卡片的移动端展示，请查收。"),
      @sqlite3.Integer(1L),
      @sqlite3.Text(d4),
    ],
    [
      @sqlite3.Text("cmt-yf-2"),
      @sqlite3.Text("prj-yunfan-01"),
      @sqlite3.Text("ms-yf-2"),
      @sqlite3.Text("client"),
      @sqlite3.Integer(0L),
      @sqlite3.Text("林嘉言"),
      @sqlite3.Text("收到！整体节奏非常清晰，市场部今天下午会集中看一遍移动端效果，确认没问题后我们直接在门户里签字通过。"),
      @sqlite3.Integer(0L),
      @sqlite3.Text(d5),
    ],
    [
      @sqlite3.Text("cmt-hr-1"),
      @sqlite3.Text("prj-huarui-02"),
      @sqlite3.Text("ms-hr-2"),
      @sqlite3.Text("client"),
      @sqlite3.Integer(0L),
      @sqlite3.Text("周志远"),
      @sqlite3.Text("华东仓的预警阈值希望再增加一个「安全库存天数 < 3 天」的快捷筛选，方便值班同事排查。"),
      @sqlite3.Integer(0L),
      @sqlite3.Text(d4),
    ],
    [
      @sqlite3.Text("cmt-qh-1"),
      @sqlite3.Text("prj-qinghe-03"),
      @sqlite3.Text("ms-qh-2"),
      @sqlite3.Text("client"),
      @sqlite3.Integer(0L),
      @sqlite3.Text("唐思远"),
      @sqlite3.Text("交付很顺畅，运维手册也很详尽，期待下个季度二期合作！"),
      @sqlite3.Integer(1L),
      @sqlite3.Text(d3),
    ],
  ]
  for row in cmt_rows {
    bind_all(insert_cmt, row)
    let _ = step_stmt(insert_cmt)
    insert_cmt.reset() catch { _ => () }
  }
}

///|
fn read_project_row(stmt : @sqlite3.Statement) -> ProjectRecord {
  {
    id: col_str(stmt, 0),
    name: col_str(stmt, 1),
    client_name: col_str(stmt, 2),
    contact_name: col_str(stmt, 3),
    contact_email: col_str(stmt, 4),
    description: col_str(stmt, 5),
    welcome_message: col_str(stmt, 6),
    accent_color: col_str(stmt, 7),
    status: col_str(stmt, 8),
    owner_id: col_int(stmt, 9),
    owner_name: col_str(stmt, 10),
    share_token: col_str(stmt, 11),
    portal_enabled: col_int(stmt, 12) != 0,
    passcode_hash: col_str(stmt, 13),
    expires_at: col_str(stmt, 14),
    portal_visits: col_int(stmt, 15),
    last_visit_at: col_str(stmt, 16),
    created_by: col_int(stmt, 17),
    created_by_name: col_str(stmt, 18),
    created_at: col_str(stmt, 19),
    updated_at: col_str(stmt, 20),
    milestone_total: col_int(stmt, 21),
    milestone_approved: col_int(stmt, 22),
    milestone_pending_acceptance: col_int(stmt, 23),
    deliverable_count: col_int(stmt, 24),
    download_count: col_int(stmt, 25),
    unread_client_comments: col_int(stmt, 26),
    pending_request_review: col_int(stmt, 27),
    request_total: col_int(stmt, 28),
    request_approved: col_int(stmt, 29),
  }
}

///|
const PROJECT_SELECT_SQL : String = "SELECT p.id, p.name, p.client_name, p.contact_name, p.contact_email, p.description, p.welcome_message, p.accent_color, p.status, p.owner_id, p.owner_name, p.share_token, p.portal_enabled, p.passcode_hash, p.expires_at, p.portal_visits, p.last_visit_at, p.created_by, p.created_by_name, p.created_at, p.updated_at, (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id), (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.status = 'approved'), (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.status = 'pending_acceptance'), (SELECT COUNT(*) FROM deliverables d WHERE d.project_id = p.id), (SELECT COALESCE(SUM(d.download_count), 0) FROM deliverables d WHERE d.project_id = p.id), (SELECT COUNT(*) FROM comments c WHERE c.project_id = p.id AND c.author_role = 'client' AND c.is_read_by_team = 0), (SELECT COUNT(*) FROM client_requests r WHERE r.project_id = p.id AND r.status = 'submitted'), (SELECT COUNT(*) FROM client_requests r WHERE r.project_id = p.id), (SELECT COUNT(*) FROM client_requests r WHERE r.project_id = p.id AND r.status = 'approved') FROM projects p"

///|
pub fn Store::list_projects(
  self : Store,
  search~ : String = "",
  status~ : String = "all",
) -> Array[ProjectRecord] raise @plugin_kit.ApiFail {
  let conds : Array[String] = []
  let vals : Array[@sqlite3.Value] = []
  let s = search.trim().to_owned()
  if s != "" {
    let pat = "%" + s + "%"
    conds.push(
      "(p.name LIKE ? OR p.client_name LIKE ? OR p.contact_name LIKE ? OR p.owner_name LIKE ?)",
    )
    vals.push(@sqlite3.Text(pat))
    vals.push(@sqlite3.Text(pat))
    vals.push(@sqlite3.Text(pat))
    vals.push(@sqlite3.Text(pat))
  }
  let st = status.trim().to_owned().to_lower()
  if st != "" && st != "all" {
    conds.push("p.status = ?")
    vals.push(@sqlite3.Text(st))
  }
  let where_clause = if conds.length() == 0 {
    ""
  } else {
    " WHERE " + conds.join(" AND ")
  }
  let sql = PROJECT_SELECT_SQL + where_clause + " ORDER BY p.updated_at DESC"
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_stmt(stmt)
  bind_all(stmt, vals)
  let out : Array[ProjectRecord] = []
  while step_stmt(stmt) {
    out.push(read_project_row(stmt))
  }
  out
}

///|
pub fn Store::get_kpi_summary(self : Store) -> KpiSummary raise @plugin_kit.ApiFail {
  let sql =
    #|SELECT
    #|  (SELECT COUNT(*) FROM projects WHERE status IN ('preparing', 'delivering', 'accepting')),
    #|  (SELECT COUNT(*) FROM milestones WHERE status = 'pending_acceptance'),
    #|  (SELECT COUNT(*) FROM deliverables),
    #|  (SELECT COUNT(*) FROM comments WHERE author_role = 'client' AND is_read_by_team = 0),
    #|  (SELECT COUNT(*) FROM client_requests WHERE status = 'submitted'),
    #|  (SELECT COUNT(*) FROM projects),
    #|  (SELECT COALESCE(SUM(download_count), 0) FROM deliverables)
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_stmt(stmt)
  if step_stmt(stmt) {
    {
      active_projects: col_int(stmt, 0),
      pending_acceptances: col_int(stmt, 1),
      delivered_packages: col_int(stmt, 2),
      unread_client_comments: col_int(stmt, 3),
      pending_request_reviews: col_int(stmt, 4),
      total_projects: col_int(stmt, 5),
      total_downloads: col_int(stmt, 6),
    }
  } else {
    {
      active_projects: 0,
      pending_acceptances: 0,
      delivered_packages: 0,
      unread_client_comments: 0,
      pending_request_reviews: 0,
      total_projects: 0,
      total_downloads: 0,
    }
  }
}

///|
pub fn Store::get_project_by_id(
  self : Store,
  id : String,
) -> ProjectRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, PROJECT_SELECT_SQL + " WHERE p.id = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some(read_project_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_project_by_token(
  self : Store,
  token : String,
) -> ProjectRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    PROJECT_SELECT_SQL + " WHERE p.share_token = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(token)])
  if step_stmt(stmt) {
    Some(read_project_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::token_exists(
  self : Store,
  token : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM projects WHERE share_token = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(token)])
  step_stmt(stmt)
}

///|
pub fn Store::create_project(
  self : Store,
  id : String,
  share_token : String,
  passcode_hash : String,
  input : ProjectInput,
  user : AuthUser,
) -> ProjectRecord raise @plugin_kit.ApiFail {
  if input.name == "" {
    raise @plugin_kit.BadRequest("MISSING_NAME", "项目名称不能为空")
  }
  if input.client_name == "" {
    raise @plugin_kit.BadRequest("MISSING_CLIENT", "客户名称不能为空")
  }
  let now = @plugin_kit.now_iso()
  let owner_id = if input.owner_id > 0 { input.owner_id } else { user.userid }
  let owner_name = if input.owner_name != "" {
    input.owner_name
  } else {
    user.nickname
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO projects (id, name, client_name, contact_name, contact_email, description, welcome_message, accent_color, status, owner_id, owner_name, share_token, portal_enabled, passcode_hash, expires_at, portal_visits, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(input.name),
    @sqlite3.Text(input.client_name),
    @sqlite3.Text(input.contact_name),
    @sqlite3.Text(input.contact_email),
    @sqlite3.Text(input.description),
    @sqlite3.Text(input.welcome_message),
    @sqlite3.Text(normalize_accent_color(input.accent_color)),
    @sqlite3.Text(normalize_project_status(input.status)),
    @sqlite3.Integer(owner_id.to_int64()),
    @sqlite3.Text(owner_name),
    @sqlite3.Text(share_token),
    @sqlite3.Integer(if input.portal_enabled { 1L } else { 0L }),
    @sqlite3.Text(passcode_hash),
    @sqlite3.Text(input.expires_at),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Text(user.nickname),
    @sqlite3.Text(now),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(stmt)
  match self.get_project_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("创建项目后未能读取记录")
  }
}

///|
pub fn Store::update_project(
  self : Store,
  id : String,
  input : ProjectInput,
  new_passcode_hash : String?,
) -> ProjectRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_project_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的客户项目")
  }
  if input.name == "" {
    raise @plugin_kit.BadRequest("MISSING_NAME", "项目名称不能为空")
  }
  if input.client_name == "" {
    raise @plugin_kit.BadRequest("MISSING_CLIENT", "客户名称不能为空")
  }
  let final_hash = if input.clear_passcode {
    ""
  } else {
    match new_passcode_hash {
      Some(h) if h != "" => h
      _ => existing.passcode_hash
    }
  }
  let now = @plugin_kit.now_iso()
  let owner_id = if input.owner_id > 0 {
    input.owner_id
  } else {
    existing.owner_id
  }
  let owner_name = if input.owner_name != "" {
    input.owner_name
  } else {
    existing.owner_name
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE projects SET name=?, client_name=?, contact_name=?, contact_email=?, description=?, welcome_message=?, accent_color=?, status=?, owner_id=?, owner_name=?, portal_enabled=?, passcode_hash=?, expires_at=?, updated_at=? WHERE id=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(input.name),
    @sqlite3.Text(input.client_name),
    @sqlite3.Text(input.contact_name),
    @sqlite3.Text(input.contact_email),
    @sqlite3.Text(input.description),
    @sqlite3.Text(input.welcome_message),
    @sqlite3.Text(normalize_accent_color(input.accent_color)),
    @sqlite3.Text(normalize_project_status(input.status)),
    @sqlite3.Integer(owner_id.to_int64()),
    @sqlite3.Text(owner_name),
    @sqlite3.Integer(if input.portal_enabled { 1L } else { 0L }),
    @sqlite3.Text(final_hash),
    @sqlite3.Text(input.expires_at),
    @sqlite3.Text(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  match self.get_project_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的客户项目")
  }
}

///|
pub fn Store::reset_project_token(
  self : Store,
  id : String,
  new_token : String,
) -> ProjectRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE projects SET share_token = ?, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(new_token),
    @sqlite3.Text(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  match self.get_project_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的客户项目")
  }
}

///|
pub fn Store::increment_portal_visits(
  self : Store,
  project_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE projects SET portal_visits = portal_visits + 1 WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::touch_project(
  self : Store,
  project_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE projects SET updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(@plugin_kit.now_iso()), @sqlite3.Text(project_id)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::delete_project(
  self : Store,
  id : String,
) -> Array[String] raise @plugin_kit.ApiFail {
  // Collect stored file names from deliverables and client_requests for cleanup
  let files : Array[String] = []
  let q = prepare_stmt(
    self.conn,
    "SELECT stored_name FROM deliverables WHERE project_id = ? AND stored_name != '' UNION ALL SELECT stored_name FROM client_requests WHERE project_id = ? AND stored_name != ''",
  )
  defer finalize_stmt(q)
  bind_all(q, [@sqlite3.Text(id), @sqlite3.Text(id)])
  while step_stmt(q) {
    let fname = col_str(q, 0)
    if fname != "" && !fname.has_prefix("seed-") {
      files.push(fname)
    }
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM projects WHERE id = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
  files
}

// ============================================================================
// Milestones & Online Client Acceptance
// ============================================================================

///|
fn read_milestone_row(stmt : @sqlite3.Statement) -> MilestoneRecord {
  {
    id: col_str(stmt, 0),
    project_id: col_str(stmt, 1),
    title: col_str(stmt, 2),
    description: col_str(stmt, 3),
    due_date: col_str(stmt, 4),
    owner_id: col_int(stmt, 5),
    owner_name: col_str(stmt, 6),
    status: col_str(stmt, 7),
    sort_order: col_int(stmt, 8),
    accepted_by: col_str(stmt, 9),
    acceptance_note: col_str(stmt, 10),
    signature_type: col_str(stmt, 11),
    signature_data: col_str(stmt, 12),
    accepted_at: col_str(stmt, 13),
    created_at: col_str(stmt, 14),
    updated_at: col_str(stmt, 15),
  }
}

///|
pub fn Store::list_milestones(
  self : Store,
  project_id : String,
) -> Array[MilestoneRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, title, description, due_date, owner_id, owner_name, status, sort_order, accepted_by, acceptance_note, signature_type, signature_data, accepted_at, created_at, updated_at FROM milestones WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  let out : Array[MilestoneRecord] = []
  while step_stmt(stmt) {
    out.push(read_milestone_row(stmt))
  }
  out
}

///|
pub fn Store::get_milestone(
  self : Store,
  project_id : String,
  milestone_id : String,
) -> MilestoneRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, title, description, due_date, owner_id, owner_name, status, sort_order, accepted_by, acceptance_note, signature_type, signature_data, accepted_at, created_at, updated_at FROM milestones WHERE id = ? AND project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(milestone_id), @sqlite3.Text(project_id)])
  if step_stmt(stmt) {
    Some(read_milestone_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_milestone(
  self : Store,
  id : String,
  project_id : String,
  input : MilestoneInput,
  user : AuthUser,
) -> MilestoneRecord raise @plugin_kit.ApiFail {
  if input.title == "" {
    raise @plugin_kit.BadRequest("MISSING_TITLE", "里程碑阶段名不能为空")
  }
  let now = @plugin_kit.now_iso()
  let next_order = if input.sort_order > 0 {
    input.sort_order
  } else {
    let q = prepare_stmt(
      self.conn,
      "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM milestones WHERE project_id = ?",
    )
    defer finalize_stmt(q)
    bind_all(q, [@sqlite3.Text(project_id)])
    if step_stmt(q) {
      col_int(q, 0)
    } else {
      1
    }
  }
  let owner_id = if input.owner_id > 0 { input.owner_id } else { user.userid }
  let owner_name = if input.owner_name != "" {
    input.owner_name
  } else {
    user.nickname
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO milestones (id, project_id, title, description, due_date, owner_id, owner_name, status, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(project_id),
    @sqlite3.Text(input.title),
    @sqlite3.Text(input.description),
    @sqlite3.Text(input.due_date),
    @sqlite3.Integer(owner_id.to_int64()),
    @sqlite3.Text(owner_name),
    @sqlite3.Text(normalize_milestone_status(input.status)),
    @sqlite3.Integer(next_order.to_int64()),
    @sqlite3.Text(now),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(stmt)
  self.touch_project(project_id)
  match self.get_milestone(project_id, id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("创建里程碑失败")
  }
}

///|
pub fn Store::update_milestone(
  self : Store,
  project_id : String,
  milestone_id : String,
  input : MilestoneInput,
) -> MilestoneRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_milestone(project_id, milestone_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的里程碑")
  }
  if input.title == "" {
    raise @plugin_kit.BadRequest("MISSING_TITLE", "里程碑阶段名不能为空")
  }
  let now = @plugin_kit.now_iso()
  let sort_order = if input.sort_order > 0 {
    input.sort_order
  } else {
    existing.sort_order
  }
  let owner_id = if input.owner_id > 0 {
    input.owner_id
  } else {
    existing.owner_id
  }
  let owner_name = if input.owner_name != "" {
    input.owner_name
  } else {
    existing.owner_name
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE milestones SET title=?, description=?, due_date=?, owner_id=?, owner_name=?, status=?, sort_order=?, updated_at=? WHERE id=? AND project_id=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(input.title),
    @sqlite3.Text(input.description),
    @sqlite3.Text(input.due_date),
    @sqlite3.Integer(owner_id.to_int64()),
    @sqlite3.Text(owner_name),
    @sqlite3.Text(normalize_milestone_status(input.status)),
    @sqlite3.Integer(sort_order.to_int64()),
    @sqlite3.Text(now),
    @sqlite3.Text(milestone_id),
    @sqlite3.Text(project_id),
  ])
  let _ = step_stmt(stmt)
  self.touch_project(project_id)
  match self.get_milestone(project_id, milestone_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的里程碑")
  }
}

///|
pub fn Store::delete_milestone(
  self : Store,
  project_id : String,
  milestone_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM milestones WHERE id = ? AND project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(milestone_id), @sqlite3.Text(project_id)])
  let _ = step_stmt(stmt)
  self.touch_project(project_id)
}

///|
pub fn Store::submit_milestone_acceptance(
  self : Store,
  project_id : String,
  milestone_id : String,
  update_id : String,
  input : AcceptanceInput,
) -> MilestoneRecord raise @plugin_kit.ApiFail {
  let ms = match self.get_milestone(project_id, milestone_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的里程碑")
  }
  if input.signer_name == "" {
    raise @plugin_kit.BadRequest("MISSING_SIGNER", "请填写验收人姓名")
  }
  let action = input.action.trim().to_owned().to_lower()
  let next_status = if action == "approve" {
    "approved"
  } else if action == "request_changes" {
    if input.note == "" {
      raise @plugin_kit.BadRequest("MISSING_NOTE", "提出修改意见时请填写具体说明")
    }
    "changes_requested"
  } else {
    raise @plugin_kit.BadRequest("INVALID_ACTION", "无效的验收操作")
  }
  let sig_type = if action == "approve" {
    if input.signature_type == "drawn" &&
      input.signature_data.has_prefix("data:image/png;base64,") {
      "drawn"
    } else {
      "typed"
    }
  } else {
    ""
  }
  let sig_data = if sig_type == "drawn" {
    if input.signature_data.length() > 350_000 {
      raise @plugin_kit.BadRequest("SIGNATURE_TOO_LARGE", "签名图像过大")
    }
    input.signature_data
  } else if sig_type == "typed" {
    if input.signature_data != "" {
      input.signature_data
    } else {
      input.signer_name
    }
  } else {
    ""
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE milestones SET status=?, accepted_by=?, acceptance_note=?, signature_type=?, signature_data=?, accepted_at=?, updated_at=? WHERE id=? AND project_id=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(next_status),
    @sqlite3.Text(input.signer_name),
    @sqlite3.Text(input.note),
    @sqlite3.Text(sig_type),
    @sqlite3.Text(sig_data),
    @sqlite3.Text(now),
    @sqlite3.Text(now),
    @sqlite3.Text(milestone_id),
    @sqlite3.Text(project_id),
  ])
  let _ = step_stmt(stmt)

  // Automatically record an activity update synced to internal & client timeline
  let upd_title = if next_status == "approved" {
    "客户已确认验收：\{ms.title}"
  } else {
    "客户提出修改意见：\{ms.title}"
  }
  let upd_content = if input.note != "" {
    "验收人：\{input.signer_name}\n说明：\{input.note}"
  } else {
    "验收人：\{input.signer_name} 已在线签署确认验收。"
  }
  let ins_upd = prepare_stmt(
    self.conn,
    "INSERT INTO project_updates (id, project_id, title, content, visibility, kind, author_id, author_name, created_at) VALUES (?, ?, ?, ?, 'client', 'acceptance', 0, ?, ?)",
  )
  defer finalize_stmt(ins_upd)
  bind_all(ins_upd, [
    @sqlite3.Text(update_id),
    @sqlite3.Text(project_id),
    @sqlite3.Text(upd_title),
    @sqlite3.Text(upd_content),
    @sqlite3.Text(input.signer_name),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(ins_upd)
  self.touch_project(project_id)

  match self.get_milestone(project_id, milestone_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("更新里程碑验收状态失败")
  }
}

// ============================================================================
// Deliverables & Download Audit Logs
// ============================================================================

///|
fn read_deliverable_row(stmt : @sqlite3.Statement) -> DeliverableRecord {
  {
    id: col_str(stmt, 0),
    project_id: col_str(stmt, 1),
    milestone_id: col_str(stmt, 2),
    package_name: col_str(stmt, 3),
    title: col_str(stmt, 4),
    version: col_str(stmt, 5),
    description: col_str(stmt, 6),
    kind: col_str(stmt, 7),
    file_name: col_str(stmt, 8),
    stored_name: col_str(stmt, 9),
    mime_type: col_str(stmt, 10),
    file_size: col_int(stmt, 11),
    external_url: col_str(stmt, 12),
    download_count: col_int(stmt, 13),
    uploaded_by: col_int(stmt, 14),
    uploaded_by_name: col_str(stmt, 15),
    created_at: col_str(stmt, 16),
  }
}

///|
pub fn Store::list_deliverables(
  self : Store,
  project_id : String,
) -> Array[DeliverableRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, milestone_id, package_name, title, version, description, kind, file_name, stored_name, mime_type, file_size, external_url, download_count, uploaded_by, uploaded_by_name, created_at FROM deliverables WHERE project_id = ? ORDER BY created_at DESC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  let out : Array[DeliverableRecord] = []
  while step_stmt(stmt) {
    out.push(read_deliverable_row(stmt))
  }
  out
}

///|
pub fn Store::get_deliverable(
  self : Store,
  project_id : String,
  deliverable_id : String,
) -> DeliverableRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, milestone_id, package_name, title, version, description, kind, file_name, stored_name, mime_type, file_size, external_url, download_count, uploaded_by, uploaded_by_name, created_at FROM deliverables WHERE id = ? AND project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(deliverable_id), @sqlite3.Text(project_id)])
  if step_stmt(stmt) {
    Some(read_deliverable_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_deliverable(
  self : Store,
  rec : DeliverableRecord,
) -> DeliverableRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO deliverables (id, project_id, milestone_id, package_name, title, version, description, kind, file_name, stored_name, mime_type, file_size, external_url, download_count, uploaded_by, uploaded_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(rec.id),
    @sqlite3.Text(rec.project_id),
    @sqlite3.Text(rec.milestone_id),
    @sqlite3.Text(rec.package_name),
    @sqlite3.Text(rec.title),
    @sqlite3.Text(rec.version),
    @sqlite3.Text(rec.description),
    @sqlite3.Text(rec.kind),
    @sqlite3.Text(rec.file_name),
    @sqlite3.Text(rec.stored_name),
    @sqlite3.Text(rec.mime_type),
    @sqlite3.Integer(rec.file_size.to_int64()),
    @sqlite3.Text(rec.external_url),
    @sqlite3.Integer(rec.uploaded_by.to_int64()),
    @sqlite3.Text(rec.uploaded_by_name),
    @sqlite3.Text(rec.created_at),
  ])
  let _ = step_stmt(stmt)
  self.touch_project(rec.project_id)
  match self.get_deliverable(rec.project_id, rec.id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("创建交付物失败")
  }
}

///|
pub fn Store::delete_deliverable(
  self : Store,
  project_id : String,
  deliverable_id : String,
) -> String raise @plugin_kit.ApiFail {
  let stored = match self.get_deliverable(project_id, deliverable_id) {
    Some(d) => d.stored_name
    None => raise @plugin_kit.NotFound("未找到对应的交付文件")
  }
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM deliverables WHERE id = ? AND project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(deliverable_id), @sqlite3.Text(project_id)])
  let _ = step_stmt(stmt)
  self.touch_project(project_id)
  stored
}

///|
pub fn Store::record_download(
  self : Store,
  log_id : String,
  del : DeliverableRecord,
  actor_type : String,
  actor_name : String,
  visitor_ip : String,
  user_agent : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE deliverables SET download_count = download_count + 1 WHERE id = ?",
  )
  defer finalize_stmt(upd)
  bind_all(upd, [@sqlite3.Text(del.id)])
  let _ = step_stmt(upd)

  let display_fname = if del.file_name != "" {
    del.file_name
  } else {
    del.external_url
  }
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO download_logs (id, project_id, deliverable_id, deliverable_title, file_name, actor_type, actor_name, visitor_ip, user_agent, downloaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(ins)
  bind_all(ins, [
    @sqlite3.Text(log_id),
    @sqlite3.Text(del.project_id),
    @sqlite3.Text(del.id),
    @sqlite3.Text(del.title),
    @sqlite3.Text(display_fname),
    @sqlite3.Text(actor_type),
    @sqlite3.Text(actor_name),
    @sqlite3.Text(visitor_ip),
    @sqlite3.Text(user_agent),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(ins)
}

///|
pub fn Store::list_download_logs(
  self : Store,
  project_id : String,
  limit~ : Int32 = 100,
) -> Array[DownloadLogRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, deliverable_id, deliverable_title, file_name, actor_type, actor_name, visitor_ip, user_agent, downloaded_at FROM download_logs WHERE project_id = ? ORDER BY downloaded_at DESC LIMIT ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id), @sqlite3.Integer(limit.to_int64())])
  let out : Array[DownloadLogRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      project_id: col_str(stmt, 1),
      deliverable_id: col_str(stmt, 2),
      deliverable_title: col_str(stmt, 3),
      file_name: col_str(stmt, 4),
      actor_type: col_str(stmt, 5),
      actor_name: col_str(stmt, 6),
      visitor_ip: col_str(stmt, 7),
      user_agent: col_str(stmt, 8),
      downloaded_at: col_str(stmt, 9),
    })
  }
  out
}

// ============================================================================
// Project Updates (Client-visible vs Internal-only)
// ============================================================================

///|
pub fn Store::list_updates(
  self : Store,
  project_id : String,
  client_only~ : Bool = false,
) -> Array[ProjectUpdateRecord] raise @plugin_kit.ApiFail {
  let sql = if client_only {
    "SELECT id, project_id, title, content, visibility, kind, author_id, author_name, created_at FROM project_updates WHERE project_id = ? AND visibility = 'client' ORDER BY created_at DESC"
  } else {
    "SELECT id, project_id, title, content, visibility, kind, author_id, author_name, created_at FROM project_updates WHERE project_id = ? ORDER BY created_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  let out : Array[ProjectUpdateRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      project_id: col_str(stmt, 1),
      title: col_str(stmt, 2),
      content: col_str(stmt, 3),
      visibility: col_str(stmt, 4),
      kind: col_str(stmt, 5),
      author_id: col_int(stmt, 6),
      author_name: col_str(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  out
}

///|
pub fn Store::create_update(
  self : Store,
  id : String,
  project_id : String,
  title : String,
  content : String,
  visibility : String,
  kind : String,
  user : AuthUser,
) -> ProjectUpdateRecord raise @plugin_kit.ApiFail {
  if title == "" {
    raise @plugin_kit.BadRequest("MISSING_TITLE", "动态标题不能为空")
  }
  if content == "" {
    raise @plugin_kit.BadRequest("MISSING_CONTENT", "动态内容不能为空")
  }
  let vis = normalize_visibility(visibility)
  let k = match kind.trim().to_owned().to_lower() {
    "progress" | "acceptance" | "delivery" | "system" =>
      kind.trim().to_owned().to_lower()
    _ => "progress"
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO project_updates (id, project_id, title, content, visibility, kind, author_id, author_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(project_id),
    @sqlite3.Text(title),
    @sqlite3.Text(content),
    @sqlite3.Text(vis),
    @sqlite3.Text(k),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Text(user.nickname),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(stmt)
  self.touch_project(project_id)
  {
    id,
    project_id,
    title,
    content,
    visibility: vis,
    kind: k,
    author_id: user.userid,
    author_name: user.nickname,
    created_at: now,
  }
}

///|
pub fn Store::delete_update(
  self : Store,
  project_id : String,
  update_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM project_updates WHERE id = ? AND project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(update_id), @sqlite3.Text(project_id)])
  let _ = step_stmt(stmt)
}

// ============================================================================
// Two-way Comments (Team & Client)
// ============================================================================

///|
pub fn Store::list_comments(
  self : Store,
  project_id : String,
) -> Array[CommentRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, milestone_id, author_role, author_id, author_name, content, is_read_by_team, created_at FROM comments WHERE project_id = ? ORDER BY created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  let out : Array[CommentRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      project_id: col_str(stmt, 1),
      milestone_id: col_str(stmt, 2),
      author_role: col_str(stmt, 3),
      author_id: col_int(stmt, 4),
      author_name: col_str(stmt, 5),
      content: col_str(stmt, 6),
      is_read_by_team: col_int(stmt, 7) != 0,
      created_at: col_str(stmt, 8),
    })
  }
  out
}

///|
pub fn Store::create_comment(
  self : Store,
  id : String,
  project_id : String,
  milestone_id : String,
  author_role : String,
  author_id : Int32,
  author_name : String,
  content : String,
) -> CommentRecord raise @plugin_kit.ApiFail {
  if author_name == "" {
    raise @plugin_kit.BadRequest("MISSING_AUTHOR", "请填写留言人姓名")
  }
  if content == "" {
    raise @plugin_kit.BadRequest("MISSING_CONTENT", "留言内容不能为空")
  }
  let role = if author_role == "team" { "team" } else { "client" }
  let is_read = role == "team"
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO comments (id, project_id, milestone_id, author_role, author_id, author_name, content, is_read_by_team, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(project_id),
    @sqlite3.Text(milestone_id),
    @sqlite3.Text(role),
    @sqlite3.Integer(author_id.to_int64()),
    @sqlite3.Text(author_name),
    @sqlite3.Text(content),
    @sqlite3.Integer(if is_read { 1L } else { 0L }),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(stmt)
  self.touch_project(project_id)
  {
    id,
    project_id,
    milestone_id,
    author_role: role,
    author_id,
    author_name,
    content,
    is_read_by_team: is_read,
    created_at: now,
  }
}

///|
pub fn Store::mark_comments_read(
  self : Store,
  project_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE comments SET is_read_by_team = 1 WHERE project_id = ? AND author_role = 'client' AND is_read_by_team = 0",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::delete_comment(
  self : Store,
  project_id : String,
  comment_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM comments WHERE id = ? AND project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(comment_id), @sqlite3.Text(project_id)])
  let _ = step_stmt(stmt)
}

// ============================================================================
// Project Templates (Built-in Industry & Custom)
// ============================================================================

///|
fn read_template_row(stmt : @sqlite3.Statement) -> ProjectTemplateRecord {
  {
    id: col_str(stmt, 0),
    name: col_str(stmt, 1),
    category: col_str(stmt, 2),
    description: col_str(stmt, 3),
    accent_color: col_str(stmt, 4),
    welcome_message: col_str(stmt, 5),
    milestones: parse_template_milestones_json(col_str(stmt, 6)),
    requests: parse_template_requests_json(col_str(stmt, 7)),
    is_builtin: col_int(stmt, 8) != 0,
    created_by: col_int(stmt, 9),
    created_by_name: col_str(stmt, 10),
    created_at: col_str(stmt, 11),
    updated_at: col_str(stmt, 12),
  }
}

///|
pub fn Store::list_templates(
  self : Store,
) -> Array[ProjectTemplateRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, category, description, accent_color, welcome_message, milestones_json, requests_json, is_builtin, created_by, created_by_name, created_at, updated_at FROM project_templates ORDER BY is_builtin DESC, updated_at DESC",
  )
  defer finalize_stmt(stmt)
  let out : Array[ProjectTemplateRecord] = []
  while step_stmt(stmt) {
    out.push(read_template_row(stmt))
  }
  out
}

///|
pub fn Store::get_template(
  self : Store,
  id : String,
) -> ProjectTemplateRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, category, description, accent_color, welcome_message, milestones_json, requests_json, is_builtin, created_by, created_by_name, created_at, updated_at FROM project_templates WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some(read_template_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_template(
  self : Store,
  id : String,
  input : ProjectTemplateInput,
  user : AuthUser,
) -> ProjectTemplateRecord raise @plugin_kit.ApiFail {
  if input.name == "" {
    raise @plugin_kit.BadRequest("MISSING_NAME", "模板名称不能为空")
  }
  let now = @plugin_kit.now_iso()
  let ms_json = serialize_template_milestones(input.milestones)
  let req_json = serialize_template_requests(input.requests)
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO project_templates (id, name, category, description, accent_color, welcome_message, milestones_json, requests_json, is_builtin, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(input.name),
    @sqlite3.Text(normalize_template_category(input.category)),
    @sqlite3.Text(input.description),
    @sqlite3.Text(normalize_accent_color(input.accent_color)),
    @sqlite3.Text(input.welcome_message),
    @sqlite3.Text(ms_json),
    @sqlite3.Text(req_json),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Text(user.nickname),
    @sqlite3.Text(now),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(stmt)
  match self.get_template(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("创建模板失败")
  }
}

///|
pub fn Store::update_template(
  self : Store,
  id : String,
  input : ProjectTemplateInput,
) -> ProjectTemplateRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_template(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的项目模板")
  }
  if existing.is_builtin {
    raise @plugin_kit.Forbidden("系统内置行业模板不支持直接修改，可另存为自定义模板")
  }
  if input.name == "" {
    raise @plugin_kit.BadRequest("MISSING_NAME", "模板名称不能为空")
  }
  let now = @plugin_kit.now_iso()
  let ms_json = serialize_template_milestones(input.milestones)
  let req_json = serialize_template_requests(input.requests)
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE project_templates SET name=?, category=?, description=?, accent_color=?, welcome_message=?, milestones_json=?, requests_json=?, updated_at=? WHERE id=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(input.name),
    @sqlite3.Text(normalize_template_category(input.category)),
    @sqlite3.Text(input.description),
    @sqlite3.Text(normalize_accent_color(input.accent_color)),
    @sqlite3.Text(input.welcome_message),
    @sqlite3.Text(ms_json),
    @sqlite3.Text(req_json),
    @sqlite3.Text(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  match self.get_template(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的项目模板")
  }
}

///|
pub fn Store::delete_template(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = match self.get_template(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的项目模板")
  }
  if existing.is_builtin {
    raise @plugin_kit.Forbidden("系统内置行业模板不可删除")
  }
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM project_templates WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::apply_template_to_project(
  self : Store,
  project : ProjectRecord,
  template_id : String,
  user : AuthUser,
  id_prefix : String,
) -> Unit raise @plugin_kit.ApiFail {
  let tpl = match self.get_template(template_id) {
    Some(t) => t
    None => raise @plugin_kit.NotFound("所选项目模板不存在")
  }
  let now_ms = @plugin_kit.now_ms()
  let mut idx : Int32 = 1
  for m in tpl.milestones {
    let due_date = if m.offset_days > 0 {
      @plugin_kit.format_date_utc(now_ms + 86_400_000L * m.offset_days.to_int64())
    } else {
      ""
    }
    let mid = "ms-\{id_prefix}-\{idx}"
    let _ = self.create_milestone(
      mid,
      project.id,
      {
        title: m.title,
        description: m.description,
        due_date,
        owner_id: project.owner_id,
        owner_name: project.owner_name,
        status: if idx == 1 { "in_progress" } else { "not_started" },
        sort_order: idx,
      },
      user,
    )
    idx += 1
  }
  let mut ridx : Int32 = 1
  for r in tpl.requests {
    let due_date = if r.offset_days > 0 {
      @plugin_kit.format_date_utc(now_ms + 86_400_000L * r.offset_days.to_int64())
    } else {
      ""
    }
    let rid = "req-\{id_prefix}-\{ridx}"
    let _ = self.create_client_request(rid, project.id, {
      title: r.title,
      description: r.description,
      kind: r.kind,
      required: r.required,
      due_date,
      sort_order: ridx,
    })
    ridx += 1
  }
}

///|
pub fn Store::save_project_as_template(
  self : Store,
  template_id : String,
  project_id : String,
  name : String,
  description : String,
  category : String,
  user : AuthUser,
) -> ProjectTemplateRecord raise @plugin_kit.ApiFail {
  let project = match self.get_project_by_id(project_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到对应的客户项目")
  }
  let base_ms = match @plugin_kit.parse_iso_to_ms(project.created_at) {
    Some(ts) => ts
    None => @plugin_kit.now_ms()
  }
  let ms_list = self.list_milestones(project_id)
  let tpl_ms : Array[TemplateMilestoneItem] = []
  let mut m_idx : Int32 = 1
  for m in ms_list {
    let offset : Int32 = if m.due_date != "" {
      let target = if m.due_date.length() == 10 {
        m.due_date + "T00:00:00Z"
      } else {
        m.due_date
      }
      match @plugin_kit.parse_iso_to_ms(target) {
        Some(ts) => {
          let diff = ((ts - base_ms) / 86_400_000L).to_int()
          if diff > 0 { diff } else { m_idx * 7 }
        }
        None => m_idx * 7
      }
    } else {
      m_idx * 7
    }
    tpl_ms.push({ title: m.title, description: m.description, offset_days: offset })
    m_idx += 1
  }

  let req_list = self.list_client_requests(project_id)
  let tpl_req : Array[TemplateRequestItem] = []
  let mut r_idx : Int32 = 1
  for r in req_list {
    let offset : Int32 = if r.due_date != "" {
      let target = if r.due_date.length() == 10 {
        r.due_date + "T00:00:00Z"
      } else {
        r.due_date
      }
      match @plugin_kit.parse_iso_to_ms(target) {
        Some(ts) => {
          let diff = ((ts - base_ms) / 86_400_000L).to_int()
          if diff > 0 { diff } else { r_idx * 5 }
        }
        None => r_idx * 5
      }
    } else {
      r_idx * 5
    }
    tpl_req.push({
      title: r.title,
      description: r.description,
      kind: r.kind,
      required: r.required,
      offset_days: offset,
    })
    r_idx += 1
  }

  let final_name = if name.trim().to_owned() != "" {
    name.trim().to_owned()
  } else {
    project.name + " 模板"
  }
  let final_desc = if description.trim().to_owned() != "" {
    description.trim().to_owned()
  } else {
    project.description
  }
  self.create_template(
    template_id,
    {
      name: final_name,
      category,
      description: final_desc,
      accent_color: project.accent_color,
      welcome_message: project.welcome_message,
      milestones: tpl_ms,
      requests: tpl_req,
    },
    user,
  )
}

// ============================================================================
// Client Requests (Client Action Checklist & Login-Free File Collection)
// ============================================================================

///|
fn read_client_request_row(stmt : @sqlite3.Statement) -> ClientRequestRecord {
  {
    id: col_str(stmt, 0),
    project_id: col_str(stmt, 1),
    title: col_str(stmt, 2),
    description: col_str(stmt, 3),
    kind: col_str(stmt, 4),
    required: col_int(stmt, 5) != 0,
    due_date: col_str(stmt, 6),
    status: col_str(stmt, 7),
    sort_order: col_int(stmt, 8),
    submitted_by: col_str(stmt, 9),
    submitted_note: col_str(stmt, 10),
    file_name: col_str(stmt, 11),
    stored_name: col_str(stmt, 12),
    mime_type: col_str(stmt, 13),
    file_size: col_int(stmt, 14),
    submitted_at: col_str(stmt, 15),
    review_note: col_str(stmt, 16),
    reviewed_by_id: col_int(stmt, 17),
    reviewed_by_name: col_str(stmt, 18),
    reviewed_at: col_str(stmt, 19),
    created_at: col_str(stmt, 20),
    updated_at: col_str(stmt, 21),
  }
}

///|
pub fn Store::list_client_requests(
  self : Store,
  project_id : String,
) -> Array[ClientRequestRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, title, description, kind, required, due_date, status, sort_order, submitted_by, submitted_note, file_name, stored_name, mime_type, file_size, submitted_at, review_note, reviewed_by_id, reviewed_by_name, reviewed_at, created_at, updated_at FROM client_requests WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id)])
  let out : Array[ClientRequestRecord] = []
  while step_stmt(stmt) {
    out.push(read_client_request_row(stmt))
  }
  out
}

///|
pub fn Store::get_client_request(
  self : Store,
  project_id : String,
  request_id : String,
) -> ClientRequestRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, title, description, kind, required, due_date, status, sort_order, submitted_by, submitted_note, file_name, stored_name, mime_type, file_size, submitted_at, review_note, reviewed_by_id, reviewed_by_name, reviewed_at, created_at, updated_at FROM client_requests WHERE id = ? AND project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(request_id), @sqlite3.Text(project_id)])
  if step_stmt(stmt) {
    Some(read_client_request_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_client_request(
  self : Store,
  id : String,
  project_id : String,
  input : ClientRequestInput,
) -> ClientRequestRecord raise @plugin_kit.ApiFail {
  if input.title == "" {
    raise @plugin_kit.BadRequest("MISSING_TITLE", "待办资料项标题不能为空")
  }
  let now = @plugin_kit.now_iso()
  let next_order = if input.sort_order > 0 {
    input.sort_order
  } else {
    let q = prepare_stmt(
      self.conn,
      "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM client_requests WHERE project_id = ?",
    )
    defer finalize_stmt(q)
    bind_all(q, [@sqlite3.Text(project_id)])
    if step_stmt(q) {
      col_int(q, 0)
    } else {
      1
    }
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO client_requests (id, project_id, title, description, kind, required, due_date, status, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(project_id),
    @sqlite3.Text(input.title),
    @sqlite3.Text(input.description),
    @sqlite3.Text(normalize_request_kind(input.kind)),
    @sqlite3.Integer(if input.required { 1L } else { 0L }),
    @sqlite3.Text(input.due_date),
    @sqlite3.Integer(next_order.to_int64()),
    @sqlite3.Text(now),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(stmt)
  self.touch_project(project_id)
  match self.get_client_request(project_id, id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("创建客户待办项失败")
  }
}

///|
pub fn Store::update_client_request(
  self : Store,
  project_id : String,
  request_id : String,
  input : ClientRequestInput,
) -> ClientRequestRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_client_request(project_id, request_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的客户资料待办项")
  }
  if input.title == "" {
    raise @plugin_kit.BadRequest("MISSING_TITLE", "待办资料项标题不能为空")
  }
  let now = @plugin_kit.now_iso()
  let sort_order = if input.sort_order > 0 {
    input.sort_order
  } else {
    existing.sort_order
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE client_requests SET title=?, description=?, kind=?, required=?, due_date=?, sort_order=?, updated_at=? WHERE id=? AND project_id=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(input.title),
    @sqlite3.Text(input.description),
    @sqlite3.Text(normalize_request_kind(input.kind)),
    @sqlite3.Integer(if input.required { 1L } else { 0L }),
    @sqlite3.Text(input.due_date),
    @sqlite3.Integer(sort_order.to_int64()),
    @sqlite3.Text(now),
    @sqlite3.Text(request_id),
    @sqlite3.Text(project_id),
  ])
  let _ = step_stmt(stmt)
  self.touch_project(project_id)
  match self.get_client_request(project_id, request_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的客户资料待办项")
  }
}

///|
pub fn Store::delete_client_request(
  self : Store,
  project_id : String,
  request_id : String,
) -> String raise @plugin_kit.ApiFail {
  let stored = match self.get_client_request(project_id, request_id) {
    Some(r) => r.stored_name
    None => raise @plugin_kit.NotFound("未找到对应的客户资料待办项")
  }
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM client_requests WHERE id = ? AND project_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(request_id), @sqlite3.Text(project_id)])
  let _ = step_stmt(stmt)
  self.touch_project(project_id)
  stored
}

///|
pub fn Store::submit_client_request(
  self : Store,
  project_id : String,
  request_id : String,
  update_id : String,
  submitted_by : String,
  submitted_note : String,
  file_name : String,
  stored_name : String,
  mime_type : String,
  file_size : Int32,
) -> (ClientRequestRecord, String) raise @plugin_kit.ApiFail {
  let existing = match self.get_client_request(project_id, request_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的客户资料待办项")
  }
  let submitter = if submitted_by.trim().to_owned() != "" {
    submitted_by.trim().to_owned()
  } else {
    "客户代表"
  }
  let now = @plugin_kit.now_iso()
  let old_stored = existing.stored_name
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE client_requests SET status='submitted', submitted_by=?, submitted_note=?, file_name=?, stored_name=?, mime_type=?, file_size=?, submitted_at=?, review_note='', updated_at=? WHERE id=? AND project_id=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(submitter),
    @sqlite3.Text(submitted_note),
    @sqlite3.Text(file_name),
    @sqlite3.Text(stored_name),
    @sqlite3.Text(mime_type),
    @sqlite3.Integer(file_size.to_int64()),
    @sqlite3.Text(now),
    @sqlite3.Text(now),
    @sqlite3.Text(request_id),
    @sqlite3.Text(project_id),
  ])
  let _ = step_stmt(stmt)

  // Write client-visible project update
  let upd_title = if file_name != "" {
    "客户已上传配合资料：\{existing.title}"
  } else {
    "客户已确认配合事项：\{existing.title}"
  }
  let upd_content = if file_name != "" && submitted_note != "" {
    "提交人：\{submitter}\n上传文件：\{file_name}\n说明：\{submitted_note}"
  } else if file_name != "" {
    "提交人：\{submitter}\n上传文件：\{file_name}"
  } else if submitted_note != "" {
    "确认人：\{submitter}\n说明：\{submitted_note}"
  } else {
    "确认人：\{submitter} 已在线确认完成该项配合事项。"
  }
  let ins_upd = prepare_stmt(
    self.conn,
    "INSERT INTO project_updates (id, project_id, title, content, visibility, kind, author_id, author_name, created_at) VALUES (?, ?, ?, ?, 'client', 'delivery', 0, ?, ?)",
  )
  defer finalize_stmt(ins_upd)
  bind_all(ins_upd, [
    @sqlite3.Text(update_id),
    @sqlite3.Text(project_id),
    @sqlite3.Text(upd_title),
    @sqlite3.Text(upd_content),
    @sqlite3.Text(submitter),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(ins_upd)
  self.touch_project(project_id)

  match self.get_client_request(project_id, request_id) {
    Some(r) => (r, old_stored)
    None => raise @plugin_kit.Internal("更新客户待办提交状态失败")
  }
}

///|
pub fn Store::review_client_request(
  self : Store,
  project_id : String,
  request_id : String,
  update_id : String,
  action : String,
  review_note : String,
  user : AuthUser,
) -> ClientRequestRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_client_request(project_id, request_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的客户资料待办项")
  }
  let act = action.trim().to_owned().to_lower()
  let next_status = if act == "approve" {
    "approved"
  } else if act == "request_revision" {
    if review_note.trim().to_owned() == "" {
      raise @plugin_kit.BadRequest("MISSING_REVIEW_NOTE", "退回补充时请填写具体原因")
    }
    "revision_requested"
  } else {
    raise @plugin_kit.BadRequest("INVALID_ACTION", "无效的核验操作")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE client_requests SET status=?, review_note=?, reviewed_by_id=?, reviewed_by_name=?, reviewed_at=?, updated_at=? WHERE id=? AND project_id=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(next_status),
    @sqlite3.Text(review_note.trim().to_owned()),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Text(user.nickname),
    @sqlite3.Text(now),
    @sqlite3.Text(now),
    @sqlite3.Text(request_id),
    @sqlite3.Text(project_id),
  ])
  let _ = step_stmt(stmt)

  // Sync review decision to client-visible timeline
  let upd_title = if next_status == "approved" {
    "资料已核验收齐：\{existing.title}"
  } else {
    "资料需补充调整：\{existing.title}"
  }
  let upd_content = if review_note.trim().to_owned() != "" {
    "核验人：\{user.nickname}\n核验说明：\{review_note.trim().to_owned()}"
  } else {
    "核验人：\{user.nickname} 已确认收齐该项资料。"
  }
  let ins_upd = prepare_stmt(
    self.conn,
    "INSERT INTO project_updates (id, project_id, title, content, visibility, kind, author_id, author_name, created_at) VALUES (?, ?, ?, ?, 'client', 'delivery', ?, ?, ?)",
  )
  defer finalize_stmt(ins_upd)
  bind_all(ins_upd, [
    @sqlite3.Text(update_id),
    @sqlite3.Text(project_id),
    @sqlite3.Text(upd_title),
    @sqlite3.Text(upd_content),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Text(user.nickname),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(ins_upd)
  self.touch_project(project_id)

  match self.get_client_request(project_id, request_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("更新资料核验状态失败")
  }
}

// ============================================================================
// Portal Visit Read Receipts
// ============================================================================

///|
pub fn Store::record_portal_visit(
  self : Store,
  visit_id : String,
  project_id : String,
  visitor_name : String,
  visitor_ip : String,
  user_agent : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let upd = prepare_stmt(
    self.conn,
    "UPDATE projects SET portal_visits = portal_visits + 1, last_visit_at = ? WHERE id = ?",
  )
  defer finalize_stmt(upd)
  bind_all(upd, [@sqlite3.Text(now), @sqlite3.Text(project_id)])
  let _ = step_stmt(upd)

  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO portal_visits (id, project_id, visitor_name, visitor_ip, user_agent, visited_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(ins)
  bind_all(ins, [
    @sqlite3.Text(visit_id),
    @sqlite3.Text(project_id),
    @sqlite3.Text(visitor_name),
    @sqlite3.Text(visitor_ip),
    @sqlite3.Text(user_agent),
    @sqlite3.Text(now),
  ])
  let _ = step_stmt(ins)
}

///|
pub fn Store::list_portal_visits(
  self : Store,
  project_id : String,
  limit~ : Int32 = 30,
) -> Array[PortalVisitRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, project_id, visitor_name, visitor_ip, user_agent, visited_at FROM portal_visits WHERE project_id = ? ORDER BY visited_at DESC LIMIT ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(project_id), @sqlite3.Integer(limit.to_int64())])
  let out : Array[PortalVisitRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      project_id: col_str(stmt, 1),
      visitor_name: col_str(stmt, 2),
      visitor_ip: col_str(stmt, 3),
      user_agent: col_str(stmt, 4),
      visited_at: col_str(stmt, 5),
    })
  }
  out
}

// ============================================================
// Federated Unified Search (§1.5)
// ============================================================

///|
fn ch_escape_like(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw {
    if ch == '\\' || ch == '%' || ch == '_' {
      buf.write_char('\\')
    }
    buf.write_char(ch)
  }
  buf.to_string()
}

///|
fn ch_search_tag(name : String, tone : String) -> Json {
  let m : Map[String, Json] = Map([])
  m["name"] = Json::string(name)
  m["tone"] = Json::string(tone)
  Json::object(m)
}

///|
priv struct ChSearchHit {
  id : String
  title : String
  desc : String
  activity : String
  tags : Array[Json]
  query : Map[String, Json]
  priority : Int32
}

///|
fn ChSearchHit::to_entry_json(self : ChSearchHit) -> Json {
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(self.query)

  let e : Map[String, Json] = Map([])
  e["id"] = Json::string(self.id)
  e["title"] = Json::string(self.title)
  e["desc"] = Json::string(self.desc)
  e["activity"] = Json::string(self.activity)
  e["icon"] = Json::string("")
  e["tags"] = Json::array(self.tags)
  e["open"] = Json::object(open_obj)
  Json::object(e)
}

///|
pub fn Store::unified_search(
  self : Store,
  term : String,
  is_en : Bool,
  limit : Int32,
  offset : Int32,
) -> (Array[Json], Bool) raise @plugin_kit.ApiFail {
  let clean = term.trim().to_owned()
  if clean == "" {
    return ([], false)
  }
  let pat = "%\{ch_escape_like(clean)}%"
  let cap = offset + limit + 1
  let hits : Array[ChSearchHit] = []

  // 1) Projects / Client Portals
  let p_stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, client_name, contact_name, description, status, owner_name, updated_at FROM projects WHERE (name LIKE ? ESCAPE '\\' OR client_name LIKE ? ESCAPE '\\' OR contact_name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR owner_name LIKE ? ESCAPE '\\') ORDER BY updated_at DESC, id ASC LIMIT ?",
  )
  defer finalize_stmt(p_stmt)
  bind_all(p_stmt, [
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Integer(cap.to_int64()),
  ])
  while step_stmt(p_stmt) {
    let id = col_str(p_stmt, 0)
    let name = col_str(p_stmt, 1)
    let client_name = col_str(p_stmt, 2)
    let contact_name = col_str(p_stmt, 3)
    let desc_raw = col_str(p_stmt, 4)
    let status = col_str(p_stmt, 5)
    let owner_name = col_str(p_stmt, 6)
    let updated_at = col_str(p_stmt, 7)

    let parts : Array[String] = []
    if client_name != "" {
      parts.push(client_name)
    }
    if contact_name != "" {
      parts.push(contact_name)
    }
    if owner_name != "" {
      parts.push(owner_name)
    }
    if desc_raw != "" {
      parts.push(desc_raw)
    }
    let (st_label, st_tone) = match status {
      "preparing" => (if is_en { "Preparing" } else { "筹备中" }, "muted")
      "delivering" => (if is_en { "Delivering" } else { "交付中" }, "info")
      "accepting" => (if is_en { "Accepting" } else { "待验收" }, "warning")
      "completed" => (if is_en { "Completed" } else { "已结项" }, "success")
      "archived" => (if is_en { "Archived" } else { "已归档" }, "muted")
      _ => (status, "muted")
    }
    let tags : Array[Json] = [
      ch_search_tag(if is_en { "Portal" } else { "客户门户" }, "info"),
      ch_search_tag(st_label, st_tone),
    ]
    let q : Map[String, Json] = Map([])
    q["project_id"] = Json::string(id)
    hits.push({
      id: "project_\{id}",
      title: name,
      desc: parts.join(" · "),
      activity: updated_at,
      tags,
      query: q,
      priority: 1,
    })
  }

  // 2) Milestones
  let m_stmt = prepare_stmt(
    self.conn,
    "SELECT m.id, m.project_id, m.title, m.description, m.due_date, m.status, m.updated_at, p.name, p.client_name FROM milestones m JOIN projects p ON p.id = m.project_id WHERE (m.title LIKE ? ESCAPE '\\' OR m.description LIKE ? ESCAPE '\\' OR m.owner_name LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR p.client_name LIKE ? ESCAPE '\\') ORDER BY m.updated_at DESC, m.id ASC LIMIT ?",
  )
  defer finalize_stmt(m_stmt)
  bind_all(m_stmt, [
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Integer(cap.to_int64()),
  ])
  while step_stmt(m_stmt) {
    let id = col_str(m_stmt, 0)
    let project_id = col_str(m_stmt, 1)
    let title = col_str(m_stmt, 2)
    let desc_raw = col_str(m_stmt, 3)
    let due_date = col_str(m_stmt, 4)
    let status = col_str(m_stmt, 5)
    let updated_at = col_str(m_stmt, 6)
    let pname = col_str(m_stmt, 7)
    let client_name = col_str(m_stmt, 8)

    let parts : Array[String] = []
    if pname != "" {
      parts.push(if client_name != "" { "\{pname} (\{client_name})" } else { pname })
    }
    if due_date != "" {
      parts.push(if is_en { "Due: \{due_date}" } else { "截止：\{due_date}" })
    }
    if desc_raw != "" {
      parts.push(desc_raw)
    }
    let (st_label, st_tone) = match status {
      "in_progress" => (if is_en { "In Progress" } else { "进行中" }, "info")
      "pending_acceptance" =>
        (if is_en { "Pending Sign-off" } else { "待客户验收" }, "warning")
      "accepted" => (if is_en { "Accepted" } else { "已验收" }, "success")
      "changes_requested" =>
        (if is_en { "Changes Requested" } else { "待修改" }, "danger")
      _ => (if is_en { "Not Started" } else { "未开始" }, "muted")
    }
    let tags : Array[Json] = [
      ch_search_tag(if is_en { "Milestone" } else { "交付里程碑" }, "info"),
      ch_search_tag(st_label, st_tone),
    ]
    let q : Map[String, Json] = Map([])
    q["project_id"] = Json::string(project_id)
    q["tab"] = Json::string("milestones")
    hits.push({
      id: "milestone_\{id}",
      title,
      desc: parts.join(" · "),
      activity: updated_at,
      tags,
      query: q,
      priority: 2,
    })
  }

  // 3) Deliverables / Files
  let d_stmt = prepare_stmt(
    self.conn,
    "SELECT d.id, d.project_id, d.package_name, d.title, d.version, d.description, d.file_name, d.created_at, p.name, p.client_name FROM deliverables d JOIN projects p ON p.id = d.project_id WHERE (d.title LIKE ? ESCAPE '\\' OR d.package_name LIKE ? ESCAPE '\\' OR d.version LIKE ? ESCAPE '\\' OR d.description LIKE ? ESCAPE '\\' OR d.file_name LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR p.client_name LIKE ? ESCAPE '\\') ORDER BY d.created_at DESC, d.id ASC LIMIT ?",
  )
  defer finalize_stmt(d_stmt)
  bind_all(d_stmt, [
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Integer(cap.to_int64()),
  ])
  while step_stmt(d_stmt) {
    let id = col_str(d_stmt, 0)
    let project_id = col_str(d_stmt, 1)
    let pkg_name = col_str(d_stmt, 2)
    let title = col_str(d_stmt, 3)
    let version = col_str(d_stmt, 4)
    let desc_raw = col_str(d_stmt, 5)
    let file_name = col_str(d_stmt, 6)
    let created_at = col_str(d_stmt, 7)
    let pname = col_str(d_stmt, 8)
    let client_name = col_str(d_stmt, 9)

    let display_title = if version != "" { "\{title} (\{version})" } else { title }
    let parts : Array[String] = []
    if pname != "" {
      parts.push(if client_name != "" { "\{pname} (\{client_name})" } else { pname })
    }
    if pkg_name != "" {
      parts.push(pkg_name)
    }
    if file_name != "" {
      parts.push(file_name)
    }
    if desc_raw != "" && parts.length() < 3 {
      parts.push(desc_raw)
    }
    let tags : Array[Json] = [
      ch_search_tag(if is_en { "Deliverable" } else { "交付物" }, "success"),
    ]
    if version != "" {
      tags.push(ch_search_tag(version, "muted"))
    }
    let q : Map[String, Json] = Map([])
    q["project_id"] = Json::string(project_id)
    q["tab"] = Json::string("deliverables")
    hits.push({
      id: "deliverable_\{id}",
      title: display_title,
      desc: parts.join(" · "),
      activity: created_at,
      tags,
      query: q,
      priority: 3,
    })
  }

  // 4) Client Requests (Materials & Approvals)
  let r_stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.project_id, r.title, r.description, r.status, r.due_date, r.file_name, r.updated_at, p.name, p.client_name FROM client_requests r JOIN projects p ON p.id = r.project_id WHERE (r.title LIKE ? ESCAPE '\\' OR r.description LIKE ? ESCAPE '\\' OR r.file_name LIKE ? ESCAPE '\\' OR r.submitted_by LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\' OR p.client_name LIKE ? ESCAPE '\\') ORDER BY r.updated_at DESC, r.id ASC LIMIT ?",
  )
  defer finalize_stmt(r_stmt)
  bind_all(r_stmt, [
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Text(pat),
    @sqlite3.Integer(cap.to_int64()),
  ])
  while step_stmt(r_stmt) {
    let id = col_str(r_stmt, 0)
    let project_id = col_str(r_stmt, 1)
    let title = col_str(r_stmt, 2)
    let desc_raw = col_str(r_stmt, 3)
    let status = col_str(r_stmt, 4)
    let due_date = col_str(r_stmt, 5)
    let file_name = col_str(r_stmt, 6)
    let updated_at = col_str(r_stmt, 7)
    let pname = col_str(r_stmt, 8)
    let client_name = col_str(r_stmt, 9)

    let parts : Array[String] = []
    if pname != "" {
      parts.push(if client_name != "" { "\{pname} (\{client_name})" } else { pname })
    }
    if due_date != "" {
      parts.push(if is_en { "Due: \{due_date}" } else { "截止：\{due_date}" })
    }
    if file_name != "" {
      parts.push(file_name)
    } else if desc_raw != "" {
      parts.push(desc_raw)
    }
    let (st_label, st_tone) = match status {
      "submitted" => (if is_en { "Submitted" } else { "待团队审核" }, "warning")
      "approved" => (if is_en { "Approved" } else { "已通过" }, "success")
      "revision_requested" | "rejected" =>
        (if is_en { "Changes Needed" } else { "需重交" }, "danger")
      _ => (if is_en { "Pending" } else { "待客户提交" }, "muted")
    }
    let tags : Array[Json] = [
      ch_search_tag(if is_en { "Client Request" } else { "客户待办" }, "warning"),
      ch_search_tag(st_label, st_tone),
    ]
    let q : Map[String, Json] = Map([])
    q["project_id"] = Json::string(project_id)
    q["tab"] = Json::string("requests")
    hits.push({
      id: "request_\{id}",
      title,
      desc: parts.join(" · "),
      activity: updated_at,
      tags,
      query: q,
      priority: 4,
    })
  }

  hits.sort_by(fn(a, b) {
    if a.activity != b.activity {
      b.activity.compare(a.activity)
    } else if a.priority != b.priority {
      a.priority.compare(b.priority)
    } else {
      a.id.compare(b.id)
    }
  })

  let total = hits.length()
  let start = if offset < 0 { 0 } else { offset }
  if start >= total {
    return ([], false)
  }
  let end = if start + limit < total { start + limit } else { total }
  let entries : Array[Json] = []
  for i in start..<end {
    entries.push(hits[i].to_entry_json())
  }
  (entries, total > start + limit)
}
