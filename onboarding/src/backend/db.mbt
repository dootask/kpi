///|
/// SQLite WAL persistence layer for DooTask Onboarding & Offboarding Center.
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
fn col_i32(stmt : @sqlite3.Statement, index : Int32) -> Int32 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(n) => n.to_int()
    @sqlite3.Real(f) => f.to_int()
    _ => 0
  }
}

///|
fn col_f64(stmt : @sqlite3.Statement, index : Int32) -> Double {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Real(f) => f
    @sqlite3.Integer(n) => n.to_double()
    _ => 0.0
  }
}

///|
fn col_str(stmt : @sqlite3.Statement, index : Int32) -> String {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Text(s) => s
    _ => ""
  }
}

///|
fn col_bool(stmt : @sqlite3.Statement, index : Int32) -> Bool {
  col_i32(stmt, index) != 0
}

///|
fn bool_i64(b : Bool) -> Int64 {
  if b {
    1L
  } else {
    0L
  }
}

///|
fn round1(v : Double) -> Double {
  let scaled = (v * 10.0 + 0.5).to_int()
  scaled.to_double() / 10.0
}

///|
fn map_role_assignee(
  role : String,
  emp_id : Int32,
  emp_name : String,
  emp_avatar : String,
  mgr_id : Int32,
  mgr_name : String,
  mgr_avatar : String,
  mentor_id : Int32,
  mentor_name : String,
  mentor_avatar : String,
  hr_id : Int32,
  hr_name : String,
  hr_avatar : String,
  it_id : Int32,
  it_name : String,
  it_avatar : String,
) -> (Int32, String, String) {
  match role {
    "employee" => (emp_id, emp_name, emp_avatar)
    "manager" => (mgr_id, mgr_name, mgr_avatar)
    "mentor" =>
      if mentor_id > 0 || mentor_name != "" {
        (mentor_id, mentor_name, mentor_avatar)
      } else {
        (mgr_id, mgr_name, mgr_avatar)
      }
    "hr" => (hr_id, hr_name, hr_avatar)
    "it" => (it_id, it_name, it_avatar)
    _ => (hr_id, hr_name, hr_avatar)
  }
}

///|
/// Open SQLite database at `db_path`, enable WAL + PRAGMAs, create tables & idempotent seed data.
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
    "PRAGMA journal_mode = WAL;\nPRAGMA synchronous = NORMAL;\nPRAGMA foreign_keys = ON;\nPRAGMA busy_timeout = 5000;",
  )

  exec_sql(
    conn,
    #|CREATE TABLE IF NOT EXISTS templates (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  process_type TEXT NOT NULL CHECK (process_type IN ('onboarding', 'offboarding')),
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  is_default INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS template_items (
    #|  id TEXT PRIMARY KEY,
    #|  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
    #|  stage TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  owner_role TEXT NOT NULL,
    #|  mandatory INTEGER NOT NULL DEFAULT 0,
    #|  due_offset_days INTEGER NOT NULL DEFAULT 0,
    #|  resource_url TEXT NOT NULL DEFAULT '',
    #|  resource_label TEXT NOT NULL DEFAULT '',
    #|  sort_order INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_template_items_tpl ON template_items(template_id, sort_order);
    #|
    #|CREATE TABLE IF NOT EXISTS processes (
    #|  id TEXT PRIMARY KEY,
    #|  process_type TEXT NOT NULL CHECK (process_type IN ('onboarding', 'offboarding')),
    #|  status TEXT NOT NULL DEFAULT 'in_progress',
    #|  employee_user_id INTEGER NOT NULL DEFAULT 0,
    #|  employee_name TEXT NOT NULL,
    #|  employee_avatar TEXT NOT NULL DEFAULT '',
    #|  job_title TEXT NOT NULL DEFAULT '',
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  template_id TEXT NOT NULL DEFAULT '',
    #|  template_name TEXT NOT NULL DEFAULT '',
    #|  start_date TEXT NOT NULL,
    #|  probation_end_date TEXT NOT NULL DEFAULT '',
    #|  manager_id INTEGER NOT NULL DEFAULT 0,
    #|  manager_name TEXT NOT NULL DEFAULT '',
    #|  manager_avatar TEXT NOT NULL DEFAULT '',
    #|  mentor_id INTEGER NOT NULL DEFAULT 0,
    #|  mentor_name TEXT NOT NULL DEFAULT '',
    #|  mentor_avatar TEXT NOT NULL DEFAULT '',
    #|  hr_id INTEGER NOT NULL DEFAULT 0,
    #|  hr_name TEXT NOT NULL DEFAULT '',
    #|  hr_avatar TEXT NOT NULL DEFAULT '',
    #|  it_id INTEGER NOT NULL DEFAULT 0,
    #|  it_name TEXT NOT NULL DEFAULT '',
    #|  it_avatar TEXT NOT NULL DEFAULT '',
    #|  notify_group_id INTEGER NOT NULL DEFAULT 0,
    #|  notify_group_name TEXT NOT NULL DEFAULT '',
    #|  leave_reason TEXT NOT NULL DEFAULT '',
    #|  dootask_pending_tasks INTEGER NOT NULL DEFAULT 0,
    #|  dootask_project_id INTEGER NOT NULL DEFAULT 0,
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  completed_at TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_processes_type_status ON processes(process_type, status);
    #|CREATE INDEX IF NOT EXISTS idx_processes_emp ON processes(employee_user_id);
    #|
    #|CREATE TABLE IF NOT EXISTS process_items (
    #|  id TEXT PRIMARY KEY,
    #|  process_id TEXT NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
    #|  stage TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  owner_role TEXT NOT NULL,
    #|  assignee_id INTEGER NOT NULL DEFAULT 0,
    #|  assignee_name TEXT NOT NULL DEFAULT '',
    #|  assignee_avatar TEXT NOT NULL DEFAULT '',
    #|  mandatory INTEGER NOT NULL DEFAULT 0,
    #|  due_date TEXT NOT NULL,
    #|  resource_url TEXT NOT NULL DEFAULT '',
    #|  resource_label TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  completed_by INTEGER NOT NULL DEFAULT 0,
    #|  completed_by_name TEXT NOT NULL DEFAULT '',
    #|  completed_at TEXT NOT NULL DEFAULT '',
    #|  signoff_note TEXT NOT NULL DEFAULT '',
    #|  dootask_task_id INTEGER NOT NULL DEFAULT 0,
    #|  dootask_project_id INTEGER NOT NULL DEFAULT 0,
    #|  sort_order INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_process_items_proc ON process_items(process_id, sort_order);
    #|CREATE INDEX IF NOT EXISTS idx_process_items_assignee ON process_items(assignee_id, status);
    #|
    #|CREATE TABLE IF NOT EXISTS probation_reviews (
    #|  id TEXT PRIMARY KEY,
    #|  process_id TEXT NOT NULL UNIQUE REFERENCES processes(id) ON DELETE CASCADE,
    #|  self_summary TEXT NOT NULL DEFAULT '',
    #|  self_achievements TEXT NOT NULL DEFAULT '',
    #|  self_submitted_at TEXT NOT NULL DEFAULT '',
    #|  mentor_comment TEXT NOT NULL DEFAULT '',
    #|  mentor_submitted_by INTEGER NOT NULL DEFAULT 0,
    #|  mentor_submitted_by_name TEXT NOT NULL DEFAULT '',
    #|  mentor_submitted_at TEXT NOT NULL DEFAULT '',
    #|  manager_score_performance INTEGER NOT NULL DEFAULT 0,
    #|  manager_score_collaboration INTEGER NOT NULL DEFAULT 0,
    #|  manager_score_culture INTEGER NOT NULL DEFAULT 0,
    #|  manager_avg_score REAL NOT NULL DEFAULT 0,
    #|  manager_comment TEXT NOT NULL DEFAULT '',
    #|  decision TEXT NOT NULL DEFAULT 'pending',
    #|  extended_to_date TEXT NOT NULL DEFAULT '',
    #|  approved_by INTEGER NOT NULL DEFAULT 0,
    #|  approved_by_name TEXT NOT NULL DEFAULT '',
    #|  approved_at TEXT NOT NULL DEFAULT '',
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS attachments (
    #|  id TEXT PRIMARY KEY,
    #|  process_id TEXT NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
    #|  item_id TEXT NOT NULL DEFAULT '',
    #|  filename TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime TEXT NOT NULL,
    #|  size INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_attachments_proc ON attachments(process_id);
    #|
    #|CREATE TABLE IF NOT EXISTS timeline_events (
    #|  id TEXT PRIMARY KEY,
    #|  process_id TEXT NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
    #|  event_type TEXT NOT NULL,
    #|  actor_id INTEGER NOT NULL DEFAULT 0,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  summary TEXT NOT NULL,
    #|  detail TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_timeline_proc ON timeline_events(process_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS alert_logs (
    #|  dedup_key TEXT PRIMARY KEY,
    #|  alert_type TEXT NOT NULL,
    #|  process_id TEXT NOT NULL,
    #|  item_id TEXT NOT NULL DEFAULT '',
    #|  sent_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS kv_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    ,
  )

  let store : Store = { conn, uploads_dir }
  if !skip_seed {
    store.seed_if_empty()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch {
    _ => ()
  }
}

///|
pub fn Store::get_kv(self : Store, key : String) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT value FROM kv_settings WHERE key = ?1") catch {
    e => raise @plugin_kit.Internal("prepare kv get failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(key)) catch {
    e => raise @plugin_kit.Internal("bind kv get failed: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("step kv get failed: \{@debug.to_string(e)}")
  }
  if has {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
pub fn Store::set_kv(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO kv_settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ) catch {
    e => raise @plugin_kit.Internal("prepare kv set failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(key)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(value)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("step kv set failed: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let token = self.get_kv("bot_token").unwrap_or("")
  let name = self.get_kv("bot_name").unwrap_or(DEFAULT_BOT_NAME)
  let uid = match self.get_kv("bot_userid") {
    Some(s) if s != "" =>
      Some(@string.parse_int(s)) catch {
        _ => None
      }
    _ => None
  }
  { userid: uid, token, name }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_kv("bot_token", cfg.token)
  self.set_kv("bot_name", cfg.name)
  match cfg.userid {
    Some(id) => self.set_kv("bot_userid", id.to_string())
    None => self.set_kv("bot_userid", "")
  }
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let raw = self.get_kv("known_admin_ids").unwrap_or("")
  let ids = @plugin_kit.parse_admin_ids(raw)
  if ids.contains(userid) {
    return
  }
  ids.push(userid)
  let buf = StringBuilder()
  for i, id in ids {
    if i > 0 {
      buf.write_char(',')
    }
    buf.write_string(id.to_string())
  }
  self.set_kv("known_admin_ids", buf.to_string())
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let raw = self.get_kv("known_admin_ids").unwrap_or("")
  @plugin_kit.parse_admin_ids(raw)
}

///|
pub fn Store::has_alert_sent(
  self : Store,
  dedup_key : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT 1 FROM alert_logs WHERE dedup_key = ?1 LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("prepare alert check failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(dedup_key)) catch { _ => () }
  stmt.step() catch {
    _ => false
  }
}

///|
pub fn Store::mark_alert_sent(
  self : Store,
  dedup_key : String,
  alert_type : String,
  process_id : String,
  item_id~ : String = "",
  sent_at~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let ts = if sent_at == "" { @plugin_kit.now_iso() } else { sent_at }
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO alert_logs(dedup_key, alert_type, process_id, item_id, sent_at) VALUES (?1, ?2, ?3, ?4, ?5)",
  ) catch {
    e => raise @plugin_kit.Internal("prepare alert insert failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(dedup_key)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(alert_type)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(process_id)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(item_id)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(ts)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
fn Store::count_templates(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM templates") catch {
    e => raise @plugin_kit.Internal("prepare count templates failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch { _ => false }
  if has {
    col_i32(stmt, 0)
  } else {
    0
  }
}

///|
/// Idempotent first-run seed: 3 professional templates + 3 realistic active processes.
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_templates() > 0 {
    return
  }
  let now = @plugin_kit.now_iso()
  let today = today_iso_date()

  // Template 1: 研发工程师入职
  let t1_items : Array[TemplateItem] = [
    {
      id: "ti_rd_1",
      template_id: "tpl_rd_onboarding",
      stage: "pre_3d",
      title: "采购配置 MacBook Pro 与工位显示器",
      description: "完成电脑资产入库、工位分配及门禁权限预申请",
      owner_role: "it",
      mandatory: true,
      due_offset_days: -3,
      resource_url: "",
      resource_label: "",
      sort_order: 1,
    },
    {
      id: "ti_rd_2",
      template_id: "tpl_rd_onboarding",
      stage: "pre_3d",
      title: "开通企业邮箱、GitLab 与工作区账号",
      description: "按研发部门权限模板开通 SSO、代码库及项目空间",
      owner_role: "it",
      mandatory: true,
      due_offset_days: -2,
      resource_url: "",
      resource_label: "",
      sort_order: 2,
    },
    {
      id: "ti_rd_3",
      template_id: "tpl_rd_onboarding",
      stage: "day_1",
      title: "签署劳动合同与保密协议并领取工牌",
      description: "核验身份证/学历原件，完成劳动合同、NDA 签署与入职登记",
      owner_role: "hr",
      mandatory: true,
      due_offset_days: 0,
      resource_url: "/apps/wiki/?doc=employee-handbook",
      resource_label: "员工手册（Wiki）",
      sort_order: 3,
    },
    {
      id: "ti_rd_4",
      template_id: "tpl_rd_onboarding",
      stage: "day_1",
      title: "完成本地开发环境搭建与首次 PR 演练",
      description: "拉取核心服务仓库、配置 VPN 与测试环境，导师协助提交首个 Hello PR",
      owner_role: "mentor",
      mandatory: true,
      due_offset_days: 1,
      resource_url: "/apps/wiki/?doc=dev-env-setup",
      resource_label: "研发环境搭建指南",
      sort_order: 4,
    },
    {
      id: "ti_rd_5",
      template_id: "tpl_rd_onboarding",
      stage: "week_1",
      title: "完成企业文化与信息安全必修课",
      description: "学习信息安全红线、研发规范与代码审计要求并通过随堂测验",
      owner_role: "employee",
      mandatory: true,
      due_offset_days: 5,
      resource_url: "/apps/academy/?course=security-101",
      resource_label: "信息安全必修课（Academy）",
      sort_order: 5,
    },
    {
      id: "ti_rd_6",
      template_id: "tpl_rd_onboarding",
      stage: "week_1",
      title: "明确试用期 30/60/90 天 OKR 与交付目标",
      description: "直属主管与新员工 1-on-1 对齐试用期核心产出指标与评审标准",
      owner_role: "manager",
      mandatory: true,
      due_offset_days: 7,
      resource_url: "",
      resource_label: "",
      sort_order: 6,
    },
    {
      id: "ti_rd_7",
      template_id: "tpl_rd_onboarding",
      stage: "day_30",
      title: "首月融入复盘与独立需求交付验收",
      description: "导师与主管复盘首月代码质量、协作节奏并及时纠偏",
      owner_role: "mentor",
      mandatory: false,
      due_offset_days: 30,
      resource_url: "",
      resource_label: "",
      sort_order: 7,
    },
    {
      id: "ti_rd_8",
      template_id: "tpl_rd_onboarding",
      stage: "day_60",
      title: "试用期中期评估与核心模块独立负责",
      description: "检查关键业务模块交付进度，提前识别转正风险",
      owner_role: "manager",
      mandatory: false,
      due_offset_days: 60,
      resource_url: "",
      resource_label: "",
      sort_order: 8,
    },
    {
      id: "ti_rd_9",
      template_id: "tpl_rd_onboarding",
      stage: "day_90",
      title: "提交转正自评并完成试用期综合答辩",
      description: "员工提交转正述职总结，导师与主管完成多维度评分并确认转正结论",
      owner_role: "employee",
      mandatory: true,
      due_offset_days: 85,
      resource_url: "",
      resource_label: "",
      sort_order: 9,
    },
  ]
  self.insert_template_raw(
    {
      id: "tpl_rd_onboarding",
      name: "研发工程师入职",
      process_type: "onboarding",
      department_name: "研发部",
      description: "覆盖设备与账号预开通、开发环境搭建、安全必修课及 30/60/90 天研发转正里程碑",
      is_default: true,
      created_by: 0,
      created_at: now,
      updated_at: now,
      items: t1_items,
    },
  )

  // Template 2: 通用职能入职
  let t2_items : Array[TemplateItem] = [
    {
      id: "ti_gen_1",
      template_id: "tpl_general_onboarding",
      stage: "pre_3d",
      title: "准备办公电脑、工牌与工位物资",
      description: "完成办公设备调试、企业邮箱及组织通讯录开通",
      owner_role: "it",
      mandatory: true,
      due_offset_days: -2,
      resource_url: "",
      resource_label: "",
      sort_order: 1,
    },
    {
      id: "ti_gen_2",
      template_id: "tpl_general_onboarding",
      stage: "day_1",
      title: "办理入职手续、社保增员与员工手册导读",
      description: "收取入职材料，签署合同并介绍考勤、报销与福利制度",
      owner_role: "hr",
      mandatory: true,
      due_offset_days: 0,
      resource_url: "/apps/wiki/?doc=employee-handbook",
      resource_label: "员工手册（Wiki）",
      sort_order: 2,
    },
    {
      id: "ti_gen_3",
      template_id: "tpl_general_onboarding",
      stage: "day_1",
      title: "团队破冰介绍与业务全景导览",
      description: "导师带领熟悉团队成员、日常协作群及核心业务流程",
      owner_role: "mentor",
      mandatory: false,
      due_offset_days: 1,
      resource_url: "",
      resource_label: "",
      sort_order: 3,
    },
    {
      id: "ti_gen_4",
      template_id: "tpl_general_onboarding",
      stage: "week_1",
      title: "完成新人通识培训与制度考试",
      description: "在学习平台完成组织文化、办公协同与合规课程",
      owner_role: "employee",
      mandatory: true,
      due_offset_days: 7,
      resource_url: "/apps/academy/?course=new-hire-basics",
      resource_label: "新人通识必修课（Academy）",
      sort_order: 4,
    },
    {
      id: "ti_gen_5",
      template_id: "tpl_general_onboarding",
      stage: "day_30",
      title: "首月工作复盘与岗位目标校准",
      description: "直属主管与员工一对一沟通融入情况与下阶段重点任务",
      owner_role: "manager",
      mandatory: false,
      due_offset_days: 30,
      resource_url: "",
      resource_label: "",
      sort_order: 5,
    },
    {
      id: "ti_gen_6",
      template_id: "tpl_general_onboarding",
      stage: "day_60",
      title: "试用期 60 天阶段反馈",
      description: "评估跨部门协同与核心项目交付质量",
      owner_role: "manager",
      mandatory: false,
      due_offset_days: 60,
      resource_url: "",
      resource_label: "",
      sort_order: 6,
    },
    {
      id: "ti_gen_7",
      template_id: "tpl_general_onboarding",
      stage: "day_90",
      title: "提交转正评估并确认最终转正结论",
      description: "完成员工自评、导师评语与主管评分审批归档",
      owner_role: "employee",
      mandatory: true,
      due_offset_days: 85,
      resource_url: "",
      resource_label: "",
      sort_order: 7,
    },
  ]
  self.insert_template_raw(
    {
      id: "tpl_general_onboarding",
      name: "通用职能入职",
      process_type: "onboarding",
      department_name: "通用",
      description: "适用于产品、设计、运营、市场及行政财务等岗位的标准 90 天入职与转正流程",
      is_default: false,
      created_by: 0,
      created_at: now,
      updated_at: now,
      items: t2_items,
    },
  )

  // Template 3: 标准离职交接与安全回收
  let t3_items : Array[TemplateItem] = [
    {
      id: "ti_off_1",
      template_id: "tpl_standard_offboarding",
      stage: "work_handover",
      title: "完成未完结工作区任务与核心项目文档交接",
      description: "梳理在手任务清单、知识库文档及客户/业务联系人，由接任人与主管共同签收确认",
      owner_role: "manager",
      mandatory: true,
      due_offset_days: -3,
      resource_url: "",
      resource_label: "",
      sort_order: 1,
    },
    {
      id: "ti_off_2",
      template_id: "tpl_standard_offboarding",
      stage: "work_handover",
      title: "提交离职交接清单与保密承诺书",
      description: "员工本人确认已完成工作文件移交且未留存公司机密代码或商业资料",
      owner_role: "employee",
      mandatory: true,
      due_offset_days: -1,
      resource_url: "/apps/wiki/?doc=offboarding-guide",
      resource_label: "离职交接规范（Wiki）",
      sort_order: 2,
    },
    {
      id: "ti_off_3",
      template_id: "tpl_standard_offboarding",
      stage: "asset_recovery",
      title: "回收办公电脑、显示器及外设资产",
      description: "核对资产编号、检查硬件完好并完成磁盘安全擦除签收",
      owner_role: "it",
      mandatory: true,
      due_offset_days: 0,
      resource_url: "",
      resource_label: "",
      sort_order: 3,
    },
    {
      id: "ti_off_4",
      template_id: "tpl_standard_offboarding",
      stage: "asset_recovery",
      title: "回收工牌、门禁卡与公司钥匙",
      description: "注销门禁考勤权限并收回实体工牌与备用钥匙",
      owner_role: "hr",
      mandatory: true,
      due_offset_days: 0,
      resource_url: "",
      resource_label: "",
      sort_order: 4,
    },
    {
      id: "ti_off_5",
      template_id: "tpl_standard_offboarding",
      stage: "account_revoke",
      title: "注销企业邮箱、VPN、GitLab 及云平台权限",
      description: "离职当日 18:00 前撤销 SSO、代码仓库、生产服务器及第三方 SaaS 账号",
      owner_role: "it",
      mandatory: true,
      due_offset_days: 0,
      resource_url: "",
      resource_label: "",
      sort_order: 5,
    },
    {
      id: "ti_off_6",
      template_id: "tpl_standard_offboarding",
      stage: "account_revoke",
      title: "轮换团队 Vault 共享密钥与生产环境 API Token",
      description: "核查该员工曾访问过的密码保险箱条目，强制轮换数据库、云密钥及共享凭证",
      owner_role: "it",
      mandatory: true,
      due_offset_days: 0,
      resource_url: "/apps/vault/",
      resource_label: "前往密钥库轮换密码（Vault）",
      sort_order: 6,
    },
    {
      id: "ti_off_7",
      template_id: "tpl_standard_offboarding",
      stage: "payroll_settlement",
      title: "核销报销借款、年假折算与最后月薪资核算",
      description: "确认无未核销备用金及报销单，完成社保公积金减员与离职薪资确认",
      owner_role: "hr",
      mandatory: true,
      due_offset_days: 0,
      resource_url: "",
      resource_label: "",
      sort_order: 7,
    },
    {
      id: "ti_off_8",
      template_id: "tpl_standard_offboarding",
      stage: "payroll_settlement",
      title: "开具离职证明与离职面谈归档",
      description: "向员工发放盖章离职证明并归档离职访谈记录",
      owner_role: "hr",
      mandatory: false,
      due_offset_days: 1,
      resource_url: "",
      resource_label: "",
      sort_order: 8,
    },
  ]
  self.insert_template_raw(
    {
      id: "tpl_standard_offboarding",
      name: "标准离职交接与安全回收",
      process_type: "offboarding",
      department_name: "全公司",
      description: "覆盖工作与文档交接、固定资产回收、系统账号与 Vault 密钥注销轮换、薪酬社保结算 4 大强制核对区",
      is_default: true,
      created_by: 0,
      created_at: now,
      updated_at: now,
      items: t3_items,
    },
  )

  // Seed Process 1: 周子轩 — 入职第 1 周的新人
  let p1_start = add_days_iso(today, -4)
  let p1_prob_end = add_days_iso(p1_start, 90)
  self.seed_process_with_template(
    "proc_seed_onboard_1",
    "onboarding",
    "in_progress",
    0,
    "周子轩",
    "高级后端工程师",
    "研发部",
    "tpl_rd_onboarding",
    "研发工程师入职",
    p1_start,
    p1_prob_end,
    "陈志远",
    "陆明",
    "苏晴",
    "王磊",
    "",
    0,
    "重点跟进首周开发环境与核心微服务架构熟悉进度",
    t1_items,
    4, // first 4 items completed (pre_3d + day_1)
    now,
  )
  self.add_timeline_event(
    "tl_seed_1_1",
    "proc_seed_onboard_1",
    "created",
    0,
    "苏晴",
    "发起新员工入职流程（模板：研发工程师入职）",
    "预计入职日期 \{p1_start}，试用期截止 \{p1_prob_end}",
    now,
  )
  self.add_timeline_event(
    "tl_seed_1_2",
    "proc_seed_onboard_1",
    "item_completed",
    0,
    "王磊",
    "已完成入职前设备配发与 GitLab/SSO 账号开通",
    "MacBook Pro 14\" M4 资产编号 IT-2026-0842 已签收",
    now,
  )

  // Seed Process 2: 林诗雨 — 10 天后即将转正的员工
  let p2_prob_end = add_days_iso(today, 10)
  let p2_start = add_days_iso(p2_prob_end, -90)
  self.seed_process_with_template(
    "proc_seed_probation_2",
    "onboarding",
    "probation_review",
    0,
    "林诗雨",
    "高级产品经理",
    "产品部",
    "tpl_general_onboarding",
    "通用职能入职",
    p2_start,
    p2_prob_end,
    "赵婉婷",
    "许嘉豪",
    "苏晴",
    "王磊",
    "",
    0,
    "试用期表现突出，已完成员工自评与导师评语，待主管综合评分与转正确认",
    t2_items,
    6, // 6 of 7 completed; last day_90 review pending manager approval
    now,
  )
  self.seed_probation_review(
    "prob_seed_2",
    "proc_seed_probation_2",
    "入职 80 天内主导完成了 B2B 客户自助门户 V2.0 需求规划与上线，建立跨研发、设计、客服的双周评审机制。",
    "1. 自助门户上线首月活跃转化率提升 28%\n2. 梳理 14 份核心业务 PRD 并沉淀至团队 Wiki\n3. 推动 3 项高频客户工单流程自动化，响应时效缩短 42%",
    now,
    "诗雨业务理解极快，文档结构清晰，跨部门推动力很强，团队协作口碑很好，强烈建议按期转正。",
    "许嘉豪",
    now,
    now,
  )
  self.add_timeline_event(
    "tl_seed_2_1",
    "proc_seed_probation_2",
    "probation_submitted",
    0,
    "林诗雨",
    "提交了试用期转正自评与核心成果",
    "试用期将于 \{p2_prob_end} 到期（剩余 10 天）",
    now,
  )
  self.add_timeline_event(
    "tl_seed_2_2",
    "proc_seed_probation_2",
    "probation_mentor",
    0,
    "许嘉豪",
    "填写了导师转正评语",
    "建议按期转正",
    now,
  )

  // Seed Process 3: 陈浩然 — 正在办理离职交接与安全回收的员工
  let p3_leave = add_days_iso(today, 3)
  self.seed_process_with_template(
    "proc_seed_offboard_3",
    "offboarding",
    "in_progress",
    0,
    "陈浩然",
    "运维工程师",
    "基础架构部",
    "tpl_standard_offboarding",
    "标准离职交接与安全回收",
    p3_leave,
    "",
    "陈志远",
    "",
    "苏晴",
    "王磊",
    "个人职业发展规划",
    4,
    "注意：该员工曾持有生产集群与 Vault 共享密钥权限，离职当日必须由 IT 完成全部强制项签收",
    t3_items,
    2, // work handover done, asset recovery / account revoke / vault rotation / payroll still pending!
    now,
  )
  self.add_timeline_event(
    "tl_seed_3_1",
    "proc_seed_offboard_3",
    "created",
    0,
    "苏晴",
    "发起员工离职交接与安全回收流程",
    "最后工作日 \{p3_leave}；检测到工作区存在 4 项未完成任务需核对移交",
    now,
  )
  self.add_timeline_event(
    "tl_seed_3_2",
    "proc_seed_offboard_3",
    "item_completed",
    0,
    "陈志远",
    "签收确认「工作与文档交接」2 项清单",
    "K8s 运维手册与告警值班表已交接至接任人",
    now,
  )
}

///|
fn Store::seed_process_with_template(
  self : Store,
  proc_id : String,
  process_type : String,
  status : String,
  employee_user_id : Int32,
  employee_name : String,
  job_title : String,
  department_name : String,
  template_id : String,
  template_name : String,
  start_date : String,
  probation_end_date : String,
  manager_name : String,
  mentor_name : String,
  hr_name : String,
  it_name : String,
  leave_reason : String,
  dootask_pending_tasks : Int32,
  notes : String,
  tpl_items : Array[TemplateItem],
  completed_prefix_count : Int32,
  now : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|INSERT INTO processes(
    #|  id, process_type, status, employee_user_id, employee_name, employee_avatar,
    #|  job_title, department_name, template_id, template_name,
    #|  start_date, probation_end_date,
    #|  manager_id, manager_name, manager_avatar,
    #|  mentor_id, mentor_name, mentor_avatar,
    #|  hr_id, hr_name, hr_avatar,
    #|  it_id, it_name, it_avatar,
    #|  notify_group_id, notify_group_name,
    #|  leave_reason, dootask_pending_tasks, dootask_project_id,
    #|  notes, completed_at, created_by, created_at, updated_at
    #|) VALUES (
    #|  ?1, ?2, ?3, ?4, ?5, '',
    #|  ?6, ?7, ?8, ?9,
    #|  ?10, ?11,
    #|  0, ?12, '',
    #|  0, ?13, '',
    #|  0, ?14, '',
    #|  0, ?15, '',
    #|  0, '',
    #|  ?16, ?17, 0,
    #|  ?18, '', 0, ?19, ?19
    #|)
    ,
  ) catch {
    e => raise @plugin_kit.Internal("seed process prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(proc_id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(process_type)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(status)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Integer(employee_user_id.to_int64())) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(employee_name)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(job_title)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Text(department_name)) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Text(template_id)) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(template_name)) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Text(start_date)) catch { _ => () }
  stmt.bind(index=11, @sqlite3.Text(probation_end_date)) catch { _ => () }
  stmt.bind(index=12, @sqlite3.Text(manager_name)) catch { _ => () }
  stmt.bind(index=13, @sqlite3.Text(mentor_name)) catch { _ => () }
  stmt.bind(index=14, @sqlite3.Text(hr_name)) catch { _ => () }
  stmt.bind(index=15, @sqlite3.Text(it_name)) catch { _ => () }
  stmt.bind(index=16, @sqlite3.Text(leave_reason)) catch { _ => () }
  stmt.bind(index=17, @sqlite3.Integer(dootask_pending_tasks.to_int64())) catch { _ => () }
  stmt.bind(index=18, @sqlite3.Text(notes)) catch { _ => () }
  stmt.bind(index=19, @sqlite3.Text(now)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("seed process insert failed: \{@debug.to_string(e)}")
  }

  for idx, ti in tpl_items {
    let item_id = "\{proc_id}_i\{idx + 1}"
    let due_date = add_days_iso(start_date, ti.due_offset_days)
    let (aid, aname, aavatar) = map_role_assignee(
      ti.owner_role,
      employee_user_id,
      employee_name,
      "",
      0,
      manager_name,
      "",
      0,
      mentor_name,
      "",
      0,
      hr_name,
      "",
      0,
      it_name,
      "",
    )
    let is_done = idx < completed_prefix_count
    let item_status = if is_done { "completed" } else { "pending" }
    let done_by_name = if is_done { aname } else { "" }
    let done_at = if is_done { now } else { "" }
    let signoff = if is_done { "已核验签收" } else { "" }
    self.insert_process_item_raw(
      {
        id: item_id,
        process_id: proc_id,
        stage: ti.stage,
        title: ti.title,
        description: ti.description,
        owner_role: ti.owner_role,
        assignee_id: aid,
        assignee_name: aname,
        assignee_avatar: aavatar,
        mandatory: ti.mandatory,
        due_date,
        resource_url: ti.resource_url,
        resource_label: ti.resource_label,
        status: item_status,
        completed_by: 0,
        completed_by_name: done_by_name,
        completed_at: done_at,
        signoff_note: signoff,
        dootask_task_id: 0,
        dootask_project_id: 0,
        sort_order: ti.sort_order,
        is_overdue: false,
      },
    )
  }

  if process_type == "onboarding" {
    self.ensure_probation_review_row("prob_\{proc_id}", proc_id, now)
  }
}

///|
fn Store::ensure_probation_review_row(
  self : Store,
  review_id : String,
  process_id : String,
  now : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO probation_reviews(id, process_id, updated_at) VALUES (?1, ?2, ?3)",
  ) catch {
    e => raise @plugin_kit.Internal("ensure probation prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(review_id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(process_id)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(now)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
fn Store::seed_probation_review(
  self : Store,
  id : String,
  process_id : String,
  self_summary : String,
  self_achievements : String,
  self_submitted_at : String,
  mentor_comment : String,
  mentor_name : String,
  mentor_submitted_at : String,
  now : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|INSERT INTO probation_reviews(
    #|  id, process_id, self_summary, self_achievements, self_submitted_at,
    #|  mentor_comment, mentor_submitted_by_name, mentor_submitted_at, updated_at
    #|) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
    #|ON CONFLICT(process_id) DO UPDATE SET
    #|  self_summary = excluded.self_summary,
    #|  self_achievements = excluded.self_achievements,
    #|  self_submitted_at = excluded.self_submitted_at,
    #|  mentor_comment = excluded.mentor_comment,
    #|  mentor_submitted_by_name = excluded.mentor_submitted_by_name,
    #|  mentor_submitted_at = excluded.mentor_submitted_at,
    #|  updated_at = excluded.updated_at
    ,
  ) catch {
    e => raise @plugin_kit.Internal("seed probation prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(process_id)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(self_summary)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(self_achievements)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(self_submitted_at)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(mentor_comment)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Text(mentor_name)) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Text(mentor_submitted_at)) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(now)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
fn Store::insert_template_raw(
  self : Store,
  tpl : ProcessTemplate,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|INSERT INTO templates(
    #|  id, name, process_type, department_name, description, is_default,
    #|  created_by, created_at, updated_at
    #|) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
    ,
  ) catch {
    e => raise @plugin_kit.Internal("insert template prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(tpl.id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(tpl.name)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(tpl.process_type)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(tpl.department_name)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(tpl.description)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Integer(bool_i64(tpl.is_default))) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Integer(tpl.created_by.to_int64())) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Text(tpl.created_at)) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(tpl.updated_at)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert template failed: \{@debug.to_string(e)}")
  }

  for item in tpl.items {
    self.insert_template_item_raw(item)
  }
}

///|
fn Store::insert_template_item_raw(
  self : Store,
  item : TemplateItem,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|INSERT INTO template_items(
    #|  id, template_id, stage, title, description, owner_role,
    #|  mandatory, due_offset_days, resource_url, resource_label, sort_order
    #|) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
    ,
  ) catch {
    e => raise @plugin_kit.Internal("insert template_item prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(item.id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(item.template_id)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(item.stage)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(item.title)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(item.description)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(item.owner_role)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Integer(bool_i64(item.mandatory))) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Integer(item.due_offset_days.to_int64())) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(item.resource_url)) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Text(item.resource_label)) catch { _ => () }
  stmt.bind(index=11, @sqlite3.Integer(item.sort_order.to_int64())) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert template_item failed: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_process_item_raw(
  self : Store,
  item : ProcessItem,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|INSERT INTO process_items(
    #|  id, process_id, stage, title, description, owner_role,
    #|  assignee_id, assignee_name, assignee_avatar,
    #|  mandatory, due_date, resource_url, resource_label,
    #|  status, completed_by, completed_by_name, completed_at, signoff_note,
    #|  dootask_task_id, dootask_project_id, sort_order
    #|) VALUES (
    #|  ?1, ?2, ?3, ?4, ?5, ?6,
    #|  ?7, ?8, ?9,
    #|  ?10, ?11, ?12, ?13,
    #|  ?14, ?15, ?16, ?17, ?18,
    #|  ?19, ?20, ?21
    #|)
    ,
  ) catch {
    e => raise @plugin_kit.Internal("insert process_item prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(item.id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(item.process_id)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(item.stage)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(item.title)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(item.description)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(item.owner_role)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Integer(item.assignee_id.to_int64())) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Text(item.assignee_name)) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(item.assignee_avatar)) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Integer(bool_i64(item.mandatory))) catch { _ => () }
  stmt.bind(index=11, @sqlite3.Text(item.due_date)) catch { _ => () }
  stmt.bind(index=12, @sqlite3.Text(item.resource_url)) catch { _ => () }
  stmt.bind(index=13, @sqlite3.Text(item.resource_label)) catch { _ => () }
  stmt.bind(index=14, @sqlite3.Text(item.status)) catch { _ => () }
  stmt.bind(index=15, @sqlite3.Integer(item.completed_by.to_int64())) catch { _ => () }
  stmt.bind(index=16, @sqlite3.Text(item.completed_by_name)) catch { _ => () }
  stmt.bind(index=17, @sqlite3.Text(item.completed_at)) catch { _ => () }
  stmt.bind(index=18, @sqlite3.Text(item.signoff_note)) catch { _ => () }
  stmt.bind(index=19, @sqlite3.Integer(item.dootask_task_id.to_int64())) catch { _ => () }
  stmt.bind(index=20, @sqlite3.Integer(item.dootask_project_id.to_int64())) catch { _ => () }
  stmt.bind(index=21, @sqlite3.Integer(item.sort_order.to_int64())) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert process_item failed: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::add_timeline_event(
  self : Store,
  id : String,
  process_id : String,
  event_type : String,
  actor_id : Int32,
  actor_name : String,
  summary : String,
  detail : String,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|INSERT INTO timeline_events(
    #|  id, process_id, event_type, actor_id, actor_name, summary, detail, created_at
    #|) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
    ,
  ) catch {
    e => raise @plugin_kit.Internal("insert timeline prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(process_id)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(event_type)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Integer(actor_id.to_int64())) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(actor_name)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(summary)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Text(detail)) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Text(created_at)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::list_template_items(
  self : Store,
  template_id : String,
) -> Array[TemplateItem] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|SELECT id, template_id, stage, title, description, owner_role,
    #|       mandatory, due_offset_days, resource_url, resource_label, sort_order
    #|FROM template_items
    #|WHERE template_id = ?1
    #|ORDER BY sort_order ASC, id ASC
    ,
  ) catch {
    e => raise @plugin_kit.Internal("list template_items prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(template_id)) catch { _ => () }
  let out : Array[TemplateItem] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      template_id: col_str(stmt, 1),
      stage: col_str(stmt, 2),
      title: col_str(stmt, 3),
      description: col_str(stmt, 4),
      owner_role: col_str(stmt, 5),
      mandatory: col_bool(stmt, 6),
      due_offset_days: col_i32(stmt, 7),
      resource_url: col_str(stmt, 8),
      resource_label: col_str(stmt, 9),
      sort_order: col_i32(stmt, 10),
    })
  }
  out
}

///|
pub fn Store::list_templates(
  self : Store,
  process_type~ : String = "",
) -> Array[ProcessTemplate] raise @plugin_kit.ApiFail {
  let sql = if process_type != "" {
    "SELECT id, name, process_type, department_name, description, is_default, created_by, created_at, updated_at FROM templates WHERE process_type = ?1 ORDER BY is_default DESC, updated_at DESC"
  } else {
    "SELECT id, name, process_type, department_name, description, is_default, created_by, created_at, updated_at FROM templates ORDER BY process_type ASC, is_default DESC, updated_at DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list templates prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if process_type != "" {
    stmt.bind(index=1, @sqlite3.Text(process_type)) catch { _ => () }
  }
  let out : Array[ProcessTemplate] = []
  while (stmt.step() catch { _ => false }) {
    let tid = col_str(stmt, 0)
    out.push({
      id: tid,
      name: col_str(stmt, 1),
      process_type: col_str(stmt, 2),
      department_name: col_str(stmt, 3),
      description: col_str(stmt, 4),
      is_default: col_bool(stmt, 5),
      created_by: col_i32(stmt, 6),
      created_at: col_str(stmt, 7),
      updated_at: col_str(stmt, 8),
      items: self.list_template_items(tid),
    })
  }
  out
}

///|
pub fn Store::get_template(
  self : Store,
  id : String,
) -> ProcessTemplate? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, process_type, department_name, description, is_default, created_by, created_at, updated_at FROM templates WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get template prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  let tid = col_str(stmt, 0)
  Some({
    id: tid,
    name: col_str(stmt, 1),
    process_type: col_str(stmt, 2),
    department_name: col_str(stmt, 3),
    description: col_str(stmt, 4),
    is_default: col_bool(stmt, 5),
    created_by: col_i32(stmt, 6),
    created_at: col_str(stmt, 7),
    updated_at: col_str(stmt, 8),
    items: self.list_template_items(tid),
  })
}

///|
pub async fn Store::create_template(
  self : Store,
  name : String,
  process_type : String,
  department_name : String,
  description : String,
  is_default : Bool,
  raw_items : Array[Map[String, Json]],
  created_by : Int32,
) -> ProcessTemplate raise @plugin_kit.ApiFail {
  if name.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_NAME", "模板名称不能为空")
  }
  if !valid_process_type(process_type) {
    raise @plugin_kit.BadRequest(
      "INVALID_PROCESS_TYPE",
      "流程类型必须为 onboarding 或 offboarding",
    )
  }
  let tid = "tpl_" + @plugin_kit.random_hex(6)
  let now = @plugin_kit.now_iso()
  let items : Array[TemplateItem] = []
  for idx, m in raw_items {
    let title = json_str(m, "title", "")
    if title == "" {
      continue
    }
    let default_stage = if process_type == "offboarding" {
      "work_handover"
    } else {
      "day_1"
    }
    let stage = json_str(m, "stage", default_stage)
    if !valid_stage(process_type, stage) {
      raise @plugin_kit.BadRequest(
        "INVALID_STAGE",
        "清单阶段 '\{stage}' 不属于 \{process_type} 类型",
      )
    }
    let owner_role = json_str(m, "ownerRole", "hr")
    if !valid_owner_role(owner_role) {
      raise @plugin_kit.BadRequest(
        "INVALID_ROLE",
        "负责角色 '\{owner_role}' 不合法",
      )
    }
    items.push({
      id: "ti_" + @plugin_kit.random_hex(6),
      template_id: tid,
      stage,
      title,
      description: json_str(m, "description", ""),
      owner_role,
      mandatory: json_bool(m, "mandatory", false),
      due_offset_days: json_int(m, "dueOffsetDays", 0),
      resource_url: json_str(m, "resourceUrl", ""),
      resource_label: json_str(m, "resourceLabel", ""),
      sort_order: json_int(m, "sortOrder", (idx + 1).to_int()),
    })
  }
  let tpl : ProcessTemplate = {
    id: tid,
    name: name.trim().to_owned(),
    process_type,
    department_name: department_name.trim().to_owned(),
    description: description.trim().to_owned(),
    is_default,
    created_by,
    created_at: now,
    updated_at: now,
    items,
  }
  self.insert_template_raw(tpl)
  tpl
}

///|
pub async fn Store::update_template(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> ProcessTemplate? raise @plugin_kit.ApiFail {
  let existing = match self.get_template(id) {
    Some(t) => t
    None => return None
  }
  let name = match json_opt_str(body, "name") {
    Some(s) if s != "" => s
    _ => existing.name
  }
  let department_name = match json_opt_str(body, "departmentName") {
    Some(s) => s
    None => existing.department_name
  }
  let description = match json_opt_str(body, "description") {
    Some(s) => s
    None => existing.description
  }
  let is_default = if body.contains("isDefault") {
    json_bool(body, "isDefault", existing.is_default)
  } else {
    existing.is_default
  }
  let now = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE templates SET name = ?1, department_name = ?2, description = ?3, is_default = ?4, updated_at = ?5 WHERE id = ?6",
  ) catch {
    e => raise @plugin_kit.Internal("update template prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(name)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(department_name)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(description)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Integer(bool_i64(is_default))) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(now)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(id)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update template step failed: \{@debug.to_string(e)}")
  }

  if body.get("items") is Some(Array(raw_arr)) {
    let del = self.conn.prepare(
      "DELETE FROM template_items WHERE template_id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("delete template_items failed: \{@debug.to_string(e)}")
    }
    defer (del.finalize() catch { _ => () })
    del.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
    let _ = del.step() catch { _ => false }

    for idx, elem in raw_arr {
      if elem is Object(m) {
        let title = json_str(m, "title", "")
        if title == "" {
          continue
        }
        let default_stage = if existing.process_type == "offboarding" {
          "work_handover"
        } else {
          "day_1"
        }
        let stage = json_str(m, "stage", default_stage)
        if !valid_stage(existing.process_type, stage) {
          raise @plugin_kit.BadRequest(
            "INVALID_STAGE",
            "清单阶段 '\{stage}' 不属于 \{existing.process_type} 类型",
          )
        }
        let owner_role = json_str(m, "ownerRole", "hr")
        if !valid_owner_role(owner_role) {
          raise @plugin_kit.BadRequest(
            "INVALID_ROLE",
            "负责角色 '\{owner_role}' 不合法",
          )
        }
        let item_id = match json_opt_str(m, "id") {
          Some(s) if s != "" => s
          _ => "ti_" + @plugin_kit.random_hex(6)
        }
        self.insert_template_item_raw({
          id: item_id,
          template_id: id,
          stage,
          title,
          description: json_str(m, "description", ""),
          owner_role,
          mandatory: json_bool(m, "mandatory", false),
          due_offset_days: json_int(m, "dueOffsetDays", 0),
          resource_url: json_str(m, "resourceUrl", ""),
          resource_label: json_str(m, "resourceLabel", ""),
          sort_order: json_int(m, "sortOrder", (idx + 1).to_int()),
        })
      }
    }
  }

  self.get_template(id)
}

///|
pub fn Store::delete_template(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  if self.get_template(id) is None {
    return false
  }
  let stmt = self.conn.prepare("DELETE FROM templates WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete template prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete template step failed: \{@debug.to_string(e)}")
  }
  true
}

///|
pub fn Store::list_process_items(
  self : Store,
  process_id : String,
  today~ : String = "",
) -> Array[ProcessItem] raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let stmt = self.conn.prepare(
    #|SELECT id, process_id, stage, title, description, owner_role,
    #|       assignee_id, assignee_name, assignee_avatar,
    #|       mandatory, due_date, resource_url, resource_label,
    #|       status, completed_by, completed_by_name, completed_at, signoff_note,
    #|       dootask_task_id, dootask_project_id, sort_order
    #|FROM process_items
    #|WHERE process_id = ?1
    #|ORDER BY sort_order ASC, due_date ASC, id ASC
    ,
  ) catch {
    e => raise @plugin_kit.Internal("list process_items prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(process_id)) catch { _ => () }
  let out : Array[ProcessItem] = []
  while (stmt.step() catch { _ => false }) {
    let status = col_str(stmt, 13)
    let due_date = col_str(stmt, 10)
    let is_overdue = status != "completed" && due_date != "" && due_date < t
    out.push({
      id: col_str(stmt, 0),
      process_id: col_str(stmt, 1),
      stage: col_str(stmt, 2),
      title: col_str(stmt, 3),
      description: col_str(stmt, 4),
      owner_role: col_str(stmt, 5),
      assignee_id: col_i32(stmt, 6),
      assignee_name: col_str(stmt, 7),
      assignee_avatar: col_str(stmt, 8),
      mandatory: col_bool(stmt, 9),
      due_date,
      resource_url: col_str(stmt, 11),
      resource_label: col_str(stmt, 12),
      status,
      completed_by: col_i32(stmt, 14),
      completed_by_name: col_str(stmt, 15),
      completed_at: col_str(stmt, 16),
      signoff_note: col_str(stmt, 17),
      dootask_task_id: col_i32(stmt, 18),
      dootask_project_id: col_i32(stmt, 19),
      sort_order: col_i32(stmt, 20),
      is_overdue,
    })
  }
  out
}

///|
pub fn Store::get_process_item(
  self : Store,
  item_id : String,
  today~ : String = "",
) -> ProcessItem? raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let stmt = self.conn.prepare(
    #|SELECT id, process_id, stage, title, description, owner_role,
    #|       assignee_id, assignee_name, assignee_avatar,
    #|       mandatory, due_date, resource_url, resource_label,
    #|       status, completed_by, completed_by_name, completed_at, signoff_note,
    #|       dootask_task_id, dootask_project_id, sort_order
    #|FROM process_items
    #|WHERE id = ?1
    ,
  ) catch {
    e => raise @plugin_kit.Internal("get process_item prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(item_id)) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  let status = col_str(stmt, 13)
  let due_date = col_str(stmt, 10)
  let is_overdue = status != "completed" && due_date != "" && due_date < t
  Some({
    id: col_str(stmt, 0),
    process_id: col_str(stmt, 1),
    stage: col_str(stmt, 2),
    title: col_str(stmt, 3),
    description: col_str(stmt, 4),
    owner_role: col_str(stmt, 5),
    assignee_id: col_i32(stmt, 6),
    assignee_name: col_str(stmt, 7),
    assignee_avatar: col_str(stmt, 8),
    mandatory: col_bool(stmt, 9),
    due_date,
    resource_url: col_str(stmt, 11),
    resource_label: col_str(stmt, 12),
    status,
    completed_by: col_i32(stmt, 14),
    completed_by_name: col_str(stmt, 15),
    completed_at: col_str(stmt, 16),
    signoff_note: col_str(stmt, 17),
    dootask_task_id: col_i32(stmt, 18),
    dootask_project_id: col_i32(stmt, 19),
    sort_order: col_i32(stmt, 20),
    is_overdue,
  })
}

///|
pub fn Store::get_probation_review(
  self : Store,
  process_id : String,
) -> ProbationReview? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|SELECT id, process_id, self_summary, self_achievements, self_submitted_at,
    #|       mentor_comment, mentor_submitted_by, mentor_submitted_by_name, mentor_submitted_at,
    #|       manager_score_performance, manager_score_collaboration, manager_score_culture,
    #|       manager_avg_score, manager_comment, decision, extended_to_date,
    #|       approved_by, approved_by_name, approved_at, updated_at
    #|FROM probation_reviews
    #|WHERE process_id = ?1
    ,
  ) catch {
    e => raise @plugin_kit.Internal("get probation prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(process_id)) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some({
    id: col_str(stmt, 0),
    process_id: col_str(stmt, 1),
    self_summary: col_str(stmt, 2),
    self_achievements: col_str(stmt, 3),
    self_submitted_at: col_str(stmt, 4),
    mentor_comment: col_str(stmt, 5),
    mentor_submitted_by: col_i32(stmt, 6),
    mentor_submitted_by_name: col_str(stmt, 7),
    mentor_submitted_at: col_str(stmt, 8),
    manager_score_performance: col_i32(stmt, 9),
    manager_score_collaboration: col_i32(stmt, 10),
    manager_score_culture: col_i32(stmt, 11),
    manager_avg_score: col_f64(stmt, 12),
    manager_comment: col_str(stmt, 13),
    decision: col_str(stmt, 14),
    extended_to_date: col_str(stmt, 15),
    approved_by: col_i32(stmt, 16),
    approved_by_name: col_str(stmt, 17),
    approved_at: col_str(stmt, 18),
    updated_at: col_str(stmt, 19),
  })
}

///|
pub fn Store::list_attachments(
  self : Store,
  process_id : String,
) -> Array[ProcessAttachment] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|SELECT id, process_id, item_id, filename, stored_name, mime, size,
    #|       uploaded_by, uploaded_by_name, created_at
    #|FROM attachments
    #|WHERE process_id = ?1
    #|ORDER BY created_at DESC
    ,
  ) catch {
    e => raise @plugin_kit.Internal("list attachments prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(process_id)) catch { _ => () }
  let out : Array[ProcessAttachment] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      process_id: col_str(stmt, 1),
      item_id: col_str(stmt, 2),
      filename: col_str(stmt, 3),
      stored_name: col_str(stmt, 4),
      mime: col_str(stmt, 5),
      size: col_i32(stmt, 6),
      uploaded_by: col_i32(stmt, 7),
      uploaded_by_name: col_str(stmt, 8),
      created_at: col_str(stmt, 9),
    })
  }
  out
}

///|
pub fn Store::get_attachment(
  self : Store,
  attachment_id : String,
) -> ProcessAttachment? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|SELECT id, process_id, item_id, filename, stored_name, mime, size,
    #|       uploaded_by, uploaded_by_name, created_at
    #|FROM attachments
    #|WHERE id = ?1
    ,
  ) catch {
    e => raise @plugin_kit.Internal("get attachment prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(attachment_id)) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some({
    id: col_str(stmt, 0),
    process_id: col_str(stmt, 1),
    item_id: col_str(stmt, 2),
    filename: col_str(stmt, 3),
    stored_name: col_str(stmt, 4),
    mime: col_str(stmt, 5),
    size: col_i32(stmt, 6),
    uploaded_by: col_i32(stmt, 7),
    uploaded_by_name: col_str(stmt, 8),
    created_at: col_str(stmt, 9),
  })
}

///|
pub async fn Store::create_attachment(
  self : Store,
  process_id : String,
  item_id : String,
  filename : String,
  stored_name : String,
  mime : String,
  size : Int32,
  user : AuthUser,
) -> ProcessAttachment raise @plugin_kit.ApiFail {
  let id = "att_" + @plugin_kit.random_hex(6)
  let now = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    #|INSERT INTO attachments(
    #|  id, process_id, item_id, filename, stored_name, mime, size,
    #|  uploaded_by, uploaded_by_name, created_at
    #|) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
    ,
  ) catch {
    e => raise @plugin_kit.Internal("insert attachment prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(process_id)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(item_id)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(filename)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(stored_name)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(mime)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Integer(size.to_int64())) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Integer(user.userid.to_int64())) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(user.nickname)) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Text(now)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert attachment failed: \{@debug.to_string(e)}")
  }
  let tl_id = "tl_" + @plugin_kit.random_hex(6)
  self.add_timeline_event(
    tl_id,
    process_id,
    "attachment_uploaded",
    user.userid,
    user.nickname,
    "上传了证明/签收附件：\{filename}",
    "",
    now,
  )
  {
    id,
    process_id,
    item_id,
    filename,
    stored_name,
    mime,
    size,
    uploaded_by: user.userid,
    uploaded_by_name: user.nickname,
    created_at: now,
  }
}

///|
pub fn Store::delete_attachment(
  self : Store,
  attachment_id : String,
) -> ProcessAttachment? raise @plugin_kit.ApiFail {
  let existing = match self.get_attachment(attachment_id) {
    Some(a) => a
    None => return None
  }
  let stmt = self.conn.prepare("DELETE FROM attachments WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete attachment prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(attachment_id)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  Some(existing)
}

///|
pub fn Store::list_timeline(
  self : Store,
  process_id : String,
) -> Array[TimelineEvent] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|SELECT id, process_id, event_type, actor_id, actor_name, summary, detail, created_at
    #|FROM timeline_events
    #|WHERE process_id = ?1
    #|ORDER BY created_at DESC, id DESC
    ,
  ) catch {
    e => raise @plugin_kit.Internal("list timeline prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(process_id)) catch { _ => () }
  let out : Array[TimelineEvent] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      process_id: col_str(stmt, 1),
      event_type: col_str(stmt, 2),
      actor_id: col_i32(stmt, 3),
      actor_name: col_str(stmt, 4),
      summary: col_str(stmt, 5),
      detail: col_str(stmt, 6),
      created_at: col_str(stmt, 7),
    })
  }
  out
}

///|
fn compute_metrics(
  process_type : String,
  status : String,
  probation_end_date : String,
  probation_decision : String,
  items : Array[ProcessItem],
  today : String,
) -> ProcessMetrics {
  let total = items.length()
  let mut completed : Int32 = 0
  let mut mandatory_total : Int32 = 0
  let mut mandatory_completed : Int32 = 0
  let mut overdue : Int32 = 0

  for it in items {
    if it.status == "completed" {
      completed += 1
    } else if it.is_overdue {
      overdue += 1
    }
    if it.mandatory {
      mandatory_total += 1
      if it.status == "completed" {
        mandatory_completed += 1
      }
    }
  }
  let pct : Int32 = if total == 0 {
    if status == "completed" {
      100
    } else {
      0
    }
  } else {
    (completed * 100) / total
  }
  let days_until_probation : Int32? = if process_type == "onboarding" &&
    probation_end_date != "" {
    diff_days_iso(today, probation_end_date)
  } else {
    None
  }
  let finalized = status == "completed" ||
    status == "cancelled" ||
    probation_decision == "regular" ||
    probation_decision == "early" ||
    probation_decision == "terminated"
  let probation_due_soon = match days_until_probation {
    Some(d) => !finalized && d <= PROBATION_SOON_DAYS
    None => false
  }
  {
    total_items: total,
    completed_items: completed,
    mandatory_total,
    mandatory_completed,
    overdue_items: overdue,
    progress_pct: pct,
    days_until_probation,
    probation_due_soon,
  }
}

///|
fn Store::read_process_row(
  self : Store,
  stmt : @sqlite3.Statement,
  today : String,
) -> (EmployeeProcess, Array[ProcessItem]) raise @plugin_kit.ApiFail {
  let pid = col_str(stmt, 0)
  let process_type = col_str(stmt, 1)
  let status = col_str(stmt, 2)
  let probation_end_date = col_str(stmt, 11)
  let items = self.list_process_items(pid, today~)
  let prob = self.get_probation_review(pid)
  let prob_decision = match prob {
    Some(p) => p.decision
    None => "pending"
  }
  let metrics = compute_metrics(
    process_type,
    status,
    probation_end_date,
    prob_decision,
    items,
    today,
  )
  let proc : EmployeeProcess = {
    id: pid,
    process_type,
    status,
    employee_user_id: col_i32(stmt, 3),
    employee_name: col_str(stmt, 4),
    employee_avatar: col_str(stmt, 5),
    job_title: col_str(stmt, 6),
    department_name: col_str(stmt, 7),
    template_id: col_str(stmt, 8),
    template_name: col_str(stmt, 9),
    start_date: col_str(stmt, 10),
    probation_end_date,
    manager_id: col_i32(stmt, 12),
    manager_name: col_str(stmt, 13),
    manager_avatar: col_str(stmt, 14),
    mentor_id: col_i32(stmt, 15),
    mentor_name: col_str(stmt, 16),
    mentor_avatar: col_str(stmt, 17),
    hr_id: col_i32(stmt, 18),
    hr_name: col_str(stmt, 19),
    hr_avatar: col_str(stmt, 20),
    it_id: col_i32(stmt, 21),
    it_name: col_str(stmt, 22),
    it_avatar: col_str(stmt, 23),
    notify_group_id: col_i32(stmt, 24),
    notify_group_name: col_str(stmt, 25),
    leave_reason: col_str(stmt, 26),
    dootask_pending_tasks: col_i32(stmt, 27),
    dootask_project_id: col_i32(stmt, 28),
    notes: col_str(stmt, 29),
    completed_at: col_str(stmt, 30),
    created_by: col_i32(stmt, 31),
    created_at: col_str(stmt, 32),
    updated_at: col_str(stmt, 33),
    metrics,
    probation_decision: prob_decision,
  }
  (proc, items)
}

///|
const PROCESS_SELECT_COLS : String = "id, process_type, status, employee_user_id, employee_name, employee_avatar, job_title, department_name, template_id, template_name, start_date, probation_end_date, manager_id, manager_name, manager_avatar, mentor_id, mentor_name, mentor_avatar, hr_id, hr_name, hr_avatar, it_id, it_name, it_avatar, notify_group_id, notify_group_name, leave_reason, dootask_pending_tasks, dootask_project_id, notes, completed_at, created_by, created_at, updated_at"

///|
pub fn Store::list_all_processes_raw(
  self : Store,
  today~ : String = "",
) -> Array[(EmployeeProcess, Array[ProcessItem])] raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let stmt = self.conn.prepare(
    "SELECT \{PROCESS_SELECT_COLS} FROM processes ORDER BY CASE status WHEN 'probation_review' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END, updated_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list processes prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[(EmployeeProcess, Array[ProcessItem])] = []
  while (stmt.step() catch { _ => false }) {
    out.push(self.read_process_row(stmt, t))
  }
  out
}

///|
pub fn Store::list_processes_for_user(
  self : Store,
  user : AuthUser,
  process_type~ : String = "",
  status~ : String = "",
  department~ : String = "",
  keyword~ : String = "",
  probation_soon~ : Bool = false,
  mine_only~ : Bool = false,
  today~ : String = "",
) -> Array[EmployeeProcess] raise @plugin_kit.ApiFail {
  let all = self.list_all_processes_raw(today~)
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[EmployeeProcess] = []
  for pair in all {
    let (proc, items) = pair
    let assignees = items.map(i => i.assignee_id)
    if !can_access_process(user, proc, assignees) {
      continue
    }
    if mine_only {
      let involved = proc.employee_user_id == user.userid ||
        proc.manager_id == user.userid ||
        proc.mentor_id == user.userid ||
        proc.hr_id == user.userid ||
        proc.it_id == user.userid ||
        assignees.contains(user.userid)
      if !involved {
        continue
      }
    }
    if process_type != "" && process_type != "all" && proc.process_type != process_type {
      continue
    }
    if status != "" && status != "all" && proc.status != status {
      continue
    }
    if department != "" && department != "all" && proc.department_name != department {
      continue
    }
    if probation_soon && !proc.metrics.probation_due_soon {
      continue
    }
    if kw != "" {
      let hay = "\{proc.employee_name} \{proc.job_title} \{proc.department_name} \{proc.template_name} \{proc.manager_name}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push(proc)
  }
  out
}

///|
pub fn Store::get_process_detail(
  self : Store,
  id : String,
  today~ : String = "",
) -> ProcessDetail? raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let stmt = self.conn.prepare(
    "SELECT \{PROCESS_SELECT_COLS} FROM processes WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get process prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  let (proc, items) = self.read_process_row(stmt, t)
  let probation = self.get_probation_review(id)
  let attachments = self.list_attachments(id)
  let timeline = self.list_timeline(id)
  Some({ process: proc, items, probation, attachments, timeline })
}

///|
/// Get the active onboarding process for a specific employee (`employee_user_id`).
/// Falls back to first onboarding process if admin previews with no personal onboarding.
pub fn Store::get_my_onboarding_detail(
  self : Store,
  user : AuthUser,
  today~ : String = "",
) -> ProcessDetail? raise @plugin_kit.ApiFail {
  let all = self.list_all_processes_raw(today~)
  // First priority: process where employee_user_id == user.userid and type == onboarding
  for pair in all {
    let (p, _) = pair
    if p.process_type == "onboarding" && p.employee_user_id == user.userid {
      return self.get_process_detail(p.id, today~)
    }
  }
  // Second priority: if employee_name matches nickname
  for pair in all {
    let (p, _) = pair
    if p.process_type == "onboarding" &&
      user.nickname != "" &&
      p.employee_name == user.nickname {
      return self.get_process_detail(p.id, today~)
    }
  }
  None
}

///|
/// Instantiate a new onboarding or offboarding process from a template,
/// computing exact `due_date = add_days_iso(start_date, item.due_offset_days)` for every checklist item.
pub async fn Store::create_process(
  self : Store,
  body : Map[String, Json],
  creator : AuthUser,
  dootask_pending_tasks~ : Int32 = 0,
  today~ : String = "",
) -> ProcessDetail raise @plugin_kit.ApiFail {
  let process_type = json_str(body, "processType", "onboarding")
  if !valid_process_type(process_type) {
    raise @plugin_kit.BadRequest(
      "INVALID_PROCESS_TYPE",
      "流程类型必须为 onboarding 或 offboarding",
    )
  }
  let employee_name = json_str(body, "employeeName", "")
  if employee_name == "" {
    raise @plugin_kit.BadRequest("INVALID_EMPLOYEE", "请填写或选择员工姓名")
  }
  let start_date = json_str(
    body,
    "startDate",
    if today == "" { today_iso_date() } else { today },
  )
  if parse_ymd(start_date) is None {
    raise @plugin_kit.BadRequest(
      "INVALID_DATE",
      "日期格式必须为 YYYY-MM-DD",
    )
  }
  let probation_end_date = if process_type == "onboarding" {
    let raw_prob = json_str(body, "probationEndDate", "")
    if raw_prob != "" {
      if parse_ymd(raw_prob) is None {
        raise @plugin_kit.BadRequest(
          "INVALID_PROBATION_DATE",
          "试用期截止日期格式必须为 YYYY-MM-DD",
        )
      }
      raw_prob
    } else {
      add_days_iso(start_date, 90)
    }
  } else {
    ""
  }

  let employee_user_id = json_int(body, "employeeUserId", 0)
  let employee_avatar = json_str(body, "employeeAvatar", "")
  let job_title = json_str(body, "jobTitle", "")
  let department_name = json_str(body, "departmentName", "")
  let manager_id = json_int(body, "managerId", 0)
  let manager_name = json_str(body, "managerName", "")
  let manager_avatar = json_str(body, "managerAvatar", "")
  let mentor_id = json_int(body, "mentorId", 0)
  let mentor_name = json_str(body, "mentorName", "")
  let mentor_avatar = json_str(body, "mentorAvatar", "")
  let hr_id = json_int(body, "hrId", creator.userid)
  let hr_name = json_str(body, "hrName", creator.nickname)
  let hr_avatar = json_str(body, "hrAvatar", creator.avatar)
  let it_id = json_int(body, "itId", 0)
  let it_name = json_str(body, "itName", "")
  let it_avatar = json_str(body, "itAvatar", "")
  let notify_group_id = json_int(body, "notifyGroupId", 0)
  let notify_group_name = json_str(body, "notifyGroupName", "")
  let leave_reason = json_str(body, "leaveReason", "")
  let dootask_project_id = json_int(body, "dootaskProjectId", 0)
  let notes = json_str(body, "notes", "")

  let req_tpl_id = json_str(body, "templateId", "")
  let chosen_tpl : ProcessTemplate? = if req_tpl_id != "" {
    self.get_template(req_tpl_id)
  } else {
    let tpls = self.list_templates(process_type~)
    if tpls.is_empty() {
      None
    } else {
      Some(tpls[0])
    }
  }

  let (template_id, template_name, tpl_items) = match chosen_tpl {
    Some(t) => (t.id, t.name, t.items)
    None => ("", "", [])
  }

  let proc_id = "proc_" + @plugin_kit.random_hex(6)
  let now = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    #|INSERT INTO processes(
    #|  id, process_type, status, employee_user_id, employee_name, employee_avatar,
    #|  job_title, department_name, template_id, template_name,
    #|  start_date, probation_end_date,
    #|  manager_id, manager_name, manager_avatar,
    #|  mentor_id, mentor_name, mentor_avatar,
    #|  hr_id, hr_name, hr_avatar,
    #|  it_id, it_name, it_avatar,
    #|  notify_group_id, notify_group_name,
    #|  leave_reason, dootask_pending_tasks, dootask_project_id,
    #|  notes, completed_at, created_by, created_at, updated_at
    #|) VALUES (
    #|  ?1, ?2, 'in_progress', ?3, ?4, ?5,
    #|  ?6, ?7, ?8, ?9,
    #|  ?10, ?11,
    #|  ?12, ?13, ?14,
    #|  ?15, ?16, ?17,
    #|  ?18, ?19, ?20,
    #|  ?21, ?22, ?23,
    #|  ?24, ?25,
    #|  ?26, ?27, ?28,
    #|  ?29, '', ?30, ?31, ?31
    #|)
    ,
  ) catch {
    e => raise @plugin_kit.Internal("create process prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(proc_id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(process_type)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Integer(employee_user_id.to_int64())) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(employee_name)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(employee_avatar)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(job_title)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Text(department_name)) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Text(template_id)) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(template_name)) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Text(start_date)) catch { _ => () }
  stmt.bind(index=11, @sqlite3.Text(probation_end_date)) catch { _ => () }
  stmt.bind(index=12, @sqlite3.Integer(manager_id.to_int64())) catch { _ => () }
  stmt.bind(index=13, @sqlite3.Text(manager_name)) catch { _ => () }
  stmt.bind(index=14, @sqlite3.Text(manager_avatar)) catch { _ => () }
  stmt.bind(index=15, @sqlite3.Integer(mentor_id.to_int64())) catch { _ => () }
  stmt.bind(index=16, @sqlite3.Text(mentor_name)) catch { _ => () }
  stmt.bind(index=17, @sqlite3.Text(mentor_avatar)) catch { _ => () }
  stmt.bind(index=18, @sqlite3.Integer(hr_id.to_int64())) catch { _ => () }
  stmt.bind(index=19, @sqlite3.Text(hr_name)) catch { _ => () }
  stmt.bind(index=20, @sqlite3.Text(hr_avatar)) catch { _ => () }
  stmt.bind(index=21, @sqlite3.Integer(it_id.to_int64())) catch { _ => () }
  stmt.bind(index=22, @sqlite3.Text(it_name)) catch { _ => () }
  stmt.bind(index=23, @sqlite3.Text(it_avatar)) catch { _ => () }
  stmt.bind(index=24, @sqlite3.Integer(notify_group_id.to_int64())) catch { _ => () }
  stmt.bind(index=25, @sqlite3.Text(notify_group_name)) catch { _ => () }
  stmt.bind(index=26, @sqlite3.Text(leave_reason)) catch { _ => () }
  stmt.bind(index=27, @sqlite3.Integer(dootask_pending_tasks.to_int64())) catch { _ => () }
  stmt.bind(index=28, @sqlite3.Integer(dootask_project_id.to_int64())) catch { _ => () }
  stmt.bind(index=29, @sqlite3.Text(notes)) catch { _ => () }
  stmt.bind(index=30, @sqlite3.Integer(creator.userid.to_int64())) catch { _ => () }
  stmt.bind(index=31, @sqlite3.Text(now)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create process step failed: \{@debug.to_string(e)}")
  }

  for ti in tpl_items {
    let item_id = "pi_" + @plugin_kit.random_hex(6)
    let due_date = add_days_iso(start_date, ti.due_offset_days)
    let (aid, aname, aavatar) = map_role_assignee(
      ti.owner_role,
      employee_user_id,
      employee_name,
      employee_avatar,
      manager_id,
      manager_name,
      manager_avatar,
      mentor_id,
      mentor_name,
      mentor_avatar,
      hr_id,
      hr_name,
      hr_avatar,
      it_id,
      it_name,
      it_avatar,
    )
    self.insert_process_item_raw({
      id: item_id,
      process_id: proc_id,
      stage: ti.stage,
      title: ti.title,
      description: ti.description,
      owner_role: ti.owner_role,
      assignee_id: aid,
      assignee_name: aname,
      assignee_avatar: aavatar,
      mandatory: ti.mandatory,
      due_date,
      resource_url: ti.resource_url,
      resource_label: ti.resource_label,
      status: "pending",
      completed_by: 0,
      completed_by_name: "",
      completed_at: "",
      signoff_note: "",
      dootask_task_id: 0,
      dootask_project_id: 0,
      sort_order: ti.sort_order,
      is_overdue: false,
    })
  }

  if process_type == "onboarding" {
    let prob_id = "prob_" + @plugin_kit.random_hex(6)
    self.ensure_probation_review_row(prob_id, proc_id, now)
  }

  let tl_id = "tl_" + @plugin_kit.random_hex(6)
  let action_label = if process_type == "offboarding" {
    "发起了离职交接与安全回收流程"
  } else {
    "发起了新员工入职流程"
  }
  let detail_text = if process_type == "offboarding" {
    "最后工作日 \{start_date}；模板：\{template_name}；检测到工作区未完结任务 \{dootask_pending_tasks} 项"
  } else {
    "入职日期 \{start_date}；试用期截止 \{probation_end_date}；模板：\{template_name}"
  }
  self.add_timeline_event(
    tl_id,
    proc_id,
    "created",
    creator.userid,
    creator.nickname,
    action_label,
    detail_text,
    now,
  )

  match self.get_process_detail(proc_id, today~) {
    Some(d) => d
    None => raise @plugin_kit.Internal("created process not found")
  }
}

///|
pub async fn Store::update_process(
  self : Store,
  id : String,
  body : Map[String, Json],
  actor : AuthUser,
  today~ : String = "",
) -> ProcessDetail? raise @plugin_kit.ApiFail {
  let existing = match self.get_process_detail(id, today~) {
    Some(d) => d.process
    None => return None
  }
  let status = match json_opt_str(body, "status") {
    Some(s) if s != "" => {
      if !valid_process_status(s) {
        raise @plugin_kit.BadRequest("INVALID_STATUS", "无效的流程状态: \{s}")
      }
      s
    }
    _ => existing.status
  }
  let employee_user_id = if body.contains("employeeUserId") {
    json_int(body, "employeeUserId", existing.employee_user_id)
  } else {
    existing.employee_user_id
  }
  let employee_name = match json_opt_str(body, "employeeName") {
    Some(s) if s != "" => s
    _ => existing.employee_name
  }
  let job_title = match json_opt_str(body, "jobTitle") {
    Some(s) => s
    None => existing.job_title
  }
  let department_name = match json_opt_str(body, "departmentName") {
    Some(s) => s
    None => existing.department_name
  }
  let start_date = match json_opt_str(body, "startDate") {
    Some(s) if s != "" => {
      if parse_ymd(s) is None {
        raise @plugin_kit.BadRequest("INVALID_DATE", "日期格式必须为 YYYY-MM-DD")
      }
      s
    }
    _ => existing.start_date
  }
  let probation_end_date = match json_opt_str(body, "probationEndDate") {
    Some(s) => {
      if s != "" && parse_ymd(s) is None {
        raise @plugin_kit.BadRequest("INVALID_DATE", "试用期截止日期格式必须为 YYYY-MM-DD")
      }
      s
    }
    None => existing.probation_end_date
  }
  let manager_id = if body.contains("managerId") {
    json_int(body, "managerId", existing.manager_id)
  } else {
    existing.manager_id
  }
  let manager_name = match json_opt_str(body, "managerName") {
    Some(s) => s
    None => existing.manager_name
  }
  let mentor_id = if body.contains("mentorId") {
    json_int(body, "mentorId", existing.mentor_id)
  } else {
    existing.mentor_id
  }
  let mentor_name = match json_opt_str(body, "mentorName") {
    Some(s) => s
    None => existing.mentor_name
  }
  let hr_id = if body.contains("hrId") {
    json_int(body, "hrId", existing.hr_id)
  } else {
    existing.hr_id
  }
  let hr_name = match json_opt_str(body, "hrName") {
    Some(s) => s
    None => existing.hr_name
  }
  let it_id = if body.contains("itId") {
    json_int(body, "itId", existing.it_id)
  } else {
    existing.it_id
  }
  let it_name = match json_opt_str(body, "itName") {
    Some(s) => s
    None => existing.it_name
  }
  let notify_group_id = if body.contains("notifyGroupId") {
    json_int(body, "notifyGroupId", existing.notify_group_id)
  } else {
    existing.notify_group_id
  }
  let notify_group_name = match json_opt_str(body, "notifyGroupName") {
    Some(s) => s
    None => existing.notify_group_name
  }
  let dootask_project_id = if body.contains("dootaskProjectId") {
    json_int(body, "dootaskProjectId", existing.dootask_project_id)
  } else {
    existing.dootask_project_id
  }
  let notes = match json_opt_str(body, "notes") {
    Some(s) => s
    None => existing.notes
  }
  let now = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    #|UPDATE processes SET
    #|  status = ?1, employee_user_id = ?2, employee_name = ?3,
    #|  job_title = ?4, department_name = ?5, start_date = ?6, probation_end_date = ?7,
    #|  manager_id = ?8, manager_name = ?9, mentor_id = ?10, mentor_name = ?11,
    #|  hr_id = ?12, hr_name = ?13, it_id = ?14, it_name = ?15,
    #|  notify_group_id = ?16, notify_group_name = ?17,
    #|  dootask_project_id = ?18, notes = ?19, updated_at = ?20
    #|WHERE id = ?21
    ,
  ) catch {
    e => raise @plugin_kit.Internal("update process prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(status)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Integer(employee_user_id.to_int64())) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(employee_name)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(job_title)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(department_name)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(start_date)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Text(probation_end_date)) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Integer(manager_id.to_int64())) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(manager_name)) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Integer(mentor_id.to_int64())) catch { _ => () }
  stmt.bind(index=11, @sqlite3.Text(mentor_name)) catch { _ => () }
  stmt.bind(index=12, @sqlite3.Integer(hr_id.to_int64())) catch { _ => () }
  stmt.bind(index=13, @sqlite3.Text(hr_name)) catch { _ => () }
  stmt.bind(index=14, @sqlite3.Integer(it_id.to_int64())) catch { _ => () }
  stmt.bind(index=15, @sqlite3.Text(it_name)) catch { _ => () }
  stmt.bind(index=16, @sqlite3.Integer(notify_group_id.to_int64())) catch { _ => () }
  stmt.bind(index=17, @sqlite3.Text(notify_group_name)) catch { _ => () }
  stmt.bind(index=18, @sqlite3.Integer(dootask_project_id.to_int64())) catch { _ => () }
  stmt.bind(index=19, @sqlite3.Text(notes)) catch { _ => () }
  stmt.bind(index=20, @sqlite3.Text(now)) catch { _ => () }
  stmt.bind(index=21, @sqlite3.Text(id)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update process step failed: \{@debug.to_string(e)}")
  }

  let tl_id = "tl_" + @plugin_kit.random_hex(6)
  self.add_timeline_event(
    tl_id,
    id,
    "updated",
    actor.userid,
    actor.nickname,
    "更新了流程档案信息",
    if probation_end_date != existing.probation_end_date {
      "试用期截止日调整为 \{probation_end_date}"
    } else {
      ""
    },
    now,
  )
  self.get_process_detail(id, today~)
}

///|
pub fn Store::delete_process(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  if self.get_process_detail(id) is None {
    return false
  }
  let stmt = self.conn.prepare("DELETE FROM processes WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete process prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  true
}

///|
/// Return all mandatory checklist items that are still not completed for a process.
pub fn Store::list_pending_mandatory_items(
  self : Store,
  process_id : String,
  today~ : String = "",
) -> Array[ProcessItem] raise @plugin_kit.ApiFail {
  let items = self.list_process_items(process_id, today~)
  let pending : Array[ProcessItem] = []
  for it in items {
    if it.mandatory && it.status != "completed" {
      pending.push(it)
    }
  }
  pending
}

///|
/// Finalize / complete a process. Enforces mandatory item gate:
/// returns `Err(pending_items)` if any mandatory item is not completed.
pub async fn Store::complete_process(
  self : Store,
  process_id : String,
  actor : AuthUser,
  note~ : String = "",
  today~ : String = "",
) -> Result[ProcessDetail, Array[ProcessItem]] raise @plugin_kit.ApiFail {
  let detail = match self.get_process_detail(process_id, today~) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("流程档案不存在")
  }
  let pending_mandatory = self.list_pending_mandatory_items(process_id, today~)
  if !pending_mandatory.is_empty() {
    return Err(pending_mandatory)
  }
  let now = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "UPDATE processes SET status = 'completed', completed_at = ?1, updated_at = ?1 WHERE id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("complete process prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(now)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(process_id)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("complete process step failed: \{@debug.to_string(e)}")
  }
  let tl_id = "tl_" + @plugin_kit.random_hex(6)
  let summary = if detail.process.process_type == "offboarding" {
    "全部强制交接与安全回收项已签收，正式办结离职归档"
  } else {
    "入职流程全部完成并归档"
  }
  self.add_timeline_event(
    tl_id,
    process_id,
    "completed",
    actor.userid,
    actor.nickname,
    summary,
    note,
    now,
  )
  match self.get_process_detail(process_id, today~) {
    Some(updated) => Ok(updated)
    None => raise @plugin_kit.Internal("completed process missing")
  }
}

///|
pub async fn Store::add_process_item(
  self : Store,
  process_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  today~ : String = "",
) -> ProcessItem raise @plugin_kit.ApiFail {
  let detail = match self.get_process_detail(process_id, today~) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("流程档案不存在")
  }
  let title = json_str(body, "title", "")
  if title == "" {
    raise @plugin_kit.BadRequest("INVALID_TITLE", "清单项标题不能为空")
  }
  let default_stage = if detail.process.process_type == "offboarding" {
    "work_handover"
  } else {
    "week_1"
  }
  let stage = json_str(body, "stage", default_stage)
  if !valid_stage(detail.process.process_type, stage) {
    raise @plugin_kit.BadRequest("INVALID_STAGE", "阶段 '\{stage}' 不合法")
  }
  let owner_role = json_str(body, "ownerRole", "hr")
  if !valid_owner_role(owner_role) {
    raise @plugin_kit.BadRequest("INVALID_ROLE", "负责角色 '\{owner_role}' 不合法")
  }
  let due_date = json_str(body, "dueDate", detail.process.start_date)
  if parse_ymd(due_date) is None {
    raise @plugin_kit.BadRequest("INVALID_DATE", "截止日期格式必须为 YYYY-MM-DD")
  }
  let (def_aid, def_aname, def_aavatar) = map_role_assignee(
    owner_role,
    detail.process.employee_user_id,
    detail.process.employee_name,
    detail.process.employee_avatar,
    detail.process.manager_id,
    detail.process.manager_name,
    detail.process.manager_avatar,
    detail.process.mentor_id,
    detail.process.mentor_name,
    detail.process.mentor_avatar,
    detail.process.hr_id,
    detail.process.hr_name,
    detail.process.hr_avatar,
    detail.process.it_id,
    detail.process.it_name,
    detail.process.it_avatar,
  )
  let assignee_id = json_int(body, "assigneeId", def_aid)
  let assignee_name = json_str(body, "assigneeName", def_aname)
  let assignee_avatar = json_str(body, "assigneeAvatar", def_aavatar)
  let id = "pi_" + @plugin_kit.random_hex(6)
  let t = if today == "" { today_iso_date() } else { today }
  let item : ProcessItem = {
    id,
    process_id,
    stage,
    title,
    description: json_str(body, "description", ""),
    owner_role,
    assignee_id,
    assignee_name,
    assignee_avatar,
    mandatory: json_bool(body, "mandatory", false),
    due_date,
    resource_url: json_str(body, "resourceUrl", ""),
    resource_label: json_str(body, "resourceLabel", ""),
    status: "pending",
    completed_by: 0,
    completed_by_name: "",
    completed_at: "",
    signoff_note: "",
    dootask_task_id: 0,
    dootask_project_id: 0,
    sort_order: (detail.items.length() + 1).to_int(),
    is_overdue: due_date < t,
  }
  self.insert_process_item_raw(item)
  let now = @plugin_kit.now_iso()
  let tl_id = "tl_" + @plugin_kit.random_hex(6)
  self.add_timeline_event(
    tl_id,
    process_id,
    "item_added",
    actor.userid,
    actor.nickname,
    "新增清单项：\{title}",
    "阶段：\{stage_label_zh(stage)} · 截止：\{due_date}",
    now,
  )
  item
}

///|
pub async fn Store::update_process_item(
  self : Store,
  item_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  today~ : String = "",
) -> ProcessItem? raise @plugin_kit.ApiFail {
  let existing = match self.get_process_item(item_id, today~) {
    Some(i) => i
    None => return None
  }
  let now = @plugin_kit.now_iso()
  let next_status = match json_opt_str(body, "status") {
    Some(s) if s == "pending" || s == "completed" => s
    Some(s) => raise @plugin_kit.BadRequest("INVALID_STATUS", "无效的清单状态: \{s}")
    None => existing.status
  }
  let signoff_note = match json_opt_str(body, "signoffNote") {
    Some(s) => s
    None => existing.signoff_note
  }
  let due_date = match json_opt_str(body, "dueDate") {
    Some(s) if s != "" => {
      if parse_ymd(s) is None {
        raise @plugin_kit.BadRequest("INVALID_DATE", "截止日期格式必须为 YYYY-MM-DD")
      }
      s
    }
    _ => existing.due_date
  }
  let assignee_id = if body.contains("assigneeId") {
    json_int(body, "assigneeId", existing.assignee_id)
  } else {
    existing.assignee_id
  }
  let assignee_name = match json_opt_str(body, "assigneeName") {
    Some(s) => s
    None => existing.assignee_name
  }
  let assignee_avatar = match json_opt_str(body, "assigneeAvatar") {
    Some(s) => s
    None => existing.assignee_avatar
  }
  let mandatory = if body.contains("mandatory") {
    json_bool(body, "mandatory", existing.mandatory)
  } else {
    existing.mandatory
  }
  let (completed_by, completed_by_name, completed_at) = if next_status == "completed" {
    if existing.status == "completed" {
      (existing.completed_by, existing.completed_by_name, existing.completed_at)
    } else {
      (actor.userid, actor.nickname, now)
    }
  } else {
    (0, "", "")
  }

  let stmt = self.conn.prepare(
    #|UPDATE process_items SET
    #|  status = ?1, completed_by = ?2, completed_by_name = ?3, completed_at = ?4,
    #|  signoff_note = ?5, due_date = ?6,
    #|  assignee_id = ?7, assignee_name = ?8, assignee_avatar = ?9, mandatory = ?10
    #|WHERE id = ?11
    ,
  ) catch {
    e => raise @plugin_kit.Internal("update process_item prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(next_status)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Integer(completed_by.to_int64())) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(completed_by_name)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(completed_at)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(signoff_note)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(due_date)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Integer(assignee_id.to_int64())) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Text(assignee_name)) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(assignee_avatar)) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Integer(bool_i64(mandatory))) catch { _ => () }
  stmt.bind(index=11, @sqlite3.Text(item_id)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update process_item step failed: \{@debug.to_string(e)}")
  }

  let touch = self.conn.prepare(
    "UPDATE processes SET updated_at = ?1 WHERE id = ?2",
  ) catch {
    _ => return self.get_process_item(item_id, today~)
  }
  defer (touch.finalize() catch { _ => () })
  touch.bind(index=1, @sqlite3.Text(now)) catch { _ => () }
  touch.bind(index=2, @sqlite3.Text(existing.process_id)) catch { _ => () }
  let _ = touch.step() catch { _ => false }

  if next_status != existing.status {
    let tl_id = "tl_" + @plugin_kit.random_hex(6)
    let summary = if next_status == "completed" {
      "签收完成了清单项：\{existing.title}"
    } else {
      "重新打开了清单项：\{existing.title}"
    }
    self.add_timeline_event(
      tl_id,
      existing.process_id,
      if next_status == "completed" { "item_completed" } else { "item_reopened" },
      actor.userid,
      actor.nickname,
      summary,
      signoff_note,
      now,
    )
  }

  self.get_process_item(item_id, today~)
}

///|
pub fn Store::bind_item_dootask_task(
  self : Store,
  item_id : String,
  project_id : Int32,
  task_id : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE process_items SET dootask_project_id = ?1, dootask_task_id = ?2 WHERE id = ?3",
  ) catch {
    e => raise @plugin_kit.Internal("bind task prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Integer(project_id.to_int64())) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Integer(task_id.to_int64())) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(item_id)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::delete_process_item(
  self : Store,
  item_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  if self.get_process_item(item_id) is None {
    return false
  }
  let stmt = self.conn.prepare("DELETE FROM process_items WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete process_item prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(item_id)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  true
}

///|
/// Upsert probation review (employee self-review, mentor comment, manager 3-dimension scores & final decision).
/// Enforces role permissions per section and transitions process status cleanly.
pub async fn Store::save_probation_review(
  self : Store,
  process_id : String,
  body : Map[String, Json],
  actor : AuthUser,
  today~ : String = "",
) -> ProcessDetail raise @plugin_kit.ApiFail {
  let detail = match self.get_process_detail(process_id, today~) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("流程档案不存在")
  }
  let proc = detail.process
  if proc.process_type != "onboarding" {
    raise @plugin_kit.BadRequest(
      "NOT_ONBOARDING",
      "仅入职流程支持试用期转正评估",
    )
  }
  let now = @plugin_kit.now_iso()
  let existing = match self.get_probation_review(process_id) {
    Some(r) => r
    None => {
      let rid = "prob_" + @plugin_kit.random_hex(6)
      self.ensure_probation_review_row(rid, process_id, now)
      match self.get_probation_review(process_id) {
        Some(r) => r
        None => raise @plugin_kit.Internal("failed to create probation review")
      }
    }
  }

  let is_hr_or_mgr = actor.is_admin ||
    proc.hr_id == actor.userid ||
    proc.manager_id == actor.userid
  let is_mentor = actor.is_admin || proc.mentor_id == actor.userid
  let is_employee = actor.is_admin || proc.employee_user_id == actor.userid

  let has_self = body.contains("selfSummary") || body.contains("selfAchievements")
  let has_mentor = body.contains("mentorComment")
  let has_manager = body.contains("managerScorePerformance") ||
    body.contains("managerScoreCollaboration") ||
    body.contains("managerScoreCulture") ||
    body.contains("managerComment") ||
    body.contains("decision") ||
    body.contains("extendedToDate")

  if has_self && !is_employee && !is_hr_or_mgr {
    raise @plugin_kit.Forbidden("无权编辑员工自评内容")
  }
  if has_mentor && !is_mentor && !is_hr_or_mgr {
    raise @plugin_kit.Forbidden("仅导师或主管/HR 可填写导师评语")
  }
  if has_manager && !is_hr_or_mgr {
    raise @plugin_kit.Forbidden("仅直属主管或 HR 管理员可提交综合评分与转正结论")
  }

  let self_summary = match json_opt_str(body, "selfSummary") {
    Some(s) => s
    None => existing.self_summary
  }
  let self_achievements = match json_opt_str(body, "selfAchievements") {
    Some(s) => s
    None => existing.self_achievements
  }
  let self_submitted_at = if has_self && (self_summary != "" || self_achievements != "") {
    now
  } else {
    existing.self_submitted_at
  }

  let mentor_comment = match json_opt_str(body, "mentorComment") {
    Some(s) => s
    None => existing.mentor_comment
  }
  let (mentor_submitted_by, mentor_submitted_by_name, mentor_submitted_at) = if has_mentor &&
    mentor_comment != "" {
    (actor.userid, actor.nickname, now)
  } else {
    (
      existing.mentor_submitted_by,
      existing.mentor_submitted_by_name,
      existing.mentor_submitted_at,
    )
  }

  let score_perf = if body.contains("managerScorePerformance") {
    let v = json_int(body, "managerScorePerformance", 0)
    if v < 0 || v > 5 {
      raise @plugin_kit.BadRequest("INVALID_SCORE", "工作绩效评分必须在 1-5 之间")
    }
    v
  } else {
    existing.manager_score_performance
  }
  let score_collab = if body.contains("managerScoreCollaboration") {
    let v = json_int(body, "managerScoreCollaboration", 0)
    if v < 0 || v > 5 {
      raise @plugin_kit.BadRequest("INVALID_SCORE", "团队协作评分必须在 1-5 之间")
    }
    v
  } else {
    existing.manager_score_collaboration
  }
  let score_culture = if body.contains("managerScoreCulture") {
    let v = json_int(body, "managerScoreCulture", 0)
    if v < 0 || v > 5 {
      raise @plugin_kit.BadRequest("INVALID_SCORE", "文化认同评分必须在 1-5 之间")
    }
    v
  } else {
    existing.manager_score_culture
  }
  let avg_score = if score_perf > 0 && score_collab > 0 && score_culture > 0 {
    round1(
      (score_perf + score_collab + score_culture).to_double() / 3.0,
    )
  } else {
    existing.manager_avg_score
  }
  let manager_comment = match json_opt_str(body, "managerComment") {
    Some(s) => s
    None => existing.manager_comment
  }
  let decision = match json_opt_str(body, "decision") {
    Some(s) if s != "" => {
      if !valid_probation_decision(s) {
        raise @plugin_kit.BadRequest("INVALID_DECISION", "转正结论不合法: \{s}")
      }
      s
    }
    _ => existing.decision
  }
  let extended_to_date = match json_opt_str(body, "extendedToDate") {
    Some(s) => {
      if s != "" && parse_ymd(s) is None {
        raise @plugin_kit.BadRequest(
          "INVALID_EXTEND_DATE",
          "延长试用期截止日期格式必须为 YYYY-MM-DD",
        )
      }
      s
    }
    None => existing.extended_to_date
  }
  if decision == "extended" && extended_to_date == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_EXTEND_DATE",
      "选择延长试用期时必须填写新的试用期截止日期",
    )
  }

  let (approved_by, approved_by_name, approved_at) = if decision != "pending" &&
    has_manager {
    (actor.userid, actor.nickname, now)
  } else {
    (existing.approved_by, existing.approved_by_name, existing.approved_at)
  }

  let stmt = self.conn.prepare(
    #|UPDATE probation_reviews SET
    #|  self_summary = ?1, self_achievements = ?2, self_submitted_at = ?3,
    #|  mentor_comment = ?4, mentor_submitted_by = ?5, mentor_submitted_by_name = ?6, mentor_submitted_at = ?7,
    #|  manager_score_performance = ?8, manager_score_collaboration = ?9, manager_score_culture = ?10,
    #|  manager_avg_score = ?11, manager_comment = ?12, decision = ?13, extended_to_date = ?14,
    #|  approved_by = ?15, approved_by_name = ?16, approved_at = ?17, updated_at = ?18
    #|WHERE process_id = ?19
    ,
  ) catch {
    e => raise @plugin_kit.Internal("update probation prepare failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(self_summary)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(self_achievements)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(self_submitted_at)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(mentor_comment)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Integer(mentor_submitted_by.to_int64())) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(mentor_submitted_by_name)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Text(mentor_submitted_at)) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Integer(score_perf.to_int64())) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Integer(score_collab.to_int64())) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Integer(score_culture.to_int64())) catch { _ => () }
  stmt.bind(index=11, @sqlite3.Real(avg_score)) catch { _ => () }
  stmt.bind(index=12, @sqlite3.Text(manager_comment)) catch { _ => () }
  stmt.bind(index=13, @sqlite3.Text(decision)) catch { _ => () }
  stmt.bind(index=14, @sqlite3.Text(extended_to_date)) catch { _ => () }
  stmt.bind(index=15, @sqlite3.Integer(approved_by.to_int64())) catch { _ => () }
  stmt.bind(index=16, @sqlite3.Text(approved_by_name)) catch { _ => () }
  stmt.bind(index=17, @sqlite3.Text(approved_at)) catch { _ => () }
  stmt.bind(index=18, @sqlite3.Text(now)) catch { _ => () }
  stmt.bind(index=19, @sqlite3.Text(process_id)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update probation step failed: \{@debug.to_string(e)}")
  }

  // Update parent process status & probation_end_date accordingly
  let (next_proc_status, next_prob_end, next_completed_at) = match decision {
    "regular" | "early" | "terminated" =>
      ("completed", proc.probation_end_date, now)
    "extended" => ("probation_review", extended_to_date, "")
    _ =>
      if has_self || has_mentor {
        ("probation_review", proc.probation_end_date, proc.completed_at)
      } else {
        (proc.status, proc.probation_end_date, proc.completed_at)
      }
  }
  let up = self.conn.prepare(
    "UPDATE processes SET status = ?1, probation_end_date = ?2, completed_at = ?3, updated_at = ?4 WHERE id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("sync probation process prepare failed: \{@debug.to_string(e)}")
  }
  defer (up.finalize() catch { _ => () })
  up.bind(index=1, @sqlite3.Text(next_proc_status)) catch { _ => () }
  up.bind(index=2, @sqlite3.Text(next_prob_end)) catch { _ => () }
  up.bind(index=3, @sqlite3.Text(next_completed_at)) catch { _ => () }
  up.bind(index=4, @sqlite3.Text(now)) catch { _ => () }
  up.bind(index=5, @sqlite3.Text(process_id)) catch { _ => () }
  let _ = up.step() catch { _ => false }

  // Timeline record
  let tl_id = "tl_" + @plugin_kit.random_hex(6)
  if has_manager && decision != "pending" {
    let summary = "确认试用期转正评估结论：\{decision_label_zh(decision)}"
    let detail_msg = if decision == "extended" {
      "综合评分 \{avg_score}/5 · 试用期延长至 \{extended_to_date} · \{manager_comment}"
    } else {
      "综合评分 \{avg_score}/5（绩效 \{score_perf} / 协作 \{score_collab} / 文化 \{score_culture}）· \{manager_comment}"
    }
    self.add_timeline_event(
      tl_id,
      process_id,
      "probation_decided",
      actor.userid,
      actor.nickname,
      summary,
      detail_msg,
      now,
    )
  } else if has_mentor {
    self.add_timeline_event(
      tl_id,
      process_id,
      "probation_mentor",
      actor.userid,
      actor.nickname,
      "提交了导师转正评语",
      mentor_comment,
      now,
    )
  } else if has_self {
    self.add_timeline_event(
      tl_id,
      process_id,
      "probation_self",
      actor.userid,
      actor.nickname,
      "提交了员工试用期自评总结",
      self_summary,
      now,
    )
  }

  match self.get_process_detail(process_id, today~) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("updated probation process missing")
  }
}

///|
/// Dashboard KPIs & per-department on-time completion breakdown.
pub fn Store::get_dashboard_for_user(
  self : Store,
  user : AuthUser,
  today~ : String = "",
) -> DashboardSummary raise @plugin_kit.ApiFail {
  let t = if today == "" { today_iso_date() } else { today }
  let all = self.list_all_processes_raw(today=t)

  let mut active_onboarding : Int32 = 0
  let mut probation_due_soon : Int32 = 0
  let mut active_offboarding : Int32 = 0
  let mut overdue_items : Int32 = 0
  let mut completed_total : Int32 = 0
  let mut my_pending_items : Int32 = 0

  // Department aggregation maps
  let dept_order : Array[String] = []
  let dept_procs : Map[String, Int32] = Map([])
  let dept_total : Map[String, Int32] = Map([])
  let dept_comp : Map[String, Int32] = Map([])
  let dept_ontime : Map[String, Int32] = Map([])
  let dept_overdue : Map[String, Int32] = Map([])

  for pair in all {
    let (proc, items) = pair
    let assignees = items.map(i => i.assignee_id)
    if !can_access_process(user, proc, assignees) {
      continue
    }
    if proc.status == "completed" {
      completed_total += 1
    } else if proc.status != "cancelled" {
      if proc.process_type == "onboarding" {
        active_onboarding += 1
      } else {
        active_offboarding += 1
      }
      if proc.metrics.probation_due_soon {
        probation_due_soon += 1
      }
    }

    let dept = if proc.department_name.trim().to_owned() == "" {
      "未分配部门"
    } else {
      proc.department_name.trim().to_owned()
    }
    if !dept_procs.contains(dept) {
      dept_order.push(dept)
      dept_procs[dept] = 0
      dept_total[dept] = 0
      dept_comp[dept] = 0
      dept_ontime[dept] = 0
      dept_overdue[dept] = 0
    }
    dept_procs[dept] = dept_procs.get(dept).unwrap_or(0) + 1

    for it in items {
      dept_total[dept] = dept_total.get(dept).unwrap_or(0) + 1
      if it.status == "completed" {
        dept_comp[dept] = dept_comp.get(dept).unwrap_or(0) + 1
        let done_day = if it.completed_at.length() >= 10 {
          it.completed_at[:10].to_owned()
        } else {
          t
        }
        if it.due_date == "" || done_day <= it.due_date {
          dept_ontime[dept] = dept_ontime.get(dept).unwrap_or(0) + 1
        }
      } else {
        if proc.status != "completed" && proc.status != "cancelled" {
          if it.is_overdue {
            overdue_items += 1
            dept_overdue[dept] = dept_overdue.get(dept).unwrap_or(0) + 1
          }
          if user.userid > 0 && it.assignee_id == user.userid {
            my_pending_items += 1
          }
        }
      }
    }
  }

  let dept_stats : Array[DepartmentCompletionStat] = []
  for dept in dept_order {
    let total = dept_total.get(dept).unwrap_or(0)
    let on_time = dept_ontime.get(dept).unwrap_or(0)
    let rate : Int32 = if total == 0 { 100 } else { (on_time * 100) / total }
    dept_stats.push({
      department_name: dept,
      process_count: dept_procs.get(dept).unwrap_or(0),
      total_items: total,
      completed_items: dept_comp.get(dept).unwrap_or(0),
      on_time_items: on_time,
      overdue_items: dept_overdue.get(dept).unwrap_or(0),
      on_time_rate_pct: rate,
    })
  }

  {
    active_onboarding,
    probation_due_soon,
    active_offboarding,
    overdue_items,
    completed_total,
    my_pending_items,
    department_stats: dept_stats,
  }
}

///|
/// Calculate menu badge count for a user:
/// user's pending onboarding/offboarding checklist items + probation due soon count (for HR/managers/admins).
pub fn Store::count_user_badge(
  self : Store,
  userid : Int32,
  is_admin : Bool,
  today~ : String = "",
) -> Int32 raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return 0
  }
  let t = if today == "" { today_iso_date() } else { today }
  let all = self.list_all_processes_raw(today=t)
  let mut count : Int32 = 0
  for pair in all {
    let (proc, items) = pair
    if proc.status == "completed" || proc.status == "cancelled" {
      continue
    }
    for it in items {
      if it.status != "completed" && it.assignee_id == userid {
        count += 1
      }
    }
    if proc.metrics.probation_due_soon {
      if is_admin || proc.hr_id == userid || proc.manager_id == userid {
        count += 1
      }
    }
  }
  count
}

///|
pub fn Store::get_all_participant_user_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let ids : Array[Int32] = []
  let push_uid = (uid : Int32) => {
    if uid > 0 && !ids.contains(uid) {
      ids.push(uid)
    }
  }
  let all = self.list_all_processes_raw()
  for pair in all {
    let (p, items) = pair
    push_uid(p.employee_user_id)
    push_uid(p.manager_id)
    push_uid(p.mentor_id)
    push_uid(p.hr_id)
    push_uid(p.it_id)
    push_uid(p.created_by)
    for it in items {
      push_uid(it.assignee_id)
    }
  }
  ids
}
