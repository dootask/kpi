///|
/// SQLite WAL persistence layer for One-on-One with strict two-party privacy isolation.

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
fn bind_str(stmt : @sqlite3.Statement, index : Int32, val : String) -> Unit {
  stmt.bind(index~, @sqlite3.Text(val)) catch { _ => () }
}

///|
fn bind_int(stmt : @sqlite3.Statement, index : Int32, val : Int32) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val.to_int64())) catch { _ => () }
}

///|
fn step_and_finalize(
  stmt : @sqlite3.Statement,
) -> Unit raise @plugin_kit.ApiFail {
  try {
    while stmt.step() {
      ()
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("SQL step failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch {
    e =>
      raise @plugin_kit.Internal("SQL finalize failed: \{@debug.to_string(e)}")
  }
}

///|
let id_counter : Ref[Int64] = { val: 100L }

///|
fn next_id(prefix : String) -> String {
  id_counter.val = id_counter.val + 1L
  "\{prefix}_\{@plugin_kit.now_ms()}_\{id_counter.val}"
}

///|
pub fn Store::open_with_conn(
  conn : @sqlite3.Connection,
) -> Store raise @plugin_kit.ApiFail {
  exec_sql(
    conn,
    (
      #|PRAGMA journal_mode = WAL;
      #|PRAGMA synchronous = NORMAL;
      #|PRAGMA foreign_keys = ON;
      #|PRAGMA busy_timeout = 5000;
    ),
  )
  let store : Store = { conn, }
  store.init_schema()
  store.run_migrations()
  store.ensure_builtin_templates()
  store
}

///|
pub fn Store::open(db_path : String) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite DB: \{@debug.to_string(e)}",
      )
  }
  Store::open_with_conn(conn)
}

///|
fn Store::has_column(
  self : Store,
  table : String,
  column : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "PRAGMA table_info(\{table})")
  let mut found = false
  try {
    while stmt.step() {
      if col_str(stmt, 1) == column {
        found = true
        break
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "PRAGMA table_info failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
fn Store::ensure_column(
  self : Store,
  table : String,
  column : String,
  col_def : String,
) -> Unit raise @plugin_kit.ApiFail {
  if !self.has_column(table, column) {
    exec_sql(self.conn, "ALTER TABLE \{table} ADD COLUMN \{column} \{col_def};")
  }
}

///|
fn Store::run_migrations(self : Store) -> Unit raise @plugin_kit.ApiFail {
  self.ensure_column("sessions", "checkin_summary", "TEXT NOT NULL DEFAULT ''")
  self.ensure_column("agenda_items", "source_key", "TEXT NOT NULL DEFAULT ''")
  exec_sql(
    self.conn,
    "CREATE INDEX IF NOT EXISTS idx_agendas_source ON agenda_items(session_id, source_key);",
  )
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(
    self.conn,
    (
      #|CREATE TABLE IF NOT EXISTS app_settings (
      #|  key TEXT PRIMARY KEY,
      #|  value TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS user_seed_markers (
      #|  userid INTEGER PRIMARY KEY,
      #|  seeded_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS agenda_templates (
      #|  id TEXT PRIMARY KEY,
      #|  owner_id INTEGER NOT NULL DEFAULT 0,
      #|  is_builtin INTEGER NOT NULL DEFAULT 0,
      #|  name TEXT NOT NULL,
      #|  name_en TEXT NOT NULL DEFAULT '',
      #|  description TEXT NOT NULL DEFAULT '',
      #|  description_en TEXT NOT NULL DEFAULT '',
      #|  category TEXT NOT NULL DEFAULT 'custom',
      #|  items_json TEXT NOT NULL DEFAULT '[]',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS pairs (
      #|  id TEXT PRIMARY KEY,
      #|  manager_id INTEGER NOT NULL,
      #|  manager_name TEXT NOT NULL DEFAULT '',
      #|  member_id INTEGER NOT NULL,
      #|  member_name TEXT NOT NULL DEFAULT '',
      #|  cadence TEXT NOT NULL DEFAULT 'weekly',
      #|  preferred_weekday INTEGER NOT NULL DEFAULT 3,
      #|  preferred_time TEXT NOT NULL DEFAULT '15:00',
      #|  default_template_id TEXT NOT NULL DEFAULT 'tpl_weekly_sync',
      #|  status TEXT NOT NULL DEFAULT 'active',
      #|  next_session_date TEXT NOT NULL DEFAULT '',
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_pairs_manager ON pairs(manager_id);
      #|CREATE INDEX IF NOT EXISTS idx_pairs_member ON pairs(member_id);
      #|
      #|CREATE TABLE IF NOT EXISTS sessions (
      #|  id TEXT PRIMARY KEY,
      #|  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      #|  session_date TEXT NOT NULL,
      #|  title TEXT NOT NULL,
      #|  status TEXT NOT NULL DEFAULT 'in_progress',
      #|  template_id TEXT NOT NULL DEFAULT '',
      #|  summary TEXT NOT NULL DEFAULT '',
      #|  reminded_at TEXT NOT NULL DEFAULT '',
      #|  completed_at TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_sessions_pair ON sessions(pair_id, session_date DESC, created_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS agenda_items (
      #|  id TEXT PRIMARY KEY,
      #|  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      #|  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      #|  title TEXT NOT NULL,
      #|  notes TEXT NOT NULL DEFAULT '',
      #|  discussed INTEGER NOT NULL DEFAULT 0,
      #|  author_id INTEGER NOT NULL,
      #|  author_name TEXT NOT NULL DEFAULT '',
      #|  author_role TEXT NOT NULL DEFAULT 'member',
      #|  sort_order INTEGER NOT NULL DEFAULT 0,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_agendas_session ON agenda_items(session_id, sort_order ASC, created_at ASC);
      #|
      #|CREATE TABLE IF NOT EXISTS action_items (
      #|  id TEXT PRIMARY KEY,
      #|  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      #|  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      #|  title TEXT NOT NULL,
      #|  owner_id INTEGER NOT NULL,
      #|  owner_name TEXT NOT NULL DEFAULT '',
      #|  due_date TEXT NOT NULL DEFAULT '',
      #|  status TEXT NOT NULL DEFAULT 'open',
      #|  rolled_from_session_id TEXT NOT NULL DEFAULT '',
      #|  rolled_from_date TEXT NOT NULL DEFAULT '',
      #|  rollover_count INTEGER NOT NULL DEFAULT 0,
      #|  rolled_to_session_id TEXT NOT NULL DEFAULT '',
      #|  task_converted INTEGER NOT NULL DEFAULT 0,
      #|  task_title TEXT NOT NULL DEFAULT '',
      #|  task_converted_at TEXT NOT NULL DEFAULT '',
      #|  created_by INTEGER NOT NULL,
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_actions_session ON action_items(session_id, created_at ASC);
      #|CREATE INDEX IF NOT EXISTS idx_actions_pair ON action_items(pair_id, status);
      #|
      #|CREATE TABLE IF NOT EXISTS private_notes (
      #|  id TEXT PRIMARY KEY,
      #|  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      #|  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      #|  author_id INTEGER NOT NULL,
      #|  content TEXT NOT NULL DEFAULT '',
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(session_id, author_id)
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_private_notes_lookup ON private_notes(session_id, author_id);
      #|
      #|CREATE TABLE IF NOT EXISTS pulse_checkins (
      #|  id TEXT PRIMARY KEY,
      #|  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      #|  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      #|  user_id INTEGER NOT NULL,
      #|  user_name TEXT NOT NULL DEFAULT '',
      #|  user_role TEXT NOT NULL DEFAULT 'member',
      #|  mood_score INTEGER NOT NULL DEFAULT 4,
      #|  workload_level TEXT NOT NULL DEFAULT 'balanced',
      #|  comment TEXT NOT NULL DEFAULT '',
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(session_id, user_id)
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_pulse_session ON pulse_checkins(session_id, user_id);
      #|
      #|CREATE TABLE IF NOT EXISTS growth_records (
      #|  id TEXT PRIMARY KEY,
      #|  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      #|  session_id TEXT NOT NULL DEFAULT '',
      #|  record_date TEXT NOT NULL,
      #|  category TEXT NOT NULL DEFAULT 'milestone',
      #|  title TEXT NOT NULL,
      #|  description TEXT NOT NULL DEFAULT '',
      #|  author_id INTEGER NOT NULL,
      #|  author_name TEXT NOT NULL DEFAULT '',
      #|  created_at TEXT NOT NULL,
      #|  updated_at TEXT NOT NULL
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_growth_pair ON growth_records(pair_id, record_date DESC, created_at DESC);
      #|
      #|CREATE TABLE IF NOT EXISTS user_upgrade_markers (
      #|  userid INTEGER NOT NULL,
      #|  version_tag TEXT NOT NULL,
      #|  migrated_at TEXT NOT NULL,
      #|  PRIMARY KEY (userid, version_tag)
      #|);
      #|
      #|CREATE TABLE IF NOT EXISTS session_checkins (
      #|  id TEXT PRIMARY KEY,
      #|  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      #|  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      #|  questions_json TEXT NOT NULL DEFAULT '[]',
      #|  answers_json TEXT NOT NULL DEFAULT '[]',
      #|  responder_id INTEGER NOT NULL DEFAULT 0,
      #|  responder_name TEXT NOT NULL DEFAULT '',
      #|  submitted_at TEXT NOT NULL DEFAULT '',
      #|  synced_agenda_ids_json TEXT NOT NULL DEFAULT '[]',
      #|  reminded_at TEXT NOT NULL DEFAULT '',
      #|  updated_at TEXT NOT NULL,
      #|  UNIQUE(session_id)
      #|);
      #|
      #|CREATE INDEX IF NOT EXISTS idx_checkins_session ON session_checkins(session_id);
      #|CREATE INDEX IF NOT EXISTS idx_checkins_pair ON session_checkins(pair_id);
    ),
  )
}

///|
fn Store::ensure_builtin_templates(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  for tpl in builtin_templates(now) {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO agenda_templates (id, owner_id, is_builtin, name, name_en, description, description_en, category, items_json, created_at, updated_at) VALUES (?, 0, 1, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(stmt, 1, tpl.id)
    bind_str(stmt, 2, tpl.name)
    bind_str(stmt, 3, tpl.name_en)
    bind_str(stmt, 4, tpl.description)
    bind_str(stmt, 5, tpl.description_en)
    bind_str(stmt, 6, tpl.category)
    bind_str(stmt, 7, encode_string_array_json(tpl.items))
    bind_str(stmt, 8, tpl.created_at)
    bind_str(stmt, 9, tpl.updated_at)
    step_and_finalize(stmt)
  }
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM app_settings WHERE key = 'bot_config'",
  )
  let mut raw = ""
  try {
    if stmt.step() {
      raw = col_str(stmt, 0)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  if raw == "" {
    return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  let parsed = @json.parse(raw) catch {
    _ => return { userid: None, token: "", name: DEFAULT_BOT_NAME }
  }
  match parsed {
    Object(m) => {
      let uid = json_int(m, "userid", 0)
      {
        userid: if uid > 0 { Some(uid) } else { None },
        token: json_str(m, "token", ""),
        name: json_str(m, "name", DEFAULT_BOT_NAME),
      }
    }
    _ => { userid: None, token: "", name: DEFAULT_BOT_NAME }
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
  obj["token"] = Json::string(cfg.token)
  obj["name"] = Json::string(cfg.name)
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_settings (key, value) VALUES ('bot_config', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  bind_str(stmt, 1, Json::object(obj).stringify())
  step_and_finalize(stmt)
}

///|
/// Strict privacy guard: ONLY pair.manager_id or pair.member_id may access or mutate.
/// Even system administrators (user.is_admin == true) are strictly denied with 403 Forbidden.
pub fn ensure_pair_access(
  pair : PairRecord,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if user.userid != pair.manager_id && user.userid != pair.member_id {
    raise @plugin_kit.Forbidden("无权访问他人的一对一谈话空间")
  }
}

///|
fn role_in_pair(pair : PairRecord, userid : Int32) -> String {
  if userid == pair.manager_id {
    "manager"
  } else {
    "member"
  }
}

///|
fn partner_in_pair(pair : PairRecord, userid : Int32) -> (Int32, String) {
  if userid == pair.manager_id {
    (pair.member_id, pair.member_name)
  } else {
    (pair.manager_id, pair.manager_name)
  }
}

///|
fn row_to_pair(stmt : @sqlite3.Statement) -> PairRecord {
  {
    id: col_str(stmt, 0),
    manager_id: col_int(stmt, 1),
    manager_name: col_str(stmt, 2),
    member_id: col_int(stmt, 3),
    member_name: col_str(stmt, 4),
    cadence: col_str(stmt, 5),
    preferred_weekday: col_int(stmt, 6),
    preferred_time: col_str(stmt, 7),
    default_template_id: col_str(stmt, 8),
    status: col_str(stmt, 9),
    next_session_date: col_str(stmt, 10),
    notes: col_str(stmt, 11),
    created_by: col_int(stmt, 12),
    created_at: col_str(stmt, 13),
    updated_at: col_str(stmt, 14),
  }
}

///|
fn row_to_session(stmt : @sqlite3.Statement) -> SessionRecord {
  {
    id: col_str(stmt, 0),
    pair_id: col_str(stmt, 1),
    session_date: col_str(stmt, 2),
    title: col_str(stmt, 3),
    status: col_str(stmt, 4),
    template_id: col_str(stmt, 5),
    summary: col_str(stmt, 6),
    checkin_summary: col_str(stmt, 7),
    reminded_at: col_str(stmt, 8),
    completed_at: col_str(stmt, 9),
    created_by: col_int(stmt, 10),
    created_at: col_str(stmt, 11),
    updated_at: col_str(stmt, 12),
  }
}

///|
fn row_to_agenda(stmt : @sqlite3.Statement) -> AgendaItem {
  {
    id: col_str(stmt, 0),
    session_id: col_str(stmt, 1),
    pair_id: col_str(stmt, 2),
    title: col_str(stmt, 3),
    notes: col_str(stmt, 4),
    discussed: col_int(stmt, 5) != 0,
    author_id: col_int(stmt, 6),
    author_name: col_str(stmt, 7),
    author_role: col_str(stmt, 8),
    sort_order: col_int(stmt, 9),
    source_key: col_str(stmt, 10),
    created_at: col_str(stmt, 11),
    updated_at: col_str(stmt, 12),
  }
}

///|
fn row_to_action(stmt : @sqlite3.Statement) -> ActionItem {
  {
    id: col_str(stmt, 0),
    session_id: col_str(stmt, 1),
    pair_id: col_str(stmt, 2),
    title: col_str(stmt, 3),
    owner_id: col_int(stmt, 4),
    owner_name: col_str(stmt, 5),
    due_date: col_str(stmt, 6),
    status: col_str(stmt, 7),
    rolled_from_session_id: col_str(stmt, 8),
    rolled_from_date: col_str(stmt, 9),
    rollover_count: col_int(stmt, 10),
    rolled_to_session_id: col_str(stmt, 11),
    task_converted: col_int(stmt, 12) != 0,
    task_title: col_str(stmt, 13),
    task_converted_at: col_str(stmt, 14),
    created_by: col_int(stmt, 15),
    created_at: col_str(stmt, 16),
    updated_at: col_str(stmt, 17),
  }
}

///|
fn row_to_pulse(stmt : @sqlite3.Statement) -> PulseCheckin {
  {
    id: col_str(stmt, 0),
    session_id: col_str(stmt, 1),
    pair_id: col_str(stmt, 2),
    user_id: col_int(stmt, 3),
    user_name: col_str(stmt, 4),
    user_role: col_str(stmt, 5),
    mood_score: col_int(stmt, 6),
    workload_level: col_str(stmt, 7),
    comment: col_str(stmt, 8),
    updated_at: col_str(stmt, 9),
  }
}

///|
fn row_to_growth(stmt : @sqlite3.Statement) -> GrowthRecord {
  {
    id: col_str(stmt, 0),
    pair_id: col_str(stmt, 1),
    session_id: col_str(stmt, 2),
    record_date: col_str(stmt, 3),
    category: col_str(stmt, 4),
    title: col_str(stmt, 5),
    description: col_str(stmt, 6),
    author_id: col_int(stmt, 7),
    author_name: col_str(stmt, 8),
    created_at: col_str(stmt, 9),
    updated_at: col_str(stmt, 10),
  }
}

///|
fn row_to_template(stmt : @sqlite3.Statement) -> AgendaTemplate {
  {
    id: col_str(stmt, 0),
    owner_id: col_int(stmt, 1),
    is_builtin: col_int(stmt, 2) != 0,
    name: col_str(stmt, 3),
    name_en: col_str(stmt, 4),
    description: col_str(stmt, 5),
    description_en: col_str(stmt, 6),
    category: col_str(stmt, 7),
    items: decode_string_array_json(col_str(stmt, 8)),
    created_at: col_str(stmt, 9),
    updated_at: col_str(stmt, 10),
  }
}

///|
fn Store::get_pair_raw(
  self : Store,
  pair_id : String,
) -> PairRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, manager_id, manager_name, member_id, member_name, cadence, preferred_weekday, preferred_time, default_template_id, status, next_session_date, notes, created_by, created_at, updated_at FROM pairs WHERE id = ?",
  )
  bind_str(stmt, 1, pair_id)
  let mut found : PairRecord? = None
  try {
    if stmt.step() {
      found = Some(row_to_pair(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query pair failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(p) => p
    None => raise @plugin_kit.NotFound("谈话配对不存在")
  }
}

///|
pub fn Store::get_pair_for_user(
  self : Store,
  pair_id : String,
  user : AuthUser,
) -> PairRecord raise @plugin_kit.ApiFail {
  let pair = self.get_pair_raw(pair_id)
  ensure_pair_access(pair, user)
  pair
}

///|
fn Store::get_session_raw(
  self : Store,
  session_id : String,
) -> SessionRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, pair_id, session_date, title, status, template_id, summary, checkin_summary, reminded_at, completed_at, created_by, created_at, updated_at FROM sessions WHERE id = ?",
  )
  bind_str(stmt, 1, session_id)
  let mut found : SessionRecord? = None
  try {
    if stmt.step() {
      found = Some(row_to_session(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query session failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(s) => s
    None => raise @plugin_kit.NotFound("谈话场次不存在")
  }
}

///|
pub fn Store::get_session_for_user(
  self : Store,
  session_id : String,
  user : AuthUser,
) -> (PairRecord, SessionRecord) raise @plugin_kit.ApiFail {
  let session = self.get_session_raw(session_id)
  let pair = self.get_pair_for_user(session.pair_id, user)
  (pair, session)
}

///|
fn Store::get_template_raw(
  self : Store,
  template_id : String,
) -> AgendaTemplate? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, owner_id, is_builtin, name, name_en, description, description_en, category, items_json, created_at, updated_at FROM agenda_templates WHERE id = ?",
  )
  bind_str(stmt, 1, template_id)
  let mut found : AgendaTemplate? = None
  try {
    if stmt.step() {
      found = Some(row_to_template(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Query template failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::list_templates_for_user(
  self : Store,
  user : AuthUser,
) -> Array[AgendaTemplate] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, owner_id, is_builtin, name, name_en, description, description_en, category, items_json, created_at, updated_at FROM agenda_templates WHERE is_builtin = 1 OR owner_id = ? ORDER BY is_builtin DESC, updated_at DESC",
  )
  bind_int(stmt, 1, user.userid)
  let out : Array[AgendaTemplate] = []
  try {
    while stmt.step() {
      out.push(row_to_template(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "List templates failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::create_template(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> AgendaTemplate raise @plugin_kit.ApiFail {
  let name = json_str(body, "name", "").trim().to_owned()
  if name == "" {
    raise @plugin_kit.BadRequest("INVALID_NAME", "请填写模板名称")
  }
  let items = json_str_array(body, "items")
  if items.length() == 0 {
    raise @plugin_kit.BadRequest("INVALID_ITEMS", "请至少添加一条默认议题")
  }
  let description = json_str(body, "description", "").trim().to_owned()
  let category = {
    let c = json_str(body, "category", "custom").trim().to_owned()
    if c == "" { "custom" } else { c }
  }
  let id = next_id("tpl")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO agenda_templates (id, owner_id, is_builtin, name, name_en, description, description_en, category, items_json, created_at, updated_at) VALUES (?, ?, 0, ?, '', ?, '', ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, user.userid)
  bind_str(stmt, 3, name)
  bind_str(stmt, 4, description)
  bind_str(stmt, 5, category)
  bind_str(stmt, 6, encode_string_array_json(items))
  bind_str(stmt, 7, now)
  bind_str(stmt, 8, now)
  step_and_finalize(stmt)
  {
    id,
    owner_id: user.userid,
    is_builtin: false,
    name,
    name_en: "",
    description,
    description_en: "",
    category,
    items,
    created_at: now,
    updated_at: now,
  }
}

///|
pub fn Store::update_template(
  self : Store,
  template_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> AgendaTemplate raise @plugin_kit.ApiFail {
  let existing = match self.get_template_raw(template_id) {
    Some(t) => t
    None => raise @plugin_kit.NotFound("议程模板不存在")
  }
  if existing.is_builtin {
    raise @plugin_kit.Forbidden("系统预置模板不可修改")
  }
  if existing.owner_id != user.userid {
    raise @plugin_kit.Forbidden("无权修改他人的自定义模板")
  }
  let name = match json_opt_str(body, "name") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.name
  }
  let description = match json_opt_str(body, "description") {
    Some(s) => s.trim().to_owned()
    None => existing.description
  }
  let category = match json_opt_str(body, "category") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.category
  }
  let items = match body.get("items") {
    Some(Array(_)) => {
      let arr = json_str_array(body, "items")
      if arr.length() == 0 {
        raise @plugin_kit.BadRequest("INVALID_ITEMS", "请至少保留一条议题")
      }
      arr
    }
    _ => existing.items
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE agenda_templates SET name = ?, description = ?, category = ?, items_json = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, name)
  bind_str(stmt, 2, description)
  bind_str(stmt, 3, category)
  bind_str(stmt, 4, encode_string_array_json(items))
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, template_id)
  step_and_finalize(stmt)
  { ..existing, name, description, category, items, updated_at: now }
}

///|
pub fn Store::delete_template(
  self : Store,
  template_id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = match self.get_template_raw(template_id) {
    Some(t) => t
    None => raise @plugin_kit.NotFound("议程模板不存在")
  }
  if existing.is_builtin {
    raise @plugin_kit.Forbidden("系统预置模板不可删除")
  }
  if existing.owner_id != user.userid {
    raise @plugin_kit.Forbidden("无权删除他人的自定义模板")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM agenda_templates WHERE id = ?")
  bind_str(stmt, 1, template_id)
  step_and_finalize(stmt)
}

///|
fn Store::count_int(
  self : Store,
  sql : String,
  p1 : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, sql)
  bind_str(stmt, 1, p1)
  let mut n = 0
  try {
    if stmt.step() {
      n = col_int(stmt, 0)
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  n
}

///|
pub fn Store::build_pair_summary(
  self : Store,
  pair : PairRecord,
  user : AuthUser,
) -> PairSummary raise @plugin_kit.ApiFail {
  ensure_pair_access(pair, user)
  let my_role = role_in_pair(pair, user.userid)
  let (partner_id, partner_name) = partner_in_pair(pair, user.userid)

  let session_count = self.count_int(
    "SELECT COUNT(*) FROM sessions WHERE pair_id = ?",
    pair.id,
  )
  let open_action_count = self.count_int(
    "SELECT COUNT(*) FROM action_items WHERE pair_id = ? AND status = 'open' AND rolled_to_session_id = ''",
    pair.id,
  )
  let rolled_action_count = self.count_int(
    "SELECT COUNT(*) FROM action_items WHERE pair_id = ? AND status = 'open' AND rolled_to_session_id = '' AND rollover_count > 0",
    pair.id,
  )
  let growth_count = self.count_int(
    "SELECT COUNT(*) FROM growth_records WHERE pair_id = ?",
    pair.id,
  )

  let mut last_session_date = ""
  let mut latest_session_id = ""
  let s_stmt = prepare_stmt(
    self.conn,
    "SELECT id, session_date FROM sessions WHERE pair_id = ? ORDER BY session_date DESC, created_at DESC LIMIT 1",
  )
  bind_str(s_stmt, 1, pair.id)
  try {
    if s_stmt.step() {
      latest_session_id = col_str(s_stmt, 0)
      last_session_date = col_str(s_stmt, 1)
    }
  } catch {
    _ => ()
  }
  s_stmt.finalize() catch { _ => () }

  let mut latest_mood : Int32? = None
  let mut latest_workload = ""
  let p_stmt = prepare_stmt(
    self.conn,
    "SELECT p.mood_score, p.workload_level FROM pulse_checkins p JOIN sessions s ON s.id = p.session_id WHERE p.pair_id = ? ORDER BY s.session_date DESC, p.updated_at DESC LIMIT 1",
  )
  bind_str(p_stmt, 1, pair.id)
  try {
    if p_stmt.step() {
      latest_mood = Some(col_int(p_stmt, 0))
      latest_workload = col_str(p_stmt, 1)
    }
  } catch {
    _ => ()
  }
  p_stmt.finalize() catch { _ => () }

  {
    pair,
    my_role,
    partner_id,
    partner_name,
    session_count,
    open_action_count,
    rolled_action_count,
    last_session_date,
    latest_session_id,
    latest_mood_score: latest_mood,
    latest_workload_level: latest_workload,
    growth_count,
  }
}

///|
pub fn Store::list_pairs_for_user(
  self : Store,
  user : AuthUser,
  status_filter~ : String = "all",
  role_filter~ : String = "all",
  keyword~ : String = "",
) -> Array[PairSummary] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, manager_id, manager_name, member_id, member_name, cadence, preferred_weekday, preferred_time, default_template_id, status, next_session_date, notes, created_by, created_at, updated_at FROM pairs WHERE manager_id = ? OR member_id = ? ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, updated_at DESC",
  )
  bind_int(stmt, 1, user.userid)
  bind_int(stmt, 2, user.userid)
  let pairs : Array[PairRecord] = []
  try {
    while stmt.step() {
      pairs.push(row_to_pair(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List pairs failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[PairSummary] = []
  for pair in pairs {
    if status_filter != "" && status_filter != "all" && pair.status != status_filter {
      continue
    }
    let my_role = role_in_pair(pair, user.userid)
    if role_filter != "" && role_filter != "all" && my_role != role_filter {
      continue
    }
    let (_, partner_name) = partner_in_pair(pair, user.userid)
    if kw != "" {
      let hay = "\{partner_name} \{pair.manager_name} \{pair.member_name} \{pair.notes}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push(self.build_pair_summary(pair, user))
  }
  out
}

///|
pub fn Store::create_pair(
  self : Store,
  body : Map[String, Json],
  user : AuthUser,
) -> PairSummary raise @plugin_kit.ApiFail {
  let partner_id = json_int(body, "partnerId", 0)
  let partner_name = json_str(body, "partnerName", "").trim().to_owned()
  if partner_id <= 0 {
    raise @plugin_kit.BadRequest("INVALID_PARTNER", "请选择谈话对象")
  }
  if partner_id == user.userid {
    raise @plugin_kit.BadRequest("SELF_PAIR", "不能与自己创建一对一谈话配对")
  }
  let resolved_partner_name = if partner_name == "" {
    "成员#\{partner_id}"
  } else {
    partner_name
  }
  let my_role = match json_str(body, "myRole", "manager").trim().to_owned().to_lower() {
    "member" => "member"
    _ => "manager"
  }
  let (manager_id, manager_name, member_id, member_name) = if my_role == "manager" {
    (user.userid, user.nickname, partner_id, resolved_partner_name)
  } else {
    (partner_id, resolved_partner_name, user.userid, user.nickname)
  }
  let cadence = normalize_cadence(json_str(body, "cadence", "weekly"))
  let preferred_weekday = clamp_weekday(json_int(body, "preferredWeekday", 3))
  let preferred_time = {
    let t = json_str(body, "preferredTime", "15:00").trim().to_owned()
    if t == "" { "15:00" } else { t }
  }
  let default_template_id = {
    let tid = json_str(body, "defaultTemplateId", "tpl_weekly_sync").trim().to_owned()
    if tid == "" { "tpl_weekly_sync" } else { tid }
  }
  let today = today_date_str()
  let next_session_date = {
    let d = json_str(body, "nextSessionDate", "").trim().to_owned()
    if d == "" { compute_next_session_date(today, cadence) } else { d }
  }
  let notes = json_str(body, "notes", "").trim().to_owned()
  let id = next_id("pair")
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO pairs (id, manager_id, manager_name, member_id, member_name, cadence, preferred_weekday, preferred_time, default_template_id, status, next_session_date, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, manager_id)
  bind_str(stmt, 3, manager_name)
  bind_int(stmt, 4, member_id)
  bind_str(stmt, 5, member_name)
  bind_str(stmt, 6, cadence)
  bind_int(stmt, 7, preferred_weekday)
  bind_str(stmt, 8, preferred_time)
  bind_str(stmt, 9, default_template_id)
  bind_str(stmt, 10, next_session_date)
  bind_str(stmt, 11, notes)
  bind_int(stmt, 12, user.userid)
  bind_str(stmt, 13, now)
  bind_str(stmt, 14, now)
  step_and_finalize(stmt)

  let pair = self.get_pair_raw(id)
  self.build_pair_summary(pair, user)
}

///|
pub fn Store::update_pair(
  self : Store,
  pair_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> PairSummary raise @plugin_kit.ApiFail {
  let existing = self.get_pair_for_user(pair_id, user)
  let cadence = match json_opt_str(body, "cadence") {
    Some(s) => normalize_cadence(s)
    None => existing.cadence
  }
  let preferred_weekday = match json_opt_int(body, "preferredWeekday") {
    Some(d) => clamp_weekday(d)
    None => existing.preferred_weekday
  }
  let preferred_time = match json_opt_str(body, "preferredTime") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.preferred_time
  }
  let default_template_id = match json_opt_str(body, "defaultTemplateId") {
    Some(s) => s.trim().to_owned()
    None => existing.default_template_id
  }
  let status = match json_opt_str(body, "status") {
    Some(s) => normalize_pair_status(s)
    None => existing.status
  }
  let next_session_date = match json_opt_str(body, "nextSessionDate") {
    Some(s) => s.trim().to_owned()
    None => existing.next_session_date
  }
  let notes = match json_opt_str(body, "notes") {
    Some(s) => s.trim().to_owned()
    None => existing.notes
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE pairs SET cadence = ?, preferred_weekday = ?, preferred_time = ?, default_template_id = ?, status = ?, next_session_date = ?, notes = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, cadence)
  bind_int(stmt, 2, preferred_weekday)
  bind_str(stmt, 3, preferred_time)
  bind_str(stmt, 4, default_template_id)
  bind_str(stmt, 5, status)
  bind_str(stmt, 6, next_session_date)
  bind_str(stmt, 7, notes)
  bind_str(stmt, 8, now)
  bind_str(stmt, 9, pair_id)
  step_and_finalize(stmt)
  let updated = self.get_pair_raw(pair_id)
  self.build_pair_summary(updated, user)
}

///|
pub fn Store::delete_pair(
  self : Store,
  pair_id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let _ = self.get_pair_for_user(pair_id, user)
  let stmt = prepare_stmt(self.conn, "DELETE FROM pairs WHERE id = ?")
  bind_str(stmt, 1, pair_id)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_sessions_for_pair(
  self : Store,
  pair_id : String,
  user : AuthUser,
) -> Array[SessionListItem] raise @plugin_kit.ApiFail {
  let pair = self.get_pair_for_user(pair_id, user)
  let (partner_id, _) = partner_in_pair(pair, user.userid)

  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, pair_id, session_date, title, status, template_id, summary, checkin_summary, reminded_at, completed_at, created_by, created_at, updated_at FROM sessions WHERE pair_id = ? ORDER BY session_date DESC, created_at DESC",
  )
  bind_str(stmt, 1, pair_id)
  let sessions : Array[SessionRecord] = []
  try {
    while stmt.step() {
      sessions.push(row_to_session(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List sessions failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }

  let out : Array[SessionListItem] = []
  for s in sessions {
    let agenda_count = self.count_int(
      "SELECT COUNT(*) FROM agenda_items WHERE session_id = ?",
      s.id,
    )
    let discussed_count = self.count_int(
      "SELECT COUNT(*) FROM agenda_items WHERE session_id = ? AND discussed = 1",
      s.id,
    )
    let open_action_count = self.count_int(
      "SELECT COUNT(*) FROM action_items WHERE session_id = ? AND status = 'open'",
      s.id,
    )
    let done_action_count = self.count_int(
      "SELECT COUNT(*) FROM action_items WHERE session_id = ? AND status = 'done'",
      s.id,
    )
    let rolled_action_count = self.count_int(
      "SELECT COUNT(*) FROM action_items WHERE session_id = ? AND rollover_count > 0",
      s.id,
    )
    let pulses = self.list_pulses_raw(s.id)
    let mut my_mood : Int32? = None
    let mut my_workload = ""
    let mut partner_mood : Int32? = None
    let mut partner_workload = ""
    for p in pulses {
      if p.user_id == user.userid {
        my_mood = Some(p.mood_score)
        my_workload = p.workload_level
      } else if p.user_id == partner_id {
        partner_mood = Some(p.mood_score)
        partner_workload = p.workload_level
      }
    }
    let has_note = match self.get_my_private_note_raw(s.id, user.userid) {
      Some(n) => n.content.trim().to_owned() != ""
      None => false
    }
    out.push({
      session: s,
      agenda_count,
      discussed_count,
      open_action_count,
      done_action_count,
      rolled_action_count,
      my_mood_score: my_mood,
      my_workload_level: my_workload,
      partner_mood_score: partner_mood,
      partner_workload_level: partner_workload,
      has_my_private_note: has_note,
    })
  }
  out
}

///|
/// Creates a new 1-on-1 session and AUTOMATICALLY rolls over all open action items
/// from the most recent prior session of this pair.
pub fn Store::create_session(
  self : Store,
  pair_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> (SessionRecord, Int32) raise @plugin_kit.ApiFail {
  let pair = self.get_pair_for_user(pair_id, user)
  let session_date = {
    let d = json_str(body, "sessionDate", "").trim().to_owned()
    if d == "" { today_date_str() } else { d }
  }
  let template_id = match json_opt_str(body, "templateId") {
    Some(s) => s.trim().to_owned()
    None => pair.default_template_id
  }
  let title = {
    let t = json_str(body, "title", "").trim().to_owned()
    if t == "" { "\{session_date} 一对一谈话" } else { t }
  }
  let status = normalize_session_status(json_str(body, "status", "in_progress"))
  let now = @plugin_kit.now_iso()

  // 1. Find the most recent prior session of this pair for automatic action item rollover
  let mut prior_session : SessionRecord? = None
  let prev_stmt = prepare_stmt(
    self.conn,
    "SELECT id, pair_id, session_date, title, status, template_id, summary, checkin_summary, reminded_at, completed_at, created_by, created_at, updated_at FROM sessions WHERE pair_id = ? ORDER BY session_date DESC, created_at DESC LIMIT 1",
  )
  bind_str(prev_stmt, 1, pair_id)
  try {
    if prev_stmt.step() {
      prior_session = Some(row_to_session(prev_stmt))
    }
  } catch {
    _ => ()
  }
  prev_stmt.finalize() catch { _ => () }

  // 2. Insert new session
  let session_id = next_id("ses")
  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO sessions (id, pair_id, session_date, title, status, template_id, summary, reminded_at, completed_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '', '', '', ?, ?, ?)",
  )
  bind_str(ins, 1, session_id)
  bind_str(ins, 2, pair_id)
  bind_str(ins, 3, session_date)
  bind_str(ins, 4, title)
  bind_str(ins, 5, status)
  bind_str(ins, 6, template_id)
  bind_int(ins, 7, user.userid)
  bind_str(ins, 8, now)
  bind_str(ins, 9, now)
  step_and_finalize(ins)

  // 3. Apply agenda template if selected & accessible
  if template_id != "" {
    if self.get_template_raw(template_id) is Some(tpl) {
      if tpl.is_builtin || tpl.owner_id == user.userid {
        let my_role = role_in_pair(pair, user.userid)
        let mut idx = 0
        for item_title in tpl.items {
          let aid = next_id("agd")
          let a_stmt = prepare_stmt(
            self.conn,
            "INSERT INTO agenda_items (id, session_id, pair_id, title, notes, discussed, author_id, author_name, author_role, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, '', 0, ?, ?, ?, ?, ?, ?)",
          )
          bind_str(a_stmt, 1, aid)
          bind_str(a_stmt, 2, session_id)
          bind_str(a_stmt, 3, pair_id)
          bind_str(a_stmt, 4, item_title)
          bind_int(a_stmt, 5, user.userid)
          bind_str(a_stmt, 6, user.nickname)
          bind_str(a_stmt, 7, my_role)
          bind_int(a_stmt, 8, idx)
          bind_str(a_stmt, 9, now)
          bind_str(a_stmt, 10, now)
          step_and_finalize(a_stmt)
          idx = idx + 1
        }
      }
    }
  }

  // 4. AUTOMATICALLY roll over all open, unrolled action items from the most recent prior session
  let mut rolled_count = 0
  if prior_session is Some(prev) {
    let open_items : Array[ActionItem] = []
    let q_stmt = prepare_stmt(
      self.conn,
      "SELECT id, session_id, pair_id, title, owner_id, owner_name, due_date, status, rolled_from_session_id, rolled_from_date, rollover_count, rolled_to_session_id, task_converted, task_title, task_converted_at, created_by, created_at, updated_at FROM action_items WHERE session_id = ? AND status = 'open' AND rolled_to_session_id = '' ORDER BY created_at ASC",
    )
    bind_str(q_stmt, 1, prev.id)
    try {
      while q_stmt.step() {
        open_items.push(row_to_action(q_stmt))
      }
    } catch {
      _ => ()
    }
    q_stmt.finalize() catch { _ => () }

    for old_item in open_items {
      let new_action_id = next_id("act")
      let origin_date = if old_item.rolled_from_date != "" {
        old_item.rolled_from_date
      } else {
        prev.session_date
      }
      let next_rollover = old_item.rollover_count + 1
      let r_ins = prepare_stmt(
        self.conn,
        "INSERT INTO action_items (id, session_id, pair_id, title, owner_id, owner_name, due_date, status, rolled_from_session_id, rolled_from_date, rollover_count, rolled_to_session_id, task_converted, task_title, task_converted_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, '', ?, ?, ?, ?, ?, ?)",
      )
      bind_str(r_ins, 1, new_action_id)
      bind_str(r_ins, 2, session_id)
      bind_str(r_ins, 3, pair_id)
      bind_str(r_ins, 4, old_item.title)
      bind_int(r_ins, 5, old_item.owner_id)
      bind_str(r_ins, 6, old_item.owner_name)
      bind_str(r_ins, 7, old_item.due_date)
      bind_str(r_ins, 8, prev.id)
      bind_str(r_ins, 9, origin_date)
      bind_int(r_ins, 10, next_rollover)
      bind_int(r_ins, 11, if old_item.task_converted { 1 } else { 0 })
      bind_str(r_ins, 12, old_item.task_title)
      bind_str(r_ins, 13, old_item.task_converted_at)
      bind_int(r_ins, 14, old_item.created_by)
      bind_str(r_ins, 15, now)
      bind_str(r_ins, 16, now)
      step_and_finalize(r_ins)

      // Mark prior item as rolled forward to prevent KPI double-counting
      let mark_stmt = prepare_stmt(
        self.conn,
        "UPDATE action_items SET rolled_to_session_id = ?, updated_at = ? WHERE id = ?",
      )
      bind_str(mark_stmt, 1, session_id)
      bind_str(mark_stmt, 2, now)
      bind_str(mark_stmt, 3, old_item.id)
      step_and_finalize(mark_stmt)
      rolled_count = rolled_count + 1
    }
  }

  // 5. Update pair's next_session_date & updated_at
  let next_date = compute_next_session_date(session_date, pair.cadence)
  let up_pair = prepare_stmt(
    self.conn,
    "UPDATE pairs SET next_session_date = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(up_pair, 1, next_date)
  bind_str(up_pair, 2, now)
  bind_str(up_pair, 3, pair_id)
  step_and_finalize(up_pair)

  (self.get_session_raw(session_id), rolled_count)
}

///|
pub fn Store::update_session(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> SessionRecord raise @plugin_kit.ApiFail {
  let (_, existing) = self.get_session_for_user(session_id, user)
  let session_date = match json_opt_str(body, "sessionDate") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.session_date
  }
  let title = match json_opt_str(body, "title") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.title
  }
  let status = match json_opt_str(body, "status") {
    Some(s) => normalize_session_status(s)
    None => existing.status
  }
  let summary = match json_opt_str(body, "summary") {
    Some(s) => s
    None => existing.summary
  }
  let now = @plugin_kit.now_iso()
  let completed_at = if status == "completed" {
    if existing.completed_at == "" { now } else { existing.completed_at }
  } else {
    ""
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE sessions SET session_date = ?, title = ?, status = ?, summary = ?, completed_at = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, session_date)
  bind_str(stmt, 2, title)
  bind_str(stmt, 3, status)
  bind_str(stmt, 4, summary)
  bind_str(stmt, 5, completed_at)
  bind_str(stmt, 6, now)
  bind_str(stmt, 7, session_id)
  step_and_finalize(stmt)
  self.get_session_raw(session_id)
}

///|
pub fn Store::mark_session_reminded(
  self : Store,
  session_id : String,
  user : AuthUser,
) -> SessionRecord raise @plugin_kit.ApiFail {
  let _ = self.get_session_for_user(session_id, user)
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE sessions SET reminded_at = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, now)
  bind_str(stmt, 3, session_id)
  step_and_finalize(stmt)
  self.get_session_raw(session_id)
}

///|
pub fn Store::delete_session(
  self : Store,
  session_id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let _ = self.get_session_for_user(session_id, user)
  // Clear rolled_to_session_id references pointing to this deleted session
  let clr = prepare_stmt(
    self.conn,
    "UPDATE action_items SET rolled_to_session_id = '' WHERE rolled_to_session_id = ?",
  )
  bind_str(clr, 1, session_id)
  step_and_finalize(clr)

  let stmt = prepare_stmt(self.conn, "DELETE FROM sessions WHERE id = ?")
  bind_str(stmt, 1, session_id)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_agendas_raw(
  self : Store,
  session_id : String,
) -> Array[AgendaItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, session_id, pair_id, title, notes, discussed, author_id, author_name, author_role, sort_order, source_key, created_at, updated_at FROM agenda_items WHERE session_id = ? ORDER BY sort_order ASC, created_at ASC",
  )
  bind_str(stmt, 1, session_id)
  let out : Array[AgendaItem] = []
  try {
    while stmt.step() {
      out.push(row_to_agenda(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List agendas failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::create_agenda_item(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> AgendaItem raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("INVALID_TITLE", "请填写议题内容")
  }
  let notes = json_str(body, "notes", "").trim().to_owned()
  let sort_order = self.count_int(
    "SELECT COUNT(*) FROM agenda_items WHERE session_id = ?",
    session.id,
  )
  let id = next_id("agd")
  let now = @plugin_kit.now_iso()
  let role = role_in_pair(pair, user.userid)

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO agenda_items (id, session_id, pair_id, title, notes, discussed, author_id, author_name, author_role, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, session.id)
  bind_str(stmt, 3, pair.id)
  bind_str(stmt, 4, title)
  bind_str(stmt, 5, notes)
  bind_int(stmt, 6, user.userid)
  bind_str(stmt, 7, user.nickname)
  bind_str(stmt, 8, role)
  bind_int(stmt, 9, sort_order)
  bind_str(stmt, 10, now)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  {
    id,
    session_id: session.id,
    pair_id: pair.id,
    title,
    notes,
    discussed: false,
    author_id: user.userid,
    author_name: user.nickname,
    author_role: role,
    sort_order,
    source_key: "",
    created_at: now,
    updated_at: now,
  }
}

///|
fn Store::get_agenda_raw(
  self : Store,
  agenda_id : String,
) -> AgendaItem raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, session_id, pair_id, title, notes, discussed, author_id, author_name, author_role, sort_order, source_key, created_at, updated_at FROM agenda_items WHERE id = ?",
  )
  bind_str(stmt, 1, agenda_id)
  let mut found : AgendaItem? = None
  try {
    if stmt.step() {
      found = Some(row_to_agenda(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query agenda failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(a) => a
    None => raise @plugin_kit.NotFound("议题不存在")
  }
}

///|
pub fn Store::update_agenda_item(
  self : Store,
  agenda_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> AgendaItem raise @plugin_kit.ApiFail {
  let existing = self.get_agenda_raw(agenda_id)
  let _ = self.get_pair_for_user(existing.pair_id, user)
  let title = match json_opt_str(body, "title") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.title
  }
  let notes = match json_opt_str(body, "notes") {
    Some(s) => s
    None => existing.notes
  }
  let discussed = match json_opt_bool(body, "discussed") {
    Some(b) => b
    None => existing.discussed
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE agenda_items SET title = ?, notes = ?, discussed = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, title)
  bind_str(stmt, 2, notes)
  bind_int(stmt, 3, if discussed { 1 } else { 0 })
  bind_str(stmt, 4, now)
  bind_str(stmt, 5, agenda_id)
  step_and_finalize(stmt)
  { ..existing, title, notes, discussed, updated_at: now }
}

///|
pub fn Store::delete_agenda_item(
  self : Store,
  agenda_id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = self.get_agenda_raw(agenda_id)
  let _ = self.get_pair_for_user(existing.pair_id, user)
  if existing.author_id != user.userid {
    raise @plugin_kit.Forbidden("仅可删除自己创建的议题")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM agenda_items WHERE id = ?")
  bind_str(stmt, 1, agenda_id)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_actions_raw(
  self : Store,
  session_id : String,
) -> Array[ActionItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, session_id, pair_id, title, owner_id, owner_name, due_date, status, rolled_from_session_id, rolled_from_date, rollover_count, rolled_to_session_id, task_converted, task_title, task_converted_at, created_by, created_at, updated_at FROM action_items WHERE session_id = ? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, rollover_count DESC, created_at ASC",
  )
  bind_str(stmt, 1, session_id)
  let out : Array[ActionItem] = []
  try {
    while stmt.step() {
      out.push(row_to_action(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List actions failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::get_action_raw(
  self : Store,
  action_id : String,
) -> ActionItem raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, session_id, pair_id, title, owner_id, owner_name, due_date, status, rolled_from_session_id, rolled_from_date, rollover_count, rolled_to_session_id, task_converted, task_title, task_converted_at, created_by, created_at, updated_at FROM action_items WHERE id = ?",
  )
  bind_str(stmt, 1, action_id)
  let mut found : ActionItem? = None
  try {
    if stmt.step() {
      found = Some(row_to_action(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query action failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(a) => a
    None => raise @plugin_kit.NotFound("行动项不存在")
  }
}

///|
pub fn Store::create_action_item(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> ActionItem raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("INVALID_TITLE", "请填写行动项内容")
  }
  let raw_owner_id = json_int(body, "ownerId", user.userid)
  let (owner_id, owner_name) = if raw_owner_id == pair.manager_id {
    (pair.manager_id, pair.manager_name)
  } else if raw_owner_id == pair.member_id {
    (pair.member_id, pair.member_name)
  } else {
    (user.userid, user.nickname)
  }
  let due_date = json_str(body, "dueDate", "").trim().to_owned()
  let id = next_id("act")
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO action_items (id, session_id, pair_id, title, owner_id, owner_name, due_date, status, rolled_from_session_id, rolled_from_date, rollover_count, rolled_to_session_id, task_converted, task_title, task_converted_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', '', '', 0, '', 0, '', '', ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, session.id)
  bind_str(stmt, 3, pair.id)
  bind_str(stmt, 4, title)
  bind_int(stmt, 5, owner_id)
  bind_str(stmt, 6, owner_name)
  bind_str(stmt, 7, due_date)
  bind_int(stmt, 8, user.userid)
  bind_str(stmt, 9, now)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)

  self.get_action_raw(id)
}

///|
pub fn Store::update_action_item(
  self : Store,
  action_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> ActionItem raise @plugin_kit.ApiFail {
  let existing = self.get_action_raw(action_id)
  let pair = self.get_pair_for_user(existing.pair_id, user)
  let title = match json_opt_str(body, "title") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.title
  }
  let (owner_id, owner_name) = match json_opt_int(body, "ownerId") {
    Some(oid) if oid == pair.manager_id => (pair.manager_id, pair.manager_name)
    Some(oid) if oid == pair.member_id => (pair.member_id, pair.member_name)
    _ => (existing.owner_id, existing.owner_name)
  }
  let due_date = match json_opt_str(body, "dueDate") {
    Some(s) => s.trim().to_owned()
    None => existing.due_date
  }
  let status = match json_opt_str(body, "status") {
    Some(s) => normalize_action_status(s)
    None => existing.status
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE action_items SET title = ?, owner_id = ?, owner_name = ?, due_date = ?, status = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, title)
  bind_int(stmt, 2, owner_id)
  bind_str(stmt, 3, owner_name)
  bind_str(stmt, 4, due_date)
  bind_str(stmt, 5, status)
  bind_str(stmt, 6, now)
  bind_str(stmt, 7, action_id)
  step_and_finalize(stmt)
  self.get_action_raw(action_id)
}

///|
pub fn Store::mark_action_task_converted(
  self : Store,
  action_id : String,
  task_title : String,
  user : AuthUser,
) -> ActionItem raise @plugin_kit.ApiFail {
  let existing = self.get_action_raw(action_id)
  let _ = self.get_pair_for_user(existing.pair_id, user)
  let resolved_title = {
    let t = task_title.trim().to_owned()
    if t == "" { existing.title } else { t }
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE action_items SET task_converted = 1, task_title = ?, task_converted_at = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, resolved_title)
  bind_str(stmt, 2, now)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, action_id)
  step_and_finalize(stmt)
  self.get_action_raw(action_id)
}

///|
pub fn Store::delete_action_item(
  self : Store,
  action_id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = self.get_action_raw(action_id)
  let _ = self.get_pair_for_user(existing.pair_id, user)
  let stmt = prepare_stmt(self.conn, "DELETE FROM action_items WHERE id = ?")
  bind_str(stmt, 1, action_id)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_my_actions(
  self : Store,
  user : AuthUser,
  status_filter~ : String = "all",
  scope_filter~ : String = "all",
  keyword~ : String = "",
) -> Array[ActionItemWithContext] raise @plugin_kit.ApiFail {
  // Only returns action items belonging to pairs where user is manager or member
  // Excludes superseded items that have already rolled forward into a newer session
  let stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  a.id, a.session_id, a.pair_id, a.title, a.owner_id, a.owner_name,
      #|  a.due_date, a.status, a.rolled_from_session_id, a.rolled_from_date,
      #|  a.rollover_count, a.rolled_to_session_id, a.task_converted, a.task_title,
      #|  a.task_converted_at, a.created_by, a.created_at, a.updated_at,
      #|  p.manager_id, p.manager_name, p.member_id, p.member_name,
      #|  s.session_date, s.title
      #|FROM action_items a
      #|JOIN pairs p ON p.id = a.pair_id
      #|JOIN sessions s ON s.id = a.session_id
      #|WHERE (p.manager_id = ? OR p.member_id = ?)
      #|  AND a.rolled_to_session_id = ''
      #|ORDER BY CASE a.status WHEN 'open' THEN 0 ELSE 1 END, a.rollover_count DESC, s.session_date DESC, a.created_at DESC
    ),
  )
  bind_int(stmt, 1, user.userid)
  bind_int(stmt, 2, user.userid)
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[ActionItemWithContext] = []
  try {
    while stmt.step() {
      let item = row_to_action(stmt)
      let mgr_id = col_int(stmt, 18)
      let mgr_name = col_str(stmt, 19)
      let mem_id = col_int(stmt, 20)
      let mem_name = col_str(stmt, 21)
      let session_date = col_str(stmt, 22)
      let session_title = col_str(stmt, 23)
      let my_role = if user.userid == mgr_id { "manager" } else { "member" }
      let (partner_id, partner_name) = if user.userid == mgr_id {
        (mem_id, mem_name)
      } else {
        (mgr_id, mgr_name)
      }

      if status_filter != "" && status_filter != "all" && item.status != status_filter {
        continue
      }
      if scope_filter == "mine" && item.owner_id != user.userid {
        continue
      }
      if scope_filter == "partner" && item.owner_id == user.userid {
        continue
      }
      if scope_filter == "rolled" && item.rollover_count <= 0 {
        continue
      }
      if scope_filter == "overdue" {
        let today = today_date_str()
        if item.status != "open" || item.due_date == "" || item.due_date >= today {
          continue
        }
      }
      if kw != "" {
        let hay = "\{item.title} \{item.owner_name} \{partner_name} \{session_title}".to_lower()
        if !hay.contains(kw) {
          continue
        }
      }
      out.push({
        item,
        partner_id,
        partner_name,
        my_role,
        session_date,
        session_title,
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "List my actions failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// STRICT AUTHOR-ONLY private note lookup: always filtered by author_id == userid.
fn Store::get_my_private_note_raw(
  self : Store,
  session_id : String,
  userid : Int32,
) -> PrivateNote? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, session_id, pair_id, author_id, content, updated_at FROM private_notes WHERE session_id = ? AND author_id = ?",
  )
  bind_str(stmt, 1, session_id)
  bind_int(stmt, 2, userid)
  let mut found : PrivateNote? = None
  try {
    if stmt.step() {
      found = Some({
        id: col_str(stmt, 0),
        session_id: col_str(stmt, 1),
        pair_id: col_str(stmt, 2),
        author_id: col_int(stmt, 3),
        content: col_str(stmt, 4),
        updated_at: col_str(stmt, 5),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Query private note failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::get_my_private_note(
  self : Store,
  session_id : String,
  user : AuthUser,
) -> PrivateNote? raise @plugin_kit.ApiFail {
  let _ = self.get_session_for_user(session_id, user)
  self.get_my_private_note_raw(session_id, user.userid)
}

///|
pub fn Store::upsert_my_private_note(
  self : Store,
  session_id : String,
  content : String,
  user : AuthUser,
) -> PrivateNote raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  let now = @plugin_kit.now_iso()
  let id = match self.get_my_private_note_raw(session.id, user.userid) {
    Some(existing) => existing.id
    None => next_id("pnote")
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO private_notes (id, session_id, pair_id, author_id, content, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(session_id, author_id) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, session.id)
  bind_str(stmt, 3, pair.id)
  bind_int(stmt, 4, user.userid)
  bind_str(stmt, 5, content)
  bind_str(stmt, 6, now)
  step_and_finalize(stmt)
  {
    id,
    session_id: session.id,
    pair_id: pair.id,
    author_id: user.userid,
    content,
    updated_at: now,
  }
}

///|
pub fn Store::list_pulses_raw(
  self : Store,
  session_id : String,
) -> Array[PulseCheckin] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, session_id, pair_id, user_id, user_name, user_role, mood_score, workload_level, comment, updated_at FROM pulse_checkins WHERE session_id = ? ORDER BY updated_at DESC",
  )
  bind_str(stmt, 1, session_id)
  let out : Array[PulseCheckin] = []
  try {
    while stmt.step() {
      out.push(row_to_pulse(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("List pulses failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::upsert_pulse_checkin(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> PulseCheckin raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  let mood_score = clamp_mood(json_int(body, "moodScore", 4))
  let workload_level = normalize_workload(
    json_str(body, "workloadLevel", "balanced"),
  )
  let comment = json_str(body, "comment", "").trim().to_owned()
  let role = role_in_pair(pair, user.userid)
  let now = @plugin_kit.now_iso()
  let id = next_id("pls")

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO pulse_checkins (id, session_id, pair_id, user_id, user_name, user_role, mood_score, workload_level, comment, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(session_id, user_id) DO UPDATE SET user_name = excluded.user_name, mood_score = excluded.mood_score, workload_level = excluded.workload_level, comment = excluded.comment, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, session.id)
  bind_str(stmt, 3, pair.id)
  bind_int(stmt, 4, user.userid)
  bind_str(stmt, 5, user.nickname)
  bind_str(stmt, 6, role)
  bind_int(stmt, 7, mood_score)
  bind_str(stmt, 8, workload_level)
  bind_str(stmt, 9, comment)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)

  let pulses = self.list_pulses_raw(session.id)
  for p in pulses {
    if p.user_id == user.userid {
      return p
    }
  }
  {
    id,
    session_id: session.id,
    pair_id: pair.id,
    user_id: user.userid,
    user_name: user.nickname,
    user_role: role,
    mood_score,
    workload_level,
    comment,
    updated_at: now,
  }
}

///|
pub fn Store::get_pulse_trend_for_pair(
  self : Store,
  pair_id : String,
  user : AuthUser,
) -> Array[PulseTrendPoint] raise @plugin_kit.ApiFail {
  let pair = self.get_pair_for_user(pair_id, user)
  let (partner_id, _) = partner_in_pair(pair, user.userid)

  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, pair_id, session_date, title, status, template_id, summary, checkin_summary, reminded_at, completed_at, created_by, created_at, updated_at FROM sessions WHERE pair_id = ? ORDER BY session_date ASC, created_at ASC",
  )
  bind_str(stmt, 1, pair_id)
  let sessions : Array[SessionRecord] = []
  try {
    while stmt.step() {
      sessions.push(row_to_session(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Query sessions for pulse failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }

  let out : Array[PulseTrendPoint] = []
  for s in sessions {
    let pulses = self.list_pulses_raw(s.id)
    let mut my_mood : Int32? = None
    let mut my_workload = ""
    let mut partner_mood : Int32? = None
    let mut partner_workload = ""
    let mut sum = 0.0
    let mut cnt = 0
    for p in pulses {
      sum = sum + p.mood_score.to_double()
      cnt = cnt + 1
      if p.user_id == user.userid {
        my_mood = Some(p.mood_score)
        my_workload = p.workload_level
      } else if p.user_id == partner_id {
        partner_mood = Some(p.mood_score)
        partner_workload = p.workload_level
      }
    }
    let avg = if cnt > 0 {
      Some(round_one_decimal(sum / cnt.to_double()))
    } else {
      None
    }
    out.push({
      session_id: s.id,
      session_date: s.session_date,
      session_title: s.title,
      my_mood_score: my_mood,
      my_workload_level: my_workload,
      partner_mood_score: partner_mood,
      partner_workload_level: partner_workload,
      avg_mood_score: avg,
    })
  }
  out
}

///|
pub fn Store::list_growth_records_for_pair(
  self : Store,
  pair_id : String,
  user : AuthUser,
  category_filter~ : String = "all",
) -> Array[GrowthRecord] raise @plugin_kit.ApiFail {
  let _ = self.get_pair_for_user(pair_id, user)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, pair_id, session_id, record_date, category, title, description, author_id, author_name, created_at, updated_at FROM growth_records WHERE pair_id = ? ORDER BY record_date DESC, created_at DESC",
  )
  bind_str(stmt, 1, pair_id)
  let out : Array[GrowthRecord] = []
  try {
    while stmt.step() {
      let rec = row_to_growth(stmt)
      if category_filter != "" &&
        category_filter != "all" &&
        rec.category != category_filter {
        continue
      }
      out.push(rec)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "List growth records failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
fn Store::get_growth_raw(
  self : Store,
  record_id : String,
) -> GrowthRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, pair_id, session_id, record_date, category, title, description, author_id, author_name, created_at, updated_at FROM growth_records WHERE id = ?",
  )
  bind_str(stmt, 1, record_id)
  let mut found : GrowthRecord? = None
  try {
    if stmt.step() {
      found = Some(row_to_growth(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Query growth failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(r) => r
    None => raise @plugin_kit.NotFound("成长记录不存在")
  }
}

///|
pub fn Store::create_growth_record(
  self : Store,
  pair_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> GrowthRecord raise @plugin_kit.ApiFail {
  let pair = self.get_pair_for_user(pair_id, user)
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("INVALID_TITLE", "请填写成长记录标题")
  }
  let category = normalize_growth_category(json_str(body, "category", "milestone"))
  let record_date = {
    let d = json_str(body, "recordDate", "").trim().to_owned()
    if d == "" { today_date_str() } else { d }
  }
  let description = json_str(body, "description", "").trim().to_owned()
  let session_id = json_str(body, "sessionId", "").trim().to_owned()
  let id = next_id("grw")
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO growth_records (id, pair_id, session_id, record_date, category, title, description, author_id, author_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, pair.id)
  bind_str(stmt, 3, session_id)
  bind_str(stmt, 4, record_date)
  bind_str(stmt, 5, category)
  bind_str(stmt, 6, title)
  bind_str(stmt, 7, description)
  bind_int(stmt, 8, user.userid)
  bind_str(stmt, 9, user.nickname)
  bind_str(stmt, 10, now)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)

  self.get_growth_raw(id)
}

///|
pub fn Store::update_growth_record(
  self : Store,
  record_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> GrowthRecord raise @plugin_kit.ApiFail {
  let existing = self.get_growth_raw(record_id)
  let _ = self.get_pair_for_user(existing.pair_id, user)
  let title = match json_opt_str(body, "title") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.title
  }
  let category = match json_opt_str(body, "category") {
    Some(s) => normalize_growth_category(s)
    None => existing.category
  }
  let record_date = match json_opt_str(body, "recordDate") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.record_date
  }
  let description = match json_opt_str(body, "description") {
    Some(s) => s.trim().to_owned()
    None => existing.description
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE growth_records SET record_date = ?, category = ?, title = ?, description = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(stmt, 1, record_date)
  bind_str(stmt, 2, category)
  bind_str(stmt, 3, title)
  bind_str(stmt, 4, description)
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, record_id)
  step_and_finalize(stmt)
  self.get_growth_raw(record_id)
}

///|
pub fn Store::delete_growth_record(
  self : Store,
  record_id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = self.get_growth_raw(record_id)
  let _ = self.get_pair_for_user(existing.pair_id, user)
  let stmt = prepare_stmt(self.conn, "DELETE FROM growth_records WHERE id = ?")
  bind_str(stmt, 1, record_id)
  step_and_finalize(stmt)
}

///|
pub fn Store::get_session_detail_payload(
  self : Store,
  session_id : String,
  user : AuthUser,
) -> (
  PairSummary,
  SessionRecord,
  Array[AgendaItem],
  Array[ActionItem],
  Array[PulseCheckin],
  PrivateNote?,
) raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  let summary = self.build_pair_summary(pair, user)
  let agendas = self.list_agendas_raw(session.id)
  let actions = self.list_actions_raw(session.id)
  let pulses = self.list_pulses_raw(session.id)
  // STRICT: Only fetch the current user's own private note; NEVER return the counterpart's note!
  let my_private_note = self.get_my_private_note_raw(session.id, user.userid)
  (summary, session, agendas, actions, pulses, my_private_note)
}

///|
pub fn Store::get_dashboard_kpi(
  self : Store,
  user : AuthUser,
) -> DashboardKpi raise @plugin_kit.ApiFail {
  let pairs = self.list_pairs_for_user(user)
  let mut active_pair_count = 0
  let mut as_manager_count = 0
  let mut as_member_count = 0
  let mut open_action_count = 0
  let mut rolled_action_count = 0
  let mut total_growth_count = 0
  let mut mood_sum = 0.0
  let mut mood_cnt = 0

  for p in pairs {
    if p.pair.status == "active" {
      active_pair_count = active_pair_count + 1
      if p.my_role == "manager" {
        as_manager_count = as_manager_count + 1
      } else {
        as_member_count = as_member_count + 1
      }
    }
    open_action_count = open_action_count + p.open_action_count
    rolled_action_count = rolled_action_count + p.rolled_action_count
    total_growth_count = total_growth_count + p.growth_count
    if p.latest_mood_score is Some(m) {
      mood_sum = mood_sum + m.to_double()
      mood_cnt = mood_cnt + 1
    }
  }

  let my_actions = self.list_my_actions(user, status_filter="open", scope_filter="mine")
  let my_open_action_count = my_actions.length()

  let u_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM sessions s JOIN pairs p ON p.id = s.pair_id WHERE (p.manager_id = ? OR p.member_id = ?) AND s.status IN ('scheduled', 'in_progress')",
  )
  bind_int(u_stmt, 1, user.userid)
  bind_int(u_stmt, 2, user.userid)
  let mut upcoming_session_count = 0
  try {
    if u_stmt.step() {
      upcoming_session_count = col_int(u_stmt, 0)
    }
  } catch {
    _ => ()
  }
  u_stmt.finalize() catch { _ => () }

  let avg_mood_score = if mood_cnt > 0 {
    Some(round_one_decimal(mood_sum / mood_cnt.to_double()))
  } else {
    None
  }

  {
    active_pair_count,
    as_manager_count,
    as_member_count,
    open_action_count,
    my_open_action_count,
    rolled_action_count,
    upcoming_session_count,
    avg_mood_score,
    total_growth_count,
  }
}

///|
/// Per-user first-visit sample data seeding (controlled by ONE_ON_ONE_SKIP_SEED).
/// Strictly scoped to current user: creates 2 personal pairs (1 as manager, 1 as member)
/// with historical sessions, auto-rolled-over action items, pulse trend, growth timeline,
/// and isolated private notes.
pub fn Store::ensure_user_seeded(
  self : Store,
  user : AuthUser,
  skip_seed : Bool,
) -> Unit raise @plugin_kit.ApiFail {
  if skip_seed || user.userid <= 0 {
    return
  }
  // Check seed marker
  let m_stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM user_seed_markers WHERE userid = ?",
  )
  bind_int(m_stmt, 1, user.userid)
  let mut already_seeded = false
  try {
    if m_stmt.step() {
      already_seeded = true
    }
  } catch {
    _ => ()
  }
  m_stmt.finalize() catch { _ => () }
  if already_seeded {
    self.ensure_upgrade_backfill(user, skip_seed)
    return
  }

  // Check if user already has any pairs
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM pairs WHERE manager_id = ? OR member_id = ?",
  )
  bind_int(c_stmt, 1, user.userid)
  bind_int(c_stmt, 2, user.userid)
  let mut existing_count = 0
  try {
    if c_stmt.step() {
      existing_count = col_int(c_stmt, 0)
    }
  } catch {
    _ => ()
  }
  c_stmt.finalize() catch { _ => () }

  let now = @plugin_kit.now_iso()
  let mark = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO user_seed_markers (userid, seeded_at) VALUES (?, ?)",
  )
  bind_int(mark, 1, user.userid)
  bind_str(mark, 2, now)
  step_and_finalize(mark)

  if existing_count > 0 {
    return
  }

  let now_ms = @plugin_kit.now_ms()
  let d_today = shift_date_days(now_ms, 0L)
  let d_minus_7 = shift_date_days(now_ms, -7L)
  let d_minus_14 = shift_date_days(now_ms, -14L)
  let d_minus_21 = shift_date_days(now_ms, -21L)
  let d_minus_28 = shift_date_days(now_ms, -28L)
  let d_plus_4 = shift_date_days(now_ms, 4L)
  let d_plus_7 = shift_date_days(now_ms, 7L)
  let d_plus_10 = shift_date_days(now_ms, 10L)

  let member_demo_id : Int32 = if user.userid == 900101 { 900103 } else { 900101 }
  let member_demo_name = "林致远"
  let manager_demo_id : Int32 = if user.userid == 900102 { 900104 } else { 900102 }
  let manager_demo_name = "周明轩"

  // ========== Pair 1: Current user as Manager, 林致远 as Member ==========
  let p1_id = next_id("pair")
  let p1_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO pairs (id, manager_id, manager_name, member_id, member_name, cadence, preferred_weekday, preferred_time, default_template_id, status, next_session_date, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'weekly', 3, '15:00', 'tpl_weekly_sync', 'active', ?, ?, ?, ?, ?)",
  )
  bind_str(p1_stmt, 1, p1_id)
  bind_int(p1_stmt, 2, user.userid)
  bind_str(p1_stmt, 3, user.nickname)
  bind_int(p1_stmt, 4, member_demo_id)
  bind_str(p1_stmt, 5, member_demo_name)
  bind_str(p1_stmt, 6, d_plus_7)
  bind_str(p1_stmt, 7, "聚焦核心架构稳定性、跨团队交付协同与技术影响力提升。")
  bind_int(p1_stmt, 8, user.userid)
  bind_str(p1_stmt, 9, now)
  bind_str(p1_stmt, 10, now)
  step_and_finalize(p1_stmt)

  // Historical sessions for Pair 1 (3 completed + 1 current in_progress)
  let p1_s1 = next_id("ses")
  let p1_s2 = next_id("ses")
  let p1_s3 = next_id("ses")
  let p1_s4 = next_id("ses")

  let insert_ses = fn(
    sid : String,
    pid : String,
    sdate : String,
    stitle : String,
    sstatus : String,
    tpl_id : String,
    summary : String,
    completed : String,
  ) raise @plugin_kit.ApiFail {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO sessions (id, pair_id, session_date, title, status, template_id, summary, reminded_at, completed_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)",
    )
    bind_str(st, 1, sid)
    bind_str(st, 2, pid)
    bind_str(st, 3, sdate)
    bind_str(st, 4, stitle)
    bind_str(st, 5, sstatus)
    bind_str(st, 6, tpl_id)
    bind_str(st, 7, summary)
    bind_str(st, 8, completed)
    bind_int(st, 9, user.userid)
    bind_str(st, 10, now)
    bind_str(st, 11, now)
    step_and_finalize(st)
  }

  insert_ses(
    p1_s1,
    p1_id,
    d_minus_21,
    "Q4 架构重构启动同步",
    "completed",
    "tpl_weekly_sync",
    "对齐了核心网关拆分方案，确认先行试点认证模块并安排两位同学结对评审。",
    now,
  )
  insert_ses(
    p1_s2,
    p1_id,
    d_minus_14,
    "网关试点压测与排期对齐",
    "completed",
    "tpl_weekly_sync",
    "压测 P99 延迟下降 34%，讨论了近期值班负担偏重问题，决定引入自动告警收敛。",
    now,
  )
  insert_ses(
    p1_s3,
    p1_id,
    d_minus_7,
    "发布前风险排查与能力复盘",
    "completed",
    "tpl_weekly_sync",
    "灰度发布平稳通过；仍有 2 项遗留行动项（告警降噪文档与新人导师排班）滚入下周继续跟进。",
    now,
  )
  insert_ses(
    p1_s4,
    p1_id,
    d_today,
    "本周一对一例会",
    "in_progress",
    "tpl_weekly_sync",
    "重点回顾灰度放量后的监控指标、消化滚入行动项并规划下月技术分享主题。",
    "",
  )

  let insert_pulse = fn(
    sid : String,
    pid : String,
    uid : Int32,
    uname : String,
    urole : String,
    mood : Int32,
    wl : String,
    cmt : String,
  ) raise @plugin_kit.ApiFail {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO pulse_checkins (id, session_id, pair_id, user_id, user_name, user_role, mood_score, workload_level, comment, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(st, 1, next_id("pls"))
    bind_str(st, 2, sid)
    bind_str(st, 3, pid)
    bind_int(st, 4, uid)
    bind_str(st, 5, uname)
    bind_str(st, 6, urole)
    bind_int(st, 7, mood)
    bind_str(st, 8, wl)
    bind_str(st, 9, cmt)
    bind_str(st, 10, now)
    step_and_finalize(st)
  }

  // 4-point mood & workload trend on Pair 1
  insert_pulse(p1_s1, p1_id, member_demo_id, member_demo_name, "member", 3, "heavy", "重构方案评审密集，需要更多深度编码时间")
  insert_pulse(p1_s1, p1_id, user.userid, user.nickname, "manager", 4, "balanced", "目标拆解清晰")
  insert_pulse(p1_s2, p1_id, member_demo_id, member_demo_name, "member", 3, "overloaded", "夜间告警打断较多，期待降噪方案落地")
  insert_pulse(p1_s2, p1_id, user.userid, user.nickname, "manager", 4, "heavy", "需尽快分摊值班压力")
  insert_pulse(p1_s3, p1_id, member_demo_id, member_demo_name, "member", 4, "balanced", "告警收敛生效后节奏明显好转")
  insert_pulse(p1_s3, p1_id, user.userid, user.nickname, "manager", 4, "balanced", "灰度交付质量超出预期")
  insert_pulse(p1_s4, p1_id, member_demo_id, member_demo_name, "member", 5, "balanced", "全量切换顺利，状态很充沛")
  insert_pulse(p1_s4, p1_id, user.userid, user.nickname, "manager", 5, "balanced", "团队协作顺畅")

  // Collaborative agendas on Pair 1 current session (p1_s4)
  let insert_agenda = fn(
    sid : String,
    pid : String,
    atitle : String,
    anotes : String,
    disc : Bool,
    aid : Int32,
    aname : String,
    arole : String,
    ord : Int32,
  ) raise @plugin_kit.ApiFail {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO agenda_items (id, session_id, pair_id, title, notes, discussed, author_id, author_name, author_role, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(st, 1, next_id("agd"))
    bind_str(st, 2, sid)
    bind_str(st, 3, pid)
    bind_str(st, 4, atitle)
    bind_str(st, 5, anotes)
    bind_int(st, 6, if disc { 1 } else { 0 })
    bind_int(st, 7, aid)
    bind_str(st, 8, aname)
    bind_str(st, 9, arole)
    bind_int(st, 10, ord)
    bind_str(st, 11, now)
    bind_str(st, 12, now)
    step_and_finalize(st)
  }

  insert_agenda(
    p1_s4,
    p1_id,
    "网关全量上线后的稳定性观察与错误率复盘",
    "连续 72 小时零 P1/P2 告警，CPU 利用率下降 22%，建议整理一页纸复盘同步给研发大群。",
    true,
    member_demo_id,
    member_demo_name,
    "member",
    0,
  )
  insert_agenda(
    p1_s4,
    p1_id,
    "告警降噪规则文档化与跨小组推广排期",
    "已完成核心 12 条高噪规则收敛，待补充运维手册后交由基础设施组复用。",
    false,
    user.userid,
    user.nickname,
    "manager",
    1,
  )
  insert_agenda(
    p1_s4,
    p1_id,
    "下季度希望主导分布式缓存升级专项",
    "希望从需求评审阶段就深度参与，提升系统架构设计主导经验。",
    false,
    member_demo_id,
    member_demo_name,
    "member",
    2,
  )
  insert_agenda(
    p1_s4,
    p1_id,
    "新入职同事结对辅导节奏确认",
    "每周安排两次 30 分钟代码走查，避免影响主线开发专注度。",
    true,
    user.userid,
    user.nickname,
    "manager",
    3,
  )

  // Agendas for prior session p1_s3
  insert_agenda(
    p1_s3,
    p1_id,
    "灰度发布检查清单复核",
    "所有回滚开关已演练通过。",
    true,
    member_demo_id,
    member_demo_name,
    "member",
    0,
  )

  // Action items: prior session has 2 rolled-forward items + 1 done item; current session has 2 rolled-over + 2 fresh (1 task-converted)
  let insert_action = fn(
    sid : String,
    pid : String,
    atitle : String,
    oid : Int32,
    oname : String,
    due : String,
    st_val : String,
    from_sid : String,
    from_date : String,
    rcnt : Int32,
    to_sid : String,
    conv : Bool,
    ttitle : String,
  ) raise @plugin_kit.ApiFail {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO action_items (id, session_id, pair_id, title, owner_id, owner_name, due_date, status, rolled_from_session_id, rolled_from_date, rollover_count, rolled_to_session_id, task_converted, task_title, task_converted_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(st, 1, next_id("act"))
    bind_str(st, 2, sid)
    bind_str(st, 3, pid)
    bind_str(st, 4, atitle)
    bind_int(st, 5, oid)
    bind_str(st, 6, oname)
    bind_str(st, 7, due)
    bind_str(st, 8, st_val)
    bind_str(st, 9, from_sid)
    bind_str(st, 10, from_date)
    bind_int(st, 11, rcnt)
    bind_str(st, 12, to_sid)
    bind_int(st, 13, if conv { 1 } else { 0 })
    bind_str(st, 14, ttitle)
    bind_str(st, 15, if conv { now } else { "" })
    bind_int(st, 16, user.userid)
    bind_str(st, 17, now)
    bind_str(st, 18, now)
    step_and_finalize(st)
  }

  // Historical items on p1_s3 (marked rolled_to p1_s4)
  insert_action(
    p1_s3, p1_id, "输出告警降噪配置指南并同步运维组",
    member_demo_id, member_demo_name, d_plus_4, "open",
    p1_s2, d_minus_14, 1, p1_s4, false, "",
  )
  insert_action(
    p1_s3, p1_id, "协调下月缓存升级专项的跨组评审资源",
    user.userid, user.nickname, d_plus_7, "open",
    "", "", 0, p1_s4, false, "",
  )
  insert_action(
    p1_s3, p1_id, "完成核心网关灰度回滚演练记录",
    member_demo_id, member_demo_name, d_minus_7, "done",
    "", "", 0, "", false, "",
  )

  // Current session p1_s4 items (2 rolled-over + 1 converted to task + 1 fresh)
  insert_action(
    p1_s4, p1_id, "输出告警降噪配置指南并同步运维组",
    member_demo_id, member_demo_name, d_plus_4, "open",
    p1_s3, d_minus_14, 2, "", false, "",
  )
  insert_action(
    p1_s4, p1_id, "协调下月缓存升级专项的跨组评审资源",
    user.userid, user.nickname, d_plus_7, "open",
    p1_s3, d_minus_7, 1, "", false, "",
  )
  insert_action(
    p1_s4, p1_id, "编写核心网关性能优化技术分享幻灯片",
    member_demo_id, member_demo_name, d_plus_10, "open",
    "", "", 0, "", true, "编写核心网关性能优化技术分享幻灯片",
  )
  insert_action(
    p1_s4, p1_id, "安排新成员前两周代码评审结对排期",
    user.userid, user.nickname, d_plus_4, "done",
    "", "", 0, "", false, "",
  )

  // Private notes on p1_s4: BOTH current user's note AND counterpart's note in DB
  // (API strictly returns ONLY current user's note!)
  let insert_pnote = fn(
    sid : String,
    pid : String,
    aid : Int32,
    content : String,
  ) raise @plugin_kit.ApiFail {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO private_notes (id, session_id, pair_id, author_id, content, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    bind_str(st, 1, next_id("pnote"))
    bind_str(st, 2, sid)
    bind_str(st, 3, pid)
    bind_int(st, 4, aid)
    bind_str(st, 5, content)
    bind_str(st, 6, now)
    step_and_finalize(st)
  }

  insert_pnote(
    p1_s4,
    p1_id,
    user.userid,
    "个人备忘：致远近期在架构落地与跨组沟通上进步显著，下季度绩效校准时可重点提名晋升候选，同时注意帮他挡住非核心临时需求。",
  )
  insert_pnote(
    p1_s4,
    p1_id,
    member_demo_id,
    "CONFIDENTIAL_PARTNER_NOTE_MUST_NEVER_LEAK",
  )

  // Growth timeline for Pair 1
  let insert_growth = fn(
    pid : String,
    sid : String,
    rdate : String,
    cat : String,
    gtitle : String,
    gdesc : String,
    aid : Int32,
    aname : String,
  ) raise @plugin_kit.ApiFail {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO growth_records (id, pair_id, session_id, record_date, category, title, description, author_id, author_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(st, 1, next_id("grw"))
    bind_str(st, 2, pid)
    bind_str(st, 3, sid)
    bind_str(st, 4, rdate)
    bind_str(st, 5, cat)
    bind_str(st, 6, gtitle)
    bind_str(st, 7, gdesc)
    bind_int(st, 8, aid)
    bind_str(st, 9, aname)
    bind_str(st, 10, now)
    bind_str(st, 11, now)
    step_and_finalize(st)
  }

  insert_growth(
    p1_id, p1_s4, d_today, "milestone",
    "核心网关架构平稳完成全量切换",
    "主导完成认证与路由双模块解耦，线上 P99 延迟降低 34%，零回滚零事故上线。",
    user.userid, user.nickname,
  )
  insert_growth(
    p1_id, p1_s3, d_minus_7, "recognition",
    "获基础架构组书面表扬：告警收敛方案可复用",
    "将高频误报压缩 68%，不仅显著减轻本组值班压力，还沉淀为跨团队标准模板。",
    user.userid, user.nickname,
  )
  insert_growth(
    p1_id, p1_s2, d_minus_14, "skill",
    "系统容量规划与压测建模专项提升",
    "制定了完整的峰值流量压测基线，能独立识别连接池瓶颈并提出量化扩容方案。",
    member_demo_id, member_demo_name,
  )
  insert_growth(
    p1_id, p1_s1, d_minus_21, "career",
    "明确未来 6 个月向资深架构师方向演进",
    "聚焦跨模块架构主导权、新人导师制与季度公开技术分享三个发力点。",
    user.userid, user.nickname,
  )

  // ========== Pair 2: 周明轩 as Manager, Current user as Member ==========
  let p2_id = next_id("pair")
  let p2_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO pairs (id, manager_id, manager_name, member_id, member_name, cadence, preferred_weekday, preferred_time, default_template_id, status, next_session_date, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'biweekly', 5, '10:30', 'tpl_monthly_career', 'active', ?, ?, ?, ?, ?)",
  )
  bind_str(p2_stmt, 1, p2_id)
  bind_int(p2_stmt, 2, manager_demo_id)
  bind_str(p2_stmt, 3, manager_demo_name)
  bind_int(p2_stmt, 4, user.userid)
  bind_str(p2_stmt, 5, user.nickname)
  bind_str(p2_stmt, 6, d_plus_4)
  bind_str(p2_stmt, 7, "双周战略对齐、资源协调与个人职业发展交流。")
  bind_int(p2_stmt, 8, user.userid)
  bind_str(p2_stmt, 9, now)
  bind_str(p2_stmt, 10, now)
  step_and_finalize(p2_stmt)

  let p2_s1 = next_id("ses")
  let p2_s2 = next_id("ses")
  let p2_s3 = next_id("ses")

  insert_ses(
    p2_s1, p2_id, d_minus_28, "月度目标与资源对齐",
    "completed", "tpl_monthly_career",
    "确认了本季度核心交付节奏与跨部门协作接口人。", now,
  )
  insert_ses(
    p2_s2, p2_id, d_minus_14, "双周进展与风险同步",
    "completed", "tpl_monthly_career",
    "复盘了阶段性关键指标，明确下阶段研发效能度量方案需在下次会上定稿。", now,
  )
  insert_ses(
    p2_s3, p2_id, d_plus_4, "下周双周 1-on-1 预约",
    "scheduled", "tpl_monthly_career",
    "准备讨论年度规划草案与团队梯队培养计划。", "",
  )

  insert_pulse(p2_s1, p2_id, user.userid, user.nickname, "member", 4, "balanced", "整体节奏稳健")
  insert_pulse(p2_s2, p2_id, user.userid, user.nickname, "member", 4, "heavy", "季度收官冲刺期事务较满")
  insert_pulse(p2_s2, p2_id, manager_demo_id, manager_demo_name, "manager", 4, "balanced", "重点交付进展扎实")

  insert_agenda(
    p2_s3, p2_id, "下一季度关键路线图与人力缺口评估",
    "提前整理好各模块优先级排序，便于会上直接拍板。", false,
    user.userid, user.nickname, "member", 0,
  )
  insert_agenda(
    p2_s3, p2_id, "个人中长期发展方向与跨领域轮岗机会探讨",
    "", false,
    manager_demo_id, manager_demo_name, "manager", 1,
  )

  insert_action(
    p2_s2, p2_id, "提交研发效能关键指标基线草案",
    user.userid, user.nickname, d_plus_4, "open",
    "", "", 0, p2_s3, false, "",
  )
  insert_action(
    p2_s3, p2_id, "提交研发效能关键指标基线草案",
    user.userid, user.nickname, d_plus_4, "open",
    p2_s2, d_minus_14, 1, "", false, "",
  )

  insert_pnote(
    p2_s3,
    p2_id,
    user.userid,
    "会前自我提醒：重点反馈目前跨部门需求变更频繁的问题，建议建立每周需求冻结窗口。",
  )

  insert_growth(
    p2_id, p2_s2, d_minus_14, "review",
    "阶段复盘：团队交付准时率提升至 94%",
    "通过优化需求前置评审机制，迭代内返工率下降近三成。",
    manager_demo_id, manager_demo_name,
  )
  insert_growth(
    p2_id, p2_s1, d_minus_28, "career",
    "确立年度技术管理双轨成长目标",
    "平衡深度技术架构把关与团队人才梯队建设两项核心职责。",
    user.userid, user.nickname,
  )

  // Also backfill v2 features (realistic pre-meeting check-in + at-risk direct report sample)
  self.ensure_upgrade_backfill(user, skip_seed)
}

///|
pub fn Store::get_my_action_counts(
  self : Store,
  user : AuthUser,
  status_filter~ : String = "all",
) -> ActionFilterCounts raise @plugin_kit.ApiFail {
  let all_items = self.list_my_actions(
    user,
    status_filter=status_filter,
    scope_filter="all",
    keyword="",
  )
  let today = today_date_str()
  let mut all = 0
  let mut mine = 0
  let mut partner = 0
  let mut rolled = 0
  let mut overdue = 0
  for ctx in all_items {
    all = all + 1
    if ctx.item.owner_id == user.userid {
      mine = mine + 1
    } else {
      partner = partner + 1
    }
    if ctx.item.rollover_count > 0 {
      rolled = rolled + 1
    }
    if ctx.item.status == "open" &&
      ctx.item.due_date != "" &&
      ctx.item.due_date < today {
      overdue = overdue + 1
    }
  }
  { all, mine, partner, rolled, overdue }
}

///|
fn row_to_checkin(stmt : @sqlite3.Statement) -> SessionCheckin {
  let qs = decode_raw_string_array_json(col_str(stmt, 3))
  let resolved_qs = if qs.length() == 0 {
    default_checkin_questions()
  } else {
    qs
  }
  let ans = decode_raw_string_array_json(col_str(stmt, 4))
  let padded_ans : Array[String] = []
  for i in 0..<resolved_qs.length() {
    if i < ans.length() {
      padded_ans.push(ans[i])
    } else {
      padded_ans.push("")
    }
  }
  {
    id: col_str(stmt, 0),
    session_id: col_str(stmt, 1),
    pair_id: col_str(stmt, 2),
    questions: resolved_qs,
    answers: padded_ans,
    responder_id: col_int(stmt, 5),
    responder_name: col_str(stmt, 6),
    submitted_at: col_str(stmt, 7),
    synced_agenda_ids: decode_string_array_json(col_str(stmt, 8)),
    reminded_at: col_str(stmt, 9),
    updated_at: col_str(stmt, 10),
  }
}

///|
pub fn Store::get_session_checkin_raw(
  self : Store,
  session_id : String,
  pair_id : String,
) -> SessionCheckin raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, session_id, pair_id, questions_json, answers_json, responder_id, responder_name, submitted_at, synced_agenda_ids_json, reminded_at, updated_at FROM session_checkins WHERE session_id = ?",
  )
  bind_str(stmt, 1, session_id)
  let mut found : SessionCheckin? = None
  try {
    if stmt.step() {
      found = Some(row_to_checkin(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Query session checkin failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(c) => c
    None => {
      let qs = default_checkin_questions()
      let ans : Array[String] = []
      for _ in 0..<qs.length() {
        ans.push("")
      }
      {
        id: "",
        session_id,
        pair_id,
        questions: qs,
        answers: ans,
        responder_id: 0,
        responder_name: "",
        submitted_at: "",
        synced_agenda_ids: [],
        reminded_at: "",
        updated_at: "",
      }
    }
  }
}

///|
pub fn Store::get_session_checkin_for_user(
  self : Store,
  session_id : String,
  user : AuthUser,
) -> SessionCheckin raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  self.get_session_checkin_raw(session.id, pair.id)
}

///|
pub fn Store::update_session_checkin_questions(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> SessionCheckin raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  if pair.manager_id != user.userid {
    raise @plugin_kit.Forbidden("仅配对主管可自定义会前收集问题")
  }
  let raw_qs = json_str_array(body, "questions")
  if raw_qs.length() == 0 {
    raise @plugin_kit.BadRequest("INVALID_QUESTIONS", "请至少配置 1 个会前收集问题")
  }
  let qs : Array[String] = []
  let max_q = if raw_qs.length() > 5 { 5 } else { raw_qs.length() }
  for i in 0..<max_q {
    qs.push(raw_qs[i])
  }
  let existing = self.get_session_checkin_raw(session.id, pair.id)
  let answers : Array[String] = []
  for i in 0..<qs.length() {
    if i < existing.answers.length() {
      answers.push(existing.answers[i])
    } else {
      answers.push("")
    }
  }
  let id = if existing.id != "" { existing.id } else { next_id("chk") }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO session_checkins (id, session_id, pair_id, questions_json, answers_json, responder_id, responder_name, submitted_at, synced_agenda_ids_json, reminded_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET questions_json = excluded.questions_json, answers_json = excluded.answers_json, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, session.id)
  bind_str(stmt, 3, pair.id)
  bind_str(stmt, 4, encode_string_array_json(qs))
  bind_str(stmt, 5, encode_string_array_json(answers))
  bind_int(stmt, 6, existing.responder_id)
  bind_str(stmt, 7, existing.responder_name)
  bind_str(stmt, 8, existing.submitted_at)
  bind_str(stmt, 9, encode_string_array_json(existing.synced_agenda_ids))
  bind_str(stmt, 10, existing.reminded_at)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)
  self.get_session_checkin_raw(session.id, pair.id)
}

///|
/// Submits pre-meeting async check-in answers and IDEMPOTENTLY syncs all non-empty answers
/// into collaborative agenda_items (keyed by source_key = "checkin:q{i}") and session summary.
pub fn Store::submit_session_checkin(
  self : Store,
  session_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> (SessionCheckin, Int32, Array[AgendaItem], SessionRecord) raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  let existing = self.get_session_checkin_raw(session.id, pair.id)

  let questions = match body.get("questions") {
    Some(Array(_)) if pair.manager_id == user.userid => {
      let arr = json_str_array(body, "questions")
      if arr.length() > 0 { arr } else { existing.questions }
    }
    _ => existing.questions
  }
  let raw_answers = json_raw_str_array(body, "answers")
  let answers : Array[String] = []
  let mut non_empty = 0
  for i in 0..<questions.length() {
    let val = if i < raw_answers.length() {
      raw_answers[i].trim().to_owned()
    } else {
      ""
    }
    if val != "" {
      non_empty = non_empty + 1
    }
    answers.push(val)
  }
  if non_empty == 0 {
    raise @plugin_kit.BadRequest("EMPTY_ANSWERS", "请至少填写一条会前收集回答")
  }

  let now = @plugin_kit.now_iso()
  let role = role_in_pair(pair, user.userid)
  let synced_ids : Array[String] = []

  // Idempotently upsert agenda items for each non-empty answer keyed by source_key = "checkin:q{i}"
  for i in 0..<questions.length() {
    let ans = answers[i]
    if ans == "" {
      continue
    }
    let skey = "checkin:q\{i}"
    let agenda_title = "【会前收集】\{questions[i]}"

    let f_stmt = prepare_stmt(
      self.conn,
      "SELECT id FROM agenda_items WHERE session_id = ? AND source_key = ? LIMIT 1",
    )
    bind_str(f_stmt, 1, session.id)
    bind_str(f_stmt, 2, skey)
    let mut existing_aid = ""
    try {
      if f_stmt.step() {
        existing_aid = col_str(f_stmt, 0)
      }
    } catch {
      _ => ()
    }
    f_stmt.finalize() catch { _ => () }

    if existing_aid != "" {
      let u_stmt = prepare_stmt(
        self.conn,
        "UPDATE agenda_items SET title = ?, notes = ?, updated_at = ? WHERE id = ?",
      )
      bind_str(u_stmt, 1, agenda_title)
      bind_str(u_stmt, 2, ans)
      bind_str(u_stmt, 3, now)
      bind_str(u_stmt, 4, existing_aid)
      step_and_finalize(u_stmt)
      synced_ids.push(existing_aid)
    } else {
      let aid = next_id("agd")
      let sort_order = self.count_int(
        "SELECT COUNT(*) FROM agenda_items WHERE session_id = ?",
        session.id,
      )
      let i_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO agenda_items (id, session_id, pair_id, title, notes, discussed, author_id, author_name, author_role, sort_order, source_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(i_stmt, 1, aid)
      bind_str(i_stmt, 2, session.id)
      bind_str(i_stmt, 3, pair.id)
      bind_str(i_stmt, 4, agenda_title)
      bind_str(i_stmt, 5, ans)
      bind_int(i_stmt, 6, user.userid)
      bind_str(i_stmt, 7, user.nickname)
      bind_str(i_stmt, 8, role)
      bind_int(i_stmt, 9, sort_order)
      bind_str(i_stmt, 10, skey)
      bind_str(i_stmt, 11, now)
      bind_str(i_stmt, 12, now)
      step_and_finalize(i_stmt)
      synced_ids.push(aid)
    }
  }

  // Idempotently update session checkin_summary & merge into session.summary
  let block = format_checkin_summary_block(questions, answers, user.nickname)
  let merged_summary = merge_checkin_into_summary(session.summary, block)
  let s_upd = prepare_stmt(
    self.conn,
    "UPDATE sessions SET summary = ?, checkin_summary = ?, updated_at = ? WHERE id = ?",
  )
  bind_str(s_upd, 1, merged_summary)
  bind_str(s_upd, 2, block)
  bind_str(s_upd, 3, now)
  bind_str(s_upd, 4, session.id)
  step_and_finalize(s_upd)

  // Save session_checkins row
  let id = if existing.id != "" { existing.id } else { next_id("chk") }
  let c_stmt = prepare_stmt(
    self.conn,
    "INSERT INTO session_checkins (id, session_id, pair_id, questions_json, answers_json, responder_id, responder_name, submitted_at, synced_agenda_ids_json, reminded_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET questions_json = excluded.questions_json, answers_json = excluded.answers_json, responder_id = excluded.responder_id, responder_name = excluded.responder_name, submitted_at = excluded.submitted_at, synced_agenda_ids_json = excluded.synced_agenda_ids_json, updated_at = excluded.updated_at",
  )
  bind_str(c_stmt, 1, id)
  bind_str(c_stmt, 2, session.id)
  bind_str(c_stmt, 3, pair.id)
  bind_str(c_stmt, 4, encode_string_array_json(questions))
  bind_str(c_stmt, 5, encode_string_array_json(answers))
  bind_int(c_stmt, 6, user.userid)
  bind_str(c_stmt, 7, user.nickname)
  bind_str(c_stmt, 8, now)
  bind_str(c_stmt, 9, encode_string_array_json(synced_ids))
  bind_str(c_stmt, 10, existing.reminded_at)
  bind_str(c_stmt, 11, now)
  step_and_finalize(c_stmt)

  let saved_checkin = self.get_session_checkin_raw(session.id, pair.id)
  let updated_agendas = self.list_agendas_raw(session.id)
  let updated_session = self.get_session_raw(session.id)
  (saved_checkin, synced_ids.length(), updated_agendas, updated_session)
}

///|
pub fn Store::mark_checkin_reminded(
  self : Store,
  session_id : String,
  user : AuthUser,
) -> SessionCheckin raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  let existing = self.get_session_checkin_raw(session.id, pair.id)
  let id = if existing.id != "" { existing.id } else { next_id("chk") }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO session_checkins (id, session_id, pair_id, questions_json, answers_json, responder_id, responder_name, submitted_at, synced_agenda_ids_json, reminded_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET reminded_at = excluded.reminded_at, updated_at = excluded.updated_at",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, session.id)
  bind_str(stmt, 3, pair.id)
  bind_str(stmt, 4, encode_string_array_json(existing.questions))
  bind_str(stmt, 5, encode_string_array_json(existing.answers))
  bind_int(stmt, 6, existing.responder_id)
  bind_str(stmt, 7, existing.responder_name)
  bind_str(stmt, 8, existing.submitted_at)
  bind_str(stmt, 9, encode_string_array_json(existing.synced_agenda_ids))
  bind_str(stmt, 10, now)
  bind_str(stmt, 11, now)
  step_and_finalize(stmt)
  self.get_session_checkin_raw(session.id, pair.id)
}

///|
/// Cross-session full-text search strictly scoped to pairs accessible by the current user.
/// Private notes are strictly filtered by author_id == user.userid (never leaks counterpart's notes).
pub fn Store::search_workspace(
  self : Store,
  user : AuthUser,
  query_raw : String,
  scope_raw~ : String = "all",
) -> SearchResultPayload raise @plugin_kit.ApiFail {
  let query = query_raw.trim().to_owned()
  let scope = normalize_search_scope(scope_raw)
  let empty_counts : SearchCounts = {
    all: 0,
    agenda: 0,
    action: 0,
    growth: 0,
    private_count: 0,
  }
  if query == "" {
    return { query: "", scope, total: 0, counts: empty_counts, results: [] }
  }
  let kw = query.to_lower()
  let agenda_hits : Array[SearchHit] = []
  let action_hits : Array[SearchHit] = []
  let growth_hits : Array[SearchHit] = []
  let private_hits : Array[SearchHit] = []

  // 1. Agenda items (strictly user's pairs)
  let ag_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  a.id, a.session_id, a.pair_id, a.title, a.notes, a.discussed,
      #|  s.session_date, s.title,
      #|  p.manager_id, p.manager_name, p.member_id, p.member_name
      #|FROM agenda_items a
      #|JOIN sessions s ON s.id = a.session_id
      #|JOIN pairs p ON p.id = a.pair_id
      #|WHERE p.manager_id = ? OR p.member_id = ?
      #|ORDER BY s.session_date DESC, a.updated_at DESC
    ),
  )
  bind_int(ag_stmt, 1, user.userid)
  bind_int(ag_stmt, 2, user.userid)
  try {
    while ag_stmt.step() {
      let id = col_str(ag_stmt, 0)
      let sid = col_str(ag_stmt, 1)
      let pid = col_str(ag_stmt, 2)
      let title = col_str(ag_stmt, 3)
      let notes = col_str(ag_stmt, 4)
      let discussed = col_int(ag_stmt, 5) != 0
      let sdate = col_str(ag_stmt, 6)
      let stitle = col_str(ag_stmt, 7)
      let mgr_id = col_int(ag_stmt, 8)
      let mgr_name = col_str(ag_stmt, 9)
      let mem_id = col_int(ag_stmt, 10)
      let mem_name = col_str(ag_stmt, 11)
      if title.to_lower().contains(kw) || notes.to_lower().contains(kw) {
        let my_role = if user.userid == mgr_id { "manager" } else { "member" }
        let (partner_id, partner_name) = if user.userid == mgr_id {
          (mem_id, mem_name)
        } else {
          (mgr_id, mgr_name)
        }
        let snippet_src = if notes.to_lower().contains(kw) {
          notes
        } else if notes != "" {
          notes
        } else {
          title
        }
        agenda_hits.push({
          id,
          scope: "agenda",
          sub_type: "agenda_item",
          pair_id: pid,
          partner_id,
          partner_name,
          my_role,
          session_id: sid,
          session_date: sdate,
          session_title: stitle,
          title,
          snippet: build_search_snippet(snippet_src, query),
          badge: if discussed { "discussed" } else { "agenda" },
          is_private: false,
        })
      }
    }
  } catch {
    e => {
      ag_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Search agendas failed: \{@debug.to_string(e)}")
    }
  }
  ag_stmt.finalize() catch { _ => () }

  // 1b. Session titles & summaries (grouped under agenda scope)
  let ses_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  s.id, s.pair_id, s.session_date, s.title, s.summary, s.status,
      #|  p.manager_id, p.manager_name, p.member_id, p.member_name
      #|FROM sessions s
      #|JOIN pairs p ON p.id = s.pair_id
      #|WHERE p.manager_id = ? OR p.member_id = ?
      #|ORDER BY s.session_date DESC, s.updated_at DESC
    ),
  )
  bind_int(ses_stmt, 1, user.userid)
  bind_int(ses_stmt, 2, user.userid)
  try {
    while ses_stmt.step() {
      let sid = col_str(ses_stmt, 0)
      let pid = col_str(ses_stmt, 1)
      let sdate = col_str(ses_stmt, 2)
      let stitle = col_str(ses_stmt, 3)
      let summary = col_str(ses_stmt, 4)
      let status = col_str(ses_stmt, 5)
      let mgr_id = col_int(ses_stmt, 6)
      let mgr_name = col_str(ses_stmt, 7)
      let mem_id = col_int(ses_stmt, 8)
      let mem_name = col_str(ses_stmt, 9)
      if stitle.to_lower().contains(kw) || summary.to_lower().contains(kw) {
        let my_role = if user.userid == mgr_id { "manager" } else { "member" }
        let (partner_id, partner_name) = if user.userid == mgr_id {
          (mem_id, mem_name)
        } else {
          (mgr_id, mgr_name)
        }
        let snippet_src = if summary.to_lower().contains(kw) {
          summary
        } else if summary != "" {
          summary
        } else {
          stitle
        }
        agenda_hits.push({
          id: "sum_\{sid}",
          scope: "agenda",
          sub_type: "session_summary",
          pair_id: pid,
          partner_id,
          partner_name,
          my_role,
          session_id: sid,
          session_date: sdate,
          session_title: stitle,
          title: stitle,
          snippet: build_search_snippet(snippet_src, query),
          badge: status,
          is_private: false,
        })
      }
    }
  } catch {
    e => {
      ses_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Search sessions failed: \{@debug.to_string(e)}",
      )
    }
  }
  ses_stmt.finalize() catch { _ => () }

  // 2. Action items (strictly user's pairs, active/latest copy)
  let act_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  a.id, a.session_id, a.pair_id, a.title, a.owner_name, a.due_date, a.status, a.rollover_count,
      #|  s.session_date, s.title,
      #|  p.manager_id, p.manager_name, p.member_id, p.member_name
      #|FROM action_items a
      #|JOIN sessions s ON s.id = a.session_id
      #|JOIN pairs p ON p.id = a.pair_id
      #|WHERE (p.manager_id = ? OR p.member_id = ?) AND a.rolled_to_session_id = ''
      #|ORDER BY s.session_date DESC, a.updated_at DESC
    ),
  )
  bind_int(act_stmt, 1, user.userid)
  bind_int(act_stmt, 2, user.userid)
  try {
    while act_stmt.step() {
      let id = col_str(act_stmt, 0)
      let sid = col_str(act_stmt, 1)
      let pid = col_str(act_stmt, 2)
      let title = col_str(act_stmt, 3)
      let owner_name = col_str(act_stmt, 4)
      let due_date = col_str(act_stmt, 5)
      let status = col_str(act_stmt, 6)
      let rcnt = col_int(act_stmt, 7)
      let sdate = col_str(act_stmt, 8)
      let stitle = col_str(act_stmt, 9)
      let mgr_id = col_int(act_stmt, 10)
      let mgr_name = col_str(act_stmt, 11)
      let mem_id = col_int(act_stmt, 12)
      let mem_name = col_str(act_stmt, 13)
      if title.to_lower().contains(kw) || owner_name.to_lower().contains(kw) {
        let my_role = if user.userid == mgr_id { "manager" } else { "member" }
        let (partner_id, partner_name) = if user.userid == mgr_id {
          (mem_id, mem_name)
        } else {
          (mgr_id, mgr_name)
        }
        let meta = if due_date != "" {
          "负责人：\{owner_name} · 截止：\{due_date}"
        } else {
          "负责人：\{owner_name}"
        }
        action_hits.push({
          id,
          scope: "action",
          sub_type: "action_item",
          pair_id: pid,
          partner_id,
          partner_name,
          my_role,
          session_id: sid,
          session_date: sdate,
          session_title: stitle,
          title,
          snippet: meta,
          badge: if rcnt > 0 && status == "open" { "rolled" } else { status },
          is_private: false,
        })
      }
    }
  } catch {
    e => {
      act_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Search actions failed: \{@debug.to_string(e)}")
    }
  }
  act_stmt.finalize() catch { _ => () }

  // 3. Growth records (strictly user's pairs)
  let grw_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  g.id, g.pair_id, g.session_id, g.record_date, g.category, g.title, g.description,
      #|  p.manager_id, p.manager_name, p.member_id, p.member_name
      #|FROM growth_records g
      #|JOIN pairs p ON p.id = g.pair_id
      #|WHERE p.manager_id = ? OR p.member_id = ?
      #|ORDER BY g.record_date DESC, g.updated_at DESC
    ),
  )
  bind_int(grw_stmt, 1, user.userid)
  bind_int(grw_stmt, 2, user.userid)
  try {
    while grw_stmt.step() {
      let id = col_str(grw_stmt, 0)
      let pid = col_str(grw_stmt, 1)
      let sid = col_str(grw_stmt, 2)
      let rdate = col_str(grw_stmt, 3)
      let cat = col_str(grw_stmt, 4)
      let title = col_str(grw_stmt, 5)
      let desc = col_str(grw_stmt, 6)
      let mgr_id = col_int(grw_stmt, 7)
      let mgr_name = col_str(grw_stmt, 8)
      let mem_id = col_int(grw_stmt, 9)
      let mem_name = col_str(grw_stmt, 10)
      if title.to_lower().contains(kw) || desc.to_lower().contains(kw) {
        let my_role = if user.userid == mgr_id { "manager" } else { "member" }
        let (partner_id, partner_name) = if user.userid == mgr_id {
          (mem_id, mem_name)
        } else {
          (mgr_id, mgr_name)
        }
        growth_hits.push({
          id,
          scope: "growth",
          sub_type: "growth_record",
          pair_id: pid,
          partner_id,
          partner_name,
          my_role,
          session_id: sid,
          session_date: rdate,
          session_title: "",
          title,
          snippet: build_search_snippet(
            if desc != "" { desc } else { title },
            query,
          ),
          badge: cat,
          is_private: false,
        })
      }
    }
  } catch {
    e => {
      grw_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("Search growth failed: \{@debug.to_string(e)}")
    }
  }
  grw_stmt.finalize() catch { _ => () }

  // 4. Private notes — STRICTLY author_id == user.userid AND user is pair participant
  let pn_stmt = prepare_stmt(
    self.conn,
    (
      #|SELECT
      #|  pn.id, pn.session_id, pn.pair_id, pn.content,
      #|  s.session_date, s.title,
      #|  p.manager_id, p.manager_name, p.member_id, p.member_name
      #|FROM private_notes pn
      #|JOIN sessions s ON s.id = pn.session_id
      #|JOIN pairs p ON p.id = pn.pair_id
      #|WHERE pn.author_id = ? AND (p.manager_id = ? OR p.member_id = ?)
      #|ORDER BY s.session_date DESC, pn.updated_at DESC
    ),
  )
  bind_int(pn_stmt, 1, user.userid)
  bind_int(pn_stmt, 2, user.userid)
  bind_int(pn_stmt, 3, user.userid)
  try {
    while pn_stmt.step() {
      let id = col_str(pn_stmt, 0)
      let sid = col_str(pn_stmt, 1)
      let pid = col_str(pn_stmt, 2)
      let content = col_str(pn_stmt, 3)
      let sdate = col_str(pn_stmt, 4)
      let stitle = col_str(pn_stmt, 5)
      let mgr_id = col_int(pn_stmt, 6)
      let mgr_name = col_str(pn_stmt, 7)
      let mem_id = col_int(pn_stmt, 8)
      let mem_name = col_str(pn_stmt, 9)
      if content.to_lower().contains(kw) {
        let my_role = if user.userid == mgr_id { "manager" } else { "member" }
        let (partner_id, partner_name) = if user.userid == mgr_id {
          (mem_id, mem_name)
        } else {
          (mgr_id, mgr_name)
        }
        private_hits.push({
          id,
          scope: "private",
          sub_type: "private_note",
          pair_id: pid,
          partner_id,
          partner_name,
          my_role,
          session_id: sid,
          session_date: sdate,
          session_title: stitle,
          title: stitle,
          snippet: build_search_snippet(content, query),
          badge: "private",
          is_private: true,
        })
      }
    }
  } catch {
    e => {
      pn_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Search private notes failed: \{@debug.to_string(e)}",
      )
    }
  }
  pn_stmt.finalize() catch { _ => () }

  let counts : SearchCounts = {
    all: agenda_hits.length() +
      action_hits.length() +
      growth_hits.length() +
      private_hits.length(),
    agenda: agenda_hits.length(),
    action: action_hits.length(),
    growth: growth_hits.length(),
    private_count: private_hits.length(),
  }

  let results : Array[SearchHit] = []
  if scope == "all" || scope == "agenda" {
    for h in agenda_hits {
      results.push(h)
    }
  }
  if scope == "all" || scope == "action" {
    for h in action_hits {
      results.push(h)
    }
  }
  if scope == "all" || scope == "growth" {
    for h in growth_hits {
      results.push(h)
    }
  }
  if scope == "all" || scope == "private" {
    for h in private_hits {
      results.push(h)
    }
  }

  // Sort by session_date DESC
  results.sort_by(fn(a, b) {
    if a.session_date > b.session_date {
      -1
    } else if a.session_date < b.session_date {
      1
    } else {
      0
    }
  })

  { query, scope, total: results.length(), counts, results }
}

///|
/// Manager Direct-Report Team Health Overview.
/// STRICT PRIVACY: ONLY aggregates pairs where pair.manager_id == user.userid AND status == 'active'.
/// NEVER exposes other managers' teams (even for system admins) and NEVER reads private notes.
pub fn Store::get_team_health(
  self : Store,
  user : AuthUser,
) -> TeamHealthPayload raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, manager_id, manager_name, member_id, member_name, cadence, preferred_weekday, preferred_time, default_template_id, status, next_session_date, notes, created_by, created_at, updated_at FROM pairs WHERE manager_id = ? AND status = 'active' ORDER BY updated_at DESC",
  )
  bind_int(stmt, 1, user.userid)
  let pairs : Array[PairRecord] = []
  try {
    while stmt.step() {
      pairs.push(row_to_pair(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Query direct reports failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }

  let today = today_date_str()
  let members : Array[TeamMemberHealth] = []
  let mut at_risk_count = 0
  let mut overdue_count = 0
  let mut overload_count = 0
  let mut low_mood_count = 0
  let mut total_rolled_actions = 0
  let mut mood_sum = 0.0
  let mut mood_cnt = 0

  for pair in pairs {
    let session_count = self.count_int(
      "SELECT COUNT(*) FROM sessions WHERE pair_id = ?",
      pair.id,
    )
    let open_action_count = self.count_int(
      "SELECT COUNT(*) FROM action_items WHERE pair_id = ? AND status = 'open' AND rolled_to_session_id = ''",
      pair.id,
    )
    let rolled_action_count = self.count_int(
      "SELECT COUNT(*) FROM action_items WHERE pair_id = ? AND status = 'open' AND rolled_to_session_id = '' AND rollover_count > 0",
      pair.id,
    )
    total_rolled_actions = total_rolled_actions + rolled_action_count

    // Most recent held/past session (date <= today or completed)
    let mut last_session_date = ""
    let mut latest_session_id = ""
    let ls_stmt = prepare_stmt(
      self.conn,
      "SELECT id, session_date FROM sessions WHERE pair_id = ? AND (status = 'completed' OR session_date <= ?) ORDER BY session_date DESC, created_at DESC LIMIT 1",
    )
    bind_str(ls_stmt, 1, pair.id)
    bind_str(ls_stmt, 2, today)
    try {
      if ls_stmt.step() {
        latest_session_id = col_str(ls_stmt, 0)
        last_session_date = col_str(ls_stmt, 1)
      }
    } catch {
      _ => ()
    }
    ls_stmt.finalize() catch { _ => () }

    // Fallback latest session ID if only future scheduled session exists
    if latest_session_id == "" {
      let f_stmt = prepare_stmt(
        self.conn,
        "SELECT id, session_date FROM sessions WHERE pair_id = ? ORDER BY session_date DESC, created_at DESC LIMIT 1",
      )
      bind_str(f_stmt, 1, pair.id)
      try {
        if f_stmt.step() {
          latest_session_id = col_str(f_stmt, 0)
        }
      } catch {
        _ => ()
      }
      f_stmt.finalize() catch { _ => () }
    }

    let days_since = if last_session_date != "" {
      match days_between_dates(last_session_date, today) {
        Some(d) => Some(if d < 0 { 0 } else { d })
        None => None
      }
    } else {
      None
    }

    // Recent pulse check-ins strictly for the direct report member (ordered newest first)
    let p_stmt = prepare_stmt(
      self.conn,
      (
        #|SELECT p.session_id, s.session_date, p.mood_score, p.workload_level
        #|FROM pulse_checkins p
        #|JOIN sessions s ON s.id = p.session_id
        #|WHERE p.pair_id = ? AND p.user_id = ?
        #|ORDER BY s.session_date DESC, p.updated_at DESC
        #|LIMIT 5
      ),
    )
    bind_str(p_stmt, 1, pair.id)
    bind_int(p_stmt, 2, pair.member_id)
    let pulses_desc : Array[TeamMemberPulsePoint] = []
    try {
      while p_stmt.step() {
        pulses_desc.push({
          session_id: col_str(p_stmt, 0),
          session_date: col_str(p_stmt, 1),
          mood_score: col_int(p_stmt, 2),
          workload_level: col_str(p_stmt, 3),
        })
      }
    } catch {
      _ => ()
    }
    p_stmt.finalize() catch { _ => () }

    let latest_mood_score : Int32? = if pulses_desc.length() > 0 {
      Some(pulses_desc[0].mood_score)
    } else {
      None
    }
    let latest_workload_level = if pulses_desc.length() > 0 {
      pulses_desc[0].workload_level
    } else {
      ""
    }

    if latest_mood_score is Some(m) {
      mood_sum = mood_sum + m.to_double()
      mood_cnt = mood_cnt + 1
    }

    // Risk 1: > 21 days since last 1-on-1
    let overdue_21d = match days_since {
      Some(d) => d > 21
      None => false
    }

    // Risk 2: Consecutive 2 periods of heavy / overloaded workload
    let consecutive_overload = pulses_desc.length() >= 2 &&
      is_heavy_workload(pulses_desc[0].workload_level) &&
      is_heavy_workload(pulses_desc[1].workload_level)

    // Risk 3: Low mood (<= 2) OR consecutive declining mood (latest < prev < prev2 OR drop >= 2)
    let low_mood_risk = if pulses_desc.length() == 0 {
      false
    } else if pulses_desc[0].mood_score <= 2 {
      true
    } else if pulses_desc.length() >= 3 &&
      pulses_desc[0].mood_score < pulses_desc[1].mood_score &&
      pulses_desc[1].mood_score < pulses_desc[2].mood_score {
      true
    } else if pulses_desc.length() >= 2 &&
      pulses_desc[1].mood_score - pulses_desc[0].mood_score >= 2 {
      true
    } else {
      false
    }

    let risk_reasons : Array[String] = []
    if overdue_21d {
      risk_reasons.push("overdue_21d")
      overdue_count = overdue_count + 1
    }
    if consecutive_overload {
      risk_reasons.push("consecutive_overload")
      overload_count = overload_count + 1
    }
    if low_mood_risk {
      risk_reasons.push("low_mood")
      low_mood_count = low_mood_count + 1
    }
    if rolled_action_count >= 2 {
      risk_reasons.push("rolled_backlog")
    }

    let primary_flags = (if overdue_21d { 1 } else { 0 }) +
      (if consecutive_overload { 1 } else { 0 }) +
      (if low_mood_risk { 1 } else { 0 })
    let risk_level = if primary_flags >= 2 ||
      latest_workload_level == "overloaded" ||
      (latest_mood_score is Some(m) && m <= 2) ||
      (days_since is Some(d) && d >= 28) {
      "high"
    } else if primary_flags == 1 || rolled_action_count >= 2 {
      "warning"
    } else {
      "healthy"
    }

    if risk_level != "healthy" {
      at_risk_count = at_risk_count + 1
    }

    // Reverse pulses for chronological left-to-right chart rendering
    let recent_pulses : Array[TeamMemberPulsePoint] = []
    let plen = pulses_desc.length()
    for i in 0..<plen {
      recent_pulses.push(pulses_desc[plen - 1 - i])
    }

    members.push({
      pair_id: pair.id,
      member_id: pair.member_id,
      member_name: pair.member_name,
      cadence: pair.cadence,
      preferred_weekday: pair.preferred_weekday,
      preferred_time: pair.preferred_time,
      next_session_date: pair.next_session_date,
      last_session_date,
      latest_session_id,
      days_since_last_session: days_since,
      session_count,
      open_action_count,
      rolled_action_count,
      latest_mood_score,
      latest_workload_level,
      overdue_21d,
      consecutive_overload,
      low_mood_risk,
      risk_level,
      risk_reasons,
      recent_pulses,
    })
  }

  // Sort high risk first, then warning, then healthy
  let rank = fn(lvl : String) -> Int32 {
    if lvl == "high" {
      0
    } else if lvl == "warning" {
      1
    } else {
      2
    }
  }
  members.sort_by(fn(a, b) {
    let ra = rank(a.risk_level)
    let rb = rank(b.risk_level)
    if ra != rb {
      ra - rb
    } else {
      b.rolled_action_count - a.rolled_action_count
    }
  })

  let avg_team_mood = if mood_cnt > 0 {
    Some(round_one_decimal(mood_sum / mood_cnt.to_double()))
  } else {
    None
  }

  {
    summary: {
      direct_report_count: members.length(),
      at_risk_count,
      overdue_count,
      overload_count,
      low_mood_count,
      total_rolled_actions,
      avg_team_mood,
    },
    members,
  }
}

///|
/// Generates an annual / stage growth review report for a pair.
/// STRICT PRIVACY: Enforces ensure_pair_access and NEVER queries or includes private_notes.
pub fn Store::get_pair_review_report(
  self : Store,
  pair_id : String,
  from_raw : String,
  to_raw : String,
  user : AuthUser,
) -> ReviewReportPayload raise @plugin_kit.ApiFail {
  let pair = self.get_pair_for_user(pair_id, user)
  let summary = self.build_pair_summary(pair, user)
  let now_ms = @plugin_kit.now_ms()
  let to_date = {
    let t = to_raw.trim().to_owned()
    if t == "" { today_date_str() } else { t }
  }
  let from_date = {
    let f = from_raw.trim().to_owned()
    if f == "" { shift_date_days(now_ms, -365L) } else { f }
  }

  // Sessions within date range
  let s_stmt = prepare_stmt(
    self.conn,
    "SELECT id, pair_id, session_date, title, status, template_id, summary, checkin_summary, reminded_at, completed_at, created_by, created_at, updated_at FROM sessions WHERE pair_id = ? AND session_date >= ? AND session_date <= ? ORDER BY session_date DESC, created_at DESC",
  )
  bind_str(s_stmt, 1, pair_id)
  bind_str(s_stmt, 2, from_date)
  bind_str(s_stmt, 3, to_date)
  let sessions : Array[SessionRecord] = []
  try {
    while s_stmt.step() {
      sessions.push(row_to_session(s_stmt))
    }
  } catch {
    e => {
      s_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "Query review sessions failed: \{@debug.to_string(e)}",
      )
    }
  }
  s_stmt.finalize() catch { _ => () }

  let mut completed_session_count = 0
  let mut completed_action_count = 0
  let mut open_action_count = 0
  let highlights : Array[ReviewSessionHighlight] = []

  for s in sessions {
    if s.status == "completed" {
      completed_session_count = completed_session_count + 1
    }
    let ag_cnt = self.count_int(
      "SELECT COUNT(*) FROM agenda_items WHERE session_id = ?",
      s.id,
    )
    let disc_cnt = self.count_int(
      "SELECT COUNT(*) FROM agenda_items WHERE session_id = ? AND discussed = 1",
      s.id,
    )
    let done_act = self.count_int(
      "SELECT COUNT(*) FROM action_items WHERE session_id = ? AND status = 'done' AND rolled_to_session_id = ''",
      s.id,
    )
    let open_act = self.count_int(
      "SELECT COUNT(*) FROM action_items WHERE session_id = ? AND status = 'open' AND rolled_to_session_id = ''",
      s.id,
    )
    completed_action_count = completed_action_count + done_act
    open_action_count = open_action_count + open_act

    highlights.push({
      session_id: s.id,
      session_date: s.session_date,
      title: s.title,
      status: s.status,
      summary: s.summary,
      agenda_count: ag_cnt,
      discussed_count: disc_cnt,
      completed_action_count: done_act,
      open_action_count: open_act,
    })
  }

  let total_action_count = completed_action_count + open_action_count
  let completion_rate = if total_action_count > 0 {
    ((completed_action_count.to_double() * 100.0) /
      total_action_count.to_double())
    .round()
    .to_int()
  } else {
    0
  }

  // Pulse trend & workload distribution within range
  let full_trend = self.get_pulse_trend_for_pair(pair_id, user)
  let pulse_trend : Array[PulseTrendPoint] = []
  let mut mood_sum = 0.0
  let mut mood_cnt = 0
  let mut wl_light = 0
  let mut wl_balanced = 0
  let mut wl_heavy = 0
  let mut wl_overloaded = 0

  for pt in full_trend {
    if pt.session_date >= from_date && pt.session_date <= to_date {
      pulse_trend.push(pt)
      if pt.avg_mood_score is Some(m) {
        mood_sum = mood_sum + m
        mood_cnt = mood_cnt + 1
      }
      for wl in [pt.my_workload_level, pt.partner_workload_level] {
        if wl == "light" {
          wl_light = wl_light + 1
        } else if wl == "balanced" {
          wl_balanced = wl_balanced + 1
        } else if wl == "heavy" {
          wl_heavy = wl_heavy + 1
        } else if wl == "overloaded" {
          wl_overloaded = wl_overloaded + 1
        }
      }
    }
  }

  let avg_mood_score = if mood_cnt > 0 {
    Some(round_one_decimal(mood_sum / mood_cnt.to_double()))
  } else {
    None
  }
  let workload_distribution : WorkloadDistribution = {
    light: wl_light,
    balanced: wl_balanced,
    heavy: wl_heavy,
    overloaded: wl_overloaded,
  }

  // Growth records within date range
  let all_growth = self.list_growth_records_for_pair(pair_id, user)
  let growth_records : Array[GrowthRecord] = []
  for g in all_growth {
    if g.record_date >= from_date && g.record_date <= to_date {
      growth_records.push(g)
    }
  }

  let markdown = build_review_report_markdown(
    summary,
    from_date,
    to_date,
    sessions.length(),
    completed_action_count,
    total_action_count,
    completion_rate,
    avg_mood_score,
    workload_distribution,
    growth_records,
    highlights,
  )

  {
    pair: summary,
    from_date,
    to_date,
    generated_at: @plugin_kit.now_iso(),
    session_count: sessions.length(),
    completed_session_count,
    total_action_count,
    completed_action_count,
    open_action_count,
    completion_rate,
    avg_mood_score,
    workload_distribution,
    pulse_trend,
    growth_records,
    session_highlights: highlights,
    markdown,
  }
}

///|
/// Exports clean Markdown minutes for a single session.
/// STRICT PRIVACY: Enforces ensure_pair_access and NEVER reads private_notes.
pub fn Store::export_session_markdown(
  self : Store,
  session_id : String,
  user : AuthUser,
) -> String raise @plugin_kit.ApiFail {
  let (pair, session) = self.get_session_for_user(session_id, user)
  let agendas = self.list_agendas_raw(session.id)
  let actions = self.list_actions_raw(session.id)
  let checkin = self.get_session_checkin_raw(session.id, pair.id)
  build_session_markdown(pair, session, agendas, actions, Some(checkin))
}

///|
/// Seamless idempotent upgrade backfill for both newly seeded and upgraded v0.1.0 users:
/// 1. Backfills realistic pre-meeting async check-in data if session_checkins is empty for user's pairs.
/// 2. Backfills 1 realistic at-risk direct report sample (陈思琪, >3 weeks overdue + consecutive overload + mood drop)
///    if user has no at-risk direct report yet, so Team Health alerts are immediately demonstrable.
pub fn Store::ensure_upgrade_backfill(
  self : Store,
  user : AuthUser,
  skip_seed : Bool,
) -> Unit raise @plugin_kit.ApiFail {
  if skip_seed || user.userid <= 0 {
    return
  }
  let m_stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM user_upgrade_markers WHERE userid = ? AND version_tag = 'v2_upgrade_backfill'",
  )
  bind_int(m_stmt, 1, user.userid)
  let mut already_done = false
  try {
    if m_stmt.step() {
      already_done = true
    }
  } catch {
    _ => ()
  }
  m_stmt.finalize() catch { _ => () }
  if already_done {
    return
  }

  let now = @plugin_kit.now_iso()
  let mark = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO user_upgrade_markers (userid, version_tag, migrated_at) VALUES (?, 'v2_upgrade_backfill', ?)",
  )
  bind_int(mark, 1, user.userid)
  bind_str(mark, 2, now)
  step_and_finalize(mark)

  // Only backfill if user has at least 1 pair (avoid seeding when user intentionally has empty workspace)
  let user_pairs = self.list_pairs_for_user(user)
  if user_pairs.length() == 0 {
    return
  }

  // 1. Backfill realistic pre-meeting async check-in on user's first pair's latest session if empty
  let c_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM session_checkins sc JOIN pairs p ON p.id = sc.pair_id WHERE p.manager_id = ? OR p.member_id = ?",
  )
  bind_int(c_stmt, 1, user.userid)
  bind_int(c_stmt, 2, user.userid)
  let mut checkin_cnt = 0
  try {
    if c_stmt.step() {
      checkin_cnt = col_int(c_stmt, 0)
    }
  } catch {
    _ => ()
  }
  c_stmt.finalize() catch { _ => () }

  if checkin_cnt == 0 {
    let mut target_pair : PairSummary? = None
    for p in user_pairs {
      if p.my_role == "manager" && p.latest_session_id != "" {
        target_pair = Some(p)
        break
      }
    }
    if target_pair is None {
      for p in user_pairs {
        if p.latest_session_id != "" {
          target_pair = Some(p)
          break
        }
      }
    }
    if target_pair is Some(tp) {
      let responder_id = tp.pair.member_id
      let responder_name = tp.pair.member_name
      let qs = default_checkin_questions()
      let ans = [
        "核心网关认证与路由解耦已平稳完成全量切换，线上 P99 延迟下降 34%，团队值班体验明显改善。",
        "告警降噪运维手册还差基础设施组复核，希望能协调下周二前完成评审并确定跨组推广窗口。",
        "希望探讨下季度分布式缓存升级专项的主导分工，并听听主管对个人架构设计能力的反馈建议。",
      ]
      let responder_user : AuthUser = {
        userid: responder_id,
        nickname: responder_name,
        email: "",
        avatar: "",
        is_admin: false,
        token: "",
      }
      let chk_body : Map[String, Json] = Map([])
      chk_body["answers"] = Json::array(ans.map(fn(s) { Json::string(s) }))
      let _ = self.submit_session_checkin(
        tp.latest_session_id,
        chk_body,
        responder_user,
      ) catch {
        _ => {
          let _ = qs
          return
        }
      }
    }
  }

  // 2. Backfill 1 realistic direct report sample with Team Health risk alerts (>21d overdue + consecutive overload + low mood)
  let health = self.get_team_health(user)
  if health.summary.overdue_count == 0 && health.summary.overload_count == 0 {
    let now_ms = @plugin_kit.now_ms()
    let d_minus_39 = shift_date_days(now_ms, -39L)
    let d_minus_25 = shift_date_days(now_ms, -25L)
    let d_minus_5 = shift_date_days(now_ms, -5L)
    let d_plus_2 = shift_date_days(now_ms, 2L)
    let risk_member_id : Int32 = if user.userid == 900105 {
      900106
    } else {
      900105
    }
    let risk_member_name = "陈思琪"

    let p3_id = next_id("pair")
    let p3_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO pairs (id, manager_id, manager_name, member_id, member_name, cadence, preferred_weekday, preferred_time, default_template_id, status, next_session_date, notes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'biweekly', 4, '16:00', 'tpl_weekly_sync', 'active', ?, ?, ?, ?, ?)",
    )
    bind_str(p3_stmt, 1, p3_id)
    bind_int(p3_stmt, 2, user.userid)
    bind_str(p3_stmt, 3, user.nickname)
    bind_int(p3_stmt, 4, risk_member_id)
    bind_str(p3_stmt, 5, risk_member_name)
    bind_str(p3_stmt, 6, d_plus_2)
    bind_str(
      p3_stmt,
      7,
      "负责多条数据看板与大客户定制需求交付，近期并发任务密集需重点关注负荷与优先级收敛。",
    )
    bind_int(p3_stmt, 8, user.userid)
    bind_str(p3_stmt, 9, now)
    bind_str(p3_stmt, 10, now)
    step_and_finalize(p3_stmt)

    let p3_s1 = next_id("ses")
    let p3_s2 = next_id("ses")

    let ins_s = fn(
      sid : String,
      sdate : String,
      stitle : String,
      ssum : String,
    ) raise @plugin_kit.ApiFail {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO sessions (id, pair_id, session_date, title, status, template_id, summary, checkin_summary, reminded_at, completed_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'completed', 'tpl_weekly_sync', ?, '', '', ?, ?, ?, ?)",
      )
      bind_str(st, 1, sid)
      bind_str(st, 2, p3_id)
      bind_str(st, 3, sdate)
      bind_str(st, 4, stitle)
      bind_str(st, 5, ssum)
      bind_str(st, 6, now)
      bind_int(st, 7, user.userid)
      bind_str(st, 8, now)
      bind_str(st, 9, now)
      step_and_finalize(st)
    }

    ins_s(
      p3_s1,
      d_minus_39,
      "数据看板多租户改造双周同步",
      "同步了大客户自定义报表需求激增带来的排期压力，初步约定暂缓两项非核心优化。",
    )
    ins_s(
      p3_s2,
      d_minus_25,
      "季度冲刺负荷排查与优先级梳理",
      "并行支撑 3 个重点版本导致连续加班，双方约定尽快引入前端协作分担并梳理需求冻结机制。",
    )

    let ins_p = fn(
      sid : String,
      uid : Int32,
      uname : String,
      urole : String,
      mood : Int32,
      wl : String,
      cmt : String,
    ) raise @plugin_kit.ApiFail {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO pulse_checkins (id, session_id, pair_id, user_id, user_name, user_role, mood_score, workload_level, comment, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      bind_str(st, 1, next_id("pls"))
      bind_str(st, 2, sid)
      bind_str(st, 3, p3_id)
      bind_int(st, 4, uid)
      bind_str(st, 5, uname)
      bind_str(st, 6, urole)
      bind_int(st, 7, mood)
      bind_str(st, 8, wl)
      bind_str(st, 9, cmt)
      bind_str(st, 10, now)
      step_and_finalize(st)
    }

    // Consecutive heavy -> overloaded + declining mood 3 -> 2
    ins_p(
      p3_s1,
      risk_member_id,
      risk_member_name,
      "member",
      3,
      "heavy",
      "大客户定制报表需求变更频繁，精力略显分散",
    )
    ins_p(
      p3_s2,
      risk_member_id,
      risk_member_name,
      "member",
      2,
      "overloaded",
      "连续两周多线并行冲刺，急需协助收敛临时插单并补充协作人手",
    )

    // 1 agenda on p3_s2
    let ag = prepare_stmt(
      self.conn,
      "INSERT INTO agenda_items (id, session_id, pair_id, title, notes, discussed, author_id, author_name, author_role, sort_order, source_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'member', 0, '', ?, ?)",
    )
    bind_str(ag, 1, next_id("agd"))
    bind_str(ag, 2, p3_s2)
    bind_str(ag, 3, p3_id)
    bind_str(ag, 4, "大客户定制报表插单治理与优先级收敛")
    bind_str(
      ag,
      5,
      "建议由产品负责人统一把关紧急插单，单迭代临时需求不超过总容量 15%。",
    )
    bind_int(ag, 6, risk_member_id)
    bind_str(ag, 7, risk_member_name)
    bind_str(ag, 8, now)
    bind_str(ag, 9, now)
    step_and_finalize(ag)

    // 2 open rolled-over actions (including 1 overdue action for global overdue filter!)
    let ins_act = fn(
      atitle : String,
      oid : Int32,
      oname : String,
      due : String,
      rcnt : Int32,
    ) raise @plugin_kit.ApiFail {
      let st = prepare_stmt(
        self.conn,
        "INSERT INTO action_items (id, session_id, pair_id, title, owner_id, owner_name, due_date, status, rolled_from_session_id, rolled_from_date, rollover_count, rolled_to_session_id, task_converted, task_title, task_converted_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, '', 0, '', '', ?, ?, ?)",
      )
      bind_str(st, 1, next_id("act"))
      bind_str(st, 2, p3_s2)
      bind_str(st, 3, p3_id)
      bind_str(st, 4, atitle)
      bind_int(st, 5, oid)
      bind_str(st, 6, oname)
      bind_str(st, 7, due)
      bind_str(st, 8, p3_s1)
      bind_str(st, 9, d_minus_39)
      bind_int(st, 10, rcnt)
      bind_int(st, 11, user.userid)
      bind_str(st, 12, now)
      bind_str(st, 13, now)
      step_and_finalize(st)
    }

    ins_act(
      "协调前端机动人力分担大客户看板二期开发",
      user.userid,
      user.nickname,
      d_minus_5,
      2,
    )
    ins_act(
      "梳理并冻结本迭代报表字段需求变更清单",
      risk_member_id,
      risk_member_name,
      d_plus_2,
      1,
    )

    // 1 growth record
    let gr = prepare_stmt(
      self.conn,
      "INSERT INTO growth_records (id, pair_id, session_id, record_date, category, title, description, author_id, author_name, created_at, updated_at) VALUES (?, ?, ?, ?, 'recognition', ?, ?, ?, ?, ?, ?)",
    )
    bind_str(gr, 1, next_id("grw"))
    bind_str(gr, 2, p3_id)
    bind_str(gr, 3, p3_s2)
    bind_str(gr, 4, d_minus_25)
    bind_str(gr, 5, "高质量交付多租户分析看板核心引擎")
    bind_str(
      gr,
      6,
      "在高压并行窗口下保障了首期大客户顺利验收，后续需注意节奏保护与工作量平衡。",
    )
    bind_int(gr, 7, user.userid)
    bind_str(gr, 8, user.nickname)
    bind_str(gr, 9, now)
    bind_str(gr, 10, now)
    step_and_finalize(gr)
  }
}
