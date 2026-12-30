///|
/// SQLite WAL persistence layer for DooTask Announcements.
/// 100% schema-compatible with v0.1.0 Node/better-sqlite3 in-place upgrades.
pub struct Store {
  conn : @sqlite3.Connection
  default_nudge_cooldown_minutes : Int32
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
/// Open SQLite database at `db_path`, configure WAL + PRAGMAs, run idempotent
/// `CREATE TABLE IF NOT EXISTS` migrations, and seed initial categories/samples if empty.
pub fn Store::open(
  db_path : String,
  default_nudge_cooldown_minutes~ : Int32 = 30,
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
  let safe_cooldown = if default_nudge_cooldown_minutes < 1 {
    30
  } else if default_nudge_cooldown_minutes > 1440 {
    1440
  } else {
    default_nudge_cooldown_minutes
  }
  let store : Store = { conn, default_nudge_cooldown_minutes: safe_cooldown }
  store.migrate()
  store.seed_initial_data(skip_seed~)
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
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS categories (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  color TEXT NOT NULL DEFAULT '#84c56a',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  is_default INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS announcements (
    #|  id TEXT PRIMARY KEY,
    #|  title TEXT NOT NULL,
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  content_md TEXT NOT NULL DEFAULT '',
    #|  category_id TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  is_pinned INTEGER NOT NULL DEFAULT 0,
    #|  require_ack INTEGER NOT NULL DEFAULT 0,
    #|  watermark_enabled INTEGER NOT NULL DEFAULT 0,
    #|  comments_enabled INTEGER NOT NULL DEFAULT 1,
    #|  scope_type TEXT NOT NULL DEFAULT 'all',
    #|  scope_department_ids TEXT NOT NULL DEFAULT '[]',
    #|  scope_department_names TEXT NOT NULL DEFAULT '[]',
    #|  include_sub_departments INTEGER NOT NULL DEFAULT 1,
    #|  scope_user_ids TEXT NOT NULL DEFAULT '[]',
    #|  scope_users_json TEXT NOT NULL DEFAULT '[]',
    #|  target_user_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  target_users_json TEXT NOT NULL DEFAULT '[]',
    #|  scheduled_at TEXT,
    #|  published_at TEXT,
    #|  expires_at TEXT,
    #|  revoked_at TEXT,
    #|  public_enabled INTEGER NOT NULL DEFAULT 0,
    #|  public_token TEXT UNIQUE,
    #|  attachments_json TEXT NOT NULL DEFAULT '[]',
    #|  author_id INTEGER NOT NULL,
    #|  author_name TEXT NOT NULL,
    #|  author_avatar TEXT DEFAULT '',
    #|  view_count INTEGER NOT NULL DEFAULT 0,
    #|  last_nudge_at TEXT,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_announcements_status ON announcements(status);
    #|CREATE INDEX IF NOT EXISTS idx_announcements_category ON announcements(category_id);
    #|CREATE INDEX IF NOT EXISTS idx_announcements_pinned_pub ON announcements(is_pinned DESC, published_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_announcements_public_token ON announcements(public_token);
    #|CREATE TABLE IF NOT EXISTS announcement_receipts (
    #|  announcement_id TEXT NOT NULL,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  user_avatar TEXT DEFAULT '',
    #|  first_read_at TEXT NOT NULL,
    #|  acked_at TEXT,
    #|  PRIMARY KEY (announcement_id, user_id),
    #|  FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_receipts_user ON announcement_receipts(user_id);
    #|CREATE TABLE IF NOT EXISTS announcement_comments (
    #|  id TEXT PRIMARY KEY,
    #|  announcement_id TEXT NOT NULL,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  user_avatar TEXT DEFAULT '',
    #|  content TEXT NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_comments_ann ON announcement_comments(announcement_id, created_at ASC);
    #|CREATE TABLE IF NOT EXISTS announcement_nudges (
    #|  id TEXT PRIMARY KEY,
    #|  announcement_id TEXT NOT NULL,
    #|  operator_id INTEGER NOT NULL,
    #|  operator_name TEXT NOT NULL DEFAULT '',
    #|  target_count INTEGER NOT NULL DEFAULT 0,
    #|  sent_count INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE
    #|);
    #|CREATE TABLE IF NOT EXISTS uploaded_files (
    #|  id TEXT PRIMARY KEY,
    #|  announcement_id TEXT,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  uploader_id INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
fn Store::count_table(
  self : Store,
  sql : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("count_table prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_table step: \{@debug.to_string(e)}")
  }
  if has {
    let c : Int64 = stmt.column(index=0) catch { _ => 0L }
    c.to_int()
  } else {
    0
  }
}

///|
fn Store::seed_initial_data(
  self : Store,
  skip_seed~ : Bool = false,
) -> Unit raise @plugin_kit.ApiFail {
  let now_ms = @plugin_kit.now_ms()
  let now = @plugin_kit.format_iso_ms(now_ms)

  // Always seed default categories if empty (identical to v0.1.0)
  if self.count_table("SELECT COUNT(*) FROM categories") == 0 {
    let defaults : Array[(String, String, String, Int32)] = [
      ("cat_policy", "公司制度", "#84c56a", 10),
      ("cat_hr", "人事通知", "#2f7ae5", 20),
      ("cat_holiday", "放假安排", "#f5a524", 30),
      ("cat_security", "安全合规", "#f04a4a", 40),
      ("cat_release", "版本通告", "#7c5dfa", 50),
    ]
    for item in defaults {
      let (id, name, color, sort_order) = item
      let stmt = self.conn.prepare(
        "INSERT OR IGNORE INTO categories (id, name, color, sort_order, is_default, created_at) VALUES (?1, ?2, ?3, ?4, 1, ?5)",
      ) catch {
        e => raise @plugin_kit.Internal("seed cat: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, id) catch { _ => () }
      stmt.bind(index=2, name) catch { _ => () }
      stmt.bind(index=3, color) catch { _ => () }
      stmt.bind(index=4, sort_order.to_int64()) catch { _ => () }
      stmt.bind(index=5, now) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }
  }

  if skip_seed {
    return
  }

  if self.count_table("SELECT COUNT(*) FROM announcements") > 0 {
    return
  }

  let t1 = @plugin_kit.format_iso_ms(now_ms - 2L * 3_600_000L)
  let t2 = @plugin_kit.format_iso_ms(now_ms - 24L * 3_600_000L)
  let t3 = @plugin_kit.format_iso_ms(now_ms - 72L * 3_600_000L)
  let pub_tok = "pub_\{self.random_hex_sync(8)}"

  let seed_sql =
    "INSERT OR IGNORE INTO announcements (" +
    "id, title, summary, content_md, category_id, status, " +
    "is_pinned, require_ack, watermark_enabled, comments_enabled, " +
    "scope_type, scope_department_ids, scope_department_names, include_sub_departments, " +
    "scope_user_ids, scope_users_json, target_user_ids_json, target_users_json, " +
    "scheduled_at, published_at, expires_at, revoked_at, " +
    "public_enabled, public_token, attachments_json, " +
    "author_id, author_name, author_avatar, view_count, last_nudge_at, " +
    "created_at, updated_at" +
    ") VALUES (" +
    "?1, ?2, ?3, ?4, ?5, 'published', " +
    "?6, ?7, ?8, ?9, " +
    "'all', '[]', '[]', 1, " +
    "'[]', '[]', '[]', '[]', " +
    "NULL, ?10, NULL, NULL, " +
    "?11, NULLIF(?12, ''), '[]', " +
    "1, '行政与合规部', '', ?13, NULL, " +
    "?14, ?15)"

  let md1 = [
    "## 一、适用范围",
    "本规范适用于公司全体正式员工、实习生及外包协作人员，自发布之日起生效。",
    "",
    "## 二、核心安全要求",
    "1. **账号与认证**：协同办公平台、代码仓库及生产后台均须开启强口令与双因素认证（2FA），严禁多人共用账号。",
    "2. **终端与数据**：工作电脑需开启磁盘加密与 5 分钟自动锁屏；禁止将未脱敏客户数据上传至个人网盘或公共 AI 工具。",
    "3. **远程办公**：在公共网络环境下办公必须接入公司 VPN，敏感会议请避免在公共场所外放。",
    "",
    "## 三、回执要求",
    "> 请在阅读完毕后点击页面下方 **「我已阅读并知晓」** 完成签收，合规团队将在本周五统计全员达成情况。",
  ].join("\n")

  let md2 = [
    "各位同事：",
    "",
    "根据国家法定节假日安排并结合公司业务实际，现将 **2026 年元旦放假安排** 通知如下：",
    "",
    "| 事项 | 时间 / 说明 |",
    "| --- | --- |",
    "| 放假时间 | 2026 年 1 月 1 日（周四），共 1 天 |",
    "| 恢复办公 | 2026 年 1 月 2 日（周五）正常上班 |",
    "| 紧急值班 | 运维与客户成功团队按排班表 7×24 响应 |",
    "",
    "### 温馨提示",
    "- 请各研发与交付小组在 **12 月 31 日 17:00** 前完成版本封板与风险评估。",
    "- 离开工位前请关闭显示器、空调及插座电源，妥善保管个人物品。",
    "- 祝大家元旦快乐，阖家安康！",
  ].join("\n")

  let md3 = [
    "## 季度重点升级",
    "本季度我们围绕 **组织协同效率** 与 **消息触达体验** 完成了多项核心升级：",
    "",
    "- **应用窗口协议 v2**：桌面与移动端统一沉浸式顶栏，切换与返回更流畅。",
    "- **企业公告与必达回执**：支持按部门树精准下发、未读角标实时同步、机器人卡片直达与一键催办。",
    "- **外部协作嵌入**：支持将对外通告以只读网页或 `iframe` 形式嵌入客户门户，内部回执与评论严格隔离。",
    "",
    "如需了解更多产品路线图或反馈建议，欢迎联系客户成功团队。",
  ].join("\n")

  let seeds : Array[
    (String, String, String, String, String, Int64, Int64, Int64, Int64, String, Int64, String, Int64, String),
  ] = [
    (
      "ann_seed_policy",
      "2026 年度信息安全与远程办公规范（必读回执）",
      "明确办公设备加密、账号双因素认证、客户资料防外泄及远程接入安全红线，请全员阅读并点击底部回执确认。",
      md1,
      "cat_security",
      1L,
      1L,
      1L,
      1L,
      t1,
      0L,
      "",
      18L,
      t1,
    ),
    (
      "ann_seed_holiday",
      "2026 年元旦放假及节日期间值班安排通知",
      "元旦放假 1 天（1 月 1 日），请各部门提前做好项目交付与客户值守交接，节前务必检查办公区水电安全。",
      md2,
      "cat_holiday",
      0L,
      0L,
      0L,
      1L,
      t2,
      0L,
      "",
      24L,
      t2,
    ),
    (
      "ann_seed_public",
      "协同办公平台季度更新与对外服务说明",
      "本公告已开启对外公开只读链接，支持直接分享给客户与合作伙伴，或以 iframe 形式嵌入企业门户展示。",
      md3,
      "cat_release",
      0L,
      0L,
      0L,
      1L,
      t3,
      1L,
      pub_tok,
      31L,
      t3,
    ),
  ]

  for s in seeds {
    let (
      id,
      title,
      summary,
      content,
      cat_id,
      pinned,
      req_ack,
      wm,
      cmts,
      pub_at,
      pub_en,
      ptok,
      views,
      ts,
    ) = s
    let stmt = self.conn.prepare(seed_sql) catch {
      e => raise @plugin_kit.Internal("seed ann: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, id) catch { _ => () }
    stmt.bind(index=2, title) catch { _ => () }
    stmt.bind(index=3, summary) catch { _ => () }
    stmt.bind(index=4, content) catch { _ => () }
    stmt.bind(index=5, cat_id) catch { _ => () }
    stmt.bind(index=6, pinned) catch { _ => () }
    stmt.bind(index=7, req_ack) catch { _ => () }
    stmt.bind(index=8, wm) catch { _ => () }
    stmt.bind(index=9, cmts) catch { _ => () }
    stmt.bind(index=10, pub_at) catch { _ => () }
    stmt.bind(index=11, pub_en) catch { _ => () }
    stmt.bind(index=12, ptok) catch { _ => () }
    stmt.bind(index=13, views) catch { _ => () }
    stmt.bind(index=14, ts) catch { _ => () }
    stmt.bind(index=15, ts) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  }
}

///|
fn non_empty_opt(s : String) -> String? {
  if s == "" {
    None
  } else {
    Some(s)
  }
}

///|
/// ==================== Categories ====================
fn read_category_row(stmt : @sqlite3.Statement) -> Category {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let name : String = stmt.column(index=1) catch { _ => "" }
  let color : String = stmt.column(index=2) catch { _ => "#84c56a" }
  let sort_order : Int64 = stmt.column(index=3) catch { _ => 0L }
  let is_default : Int64 = stmt.column(index=4) catch { _ => 0L }
  let created_at : String = stmt.column(index=5) catch { _ => "" }
  {
    id,
    name,
    color,
    sort_order: sort_order.to_int(),
    is_default: is_default == 1L,
    created_at,
  }
}

///|
pub fn Store::list_categories(
  self : Store,
) -> Array[Category] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, color, sort_order, is_default, created_at FROM categories ORDER BY sort_order ASC, created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_categories: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[Category] = []
  while (stmt.step() catch {
          e =>
            raise @plugin_kit.Internal(
              "list_categories step: \{@debug.to_string(e)}",
            )
        }) {
    out.push(read_category_row(stmt))
  }
  out
}

///|
pub fn Store::get_category(
  self : Store,
  id : String,
) -> Category? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, color, sort_order, is_default, created_at FROM categories WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_category: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_category step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_category_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_category(
  self : Store,
  name : String,
  color~ : String = "",
  sort_order? : Int32,
) -> Category raise @plugin_kit.ApiFail {
  let trimmed = name.trim().to_owned()
  if trimmed == "" {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "分类名称不能为空")
  }
  let id = "cat_\{self.random_hex_sync(6)}"
  let resolved_color = if is_valid_hex_color(color) { color } else { "#84c56a" }
  let resolved_order = match sort_order {
    Some(o) => o
    None => {
      let max_stmt = self.conn.prepare(
        "SELECT COALESCE(MAX(sort_order), 0) FROM categories",
      ) catch {
        e => raise @plugin_kit.Internal("max_order: \{@debug.to_string(e)}")
      }
      defer (max_stmt.finalize() catch { _ => () })
      let has = max_stmt.step() catch { _ => false }
      let m : Int64 = if has { max_stmt.column(index=0) catch { _ => 0L } } else { 0L }
      m.to_int() + 10
    }
  }
  let now = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT INTO categories (id, name, color, sort_order, is_default, created_at) VALUES (?1, ?2, ?3, ?4, 0, ?5)",
  ) catch {
    e => raise @plugin_kit.Internal("create_category: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, trimmed) catch { _ => () }
  stmt.bind(index=3, resolved_color) catch { _ => () }
  stmt.bind(index=4, resolved_order.to_int64()) catch { _ => () }
  stmt.bind(index=5, now) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("create_category step: \{@debug.to_string(e)}")
  }
  {
    id,
    name: trimmed,
    color: resolved_color,
    sort_order: resolved_order,
    is_default: false,
    created_at: now,
  }
}

///|
pub fn Store::update_category(
  self : Store,
  id : String,
  name? : String,
  color? : String,
  sort_order? : Int32,
) -> Category? raise @plugin_kit.ApiFail {
  let existing = match self.get_category(id) {
    Some(c) => c
    None => return None
  }
  let next_name = match name {
    Some(n) => {
      let t = n.trim().to_owned()
      if t == "" {
        raise @plugin_kit.BadRequest("BAD_REQUEST", "分类名称不能为空")
      }
      t
    }
    None => existing.name
  }
  let next_color = match color {
    Some(c) if is_valid_hex_color(c) => c
    _ => existing.color
  }
  let next_order = sort_order.unwrap_or(existing.sort_order)
  let stmt = self.conn.prepare(
    "UPDATE categories SET name = ?1, color = ?2, sort_order = ?3 WHERE id = ?4",
  ) catch {
    e => raise @plugin_kit.Internal("update_category: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_name) catch { _ => () }
  stmt.bind(index=2, next_color) catch { _ => () }
  stmt.bind(index=3, next_order.to_int64()) catch { _ => () }
  stmt.bind(index=4, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("update_category step: \{@debug.to_string(e)}")
  }
  Some({
    ..existing,
    name: next_name,
    color: next_color,
    sort_order: next_order,
  })
}

///|
pub fn Store::delete_category(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_category(id) is None {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "分类不存在")
  }
  if self.count_table("SELECT COUNT(*) FROM categories") <= 1 {
    raise @plugin_kit.BadRequest("BAD_REQUEST", "至少需要保留一个分类")
  }
  let fb_stmt = self.conn.prepare(
    "SELECT id FROM categories WHERE id != ?1 ORDER BY sort_order ASC LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("delete_category fb: \{@debug.to_string(e)}")
  }
  defer (fb_stmt.finalize() catch { _ => () })
  fb_stmt.bind(index=1, id) catch { _ => () }
  if (fb_stmt.step() catch { _ => false }) {
    let fallback_id : String = fb_stmt.column(index=0) catch { _ => "" }
    if fallback_id != "" {
      let upd = self.conn.prepare(
        "UPDATE announcements SET category_id = ?1 WHERE category_id = ?2",
      ) catch {
        e =>
          raise @plugin_kit.Internal("delete_category upd: \{@debug.to_string(e)}")
      }
      defer (upd.finalize() catch { _ => () })
      upd.bind(index=1, fallback_id) catch { _ => () }
      upd.bind(index=2, id) catch { _ => () }
      let _ = upd.step() catch { _ => false }
    }
  }
  let del = self.conn.prepare("DELETE FROM categories WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_category del: \{@debug.to_string(e)}")
  }
  defer (del.finalize() catch { _ => () })
  del.bind(index=1, id) catch { _ => () }
  let _ = del.step() catch {
    e =>
      raise @plugin_kit.Internal("delete_category step: \{@debug.to_string(e)}")
  }
}

///|
/// ==================== Settings ====================
fn Store::get_raw_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT value FROM sys_settings WHERE key = ?1") catch {
    e => raise @plugin_kit.Internal("get_raw_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_raw_setting step: \{@debug.to_string(e)}")
  }
  if has {
    let v : String = stmt.column(index=0) catch { _ => "" }
    Some(v)
  } else {
    None
  }
}

///|
fn Store::set_raw_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT INTO sys_settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ) catch {
    e => raise @plugin_kit.Internal("set_raw_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  stmt.bind(index=2, value) catch { _ => () }
  stmt.bind(index=3, now) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("set_raw_setting step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  match self.get_raw_setting("bot_config") {
    None => { userid: None, token: None, name: DEFAULT_BOT_NAME }
    Some(raw) => {
      let parsed = @json.parse(raw) catch {
        _ => return { userid: None, token: None, name: DEFAULT_BOT_NAME }
      }
      match parsed {
        Object(m) => {
          let uid = match json_opt_int(m, "userid") {
            Some(i) if i > 0 => Some(i)
            _ => None
          }
          let tok = match json_opt_str(m, "token") {
            Some(s) if s.trim().to_owned() != "" => Some(s)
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
  self.set_raw_setting("bot_config", cfg.to_json().stringify())
}

///|
pub fn Store::record_known_admin_id(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let existing = match self.get_raw_setting("known_admin_ids") {
    Some(raw) => parse_int_array_json(raw)
    None => []
  }
  if existing.contains(userid) {
    return
  }
  existing.push(userid)
  self.set_raw_setting(
    "known_admin_ids",
    int_array_to_json(existing).stringify(),
  )
}

///|
pub fn Store::get_plugin_settings(
  self : Store,
) -> PluginSettings raise @plugin_kit.ApiFail {
  let fallback : PluginSettings = {
    nudge_cooldown_minutes: self.default_nudge_cooldown_minutes,
    default_watermark: false,
    default_comments_enabled: true,
  }
  match self.get_raw_setting("plugin_settings") {
    None => fallback
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return fallback }
      match parsed {
        Object(m) => {
          let c = json_int(
            m,
            "nudgeCooldownMinutes",
            self.default_nudge_cooldown_minutes,
          )
          let clamped = if c < 1 || c > 1440 {
            self.default_nudge_cooldown_minutes
          } else {
            c
          }
          {
            nudge_cooldown_minutes: clamped,
            default_watermark: json_bool(m, "defaultWatermark", false),
            default_comments_enabled: json_bool(
              m,
              "defaultCommentsEnabled",
              true,
            ),
          }
        }
        _ => fallback
      }
    }
  }
}

///|
pub fn Store::save_plugin_settings(
  self : Store,
  nudge_cooldown_minutes? : Int32,
  default_watermark? : Bool,
  default_comments_enabled? : Bool,
) -> PluginSettings raise @plugin_kit.ApiFail {
  let current = self.get_plugin_settings()
  let next_cooldown = match nudge_cooldown_minutes {
    Some(c) =>
      if c < 1 {
        1
      } else if c > 1440 {
        1440
      } else {
        c
      }
    None => current.nudge_cooldown_minutes
  }
  let next : PluginSettings = {
    nudge_cooldown_minutes: next_cooldown,
    default_watermark: default_watermark.unwrap_or(current.default_watermark),
    default_comments_enabled: default_comments_enabled.unwrap_or(
      current.default_comments_enabled,
    ),
  }
  self.set_raw_setting("plugin_settings", next.to_json().stringify())
  next
}

///|
/// ==================== Announcements ====================
const ANN_SELECT_COLS : String = "a.id, a.title, a.summary, a.content_md, a.category_id, a.status, " +
  "a.is_pinned, a.require_ack, a.watermark_enabled, a.comments_enabled, " +
  "a.scope_type, a.scope_department_ids, a.scope_department_names, a.include_sub_departments, " +
  "a.scope_user_ids, a.scope_users_json, a.target_user_ids_json, a.target_users_json, " +
  "COALESCE(a.scheduled_at, ''), COALESCE(a.published_at, ''), COALESCE(a.expires_at, ''), COALESCE(a.revoked_at, ''), " +
  "a.public_enabled, COALESCE(a.public_token, ''), a.attachments_json, " +
  "a.author_id, a.author_name, COALESCE(a.author_avatar, ''), a.view_count, COALESCE(a.last_nudge_at, ''), " +
  "a.created_at, a.updated_at, COALESCE(c.name, ''), COALESCE(c.color, '')"

///|
fn read_announcement_row(stmt : @sqlite3.Statement) -> Announcement {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let title : String = stmt.column(index=1) catch { _ => "" }
  let summary : String = stmt.column(index=2) catch { _ => "" }
  let content_md : String = stmt.column(index=3) catch { _ => "" }
  let category_id : String = stmt.column(index=4) catch { _ => "" }
  let status : String = stmt.column(index=5) catch { _ => "draft" }
  let is_pinned : Int64 = stmt.column(index=6) catch { _ => 0L }
  let require_ack : Int64 = stmt.column(index=7) catch { _ => 0L }
  let watermark_enabled : Int64 = stmt.column(index=8) catch { _ => 0L }
  let comments_enabled : Int64 = stmt.column(index=9) catch { _ => 1L }
  let scope_type : String = stmt.column(index=10) catch { _ => "all" }
  let scope_dept_ids_raw : String = stmt.column(index=11) catch { _ => "[]" }
  let scope_dept_names_raw : String = stmt.column(index=12) catch { _ => "[]" }
  let include_sub : Int64 = stmt.column(index=13) catch { _ => 1L }
  let scope_user_ids_raw : String = stmt.column(index=14) catch { _ => "[]" }
  let scope_users_raw : String = stmt.column(index=15) catch { _ => "[]" }
  let target_user_ids_raw : String = stmt.column(index=16) catch { _ => "[]" }
  let target_users_raw : String = stmt.column(index=17) catch { _ => "[]" }
  let scheduled_at : String = stmt.column(index=18) catch { _ => "" }
  let published_at : String = stmt.column(index=19) catch { _ => "" }
  let expires_at : String = stmt.column(index=20) catch { _ => "" }
  let revoked_at : String = stmt.column(index=21) catch { _ => "" }
  let public_enabled : Int64 = stmt.column(index=22) catch { _ => 0L }
  let public_token : String = stmt.column(index=23) catch { _ => "" }
  let attachments_raw : String = stmt.column(index=24) catch { _ => "[]" }
  let author_id : Int64 = stmt.column(index=25) catch { _ => 0L }
  let author_name : String = stmt.column(index=26) catch { _ => "" }
  let author_avatar : String = stmt.column(index=27) catch { _ => "" }
  let view_count : Int64 = stmt.column(index=28) catch { _ => 0L }
  let last_nudge_at : String = stmt.column(index=29) catch { _ => "" }
  let created_at : String = stmt.column(index=30) catch { _ => "" }
  let updated_at : String = stmt.column(index=31) catch { _ => "" }
  let cat_name : String = stmt.column(index=32) catch { _ => "" }
  let cat_color : String = stmt.column(index=33) catch { _ => "" }
  {
    id,
    title,
    summary,
    content_md,
    category_id,
    category_name: non_empty_opt(cat_name),
    category_color: non_empty_opt(cat_color),
    status,
    is_pinned: is_pinned == 1L,
    require_ack: require_ack == 1L,
    watermark_enabled: watermark_enabled == 1L,
    comments_enabled: comments_enabled == 1L,
    scope_type,
    scope_department_ids: parse_int_array_json(scope_dept_ids_raw),
    scope_department_names: parse_str_array_json(scope_dept_names_raw),
    include_sub_departments: include_sub == 1L,
    scope_user_ids: parse_int_array_json(scope_user_ids_raw),
    scope_users: parse_user_lite_json(scope_users_raw),
    target_user_ids: parse_int_array_json(target_user_ids_raw),
    target_users: parse_user_lite_json(target_users_raw),
    scheduled_at: non_empty_opt(scheduled_at),
    published_at: non_empty_opt(published_at),
    expires_at: non_empty_opt(expires_at),
    revoked_at: non_empty_opt(revoked_at),
    public_enabled: public_enabled == 1L,
    public_token: non_empty_opt(public_token),
    attachments: parse_attachments_json(attachments_raw),
    author_id: author_id.to_int(),
    author_name,
    author_avatar,
    view_count: view_count.to_int(),
    last_nudge_at: non_empty_opt(last_nudge_at),
    created_at,
    updated_at,
  }
}

///|
pub fn Store::get_announcement_by_id(
  self : Store,
  id : String,
) -> Announcement? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{ANN_SELECT_COLS} FROM announcements a LEFT JOIN categories c ON c.id = a.category_id WHERE a.id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal("get_announcement_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "get_announcement_by_id step: \{@debug.to_string(e)}",
      )
  }
  if has {
    Some(read_announcement_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_announcement(
  self : Store,
  input : CreateAnnouncementInput,
) -> Announcement raise @plugin_kit.ApiFail {
  let id = "ann_\{self.random_hex_sync(8)}"
  let now = @plugin_kit.now_iso()
  let public_token = if input.public_enabled {
    "pub_\{self.random_hex_sync(8)}"
  } else {
    ""
  }
  let published_at = if input.status == "published" { now } else { "" }
  let scheduled_at = if input.status == "scheduled" {
    input.scheduled_at.unwrap_or("")
  } else {
    ""
  }
  let expires_at = input.expires_at.unwrap_or("")
  let trimmed_summary = input.summary.trim().to_owned()
  let summary = if trimmed_summary != "" {
    trimmed_summary
  } else {
    extract_summary_from_md(input.content_md)
  }

  let stmt = self.conn.prepare(
    "INSERT INTO announcements (" +
    "id, title, summary, content_md, category_id, status, " +
    "is_pinned, require_ack, watermark_enabled, comments_enabled, " +
    "scope_type, scope_department_ids, scope_department_names, include_sub_departments, " +
    "scope_user_ids, scope_users_json, target_user_ids_json, target_users_json, " +
    "scheduled_at, published_at, expires_at, revoked_at, " +
    "public_enabled, public_token, attachments_json, " +
    "author_id, author_name, author_avatar, view_count, last_nudge_at, " +
    "created_at, updated_at" +
    ") VALUES (" +
    "?1, ?2, ?3, ?4, ?5, ?6, " +
    "?7, ?8, ?9, ?10, " +
    "?11, ?12, ?13, ?14, " +
    "?15, ?16, ?17, ?18, " +
    "NULLIF(?19, ''), NULLIF(?20, ''), NULLIF(?21, ''), NULL, " +
    "?22, NULLIF(?23, ''), ?24, " +
    "?25, ?26, ?27, 0, NULL, " +
    "?28, ?29)",
  ) catch {
    e =>
      raise @plugin_kit.Internal("create_announcement: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, input.title.trim().to_owned()) catch { _ => () }
  stmt.bind(index=3, summary) catch { _ => () }
  stmt.bind(index=4, input.content_md) catch { _ => () }
  stmt.bind(index=5, input.category_id) catch { _ => () }
  stmt.bind(index=6, input.status) catch { _ => () }
  stmt.bind(index=7, if input.is_pinned { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=8, if input.require_ack { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, if input.watermark_enabled { 1L } else { 0L }) catch {
    _ => ()
  }
  stmt.bind(index=10, if input.comments_enabled { 1L } else { 0L }) catch {
    _ => ()
  }
  stmt.bind(index=11, input.scope_type) catch { _ => () }
  stmt.bind(index=12, int_array_to_json(input.scope_department_ids).stringify()) catch {
    _ => ()
  }
  stmt.bind(
    index=13,
    Json::array(input.scope_department_names.map(Json::string)).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=14, if input.include_sub_departments { 1L } else { 0L }) catch {
    _ => ()
  }
  stmt.bind(index=15, int_array_to_json(input.scope_user_ids).stringify()) catch {
    _ => ()
  }
  stmt.bind(
    index=16,
    Json::array(input.scope_users.map(u => u.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=17, int_array_to_json(input.target_user_ids).stringify()) catch {
    _ => ()
  }
  stmt.bind(
    index=18,
    Json::array(input.target_users.map(u => u.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=19, scheduled_at) catch { _ => () }
  stmt.bind(index=20, published_at) catch { _ => () }
  stmt.bind(index=21, expires_at) catch { _ => () }
  stmt.bind(index=22, if input.public_enabled { 1L } else { 0L }) catch {
    _ => ()
  }
  stmt.bind(index=23, public_token) catch { _ => () }
  stmt.bind(
    index=24,
    Json::array(input.attachments.map(a => a.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=25, input.author_id.to_int64()) catch { _ => () }
  stmt.bind(index=26, input.author_name) catch { _ => () }
  stmt.bind(index=27, input.author_avatar) catch { _ => () }
  stmt.bind(index=28, now) catch { _ => () }
  stmt.bind(index=29, now) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "create_announcement step: \{@debug.to_string(e)}",
      )
  }

  match self.get_announcement_by_id(id) {
    Some(a) => a
    None =>
      raise @plugin_kit.Internal("Announcement not found immediately after insert")
  }
}

///|
pub fn Store::update_announcement(
  self : Store,
  id : String,
  patch : UpdateAnnouncementPatch,
) -> Announcement? raise @plugin_kit.ApiFail {
  let existing = match self.get_announcement_by_id(id) {
    Some(a) => a
    None => return None
  }
  let now = @plugin_kit.now_iso()
  let next_public_enabled = patch.public_enabled.unwrap_or(
    existing.public_enabled,
  )
  let next_public_token = match existing.public_token {
    Some(tok) => tok
    None =>
      if next_public_enabled {
        "pub_\{self.random_hex_sync(8)}"
      } else {
        ""
      }
  }

  let next_title = match patch.title {
    Some(t) => t.trim().to_owned()
    None => existing.title
  }
  let next_content = patch.content_md.unwrap_or(existing.content_md)
  let next_summary = match patch.summary {
    Some(s) => s.trim().to_owned()
    None =>
      if existing.summary != "" {
        existing.summary
      } else {
        extract_summary_from_md(next_content)
      }
  }
  let next_scheduled = match patch.scheduled_at {
    Some(opt) => opt.unwrap_or("")
    None => existing.scheduled_at.unwrap_or("")
  }
  let next_published = match patch.published_at {
    Some(opt) => opt.unwrap_or("")
    None => existing.published_at.unwrap_or("")
  }
  let next_expires = match patch.expires_at {
    Some(opt) => opt.unwrap_or("")
    None => existing.expires_at.unwrap_or("")
  }
  let next_revoked = match patch.revoked_at {
    Some(opt) => opt.unwrap_or("")
    None => existing.revoked_at.unwrap_or("")
  }

  let stmt = self.conn.prepare(
    "UPDATE announcements SET " +
    "title = ?1, summary = ?2, content_md = ?3, category_id = ?4, status = ?5, " +
    "is_pinned = ?6, require_ack = ?7, watermark_enabled = ?8, comments_enabled = ?9, " +
    "scope_type = ?10, scope_department_ids = ?11, scope_department_names = ?12, include_sub_departments = ?13, " +
    "scope_user_ids = ?14, scope_users_json = ?15, target_user_ids_json = ?16, target_users_json = ?17, " +
    "scheduled_at = NULLIF(?18, ''), published_at = NULLIF(?19, ''), expires_at = NULLIF(?20, ''), revoked_at = NULLIF(?21, ''), " +
    "public_enabled = ?22, public_token = NULLIF(?23, ''), attachments_json = ?24, updated_at = ?25 " +
    "WHERE id = ?26",
  ) catch {
    e =>
      raise @plugin_kit.Internal("update_announcement: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_title) catch { _ => () }
  stmt.bind(index=2, next_summary) catch { _ => () }
  stmt.bind(index=3, next_content) catch { _ => () }
  stmt.bind(index=4, patch.category_id.unwrap_or(existing.category_id)) catch {
    _ => ()
  }
  stmt.bind(index=5, patch.status.unwrap_or(existing.status)) catch { _ => () }
  stmt.bind(
    index=6,
    if patch.is_pinned.unwrap_or(existing.is_pinned) { 1L } else { 0L },
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=7,
    if patch.require_ack.unwrap_or(existing.require_ack) { 1L } else { 0L },
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=8,
    if patch.watermark_enabled.unwrap_or(existing.watermark_enabled) {
      1L
    } else {
      0L
    },
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=9,
    if patch.comments_enabled.unwrap_or(existing.comments_enabled) {
      1L
    } else {
      0L
    },
  ) catch {
    _ => ()
  }
  stmt.bind(index=10, patch.scope_type.unwrap_or(existing.scope_type)) catch {
    _ => ()
  }
  stmt.bind(
    index=11,
    int_array_to_json(
      patch.scope_department_ids.unwrap_or(existing.scope_department_ids),
    ).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=12,
    Json::array(
      patch.scope_department_names
      .unwrap_or(existing.scope_department_names)
      .map(Json::string),
    ).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=13,
    if patch.include_sub_departments.unwrap_or(existing.include_sub_departments) {
      1L
    } else {
      0L
    },
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=14,
    int_array_to_json(patch.scope_user_ids.unwrap_or(existing.scope_user_ids)).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=15,
    Json::array(
      patch.scope_users.unwrap_or(existing.scope_users).map(u => u.to_json()),
    ).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=16,
    int_array_to_json(patch.target_user_ids.unwrap_or(existing.target_user_ids)).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(
    index=17,
    Json::array(
      patch.target_users.unwrap_or(existing.target_users).map(u => u.to_json()),
    ).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=18, next_scheduled) catch { _ => () }
  stmt.bind(index=19, next_published) catch { _ => () }
  stmt.bind(index=20, next_expires) catch { _ => () }
  stmt.bind(index=21, next_revoked) catch { _ => () }
  stmt.bind(index=22, if next_public_enabled { 1L } else { 0L }) catch {
    _ => ()
  }
  stmt.bind(index=23, next_public_token) catch { _ => () }
  stmt.bind(
    index=24,
    Json::array(
      patch.attachments.unwrap_or(existing.attachments).map(a => a.to_json()),
    ).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=25, now) catch { _ => () }
  stmt.bind(index=26, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "update_announcement step: \{@debug.to_string(e)}",
      )
  }

  self.get_announcement_by_id(id)
}

///|
pub fn Store::delete_announcement(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM announcements WHERE id = ?1") catch {
    e =>
      raise @plugin_kit.Internal("delete_announcement: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "delete_announcement step: \{@debug.to_string(e)}",
      )
  }
  let changed = self.conn.changes() catch { _ => 0 }
  changed > 0
}

///|
/// ==================== Receipts & Nudges ====================
pub fn Store::get_receipt_for_user(
  self : Store,
  announcement_id : String,
  user_id : Int32,
) -> ReceiptRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT announcement_id, user_id, user_name, COALESCE(user_avatar, ''), first_read_at, COALESCE(acked_at, '') FROM announcement_receipts WHERE announcement_id = ?1 AND user_id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("get_receipt: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, announcement_id) catch { _ => () }
  stmt.bind(index=2, user_id.to_int64()) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_receipt step: \{@debug.to_string(e)}")
  }
  if !has {
    return None
  }
  let aid : String = stmt.column(index=0) catch { _ => announcement_id }
  let uid : Int64 = stmt.column(index=1) catch { _ => user_id.to_int64() }
  let uname : String = stmt.column(index=2) catch { _ => "" }
  let uavatar : String = stmt.column(index=3) catch { _ => "" }
  let first_read : String = stmt.column(index=4) catch { _ => "" }
  let acked : String = stmt.column(index=5) catch { _ => "" }
  Some({
    announcement_id: aid,
    user_id: uid.to_int(),
    user_name: uname,
    user_avatar: uavatar,
    first_read_at: first_read,
    acked_at: non_empty_opt(acked),
  })
}

///|
pub fn Store::record_read(
  self : Store,
  announcement_id : String,
  user_id : Int32,
  user_name : String,
  user_avatar~ : String = "",
) -> ReceiptRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let existing = self.get_receipt_for_user(announcement_id, user_id)
  match existing {
    None => {
      let ins = self.conn.prepare(
        "INSERT INTO announcement_receipts (announcement_id, user_id, user_name, user_avatar, first_read_at, acked_at) VALUES (?1, ?2, ?3, ?4, ?5, NULL)",
      ) catch {
        e => raise @plugin_kit.Internal("record_read ins: \{@debug.to_string(e)}")
      }
      defer (ins.finalize() catch { _ => () })
      ins.bind(index=1, announcement_id) catch { _ => () }
      ins.bind(index=2, user_id.to_int64()) catch { _ => () }
      ins.bind(index=3, user_name) catch { _ => () }
      ins.bind(index=4, user_avatar) catch { _ => () }
      ins.bind(index=5, now) catch { _ => () }
      let _ = ins.step() catch { _ => false }

      let inc = self.conn.prepare(
        "UPDATE announcements SET view_count = view_count + 1 WHERE id = ?1",
      ) catch {
        e => raise @plugin_kit.Internal("record_read inc: \{@debug.to_string(e)}")
      }
      defer (inc.finalize() catch { _ => () })
      inc.bind(index=1, announcement_id) catch { _ => () }
      let _ = inc.step() catch { _ => false }

      {
        announcement_id,
        user_id,
        user_name,
        user_avatar,
        first_read_at: now,
        acked_at: None,
      }
    }
    Some(rec) => {
      let inc = self.conn.prepare(
        "UPDATE announcements SET view_count = view_count + 1 WHERE id = ?1",
      ) catch {
        e => raise @plugin_kit.Internal("record_read inc: \{@debug.to_string(e)}")
      }
      defer (inc.finalize() catch { _ => () })
      inc.bind(index=1, announcement_id) catch { _ => () }
      let _ = inc.step() catch { _ => false }
      rec
    }
  }
}

///|
pub fn Store::record_ack(
  self : Store,
  announcement_id : String,
  user_id : Int32,
  user_name : String,
  user_avatar~ : String = "",
) -> ReceiptRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  match self.get_receipt_for_user(announcement_id, user_id) {
    None => {
      let ins = self.conn.prepare(
        "INSERT INTO announcement_receipts (announcement_id, user_id, user_name, user_avatar, first_read_at, acked_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
      ) catch {
        e => raise @plugin_kit.Internal("record_ack ins: \{@debug.to_string(e)}")
      }
      defer (ins.finalize() catch { _ => () })
      ins.bind(index=1, announcement_id) catch { _ => () }
      ins.bind(index=2, user_id.to_int64()) catch { _ => () }
      ins.bind(index=3, user_name) catch { _ => () }
      ins.bind(index=4, user_avatar) catch { _ => () }
      ins.bind(index=5, now) catch { _ => () }
      ins.bind(index=6, now) catch { _ => () }
      let _ = ins.step() catch {
        e =>
          raise @plugin_kit.Internal("record_ack ins step: \{@debug.to_string(e)}")
      }
      {
        announcement_id,
        user_id,
        user_name,
        user_avatar,
        first_read_at: now,
        acked_at: Some(now),
      }
    }
    Some(existing) => {
      let acked_at = match existing.acked_at {
        Some(ts) => ts
        None => {
          let upd = self.conn.prepare(
            "UPDATE announcement_receipts SET acked_at = ?1, user_name = ?2, user_avatar = ?3 WHERE announcement_id = ?4 AND user_id = ?5",
          ) catch {
            e =>
              raise @plugin_kit.Internal("record_ack upd: \{@debug.to_string(e)}")
          }
          defer (upd.finalize() catch { _ => () })
          upd.bind(index=1, now) catch { _ => () }
          upd.bind(index=2, user_name) catch { _ => () }
          upd.bind(index=3, user_avatar) catch { _ => () }
          upd.bind(index=4, announcement_id) catch { _ => () }
          upd.bind(index=5, user_id.to_int64()) catch { _ => () }
          let _ = upd.step() catch { _ => false }
          now
        }
      }
      {
        announcement_id,
        user_id,
        user_name,
        user_avatar,
        first_read_at: existing.first_read_at,
        acked_at: Some(acked_at),
      }
    }
  }
}

///|
/// Calculate accurate count of published mandatory-ack announcements not yet
/// acknowledged by `user_id` (used for `setAppBadge`).
pub fn Store::count_unread_required_for_user(
  self : Store,
  user_id : Int32,
  user_department_ids~ : Array[Int32] = [],
  all_departments~ : Array[DepartmentLite] = [],
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{ANN_SELECT_COLS} FROM announcements a LEFT JOIN categories c ON c.id = a.category_id WHERE a.status = 'published' AND a.require_ack = 1",
  ) catch {
    e => raise @plugin_kit.Internal("count_unread_req: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let candidates : Array[Announcement] = []
  while (stmt.step() catch { _ => false }) {
    candidates.push(read_announcement_row(stmt))
  }
  if candidates.is_empty() {
    return 0
  }

  let ack_stmt = self.conn.prepare(
    "SELECT announcement_id FROM announcement_receipts WHERE user_id = ?1 AND acked_at IS NOT NULL",
  ) catch {
    e =>
      raise @plugin_kit.Internal("count_unread_req acks: \{@debug.to_string(e)}")
  }
  defer (ack_stmt.finalize() catch { _ => () })
  ack_stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  let acked_set : Map[String, Bool] = Map([])
  while (ack_stmt.step() catch { _ => false }) {
    let aid : String = ack_stmt.column(index=0) catch { _ => "" }
    if aid != "" {
      acked_set[aid] = true
    }
  }

  let mut count : Int32 = 0
  for ann in candidates {
    if acked_set.contains(ann.id) {
      continue
    }
    if is_user_in_announcement_scope(
      ann,
      user_id,
      user_department_ids~,
      all_departments~,
    ) {
      count += 1
    }
  }
  count
}

///|
pub fn Store::list_announcements_for_user(
  self : Store,
  user_id : Int32,
  is_admin : Bool,
  user_department_ids~ : Array[Int32] = [],
  all_departments~ : Array[DepartmentLite] = [],
  tab~ : String = "board",
  status~ : String = "all",
  category_id~ : String = "",
  keyword~ : String = "",
) -> (Array[AnnouncementListItem], Int32) raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{ANN_SELECT_COLS} FROM announcements a LEFT JOIN categories c ON c.id = a.category_id ORDER BY a.is_pinned DESC, COALESCE(a.published_at, a.scheduled_at, a.created_at) DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_announcements: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let all_rows : Array[Announcement] = []
  while (stmt.step() catch { _ => false }) {
    all_rows.push(read_announcement_row(stmt))
  }

  // My receipts map
  let my_rec_stmt = self.conn.prepare(
    "SELECT announcement_id, first_read_at, COALESCE(acked_at, '') FROM announcement_receipts WHERE user_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("list_ann my_rec: \{@debug.to_string(e)}")
  }
  defer (my_rec_stmt.finalize() catch { _ => () })
  my_rec_stmt.bind(index=1, user_id.to_int64()) catch { _ => () }
  let my_receipt_map : Map[String, MyReceiptView] = Map([])
  while (my_rec_stmt.step() catch { _ => false }) {
    let aid : String = my_rec_stmt.column(index=0) catch { _ => "" }
    let fr : String = my_rec_stmt.column(index=1) catch { _ => "" }
    let ak : String = my_rec_stmt.column(index=2) catch { _ => "" }
    if aid != "" {
      my_receipt_map[aid] = {
        first_read_at: non_empty_opt(fr),
        acked_at: non_empty_opt(ak),
      }
    }
  }

  // Receipt counts map
  let rc_stmt = self.conn.prepare(
    "SELECT announcement_id, COUNT(*), COALESCE(SUM(CASE WHEN acked_at IS NOT NULL THEN 1 ELSE 0 END), 0) FROM announcement_receipts GROUP BY announcement_id",
  ) catch {
    e => raise @plugin_kit.Internal("list_ann rc: \{@debug.to_string(e)}")
  }
  defer (rc_stmt.finalize() catch { _ => () })
  let receipt_count_map : Map[String, (Int32, Int32)] = Map([])
  while (rc_stmt.step() catch { _ => false }) {
    let aid : String = rc_stmt.column(index=0) catch { _ => "" }
    let rcnt : Int64 = rc_stmt.column(index=1) catch { _ => 0L }
    let acnt : Int64 = rc_stmt.column(index=2) catch { _ => 0L }
    if aid != "" {
      receipt_count_map[aid] = (rcnt.to_int(), acnt.to_int())
    }
  }

  // Comment counts map
  let cc_stmt = self.conn.prepare(
    "SELECT announcement_id, COUNT(*) FROM announcement_comments GROUP BY announcement_id",
  ) catch {
    e => raise @plugin_kit.Internal("list_ann cc: \{@debug.to_string(e)}")
  }
  defer (cc_stmt.finalize() catch { _ => () })
  let comment_count_map : Map[String, Int32] = Map([])
  while (cc_stmt.step() catch { _ => false }) {
    let aid : String = cc_stmt.column(index=0) catch { _ => "" }
    let ccnt : Int64 = cc_stmt.column(index=1) catch { _ => 0L }
    if aid != "" {
      comment_count_map[aid] = ccnt.to_int()
    }
  }

  let cat_filter = category_id.trim().to_owned()
  let kw = keyword.trim().to_owned().to_lower()
  let mut unread_required_count : Int32 = 0
  let items : Array[AnnouncementListItem] = []

  for ann in all_rows {
    let can_manage = is_admin || ann.author_id == user_id
    let in_scope = is_user_in_announcement_scope(
      ann,
      user_id,
      user_department_ids~,
      all_departments~,
    )
    let my_receipt = match my_receipt_map.get(ann.id) {
      Some(r) => r
      None => { first_read_at: None, acked_at: None }
    }

    if ann.status == "published" &&
      ann.require_ack &&
      in_scope &&
      my_receipt.acked_at is None {
      unread_required_count += 1
    }

    // Tab visibility filter
    if tab == "mine" {
      if !can_manage {
        continue
      }
      if !is_admin && ann.author_id != user_id {
        continue
      }
    } else {
      let visible_to_reader = (
          ann.status == "published" || ann.status == "expired"
        ) &&
        in_scope
      if !can_manage && !visible_to_reader {
        continue
      }
    }

    // Status filter
    if status == "unread_required" {
      if ann.status != "published" ||
        !ann.require_ack ||
        !in_scope ||
        my_receipt.acked_at is Some(_) {
        continue
      }
    } else if status != "" && status != "all" {
      if ann.status != status {
        continue
      }
    }

    // Category filter
    if cat_filter != "" && cat_filter != "all" && ann.category_id != cat_filter {
      continue
    }

    // Keyword filter
    if kw != "" {
      let cname = ann.category_name.unwrap_or("")
      let hay = "\{ann.title} \{ann.summary} \{ann.content_md} \{ann.author_name} \{cname}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }

    let (read_count, acked_count) = receipt_count_map
      .get(ann.id)
      .unwrap_or((0, 0))
    let target_count = if ann.target_user_ids.length() > 0 {
      ann.target_user_ids.length()
    } else if read_count > ann.scope_user_ids.length() {
      read_count
    } else {
      ann.scope_user_ids.length()
    }

    items.push({
      announcement: ann,
      my_receipt,
      stats: {
        target_count,
        read_count,
        acked_count,
        comment_count: comment_count_map.get(ann.id).unwrap_or(0),
      },
      can_manage,
    })
  }

  (items, unread_required_count)
}

///|
pub fn Store::get_receipt_stats(
  self : Store,
  announcement_id : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> ReceiptStats? raise @plugin_kit.ApiFail {
  let ann = match self.get_announcement_by_id(announcement_id) {
    Some(a) => a
    None => return None
  }

  let stmt = self.conn.prepare(
    "SELECT announcement_id, user_id, user_name, COALESCE(user_avatar, ''), first_read_at, COALESCE(acked_at, '') FROM announcement_receipts WHERE announcement_id = ?1 ORDER BY COALESCE(acked_at, first_read_at) DESC",
  ) catch {
    e => raise @plugin_kit.Internal("get_receipt_stats: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, announcement_id) catch { _ => () }

  let receipt_map : Map[Int32, ReceiptRecord] = Map([])
  let acked_users : Array[AckedUserItem] = []
  let read_only_users : Array[ReadOnlyUserItem] = []
  let mut total_receipts : Int32 = 0

  while (stmt.step() catch { _ => false }) {
    let aid : String = stmt.column(index=0) catch { _ => announcement_id }
    let uid : Int64 = stmt.column(index=1) catch { _ => 0L }
    let uname : String = stmt.column(index=2) catch { _ => "" }
    let uavatar : String = stmt.column(index=3) catch { _ => "" }
    let fr : String = stmt.column(index=4) catch { _ => "" }
    let ak : String = stmt.column(index=5) catch { _ => "" }
    let uid32 = uid.to_int()
    let rec : ReceiptRecord = {
      announcement_id: aid,
      user_id: uid32,
      user_name: uname,
      user_avatar: uavatar,
      first_read_at: fr,
      acked_at: non_empty_opt(ak),
    }
    receipt_map[uid32] = rec
    total_receipts += 1
    let nick = if uname == "" { "用户#\{uid32}" } else { uname }
    match rec.acked_at {
      Some(acked_ts) =>
        acked_users.push({
          userid: uid32,
          nickname: nick,
          avatar: uavatar,
          first_read_at: fr,
          acked_at: acked_ts,
        })
      None =>
        read_only_users.push({
          userid: uid32,
          nickname: nick,
          avatar: uavatar,
          first_read_at: fr,
        })
    }
  }

  let unread_users : Array[UserLite] = []
  let seen_targets : Map[Int32, Bool] = Map([])
  for u in ann.target_users {
    if seen_targets.contains(u.userid) {
      continue
    }
    seen_targets[u.userid] = true
    let is_completed = match receipt_map.get(u.userid) {
      None => false
      Some(rec) =>
        if ann.require_ack {
          rec.acked_at is Some(_)
        } else {
          true
        }
    }
    if !is_completed {
      unread_users.push(u)
    }
  }
  for uid in ann.target_user_ids {
    if seen_targets.contains(uid) {
      continue
    }
    seen_targets[uid] = true
    let is_completed = match receipt_map.get(uid) {
      None => false
      Some(rec) =>
        if ann.require_ack {
          rec.acked_at is Some(_)
        } else {
          true
        }
    }
    if !is_completed {
      unread_users.push({
        userid: uid,
        nickname: "用户#\{uid}",
        email: "",
        avatar: "",
      })
    }
  }

  let target_count = if seen_targets.length() > total_receipts {
    seen_targets.length()
  } else {
    total_receipts
  }
  let completed_count = if ann.require_ack {
    acked_users.length()
  } else {
    total_receipts
  }
  let completion_rate = if target_count > 0 {
    let pct = (completed_count * 100 + target_count / 2) / target_count
    if pct > 100 { 100 } else { pct }
  } else {
    0
  }

  let settings = self.get_plugin_settings()
  let cooldown_ms = settings.nudge_cooldown_minutes.to_int64() * 60_000L
  let mut cooldown_remaining_seconds : Int32 = 0
  if ann.last_nudge_at is Some(last_iso) {
    if @plugin_kit.parse_iso_to_ms(last_iso) is Some(last_ms) {
      let elapsed = now_ms - last_ms
      if elapsed < cooldown_ms {
        let rem_ms = cooldown_ms - elapsed
        cooldown_remaining_seconds = ((rem_ms + 999L) / 1000L).to_int()
      }
    }
  }

  Some({
    announcement_id,
    require_ack: ann.require_ack,
    target_count,
    read_count: total_receipts,
    acked_count: acked_users.length(),
    unread_count: unread_users.length(),
    completion_rate,
    acked_users,
    read_only_users,
    unread_users,
    last_nudge_at: ann.last_nudge_at,
    cooldown_minutes: settings.nudge_cooldown_minutes,
    cooldown_remaining_seconds,
  })
}

///|
pub fn Store::record_nudge(
  self : Store,
  announcement_id : String,
  operator_id : Int32,
  operator_name : String,
  target_count : Int32,
  sent_count : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let id = "ndg_\{self.random_hex_sync(6)}"
  let ins = self.conn.prepare(
    "INSERT INTO announcement_nudges (id, announcement_id, operator_id, operator_name, target_count, sent_count, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  ) catch {
    e => raise @plugin_kit.Internal("record_nudge ins: \{@debug.to_string(e)}")
  }
  defer (ins.finalize() catch { _ => () })
  ins.bind(index=1, id) catch { _ => () }
  ins.bind(index=2, announcement_id) catch { _ => () }
  ins.bind(index=3, operator_id.to_int64()) catch { _ => () }
  ins.bind(index=4, operator_name) catch { _ => () }
  ins.bind(index=5, target_count.to_int64()) catch { _ => () }
  ins.bind(index=6, sent_count.to_int64()) catch { _ => () }
  ins.bind(index=7, now) catch { _ => () }
  let _ = ins.step() catch { _ => false }

  let upd = self.conn.prepare(
    "UPDATE announcements SET last_nudge_at = ?1 WHERE id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("record_nudge upd: \{@debug.to_string(e)}")
  }
  defer (upd.finalize() catch { _ => () })
  upd.bind(index=1, now) catch { _ => () }
  upd.bind(index=2, announcement_id) catch { _ => () }
  let _ = upd.step() catch { _ => false }
}

///|
/// ==================== Comments ====================
pub fn Store::list_comments(
  self : Store,
  announcement_id : String,
) -> Array[CommentItem] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, announcement_id, user_id, user_name, COALESCE(user_avatar, ''), content, created_at FROM announcement_comments WHERE announcement_id = ?1 ORDER BY created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_comments: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, announcement_id) catch { _ => () }
  let out : Array[CommentItem] = []
  while (stmt.step() catch { _ => false }) {
    let id : String = stmt.column(index=0) catch { _ => "" }
    let aid : String = stmt.column(index=1) catch { _ => announcement_id }
    let uid : Int64 = stmt.column(index=2) catch { _ => 0L }
    let uname : String = stmt.column(index=3) catch { _ => "" }
    let uavatar : String = stmt.column(index=4) catch { _ => "" }
    let content : String = stmt.column(index=5) catch { _ => "" }
    let created_at : String = stmt.column(index=6) catch { _ => "" }
    out.push({
      id,
      announcement_id: aid,
      user_id: uid.to_int(),
      user_name: uname,
      user_avatar: uavatar,
      content,
      created_at,
    })
  }
  out
}

///|
pub fn Store::create_comment(
  self : Store,
  announcement_id : String,
  user_id : Int32,
  user_name : String,
  user_avatar : String,
  content : String,
) -> CommentItem raise @plugin_kit.ApiFail {
  let id = "cmt_\{self.random_hex_sync(6)}"
  let now = @plugin_kit.now_iso()
  let trimmed = content.trim().to_owned()
  let stmt = self.conn.prepare(
    "INSERT INTO announcement_comments (id, announcement_id, user_id, user_name, user_avatar, content, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  ) catch {
    e => raise @plugin_kit.Internal("create_comment: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, announcement_id) catch { _ => () }
  stmt.bind(index=3, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=4, user_name) catch { _ => () }
  stmt.bind(index=5, user_avatar) catch { _ => () }
  stmt.bind(index=6, trimmed) catch { _ => () }
  stmt.bind(index=7, now) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("create_comment step: \{@debug.to_string(e)}")
  }
  {
    id,
    announcement_id,
    user_id,
    user_name,
    user_avatar,
    content: trimmed,
    created_at: now,
  }
}

///|
/// Delete a comment; returns `(deleted, forbidden)`.
pub fn Store::delete_comment(
  self : Store,
  comment_id : String,
  requester_id : Int32,
  is_admin : Bool,
) -> (Bool, Bool) raise @plugin_kit.ApiFail {
  let sel = self.conn.prepare(
    "SELECT user_id FROM announcement_comments WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("delete_comment sel: \{@debug.to_string(e)}")
  }
  defer (sel.finalize() catch { _ => () })
  sel.bind(index=1, comment_id) catch { _ => () }
  let has = sel.step() catch { _ => false }
  if !has {
    return (false, false)
  }
  let owner_id : Int64 = sel.column(index=0) catch { _ => 0L }
  if !is_admin && owner_id.to_int() != requester_id {
    return (false, true)
  }
  let del = self.conn.prepare(
    "DELETE FROM announcement_comments WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("delete_comment del: \{@debug.to_string(e)}")
  }
  defer (del.finalize() catch { _ => () })
  del.bind(index=1, comment_id) catch { _ => () }
  let _ = del.step() catch { _ => false }
  (true, false)
}

///|
/// ==================== Public & Scheduler Queries ====================
/// Strictly sanitized public read-only query:
/// - Only allows `status = 'published' AND public_enabled = 1` and not expired.
/// - Never returns targetUsers, receipts, or comments.
pub fn Store::get_public_announcement_by_token(
  self : Store,
  token : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> PublicAnnouncement? raise @plugin_kit.ApiFail {
  if !is_safe_id_token(token) || !token.has_prefix("pub_") {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT \{ANN_SELECT_COLS} FROM announcements a LEFT JOIN categories c ON c.id = a.category_id WHERE a.public_token = ?1 AND a.public_enabled = 1 AND a.status = 'published'",
  ) catch {
    e => raise @plugin_kit.Internal("get_public_ann: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, token) catch { _ => () }
  let has = stmt.step() catch { _ => false }
  if !has {
    return None
  }
  let ann = read_announcement_row(stmt)
  if ann.expires_at is Some(exp_iso) {
    if @plugin_kit.parse_iso_to_ms(exp_iso) is Some(exp_ms) && exp_ms <= now_ms {
      return None
    }
  }
  let encoded_tok = @plugin_kit.url_encode(token)
  let pub_atts : Array[PublicAttachment] = ann.attachments.map(att => {
    id: att.id,
    name: att.name,
    size: att.size,
    mime_type: att.mime_type,
    download_url: "/apps/announcements/api/public/\{encoded_tok}/attachments/\{@plugin_kit.url_encode(att.id)}",
  })
  Some({
    id: ann.id,
    title: ann.title,
    summary: ann.summary,
    content_md: ann.content_md,
    category_name: ann.category_name.unwrap_or("公告"),
    category_color: ann.category_color.unwrap_or("#84c56a"),
    is_pinned: ann.is_pinned,
    published_at: ann.published_at,
    expires_at: ann.expires_at,
    author_name: ann.author_name,
    attachments: pub_atts,
  })
}

///|
pub fn Store::list_due_scheduled_announcements(
  self : Store,
  now_iso : String,
) -> Array[Announcement] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{ANN_SELECT_COLS} FROM announcements a LEFT JOIN categories c ON c.id = a.category_id WHERE a.status = 'scheduled' AND a.scheduled_at IS NOT NULL AND a.scheduled_at <= ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal("list_due_scheduled: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now_iso) catch { _ => () }
  let out : Array[Announcement] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_announcement_row(stmt))
  }
  out
}

///|
pub fn Store::list_expired_published_announcements(
  self : Store,
  now_iso : String,
) -> Array[Announcement] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{ANN_SELECT_COLS} FROM announcements a LEFT JOIN categories c ON c.id = a.category_id WHERE a.status = 'published' AND a.expires_at IS NOT NULL AND a.expires_at <= ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal("list_expired_pub: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now_iso) catch { _ => () }
  let out : Array[Announcement] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_announcement_row(stmt))
  }
  out
}

///|
/// ==================== Uploaded Files ====================
pub fn Store::insert_uploaded_file(
  self : Store,
  id : String,
  original_name : String,
  stored_name : String,
  mime_type : String,
  size : Int32,
  uploader_id : Int32,
  announcement_id~ : String = "",
) -> UploadedFileRow raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT INTO uploaded_files (id, announcement_id, original_name, stored_name, mime_type, size, uploader_id, created_at) VALUES (?1, NULLIF(?2, ''), ?3, ?4, ?5, ?6, ?7, ?8)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_file: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, announcement_id) catch { _ => () }
  stmt.bind(index=3, original_name) catch { _ => () }
  stmt.bind(index=4, stored_name) catch { _ => () }
  stmt.bind(index=5, mime_type) catch { _ => () }
  stmt.bind(index=6, size.to_int64()) catch { _ => () }
  stmt.bind(index=7, uploader_id.to_int64()) catch { _ => () }
  stmt.bind(index=8, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_file step: \{@debug.to_string(e)}")
  }
  {
    id,
    announcement_id: non_empty_opt(announcement_id),
    original_name,
    stored_name,
    mime_type,
    size,
    uploader_id,
    created_at: now,
  }
}

///|
pub fn Store::get_uploaded_file(
  self : Store,
  id : String,
) -> UploadedFileRow? raise @plugin_kit.ApiFail {
  if !is_safe_id_token(id) || !id.has_prefix("att_") {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT id, COALESCE(announcement_id, ''), original_name, stored_name, mime_type, size, uploader_id, created_at FROM uploaded_files WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_file: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch { _ => false }
  if !has {
    return None
  }
  let fid : String = stmt.column(index=0) catch { _ => id }
  let aid : String = stmt.column(index=1) catch { _ => "" }
  let oname : String = stmt.column(index=2) catch { _ => "" }
  let sname : String = stmt.column(index=3) catch { _ => "" }
  let mime : String = stmt.column(index=4) catch {
    _ => "application/octet-stream"
  }
  let sz : Int64 = stmt.column(index=5) catch { _ => 0L }
  let uid : Int64 = stmt.column(index=6) catch { _ => 0L }
  let cat : String = stmt.column(index=7) catch { _ => "" }
  Some({
    id: fid,
    announcement_id: non_empty_opt(aid),
    original_name: oname,
    stored_name: sname,
    mime_type: mime,
    size: sz.to_int(),
    uploader_id: uid.to_int(),
    created_at: cat,
  })
}
