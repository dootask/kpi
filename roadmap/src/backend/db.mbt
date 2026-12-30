///|
/// SQLite WAL persistence layer with idempotent schema migration, multi-space isolation,
/// RICE scoring, similarity search, subscriptions, notification logs, and CSV export.

///|
pub struct Store {
  conn : @sqlite3.Connection
}

///|
const BOARD_SELECT_SQL : String = "SELECT b.id, b.slug, b.name, b.description, b.welcome_message, b.accent_color, b.is_public, b.allow_public_submit, b.allow_public_vote, b.allow_public_comment, b.notify_dialog_id, b.notify_dialog_name, b.archived, b.sort_order, (SELECT COUNT(*) FROM feedback_items fi WHERE fi.board_id = b.id AND fi.merged_into_id = '') AS item_count, (SELECT COUNT(*) FROM changelogs cl WHERE cl.board_id = b.id) AS changelog_count, b.created_at, b.updated_at FROM boards b"

///|
const ITEM_SELECT_SQL : String = "SELECT f.id, f.board_id, COALESCE(b.name, ''), COALESCE(b.slug, 'public'), COALESCE(b.accent_color, '#2E9E7F'), f.code, f.title, f.description, f.category, f.tags_json, f.priority, f.status, f.milestone, f.owner_userid, f.owner_name, f.owner_avatar, f.reporter_type, f.reporter_userid, f.reporter_name, f.reporter_email, f.reporter_avatar, f.vote_count, f.comment_count, (SELECT COUNT(*) FROM feedback_subscriptions s WHERE s.item_id = f.id) AS subscriber_count, f.merged_into_id, f.linked_task_id, f.linked_project_id, f.pinned, f.official_response, f.reach, f.impact, f.confidence, f.effort, f.urgency, f.rice_score, f.customer_tier, f.customer_name, f.shipped_at, f.created_at, f.updated_at FROM feedback_items f LEFT JOIN boards b ON b.id = f.board_id"

///|
const CHANGELOG_SELECT_SQL : String = "SELECT c.id, c.board_id, COALESCE(b.name, ''), COALESCE(b.accent_color, '#2E9E7F'), c.version, c.title, c.summary, c.content, c.release_date, c.category, c.published, c.linked_item_ids_json, c.author_userid, c.author_name, c.created_at, c.updated_at FROM changelogs c LEFT JOIN boards b ON b.id = c.board_id"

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
fn col_double(stmt : @sqlite3.Statement, index : Int32) -> Double {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Real(d) => d
    @sqlite3.Integer(i) => i.to_double()
    @sqlite3.Text(s) => @string.parse_double(s) catch { _ => 0.0 }
    _ => 0.0
  }
}

///|
fn has_column(
  conn : @sqlite3.Connection,
  table : String,
  col : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, "PRAGMA table_info(\{table})")
  let mut found = false
  while step_stmt(stmt) {
    if col_str(stmt, 1) == col {
      found = true
    }
  }
  finalize_stmt(stmt)
  found
}

///|
fn ensure_column(
  conn : @sqlite3.Connection,
  table : String,
  col : String,
  def_sql : String,
) -> Unit raise @plugin_kit.ApiFail {
  if !has_column(conn, table, col) {
    exec_sql(conn, "ALTER TABLE \{table} ADD COLUMN \{col} \{def_sql}")
  }
}

///|
fn parse_str_array_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  match parsed {
    Array(arr) =>
      for v in arr {
        match v {
          String(s) => {
            let trimmed = s.trim().to_owned()
            if trimmed != "" && !out.contains(trimmed) {
              out.push(trimmed)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
fn str_array_to_json_str(arr : Array[String]) -> String {
  Json::array(arr.map(fn(s) { Json::string(s) })).stringify()
}

///|
fn pad3(n : Int32) -> String {
  if n < 10 {
    "00\{n}"
  } else if n < 100 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
pub fn Store::open(
  db_path : String,
  default_portal_title~ : String = "主产品工作台",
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
    #|CREATE TABLE IF NOT EXISTS boards (
    #|  id TEXT PRIMARY KEY,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  welcome_message TEXT NOT NULL DEFAULT '',
    #|  accent_color TEXT NOT NULL DEFAULT '#2E9E7F',
    #|  is_public INTEGER NOT NULL DEFAULT 1,
    #|  allow_public_submit INTEGER NOT NULL DEFAULT 1,
    #|  allow_public_vote INTEGER NOT NULL DEFAULT 1,
    #|  allow_public_comment INTEGER NOT NULL DEFAULT 1,
    #|  notify_dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  notify_dialog_name TEXT NOT NULL DEFAULT '',
    #|  archived INTEGER NOT NULL DEFAULT 0,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS feedback_items (
    #|  id TEXT PRIMARY KEY,
    #|  board_id TEXT NOT NULL,
    #|  code TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT 'feature',
    #|  tags_json TEXT NOT NULL DEFAULT '[]',
    #|  priority TEXT NOT NULL DEFAULT 'medium',
    #|  status TEXT NOT NULL DEFAULT 'under_review',
    #|  milestone TEXT NOT NULL DEFAULT '',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  reporter_type TEXT NOT NULL DEFAULT 'internal',
    #|  reporter_userid INTEGER NOT NULL DEFAULT 0,
    #|  reporter_name TEXT NOT NULL DEFAULT '',
    #|  reporter_email TEXT NOT NULL DEFAULT '',
    #|  reporter_avatar TEXT NOT NULL DEFAULT '',
    #|  vote_count INTEGER NOT NULL DEFAULT 0,
    #|  comment_count INTEGER NOT NULL DEFAULT 0,
    #|  merged_into_id TEXT NOT NULL DEFAULT '',
    #|  linked_task_id INTEGER NOT NULL DEFAULT 0,
    #|  linked_project_id INTEGER NOT NULL DEFAULT 0,
    #|  pinned INTEGER NOT NULL DEFAULT 0,
    #|  official_response TEXT NOT NULL DEFAULT '',
    #|  reach INTEGER NOT NULL DEFAULT 100,
    #|  impact INTEGER NOT NULL DEFAULT 3,
    #|  confidence INTEGER NOT NULL DEFAULT 80,
    #|  effort REAL NOT NULL DEFAULT 2.0,
    #|  urgency INTEGER NOT NULL DEFAULT 3,
    #|  rice_score REAL NOT NULL DEFAULT 120.0,
    #|  customer_tier TEXT NOT NULL DEFAULT 'standard',
    #|  customer_name TEXT NOT NULL DEFAULT '',
    #|  shipped_at INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_items_board_status ON feedback_items(board_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_items_votes ON feedback_items(vote_count DESC, updated_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS feedback_votes (
    #|  id TEXT PRIMARY KEY,
    #|  item_id TEXT NOT NULL,
    #|  voter_key TEXT NOT NULL,
    #|  voter_type TEXT NOT NULL DEFAULT 'internal',
    #|  voter_userid INTEGER NOT NULL DEFAULT 0,
    #|  voter_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  UNIQUE(item_id, voter_key),
    #|  FOREIGN KEY (item_id) REFERENCES feedback_items(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_votes_item ON feedback_votes(item_id);
    #|
    #|CREATE TABLE IF NOT EXISTS feedback_comments (
    #|  id TEXT PRIMARY KEY,
    #|  item_id TEXT NOT NULL,
    #|  author_type TEXT NOT NULL DEFAULT 'member',
    #|  author_userid INTEGER NOT NULL DEFAULT 0,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  author_avatar TEXT NOT NULL DEFAULT '',
    #|  body TEXT NOT NULL,
    #|  is_internal_note INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  FOREIGN KEY (item_id) REFERENCES feedback_items(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_comments_item ON feedback_comments(item_id, created_at ASC);
    #|
    #|CREATE TABLE IF NOT EXISTS feedback_subscriptions (
    #|  id TEXT PRIMARY KEY,
    #|  item_id TEXT NOT NULL,
    #|  subscriber_key TEXT NOT NULL,
    #|  subscriber_type TEXT NOT NULL DEFAULT 'guest',
    #|  subscriber_userid INTEGER NOT NULL DEFAULT 0,
    #|  subscriber_name TEXT NOT NULL DEFAULT '',
    #|  subscriber_email TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  UNIQUE(item_id, subscriber_key),
    #|  FOREIGN KEY (item_id) REFERENCES feedback_items(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_subs_item ON feedback_subscriptions(item_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS notification_logs (
    #|  id TEXT PRIMARY KEY,
    #|  board_id TEXT NOT NULL DEFAULT '',
    #|  item_id TEXT NOT NULL,
    #|  event_type TEXT NOT NULL,
    #|  channel TEXT NOT NULL,
    #|  recipient_type TEXT NOT NULL DEFAULT 'internal',
    #|  recipient_label TEXT NOT NULL DEFAULT '',
    #|  recipient_target TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'queued',
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  FOREIGN KEY (item_id) REFERENCES feedback_items(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_nlogs_item ON notification_logs(item_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS changelogs (
    #|  id TEXT PRIMARY KEY,
    #|  board_id TEXT NOT NULL,
    #|  version TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  content TEXT NOT NULL DEFAULT '',
    #|  release_date TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT 'feature',
    #|  published INTEGER NOT NULL DEFAULT 1,
    #|  linked_item_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  author_userid INTEGER NOT NULL DEFAULT 0,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_changelogs_board ON changelogs(board_id, release_date DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS known_admins (
    #|  userid INTEGER PRIMARY KEY,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS meta (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(conn, schema_sql)

  // Idempotent column migrations for existing 0.1.0 SQLite databases
  ensure_column(conn, "boards", "welcome_message", "TEXT NOT NULL DEFAULT ''")
  ensure_column(conn, "boards", "accent_color", "TEXT NOT NULL DEFAULT '#2E9E7F'")
  ensure_column(conn, "boards", "notify_dialog_id", "INTEGER NOT NULL DEFAULT 0")
  ensure_column(conn, "boards", "notify_dialog_name", "TEXT NOT NULL DEFAULT ''")
  ensure_column(conn, "boards", "archived", "INTEGER NOT NULL DEFAULT 0")
  ensure_column(conn, "boards", "sort_order", "INTEGER NOT NULL DEFAULT 0")

  ensure_column(conn, "feedback_items", "reach", "INTEGER NOT NULL DEFAULT 100")
  ensure_column(conn, "feedback_items", "impact", "INTEGER NOT NULL DEFAULT 3")
  ensure_column(conn, "feedback_items", "confidence", "INTEGER NOT NULL DEFAULT 80")
  ensure_column(conn, "feedback_items", "effort", "REAL NOT NULL DEFAULT 2.0")
  ensure_column(conn, "feedback_items", "urgency", "INTEGER NOT NULL DEFAULT 3")
  ensure_column(conn, "feedback_items", "rice_score", "REAL NOT NULL DEFAULT 0.0")
  ensure_column(conn, "feedback_items", "customer_tier", "TEXT NOT NULL DEFAULT 'standard'")
  ensure_column(conn, "feedback_items", "customer_name", "TEXT NOT NULL DEFAULT ''")

  exec_sql(
    conn,
    "CREATE INDEX IF NOT EXISTS idx_items_rice ON feedback_items(rice_score DESC, updated_at DESC);",
  )

  let store : Store = { conn, }
  store.ensure_default_board(default_portal_title)
  if !skip_seed {
    store.seed_if_empty()
    store.ensure_second_demo_board()
  }
  store.backfill_migrated_rice_and_tiers()
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::ensure_default_board(
  self : Store,
  default_portal_title : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM boards")
  let mut cnt = 0
  if step_stmt(stmt) {
    cnt = col_int(stmt, 0)
  }
  finalize_stmt(stmt)
  if cnt > 0 {
    return
  }
  let now = @plugin_kit.now_ms()
  let title = if default_portal_title.trim().to_owned() == "" {
    "主产品工作台"
  } else {
    default_portal_title.trim().to_owned()
  }
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO boards (id, slug, name, description, welcome_message, accent_color, is_public, allow_public_submit, allow_public_vote, allow_public_comment, notify_dialog_id, notify_dialog_name, archived, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '#2E9E7F', 1, 1, 1, 1, 0, '', 0, 0, ?, ?)",
  )
  bind_all(ins, [
    @sqlite3.Text("board-default"),
    @sqlite3.Text("public"),
    @sqlite3.Text(title),
    @sqlite3.Text(
      "收集用户与团队的产品建议、透明公示开发路线图并同步版本更新日志。",
    ),
    @sqlite3.Text(
      "欢迎提交您的产品建议与使用痛点，为高价值需求投票助力排期。",
    ),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(ins)
  finalize_stmt(ins)
}

///|
fn Store::get_meta(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM meta WHERE key = ?")
  bind_all(stmt, [@sqlite3.Text(key)])
  let res = if step_stmt(stmt) { Some(col_str(stmt, 0)) } else { None }
  finalize_stmt(stmt)
  res
}

///|
fn Store::set_meta(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_all(stmt, [@sqlite3.Text(key), @sqlite3.Text(value)])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)
}

///|
fn Store::next_item_code(self : Store) -> String raise @plugin_kit.ApiFail {
  let current = match self.get_meta("item_seq") {
    Some(s) => @string.parse_int(s) catch { _ => 0 }
    None => 0
  }
  let next = current + 1
  self.set_meta("item_seq", next.to_string())
  "RM-\{pad3(next)}"
}

///|
fn Store::backfill_migrated_rice_and_tiers(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  // Enrich legacy 0.1.0 seed items (only when rice_score is still 0, never overwriting user edits)
  let seed_rice : Array[(String, Int32, Int32, Int32, Double, Int32, String, String)] = [
    ("item-seed-01", 320, 5, 90, 3.0, 5, "strategic", "星辰科技"),
    ("item-seed-02", 240, 4, 85, 2.5, 4, "core", "华瑞物流"),
    ("item-seed-03", 400, 5, 80, 4.0, 4, "strategic", "云帆金融"),
    ("item-seed-04", 180, 4, 90, 2.0, 3, "core", "青禾医疗"),
    ("item-seed-05", 260, 4, 80, 3.0, 3, "standard", ""),
    ("item-seed-06", 150, 3, 95, 1.0, 4, "standard", ""),
    ("item-seed-07", 500, 5, 95, 4.0, 5, "strategic", "明远教育"),
    ("item-seed-08", 40, 1, 60, 3.0, 1, "standard", ""),
  ]
  for row in seed_rice {
    let (id, reach, impact, conf, effort, urg, tier, cname) = row
    let score = compute_rice_score(reach, impact, conf, effort)
    let upd = prepare_stmt(
      self.conn,
      "UPDATE feedback_items SET reach = ?, impact = ?, confidence = ?, effort = ?, urgency = ?, rice_score = ?, customer_tier = CASE WHEN customer_tier = 'standard' THEN ? ELSE customer_tier END, customer_name = CASE WHEN customer_name = '' THEN ? ELSE customer_name END WHERE id = ? AND rice_score <= 0",
    )
    bind_all(upd, [
      @sqlite3.Integer(reach.to_int64()),
      @sqlite3.Integer(impact.to_int64()),
      @sqlite3.Integer(conf.to_int64()),
      @sqlite3.Real(effort),
      @sqlite3.Integer(urg.to_int64()),
      @sqlite3.Real(score),
      @sqlite3.Text(tier),
      @sqlite3.Text(cname),
      @sqlite3.Text(id),
    ])
    let _ = step_stmt(upd)
    finalize_stmt(upd)
  }

  // Backfill any other migrated rows whose rice_score is still 0
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, reach, impact, confidence, effort FROM feedback_items WHERE rice_score <= 0",
  )
  let pending : Array[(String, Double)] = []
  while step_stmt(stmt) {
    let id = col_str(stmt, 0)
    let r = col_int(stmt, 1)
    let im = col_int(stmt, 2)
    let c = col_int(stmt, 3)
    let ef = col_double(stmt, 4)
    pending.push((id, compute_rice_score(r, im, c, ef)))
  }
  finalize_stmt(stmt)
  for pair in pending {
    let (id, score) = pair
    let upd = prepare_stmt(
      self.conn,
      "UPDATE feedback_items SET rice_score = ? WHERE id = ?",
    )
    bind_all(upd, [@sqlite3.Real(score), @sqlite3.Text(id)])
    let _ = step_stmt(upd)
    finalize_stmt(upd)
  }

  // Ensure default board has a polite welcome message if empty on migrated DB
  exec_sql(
    self.conn,
    "UPDATE boards SET welcome_message = '欢迎提交您的产品建议与使用痛点，为高价值需求投票助力排期。' WHERE id = 'board-default' AND welcome_message = ''",
  )
}

///|
/// Ensure at least 2 demo spaces exist on first start or migration without touching existing data.
fn Store::ensure_second_demo_board(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.get_meta("multi_board_seeded_v2") is Some(_) {
    return
  }
  let cnt_stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM boards")
  let cnt = if step_stmt(cnt_stmt) { col_int(cnt_stmt, 0) } else { 0 }
  finalize_stmt(cnt_stmt)
  if cnt >= 2 {
    self.set_meta("multi_board_seeded_v2", "1")
    return
  }

  let now = @plugin_kit.now_ms()
  let day = 86_400_000L
  let ins_b = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO boards (id, slug, name, description, welcome_message, accent_color, is_public, allow_public_submit, allow_public_vote, allow_public_comment, notify_dialog_id, notify_dialog_name, archived, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '#2F7AE5', 1, 1, 1, 1, 0, '', 0, 1, ?, ?)",
  )
  bind_all(ins_b, [
    @sqlite3.Text("board-open-api"),
    @sqlite3.Text("open-api"),
    @sqlite3.Text("开放平台与 API"),
    @sqlite3.Text(
      "开放接口、Webhook 事件订阅、SDK 与第三方生态集成的专属反馈与路线图空间。",
    ),
    @sqlite3.Text(
      "欢迎开发者与生态集成伙伴提交接口能力建议，及时追踪开放平台版本演进。",
    ),
    @sqlite3.Integer(now - 20L * day),
    @sqlite3.Integer(now - day),
  ])
  let _ = step_stmt(ins_b)
  finalize_stmt(ins_b)

  let api_items : Array[
    (
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      Int32,
      Bool,
      String,
      Int32,
      Int32,
      Int32,
      Double,
      Int32,
      String,
      String,
      Int64,
      Int64,
    ),
  ] = [
    (
      "item-api-01",
      "RM-009",
      "OpenAPI 细粒度 Scope 令牌与调用配额告警",
      "支持为不同第三方系统颁发按接口维度授权的细粒度访问令牌，并在日调用量达到 80% 时自动触发告警通知。",
      "integration",
      "[\"OpenAPI\",\"权限安全\"]",
      "urgent",
      "in_progress",
      "v1.3.0",
      "陈明远",
      47,
      true,
      "令牌 Scope 鉴权中间件已通过安全审计，正在补齐控制台配额告警配置界面。",
      380,
      5,
      90,
      3.0,
      5,
      "strategic",
      "云帆金融",
      0L,
      now - 8L * day,
    ),
    (
      "item-api-02",
      "RM-010",
      "Webhook 失败死信队列与控制台一键重放",
      "下游服务短时抖动导致 Webhook 投递失败时，希望在开放平台控制台查看完整请求头/响应体并支持一键重放。",
      "feature",
      "[\"Webhook\",\"可观测性\"]",
      "high",
      "planned",
      "v1.4.0",
      "周启航",
      33,
      false,
      "已纳入开放平台 v1.4.0 规划，将保留 7 天内投递日志并支持批量重放。",
      260,
      4,
      85,
      2.5,
      3,
      "core",
      "星辰科技",
      0L,
      now - 5L * day,
    ),
    (
      "item-api-03",
      "RM-011",
      "提供 TypeScript / Go 官方 SDK 与沙箱调试工具",
      "希望提供带完整类型声明的官方 SDK 以及免部署在线接口沙箱，降低新接入团队的首日联调成本。",
      "improvement",
      "[\"SDK\",\"开发者体验\"]",
      "medium",
      "under_review",
      "",
      "林嘉欣",
      21,
      false,
      "",
      190,
      3,
      80,
      4.0,
      2,
      "standard",
      "",
      0L,
      now - 3L * day,
    ),
  ]

  for row in api_items {
    let (
      id,
      code,
      title,
      desc,
      cat,
      tags_json,
      prio,
      status,
      milestone,
      reporter_name,
      votes,
      pinned,
      official_resp,
      reach,
      impact,
      conf,
      effort,
      urg,
      tier,
      cname,
      shipped_at,
      created_at,
    ) = row
    let score = compute_rice_score(reach, impact, conf, effort)
    let ins = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO feedback_items (id, board_id, code, title, description, category, tags_json, priority, status, milestone, owner_userid, owner_name, owner_avatar, reporter_type, reporter_userid, reporter_name, reporter_email, reporter_avatar, vote_count, comment_count, merged_into_id, linked_task_id, linked_project_id, pinned, official_response, reach, impact, confidence, effort, urgency, rice_score, customer_tier, customer_name, shipped_at, created_at, updated_at) VALUES (?, 'board-open-api', ?, ?, ?, ?, ?, ?, ?, ?, 0, '', '', 'guest', 0, ?, '', '', ?, 0, '', 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_all(ins, [
      @sqlite3.Text(id),
      @sqlite3.Text(code),
      @sqlite3.Text(title),
      @sqlite3.Text(desc),
      @sqlite3.Text(cat),
      @sqlite3.Text(tags_json),
      @sqlite3.Text(prio),
      @sqlite3.Text(status),
      @sqlite3.Text(milestone),
      @sqlite3.Text(reporter_name),
      @sqlite3.Integer(votes.to_int64()),
      @sqlite3.Integer(if pinned { 1L } else { 0L }),
      @sqlite3.Text(official_resp),
      @sqlite3.Integer(reach.to_int64()),
      @sqlite3.Integer(impact.to_int64()),
      @sqlite3.Integer(conf.to_int64()),
      @sqlite3.Real(effort),
      @sqlite3.Integer(urg.to_int64()),
      @sqlite3.Real(score),
      @sqlite3.Text(tier),
      @sqlite3.Text(cname),
      @sqlite3.Integer(shipped_at),
      @sqlite3.Integer(created_at),
      @sqlite3.Integer(now - day),
    ])
    let _ = step_stmt(ins)
    finalize_stmt(ins)
  }

  // Ensure item_seq is at least 11
  let cur_seq = match self.get_meta("item_seq") {
    Some(s) => @string.parse_int(s) catch { _ => 0 }
    None => 0
  }
  if cur_seq < 11 {
    self.set_meta("item_seq", "11")
  }

  let cl_date = @plugin_kit.format_date_utc(now - 6L * day)
  let ins_cl = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO changelogs (id, board_id, version, title, summary, content, release_date, category, published, linked_item_ids_json, author_userid, author_name, created_at, updated_at) VALUES ('cl-api-01', 'board-open-api', 'v1.2.0', '开放平台 Webhook 签名与事件过滤上线', '正式发布 HMAC-SHA256 回调签名校验与事件订阅过滤，提升企业集成安全性。', '- 支持按事件类型精确订阅回调通知\n- 新增请求头签名校验与时间戳防重放保护\n- 开放平台文档同步补充错误码速查表', ?, 'feature', 1, '[]', 0, '开放平台团队', ?, ?)",
  )
  bind_all(ins_cl, [
    @sqlite3.Text(cl_date),
    @sqlite3.Integer(now - 6L * day),
    @sqlite3.Integer(now - 6L * day),
  ])
  let _ = step_stmt(ins_cl)
  finalize_stmt(ins_cl)

  self.set_meta("multi_board_seeded_v2", "1")
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM feedback_items")
  let mut cnt = 0
  if step_stmt(stmt) {
    cnt = col_int(stmt, 0)
  }
  finalize_stmt(stmt)
  if cnt > 0 {
    return
  }
  let board = self.get_default_board()
  let now = @plugin_kit.now_ms()
  let day = 86_400_000L

  let seed_items : Array[
    (
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      String,
      Int32,
      String,
      String,
      Int32,
      Bool,
      String,
      Int32,
      Int32,
      Int32,
      Double,
      Int32,
      String,
      String,
      Int64,
      Int64,
    ),
  ] = [
    (
      "item-seed-01",
      "RM-001",
      "支持自定义多维度筛选视图并保存为快捷方案",
      "日常排期评审时需要频繁按优先级、负责团队与目标季度组合筛选，希望能够把常用筛选条件保存为个人或团队快捷视图，一键切换。",
      "feature",
      "[\"筛选视图\",\"效率提升\"]",
      "high",
      "in_progress",
      "v2.4.0",
      0,
      "陈明远",
      "guest",
      42,
      true,
      "已完成交互方案定稿，正在进行前端状态持久化与服务端同步联调，预计随 v2.4.0 发布。",
      320,
      5,
      90,
      3.0,
      5,
      "strategic",
      "星辰科技",
      0L,
      now - 14L * day,
    ),
    (
      "item-seed-02",
      "RM-002",
      "移动端离线草稿自动缓存与弱网恢复提交",
      "在差旅或高铁等弱网场景下编辑长文本反馈时，偶发网络中断会导致已填写内容丢失，希望自动缓存草稿并在网络恢复后提示续传。",
      "ux",
      "[\"移动端\",\"离线草稿\"]",
      "high",
      "in_progress",
      "v2.4.0",
      0,
      "林嘉欣",
      "guest",
      36,
      false,
      "核心本地 IndexedDB 草稿机制已合入主干，正在补充多标签页冲突合并测试。",
      240,
      4,
      85,
      2.5,
      4,
      "core",
      "华瑞物流",
      0L,
      now - 11L * day,
    ),
    (
      "item-seed-03",
      "RM-003",
      "Webhook 事件订阅：状态变更自动推送外部工单与研发系统",
      "当需求流转为「规划中」或「已上线」时，支持按事件类型触发签名 Webhook，方便与自建 CI/CD、工单系统及客服知识库自动联动。",
      "integration",
      "[\"Webhook\",\"开放接口\"]",
      "high",
      "planned",
      "v2.5.0",
      0,
      "周启航",
      "guest",
      51,
      true,
      "已纳入 Q2 开放能力专项规划，将支持 HMAC-SHA256 签名校验与失败自动重试。",
      400,
      5,
      80,
      4.0,
      4,
      "strategic",
      "云帆金融",
      0L,
      now - 9L * day,
    ),
    (
      "item-seed-04",
      "RM-004",
      "需求池批量导出 Excel 与季度复盘统计报表",
      "每季度需要向客户与管理层汇报高票需求采纳率与上线周期，希望一键导出带投票数、状态流转时间与关联版本的明细表格。",
      "improvement",
      "[\"数据导出\",\"报表\"]",
      "medium",
      "planned",
      "v2.5.0",
      0,
      "苏婉清",
      "guest",
      28,
      false,
      "计划与季度分析面板同步推出，支持按时间区间筛选后导出 CSV/Excel。",
      180,
      4,
      90,
      2.0,
      3,
      "core",
      "青禾医疗",
      0L,
      now - 7L * day,
    ),
    (
      "item-seed-05",
      "RM-005",
      "评论区支持 @提及相关成员并发送站内提醒",
      "讨论复杂需求时希望在官方回复或内部备注中直接提及研发或设计同学，快速对齐技术可行性。",
      "feature",
      "[\"协作\",\"消息提醒\"]",
      "medium",
      "under_review",
      "",
      0,
      "陆景川",
      "guest",
      19,
      false,
      "",
      260,
      4,
      80,
      3.0,
      3,
      "standard",
      "",
      0L,
      now - 4L * day,
    ),
    (
      "item-seed-06",
      "RM-006",
      "优化长列表在暗黑模式下的标签对比度与焦点边框",
      "部分自定义分类标签在深色模式下文字略显偏暗，希望能统一提升对比度并增强键盘 Tab 导航时的焦点可见性。",
      "bug",
      "[\"深色模式\",\"无障碍\"]",
      "medium",
      "under_review",
      "",
      0,
      "许知夏",
      "guest",
      14,
      false,
      "",
      150,
      3,
      95,
      1.0,
      4,
      "standard",
      "",
      0L,
      now - 2L * day,
    ),
    (
      "item-seed-07",
      "RM-007",
      "对外公开门户支持免登录透明 iframe 嵌入官网与帮助中心",
      "希望把公开需求反馈、路线图看板和更新日志以无缝 iframe 方式嵌入到我们的官网与客户帮助中心，支持自动同步高度与深浅主题跟随。",
      "integration",
      "[\"公开门户\",\"iframe嵌入\"]",
      "high",
      "shipped",
      "v2.3.0",
      0,
      "顾承安",
      "guest",
      64,
      false,
      "已在 v2.3.0 正式上线！在分享弹窗切换「嵌入网站」即可配置透明背景、隐藏顶栏与主题参数。",
      500,
      5,
      95,
      4.0,
      5,
      "strategic",
      "明远教育",
      now - 5L * day,
      now - 28L * day,
    ),
    (
      "item-seed-08",
      "RM-008",
      "允许访客直接修改他人已提交的需求标题与优先级",
      "希望开放所有访客自由编辑需求池中任意条目的标题和优先级，减少管理员维护工作量。",
      "ux",
      "[\"权限安全\"]",
      "low",
      "declined",
      "",
      0,
      "匿名访客",
      "guest",
      5,
      false,
      "出于信息安全与防恶意篡改考虑暂不开放跨人编辑权限，建议通过评论区补充场景说明或投票提升优先级。",
      40,
      1,
      60,
      3.0,
      1,
      "standard",
      "",
      0L,
      now - 18L * day,
    ),
  ]

  for row in seed_items {
    let (
      id,
      code,
      title,
      desc,
      cat,
      tags_json,
      prio,
      status,
      milestone,
      owner_uid,
      reporter_name,
      reporter_type,
      votes,
      pinned,
      official_resp,
      reach,
      impact,
      conf,
      effort,
      urg,
      tier,
      cname,
      shipped_at,
      created_at,
    ) = row
    let score = compute_rice_score(reach, impact, conf, effort)
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO feedback_items (id, board_id, code, title, description, category, tags_json, priority, status, milestone, owner_userid, owner_name, owner_avatar, reporter_type, reporter_userid, reporter_name, reporter_email, reporter_avatar, vote_count, comment_count, merged_into_id, linked_task_id, linked_project_id, pinned, official_response, reach, impact, confidence, effort, urgency, rice_score, customer_tier, customer_name, shipped_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, 0, ?, '', '', ?, 0, '', 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_all(ins, [
      @sqlite3.Text(id),
      @sqlite3.Text(board.id),
      @sqlite3.Text(code),
      @sqlite3.Text(title),
      @sqlite3.Text(desc),
      @sqlite3.Text(cat),
      @sqlite3.Text(tags_json),
      @sqlite3.Text(prio),
      @sqlite3.Text(status),
      @sqlite3.Text(milestone),
      @sqlite3.Integer(owner_uid.to_int64()),
      @sqlite3.Text(reporter_type),
      @sqlite3.Text(reporter_name),
      @sqlite3.Integer(votes.to_int64()),
      @sqlite3.Integer(if pinned { 1L } else { 0L }),
      @sqlite3.Text(official_resp),
      @sqlite3.Integer(reach.to_int64()),
      @sqlite3.Integer(impact.to_int64()),
      @sqlite3.Integer(conf.to_int64()),
      @sqlite3.Real(effort),
      @sqlite3.Integer(urg.to_int64()),
      @sqlite3.Real(score),
      @sqlite3.Text(tier),
      @sqlite3.Text(cname),
      @sqlite3.Integer(shipped_at),
      @sqlite3.Integer(created_at),
      @sqlite3.Integer(now - day),
    ])
    let _ = step_stmt(ins)
    finalize_stmt(ins)
  }
  self.set_meta("item_seq", "8")

  // Seed realistic comments
  let seed_comments : Array[
    (String, String, String, String, String, Bool, Int64),
  ] = [
    (
      "cmt-seed-01",
      "item-seed-01",
      "guest",
      "陈明远",
      "强烈希望支持把常用筛选方案固定到顶部快捷条，我们每周一排期会都要切 4-5 次筛选条件。",
      false,
      now - 12L * day,
    ),
    (
      "cmt-seed-02",
      "item-seed-01",
      "official",
      "产品团队",
      "感谢详细反馈！方案已支持保存多个命名视图，并在桌面端提供一键切换入口，敬请期待 v2.4.0。",
      false,
      now - 10L * day,
    ),
    (
      "cmt-seed-03",
      "item-seed-01",
      "official",
      "产品负责人",
      "内部评审备注：首期先支持个人视图本地 + 服务端同步，二期再扩展团队共享视图权限。",
      true,
      now - 9L * day,
    ),
    (
      "cmt-seed-04",
      "item-seed-03",
      "guest",
      "周启航",
      "建议在 Webhook Payload 中附带触发前后的状态字段，方便下游系统做增量同步。",
      false,
      now - 6L * day,
    ),
    (
      "cmt-seed-05",
      "item-seed-07",
      "official",
      "产品团队",
      "透明嵌入能力已正式发布，支持 ?embed=1、?hideHeader=1、?theme=light|dark 与自动高度同步。",
      false,
      now - 5L * day,
    ),
  ]
  for c in seed_comments {
    let (cid, iid, atype, aname, body, is_note, ts) = c
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO feedback_comments (id, item_id, author_type, author_userid, author_name, author_avatar, body, is_internal_note, created_at) VALUES (?, ?, ?, 0, ?, '', ?, ?, ?)",
    )
    bind_all(ins, [
      @sqlite3.Text(cid),
      @sqlite3.Text(iid),
      @sqlite3.Text(atype),
      @sqlite3.Text(aname),
      @sqlite3.Text(body),
      @sqlite3.Integer(if is_note { 1L } else { 0L }),
      @sqlite3.Integer(ts),
    ])
    let _ = step_stmt(ins)
    finalize_stmt(ins)
  }
  self.recount_all_comments()

  // Seed 3 published changelogs
  let today_ms = now
  let d1 = @plugin_kit.format_date_utc(today_ms - 5L * day)
  let d2 = @plugin_kit.format_date_utc(today_ms - 22L * day)
  let d3 = @plugin_kit.format_date_utc(today_ms - 45L * day)
  let seed_logs : Array[
    (String, String, String, String, String, String, String, String, Int64),
  ] = [
    (
      "cl-seed-01",
      "v2.3.0",
      "公开门户透明嵌入与路线图看板升级",
      "新增免登录透明 iframe 嵌入、二维码分享与路线图三栏看板，全面支持深浅主题自动跟随。",
      "- 新增公开门户透明 iframe 嵌入模式，支持自动高度同步与隐藏顶栏配置\n- 升级路线图三栏看板（规划中 / 开发中 / 已上线），清晰呈现里程碑进度\n- 需求上线后自动向内部提报人推送进度提醒",
      d1,
      "feature",
      "[\"item-seed-07\"]",
      now - 5L * day,
    ),
    (
      "cl-seed-02",
      "v2.2.0",
      "投票防刷机制与重复需求一键归并",
      "完善访客与成员投票去重校验，新增管理员需求归并流程并自动累计支持票数。",
      "- 支持对相似建议执行一键归并，自动汇总去重后的有效投票数\n- 优化需求详情抽屉的评论区视觉分层，明确区分官方回复与访客评论\n- 支持将采纳需求一键转为项目协作任务",
      d2,
      "improvement",
      "[]",
      now - 22L * day,
    ),
    (
      "cl-seed-03",
      "v2.1.0",
      "中英文双语与移动端卡片交互体验优化",
      "全面适配窄屏色块卡片视图与双语热切换，提升移动端随时评审与投票效率。",
      "- 补齐完整中英文双语界面与状态标签\n- 移动端列表自动切换为无边框色块卡片，支持单手快速投票与筛选\n- 修复部分浏览器日期控件垂直对齐偏移问题",
      d3,
      "fix",
      "[]",
      now - 45L * day,
    ),
  ]
  for cl in seed_logs {
    let (id, ver, title, summary, content, rdate, cat, linked_json, ts) = cl
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO changelogs (id, board_id, version, title, summary, content, release_date, category, published, linked_item_ids_json, author_userid, author_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, '产品团队', ?, ?)",
    )
    bind_all(ins, [
      @sqlite3.Text(id),
      @sqlite3.Text(board.id),
      @sqlite3.Text(ver),
      @sqlite3.Text(title),
      @sqlite3.Text(summary),
      @sqlite3.Text(content),
      @sqlite3.Text(rdate),
      @sqlite3.Text(cat),
      @sqlite3.Text(linked_json),
      @sqlite3.Integer(ts),
      @sqlite3.Integer(ts),
    ])
    let _ = step_stmt(ins)
    finalize_stmt(ins)
  }
}

///|
fn Store::recount_all_comments(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    "UPDATE feedback_items SET comment_count = (SELECT COUNT(*) FROM feedback_comments c WHERE c.item_id = feedback_items.id AND c.is_internal_note = 0)",
  )
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO known_admins (userid, updated_at) VALUES (?, ?) ON CONFLICT(userid) DO UPDATE SET updated_at = excluded.updated_at",
  )
  bind_all(stmt, [
    @sqlite3.Integer(userid.to_int64()),
    @sqlite3.Integer(@plugin_kit.now_ms()),
  ])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT userid FROM known_admins")
  let out : Array[Int32] = []
  while step_stmt(stmt) {
    let id = col_int(stmt, 0)
    if id > 0 {
      out.push(id)
    }
  }
  finalize_stmt(stmt)
  out
}

///|
pub fn Store::count_under_review(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM feedback_items fi JOIN boards b ON b.id = fi.board_id WHERE fi.status = 'under_review' AND fi.merged_into_id = '' AND b.archived = 0",
  )
  let cnt = if step_stmt(stmt) { col_int(stmt, 0) } else { 0 }
  finalize_stmt(stmt)
  cnt
}

///|
fn read_board_row(stmt : @sqlite3.Statement) -> Board {
  {
    id: col_str(stmt, 0),
    slug: col_str(stmt, 1),
    name: col_str(stmt, 2),
    description: col_str(stmt, 3),
    welcome_message: col_str(stmt, 4),
    accent_color: normalize_accent_color(col_str(stmt, 5)),
    is_public: col_int(stmt, 6) != 0,
    allow_public_submit: col_int(stmt, 7) != 0,
    allow_public_vote: col_int(stmt, 8) != 0,
    allow_public_comment: col_int(stmt, 9) != 0,
    notify_dialog_id: col_int(stmt, 10),
    notify_dialog_name: col_str(stmt, 11),
    archived: col_int(stmt, 12) != 0,
    sort_order: col_int(stmt, 13),
    item_count: col_int(stmt, 14),
    changelog_count: col_int(stmt, 15),
    created_at: col_int64(stmt, 16),
    updated_at: col_int64(stmt, 17),
  }
}

///|
pub fn Store::list_boards(
  self : Store,
  include_archived~ : Bool = false,
) -> Array[Board] raise @plugin_kit.ApiFail {
  let where_clause = if include_archived { "" } else { " WHERE b.archived = 0" }
  let stmt = prepare_stmt(
    self.conn,
    "\{BOARD_SELECT_SQL}\{where_clause} ORDER BY b.archived ASC, b.sort_order ASC, b.created_at ASC",
  )
  let out : Array[Board] = []
  while step_stmt(stmt) {
    out.push(read_board_row(stmt))
  }
  finalize_stmt(stmt)
  out
}

///|
pub fn Store::get_board_by_id(
  self : Store,
  id : String,
) -> Board? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{BOARD_SELECT_SQL} WHERE b.id = ? LIMIT 1",
  )
  bind_all(stmt, [@sqlite3.Text(id.trim().to_owned())])
  let res = if step_stmt(stmt) { Some(read_board_row(stmt)) } else { None }
  finalize_stmt(stmt)
  res
}

///|
pub fn Store::get_default_board(self : Store) -> Board raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{BOARD_SELECT_SQL} WHERE b.archived = 0 ORDER BY b.sort_order ASC, b.created_at ASC LIMIT 1",
  )
  if step_stmt(stmt) {
    let b = read_board_row(stmt)
    finalize_stmt(stmt)
    return b
  }
  finalize_stmt(stmt)
  // Fallback to any board if all archived
  let fallback = prepare_stmt(
    self.conn,
    "\{BOARD_SELECT_SQL} ORDER BY b.created_at ASC LIMIT 1",
  )
  if !step_stmt(fallback) {
    finalize_stmt(fallback)
    raise @plugin_kit.NotFound("未找到默认空间配置")
  }
  let b = read_board_row(fallback)
  finalize_stmt(fallback)
  b
}

///|
pub fn Store::get_board_by_slug(
  self : Store,
  slug : String,
) -> Board? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{BOARD_SELECT_SQL} WHERE b.slug = ? LIMIT 1",
  )
  bind_all(stmt, [@sqlite3.Text(slug.trim().to_owned().to_lower())])
  let res = if step_stmt(stmt) { Some(read_board_row(stmt)) } else { None }
  finalize_stmt(stmt)
  res
}

///|
fn Store::resolve_target_board(
  self : Store,
  board_id : String,
) -> Board raise @plugin_kit.ApiFail {
  let trimmed = board_id.trim().to_owned()
  if trimmed == "" || trimmed == "all" || trimmed == "default" {
    return self.get_default_board()
  }
  match self.get_board_by_id(trimmed) {
    Some(b) => b
    None =>
      match self.get_board_by_slug(trimmed) {
        Some(b) => b
        None => raise @plugin_kit.NotFound("未找到指定的产品空间")
      }
  }
}

///|
pub async fn Store::create_board(
  self : Store,
  input : CreateBoardInput,
) -> Board raise @plugin_kit.ApiFail {
  let name = input.name.trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("INVALID_NAME", "空间名称不能为空")
  }
  let raw_slug = if input.slug.trim().to_owned() == "" {
    "space-\{@plugin_kit.random_hex(3)}"
  } else {
    input.slug
  }
  let slug = sanitize_slug(raw_slug)
  if self.get_board_by_slug(slug) is Some(_) {
    raise @plugin_kit.BadRequest("SLUG_CONFLICT", "该访问路径标识 (Slug) 已被占用")
  }
  let max_stmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(sort_order), 0) FROM boards",
  )
  let next_order = if step_stmt(max_stmt) {
    col_int(max_stmt, 0) + 1
  } else {
    1
  }
  finalize_stmt(max_stmt)

  let id = "board-\{@plugin_kit.random_hex(6)}"
  let now = @plugin_kit.now_ms()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO boards (id, slug, name, description, welcome_message, accent_color, is_public, allow_public_submit, allow_public_vote, allow_public_comment, notify_dialog_id, notify_dialog_name, archived, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
  )
  bind_all(ins, [
    @sqlite3.Text(id),
    @sqlite3.Text(slug),
    @sqlite3.Text(name),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Text(input.welcome_message.trim().to_owned()),
    @sqlite3.Text(normalize_accent_color(input.accent_color)),
    @sqlite3.Integer(if input.is_public { 1L } else { 0L }),
    @sqlite3.Integer(if input.allow_public_submit { 1L } else { 0L }),
    @sqlite3.Integer(if input.allow_public_vote { 1L } else { 0L }),
    @sqlite3.Integer(if input.allow_public_comment { 1L } else { 0L }),
    @sqlite3.Integer(
      if input.notify_dialog_id > 0 {
        input.notify_dialog_id.to_int64()
      } else {
        0L
      },
    ),
    @sqlite3.Text(
      if input.notify_dialog_id > 0 {
        input.notify_dialog_name.trim().to_owned()
      } else {
        ""
      },
    ),
    @sqlite3.Integer(next_order.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(ins)
  finalize_stmt(ins)
  match self.get_board_by_id(id) {
    Some(b) => b
    None => raise @plugin_kit.Internal("创建空间后读取失败")
  }
}

///|
pub fn Store::update_board(
  self : Store,
  id : String,
  input : UpdateBoardInput,
) -> Board raise @plugin_kit.ApiFail {
  let cur = match self.get_board_by_id(id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("未找到指定空间")
  }
  let next_slug = sanitize_slug(input.slug)
  let next_name = input.name.trim().to_owned()
  if next_name == "" {
    raise @plugin_kit.BadRequest("INVALID_NAME", "空间名称不能为空")
  }
  if next_slug != cur.slug {
    if self.get_board_by_slug(next_slug) is Some(other) && other.id != cur.id {
      raise @plugin_kit.BadRequest("SLUG_CONFLICT", "该访问路径标识 (Slug) 已被其他空间使用")
    }
  }
  let next_archived = match input.archived {
    Some(v) => v
    None => cur.archived
  }
  if next_archived && !cur.archived {
    let active_cnt = self.list_boards(include_archived=false).length()
    if active_cnt <= 1 {
      raise @plugin_kit.BadRequest("LAST_ACTIVE_BOARD", "至少保留一个启用中的产品空间")
    }
  }
  let now = @plugin_kit.now_ms()
  let notify_id = if input.notify_dialog_id > 0 {
    input.notify_dialog_id
  } else {
    0
  }
  let notify_name = if notify_id > 0 {
    input.notify_dialog_name.trim().to_owned()
  } else {
    ""
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE boards SET slug = ?, name = ?, description = ?, welcome_message = ?, accent_color = ?, is_public = ?, allow_public_submit = ?, allow_public_vote = ?, allow_public_comment = ?, notify_dialog_id = ?, notify_dialog_name = ?, archived = ?, updated_at = ? WHERE id = ?",
  )
  bind_all(stmt, [
    @sqlite3.Text(next_slug),
    @sqlite3.Text(next_name),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Text(input.welcome_message.trim().to_owned()),
    @sqlite3.Text(normalize_accent_color(input.accent_color)),
    @sqlite3.Integer(if input.is_public { 1L } else { 0L }),
    @sqlite3.Integer(if input.allow_public_submit { 1L } else { 0L }),
    @sqlite3.Integer(if input.allow_public_vote { 1L } else { 0L }),
    @sqlite3.Integer(if input.allow_public_comment { 1L } else { 0L }),
    @sqlite3.Integer(notify_id.to_int64()),
    @sqlite3.Text(notify_name),
    @sqlite3.Integer(if next_archived { 1L } else { 0L }),
    @sqlite3.Integer(now),
    @sqlite3.Text(cur.id),
  ])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)
  match self.get_board_by_id(cur.id) {
    Some(b) => b
    None => raise @plugin_kit.Internal("更新空间后读取失败")
  }
}

///|
pub fn Store::update_default_board(
  self : Store,
  input : UpdateBoardInput,
) -> Board raise @plugin_kit.ApiFail {
  let cur = self.get_default_board()
  self.update_board(cur.id, input)
}

///|
pub fn Store::set_board_archived(
  self : Store,
  id : String,
  archived : Bool,
) -> Board raise @plugin_kit.ApiFail {
  let cur = match self.get_board_by_id(id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("未找到指定空间")
  }
  if archived && !cur.archived {
    let active_cnt = self.list_boards(include_archived=false).length()
    if active_cnt <= 1 {
      raise @plugin_kit.BadRequest("LAST_ACTIVE_BOARD", "至少保留一个启用中的产品空间")
    }
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE boards SET archived = ?, updated_at = ? WHERE id = ?",
  )
  bind_all(stmt, [
    @sqlite3.Integer(if archived { 1L } else { 0L }),
    @sqlite3.Integer(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)
  match self.get_board_by_id(id) {
    Some(b) => b
    None => raise @plugin_kit.Internal("归档空间后读取失败")
  }
}

///|
fn read_item_row(
  stmt : @sqlite3.Statement,
  voted_by_me : Bool,
  subscribed_by_me : Bool,
) -> FeedbackItem {
  {
    id: col_str(stmt, 0),
    board_id: col_str(stmt, 1),
    board_name: col_str(stmt, 2),
    board_slug: col_str(stmt, 3),
    board_color: normalize_accent_color(col_str(stmt, 4)),
    code: col_str(stmt, 5),
    title: col_str(stmt, 6),
    description: col_str(stmt, 7),
    category: col_str(stmt, 8),
    tags: parse_str_array_json(col_str(stmt, 9)),
    priority: col_str(stmt, 10),
    status: col_str(stmt, 11),
    milestone: col_str(stmt, 12),
    owner_userid: col_int(stmt, 13),
    owner_name: col_str(stmt, 14),
    owner_avatar: col_str(stmt, 15),
    reporter_type: col_str(stmt, 16),
    reporter_userid: col_int(stmt, 17),
    reporter_name: col_str(stmt, 18),
    reporter_email: col_str(stmt, 19),
    reporter_avatar: col_str(stmt, 20),
    vote_count: col_int(stmt, 21),
    comment_count: col_int(stmt, 22),
    subscriber_count: col_int(stmt, 23),
    merged_into_id: col_str(stmt, 24),
    linked_task_id: col_int(stmt, 25),
    linked_project_id: col_int(stmt, 26),
    pinned: col_int(stmt, 27) != 0,
    official_response: col_str(stmt, 28),
    reach: clamp_reach(col_int(stmt, 29)),
    impact: clamp_scale_5(col_int(stmt, 30)),
    confidence: clamp_confidence(col_int(stmt, 31)),
    effort: clamp_effort(col_double(stmt, 32)),
    urgency: clamp_scale_5(col_int(stmt, 33)),
    rice_score: col_double(stmt, 34),
    customer_tier: normalize_customer_tier(col_str(stmt, 35)),
    customer_name: col_str(stmt, 36),
    shipped_at: col_int64(stmt, 37),
    created_at: col_int64(stmt, 38),
    updated_at: col_int64(stmt, 39),
    voted_by_me,
    subscribed_by_me,
  }
}

///|
fn Store::get_voted_item_ids(
  self : Store,
  voter_key : String,
) -> Map[String, Bool] raise @plugin_kit.ApiFail {
  let out : Map[String, Bool] = Map([])
  if voter_key == "" {
    return out
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT item_id FROM feedback_votes WHERE voter_key = ?",
  )
  bind_all(stmt, [@sqlite3.Text(voter_key)])
  while step_stmt(stmt) {
    out[col_str(stmt, 0)] = true
  }
  finalize_stmt(stmt)
  out
}

///|
fn Store::get_subscribed_item_ids(
  self : Store,
  subscriber_key : String,
) -> Map[String, Bool] raise @plugin_kit.ApiFail {
  let out : Map[String, Bool] = Map([])
  if subscriber_key == "" {
    return out
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT item_id FROM feedback_subscriptions WHERE subscriber_key = ?",
  )
  bind_all(stmt, [@sqlite3.Text(subscriber_key)])
  while step_stmt(stmt) {
    out[col_str(stmt, 0)] = true
  }
  finalize_stmt(stmt)
  out
}

///|
pub fn Store::get_item(
  self : Store,
  id : String,
  voter_key~ : String = "",
  subscriber_key~ : String = "",
) -> FeedbackItem? raise @plugin_kit.ApiFail {
  let voted_map = self.get_voted_item_ids(voter_key)
  let sub_key = if subscriber_key != "" { subscriber_key } else { voter_key }
  let sub_map = self.get_subscribed_item_ids(sub_key)
  let stmt = prepare_stmt(self.conn, "\{ITEM_SELECT_SQL} WHERE f.id = ? LIMIT 1")
  bind_all(stmt, [@sqlite3.Text(id)])
  let res = if step_stmt(stmt) {
    let iid = col_str(stmt, 0)
    Some(
      read_item_row(
        stmt,
        voted_map.get(iid).unwrap_or(false),
        sub_map.get(iid).unwrap_or(false),
      ),
    )
  } else {
    None
  }
  finalize_stmt(stmt)
  res
}

///|
pub fn Store::list_items(
  self : Store,
  board_id~ : String = "",
  status~ : String = "",
  category~ : String = "",
  priority~ : String = "",
  customer_tier~ : String = "",
  milestone~ : String = "",
  owner_userid~ : Int32 = 0,
  keyword~ : String = "",
  sort~ : String = "votes",
  include_merged~ : Bool = false,
  public_only~ : Bool = false,
  voter_key~ : String = "",
  subscriber_key~ : String = "",
) -> Array[FeedbackItem] raise @plugin_kit.ApiFail {
  let voted_map = self.get_voted_item_ids(voter_key)
  let sub_key = if subscriber_key != "" { subscriber_key } else { voter_key }
  let sub_map = self.get_subscribed_item_ids(sub_key)
  let conds : Array[String] = []
  let vals : Array[@sqlite3.Value] = []

  if !include_merged || public_only {
    conds.push("f.merged_into_id = ''")
  }
  let bid = board_id.trim().to_owned()
  if bid != "" && bid != "all" {
    conds.push("f.board_id = ?")
    vals.push(@sqlite3.Text(bid))
  } else if !public_only {
    conds.push("COALESCE(b.archived, 0) = 0")
  }
  let st = status.trim().to_owned()
  if st != "" && st != "all" {
    conds.push("f.status = ?")
    vals.push(@sqlite3.Text(st))
  }
  let cat = category.trim().to_owned()
  if cat != "" && cat != "all" {
    conds.push("f.category = ?")
    vals.push(@sqlite3.Text(cat))
  }
  let pr = priority.trim().to_owned()
  if pr != "" && pr != "all" {
    conds.push("f.priority = ?")
    vals.push(@sqlite3.Text(pr))
  }
  let ct = customer_tier.trim().to_owned()
  if ct != "" && ct != "all" {
    conds.push("f.customer_tier = ?")
    vals.push(@sqlite3.Text(ct))
  }
  let ms = milestone.trim().to_owned()
  if ms != "" && ms != "all" {
    conds.push("f.milestone = ?")
    vals.push(@sqlite3.Text(ms))
  }
  if owner_userid > 0 {
    conds.push("f.owner_userid = ?")
    vals.push(@sqlite3.Integer(owner_userid.to_int64()))
  }
  let kw = keyword.trim().to_owned()
  if kw != "" {
    let pattern = "%\{kw}%"
    conds.push(
      "(f.title LIKE ? OR f.description LIKE ? OR f.code LIKE ? OR f.tags_json LIKE ? OR f.milestone LIKE ? OR f.customer_name LIKE ?)",
    )
    vals.push(@sqlite3.Text(pattern))
    vals.push(@sqlite3.Text(pattern))
    vals.push(@sqlite3.Text(pattern))
    vals.push(@sqlite3.Text(pattern))
    vals.push(@sqlite3.Text(pattern))
    vals.push(@sqlite3.Text(pattern))
  }

  let where_clause = if conds.length() > 0 {
    let joined = conds.join(" AND ")
    " WHERE \{joined}"
  } else {
    ""
  }

  let order_clause = match sort.trim().to_owned().to_lower() {
    "rice" => " ORDER BY f.pinned DESC, f.rice_score DESC, f.vote_count DESC, f.updated_at DESC"
    "newest" => " ORDER BY f.pinned DESC, f.created_at DESC"
    "updated" => " ORDER BY f.pinned DESC, f.updated_at DESC"
    _ => " ORDER BY f.pinned DESC, f.vote_count DESC, f.updated_at DESC"
  }

  let sql = "\{ITEM_SELECT_SQL}\{where_clause}\{order_clause}"
  let stmt = prepare_stmt(self.conn, sql)
  bind_all(stmt, vals)
  let out : Array[FeedbackItem] = []
  while step_stmt(stmt) {
    let iid = col_str(stmt, 0)
    out.push(
      read_item_row(
        stmt,
        voted_map.get(iid).unwrap_or(false),
        sub_map.get(iid).unwrap_or(false),
      ),
    )
  }
  finalize_stmt(stmt)
  out
}

///|
fn extract_similarity_tokens(raw : String) -> Array[String] {
  let lower = raw.trim().to_owned().to_lower()
  let tokens : Array[String] = []
  let ascii_buf = StringBuilder()
  let cjk_chars : Array[Char] = []

  fn flush_ascii() -> Unit {
    let w = ascii_buf.to_string()
    if w.length() >= 2 && !tokens.contains(w) {
      tokens.push(w)
    }
    ascii_buf.reset()
  }

  fn flush_cjk() -> Unit {
    let n = cjk_chars.length()
    if n == 1 {
      let s = cjk_chars[0].to_string()
      if !tokens.contains(s) {
        tokens.push(s)
      }
    } else if n >= 2 {
      for i in 0..<(n - 1) {
        let bg = StringBuilder()
        bg.write_char(cjk_chars[i])
        bg.write_char(cjk_chars[i + 1])
        let s = bg.to_string()
        if !tokens.contains(s) {
          tokens.push(s)
        }
      }
      // Also include unigrams for short queries
      if n <= 4 {
        for ch in cjk_chars {
          let s = ch.to_string()
          if !tokens.contains(s) {
            tokens.push(s)
          }
        }
      }
    }
    cjk_chars.clear()
  }

  for ch in lower {
    let cp = ch.to_int()
    if (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') {
      flush_cjk()
      ascii_buf.write_char(ch)
    } else if cp >= 0x4E00 && cp <= 0x9FFF {
      flush_ascii()
      cjk_chars.push(ch)
    } else {
      flush_ascii()
      flush_cjk()
    }
  }
  flush_ascii()
  flush_cjk()
  tokens
}

///|
fn compute_similarity_score(query : String, item : FeedbackItem) -> Int32 {
  let q = query.trim().to_owned().to_lower()
  if q.length() < 2 {
    return 0
  }
  let title_l = item.title.to_lower()
  let tags_l = item.tags.join(" ").to_lower()
  let full_l = "\{title_l} \{item.description.to_lower()} \{tags_l}"

  let mut bonus = 0
  if title_l.contains(q) {
    bonus = 55
  } else if full_l.contains(q) {
    bonus = 35
  }

  let q_tokens = extract_similarity_tokens(q)
  if q_tokens.length() == 0 {
    return bonus
  }
  let title_tokens = extract_similarity_tokens(title_l)
  let full_tokens = extract_similarity_tokens(full_l)

  let mut title_hits = 0
  let mut full_hits = 0
  for tok in q_tokens {
    if title_tokens.contains(tok) {
      title_hits = title_hits + 1
    }
    if full_tokens.contains(tok) {
      full_hits = full_hits + 1
    }
  }
  let title_ratio = title_hits * 70 / q_tokens.length()
  let full_ratio = full_hits * 40 / q_tokens.length()
  let combined = bonus + title_ratio + full_ratio / 2
  if combined > 100 {
    100
  } else {
    combined
  }
}

///|
/// Find similar non-merged feedback items within a board (or across active boards if board_id is empty).
pub fn Store::find_similar_items(
  self : Store,
  board_id : String,
  query : String,
  limit~ : Int32 = 5,
  voter_key~ : String = "",
) -> Array[SimilarFeedbackItem] raise @plugin_kit.ApiFail {
  let trimmed = query.trim().to_owned()
  if trimmed.length() < 2 {
    return []
  }
  let candidates = self.list_items(
    board_id~,
    sort="votes",
    public_only=true,
    voter_key~,
  )
  let scored : Array[SimilarFeedbackItem] = []
  for item in candidates {
    let sc = compute_similarity_score(trimmed, item)
    if sc >= 18 {
      scored.push({ item, score: sc })
    }
  }
  scored.sort_by(fn(a, b) {
    if b.score != a.score {
      b.score.compare(a.score)
    } else {
      b.item.vote_count.compare(a.item.vote_count)
    }
  })
  let max_n = if limit < 1 { 5 } else if limit > 10 { 10 } else { limit }
  let out : Array[SimilarFeedbackItem] = []
  for i in 0..<scored.length() {
    if i >= max_n {
      break
    }
    out.push(scored[i])
  }
  out
}

///|
pub fn Store::list_merged_children(
  self : Store,
  target_id : String,
) -> Array[FeedbackItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{ITEM_SELECT_SQL} WHERE f.merged_into_id = ? ORDER BY f.updated_at DESC",
  )
  bind_all(stmt, [@sqlite3.Text(target_id)])
  let out : Array[FeedbackItem] = []
  while step_stmt(stmt) {
    out.push(read_item_row(stmt, false, false))
  }
  finalize_stmt(stmt)
  out
}

///|
pub fn Store::list_milestones(
  self : Store,
  board_id~ : String = "",
) -> Array[String] raise @plugin_kit.ApiFail {
  let bid = board_id.trim().to_owned()
  let (sql, vals) = if bid != "" && bid != "all" {
    (
      "SELECT DISTINCT milestone FROM feedback_items WHERE milestone != '' AND merged_into_id = '' AND board_id = ? ORDER BY milestone DESC",
      [@sqlite3.Text(bid)],
    )
  } else {
    (
      "SELECT DISTINCT fi.milestone FROM feedback_items fi JOIN boards b ON b.id = fi.board_id WHERE fi.milestone != '' AND fi.merged_into_id = '' AND b.archived = 0 ORDER BY fi.milestone DESC",
      [],
    )
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_all(stmt, vals)
  let out : Array[String] = []
  while step_stmt(stmt) {
    let ms = col_str(stmt, 0).trim().to_owned()
    if ms != "" {
      out.push(ms)
    }
  }
  finalize_stmt(stmt)
  out
}

///|
pub fn Store::get_kpi_summary(
  self : Store,
  board_id~ : String = "",
  public_only~ : Bool = false,
) -> KpiSummary raise @plugin_kit.ApiFail {
  let bid = board_id.trim().to_owned()
  let (sql, vals) = if bid != "" && bid != "all" {
    (
      "SELECT status, COUNT(*), COALESCE(SUM(vote_count), 0) FROM feedback_items WHERE merged_into_id = '' AND board_id = ? GROUP BY status",
      [@sqlite3.Text(bid)],
    )
  } else {
    (
      "SELECT fi.status, COUNT(*), COALESCE(SUM(fi.vote_count), 0) FROM feedback_items fi JOIN boards b ON b.id = fi.board_id WHERE fi.merged_into_id = '' AND b.archived = 0 GROUP BY fi.status",
      [],
    )
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_all(stmt, vals)
  let mut total = 0
  let mut under_review = 0
  let mut planned = 0
  let mut in_progress = 0
  let mut shipped = 0
  let mut declined = 0
  let mut total_votes = 0
  while step_stmt(stmt) {
    let st = col_str(stmt, 0)
    let cnt = col_int(stmt, 1)
    let votes = col_int(stmt, 2)
    total = total + cnt
    total_votes = total_votes + votes
    match st {
      "under_review" => under_review = cnt
      "planned" => planned = cnt
      "in_progress" => in_progress = cnt
      "shipped" => shipped = cnt
      "declined" => declined = cnt
      _ => ()
    }
  }
  finalize_stmt(stmt)

  let (cl_sql, cl_vals) = if bid != "" && bid != "all" {
    if public_only {
      (
        "SELECT COUNT(*) FROM changelogs WHERE published = 1 AND board_id = ?",
        [@sqlite3.Text(bid)],
      )
    } else {
      ("SELECT COUNT(*) FROM changelogs WHERE board_id = ?", [@sqlite3.Text(bid)])
    }
  } else if public_only {
    (
      "SELECT COUNT(*) FROM changelogs c JOIN boards b ON b.id = c.board_id WHERE c.published = 1 AND b.archived = 0",
      [],
    )
  } else {
    (
      "SELECT COUNT(*) FROM changelogs c JOIN boards b ON b.id = c.board_id WHERE b.archived = 0",
      [],
    )
  }
  let cl_stmt = prepare_stmt(self.conn, cl_sql)
  bind_all(cl_stmt, cl_vals)
  let cl_cnt = if step_stmt(cl_stmt) { col_int(cl_stmt, 0) } else { 0 }
  finalize_stmt(cl_stmt)

  {
    total,
    under_review,
    planned,
    in_progress,
    shipped,
    declined,
    total_votes,
    changelog_count: cl_cnt,
  }
}

///|
pub async fn Store::create_internal_item(
  self : Store,
  user : AuthUser,
  input : CreateFeedbackInput,
) -> FeedbackItem raise @plugin_kit.ApiFail {
  let title = input.title.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "请输入需求标题")
  }
  let board = self.resolve_target_board(input.board_id)
  let id = "item-\{@plugin_kit.random_hex(8)}"
  let code = self.next_item_code()
  let now = @plugin_kit.now_ms()
  let status = if user.is_admin {
    normalize_status(input.status)
  } else {
    "under_review"
  }
  let shipped_at = if status == "shipped" { now } else { 0L }
  let category = normalize_category(input.category)
  let priority = normalize_priority(input.priority)
  let tags = normalize_tags(input.tags)
  let owner_userid = if user.is_admin && input.owner_userid > 0 {
    input.owner_userid
  } else {
    0
  }
  let owner_name = if owner_userid > 0 {
    input.owner_name.trim().to_owned()
  } else {
    ""
  }
  let owner_avatar = if owner_userid > 0 {
    input.owner_avatar.trim().to_owned()
  } else {
    ""
  }
  let milestone = if user.is_admin {
    input.milestone.trim().to_owned()
  } else {
    ""
  }
  let pinned = user.is_admin && input.pinned
  let official_response = if user.is_admin {
    input.official_response.trim().to_owned()
  } else {
    ""
  }
  let reach = clamp_reach(input.reach)
  let impact = clamp_scale_5(input.impact)
  let confidence = clamp_confidence(input.confidence)
  let effort = clamp_effort(input.effort)
  let urgency = clamp_scale_5(input.urgency)
  let rice_score = compute_rice_score(reach, impact, confidence, effort)
  let customer_tier = normalize_customer_tier(input.customer_tier)
  let customer_name = input.customer_name.trim().to_owned()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO feedback_items (id, board_id, code, title, description, category, tags_json, priority, status, milestone, owner_userid, owner_name, owner_avatar, reporter_type, reporter_userid, reporter_name, reporter_email, reporter_avatar, vote_count, comment_count, merged_into_id, linked_task_id, linked_project_id, pinned, official_response, reach, impact, confidence, effort, urgency, rice_score, customer_tier, customer_name, shipped_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'internal', ?, ?, ?, ?, 1, 0, '', 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(board.id),
    @sqlite3.Text(code),
    @sqlite3.Text(title),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Text(category),
    @sqlite3.Text(str_array_to_json_str(tags)),
    @sqlite3.Text(priority),
    @sqlite3.Text(status),
    @sqlite3.Text(milestone),
    @sqlite3.Integer(owner_userid.to_int64()),
    @sqlite3.Text(owner_name),
    @sqlite3.Text(owner_avatar),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Text(user.nickname),
    @sqlite3.Text(user.email),
    @sqlite3.Text(user.avatar),
    @sqlite3.Integer(if pinned { 1L } else { 0L }),
    @sqlite3.Text(official_response),
    @sqlite3.Integer(reach.to_int64()),
    @sqlite3.Integer(impact.to_int64()),
    @sqlite3.Integer(confidence.to_int64()),
    @sqlite3.Real(effort),
    @sqlite3.Integer(urgency.to_int64()),
    @sqlite3.Real(rice_score),
    @sqlite3.Text(customer_tier),
    @sqlite3.Text(customer_name),
    @sqlite3.Integer(shipped_at),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)

  // Auto-upvote by reporter
  let voter_key = "u:\{user.userid}"
  let vote_id = "vote-\{@plugin_kit.random_hex(8)}"
  let vstmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO feedback_votes (id, item_id, voter_key, voter_type, voter_userid, voter_name, created_at) VALUES (?, ?, ?, 'internal', ?, ?, ?)",
  )
  bind_all(vstmt, [
    @sqlite3.Text(vote_id),
    @sqlite3.Text(id),
    @sqlite3.Text(voter_key),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Text(user.nickname),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(vstmt)
  finalize_stmt(vstmt)

  match self.get_item(id, voter_key~) {
    Some(item) => item
    None => raise @plugin_kit.Internal("创建需求后读取失败")
  }
}

///|
pub async fn Store::create_guest_item(
  self : Store,
  board : Board,
  input : GuestFeedbackInput,
  voter_key : String,
) -> FeedbackItem raise @plugin_kit.ApiFail {
  if !board.is_public || board.archived || !board.allow_public_submit {
    raise @plugin_kit.Forbidden("当前门户暂未开放外部提交")
  }
  let title = input.title.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "请输入建议标题")
  }
  let id = "item-\{@plugin_kit.random_hex(8)}"
  let code = self.next_item_code()
  let now = @plugin_kit.now_ms()
  let guest_name = {
    let n = input.guest_name.trim().to_owned()
    if n == "" { "访客" } else { n }
  }
  let default_rice = compute_rice_score(100, 3, 80, 2.0)
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO feedback_items (id, board_id, code, title, description, category, tags_json, priority, status, milestone, owner_userid, owner_name, owner_avatar, reporter_type, reporter_userid, reporter_name, reporter_email, reporter_avatar, vote_count, comment_count, merged_into_id, linked_task_id, linked_project_id, pinned, official_response, reach, impact, confidence, effort, urgency, rice_score, customer_tier, customer_name, shipped_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'under_review', '', 0, '', '', 'guest', 0, ?, ?, '', 1, 0, '', 0, 0, 0, '', 100, 3, 80, 2.0, 3, ?, 'standard', '', 0, ?, ?)",
  )
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(board.id),
    @sqlite3.Text(code),
    @sqlite3.Text(title),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Text(normalize_category(input.category)),
    @sqlite3.Text(str_array_to_json_str(normalize_tags(input.tags))),
    @sqlite3.Text(normalize_priority(input.priority)),
    @sqlite3.Text(guest_name),
    @sqlite3.Text(input.guest_email.trim().to_owned()),
    @sqlite3.Real(default_rice),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)

  if voter_key != "" {
    let vote_id = "vote-\{@plugin_kit.random_hex(8)}"
    let vstmt = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO feedback_votes (id, item_id, voter_key, voter_type, voter_userid, voter_name, created_at) VALUES (?, ?, ?, 'guest', 0, ?, ?)",
    )
    bind_all(vstmt, [
      @sqlite3.Text(vote_id),
      @sqlite3.Text(id),
      @sqlite3.Text(voter_key),
      @sqlite3.Text(guest_name),
      @sqlite3.Integer(now),
    ])
    let _ = step_stmt(vstmt)
    finalize_stmt(vstmt)
  }

  match self.get_item(id, voter_key~) {
    Some(item) => item
    None => raise @plugin_kit.Internal("提交建议后读取失败")
  }
}

///|
/// Returns (updated_item, previous_status, status_changed).
pub fn Store::update_item(
  self : Store,
  id : String,
  user : AuthUser,
  input : UpdateFeedbackInput,
) -> (FeedbackItem, String, Bool) raise @plugin_kit.ApiFail {
  let voter_key = "u:\{user.userid}"
  let cur = match self.get_item(id, voter_key~) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("未找到指定需求")
  }
  let can_edit_basic = user.is_admin ||
    (cur.reporter_type == "internal" && cur.reporter_userid == user.userid)
  if !can_edit_basic {
    raise @plugin_kit.Forbidden("无权限修改该需求")
  }

  let next_title = match input.title {
    Some(t) => {
      let trimmed = t.trim().to_owned()
      if trimmed == "" {
        raise @plugin_kit.BadRequest("TITLE_REQUIRED", "标题不能为空")
      }
      trimmed
    }
    None => cur.title
  }
  let next_desc = match input.description {
    Some(d) => d.trim().to_owned()
    None => cur.description
  }
  let next_cat = match input.category {
    Some(c) => normalize_category(c)
    None => cur.category
  }
  let next_tags = match input.tags {
    Some(ts) => normalize_tags(ts)
    None => cur.tags
  }
  let next_prio = match input.priority {
    Some(p) => normalize_priority(p)
    None => cur.priority
  }
  let next_customer_tier = match input.customer_tier {
    Some(ct) => normalize_customer_tier(ct)
    None => cur.customer_tier
  }
  let next_customer_name = match input.customer_name {
    Some(cn) => cn.trim().to_owned()
    None => cur.customer_name
  }

  // Review / workflow / RICE / space move fields require admin permission
  let wants_admin_change = input.status is Some(_) ||
    input.milestone is Some(_) ||
    input.owner_userid is Some(_) ||
    input.pinned is Some(_) ||
    input.official_response is Some(_) ||
    input.linked_task_id is Some(_) ||
    input.board_id is Some(_) ||
    input.reach is Some(_) ||
    input.impact is Some(_) ||
    input.confidence is Some(_) ||
    input.effort is Some(_) ||
    input.urgency is Some(_)
  if wants_admin_change && !user.is_admin {
    raise @plugin_kit.Forbidden(
      "仅管理员可调整需求状态、优先级评分、里程碑、负责人或所属空间",
    )
  }

  let next_board_id = match input.board_id {
    Some(bid) if bid.trim().to_owned() != "" =>
      self.resolve_target_board(bid).id
    _ => cur.board_id
  }
  let next_status = match input.status {
    Some(s) => {
      let trimmed = s.trim().to_owned().to_lower()
      if !is_valid_status(trimmed) {
        raise @plugin_kit.BadRequest("INVALID_STATUS", "不支持的状态值")
      }
      trimmed
    }
    None => cur.status
  }
  let next_milestone = match input.milestone {
    Some(m) => m.trim().to_owned()
    None => cur.milestone
  }
  let next_owner_uid = match input.owner_userid {
    Some(uid) => if uid > 0 { uid } else { 0 }
    None => cur.owner_userid
  }
  let next_owner_name = if next_owner_uid == 0 {
    ""
  } else {
    match input.owner_name {
      Some(n) => n.trim().to_owned()
      None => cur.owner_name
    }
  }
  let next_owner_avatar = if next_owner_uid == 0 {
    ""
  } else {
    match input.owner_avatar {
      Some(a) => a.trim().to_owned()
      None => cur.owner_avatar
    }
  }
  let next_pinned = match input.pinned {
    Some(p) => p
    None => cur.pinned
  }
  let next_official = match input.official_response {
    Some(r) => r.trim().to_owned()
    None => cur.official_response
  }
  let next_task_id = match input.linked_task_id {
    Some(tid) => if tid > 0 { tid } else { 0 }
    None => cur.linked_task_id
  }
  let next_proj_id = match input.linked_project_id {
    Some(pid) => if pid > 0 { pid } else { 0 }
    None => cur.linked_project_id
  }

  let next_reach = match input.reach {
    Some(r) => clamp_reach(r)
    None => cur.reach
  }
  let next_impact = match input.impact {
    Some(im) => clamp_scale_5(im)
    None => cur.impact
  }
  let next_confidence = match input.confidence {
    Some(c) => clamp_confidence(c)
    None => cur.confidence
  }
  let next_effort = match input.effort {
    Some(ef) => clamp_effort(ef)
    None => cur.effort
  }
  let next_urgency = match input.urgency {
    Some(u) => clamp_scale_5(u)
    None => cur.urgency
  }
  let next_rice = compute_rice_score(
    next_reach,
    next_impact,
    next_confidence,
    next_effort,
  )

  let now = @plugin_kit.now_ms()
  let status_changed = cur.status != next_status
  let transitioned_to_shipped = status_changed && next_status == "shipped"
  let next_shipped_at = if transitioned_to_shipped {
    now
  } else if next_status == "shipped" {
    if cur.shipped_at > 0L { cur.shipped_at } else { now }
  } else {
    0L
  }

  let stmt = prepare_stmt(
    self.conn,
    "UPDATE feedback_items SET board_id = ?, title = ?, description = ?, category = ?, tags_json = ?, priority = ?, status = ?, milestone = ?, owner_userid = ?, owner_name = ?, owner_avatar = ?, pinned = ?, official_response = ?, linked_task_id = ?, linked_project_id = ?, reach = ?, impact = ?, confidence = ?, effort = ?, urgency = ?, rice_score = ?, customer_tier = ?, customer_name = ?, shipped_at = ?, updated_at = ? WHERE id = ?",
  )
  bind_all(stmt, [
    @sqlite3.Text(next_board_id),
    @sqlite3.Text(next_title),
    @sqlite3.Text(next_desc),
    @sqlite3.Text(next_cat),
    @sqlite3.Text(str_array_to_json_str(next_tags)),
    @sqlite3.Text(next_prio),
    @sqlite3.Text(next_status),
    @sqlite3.Text(next_milestone),
    @sqlite3.Integer(next_owner_uid.to_int64()),
    @sqlite3.Text(next_owner_name),
    @sqlite3.Text(next_owner_avatar),
    @sqlite3.Integer(if next_pinned { 1L } else { 0L }),
    @sqlite3.Text(next_official),
    @sqlite3.Integer(next_task_id.to_int64()),
    @sqlite3.Integer(next_proj_id.to_int64()),
    @sqlite3.Integer(next_reach.to_int64()),
    @sqlite3.Integer(next_impact.to_int64()),
    @sqlite3.Integer(next_confidence.to_int64()),
    @sqlite3.Real(next_effort),
    @sqlite3.Integer(next_urgency.to_int64()),
    @sqlite3.Real(next_rice),
    @sqlite3.Text(next_customer_tier),
    @sqlite3.Text(next_customer_name),
    @sqlite3.Integer(next_shipped_at),
    @sqlite3.Integer(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)

  match self.get_item(id, voter_key~) {
    Some(updated) => (updated, cur.status, status_changed)
    None => raise @plugin_kit.Internal("更新需求后读取失败")
  }
}

///|
pub fn Store::delete_item(
  self : Store,
  id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let cur = match self.get_item(id) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("未找到指定需求")
  }
  let can_delete = user.is_admin ||
    (cur.reporter_type == "internal" && cur.reporter_userid == user.userid)
  if !can_delete {
    raise @plugin_kit.Forbidden("无权限删除该需求")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM feedback_items WHERE id = ?")
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)
}

///|
/// Toggle vote for an item with strict unique (item_id, voter_key) anti-duplicate protection.
pub async fn Store::toggle_vote(
  self : Store,
  item_id : String,
  voter_key : String,
  voter_type : String,
  voter_userid : Int32,
  voter_name : String,
) -> VoteResult raise @plugin_kit.ApiFail {
  if voter_key == "" {
    raise @plugin_kit.BadRequest("INVALID_VOTER", "无法识别投票身份")
  }
  let item = match self.get_item(item_id) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("未找到指定需求")
  }
  if item.merged_into_id != "" {
    raise @plugin_kit.BadRequest("ITEM_MERGED", "该需求已归并，请前往主需求投票")
  }

  let check = prepare_stmt(
    self.conn,
    "SELECT id FROM feedback_votes WHERE item_id = ? AND voter_key = ? LIMIT 1",
  )
  bind_all(check, [@sqlite3.Text(item_id), @sqlite3.Text(voter_key)])
  let exists = step_stmt(check)
  finalize_stmt(check)

  let now = @plugin_kit.now_ms()
  let mut voted = false
  let mut delta = 0
  if exists {
    let del = prepare_stmt(
      self.conn,
      "DELETE FROM feedback_votes WHERE item_id = ? AND voter_key = ?",
    )
    bind_all(del, [@sqlite3.Text(item_id), @sqlite3.Text(voter_key)])
    let _ = step_stmt(del)
    finalize_stmt(del)
    voted = false
    delta = -1
  } else {
    let vid = "vote-\{@plugin_kit.random_hex(8)}"
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO feedback_votes (id, item_id, voter_key, voter_type, voter_userid, voter_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    bind_all(ins, [
      @sqlite3.Text(vid),
      @sqlite3.Text(item_id),
      @sqlite3.Text(voter_key),
      @sqlite3.Text(voter_type),
      @sqlite3.Integer(voter_userid.to_int64()),
      @sqlite3.Text(voter_name),
      @sqlite3.Integer(now),
    ])
    let _ = step_stmt(ins)
    finalize_stmt(ins)
    voted = true
    delta = 1
  }

  let next_count = if item.vote_count + delta < 0 {
    0
  } else {
    item.vote_count + delta
  }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE feedback_items SET vote_count = ?, updated_at = ? WHERE id = ?",
  )
  bind_all(upd, [
    @sqlite3.Integer(next_count.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Text(item_id),
  ])
  let _ = step_stmt(upd)
  finalize_stmt(upd)

  { item_id, voted, vote_count: next_count }
}

///|
pub fn Store::count_subscribers(
  self : Store,
  item_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM feedback_subscriptions WHERE item_id = ?",
  )
  bind_all(stmt, [@sqlite3.Text(item_id)])
  let cnt = if step_stmt(stmt) { col_int(stmt, 0) } else { 0 }
  finalize_stmt(stmt)
  cnt
}

///|
pub async fn Store::toggle_subscription(
  self : Store,
  item_id : String,
  subscriber_key : String,
  subscriber_type : String,
  subscriber_userid : Int32,
  subscriber_name : String,
  subscriber_email : String,
  force_action~ : String = "",
) -> SubscribeResult raise @plugin_kit.ApiFail {
  if subscriber_key == "" {
    raise @plugin_kit.BadRequest("INVALID_SUBSCRIBER", "无法识别订阅身份")
  }
  match self.get_item(item_id) {
    Some(it) if it.merged_into_id == "" => ()
    Some(_) =>
      raise @plugin_kit.BadRequest("ITEM_MERGED", "该需求已归并，请订阅目标主需求")
    None => raise @plugin_kit.NotFound("未找到指定需求")
  }

  let check = prepare_stmt(
    self.conn,
    "SELECT id FROM feedback_subscriptions WHERE item_id = ? AND subscriber_key = ? LIMIT 1",
  )
  bind_all(check, [@sqlite3.Text(item_id), @sqlite3.Text(subscriber_key)])
  let exists = step_stmt(check)
  finalize_stmt(check)

  let want_subscribe = match force_action {
    "subscribe" => true
    "unsubscribe" => false
    _ => !exists
  }

  if want_subscribe {
    if !exists {
      let sid = "sub-\{@plugin_kit.random_hex(8)}"
      let now = @plugin_kit.now_ms()
      let ins = prepare_stmt(
        self.conn,
        "INSERT OR IGNORE INTO feedback_subscriptions (id, item_id, subscriber_key, subscriber_type, subscriber_userid, subscriber_name, subscriber_email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_all(ins, [
        @sqlite3.Text(sid),
        @sqlite3.Text(item_id),
        @sqlite3.Text(subscriber_key),
        @sqlite3.Text(subscriber_type),
        @sqlite3.Integer(subscriber_userid.to_int64()),
        @sqlite3.Text(subscriber_name.trim().to_owned()),
        @sqlite3.Text(subscriber_email.trim().to_owned()),
        @sqlite3.Integer(now),
      ])
      let _ = step_stmt(ins)
      finalize_stmt(ins)
    } else if subscriber_name.trim().to_owned() != "" {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE feedback_subscriptions SET subscriber_name = ? WHERE item_id = ? AND subscriber_key = ?",
      )
      bind_all(upd, [
        @sqlite3.Text(subscriber_name.trim().to_owned()),
        @sqlite3.Text(item_id),
        @sqlite3.Text(subscriber_key),
      ])
      let _ = step_stmt(upd)
      finalize_stmt(upd)
    }
  } else if exists {
    let del = prepare_stmt(
      self.conn,
      "DELETE FROM feedback_subscriptions WHERE item_id = ? AND subscriber_key = ?",
    )
    bind_all(del, [@sqlite3.Text(item_id), @sqlite3.Text(subscriber_key)])
    let _ = step_stmt(del)
    finalize_stmt(del)
  }

  let cnt = self.count_subscribers(item_id)
  { item_id, subscribed: want_subscribe, subscriber_count: cnt }
}

///|
pub fn Store::list_subscriptions(
  self : Store,
  item_id : String,
) -> Array[FeedbackSubscription] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, item_id, subscriber_key, subscriber_type, subscriber_userid, subscriber_name, subscriber_email, created_at FROM feedback_subscriptions WHERE item_id = ? ORDER BY created_at ASC",
  )
  bind_all(stmt, [@sqlite3.Text(item_id)])
  let out : Array[FeedbackSubscription] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      item_id: col_str(stmt, 1),
      subscriber_key: col_str(stmt, 2),
      subscriber_type: col_str(stmt, 3),
      subscriber_userid: col_int(stmt, 4),
      subscriber_name: col_str(stmt, 5),
      subscriber_email: col_str(stmt, 6),
      created_at: col_int64(stmt, 7),
    })
  }
  finalize_stmt(stmt)
  out
}

///|
pub async fn Store::add_notification_log(
  self : Store,
  board_id : String,
  item_id : String,
  event_type : String,
  channel : String,
  recipient_type : String,
  recipient_label : String,
  recipient_target : String,
  status : String,
  summary : String,
) -> NotificationLog raise @plugin_kit.ApiFail {
  let id = "nlog-\{@plugin_kit.random_hex(8)}"
  let now = @plugin_kit.now_ms()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO notification_logs (id, board_id, item_id, event_type, channel, recipient_type, recipient_label, recipient_target, status, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_all(ins, [
    @sqlite3.Text(id),
    @sqlite3.Text(board_id),
    @sqlite3.Text(item_id),
    @sqlite3.Text(event_type),
    @sqlite3.Text(channel),
    @sqlite3.Text(recipient_type),
    @sqlite3.Text(recipient_label),
    @sqlite3.Text(recipient_target),
    @sqlite3.Text(status),
    @sqlite3.Text(summary),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(ins)
  finalize_stmt(ins)
  {
    id,
    board_id,
    item_id,
    event_type,
    channel,
    recipient_type,
    recipient_label,
    recipient_target,
    status,
    summary,
    created_at: now,
  }
}

///|
pub fn Store::list_notification_logs(
  self : Store,
  item_id : String,
  limit~ : Int32 = 20,
) -> Array[NotificationLog] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, board_id, item_id, event_type, channel, recipient_type, recipient_label, recipient_target, status, summary, created_at FROM notification_logs WHERE item_id = ? ORDER BY created_at DESC LIMIT ?",
  )
  bind_all(stmt, [@sqlite3.Text(item_id), @sqlite3.Integer(limit.to_int64())])
  let out : Array[NotificationLog] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      board_id: col_str(stmt, 1),
      item_id: col_str(stmt, 2),
      event_type: col_str(stmt, 3),
      channel: col_str(stmt, 4),
      recipient_type: col_str(stmt, 5),
      recipient_label: col_str(stmt, 6),
      recipient_target: col_str(stmt, 7),
      status: col_str(stmt, 8),
      summary: col_str(stmt, 9),
      created_at: col_int64(stmt, 10),
    })
  }
  finalize_stmt(stmt)
  out
}

///|
pub fn Store::list_comments(
  self : Store,
  item_id : String,
  include_internal~ : Bool = true,
) -> Array[FeedbackComment] raise @plugin_kit.ApiFail {
  let sql = if include_internal {
    "SELECT id, item_id, author_type, author_userid, author_name, author_avatar, body, is_internal_note, created_at FROM feedback_comments WHERE item_id = ? ORDER BY created_at ASC"
  } else {
    "SELECT id, item_id, author_type, author_userid, author_name, author_avatar, body, is_internal_note, created_at FROM feedback_comments WHERE item_id = ? AND is_internal_note = 0 ORDER BY created_at ASC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  bind_all(stmt, [@sqlite3.Text(item_id)])
  let out : Array[FeedbackComment] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      item_id: col_str(stmt, 1),
      author_type: col_str(stmt, 2),
      author_userid: col_int(stmt, 3),
      author_name: col_str(stmt, 4),
      author_avatar: col_str(stmt, 5),
      body: col_str(stmt, 6),
      is_internal_note: col_int(stmt, 7) != 0,
      created_at: col_int64(stmt, 8),
    })
  }
  finalize_stmt(stmt)
  out
}

///|
pub async fn Store::add_comment(
  self : Store,
  item_id : String,
  author_type : String,
  author_userid : Int32,
  author_name : String,
  author_avatar : String,
  body : String,
  is_internal_note : Bool,
) -> FeedbackComment raise @plugin_kit.ApiFail {
  let trimmed = body.trim().to_owned()
  if trimmed == "" {
    raise @plugin_kit.BadRequest("COMMENT_EMPTY", "评论内容不能为空")
  }
  match self.get_item(item_id) {
    Some(_) => ()
    None => raise @plugin_kit.NotFound("未找到指定需求")
  }
  let id = "cmt-\{@plugin_kit.random_hex(8)}"
  let now = @plugin_kit.now_ms()
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO feedback_comments (id, item_id, author_type, author_userid, author_name, author_avatar, body, is_internal_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_all(ins, [
    @sqlite3.Text(id),
    @sqlite3.Text(item_id),
    @sqlite3.Text(author_type),
    @sqlite3.Integer(author_userid.to_int64()),
    @sqlite3.Text(author_name),
    @sqlite3.Text(author_avatar),
    @sqlite3.Text(trimmed),
    @sqlite3.Integer(if is_internal_note { 1L } else { 0L }),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(ins)
  finalize_stmt(ins)

  if !is_internal_note {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE feedback_items SET comment_count = (SELECT COUNT(*) FROM feedback_comments WHERE item_id = ? AND is_internal_note = 0), updated_at = ? WHERE id = ?",
    )
    bind_all(upd, [
      @sqlite3.Text(item_id),
      @sqlite3.Integer(now),
      @sqlite3.Text(item_id),
    ])
    let _ = step_stmt(upd)
    finalize_stmt(upd)
  }

  {
    id,
    item_id,
    author_type,
    author_userid,
    author_name,
    author_avatar,
    body: trimmed,
    is_internal_note,
    created_at: now,
  }
}

///|
/// Merge a duplicate item into target item, transferring non-duplicate votes & subscriptions.
pub async fn Store::merge_item(
  self : Store,
  source_id : String,
  target_id : String,
  actor : AuthUser,
) -> FeedbackItem raise @plugin_kit.ApiFail {
  if !actor.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可执行需求归并")
  }
  if source_id == target_id {
    raise @plugin_kit.BadRequest("SAME_ITEM", "不能将需求归并到自身")
  }
  let src = match self.get_item(source_id) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("未找到待归并需求")
  }
  let dst = match self.get_item(target_id) {
    Some(it) => it
    None => raise @plugin_kit.NotFound("未找到目标主需求")
  }
  if src.merged_into_id != "" {
    raise @plugin_kit.BadRequest("ALREADY_MERGED", "该需求已被归并")
  }
  if dst.merged_into_id != "" {
    raise @plugin_kit.BadRequest("TARGET_MERGED", "目标需求本身已归并，请选择主需求")
  }

  let count_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM feedback_votes sv WHERE sv.item_id = ? AND NOT EXISTS (SELECT 1 FROM feedback_votes tv WHERE tv.item_id = ? AND tv.voter_key = sv.voter_key)",
  )
  bind_all(count_stmt, [@sqlite3.Text(source_id), @sqlite3.Text(target_id)])
  let transfer_recorded = if step_stmt(count_stmt) {
    col_int(count_stmt, 0)
  } else {
    0
  }
  finalize_stmt(count_stmt)

  let src_rows_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM feedback_votes WHERE item_id = ?",
  )
  bind_all(src_rows_stmt, [@sqlite3.Text(source_id)])
  let src_vote_rows = if step_stmt(src_rows_stmt) {
    col_int(src_rows_stmt, 0)
  } else {
    0
  }
  finalize_stmt(src_rows_stmt)

  let seed_only_votes = if src.vote_count > src_vote_rows {
    src.vote_count - src_vote_rows
  } else {
    0
  }
  let added_votes = transfer_recorded + seed_only_votes

  let copy_stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO feedback_votes (id, item_id, voter_key, voter_type, voter_userid, voter_name, created_at) SELECT 'mv-' || id, ?, voter_key, voter_type, voter_userid, voter_name, created_at FROM feedback_votes WHERE item_id = ?",
  )
  bind_all(copy_stmt, [@sqlite3.Text(target_id), @sqlite3.Text(source_id)])
  let _ = step_stmt(copy_stmt)
  finalize_stmt(copy_stmt)

  // Also migrate non-duplicate subscriptions
  let copy_subs = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO feedback_subscriptions (id, item_id, subscriber_key, subscriber_type, subscriber_userid, subscriber_name, subscriber_email, created_at) SELECT 'ms-' || id, ?, subscriber_key, subscriber_type, subscriber_userid, subscriber_name, subscriber_email, created_at FROM feedback_subscriptions WHERE item_id = ?",
  )
  bind_all(copy_subs, [@sqlite3.Text(target_id), @sqlite3.Text(source_id)])
  let _ = step_stmt(copy_subs)
  finalize_stmt(copy_subs)

  let now = @plugin_kit.now_ms()
  let upd_src = prepare_stmt(
    self.conn,
    "UPDATE feedback_items SET merged_into_id = ?, updated_at = ? WHERE id = ?",
  )
  bind_all(upd_src, [
    @sqlite3.Text(target_id),
    @sqlite3.Integer(now),
    @sqlite3.Text(source_id),
  ])
  let _ = step_stmt(upd_src)
  finalize_stmt(upd_src)

  let upd_dst = prepare_stmt(
    self.conn,
    "UPDATE feedback_items SET vote_count = vote_count + ?, updated_at = ? WHERE id = ?",
  )
  bind_all(upd_dst, [
    @sqlite3.Integer(added_votes.to_int64()),
    @sqlite3.Integer(now),
    @sqlite3.Text(target_id),
  ])
  let _ = step_stmt(upd_dst)
  finalize_stmt(upd_dst)

  let _ = self.add_comment(
    target_id,
    "official",
    actor.userid,
    actor.nickname,
    actor.avatar,
    "已归并相似需求 [\{src.code}] \{src.title}（累计合并 \{added_votes} 票）",
    true,
  )

  match self.get_item(target_id, voter_key="u:\{actor.userid}") {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("归并后读取目标需求失败")
  }
}

///|
/// Returns (affected_count, changed_items_with_prev_status).
pub fn Store::batch_update_items(
  self : Store,
  ids : Array[String],
  user : AuthUser,
  action : String,
  status : String?,
  milestone : String?,
  priority : String?,
  owner_userid : Int32?,
  owner_name : String?,
  owner_avatar : String?,
) -> (Int32, Array[(FeedbackItem, String)]) raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可执行批量操作")
  }
  if ids.length() == 0 {
    raise @plugin_kit.BadRequest("IDS_REQUIRED", "请至少选择一条需求")
  }
  let mut affected = 0
  let status_changed_items : Array[(FeedbackItem, String)] = []
  for id in ids {
    let trimmed = id.trim().to_owned()
    if trimmed == "" {
      continue
    }
    if action == "delete" {
      let cur = self.get_item(trimmed)
      if cur is Some(_) {
        self.delete_item(trimmed, user)
        affected = affected + 1
      }
    } else {
      let input : UpdateFeedbackInput = {
        board_id: None,
        title: None,
        description: None,
        category: None,
        tags: None,
        priority,
        status,
        milestone,
        owner_userid,
        owner_name,
        owner_avatar,
        pinned: None,
        official_response: None,
        linked_task_id: None,
        linked_project_id: None,
        reach: None,
        impact: None,
        confidence: None,
        effort: None,
        urgency: None,
        customer_tier: None,
        customer_name: None,
      }
      let res = try {
        Some(self.update_item(trimmed, user, input))
      } catch {
        _ => None
      }
      if res is Some((updated, prev_status, changed)) {
        affected = affected + 1
        if changed {
          status_changed_items.push((updated, prev_status))
        }
      }
    }
  }
  (affected, status_changed_items)
}

///|
fn safe_csv_text(raw : String) -> String {
  let s = if raw.has_prefix("=") ||
    raw.has_prefix("+") ||
    raw.has_prefix("-") ||
    raw.has_prefix("@") {
    "'\{raw}"
  } else {
    raw
  }
  @plugin_kit.csv_escape(s)
}

///|
/// Build UTF-8 BOM CSV bytes for the given list of feedback items.
pub fn build_items_csv_bytes(
  items : Array[FeedbackItem],
  lang~ : String = "zh",
) -> Bytes {
  let is_en = lang.to_lower().has_prefix("en")
  let buf = StringBuilder()
  // UTF-8 BOM character (encodes to 0xEF 0xBB 0xBF)
  buf.write_char('\u{FEFF}')
  if is_en {
    buf.write_string(
      "Code,Space,Title,Status,Category,Votes,RICE Score,Impact/Urgency,Customer Tier,Customer Name,Milestone,Owner,Comments\r\n",
    )
  } else {
    buf.write_string(
      "编号,空间,标题,状态,分类,票数,RICE分,影响/紧急,客户等级,关联客户,里程碑,负责人,评论数\r\n",
    )
  }
  for it in items {
    let st_label = if is_en {
      status_label_en(it.status)
    } else {
      status_label_zh(it.status)
    }
    let cat_label = if is_en {
      category_label_en(it.category)
    } else {
      category_label_zh(it.category)
    }
    let tier_label = if is_en {
      customer_tier_label_en(it.customer_tier)
    } else {
      customer_tier_label_zh(it.customer_tier)
    }
    let iu = "\{it.impact}/\{it.urgency}"
    let cols = [
      safe_csv_text(it.code),
      safe_csv_text(it.board_name),
      safe_csv_text(it.title),
      safe_csv_text(st_label),
      safe_csv_text(cat_label),
      it.vote_count.to_string(),
      it.rice_score.to_string(),
      safe_csv_text(iu),
      safe_csv_text(tier_label),
      safe_csv_text(it.customer_name),
      safe_csv_text(it.milestone),
      safe_csv_text(it.owner_name),
      it.comment_count.to_string(),
    ]
    buf.write_string(cols.join(","))
    buf.write_string("\r\n")
  }
  @utf8.encode(buf.to_string())
}

///|
fn read_changelog_row(stmt : @sqlite3.Statement) -> ChangelogEntry {
  {
    id: col_str(stmt, 0),
    board_id: col_str(stmt, 1),
    board_name: col_str(stmt, 2),
    board_color: normalize_accent_color(col_str(stmt, 3)),
    version: col_str(stmt, 4),
    title: col_str(stmt, 5),
    summary: col_str(stmt, 6),
    content: col_str(stmt, 7),
    release_date: col_str(stmt, 8),
    category: col_str(stmt, 9),
    published: col_int(stmt, 10) != 0,
    linked_item_ids: parse_str_array_json(col_str(stmt, 11)),
    author_userid: col_int(stmt, 12),
    author_name: col_str(stmt, 13),
    created_at: col_int64(stmt, 14),
    updated_at: col_int64(stmt, 15),
  }
}

///|
pub fn Store::list_changelogs(
  self : Store,
  board_id~ : String = "",
  published_only~ : Bool = false,
) -> Array[ChangelogEntry] raise @plugin_kit.ApiFail {
  let conds : Array[String] = []
  let vals : Array[@sqlite3.Value] = []
  let bid = board_id.trim().to_owned()
  if bid != "" && bid != "all" {
    conds.push("c.board_id = ?")
    vals.push(@sqlite3.Text(bid))
  } else {
    conds.push("COALESCE(b.archived, 0) = 0")
  }
  if published_only {
    conds.push("c.published = 1")
  }
  let where_clause = if conds.length() > 0 {
    let joined = conds.join(" AND ")
    " WHERE \{joined}"
  } else {
    ""
  }
  let sql = "\{CHANGELOG_SELECT_SQL}\{where_clause} ORDER BY c.release_date DESC, c.created_at DESC"
  let stmt = prepare_stmt(self.conn, sql)
  bind_all(stmt, vals)
  let out : Array[ChangelogEntry] = []
  while step_stmt(stmt) {
    out.push(read_changelog_row(stmt))
  }
  finalize_stmt(stmt)
  out
}

///|
pub fn Store::get_changelog(
  self : Store,
  id : String,
) -> ChangelogEntry? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{CHANGELOG_SELECT_SQL} WHERE c.id = ? LIMIT 1",
  )
  bind_all(stmt, [@sqlite3.Text(id)])
  let res = if step_stmt(stmt) { Some(read_changelog_row(stmt)) } else { None }
  finalize_stmt(stmt)
  res
}

///|
pub fn Store::resolve_items_by_ids(
  self : Store,
  ids : Array[String],
) -> Array[FeedbackItem] raise @plugin_kit.ApiFail {
  let out : Array[FeedbackItem] = []
  for id in ids {
    if self.get_item(id) is Some(it) {
      out.push(it)
    }
  }
  out
}

///|
pub async fn Store::create_changelog(
  self : Store,
  user : AuthUser,
  input : SaveChangelogInput,
) -> ChangelogEntry raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可发布或编辑更新日志")
  }
  let version = input.version.trim().to_owned()
  let title = input.title.trim().to_owned()
  if version == "" || title == "" {
    raise @plugin_kit.BadRequest("VERSION_TITLE_REQUIRED", "版本号与标题不能为空")
  }
  let board = self.resolve_target_board(input.board_id)
  let id = "cl-\{@plugin_kit.random_hex(8)}"
  let now = @plugin_kit.now_ms()
  let release_date = {
    let rd = input.release_date.trim().to_owned()
    if rd == "" { @plugin_kit.format_date_utc(now) } else { rd }
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO changelogs (id, board_id, version, title, summary, content, release_date, category, published, linked_item_ids_json, author_userid, author_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(board.id),
    @sqlite3.Text(version),
    @sqlite3.Text(title),
    @sqlite3.Text(input.summary.trim().to_owned()),
    @sqlite3.Text(input.content.trim().to_owned()),
    @sqlite3.Text(release_date),
    @sqlite3.Text(normalize_changelog_category(input.category)),
    @sqlite3.Integer(if input.published { 1L } else { 0L }),
    @sqlite3.Text(str_array_to_json_str(input.linked_item_ids)),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Text(user.nickname),
    @sqlite3.Integer(now),
    @sqlite3.Integer(now),
  ])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)
  match self.get_changelog(id) {
    Some(cl) => cl
    None => raise @plugin_kit.Internal("创建更新日志后读取失败")
  }
}

///|
pub fn Store::update_changelog(
  self : Store,
  id : String,
  user : AuthUser,
  input : SaveChangelogInput,
) -> ChangelogEntry raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可编辑更新日志")
  }
  let cur = match self.get_changelog(id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("未找到指定更新日志")
  }
  let version = input.version.trim().to_owned()
  let title = input.title.trim().to_owned()
  if version == "" || title == "" {
    raise @plugin_kit.BadRequest("VERSION_TITLE_REQUIRED", "版本号与标题不能为空")
  }
  let next_board_id = if input.board_id.trim().to_owned() != "" {
    self.resolve_target_board(input.board_id).id
  } else {
    cur.board_id
  }
  let now = @plugin_kit.now_ms()
  let release_date = {
    let rd = input.release_date.trim().to_owned()
    if rd == "" { @plugin_kit.format_date_utc(now) } else { rd }
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE changelogs SET board_id = ?, version = ?, title = ?, summary = ?, content = ?, release_date = ?, category = ?, published = ?, linked_item_ids_json = ?, updated_at = ? WHERE id = ?",
  )
  bind_all(stmt, [
    @sqlite3.Text(next_board_id),
    @sqlite3.Text(version),
    @sqlite3.Text(title),
    @sqlite3.Text(input.summary.trim().to_owned()),
    @sqlite3.Text(input.content.trim().to_owned()),
    @sqlite3.Text(release_date),
    @sqlite3.Text(normalize_changelog_category(input.category)),
    @sqlite3.Integer(if input.published { 1L } else { 0L }),
    @sqlite3.Text(str_array_to_json_str(input.linked_item_ids)),
    @sqlite3.Integer(now),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)
  match self.get_changelog(id) {
    Some(cl) => cl
    None => raise @plugin_kit.Internal("更新日志后读取失败")
  }
}

///|
pub fn Store::delete_changelog(
  self : Store,
  id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !user.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可删除更新日志")
  }
  match self.get_changelog(id) {
    Some(_) => ()
    None => raise @plugin_kit.NotFound("未找到指定更新日志")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM changelogs WHERE id = ?")
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
  finalize_stmt(stmt)
}
