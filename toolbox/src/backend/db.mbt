///|
/// SQLite WAL persistence layer for Toolbox.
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
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS user_preferences (
    #|  user_id INTEGER PRIMARY KEY,
    #|  favorites_json TEXT NOT NULL DEFAULT '[]',
    #|  pinned_json TEXT NOT NULL DEFAULT '[]',
    #|  recent_json TEXT NOT NULL DEFAULT '[]',
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS presets (
    #|  id TEXT PRIMARY KEY,
    #|  tool_id TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  visibility TEXT NOT NULL DEFAULT 'private',
    #|  tags_json TEXT NOT NULL DEFAULT '[]',
    #|  is_builtin INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_by_avatar TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_presets_tool ON presets(tool_id, updated_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_presets_owner ON presets(created_by, visibility);
    #|CREATE TABLE IF NOT EXISTS snippets (
    #|  id TEXT PRIMARY KEY,
    #|  share_token TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  content TEXT NOT NULL,
    #|  language TEXT NOT NULL DEFAULT 'plaintext',
    #|  tool_id TEXT NOT NULL DEFAULT '',
    #|  visibility TEXT NOT NULL DEFAULT 'team',
    #|  burn_after_read INTEGER NOT NULL DEFAULT 0,
    #|  expires_at INTEGER NOT NULL,
    #|  view_count INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_by_avatar TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_snippets_token ON snippets(share_token);
    #|CREATE INDEX IF NOT EXISTS idx_snippets_expires ON snippets(expires_at ASC);
    #|CREATE INDEX IF NOT EXISTS idx_snippets_owner ON snippets(created_by, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS tool_usage (
    #|  tool_id TEXT PRIMARY KEY,
    #|  use_count INTEGER NOT NULL DEFAULT 0,
    #|  last_used_at INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_tool_usage_rank ON tool_usage(use_count DESC, last_used_at DESC);
  exec_sql(self.conn, schema)
}

///|
fn Store::count_presets(self : Store) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM presets") catch {
    e => raise @plugin_kit.Internal("count_presets prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_presets step: \{@debug.to_string(e)}")
  }
  if has {
    stmt.column(index=0) catch { _ => 0L }
  } else {
    0L
  }
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_presets() > 0L {
    return
  }
  let now = @plugin_kit.now_ms()
  let seeds : Array[(String, String, String, String, String, String)] = [
    (
      "seed-regex-email-phone",
      "regex-tester",
      "中国大陆手机号与邮箱提取",
      "匹配文本中的 11 位中国大陆手机号与常见邮箱地址",
      "{\"pattern\":\"(1[3-9]\\\\d{9}|[\\\\w.+-]+@[\\\\w-]+\\\\.[\\\\w.-]+)\",\"flags\":\"gm\",\"sample\":\"联系客服 13800138000 或发送邮件至 ops@example.com / dev.team@company.cn\"}",
      "[\"正则\",\"联系方式\"]",
    ),
    (
      "seed-regex-ipv4",
      "regex-tester",
      "IPv4 地址与端口匹配",
      "提取日志中的 IPv4 地址及可选端口号（含命名捕获组）",
      "{\"pattern\":\"(?<ip>(?:25[0-5]|2[0-4]\\\\d|1\\\\d\\\\d|[1-9]?\\\\d)(?:\\\\.(?:25[0-5]|2[0-4]\\\\d|1\\\\d\\\\d|[1-9]?\\\\d)){3})(?::(?<port>\\\\d{1,5}))?\",\"flags\":\"g\",\"sample\":\"upstream 10.24.0.18:8080 -> fallback 192.168.1.100:443 (health 127.0.0.1)\"}",
      "[\"正则\",\"运维\",\"日志\"]",
    ),
    (
      "seed-cron-workday",
      "cron-parser",
      "工作日早 9:30 巡检任务",
      "周一至周五每天 09:30 自动触发（5 段标准 Cron）",
      "{\"expression\":\"30 9 * * 1-5\",\"mode\":\"5\"}",
      "[\"Cron\",\"定时任务\"]",
    ),
    (
      "seed-cron-every-15m",
      "cron-parser",
      "每 15 分钟健康同步",
      "每隔 15 分钟执行一次数据巡检（5 段标准 Cron）",
      "{\"expression\":\"*/15 * * * *\",\"mode\":\"5\"}",
      "[\"Cron\",\"运维\"]",
    ),
    (
      "seed-json-webhook",
      "json-formatter",
      "标准事件 Webhook 负载模板",
      "包含事件 ID、时间戳、触发者与嵌套元数据的标准 JSON 示例",
      "{\"input\":\"{\\\"eventId\\\":\\\"evt_2026_001\\\",\\\"type\\\":\\\"deployment.succeeded\\\",\\\"timestamp\\\":1767000000,\\\"actor\\\":{\\\"id\\\":1024,\\\"name\\\":\\\"Alex\\\"},\\\"payload\\\":{\\\"service\\\":\\\"api-gateway\\\",\\\"version\\\":\\\"1.8.2\\\",\\\"healthy\\\":true,\\\"replicas\\\":3}}\",\"indent\":2}",
      "[\"JSON\",\"Webhook\"]",
    ),
    (
      "seed-color-brand",
      "color-converter",
      "工作台无边框语义主色板",
      "主品牌绿与高对比度深浅文字组合，适合校验 WCAG 对比度",
      "{\"hex\":\"#84C56A\",\"bgHex\":\"#FFFFFF\"}",
      "[\"设计\",\"配色\"]",
    ),
    (
      "seed-img-web-opt",
      "image-compressor",
      "文档配图高清压缩（WebP 82%）",
      "限制最大宽度 1600px、质量 82%，兼顾清晰度与内网加载速度",
      "{\"quality\":0.82,\"maxWidth\":1600,\"format\":\"image/webp\"}",
      "[\"图片\",\"WebP\"]",
    ),
    (
      "seed-pipeline-url-b64-json",
      "pipeline-workbench",
      "URL 解码 → Base64 解码 → JSON 格式化",
      "排查回调参数与编码载荷的高频三步组合管道",
      "{\"steps\":[\"url-decode\",\"base64-decode\",\"json-format\"]}",
      "[\"管道\",\"解码\",\"JSON\"]",
    ),
  ]
  for i, s in seeds {
    let (id, tool_id, name, desc, payload_json, tags_json) = s
    let ts = now - (seeds.length() - i).to_int64() * 1000L
    let stmt = self.conn.prepare(
      "INSERT OR IGNORE INTO presets (id, tool_id, name, description, payload_json, visibility, tags_json, is_builtin, created_by, created_by_name, created_by_avatar, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'team', ?6, 1, 0, '系统预置', '', ?7, ?7)",
    ) catch {
      e => raise @plugin_kit.Internal("seed prepare: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, id) catch { _ => () }
    stmt.bind(index=2, tool_id) catch { _ => () }
    stmt.bind(index=3, name) catch { _ => () }
    stmt.bind(index=4, desc) catch { _ => () }
    stmt.bind(index=5, payload_json) catch { _ => () }
    stmt.bind(index=6, tags_json) catch { _ => () }
    stmt.bind(index=7, ts) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  }
}

///|
pub fn Store::get_preferences(
  self : Store,
  user_id : Int32,
) -> UserPreferences raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT favorites_json, pinned_json, recent_json, updated_at FROM user_preferences WHERE user_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_preferences prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch {
    e => raise @plugin_kit.Internal("get_preferences bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_preferences step: \{@debug.to_string(e)}")
  }
  if !has {
    return {
      user_id,
      favorites: [],
      pinned: [],
      recent: [],
      updated_at: 0L,
    }
  }
  let fav_raw : String = stmt.column(index=0) catch { _ => "[]" }
  let pin_raw : String = stmt.column(index=1) catch { _ => "[]" }
  let rec_raw : String = stmt.column(index=2) catch { _ => "[]" }
  let updated_at : Int64 = stmt.column(index=3) catch { _ => 0L }
  {
    user_id,
    favorites: parse_str_array_json(fav_raw),
    pinned: parse_str_array_json(pin_raw),
    recent: parse_str_array_json(rec_raw),
    updated_at,
  }
}

///|
pub fn Store::save_preferences(
  self : Store,
  user_id : Int32,
  favorites : Array[String],
  pinned : Array[String],
  recent : Array[String],
) -> UserPreferences raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let trimmed_recent : Array[String] = []
  for item in recent {
    if trimmed_recent.length() >= MAX_RECENT_TOOLS {
      break
    }
    trimmed_recent.push(item)
  }
  let stmt = self.conn.prepare(
    "INSERT INTO user_preferences (user_id, favorites_json, pinned_json, recent_json, updated_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(user_id) DO UPDATE SET favorites_json=excluded.favorites_json, pinned_json=excluded.pinned_json, recent_json=excluded.recent_json, updated_at=excluded.updated_at",
  ) catch {
    e => raise @plugin_kit.Internal("save_preferences prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch {
    e => raise @plugin_kit.Internal("save_preferences bind1: \{@debug.to_string(e)}")
  }
  stmt.bind(index=2, encode_str_array_json(favorites)) catch {
    e => raise @plugin_kit.Internal("save_preferences bind2: \{@debug.to_string(e)}")
  }
  stmt.bind(index=3, encode_str_array_json(pinned)) catch {
    e => raise @plugin_kit.Internal("save_preferences bind3: \{@debug.to_string(e)}")
  }
  stmt.bind(index=4, encode_str_array_json(trimmed_recent)) catch {
    e => raise @plugin_kit.Internal("save_preferences bind4: \{@debug.to_string(e)}")
  }
  stmt.bind(index=5, now) catch {
    e => raise @plugin_kit.Internal("save_preferences bind5: \{@debug.to_string(e)}")
  }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("save_preferences step: \{@debug.to_string(e)}")
  }
  {
    user_id,
    favorites,
    pinned,
    recent: trimmed_recent,
    updated_at: now,
  }
}

///|
pub fn Store::record_recent_tool(
  self : Store,
  user_id : Int32,
  tool_id : String,
) -> UserPreferences raise @plugin_kit.ApiFail {
  let cur = self.get_preferences(user_id)
  let next_recent : Array[String] = [tool_id]
  for id in cur.recent {
    if id != tool_id && next_recent.length() < MAX_RECENT_TOOLS {
      next_recent.push(id)
    }
  }
  self.save_preferences(user_id, cur.favorites, cur.pinned, next_recent)
}

///|
fn read_preset_row(stmt : @sqlite3.Statement) -> PresetRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let tool_id : String = stmt.column(index=1) catch { _ => "" }
  let name : String = stmt.column(index=2) catch { _ => "" }
  let description : String = stmt.column(index=3) catch { _ => "" }
  let payload_raw : String = stmt.column(index=4) catch { _ => "{}" }
  let visibility : String = stmt.column(index=5) catch { _ => "private" }
  let tags_raw : String = stmt.column(index=6) catch { _ => "[]" }
  let is_builtin_int : Int64 = stmt.column(index=7) catch { _ => 0L }
  let created_by : Int64 = stmt.column(index=8) catch { _ => 0L }
  let created_by_name : String = stmt.column(index=9) catch { _ => "" }
  let created_by_avatar : String = stmt.column(index=10) catch { _ => "" }
  let created_at : Int64 = stmt.column(index=11) catch { _ => 0L }
  let updated_at : Int64 = stmt.column(index=12) catch { _ => 0L }
  let payload = @json.parse(payload_raw) catch { _ => Json::object(Map([])) }
  {
    id,
    tool_id,
    name,
    description,
    payload,
    visibility,
    tags: parse_str_array_json(tags_raw),
    is_builtin: is_builtin_int != 0L,
    created_by: created_by.to_int(),
    created_by_name,
    created_by_avatar,
    created_at,
    updated_at,
  }
}

///|
pub fn Store::list_presets(
  self : Store,
  user_id : Int32,
  tool_id~ : String = "",
  scope~ : String = "all",
  q~ : String = "",
) -> Array[PresetRecord] raise @plugin_kit.ApiFail {
  let sql =
    "SELECT id, tool_id, name, description, payload_json, visibility, tags_json, is_builtin, created_by, created_by_name, created_by_avatar, created_at, updated_at " +
    "FROM presets WHERE (visibility = 'team' OR created_by = ?1) " +
    "ORDER BY is_builtin ASC, updated_at DESC"
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_presets prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, user_id.to_int64()) catch {
    e => raise @plugin_kit.Internal("list_presets bind: \{@debug.to_string(e)}")
  }
  let q_lower = q.trim().to_owned().to_lower()
  let tid = tool_id.trim().to_owned()
  let out : Array[PresetRecord] = []
  while (stmt.step() catch {
          e =>
            raise @plugin_kit.Internal("list_presets step: \{@debug.to_string(e)}")
        }) {
    let rec = read_preset_row(stmt)
    if tid != "" && rec.tool_id != tid {
      continue
    }
    if scope == "mine" && rec.created_by != user_id {
      continue
    }
    if scope == "team" && rec.visibility != "team" {
      continue
    }
    if q_lower != "" {
      let mut matched = rec.name.to_lower().contains(q_lower) ||
        rec.description.to_lower().contains(q_lower) ||
        rec.tool_id.to_lower().contains(q_lower)
      if !matched {
        for tag in rec.tags {
          if tag.to_lower().contains(q_lower) {
            matched = true
            break
          }
        }
      }
      if !matched {
        continue
      }
    }
    out.push(rec)
  }
  out
}

///|
pub fn Store::get_preset(
  self : Store,
  id : String,
) -> PresetRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, tool_id, name, description, payload_json, visibility, tags_json, is_builtin, created_by, created_by_name, created_by_avatar, created_at, updated_at FROM presets WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_preset prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch {
    e => raise @plugin_kit.Internal("get_preset bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_preset step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_preset_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_preset(
  self : Store,
  tool_id : String,
  name : String,
  description : String,
  payload : Json,
  visibility : String,
  tags : Array[String],
  user : AuthUser,
) -> PresetRecord raise @plugin_kit.ApiFail {
  let id = "prs_" + self.random_hex_sync(8)
  let now = @plugin_kit.now_ms()
  let payload_json = payload.stringify()
  if payload_json.length() > MAX_PRESET_PAYLOAD_BYTES {
    raise @plugin_kit.PayloadTooLarge("预设配置内容过大")
  }
  let stmt = self.conn.prepare(
    "INSERT INTO presets (id, tool_id, name, description, payload_json, visibility, tags_json, is_builtin, created_by, created_by_name, created_by_avatar, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, ?11, ?11)",
  ) catch {
    e => raise @plugin_kit.Internal("create_preset prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, tool_id) catch { _ => () }
  stmt.bind(index=3, name) catch { _ => () }
  stmt.bind(index=4, description) catch { _ => () }
  stmt.bind(index=5, payload_json) catch { _ => () }
  stmt.bind(index=6, visibility) catch { _ => () }
  stmt.bind(index=7, encode_str_array_json(tags)) catch { _ => () }
  stmt.bind(index=8, user.userid.to_int64()) catch { _ => () }
  stmt.bind(index=9, user.nickname) catch { _ => () }
  stmt.bind(index=10, user.avatar) catch { _ => () }
  stmt.bind(index=11, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_preset step: \{@debug.to_string(e)}")
  }
  {
    id,
    tool_id,
    name,
    description,
    payload,
    visibility,
    tags,
    is_builtin: false,
    created_by: user.userid,
    created_by_name: user.nickname,
    created_by_avatar: user.avatar,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::update_preset(
  self : Store,
  id : String,
  name : String,
  description : String,
  payload : Json,
  visibility : String,
  tags : Array[String],
) -> PresetRecord? raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let payload_json = payload.stringify()
  if payload_json.length() > MAX_PRESET_PAYLOAD_BYTES {
    raise @plugin_kit.PayloadTooLarge("预设配置内容过大")
  }
  let stmt = self.conn.prepare(
    "UPDATE presets SET name=?2, description=?3, payload_json=?4, visibility=?5, tags_json=?6, updated_at=?7 WHERE id=?1",
  ) catch {
    e => raise @plugin_kit.Internal("update_preset prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, name) catch { _ => () }
  stmt.bind(index=3, description) catch { _ => () }
  stmt.bind(index=4, payload_json) catch { _ => () }
  stmt.bind(index=5, visibility) catch { _ => () }
  stmt.bind(index=6, encode_str_array_json(tags)) catch { _ => () }
  stmt.bind(index=7, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_preset step: \{@debug.to_string(e)}")
  }
  if self.last_changes() == 0 {
    return None
  }
  self.get_preset(id)
}

///|
pub fn Store::delete_preset(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM presets WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_preset prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_preset step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
fn read_snippet_row(stmt : @sqlite3.Statement) -> SnippetRecord {
  let id : String = stmt.column(index=0) catch { _ => "" }
  let share_token : String = stmt.column(index=1) catch { _ => "" }
  let title : String = stmt.column(index=2) catch { _ => "" }
  let content : String = stmt.column(index=3) catch { _ => "" }
  let language : String = stmt.column(index=4) catch { _ => "plaintext" }
  let tool_id : String = stmt.column(index=5) catch { _ => "" }
  let visibility : String = stmt.column(index=6) catch { _ => "team" }
  let burn_int : Int64 = stmt.column(index=7) catch { _ => 0L }
  let expires_at : Int64 = stmt.column(index=8) catch { _ => 0L }
  let view_count : Int64 = stmt.column(index=9) catch { _ => 0L }
  let created_by : Int64 = stmt.column(index=10) catch { _ => 0L }
  let created_by_name : String = stmt.column(index=11) catch { _ => "" }
  let created_by_avatar : String = stmt.column(index=12) catch { _ => "" }
  let created_at : Int64 = stmt.column(index=13) catch { _ => 0L }
  {
    id,
    share_token,
    title,
    content,
    language,
    tool_id,
    visibility,
    burn_after_read: burn_int != 0L,
    expires_at,
    view_count: view_count.to_int(),
    created_by: created_by.to_int(),
    created_by_name,
    created_by_avatar,
    created_at,
  }
}

///|
pub fn Store::purge_expired_snippets(
  self : Store,
  now_ms? : Int64,
) -> Int32 raise @plugin_kit.ApiFail {
  let cutoff = now_ms.unwrap_or(@plugin_kit.now_ms())
  let stmt = self.conn.prepare("DELETE FROM snippets WHERE expires_at <= ?1") catch {
    e =>
      raise @plugin_kit.Internal(
        "purge_expired_snippets prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, cutoff) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "purge_expired_snippets step: \{@debug.to_string(e)}",
      )
  }
  self.last_changes()
}

///|
pub fn Store::list_snippets(
  self : Store,
  user_id : Int32,
  scope~ : String = "all",
  q~ : String = "",
) -> Array[SnippetRecord] raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let _ = self.purge_expired_snippets(now_ms=now)
  let stmt = self.conn.prepare(
    "SELECT id, share_token, title, content, language, tool_id, visibility, burn_after_read, expires_at, view_count, created_by, created_by_name, created_by_avatar, created_at FROM snippets WHERE expires_at > ?1 ORDER BY created_at DESC LIMIT 200",
  ) catch {
    e => raise @plugin_kit.Internal("list_snippets prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, now) catch { _ => () }
  let q_lower = q.trim().to_owned().to_lower()
  let out : Array[SnippetRecord] = []
  while (stmt.step() catch {
          e =>
            raise @plugin_kit.Internal("list_snippets step: \{@debug.to_string(e)}")
        }) {
    let rec = read_snippet_row(stmt)
    if scope == "mine" && rec.created_by != user_id {
      continue
    }
    if scope == "public" && rec.visibility != "public" {
      continue
    }
    if scope == "team" && rec.visibility != "team" {
      continue
    }
    if q_lower != "" {
      let matched = rec.title.to_lower().contains(q_lower) ||
        rec.language.to_lower().contains(q_lower) ||
        rec.created_by_name.to_lower().contains(q_lower) ||
        (!rec.burn_after_read && rec.content.to_lower().contains(q_lower))
      if !matched {
        continue
      }
    }
    out.push(rec)
  }
  out
}

///|
pub fn Store::create_snippet(
  self : Store,
  title : String,
  content : String,
  language : String,
  tool_id : String,
  visibility : String,
  burn_after_read : Bool,
  ttl_ms : Int64,
  user : AuthUser,
) -> SnippetRecord raise @plugin_kit.ApiFail {
  let id = "snp_" + self.random_hex_sync(8)
  let share_token = self.random_hex_sync(12)
  let now = @plugin_kit.now_ms()
  let expires_at = now + ttl_ms
  let stmt = self.conn.prepare(
    "INSERT INTO snippets (id, share_token, title, content, language, tool_id, visibility, burn_after_read, expires_at, view_count, created_by, created_by_name, created_by_avatar, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?11, ?12, ?13)",
  ) catch {
    e =>
      raise @plugin_kit.Internal("create_snippet prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, share_token) catch { _ => () }
  stmt.bind(index=3, title) catch { _ => () }
  stmt.bind(index=4, content) catch { _ => () }
  stmt.bind(index=5, language) catch { _ => () }
  stmt.bind(index=6, tool_id) catch { _ => () }
  stmt.bind(index=7, visibility) catch { _ => () }
  stmt.bind(index=8, if burn_after_read { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, expires_at) catch { _ => () }
  stmt.bind(index=10, user.userid.to_int64()) catch { _ => () }
  stmt.bind(index=11, user.nickname) catch { _ => () }
  stmt.bind(index=12, user.avatar) catch { _ => () }
  stmt.bind(index=13, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_snippet step: \{@debug.to_string(e)}")
  }
  {
    id,
    share_token,
    title,
    content,
    language,
    tool_id,
    visibility,
    burn_after_read,
    expires_at,
    view_count: 0,
    created_by: user.userid,
    created_by_name: user.nickname,
    created_by_avatar: user.avatar,
    created_at: now,
  }
}

///|
pub fn Store::get_snippet_by_id(
  self : Store,
  id : String,
) -> SnippetRecord? raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "SELECT id, share_token, title, content, language, tool_id, visibility, burn_after_read, expires_at, view_count, created_by, created_by_name, created_by_avatar, created_at FROM snippets WHERE id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_snippet_by_id prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_snippet_by_id step: \{@debug.to_string(e)}")
  }
  if !has {
    return None
  }
  let rec = read_snippet_row(stmt)
  if rec.expires_at <= now {
    let _ = self.delete_snippet(rec.id)
    return None
  }
  Some(rec)
}

///|
pub fn Store::get_public_snippet_by_token(
  self : Store,
  token : String,
) -> SnippetRecord? raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "SELECT id, share_token, title, content, language, tool_id, visibility, burn_after_read, expires_at, view_count, created_by, created_by_name, created_by_avatar, created_at FROM snippets WHERE share_token = ?1 AND visibility = 'public'",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_public_snippet prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, token) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "get_public_snippet step: \{@debug.to_string(e)}",
      )
  }
  if !has {
    return None
  }
  let rec = read_snippet_row(stmt)
  if rec.expires_at <= now {
    let _ = self.delete_snippet(rec.id)
    return None
  }
  Some(rec)
}

///|
pub fn Store::increment_snippet_view(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE snippets SET view_count = view_count + 1 WHERE id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "increment_snippet_view prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "increment_snippet_view step: \{@debug.to_string(e)}",
      )
  }
}

///|
pub fn Store::delete_snippet(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM snippets WHERE id = ?1") catch {
    e =>
      raise @plugin_kit.Internal("delete_snippet prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_snippet step: \{@debug.to_string(e)}")
  }
  self.last_changes() > 0
}

///|
/// Increment aggregated tool usage counter (privacy-safe: stores tool_id and counts only).
pub fn Store::increment_tool_usage(
  self : Store,
  tool_id : String,
) -> ToolUsageStat raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "INSERT INTO tool_usage (tool_id, use_count, last_used_at) VALUES (?1, 1, ?2) ON CONFLICT(tool_id) DO UPDATE SET use_count = use_count + 1, last_used_at = excluded.last_used_at",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "increment_tool_usage prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, tool_id) catch { _ => () }
  stmt.bind(index=2, now) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "increment_tool_usage step: \{@debug.to_string(e)}",
      )
  }
  let q = self.conn.prepare(
    "SELECT tool_id, use_count, last_used_at FROM tool_usage WHERE tool_id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "increment_tool_usage select prepare: \{@debug.to_string(e)}",
      )
  }
  defer (q.finalize() catch { _ => () })
  q.bind(index=1, tool_id) catch { _ => () }
  let has = q.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "increment_tool_usage select step: \{@debug.to_string(e)}",
      )
  }
  if has {
    let tid : String = q.column(index=0) catch { _ => tool_id }
    let cnt : Int64 = q.column(index=1) catch { _ => 1L }
    let ts : Int64 = q.column(index=2) catch { _ => now }
    { tool_id: tid, use_count: cnt, last_used_at: ts }
  } else {
    { tool_id, use_count: 1L, last_used_at: now }
  }
}

///|
/// Return most-used team tools sorted by use_count DESC, last_used_at DESC.
pub fn Store::get_popular_tools(
  self : Store,
  limit~ : Int = 8,
) -> Array[ToolUsageStat] raise @plugin_kit.ApiFail {
  let safe_limit = if limit < 1 {
    1
  } else if limit > 30 {
    30
  } else {
    limit
  }
  let stmt = self.conn.prepare(
    "SELECT tool_id, use_count, last_used_at FROM tool_usage WHERE use_count > 0 ORDER BY use_count DESC, last_used_at DESC LIMIT ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_popular_tools prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, safe_limit.to_int64()) catch { _ => () }
  let out : Array[ToolUsageStat] = []
  while (stmt.step() catch {
          e =>
            raise @plugin_kit.Internal(
              "get_popular_tools step: \{@debug.to_string(e)}",
            )
        }) {
    let tid : String = stmt.column(index=0) catch { _ => "" }
    let cnt : Int64 = stmt.column(index=1) catch { _ => 0L }
    let ts : Int64 = stmt.column(index=2) catch { _ => 0L }
    if tid != "" {
      out.push({ tool_id: tid, use_count: cnt, last_used_at: ts })
    }
  }
  out
}

///|
/// Test helper: force-update a snippet's expiration timestamp.
pub fn Store::set_snippet_expires_at_for_test(
  self : Store,
  id : String,
  expires_at : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE snippets SET expires_at = ?2 WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("set_expires prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, expires_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("set_expires step: \{@debug.to_string(e)}")
  }
}
