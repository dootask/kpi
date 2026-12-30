///|
/// SQLite WAL persistence layer for Content Cal.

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
fn bool_to_i64(b : Bool) -> Int64 {
  if b { 1L } else { 0L }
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
    #|PRAGMA journal_mode = WAL;
    #|PRAGMA foreign_keys = ON;
    #|PRAGMA busy_timeout = 5000;
    #|
    #|CREATE TABLE IF NOT EXISTS channels (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  platform_type TEXT NOT NULL DEFAULT 'custom',
    #|  color TEXT NOT NULL DEFAULT '#2F7AE5',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  is_default INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS tags (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL UNIQUE,
    #|  color TEXT NOT NULL DEFAULT '#2F7AE5',
    #|  created_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS contents (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'idea',
    #|  priority TEXT NOT NULL DEFAULT 'medium',
    #|  channel_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  tags_json TEXT NOT NULL DEFAULT '[]',
    #|  planned_at TEXT NOT NULL DEFAULT '',
    #|  planned_ts INTEGER NOT NULL DEFAULT 0,
    #|  published_at TEXT NOT NULL DEFAULT '',
    #|  published_ts INTEGER NOT NULL DEFAULT 0,
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  body TEXT NOT NULL DEFAULT '',
    #|  writer_userid INTEGER NOT NULL DEFAULT 0,
    #|  writer_name TEXT NOT NULL DEFAULT '',
    #|  writer_avatar TEXT NOT NULL DEFAULT '',
    #|  reviewer_userid INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  reviewer_avatar TEXT NOT NULL DEFAULT '',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  overdue_reminded_at INTEGER NOT NULL DEFAULT 0,
    #|  remind_count INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_contents_status ON contents(status, planned_ts DESC);
    #|CREATE INDEX IF NOT EXISTS idx_contents_planned ON contents(planned_ts);
    #|
    #|CREATE TABLE IF NOT EXISTS content_attachments (
    #|  id TEXT PRIMARY KEY,
    #|  content_id TEXT NOT NULL,
    #|  filename TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  content_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL DEFAULT 0,
    #|  is_image INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  FOREIGN KEY (content_id) REFERENCES contents(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_att_content ON content_attachments(content_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS content_reviews (
    #|  id TEXT PRIMARY KEY,
    #|  content_id TEXT NOT NULL,
    #|  action TEXT NOT NULL,
    #|  from_status TEXT NOT NULL DEFAULT '',
    #|  to_status TEXT NOT NULL DEFAULT '',
    #|  comment TEXT NOT NULL DEFAULT '',
    #|  operator_userid INTEGER NOT NULL DEFAULT 0,
    #|  operator_name TEXT NOT NULL DEFAULT '',
    #|  operator_avatar TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  FOREIGN KEY (content_id) REFERENCES contents(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_rev_content ON content_reviews(content_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS publish_links (
    #|  id TEXT PRIMARY KEY,
    #|  content_id TEXT NOT NULL,
    #|  channel_id TEXT NOT NULL,
    #|  url TEXT NOT NULL,
    #|  views INTEGER NOT NULL DEFAULT 0,
    #|  likes INTEGER NOT NULL DEFAULT 0,
    #|  comments INTEGER NOT NULL DEFAULT 0,
    #|  shares INTEGER NOT NULL DEFAULT 0,
    #|  snapshot_at TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY (content_id) REFERENCES contents(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_pub_content ON publish_links(content_id);
    #|
    #|CREATE TABLE IF NOT EXISTS share_links (
    #|  id TEXT PRIMARY KEY,
    #|  token TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  enabled INTEGER NOT NULL DEFAULT 1,
    #|  passcode TEXT NOT NULL DEFAULT '',
    #|  channel_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  statuses_json TEXT NOT NULL DEFAULT '[]',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS meta_flags (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(conn, schema_sql)
  let store : Store = { conn, }
  store.migrate_schema()
  store.seed_default_channels_and_tags()
  store.seed_default_templates()
  store.seed_default_sensitive_words()
  if !skip_seed {
    store.seed_sample_data_if_empty()
    store.seed_demo_campaigns_and_upgrade()
  }
  store
}

///|
fn Store::table_has_column(
  self : Store,
  table : String,
  column : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "PRAGMA table_info(\{table})")
  defer finalize_stmt(stmt)
  while step_stmt(stmt) {
    if col_str(stmt, 1) == column {
      return true
    }
  }
  false
}

///|
/// Idempotent schema migration for upgrading existing 0.1.0 SQLite volumes safely.
fn Store::migrate_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let extra_tables =
    #|CREATE TABLE IF NOT EXISTS content_templates (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT 'general',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  default_channel_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  default_tags_json TEXT NOT NULL DEFAULT '[]',
    #|  title_pattern TEXT NOT NULL DEFAULT '',
    #|  summary_template TEXT NOT NULL DEFAULT '',
    #|  body_template TEXT NOT NULL DEFAULT '',
    #|  is_builtin INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS sensitive_words (
    #|  id TEXT PRIMARY KEY,
    #|  word TEXT NOT NULL UNIQUE,
    #|  severity TEXT NOT NULL DEFAULT 'high',
    #|  category TEXT NOT NULL DEFAULT 'brand',
    #|  suggestion TEXT NOT NULL DEFAULT '',
    #|  is_builtin INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS campaigns (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  start_date TEXT NOT NULL DEFAULT '',
    #|  end_date TEXT NOT NULL DEFAULT '',
    #|  target_count INTEGER NOT NULL DEFAULT 10,
    #|  target_views INTEGER NOT NULL DEFAULT 50000,
    #|  color TEXT NOT NULL DEFAULT '#2F7AE5',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
  exec_sql(self.conn, extra_tables)

  if !self.table_has_column("contents", "parent_id") {
    exec_sql(
      self.conn,
      "ALTER TABLE contents ADD COLUMN parent_id TEXT NOT NULL DEFAULT ''",
    )
  }
  if !self.table_has_column("contents", "is_master") {
    exec_sql(
      self.conn,
      "ALTER TABLE contents ADD COLUMN is_master INTEGER NOT NULL DEFAULT 0",
    )
  }
  if !self.table_has_column("contents", "campaign_id") {
    exec_sql(
      self.conn,
      "ALTER TABLE contents ADD COLUMN campaign_id TEXT NOT NULL DEFAULT ''",
    )
  }
  exec_sql(
    self.conn,
    "CREATE INDEX IF NOT EXISTS idx_contents_parent ON contents(parent_id); CREATE INDEX IF NOT EXISTS idx_contents_campaign ON contents(campaign_id);",
  )
}

///|
fn Store::seed_default_templates(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_meta_flag("templates_seeded_v1") is Some(_) {
    return
  }
  let now = @plugin_kit.now_ms()
  let insert_sql =
    #|INSERT OR IGNORE INTO content_templates (
    #|  id, name, category, description, default_channel_ids_json, default_tags_json,
    #|  title_pattern, summary_template, body_template, is_builtin, created_by, created_at, updated_at
    #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
  let presets : Array[(String, String, String, String, Array[String], Array[String], String, String, String)] = [
    (
      "tpl_wechat_deep",
      "公众号深度长文结构",
      "wechat",
      "适合行业洞察、方法论拆解与深度专栏文章，建议 1500-3500 字。",
      ["ch_wechat"],
      ["行业洞察", "教程攻略"],
      "深度拆解｜如何通过{核心方法}实现{关键结果}？",
      "从一线业务痛点切入，系统梳理 3 个可复制的方法论步骤与真实复盘数据。",
      "【导语 / 痛点破题】\n用一个具体场景或反常识数据引出读者正在面临的问题，点明本文价值。\n\n一、现状与核心卡点\n1. 痛点现象描述（结合真实案例）\n2. 为什么传统做法难以奏效\n\n二、三步落地方法论\n1. 第一步：明确目标与协同标准\n2. 第二步：建立关键动作清单与节奏机制\n3. 第三步：用数据指标闭环复盘\n\n三、实战案例与结果对比\n- 改造前：...\n- 改造后：...\n\n【文末行动引导】\n总结核心要点，引导读者转发收藏或留言领取配套模板。",
    ),
    (
      "tpl_xhs_note",
      "小红书爆款图文笔记",
      "xiaohongshu",
      "强情绪钩子 + 清晰清单结构，适合图文种草与干货收藏，标题建议 ≤20 字。",
      ["ch_xhs"],
      ["教程攻略"],
      "别再盲目内耗！3 步搞定高效内容排期",
      "精选 3 条可直接照搬的实操方法，附首图大字与避坑提示。",
      "【首图大字建议】\n主标题：3 步搞定多平台内容排期\n副标题：效率翻倍清单｜建议收藏\n\n【开篇痛点钩子】\n是不是经常临近发稿才发现素材没齐、各平台发布时间撞车？整理了一套团队亲测好用的方法：\n\n1. 选题集中建库：每周固定 30 分钟评审，拒绝临时拍脑袋\n2. 一题多渠道分发：主稿定调后，按平台特性拆出图文和短视频版本\n3. 发布后 48 小时回填数据：用真实互动率反推下周选题方向\n\n【互动结尾】\n你目前同时运营几个平台？评论区说说最头疼的环节～\n\n#内容运营 #新媒体干货 #效率工具 #团队协作",
    ),
    (
      "tpl_douyin_script",
      "抖音/视频号 60 秒口播脚本",
      "video",
      "黄金 5 秒抓停 + 分镜节奏，按 250 字/分钟设计，适配竖屏短视频。",
      ["ch_douyin", "ch_video"],
      ["教程攻略"],
      "60 秒讲透：为什么高效团队从不临时赶稿？",
      "快节奏 60 秒口播 + 实机画面演示脚本，突出痛点反差与立即可用的解法。",
      "[0-5s 黄金钩子｜特写镜头]\n口播：每天在 5 个群里催稿、改排期表改到崩溃？其实问题不在人少，而在流程没闭环。\n\n[5-20s 痛点共鸣｜快切工作场景]\n口播：以前我们同时发公众号、小红书和抖音，表格版本满天飞，临上线才发现封面没给、文案漏改。\n\n[20-50s 核心方案｜屏幕实操演示]\n口播：现在我们只做三件事：第一，在月历上统一排期，拖一下就能改日期；第二，一个主选题一键拆成各平台子排期，素材自动继承；第三，发稿前自动做合规词标红自检，避免踩坑。\n\n[50-60s 行动号召｜正面口播]\n口播：如果你也在带内容团队，点个收藏，这套排期节奏直接抄作业！",
    ),
    (
      "tpl_release_note",
      "产品更新发布公告",
      "release",
      "适合版本上新、重大功能发布与客户同步，兼顾专业度与可读性。",
      ["ch_wechat", "ch_blog", "ch_global"],
      ["产品发布"],
      "版本更新｜全新多渠道内容协作与复盘能力正式上线",
      "聚焦本次版本 3 大核心升级亮点、适用场景与团队快速上手指引。",
      "【版本概览】\n围绕多渠道协同效率与内容合规管理，本次更新正式推出以下核心能力：\n\n一、核心新特性\n1. 亮点一：[功能名称] — 解决的核心痛点与使用方式\n2. 亮点二：[功能名称] — 带来的效率提升与适用角色\n3. 亮点三：[功能名称] — 数据闭环与安全保障\n\n二、典型场景价值\n- 市场运营团队：...\n- 业务与管理层：...\n\n三、升级与使用指引\n已有数据平滑保留，登录工作台即可立即体验。欢迎在使用过程中随时反馈建议。",
    ),
    (
      "tpl_customer_case",
      "标杆客户案例访谈",
      "case",
      "标准 B2B/品牌客户证言结构：背景挑战 → 落地方案 → 量化成果。",
      ["ch_wechat", "ch_xhs", "ch_blog"],
      ["客户案例", "品牌故事"],
      "客户故事｜某成长型品牌如何在 30 天内让内容按期率提升至 96%",
      "深度访谈一线运营负责人，还原从表格协作升级到统一内容排期平台的完整路径。",
      "【客户档案】\n行业领域：...\n团队规模：...\n核心诉求：...\n\n一、转型前的业务挑战\n随着投放渠道扩展至 6 个以上，跨部门审稿、素材归档与跨月复盘成为最大瓶颈。\n\n二、关键落地动作\n1. 建立统一营销战役与内容日历，目标进度一目了然\n2. 引入模板库与合规词自检，新人也能稳定输出高质量内容\n3. 外部合作方通过只读排期页实时对齐节奏，减少反复沟通\n\n三、可量化的业务成果\n- 月度内容产出提升：+85%\n- 按期发布率提升：68% → 96%\n- 周均沟通对齐耗时减少：4.5 小时\n\n【客户负责人寄语】\n“真正好用的工具，是让团队把精力放回创意本身，而不是消耗在反复核对表格上。”",
    ),
  ]
  for item in presets {
    let (id, name, cat, desc, chs, tgs, tpat, stpl, btpl) = item
    let stmt = prepare_stmt(self.conn, insert_sql)
    bind_all(stmt, [
      @sqlite3.Text(id),
      @sqlite3.Text(name),
      @sqlite3.Text(cat),
      @sqlite3.Text(desc),
      @sqlite3.Text(encode_string_array_json(chs)),
      @sqlite3.Text(encode_string_array_json(tgs)),
      @sqlite3.Text(tpat),
      @sqlite3.Text(stpl),
      @sqlite3.Text(btpl),
      @sqlite3.Integer(now),
      @sqlite3.Integer(now),
    ])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)
  }
  self.set_meta_flag("templates_seeded_v1", "1")
}

///|
fn Store::seed_default_sensitive_words(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_meta_flag("sensitive_words_seeded_v1") is Some(_) {
    return
  }
  let now = @plugin_kit.now_ms()
  let insert_sql =
    #|INSERT OR IGNORE INTO sensitive_words (
    #|  id, word, severity, category, suggestion, is_builtin, created_by, created_at, updated_at
    #|) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)
  let presets : Array[(String, String, String, String, String)] = [
    ("sw_01", "国家级", "high", "advertising", "行业领先"),
    ("sw_02", "第一", "high", "advertising", "领先"),
    ("sw_03", "绝对", "high", "advertising", "高度"),
    ("sw_04", "最好", "high", "advertising", "优质"),
    ("sw_05", "100% 有效", "high", "advertising", "显著提升效果"),
    ("sw_06", "100%有效", "high", "advertising", "显著提升效果"),
    ("sw_07", "全网最低", "high", "advertising", "限时优惠"),
    ("sw_08", "顶级", "high", "advertising", "高端"),
    ("sw_09", "包治", "high", "advertising", "辅助改善"),
    ("sw_10", "唯一", "high", "advertising", "独具特色"),
    ("sw_11", "史上最", "high", "advertising", "高口碑"),
    ("sw_12", "永久", "high", "advertising", "长期"),
    ("sw_13", "必备", "medium", "platform", "推荐选用"),
    ("sw_14", "秒杀", "medium", "platform", "限时特惠"),
    ("sw_15", "立竿见影", "medium", "platform", "快速见效"),
    ("sw_16", "稳赚", "medium", "platform", "高性价比"),
    ("sw_17", "免费领", "medium", "platform", "限时申领"),
    ("sw_18", "加微信", "medium", "platform", "私信咨询"),
  ]
  for item in presets {
    let (id, word, sev, cat, sug) = item
    let stmt = prepare_stmt(self.conn, insert_sql)
    bind_all(stmt, [
      @sqlite3.Text(id),
      @sqlite3.Text(word),
      @sqlite3.Text(sev),
      @sqlite3.Text(cat),
      @sqlite3.Text(sug),
      @sqlite3.Integer(now),
      @sqlite3.Integer(now),
    ])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)
  }
  self.set_meta_flag("sensitive_words_seeded_v1", "1")
}

///|
fn shift_days_date_only(now_ms : Int64, delta_days : Int32) -> String {
  let target_ms = now_ms + delta_days.to_int64() * 86_400_000L
  let dt = @plugin_kit.unix_ms_to_datetime(target_ms)
  "\{dt.year}-\{pad2(dt.month)}-\{pad2(dt.day)}"
}

///|
/// Idempotently seed 3 realistic demo campaigns, link existing demo schedules smoothly,
/// and showcase master-to-child multi-channel repurposing on cnt_seed_03 without touching user data.
fn Store::seed_demo_campaigns_and_upgrade(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_meta_flag("r2_campaigns_seeded_v1") is Some(_) {
    return
  }
  let now = @plugin_kit.now_ms()
  let cnt_stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM campaigns")
  let existing_cmp = if step_stmt(cnt_stmt) { col_int(cnt_stmt, 0) } else { 0 }
  finalize_stmt(cnt_stmt)

  if existing_cmp == 0 {
    let cmp_sql =
      #|INSERT OR IGNORE INTO campaigns (
      #|  id, name, description, start_date, end_date, target_count, target_views,
      #|  color, owner_userid, owner_name, owner_avatar, status, created_by, created_at, updated_at
      #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 1, ?, ?)
    let demo_campaigns : Array[(String, String, String, Int32, Int32, Int32, Int32, String, Int32, String, String)] = [
      (
        "cmp_winter_launch",
        "冬季版本全域发布战役",
        "围绕冬季核心版本上新，联动公众号、官方博客、小红书与短视频矩阵，打通功能解读与教程种草。",
        -15,
        15,
        6,
        100000,
        "#2F7AE5",
        1,
        "林思源",
        "active",
      ),
      (
        "cmp_autumn_case",
        "客户口碑与内容增效专题",
        "沉淀标杆客户实践案例与跨部门协作方法论，强化品牌专业度与自然搜索获客。",
        -45,
        -5,
        4,
        80000,
        "#347D1A",
        2,
        "陈知行",
        "completed",
      ),
      (
        "cmp_newyear_brand",
        "新年答谢与品牌联名企划",
        "覆盖年终答谢直播预热、海外趋势观察与 Q1 品牌联名圆桌专栏，持续拉动互动与线索。",
        -5,
        35,
        5,
        60000,
        "#E06D3B",
        3,
        "周若水",
        "planning",
      ),
    ]
    for item in demo_campaigns {
      let (id, name, desc, sd, ed, tcnt, tviews, color, ouid, oname, st) = item
      let stmt = prepare_stmt(self.conn, cmp_sql)
      bind_all(stmt, [
        @sqlite3.Text(id),
        @sqlite3.Text(name),
        @sqlite3.Text(desc),
        @sqlite3.Text(shift_days_date_only(now, sd)),
        @sqlite3.Text(shift_days_date_only(now, ed)),
        @sqlite3.Integer(tcnt.to_int64()),
        @sqlite3.Integer(tviews.to_int64()),
        @sqlite3.Text(color),
        @sqlite3.Integer(ouid.to_int64()),
        @sqlite3.Text(oname),
        @sqlite3.Text(st),
        @sqlite3.Integer(now - 200_000L),
        @sqlite3.Integer(now - 50_000L),
      ])
      let _ = step_stmt(stmt)
      finalize_stmt(stmt)
    }
  }

  // Smoothly assign seeded demo contents to campaigns only if campaign_id is still empty
  let assignments : Array[(String, String)] = [
    ("cnt_seed_01", "cmp_autumn_case"),
    ("cnt_seed_02", "cmp_autumn_case"),
    ("cnt_seed_04", "cmp_autumn_case"),
    ("cnt_seed_03", "cmp_winter_launch"),
    ("cnt_seed_05", "cmp_winter_launch"),
    ("cnt_seed_08", "cmp_winter_launch"),
    ("cnt_seed_09", "cmp_winter_launch"),
    ("cnt_seed_06", "cmp_newyear_brand"),
    ("cnt_seed_07", "cmp_newyear_brand"),
    ("cnt_seed_10", "cmp_newyear_brand"),
    ("cnt_seed_11", "cmp_newyear_brand"),
    ("cnt_seed_12", "cmp_newyear_brand"),
  ]
  for pair in assignments {
    let (cid, cmp_id) = pair
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE contents SET campaign_id = ? WHERE id = ? AND campaign_id = ''",
    )
    bind_all(stmt, [@sqlite3.Text(cmp_id), @sqlite3.Text(cid)])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)
  }

  // Showcase multi-channel master -> derived children on cnt_seed_03 if present & no children yet
  let has_seed_03 = self.get_content_by_id("cnt_seed_03")
  if has_seed_03 is Some(master) {
    let child_cnt_stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM contents WHERE parent_id = 'cnt_seed_03'",
    )
    let c_cnt = if step_stmt(child_cnt_stmt) {
      col_int(child_cnt_stmt, 0)
    } else {
      0
    }
    finalize_stmt(child_cnt_stmt)
    if c_cnt == 0 {
      let mark_stmt = prepare_stmt(
        self.conn,
        "UPDATE contents SET is_master = 1 WHERE id = 'cnt_seed_03'",
      )
      let _ = step_stmt(mark_stmt)
      finalize_stmt(mark_stmt)

      let (p1_at, p1_ts) = shift_days_iso(now, -9, 18)
      let (p2_at, p2_ts) = shift_days_iso(now, -8, 19)
      let insert_child_sql =
        #|INSERT OR IGNORE INTO contents (
        #|  id, code, title, status, priority, channel_ids_json, tags_json,
        #|  planned_at, planned_ts, published_at, published_ts, summary, body,
        #|  writer_userid, writer_name, writer_avatar,
        #|  reviewer_userid, reviewer_name, reviewer_avatar,
        #|  owner_userid, owner_name, owner_avatar,
        #|  overdue_reminded_at, remind_count, created_by, created_at, updated_at,
        #|  parent_id, is_master, campaign_id
        #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, '', ?, ?, '', 0, 0, 1, ?, ?, 'cnt_seed_03', 0, 'cmp_winter_launch')

      let s1 = prepare_stmt(self.conn, insert_child_sql)
      bind_all(s1, [
        @sqlite3.Text("cnt_seed_03_xhs"),
        @sqlite3.Text("CC-113"),
        @sqlite3.Text("【小红书图文】冬季版本 3 大提效亮点，运营人直接抄作业"),
        @sqlite3.Text("published"),
        @sqlite3.Text("high"),
        @sqlite3.Text(encode_string_array_json(["ch_xhs"])),
        @sqlite3.Text(encode_string_array_json(["产品发布"])),
        @sqlite3.Text(p1_at),
        @sqlite3.Integer(p1_ts),
        @sqlite3.Text(p1_at),
        @sqlite3.Integer(p1_ts),
        @sqlite3.Text(master.summary),
        @sqlite3.Text("由主选题 CC-103 派生的小红书图文拆条版本，提炼 3 张核心卖点卡片与实操动图。"),
        @sqlite3.Integer(3L),
        @sqlite3.Text("周若水"),
        @sqlite3.Integer(2L),
        @sqlite3.Text("陈知行"),
        @sqlite3.Integer(3L),
        @sqlite3.Text("周若水"),
        @sqlite3.Integer(now - 250_000L),
        @sqlite3.Integer(now - 80_000L),
      ])
      let _ = step_stmt(s1)
      finalize_stmt(s1)

      let s2 = prepare_stmt(self.conn, insert_child_sql)
      bind_all(s2, [
        @sqlite3.Text("cnt_seed_03_dy"),
        @sqlite3.Text("CC-114"),
        @sqlite3.Text("【抖音口播】60 秒看懂多渠道发布日历如何告别催稿内耗"),
        @sqlite3.Text("published"),
        @sqlite3.Text("high"),
        @sqlite3.Text(encode_string_array_json(["ch_douyin"])),
        @sqlite3.Text(encode_string_array_json(["产品发布"])),
        @sqlite3.Text(p2_at),
        @sqlite3.Integer(p2_ts),
        @sqlite3.Text(p2_at),
        @sqlite3.Integer(p2_ts),
        @sqlite3.Text(master.summary),
        @sqlite3.Text("由主选题 CC-103 派生的 60 秒竖屏口播脚本，突出拖拽改期与一键多渠道派生场景。"),
        @sqlite3.Integer(4L),
        @sqlite3.Text("许明远"),
        @sqlite3.Integer(2L),
        @sqlite3.Text("陈知行"),
        @sqlite3.Integer(4L),
        @sqlite3.Text("许明远"),
        @sqlite3.Integer(now - 240_000L),
        @sqlite3.Integer(now - 70_000L),
      ])
      let _ = step_stmt(s2)
      finalize_stmt(s2)

      // Bump content_seq safely if below 114
      let cur_seq = match self.get_meta_flag("content_seq") {
        Some(v) => @string.parse_int(v) catch { _ => 112 }
        None => 112
      }
      if cur_seq < 114 {
        self.set_meta_flag("content_seq", "114")
      }

      // Add publish links for derived child items so master aggregation shows real cross-channel metrics
      let snap_str = @plugin_kit.format_date_utc(now)
      let pl_sql =
        #|INSERT OR IGNORE INTO publish_links (id, content_id, channel_id, url, views, likes, comments, shares, snapshot_at, created_at, updated_at)
        #|VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      let pl1 = prepare_stmt(self.conn, pl_sql)
      bind_all(pl1, [
        @sqlite3.Text("pl_seed_9"),
        @sqlite3.Text("cnt_seed_03_xhs"),
        @sqlite3.Text("ch_xhs"),
        @sqlite3.Text("https://www.xiaohongshu.com/explore/winter-release-highlights"),
        @sqlite3.Integer(19400L),
        @sqlite3.Integer(1120L),
        @sqlite3.Integer(134L),
        @sqlite3.Integer(385L),
        @sqlite3.Text(snap_str),
        @sqlite3.Integer(now - 180_000L),
        @sqlite3.Integer(now - 40_000L),
      ])
      let _ = step_stmt(pl1)
      finalize_stmt(pl1)

      let pl2 = prepare_stmt(self.conn, pl_sql)
      bind_all(pl2, [
        @sqlite3.Text("pl_seed_10"),
        @sqlite3.Text("cnt_seed_03_dy"),
        @sqlite3.Text("ch_douyin"),
        @sqlite3.Text("https://www.douyin.com/video/7400000000000001"),
        @sqlite3.Integer(26800L),
        @sqlite3.Integer(1450L),
        @sqlite3.Integer(198L),
        @sqlite3.Integer(510L),
        @sqlite3.Text(snap_str),
        @sqlite3.Integer(now - 170_000L),
        @sqlite3.Integer(now - 35_000L),
      ])
      let _ = step_stmt(pl2)
      finalize_stmt(pl2)
    }
  }

  self.set_meta_flag("r2_campaigns_seeded_v1", "1")
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::get_meta_flag(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM meta_flags WHERE key = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(key)])
  if step_stmt(stmt) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
fn Store::set_meta_flag(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR REPLACE INTO meta_flags (key, value) VALUES (?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(key), @sqlite3.Text(value)])
  let _ = step_stmt(stmt)
}

///|
fn Store::next_content_code(self : Store) -> String raise @plugin_kit.ApiFail {
  let current = match self.get_meta_flag("content_seq") {
    Some(v) => @string.parse_int(v) catch { _ => 100 }
    None => 100
  }
  let next = current + 1
  self.set_meta_flag("content_seq", next.to_string())
  "CC-\{next}"
}

///|
fn Store::seed_default_channels_and_tags(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_meta_flag("channels_seeded") is Some(_) {
    return
  }
  let now = @plugin_kit.now_ms()
  let defaults : Array[(String, String, String, String, Int32)] = [
    ("ch_wechat", "公众号", "wechat_mp", "#07C160", 1),
    ("ch_xhs", "小红书", "xiaohongshu", "#FF2442", 2),
    ("ch_douyin", "抖音", "douyin", "#FE2C55", 3),
    ("ch_video", "视频号", "video_account", "#FA9D3B", 4),
    ("ch_bilibili", "B 站", "bilibili", "#FB7299", 5),
    ("ch_blog", "官方博客", "blog", "#2F7AE5", 6),
    ("ch_global", "X / LinkedIn", "global_social", "#0A66C2", 7),
  ]
  for item in defaults {
    let (id, name, ptype, color, sort_order) = item
    let stmt = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO channels (id, name, platform_type, color, sort_order, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
    )
    bind_all(stmt, [
      @sqlite3.Text(id),
      @sqlite3.Text(name),
      @sqlite3.Text(ptype),
      @sqlite3.Text(color),
      @sqlite3.Integer(sort_order.to_int64()),
      @sqlite3.Integer(now),
      @sqlite3.Integer(now),
    ])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)
  }

  let default_tags : Array[(String, String, String)] = [
    ("tag_launch", "产品发布", "#2F7AE5"),
    ("tag_case", "客户案例", "#347D1A"),
    ("tag_campaign", "活动预热", "#F5A524"),
    ("tag_insight", "行业洞察", "#8A63D2"),
    ("tag_guide", "教程攻略", "#3FA89A"),
    ("tag_brand", "品牌故事", "#E06D3B"),
  ]
  for t in default_tags {
    let (id, name, color) = t
    let stmt = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)",
    )
    bind_all(stmt, [
      @sqlite3.Text(id),
      @sqlite3.Text(name),
      @sqlite3.Text(color),
      @sqlite3.Integer(now),
    ])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)
  }
  self.set_meta_flag("channels_seeded", "1")
}

///|
fn shift_days_iso(now_ms : Int64, delta_days : Int32, hour : Int32) -> (String, Int64) {
  let day_ms : Int64 = 86_400_000L
  let target_ms = now_ms + delta_days.to_int64() * day_ms
  let dt = @plugin_kit.unix_ms_to_datetime(target_ms)
  let exact_ms = @plugin_kit.datetime_to_unix_ms(
    dt.year,
    dt.month,
    dt.day,
    hour~,
    minute=0,
    second=0,
  )
  (format_ymdh_m(dt.year, dt.month, dt.day, hour, 0), exact_ms)
}

///|
fn Store::seed_sample_data_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.get_meta_flag("sample_seeded") is Some(_) {
    return
  }
  let count_stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM contents")
  defer finalize_stmt(count_stmt)
  let existing = if step_stmt(count_stmt) { col_int(count_stmt, 0) } else { 0 }
  if existing > 0 {
    self.set_meta_flag("sample_seeded", "1")
    return
  }

  let now = @plugin_kit.now_ms()
  let insert_sql =
    #|INSERT INTO contents (
    #|  id, code, title, status, priority, channel_ids_json, tags_json,
    #|  planned_at, planned_ts, published_at, published_ts, summary, body,
    #|  writer_userid, writer_name, writer_avatar,
    #|  reviewer_userid, reviewer_name, reviewer_avatar,
    #|  owner_userid, owner_name, owner_avatar,
    #|  overdue_reminded_at, remind_count, created_by, created_at, updated_at
    #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, '', ?, ?, '', 0, 0, 1, ?, ?)

  let seed_item = fn(
    id : String,
    code : String,
    title : String,
    status : String,
    priority : String,
    channels : Array[String],
    tags : Array[String],
    delta_days : Int32,
    hour : Int32,
    pub_delta_days : Int32?,
    summary : String,
    body : String,
    writer : (Int32, String),
    reviewer : (Int32, String),
    owner : (Int32, String),
  ) raise @plugin_kit.ApiFail {
    let (planned_at, planned_ts) = shift_days_iso(now, delta_days, hour)
    let (published_at, published_ts) = match pub_delta_days {
      Some(pd) => shift_days_iso(now, pd, hour)
      None => ("", 0L)
    }
    let stmt = prepare_stmt(self.conn, insert_sql)
    bind_all(stmt, [
      @sqlite3.Text(id),
      @sqlite3.Text(code),
      @sqlite3.Text(title),
      @sqlite3.Text(status),
      @sqlite3.Text(priority),
      @sqlite3.Text(encode_string_array_json(channels)),
      @sqlite3.Text(encode_string_array_json(tags)),
      @sqlite3.Text(planned_at),
      @sqlite3.Integer(planned_ts),
      @sqlite3.Text(published_at),
      @sqlite3.Integer(published_ts),
      @sqlite3.Text(summary),
      @sqlite3.Text(body),
      @sqlite3.Integer(writer.0.to_int64()),
      @sqlite3.Text(writer.1),
      @sqlite3.Integer(reviewer.0.to_int64()),
      @sqlite3.Text(reviewer.1),
      @sqlite3.Integer(owner.0.to_int64()),
      @sqlite3.Text(owner.1),
      @sqlite3.Integer(now - 300_000L),
      @sqlite3.Integer(now - 100_000L),
    ])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)
  }

  // 1-2: Previous month published items for multi-month trend chart
  seed_item(
    "cnt_seed_01", "CC-101",
    "年度效率升级指南：用标准化模板重构跨部门内容协作",
    "published", "high", ["ch_wechat", "ch_blog"], ["行业洞察", "教程攻略"],
    -34, 10, Some(-34),
    "拆解中大型市场团队从选题到复盘的 5 个提效杠杆，附可直接套用的排期清单。",
    "一、为什么内容排期总在临门一脚延期？\n二、建立统一选题池与多渠道分发日历。\n三、用按期率与互动快照持续优化投放节奏。",
    (1, "林思源"), (2, "陈知行"), (1, "林思源"),
  )
  seed_item(
    "cnt_seed_02", "CC-102",
    "3 分钟看懂春季新品亮点｜高效团队都在用的协作清单",
    "published", "medium", ["ch_xhs", "ch_douyin"], ["产品发布", "教程攻略"],
    -26, 18, Some(-26),
    "快节奏短视频+图文种草脚本，突出核心场景对比与真实效率数据。",
    "开场 3 秒抛痛点：每天跨 5 个群催稿？\n中段展示一屏掌控多渠道排期与自动提醒。\n结尾引导评论区领取模板。",
    (3, "周若水"), (2, "陈知行"), (3, "周若水"),
  )

  // 3-5: Current month published items with publish links & performance snapshots
  seed_item(
    "cnt_seed_03", "CC-103",
    "冬季版本重磅发布：多渠道发布日历与自动化催办上线",
    "published", "urgent", ["ch_wechat", "ch_blog", "ch_global"], ["产品发布"],
    -10, 10, Some(-10),
    "覆盖核心功能全景解读、上线背景、客户内测反馈与快速上手指引。",
    "本次更新重点解决市场与运营团队在多平台同步发稿时的排期混乱与逾期盲区问题，新增月历/周历视图、素材集中管理与对外只读排期共享。",
    (1, "林思源"), (2, "陈知行"), (1, "林思源"),
  )
  seed_item(
    "cnt_seed_04", "CC-104",
    "某新消费品牌如何在 30 天内把小红书月产出翻倍？",
    "published", "high", ["ch_xhs", "ch_wechat"], ["客户案例", "品牌故事"],
    -6, 17, Some(-6),
    "真实客户访谈实录：从零散表格迁移到统一内容排期工作台的完整方法论。",
    "客户背景：12 人内容团队同时运营 6 个官方矩阵号。\n核心动作：统一选题评审会 + 素材规范归档 + 发布后 48 小时数据回填复盘。",
    (3, "周若水"), (1, "林思源"), (3, "周若水"),
  )
  seed_item(
    "cnt_seed_05", "CC-105",
    "B 站实战教程：从 0 到 1 搭建高转化内容运营看板",
    "published", "medium", ["ch_bilibili", "ch_video"], ["教程攻略"],
    -4, 19, Some(-3),
    "10 分钟实操录屏，手把手演示渠道配色、标签体系与月度复盘 CSV 导出。",
    "00:00 场景拆解\n02:30 多渠道标签体系设计\n05:45 审核流与逾期提醒配置\n08:10 复盘指标解读",
    (4, "许明远"), (2, "陈知行"), (4, "许明远"),
  )

  // 6-7: OVERDUE items (planned 1-2 days ago, NOT yet published!)
  seed_item(
    "cnt_seed_06", "CC-106",
    "年终客户答谢直播预热海报与全渠道倒计时文案",
    "scheduled", "urgent", ["ch_wechat", "ch_xhs", "ch_video"], ["活动预热"],
    -2, 11, None,
    "包含主视觉海报文案、朋友圈九宫格话术与社群 3 轮倒计时通知。",
    "首轮预热强调嘉宾阵容与干货议程；二轮聚焦专属福利；开播前 2 小时发送直达预约卡片。",
    (3, "周若水"), (2, "陈知行"), (1, "林思源"),
  )
  seed_item(
    "cnt_seed_07", "CC-107",
    "海外增长观察：2027 B2B 内容营销的 4 个关键趋势",
    "review", "high", ["ch_global", "ch_blog"], ["行业洞察"],
    -1, 15, None,
    "面向海外 LinkedIn 与官方博客的双语深度长文，附 3 组一手调研数据图。",
    "待法务与品牌负责人终审数据引用出处后即可排入本周首发。",
    (4, "许明远"), (1, "林思源"), (4, "许明远"),
  )

  // 8-10: Upcoming scheduled items in current month
  seed_item(
    "cnt_seed_08", "CC-108",
    "新年首期产品月报：12 月高频功能盘点与 1 月路线预告",
    "scheduled", "high", ["ch_wechat", "ch_blog"], ["产品发布", "品牌故事"],
    1, 10, None,
    "梳理过去一个月核心迭代与用户高频建议落地情况，附路线图预览链接。",
    "已通过终审，封面图与长图排版已定稿，计划明日上午 10:00 同步推送。",
    (1, "林思源"), (2, "陈知行"), (1, "林思源"),
  )
  seed_item(
    "cnt_seed_09", "CC-109",
    "60 秒短视频：运营人再也不用手动整理发稿链接了",
    "scheduled", "medium", ["ch_douyin", "ch_video"], ["教程攻略"],
    3, 18, None,
    "口播 + 实机录屏剪辑成片，重点展示发布链接一键回填与数据快照统计。",
    "成片已导出 1080P 竖版与横版两套素材，字幕校对完成。",
    (3, "周若水"), (1, "林思源"), (3, "周若水"),
  )
  seed_item(
    "cnt_seed_10", "CC-110",
    "如何向外部客户透明同步月度内容排期？只读共享页全攻略",
    "review", "medium", ["ch_wechat", "ch_xhs"], ["教程攻略", "客户案例"],
    5, 14, None,
    "针对代运营与甲方协同场景，演示如何一键生成免登录只读排期并嵌入官网。",
    "草稿已完成，等待运营总监复核案例脱敏截图与嵌入参数说明。",
    (4, "许明远"), (2, "陈知行"), (2, "陈知行"),
  )

  // 11-12: Drafting & Idea items
  seed_item(
    "cnt_seed_11", "CC-111",
    "爆款复盘拆解：高互动图文标题的 7 种结构公式",
    "drafting", "medium", ["ch_xhs", "ch_bilibili"], ["教程攻略", "行业洞察"],
    7, 16, None,
    "结合近半年团队 Top 20 爆文数据，提炼可直接复用的标题与首图构图模型。",
    "正在整理数据对比表格，预计本周五前提交初稿审核。",
    (3, "周若水"), (1, "林思源"), (3, "周若水"),
  )
  seed_item(
    "cnt_seed_12", "CC-112",
    "Q1 品牌联名专题策划：探索高效能创意团队的日常工作流",
    "idea", "low", ["ch_wechat", "ch_video", "ch_global"], ["品牌故事", "活动预热"],
    12, 10, None,
    "拟邀请 3 位行业一线内容主理人进行圆桌对谈，沉淀系列深度专栏与短视频切片。",
    "初步备选嘉宾清单整理中，欢迎团队补充提问方向。",
    (1, "林思源"), (2, "陈知行"), (2, "陈知行"),
  )

  self.set_meta_flag("content_seq", "112")

  // Seed publish links for published items
  let link_sql =
    #|INSERT INTO publish_links (id, content_id, channel_id, url, views, likes, comments, shares, snapshot_at, created_at, updated_at)
    #|VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  let seed_links : Array[(String, String, String, String, Int32, Int32, Int32, Int32)] = [
    ("pl_seed_1", "cnt_seed_01", "ch_wechat", "https://mp.weixin.qq.com/s/content-cal-efficiency-guide", 18420, 642, 87, 315),
    ("pl_seed_2", "cnt_seed_01", "ch_blog", "https://blog.example.com/posts/editorial-workflow-guide", 6350, 198, 24, 92),
    ("pl_seed_3", "cnt_seed_02", "ch_xhs", "https://www.xiaohongshu.com/explore/spring-launch-notes", 24680, 1320, 156, 480),
    ("pl_seed_4", "cnt_seed_03", "ch_wechat", "https://mp.weixin.qq.com/s/winter-release-content-cal", 31250, 1180, 143, 620),
    ("pl_seed_5", "cnt_seed_03", "ch_blog", "https://blog.example.com/posts/winter-release", 9840, 275, 31, 140),
    ("pl_seed_6", "cnt_seed_03", "ch_global", "https://www.linkedin.com/posts/content-cal-winter-release", 7520, 312, 46, 89),
    ("pl_seed_7", "cnt_seed_04", "ch_xhs", "https://www.xiaohongshu.com/explore/brand-2x-output-case", 42900, 2410, 289, 860),
    ("pl_seed_8", "cnt_seed_05", "ch_bilibili", "https://www.bilibili.com/video/BV1ContentCalDemo", 15600, 980, 134, 410),
  ]
  let snap_str = @plugin_kit.format_date_utc(now)
  for lk in seed_links {
    let (id, cid, ch_id, url, views, likes, comments, shares) = lk
    let stmt = prepare_stmt(self.conn, link_sql)
    bind_all(stmt, [
      @sqlite3.Text(id),
      @sqlite3.Text(cid),
      @sqlite3.Text(ch_id),
      @sqlite3.Text(url),
      @sqlite3.Integer(views.to_int64()),
      @sqlite3.Integer(likes.to_int64()),
      @sqlite3.Integer(comments.to_int64()),
      @sqlite3.Integer(shares.to_int64()),
      @sqlite3.Text(snap_str),
      @sqlite3.Integer(now - 200_000L),
      @sqlite3.Integer(now - 50_000L),
    ])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)
  }

  // Seed sample review logs (demonstrates internal review trail, hidden on public share page)
  let rev_sql =
    #|INSERT INTO content_reviews (id, content_id, action, from_status, to_status, comment, operator_userid, operator_name, operator_avatar, created_at)
    #|VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?)
  let seed_reviews : Array[(String, String, String, String, String, String, Int32, String, Int64)] = [
    ("rev_seed_1", "cnt_seed_07", "submit", "drafting", "review", "初稿与 3 组调研图表已就绪，请帮忙复核英文术语与数据来源标注。", 4, "许明远", now - 86_400_000L),
    ("rev_seed_2", "cnt_seed_07", "comment", "review", "review", "【内部备注】第 2 节引用报告需替换为最新年度口径后再对外发布。", 1, "林思源", now - 43_200_000L),
    ("rev_seed_3", "cnt_seed_08", "approve", "review", "scheduled", "文案节奏紧凑，封面与亮点清单无误，审核通过，按计划明日上午 10:00 首发。", 2, "陈知行", now - 21_600_000L),
    ("rev_seed_4", "cnt_seed_10", "submit", "drafting", "review", "已补充只读排期分享页与透明 iframe 嵌入示例，请审核。", 4, "许明远", now - 14_400_000L),
  ]
  for rv in seed_reviews {
    let (id, cid, act, fs, ts, comment, uid, uname, cat) = rv
    let stmt = prepare_stmt(self.conn, rev_sql)
    bind_all(stmt, [
      @sqlite3.Text(id),
      @sqlite3.Text(cid),
      @sqlite3.Text(act),
      @sqlite3.Text(fs),
      @sqlite3.Text(ts),
      @sqlite3.Text(comment),
      @sqlite3.Integer(uid.to_int64()),
      @sqlite3.Text(uname),
      @sqlite3.Integer(cat),
    ])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)
  }

  // Seed default read-only public share link
  let share_stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO share_links (id, token, title, description, enabled, passcode, channel_ids_json, statuses_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 1, '', '[]', '[]', 1, ?, ?)",
  )
  bind_all(share_stmt, [
    @sqlite3.Text("shr_default"),
    @sqlite3.Text("demo-schedule"),
    @sqlite3.Text("品牌内容月度发布排期（对外预览）"),
    @sqlite3.Text("同步本月多渠道内容上线计划与已发布精选文章，便于合作方与业务方实时查看节奏。"),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(share_stmt)
  finalize_stmt(share_stmt)

  self.set_meta_flag("sample_seeded", "1")
}

// =============================================================================
// Channels & Tags
// =============================================================================

///|
pub fn Store::list_channels(
  self : Store,
) -> Array[ChannelRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, platform_type, color, sort_order, is_default, created_at, updated_at FROM channels ORDER BY sort_order ASC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  let out : Array[ChannelRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      platform_type: col_str(stmt, 2),
      color: col_str(stmt, 3),
      sort_order: col_int(stmt, 4),
      is_default: col_int(stmt, 5) != 0,
      created_at: col_int64(stmt, 6),
      updated_at: col_int64(stmt, 7),
    })
  }
  out
}

///|
pub fn Store::get_channel_by_id(
  self : Store,
  id : String,
) -> ChannelRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, platform_type, color, sort_order, is_default, created_at, updated_at FROM channels WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      platform_type: col_str(stmt, 2),
      color: col_str(stmt, 3),
      sort_order: col_int(stmt, 4),
      is_default: col_int(stmt, 5) != 0,
      created_at: col_int64(stmt, 6),
      updated_at: col_int64(stmt, 7),
    })
  } else {
    None
  }
}

///|
pub async fn Store::create_channel(
  self : Store,
  input : SaveChannelInput,
) -> ChannelRecord raise @plugin_kit.ApiFail {
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "渠道名称不能为空")
  }
  let id = "ch_\{@plugin_kit.random_hex(6)}"
  let ptype = normalize_platform_type(input.platform_type)
  let color = normalize_hex_color(input.color, fallback="#2F7AE5")
  let now = @plugin_kit.now_ms()
  let sort_order = if input.sort_order > 0 { input.sort_order } else { 50 }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO channels (id, name, platform_type, color, sort_order, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(name),
    @sqlite3.Text(ptype),
    @sqlite3.Text(color),
    @sqlite3.Integer(sort_order.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  {
    id,
    name,
    platform_type: ptype,
    color,
    sort_order,
    is_default: false,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::update_channel(
  self : Store,
  id : String,
  input : SaveChannelInput,
) -> ChannelRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_channel_by_id(id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("渠道不存在")
  }
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "渠道名称不能为空")
  }
  let ptype = normalize_platform_type(input.platform_type)
  let color = normalize_hex_color(input.color, fallback=existing.color)
  let sort_order = if input.sort_order > 0 {
    input.sort_order
  } else {
    existing.sort_order
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE channels SET name = ?, platform_type = ?, color = ?, sort_order = ?, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(name),
    @sqlite3.Text(ptype),
    @sqlite3.Text(color),
    @sqlite3.Integer(sort_order.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  {
    ..existing,
    name,
    platform_type: ptype,
    color,
    sort_order,
    updated_at: now,
  }
}

///|
pub fn Store::delete_channel(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_channel_by_id(id) is None {
    raise @plugin_kit.NotFound("渠道不存在")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM channels WHERE id = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::list_tags(
  self : Store,
) -> Array[TagRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, color, created_at FROM tags ORDER BY created_at ASC",
  )
  defer finalize_stmt(stmt)
  let out : Array[TagRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      color: col_str(stmt, 2),
      created_at: col_int64(stmt, 3),
    })
  }
  out
}

///|
pub async fn Store::create_tag(
  self : Store,
  name_raw : String,
  color_raw : String,
) -> TagRecord raise @plugin_kit.ApiFail {
  let name = name_raw.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("TAG_REQUIRED", "标签名称不能为空")
  }
  let check = prepare_stmt(
    self.conn,
    "SELECT id, name, color, created_at FROM tags WHERE name = ?",
  )
  defer finalize_stmt(check)
  bind_all(check, [@sqlite3.Text(name)])
  if step_stmt(check) {
    return {
      id: col_str(check, 0),
      name: col_str(check, 1),
      color: col_str(check, 2),
      created_at: col_int64(check, 3),
    }
  }
  let id = "tag_\{@plugin_kit.random_hex(6)}"
  let color = normalize_hex_color(color_raw, fallback="#2F7AE5")
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(name),
    @sqlite3.Text(color),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  { id, name, color, created_at: now }
}

///|
pub fn Store::delete_tag(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "DELETE FROM tags WHERE id = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
}

// =============================================================================
// Contents, Attachments, Reviews, Publish Links
// =============================================================================

///|
pub fn Store::list_publish_links_for(
  self : Store,
  content_id : String,
) -> Array[PublishLinkRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, content_id, channel_id, url, views, likes, comments, shares, snapshot_at, created_at, updated_at FROM publish_links WHERE content_id = ? ORDER BY created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(content_id)])
  let out : Array[PublishLinkRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      content_id: col_str(stmt, 1),
      channel_id: col_str(stmt, 2),
      url: col_str(stmt, 3),
      views: col_int(stmt, 4),
      likes: col_int(stmt, 5),
      comments: col_int(stmt, 6),
      shares: col_int(stmt, 7),
      snapshot_at: col_str(stmt, 8),
      created_at: col_int64(stmt, 9),
      updated_at: col_int64(stmt, 10),
    })
  }
  out
}

///|
fn Store::count_attachments_for(
  self : Store,
  content_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM content_attachments WHERE content_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(content_id)])
  if step_stmt(stmt) { col_int(stmt, 0) } else { 0 }
}

///|
fn Store::count_reviews_for(
  self : Store,
  content_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM content_reviews WHERE content_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(content_id)])
  if step_stmt(stmt) { col_int(stmt, 0) } else { 0 }
}

///|
fn Store::count_children_for(
  self : Store,
  parent_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM contents WHERE parent_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(parent_id)])
  if step_stmt(stmt) { col_int(stmt, 0) } else { 0 }
}

///|
fn Store::hydrate_content_row(
  self : Store,
  stmt : @sqlite3.Statement,
) -> ContentRecord raise @plugin_kit.ApiFail {
  let id = col_str(stmt, 0)
  {
    id,
    code: col_str(stmt, 1),
    title: col_str(stmt, 2),
    status: col_str(stmt, 3),
    priority: col_str(stmt, 4),
    channel_ids: parse_string_array_json(col_str(stmt, 5)),
    tags: parse_string_array_json(col_str(stmt, 6)),
    planned_at: col_str(stmt, 7),
    planned_ts: col_int64(stmt, 8),
    published_at: col_str(stmt, 9),
    published_ts: col_int64(stmt, 10),
    summary: col_str(stmt, 11),
    body: col_str(stmt, 12),
    writer_userid: col_int(stmt, 13),
    writer_name: col_str(stmt, 14),
    writer_avatar: col_str(stmt, 15),
    reviewer_userid: col_int(stmt, 16),
    reviewer_name: col_str(stmt, 17),
    reviewer_avatar: col_str(stmt, 18),
    owner_userid: col_int(stmt, 19),
    owner_name: col_str(stmt, 20),
    owner_avatar: col_str(stmt, 21),
    overdue_reminded_at: col_int64(stmt, 22),
    remind_count: col_int(stmt, 23),
    created_by: col_int(stmt, 24),
    created_at: col_int64(stmt, 25),
    updated_at: col_int64(stmt, 26),
    parent_id: col_str(stmt, 27),
    is_master: col_int(stmt, 28) != 0,
    campaign_id: col_str(stmt, 29),
    child_count: self.count_children_for(id),
    publish_links: self.list_publish_links_for(id),
    attachment_count: self.count_attachments_for(id),
    review_count: self.count_reviews_for(id),
  }
}

///|
const CONTENT_SELECT_COLS : String = "id, code, title, status, priority, channel_ids_json, tags_json, planned_at, planned_ts, published_at, published_ts, summary, body, writer_userid, writer_name, writer_avatar, reviewer_userid, reviewer_name, reviewer_avatar, owner_userid, owner_name, owner_avatar, overdue_reminded_at, remind_count, created_by, created_at, updated_at, parent_id, is_master, campaign_id"

///|
pub fn Store::get_content_by_id(
  self : Store,
  id : String,
) -> ContentRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{CONTENT_SELECT_COLS} FROM contents WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some(self.hydrate_content_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_contents(
  self : Store,
  status~ : String = "all",
  channel_id~ : String = "",
  campaign_id~ : String = "",
  parent_id~ : String = "",
  owner_userid~ : Int32 = 0,
  writer_userid~ : Int32 = 0,
  tag~ : String = "",
  month~ : String = "",
  overdue_only~ : Bool = false,
  q~ : String = "",
  now_ms~ : Int64 = 0L,
) -> Array[ContentRecord] raise @plugin_kit.ApiFail {
  let effective_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{CONTENT_SELECT_COLS} FROM contents ORDER BY CASE WHEN planned_ts > 0 THEN planned_ts ELSE created_at END ASC, created_at DESC",
  )
  defer finalize_stmt(stmt)
  let raw_list : Array[ContentRecord] = []
  while step_stmt(stmt) {
    raw_list.push(self.hydrate_content_row(stmt))
  }

  let st = status.trim().to_owned().to_lower()
  let ch = channel_id.trim().to_owned()
  let cmp = campaign_id.trim().to_owned()
  let pid = parent_id.trim().to_owned()
  let tg = tag.trim().to_owned()
  let mo = month.trim().to_owned()
  let kw = q.trim().to_owned().to_lower()

  let out : Array[ContentRecord] = []
  for item in raw_list {
    if st != "" && st != "all" && item.status != st {
      continue
    }
    if ch != "" && ch != "all" && !item.channel_ids.contains(ch) {
      continue
    }
    if cmp != "" && cmp != "all" {
      if cmp == "none" {
        if item.campaign_id != "" {
          continue
        }
      } else if item.campaign_id != cmp {
        continue
      }
    }
    if pid != "" && item.parent_id != pid {
      continue
    }
    if owner_userid > 0 && item.owner_userid != owner_userid {
      continue
    }
    if writer_userid > 0 && item.writer_userid != writer_userid {
      continue
    }
    if tg != "" && tg != "all" && !item.tags.contains(tg) {
      continue
    }
    if mo != "" && mo != "all" {
      let item_month = if item.planned_at.length() >= 7 {
        item.planned_at[0:7].to_owned()
      } else {
        year_month_from_ms(item.created_at)
      }
      if item_month != mo {
        continue
      }
    }
    if overdue_only &&
      !is_content_overdue(item.status, item.planned_ts, effective_now) {
      continue
    }
    if kw != "" {
      let hit = item.title.to_lower().contains(kw) ||
        item.code.to_lower().contains(kw) ||
        item.summary.to_lower().contains(kw) ||
        item.owner_name.to_lower().contains(kw) ||
        item.writer_name.to_lower().contains(kw)
      if !hit {
        continue
      }
    }
    out.push(item)
  }
  out
}

///|
pub fn Store::list_children_for(
  self : Store,
  parent_id : String,
) -> Array[ContentRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{CONTENT_SELECT_COLS} FROM contents WHERE parent_id = ? ORDER BY CASE WHEN planned_ts > 0 THEN planned_ts ELSE created_at END ASC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(parent_id)])
  let out : Array[ContentRecord] = []
  while step_stmt(stmt) {
    out.push(self.hydrate_content_row(stmt))
  }
  out
}

///|
pub fn compute_family_metrics_json(
  master : ContentRecord,
  children : Array[ContentRecord],
) -> Json {
  let mut pub_children = 0
  let mut total_views = 0
  let mut total_likes = 0
  let mut total_comments = 0
  let mut total_shares = 0
  for lk in master.publish_links {
    total_views += lk.views
    total_likes += lk.likes
    total_comments += lk.comments
    total_shares += lk.shares
  }
  for c in children {
    if c.status == "published" {
      pub_children += 1
    }
    for lk in c.publish_links {
      total_views += lk.views
      total_likes += lk.likes
      total_comments += lk.comments
      total_shares += lk.shares
    }
  }
  let obj : Map[String, Json] = Map([])
  obj["totalChildren"] = Json::number(children.length().to_double())
  obj["publishedChildren"] = Json::number(pub_children.to_double())
  obj["totalViews"] = Json::number(total_views.to_double())
  obj["totalLikes"] = Json::number(total_likes.to_double())
  obj["totalComments"] = Json::number(total_comments.to_double())
  obj["totalShares"] = Json::number(total_shares.to_double())
  Json::object(obj)
}

///|
pub async fn Store::create_content(
  self : Store,
  input : SaveContentInput,
  user : AuthUser,
) -> ContentRecord raise @plugin_kit.ApiFail {
  let title = input.title.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "内容标题不能为空")
  }
  let id = "cnt_\{@plugin_kit.random_hex(8)}"
  let code = self.next_content_code()
  let status = normalize_status(input.status)
  let priority = normalize_priority(input.priority)
  let (planned_at, planned_ts) = parse_planned_datetime(input.planned_at)
  let now = @plugin_kit.now_ms()
  let (published_at, published_ts) = if status == "published" {
    let dt = @plugin_kit.unix_ms_to_datetime(now)
    (format_ymdh_m(dt.year, dt.month, dt.day, dt.hour, dt.minute), now)
  } else {
    ("", 0L)
  }

  let owner_uid = if input.owner_userid > 0 {
    input.owner_userid
  } else {
    user.userid
  }
  let owner_name = if input.owner_name.trim().to_owned() != "" {
    input.owner_name.trim().to_owned()
  } else if owner_uid == user.userid {
    user.nickname
  } else {
    "成员#\{owner_uid}"
  }
  let owner_avatar = if input.owner_avatar != "" {
    input.owner_avatar
  } else if owner_uid == user.userid {
    user.avatar
  } else {
    ""
  }

  let writer_uid = if input.writer_userid > 0 {
    input.writer_userid
  } else {
    owner_uid
  }
  let writer_name = if input.writer_name.trim().to_owned() != "" {
    input.writer_name.trim().to_owned()
  } else if writer_uid == owner_uid {
    owner_name
  } else {
    "成员#\{writer_uid}"
  }
  let writer_avatar = if input.writer_avatar != "" {
    input.writer_avatar
  } else if writer_uid == owner_uid {
    owner_avatar
  } else {
    ""
  }

  let reviewer_uid = input.reviewer_userid
  let reviewer_name = if reviewer_uid > 0 {
    if input.reviewer_name.trim().to_owned() != "" {
      input.reviewer_name.trim().to_owned()
    } else {
      "成员#\{reviewer_uid}"
    }
  } else {
    ""
  }

  let sql =
    #|INSERT INTO contents (
    #|  id, code, title, status, priority, channel_ids_json, tags_json,
    #|  planned_at, planned_ts, published_at, published_ts, summary, body,
    #|  writer_userid, writer_name, writer_avatar,
    #|  reviewer_userid, reviewer_name, reviewer_avatar,
    #|  owner_userid, owner_name, owner_avatar,
    #|  overdue_reminded_at, remind_count, created_by, created_at, updated_at,
    #|  parent_id, is_master, campaign_id
    #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(code),
    @sqlite3.Text(title),
    @sqlite3.Text(status),
    @sqlite3.Text(priority),
    @sqlite3.Text(encode_string_array_json(input.channel_ids)),
    @sqlite3.Text(encode_string_array_json(input.tags)),
    @sqlite3.Text(planned_at),
    @sqlite3.Integer(planned_ts),
    @sqlite3.Text(published_at),
    @sqlite3.Integer(published_ts),
    @sqlite3.Text(input.summary.trim().to_owned()),
    @sqlite3.Text(input.body),
    @sqlite3.Integer(writer_uid.to_int64()),
    @sqlite3.Text(writer_name),
    @sqlite3.Text(writer_avatar),
    @sqlite3.Integer(reviewer_uid.to_int64()),
    @sqlite3.Text(reviewer_name),
    @sqlite3.Text(input.reviewer_avatar),
    @sqlite3.Integer(owner_uid.to_int64()),
    @sqlite3.Text(owner_name),
    @sqlite3.Text(owner_avatar),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
    @sqlite3.Text(input.parent_id.trim().to_owned()),
    @sqlite3.Integer(bool_to_i64(input.is_master)),
    @sqlite3.Text(input.campaign_id.trim().to_owned()),
  ])
  let _ = step_stmt(stmt)
  match self.get_content_by_id(id) {
    Some(rec) => rec
    None => raise @plugin_kit.Internal("创建排期后读取失败")
  }
}

///|
pub fn Store::update_content(
  self : Store,
  id : String,
  input : SaveContentInput,
) -> ContentRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_content_by_id(id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("内容排期不存在")
  }
  let title = input.title.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "内容标题不能为空")
  }
  let status = normalize_status(input.status)
  let priority = normalize_priority(input.priority)
  let (planned_at, planned_ts) = parse_planned_datetime(input.planned_at)
  let now = @plugin_kit.now_ms()

  let (published_at, published_ts) = if status == "published" &&
    existing.published_ts <= 0L {
    let dt = @plugin_kit.unix_ms_to_datetime(now)
    (format_ymdh_m(dt.year, dt.month, dt.day, dt.hour, dt.minute), now)
  } else if status != "published" && existing.status == "published" {
    ("", 0L)
  } else {
    (existing.published_at, existing.published_ts)
  }

  // If planned time moved forward into the future, reset overdue_reminded_at
  let new_reminded_at = if planned_ts > now {
    0L
  } else {
    existing.overdue_reminded_at
  }

  let sql =
    #|UPDATE contents SET
    #|  title = ?, status = ?, priority = ?, channel_ids_json = ?, tags_json = ?,
    #|  planned_at = ?, planned_ts = ?, published_at = ?, published_ts = ?,
    #|  summary = ?, body = ?,
    #|  writer_userid = ?, writer_name = ?, writer_avatar = ?,
    #|  reviewer_userid = ?, reviewer_name = ?, reviewer_avatar = ?,
    #|  owner_userid = ?, owner_name = ?, owner_avatar = ?,
    #|  overdue_reminded_at = ?, updated_at = ?, campaign_id = ?
    #|WHERE id = ?
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(title),
    @sqlite3.Text(status),
    @sqlite3.Text(priority),
    @sqlite3.Text(encode_string_array_json(input.channel_ids)),
    @sqlite3.Text(encode_string_array_json(input.tags)),
    @sqlite3.Text(planned_at),
    @sqlite3.Integer(planned_ts),
    @sqlite3.Text(published_at),
    @sqlite3.Integer(published_ts),
    @sqlite3.Text(input.summary.trim().to_owned()),
    @sqlite3.Text(input.body),
    @sqlite3.Integer(input.writer_userid.to_int64()),
    @sqlite3.Text(input.writer_name.trim().to_owned()),
    @sqlite3.Text(input.writer_avatar),
    @sqlite3.Integer(input.reviewer_userid.to_int64()),
    @sqlite3.Text(input.reviewer_name.trim().to_owned()),
    @sqlite3.Text(input.reviewer_avatar),
    @sqlite3.Integer(input.owner_userid.to_int64()),
    @sqlite3.Text(input.owner_name.trim().to_owned()),
    @sqlite3.Text(input.owner_avatar),
    @sqlite3.Integer(new_reminded_at),
    @sqlite3.Integer(now),
    @sqlite3.Text(input.campaign_id.trim().to_owned()),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  match self.get_content_by_id(id) {
    Some(rec) => rec
    None => raise @plugin_kit.NotFound("内容排期不存在")
  }
}

///|
/// Transactional multi-channel derivation: batch-creates independent child schedules
/// inheriting attachments, campaign, tags, summary, and body from a master topic.
pub async fn Store::derive_contents(
  self : Store,
  parent_id : String,
  targets : Array[DeriveTargetInput],
  copy_attachments : Bool,
  uploads_dir : String,
  user : AuthUser,
) -> (ContentRecord, Array[ContentRecord]) raise @plugin_kit.ApiFail {
  let parent = match self.get_content_by_id(parent_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("主选题内容排期不存在")
  }
  if parent.parent_id != "" {
    raise @plugin_kit.BadRequest(
      "CHILD_CANNOT_DERIVE",
      "子排期不支持再次派生，请在主选题中进行多渠道派生",
    )
  }
  if targets.is_empty() {
    raise @plugin_kit.BadRequest("TARGETS_REQUIRED", "请至少选择一个目标派生渠道")
  }
  let channels = self.list_channels()
  let ch_map : Map[String, ChannelRecord] = Map([])
  for c in channels {
    ch_map[c.id] = c
  }
  let parent_atts = if copy_attachments {
    self.list_attachments_for(parent_id)
  } else {
    []
  }
  let created_ids : Array[String] = []
  let now = @plugin_kit.now_ms()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  let mut tx_open = true
  defer {
    if tx_open {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
    }
  }
  let mark_stmt = prepare_stmt(
    self.conn,
    "UPDATE contents SET is_master = 1, updated_at = ? WHERE id = ?",
  )
  bind_all(mark_stmt, [@sqlite3.Integer(now), @sqlite3.Text(parent_id)])
  let _ = step_stmt(mark_stmt)
  finalize_stmt(mark_stmt)

  let insert_sql =
    #|INSERT INTO contents (
    #|  id, code, title, status, priority, channel_ids_json, tags_json,
    #|  planned_at, planned_ts, published_at, published_ts, summary, body,
    #|  writer_userid, writer_name, writer_avatar,
    #|  reviewer_userid, reviewer_name, reviewer_avatar,
    #|  owner_userid, owner_name, owner_avatar,
    #|  overdue_reminded_at, remind_count, created_by, created_at, updated_at,
    #|  parent_id, is_master, campaign_id
    #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, 0, ?)

  for t in targets {
    let cid = t.channel_id.trim().to_owned()
    if cid == "" {
      continue
    }
    let ch_name = match ch_map.get(cid) {
      Some(ch) => ch.name
      None => cid
    }
    let child_title = if t.title.trim().to_owned() != "" {
      t.title.trim().to_owned()
    } else if t.title_prefix.trim().to_owned() != "" {
      "\{t.title_prefix.trim().to_owned()}\{parent.title}"
    } else {
      "【\{ch_name}】\{parent.title}"
    }
    let raw_planned = if t.planned_at.trim().to_owned() != "" {
      t.planned_at.trim().to_owned()
    } else {
      parent.planned_at
    }
    let (planned_at, planned_ts) = parse_planned_datetime(raw_planned)
    let child_owner_uid = if t.owner_userid > 0 {
      t.owner_userid
    } else {
      parent.owner_userid
    }
    let child_owner_name = if t.owner_name.trim().to_owned() != "" {
      t.owner_name.trim().to_owned()
    } else if child_owner_uid == parent.owner_userid {
      parent.owner_name
    } else {
      "成员#\{child_owner_uid}"
    }
    let child_owner_avatar = if t.owner_avatar != "" {
      t.owner_avatar
    } else if child_owner_uid == parent.owner_userid {
      parent.owner_avatar
    } else {
      ""
    }
    let child_status = if parent.status == "idea" {
      "idea"
    } else {
      "drafting"
    }
    let child_id = "cnt_\{@plugin_kit.random_hex(8)}"
    let child_code = self.next_content_code()

    let stmt = prepare_stmt(self.conn, insert_sql)
    bind_all(stmt, [
      @sqlite3.Text(child_id),
      @sqlite3.Text(child_code),
      @sqlite3.Text(child_title),
      @sqlite3.Text(child_status),
      @sqlite3.Text(parent.priority),
      @sqlite3.Text(encode_string_array_json([cid])),
      @sqlite3.Text(encode_string_array_json(parent.tags)),
      @sqlite3.Text(planned_at),
      @sqlite3.Integer(planned_ts),
      @sqlite3.Text(parent.summary),
      @sqlite3.Text(parent.body),
      @sqlite3.Integer(child_owner_uid.to_int64()),
      @sqlite3.Text(child_owner_name),
      @sqlite3.Text(child_owner_avatar),
      @sqlite3.Integer(parent.reviewer_userid.to_int64()),
      @sqlite3.Text(parent.reviewer_name),
      @sqlite3.Text(parent.reviewer_avatar),
      @sqlite3.Integer(child_owner_uid.to_int64()),
      @sqlite3.Text(child_owner_name),
      @sqlite3.Text(child_owner_avatar),
      @sqlite3.Integer(user.userid.to_int64()),
      @sqlite3.Integer(now),
      @sqlite3.Integer(now),
      @sqlite3.Text(parent_id),
      @sqlite3.Text(parent.campaign_id),
    ])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)

    // Inherit parent attachments with isolated stored files
    for att in parent_atts {
      let new_att_id = "att_\{@plugin_kit.random_hex(8)}"
      let dot_idx = att.stored_name.rev_find(".")
      let ext = match dot_idx {
        Some(idx) => att.stored_name[idx:].to_owned()
        None => ""
      }
      let new_stored = "\{new_att_id}\{ext}"
      let src_path = "\{uploads_dir}/\{att.stored_name}"
      let dst_path = "\{uploads_dir}/\{new_stored}"
      let file_bytes = @fs.read_file(src_path).binary() catch {
        _ => Bytes::make(0, b'\x00')
      }
      if file_bytes.length() > 0 {
        @fs.write_file(dst_path, file_bytes) catch { _ => () }
      }
      let cloned_att : AttachmentRecord = {
        id: new_att_id,
        content_id: child_id,
        filename: att.filename,
        stored_name: new_stored,
        content_type: att.content_type,
        size: att.size,
        is_image: att.is_image,
        uploaded_by: att.uploaded_by,
        uploaded_by_name: att.uploaded_by_name,
        created_at: now,
      }
      self.save_attachment(cloned_att)
    }

    let _ = self.add_review_log(
      child_id,
      "derive",
      "",
      child_status,
      "由主选题 [\{parent.code}] 一键派生（渠道：\{ch_name}）",
      user.userid,
      user.nickname,
      user.avatar,
    )
    created_ids.push(child_id)
  }

  if created_ids.is_empty() {
    raise @plugin_kit.BadRequest("TARGETS_REQUIRED", "请至少选择一个有效渠道")
  }

  let _ = self.add_review_log(
    parent_id,
    "derive",
    parent.status,
    parent.status,
    "一键派生了 \{created_ids.length()} 条多渠道子排期",
    user.userid,
    user.nickname,
    user.avatar,
  )
  exec_sql(self.conn, "COMMIT")
  tx_open = false

  let updated_master = match self.get_content_by_id(parent_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("主选题内容排期不存在")
  }
  let created_children : Array[ContentRecord] = []
  for cid in created_ids {
    if self.get_content_by_id(cid) is Some(rec) {
      created_children.push(rec)
    }
  }
  (updated_master, created_children)
}

///|
/// Quick reschedule: updates planned date while preserving original HH:mm time,
/// or shifts by delta_days. Resets overdue reminder state if moved to future.
pub async fn Store::reschedule_content(
  self : Store,
  id : String,
  planned_date_raw : String,
  planned_at_raw : String,
  delta_days : Int32,
  user : AuthUser,
) -> ContentRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_content_by_id(id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("内容排期不存在")
  }
  let now = @plugin_kit.now_ms()
  let orig_time = if existing.planned_at.length() >= 16 &&
    existing.planned_at[10] == 'T' {
    existing.planned_at[11:16].to_owned()
  } else {
    "10:00"
  }

  let pd = planned_date_raw.trim().to_owned()
  let pa = planned_at_raw.trim().to_owned()
  let (next_at, next_ts) = if pd.length() >= 10 && pd[4] == '-' && pd[7] == '-' {
    parse_planned_datetime("\{pd[0:10].to_owned()}T\{orig_time}")
  } else if pa != "" {
    parse_planned_datetime(pa)
  } else if delta_days != 0 {
    let base_ts = if existing.planned_ts > 0L {
      existing.planned_ts
    } else {
      now
    }
    let shifted_ts = base_ts + delta_days.to_int64() * 86_400_000L
    let dt = @plugin_kit.unix_ms_to_datetime(shifted_ts)
    parse_planned_datetime(
      "\{dt.year}-\{pad2(dt.month)}-\{pad2(dt.day)}T\{orig_time}",
    )
  } else {
    raise @plugin_kit.BadRequest(
      "INVALID_DATE",
      "请提供目标日期 (plannedDate)、完整时间 (plannedAt) 或偏移天数 (deltaDays)",
    )
  }

  if next_ts <= 0L {
    raise @plugin_kit.BadRequest("INVALID_DATE", "无效的计划发布日期格式")
  }

  let new_reminded_at = if next_ts > now {
    0L
  } else {
    existing.overdue_reminded_at
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE contents SET planned_at = ?, planned_ts = ?, overdue_reminded_at = ?, updated_at = ? WHERE id = ?",
  )
  bind_all(stmt, [
    @sqlite3.Text(next_at),
    @sqlite3.Integer(next_ts),
    @sqlite3.Integer(new_reminded_at),
    @sqlite3.Integer(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)

  let old_display = if existing.planned_at != "" {
    existing.planned_at
  } else {
    "未排期"
  }
  let _ = self.add_review_log(
    id,
    "reschedule",
    existing.status,
    existing.status,
    "快捷改期：\{old_display} → \{next_at}",
    user.userid,
    user.nickname,
    user.avatar,
  )
  match self.get_content_by_id(id) {
    Some(rec) => rec
    None => raise @plugin_kit.NotFound("内容排期不存在")
  }
}

///|
pub fn Store::delete_content(
  self : Store,
  id : String,
) -> Array[AttachmentRecord] raise @plugin_kit.ApiFail {
  if self.get_content_by_id(id) is None {
    raise @plugin_kit.NotFound("内容排期不存在")
  }
  let atts = self.list_attachments_for(id)
  let stmt = prepare_stmt(self.conn, "DELETE FROM contents WHERE id = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
  atts
}

///|
pub async fn Store::add_review_log(
  self : Store,
  content_id : String,
  action : String,
  from_status : String,
  to_status : String,
  comment : String,
  operator_userid : Int32,
  operator_name : String,
  operator_avatar : String,
) -> ReviewLogRecord raise @plugin_kit.ApiFail {
  let id = "rev_\{@plugin_kit.random_hex(8)}"
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO content_reviews (id, content_id, action, from_status, to_status, comment, operator_userid, operator_name, operator_avatar, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(content_id),
    @sqlite3.Text(action),
    @sqlite3.Text(from_status),
    @sqlite3.Text(to_status),
    @sqlite3.Text(comment.trim().to_owned()),
    @sqlite3.Integer(operator_userid.to_int64()),
    @sqlite3.Text(operator_name),
    @sqlite3.Text(operator_avatar),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  {
    id,
    content_id,
    action,
    from_status,
    to_status,
    comment: comment.trim().to_owned(),
    operator_userid,
    operator_name,
    operator_avatar,
    created_at: now,
  }
}

///|
pub fn Store::list_reviews_for(
  self : Store,
  content_id : String,
) -> Array[ReviewLogRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, content_id, action, from_status, to_status, comment, operator_userid, operator_name, operator_avatar, created_at FROM content_reviews WHERE content_id = ? ORDER BY created_at DESC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(content_id)])
  let out : Array[ReviewLogRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      content_id: col_str(stmt, 1),
      action: col_str(stmt, 2),
      from_status: col_str(stmt, 3),
      to_status: col_str(stmt, 4),
      comment: col_str(stmt, 5),
      operator_userid: col_int(stmt, 6),
      operator_name: col_str(stmt, 7),
      operator_avatar: col_str(stmt, 8),
      created_at: col_int64(stmt, 9),
    })
  }
  out
}

///|
pub async fn Store::transition_content(
  self : Store,
  id : String,
  action_raw : String,
  target_status_raw : String,
  comment : String,
  user : AuthUser,
) -> (ContentRecord, ReviewLogRecord) raise @plugin_kit.ApiFail {
  let existing = match self.get_content_by_id(id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("内容排期不存在")
  }
  let action = action_raw.trim().to_owned().to_lower()
  let next_status = match action {
    "submit_review" | "submit" => "review"
    "approve" => "scheduled"
    "reject" => "drafting"
    "publish" => "published"
    "archive" => "archived"
    "comment" => existing.status
    "move" => normalize_status(target_status_raw)
    _ =>
      raise @plugin_kit.BadRequest("INVALID_ACTION", "不支持的状态流转动作")
  }

  let now = @plugin_kit.now_ms()
  if next_status != existing.status {
    let (pub_at, pub_ts) = if next_status == "published" &&
      existing.published_ts <= 0L {
      let dt = @plugin_kit.unix_ms_to_datetime(now)
      (format_ymdh_m(dt.year, dt.month, dt.day, dt.hour, dt.minute), now)
    } else if next_status != "published" && existing.status == "published" {
      ("", 0L)
    } else {
      (existing.published_at, existing.published_ts)
    }
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE contents SET status = ?, published_at = ?, published_ts = ?, updated_at = ? WHERE id = ?",
    )
    bind_all(stmt, [
      @sqlite3.Text(next_status),
      @sqlite3.Text(pub_at),
      @sqlite3.Integer(pub_ts),
      @sqlite3.Integer(now),
      @sqlite3.Text(id),
    ])
    let _ = step_stmt(stmt)
    finalize_stmt(stmt)
  }

  let log_action = match action {
    "submit_review" => "submit"
    _ => action
  }
  let rev = self.add_review_log(
    id,
    log_action,
    existing.status,
    next_status,
    comment,
    user.userid,
    user.nickname,
    user.avatar,
  )
  let updated = match self.get_content_by_id(id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("内容排期不存在")
  }
  (updated, rev)
}

///|
pub async fn Store::upsert_publish_link(
  self : Store,
  content_id : String,
  input : UpsertPublishLinkInput,
  user : AuthUser,
) -> (PublishLinkRecord, ContentRecord) raise @plugin_kit.ApiFail {
  let existing_content = match self.get_content_by_id(content_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("内容排期不存在")
  }
  let url = input.url.trim().to_owned()
  if url == "" ||
    (!url.has_prefix("http://") && !url.has_prefix("https://")) {
    raise @plugin_kit.BadRequest(
      "INVALID_URL",
      "请输入以 http:// 或 https:// 开头的有效发布链接",
    )
  }
  let channel_id = input.channel_id.trim().to_owned()
  if channel_id == "" {
    raise @plugin_kit.BadRequest("CHANNEL_REQUIRED", "请选择发布渠道")
  }
  let now = @plugin_kit.now_ms()
  let snap = @plugin_kit.format_date_utc(now)
  let views = if input.views < 0 { 0 } else { input.views }
  let likes = if input.likes < 0 { 0 } else { input.likes }
  let comments = if input.comments < 0 { 0 } else { input.comments }
  let shares = if input.shares < 0 { 0 } else { input.shares }

  let link_id = if input.id.trim().to_owned() != "" {
    input.id.trim().to_owned()
  } else {
    // Check if there is already a link for (content_id, channel_id)
    let find_stmt = prepare_stmt(
      self.conn,
      "SELECT id FROM publish_links WHERE content_id = ? AND channel_id = ? LIMIT 1",
    )
    bind_all(find_stmt, [@sqlite3.Text(content_id), @sqlite3.Text(channel_id)])
    let found = if step_stmt(find_stmt) {
      Some(col_str(find_stmt, 0))
    } else {
      None
    }
    finalize_stmt(find_stmt)
    match found {
      Some(fid) => fid
      None => "pl_\{@plugin_kit.random_hex(8)}"
    }
  }

  let exist_stmt = prepare_stmt(
    self.conn,
    "SELECT created_at FROM publish_links WHERE id = ?",
  )
  bind_all(exist_stmt, [@sqlite3.Text(link_id)])
  let prev_created = if step_stmt(exist_stmt) {
    Some(col_int64(exist_stmt, 0))
  } else {
    None
  }
  finalize_stmt(exist_stmt)

  let created_at = match prev_created {
    Some(ts) => ts
    None => now
  }

  let upsert_stmt = prepare_stmt(
    self.conn,
    "INSERT OR REPLACE INTO publish_links (id, content_id, channel_id, url, views, likes, comments, shares, snapshot_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_all(upsert_stmt, [
    @sqlite3.Text(link_id),
    @sqlite3.Text(content_id),
    @sqlite3.Text(channel_id),
    @sqlite3.Text(url),
    @sqlite3.Integer(views.to_int64()),
    @sqlite3.Integer(likes.to_int64()),
    @sqlite3.Integer(comments.to_int64()),
    @sqlite3.Integer(shares.to_int64()),
    @sqlite3.Text(snap),
    @sqlite3.Integer(created_at),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(upsert_stmt)
  finalize_stmt(upsert_stmt)

  // Ensure channel_id is included on content if missing
  if !existing_content.channel_ids.contains(channel_id) {
    let updated_channels = existing_content.channel_ids.copy()
    updated_channels.push(channel_id)
    let ch_stmt = prepare_stmt(
      self.conn,
      "UPDATE contents SET channel_ids_json = ?, updated_at = ? WHERE id = ?",
    )
    bind_all(ch_stmt, [
      @sqlite3.Text(encode_string_array_json(updated_channels)),
      @sqlite3.Integer(now),
      @sqlite3.Text(content_id),
    ])
    let _ = step_stmt(ch_stmt)
    finalize_stmt(ch_stmt)
  }

  if input.mark_published && existing_content.status != "published" {
    let _ = self.transition_content(
      content_id,
      "publish",
      "published",
      "回填发布链接并标记已发布：\{url}",
      user,
    )
  }

  let link_rec : PublishLinkRecord = {
    id: link_id,
    content_id,
    channel_id,
    url,
    views,
    likes,
    comments,
    shares,
    snapshot_at: snap,
    created_at,
    updated_at: now,
  }
  let updated_content = match self.get_content_by_id(content_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("内容排期不存在")
  }
  (link_rec, updated_content)
}

///|
pub fn Store::delete_publish_link(
  self : Store,
  content_id : String,
  link_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM publish_links WHERE id = ? AND content_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(link_id), @sqlite3.Text(content_id)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::save_attachment(
  self : Store,
  att : AttachmentRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO content_attachments (id, content_id, filename, stored_name, content_type, size, is_image, uploaded_by, uploaded_by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(att.id),
    @sqlite3.Text(att.content_id),
    @sqlite3.Text(att.filename),
    @sqlite3.Text(att.stored_name),
    @sqlite3.Text(att.content_type),
    @sqlite3.Integer(att.size.to_int64()),
    @sqlite3.Integer(bool_to_i64(att.is_image)),
    @sqlite3.Integer(att.uploaded_by.to_int64()),
    @sqlite3.Text(att.uploaded_by_name),
    @sqlite3.Integer(att.created_at),
  ])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::list_attachments_for(
  self : Store,
  content_id : String,
) -> Array[AttachmentRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, content_id, filename, stored_name, content_type, size, is_image, uploaded_by, uploaded_by_name, created_at FROM content_attachments WHERE content_id = ? ORDER BY created_at DESC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(content_id)])
  let out : Array[AttachmentRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      content_id: col_str(stmt, 1),
      filename: col_str(stmt, 2),
      stored_name: col_str(stmt, 3),
      content_type: col_str(stmt, 4),
      size: col_int(stmt, 5),
      is_image: col_int(stmt, 6) != 0,
      uploaded_by: col_int(stmt, 7),
      uploaded_by_name: col_str(stmt, 8),
      created_at: col_int64(stmt, 9),
    })
  }
  out
}

///|
pub fn Store::get_attachment_by_id(
  self : Store,
  att_id : String,
) -> AttachmentRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, content_id, filename, stored_name, content_type, size, is_image, uploaded_by, uploaded_by_name, created_at FROM content_attachments WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(att_id)])
  if step_stmt(stmt) {
    Some({
      id: col_str(stmt, 0),
      content_id: col_str(stmt, 1),
      filename: col_str(stmt, 2),
      stored_name: col_str(stmt, 3),
      content_type: col_str(stmt, 4),
      size: col_int(stmt, 5),
      is_image: col_int(stmt, 6) != 0,
      uploaded_by: col_int(stmt, 7),
      uploaded_by_name: col_str(stmt, 8),
      created_at: col_int64(stmt, 9),
    })
  } else {
    None
  }
}

///|
pub fn Store::delete_attachment(
  self : Store,
  content_id : String,
  att_id : String,
) -> AttachmentRecord? raise @plugin_kit.ApiFail {
  let existing = self.get_attachment_by_id(att_id)
  match existing {
    Some(a) if a.content_id == content_id => {
      let stmt = prepare_stmt(
        self.conn,
        "DELETE FROM content_attachments WHERE id = ?",
      )
      defer finalize_stmt(stmt)
      bind_all(stmt, [@sqlite3.Text(att_id)])
      let _ = step_stmt(stmt)
      Some(a)
    }
    _ => None
  }
}

// =============================================================================
// Overdue Tracking
// =============================================================================

///|
pub fn Store::list_overdue_for_reminder(
  self : Store,
  now_ms : Int64,
  cooldown_ms : Int64,
) -> (Int32, Array[ContentRecord]) raise @plugin_kit.ApiFail {
  let all = self.list_contents(overdue_only=true, now_ms~)
  let total_overdue = all.length()
  let due : Array[ContentRecord] = []
  for item in all {
    if item.overdue_reminded_at <= 0L ||
      now_ms - item.overdue_reminded_at >= cooldown_ms {
      due.push(item)
    }
  }
  (total_overdue, due)
}

///|
pub fn Store::mark_overdue_reminded(
  self : Store,
  content_id : String,
  now_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE contents SET overdue_reminded_at = ?, remind_count = remind_count + 1, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Integer(now_ms),
    @sqlite3.Integer(now_ms),
    @sqlite3.Text(content_id),
  ])
  let _ = step_stmt(stmt)
}

// =============================================================================
// Public Share Links
// =============================================================================

///|
pub fn Store::list_shares(
  self : Store,
) -> Array[ShareLinkRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, token, title, description, enabled, passcode, channel_ids_json, statuses_json, created_by, created_at, updated_at FROM share_links ORDER BY created_at DESC",
  )
  defer finalize_stmt(stmt)
  let out : Array[ShareLinkRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      token: col_str(stmt, 1),
      title: col_str(stmt, 2),
      description: col_str(stmt, 3),
      enabled: col_int(stmt, 4) != 0,
      passcode: col_str(stmt, 5),
      channel_ids: parse_string_array_json(col_str(stmt, 6)),
      statuses: parse_string_array_json(col_str(stmt, 7)),
      created_by: col_int(stmt, 8),
      created_at: col_int64(stmt, 9),
      updated_at: col_int64(stmt, 10),
    })
  }
  out
}

///|
pub fn Store::get_share_by_token(
  self : Store,
  token : String,
) -> ShareLinkRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, token, title, description, enabled, passcode, channel_ids_json, statuses_json, created_by, created_at, updated_at FROM share_links WHERE token = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(token)])
  if step_stmt(stmt) {
    Some({
      id: col_str(stmt, 0),
      token: col_str(stmt, 1),
      title: col_str(stmt, 2),
      description: col_str(stmt, 3),
      enabled: col_int(stmt, 4) != 0,
      passcode: col_str(stmt, 5),
      channel_ids: parse_string_array_json(col_str(stmt, 6)),
      statuses: parse_string_array_json(col_str(stmt, 7)),
      created_by: col_int(stmt, 8),
      created_at: col_int64(stmt, 9),
      updated_at: col_int64(stmt, 10),
    })
  } else {
    None
  }
}

///|
pub fn Store::get_share_by_id(
  self : Store,
  id : String,
) -> ShareLinkRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, token, title, description, enabled, passcode, channel_ids_json, statuses_json, created_by, created_at, updated_at FROM share_links WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some({
      id: col_str(stmt, 0),
      token: col_str(stmt, 1),
      title: col_str(stmt, 2),
      description: col_str(stmt, 3),
      enabled: col_int(stmt, 4) != 0,
      passcode: col_str(stmt, 5),
      channel_ids: parse_string_array_json(col_str(stmt, 6)),
      statuses: parse_string_array_json(col_str(stmt, 7)),
      created_by: col_int(stmt, 8),
      created_at: col_int64(stmt, 9),
      updated_at: col_int64(stmt, 10),
    })
  } else {
    None
  }
}

///|
pub async fn Store::create_share(
  self : Store,
  input : SaveShareInput,
  user : AuthUser,
) -> ShareLinkRecord raise @plugin_kit.ApiFail {
  let id = "shr_\{@plugin_kit.random_hex(6)}"
  let token = @plugin_kit.random_hex(10)
  let title = if input.title.trim().to_owned() != "" {
    input.title.trim().to_owned()
  } else {
    "内容排期共享视图"
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO share_links (id, token, title, description, enabled, passcode, channel_ids_json, statuses_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(token),
    @sqlite3.Text(title),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Integer(bool_to_i64(input.enabled)),
    @sqlite3.Text(input.passcode.trim().to_owned()),
    @sqlite3.Text(encode_string_array_json(input.channel_ids)),
    @sqlite3.Text(encode_string_array_json(input.statuses)),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  {
    id,
    token,
    title,
    description: input.description.trim().to_owned(),
    enabled: input.enabled,
    passcode: input.passcode.trim().to_owned(),
    channel_ids: input.channel_ids,
    statuses: input.statuses,
    created_by: user.userid,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::update_share(
  self : Store,
  id : String,
  input : SaveShareInput,
) -> ShareLinkRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_share_by_id(id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("分享链接不存在")
  }
  let title = if input.title.trim().to_owned() != "" {
    input.title.trim().to_owned()
  } else {
    existing.title
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE share_links SET title = ?, description = ?, enabled = ?, passcode = ?, channel_ids_json = ?, statuses_json = ?, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(title),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Integer(bool_to_i64(input.enabled)),
    @sqlite3.Text(input.passcode.trim().to_owned()),
    @sqlite3.Text(encode_string_array_json(input.channel_ids)),
    @sqlite3.Text(encode_string_array_json(input.statuses)),
    @sqlite3.Integer(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  {
    ..existing,
    title,
    description: input.description.trim().to_owned(),
    enabled: input.enabled,
    passcode: input.passcode.trim().to_owned(),
    channel_ids: input.channel_ids,
    statuses: input.statuses,
    updated_at: now,
  }
}

///|
pub fn Store::delete_share(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "DELETE FROM share_links WHERE id = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
}

// =============================================================================
// KPI, Output Analytics & CSV Export
// =============================================================================

///|
fn is_on_time_publish(item : ContentRecord) -> Bool {
  if item.status != "published" {
    return false
  }
  if item.planned_ts <= 0L || item.published_ts <= 0L {
    return true
  }
  // Within 24h grace of planned timestamp counts as on-time
  item.published_ts <= item.planned_ts + 86_400_000L
}

///|
pub fn Store::compute_kpis(
  self : Store,
  now_ms~ : Int64 = 0L,
) -> KpiSummary raise @plugin_kit.ApiFail {
  let effective_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let cur_month = year_month_from_ms(effective_now)
  let items = self.list_contents(now_ms=effective_now)
  let mut idea = 0
  let mut drafting = 0
  let mut review = 0
  let mut scheduled = 0
  let mut published = 0
  let mut archived = 0
  let mut overdue = 0
  let mut this_month_total = 0
  let mut this_month_published = 0
  let mut published_on_time = 0

  for item in items {
    match item.status {
      "idea" => idea += 1
      "drafting" => drafting += 1
      "review" => review += 1
      "scheduled" => scheduled += 1
      "published" => {
        published += 1
        if is_on_time_publish(item) {
          published_on_time += 1
        }
      }
      "archived" => archived += 1
      _ => ()
    }
    if is_content_overdue(item.status, item.planned_ts, effective_now) {
      overdue += 1
    }
    let item_month = if item.planned_at.length() >= 7 {
      item.planned_at[0:7].to_owned()
    } else {
      year_month_from_ms(item.created_at)
    }
    if item_month == cur_month && item.status != "archived" {
      this_month_total += 1
      if item.status == "published" {
        this_month_published += 1
      }
    }
  }
  let on_time_rate = if published > 0 {
    (published_on_time.to_double() * 1000.0 / published.to_double()).round() /
    10.0
  } else {
    100.0
  }
  {
    total: items.length(),
    idea,
    drafting,
    review,
    scheduled,
    published,
    archived,
    overdue,
    this_month_total,
    this_month_published,
    on_time_rate,
  }
}

///|
fn build_recent_months(now_ms : Int64, count : Int32) -> Array[String] {
  let dt = @plugin_kit.unix_ms_to_datetime(now_ms)
  let mut y = dt.year
  let mut m = dt.month
  let rev : Array[String] = []
  let n = if count < 1 { 6 } else if count > 12 { 12 } else { count }
  for _ in 0..<n {
    rev.push("\{y}-\{pad2(m)}")
    m -= 1
    if m <= 0 {
      m = 12
      y -= 1
    }
  }
  let out : Array[String] = []
  for i in 0..<rev.length() {
    out.push(rev[rev.length() - 1 - i])
  }
  out
}

///|
// =============================================================================
// Content Templates CRUD
// =============================================================================

///|
pub fn Store::list_templates(
  self : Store,
) -> Array[ContentTemplateRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, category, description, default_channel_ids_json, default_tags_json, title_pattern, summary_template, body_template, is_builtin, created_by, created_at, updated_at FROM content_templates ORDER BY is_builtin DESC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  let out : Array[ContentTemplateRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      category: col_str(stmt, 2),
      description: col_str(stmt, 3),
      default_channel_ids: parse_string_array_json(col_str(stmt, 4)),
      default_tags: parse_string_array_json(col_str(stmt, 5)),
      title_pattern: col_str(stmt, 6),
      summary_template: col_str(stmt, 7),
      body_template: col_str(stmt, 8),
      is_builtin: col_int(stmt, 9) != 0,
      created_by: col_int(stmt, 10),
      created_at: col_int64(stmt, 11),
      updated_at: col_int64(stmt, 12),
    })
  }
  out
}

///|
pub fn Store::get_template_by_id(
  self : Store,
  id : String,
) -> ContentTemplateRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, category, description, default_channel_ids_json, default_tags_json, title_pattern, summary_template, body_template, is_builtin, created_by, created_at, updated_at FROM content_templates WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      category: col_str(stmt, 2),
      description: col_str(stmt, 3),
      default_channel_ids: parse_string_array_json(col_str(stmt, 4)),
      default_tags: parse_string_array_json(col_str(stmt, 5)),
      title_pattern: col_str(stmt, 6),
      summary_template: col_str(stmt, 7),
      body_template: col_str(stmt, 8),
      is_builtin: col_int(stmt, 9) != 0,
      created_by: col_int(stmt, 10),
      created_at: col_int64(stmt, 11),
      updated_at: col_int64(stmt, 12),
    })
  } else {
    None
  }
}

///|
pub async fn Store::create_template(
  self : Store,
  input : SaveTemplateInput,
  user : AuthUser,
) -> ContentTemplateRecord raise @plugin_kit.ApiFail {
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "模板名称不能为空")
  }
  let id = "tpl_\{@plugin_kit.random_hex(6)}"
  let cat = normalize_template_category(input.category)
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO content_templates (id, name, category, description, default_channel_ids_json, default_tags_json, title_pattern, summary_template, body_template, is_builtin, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(name),
    @sqlite3.Text(cat),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Text(encode_string_array_json(input.default_channel_ids)),
    @sqlite3.Text(encode_string_array_json(input.default_tags)),
    @sqlite3.Text(input.title_pattern.trim().to_owned()),
    @sqlite3.Text(input.summary_template.trim().to_owned()),
    @sqlite3.Text(input.body_template),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  {
    id,
    name,
    category: cat,
    description: input.description.trim().to_owned(),
    default_channel_ids: input.default_channel_ids,
    default_tags: input.default_tags,
    title_pattern: input.title_pattern.trim().to_owned(),
    summary_template: input.summary_template.trim().to_owned(),
    body_template: input.body_template,
    is_builtin: false,
    created_by: user.userid,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::update_template(
  self : Store,
  id : String,
  input : SaveTemplateInput,
) -> ContentTemplateRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_template_by_id(id) {
    Some(t) => t
    None => raise @plugin_kit.NotFound("内容模板不存在")
  }
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "模板名称不能为空")
  }
  let cat = normalize_template_category(input.category)
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE content_templates SET name = ?, category = ?, description = ?, default_channel_ids_json = ?, default_tags_json = ?, title_pattern = ?, summary_template = ?, body_template = ?, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(name),
    @sqlite3.Text(cat),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Text(encode_string_array_json(input.default_channel_ids)),
    @sqlite3.Text(encode_string_array_json(input.default_tags)),
    @sqlite3.Text(input.title_pattern.trim().to_owned()),
    @sqlite3.Text(input.summary_template.trim().to_owned()),
    @sqlite3.Text(input.body_template),
    @sqlite3.Integer(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  {
    ..existing,
    name,
    category: cat,
    description: input.description.trim().to_owned(),
    default_channel_ids: input.default_channel_ids,
    default_tags: input.default_tags,
    title_pattern: input.title_pattern.trim().to_owned(),
    summary_template: input.summary_template.trim().to_owned(),
    body_template: input.body_template,
    updated_at: now,
  }
}

///|
pub fn Store::delete_template(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_template_by_id(id) is None {
    raise @plugin_kit.NotFound("内容模板不存在")
  }
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM content_templates WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
}

// =============================================================================
// Sensitive Words & Compliance Self-Check
// =============================================================================

///|
pub fn Store::list_sensitive_words(
  self : Store,
) -> Array[SensitiveWordRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, word, severity, category, suggestion, is_builtin, created_by, created_at, updated_at FROM sensitive_words ORDER BY CASE severity WHEN 'high' THEN 0 ELSE 1 END ASC, created_at DESC",
  )
  defer finalize_stmt(stmt)
  let out : Array[SensitiveWordRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      word: col_str(stmt, 1),
      severity: col_str(stmt, 2),
      category: col_str(stmt, 3),
      suggestion: col_str(stmt, 4),
      is_builtin: col_int(stmt, 5) != 0,
      created_by: col_int(stmt, 6),
      created_at: col_int64(stmt, 7),
      updated_at: col_int64(stmt, 8),
    })
  }
  out
}

///|
pub fn Store::get_sensitive_word_by_id(
  self : Store,
  id : String,
) -> SensitiveWordRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, word, severity, category, suggestion, is_builtin, created_by, created_at, updated_at FROM sensitive_words WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some({
      id: col_str(stmt, 0),
      word: col_str(stmt, 1),
      severity: col_str(stmt, 2),
      category: col_str(stmt, 3),
      suggestion: col_str(stmt, 4),
      is_builtin: col_int(stmt, 5) != 0,
      created_by: col_int(stmt, 6),
      created_at: col_int64(stmt, 7),
      updated_at: col_int64(stmt, 8),
    })
  } else {
    None
  }
}

///|
pub async fn Store::create_sensitive_word(
  self : Store,
  input : SaveSensitiveWordInput,
  user : AuthUser,
) -> SensitiveWordRecord raise @plugin_kit.ApiFail {
  let word = input.word.trim().to_owned()
  if word == "" {
    raise @plugin_kit.BadRequest("WORD_REQUIRED", "违禁词/敏感词不能为空")
  }
  let dup = prepare_stmt(
    self.conn,
    "SELECT id FROM sensitive_words WHERE LOWER(word) = LOWER(?)",
  )
  bind_all(dup, [@sqlite3.Text(word)])
  let exists = step_stmt(dup)
  finalize_stmt(dup)
  if exists {
    raise @plugin_kit.Conflict("WORD_EXISTS", "该违禁词已存在于词库中")
  }
  let id = "sw_\{@plugin_kit.random_hex(6)}"
  let sev = normalize_severity(input.severity)
  let cat = normalize_word_category(input.category)
  let sug = input.suggestion.trim().to_owned()
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO sensitive_words (id, word, severity, category, suggestion, is_builtin, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(word),
    @sqlite3.Text(sev),
    @sqlite3.Text(cat),
    @sqlite3.Text(sug),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  {
    id,
    word,
    severity: sev,
    category: cat,
    suggestion: sug,
    is_builtin: false,
    created_by: user.userid,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::update_sensitive_word(
  self : Store,
  id : String,
  input : SaveSensitiveWordInput,
) -> SensitiveWordRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_sensitive_word_by_id(id) {
    Some(w) => w
    None => raise @plugin_kit.NotFound("违禁词记录不存在")
  }
  let word = input.word.trim().to_owned()
  if word == "" {
    raise @plugin_kit.BadRequest("WORD_REQUIRED", "违禁词/敏感词不能为空")
  }
  let sev = normalize_severity(input.severity)
  let cat = normalize_word_category(input.category)
  let sug = input.suggestion.trim().to_owned()
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE sensitive_words SET word = ?, severity = ?, category = ?, suggestion = ?, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(word),
    @sqlite3.Text(sev),
    @sqlite3.Text(cat),
    @sqlite3.Text(sug),
    @sqlite3.Integer(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  {
    ..existing,
    word,
    severity: sev,
    category: cat,
    suggestion: sug,
    updated_at: now,
  }
}

///|
pub fn Store::delete_sensitive_word(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_sensitive_word_by_id(id) is None {
    raise @plugin_kit.NotFound("违禁词记录不存在")
  }
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM sensitive_words WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::check_compliance(
  self : Store,
  title : String,
  summary : String,
  body : String,
) -> ComplianceCheckResult raise @plugin_kit.ApiFail {
  let words = self.list_sensitive_words()
  let matches : Array[ComplianceMatch] = []
  let mut high_count = 0
  let mut medium_count = 0
  for w in words {
    let c_title = count_substring_occurrences(title, w.word)
    let c_summary = count_substring_occurrences(summary, w.word)
    let c_body = count_substring_occurrences(body, w.word)
    let total = c_title + c_summary + c_body
    if total > 0 {
      let fields : Array[String] = []
      if c_title > 0 {
        fields.push("title")
      }
      if c_summary > 0 {
        fields.push("summary")
      }
      if c_body > 0 {
        fields.push("body")
      }
      if w.severity == "high" {
        high_count += total
      } else {
        medium_count += total
      }
      matches.push({
        word_id: w.id,
        word: w.word,
        severity: w.severity,
        category: w.category,
        suggestion: w.suggestion,
        count: total,
        fields,
      })
    }
  }
  { passed: high_count == 0, high_count, medium_count, matches }
}

// =============================================================================
// Marketing Campaigns CRUD
// =============================================================================

///|
pub fn Store::list_campaigns(
  self : Store,
) -> Array[CampaignRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, description, start_date, end_date, target_count, target_views, color, owner_userid, owner_name, owner_avatar, status, created_by, created_at, updated_at FROM campaigns ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'planning' THEN 1 ELSE 2 END ASC, created_at DESC",
  )
  defer finalize_stmt(stmt)
  let out : Array[CampaignRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      description: col_str(stmt, 2),
      start_date: col_str(stmt, 3),
      end_date: col_str(stmt, 4),
      target_count: col_int(stmt, 5),
      target_views: col_int(stmt, 6),
      color: col_str(stmt, 7),
      owner_userid: col_int(stmt, 8),
      owner_name: col_str(stmt, 9),
      owner_avatar: col_str(stmt, 10),
      status: col_str(stmt, 11),
      created_by: col_int(stmt, 12),
      created_at: col_int64(stmt, 13),
      updated_at: col_int64(stmt, 14),
    })
  }
  out
}

///|
pub fn Store::get_campaign_by_id(
  self : Store,
  id : String,
) -> CampaignRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, description, start_date, end_date, target_count, target_views, color, owner_userid, owner_name, owner_avatar, status, created_by, created_at, updated_at FROM campaigns WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      description: col_str(stmt, 2),
      start_date: col_str(stmt, 3),
      end_date: col_str(stmt, 4),
      target_count: col_int(stmt, 5),
      target_views: col_int(stmt, 6),
      color: col_str(stmt, 7),
      owner_userid: col_int(stmt, 8),
      owner_name: col_str(stmt, 9),
      owner_avatar: col_str(stmt, 10),
      status: col_str(stmt, 11),
      created_by: col_int(stmt, 12),
      created_at: col_int64(stmt, 13),
      updated_at: col_int64(stmt, 14),
    })
  } else {
    None
  }
}

///|
pub async fn Store::create_campaign(
  self : Store,
  input : SaveCampaignInput,
  user : AuthUser,
) -> CampaignRecord raise @plugin_kit.ApiFail {
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "营销战役名称不能为空")
  }
  let id = "cmp_\{@plugin_kit.random_hex(6)}"
  let color = normalize_hex_color(input.color, fallback="#2F7AE5")
  let st = normalize_campaign_status(input.status)
  let tcnt = if input.target_count > 0 { input.target_count } else { 10 }
  let tviews = if input.target_views > 0 { input.target_views } else { 50000 }
  let ouid = if input.owner_userid > 0 { input.owner_userid } else { user.userid }
  let oname = if input.owner_name.trim().to_owned() != "" {
    input.owner_name.trim().to_owned()
  } else if ouid == user.userid {
    user.nickname
  } else {
    "成员#\{ouid}"
  }
  let oavatar = if input.owner_avatar != "" {
    input.owner_avatar
  } else if ouid == user.userid {
    user.avatar
  } else {
    ""
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO campaigns (id, name, description, start_date, end_date, target_count, target_views, color, owner_userid, owner_name, owner_avatar, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(name),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Text(input.start_date.trim().to_owned()),
    @sqlite3.Text(input.end_date.trim().to_owned()),
    @sqlite3.Integer(tcnt.to_int64()),
    @sqlite3.Integer(tviews.to_int64()),
    @sqlite3.Text(color),
    @sqlite3.Integer(ouid.to_int64()),
    @sqlite3.Text(oname),
    @sqlite3.Text(oavatar),
    @sqlite3.Text(st),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  {
    id,
    name,
    description: input.description.trim().to_owned(),
    start_date: input.start_date.trim().to_owned(),
    end_date: input.end_date.trim().to_owned(),
    target_count: tcnt,
    target_views: tviews,
    color,
    owner_userid: ouid,
    owner_name: oname,
    owner_avatar: oavatar,
    status: st,
    created_by: user.userid,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::update_campaign(
  self : Store,
  id : String,
  input : SaveCampaignInput,
) -> CampaignRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_campaign_by_id(id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("营销战役不存在")
  }
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "营销战役名称不能为空")
  }
  let color = normalize_hex_color(input.color, fallback=existing.color)
  let st = normalize_campaign_status(input.status)
  let tcnt = if input.target_count > 0 {
    input.target_count
  } else {
    existing.target_count
  }
  let tviews = if input.target_views > 0 {
    input.target_views
  } else {
    existing.target_views
  }
  let ouid = if input.owner_userid > 0 {
    input.owner_userid
  } else {
    existing.owner_userid
  }
  let oname = if input.owner_name.trim().to_owned() != "" {
    input.owner_name.trim().to_owned()
  } else {
    existing.owner_name
  }
  let oavatar = if input.owner_avatar != "" {
    input.owner_avatar
  } else {
    existing.owner_avatar
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE campaigns SET name = ?, description = ?, start_date = ?, end_date = ?, target_count = ?, target_views = ?, color = ?, owner_userid = ?, owner_name = ?, owner_avatar = ?, status = ?, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(name),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Text(input.start_date.trim().to_owned()),
    @sqlite3.Text(input.end_date.trim().to_owned()),
    @sqlite3.Integer(tcnt.to_int64()),
    @sqlite3.Integer(tviews.to_int64()),
    @sqlite3.Text(color),
    @sqlite3.Integer(ouid.to_int64()),
    @sqlite3.Text(oname),
    @sqlite3.Text(oavatar),
    @sqlite3.Text(st),
    @sqlite3.Integer(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  {
    ..existing,
    name,
    description: input.description.trim().to_owned(),
    start_date: input.start_date.trim().to_owned(),
    end_date: input.end_date.trim().to_owned(),
    target_count: tcnt,
    target_views: tviews,
    color,
    owner_userid: ouid,
    owner_name: oname,
    owner_avatar: oavatar,
    status: st,
    updated_at: now,
  }
}

///|
pub fn Store::delete_campaign(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_campaign_by_id(id) is None {
    raise @plugin_kit.NotFound("营销战役不存在")
  }
  let clear_stmt = prepare_stmt(
    self.conn,
    "UPDATE contents SET campaign_id = '' WHERE campaign_id = ?",
  )
  bind_all(clear_stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(clear_stmt)
  finalize_stmt(clear_stmt)

  let stmt = prepare_stmt(self.conn, "DELETE FROM campaigns WHERE id = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
}

// =============================================================================
// KPI, Output Analytics & Multi-Month Campaign Retrospective
// =============================================================================

///|
fn range_cutoff_ms(range_str : String, now_ms : Int64) -> (String, Int64, Int32) {
  let day_ms : Int64 = 86_400_000L
  match range_str.trim().to_owned().to_lower() {
    "30d" => ("30d", now_ms - 30L * day_ms, 3)
    "90d" => ("90d", now_ms - 90L * day_ms, 4)
    "180d" => ("180d", now_ms - 180L * day_ms, 6)
    "all" => ("all", 0L, 6)
    _ => ("180d", now_ms - 180L * day_ms, 6)
  }
}

///|
fn item_in_range(item : ContentRecord, cutoff_ms : Int64) -> Bool {
  if cutoff_ms <= 0L {
    return true
  }
  let ref_ts = if item.planned_ts > 0L {
    item.planned_ts
  } else if item.published_ts > 0L {
    item.published_ts
  } else {
    item.created_at
  }
  ref_ts >= cutoff_ms
}

///|
pub fn Store::build_analytics_json(
  self : Store,
  months_count~ : Int32 = 6,
  month_filter~ : String = "",
  range_filter~ : String = "180d",
  now_ms~ : Int64 = 0L,
) -> Json raise @plugin_kit.ApiFail {
  let effective_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let all_items = self.list_contents(now_ms=effective_now)
  let channels = self.list_channels()
  let campaigns = self.list_campaigns()
  let kpis = self.compute_kpis(now_ms=effective_now)

  let (norm_range, cutoff_ms, range_months) = range_cutoff_ms(
    range_filter,
    effective_now,
  )
  let eff_months = if months_count > 0 && range_filter == "" {
    months_count
  } else if months_count != 6 {
    months_count
  } else {
    range_months
  }

  // Filtered set for channel, member & campaign retrospective
  let scoped_items : Array[ContentRecord] = []
  let mf = month_filter.trim().to_owned()
  for item in all_items {
    if item.status == "archived" {
      continue
    }
    if mf != "" && mf != "all" {
      let im = if item.planned_at.length() >= 7 {
        item.planned_at[0:7].to_owned()
      } else {
        year_month_from_ms(item.created_at)
      }
      if im != mf {
        continue
      }
    } else if !item_in_range(item, cutoff_ms) {
      continue
    }
    scoped_items.push(item)
  }

  // Range aggregate totals
  let mut range_total = 0
  let mut range_published = 0
  let mut range_views = 0
  let mut range_likes = 0
  let mut range_comments = 0
  let mut range_shares = 0
  for item in scoped_items {
    range_total += 1
    if item.status == "published" {
      range_published += 1
    }
    for lk in item.publish_links {
      range_views += lk.views
      range_likes += lk.likes
      range_comments += lk.comments
      range_shares += lk.shares
    }
  }

  // Monthly trend (last N months)
  let recent_months = build_recent_months(effective_now, eff_months)
  let monthly_arr : Array[Json] = []
  for ym in recent_months {
    let mut planned = 0
    let mut published = 0
    let mut overdue = 0
    let mut views = 0
    for item in all_items {
      if item.status == "archived" {
        continue
      }
      let im = if item.planned_at.length() >= 7 {
        item.planned_at[0:7].to_owned()
      } else {
        year_month_from_ms(item.created_at)
      }
      if im != ym {
        continue
      }
      planned += 1
      if item.status == "published" {
        published += 1
      }
      if is_content_overdue(item.status, item.planned_ts, effective_now) {
        overdue += 1
      }
      for lk in item.publish_links {
        views += lk.views
      }
    }
    let mobj : Map[String, Json] = Map([])
    mobj["month"] = Json::string(ym)
    mobj["planned"] = Json::number(planned.to_double())
    mobj["published"] = Json::number(published.to_double())
    mobj["overdue"] = Json::number(overdue.to_double())
    mobj["views"] = Json::number(views.to_double())
    monthly_arr.push(Json::object(mobj))
  }

  // Channel stats with contribution share
  let channel_arr : Array[Json] = []
  let ch_name_map : Map[String, String] = Map([])
  let ch_color_map : Map[String, String] = Map([])
  for ch in channels {
    ch_name_map[ch.id] = ch.name
    ch_color_map[ch.id] = ch.color
    let mut total = 0
    let mut published = 0
    let mut on_time = 0
    let mut overdue = 0
    let mut views = 0
    let mut likes = 0
    let mut comments = 0
    let mut shares = 0
    for item in scoped_items {
      if !item.channel_ids.contains(ch.id) {
        continue
      }
      total += 1
      if item.status == "published" {
        published += 1
        if is_on_time_publish(item) {
          on_time += 1
        }
      }
      if is_content_overdue(item.status, item.planned_ts, effective_now) {
        overdue += 1
      }
      for lk in item.publish_links {
        if lk.channel_id == ch.id {
          views += lk.views
          likes += lk.likes
          comments += lk.comments
          shares += lk.shares
        }
      }
    }
    let rate = if published > 0 {
      (on_time.to_double() * 1000.0 / published.to_double()).round() / 10.0
    } else {
      0.0
    }
    let views_share = if range_views > 0 {
      (views.to_double() * 1000.0 / range_views.to_double()).round() / 10.0
    } else {
      0.0
    }
    let cobj : Map[String, Json] = Map([])
    cobj["channelId"] = Json::string(ch.id)
    cobj["name"] = Json::string(ch.name)
    cobj["color"] = Json::string(ch.color)
    cobj["platformType"] = Json::string(ch.platform_type)
    cobj["total"] = Json::number(total.to_double())
    cobj["published"] = Json::number(published.to_double())
    cobj["onTime"] = Json::number(on_time.to_double())
    cobj["onTimeRate"] = Json::number(rate)
    cobj["overdue"] = Json::number(overdue.to_double())
    cobj["views"] = Json::number(views.to_double())
    cobj["viewsShare"] = Json::number(views_share)
    cobj["likes"] = Json::number(likes.to_double())
    cobj["comments"] = Json::number(comments.to_double())
    cobj["shares"] = Json::number(shares.to_double())
    channel_arr.push(Json::object(cobj))
  }

  // Campaign Retrospective Breakdown
  let campaign_arr : Array[Json] = []
  for cmp in campaigns {
    let mut actual_count = 0
    let mut published_count = 0
    let mut views = 0
    let mut likes = 0
    let mut comments = 0
    let mut shares = 0
    let ch_counts : Map[String, Int32] = Map([])
    let ch_views : Map[String, Int32] = Map([])
    let ch_keys : Array[String] = []

    for item in scoped_items {
      if item.campaign_id != cmp.id {
        continue
      }
      actual_count += 1
      if item.status == "published" {
        published_count += 1
      }
      for cid in item.channel_ids {
        if !ch_keys.contains(cid) {
          ch_keys.push(cid)
        }
        ch_counts[cid] = ch_counts.get(cid).unwrap_or(0) + 1
      }
      for lk in item.publish_links {
        views += lk.views
        likes += lk.likes
        comments += lk.comments
        shares += lk.shares
        if !ch_keys.contains(lk.channel_id) {
          ch_keys.push(lk.channel_id)
        }
        ch_views[lk.channel_id] = ch_views.get(lk.channel_id).unwrap_or(0) +
          lk.views
      }
    }

    let count_progress = if cmp.target_count > 0 {
      (published_count.to_double() * 1000.0 / cmp.target_count.to_double()).round() /
      10.0
    } else {
      0.0
    }
    let views_progress = if cmp.target_views > 0 {
      (views.to_double() * 1000.0 / cmp.target_views.to_double()).round() / 10.0
    } else {
      0.0
    }

    ch_keys.sort_by(fn(a, b) {
      let va = ch_views.get(a).unwrap_or(0)
      let vb = ch_views.get(b).unwrap_or(0)
      if va != vb {
        return vb - va
      }
      ch_counts.get(b).unwrap_or(0) - ch_counts.get(a).unwrap_or(0)
    })

    let mut total_ch_slots = 0
    for cid in ch_keys {
      total_ch_slots += ch_counts.get(cid).unwrap_or(0)
    }

    let breakdown_arr : Array[Json] = []
    for cid in ch_keys {
      let cv = ch_views.get(cid).unwrap_or(0)
      let cc = ch_counts.get(cid).unwrap_or(0)
      let share_pct = if views > 0 {
        (cv.to_double() * 1000.0 / views.to_double()).round() / 10.0
      } else if total_ch_slots > 0 {
        (cc.to_double() * 1000.0 / total_ch_slots.to_double()).round() / 10.0
      } else {
        0.0
      }
      let bobj : Map[String, Json] = Map([])
      bobj["channelId"] = Json::string(cid)
      bobj["name"] = Json::string(ch_name_map.get(cid).unwrap_or(cid))
      bobj["color"] = Json::string(ch_color_map.get(cid).unwrap_or("#2F7AE5"))
      bobj["count"] = Json::number(cc.to_double())
      bobj["views"] = Json::number(cv.to_double())
      bobj["sharePct"] = Json::number(share_pct)
      breakdown_arr.push(Json::object(bobj))
    }

    let cobj : Map[String, Json] = Map([])
    cobj["campaignId"] = Json::string(cmp.id)
    cobj["name"] = Json::string(cmp.name)
    cobj["description"] = Json::string(cmp.description)
    cobj["color"] = Json::string(cmp.color)
    cobj["status"] = Json::string(cmp.status)
    cobj["startDate"] = Json::string(cmp.start_date)
    cobj["endDate"] = Json::string(cmp.end_date)
    cobj["ownerUserid"] = Json::number(cmp.owner_userid.to_double())
    cobj["ownerName"] = Json::string(cmp.owner_name)
    cobj["targetCount"] = Json::number(cmp.target_count.to_double())
    cobj["targetViews"] = Json::number(cmp.target_views.to_double())
    cobj["actualCount"] = Json::number(actual_count.to_double())
    cobj["publishedCount"] = Json::number(published_count.to_double())
    cobj["countProgress"] = Json::number(count_progress)
    cobj["views"] = Json::number(views.to_double())
    cobj["viewsProgress"] = Json::number(views_progress)
    cobj["likes"] = Json::number(likes.to_double())
    cobj["comments"] = Json::number(comments.to_double())
    cobj["shares"] = Json::number(shares.to_double())
    cobj["channelBreakdown"] = Json::array(breakdown_arr)
    campaign_arr.push(Json::object(cobj))
  }

  // Member leaderboard (keyed by writer/owner)
  let member_keys : Array[String] = []
  let member_uid : Map[String, Int32] = Map([])
  let member_name : Map[String, String] = Map([])
  let member_avatar : Map[String, String] = Map([])
  let member_total : Map[String, Int32] = Map([])
  let member_pub : Map[String, Int32] = Map([])
  let member_ontime : Map[String, Int32] = Map([])
  let member_overdue : Map[String, Int32] = Map([])
  let member_views : Map[String, Int32] = Map([])

  for item in scoped_items {
    let uid = if item.writer_userid > 0 {
      item.writer_userid
    } else {
      item.owner_userid
    }
    let uname = if item.writer_name != "" {
      item.writer_name
    } else if item.owner_name != "" {
      item.owner_name
    } else if uid > 0 {
      "成员#\{uid}"
    } else {
      "未分配"
    }
    let uavatar = if item.writer_avatar != "" {
      item.writer_avatar
    } else {
      item.owner_avatar
    }
    let key = if uid > 0 { "u:\{uid}" } else { "n:\{uname}" }
    if !member_keys.contains(key) {
      member_keys.push(key)
      member_uid[key] = uid
      member_name[key] = uname
      member_avatar[key] = uavatar
      member_total[key] = 0
      member_pub[key] = 0
      member_ontime[key] = 0
      member_overdue[key] = 0
      member_views[key] = 0
    }
    member_total[key] = member_total.get(key).unwrap_or(0) + 1
    if item.status == "published" {
      member_pub[key] = member_pub.get(key).unwrap_or(0) + 1
      if is_on_time_publish(item) {
        member_ontime[key] = member_ontime.get(key).unwrap_or(0) + 1
      }
    }
    if is_content_overdue(item.status, item.planned_ts, effective_now) {
      member_overdue[key] = member_overdue.get(key).unwrap_or(0) + 1
    }
    let mut item_views = 0
    for lk in item.publish_links {
      item_views += lk.views
    }
    member_views[key] = member_views.get(key).unwrap_or(0) + item_views
  }

  // Sort member_keys descending by published then total
  member_keys.sort_by(fn(a, b) {
    let pa = member_pub.get(a).unwrap_or(0)
    let pb = member_pub.get(b).unwrap_or(0)
    if pa != pb {
      return pb - pa
    }
    member_total.get(b).unwrap_or(0) - member_total.get(a).unwrap_or(0)
  })

  let member_arr : Array[Json] = []
  for key in member_keys {
    let tot = member_total.get(key).unwrap_or(0)
    let pub_cnt = member_pub.get(key).unwrap_or(0)
    let ot = member_ontime.get(key).unwrap_or(0)
    let rate = if pub_cnt > 0 {
      (ot.to_double() * 1000.0 / pub_cnt.to_double()).round() / 10.0
    } else {
      0.0
    }
    let obj : Map[String, Json] = Map([])
    obj["userid"] = Json::number(member_uid.get(key).unwrap_or(0).to_double())
    obj["name"] = Json::string(member_name.get(key).unwrap_or(""))
    obj["avatar"] = Json::string(member_avatar.get(key).unwrap_or(""))
    obj["total"] = Json::number(tot.to_double())
    obj["published"] = Json::number(pub_cnt.to_double())
    obj["onTime"] = Json::number(ot.to_double())
    obj["onTimeRate"] = Json::number(rate)
    obj["overdue"] = Json::number(
      member_overdue.get(key).unwrap_or(0).to_double(),
    )
    obj["views"] = Json::number(member_views.get(key).unwrap_or(0).to_double())
    member_arr.push(Json::object(obj))
  }

  // Overdue rate among scheduled/past-due active items
  let mut due_total = 0
  let mut overdue_cnt = 0
  for item in scoped_items {
    if item.planned_ts > 0L && item.planned_ts < effective_now {
      due_total += 1
      if item.status != "published" {
        overdue_cnt += 1
      }
    }
  }
  let overdue_rate = if due_total > 0 {
    (overdue_cnt.to_double() * 1000.0 / due_total.to_double()).round() / 10.0
  } else {
    0.0
  }

  let totals_obj : Map[String, Json] = Map([])
  totals_obj["total"] = Json::number(range_total.to_double())
  totals_obj["published"] = Json::number(range_published.to_double())
  totals_obj["views"] = Json::number(range_views.to_double())
  totals_obj["likes"] = Json::number(range_likes.to_double())
  totals_obj["comments"] = Json::number(range_comments.to_double())
  totals_obj["shares"] = Json::number(range_shares.to_double())

  let root : Map[String, Json] = Map([])
  root["range"] = Json::string(norm_range)
  root["rangeTotals"] = Json::object(totals_obj)
  root["kpis"] = kpis.to_json()
  root["overdueRate"] = Json::number(overdue_rate)
  root["monthly"] = Json::array(monthly_arr)
  root["channels"] = Json::array(channel_arr)
  root["campaigns"] = Json::array(campaign_arr)
  root["members"] = Json::array(member_arr)
  Json::object(root)
}

///|
pub fn Store::export_csv(
  self : Store,
  month_filter~ : String = "",
  range_filter~ : String = "all",
  now_ms~ : Int64 = 0L,
) -> String raise @plugin_kit.ApiFail {
  let effective_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let channels = self.list_channels()
  let ch_map : Map[String, String] = Map([])
  for c in channels {
    ch_map[c.id] = c.name
  }
  let campaigns = self.list_campaigns()
  let cmp_map : Map[String, String] = Map([])
  for cmp in campaigns {
    cmp_map[cmp.id] = cmp.name
  }
  let (_, cutoff_ms, _) = range_cutoff_ms(range_filter, effective_now)
  let raw_items = self.list_contents(month=month_filter, now_ms=effective_now)
  let items : Array[ContentRecord] = []
  for it in raw_items {
    if month_filter == "" && !item_in_range(it, cutoff_ms) {
      continue
    }
    items.push(it)
  }

  let buf = StringBuilder()
  // Section 1: Campaign Retrospective Summary
  if !campaigns.is_empty() {
    buf.write_string("【营销战役复盘汇总】\r\n")
    buf.write_string(
      "战役名称,状态,起止周期,负责人,目标篇数,已发布篇数,排期总数,篇数达成率(%),目标阅读量,累计阅读量,阅读达成率(%),总点赞,总评论,总转发\r\n",
    )
    for cmp in campaigns {
      let mut total_c = 0
      let mut pub_c = 0
      let mut views = 0
      let mut likes = 0
      let mut comments = 0
      let mut shares = 0
      for it in items {
        if it.campaign_id != cmp.id {
          continue
        }
        total_c += 1
        if it.status == "published" {
          pub_c += 1
        }
        for lk in it.publish_links {
          views += lk.views
          likes += lk.likes
          comments += lk.comments
          shares += lk.shares
        }
      }
      let cpct = if cmp.target_count > 0 {
        (pub_c.to_double() * 1000.0 / cmp.target_count.to_double()).round() /
        10.0
      } else {
        0.0
      }
      let vpct = if cmp.target_views > 0 {
        (views.to_double() * 1000.0 / cmp.target_views.to_double()).round() /
        10.0
      } else {
        0.0
      }
      let crow : Array[String] = [
        cmp.name,
        cmp.status,
        "\{cmp.start_date} ~ \{cmp.end_date}",
        cmp.owner_name,
        cmp.target_count.to_string(),
        pub_c.to_string(),
        total_c.to_string(),
        cpct.to_string(),
        cmp.target_views.to_string(),
        views.to_string(),
        vpct.to_string(),
        likes.to_string(),
        comments.to_string(),
        shares.to_string(),
      ]
      buf.write_string(crow.map(fn(c) { @plugin_kit.csv_escape(c) }).join(","))
      buf.write_string("\r\n")
    }
    buf.write_string("\r\n【内容排期明细】\r\n")
  }

  buf.write_string(
    "编号,标题,类型,所属战役,状态,优先级,投放渠道,标签,计划发布时间,实际发布时间,是否逾期,撰稿人,审核人,负责人,已发布链接,总阅读量,总点赞数,总评论数,总转发数\r\n",
  )
  for item in items {
    let ch_names : Array[String] = []
    for cid in item.channel_ids {
      ch_names.push(ch_map.get(cid).unwrap_or(cid))
    }
    let urls : Array[String] = []
    let mut total_views = 0
    let mut total_likes = 0
    let mut total_comments = 0
    let mut total_shares = 0
    for lk in item.publish_links {
      urls.push(lk.url)
      total_views += lk.views
      total_likes += lk.likes
      total_comments += lk.comments
      total_shares += lk.shares
    }
    let overdue_str = if is_content_overdue(
      item.status,
      item.planned_ts,
      effective_now,
    ) {
      "是"
    } else {
      "否"
    }
    let role_str = if item.is_master {
      "主选题"
    } else if item.parent_id != "" {
      "渠道子排期"
    } else {
      "独立排期"
    }
    let cmp_name = if item.campaign_id != "" {
      cmp_map.get(item.campaign_id).unwrap_or("")
    } else {
      ""
    }
    let row : Array[String] = [
      item.code,
      item.title,
      role_str,
      cmp_name,
      item.status,
      item.priority,
      ch_names.join(" / "),
      item.tags.join(" / "),
      item.planned_at,
      item.published_at,
      overdue_str,
      item.writer_name,
      item.reviewer_name,
      item.owner_name,
      urls.join(" ; "),
      total_views.to_string(),
      total_likes.to_string(),
      total_comments.to_string(),
      total_shares.to_string(),
    ]
    let escaped = row.map(fn(cell) { @plugin_kit.csv_escape(cell) })
    buf.write_string(escaped.join(","))
    buf.write_string("\r\n")
  }
  buf.to_string()
}
