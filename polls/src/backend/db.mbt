///|
/// SQLite WAL persistence layer for Polls & Scheduling with smooth incremental migrations.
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
    store.upgrade_seed_metadata()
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
fn Store::has_column(
  self : Store,
  table : String,
  column_name : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("PRAGMA table_info(\{table})") catch {
    e => raise @plugin_kit.Internal("table_info prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  while true {
    let has = stmt.step() catch {
      e => raise @plugin_kit.Internal("table_info step: \{@debug.to_string(e)}")
    }
    if !has {
      break
    }
    let name : String = stmt.column(index=1) catch { _ => "" }
    if name == column_name {
      return true
    }
  }
  false
}

///|
fn Store::ensure_column(
  self : Store,
  table : String,
  column_name : String,
  column_def : String,
) -> Unit raise @plugin_kit.ApiFail {
  if !self.has_column(table, column_name) {
    exec_sql(
      self.conn,
      "ALTER TABLE \{table} ADD COLUMN \{column_name} \{column_def};",
    )
  }
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS app_meta (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS polls (
    #|  id TEXT PRIMARY KEY,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  poll_type TEXT NOT NULL DEFAULT 'single',
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  anonymous INTEGER NOT NULL DEFAULT 0,
    #|  result_visibility TEXT NOT NULL DEFAULT 'always',
    #|  allow_change_vote INTEGER NOT NULL DEFAULT 1,
    #|  allow_add_option INTEGER NOT NULL DEFAULT 0,
    #|  min_choices INTEGER NOT NULL DEFAULT 1,
    #|  max_choices INTEGER NOT NULL DEFAULT 1,
    #|  deadline_at TEXT NOT NULL DEFAULT '',
    #|  confirmed_option_id TEXT NOT NULL DEFAULT '',
    #|  confirmed_at TEXT NOT NULL DEFAULT '',
    #|  public_enabled INTEGER NOT NULL DEFAULT 0,
    #|  public_mode TEXT NOT NULL DEFAULT 'vote',
    #|  share_token TEXT NOT NULL UNIQUE,
    #|  target_user_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_by_avatar TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_polls_updated ON polls(updated_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_polls_creator ON polls(created_by, updated_at DESC);
    #|CREATE TABLE IF NOT EXISTS poll_options (
    #|  id TEXT PRIMARY KEY,
    #|  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
    #|  label TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  slot_date TEXT NOT NULL DEFAULT '',
    #|  start_time TEXT NOT NULL DEFAULT '',
    #|  end_time TEXT NOT NULL DEFAULT '',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  added_by INTEGER NOT NULL DEFAULT 0,
    #|  added_by_name TEXT NOT NULL DEFAULT ''
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_poll_options_poll ON poll_options(poll_id, sort_order ASC);
    #|CREATE TABLE IF NOT EXISTS poll_votes (
    #|  id TEXT PRIMARY KEY,
    #|  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
    #|  voter_key TEXT NOT NULL,
    #|  voter_type TEXT NOT NULL DEFAULT 'user',
    #|  user_id INTEGER NOT NULL DEFAULT 0,
    #|  voter_name TEXT NOT NULL DEFAULT '',
    #|  voter_avatar TEXT NOT NULL DEFAULT '',
    #|  department_name TEXT NOT NULL DEFAULT '',
    #|  client_fingerprint TEXT NOT NULL DEFAULT '',
    #|  selected_options_json TEXT NOT NULL DEFAULT '[]',
    #|  ranked_options_json TEXT NOT NULL DEFAULT '[]',
    #|  schedule_choices_json TEXT NOT NULL DEFAULT '{}',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  UNIQUE(poll_id, voter_key)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_poll_votes_poll ON poll_votes(poll_id, updated_at ASC);
    #|CREATE INDEX IF NOT EXISTS idx_poll_votes_fp ON poll_votes(poll_id, client_fingerprint);
    #|CREATE TABLE IF NOT EXISTS poll_push_logs (
    #|  id TEXT PRIMARY KEY,
    #|  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
    #|  dialog_id INTEGER NOT NULL,
    #|  sent_by INTEGER NOT NULL,
    #|  sent_by_name TEXT NOT NULL DEFAULT '',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  ok INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_poll_push_poll ON poll_push_logs(poll_id, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS poll_templates (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  poll_type TEXT NOT NULL DEFAULT 'single',
    #|  anonymous INTEGER NOT NULL DEFAULT 0,
    #|  result_visibility TEXT NOT NULL DEFAULT 'always',
    #|  allow_change_vote INTEGER NOT NULL DEFAULT 1,
    #|  allow_add_option INTEGER NOT NULL DEFAULT 0,
    #|  min_choices INTEGER NOT NULL DEFAULT 1,
    #|  max_choices INTEGER NOT NULL DEFAULT 1,
    #|  options_json TEXT NOT NULL DEFAULT '[]',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_poll_templates_updated ON poll_templates(updated_at DESC);
  exec_sql(self.conn, schema)

  // Smooth incremental ALTER TABLE upgrades for existing SQLite volumes
  self.ensure_column("polls", "allow_add_option", "INTEGER NOT NULL DEFAULT 0")
  self.ensure_column(
    "polls",
    "target_user_ids_json",
    "TEXT NOT NULL DEFAULT '[]'",
  )
  self.ensure_column("poll_options", "added_by", "INTEGER NOT NULL DEFAULT 0")
  self.ensure_column(
    "poll_options",
    "added_by_name",
    "TEXT NOT NULL DEFAULT ''",
  )
  self.ensure_column(
    "poll_votes",
    "department_name",
    "TEXT NOT NULL DEFAULT ''",
  )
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
  stmt.bind(index=1, key) catch {
    e => raise @plugin_kit.Internal("get_meta bind: \{@debug.to_string(e)}")
  }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_meta step: \{@debug.to_string(e)}")
  }
  if has {
    let v : String = stmt.column(index=0) catch { _ => "" }
    Some(v)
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
  stmt.bind(index=1, key) catch { _ => () }
  stmt.bind(index=2, value) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("set_meta step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::count_polls(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM polls") catch {
    e => raise @plugin_kit.Internal("count_polls prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_polls step: \{@debug.to_string(e)}")
  }
  if has {
    let n : Int64 = stmt.column(index=0) catch { _ => 0L }
    n.to_int()
  } else {
    0
  }
}

///|
fn read_poll_row(stmt : @sqlite3.Statement) -> PollRecord {
  let anon_i : Int64 = stmt.column(index=5) catch { _ => 0L }
  let allow_chg_i : Int64 = stmt.column(index=7) catch { _ => 1L }
  let allow_add_i : Int64 = stmt.column(index=8) catch { _ => 0L }
  let min_i : Int64 = stmt.column(index=9) catch { _ => 1L }
  let max_i : Int64 = stmt.column(index=10) catch { _ => 1L }
  let pub_i : Int64 = stmt.column(index=14) catch { _ => 0L }
  let targets_json : String = stmt.column(index=17) catch { _ => "[]" }
  let cby_i : Int64 = stmt.column(index=18) catch { _ => 0L }
  let cat_i : Int64 = stmt.column(index=21) catch { _ => 0L }
  let uat_i : Int64 = stmt.column(index=22) catch { _ => 0L }
  {
    id: stmt.column(index=0) catch { _ => "" },
    title: stmt.column(index=1) catch { _ => "" },
    description: stmt.column(index=2) catch { _ => "" },
    poll_type: stmt.column(index=3) catch { _ => "single" },
    status: stmt.column(index=4) catch { _ => "open" },
    anonymous: anon_i != 0L,
    result_visibility: stmt.column(index=6) catch { _ => "always" },
    allow_change_vote: allow_chg_i != 0L,
    allow_add_option: allow_add_i != 0L,
    min_choices: min_i.to_int(),
    max_choices: max_i.to_int(),
    deadline_at: stmt.column(index=11) catch { _ => "" },
    confirmed_option_id: stmt.column(index=12) catch { _ => "" },
    confirmed_at: stmt.column(index=13) catch { _ => "" },
    public_enabled: pub_i != 0L,
    public_mode: stmt.column(index=15) catch { _ => "vote" },
    share_token: stmt.column(index=16) catch { _ => "" },
    target_user_ids: parse_int_array_json(targets_json),
    created_by: cby_i.to_int(),
    created_by_name: stmt.column(index=19) catch { _ => "" },
    created_by_avatar: stmt.column(index=20) catch { _ => "" },
    created_at: cat_i,
    updated_at: uat_i,
  }
}

///|
const POLL_SELECT_COLS : String =
  "id, title, description, poll_type, status, anonymous, result_visibility, " +
  "allow_change_vote, allow_add_option, min_choices, max_choices, deadline_at, " +
  "confirmed_option_id, confirmed_at, public_enabled, public_mode, share_token, " +
  "target_user_ids_json, created_by, created_by_name, created_by_avatar, created_at, updated_at"

///|
pub fn Store::list_polls(self : Store) -> Array[PollRecord] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{POLL_SELECT_COLS} FROM polls ORDER BY updated_at DESC, created_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_polls prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[PollRecord] = []
  while true {
    let has = stmt.step() catch {
      e => raise @plugin_kit.Internal("list_polls step: \{@debug.to_string(e)}")
    }
    if !has {
      break
    }
    out.push(read_poll_row(stmt))
  }
  out
}

///|
pub fn Store::get_poll(
  self : Store,
  id : String,
) -> PollRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{POLL_SELECT_COLS} FROM polls WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_poll prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_poll step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_poll_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_poll_by_share_token(
  self : Store,
  token : String,
) -> PollRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{POLL_SELECT_COLS} FROM polls WHERE share_token = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_poll_by_share_token prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, token) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "get_poll_by_share_token step: \{@debug.to_string(e)}",
      )
  }
  if has {
    Some(read_poll_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_poll_options(
  self : Store,
  poll_id : String,
) -> Array[PollOption] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, poll_id, label, description, slot_date, start_time, end_time, sort_order, added_by, added_by_name " +
    "FROM poll_options WHERE poll_id = ?1 ORDER BY sort_order ASC, id ASC",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "list_poll_options prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, poll_id) catch { _ => () }
  let out : Array[PollOption] = []
  while true {
    let has = stmt.step() catch {
      e =>
        raise @plugin_kit.Internal(
          "list_poll_options step: \{@debug.to_string(e)}",
        )
    }
    if !has {
      break
    }
    let sort_i : Int64 = stmt.column(index=7) catch { _ => 0L }
    let add_by_i : Int64 = stmt.column(index=8) catch { _ => 0L }
    out.push({
      id: stmt.column(index=0) catch { _ => "" },
      poll_id: stmt.column(index=1) catch { _ => "" },
      label: stmt.column(index=2) catch { _ => "" },
      description: stmt.column(index=3) catch { _ => "" },
      slot_date: stmt.column(index=4) catch { _ => "" },
      start_time: stmt.column(index=5) catch { _ => "" },
      end_time: stmt.column(index=6) catch { _ => "" },
      sort_order: sort_i.to_int(),
      added_by: add_by_i.to_int(),
      added_by_name: stmt.column(index=9) catch { _ => "" },
    })
  }
  out
}

///|
fn read_vote_row(stmt : @sqlite3.Statement) -> VoteRecord {
  let uid_i : Int64 = stmt.column(index=4) catch { _ => 0L }
  let cat_i : Int64 = stmt.column(index=13) catch { _ => 0L }
  let uat_i : Int64 = stmt.column(index=14) catch { _ => 0L }
  let sel_json : String = stmt.column(index=9) catch { _ => "[]" }
  let rank_json : String = stmt.column(index=10) catch { _ => "[]" }
  let sched_json : String = stmt.column(index=11) catch { _ => "{}" }
  {
    id: stmt.column(index=0) catch { _ => "" },
    poll_id: stmt.column(index=1) catch { _ => "" },
    voter_key: stmt.column(index=2) catch { _ => "" },
    voter_type: stmt.column(index=3) catch { _ => "user" },
    user_id: uid_i.to_int(),
    voter_name: stmt.column(index=5) catch { _ => "" },
    voter_avatar: stmt.column(index=6) catch { _ => "" },
    department_name: stmt.column(index=7) catch { _ => "" },
    client_fingerprint: stmt.column(index=8) catch { _ => "" },
    selected_option_ids: parse_str_array_json(sel_json),
    ranked_option_ids: parse_str_array_json(rank_json),
    schedule_choices: parse_str_map_json(sched_json),
    note: stmt.column(index=12) catch { _ => "" },
    created_at: cat_i,
    updated_at: uat_i,
  }
}

///|
const VOTE_SELECT_COLS : String =
  "id, poll_id, voter_key, voter_type, user_id, voter_name, voter_avatar, department_name, " +
  "client_fingerprint, selected_options_json, ranked_options_json, " +
  "schedule_choices_json, note, created_at, updated_at"

///|
pub fn Store::list_poll_votes(
  self : Store,
  poll_id : String,
) -> Array[VoteRecord] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{VOTE_SELECT_COLS} FROM poll_votes WHERE poll_id = ?1 ORDER BY created_at ASC, id ASC",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "list_poll_votes prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, poll_id) catch { _ => () }
  let out : Array[VoteRecord] = []
  while true {
    let has = stmt.step() catch {
      e =>
        raise @plugin_kit.Internal(
          "list_poll_votes step: \{@debug.to_string(e)}",
        )
    }
    if !has {
      break
    }
    out.push(read_vote_row(stmt))
  }
  out
}

///|
pub fn Store::get_vote_by_key(
  self : Store,
  poll_id : String,
  voter_key : String,
) -> VoteRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{VOTE_SELECT_COLS} FROM poll_votes WHERE poll_id = ?1 AND voter_key = ?2",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_vote_by_key prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, poll_id) catch { _ => () }
  stmt.bind(index=2, voter_key) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_vote_by_key step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_vote_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::find_other_vote_by_fingerprint(
  self : Store,
  poll_id : String,
  fingerprint : String,
  exclude_voter_key : String,
) -> VoteRecord? raise @plugin_kit.ApiFail {
  if fingerprint == "" {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT \{VOTE_SELECT_COLS} FROM poll_votes WHERE poll_id = ?1 AND client_fingerprint = ?2 AND voter_key != ?3 LIMIT 1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "find_other_vote_by_fp prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, poll_id) catch { _ => () }
  stmt.bind(index=2, fingerprint) catch { _ => () }
  stmt.bind(index=3, exclude_voter_key) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "find_other_vote_by_fp step: \{@debug.to_string(e)}",
      )
  }
  if has {
    Some(read_vote_row(stmt))
  } else {
    None
  }
}

///|
fn Store::insert_option_row(
  self : Store,
  opt_id : String,
  poll_id : String,
  opt : OptionInput,
  sort_order : Int32,
  added_by~ : Int32 = 0,
  added_by_name~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO poll_options(id, poll_id, label, description, slot_date, start_time, end_time, sort_order, added_by, added_by_name) " +
    "VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
  ) catch {
    e =>
      raise @plugin_kit.Internal("insert_option prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, opt_id) catch { _ => () }
  stmt.bind(index=2, poll_id) catch { _ => () }
  stmt.bind(index=3, opt.label) catch { _ => () }
  stmt.bind(index=4, opt.description) catch { _ => () }
  stmt.bind(index=5, opt.slot_date) catch { _ => () }
  stmt.bind(index=6, opt.start_time) catch { _ => () }
  stmt.bind(index=7, opt.end_time) catch { _ => () }
  stmt.bind(index=8, sort_order.to_int64()) catch { _ => () }
  stmt.bind(index=9, added_by.to_int64()) catch { _ => () }
  stmt.bind(index=10, added_by_name) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_option step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::create_poll(
  self : Store,
  input : PollCreateInput,
  creator : AuthUser,
) -> PollRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let poll_id = "poll_" + self.random_hex_sync(6)
  let share_token = self.random_hex_sync(8)
  let targets_json = encode_int_array_json(input.target_user_ids)
  self.with_immediate_tx(() => {
    let stmt = self.conn.prepare(
      "INSERT INTO polls(id, title, description, poll_type, status, anonymous, " +
      "result_visibility, allow_change_vote, allow_add_option, min_choices, max_choices, deadline_at, " +
      "confirmed_option_id, confirmed_at, public_enabled, public_mode, share_token, target_user_ids_json, " +
      "created_by, created_by_name, created_by_avatar, created_at, updated_at) " +
      "VALUES(?1, ?2, ?3, ?4, 'open', ?5, ?6, ?7, ?8, ?9, ?10, ?11, '', '', ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)",
    ) catch {
      e =>
        raise @plugin_kit.Internal("create_poll prepare: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, poll_id) catch { _ => () }
    stmt.bind(index=2, input.title) catch { _ => () }
    stmt.bind(index=3, input.description) catch { _ => () }
    stmt.bind(index=4, input.poll_type) catch { _ => () }
    stmt.bind(index=5, if input.anonymous { 1L } else { 0L }) catch { _ => () }
    stmt.bind(index=6, input.result_visibility) catch { _ => () }
    stmt.bind(index=7, if input.allow_change_vote { 1L } else { 0L }) catch {
      _ => ()
    }
    stmt.bind(index=8, if input.allow_add_option { 1L } else { 0L }) catch {
      _ => ()
    }
    stmt.bind(index=9, input.min_choices.to_int64()) catch { _ => () }
    stmt.bind(index=10, input.max_choices.to_int64()) catch { _ => () }
    stmt.bind(index=11, input.deadline_at) catch { _ => () }
    stmt.bind(index=12, if input.public_enabled { 1L } else { 0L }) catch {
      _ => ()
    }
    stmt.bind(index=13, input.public_mode) catch { _ => () }
    stmt.bind(index=14, share_token) catch { _ => () }
    stmt.bind(index=15, targets_json) catch { _ => () }
    stmt.bind(index=16, creator.userid.to_int64()) catch { _ => () }
    stmt.bind(index=17, creator.nickname) catch { _ => () }
    stmt.bind(index=18, creator.avatar) catch { _ => () }
    stmt.bind(index=19, now) catch { _ => () }
    stmt.bind(index=20, now) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("create_poll step: \{@debug.to_string(e)}")
    }

    let mut idx : Int32 = 0
    for opt in input.options {
      let opt_id = "opt_" + self.random_hex_sync(5)
      self.insert_option_row(opt_id, poll_id, opt, idx)
      idx += 1
    }
  })
  self.get_poll(poll_id).unwrap()
}

///|
pub fn Store::update_poll(
  self : Store,
  poll_id : String,
  title : String,
  description : String,
  result_visibility : String,
  allow_change_vote : Bool,
  allow_add_option : Bool,
  min_choices : Int32,
  max_choices : Int32,
  deadline_at : String,
  target_user_ids : Array[Int32],
  replace_options : Array[OptionInput]?,
) -> PollRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let targets_json = encode_int_array_json(target_user_ids)
  self.with_immediate_tx(() => {
    let stmt = self.conn.prepare(
      "UPDATE polls SET title = ?1, description = ?2, result_visibility = ?3, " +
      "allow_change_vote = ?4, allow_add_option = ?5, min_choices = ?6, max_choices = ?7, " +
      "deadline_at = ?8, target_user_ids_json = ?9, updated_at = ?10 WHERE id = ?11",
    ) catch {
      e =>
        raise @plugin_kit.Internal("update_poll prepare: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, title) catch { _ => () }
    stmt.bind(index=2, description) catch { _ => () }
    stmt.bind(index=3, result_visibility) catch { _ => () }
    stmt.bind(index=4, if allow_change_vote { 1L } else { 0L }) catch { _ => () }
    stmt.bind(index=5, if allow_add_option { 1L } else { 0L }) catch { _ => () }
    stmt.bind(index=6, min_choices.to_int64()) catch { _ => () }
    stmt.bind(index=7, max_choices.to_int64()) catch { _ => () }
    stmt.bind(index=8, deadline_at) catch { _ => () }
    stmt.bind(index=9, targets_json) catch { _ => () }
    stmt.bind(index=10, now) catch { _ => () }
    stmt.bind(index=11, poll_id) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("update_poll step: \{@debug.to_string(e)}")
    }

    if replace_options is Some(opts) {
      let existing = self.list_poll_options(poll_id)
      let existing_map : Map[String, PollOption] = Map([])
      for eo in existing {
        existing_map[eo.id] = eo
      }
      let del_stmt = self.conn.prepare(
        "DELETE FROM poll_options WHERE poll_id = ?1",
      ) catch {
        e =>
          raise @plugin_kit.Internal(
            "delete_options prepare: \{@debug.to_string(e)}",
          )
      }
      defer (del_stmt.finalize() catch { _ => () })
      del_stmt.bind(index=1, poll_id) catch { _ => () }
      let _ = del_stmt.step() catch {
        e =>
          raise @plugin_kit.Internal(
            "delete_options step: \{@debug.to_string(e)}",
          )
      }
      let mut idx : Int32 = 0
      for opt in opts {
        match existing_map.get(opt.id) {
          Some(prev) if opt.id != "" =>
            self.insert_option_row(
              prev.id,
              poll_id,
              opt,
              idx,
              added_by=prev.added_by,
              added_by_name=prev.added_by_name,
            )
          _ => {
            let oid = "opt_" + self.random_hex_sync(5)
            self.insert_option_row(oid, poll_id, opt, idx)
          }
        }
        idx += 1
      }
    }
  })
  self.get_poll(poll_id).unwrap()
}

///|
/// Participant appends a new candidate option (deduped case-insensitively).
pub fn Store::add_poll_option(
  self : Store,
  poll_id : String,
  label : String,
  description : String,
  added_by : Int32,
  added_by_name : String,
) -> PollOption raise @plugin_kit.ApiFail {
  let clean_label = label.trim().to_owned()
  if clean_label == "" {
    raise @plugin_kit.BadRequest("EMPTY_OPTION", "选项内容不能为空")
  }
  if clean_label.length() > 160 {
    raise @plugin_kit.BadRequest("OPTION_TOO_LONG", "单个选项不能超过 160 个字符")
  }
  let clean_desc = description.trim().to_owned()
  let existing = self.list_poll_options(poll_id)
  if existing.length() >= 40 {
    raise @plugin_kit.BadRequest("TOO_MANY_OPTIONS", "候选项数量已达上限（40 个）")
  }
  let lower_new = clean_label.to_lower()
  let mut max_order : Int32 = -1
  for o in existing {
    if o.label.trim().to_owned().to_lower() == lower_new {
      raise @plugin_kit.Conflict("DUPLICATE_OPTION", "该选项已存在，请勿重复补充")
    }
    if o.sort_order > max_order {
      max_order = o.sort_order
    }
  }
  let next_order = max_order + 1
  let opt_id = "opt_" + self.random_hex_sync(5)
  let now = @plugin_kit.now_ms()
  self.with_immediate_tx(() => {
    self.insert_option_row(
      opt_id,
      poll_id,
      {
        id: opt_id,
        label: clean_label,
        description: clean_desc,
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      next_order,
      added_by~,
      added_by_name~,
    )
    let ustmt = self.conn.prepare(
      "UPDATE polls SET updated_at = ?1 WHERE id = ?2",
    ) catch {
      _ => return
    }
    defer (ustmt.finalize() catch { _ => () })
    ustmt.bind(index=1, now) catch { _ => () }
    ustmt.bind(index=2, poll_id) catch { _ => () }
    let _ = ustmt.step() catch { _ => false }
  })
  {
    id: opt_id,
    poll_id,
    label: clean_label,
    description: clean_desc,
    slot_date: "",
    start_time: "",
    end_time: "",
    sort_order: next_order,
    added_by,
    added_by_name,
  }
}

///|
pub fn Store::set_poll_status(
  self : Store,
  poll_id : String,
  status : String,
  new_deadline : String?,
) -> PollRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  match new_deadline {
    Some(dl) => {
      let stmt = self.conn.prepare(
        "UPDATE polls SET status = ?1, deadline_at = ?2, updated_at = ?3 WHERE id = ?4",
      ) catch {
        e =>
          raise @plugin_kit.Internal(
            "set_poll_status prepare: \{@debug.to_string(e)}",
          )
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, status) catch { _ => () }
      stmt.bind(index=2, dl) catch { _ => () }
      stmt.bind(index=3, now) catch { _ => () }
      stmt.bind(index=4, poll_id) catch { _ => () }
      let _ = stmt.step() catch {
        e =>
          raise @plugin_kit.Internal(
            "set_poll_status step: \{@debug.to_string(e)}",
          )
      }
    }
    None => {
      let stmt = self.conn.prepare(
        "UPDATE polls SET status = ?1, updated_at = ?2 WHERE id = ?3",
      ) catch {
        e =>
          raise @plugin_kit.Internal(
            "set_poll_status prepare: \{@debug.to_string(e)}",
          )
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, status) catch { _ => () }
      stmt.bind(index=2, now) catch { _ => () }
      stmt.bind(index=3, poll_id) catch { _ => () }
      let _ = stmt.step() catch {
        e =>
          raise @plugin_kit.Internal(
            "set_poll_status step: \{@debug.to_string(e)}",
          )
      }
    }
  }
  self.get_poll(poll_id).unwrap()
}

///|
pub fn Store::confirm_schedule_slot(
  self : Store,
  poll_id : String,
  option_id : String,
) -> PollRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let confirmed_at = if option_id == "" {
    ""
  } else {
    @plugin_kit.format_iso_ms(now)
  }
  let stmt = self.conn.prepare(
    "UPDATE polls SET confirmed_option_id = ?1, confirmed_at = ?2, updated_at = ?3 WHERE id = ?4",
  ) catch {
    e =>
      raise @plugin_kit.Internal("confirm_slot prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, option_id) catch { _ => () }
  stmt.bind(index=2, confirmed_at) catch { _ => () }
  stmt.bind(index=3, now) catch { _ => () }
  stmt.bind(index=4, poll_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("confirm_slot step: \{@debug.to_string(e)}")
  }
  self.get_poll(poll_id).unwrap()
}

///|
pub fn Store::update_share_settings(
  self : Store,
  poll_id : String,
  public_enabled : Bool,
  public_mode : String,
  regenerate : Bool,
) -> PollRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  if regenerate {
    let new_token = self.random_hex_sync(8)
    let stmt = self.conn.prepare(
      "UPDATE polls SET public_enabled = ?1, public_mode = ?2, share_token = ?3, updated_at = ?4 WHERE id = ?5",
    ) catch {
      e =>
        raise @plugin_kit.Internal("update_share prepare: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, if public_enabled { 1L } else { 0L }) catch { _ => () }
    stmt.bind(index=2, public_mode) catch { _ => () }
    stmt.bind(index=3, new_token) catch { _ => () }
    stmt.bind(index=4, now) catch { _ => () }
    stmt.bind(index=5, poll_id) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("update_share step: \{@debug.to_string(e)}")
    }
  } else {
    let stmt = self.conn.prepare(
      "UPDATE polls SET public_enabled = ?1, public_mode = ?2, updated_at = ?3 WHERE id = ?4",
    ) catch {
      e =>
        raise @plugin_kit.Internal("update_share prepare: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, if public_enabled { 1L } else { 0L }) catch { _ => () }
    stmt.bind(index=2, public_mode) catch { _ => () }
    stmt.bind(index=3, now) catch { _ => () }
    stmt.bind(index=4, poll_id) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("update_share step: \{@debug.to_string(e)}")
    }
  }
  self.get_poll(poll_id).unwrap()
}

///|
pub fn Store::delete_poll(
  self : Store,
  poll_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM polls WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_poll prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, poll_id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_poll step: \{@debug.to_string(e)}")
  }
  let cstmt = self.conn.prepare("SELECT changes()") catch { _ => return true }
  defer (cstmt.finalize() catch { _ => () })
  if (cstmt.step() catch { _ => false }) {
    let n : Int64 = cstmt.column(index=0) catch { _ => 0L }
    n > 0L
  } else {
    false
  }
}

///|
pub fn Store::upsert_vote(
  self : Store,
  poll_id : String,
  voter_key : String,
  voter_type : String,
  user_id : Int32,
  voter_name : String,
  voter_avatar : String,
  department_name : String,
  client_fingerprint : String,
  vote : VoteInput,
) -> VoteRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let vote_id = "vote_" + self.random_hex_sync(6)
  let sel_json = encode_str_array_json(vote.selected_option_ids)
  let rank_json = encode_str_array_json(vote.ranked_option_ids)
  let sched_json = encode_str_map_json(vote.schedule_choices)
  self.with_immediate_tx(() => {
    let stmt = self.conn.prepare(
      "INSERT INTO poll_votes(id, poll_id, voter_key, voter_type, user_id, voter_name, voter_avatar, department_name, " +
      "client_fingerprint, selected_options_json, ranked_options_json, schedule_choices_json, note, created_at, updated_at) " +
      "VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15) " +
      "ON CONFLICT(poll_id, voter_key) DO UPDATE SET " +
      "voter_name = excluded.voter_name, voter_avatar = excluded.voter_avatar, " +
      "department_name = CASE WHEN excluded.department_name != '' THEN excluded.department_name ELSE poll_votes.department_name END, " +
      "client_fingerprint = excluded.client_fingerprint, " +
      "selected_options_json = excluded.selected_options_json, " +
      "ranked_options_json = excluded.ranked_options_json, " +
      "schedule_choices_json = excluded.schedule_choices_json, " +
      "note = excluded.note, updated_at = excluded.updated_at",
    ) catch {
      e =>
        raise @plugin_kit.Internal("upsert_vote prepare: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, vote_id) catch { _ => () }
    stmt.bind(index=2, poll_id) catch { _ => () }
    stmt.bind(index=3, voter_key) catch { _ => () }
    stmt.bind(index=4, voter_type) catch { _ => () }
    stmt.bind(index=5, user_id.to_int64()) catch { _ => () }
    stmt.bind(index=6, voter_name) catch { _ => () }
    stmt.bind(index=7, voter_avatar) catch { _ => () }
    stmt.bind(index=8, department_name) catch { _ => () }
    stmt.bind(index=9, client_fingerprint) catch { _ => () }
    stmt.bind(index=10, sel_json) catch { _ => () }
    stmt.bind(index=11, rank_json) catch { _ => () }
    stmt.bind(index=12, sched_json) catch { _ => () }
    stmt.bind(index=13, vote.note) catch { _ => () }
    stmt.bind(index=14, now) catch { _ => () }
    stmt.bind(index=15, now) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("upsert_vote step: \{@debug.to_string(e)}")
    }

    let ustmt = self.conn.prepare(
      "UPDATE polls SET updated_at = ?1 WHERE id = ?2",
    ) catch {
      _ => return
    }
    defer (ustmt.finalize() catch { _ => () })
    ustmt.bind(index=1, now) catch { _ => () }
    ustmt.bind(index=2, poll_id) catch { _ => () }
    let _ = ustmt.step() catch { _ => false }
  })
  self.get_vote_by_key(poll_id, voter_key).unwrap()
}

///|
pub fn Store::delete_vote(
  self : Store,
  poll_id : String,
  voter_key : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "DELETE FROM poll_votes WHERE poll_id = ?1 AND voter_key = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("delete_vote prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, poll_id) catch { _ => () }
  stmt.bind(index=2, voter_key) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_vote step: \{@debug.to_string(e)}")
  }
  let cstmt = self.conn.prepare("SELECT changes()") catch { _ => return false }
  defer (cstmt.finalize() catch { _ => () })
  if (cstmt.step() catch { _ => false }) {
    let n : Int64 = cstmt.column(index=0) catch { _ => 0L }
    n > 0L
  } else {
    false
  }
}

///|
// ---- Custom Templates CRUD ----

///|
fn read_template_row(stmt : @sqlite3.Statement) -> PollTemplate {
  let anon_i : Int64 = stmt.column(index=4) catch { _ => 0L }
  let chg_i : Int64 = stmt.column(index=6) catch { _ => 1L }
  let add_i : Int64 = stmt.column(index=7) catch { _ => 0L }
  let min_i : Int64 = stmt.column(index=8) catch { _ => 1L }
  let max_i : Int64 = stmt.column(index=9) catch { _ => 1L }
  let opts_json : String = stmt.column(index=10) catch { _ => "[]" }
  let cby_i : Int64 = stmt.column(index=11) catch { _ => 0L }
  let cat_i : Int64 = stmt.column(index=13) catch { _ => 0L }
  {
    id: stmt.column(index=0) catch { _ => "" },
    name: stmt.column(index=1) catch { _ => "" },
    description: stmt.column(index=2) catch { _ => "" },
    poll_type: stmt.column(index=3) catch { _ => "single" },
    anonymous: anon_i != 0L,
    result_visibility: stmt.column(index=5) catch { _ => "always" },
    allow_change_vote: chg_i != 0L,
    allow_add_option: add_i != 0L,
    min_choices: min_i.to_int(),
    max_choices: max_i.to_int(),
    options: parse_option_inputs_json(opts_json),
    builtin: false,
    created_by: cby_i.to_int(),
    created_by_name: stmt.column(index=12) catch { _ => "" },
    created_at: cat_i,
  }
}

///|
pub fn Store::list_custom_templates(
  self : Store,
) -> Array[PollTemplate] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, description, poll_type, anonymous, result_visibility, " +
    "allow_change_vote, allow_add_option, min_choices, max_choices, options_json, " +
    "created_by, created_by_name, created_at FROM poll_templates ORDER BY updated_at DESC, created_at DESC",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "list_templates prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[PollTemplate] = []
  while true {
    let has = stmt.step() catch {
      e =>
        raise @plugin_kit.Internal("list_templates step: \{@debug.to_string(e)}")
    }
    if !has {
      break
    }
    out.push(read_template_row(stmt))
  }
  out
}

///|
pub fn Store::get_custom_template(
  self : Store,
  id : String,
) -> PollTemplate? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, description, poll_type, anonymous, result_visibility, " +
    "allow_change_vote, allow_add_option, min_choices, max_choices, options_json, " +
    "created_by, created_by_name, created_at FROM poll_templates WHERE id = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal("get_template prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_template step: \{@debug.to_string(e)}")
  }
  if has {
    Some(read_template_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_custom_template(
  self : Store,
  name : String,
  description : String,
  poll_type : String,
  anonymous : Bool,
  result_visibility : String,
  allow_change_vote : Bool,
  allow_add_option : Bool,
  min_choices : Int32,
  max_choices : Int32,
  options : Array[OptionInput],
  creator : AuthUser,
) -> PollTemplate raise @plugin_kit.ApiFail {
  let id = "tpl_" + self.random_hex_sync(6)
  let now = @plugin_kit.now_ms()
  let opts_json = encode_option_inputs_json(options)
  let stmt = self.conn.prepare(
    "INSERT INTO poll_templates(id, name, description, poll_type, anonymous, result_visibility, " +
    "allow_change_vote, allow_add_option, min_choices, max_choices, options_json, " +
    "created_by, created_by_name, created_at, updated_at) " +
    "VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "create_template prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, name) catch { _ => () }
  stmt.bind(index=3, description) catch { _ => () }
  stmt.bind(index=4, poll_type) catch { _ => () }
  stmt.bind(index=5, if anonymous { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=6, result_visibility) catch { _ => () }
  stmt.bind(index=7, if allow_change_vote { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=8, if allow_add_option { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, min_choices.to_int64()) catch { _ => () }
  stmt.bind(index=10, max_choices.to_int64()) catch { _ => () }
  stmt.bind(index=11, opts_json) catch { _ => () }
  stmt.bind(index=12, creator.userid.to_int64()) catch { _ => () }
  stmt.bind(index=13, creator.nickname) catch { _ => () }
  stmt.bind(index=14, now) catch { _ => () }
  stmt.bind(index=15, now) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("create_template step: \{@debug.to_string(e)}")
  }
  self.get_custom_template(id).unwrap()
}

///|
pub fn Store::delete_custom_template(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM poll_templates WHERE id = ?1") catch {
    e =>
      raise @plugin_kit.Internal(
        "delete_template prepare: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("delete_template step: \{@debug.to_string(e)}")
  }
  let cstmt = self.conn.prepare("SELECT changes()") catch { _ => return false }
  defer (cstmt.finalize() catch { _ => () })
  if (cstmt.step() catch { _ => false }) {
    let n : Int64 = cstmt.column(index=0) catch { _ => 0L }
    n > 0L
  } else {
    false
  }
}

///|
pub fn Store::record_push_log(
  self : Store,
  poll_id : String,
  dialog_id : Int32,
  sent_by : Int32,
  sent_by_name : String,
  note : String,
  ok : Bool,
) -> Unit raise @plugin_kit.ApiFail {
  let id = "push_" + self.random_hex_sync(5)
  let now = @plugin_kit.now_ms()
  let stmt = self.conn.prepare(
    "INSERT INTO poll_push_logs(id, poll_id, dialog_id, sent_by, sent_by_name, note, ok, created_at) " +
    "VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
  ) catch {
    e =>
      raise @plugin_kit.Internal("record_push_log prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, poll_id) catch { _ => () }
  stmt.bind(index=3, dialog_id.to_int64()) catch { _ => () }
  stmt.bind(index=4, sent_by.to_int64()) catch { _ => () }
  stmt.bind(index=5, sent_by_name) catch { _ => () }
  stmt.bind(index=6, note) catch { _ => () }
  stmt.bind(index=7, if ok { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=8, now) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
fn Store::insert_seed_poll(
  self : Store,
  id : String,
  title : String,
  description : String,
  poll_type : String,
  anonymous : Bool,
  result_visibility : String,
  allow_add_option : Bool,
  min_choices : Int32,
  max_choices : Int32,
  deadline_at : String,
  public_enabled : Bool,
  share_token : String,
  target_user_ids : Array[Int32],
  created_by : Int32,
  created_by_name : String,
  created_at : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO polls(id, title, description, poll_type, status, anonymous, " +
    "result_visibility, allow_change_vote, allow_add_option, min_choices, max_choices, deadline_at, " +
    "confirmed_option_id, confirmed_at, public_enabled, public_mode, share_token, target_user_ids_json, " +
    "created_by, created_by_name, created_by_avatar, created_at, updated_at) " +
    "VALUES(?1, ?2, ?3, ?4, 'open', ?5, ?6, 1, ?7, ?8, ?9, ?10, '', '', ?11, 'vote', ?12, ?13, ?14, ?15, '', ?16, ?17)",
  ) catch {
    e => raise @plugin_kit.Internal("seed_poll prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, title) catch { _ => () }
  stmt.bind(index=3, description) catch { _ => () }
  stmt.bind(index=4, poll_type) catch { _ => () }
  stmt.bind(index=5, if anonymous { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=6, result_visibility) catch { _ => () }
  stmt.bind(index=7, if allow_add_option { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=8, min_choices.to_int64()) catch { _ => () }
  stmt.bind(index=9, max_choices.to_int64()) catch { _ => () }
  stmt.bind(index=10, deadline_at) catch { _ => () }
  stmt.bind(index=11, if public_enabled { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=12, share_token) catch { _ => () }
  stmt.bind(index=13, encode_int_array_json(target_user_ids)) catch { _ => () }
  stmt.bind(index=14, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=15, created_by_name) catch { _ => () }
  stmt.bind(index=16, created_at) catch { _ => () }
  stmt.bind(index=17, created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("seed_poll step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_seed_vote(
  self : Store,
  id : String,
  poll_id : String,
  voter_key : String,
  user_id : Int32,
  voter_name : String,
  department_name : String,
  sel : Array[String],
  ranked : Array[String],
  sched : Map[String, String],
  note : String,
  ts : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO poll_votes(id, poll_id, voter_key, voter_type, user_id, voter_name, voter_avatar, department_name, " +
    "client_fingerprint, selected_options_json, ranked_options_json, schedule_choices_json, note, created_at, updated_at) " +
    "VALUES(?1, ?2, ?3, 'user', ?4, ?5, '', ?6, '', ?7, ?8, ?9, ?10, ?11, ?12)",
  ) catch {
    e => raise @plugin_kit.Internal("seed_vote prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, poll_id) catch { _ => () }
  stmt.bind(index=3, voter_key) catch { _ => () }
  stmt.bind(index=4, user_id.to_int64()) catch { _ => () }
  stmt.bind(index=5, voter_name) catch { _ => () }
  stmt.bind(index=6, department_name) catch { _ => () }
  stmt.bind(index=7, encode_str_array_json(sel)) catch { _ => () }
  stmt.bind(index=8, encode_str_array_json(ranked)) catch { _ => () }
  stmt.bind(index=9, encode_str_map_json(sched)) catch { _ => () }
  stmt.bind(index=10, note) catch { _ => () }
  stmt.bind(index=11, ts) catch { _ => () }
  stmt.bind(index=12, ts) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("seed_vote step: \{@debug.to_string(e)}")
  }
}

///|
/// Backfill department snapshots & allow_add_option on existing seeded demo rows only.
fn Store::upgrade_seed_metadata(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.get_meta("seed_meta_v2") is Some(_) {
    return
  }
  let updates =
    #|UPDATE poll_votes SET department_name = '产品研发部' WHERE id IN ('vote_s1','vote_s3','vote_r1','vote_r3','vote_m1','vote_m4') AND department_name = '';
    #|UPDATE poll_votes SET department_name = '设计体验部' WHERE id IN ('vote_s2','vote_r2','vote_m2') AND department_name = '';
    #|UPDATE poll_votes SET department_name = '运营增长部' WHERE id IN ('vote_s4','vote_r4','vote_m3','vote_m5') AND department_name = '';
    #|UPDATE polls SET allow_add_option = 1 WHERE id = 'poll_seed_multiple' AND allow_add_option = 0;
  exec_sql(self.conn, updates)
  self.set_meta("seed_meta_v2", "1")
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.get_meta("seeded_v1") is Some(_) {
    return
  }
  if self.count_polls() > 0 {
    self.set_meta("seeded_v1", "1")
    return
  }

  let now = @plugin_kit.now_ms()
  let day_ms : Int64 = 86_400_000L
  let d1 = @plugin_kit.format_date_utc(now + 2L * day_ms)
  let d2 = @plugin_kit.format_date_utc(now + 3L * day_ms)
  let d3 = @plugin_kit.format_date_utc(now + 4L * day_ms)
  let dl_week = @plugin_kit.format_iso_ms(now + 7L * day_ms)
  let dl_10d = @plugin_kit.format_iso_ms(now + 10L * day_ms)

  self.with_immediate_tx(() => {
    // 1. Multi-date × time-slot schedule poll (publicly shareable)
    let p1 = "poll_seed_schedule"
    self.insert_seed_poll(
      p1,
      "下周产品架构评审会时间预约",
      "请各位参会同学逐格标记空闲状态，系统会自动汇总可用人数与推荐最佳时段，确认后将锁定会议时间。",
      "schedule",
      false,
      "always",
      false,
      1,
      1,
      dl_week,
      true,
      "demo-schedule-meet",
      [],
      9001,
      "林致远",
      now - 3_600_000L,
    )
    self.insert_option_row(
      "opt_s1",
      p1,
      {
        id: "opt_s1",
        label: "\{d1} 10:00-11:30",
        description: "线上会议室 A",
        slot_date: d1,
        start_time: "10:00",
        end_time: "11:30",
      },
      0,
    )
    self.insert_option_row(
      "opt_s2",
      p1,
      {
        id: "opt_s2",
        label: "\{d1} 15:00-16:30",
        description: "3F 灵感会议室",
        slot_date: d1,
        start_time: "15:00",
        end_time: "16:30",
      },
      1,
    )
    self.insert_option_row(
      "opt_s3",
      p1,
      {
        id: "opt_s3",
        label: "\{d2} 10:00-11:30",
        description: "3F 灵感会议室",
        slot_date: d2,
        start_time: "10:00",
        end_time: "11:30",
      },
      2,
    )
    self.insert_option_row(
      "opt_s4",
      p1,
      {
        id: "opt_s4",
        label: "\{d2} 14:30-16:00",
        description: "线上 + 会议室同步",
        slot_date: d2,
        start_time: "14:30",
        end_time: "16:00",
      },
      3,
    )
    self.insert_option_row(
      "opt_s5",
      p1,
      {
        id: "opt_s5",
        label: "\{d3} 10:30-12:00",
        description: "线上会议室 A",
        slot_date: d3,
        start_time: "10:30",
        end_time: "12:00",
      },
      4,
    )

    let sc1 : Map[String, String] = Map([
      ("opt_s1", "available"),
      ("opt_s2", "maybe"),
      ("opt_s3", "available"),
      ("opt_s4", "available"),
      ("opt_s5", "unavailable"),
    ])
    let sc2 : Map[String, String] = Map([
      ("opt_s1", "unavailable"),
      ("opt_s2", "available"),
      ("opt_s3", "available"),
      ("opt_s4", "maybe"),
      ("opt_s5", "available"),
    ])
    let sc3 : Map[String, String] = Map([
      ("opt_s1", "maybe"),
      ("opt_s2", "available"),
      ("opt_s3", "available"),
      ("opt_s4", "available"),
      ("opt_s5", "maybe"),
    ])
    let sc4 : Map[String, String] = Map([
      ("opt_s1", "available"),
      ("opt_s2", "unavailable"),
      ("opt_s3", "available"),
      ("opt_s4", "unavailable"),
      ("opt_s5", "available"),
    ])
    self.insert_seed_vote(
      "vote_s1", p1, "u:9001", 9001, "林致远", "产品研发部", [], [], sc1, "优先周中上午", now - 3_200_000L,
    )
    self.insert_seed_vote(
      "vote_s2", p1, "u:9002", 9002, "陈思琪", "设计体验部", [], [], sc2, "", now - 2_800_000L,
    )
    self.insert_seed_vote(
      "vote_s3", p1, "u:9003", 9003, "周明轩", "产品研发部", [], [], sc3, "都可以配合", now - 2_200_000L,
    )
    self.insert_seed_vote(
      "vote_s4", p1, "u:9004", 9004, "苏婉宁", "运营增长部", [], [], sc4, "", now - 1_500_000L,
    )

    // 2. Ranked-choice poll (Borda count)
    let p2 = "poll_seed_ranked"
    self.insert_seed_poll(
      p2,
      "季度团队外出目的地偏好排序",
      "按个人喜好从第 1 顺位到第 4 顺位进行排序，系统采用 Borda 计分制汇总综合得分与首选票数。",
      "ranked",
      false,
      "always",
      false,
      1,
      1,
      dl_10d,
      true,
      "demo-ranked-outing",
      [],
      9002,
      "陈思琪",
      now - 7_200_000L,
    )
    self.insert_option_row(
      "opt_r1",
      p2,
      {
        id: "opt_r1",
        label: "莫干山森林露营与轻徒步",
        description: "两天一夜，亲近自然与围炉夜话",
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      0,
    )
    self.insert_option_row(
      "opt_r2",
      p2,
      {
        id: "opt_r2",
        label: "厦门海滨环岛骑行慢游",
        description: "海风骑行、鼓浪屿漫步与海鲜晚餐",
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      1,
    )
    self.insert_option_row(
      "opt_r3",
      p2,
      {
        id: "opt_r3",
        label: "安吉竹海温泉度假村",
        description: "轻松休闲、温泉疗愈与团队桌游",
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      2,
    )
    self.insert_option_row(
      "opt_r4",
      p2,
      {
        id: "opt_r4",
        label: "成都美食文化探索行",
        description: "茶馆文化、非遗体验与地道川菜",
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      3,
    )
    self.insert_seed_vote(
      "vote_r1", p2, "u:9001", 9001, "林致远", "产品研发部", [], ["opt_r1", "opt_r3", "opt_r2", "opt_r4"], Map([]), "", now - 6_500_000L,
    )
    self.insert_seed_vote(
      "vote_r2", p2, "u:9002", 9002, "陈思琪", "设计体验部", [], ["opt_r2", "opt_r1", "opt_r4", "opt_r3"], Map([]), "", now - 6_000_000L,
    )
    self.insert_seed_vote(
      "vote_r3", p2, "u:9003", 9003, "周明轩", "产品研发部", [], ["opt_r1", "opt_r2", "opt_r3", "opt_r4"], Map([]), "", now - 5_400_000L,
    )
    self.insert_seed_vote(
      "vote_r4", p2, "u:9005", 9005, "陆嘉豪", "运营增长部", [], ["opt_r3", "opt_r1", "opt_r2", "opt_r4"], Map([]), "", now - 4_800_000L,
    )

    // 3. Anonymous multiple-choice poll (min 1, max 3, allow participants to add options)
    let p3 = "poll_seed_multiple"
    self.insert_seed_poll(
      p3,
      "下一期技术分享会（Tech Talk）主题征集",
      "匿名多选（每人可选 1~3 个最感兴趣的主题，支持现场补充新选题），得票前两名将安排在双周分享会中深入展开。",
      "multiple",
      true,
      "always",
      true,
      1,
      3,
      dl_week,
      false,
      "demo-techtalk-multi",
      [],
      9003,
      "周明轩",
      now - 10_800_000L,
    )
    self.insert_option_row(
      "opt_m1",
      p3,
      {
        id: "opt_m1",
        label: "AI Agent 工程化落地与评测实践",
        description: "工具调用稳定性、上下文压缩与回归基准",
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      0,
    )
    self.insert_option_row(
      "opt_m2",
      p3,
      {
        id: "opt_m2",
        label: "高并发 SQLite WAL 与边缘存储优化",
        description: "零运维轻量后端架构与读写并发调优",
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      1,
    )
    self.insert_option_row(
      "opt_m3",
      p3,
      {
        id: "opt_m3",
        label: "现代 Web 交互细节与无障碍设计规范",
        description: "动效退场、触屏适配与深浅色语义系统",
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      2,
    )
    self.insert_option_row(
      "opt_m4",
      p3,
      {
        id: "opt_m4",
        label: "自动化端到端测试与视觉回归流水线",
        description: "双端验证与 CI 降噪经验",
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      3,
    )
    self.insert_option_row(
      "opt_m5",
      p3,
      {
        id: "opt_m5",
        label: "容器镜像瘦身与多架构编译实战",
        description: "Distroless 静态二进制与缓存优化技巧",
        slot_date: "",
        start_time: "",
        end_time: "",
      },
      4,
    )
    self.insert_seed_vote(
      "vote_m1", p3, "u:9001", 9001, "林致远", "产品研发部", ["opt_m1", "opt_m2"], [], Map([]), "", now - 9_600_000L,
    )
    self.insert_seed_vote(
      "vote_m2", p3, "u:9002", 9002, "陈思琪", "设计体验部", ["opt_m1", "opt_m3", "opt_m4"], [], Map([]), "", now - 9_000_000L,
    )
    self.insert_seed_vote(
      "vote_m3", p3, "u:9004", 9004, "苏婉宁", "运营增长部", ["opt_m3", "opt_m4"], [], Map([]), "", now - 8_400_000L,
    )
    self.insert_seed_vote(
      "vote_m4", p3, "u:9005", 9005, "陆嘉豪", "产品研发部", ["opt_m1", "opt_m2", "opt_m5"], [], Map([]), "", now - 8_000_000L,
    )
    self.insert_seed_vote(
      "vote_m5", p3, "u:9006", 9006, "许知遥", "运营增长部", ["opt_m1", "opt_m5"], [], Map([]), "", now - 7_500_000L,
    )

    self.set_meta("seeded_v1", "1")
    self.set_meta("seed_meta_v2", "1")
  })
}
