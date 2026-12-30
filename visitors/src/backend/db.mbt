///|
/// SQLite WAL persistence layer for Visitors Management with idempotent schema migrations.
pub struct Store {
  conn : @sqlite3.Connection
}

///|
/// A compact valid transparent PNG (handwritten cursive signature) for seeded in-house NDA preview.
pub const SEED_NDA_SIGNATURE_PNG : String = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANwAAABACAYAAABx/hm5AAAG1UlEQVR42u1dT4hWVRQfF/5ZlAxTCC1koMxmxs2MozAWMsyidoJu5AM3GSgNiDghQdZOZuEMtqiwhZjEWESRYLu+wgFdWUhO4iKhEsHFWAtFUBeJnRtn4s397nnvvvvvvffN7wcH4Zv37rnvvPt759xz7r329AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACVov+lwT6Slvq3G/QAQN3J9jQjI4n0fETSizcArDTCtTQiKBlNpEfJqW4lHjw6YBoUkwIRtiXSsySfdNPANHh0kA74b2AcyyHBaCI9jQg1qV/rSV4hGS/yXAaPfgCjDVADY7aAACOR9Jwq0Bs91DQQ6AjJCZLPSdokv5LcLehnn9D2Zu26cxhtgBoYZyy8zkgEPc8pQrFHCxpqZuZOLgQqK62cfmSvu91FY8ba0wOdxjuvh5ExwkuDnndITpJ8RXKJ5HcXT2Ixd4oteWHlZe3aNQ0hUDBPD3Qaez5rOP5tpEwiJeNRTCR6HNuTFMydfOUuDzj990WSgYK+TGv3vFFB4qZyTw8sfykLOuEKSDdakUcJ5eGWCNTmAXiCB2SLv/DqS78+096coY1fbOaXimDafdMVZklr8X5AOJpbZIz2QPvbaNGcLqBHecwe8RJ7yJPsMVsec7gOApVsp23oZ7vE/Wu0ey8nfK+pPP0dZWMwqfiFrCN5UZEsO7EvEQ72WXxJsyTS9exk/etqaJte9mL688x5ftCe1sjDlfX0Fwxt/ETyDMiUeE6V0SeSSLt3oca2G+D5mf68M47tndPa2VzBOHD29IpQTCzdHhfgtmo4pxIIN19T240Lzzrl0eaBphbAmaR3TDVSMK3ec6pVWtvna2i3vYId9nq2610Ar2JNJumaEOzxHlhm7+FMJMr+/UyMORUXuZfpqZnNpgR7jQdq36kATteOkXybOhtIOvYJ9tgHhuV/EXMTE/T7Js2gs5H6k0SPY99mXGpsfO+gjecpWwCnv+8nuV5FvUt5MEHvBJjlb9ztmlGPNVmPQ7+sa2xMrrdITgtkyFtxUlgA54/kcZJHVdW7hPWtSPsHNLBemJ1ssp6SfRJrbBbkKrumUiyAC2Hj05ghrtBH77R/ptS0E2ss7RIsrSbrseyLWGMrQa6yayo7CuAFYWPw5E1O33LT/gYSlS01gXQZY0+mWOuXSo9FP6Qam6+MWOi+7dH+VCR7SGn/5GtgVwrh9E2h25usxyN7WyTXObx03kVhKIDr8ojncEEK7pHtgTWWjkbXN4Vusrzv5TIxuqueyGFtEbnUHG6Q7x32PYbCUADP6tsv1AHnamAPm3rt30LyqR8sW270jk2hwnWvkrxP8iPJP2W/YLZ6KvBwHeQy3Dca4swXg36VKBnjv437LJKO4OHyFj38X2oieVu4/yzYZTa6vilUrQh5lmQXyYck10LE6CY9FT3vUn1y0PL6bcIzb/XU36fNKzu8Q2J7lF5ITtd+JtjmEJglG23eUPANHqObNrk2wDaKbE8MzzscOGO6aHgHvTW2y0Yhu/rXkscGlhtsB8kHJBcdY/ZFDjMOlpjDLTSJcLGOmTDoMZUnBmpsl92CXdohohZqY0uj63d8VsUeko9JbjgS7Abfv8djI6e4ybWGNjMlSJ5EOKeznbKwHaC/08L4mHZoazXJa7z/7guSm43MbnJMfpA9kGu96SJ7wB0l5gBqZfkQyfPCdQ+acHqVmpslOhR3LlVhO0BfVwkfByW7Le7fwDkBVfL4nuReV9TvAtRVFgLre0jyJ8kVXY8NSSuas6UII2dSFbYD9HWM52am7O5Gw/VDXOL4lORqV9fvLOsq1zj7uIuzkc6bQiOcmaGT9DtO2atQ5nDM2D6HbMMl28ldSyhsA5qp6Xg6JNhEZSfX8jMeJfma5FaAd/8zL55+s0nhpPWBqr6bQis4FSrKly8nQbJVIJHTWsLUhW1Pm5wVnuUHkvue7+8+tzPNSZgXmpyB7GNiFZ7dH2JTKOv7psBjhSZcK6C9pKMAg64lrKKw7WiPfiFz6iq32AMe5Q/W2m5N/fdant0fZFMo3fs6yW+CHv33WR6Eh/krd5rDxyscTj5M4eFSriX0XdHRkBzAVZ67qTncUM9KhOXZ/cE2hebsFnbSoxIqPBGfCD2HS3X2Sx3PmPG0xz3ONh7nXMCGHsAp1JwMpEuR5MvYeiJ/0YN5nqasyhf6eZPrZEe4brYabAoXarYC61K7nP+oc33FZy2ho57K/+8Fy35uAVvih5qxUu7vYn+UU0kBO6u7NNSMvnYN/9d1dHLCrgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHXCv894JgBcJkkQAAAAAElFTkSuQmCC"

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
fn col_opt_str(stmt : @sqlite3.Statement, index : Int32) -> String? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Text(s) => if s == "" { None } else { Some(s) }
    @sqlite3.Null => None
    @sqlite3.Integer(i) => Some(i.to_string())
    @sqlite3.Real(d) => Some(d.to_string())
    _ => None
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
fn col_opt_int(stmt : @sqlite3.Statement, index : Int32) -> Int32? {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => Some(i.to_int())
    @sqlite3.Real(d) => Some(d.to_int())
    @sqlite3.Text(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        Some(@string.parse_int(t) catch { _ => return None })
      }
    }
    _ => None
  }
}

///|
fn bind_str(stmt : @sqlite3.Statement, index : Int32, val : String) -> Unit {
  stmt.bind(index~, @sqlite3.Text(val)) catch { _ => () }
}

///|
fn bind_opt_str(
  stmt : @sqlite3.Statement,
  index : Int32,
  val : String?,
) -> Unit {
  match val {
    Some(s) if s != "" => stmt.bind(index~, @sqlite3.Text(s)) catch { _ => () }
    _ => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
  }
}

///|
fn bind_int(stmt : @sqlite3.Statement, index : Int32, val : Int32) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val.to_int64())) catch { _ => () }
}

///|
fn bind_opt_int(stmt : @sqlite3.Statement, index : Int32, val : Int32?) -> Unit {
  match val {
    Some(n) if n > 0 =>
      stmt.bind(index~, @sqlite3.Integer(n.to_int64())) catch {
        _ => ()
      }
    _ => stmt.bind(index~, @sqlite3.Null) catch { _ => () }
  }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(if val { 1L } else { 0L })) catch {
    _ => ()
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
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
  )
  let store : Store = { conn, }
  store.init_schema()
  store.migrate_schema()
  if !skip_seed {
    store.ensure_default_parking_spots()
    store.seed_if_empty()
    store.backfill_v2_demo_data()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS visits (
    #|  id TEXT PRIMARY KEY,
    #|  pass_token TEXT NOT NULL UNIQUE,
    #|  pass_code TEXT NOT NULL UNIQUE,
    #|  source TEXT NOT NULL DEFAULT 'invite',
    #|  status TEXT NOT NULL DEFAULT 'approved',
    #|  visitor_name TEXT NOT NULL,
    #|  visitor_phone TEXT NOT NULL,
    #|  visitor_company TEXT NOT NULL DEFAULT '',
    #|  visitor_id_no TEXT NOT NULL DEFAULT '',
    #|  purpose TEXT NOT NULL DEFAULT '',
    #|  expected_at TEXT NOT NULL,
    #|  expected_end_at TEXT NOT NULL DEFAULT '',
    #|  companion_count INTEGER NOT NULL DEFAULT 1,
    #|  plate_number TEXT NOT NULL DEFAULT '',
    #|  parking_spot_id TEXT NOT NULL DEFAULT '',
    #|  parking_spot_code TEXT NOT NULL DEFAULT '',
    #|  belongings TEXT NOT NULL DEFAULT '',
    #|  reception_location TEXT NOT NULL DEFAULT '',
    #|  host_userid INTEGER NOT NULL DEFAULT 0,
    #|  host_name TEXT NOT NULL DEFAULT '',
    #|  host_dept TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  approved_by INTEGER,
    #|  approved_by_name TEXT NOT NULL DEFAULT '',
    #|  approved_at TEXT,
    #|  reject_reason TEXT NOT NULL DEFAULT '',
    #|  require_nda INTEGER NOT NULL DEFAULT 1,
    #|  nda_signed INTEGER NOT NULL DEFAULT 0,
    #|  nda_signed_at TEXT,
    #|  nda_signer_name TEXT NOT NULL DEFAULT '',
    #|  nda_signature_data TEXT NOT NULL DEFAULT '',
    #|  nda_version TEXT NOT NULL DEFAULT '1.0',
    #|  checked_in_at TEXT,
    #|  checked_in_by INTEGER,
    #|  checked_in_by_name TEXT NOT NULL DEFAULT '',
    #|  checked_out_at TEXT,
    #|  checked_out_by INTEGER,
    #|  checked_out_by_name TEXT NOT NULL DEFAULT '',
    #|  arrival_notified INTEGER NOT NULL DEFAULT 0,
    #|  arrival_notified_at TEXT,
    #|  arrival_notify_status TEXT NOT NULL DEFAULT '',
    #|  overstay_alerted_at TEXT,
    #|  overstay_alert_count INTEGER NOT NULL DEFAULT 0,
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_visits_status ON visits(status);
    #|CREATE INDEX IF NOT EXISTS idx_visits_expected_at ON visits(expected_at);
    #|CREATE INDEX IF NOT EXISTS idx_visits_host ON visits(host_userid);
    #|CREATE INDEX IF NOT EXISTS idx_visits_phone ON visits(visitor_phone);
    #|CREATE TABLE IF NOT EXISTS visit_companions (
    #|  id TEXT PRIMARY KEY,
    #|  visit_id TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  phone TEXT NOT NULL DEFAULT '',
    #|  id_no TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'expected',
    #|  checked_in_at TEXT,
    #|  checked_out_at TEXT,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_visit_companions_visit_id ON visit_companions(visit_id);
    #|CREATE TABLE IF NOT EXISTS parking_spots (
    #|  id TEXT PRIMARY KEY,
    #|  zone TEXT NOT NULL DEFAULT 'B1',
    #|  code TEXT NOT NULL UNIQUE,
    #|  label TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'available',
    #|  current_visit_id TEXT NOT NULL DEFAULT '',
    #|  current_plate TEXT NOT NULL DEFAULT '',
    #|  current_visitor_name TEXT NOT NULL DEFAULT '',
    #|  assigned_at TEXT,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS frequent_visitors (
    #|  id TEXT PRIMARY KEY,
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  is_shared INTEGER NOT NULL DEFAULT 1,
    #|  visitor_name TEXT NOT NULL,
    #|  visitor_phone TEXT NOT NULL,
    #|  visitor_company TEXT NOT NULL DEFAULT '',
    #|  visitor_id_no TEXT NOT NULL DEFAULT '',
    #|  plate_number TEXT NOT NULL DEFAULT '',
    #|  default_purpose TEXT NOT NULL DEFAULT '',
    #|  visit_count INTEGER NOT NULL DEFAULT 1,
    #|  last_visit_at TEXT,
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS blacklist_rules (
    #|  id TEXT PRIMARY KEY,
    #|  match_type TEXT NOT NULL,
    #|  match_value TEXT NOT NULL,
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  hit_count INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS blacklist_logs (
    #|  id TEXT PRIMARY KEY,
    #|  rule_id TEXT NOT NULL,
    #|  match_type TEXT NOT NULL,
    #|  match_value TEXT NOT NULL,
    #|  stage TEXT NOT NULL,
    #|  visitor_name TEXT NOT NULL DEFAULT '',
    #|  visitor_phone TEXT NOT NULL DEFAULT '',
    #|  visitor_company TEXT NOT NULL DEFAULT '',
    #|  visitor_id_no TEXT NOT NULL DEFAULT '',
    #|  operator_name TEXT NOT NULL DEFAULT '',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS known_hosts (
    #|  userid INTEGER PRIMARY KEY,
    #|  nickname TEXT NOT NULL,
    #|  dept TEXT NOT NULL DEFAULT '',
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS known_admins (
    #|  userid INTEGER PRIMARY KEY,
    #|  updated_at TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
fn Store::table_has_column(
  self : Store,
  table : String,
  col_name : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "PRAGMA table_info(\{table})")
  defer {
    stmt.finalize() catch { _ => () }
  }
  while (stmt.step() catch { _ => false }) {
    if col_str(stmt, 1) == col_name {
      return true
    }
  }
  false
}

///|
/// Idempotent column migration for existing 0.1.0 databases.
fn Store::migrate_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let migrations : Array[(String, String)] = [
    ("parking_spot_id", "ALTER TABLE visits ADD COLUMN parking_spot_id TEXT NOT NULL DEFAULT ''"),
    ("parking_spot_code", "ALTER TABLE visits ADD COLUMN parking_spot_code TEXT NOT NULL DEFAULT ''"),
    ("overstay_alerted_at", "ALTER TABLE visits ADD COLUMN overstay_alerted_at TEXT"),
    ("overstay_alert_count", "ALTER TABLE visits ADD COLUMN overstay_alert_count INTEGER NOT NULL DEFAULT 0"),
  ]
  for pair in migrations {
    let (col, alter_sql) = pair
    if !self.table_has_column("visits", col) {
      exec_sql(self.conn, alter_sql)
    }
  }
}

///|
pub fn Store::ensure_default_parking_spots(
  self : Store,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM parking_spots")
  defer {
    stmt.finalize() catch { _ => () }
  }
  let cnt = if (stmt.step() catch { _ => false }) { col_int(stmt, 0) } else { 0 }
  if cnt > 0 {
    return
  }
  let now = @plugin_kit.now_iso()
  let defaults : Array[(String, String, String, String)] = [
    ("pk_b1_01", "B1", "B1-访客01", "B1 电梯厅近端"),
    ("pk_b1_02", "B1", "B1-访客02", "B1 电梯厅近端"),
    ("pk_b1_03", "B1", "B1-访客03", "B1 充电桩旁"),
    ("pk_b1_04", "B1", "B1-访客04", "B1 充电桩旁"),
    ("pk_b1_05", "B1", "B1-访客05", "B1 东区访客通道"),
    ("pk_b1_06", "B1", "B1-访客06", "B1 东区访客通道"),
    ("pk_b1_07", "B1", "B1-访客07", "B1 西区接待车位"),
    ("pk_b1_08", "B1", "B1-访客08", "B1 西区接待车位"),
  ]
  for item in defaults {
    let (id, zone, code, label) = item
    let ins = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO parking_spots (id, zone, code, label, status, current_visit_id, current_plate, current_visitor_name, assigned_at, updated_at) VALUES (?1,?2,?3,?4,'available','','','',NULL,?5)",
    )
    bind_str(ins, 1, id)
    bind_str(ins, 2, zone)
    bind_str(ins, 3, code)
    bind_str(ins, 4, label)
    bind_str(ins, 5, now)
    let _ = ins.step() catch { _ => false }
    ins.finalize() catch { _ => () }
  }
}

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM settings WHERE key = ?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, key)
  let has_row = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("get_setting failed: \{@debug.to_string(e)}")
  }
  if has_row {
    Some(col_str(stmt, 0))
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
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO settings(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, value)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("set_setting failed: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_settings(
  self : Store,
) -> VisitorSettings raise @plugin_kit.ApiFail {
  let pub_en = match self.get_setting("public_register_enabled") {
    Some(v) => v != "false" && v != "0"
    None => true
  }
  let pub_app = match self.get_setting("public_require_approval") {
    Some(v) => v != "false" && v != "0"
    None => true
  }
  let def_nda = match self.get_setting("default_require_nda") {
    Some(v) => v != "false" && v != "0"
    None => true
  }
  let def_loc = match self.get_setting("default_location") {
    Some(v) if v.trim().to_owned() != "" => v
    _ => "A座一楼大堂前台"
  }
  let nda_title = match self.get_setting("nda_title") {
    Some(v) if v.trim().to_owned() != "" => v
    _ => DEFAULT_NDA_TITLE
  }
  let nda_content = match self.get_setting("nda_content") {
    Some(v) if v.trim().to_owned() != "" => v
    _ => DEFAULT_NDA_CONTENT
  }
  let nda_version = match self.get_setting("nda_version") {
    Some(v) if v.trim().to_owned() != "" => v
    _ => "1.0"
  }
  let kiosk_enabled = match self.get_setting("kiosk_enabled") {
    Some(v) => v != "false" && v != "0"
    None => true
  }
  let kiosk_auto_approve = match self.get_setting("kiosk_auto_approve") {
    Some(v) => v != "false" && v != "0"
    None => true
  }
  let overstay_enabled = match self.get_setting("overstay_enabled") {
    Some(v) => v != "false" && v != "0"
    None => true
  }
  let overstay_max_hours = match self.get_setting("overstay_max_hours") {
    Some(v) => {
      let n = @string.parse_int(v.trim().to_owned()) catch { _ => 4 }
      if n >= 1 && n <= 48 { n } else { 4 }
    }
    None => 4
  }
  let overstay_cutoff_time = match self.get_setting("overstay_cutoff_time") {
    Some(v) if is_valid_hhmm(v) => v.trim().to_owned()
    _ => "19:00"
  }
  {
    public_register_enabled: pub_en,
    public_require_approval: pub_app,
    default_require_nda: def_nda,
    default_location: def_loc,
    nda_title,
    nda_content,
    nda_version,
    kiosk_enabled,
    kiosk_auto_approve,
    overstay_enabled,
    overstay_max_hours,
    overstay_cutoff_time,
  }
}

///|
pub fn Store::save_settings(
  self : Store,
  s : VisitorSettings,
) -> Unit raise @plugin_kit.ApiFail {
  self.set_setting(
    "public_register_enabled",
    if s.public_register_enabled { "true" } else { "false" },
  )
  self.set_setting(
    "public_require_approval",
    if s.public_require_approval { "true" } else { "false" },
  )
  self.set_setting(
    "default_require_nda",
    if s.default_require_nda { "true" } else { "false" },
  )
  self.set_setting("default_location", s.default_location)
  self.set_setting("nda_title", s.nda_title)
  self.set_setting("nda_content", s.nda_content)
  self.set_setting("nda_version", s.nda_version)
  self.set_setting(
    "kiosk_enabled",
    if s.kiosk_enabled { "true" } else { "false" },
  )
  self.set_setting(
    "kiosk_auto_approve",
    if s.kiosk_auto_approve { "true" } else { "false" },
  )
  self.set_setting(
    "overstay_enabled",
    if s.overstay_enabled { "true" } else { "false" },
  )
  self.set_setting("overstay_max_hours", s.overstay_max_hours.to_string())
  self.set_setting("overstay_cutoff_time", s.overstay_cutoff_time)
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  match self.get_setting("bot_config") {
    None => { userid: None, token: "", name: DEFAULT_BOT_NAME }
    Some(raw) => {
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
  }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  let obj : Map[String, Json] = Map([])
  match cfg.userid {
    Some(uid) => obj["userid"] = Json::number(uid.to_double())
    None => obj["userid"] = Json::null()
  }
  obj["token"] = Json::string(cfg.token)
  obj["name"] = Json::string(cfg.name)
  self.set_setting("bot_config", Json::object(obj).stringify())
}

///|
pub fn Store::record_known_host(
  self : Store,
  userid : Int32,
  nickname : String,
  dept~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 || nickname.trim().to_owned() == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO known_hosts(userid, nickname, dept, updated_at) VALUES(?1, ?2, ?3, ?4) ON CONFLICT(userid) DO UPDATE SET nickname = excluded.nickname, dept = CASE WHEN excluded.dept != '' THEN excluded.dept ELSE known_hosts.dept END, updated_at = excluded.updated_at",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, nickname.trim().to_owned())
  bind_str(stmt, 3, dept.trim().to_owned())
  bind_str(stmt, 4, @plugin_kit.now_iso())
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::list_known_hosts(
  self : Store,
) -> Array[PublicHostItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid, nickname, dept FROM known_hosts ORDER BY updated_at DESC LIMIT 100",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  let out : Array[PublicHostItem] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      userid: col_int(stmt, 0),
      nickname: col_str(stmt, 1),
      dept: col_str(stmt, 2),
    })
  }
  out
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
    "INSERT INTO known_admins(userid, updated_at) VALUES(?1, ?2) ON CONFLICT(userid) DO UPDATE SET updated_at = excluded.updated_at",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_int(stmt, 1, userid)
  bind_str(stmt, 2, @plugin_kit.now_iso())
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::list_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid FROM known_admins ORDER BY userid ASC",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  let out : Array[Int32] = []
  while (stmt.step() catch { _ => false }) {
    let uid = col_int(stmt, 0)
    if uid > 0 {
      out.push(uid)
    }
  }
  out
}

///|
/// Companions persistence
pub fn Store::list_companions(
  self : Store,
  visit_id : String,
) -> Array[VisitCompanion] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, visit_id, name, phone, id_no, status, checked_in_at, checked_out_at, created_at FROM visit_companions WHERE visit_id = ?1 ORDER BY created_at ASC, id ASC",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, visit_id)
  let out : Array[VisitCompanion] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      visit_id: col_str(stmt, 1),
      name: col_str(stmt, 2),
      phone: col_str(stmt, 3),
      id_no: col_str(stmt, 4),
      status: col_str(stmt, 5),
      checked_in_at: col_opt_str(stmt, 6),
      checked_out_at: col_opt_str(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  out
}

///|
fn Store::list_all_companions_map(
  self : Store,
) -> Map[String, Array[VisitCompanion]] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, visit_id, name, phone, id_no, status, checked_in_at, checked_out_at, created_at FROM visit_companions ORDER BY created_at ASC, id ASC",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  let map : Map[String, Array[VisitCompanion]] = Map([])
  while (stmt.step() catch { _ => false }) {
    let c : VisitCompanion = {
      id: col_str(stmt, 0),
      visit_id: col_str(stmt, 1),
      name: col_str(stmt, 2),
      phone: col_str(stmt, 3),
      id_no: col_str(stmt, 4),
      status: col_str(stmt, 5),
      checked_in_at: col_opt_str(stmt, 6),
      checked_out_at: col_opt_str(stmt, 7),
      created_at: col_str(stmt, 8),
    }
    match map.get(c.visit_id) {
      Some(arr) => arr.push(c)
      None => map[c.visit_id] = [c]
    }
  }
  map
}

///|
pub fn Store::replace_companions(
  self : Store,
  visit_id : String,
  companions : Array[VisitCompanion],
) -> Unit raise @plugin_kit.ApiFail {
  let del = prepare_stmt(
    self.conn,
    "DELETE FROM visit_companions WHERE visit_id = ?1",
  )
  bind_str(del, 1, visit_id)
  let _ = del.step() catch { _ => false }
  del.finalize() catch { _ => () }

  for c in companions {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO visit_companions (id, visit_id, name, phone, id_no, status, checked_in_at, checked_out_at, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
    )
    bind_str(ins, 1, c.id)
    bind_str(ins, 2, visit_id)
    bind_str(ins, 3, c.name)
    bind_str(ins, 4, c.phone)
    bind_str(ins, 5, c.id_no)
    bind_str(ins, 6, c.status)
    bind_opt_str(ins, 7, c.checked_in_at)
    bind_opt_str(ins, 8, c.checked_out_at)
    bind_str(ins, 9, c.created_at)
    let _ = ins.step() catch {
      e => {
        ins.finalize() catch { _ => () }
        raise @plugin_kit.Internal(
          "insert companion failed: \{@debug.to_string(e)}",
        )
      }
    }
    ins.finalize() catch { _ => () }
  }
}

///|
pub fn Store::update_companion_status(
  self : Store,
  visit_id : String,
  companion_id : String,
  status : String,
  ts : String,
) -> VisitCompanion? raise @plugin_kit.ApiFail {
  let list = self.list_companions(visit_id)
  let mut target : VisitCompanion? = None
  for c in list {
    if c.id == companion_id {
      target = Some(c)
      break
    }
  }
  match target {
    None => None
    Some(c) => {
      let next_ci = if status == "checked_in" { Some(ts) } else { c.checked_in_at }
      let next_co = if status == "checked_out" {
        Some(ts)
      } else {
        c.checked_out_at
      }
      let stmt = prepare_stmt(
        self.conn,
        "UPDATE visit_companions SET status = ?3, checked_in_at = ?4, checked_out_at = ?5 WHERE id = ?1 AND visit_id = ?2",
      )
      defer {
        stmt.finalize() catch { _ => () }
      }
      bind_str(stmt, 1, companion_id)
      bind_str(stmt, 2, visit_id)
      bind_str(stmt, 3, status)
      bind_opt_str(stmt, 4, next_ci)
      bind_opt_str(stmt, 5, next_co)
      let _ = stmt.step() catch {
        e =>
          raise @plugin_kit.Internal(
            "update_companion_status failed: \{@debug.to_string(e)}",
          )
      }
      Some({ ..c, status, checked_in_at: next_ci, checked_out_at: next_co })
    }
  }
}

///|
pub fn Store::checkin_companions(
  self : Store,
  visit_id : String,
  ts : String,
  only_ids~ : Array[String] = [],
) -> Unit raise @plugin_kit.ApiFail {
  let list = self.list_companions(visit_id)
  for c in list {
    let should = if only_ids.is_empty() {
      c.status == "expected"
    } else {
      only_ids.contains(c.id)
    }
    if should {
      let _ = self.update_companion_status(visit_id, c.id, "checked_in", ts)
    }
  }
}

///|
pub fn Store::checkout_all_companions(
  self : Store,
  visit_id : String,
  ts : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE visit_companions SET status = 'checked_out', checked_out_at = ?2 WHERE visit_id = ?1 AND status = 'checked_in'",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, visit_id)
  bind_str(stmt, 2, ts)
  let _ = stmt.step() catch { _ => false }
}

///|
/// Parking spots management
pub fn Store::list_parking_spots(
  self : Store,
) -> Array[ParkingSpot] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, zone, code, label, status, current_visit_id, current_plate, current_visitor_name, assigned_at, updated_at FROM parking_spots ORDER BY zone ASC, code ASC",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  let out : Array[ParkingSpot] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      zone: col_str(stmt, 1),
      code: col_str(stmt, 2),
      label: col_str(stmt, 3),
      status: col_str(stmt, 4),
      current_visit_id: col_str(stmt, 5),
      current_plate: col_str(stmt, 6),
      current_visitor_name: col_str(stmt, 7),
      assigned_at: col_opt_str(stmt, 8),
      updated_at: col_str(stmt, 9),
    })
  }
  out
}

///|
pub fn Store::get_parking_spot(
  self : Store,
  id : String,
) -> ParkingSpot? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, zone, code, label, status, current_visit_id, current_plate, current_visitor_name, assigned_at, updated_at FROM parking_spots WHERE id = ?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, id)
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      zone: col_str(stmt, 1),
      code: col_str(stmt, 2),
      label: col_str(stmt, 3),
      status: col_str(stmt, 4),
      current_visit_id: col_str(stmt, 5),
      current_plate: col_str(stmt, 6),
      current_visitor_name: col_str(stmt, 7),
      assigned_at: col_opt_str(stmt, 8),
      updated_at: col_str(stmt, 9),
    })
  } else {
    None
  }
}

///|
pub fn Store::create_parking_spot(
  self : Store,
  spot : ParkingSpot,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = self.list_parking_spots()
  for s in existing {
    if s.code.to_lower() == spot.code.to_lower() {
      raise @plugin_kit.Conflict("DUPLICATE_SPOT_CODE", "车位编号「\{spot.code}」已存在")
    }
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO parking_spots (id, zone, code, label, status, current_visit_id, current_plate, current_visitor_name, assigned_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, spot.id)
  bind_str(stmt, 2, spot.zone)
  bind_str(stmt, 3, spot.code)
  bind_str(stmt, 4, spot.label)
  bind_str(stmt, 5, spot.status)
  bind_str(stmt, 6, spot.current_visit_id)
  bind_str(stmt, 7, spot.current_plate)
  bind_str(stmt, 8, spot.current_visitor_name)
  bind_opt_str(stmt, 9, spot.assigned_at)
  bind_str(stmt, 10, spot.updated_at)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "create_parking_spot failed: \{@debug.to_string(e)}",
      )
  }
}

///|
pub fn Store::assign_parking_spot(
  self : Store,
  spot_id : String,
  visit_id : String,
  plate : String,
  visitor_name : String,
) -> ParkingSpot raise @plugin_kit.ApiFail {
  let spot = match self.get_parking_spot(spot_id) {
    None => raise @plugin_kit.NotFound("指定的临时车位不存在")
    Some(s) => s
  }
  if spot.status == "disabled" {
    raise @plugin_kit.BadRequest("PARKING_SPOT_DISABLED", "车位「\{spot.code}」当前已停用")
  }
  if spot.status == "occupied" &&
    spot.current_visit_id != "" &&
    spot.current_visit_id != visit_id {
    raise @plugin_kit.Conflict(
      "PARKING_SPOT_CONFLICT",
      "临时车位「\{spot.code}」已被访客「\{spot.current_visitor_name}」占用，请选择其他空余车位",
    )
  }
  // Release any other spot previously held by this visit
  let now = @plugin_kit.now_iso()
  let rel = prepare_stmt(
    self.conn,
    "UPDATE parking_spots SET status='available', current_visit_id='', current_plate='', current_visitor_name='', assigned_at=NULL, updated_at=?2 WHERE current_visit_id=?1 AND id!=?3",
  )
  bind_str(rel, 1, visit_id)
  bind_str(rel, 2, now)
  bind_str(rel, 3, spot_id)
  let _ = rel.step() catch { _ => false }
  rel.finalize() catch { _ => () }

  let upd = prepare_stmt(
    self.conn,
    "UPDATE parking_spots SET status='occupied', current_visit_id=?2, current_plate=?3, current_visitor_name=?4, assigned_at=?5, updated_at=?5 WHERE id=?1",
  )
  defer {
    upd.finalize() catch { _ => () }
  }
  bind_str(upd, 1, spot_id)
  bind_str(upd, 2, visit_id)
  bind_str(upd, 3, plate)
  bind_str(upd, 4, visitor_name)
  bind_str(upd, 5, now)
  let _ = upd.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "assign_parking_spot failed: \{@debug.to_string(e)}",
      )
  }
  {
    ..spot,
    status: "occupied",
    current_visit_id: visit_id,
    current_plate: plate,
    current_visitor_name: visitor_name,
    assigned_at: Some(now),
    updated_at: now,
  }
}

///|
pub fn Store::release_parking_for_visit(
  self : Store,
  visit_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  if visit_id == "" {
    return
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE parking_spots SET status='available', current_visit_id='', current_plate='', current_visitor_name='', assigned_at=NULL, updated_at=?2 WHERE current_visit_id=?1 AND status='occupied'",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, visit_id)
  bind_str(stmt, 2, now)
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::release_parking_spot(
  self : Store,
  spot_id : String,
) -> ParkingSpot? raise @plugin_kit.ApiFail {
  let spot = match self.get_parking_spot(spot_id) {
    None => return None
    Some(s) => s
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE parking_spots SET status='available', current_visit_id='', current_plate='', current_visitor_name='', assigned_at=NULL, updated_at=?2 WHERE id=?1",
  )
  bind_str(stmt, 1, spot_id)
  bind_str(stmt, 2, now)
  let _ = stmt.step() catch { _ => false }
  stmt.finalize() catch { _ => () }

  if spot.current_visit_id != "" {
    let uv = prepare_stmt(
      self.conn,
      "UPDATE visits SET parking_spot_id='', parking_spot_code='', updated_at=?2 WHERE id=?1",
    )
    bind_str(uv, 1, spot.current_visit_id)
    bind_str(uv, 2, now)
    let _ = uv.step() catch { _ => false }
    uv.finalize() catch { _ => () }
  }
  Some({
    ..spot,
    status: "available",
    current_visit_id: "",
    current_plate: "",
    current_visitor_name: "",
    assigned_at: None,
    updated_at: now,
  })
}

///|
pub fn Store::update_parking_spot(
  self : Store,
  spot_id : String,
  status : String,
  label : String,
) -> ParkingSpot? raise @plugin_kit.ApiFail {
  let spot = match self.get_parking_spot(spot_id) {
    None => return None
    Some(s) => s
  }
  if status == "disabled" && spot.status == "occupied" {
    raise @plugin_kit.Conflict(
      "PARKING_SPOT_OCCUPIED",
      "车位「\{spot.code}」当前有在停车辆，请先释放车位再停用",
    )
  }
  let now = @plugin_kit.now_iso()
  let next_status = if status == "disabled" || status == "available" {
    status
  } else {
    spot.status
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE parking_spots SET status=?2, label=?3, updated_at=?4 WHERE id=?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, spot_id)
  bind_str(stmt, 2, next_status)
  bind_str(stmt, 3, label)
  bind_str(stmt, 4, now)
  let _ = stmt.step() catch { _ => false }
  Some({ ..spot, status: next_status, label, updated_at: now })
}

///|
pub fn Store::delete_parking_spot(
  self : Store,
  spot_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  match self.get_parking_spot(spot_id) {
    None => return false
    Some(s) =>
      if s.status == "occupied" {
        raise @plugin_kit.Conflict(
          "PARKING_SPOT_OCCUPIED",
          "车位「\{s.code}」当前已被占用，无法删除",
        )
      }
  }
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM parking_spots WHERE id = ?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, spot_id)
  let _ = stmt.step() catch { _ => false }
  true
}

///|
const VISIT_SELECT_COLS : String = "id, pass_token, pass_code, source, status, visitor_name, visitor_phone, visitor_company, visitor_id_no, purpose, expected_at, expected_end_at, companion_count, plate_number, parking_spot_id, parking_spot_code, belongings, reception_location, host_userid, host_name, host_dept, created_by, created_by_name, approved_by, approved_by_name, approved_at, reject_reason, require_nda, nda_signed, nda_signed_at, nda_signer_name, nda_signature_data, nda_version, checked_in_at, checked_in_by, checked_in_by_name, checked_out_at, checked_out_by, checked_out_by_name, arrival_notified, arrival_notified_at, arrival_notify_status, overstay_alerted_at, overstay_alert_count, notes, created_at, updated_at"

///|
fn scan_visit(
  stmt : @sqlite3.Statement,
  companions : Array[VisitCompanion],
) -> VisitRecord {
  {
    id: col_str(stmt, 0),
    pass_token: col_str(stmt, 1),
    pass_code: col_str(stmt, 2),
    source: col_str(stmt, 3),
    status: col_str(stmt, 4),
    visitor_name: col_str(stmt, 5),
    visitor_phone: col_str(stmt, 6),
    visitor_company: col_str(stmt, 7),
    visitor_id_no: col_str(stmt, 8),
    purpose: col_str(stmt, 9),
    expected_at: col_str(stmt, 10),
    expected_end_at: col_str(stmt, 11),
    companion_count: col_int(stmt, 12),
    companions,
    plate_number: col_str(stmt, 13),
    parking_spot_id: col_str(stmt, 14),
    parking_spot_code: col_str(stmt, 15),
    belongings: col_str(stmt, 16),
    reception_location: col_str(stmt, 17),
    host_userid: col_int(stmt, 18),
    host_name: col_str(stmt, 19),
    host_dept: col_str(stmt, 20),
    created_by: col_int(stmt, 21),
    created_by_name: col_str(stmt, 22),
    approved_by: col_opt_int(stmt, 23),
    approved_by_name: col_str(stmt, 24),
    approved_at: col_opt_str(stmt, 25),
    reject_reason: col_str(stmt, 26),
    require_nda: col_int(stmt, 27) != 0,
    nda_signed: col_int(stmt, 28) != 0,
    nda_signed_at: col_opt_str(stmt, 29),
    nda_signer_name: col_str(stmt, 30),
    nda_signature_data: col_str(stmt, 31),
    nda_version: col_str(stmt, 32),
    checked_in_at: col_opt_str(stmt, 33),
    checked_in_by: col_opt_int(stmt, 34),
    checked_in_by_name: col_str(stmt, 35),
    checked_out_at: col_opt_str(stmt, 36),
    checked_out_by: col_opt_int(stmt, 37),
    checked_out_by_name: col_str(stmt, 38),
    arrival_notified: col_int(stmt, 39) != 0,
    arrival_notified_at: col_opt_str(stmt, 40),
    arrival_notify_status: col_str(stmt, 41),
    overstay_alerted_at: col_opt_str(stmt, 42),
    overstay_alert_count: col_int(stmt, 43),
    notes: col_str(stmt, 44),
    created_at: col_str(stmt, 45),
    updated_at: col_str(stmt, 46),
  }
}

///|
pub fn Store::insert_visit(
  self : Store,
  v : VisitRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO visits (\{VISIT_SELECT_COLS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,?28,?29,?30,?31,?32,?33,?34,?35,?36,?37,?38,?39,?40,?41,?42,?43,?44,?45,?46,?47)",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, v.id)
  bind_str(stmt, 2, v.pass_token)
  bind_str(stmt, 3, v.pass_code)
  bind_str(stmt, 4, v.source)
  bind_str(stmt, 5, v.status)
  bind_str(stmt, 6, v.visitor_name)
  bind_str(stmt, 7, v.visitor_phone)
  bind_str(stmt, 8, v.visitor_company)
  bind_str(stmt, 9, v.visitor_id_no)
  bind_str(stmt, 10, v.purpose)
  bind_str(stmt, 11, v.expected_at)
  bind_str(stmt, 12, v.expected_end_at)
  bind_int(stmt, 13, v.companion_count)
  bind_str(stmt, 14, v.plate_number)
  bind_str(stmt, 15, v.parking_spot_id)
  bind_str(stmt, 16, v.parking_spot_code)
  bind_str(stmt, 17, v.belongings)
  bind_str(stmt, 18, v.reception_location)
  bind_int(stmt, 19, v.host_userid)
  bind_str(stmt, 20, v.host_name)
  bind_str(stmt, 21, v.host_dept)
  bind_int(stmt, 22, v.created_by)
  bind_str(stmt, 23, v.created_by_name)
  bind_opt_int(stmt, 24, v.approved_by)
  bind_str(stmt, 25, v.approved_by_name)
  bind_opt_str(stmt, 26, v.approved_at)
  bind_str(stmt, 27, v.reject_reason)
  bind_bool(stmt, 28, v.require_nda)
  bind_bool(stmt, 29, v.nda_signed)
  bind_opt_str(stmt, 30, v.nda_signed_at)
  bind_str(stmt, 31, v.nda_signer_name)
  bind_str(stmt, 32, v.nda_signature_data)
  bind_str(stmt, 33, v.nda_version)
  bind_opt_str(stmt, 34, v.checked_in_at)
  bind_opt_int(stmt, 35, v.checked_in_by)
  bind_str(stmt, 36, v.checked_in_by_name)
  bind_opt_str(stmt, 37, v.checked_out_at)
  bind_opt_int(stmt, 38, v.checked_out_by)
  bind_str(stmt, 39, v.checked_out_by_name)
  bind_bool(stmt, 40, v.arrival_notified)
  bind_opt_str(stmt, 41, v.arrival_notified_at)
  bind_str(stmt, 42, v.arrival_notify_status)
  bind_opt_str(stmt, 43, v.overstay_alerted_at)
  bind_int(stmt, 44, v.overstay_alert_count)
  bind_str(stmt, 45, v.notes)
  bind_str(stmt, 46, v.created_at)
  bind_str(stmt, 47, v.updated_at)
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_visit failed: \{@debug.to_string(e)}")
  }
  if !v.companions.is_empty() {
    self.replace_companions(v.id, v.companions)
  }
}

///|
pub fn Store::update_visit(
  self : Store,
  v : VisitRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE visits SET status=?2, visitor_name=?3, visitor_phone=?4, visitor_company=?5, visitor_id_no=?6, purpose=?7, expected_at=?8, expected_end_at=?9, companion_count=?10, plate_number=?11, parking_spot_id=?12, parking_spot_code=?13, belongings=?14, reception_location=?15, host_userid=?16, host_name=?17, host_dept=?18, approved_by=?19, approved_by_name=?20, approved_at=?21, reject_reason=?22, require_nda=?23, nda_signed=?24, nda_signed_at=?25, nda_signer_name=?26, nda_signature_data=?27, nda_version=?28, checked_in_at=?29, checked_in_by=?30, checked_in_by_name=?31, checked_out_at=?32, checked_out_by=?33, checked_out_by_name=?34, arrival_notified=?35, arrival_notified_at=?36, arrival_notify_status=?37, overstay_alerted_at=?38, overstay_alert_count=?39, notes=?40, updated_at=?41 WHERE id=?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, v.id)
  bind_str(stmt, 2, v.status)
  bind_str(stmt, 3, v.visitor_name)
  bind_str(stmt, 4, v.visitor_phone)
  bind_str(stmt, 5, v.visitor_company)
  bind_str(stmt, 6, v.visitor_id_no)
  bind_str(stmt, 7, v.purpose)
  bind_str(stmt, 8, v.expected_at)
  bind_str(stmt, 9, v.expected_end_at)
  bind_int(stmt, 10, v.companion_count)
  bind_str(stmt, 11, v.plate_number)
  bind_str(stmt, 12, v.parking_spot_id)
  bind_str(stmt, 13, v.parking_spot_code)
  bind_str(stmt, 14, v.belongings)
  bind_str(stmt, 15, v.reception_location)
  bind_int(stmt, 16, v.host_userid)
  bind_str(stmt, 17, v.host_name)
  bind_str(stmt, 18, v.host_dept)
  bind_opt_int(stmt, 19, v.approved_by)
  bind_str(stmt, 20, v.approved_by_name)
  bind_opt_str(stmt, 21, v.approved_at)
  bind_str(stmt, 22, v.reject_reason)
  bind_bool(stmt, 23, v.require_nda)
  bind_bool(stmt, 24, v.nda_signed)
  bind_opt_str(stmt, 25, v.nda_signed_at)
  bind_str(stmt, 26, v.nda_signer_name)
  bind_str(stmt, 27, v.nda_signature_data)
  bind_str(stmt, 28, v.nda_version)
  bind_opt_str(stmt, 29, v.checked_in_at)
  bind_opt_int(stmt, 30, v.checked_in_by)
  bind_str(stmt, 31, v.checked_in_by_name)
  bind_opt_str(stmt, 32, v.checked_out_at)
  bind_opt_int(stmt, 33, v.checked_out_by)
  bind_str(stmt, 34, v.checked_out_by_name)
  bind_bool(stmt, 35, v.arrival_notified)
  bind_opt_str(stmt, 36, v.arrival_notified_at)
  bind_str(stmt, 37, v.arrival_notify_status)
  bind_opt_str(stmt, 38, v.overstay_alerted_at)
  bind_int(stmt, 39, v.overstay_alert_count)
  bind_str(stmt, 40, v.notes)
  bind_str(stmt, 41, v.updated_at)
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_visit failed: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::mark_overstay_alerted(
  self : Store,
  visit_id : String,
  ts : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE visits SET overstay_alerted_at = ?2, overstay_alert_count = overstay_alert_count + 1, updated_at = ?2 WHERE id = ?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, visit_id)
  bind_str(stmt, 2, ts)
  let _ = stmt.step() catch { _ => false }
}

///|
pub fn Store::get_visit(
  self : Store,
  id : String,
) -> VisitRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{VISIT_SELECT_COLS} FROM visits WHERE id = ?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, id)
  let has_row = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_visit failed: \{@debug.to_string(e)}")
  }
  if has_row {
    let companions = self.list_companions(id)
    Some(scan_visit(stmt, companions))
  } else {
    None
  }
}

///|
pub fn Store::get_visit_by_token(
  self : Store,
  pass_token : String,
) -> VisitRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{VISIT_SELECT_COLS} FROM visits WHERE pass_token = ?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, pass_token)
  let has_row = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "get_visit_by_token failed: \{@debug.to_string(e)}",
      )
  }
  if has_row {
    let vid = col_str(stmt, 0)
    let companions = self.list_companions(vid)
    Some(scan_visit(stmt, companions))
  } else {
    None
  }
}

///|
pub fn Store::delete_visit(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let existing = self.get_visit(id)
  if existing is None {
    return false
  }
  self.release_parking_for_visit(id)
  let dc = prepare_stmt(
    self.conn,
    "DELETE FROM visit_companions WHERE visit_id = ?1",
  )
  bind_str(dc, 1, id)
  let _ = dc.step() catch { _ => false }
  dc.finalize() catch { _ => () }

  let stmt = prepare_stmt(self.conn, "DELETE FROM visits WHERE id = ?1")
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_visit failed: \{@debug.to_string(e)}")
  }
  true
}

///|
pub fn Store::list_visits(
  self : Store,
  status~ : String = "",
  source~ : String = "",
  keyword~ : String = "",
  date_from~ : String = "",
  date_to~ : String = "",
  only_userid~ : Int32 = 0,
) -> Array[VisitRecord] raise @plugin_kit.ApiFail {
  let comp_map = self.list_all_companions_map()
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{VISIT_SELECT_COLS} FROM visits ORDER BY CASE status WHEN 'checked_in' THEN 0 WHEN 'pending' THEN 1 WHEN 'approved' THEN 2 WHEN 'checked_out' THEN 3 ELSE 4 END, expected_at DESC, created_at DESC",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  let kw = keyword.trim().to_owned().to_lower()
  let st = status.trim().to_owned()
  let src = source.trim().to_owned()
  let df = date_from.trim().to_owned()
  let dt = date_to.trim().to_owned()
  let out : Array[VisitRecord] = []
  while (stmt.step() catch { _ => false }) {
    let vid = col_str(stmt, 0)
    let comps = comp_map.get(vid).unwrap_or([])
    let v = scan_visit(stmt, comps)
    if only_userid > 0 && v.host_userid != only_userid && v.created_by != only_userid {
      continue
    }
    if st != "" && st != "all" && v.status != st {
      continue
    }
    if src != "" && src != "all" && v.source != src {
      continue
    }
    let d = date_part(v.expected_at)
    if df != "" && d < df {
      continue
    }
    if dt != "" && d > dt {
      continue
    }
    if kw != "" {
      let comp_text = v.companions.map(c => "\{c.name} \{c.phone}").join(" ")
      let hay = "\{v.visitor_name} \{v.visitor_phone} \{v.visitor_company} \{v.pass_code} \{v.host_name} \{v.purpose} \{v.plate_number} \{v.parking_spot_code} \{comp_text}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push(v)
  }
  out
}

///|
pub fn Store::lookup_visits_for_checkin(
  self : Store,
  query : String,
) -> Array[VisitRecord] raise @plugin_kit.ApiFail {
  let raw = query.trim().to_owned()
  if raw == "" {
    return []
  }
  let mut token_hint = raw
  if raw.contains("/public/pass/") {
    let parts : Array[String] = []
    for p in raw.split("/public/pass/") {
      parts.push(p.to_owned())
    }
    if parts.length() >= 2 {
      let tail = parts[parts.length() - 1]
      let clean_parts : Array[String] = []
      for seg in tail.split("?") {
        clean_parts.push(seg.to_owned())
      }
      if !clean_parts.is_empty() {
        token_hint = clean_parts[0].trim().to_owned()
      }
    }
  }
  let q_upper = token_hint.to_upper()
  let q_phone = normalize_phone(token_hint)
  let q_lower = token_hint.to_lower()
  let all = self.list_visits()
  let exact : Array[VisitRecord] = []
  let fuzzy : Array[VisitRecord] = []
  for v in all {
    if v.pass_code.to_upper() == q_upper || v.pass_token == token_hint {
      exact.push(v)
      continue
    }
    if q_phone.length() >= 4 && normalize_phone(v.visitor_phone).contains(q_phone) {
      fuzzy.push(v)
      continue
    }
    let mut comp_matched = false
    for c in v.companions {
      if (q_phone.length() >= 4 && normalize_phone(c.phone).contains(q_phone)) ||
        (q_lower.length() >= 2 && c.name.to_lower().contains(q_lower)) {
        comp_matched = true
        break
      }
    }
    if comp_matched {
      fuzzy.push(v)
      continue
    }
    if q_lower.length() >= 2 &&
      (
        v.visitor_name.to_lower().contains(q_lower) ||
        v.pass_code.to_lower().contains(q_lower) ||
        v.visitor_company.to_lower().contains(q_lower) ||
        v.plate_number.to_lower().contains(q_lower) ||
        v.parking_spot_code.to_lower().contains(q_lower)
      ) {
      fuzzy.push(v)
    }
  }
  if !exact.is_empty() {
    exact
  } else {
    fuzzy
  }
}

///|
pub fn Store::get_stats(
  self : Store,
  only_userid~ : Int32 = 0,
) -> DashboardStats raise @plugin_kit.ApiFail {
  let today = today_date_str()
  let now_ms = @plugin_kit.now_ms()
  let settings = self.get_settings()
  let visits = self.list_visits(only_userid~)
  let mut in_house_today : Int32 = 0
  let mut expected_today : Int32 = 0
  let mut pending_approval : Int32 = 0
  let mut checked_out_today : Int32 = 0
  let mut overstay_count : Int32 = 0
  for v in visits {
    let d = date_part(v.expected_at)
    if v.status == "checked_in" {
      in_house_today += 1
      let ov = compute_overstay_info(v, settings, now_ms)
      if ov.is_overstay {
        overstay_count += 1
      }
    } else if v.status == "pending" {
      pending_approval += 1
    } else if v.status == "approved" && d == today {
      expected_today += 1
    } else if v.status == "checked_out" {
      let out_date = match v.checked_out_at {
        Some(ts) => date_part(ts)
        None => d
      }
      if out_date == today || d == today {
        checked_out_today += 1
      }
    }
  }
  let rules = self.list_blacklist_rules()
  let logs = self.list_blacklist_logs(limit=500)
  let frequents = self.list_frequent_visitors(0)
  let spots = self.list_parking_spots()
  let mut parking_occupied : Int32 = 0
  let mut parking_available : Int32 = 0
  for s in spots {
    if s.status == "occupied" {
      parking_occupied += 1
    } else if s.status == "available" {
      parking_available += 1
    }
  }
  {
    in_house_today,
    expected_today,
    pending_approval,
    total_visits: visits.length(),
    checked_out_today,
    blacklist_hits: logs.length(),
    frequent_count: frequents.length(),
    blacklist_rule_count: rules.length(),
    overstay_count,
    parking_total: spots.length(),
    parking_occupied,
    parking_available,
  }
}

///|
pub fn Store::get_analytics(
  self : Store,
  days~ : Int32 = 14,
  only_userid~ : Int32 = 0,
) -> AnalyticsReport raise @plugin_kit.ApiFail {
  let clamped_days = if days < 7 { 7 } else if days > 30 { 30 } else { days }
  let now_ms = @plugin_kit.now_ms()
  let settings = self.get_settings()
  let visits = self.list_visits(only_userid~)

  // Prepare last N days slots (oldest -> today)
  let day_dates : Array[String] = []
  let day_index : Map[String, Int] = Map([])
  let day_total : Array[Int32] = []
  let day_guests : Array[Int32] = []
  let day_invite : Array[Int32] = []
  let day_public : Array[Int32] = []
  let day_kiosk : Array[Int32] = []

  for offset_rev in 0..<clamped_days {
    let offset = clamped_days - 1 - offset_rev
    let ms = now_ms - offset.to_int64() * 86_400_000L
    let d = local_date_str(ms)
    day_index[d] = day_dates.length()
    day_dates.push(d)
    day_total.push(0)
    day_guests.push(0)
    day_invite.push(0)
    day_public.push(0)
    day_kiosk.push(0)
  }

  let company_visits : Map[String, Int32] = Map([])
  let company_guests : Map[String, Int32] = Map([])

  let mut total_visits : Int32 = 0
  let mut total_guests : Int32 = 0
  let mut nda_required_count : Int32 = 0
  let mut nda_signed_count : Int32 = 0
  let mut completed_count : Int32 = 0
  let mut stay_minutes_sum : Int64 = 0L
  let mut checked_in_or_out_count : Int32 = 0
  let mut overstay_count : Int32 = 0
  let mut invite_count : Int32 = 0
  let mut public_count : Int32 = 0
  let mut kiosk_count : Int32 = 0

  for v in visits {
    if v.status == "rejected" || v.status == "cancelled" {
      continue
    }
    total_visits += 1
    let guests = if v.companion_count > 0 { v.companion_count } else { 1 }
    total_guests += guests

    match v.source {
      "public" => public_count += 1
      "kiosk" => kiosk_count += 1
      _ => invite_count += 1
    }

    let d = date_part(v.expected_at)
    if day_index.get(d) is Some(idx) {
      day_total[idx] = day_total[idx] + 1
      day_guests[idx] = day_guests[idx] + guests
      match v.source {
        "public" => day_public[idx] = day_public[idx] + 1
        "kiosk" => day_kiosk[idx] = day_kiosk[idx] + 1
        _ => day_invite[idx] = day_invite[idx] + 1
      }
    }

    let comp = v.visitor_company.trim().to_owned()
    if comp != "" {
      company_visits[comp] = company_visits.get(comp).unwrap_or(0) + 1
      company_guests[comp] = company_guests.get(comp).unwrap_or(0) + guests
    }

    if v.require_nda {
      nda_required_count += 1
      if v.nda_signed {
        nda_signed_count += 1
      }
    }

    if v.status == "checked_in" || v.status == "checked_out" {
      checked_in_or_out_count += 1
    }
    if v.status == "checked_in" {
      let ov = compute_overstay_info(v, settings, now_ms)
      if ov.is_overstay {
        overstay_count += 1
      }
    }
    if v.status == "checked_out" {
      match compute_completed_stay_minutes(v) {
        Some(mins) => {
          completed_count += 1
          stay_minutes_sum += mins.to_int64()
          let max_mins = (if settings.overstay_max_hours > 0 {
            settings.overstay_max_hours
          } else {
            4
          }) * 60
          if mins > max_mins {
            overstay_count += 1
          }
        }
        None => ()
      }
    }
  }

  let daily_trend : Array[DailyTrendPoint] = []
  for i in 0..<day_dates.length() {
    let d = day_dates[i]
    let label = if d.length() >= 10 { d[5:].to_owned() } else { d }
    daily_trend.push({
      date: d,
      label,
      total: day_total[i],
      guest_total: day_guests[i],
      invite_count: day_invite[i],
      public_count: day_public[i],
      kiosk_count: day_kiosk[i],
    })
  }

  // Sort companies descending by visit_count, then guest_count, take Top 5
  let all_companies : Array[TopCompanyItem] = []
  for comp, vc in company_visits {
    all_companies.push({
      company: comp,
      visit_count: vc,
      guest_count: company_guests.get(comp).unwrap_or(vc),
    })
  }
  all_companies.sort_by(fn(a, b) {
    if a.visit_count != b.visit_count {
      b.visit_count.compare(a.visit_count)
    } else if a.guest_count != b.guest_count {
      b.guest_count.compare(a.guest_count)
    } else {
      a.company.compare(b.company)
    }
  })
  let top_companies : Array[TopCompanyItem] = []
  let limit = if all_companies.length() < 5 { all_companies.length() } else { 5 }
  for i in 0..<limit {
    top_companies.push(all_companies[i])
  }

  let nda_sign_rate = if nda_required_count > 0 {
    (nda_signed_count * 100 + nda_required_count / 2) / nda_required_count
  } else {
    100
  }
  let avg_stay_minutes = if completed_count > 0 {
    (stay_minutes_sum / completed_count.to_int64()).to_int()
  } else {
    0
  }
  let overstay_rate = if checked_in_or_out_count > 0 {
    (overstay_count * 100 + checked_in_or_out_count / 2) /
    checked_in_or_out_count
  } else {
    0
  }

  let spots = self.list_parking_spots()
  let mut pk_occ : Int32 = 0
  let mut pk_avail : Int32 = 0
  let mut pk_dis : Int32 = 0
  for s in spots {
    if s.status == "occupied" {
      pk_occ += 1
    } else if s.status == "disabled" {
      pk_dis += 1
    } else {
      pk_avail += 1
    }
  }
  let active_spots = pk_occ + pk_avail
  let pk_rate = if active_spots > 0 {
    (pk_occ * 100 + active_spots / 2) / active_spots
  } else {
    0
  }

  {
    days: clamped_days,
    total_visits,
    total_guests,
    daily_trend,
    top_companies,
    nda_required_count,
    nda_signed_count,
    nda_sign_rate,
    completed_count,
    avg_stay_minutes,
    overstay_count,
    overstay_rate,
    invite_count,
    public_count,
    kiosk_count,
    parking_total: spots.length(),
    parking_occupied: pk_occ,
    parking_available: pk_avail,
    parking_disabled: pk_dis,
    parking_occupancy_rate: pk_rate,
    parking_spots: spots,
  }
}

///|
pub fn Store::count_pending_for_user(
  self : Store,
  userid : Int32,
  is_admin : Bool,
) -> Int32 raise @plugin_kit.ApiFail {
  let visits = self.list_visits(
    status="pending",
    only_userid=if is_admin { 0 } else { userid },
  )
  visits.length()
}

///|
/// Frequent visitors CRUD
pub fn Store::list_frequent_visitors(
  self : Store,
  userid : Int32,
) -> Array[FrequentVisitor] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, owner_userid, is_shared, visitor_name, visitor_phone, visitor_company, visitor_id_no, plate_number, default_purpose, visit_count, last_visit_at, notes, created_at, updated_at FROM frequent_visitors ORDER BY visit_count DESC, updated_at DESC",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  let out : Array[FrequentVisitor] = []
  while (stmt.step() catch { _ => false }) {
    let owner = col_int(stmt, 1)
    let is_shared = col_int(stmt, 2) != 0
    if userid > 0 && !is_shared && owner != userid {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      owner_userid: owner,
      is_shared,
      visitor_name: col_str(stmt, 3),
      visitor_phone: col_str(stmt, 4),
      visitor_company: col_str(stmt, 5),
      visitor_id_no: col_str(stmt, 6),
      plate_number: col_str(stmt, 7),
      default_purpose: col_str(stmt, 8),
      visit_count: col_int(stmt, 9),
      last_visit_at: col_opt_str(stmt, 10),
      notes: col_str(stmt, 11),
      created_at: col_str(stmt, 12),
      updated_at: col_str(stmt, 13),
    })
  }
  out
}

///|
pub fn Store::upsert_frequent_visitor(
  self : Store,
  fv : FrequentVisitor,
) -> FrequentVisitor raise @plugin_kit.ApiFail {
  let norm_phone = normalize_phone(fv.visitor_phone)
  let existing_list = self.list_frequent_visitors(0)
  for ex in existing_list {
    if norm_phone != "" && normalize_phone(ex.visitor_phone) == norm_phone {
      let now = @plugin_kit.now_iso()
      let updated : FrequentVisitor = {
        ..ex,
        visitor_name: if fv.visitor_name != "" {
          fv.visitor_name
        } else {
          ex.visitor_name
        },
        visitor_company: if fv.visitor_company != "" {
          fv.visitor_company
        } else {
          ex.visitor_company
        },
        visitor_id_no: if fv.visitor_id_no != "" {
          fv.visitor_id_no
        } else {
          ex.visitor_id_no
        },
        plate_number: if fv.plate_number != "" {
          fv.plate_number
        } else {
          ex.plate_number
        },
        default_purpose: if fv.default_purpose != "" {
          fv.default_purpose
        } else {
          ex.default_purpose
        },
        visit_count: ex.visit_count + 1,
        last_visit_at: Some(now),
        notes: if fv.notes != "" { fv.notes } else { ex.notes },
        updated_at: now,
      }
      let stmt = prepare_stmt(
        self.conn,
        "UPDATE frequent_visitors SET visitor_name=?2, visitor_company=?3, visitor_id_no=?4, plate_number=?5, default_purpose=?6, visit_count=?7, last_visit_at=?8, notes=?9, updated_at=?10 WHERE id=?1",
      )
      defer {
        stmt.finalize() catch { _ => () }
      }
      bind_str(stmt, 1, updated.id)
      bind_str(stmt, 2, updated.visitor_name)
      bind_str(stmt, 3, updated.visitor_company)
      bind_str(stmt, 4, updated.visitor_id_no)
      bind_str(stmt, 5, updated.plate_number)
      bind_str(stmt, 6, updated.default_purpose)
      bind_int(stmt, 7, updated.visit_count)
      bind_opt_str(stmt, 8, updated.last_visit_at)
      bind_str(stmt, 9, updated.notes)
      bind_str(stmt, 10, updated.updated_at)
      let _ = stmt.step() catch {
        e =>
          raise @plugin_kit.Internal(
            "update frequent_visitor failed: \{@debug.to_string(e)}",
          )
      }
      return updated
    }
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO frequent_visitors (id, owner_userid, is_shared, visitor_name, visitor_phone, visitor_company, visitor_id_no, plate_number, default_purpose, visit_count, last_visit_at, notes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, fv.id)
  bind_int(stmt, 2, fv.owner_userid)
  bind_bool(stmt, 3, fv.is_shared)
  bind_str(stmt, 4, fv.visitor_name)
  bind_str(stmt, 5, fv.visitor_phone)
  bind_str(stmt, 6, fv.visitor_company)
  bind_str(stmt, 7, fv.visitor_id_no)
  bind_str(stmt, 8, fv.plate_number)
  bind_str(stmt, 9, fv.default_purpose)
  bind_int(stmt, 10, fv.visit_count)
  bind_opt_str(stmt, 11, fv.last_visit_at)
  bind_str(stmt, 12, fv.notes)
  bind_str(stmt, 13, fv.created_at)
  bind_str(stmt, 14, fv.updated_at)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "insert frequent_visitor failed: \{@debug.to_string(e)}",
      )
  }
  fv
}

///|
pub fn Store::delete_frequent_visitor(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM frequent_visitors WHERE id = ?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "delete frequent_visitor failed: \{@debug.to_string(e)}",
      )
  }
  true
}

///|
/// Blacklist rules & intercept logs
pub fn Store::list_blacklist_rules(
  self : Store,
) -> Array[BlacklistRule] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, match_type, match_value, reason, active, hit_count, created_by, created_by_name, created_at, updated_at FROM blacklist_rules ORDER BY active DESC, created_at DESC",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  let out : Array[BlacklistRule] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      match_type: col_str(stmt, 1),
      match_value: col_str(stmt, 2),
      reason: col_str(stmt, 3),
      active: col_int(stmt, 4) != 0,
      hit_count: col_int(stmt, 5),
      created_by: col_int(stmt, 6),
      created_by_name: col_str(stmt, 7),
      created_at: col_str(stmt, 8),
      updated_at: col_str(stmt, 9),
    })
  }
  out
}

///|
pub fn Store::insert_blacklist_rule(
  self : Store,
  rule : BlacklistRule,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO blacklist_rules (id, match_type, match_value, reason, active, hit_count, created_by, created_by_name, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, rule.id)
  bind_str(stmt, 2, rule.match_type)
  bind_str(stmt, 3, rule.match_value)
  bind_str(stmt, 4, rule.reason)
  bind_bool(stmt, 5, rule.active)
  bind_int(stmt, 6, rule.hit_count)
  bind_int(stmt, 7, rule.created_by)
  bind_str(stmt, 8, rule.created_by_name)
  bind_str(stmt, 9, rule.created_at)
  bind_str(stmt, 10, rule.updated_at)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "insert_blacklist_rule failed: \{@debug.to_string(e)}",
      )
  }
}

///|
pub fn Store::update_blacklist_rule(
  self : Store,
  id : String,
  active : Bool,
  reason : String,
) -> BlacklistRule? raise @plugin_kit.ApiFail {
  let rules = self.list_blacklist_rules()
  let mut found : BlacklistRule? = None
  for r in rules {
    if r.id == id {
      found = Some(r)
      break
    }
  }
  match found {
    None => None
    Some(r) => {
      let now = @plugin_kit.now_iso()
      let stmt = prepare_stmt(
        self.conn,
        "UPDATE blacklist_rules SET active=?2, reason=?3, updated_at=?4 WHERE id=?1",
      )
      defer {
        stmt.finalize() catch { _ => () }
      }
      bind_str(stmt, 1, id)
      bind_bool(stmt, 2, active)
      bind_str(stmt, 3, reason)
      bind_str(stmt, 4, now)
      let _ = stmt.step() catch {
        e =>
          raise @plugin_kit.Internal(
            "update_blacklist_rule failed: \{@debug.to_string(e)}",
          )
      }
      Some({ ..r, active, reason, updated_at: now })
    }
  }
}

///|
pub fn Store::delete_blacklist_rule(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "DELETE FROM blacklist_rules WHERE id = ?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, id)
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "delete_blacklist_rule failed: \{@debug.to_string(e)}",
      )
  }
  true
}

///|
pub fn Store::list_blacklist_logs(
  self : Store,
  limit~ : Int32 = 50,
) -> Array[BlacklistLog] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, rule_id, match_type, match_value, stage, visitor_name, visitor_phone, visitor_company, visitor_id_no, operator_name, reason, created_at FROM blacklist_logs ORDER BY created_at DESC LIMIT ?1",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_int(stmt, 1, limit)
  let out : Array[BlacklistLog] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      rule_id: col_str(stmt, 1),
      match_type: col_str(stmt, 2),
      match_value: col_str(stmt, 3),
      stage: col_str(stmt, 4),
      visitor_name: col_str(stmt, 5),
      visitor_phone: col_str(stmt, 6),
      visitor_company: col_str(stmt, 7),
      visitor_id_no: col_str(stmt, 8),
      operator_name: col_str(stmt, 9),
      reason: col_str(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  out
}

///|
pub fn Store::record_blacklist_hit(
  self : Store,
  log : BlacklistLog,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO blacklist_logs (id, rule_id, match_type, match_value, stage, visitor_name, visitor_phone, visitor_company, visitor_id_no, operator_name, reason, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
  )
  defer {
    stmt.finalize() catch { _ => () }
  }
  bind_str(stmt, 1, log.id)
  bind_str(stmt, 2, log.rule_id)
  bind_str(stmt, 3, log.match_type)
  bind_str(stmt, 4, log.match_value)
  bind_str(stmt, 5, log.stage)
  bind_str(stmt, 6, log.visitor_name)
  bind_str(stmt, 7, log.visitor_phone)
  bind_str(stmt, 8, log.visitor_company)
  bind_str(stmt, 9, log.visitor_id_no)
  bind_str(stmt, 10, log.operator_name)
  bind_str(stmt, 11, log.reason)
  bind_str(stmt, 12, log.created_at)
  let _ = stmt.step() catch { _ => false }

  let upd = prepare_stmt(
    self.conn,
    "UPDATE blacklist_rules SET hit_count = hit_count + 1, updated_at = ?2 WHERE id = ?1",
  )
  defer {
    upd.finalize() catch { _ => () }
  }
  bind_str(upd, 1, log.rule_id)
  bind_str(upd, 2, log.created_at)
  let _ = upd.step() catch { _ => false }
}

///|
/// Check active blacklist rules against a visitor; returns matched rule if any.
pub fn Store::check_blacklist(
  self : Store,
  visitor_name : String,
  visitor_phone : String,
  visitor_company : String,
  visitor_id_no : String,
) -> BlacklistRule? raise @plugin_kit.ApiFail {
  let rules = self.list_blacklist_rules()
  for r in rules {
    if match_blacklist_rule(
        r, visitor_name, visitor_phone, visitor_company, visitor_id_no,
      ) {
      return Some(r)
    }
  }
  None
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM visits")
  defer {
    stmt.finalize() catch { _ => () }
  }
  let count = if (stmt.step() catch { _ => false }) {
    col_int(stmt, 0)
  } else {
    0
  }
  if count > 0 {
    return
  }
  let today = today_date_str()
  let now = @plugin_kit.now_iso()
  let now_ms = @plugin_kit.now_ms()
  let one_hour_ago_iso = @plugin_kit.format_iso_ms(now_ms - 3600_000L)

  // Seed default hosts for public registration & kiosk selector
  self.record_known_host(1, "陈明远", dept="产品研发中心")
  self.record_known_host(2, "林婉清", dept="行政接待部")
  self.record_known_host(3, "顾行舟", dept="商务合作部")

  // 1. Checked-in group visitor today (with companions, NDA signature, parking spot B1-访客01)
  self.insert_visit({
    id: "vis_seed_001",
    pass_token: "seedtok001a8b7c6d5e4f3a2b1c0d9e8",
    pass_code: "V8291042",
    source: "invite",
    status: "checked_in",
    visitor_name: "林致远",
    visitor_phone: "13800138001",
    visitor_company: "远景云数科技有限公司",
    visitor_id_no: "3101****4821",
    purpose: "Q1 云架构技术评审与联合方案沟通",
    expected_at: "\{today}T09:30",
    expected_end_at: "\{today}T12:00",
    companion_count: 3,
    companions: [
      {
        id: "cmp_seed_001a",
        visit_id: "vis_seed_001",
        name: "沈嘉豪",
        phone: "13800138012",
        id_no: "4403****1920",
        status: "checked_in",
        checked_in_at: Some(one_hour_ago_iso),
        checked_out_at: None,
        created_at: now,
      },
      {
        id: "cmp_seed_001b",
        visit_id: "vis_seed_001",
        name: "唐诗韵",
        phone: "13800138013",
        id_no: "3301****7734",
        status: "checked_in",
        checked_in_at: Some(one_hour_ago_iso),
        checked_out_at: None,
        created_at: now,
      },
    ],
    plate_number: "沪A·D86219",
    parking_spot_id: "pk_b1_01",
    parking_spot_code: "B1-访客01",
    belongings: "笔记本电脑 2 台、演示样机 1 套",
    reception_location: "A座一楼大堂前台",
    host_userid: 1,
    host_name: "陈明远",
    host_dept: "产品研发中心",
    created_by: 1,
    created_by_name: "陈明远",
    approved_by: Some(1),
    approved_by_name: "陈明远",
    approved_at: Some("\{today}T08:40:00Z"),
    reject_reason: "",
    require_nda: true,
    nda_signed: true,
    nda_signed_at: Some(one_hour_ago_iso),
    nda_signer_name: "林致远",
    nda_signature_data: SEED_NDA_SIGNATURE_PNG,
    nda_version: "1.0",
    checked_in_at: Some(one_hour_ago_iso),
    checked_in_by: Some(2),
    checked_in_by_name: "林婉清",
    checked_out_at: None,
    checked_out_by: None,
    checked_out_by_name: "",
    arrival_notified: true,
    arrival_notified_at: Some(one_hour_ago_iso),
    arrival_notify_status: "sent",
    overstay_alerted_at: None,
    overstay_alert_count: 0,
    notes: "已办理临时访客牌 #018，车位 B1-访客01",
    created_at: now,
    updated_at: now,
  })
  let _ = self.assign_parking_spot(
    "pk_b1_01", "vis_seed_001", "沪A·D86219", "林致远",
  ) catch {
    _ =>
      {
        id: "pk_b1_01",
        zone: "B1",
        code: "B1-访客01",
        label: "",
        status: "occupied",
        current_visit_id: "vis_seed_001",
        current_plate: "沪A·D86219",
        current_visitor_name: "林致远",
        assigned_at: Some(now),
        updated_at: now,
      }
  }

  // 2. Approved invitation expected today (ready for check-in scan)
  self.insert_visit({
    id: "vis_seed_002",
    pass_token: "seedtok002f1e2d3c4b5a69788776655",
    pass_code: "V6153087",
    source: "invite",
    status: "approved",
    visitor_name: "苏念安",
    visitor_phone: "13910293847",
    visitor_company: "启航品牌设计事务所",
    visitor_id_no: "",
    purpose: "年度视觉规范复盘会议",
    expected_at: "\{today}T14:30",
    expected_end_at: "\{today}T16:30",
    companion_count: 1,
    companions: [],
    plate_number: "",
    parking_spot_id: "",
    parking_spot_code: "",
    belongings: "设计样册、平板电脑",
    reception_location: "A座一楼大堂前台",
    host_userid: 1,
    host_name: "陈明远",
    host_dept: "产品研发中心",
    created_by: 1,
    created_by_name: "陈明远",
    approved_by: Some(1),
    approved_by_name: "陈明远",
    approved_at: Some(now),
    reject_reason: "",
    require_nda: true,
    nda_signed: false,
    nda_signed_at: None,
    nda_signer_name: "",
    nda_signature_data: "",
    nda_version: "1.0",
    checked_in_at: None,
    checked_in_by: None,
    checked_in_by_name: "",
    checked_out_at: None,
    checked_out_by: None,
    checked_out_by_name: "",
    arrival_notified: false,
    arrival_notified_at: None,
    arrival_notify_status: "",
    overstay_alerted_at: None,
    overstay_alert_count: 0,
    notes: "提前预留 3 楼白玉兰会议室",
    created_at: now,
    updated_at: now,
  })

  // 3. Pending public registration waiting for approval
  self.insert_visit({
    id: "vis_seed_003",
    pass_token: "seedtok00311223344556677889900aa",
    pass_code: "V4930215",
    source: "public",
    status: "pending",
    visitor_name: "周明轩",
    visitor_phone: "13766554433",
    visitor_company: "华测精密仪器研究院",
    visitor_id_no: "",
    purpose: "实验室检测设备年度校准对接",
    expected_at: "\{today}T15:00",
    expected_end_at: "\{today}T17:00",
    companion_count: 2,
    companions: [],
    plate_number: "京B·9032K",
    parking_spot_id: "",
    parking_spot_code: "",
    belongings: "手持校准仪 1 台",
    reception_location: "A座一楼大堂前台",
    host_userid: 1,
    host_name: "陈明远",
    host_dept: "产品研发中心",
    created_by: 0,
    created_by_name: "外部公开预约",
    approved_by: None,
    approved_by_name: "",
    approved_at: None,
    reject_reason: "",
    require_nda: true,
    nda_signed: false,
    nda_signed_at: None,
    nda_signer_name: "",
    nda_signature_data: "",
    nda_version: "1.0",
    checked_in_at: None,
    checked_in_by: None,
    checked_in_by_name: "",
    checked_out_at: None,
    checked_out_by: None,
    checked_out_by_name: "",
    arrival_notified: false,
    arrival_notified_at: None,
    arrival_notify_status: "",
    overstay_alerted_at: None,
    overstay_alert_count: 0,
    notes: "需借用电梯货运通道",
    created_at: now,
    updated_at: now,
  })

  // 4. Another pending public registration
  self.insert_visit({
    id: "vis_seed_004",
    pass_token: "seedtok004aabbccddeeff0011223344",
    pass_code: "V7048193",
    source: "public",
    status: "pending",
    visitor_name: "程思琪",
    visitor_phone: "18621098765",
    visitor_company: "晨星智慧供应链有限公司",
    visitor_id_no: "",
    purpose: "华东区仓储物流合作初次拜访",
    expected_at: "\{today}T16:00",
    expected_end_at: "\{today}T17:30",
    companion_count: 1,
    companions: [],
    plate_number: "",
    parking_spot_id: "",
    parking_spot_code: "",
    belongings: "合作方案手册",
    reception_location: "B座二楼商务接待区",
    host_userid: 3,
    host_name: "顾行舟",
    host_dept: "商务合作部",
    created_by: 0,
    created_by_name: "外部公开预约",
    approved_by: None,
    approved_by_name: "",
    approved_at: None,
    reject_reason: "",
    require_nda: false,
    nda_signed: false,
    nda_signed_at: None,
    nda_signer_name: "",
    nda_signature_data: "",
    nda_version: "1.0",
    checked_in_at: None,
    checked_in_by: None,
    checked_in_by_name: "",
    checked_out_at: None,
    checked_out_by: None,
    checked_out_by_name: "",
    arrival_notified: false,
    arrival_notified_at: None,
    arrival_notify_status: "",
    overstay_alerted_at: None,
    overstay_alert_count: 0,
    notes: "",
    created_at: now,
    updated_at: now,
  })

  // 5. Checked-out visit today
  let ci_ms = now_ms - 150L * 60_000L
  let co_ms = now_ms - 35L * 60_000L
  self.insert_visit({
    id: "vis_seed_005",
    pass_token: "seedtok0055566778899aabbccddeeff",
    pass_code: "V3185920",
    source: "invite",
    status: "checked_out",
    visitor_name: "陆景川",
    visitor_phone: "13588776655",
    visitor_company: "鼎新材料科技有限公司",
    visitor_id_no: "",
    purpose: "供应商季度质量复核与样品交付",
    expected_at: "\{today}T08:30",
    expected_end_at: "\{today}T10:30",
    companion_count: 1,
    companions: [],
    plate_number: "苏E·5128M",
    parking_spot_id: "",
    parking_spot_code: "",
    belongings: "测试样品箱 1 件",
    reception_location: "A座一楼大堂前台",
    host_userid: 3,
    host_name: "顾行舟",
    host_dept: "商务合作部",
    created_by: 3,
    created_by_name: "顾行舟",
    approved_by: Some(3),
    approved_by_name: "顾行舟",
    approved_at: Some(@plugin_kit.format_iso_ms(ci_ms - 1800_000L)),
    reject_reason: "",
    require_nda: true,
    nda_signed: true,
    nda_signed_at: Some(@plugin_kit.format_iso_ms(ci_ms - 60_000L)),
    nda_signer_name: "陆景川",
    nda_signature_data: SEED_NDA_SIGNATURE_PNG,
    nda_version: "1.0",
    checked_in_at: Some(@plugin_kit.format_iso_ms(ci_ms)),
    checked_in_by: Some(2),
    checked_in_by_name: "林婉清",
    checked_out_at: Some(@plugin_kit.format_iso_ms(co_ms)),
    checked_out_by: Some(2),
    checked_out_by_name: "林婉清",
    arrival_notified: true,
    arrival_notified_at: Some(@plugin_kit.format_iso_ms(ci_ms)),
    arrival_notify_status: "sent",
    overstay_alerted_at: None,
    overstay_alert_count: 0,
    notes: "访客牌已归还",
    created_at: now,
    updated_at: now,
  })

  // Seed frequent visitors
  let _ = self.upsert_frequent_visitor({
    id: "fv_seed_001",
    owner_userid: 1,
    is_shared: true,
    visitor_name: "林致远",
    visitor_phone: "13800138001",
    visitor_company: "远景云数科技有限公司",
    visitor_id_no: "3101****4821",
    plate_number: "沪A·D86219",
    default_purpose: "技术方案评审与架构对接",
    visit_count: 6,
    last_visit_at: Some(now),
    notes: "长期技术合作伙伴",
    created_at: now,
    updated_at: now,
  })
  let _ = self.upsert_frequent_visitor({
    id: "fv_seed_002",
    owner_userid: 1,
    is_shared: true,
    visitor_name: "苏念安",
    visitor_phone: "13910293847",
    visitor_company: "启航品牌设计事务所",
    visitor_id_no: "",
    plate_number: "",
    default_purpose: "品牌视觉与物料评审",
    visit_count: 4,
    last_visit_at: Some(now),
    notes: "常驻设计顾问",
    created_at: now,
    updated_at: now,
  })
  let _ = self.upsert_frequent_visitor({
    id: "fv_seed_003",
    owner_userid: 3,
    is_shared: true,
    visitor_name: "陆景川",
    visitor_phone: "13588776655",
    visitor_company: "鼎新材料科技有限公司",
    visitor_id_no: "",
    plate_number: "苏E·5128M",
    default_purpose: "季度质量复核与送样",
    visit_count: 3,
    last_visit_at: Some(now),
    notes: "核心材料供应商代表",
    created_at: now,
    updated_at: now,
  })

  // Seed blacklist rules & sample log
  self.insert_blacklist_rule({
    id: "bl_seed_001",
    match_type: "phone",
    match_value: "13900009999",
    reason: "未经预约强行闯入办公区且拒不配合登记",
    active: true,
    hit_count: 1,
    created_by: 1,
    created_by_name: "系统管理员",
    created_at: now,
    updated_at: now,
  })
  self.insert_blacklist_rule({
    id: "bl_seed_002",
    match_type: "company",
    match_value: "违规推销机构",
    reason: "多次冒充合作方进入园区发放广告传单",
    active: true,
    hit_count: 0,
    created_by: 1,
    created_by_name: "系统管理员",
    created_at: now,
    updated_at: now,
  })

  let log_stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO blacklist_logs (id, rule_id, match_type, match_value, stage, visitor_name, visitor_phone, visitor_company, visitor_id_no, operator_name, reason, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
  )
  defer {
    log_stmt.finalize() catch { _ => () }
  }
  bind_str(log_stmt, 1, "bll_seed_001")
  bind_str(log_stmt, 2, "bl_seed_001")
  bind_str(log_stmt, 3, "phone")
  bind_str(log_stmt, 4, "13900009999")
  bind_str(log_stmt, 5, "public_register")
  bind_str(log_stmt, 6, "赵某")
  bind_str(log_stmt, 7, "13900009999")
  bind_str(log_stmt, 8, "未知单位")
  bind_str(log_stmt, 9, "")
  bind_str(log_stmt, 10, "外部公开预约")
  bind_str(log_stmt, 11, "未经预约强行闯入办公区且拒不配合登记")
  bind_str(log_stmt, 12, now)
  let _ = log_stmt.step() catch { _ => false }
}

///|
/// Idempotent upgrade backfill for both upgraded 0.1.0 databases and fresh demo DBs:
/// adds group companions, temporary parking assignments, an overstay in-house example,
/// and 14-day historical records for analytics charts without touching existing user data.
pub fn Store::backfill_v2_demo_data(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.get_setting("v2_demo_backfilled") is Some("true") {
    return
  }
  let now = @plugin_kit.now_iso()
  let now_ms = @plugin_kit.now_ms()
  let today = today_date_str()
  let one_hour_ago = @plugin_kit.format_iso_ms(now_ms - 3600_000L)

  // 1. Ensure vis_seed_001 (if present from v1 DB) has companions & parking spot B1-访客01
  if self.get_visit("vis_seed_001") is Some(v1) {
    if v1.companions.is_empty() {
      self.replace_companions("vis_seed_001", [
        {
          id: "cmp_seed_001a",
          visit_id: "vis_seed_001",
          name: "沈嘉豪",
          phone: "13800138012",
          id_no: "4403****1920",
          status: if v1.status == "checked_in" { "checked_in" } else { "expected" },
          checked_in_at: v1.checked_in_at,
          checked_out_at: None,
          created_at: now,
        },
        {
          id: "cmp_seed_001b",
          visit_id: "vis_seed_001",
          name: "唐诗韵",
          phone: "13800138013",
          id_no: "3301****7734",
          status: if v1.status == "checked_in" { "checked_in" } else { "expected" },
          checked_in_at: v1.checked_in_at,
          checked_out_at: None,
          created_at: now,
        },
      ])
    }
    if v1.parking_spot_id == "" && v1.status == "checked_in" {
      let _ = self.assign_parking_spot(
        "pk_b1_01",
        v1.id,
        if v1.plate_number != "" { v1.plate_number } else { "沪A·D86219" },
        v1.visitor_name,
      ) catch {
        _ =>
          {
            id: "pk_b1_01",
            zone: "B1",
            code: "B1-访客01",
            label: "",
            status: "occupied",
            current_visit_id: v1.id,
            current_plate: "沪A·D86219",
            current_visitor_name: v1.visitor_name,
            assigned_at: Some(now),
            updated_at: now,
          }
      }
      self.update_visit({
        ..v1,
        companion_count: if v1.companion_count < 3 { 3 } else { v1.companion_count },
        parking_spot_id: "pk_b1_01",
        parking_spot_code: "B1-访客01",
        updated_at: now,
      })
    }
  }

  // 2. Add an overstaying in-house group visitor example (checked in 6 hours ago, spot B1-访客02)
  if self.get_visit("vis_seed_overstay_01") is None {
    let six_hrs_ago = @plugin_kit.format_iso_ms(now_ms - 6L * 3600_000L)
    let ov_visit : VisitRecord = {
      id: "vis_seed_overstay_01",
      pass_token: "seedtok006overstay77889900aabbcc",
      pass_code: "V5829104",
      source: "kiosk",
      status: "checked_in",
      visitor_name: "韩景明",
      visitor_phone: "13699887766",
      visitor_company: "中科智联自动化有限公司",
      visitor_id_no: "1101****6629",
      purpose: "弱电与门禁设备现场联调排查",
      expected_at: "\{today}T08:30",
      expected_end_at: "\{today}T12:00",
      companion_count: 2,
      companions: [
        {
          id: "cmp_seed_ov_01",
          visit_id: "vis_seed_overstay_01",
          name: "许文博",
          phone: "13699887767",
          id_no: "1101****3318",
          status: "checked_in",
          checked_in_at: Some(six_hrs_ago),
          checked_out_at: None,
          created_at: six_hrs_ago,
        },
      ],
      plate_number: "京A·8821E",
      parking_spot_id: "pk_b1_02",
      parking_spot_code: "B1-访客02",
      belongings: "网络测试仪、工具箱 1 套",
      reception_location: "A座一楼大堂前台",
      host_userid: 1,
      host_name: "陈明远",
      host_dept: "产品研发中心",
      created_by: 0,
      created_by_name: "前台自助终端",
      approved_by: None,
      approved_by_name: "前台自助直通",
      approved_at: Some(six_hrs_ago),
      reject_reason: "",
      require_nda: true,
      nda_signed: true,
      nda_signed_at: Some(six_hrs_ago),
      nda_signer_name: "韩景明",
      nda_signature_data: SEED_NDA_SIGNATURE_PNG,
      nda_version: "1.0",
      checked_in_at: Some(six_hrs_ago),
      checked_in_by: Some(2),
      checked_in_by_name: "林婉清",
      checked_out_at: None,
      checked_out_by: None,
      checked_out_by_name: "",
      arrival_notified: true,
      arrival_notified_at: Some(six_hrs_ago),
      arrival_notify_status: "sent",
      overstay_alerted_at: None,
      overstay_alert_count: 0,
      notes: "机房联调超时未签出示例，支持一键提醒与补签离",
      created_at: six_hrs_ago,
      updated_at: six_hrs_ago,
    }
    self.insert_visit(ov_visit)
    let _ = self.assign_parking_spot(
      "pk_b1_02", "vis_seed_overstay_01", "京A·8821E", "韩景明",
    ) catch {
      _ =>
        {
          id: "pk_b1_02",
          zone: "B1",
          code: "B1-访客02",
          label: "",
          status: "occupied",
          current_visit_id: "vis_seed_overstay_01",
          current_plate: "京A·8821E",
          current_visitor_name: "韩景明",
          assigned_at: Some(six_hrs_ago),
          updated_at: six_hrs_ago,
        }
    }
  }

  // 3. Add an approved group visit ready for badge A4 4-up printing & member-by-member check-in
  if self.get_visit("vis_seed_group_01") is None {
    self.insert_visit({
      id: "vis_seed_group_01",
      pass_token: "seedtok007group445566778899aabb0",
      pass_code: "V9417362",
      source: "invite",
      status: "approved",
      visitor_name: "方知行",
      visitor_phone: "13955443322",
      visitor_company: "远景云数科技有限公司",
      visitor_id_no: "3101****8812",
      purpose: "战略客户联合考察团参访（4人团）",
      expected_at: "\{today}T14:00",
      expected_end_at: "\{today}T17:30",
      companion_count: 4,
      companions: [
        {
          id: "cmp_seed_g_01",
          visit_id: "vis_seed_group_01",
          name: "叶青岚",
          phone: "13955443323",
          id_no: "3101****4109",
          status: "expected",
          checked_in_at: None,
          checked_out_at: None,
          created_at: now,
        },
        {
          id: "cmp_seed_g_02",
          visit_id: "vis_seed_group_01",
          name: "魏子墨",
          phone: "13955443324",
          id_no: "3205****6021",
          status: "expected",
          checked_in_at: None,
          checked_out_at: None,
          created_at: now,
        },
        {
          id: "cmp_seed_g_03",
          visit_id: "vis_seed_group_01",
          name: "宋安然",
          phone: "13955443325",
          id_no: "3301****9145",
          status: "expected",
          checked_in_at: None,
          checked_out_at: None,
          created_at: now,
        },
      ],
      plate_number: "沪B·Q6180",
      parking_spot_id: "pk_b1_03",
      parking_spot_code: "B1-访客03",
      belongings: "考察资料袋、笔记本 2 台",
      reception_location: "A座一楼大堂前台",
      host_userid: 3,
      host_name: "顾行舟",
      host_dept: "商务合作部",
      created_by: 3,
      created_by_name: "顾行舟",
      approved_by: Some(3),
      approved_by_name: "顾行舟",
      approved_at: Some(one_hour_ago),
      reject_reason: "",
      require_nda: true,
      nda_signed: true,
      nda_signed_at: Some(one_hour_ago),
      nda_signer_name: "方知行",
      nda_signature_data: SEED_NDA_SIGNATURE_PNG,
      nda_version: "1.0",
      checked_in_at: None,
      checked_in_by: None,
      checked_in_by_name: "",
      checked_out_at: None,
      checked_out_by: None,
      checked_out_by_name: "",
      arrival_notified: false,
      arrival_notified_at: None,
      arrival_notify_status: "",
      overstay_alerted_at: None,
      overstay_alert_count: 0,
      notes: "团体考察，预留车位 B1-访客03，适合整团 A4 四联胸牌打印",
      created_at: now,
      updated_at: now,
    })
    let _ = self.assign_parking_spot(
      "pk_b1_03", "vis_seed_group_01", "沪B·Q6180", "方知行",
    ) catch {
      _ =>
        {
          id: "pk_b1_03",
          zone: "B1",
          code: "B1-访客03",
          label: "",
          status: "occupied",
          current_visit_id: "vis_seed_group_01",
          current_plate: "沪B·Q6180",
          current_visitor_name: "方知行",
          assigned_at: Some(now),
          updated_at: now,
        }
    }
  }

  // 4. Add historical 14-day visits for meaningful analytics charts & top companies
  let hist_specs : Array[(String, String, Int32, String, String, String, String, Int32, Int32, Bool)] = [
    ("vis_seed_hist_01", "V1029384", 1, "invite", "梁思成", "13711002201", "远景云数科技有限公司", 2, 115, true),
    ("vis_seed_hist_02", "V1029385", 2, "public", "何清欢", "13711002202", "启航品牌设计事务所", 1, 90, true),
    ("vis_seed_hist_03", "V1029386", 3, "kiosk", "董承宇", "13711002203", "鼎新材料科技有限公司", 3, 145, true),
    ("vis_seed_hist_04", "V1029387", 4, "invite", "罗婉宁", "13711002204", "华测精密仪器研究院", 2, 160, true),
    ("vis_seed_hist_05", "V1029388", 5, "invite", "高启明", "13711002205", "远景云数科技有限公司", 1, 80, true),
    ("vis_seed_hist_06", "V1029389", 7, "kiosk", "谢知微", "13711002206", "晨星智慧供应链有限公司", 2, 130, true),
    ("vis_seed_hist_07", "V1029390", 9, "public", "邓凌云", "13711002207", "启航品牌设计事务所", 1, 75, false),
    ("vis_seed_hist_08", "V1029391", 11, "invite", "蔡明辉", "13711002208", "鼎新材料科技有限公司", 2, 265, true),
  ]
  for spec in hist_specs {
    let (vid, pcode, days_ago, src, vname, vphone, vcomp, cnt, stay_mins, nda_ok) = spec
    if self.get_visit(vid) is Some(_) {
      continue
    }
    let day_ms = now_ms - days_ago.to_int64() * 86_400_000L
    let d_str = local_date_str(day_ms)
    let ci_iso = @plugin_kit.format_iso_ms(day_ms - 3L * 3600_000L)
    let co_iso = @plugin_kit.format_iso_ms(
      day_ms - 3L * 3600_000L + stay_mins.to_int64() * 60_000L,
    )
    self.insert_visit({
      id: vid,
      pass_token: "seedhist\{pcode}0011223344556677",
      pass_code: pcode,
      source: src,
      status: "checked_out",
      visitor_name: vname,
      visitor_phone: vphone,
      visitor_company: vcomp,
      visitor_id_no: "",
      purpose: "项目沟通与业务对接",
      expected_at: "\{d_str}T10:00",
      expected_end_at: "\{d_str}T12:00",
      companion_count: cnt,
      companions: [],
      plate_number: "",
      parking_spot_id: "",
      parking_spot_code: "",
      belongings: "",
      reception_location: "A座一楼大堂前台",
      host_userid: 1,
      host_name: "陈明远",
      host_dept: "产品研发中心",
      created_by: 1,
      created_by_name: "陈明远",
      approved_by: Some(1),
      approved_by_name: "陈明远",
      approved_at: Some(ci_iso),
      reject_reason: "",
      require_nda: true,
      nda_signed: nda_ok,
      nda_signed_at: if nda_ok { Some(ci_iso) } else { None },
      nda_signer_name: if nda_ok { vname } else { "" },
      nda_signature_data: if nda_ok { SEED_NDA_SIGNATURE_PNG } else { "" },
      nda_version: "1.0",
      checked_in_at: Some(ci_iso),
      checked_in_by: Some(2),
      checked_in_by_name: "林婉清",
      checked_out_at: Some(co_iso),
      checked_out_by: Some(2),
      checked_out_by_name: "林婉清",
      arrival_notified: true,
      arrival_notified_at: Some(ci_iso),
      arrival_notify_status: "sent",
      overstay_alerted_at: None,
      overstay_alert_count: 0,
      notes: "",
      created_at: ci_iso,
      updated_at: co_iso,
    })
  }

  self.set_setting("v2_demo_backfilled", "true")
}
