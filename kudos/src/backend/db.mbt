///|
/// SQLite WAL persistence layer for DooTask Kudos & Culture.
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
fn col_i64(stmt : @sqlite3.Statement, index : Int32) -> Int64 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(n) => n
    @sqlite3.Real(f) => f.to_int64()
    _ => 0L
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
fn begin_immediate(conn : @sqlite3.Connection) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(conn, "BEGIN IMMEDIATE;")
}

///|
fn commit_tx(conn : @sqlite3.Connection) -> Unit raise @plugin_kit.ApiFail {
  exec_sql(conn, "COMMIT;")
}

///|
fn rollback_tx(conn : @sqlite3.Connection) -> Unit {
  exec_sql(conn, "ROLLBACK;") catch {
    _ => ()
  }
}

///|
/// Open SQLite database at `db_path`, enable WAL + PRAGMAs, create tables & idempotent seed data.
pub fn Store::open(
  db_path : String,
  uploads_dir~ : String = "/app/data/uploads",
  default_monthly_allowance~ : Int32 = 100,
  default_wall_dialog_id~ : Int32 = 0,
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
    #|CREATE TABLE IF NOT EXISTS kv_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS value_badges (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  name_en TEXT NOT NULL DEFAULT '',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  icon TEXT NOT NULL DEFAULT 'award',
    #|  color TEXT NOT NULL DEFAULT 'emerald',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS user_wallets (
    #|  user_id INTEGER PRIMARY KEY,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  user_avatar TEXT NOT NULL DEFAULT '',
    #|  earned_balance INTEGER NOT NULL DEFAULT 0,
    #|  total_earned INTEGER NOT NULL DEFAULT 0,
    #|  total_spent INTEGER NOT NULL DEFAULT 0,
    #|  last_seen_kudos_ms INTEGER NOT NULL DEFAULT 0,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS monthly_allowances (
    #|  user_id INTEGER NOT NULL,
    #|  year_month TEXT NOT NULL,
    #|  used_points INTEGER NOT NULL DEFAULT 0,
    #|  updated_at TEXT NOT NULL,
    #|  PRIMARY KEY (user_id, year_month)
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS kudos_posts (
    #|  id TEXT PRIMARY KEY,
    #|  sender_id INTEGER NOT NULL,
    #|  sender_name TEXT NOT NULL,
    #|  sender_avatar TEXT NOT NULL DEFAULT '',
    #|  badge_id TEXT NOT NULL,
    #|  points_each INTEGER NOT NULL,
    #|  total_points INTEGER NOT NULL,
    #|  recipient_count INTEGER NOT NULL DEFAULT 1,
    #|  message TEXT NOT NULL,
    #|  sync_to_wall INTEGER NOT NULL DEFAULT 1,
    #|  year_month TEXT NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  created_at_ms INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_kudos_posts_created ON kudos_posts(created_at_ms DESC);
    #|CREATE INDEX IF NOT EXISTS idx_kudos_posts_badge ON kudos_posts(badge_id, created_at_ms DESC);
    #|CREATE INDEX IF NOT EXISTS idx_kudos_posts_sender ON kudos_posts(sender_id, created_at_ms DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS kudos_recipients (
    #|  id TEXT PRIMARY KEY,
    #|  post_id TEXT NOT NULL REFERENCES kudos_posts(id) ON DELETE CASCADE,
    #|  recipient_id INTEGER NOT NULL,
    #|  recipient_name TEXT NOT NULL,
    #|  recipient_avatar TEXT NOT NULL DEFAULT '',
    #|  points INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  created_at_ms INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_kudos_rec_post ON kudos_recipients(post_id);
    #|CREATE INDEX IF NOT EXISTS idx_kudos_rec_user ON kudos_recipients(recipient_id, created_at_ms DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS kudos_reactions (
    #|  id TEXT PRIMARY KEY,
    #|  post_id TEXT NOT NULL REFERENCES kudos_posts(id) ON DELETE CASCADE,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL,
    #|  user_avatar TEXT NOT NULL DEFAULT '',
    #|  reaction_type TEXT NOT NULL,
    #|  bonus_points INTEGER NOT NULL DEFAULT 0,
    #|  year_month TEXT NOT NULL,
    #|  created_at TEXT NOT NULL,
    #|  UNIQUE(post_id, user_id, reaction_type)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_kudos_reactions_post ON kudos_reactions(post_id);
    #|
    #|CREATE TABLE IF NOT EXISTS kudos_comments (
    #|  id TEXT PRIMARY KEY,
    #|  post_id TEXT NOT NULL REFERENCES kudos_posts(id) ON DELETE CASCADE,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL,
    #|  user_avatar TEXT NOT NULL DEFAULT '',
    #|  content TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_kudos_comments_post ON kudos_comments(post_id, created_at ASC);
    #|
    #|CREATE TABLE IF NOT EXISTS reward_items (
    #|  id TEXT PRIMARY KEY,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT 'lifestyle',
    #|  icon TEXT NOT NULL DEFAULT 'gift',
    #|  image_file TEXT NOT NULL DEFAULT '',
    #|  image_mime TEXT NOT NULL DEFAULT '',
    #|  points_cost INTEGER NOT NULL,
    #|  stock INTEGER NOT NULL DEFAULT 0,
    #|  redeemed_count INTEGER NOT NULL DEFAULT 0,
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS redemptions (
    #|  id TEXT PRIMARY KEY,
    #|  reward_id TEXT NOT NULL,
    #|  reward_title TEXT NOT NULL,
    #|  reward_icon TEXT NOT NULL DEFAULT 'gift',
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL,
    #|  user_avatar TEXT NOT NULL DEFAULT '',
    #|  points_spent INTEGER NOT NULL,
    #|  quantity INTEGER NOT NULL DEFAULT 1,
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  user_note TEXT NOT NULL DEFAULT '',
    #|  voucher_code TEXT NOT NULL DEFAULT '',
    #|  admin_note TEXT NOT NULL DEFAULT '',
    #|  handled_by INTEGER NOT NULL DEFAULT 0,
    #|  handled_by_name TEXT NOT NULL DEFAULT '',
    #|  handled_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_redemptions_user ON redemptions(user_id, created_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_redemptions_status ON redemptions(status, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS point_ledger (
    #|  id TEXT PRIMARY KEY,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL,
    #|  delta INTEGER NOT NULL,
    #|  balance_after INTEGER NOT NULL,
    #|  kind TEXT NOT NULL,
    #|  ref_id TEXT NOT NULL DEFAULT '',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  created_at_ms INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_ledger_user ON point_ledger(user_id, created_at_ms DESC);
    #|CREATE INDEX IF NOT EXISTS idx_ledger_created ON point_ledger(created_at_ms DESC);
    ,
  )

  let store : Store = { conn, uploads_dir }

  if store.get_kv("monthly_allowance") is None {
    let limit = if default_monthly_allowance > 0 {
      default_monthly_allowance
    } else {
      100
    }
    store.set_kv("monthly_allowance", limit.to_string())
  }
  if store.get_kv("wall_dialog_id") is None && default_wall_dialog_id > 0 {
    store.set_kv("wall_dialog_id", default_wall_dialog_id.to_string())
    store.set_kv("wall_dialog_name", "文化赞赏墙 #\{default_wall_dialog_id}")
    store.set_kv("wall_sync_enabled", "true")
  }
  if store.get_kv("wall_sync_enabled") is None {
    store.set_kv("wall_sync_enabled", "true")
  }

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
pub fn Store::get_kv(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT value FROM kv_settings WHERE key = ?1") catch {
    e => raise @plugin_kit.Internal("prepare kv get failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(key)) catch { _ => () }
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
pub fn Store::get_settings(
  self : Store,
) -> CultureSettings raise @plugin_kit.ApiFail {
  let allowance_str = self.get_kv("monthly_allowance").unwrap_or("100")
  let monthly_allowance = @string.parse_int(allowance_str) catch { _ => 100 }
  let dialog_str = self.get_kv("wall_dialog_id").unwrap_or("0")
  let wall_dialog_id = @string.parse_int(dialog_str) catch { _ => 0 }
  let wall_dialog_name = self.get_kv("wall_dialog_name").unwrap_or("")
  let sync_raw = self.get_kv("wall_sync_enabled").unwrap_or("true")
  let wall_sync_enabled = sync_raw == "true" || sync_raw == "1"
  {
    monthly_allowance: if monthly_allowance > 0 {
      monthly_allowance
    } else {
      100
    },
    wall_dialog_id: if wall_dialog_id > 0 { wall_dialog_id } else { 0 },
    wall_dialog_name,
    wall_sync_enabled,
  }
}

///|
pub fn Store::update_settings(
  self : Store,
  monthly_allowance : Int32?,
  wall_dialog_id : Int32?,
  wall_dialog_name : String?,
  wall_sync_enabled : Bool?,
) -> CultureSettings raise @plugin_kit.ApiFail {
  match monthly_allowance {
    Some(v) => {
      if v < 10 || v > 10000 {
        raise @plugin_kit.BadRequest(
          "INVALID_ALLOWANCE",
          "每月赠予额度需在 10 至 10000 之间",
        )
      }
      self.set_kv("monthly_allowance", v.to_string())
    }
    None => ()
  }
  match wall_dialog_id {
    Some(did) => {
      let clean = if did > 0 { did } else { 0 }
      self.set_kv("wall_dialog_id", clean.to_string())
      if clean == 0 {
        self.set_kv("wall_dialog_name", "")
      }
    }
    None => ()
  }
  match wall_dialog_name {
    Some(name) => self.set_kv("wall_dialog_name", name.trim().to_owned())
    None => ()
  }
  match wall_sync_enabled {
    Some(b) => self.set_kv("wall_sync_enabled", if b { "true" } else { "false" })
    None => ()
  }
  self.get_settings()
}

///|
fn Store::count_table(
  self : Store,
  table : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM \{table}") catch {
    e => raise @plugin_kit.Internal("count failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    col_i32(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::upsert_wallet_credit(
  self : Store,
  user_id : Int32,
  user_name : String,
  user_avatar : String,
  delta : Int32,
  now_iso : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let sel = self.conn.prepare(
    "SELECT earned_balance, total_earned FROM user_wallets WHERE user_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("prepare wallet sel: \{@debug.to_string(e)}")
  }
  let mut existing = false
  let mut balance : Int32 = 0
  let mut total_earned : Int32 = 0
  try {
    sel.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
    if sel.step() {
      existing = true
      balance = col_i32(sel, 0)
      total_earned = col_i32(sel, 1)
    }
  } catch {
    e => {
      sel.finalize() catch { _ => () }
      raise @plugin_kit.Internal("step wallet sel: \{@debug.to_string(e)}")
    }
  }
  sel.finalize() catch { _ => () }

  let next_balance = balance + delta
  let next_earned = total_earned + delta
  if existing {
    let upd = self.conn.prepare(
      "UPDATE user_wallets SET user_name = CASE WHEN ?2 != '' THEN ?2 ELSE user_name END, user_avatar = CASE WHEN ?3 != '' THEN ?3 ELSE user_avatar END, earned_balance = ?4, total_earned = ?5, updated_at = ?6 WHERE user_id = ?1",
    ) catch {
      e =>
        raise @plugin_kit.Internal("prepare wallet upd: \{@debug.to_string(e)}")
    }
    defer (upd.finalize() catch { _ => () })
    upd.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
    upd.bind(index=2, @sqlite3.Text(user_name)) catch { _ => () }
    upd.bind(index=3, @sqlite3.Text(user_avatar)) catch { _ => () }
    upd.bind(index=4, @sqlite3.Integer(next_balance.to_int64())) catch {
      _ => ()
    }
    upd.bind(index=5, @sqlite3.Integer(next_earned.to_int64())) catch {
      _ => ()
    }
    upd.bind(index=6, @sqlite3.Text(now_iso)) catch { _ => () }
    let _ = upd.step() catch {
      e => raise @plugin_kit.Internal("step wallet upd: \{@debug.to_string(e)}")
    }
  } else {
    let ins = self.conn.prepare(
      "INSERT INTO user_wallets(user_id, user_name, user_avatar, earned_balance, total_earned, total_spent, last_seen_kudos_ms, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, ?6)",
    ) catch {
      e =>
        raise @plugin_kit.Internal("prepare wallet ins: \{@debug.to_string(e)}")
    }
    defer (ins.finalize() catch { _ => () })
    ins.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
    ins.bind(index=2, @sqlite3.Text(user_name)) catch { _ => () }
    ins.bind(index=3, @sqlite3.Text(user_avatar)) catch { _ => () }
    ins.bind(index=4, @sqlite3.Integer(next_balance.to_int64())) catch {
      _ => ()
    }
    ins.bind(index=5, @sqlite3.Integer(next_earned.to_int64())) catch {
      _ => ()
    }
    ins.bind(index=6, @sqlite3.Text(now_iso)) catch { _ => () }
    let _ = ins.step() catch {
      e => raise @plugin_kit.Internal("step wallet ins: \{@debug.to_string(e)}")
    }
  }
  next_balance
}

///|
fn Store::insert_ledger(
  self : Store,
  id : String,
  user_id : Int32,
  user_name : String,
  delta : Int32,
  balance_after : Int32,
  kind : String,
  ref_id : String,
  note : String,
  created_at : String,
  created_at_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO point_ledger(id, user_id, user_name, delta, balance_after, kind, ref_id, note, created_at, created_at_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
  ) catch {
    e => raise @plugin_kit.Internal("prepare ledger ins: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(user_name)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Integer(delta.to_int64())) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Integer(balance_after.to_int64())) catch {
    _ => ()
  }
  stmt.bind(index=6, @sqlite3.Text(kind)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Text(ref_id)) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Text(note)) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(created_at)) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Integer(created_at_ms)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("step ledger ins: \{@debug.to_string(e)}")
  }
}

///|
fn Store::get_monthly_used_raw(
  self : Store,
  user_id : Int32,
  year_month : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT used_points FROM monthly_allowances WHERE user_id = ?1 AND year_month = ?2",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "prepare allowance sel: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(year_month)) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    col_i32(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::set_monthly_used_raw(
  self : Store,
  user_id : Int32,
  year_month : String,
  used_points : Int32,
  now_iso : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO monthly_allowances(user_id, year_month, used_points, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(user_id, year_month) DO UPDATE SET used_points = excluded.used_points, updated_at = excluded.updated_at",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "prepare allowance upsert: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(year_month)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Integer(used_points.to_int64())) catch {
    _ => ()
  }
  stmt.bind(index=4, @sqlite3.Text(now_iso)) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "step allowance upsert: \{@debug.to_string(e)}",
      )
  }
}

///|
/// Idempotent first-startup seed: 5 enterprise value badges, 6 welfare rewards,
/// 6 realistic cross-department recognition posts (with reactions & comments),
/// and 2 redemption records (1 pending, 1 fulfilled).
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.get_kv("seeded") is Some("true") {
    return
  }
  if self.count_table("value_badges") > 0 {
    self.set_kv("seeded", "true")
    return
  }

  let now = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now)
  let ym = year_month_from_ms(now)
  let hour_ms : Int64 = 3_600_000L

  begin_immediate(self.conn)
  try {
    // 1. 5 Enterprise Value Badges
    let badges : Array[(String, String, String, String, String, String, Int32)] = [
      (
        "badge-customer-first",
        "客户第一",
        "Customer First",
        "站在客户视角解决问题，交付超越预期的体验与口碑",
        "heart-handshake",
        "emerald",
        1,
      ),
      (
        "badge-synergy",
        "极致协作",
        "Team Synergy",
        "主动补位、跨部门高效联动，把团队目标放在首位",
        "users",
        "blue",
        2,
      ),
      (
        "badge-tech-mastery",
        "技术攻坚",
        "Tech Mastery",
        "直面复杂瓶颈与性能难题，用工程实力打造可靠底座",
        "cpu",
        "violet",
        3,
      ),
      (
        "badge-ownership",
        "靠谱担当",
        "Ownership",
        "件件有着落、事事有回音，关键节点顶得住扛得稳",
        "shield-check",
        "amber",
        4,
      ),
      (
        "badge-innovation",
        "创新突破",
        "Innovation",
        "敢于打破惯性思维，用新工具与新方法成倍提效",
        "sparkles",
        "rose",
        5,
      ),
    ]
    for b in badges {
      let (id, name, name_en, desc, icon, color, order) = b
      let stmt = self.conn.prepare(
        "INSERT INTO value_badges(id, name, name_en, description, icon, color, sort_order, is_active, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?8)",
      ) catch {
        e => raise @plugin_kit.Internal("seed badge: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
      stmt.bind(index=2, @sqlite3.Text(name)) catch { _ => () }
      stmt.bind(index=3, @sqlite3.Text(name_en)) catch { _ => () }
      stmt.bind(index=4, @sqlite3.Text(desc)) catch { _ => () }
      stmt.bind(index=5, @sqlite3.Text(icon)) catch { _ => () }
      stmt.bind(index=6, @sqlite3.Text(color)) catch { _ => () }
      stmt.bind(index=7, @sqlite3.Integer(order.to_int64())) catch { _ => () }
      stmt.bind(index=8, @sqlite3.Text(now_iso)) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }

    // 2. 6 Welfare Mall Rewards
    let rewards : Array[(String, String, String, String, String, Int32, Int32, Int32, Int32)] = [
      (
        "reward-half-day-leave",
        "带薪半天假券",
        "凭券可预约任意工作日半天带薪休假，提前 1 天告知直属主管与 HR 即可生效。",
        "leave",
        "palmtree",
        200,
        15,
        0,
        1,
      ),
      (
        "reward-coffee-voucher",
        "精品咖啡下午茶券",
        "兑换星巴克 / Manner / 瑞幸大杯饮品及甜点套餐一份，行政核销后下发电子券码。",
        "lifestyle",
        "coffee",
        50,
        49,
        1,
        2,
      ),
      (
        "reward-ergo-subsidy",
        "机械键盘 / 工学椅补贴券",
        "可抵扣 500 元个人工位外设或人体工学椅采购费用，凭发票找行政报销核销。",
        "gear",
        "keyboard",
        300,
        8,
        0,
        3,
      ),
      (
        "reward-ceo-lunch",
        "与 CEO 共进午餐券",
        "与管理层一对一深度交流产品思考与职业规划，餐费由公司全额承担。",
        "experience",
        "utensils",
        180,
        4,
        0,
        4,
      ),
      (
        "reward-swag-box",
        "企业定制文化周边礼盒",
        "内含极简保温杯、定制重磅卫衣与极客贴纸套装，支持快递到家或前台自提。",
        "swag",
        "gift",
        120,
        19,
        1,
        5,
      ),
      (
        "reward-learning-fund",
        "技术书籍 / 课程学习基金",
        "可报销价值 200 元以内的专业书籍、线上技术专栏或行业大会门票。",
        "learning",
        "book-open",
        80,
        30,
        0,
        6,
      ),
    ]
    for r in rewards {
      let (id, title, desc, cat, icon, cost, stock, redeemed, order) = r
      let stmt = self.conn.prepare(
        "INSERT INTO reward_items(id, title, description, category, icon, image_file, image_mime, points_cost, stock, redeemed_count, is_active, sort_order, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, '', '', ?6, ?7, ?8, 1, ?9, ?10, ?10)",
      ) catch {
        e => raise @plugin_kit.Internal("seed reward: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
      stmt.bind(index=2, @sqlite3.Text(title)) catch { _ => () }
      stmt.bind(index=3, @sqlite3.Text(desc)) catch { _ => () }
      stmt.bind(index=4, @sqlite3.Text(cat)) catch { _ => () }
      stmt.bind(index=5, @sqlite3.Text(icon)) catch { _ => () }
      stmt.bind(index=6, @sqlite3.Integer(cost.to_int64())) catch { _ => () }
      stmt.bind(index=7, @sqlite3.Integer(stock.to_int64())) catch { _ => () }
      stmt.bind(index=8, @sqlite3.Integer(redeemed.to_int64())) catch {
        _ => ()
      }
      stmt.bind(index=9, @sqlite3.Integer(order.to_int64())) catch { _ => () }
      stmt.bind(index=10, @sqlite3.Text(now_iso)) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }

    // 3. 6 Realistic Cross-Department Kudos Posts
    // Demo users:
    // 9001 林知夏 (前端架构)
    // 9002 周明远 (后端基础架构)
    // 9003 陈思琪 (产品设计)
    // 9004 赵启航 (客户成功)
    // 9005 许若涵 (运营与行政)
    // 9006 吴景行 (SRE 运维)
    let posts : Array[
      (
        String,
        Int32,
        String,
        String,
        Int32,
        String,
        Int64,
        Array[(Int32, String)],
      ),
    ] = [
      (
        "kudos-seed-01",
        9004,
        "赵启航",
        "badge-customer-first",
        30,
        "凌晨陪大客户排查私有化部署的 SSO 回调配置，15 分钟定位到反代头缺失并输出了标准排障清单，客户 CTO 专门发邮件表扬！",
        now - 2L * hour_ms,
        [(9002, "周明远"), (9006, "吴景行")],
      ),
      (
        "kudos-seed-02",
        9003,
        "陈思琪",
        "badge-tech-mastery",
        50,
        "把工作台首屏冷启动耗时从 1.8s 压到了 320ms，移动端抽屉动画丝般顺滑，设计稿还原度 100%！",
        now - 6L * hour_ms,
        [(9001, "林知夏")],
      ),
      (
        "kudos-seed-03",
        9001,
        "林知夏",
        "badge-synergy",
        20,
        "新版组织文化激励方案在评审前主动拉齐 HR、研发和行政三方边界，一版过审没有任何返工，合作体验太棒了！",
        now - 14L * hour_ms,
        [(9003, "陈思琪"), (9005, "许若涵")],
      ),
      (
        "kudos-seed-04",
        9002,
        "周明远",
        "badge-ownership",
        30,
        "双十一流量高峰期间提前做了压测与限流演练，值守全程零告警零抖动，是大家最放心的后端盾牌。",
        now - 26L * hour_ms,
        [(9006, "吴景行")],
      ),
      (
        "kudos-seed-05",
        9005,
        "许若涵",
        "badge-innovation",
        20,
        "自研了一套自动化客户回访摘要脚本，把客户成功团队每周 6 小时的手工整理压缩到 10 分钟，还无私开源给了全组。",
        now - 38L * hour_ms,
        [(9004, "赵启航")],
      ),
      (
        "kudos-seed-06",
        9006,
        "吴景行",
        "badge-customer-first",
        30,
        "连续两周帮新入职的小伙伴细致整理权限开通和福利手册，还自费准备了欢迎咖啡卡片，团队氛围瞬间拉满！",
        now - 52L * hour_ms,
        [(9005, "许若涵")],
      ),
    ]

    for p in posts {
      let (pid, sid, sname, bid, pts_each, msg, ts_ms, recs) = p
      let created_iso = @plugin_kit.format_iso_ms(ts_ms)
      let p_ym = year_month_from_ms(ts_ms)
      let rec_cnt = recs.length()
      let total_pts = pts_each * rec_cnt
      let ins_p = self.conn.prepare(
        "INSERT INTO kudos_posts(id, sender_id, sender_name, sender_avatar, badge_id, points_each, total_points, recipient_count, message, sync_to_wall, year_month, created_at, created_at_ms) VALUES (?1, ?2, ?3, '', ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10, ?11)",
      ) catch {
        e => raise @plugin_kit.Internal("seed post: \{@debug.to_string(e)}")
      }
      defer (ins_p.finalize() catch { _ => () })
      ins_p.bind(index=1, @sqlite3.Text(pid)) catch { _ => () }
      ins_p.bind(index=2, @sqlite3.Integer(sid.to_int64())) catch { _ => () }
      ins_p.bind(index=3, @sqlite3.Text(sname)) catch { _ => () }
      ins_p.bind(index=4, @sqlite3.Text(bid)) catch { _ => () }
      ins_p.bind(index=5, @sqlite3.Integer(pts_each.to_int64())) catch {
        _ => ()
      }
      ins_p.bind(index=6, @sqlite3.Integer(total_pts.to_int64())) catch {
        _ => ()
      }
      ins_p.bind(index=7, @sqlite3.Integer(rec_cnt.to_int64())) catch {
        _ => ()
      }
      ins_p.bind(index=8, @sqlite3.Text(msg)) catch { _ => () }
      ins_p.bind(index=9, @sqlite3.Text(p_ym)) catch { _ => () }
      ins_p.bind(index=10, @sqlite3.Text(created_iso)) catch { _ => () }
      ins_p.bind(index=11, @sqlite3.Integer(ts_ms)) catch { _ => () }
      let _ = ins_p.step() catch { _ => false }

      // Track sender monthly allowance usage
      let prev_used = self.get_monthly_used_raw(sid, p_ym)
      self.set_monthly_used_raw(sid, p_ym, prev_used + total_pts, created_iso)

      // Recipients + wallets + ledger
      for idx, rec in recs {
        let (rid, rname) = rec
        let rec_row_id = "\{pid}-r\{idx}"
        let ins_r = self.conn.prepare(
          "INSERT INTO kudos_recipients(id, post_id, recipient_id, recipient_name, recipient_avatar, points, created_at, created_at_ms) VALUES (?1, ?2, ?3, ?4, '', ?5, ?6, ?7)",
        ) catch {
          e => raise @plugin_kit.Internal("seed rec: \{@debug.to_string(e)}")
        }
        defer (ins_r.finalize() catch { _ => () })
        ins_r.bind(index=1, @sqlite3.Text(rec_row_id)) catch { _ => () }
        ins_r.bind(index=2, @sqlite3.Text(pid)) catch { _ => () }
        ins_r.bind(index=3, @sqlite3.Integer(rid.to_int64())) catch { _ => () }
        ins_r.bind(index=4, @sqlite3.Text(rname)) catch { _ => () }
        ins_r.bind(index=5, @sqlite3.Integer(pts_each.to_int64())) catch {
          _ => ()
        }
        ins_r.bind(index=6, @sqlite3.Text(created_iso)) catch { _ => () }
        ins_r.bind(index=7, @sqlite3.Integer(ts_ms)) catch { _ => () }
        let _ = ins_r.step() catch { _ => false }

        let bal = self.upsert_wallet_credit(
          rid, rname, "", pts_each, created_iso,
        )
        self.insert_ledger(
          "led-\{pid}-\{idx}",
          rid,
          rname,
          pts_each,
          bal,
          "kudos_received",
          pid,
          "收到 \{sname} 的赞赏",
          created_iso,
          ts_ms,
        )
      }
    }

    // Additional historical balance credit for demo recipients so the 2 seeded redemptions have positive balances
    let hist_ts = now - 240L * hour_ms
    let hist_iso = @plugin_kit.format_iso_ms(hist_ts)
    let bal_9001 = self.upsert_wallet_credit(9001, "林知夏", "", 150, hist_iso)
    self.insert_ledger(
      "led-seed-hist-9001",
      9001,
      "林知夏",
      150,
      bal_9001,
      "kudos_received",
      "kudos-hist-01",
      "上月项目上线专项赞赏累计",
      hist_iso,
      hist_ts,
    )
    let bal_9006 = self.upsert_wallet_credit(9006, "吴景行", "", 120, hist_iso)
    self.insert_ledger(
      "led-seed-hist-9006",
      9006,
      "吴景行",
      120,
      bal_9006,
      "kudos_received",
      "kudos-hist-02",
      "上月稳定性保障专项赞赏累计",
      hist_iso,
      hist_ts,
    )

    // 4. Reactions & Comments on seeded posts
    let seed_reactions : Array[(String, String, Int32, String, String, Int32)] = [
      ("react-s1", "kudos-seed-01", 9001, "林知夏", "salute", 5),
      ("react-s2", "kudos-seed-01", 9003, "陈思琪", "applause", 0),
      ("react-s3", "kudos-seed-02", 9002, "周明远", "salute", 5),
      ("react-s4", "kudos-seed-02", 9004, "赵启航", "cheer", 0),
      ("react-s5", "kudos-seed-03", 9006, "吴景行", "applause", 0),
      ("react-s6", "kudos-seed-04", 9003, "陈思琪", "salute", 0),
    ]
    for sr in seed_reactions {
      let (rid, pid, uid, uname, rtype, bonus) = sr
      let stmt = self.conn.prepare(
        "INSERT INTO kudos_reactions(id, post_id, user_id, user_name, user_avatar, reaction_type, bonus_points, year_month, created_at) VALUES (?1, ?2, ?3, ?4, '', ?5, ?6, ?7, ?8)",
      ) catch {
        e => raise @plugin_kit.Internal("seed react: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, @sqlite3.Text(rid)) catch { _ => () }
      stmt.bind(index=2, @sqlite3.Text(pid)) catch { _ => () }
      stmt.bind(index=3, @sqlite3.Integer(uid.to_int64())) catch { _ => () }
      stmt.bind(index=4, @sqlite3.Text(uname)) catch { _ => () }
      stmt.bind(index=5, @sqlite3.Text(rtype)) catch { _ => () }
      stmt.bind(index=6, @sqlite3.Integer(bonus.to_int64())) catch { _ => () }
      stmt.bind(index=7, @sqlite3.Text(ym)) catch { _ => () }
      stmt.bind(index=8, @sqlite3.Text(now_iso)) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }

    let seed_comments : Array[(String, String, Int32, String, String, Int64)] = [
      (
        "cmt-s1",
        "kudos-seed-01",
        9001,
        "林知夏",
        "凌晨响应太敬业了，致敬两位大佬！",
        now - hour_ms,
      ),
      (
        "cmt-s2",
        "kudos-seed-02",
        9005,
        "许若涵",
        "实测打开秒开，同事们都说体验升级特别明显。",
        now - 4L * hour_ms,
      ),
      (
        "cmt-s3",
        "kudos-seed-03",
        9004,
        "赵启航",
        "跨部门丝滑协同的典范，必须点赞！",
        now - 10L * hour_ms,
      ),
    ]
    for sc in seed_comments {
      let (cid, pid, uid, uname, content, ts) = sc
      let stmt = self.conn.prepare(
        "INSERT INTO kudos_comments(id, post_id, user_id, user_name, user_avatar, content, created_at) VALUES (?1, ?2, ?3, ?4, '', ?5, ?6)",
      ) catch {
        e => raise @plugin_kit.Internal("seed cmt: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, @sqlite3.Text(cid)) catch { _ => () }
      stmt.bind(index=2, @sqlite3.Text(pid)) catch { _ => () }
      stmt.bind(index=3, @sqlite3.Integer(uid.to_int64())) catch { _ => () }
      stmt.bind(index=4, @sqlite3.Text(uname)) catch { _ => () }
      stmt.bind(index=5, @sqlite3.Text(content)) catch { _ => () }
      stmt.bind(index=6, @sqlite3.Text(@plugin_kit.format_iso_ms(ts))) catch {
        _ => ()
      }
      let _ = stmt.step() catch { _ => false }
    }

    // 5. 2 Redemption Records (1 pending, 1 fulfilled)
    // Pending: 9001 redeemed reward-coffee-voucher (50 pts)
    let r1_ts = now - 3L * hour_ms
    let r1_iso = @plugin_kit.format_iso_ms(r1_ts)
    exec_sql(
      self.conn,
      "UPDATE user_wallets SET earned_balance = earned_balance - 50, total_spent = total_spent + 50, updated_at = '\{r1_iso}' WHERE user_id = 9001;",
    )
    let ins_rd1 = self.conn.prepare(
      "INSERT INTO redemptions(id, reward_id, reward_title, reward_icon, user_id, user_name, user_avatar, points_spent, quantity, status, user_note, voucher_code, admin_note, handled_by, handled_by_name, handled_at, created_at, updated_at) VALUES ('redeem-seed-01', 'reward-coffee-voucher', '精品咖啡下午茶券', 'coffee', 9001, '林知夏', '', 50, 1, 'pending', '想要 Manner 冰桂花拿铁大杯，谢谢行政小姐姐', '', '', 0, '', '', ?1, ?1)",
    ) catch {
      e => raise @plugin_kit.Internal("seed redeem1: \{@debug.to_string(e)}")
    }
    defer (ins_rd1.finalize() catch { _ => () })
    ins_rd1.bind(index=1, @sqlite3.Text(r1_iso)) catch { _ => () }
    let _ = ins_rd1.step() catch { _ => false }
    self.insert_ledger(
      "led-redeem-seed-01",
      9001,
      "林知夏",
      -50,
      150,
      "reward_redeemed",
      "redeem-seed-01",
      "兑换福利：精品咖啡下午茶券 × 1",
      r1_iso,
      r1_ts,
    )

    // Fulfilled: 9006 redeemed reward-swag-box (120 pts)
    let r2_ts = now - 20L * hour_ms
    let r2_iso = @plugin_kit.format_iso_ms(r2_ts)
    let r2_handled_iso = @plugin_kit.format_iso_ms(now - 16L * hour_ms)
    exec_sql(
      self.conn,
      "UPDATE user_wallets SET earned_balance = earned_balance - 120, total_spent = total_spent + 120, updated_at = '\{r2_iso}' WHERE user_id = 9006;",
    )
    let ins_rd2 = self.conn.prepare(
      "INSERT INTO redemptions(id, reward_id, reward_title, reward_icon, user_id, user_name, user_avatar, points_spent, quantity, status, user_note, voucher_code, admin_note, handled_by, handled_by_name, handled_at, created_at, updated_at) VALUES ('redeem-seed-02', 'reward-swag-box', '企业定制文化周边礼盒', 'gift', 9006, '吴景行', '', 120, 1, 'fulfilled', '卫衣尺码 L，前台自提即可', 'DT-SWAG-2026-088', '已备好 L 码礼盒放在 B 座 3 楼前台，随时来领', 9005, '许若涵', ?2, ?1, ?2)",
    ) catch {
      e => raise @plugin_kit.Internal("seed redeem2: \{@debug.to_string(e)}")
    }
    defer (ins_rd2.finalize() catch { _ => () })
    ins_rd2.bind(index=1, @sqlite3.Text(r2_iso)) catch { _ => () }
    ins_rd2.bind(index=2, @sqlite3.Text(r2_handled_iso)) catch { _ => () }
    let _ = ins_rd2.step() catch { _ => false }
    self.insert_ledger(
      "led-redeem-seed-02",
      9006,
      "吴景行",
      -120,
      60,
      "reward_redeemed",
      "redeem-seed-02",
      "兑换福利：企业定制文化周边礼盒 × 1",
      r2_iso,
      r2_ts,
    )

    self.set_kv("seeded", "true")
    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
}

///|
pub fn Store::list_badges(
  self : Store,
  include_inactive~ : Bool = false,
) -> Array[ValueBadge] raise @plugin_kit.ApiFail {
  let sql = if include_inactive {
    "SELECT id, name, name_en, description, icon, color, sort_order, is_active, created_at, updated_at FROM value_badges ORDER BY sort_order ASC, created_at ASC"
  } else {
    "SELECT id, name, name_en, description, icon, color, sort_order, is_active, created_at, updated_at FROM value_badges WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list badges: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[ValueBadge] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      name_en: col_str(stmt, 2),
      description: col_str(stmt, 3),
      icon: col_str(stmt, 4),
      color: col_str(stmt, 5),
      sort_order: col_i32(stmt, 6),
      is_active: col_bool(stmt, 7),
      created_at: col_str(stmt, 8),
      updated_at: col_str(stmt, 9),
    })
  }
  out
}

///|
pub fn Store::get_badge(
  self : Store,
  id : String,
) -> ValueBadge? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, name, name_en, description, icon, color, sort_order, is_active, created_at, updated_at FROM value_badges WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get badge: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      name_en: col_str(stmt, 2),
      description: col_str(stmt, 3),
      icon: col_str(stmt, 4),
      color: col_str(stmt, 5),
      sort_order: col_i32(stmt, 6),
      is_active: col_bool(stmt, 7),
      created_at: col_str(stmt, 8),
      updated_at: col_str(stmt, 9),
    })
  } else {
    None
  }
}

///|
pub fn Store::create_badge(
  self : Store,
  id : String,
  name : String,
  name_en : String,
  description : String,
  icon : String,
  color : String,
  sort_order : Int32,
) -> ValueBadge raise @plugin_kit.ApiFail {
  let clean_name = name.trim().to_owned()
  if clean_name == "" {
    raise @plugin_kit.BadRequest("INVALID_BADGE", "价值观徽章名称不能为空")
  }
  let clean_icon = sanitize_badge_icon(icon)
  let clean_color = sanitize_badge_color(color)
  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT INTO value_badges(id, name, name_en, description, icon, color, sort_order, is_active, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?8)",
  ) catch {
    e => raise @plugin_kit.Internal("create badge: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(clean_name)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(name_en.trim().to_owned())) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(description.trim().to_owned())) catch {
    _ => ()
  }
  stmt.bind(index=5, @sqlite3.Text(clean_icon)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(clean_color)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Integer(sort_order.to_int64())) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Text(now_iso)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("step create badge: \{@debug.to_string(e)}")
  }
  self.get_badge(id).unwrap()
}

///|
pub fn Store::update_badge(
  self : Store,
  id : String,
  name : String?,
  name_en : String?,
  description : String?,
  icon : String?,
  color : String?,
  sort_order : Int32?,
  is_active : Bool?,
) -> ValueBadge raise @plugin_kit.ApiFail {
  let cur = match self.get_badge(id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("价值观徽章不存在")
  }
  let next_name = match name {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => cur.name
  }
  let next_name_en = match name_en {
    Some(s) => s.trim().to_owned()
    None => cur.name_en
  }
  let next_desc = match description {
    Some(s) => s.trim().to_owned()
    None => cur.description
  }
  let next_icon = match icon {
    Some(s) if s.trim().to_owned() != "" => sanitize_badge_icon(s)
    _ => cur.icon
  }
  let next_color = match color {
    Some(s) if s.trim().to_owned() != "" => sanitize_badge_color(s)
    _ => cur.color
  }
  let next_order = sort_order.unwrap_or(cur.sort_order)
  let next_active = is_active.unwrap_or(cur.is_active)
  let now_iso = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE value_badges SET name = ?2, name_en = ?3, description = ?4, icon = ?5, color = ?6, sort_order = ?7, is_active = ?8, updated_at = ?9 WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("update badge: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(next_name)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(next_name_en)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(next_desc)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(next_icon)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(next_color)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Integer(next_order.to_int64())) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Integer(bool_i64(next_active))) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(now_iso)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("step update badge: \{@debug.to_string(e)}")
  }
  self.get_badge(id).unwrap()
}

///|
pub fn Store::delete_badge(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_badge(id) is None {
    raise @plugin_kit.NotFound("价值观徽章不存在")
  }
  let chk = self.conn.prepare(
    "SELECT COUNT(*) FROM kudos_posts WHERE badge_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("chk badge usage: \{@debug.to_string(e)}")
  }
  let mut used_cnt : Int32 = 0
  try {
    chk.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
    if chk.step() {
      used_cnt = col_i32(chk, 0)
    }
  } catch {
    _ => ()
  }
  chk.finalize() catch { _ => () }

  if used_cnt > 0 {
    let stmt = self.conn.prepare(
      "UPDATE value_badges SET is_active = 0, updated_at = ?2 WHERE id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("soft del badge: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
    stmt.bind(index=2, @sqlite3.Text(@plugin_kit.now_iso())) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  } else {
    let stmt = self.conn.prepare("DELETE FROM value_badges WHERE id = ?1") catch {
      e => raise @plugin_kit.Internal("del badge: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  }
}

///|
/// Get user's wallet & monthly allowance summary.
pub fn Store::get_user_wallet_summary(
  self : Store,
  user_id : Int32,
  is_admin : Bool,
  now_ms~ : Int64 = 0L,
) -> UserWalletSummary raise @plugin_kit.ApiFail {
  let eff_ms = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let ym = year_month_from_ms(eff_ms)
  let settings = self.get_settings()
  let monthly_limit = settings.monthly_allowance
  let monthly_used = self.get_monthly_used_raw(user_id, ym)
  let monthly_remaining = if monthly_limit > monthly_used {
    monthly_limit - monthly_used
  } else {
    0
  }

  let mut earned_balance : Int32 = 0
  let mut total_earned : Int32 = 0
  let mut total_spent : Int32 = 0
  let mut last_seen_ms : Int64 = 0L
  let w_stmt = self.conn.prepare(
    "SELECT earned_balance, total_earned, total_spent, last_seen_kudos_ms FROM user_wallets WHERE user_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("wallet sel: \{@debug.to_string(e)}")
  }
  defer (w_stmt.finalize() catch { _ => () })
  w_stmt.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
  if (w_stmt.step() catch { _ => false }) {
    earned_balance = col_i32(w_stmt, 0)
    total_earned = col_i32(w_stmt, 1)
    total_spent = col_i32(w_stmt, 2)
    last_seen_ms = col_i64(w_stmt, 3)
  }

  // Count unseen received kudos
  let unseen_stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM kudos_recipients WHERE recipient_id = ?1 AND created_at_ms > ?2",
  ) catch {
    e => raise @plugin_kit.Internal("unseen sel: \{@debug.to_string(e)}")
  }
  defer (unseen_stmt.finalize() catch { _ => () })
  unseen_stmt.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch {
    _ => ()
  }
  unseen_stmt.bind(index=2, @sqlite3.Integer(last_seen_ms)) catch { _ => () }
  let unseen_kudos = if (unseen_stmt.step() catch { _ => false }) {
    col_i32(unseen_stmt, 0)
  } else {
    0
  }

  // Count pending redemptions (for admin: all pending; for employee: own pending)
  let pend_sql = if is_admin {
    "SELECT COUNT(*) FROM redemptions WHERE status = 'pending'"
  } else {
    "SELECT COUNT(*) FROM redemptions WHERE status = 'pending' AND user_id = ?1"
  }
  let pend_stmt = self.conn.prepare(pend_sql) catch {
    e => raise @plugin_kit.Internal("pend sel: \{@debug.to_string(e)}")
  }
  defer (pend_stmt.finalize() catch { _ => () })
  if !is_admin {
    pend_stmt.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch {
      _ => ()
    }
  }
  let pending_redemptions = if (pend_stmt.step() catch { _ => false }) {
    col_i32(pend_stmt, 0)
  } else {
    0
  }

  // Team monthly kudos stats
  let team_stmt = self.conn.prepare(
    "SELECT COUNT(*), COALESCE(SUM(total_points), 0) FROM kudos_posts WHERE year_month = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("team month sel: \{@debug.to_string(e)}")
  }
  defer (team_stmt.finalize() catch { _ => () })
  team_stmt.bind(index=1, @sqlite3.Text(ym)) catch { _ => () }
  let mut team_month_kudos : Int32 = 0
  let mut team_month_points : Int32 = 0
  if (team_stmt.step() catch { _ => false }) {
    team_month_kudos = col_i32(team_stmt, 0)
    team_month_points = col_i32(team_stmt, 1)
  }

  let badge_count = if is_admin {
    unseen_kudos + pending_redemptions
  } else {
    unseen_kudos
  }

  {
    year_month: ym,
    monthly_limit,
    monthly_used,
    monthly_remaining,
    earned_balance,
    total_earned,
    total_spent,
    unseen_kudos,
    pending_redemptions,
    badge_count,
    team_month_kudos,
    team_month_points,
  }
}

///|
pub fn Store::mark_kudos_seen(
  self : Store,
  user_id : Int32,
  user_name : String,
  user_avatar : String,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now)
  let stmt = self.conn.prepare(
    "INSERT INTO user_wallets(user_id, user_name, user_avatar, earned_balance, total_earned, total_spent, last_seen_kudos_ms, updated_at) VALUES (?1, ?2, ?3, 0, 0, 0, ?4, ?5) ON CONFLICT(user_id) DO UPDATE SET last_seen_kudos_ms = excluded.last_seen_kudos_ms, user_name = CASE WHEN excluded.user_name != '' THEN excluded.user_name ELSE user_wallets.user_name END, user_avatar = CASE WHEN excluded.user_avatar != '' THEN excluded.user_avatar ELSE user_wallets.user_avatar END, updated_at = excluded.updated_at",
  ) catch {
    e => raise @plugin_kit.Internal("mark seen: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(user_name)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(user_avatar)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Integer(now)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(now_iso)) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::get_all_participant_user_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT DISTINCT user_id FROM user_wallets WHERE user_id > 0",
  ) catch {
    e => raise @plugin_kit.Internal("participants sel: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let ids : Array[Int32] = []
  while (stmt.step() catch { _ => false }) {
    let uid = col_i32(stmt, 0)
    if uid > 0 {
      ids.push(uid)
    }
  }
  ids
}

///|
fn Store::load_post_recipients(
  self : Store,
  post_id : String,
) -> Array[KudosRecipient] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT recipient_id, recipient_name, recipient_avatar, points FROM kudos_recipients WHERE post_id = ?1 ORDER BY rowid ASC",
  ) catch {
    e => raise @plugin_kit.Internal("load recs: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(post_id)) catch { _ => () }
  let out : Array[KudosRecipient] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      recipient_id: col_i32(stmt, 0),
      recipient_name: col_str(stmt, 1),
      recipient_avatar: col_str(stmt, 2),
      points: col_i32(stmt, 3),
    })
  }
  out
}

///|
fn Store::load_post_reactions(
  self : Store,
  post_id : String,
) -> Array[KudosReactionItem] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, post_id, user_id, user_name, user_avatar, reaction_type, bonus_points, created_at FROM kudos_reactions WHERE post_id = ?1 ORDER BY created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("load reacts: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(post_id)) catch { _ => () }
  let out : Array[KudosReactionItem] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      post_id: col_str(stmt, 1),
      user_id: col_i32(stmt, 2),
      user_name: col_str(stmt, 3),
      user_avatar: col_str(stmt, 4),
      reaction_type: col_str(stmt, 5),
      bonus_points: col_i32(stmt, 6),
      created_at: col_str(stmt, 7),
    })
  }
  out
}

///|
fn Store::load_post_comments(
  self : Store,
  post_id : String,
) -> Array[KudosComment] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, post_id, user_id, user_name, user_avatar, content, created_at FROM kudos_comments WHERE post_id = ?1 ORDER BY created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("load cmts: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(post_id)) catch { _ => () }
  let out : Array[KudosComment] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      post_id: col_str(stmt, 1),
      user_id: col_i32(stmt, 2),
      user_name: col_str(stmt, 3),
      user_avatar: col_str(stmt, 4),
      content: col_str(stmt, 5),
      created_at: col_str(stmt, 6),
    })
  }
  out
}

///|
pub fn Store::get_kudos_post(
  self : Store,
  post_id : String,
) -> KudosPost? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    #|SELECT p.id, p.sender_id, p.sender_name, p.sender_avatar, p.badge_id,
    #|       COALESCE(b.name, '组织赞赏'), COALESCE(b.name_en, 'Kudos'),
    #|       COALESCE(b.icon, 'award'), COALESCE(b.color, 'emerald'),
    #|       p.points_each, p.total_points, p.recipient_count, p.message,
    #|       p.sync_to_wall, p.year_month, p.created_at, p.created_at_ms
    #|FROM kudos_posts p
    #|LEFT JOIN value_badges b ON b.id = p.badge_id
    #|WHERE p.id = ?1
    ,
  ) catch {
    e => raise @plugin_kit.Internal("get post: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(post_id)) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  let recipients = self.load_post_recipients(post_id)
  let reactions = self.load_post_reactions(post_id)
  let comments = self.load_post_comments(post_id)
  let rec_cnt = col_i32(stmt, 11)
  let mut bonus_total : Int32 = 0
  for r in reactions {
    bonus_total = bonus_total + r.bonus_points * rec_cnt
  }
  Some({
    id: col_str(stmt, 0),
    sender_id: col_i32(stmt, 1),
    sender_name: col_str(stmt, 2),
    sender_avatar: col_str(stmt, 3),
    badge_id: col_str(stmt, 4),
    badge_name: col_str(stmt, 5),
    badge_name_en: col_str(stmt, 6),
    badge_icon: col_str(stmt, 7),
    badge_color: col_str(stmt, 8),
    points_each: col_i32(stmt, 9),
    total_points: col_i32(stmt, 10),
    bonus_points_total: bonus_total,
    recipient_count: rec_cnt,
    message: col_str(stmt, 12),
    sync_to_wall: col_bool(stmt, 13),
    year_month: col_str(stmt, 14),
    created_at: col_str(stmt, 15),
    created_at_ms: col_i64(stmt, 16),
    recipients,
    reactions,
    comments,
  })
}

///|
pub fn Store::list_kudos_posts(
  self : Store,
  badge_id~ : String = "",
  keyword~ : String = "",
  mine_user_id~ : Int32 = 0,
  limit~ : Int32 = 100,
) -> Array[KudosPost] raise @plugin_kit.ApiFail {
  let eff_limit = if limit > 0 && limit <= 200 { limit } else { 100 }
  let stmt = self.conn.prepare(
    #|SELECT p.id, p.sender_id, p.sender_name, p.sender_avatar, p.badge_id,
    #|       COALESCE(b.name, '组织赞赏'), COALESCE(b.name_en, 'Kudos'),
    #|       COALESCE(b.icon, 'award'), COALESCE(b.color, 'emerald'),
    #|       p.points_each, p.total_points, p.recipient_count, p.message,
    #|       p.sync_to_wall, p.year_month, p.created_at, p.created_at_ms
    #|FROM kudos_posts p
    #|LEFT JOIN value_badges b ON b.id = p.badge_id
    #|WHERE (?1 = '' OR p.badge_id = ?1)
    #|ORDER BY p.created_at_ms DESC
    #|LIMIT ?2
    ,
  ) catch {
    e => raise @plugin_kit.Internal("list posts: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let clean_badge = badge_id.trim().to_owned()
  let kw = keyword.trim().to_owned().to_lower()
  stmt.bind(index=1, @sqlite3.Text(clean_badge)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Integer(eff_limit.to_int64())) catch { _ => () }

  let raw_rows : Array[KudosPost] = []
  while (stmt.step() catch { _ => false }) {
    let pid = col_str(stmt, 0)
    raw_rows.push({
      id: pid,
      sender_id: col_i32(stmt, 1),
      sender_name: col_str(stmt, 2),
      sender_avatar: col_str(stmt, 3),
      badge_id: col_str(stmt, 4),
      badge_name: col_str(stmt, 5),
      badge_name_en: col_str(stmt, 6),
      badge_icon: col_str(stmt, 7),
      badge_color: col_str(stmt, 8),
      points_each: col_i32(stmt, 9),
      total_points: col_i32(stmt, 10),
      bonus_points_total: 0,
      recipient_count: col_i32(stmt, 11),
      message: col_str(stmt, 12),
      sync_to_wall: col_bool(stmt, 13),
      year_month: col_str(stmt, 14),
      created_at: col_str(stmt, 15),
      created_at_ms: col_i64(stmt, 16),
      recipients: [],
      reactions: [],
      comments: [],
    })
  }

  let out : Array[KudosPost] = []
  for row in raw_rows {
    let recipients = self.load_post_recipients(row.id)
    if mine_user_id > 0 {
      let mut involves_me = row.sender_id == mine_user_id
      if !involves_me {
        for r in recipients {
          if r.recipient_id == mine_user_id {
            involves_me = true
            break
          }
        }
      }
      if !involves_me {
        continue
      }
    }
    if kw != "" {
      let mut matched = row.message.to_lower().contains(kw) ||
        row.sender_name.to_lower().contains(kw) ||
        row.badge_name.to_lower().contains(kw)
      if !matched {
        for r in recipients {
          if r.recipient_name.to_lower().contains(kw) {
            matched = true
            break
          }
        }
      }
      if !matched {
        continue
      }
    }
    let reactions = self.load_post_reactions(row.id)
    let comments = self.load_post_comments(row.id)
    let mut bonus_total : Int32 = 0
    for rx in reactions {
      bonus_total = bonus_total + rx.bonus_points * row.recipient_count
    }
    out.push({
      ..row,
      bonus_points_total: bonus_total,
      recipients,
      reactions,
      comments,
    })
  }
  out
}

///|
/// Atomically send kudos to 1 or more colleagues under SQLite BEGIN IMMEDIATE lock.
/// Enforces:
/// - Self-kudos forbidden -> HTTP 400 SELF_KUDOS_FORBIDDEN
/// - Monthly allowance exceeded -> HTTP 409 ALLOWANCE_EXCEEDED
pub fn Store::create_kudos(
  self : Store,
  post_id : String,
  sender : AuthUser,
  recipients : Array[UserLite],
  badge_id : String,
  points_each : Int32,
  message : String,
  sync_to_wall : Bool,
  now_ms~ : Int64 = 0L,
) -> KudosPost raise @plugin_kit.ApiFail {
  let clean_msg = message.trim().to_owned()
  if clean_msg == "" {
    raise @plugin_kit.BadRequest("EMPTY_MESSAGE", "请填写具体的赞赏事迹")
  }
  if points_each <= 0 || points_each > 1000 {
    raise @plugin_kit.BadRequest(
      "INVALID_POINTS",
      "单人赠予积分需在 1 至 1000 之间",
    )
  }

  // Deduplicate recipients and strictly forbid self-kudos
  let dedup : Array[UserLite] = []
  let seen : Array[Int32] = []
  for r in recipients {
    if r.userid <= 0 {
      continue
    }
    if r.userid == sender.userid {
      raise @plugin_kit.BadRequest(
        "SELF_KUDOS_FORBIDDEN",
        "不能给自己发送赞赏，请把赞赏送给身边的同事",
      )
    }
    if !seen.contains(r.userid) {
      seen.push(r.userid)
      dedup.push(r)
    }
  }
  if dedup.is_empty() {
    raise @plugin_kit.BadRequest(
      "RECIPIENTS_REQUIRED",
      "请至少选择 1 位同事作为赞赏对象",
    )
  }

  let badge = match self.get_badge(badge_id) {
    Some(b) if b.is_active => b
    Some(_) =>
      raise @plugin_kit.BadRequest("BADGE_INACTIVE", "所选价值观徽章已停用")
    None => raise @plugin_kit.BadRequest("BADGE_NOT_FOUND", "价值观徽章不存在")
  }

  let eff_ms = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let now_iso = @plugin_kit.format_iso_ms(eff_ms)
  let ym = year_month_from_ms(eff_ms)
  let rec_count = dedup.length()
  let total_cost = points_each * rec_count

  begin_immediate(self.conn)
  try {
    let settings = self.get_settings()
    let limit = settings.monthly_allowance
    let used = self.get_monthly_used_raw(sender.userid, ym)
    let remaining = if limit > used { limit - used } else { 0 }
    if used + total_cost > limit {
      raise @plugin_kit.Conflict(
        "ALLOWANCE_EXCEEDED",
        "本月可赠予额度不足：需要 \{total_cost} 积分，当前仅剩 \{remaining} / \{limit} 积分",
      )
    }

    // Deduct sender monthly allowance
    self.set_monthly_used_raw(sender.userid, ym, used + total_cost, now_iso)

    // Ensure sender wallet row exists (keeps profile fresh)
    let _ = self.upsert_wallet_credit(
      sender.userid,
      sender.nickname,
      sender.avatar,
      0,
      now_iso,
    )

    // Insert kudos post
    let ins_p = self.conn.prepare(
      "INSERT INTO kudos_posts(id, sender_id, sender_name, sender_avatar, badge_id, points_each, total_points, recipient_count, message, sync_to_wall, year_month, created_at, created_at_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
    ) catch {
      e => raise @plugin_kit.Internal("ins post: \{@debug.to_string(e)}")
    }
    defer (ins_p.finalize() catch { _ => () })
    ins_p.bind(index=1, @sqlite3.Text(post_id)) catch { _ => () }
    ins_p.bind(index=2, @sqlite3.Integer(sender.userid.to_int64())) catch {
      _ => ()
    }
    ins_p.bind(index=3, @sqlite3.Text(sender.nickname)) catch { _ => () }
    ins_p.bind(index=4, @sqlite3.Text(sender.avatar)) catch { _ => () }
    ins_p.bind(index=5, @sqlite3.Text(badge.id)) catch { _ => () }
    ins_p.bind(index=6, @sqlite3.Integer(points_each.to_int64())) catch {
      _ => ()
    }
    ins_p.bind(index=7, @sqlite3.Integer(total_cost.to_int64())) catch {
      _ => ()
    }
    ins_p.bind(index=8, @sqlite3.Integer(rec_count.to_int64())) catch {
      _ => ()
    }
    ins_p.bind(index=9, @sqlite3.Text(clean_msg)) catch { _ => () }
    ins_p.bind(index=10, @sqlite3.Integer(bool_i64(sync_to_wall))) catch {
      _ => ()
    }
    ins_p.bind(index=11, @sqlite3.Text(ym)) catch { _ => () }
    ins_p.bind(index=12, @sqlite3.Text(now_iso)) catch { _ => () }
    ins_p.bind(index=13, @sqlite3.Integer(eff_ms)) catch { _ => () }
    let _ = ins_p.step() catch {
      e => raise @plugin_kit.Internal("step ins post: \{@debug.to_string(e)}")
    }

    // Insert recipients + credit each recipient wallet + write ledger
    for idx, r in dedup {
      let r_id = "\{post_id}-r\{idx}"
      let r_name = if r.nickname.trim().to_owned() == "" {
        "用户#\{r.userid}"
      } else {
        r.nickname.trim().to_owned()
      }
      let ins_r = self.conn.prepare(
        "INSERT INTO kudos_recipients(id, post_id, recipient_id, recipient_name, recipient_avatar, points, created_at, created_at_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
      ) catch {
        e => raise @plugin_kit.Internal("ins rec: \{@debug.to_string(e)}")
      }
      defer (ins_r.finalize() catch { _ => () })
      ins_r.bind(index=1, @sqlite3.Text(r_id)) catch { _ => () }
      ins_r.bind(index=2, @sqlite3.Text(post_id)) catch { _ => () }
      ins_r.bind(index=3, @sqlite3.Integer(r.userid.to_int64())) catch {
        _ => ()
      }
      ins_r.bind(index=4, @sqlite3.Text(r_name)) catch { _ => () }
      ins_r.bind(index=5, @sqlite3.Text(r.avatar)) catch { _ => () }
      ins_r.bind(index=6, @sqlite3.Integer(points_each.to_int64())) catch {
        _ => ()
      }
      ins_r.bind(index=7, @sqlite3.Text(now_iso)) catch { _ => () }
      ins_r.bind(index=8, @sqlite3.Integer(eff_ms)) catch { _ => () }
      let _ = ins_r.step() catch {
        e => raise @plugin_kit.Internal("step ins rec: \{@debug.to_string(e)}")
      }

      let next_bal = self.upsert_wallet_credit(
        r.userid,
        r_name,
        r.avatar,
        points_each,
        now_iso,
      )
      self.insert_ledger(
        "led-\{post_id}-\{idx}",
        r.userid,
        r_name,
        points_each,
        next_bal,
        "kudos_received",
        post_id,
        "收到 \{sender.nickname} 的「\{badge.name}」赞赏",
        now_iso,
        eff_ms,
      )
    }

    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }

  self.get_kudos_post(post_id).unwrap()
}

///|
/// Toggle applause/salute/cheer reaction on a kudos post, optionally attaching +5 bonus points
/// from the reactor's monthly allowance to each recipient (atomic SQLite transaction).
pub fn Store::toggle_reaction(
  self : Store,
  reaction_id : String,
  post_id : String,
  user : AuthUser,
  reaction_type_raw : String,
  add_bonus : Bool,
  now_ms~ : Int64 = 0L,
) -> (KudosPost, Bool, Int32) raise @plugin_kit.ApiFail {
  let rtype = sanitize_reaction_type(reaction_type_raw)
  let post = match self.get_kudos_post(post_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("赞赏动态不存在")
  }

  if add_bonus {
    for r in post.recipients {
      if r.recipient_id == user.userid {
        raise @plugin_kit.BadRequest(
          "SELF_KUDOS_FORBIDDEN",
          "不能给包含自己的赞赏贴附赠加赞积分",
        )
      }
    }
  }

  let eff_ms = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let now_iso = @plugin_kit.format_iso_ms(eff_ms)
  let ym = year_month_from_ms(eff_ms)

  let mut active = true
  let mut awarded_bonus : Int32 = 0

  begin_immediate(self.conn)
  try {
    let chk = self.conn.prepare(
      "SELECT id, bonus_points FROM kudos_reactions WHERE post_id = ?1 AND user_id = ?2 AND reaction_type = ?3",
    ) catch {
      e => raise @plugin_kit.Internal("chk react: \{@debug.to_string(e)}")
    }
    let mut existing_id = ""
    let mut existing_bonus : Int32 = 0
    try {
      chk.bind(index=1, @sqlite3.Text(post_id)) catch { _ => () }
      chk.bind(index=2, @sqlite3.Integer(user.userid.to_int64())) catch {
        _ => ()
      }
      chk.bind(index=3, @sqlite3.Text(rtype)) catch { _ => () }
      if chk.step() {
        existing_id = col_str(chk, 0)
        existing_bonus = col_i32(chk, 1)
      }
    } catch {
      e => {
        chk.finalize() catch { _ => () }
        raise @plugin_kit.Internal("step chk react: \{@debug.to_string(e)}")
      }
    }
    chk.finalize() catch { _ => () }

    if existing_id != "" {
      if add_bonus && existing_bonus == 0 {
        // Upgrade existing reaction to include +5 bonus per recipient
        let bonus_cost = REACTION_BONUS_POINTS * post.recipients.length()
        let limit = self.get_settings().monthly_allowance
        let used = self.get_monthly_used_raw(user.userid, ym)
        if used + bonus_cost > limit {
          let rem = if limit > used { limit - used } else { 0 }
          raise @plugin_kit.Conflict(
            "ALLOWANCE_EXCEEDED",
            "本月可赠予额度不足：加赞需 \{bonus_cost} 积分，当前剩余 \{rem} 积分",
          )
        }
        self.set_monthly_used_raw(user.userid, ym, used + bonus_cost, now_iso)
        let upd = self.conn.prepare(
          "UPDATE kudos_reactions SET bonus_points = ?2 WHERE id = ?1",
        ) catch {
          e => raise @plugin_kit.Internal("upd react: \{@debug.to_string(e)}")
        }
        defer (upd.finalize() catch { _ => () })
        upd.bind(index=1, @sqlite3.Text(existing_id)) catch { _ => () }
        upd.bind(
          index=2,
          @sqlite3.Integer(REACTION_BONUS_POINTS.to_int64()),
        ) catch {
          _ => ()
        }
        let _ = upd.step() catch { _ => false }
        for idx, rec in post.recipients {
          let bal = self.upsert_wallet_credit(
            rec.recipient_id,
            rec.recipient_name,
            rec.recipient_avatar,
            REACTION_BONUS_POINTS,
            now_iso,
          )
          self.insert_ledger(
            "led-rx-\{existing_id}-\{idx}",
            rec.recipient_id,
            rec.recipient_name,
            REACTION_BONUS_POINTS,
            bal,
            "reaction_bonus_received",
            post_id,
            "收到 \{user.nickname} 的文化墙 +\{REACTION_BONUS_POINTS} 加赞",
            now_iso,
            eff_ms,
          )
        }
        active = true
        awarded_bonus = bonus_cost
      } else if existing_bonus > 0 {
        // Already granted bonus points: keep immutable
        active = true
        awarded_bonus = 0
      } else {
        // Toggle off free reaction
        let del = self.conn.prepare("DELETE FROM kudos_reactions WHERE id = ?1") catch {
          e => raise @plugin_kit.Internal("del react: \{@debug.to_string(e)}")
        }
        defer (del.finalize() catch { _ => () })
        del.bind(index=1, @sqlite3.Text(existing_id)) catch { _ => () }
        let _ = del.step() catch { _ => false }
        active = false
        awarded_bonus = 0
      }
    } else {
      let bonus_each : Int32 = if add_bonus { REACTION_BONUS_POINTS } else { 0 }
      if bonus_each > 0 {
        let bonus_cost = bonus_each * post.recipients.length()
        let limit = self.get_settings().monthly_allowance
        let used = self.get_monthly_used_raw(user.userid, ym)
        if used + bonus_cost > limit {
          let rem = if limit > used { limit - used } else { 0 }
          raise @plugin_kit.Conflict(
            "ALLOWANCE_EXCEEDED",
            "本月可赠予额度不足：加赞需 \{bonus_cost} 积分，当前剩余 \{rem} 积分",
          )
        }
        self.set_monthly_used_raw(user.userid, ym, used + bonus_cost, now_iso)
        for idx, rec in post.recipients {
          let bal = self.upsert_wallet_credit(
            rec.recipient_id,
            rec.recipient_name,
            rec.recipient_avatar,
            bonus_each,
            now_iso,
          )
          self.insert_ledger(
            "led-rx-\{reaction_id}-\{idx}",
            rec.recipient_id,
            rec.recipient_name,
            bonus_each,
            bal,
            "reaction_bonus_received",
            post_id,
            "收到 \{user.nickname} 的文化墙 +\{bonus_each} 加赞",
            now_iso,
            eff_ms,
          )
        }
        awarded_bonus = bonus_cost
      }
      let ins = self.conn.prepare(
        "INSERT INTO kudos_reactions(id, post_id, user_id, user_name, user_avatar, reaction_type, bonus_points, year_month, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
      ) catch {
        e => raise @plugin_kit.Internal("ins react: \{@debug.to_string(e)}")
      }
      defer (ins.finalize() catch { _ => () })
      ins.bind(index=1, @sqlite3.Text(reaction_id)) catch { _ => () }
      ins.bind(index=2, @sqlite3.Text(post_id)) catch { _ => () }
      ins.bind(index=3, @sqlite3.Integer(user.userid.to_int64())) catch {
        _ => ()
      }
      ins.bind(index=4, @sqlite3.Text(user.nickname)) catch { _ => () }
      ins.bind(index=5, @sqlite3.Text(user.avatar)) catch { _ => () }
      ins.bind(index=6, @sqlite3.Text(rtype)) catch { _ => () }
      ins.bind(index=7, @sqlite3.Integer(bonus_each.to_int64())) catch {
        _ => ()
      }
      ins.bind(index=8, @sqlite3.Text(ym)) catch { _ => () }
      ins.bind(index=9, @sqlite3.Text(now_iso)) catch { _ => () }
      let _ = ins.step() catch {
        e => raise @plugin_kit.Internal("step ins react: \{@debug.to_string(e)}")
      }
      active = true
    }

    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }

  (self.get_kudos_post(post_id).unwrap(), active, awarded_bonus)
}

///|
pub fn Store::add_comment(
  self : Store,
  comment_id : String,
  post_id : String,
  user : AuthUser,
  content : String,
) -> KudosComment raise @plugin_kit.ApiFail {
  let clean = content.trim().to_owned()
  if clean == "" {
    raise @plugin_kit.BadRequest("EMPTY_COMMENT", "祝福留言内容不能为空")
  }
  if self.get_kudos_post(post_id) is None {
    raise @plugin_kit.NotFound("赞赏动态不存在")
  }
  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT INTO kudos_comments(id, post_id, user_id, user_name, user_avatar, content, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  ) catch {
    e => raise @plugin_kit.Internal("ins comment: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(comment_id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(post_id)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Integer(user.userid.to_int64())) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(user.nickname)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(user.avatar)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Text(clean)) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Text(now_iso)) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("step comment: \{@debug.to_string(e)}")
  }
  {
    id: comment_id,
    post_id,
    user_id: user.userid,
    user_name: user.nickname,
    user_avatar: user.avatar,
    content: clean,
    created_at: now_iso,
  }
}

///|
/// Honor Leaderboards: Top Recipients, Top Givers, and Value Badge Distribution.
pub fn Store::get_leaderboard(
  self : Store,
  period~ : String = "month",
  badge_id~ : String = "",
  now_ms~ : Int64 = 0L,
) -> LeaderboardResponse raise @plugin_kit.ApiFail {
  let clean_period = match period {
    "quarter" | "year" => period
    _ => "month"
  }
  let clean_badge = badge_id.trim().to_owned()
  let eff_ms = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let start_ms = period_start_ms(clean_period, eff_ms)

  // Summary totals
  let sum_stmt = self.conn.prepare(
    "SELECT COUNT(*), COALESCE(SUM(total_points), 0) FROM kudos_posts WHERE created_at_ms >= ?1 AND (?2 = '' OR badge_id = ?2)",
  ) catch {
    e => raise @plugin_kit.Internal("lb sum: \{@debug.to_string(e)}")
  }
  defer (sum_stmt.finalize() catch { _ => () })
  sum_stmt.bind(index=1, @sqlite3.Integer(start_ms)) catch { _ => () }
  sum_stmt.bind(index=2, @sqlite3.Text(clean_badge)) catch { _ => () }
  let mut total_posts : Int32 = 0
  let mut total_points : Int32 = 0
  if (sum_stmt.step() catch { _ => false }) {
    total_posts = col_i32(sum_stmt, 0)
    total_points = col_i32(sum_stmt, 1)
  }

  // Top Recipients
  let rec_stmt = self.conn.prepare(
    #|SELECT r.recipient_id, MAX(r.recipient_name), MAX(r.recipient_avatar),
    #|       COALESCE(SUM(r.points), 0) AS pts, COUNT(*) AS cnt,
    #|       (SELECT COALESCE(b.name, '') FROM kudos_recipients r2
    #|        JOIN kudos_posts p2 ON p2.id = r2.post_id
    #|        LEFT JOIN value_badges b ON b.id = p2.badge_id
    #|        WHERE r2.recipient_id = r.recipient_id AND p2.created_at_ms >= ?1 AND (?2 = '' OR p2.badge_id = ?2)
    #|        GROUP BY p2.badge_id ORDER BY COUNT(*) DESC, SUM(r2.points) DESC LIMIT 1) AS top_bname,
    #|       (SELECT COALESCE(b.icon, 'award') FROM kudos_recipients r2
    #|        JOIN kudos_posts p2 ON p2.id = r2.post_id
    #|        LEFT JOIN value_badges b ON b.id = p2.badge_id
    #|        WHERE r2.recipient_id = r.recipient_id AND p2.created_at_ms >= ?1 AND (?2 = '' OR p2.badge_id = ?2)
    #|        GROUP BY p2.badge_id ORDER BY COUNT(*) DESC, SUM(r2.points) DESC LIMIT 1) AS top_bicon,
    #|       (SELECT COALESCE(b.color, 'emerald') FROM kudos_recipients r2
    #|        JOIN kudos_posts p2 ON p2.id = r2.post_id
    #|        LEFT JOIN value_badges b ON b.id = p2.badge_id
    #|        WHERE r2.recipient_id = r.recipient_id AND p2.created_at_ms >= ?1 AND (?2 = '' OR p2.badge_id = ?2)
    #|        GROUP BY p2.badge_id ORDER BY COUNT(*) DESC, SUM(r2.points) DESC LIMIT 1) AS top_bcolor
    #|FROM kudos_recipients r
    #|JOIN kudos_posts p ON p.id = r.post_id
    #|WHERE p.created_at_ms >= ?1 AND (?2 = '' OR p.badge_id = ?2)
    #|GROUP BY r.recipient_id
    #|ORDER BY pts DESC, cnt DESC
    #|LIMIT 15
    ,
  ) catch {
    e => raise @plugin_kit.Internal("lb rec: \{@debug.to_string(e)}")
  }
  defer (rec_stmt.finalize() catch { _ => () })
  rec_stmt.bind(index=1, @sqlite3.Integer(start_ms)) catch { _ => () }
  rec_stmt.bind(index=2, @sqlite3.Text(clean_badge)) catch { _ => () }
  let top_recipients : Array[LeaderboardEntry] = []
  while (rec_stmt.step() catch { _ => false }) {
    top_recipients.push({
      userid: col_i32(rec_stmt, 0),
      nickname: col_str(rec_stmt, 1),
      avatar: col_str(rec_stmt, 2),
      points: col_i32(rec_stmt, 3),
      kudos_count: col_i32(rec_stmt, 4),
      top_badge_name: col_str(rec_stmt, 5),
      top_badge_icon: col_str(rec_stmt, 6),
      top_badge_color: col_str(rec_stmt, 7),
    })
  }

  // Top Givers
  let giv_stmt = self.conn.prepare(
    #|SELECT p.sender_id, MAX(p.sender_name), MAX(p.sender_avatar),
    #|       COALESCE(SUM(p.total_points), 0) AS pts, COUNT(*) AS cnt,
    #|       (SELECT COALESCE(b.name, '') FROM kudos_posts p2
    #|        LEFT JOIN value_badges b ON b.id = p2.badge_id
    #|        WHERE p2.sender_id = p.sender_id AND p2.created_at_ms >= ?1 AND (?2 = '' OR p2.badge_id = ?2)
    #|        GROUP BY p2.badge_id ORDER BY COUNT(*) DESC, SUM(p2.total_points) DESC LIMIT 1) AS top_bname,
    #|       (SELECT COALESCE(b.icon, 'award') FROM kudos_posts p2
    #|        LEFT JOIN value_badges b ON b.id = p2.badge_id
    #|        WHERE p2.sender_id = p.sender_id AND p2.created_at_ms >= ?1 AND (?2 = '' OR p2.badge_id = ?2)
    #|        GROUP BY p2.badge_id ORDER BY COUNT(*) DESC, SUM(p2.total_points) DESC LIMIT 1) AS top_bicon,
    #|       (SELECT COALESCE(b.color, 'emerald') FROM kudos_posts p2
    #|        LEFT JOIN value_badges b ON b.id = p2.badge_id
    #|        WHERE p2.sender_id = p.sender_id AND p2.created_at_ms >= ?1 AND (?2 = '' OR p2.badge_id = ?2)
    #|        GROUP BY p2.badge_id ORDER BY COUNT(*) DESC, SUM(p2.total_points) DESC LIMIT 1) AS top_bcolor
    #|FROM kudos_posts p
    #|WHERE p.created_at_ms >= ?1 AND (?2 = '' OR p.badge_id = ?2)
    #|GROUP BY p.sender_id
    #|ORDER BY pts DESC, cnt DESC
    #|LIMIT 15
    ,
  ) catch {
    e => raise @plugin_kit.Internal("lb giv: \{@debug.to_string(e)}")
  }
  defer (giv_stmt.finalize() catch { _ => () })
  giv_stmt.bind(index=1, @sqlite3.Integer(start_ms)) catch { _ => () }
  giv_stmt.bind(index=2, @sqlite3.Text(clean_badge)) catch { _ => () }
  let top_givers : Array[LeaderboardEntry] = []
  while (giv_stmt.step() catch { _ => false }) {
    top_givers.push({
      userid: col_i32(giv_stmt, 0),
      nickname: col_str(giv_stmt, 1),
      avatar: col_str(giv_stmt, 2),
      points: col_i32(giv_stmt, 3),
      kudos_count: col_i32(giv_stmt, 4),
      top_badge_name: col_str(giv_stmt, 5),
      top_badge_icon: col_str(giv_stmt, 6),
      top_badge_color: col_str(giv_stmt, 7),
    })
  }

  // Value Badge Distribution (always across all badges in period)
  let dist_stmt = self.conn.prepare(
    #|SELECT b.id, b.name, b.name_en, b.icon, b.color,
    #|       COUNT(p.id) AS cnt, COALESCE(SUM(p.total_points), 0) AS pts
    #|FROM value_badges b
    #|LEFT JOIN kudos_posts p ON p.badge_id = b.id AND p.created_at_ms >= ?1
    #|WHERE b.is_active = 1 OR p.id IS NOT NULL
    #|GROUP BY b.id
    #|ORDER BY cnt DESC, pts DESC, b.sort_order ASC
    ,
  ) catch {
    e => raise @plugin_kit.Internal("lb dist: \{@debug.to_string(e)}")
  }
  defer (dist_stmt.finalize() catch { _ => () })
  dist_stmt.bind(index=1, @sqlite3.Integer(start_ms)) catch { _ => () }

  let raw_dist : Array[(String, String, String, String, String, Int32, Int32)] = []
  let mut all_period_posts : Int32 = 0
  while (dist_stmt.step() catch { _ => false }) {
    let cnt = col_i32(dist_stmt, 5)
    all_period_posts = all_period_posts + cnt
    raw_dist.push(
      (
        col_str(dist_stmt, 0),
        col_str(dist_stmt, 1),
        col_str(dist_stmt, 2),
        col_str(dist_stmt, 3),
        col_str(dist_stmt, 4),
        cnt,
        col_i32(dist_stmt, 6),
      ),
    )
  }
  let value_distribution : Array[ValueDistributionItem] = []
  for item in raw_dist {
    let (bid, bname, bname_en, bicon, bcolor, cnt, pts) = item
    let pct : Int32 = if all_period_posts > 0 {
      (cnt * 100 + all_period_posts / 2) / all_period_posts
    } else {
      0
    }
    value_distribution.push({
      badge_id: bid,
      badge_name: bname,
      badge_name_en: bname_en,
      badge_icon: bicon,
      badge_color: bcolor,
      post_count: cnt,
      total_points: pts,
      share_pct: pct,
    })
  }

  {
    period: clean_period,
    badge_id: clean_badge,
    total_posts,
    total_points,
    top_recipients,
    top_givers,
    value_distribution,
  }
}

///|
pub fn Store::list_rewards(
  self : Store,
  include_inactive~ : Bool = false,
) -> Array[RewardItem] raise @plugin_kit.ApiFail {
  let sql = if include_inactive {
    "SELECT id, title, description, category, icon, image_file, image_mime, points_cost, stock, redeemed_count, is_active, sort_order, created_at, updated_at FROM reward_items ORDER BY sort_order ASC, created_at DESC"
  } else {
    "SELECT id, title, description, category, icon, image_file, image_mime, points_cost, stock, redeemed_count, is_active, sort_order, created_at, updated_at FROM reward_items WHERE is_active = 1 ORDER BY sort_order ASC, created_at DESC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list rewards: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[RewardItem] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      title: col_str(stmt, 1),
      description: col_str(stmt, 2),
      category: col_str(stmt, 3),
      icon: col_str(stmt, 4),
      has_image: col_str(stmt, 5) != "",
      image_mime: col_str(stmt, 6),
      points_cost: col_i32(stmt, 7),
      stock: col_i32(stmt, 8),
      redeemed_count: col_i32(stmt, 9),
      is_active: col_bool(stmt, 10),
      sort_order: col_i32(stmt, 11),
      created_at: col_str(stmt, 12),
      updated_at: col_str(stmt, 13),
    })
  }
  out
}

///|
pub fn Store::get_reward(
  self : Store,
  id : String,
) -> (RewardItem, String)? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, title, description, category, icon, image_file, image_mime, points_cost, stock, redeemed_count, is_active, sort_order, created_at, updated_at FROM reward_items WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get reward: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    let img_file = col_str(stmt, 5)
    Some(
      (
        {
          id: col_str(stmt, 0),
          title: col_str(stmt, 1),
          description: col_str(stmt, 2),
          category: col_str(stmt, 3),
          icon: col_str(stmt, 4),
          has_image: img_file != "",
          image_mime: col_str(stmt, 6),
          points_cost: col_i32(stmt, 7),
          stock: col_i32(stmt, 8),
          redeemed_count: col_i32(stmt, 9),
          is_active: col_bool(stmt, 10),
          sort_order: col_i32(stmt, 11),
          created_at: col_str(stmt, 12),
          updated_at: col_str(stmt, 13),
        },
        img_file,
      ),
    )
  } else {
    None
  }
}

///|
pub fn Store::create_reward(
  self : Store,
  id : String,
  title : String,
  description : String,
  category : String,
  icon : String,
  points_cost : Int32,
  stock : Int32,
  sort_order : Int32,
) -> RewardItem raise @plugin_kit.ApiFail {
  let clean_title = title.trim().to_owned()
  if clean_title == "" {
    raise @plugin_kit.BadRequest("INVALID_REWARD", "福利奖品名称不能为空")
  }
  if points_cost <= 0 || points_cost > 100000 {
    raise @plugin_kit.BadRequest("INVALID_COST", "所需积分需在 1 至 100000 之间")
  }
  if stock < 0 {
    raise @plugin_kit.BadRequest("INVALID_STOCK", "库存数量不能为负数")
  }
  let clean_cat = if category.trim().to_owned() == "" {
    "lifestyle"
  } else {
    category.trim().to_owned()
  }
  let clean_icon = sanitize_reward_icon(icon)
  let now_iso = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "INSERT INTO reward_items(id, title, description, category, icon, image_file, image_mime, points_cost, stock, redeemed_count, is_active, sort_order, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, '', '', ?6, ?7, 0, 1, ?8, ?9, ?9)",
  ) catch {
    e => raise @plugin_kit.Internal("create reward: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(clean_title)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(description.trim().to_owned())) catch {
    _ => ()
  }
  stmt.bind(index=4, @sqlite3.Text(clean_cat)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(clean_icon)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Integer(points_cost.to_int64())) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Integer(stock.to_int64())) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Integer(sort_order.to_int64())) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Text(now_iso)) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("step create reward: \{@debug.to_string(e)}")
  }
  self.get_reward(id).unwrap().0
}

///|
pub fn Store::update_reward(
  self : Store,
  id : String,
  title : String?,
  description : String?,
  category : String?,
  icon : String?,
  points_cost : Int32?,
  stock : Int32?,
  is_active : Bool?,
  sort_order : Int32?,
) -> RewardItem raise @plugin_kit.ApiFail {
  let (cur, _) = match self.get_reward(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("福利奖品不存在")
  }
  let next_title = match title {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => cur.title
  }
  let next_desc = match description {
    Some(s) => s.trim().to_owned()
    None => cur.description
  }
  let next_cat = match category {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => cur.category
  }
  let next_icon = match icon {
    Some(s) if s.trim().to_owned() != "" => sanitize_reward_icon(s)
    _ => cur.icon
  }
  let next_cost = match points_cost {
    Some(c) if c > 0 => c
    Some(_) =>
      raise @plugin_kit.BadRequest("INVALID_COST", "所需积分必须大于 0")
    None => cur.points_cost
  }
  let next_stock = match stock {
    Some(s) if s >= 0 => s
    Some(_) =>
      raise @plugin_kit.BadRequest("INVALID_STOCK", "库存数量不能为负数")
    None => cur.stock
  }
  let next_active = is_active.unwrap_or(cur.is_active)
  let next_order = sort_order.unwrap_or(cur.sort_order)
  let now_iso = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE reward_items SET title = ?2, description = ?3, category = ?4, icon = ?5, points_cost = ?6, stock = ?7, is_active = ?8, sort_order = ?9, updated_at = ?10 WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("update reward: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(next_title)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(next_desc)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(next_cat)) catch { _ => () }
  stmt.bind(index=5, @sqlite3.Text(next_icon)) catch { _ => () }
  stmt.bind(index=6, @sqlite3.Integer(next_cost.to_int64())) catch { _ => () }
  stmt.bind(index=7, @sqlite3.Integer(next_stock.to_int64())) catch { _ => () }
  stmt.bind(index=8, @sqlite3.Integer(bool_i64(next_active))) catch { _ => () }
  stmt.bind(index=9, @sqlite3.Integer(next_order.to_int64())) catch { _ => () }
  stmt.bind(index=10, @sqlite3.Text(now_iso)) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("step update reward: \{@debug.to_string(e)}")
  }
  self.get_reward(id).unwrap().0
}

///|
pub fn Store::set_reward_image(
  self : Store,
  id : String,
  stored_name : String,
  mime : String,
) -> RewardItem raise @plugin_kit.ApiFail {
  if self.get_reward(id) is None {
    raise @plugin_kit.NotFound("福利奖品不存在")
  }
  let stmt = self.conn.prepare(
    "UPDATE reward_items SET image_file = ?2, image_mime = ?3, updated_at = ?4 WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("set reward img: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(stored_name)) catch { _ => () }
  stmt.bind(index=3, @sqlite3.Text(mime)) catch { _ => () }
  stmt.bind(index=4, @sqlite3.Text(@plugin_kit.now_iso())) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.get_reward(id).unwrap().0
}

///|
pub fn Store::delete_reward(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  if self.get_reward(id) is None {
    raise @plugin_kit.NotFound("福利奖品不存在")
  }
  let chk = self.conn.prepare(
    "SELECT COUNT(*) FROM redemptions WHERE reward_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("chk reward rd: \{@debug.to_string(e)}")
  }
  let mut cnt : Int32 = 0
  try {
    chk.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
    if chk.step() {
      cnt = col_i32(chk, 0)
    }
  } catch {
    _ => ()
  }
  chk.finalize() catch { _ => () }

  if cnt > 0 {
    let stmt = self.conn.prepare(
      "UPDATE reward_items SET is_active = 0, updated_at = ?2 WHERE id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("soft del reward: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
    stmt.bind(index=2, @sqlite3.Text(@plugin_kit.now_iso())) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  } else {
    let stmt = self.conn.prepare("DELETE FROM reward_items WHERE id = ?1") catch {
      e => raise @plugin_kit.Internal("del reward: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  }
}

///|
/// Atomically redeem a welfare reward using the employee's permanent earned balance.
/// Enforces:
/// - Out of stock -> HTTP 409 OUT_OF_STOCK
/// - Insufficient earned points -> HTTP 409 INSUFFICIENT_POINTS
pub fn Store::redeem_reward(
  self : Store,
  redemption_id : String,
  reward_id : String,
  user : AuthUser,
  quantity : Int32,
  user_note : String,
  now_ms~ : Int64 = 0L,
) -> RedemptionRecord raise @plugin_kit.ApiFail {
  if quantity <= 0 || quantity > 20 {
    raise @plugin_kit.BadRequest("INVALID_QUANTITY", "兑换数量需在 1 至 20 之间")
  }
  let eff_ms = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let now_iso = @plugin_kit.format_iso_ms(eff_ms)

  begin_immediate(self.conn)
  try {
    let r_stmt = self.conn.prepare(
      "SELECT title, icon, points_cost, stock, is_active FROM reward_items WHERE id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("redeem sel: \{@debug.to_string(e)}")
    }
    let mut found = false
    let mut r_title = ""
    let mut r_icon = "gift"
    let mut unit_cost : Int32 = 0
    let mut stock : Int32 = 0
    let mut active = false
    try {
      r_stmt.bind(index=1, @sqlite3.Text(reward_id)) catch { _ => () }
      if r_stmt.step() {
        found = true
        r_title = col_str(r_stmt, 0)
        r_icon = col_str(r_stmt, 1)
        unit_cost = col_i32(r_stmt, 2)
        stock = col_i32(r_stmt, 3)
        active = col_bool(r_stmt, 4)
      }
    } catch {
      e => {
        r_stmt.finalize() catch { _ => () }
        raise @plugin_kit.Internal("step redeem sel: \{@debug.to_string(e)}")
      }
    }
    r_stmt.finalize() catch { _ => () }

    if !found || !active {
      raise @plugin_kit.NotFound("该福利奖品不存在或已下架")
    }
    if stock < quantity {
      raise @plugin_kit.Conflict(
        "OUT_OF_STOCK",
        "奖品库存不足：当前仅剩 \{stock} 件",
      )
    }

    let total_cost = unit_cost * quantity
    let w_stmt = self.conn.prepare(
      "SELECT earned_balance, total_spent FROM user_wallets WHERE user_id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("redeem wallet: \{@debug.to_string(e)}")
    }
    let mut balance : Int32 = 0
    let mut total_spent : Int32 = 0
    try {
      w_stmt.bind(index=1, @sqlite3.Integer(user.userid.to_int64())) catch {
        _ => ()
      }
      if w_stmt.step() {
        balance = col_i32(w_stmt, 0)
        total_spent = col_i32(w_stmt, 1)
      }
    } catch {
      e => {
        w_stmt.finalize() catch { _ => () }
        raise @plugin_kit.Internal(
          "step redeem wallet: \{@debug.to_string(e)}",
        )
      }
    }
    w_stmt.finalize() catch { _ => () }

    if balance < total_cost {
      raise @plugin_kit.Conflict(
        "INSUFFICIENT_POINTS",
        "已获积分余额不足：需要 \{total_cost} 积分，当前可用 \{balance} 积分",
      )
    }

    // Deduct stock
    let upd_r = self.conn.prepare(
      "UPDATE reward_items SET stock = stock - ?2, redeemed_count = redeemed_count + ?2, updated_at = ?3 WHERE id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("upd stock: \{@debug.to_string(e)}")
    }
    defer (upd_r.finalize() catch { _ => () })
    upd_r.bind(index=1, @sqlite3.Text(reward_id)) catch { _ => () }
    upd_r.bind(index=2, @sqlite3.Integer(quantity.to_int64())) catch { _ => () }
    upd_r.bind(index=3, @sqlite3.Text(now_iso)) catch { _ => () }
    let _ = upd_r.step() catch {
      e => raise @plugin_kit.Internal("step upd stock: \{@debug.to_string(e)}")
    }

    // Deduct wallet
    let next_balance = balance - total_cost
    let next_spent = total_spent + total_cost
    let upd_w = self.conn.prepare(
      "UPDATE user_wallets SET earned_balance = ?2, total_spent = ?3, user_name = ?4, user_avatar = ?5, updated_at = ?6 WHERE user_id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("upd wallet: \{@debug.to_string(e)}")
    }
    defer (upd_w.finalize() catch { _ => () })
    upd_w.bind(index=1, @sqlite3.Integer(user.userid.to_int64())) catch {
      _ => ()
    }
    upd_w.bind(index=2, @sqlite3.Integer(next_balance.to_int64())) catch {
      _ => ()
    }
    upd_w.bind(index=3, @sqlite3.Integer(next_spent.to_int64())) catch {
      _ => ()
    }
    upd_w.bind(index=4, @sqlite3.Text(user.nickname)) catch { _ => () }
    upd_w.bind(index=5, @sqlite3.Text(user.avatar)) catch { _ => () }
    upd_w.bind(index=6, @sqlite3.Text(now_iso)) catch { _ => () }
    let _ = upd_w.step() catch {
      e => raise @plugin_kit.Internal("step upd wallet: \{@debug.to_string(e)}")
    }

    // Create redemption record
    let ins_rd = self.conn.prepare(
      "INSERT INTO redemptions(id, reward_id, reward_title, reward_icon, user_id, user_name, user_avatar, points_spent, quantity, status, user_note, voucher_code, admin_note, handled_by, handled_by_name, handled_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pending', ?10, '', '', 0, '', '', ?11, ?11)",
    ) catch {
      e => raise @plugin_kit.Internal("ins redeem: \{@debug.to_string(e)}")
    }
    defer (ins_rd.finalize() catch { _ => () })
    ins_rd.bind(index=1, @sqlite3.Text(redemption_id)) catch { _ => () }
    ins_rd.bind(index=2, @sqlite3.Text(reward_id)) catch { _ => () }
    ins_rd.bind(index=3, @sqlite3.Text(r_title)) catch { _ => () }
    ins_rd.bind(index=4, @sqlite3.Text(r_icon)) catch { _ => () }
    ins_rd.bind(index=5, @sqlite3.Integer(user.userid.to_int64())) catch {
      _ => ()
    }
    ins_rd.bind(index=6, @sqlite3.Text(user.nickname)) catch { _ => () }
    ins_rd.bind(index=7, @sqlite3.Text(user.avatar)) catch { _ => () }
    ins_rd.bind(index=8, @sqlite3.Integer(total_cost.to_int64())) catch {
      _ => ()
    }
    ins_rd.bind(index=9, @sqlite3.Integer(quantity.to_int64())) catch {
      _ => ()
    }
    ins_rd.bind(index=10, @sqlite3.Text(user_note.trim().to_owned())) catch {
      _ => ()
    }
    ins_rd.bind(index=11, @sqlite3.Text(now_iso)) catch { _ => () }
    let _ = ins_rd.step() catch {
      e => raise @plugin_kit.Internal("step ins redeem: \{@debug.to_string(e)}")
    }

    // Write ledger entry
    self.insert_ledger(
      "led-rd-\{redemption_id}",
      user.userid,
      user.nickname,
      -total_cost,
      next_balance,
      "reward_redeemed",
      redemption_id,
      "兑换福利：\{r_title} × \{quantity}",
      now_iso,
      eff_ms,
    )

    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }

  self.get_redemption(redemption_id).unwrap()
}

///|
pub fn Store::get_redemption(
  self : Store,
  id : String,
) -> RedemptionRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, reward_id, reward_title, reward_icon, user_id, user_name, user_avatar, points_spent, quantity, status, user_note, voucher_code, admin_note, handled_by, handled_by_name, handled_at, created_at, updated_at FROM redemptions WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get redeem: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      reward_id: col_str(stmt, 1),
      reward_title: col_str(stmt, 2),
      reward_icon: col_str(stmt, 3),
      user_id: col_i32(stmt, 4),
      user_name: col_str(stmt, 5),
      user_avatar: col_str(stmt, 6),
      points_spent: col_i32(stmt, 7),
      quantity: col_i32(stmt, 8),
      status: col_str(stmt, 9),
      user_note: col_str(stmt, 10),
      voucher_code: col_str(stmt, 11),
      admin_note: col_str(stmt, 12),
      handled_by: col_i32(stmt, 13),
      handled_by_name: col_str(stmt, 14),
      handled_at: col_str(stmt, 15),
      created_at: col_str(stmt, 16),
      updated_at: col_str(stmt, 17),
    })
  } else {
    None
  }
}

///|
pub fn Store::list_redemptions(
  self : Store,
  user_id~ : Int32 = 0,
  status~ : String = "all",
) -> Array[RedemptionRecord] raise @plugin_kit.ApiFail {
  let clean_status = if status == "pending" ||
    status == "fulfilled" ||
    status == "cancelled" {
    status
  } else {
    ""
  }
  let stmt = self.conn.prepare(
    "SELECT id, reward_id, reward_title, reward_icon, user_id, user_name, user_avatar, points_spent, quantity, status, user_note, voucher_code, admin_note, handled_by, handled_by_name, handled_at, created_at, updated_at FROM redemptions WHERE (?1 = 0 OR user_id = ?1) AND (?2 = '' OR status = ?2) ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 200",
  ) catch {
    e => raise @plugin_kit.Internal("list redemptions: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Text(clean_status)) catch { _ => () }
  let out : Array[RedemptionRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      reward_id: col_str(stmt, 1),
      reward_title: col_str(stmt, 2),
      reward_icon: col_str(stmt, 3),
      user_id: col_i32(stmt, 4),
      user_name: col_str(stmt, 5),
      user_avatar: col_str(stmt, 6),
      points_spent: col_i32(stmt, 7),
      quantity: col_i32(stmt, 8),
      status: col_str(stmt, 9),
      user_note: col_str(stmt, 10),
      voucher_code: col_str(stmt, 11),
      admin_note: col_str(stmt, 12),
      handled_by: col_i32(stmt, 13),
      handled_by_name: col_str(stmt, 14),
      handled_at: col_str(stmt, 15),
      created_at: col_str(stmt, 16),
      updated_at: col_str(stmt, 17),
    })
  }
  out
}

///|
/// Fulfill a pending redemption (Culture Admin only).
pub fn Store::fulfill_redemption(
  self : Store,
  id : String,
  admin : AuthUser,
  voucher_code : String,
  admin_note : String,
) -> RedemptionRecord raise @plugin_kit.ApiFail {
  let now_iso = @plugin_kit.now_iso()
  begin_immediate(self.conn)
  try {
    let rec = match self.get_redemption(id) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("兑换记录不存在")
    }
    if rec.status != "pending" {
      raise @plugin_kit.Conflict(
        "INVALID_STATUS",
        "仅待核销状态的兑换单可执行发放操作",
      )
    }
    let stmt = self.conn.prepare(
      "UPDATE redemptions SET status = 'fulfilled', voucher_code = ?2, admin_note = ?3, handled_by = ?4, handled_by_name = ?5, handled_at = ?6, updated_at = ?6 WHERE id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("fulfill redeem: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
    stmt.bind(index=2, @sqlite3.Text(voucher_code.trim().to_owned())) catch {
      _ => ()
    }
    stmt.bind(index=3, @sqlite3.Text(admin_note.trim().to_owned())) catch {
      _ => ()
    }
    stmt.bind(index=4, @sqlite3.Integer(admin.userid.to_int64())) catch {
      _ => ()
    }
    stmt.bind(index=5, @sqlite3.Text(admin.nickname)) catch { _ => () }
    stmt.bind(index=6, @sqlite3.Text(now_iso)) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("step fulfill: \{@debug.to_string(e)}")
    }
    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }
  self.get_redemption(id).unwrap()
}

///|
/// Cancel or reject a pending redemption with atomic refund of points and stock.
pub fn Store::cancel_redemption(
  self : Store,
  id : String,
  actor : AuthUser,
  reason : String,
  now_ms~ : Int64 = 0L,
) -> RedemptionRecord raise @plugin_kit.ApiFail {
  let eff_ms = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let now_iso = @plugin_kit.format_iso_ms(eff_ms)

  begin_immediate(self.conn)
  try {
    let rec = match self.get_redemption(id) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("兑换记录不存在")
    }
    if !actor.is_admin && rec.user_id != actor.userid {
      raise @plugin_kit.Forbidden("无权取消他人的福利兑换记录")
    }
    if rec.status != "pending" {
      raise @plugin_kit.Conflict(
        "INVALID_STATUS",
        "仅待核销状态的兑换单可取消或驳回",
      )
    }

    // Update redemption status
    let upd_rd = self.conn.prepare(
      "UPDATE redemptions SET status = 'cancelled', admin_note = ?2, handled_by = ?3, handled_by_name = ?4, handled_at = ?5, updated_at = ?5 WHERE id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("cancel redeem: \{@debug.to_string(e)}")
    }
    defer (upd_rd.finalize() catch { _ => () })
    upd_rd.bind(index=1, @sqlite3.Text(id)) catch { _ => () }
    upd_rd.bind(index=2, @sqlite3.Text(reason.trim().to_owned())) catch {
      _ => ()
    }
    upd_rd.bind(index=3, @sqlite3.Integer(actor.userid.to_int64())) catch {
      _ => ()
    }
    upd_rd.bind(index=4, @sqlite3.Text(actor.nickname)) catch { _ => () }
    upd_rd.bind(index=5, @sqlite3.Text(now_iso)) catch { _ => () }
    let _ = upd_rd.step() catch {
      e => raise @plugin_kit.Internal("step cancel: \{@debug.to_string(e)}")
    }

    // Restore reward stock
    let upd_r = self.conn.prepare(
      "UPDATE reward_items SET stock = stock + ?2, redeemed_count = CASE WHEN redeemed_count >= ?2 THEN redeemed_count - ?2 ELSE 0 END, updated_at = ?3 WHERE id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("restore stock: \{@debug.to_string(e)}")
    }
    defer (upd_r.finalize() catch { _ => () })
    upd_r.bind(index=1, @sqlite3.Text(rec.reward_id)) catch { _ => () }
    upd_r.bind(index=2, @sqlite3.Integer(rec.quantity.to_int64())) catch {
      _ => ()
    }
    upd_r.bind(index=3, @sqlite3.Text(now_iso)) catch { _ => () }
    let _ = upd_r.step() catch { _ => false }

    // Refund user wallet
    let w_stmt = self.conn.prepare(
      "SELECT earned_balance, total_spent FROM user_wallets WHERE user_id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("refund wallet sel: \{@debug.to_string(e)}")
    }
    let mut cur_bal : Int32 = 0
    let mut cur_spent : Int32 = 0
    try {
      w_stmt.bind(index=1, @sqlite3.Integer(rec.user_id.to_int64())) catch {
        _ => ()
      }
      if w_stmt.step() {
        cur_bal = col_i32(w_stmt, 0)
        cur_spent = col_i32(w_stmt, 1)
      }
    } catch {
      _ => ()
    }
    w_stmt.finalize() catch { _ => () }

    let next_bal = cur_bal + rec.points_spent
    let next_spent = if cur_spent >= rec.points_spent {
      cur_spent - rec.points_spent
    } else {
      0
    }
    let upd_w = self.conn.prepare(
      "UPDATE user_wallets SET earned_balance = ?2, total_spent = ?3, updated_at = ?4 WHERE user_id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("refund wallet upd: \{@debug.to_string(e)}")
    }
    defer (upd_w.finalize() catch { _ => () })
    upd_w.bind(index=1, @sqlite3.Integer(rec.user_id.to_int64())) catch {
      _ => ()
    }
    upd_w.bind(index=2, @sqlite3.Integer(next_bal.to_int64())) catch { _ => () }
    upd_w.bind(index=3, @sqlite3.Integer(next_spent.to_int64())) catch {
      _ => ()
    }
    upd_w.bind(index=4, @sqlite3.Text(now_iso)) catch { _ => () }
    let _ = upd_w.step() catch {
      e => raise @plugin_kit.Internal("step refund upd: \{@debug.to_string(e)}")
    }

    // Write refund ledger entry
    let clean_reason = reason.trim().to_owned()
    let note = if clean_reason != "" {
      "兑换取消退还积分：\{rec.reward_title}（\{clean_reason}）"
    } else {
      "兑换取消退还积分：\{rec.reward_title}"
    }
    self.insert_ledger(
      "led-ref-\{id}",
      rec.user_id,
      rec.user_name,
      rec.points_spent,
      next_bal,
      "redemption_refunded",
      id,
      note,
      now_iso,
      eff_ms,
    )

    commit_tx(self.conn)
  } catch {
    e => {
      rollback_tx(self.conn)
      raise e
    }
  }

  self.get_redemption(id).unwrap()
}

///|
pub fn Store::list_ledger(
  self : Store,
  user_id~ : Int32 = 0,
  limit~ : Int32 = 200,
) -> Array[LedgerEntry] raise @plugin_kit.ApiFail {
  let eff_limit = if limit > 0 && limit <= 500 { limit } else { 200 }
  let stmt = self.conn.prepare(
    "SELECT id, user_id, user_name, delta, balance_after, kind, ref_id, note, created_at, created_at_ms FROM point_ledger WHERE (?1 = 0 OR user_id = ?1) ORDER BY created_at_ms DESC LIMIT ?2",
  ) catch {
    e => raise @plugin_kit.Internal("list ledger: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, @sqlite3.Integer(user_id.to_int64())) catch { _ => () }
  stmt.bind(index=2, @sqlite3.Integer(eff_limit.to_int64())) catch { _ => () }
  let out : Array[LedgerEntry] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      user_id: col_i32(stmt, 1),
      user_name: col_str(stmt, 2),
      delta: col_i32(stmt, 3),
      balance_after: col_i32(stmt, 4),
      kind: col_str(stmt, 5),
      ref_id: col_str(stmt, 6),
      note: col_str(stmt, 7),
      created_at: col_str(stmt, 8),
      created_at_ms: col_i64(stmt, 9),
    })
  }
  out
}
