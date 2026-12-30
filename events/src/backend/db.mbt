///|
/// SQLite WAL persistence layer for Events Registration & Check-in.
/// Includes idempotent schema migration (safe on existing 0.1.0 volumes),
/// multi-ticket-type capacity & waitlist promotion, breakout sessions, and companion batch enrollment.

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
fn table_has_column(
  conn : @sqlite3.Connection,
  table : String,
  col : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, "PRAGMA table_info(\{table})")
  defer finalize_stmt(stmt)
  while step_stmt(stmt) {
    if col_str(stmt, 1) == col {
      return true
    }
  }
  false
}

///|
fn ensure_column(
  conn : @sqlite3.Connection,
  table : String,
  col : String,
  col_def : String,
) -> Unit raise @plugin_kit.ApiFail {
  if !table_has_column(conn, table, col) {
    exec_sql(conn, "ALTER TABLE \{table} ADD COLUMN \{col} \{col_def}")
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
    #|PRAGMA journal_mode = WAL;
    #|PRAGMA foreign_keys = ON;
    #|PRAGMA busy_timeout = 5000;
    #|
    #|CREATE TABLE IF NOT EXISTS events (
    #|  id TEXT PRIMARY KEY,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  event_type TEXT NOT NULL DEFAULT 'salon',
    #|  status TEXT NOT NULL DEFAULT 'published',
    #|  start_time TEXT NOT NULL,
    #|  end_time TEXT NOT NULL,
    #|  location TEXT NOT NULL DEFAULT '',
    #|  online_url TEXT NOT NULL DEFAULT '',
    #|  cover_color TEXT NOT NULL DEFAULT '#347D1A',
    #|  cover_image TEXT NOT NULL DEFAULT '',
    #|  organizer_userid INTEGER NOT NULL DEFAULT 0,
    #|  organizer_name TEXT NOT NULL DEFAULT '',
    #|  organizer_avatar TEXT NOT NULL DEFAULT '',
    #|  capacity INTEGER NOT NULL DEFAULT 0,
    #|  enable_waitlist INTEGER NOT NULL DEFAULT 1,
    #|  require_approval INTEGER NOT NULL DEFAULT 0,
    #|  visibility TEXT NOT NULL DEFAULT 'both',
    #|  custom_fields_json TEXT NOT NULL DEFAULT '[]',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_events_status ON events(status, start_time DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS registrations (
    #|  id TEXT PRIMARY KEY,
    #|  event_id TEXT NOT NULL,
    #|  source TEXT NOT NULL DEFAULT 'public',
    #|  userid INTEGER NOT NULL DEFAULT 0,
    #|  name TEXT NOT NULL,
    #|  email TEXT NOT NULL DEFAULT '',
    #|  phone TEXT NOT NULL DEFAULT '',
    #|  department TEXT NOT NULL DEFAULT '',
    #|  company TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  answers_json TEXT NOT NULL DEFAULT '{}',
    #|  status TEXT NOT NULL DEFAULT 'approved',
    #|  waitlist_position INTEGER NOT NULL DEFAULT 0,
    #|  ticket_code TEXT NOT NULL DEFAULT '',
    #|  checked_in INTEGER NOT NULL DEFAULT 0,
    #|  checked_in_at INTEGER NOT NULL DEFAULT 0,
    #|  checked_in_by INTEGER NOT NULL DEFAULT 0,
    #|  checked_in_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_reg_event_status ON registrations(event_id, status, created_at ASC);
    #|CREATE INDEX IF NOT EXISTS idx_reg_ticket ON registrations(ticket_code);
    #|CREATE INDEX IF NOT EXISTS idx_reg_user ON registrations(event_id, userid);
    #|
    #|CREATE TABLE IF NOT EXISTS ticket_types (
    #|  id TEXT PRIMARY KEY,
    #|  event_id TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  price_label TEXT NOT NULL DEFAULT '免费',
    #|  benefits TEXT NOT NULL DEFAULT '',
    #|  color TEXT NOT NULL DEFAULT '#347D1A',
    #|  capacity INTEGER NOT NULL DEFAULT 0,
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_ticket_types_event ON ticket_types(event_id, sort_order ASC);
    #|
    #|CREATE TABLE IF NOT EXISTS event_sessions (
    #|  id TEXT PRIMARY KEY,
    #|  event_id TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  time_range TEXT NOT NULL DEFAULT '',
    #|  room_or_link TEXT NOT NULL DEFAULT '',
    #|  speaker TEXT NOT NULL DEFAULT '',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  capacity INTEGER NOT NULL DEFAULT 0,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_sessions_event ON event_sessions(event_id, sort_order ASC);
    #|
    #|CREATE TABLE IF NOT EXISTS event_feedbacks (
    #|  id TEXT PRIMARY KEY,
    #|  event_id TEXT NOT NULL,
    #|  registration_id TEXT NOT NULL UNIQUE,
    #|  ticket_code TEXT NOT NULL DEFAULT '',
    #|  attendee_name TEXT NOT NULL DEFAULT '',
    #|  rating INTEGER NOT NULL,
    #|  comment TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_feedbacks_event ON event_feedbacks(event_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS reminder_logs (
    #|  id TEXT PRIMARY KEY,
    #|  event_id TEXT NOT NULL,
    #|  trigger_type TEXT NOT NULL DEFAULT 'manual',
    #|  dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  dialog_name TEXT NOT NULL DEFAULT '',
    #|  recipient_count INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'sent',
    #|  message_preview TEXT NOT NULL DEFAULT '',
    #|  error_detail TEXT NOT NULL DEFAULT '',
    #|  triggered_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_reminders_event ON reminder_logs(event_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS lottery_draws (
    #|  id TEXT PRIMARY KEY,
    #|  event_id TEXT NOT NULL,
    #|  prize_name TEXT NOT NULL,
    #|  draw_count INTEGER NOT NULL DEFAULT 1,
    #|  pool_mode TEXT NOT NULL DEFAULT 'checked_in',
    #|  ticket_type_id TEXT NOT NULL DEFAULT '',
    #|  exclude_previous INTEGER NOT NULL DEFAULT 1,
    #|  winners_json TEXT NOT NULL DEFAULT '[]',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_lottery_event ON lottery_draws(event_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS meta_flags (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(conn, schema_sql)

  // Idempotent incremental column migration for existing 0.1.0 databases
  ensure_column(conn, "events", "reminder_hours", "INTEGER NOT NULL DEFAULT 0")
  ensure_column(conn, "events", "reminder_dialog_id", "INTEGER NOT NULL DEFAULT 0")
  ensure_column(conn, "events", "reminder_dialog_name", "TEXT NOT NULL DEFAULT ''")
  ensure_column(conn, "events", "reminded_at", "INTEGER NOT NULL DEFAULT 0")
  ensure_column(conn, "events", "enable_feedback", "INTEGER NOT NULL DEFAULT 1")
  ensure_column(conn, "events", "enable_certificate", "INTEGER NOT NULL DEFAULT 1")
  ensure_column(conn, "events", "certificate_issuer", "TEXT NOT NULL DEFAULT ''")

  ensure_column(conn, "registrations", "ticket_type_id", "TEXT NOT NULL DEFAULT ''")
  ensure_column(conn, "registrations", "ticket_type_name", "TEXT NOT NULL DEFAULT ''")
  ensure_column(conn, "registrations", "session_ids_json", "TEXT NOT NULL DEFAULT '[]'")
  ensure_column(conn, "registrations", "group_code", "TEXT NOT NULL DEFAULT ''")
  ensure_column(conn, "registrations", "is_companion", "INTEGER NOT NULL DEFAULT 0")
  ensure_column(conn, "registrations", "registered_by_name", "TEXT NOT NULL DEFAULT ''")

  exec_sql(
    conn,
    "CREATE INDEX IF NOT EXISTS idx_reg_ticket_type ON registrations(event_id, ticket_type_id, status, created_at ASC); CREATE INDEX IF NOT EXISTS idx_reg_group ON registrations(event_id, group_code);",
  )

  let store : Store = { conn, }
  if !skip_seed {
    store.seed_if_empty()
    store.seed_v2_upgrade()
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
const EVENT_SELECT_COLS : String = "id, slug, title, description, event_type, status, start_time, end_time, location, online_url, cover_color, cover_image, organizer_userid, organizer_name, organizer_avatar, capacity, enable_waitlist, require_approval, visibility, custom_fields_json, reminder_hours, reminder_dialog_id, reminder_dialog_name, reminded_at, enable_feedback, enable_certificate, certificate_issuer, created_by, created_at, updated_at"

///|
const REG_SELECT_COLS : String = "id, event_id, source, userid, name, email, phone, department, company, notes, answers_json, ticket_type_id, ticket_type_name, session_ids_json, group_code, is_companion, registered_by_name, status, waitlist_position, ticket_code, checked_in, checked_in_at, checked_in_by, checked_in_by_name, created_at, updated_at"

///|
fn read_event_row(stmt : @sqlite3.Statement) -> EventRecord {
  {
    id: col_str(stmt, 0),
    slug: col_str(stmt, 1),
    title: col_str(stmt, 2),
    description: col_str(stmt, 3),
    event_type: col_str(stmt, 4),
    status: col_str(stmt, 5),
    start_time: col_str(stmt, 6),
    end_time: col_str(stmt, 7),
    location: col_str(stmt, 8),
    online_url: col_str(stmt, 9),
    cover_color: col_str(stmt, 10),
    cover_image: col_str(stmt, 11),
    organizer_userid: col_int(stmt, 12),
    organizer_name: col_str(stmt, 13),
    organizer_avatar: col_str(stmt, 14),
    capacity: col_int(stmt, 15),
    enable_waitlist: col_int(stmt, 16) != 0,
    require_approval: col_int(stmt, 17) != 0,
    visibility: col_str(stmt, 18),
    custom_fields: parse_custom_fields_json(col_str(stmt, 19)),
    reminder_hours: col_int(stmt, 20),
    reminder_dialog_id: col_int(stmt, 21),
    reminder_dialog_name: col_str(stmt, 22),
    reminded_at: col_int64(stmt, 23),
    enable_feedback: col_int(stmt, 24) != 0,
    enable_certificate: col_int(stmt, 25) != 0,
    certificate_issuer: col_str(stmt, 26),
    created_by: col_int(stmt, 27),
    created_at: col_int64(stmt, 28),
    updated_at: col_int64(stmt, 29),
  }
}

///|
fn read_reg_row(stmt : @sqlite3.Statement) -> RegistrationRecord {
  {
    id: col_str(stmt, 0),
    event_id: col_str(stmt, 1),
    source: col_str(stmt, 2),
    userid: col_int(stmt, 3),
    name: col_str(stmt, 4),
    email: col_str(stmt, 5),
    phone: col_str(stmt, 6),
    department: col_str(stmt, 7),
    company: col_str(stmt, 8),
    notes: col_str(stmt, 9),
    answers: parse_answers_json(col_str(stmt, 10)),
    ticket_type_id: col_str(stmt, 11),
    ticket_type_name: col_str(stmt, 12),
    session_ids: parse_str_array_json(col_str(stmt, 13)),
    group_code: col_str(stmt, 14),
    is_companion: col_int(stmt, 15) != 0,
    registered_by_name: col_str(stmt, 16),
    status: col_str(stmt, 17),
    waitlist_position: col_int(stmt, 18),
    ticket_code: col_str(stmt, 19),
    checked_in: col_int(stmt, 20) != 0,
    checked_in_at: col_int64(stmt, 21),
    checked_in_by: col_int(stmt, 22),
    checked_in_by_name: col_str(stmt, 23),
    created_at: col_int64(stmt, 24),
    updated_at: col_int64(stmt, 25),
  }
}

///|
fn Store::count_events(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM events")
  defer finalize_stmt(stmt)
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::has_meta(self : Store, key : String) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM meta_flags WHERE key = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(key)])
  step_stmt(stmt)
}

///|
fn Store::set_meta(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR REPLACE INTO meta_flags(key, value) VALUES (?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(key), @sqlite3.Text(value)])
  let _ = step_stmt(stmt)
}

///|
fn Store::slug_exists(
  self : Store,
  slug : String,
  exclude_id~ : String = "",
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = if exclude_id != "" {
    prepare_stmt(
      self.conn,
      "SELECT 1 FROM events WHERE slug = ? AND id != ? LIMIT 1",
    )
  } else {
    prepare_stmt(self.conn, "SELECT 1 FROM events WHERE slug = ? LIMIT 1")
  }
  defer finalize_stmt(stmt)
  if exclude_id != "" {
    bind_all(stmt, [@sqlite3.Text(slug), @sqlite3.Text(exclude_id)])
  } else {
    bind_all(stmt, [@sqlite3.Text(slug)])
  }
  step_stmt(stmt)
}

///|
fn Store::ticket_code_exists(
  self : Store,
  code : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM registrations WHERE ticket_code = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(code)])
  step_stmt(stmt)
}

///|
fn Store::make_unique_ticket_code(
  self : Store,
  seed_hint : String,
) -> String raise @plugin_kit.ApiFail {
  let alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  let mut attempt = 0
  while attempt < 20 {
    let raw = "\{seed_hint}:\{@plugin_kit.now_ms()}:\{attempt}"
    let digest = @plugin_kit.sha256(@utf8.encode(raw))
    let buf = StringBuilder()
    buf.write_string("EVT-")
    for i in 0..<8 {
      let b = digest[i].to_int()
      let idx = b % alphabet.length()
      buf.write_char(alphabet[idx].to_int().unsafe_to_char())
    }
    let code = buf.to_string()
    if !self.ticket_code_exists(code) {
      return code
    }
    attempt += 1
  }
  "EVT-\{@plugin_kit.now_ms() % 100000000L}"
}

///|
fn Store::make_group_code(seed_hint : String) -> String {
  let alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  let raw = "grp:\{seed_hint}:\{@plugin_kit.now_ms()}"
  let digest = @plugin_kit.sha256(@utf8.encode(raw))
  let buf = StringBuilder()
  buf.write_string("GRP-")
  for i in 0..<6 {
    let b = digest[i].to_int()
    let idx = b % alphabet.length()
    buf.write_char(alphabet[idx].to_int().unsafe_to_char())
  }
  buf.to_string()
}

///|
fn Store::make_unique_slug(
  self : Store,
  desired : String,
  fallback_id : String,
  exclude_id~ : String = "",
) -> String raise @plugin_kit.ApiFail {
  let mut base = sanitize_slug(desired)
  if base == "" {
    base = sanitize_slug(fallback_id)
  }
  if base == "" {
    base = "event"
  }
  if !self.slug_exists(base, exclude_id~) {
    return base
  }
  for i in 2..<100 {
    let candidate = "\{base}-\{i}"
    if !self.slug_exists(candidate, exclude_id~) {
      return candidate
    }
  }
  "\{base}-\{@plugin_kit.now_ms() % 100000L}"
}

///|
fn Store::insert_seed_event(
  self : Store,
  ev : EventRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO events (\{EVENT_SELECT_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(ev.id),
    @sqlite3.Text(ev.slug),
    @sqlite3.Text(ev.title),
    @sqlite3.Text(ev.description),
    @sqlite3.Text(ev.event_type),
    @sqlite3.Text(ev.status),
    @sqlite3.Text(ev.start_time),
    @sqlite3.Text(ev.end_time),
    @sqlite3.Text(ev.location),
    @sqlite3.Text(ev.online_url),
    @sqlite3.Text(ev.cover_color),
    @sqlite3.Text(ev.cover_image),
    @sqlite3.Integer(ev.organizer_userid.to_int64()),
    @sqlite3.Text(ev.organizer_name),
    @sqlite3.Text(ev.organizer_avatar),
    @sqlite3.Integer(ev.capacity.to_int64()),
    @sqlite3.Integer(bool_to_i64(ev.enable_waitlist)),
    @sqlite3.Integer(bool_to_i64(ev.require_approval)),
    @sqlite3.Text(ev.visibility),
    @sqlite3.Text(custom_fields_to_json(ev.custom_fields).stringify()),
    @sqlite3.Integer(ev.reminder_hours.to_int64()),
    @sqlite3.Integer(ev.reminder_dialog_id.to_int64()),
    @sqlite3.Text(ev.reminder_dialog_name),
    @sqlite3.Integer(ev.reminded_at),
    @sqlite3.Integer(bool_to_i64(ev.enable_feedback)),
    @sqlite3.Integer(bool_to_i64(ev.enable_certificate)),
    @sqlite3.Text(ev.certificate_issuer),
    @sqlite3.Integer(ev.created_by.to_int64()),
    @sqlite3.Integer(ev.created_at),
    @sqlite3.Integer(ev.updated_at),
  ])
  let _ = step_stmt(stmt)
}

///|
fn Store::insert_seed_reg(
  self : Store,
  r : RegistrationRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO registrations (\{REG_SELECT_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(r.id),
    @sqlite3.Text(r.event_id),
    @sqlite3.Text(r.source),
    @sqlite3.Integer(r.userid.to_int64()),
    @sqlite3.Text(r.name),
    @sqlite3.Text(r.email),
    @sqlite3.Text(r.phone),
    @sqlite3.Text(r.department),
    @sqlite3.Text(r.company),
    @sqlite3.Text(r.notes),
    @sqlite3.Text(answers_to_json(r.answers).stringify()),
    @sqlite3.Text(r.ticket_type_id),
    @sqlite3.Text(r.ticket_type_name),
    @sqlite3.Text(str_array_to_json(r.session_ids).stringify()),
    @sqlite3.Text(r.group_code),
    @sqlite3.Integer(bool_to_i64(r.is_companion)),
    @sqlite3.Text(r.registered_by_name),
    @sqlite3.Text(r.status),
    @sqlite3.Integer(r.waitlist_position.to_int64()),
    @sqlite3.Text(r.ticket_code),
    @sqlite3.Integer(bool_to_i64(r.checked_in)),
    @sqlite3.Integer(r.checked_in_at),
    @sqlite3.Integer(r.checked_in_by.to_int64()),
    @sqlite3.Text(r.checked_in_by_name),
    @sqlite3.Integer(r.created_at),
    @sqlite3.Integer(r.updated_at),
  ])
  let _ = step_stmt(stmt)
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.has_meta("seeded_v1") || self.count_events() > 0 {
    return
  }
  let now = @plugin_kit.now_ms()
  let hour = 3_600_000L
  let day = 86_400_000L

  let ev1 : EventRecord = {
    id: "evt_salon_2026",
    slug: "spring-tech-salon-2026",
    title: "2026 春季技术沙龙：AI 工程化与效能实践",
    description: "聚焦研发效能提升、AI 辅助代码评审与云原生架构落地案例分享，现场提供茶歇与圆桌交流环节，欢迎内部工程师与外部技术伙伴共同参与。",
    event_type: "salon",
    status: "ongoing",
    start_time: "2026-12-29T14:00",
    end_time: "2026-12-29T17:30",
    location: "总部大楼 3F 灵感报告厅",
    online_url: "https://meet.example.com/salon-2026",
    cover_color: "#347D1A",
    cover_image: "",
    organizer_userid: 1,
    organizer_name: "林清风",
    organizer_avatar: "",
    capacity: 5,
    enable_waitlist: true,
    require_approval: false,
    visibility: "both",
    custom_fields: [
      {
        id: "topic",
        label: "最关注的议题",
        field_type: "single_select",
        required: true,
        placeholder: "请选择一个议题",
        options: ["AI 工程化落地", "前端架构演进", "云原生可观测性"],
      },
      {
        id: "diet",
        label: "茶歇偏好",
        field_type: "multi_select",
        required: false,
        placeholder: "可多选",
        options: ["精品咖啡", "无糖茶饮", "素食轻食"],
      },
      {
        id: "question",
        label: "想向讲师提问",
        field_type: "notes",
        required: false,
        placeholder: "写下你想交流的问题",
        options: [],
      },
    ],
    reminder_hours: 2,
    reminder_dialog_id: 0,
    reminder_dialog_name: "",
    reminded_at: 0L,
    enable_feedback: true,
    enable_certificate: true,
    certificate_issuer: "研发效能与技术委员会",
    created_by: 1,
    created_at: now - 5L * day,
    updated_at: now - 2L * hour,
  }

  let ev2 : EventRecord = {
    id: "evt_launch_2027",
    slug: "new-year-product-launch",
    title: "2027 年度新品发布会暨客户答谢会",
    description: "全面揭晓新一代协同平台核心能力、自动化工作流与开放生态计划，特邀行业标杆客户现场分享数字化转型实践。",
    event_type: "launch",
    status: "published",
    start_time: "2027-01-15T14:30",
    end_time: "2027-01-15T18:00",
    location: "国际会展中心 B 馆主会场",
    online_url: "https://live.example.com/launch-2027",
    cover_color: "#2F7AE5",
    cover_image: "",
    organizer_userid: 1,
    organizer_name: "陈思远",
    organizer_avatar: "",
    capacity: 120,
    enable_waitlist: true,
    require_approval: false,
    visibility: "public",
    custom_fields: [
      {
        id: "role",
        label: "参会角色",
        field_type: "single_select",
        required: true,
        placeholder: "请选择",
        options: ["企业决策人", "技术负责人", "产品/运营", "合作伙伴"],
      },
      {
        id: "attend_mode",
        label: "参会方式",
        field_type: "single_select",
        required: true,
        placeholder: "请选择",
        options: ["线下主会场", "线上直播互动"],
      },
    ],
    reminder_hours: 24,
    reminder_dialog_id: 0,
    reminder_dialog_name: "",
    reminded_at: 0L,
    enable_feedback: true,
    enable_certificate: true,
    certificate_issuer: "年度发布会组委会",
    created_by: 1,
    created_at: now - 4L * day,
    updated_at: now - day,
  }

  let ev3 : EventRecord = {
    id: "evt_training_agile",
    slug: "agile-collaboration-bootcamp",
    title: "敏捷交付与跨团队协作实战训练营",
    description: "面向产品经理、研发主管与项目骨干的半日实战工作坊，通过真实需求拆解与看板演练掌握高效协作方法论。",
    event_type: "training",
    status: "published",
    start_time: "2027-01-08T09:30",
    end_time: "2027-01-08T12:30",
    location: "研发中心 5F 培训室 A",
    online_url: "",
    cover_color: "#8A63D2",
    cover_image: "",
    organizer_userid: 1,
    organizer_name: "周明月",
    organizer_avatar: "",
    capacity: 30,
    enable_waitlist: true,
    require_approval: true,
    visibility: "internal",
    custom_fields: [
      {
        id: "bu",
        label: "所属业务线",
        field_type: "text",
        required: true,
        placeholder: "例如：基础架构部",
        options: [],
      },
      {
        id: "goal",
        label: "期望收获",
        field_type: "notes",
        required: false,
        placeholder: "简述你在项目管理中遇到的痛点",
        options: [],
      },
    ],
    reminder_hours: 1,
    reminder_dialog_id: 0,
    reminder_dialog_name: "",
    reminded_at: 0L,
    enable_feedback: true,
    enable_certificate: true,
    certificate_issuer: "组织学习与发展中心",
    created_by: 1,
    created_at: now - 3L * day,
    updated_at: now - 6L * hour,
  }

  let ev4 : EventRecord = {
    id: "evt_teambuilding_lake",
    slug: "lakeside-hiking-day",
    title: "冬日环湖徒步与团队户外拓展日",
    description: "告别工位，拥抱自然！全程 8 公里生态湖畔徒步、小组定向闯关与湖畔围炉茶话会，增进跨部门伙伴情谊。",
    event_type: "team_building",
    status: "ended",
    start_time: "2026-12-20T09:00",
    end_time: "2026-12-20T16:30",
    location: "东湖生态湿地公园南门广场",
    online_url: "",
    cover_color: "#23786D",
    cover_image: "",
    organizer_userid: 1,
    organizer_name: "苏晚晴",
    organizer_avatar: "",
    capacity: 40,
    enable_waitlist: true,
    require_approval: false,
    visibility: "internal",
    custom_fields: [
      {
        id: "shirt_size",
        label: "纪念卫衣尺码",
        field_type: "single_select",
        required: true,
        placeholder: "请选择尺码",
        options: ["S", "M", "L", "XL", "XXL"],
      },
    ],
    reminder_hours: 0,
    reminder_dialog_id: 0,
    reminder_dialog_name: "",
    reminded_at: 0L,
    enable_feedback: true,
    enable_certificate: true,
    certificate_issuer: "行政与文化委员会",
    created_by: 1,
    created_at: now - 14L * day,
    updated_at: now - 8L * day,
  }

  self.insert_seed_event(ev1)
  self.insert_seed_event(ev2)
  self.insert_seed_event(ev3)
  self.insert_seed_event(ev4)

  let seed_regs : Array[RegistrationRecord] = [
    {
      id: "reg_seed_101",
      event_id: "evt_salon_2026",
      source: "internal",
      userid: 101,
      name: "张子昂",
      email: "zhang.ziang@example.com",
      phone: "13800138001",
      department: "平台架构部",
      company: "星辰科技",
      notes: "期待 AI 代码评审分享",
      answers: Map([("topic", "AI 工程化落地"), ("diet", "精品咖啡")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-S26A1001",
      checked_in: true,
      checked_in_at: now - 3600_000L,
      checked_in_by: 1,
      checked_in_by_name: "林清风",
      created_at: now - 4L * day,
      updated_at: now - 3600_000L,
    },
    {
      id: "reg_seed_102",
      event_id: "evt_salon_2026",
      source: "public",
      userid: 0,
      name: "王语嫣",
      email: "wang.yuyan@partner.example.com",
      phone: "13900139002",
      department: "研发中心",
      company: "云帆数据",
      notes: "",
      answers: Map([("topic", "前端架构演进"), ("diet", "无糖茶饮")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-S26A1002",
      checked_in: true,
      checked_in_at: now - 3000_000L,
      checked_in_by: 1,
      checked_in_by_name: "林清风",
      created_at: now - 4L * day + 600_000L,
      updated_at: now - 3000_000L,
    },
    {
      id: "reg_seed_103",
      event_id: "evt_salon_2026",
      source: "public",
      userid: 0,
      name: "李牧之",
      email: "li.muzhi@cloud.example.com",
      phone: "13700137003",
      department: "SRE 团队",
      company: "极光云服",
      notes: "关注多集群监控",
      answers: Map([("topic", "云原生可观测性"), ("diet", "精品咖啡, 素食轻食")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-S26A1003",
      checked_in: true,
      checked_in_at: now - 2400_000L,
      checked_in_by: 1,
      checked_in_by_name: "林清风",
      created_at: now - 3L * day,
      updated_at: now - 2400_000L,
    },
    {
      id: "reg_seed_104",
      event_id: "evt_salon_2026",
      source: "internal",
      userid: 104,
      name: "赵知行",
      email: "zhao.zhixing@example.com",
      phone: "13600136004",
      department: "效能工程部",
      company: "星辰科技",
      notes: "",
      answers: Map([("topic", "AI 工程化落地")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-S26A1004",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - 3L * day + 1200_000L,
      updated_at: now - 3L * day + 1200_000L,
    },
    {
      id: "reg_seed_105",
      event_id: "evt_salon_2026",
      source: "public",
      userid: 0,
      name: "陆景明",
      email: "lu.jingming@studio.example.com",
      phone: "13500135005",
      department: "产品设计",
      company: "青禾创新",
      notes: "稍晚十分钟到场",
      answers: Map([("topic", "前端架构演进"), ("diet", "无糖茶饮")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-S26A1005",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - 2L * day,
      updated_at: now - 2L * day,
    },
    {
      id: "reg_seed_106",
      event_id: "evt_salon_2026",
      source: "public",
      userid: 0,
      name: "沈青禾",
      email: "shen.qinghe@partner.example.com",
      phone: "13400134006",
      department: "工程部",
      company: "启航数科",
      notes: "如有名额释放请通知",
      answers: Map([("topic", "AI 工程化落地")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "waitlisted",
      waitlist_position: 1,
      ticket_code: "",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - day,
      updated_at: now - day,
    },
    {
      id: "reg_seed_107",
      event_id: "evt_salon_2026",
      source: "public",
      userid: 0,
      name: "顾北辰",
      email: "gu.beichen@tech.example.com",
      phone: "13300133007",
      department: "架构组",
      company: "远景软件",
      notes: "",
      answers: Map([("topic", "云原生可观测性")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "waitlisted",
      waitlist_position: 2,
      ticket_code: "",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - day + 3600_000L,
      updated_at: now - day + 3600_000L,
    },
    {
      id: "reg_seed_201",
      event_id: "evt_launch_2027",
      source: "public",
      userid: 0,
      name: "许嘉诚",
      email: "xu.jiacheng@client.example.com",
      phone: "13811112222",
      department: "CIO 办公室",
      company: "华盛制造集团",
      notes: "携 2 位团队同事出席",
      answers: Map([("role", "企业决策人"), ("attend_mode", "线下主会场")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-L27B2001",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - 3L * day,
      updated_at: now - 3L * day,
    },
    {
      id: "reg_seed_202",
      event_id: "evt_launch_2027",
      source: "public",
      userid: 0,
      name: "何书瑶",
      email: "he.shuyao@fin.example.com",
      phone: "13833334444",
      department: "数字化转型部",
      company: "瑞达金融科技",
      notes: "",
      answers: Map([("role", "技术负责人"), ("attend_mode", "线下主会场")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-L27B2002",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - 2L * day,
      updated_at: now - 2L * day,
    },
    {
      id: "reg_seed_203",
      event_id: "evt_launch_2027",
      source: "public",
      userid: 0,
      name: "唐修远",
      email: "tang.xiuyuan@edu.example.com",
      phone: "13855556666",
      department: "产品中心",
      company: "博雅在线",
      notes: "",
      answers: Map([("role", "产品/运营"), ("attend_mode", "线上直播互动")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-L27B2003",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - day,
      updated_at: now - day,
    },
    {
      id: "reg_seed_301",
      event_id: "evt_training_agile",
      source: "internal",
      userid: 108,
      name: "周子涵",
      email: "zhou.zihan@example.com",
      phone: "13911110001",
      department: "核心产品部",
      company: "星辰科技",
      notes: "",
      answers: Map([("bu", "协作产品线"), ("goal", "梳理跨团队迭代排期")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-T27C3001",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - 2L * day,
      updated_at: now - 2L * day,
    },
    {
      id: "reg_seed_302",
      event_id: "evt_training_agile",
      source: "internal",
      userid: 109,
      name: "宋明哲",
      email: "song.mingzhe@example.com",
      phone: "13911110002",
      department: "质量保障部",
      company: "星辰科技",
      notes: "",
      answers: Map([("bu", "质量效能中心"), ("goal", "提升回归测试并行效率")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "pending",
      waitlist_position: 0,
      ticket_code: "",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - day,
      updated_at: now - day,
    },
    {
      id: "reg_seed_401",
      event_id: "evt_teambuilding_lake",
      source: "internal",
      userid: 110,
      name: "吴思敏",
      email: "wu.simin@example.com",
      phone: "13622220001",
      department: "设计中心",
      company: "星辰科技",
      notes: "",
      answers: Map([("shirt_size", "M")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-H26D4001",
      checked_in: true,
      checked_in_at: now - 9L * day,
      checked_in_by: 1,
      checked_in_by_name: "苏晚晴",
      created_at: now - 12L * day,
      updated_at: now - 9L * day,
    },
    {
      id: "reg_seed_402",
      event_id: "evt_teambuilding_lake",
      source: "internal",
      userid: 111,
      name: "郑浩然",
      email: "zheng.haoran@example.com",
      phone: "13622220002",
      department: "后端研发部",
      company: "星辰科技",
      notes: "",
      answers: Map([("shirt_size", "XL")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-H26D4002",
      checked_in: true,
      checked_in_at: now - 9L * day + 300_000L,
      checked_in_by: 1,
      checked_in_by_name: "苏晚晴",
      created_at: now - 12L * day + 600_000L,
      updated_at: now - 9L * day + 300_000L,
    },
    {
      id: "reg_seed_403",
      event_id: "evt_teambuilding_lake",
      source: "internal",
      userid: 112,
      name: "冯安琪",
      email: "feng.anqi@example.com",
      phone: "13622220003",
      department: "客户成功部",
      company: "星辰科技",
      notes: "",
      answers: Map([("shirt_size", "S")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-H26D4003",
      checked_in: true,
      checked_in_at: now - 9L * day + 600_000L,
      checked_in_by: 1,
      checked_in_by_name: "苏晚晴",
      created_at: now - 11L * day,
      updated_at: now - 9L * day + 600_000L,
    },
    {
      id: "reg_seed_404",
      event_id: "evt_teambuilding_lake",
      source: "internal",
      userid: 113,
      name: "韩宇轩",
      email: "han.yuxuan@example.com",
      phone: "13622220004",
      department: "移动研发部",
      company: "星辰科技",
      notes: "",
      answers: Map([("shirt_size", "L")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-H26D4004",
      checked_in: true,
      checked_in_at: now - 9L * day + 900_000L,
      checked_in_by: 1,
      checked_in_by_name: "苏晚晴",
      created_at: now - 11L * day + 600_000L,
      updated_at: now - 9L * day + 900_000L,
    },
    {
      id: "reg_seed_405",
      event_id: "evt_teambuilding_lake",
      source: "internal",
      userid: 114,
      name: "邓思齐",
      email: "deng.siqi@example.com",
      phone: "13622220005",
      department: "市场品牌部",
      company: "星辰科技",
      notes: "",
      answers: Map([("shirt_size", "M")]),
      ticket_type_id: "",
      ticket_type_name: "",
      session_ids: [],
      group_code: "",
      is_companion: false,
      registered_by_name: "",
      status: "approved",
      waitlist_position: 0,
      ticket_code: "EVT-H26D4005",
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now - 10L * day,
      updated_at: now - 10L * day,
    },
  ]
  for r in seed_regs {
    self.insert_seed_reg(r)
  }
  self.set_meta("seeded_v1", "1")
}

///|
/// Idempotently enriches existing demo events (including migrated 0.1.0 volumes)
/// with multi-ticket types, breakout sessions, and sample satisfaction feedbacks.
fn Store::seed_v2_upgrade(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.has_meta("seeded_v2") {
    return
  }
  let now = @plugin_kit.now_ms()
  let day = 86_400_000L

  // 1. Enrich evt_salon_2026 if it exists
  if self.get_event_by_id("evt_salon_2026") is Some(ev1) {
    if ev1.reminder_hours == 0 && ev1.certificate_issuer == "" {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE events SET reminder_hours = 2, enable_feedback = 1, enable_certificate = 1, certificate_issuer = '研发效能与技术委员会' WHERE id = 'evt_salon_2026'",
      )
      defer finalize_stmt(upd)
      let _ = step_stmt(upd)
    }
    if self.list_ticket_types("evt_salon_2026").is_empty() {
      self.insert_ticket_type_row(
        "tt_salon_vip", "evt_salon_2026", "VIP 嘉宾票", "特邀免费",
        "前排保留席位 + 讲师闭门交流 + 定制伴手礼", "#C98419", 2, true, 0, now,
      )
      self.insert_ticket_type_row(
        "tt_salon_std", "evt_salon_2026", "普通参会票", "免费",
        "全天主题分享 + 精选茶歇 + 电子参会证书", "#347D1A", 3, true, 1, now,
      )
      self.insert_ticket_type_row(
        "tt_salon_live", "evt_salon_2026", "线上直播票", "免费",
        "高清线上直播 + 实时弹幕互动 + 会后录播回放", "#2F7AE5", 200, true, 2, now,
      )
      // Backfill existing seeded registrations of evt_salon_2026
      let assign_vip = prepare_stmt(
        self.conn,
        "UPDATE registrations SET ticket_type_id = 'tt_salon_vip', ticket_type_name = 'VIP 嘉宾票' WHERE id IN ('reg_seed_101', 'reg_seed_102') AND ticket_type_id = ''",
      )
      defer finalize_stmt(assign_vip)
      let _ = step_stmt(assign_vip)

      let assign_std = prepare_stmt(
        self.conn,
        "UPDATE registrations SET ticket_type_id = 'tt_salon_std', ticket_type_name = '普通参会票' WHERE id IN ('reg_seed_103', 'reg_seed_104', 'reg_seed_105', 'reg_seed_106', 'reg_seed_107') AND ticket_type_id = ''",
      )
      defer finalize_stmt(assign_std)
      let _ = step_stmt(assign_std)
    }
    if self.list_event_sessions("evt_salon_2026").is_empty() {
      self.insert_session_row(
        "ses_salon_1", "evt_salon_2026", "主论坛：AI 工程化与代码评审实践",
        "14:00 - 15:15", "总部大楼 3F 灵感报告厅", "陈知行",
        "结合大规模研发实践，拆解 AI 辅助评审与自动化质量门禁落地路径。", 80, 0, now,
      )
      self.insert_session_row(
        "ses_salon_2", "evt_salon_2026", "分会场 A：前端架构演进与体验治理",
        "15:30 - 16:30", "3F 会议室 A", "林若微",
        "探讨设计 Token 体系、响应式工作台与极速构建优化。", 30, 1, now,
      )
      self.insert_session_row(
        "ses_salon_3", "evt_salon_2026", "分会场 B：云原生可观测性与故障演练",
        "15:30 - 16:30", "3F 会议室 B", "周远航",
        "覆盖链路追踪、日志聚合与全链路混沌演练方法论。", 30, 2, now,
      )
      let s1 = prepare_stmt(
        self.conn,
        "UPDATE registrations SET session_ids_json = '[\"ses_salon_1\",\"ses_salon_2\"]' WHERE id IN ('reg_seed_101','reg_seed_102','reg_seed_105') AND session_ids_json = '[]'",
      )
      defer finalize_stmt(s1)
      let _ = step_stmt(s1)
      let s2 = prepare_stmt(
        self.conn,
        "UPDATE registrations SET session_ids_json = '[\"ses_salon_1\",\"ses_salon_3\"]' WHERE id IN ('reg_seed_103','reg_seed_104','reg_seed_106','reg_seed_107') AND session_ids_json = '[]'",
      )
      defer finalize_stmt(s2)
      let _ = step_stmt(s2)
    }
    if self.list_feedbacks("evt_salon_2026").is_empty() {
      self.insert_seed_feedback(
        "fb_seed_101", "evt_salon_2026", "reg_seed_101", "EVT-S26A1001",
        "张子昂", 5, "AI 工程化案例非常扎实，现场圆桌问答环节收获很大，期待下一期！",
        now - 1800_000L,
      )
      self.insert_seed_feedback(
        "fb_seed_102", "evt_salon_2026", "reg_seed_102", "EVT-S26A1002",
        "王语嫣", 5, "扫码签到体验丝滑，电子证书质感很赞，茶歇和动线安排都很细致。",
        now - 1200_000L,
      )
    }
  }

  // 2. Enrich evt_launch_2027 if it exists
  if self.get_event_by_id("evt_launch_2027") is Some(ev2) {
    if ev2.reminder_hours == 0 && ev2.certificate_issuer == "" {
      let upd = prepare_stmt(
        self.conn,
        "UPDATE events SET reminder_hours = 24, enable_feedback = 1, enable_certificate = 1, certificate_issuer = '年度发布会组委会' WHERE id = 'evt_launch_2027'",
      )
      defer finalize_stmt(upd)
      let _ = step_stmt(upd)
    }
    if self.list_ticket_types("evt_launch_2027").is_empty() {
      self.insert_ticket_type_row(
        "tt_launch_vip", "evt_launch_2027", "VIP 嘉宾票", "特邀尊享",
        "主会场 VIP 席位 + 晚宴答谢席 + 一对一产品顾问", "#C98419", 30, true, 0, now,
      )
      self.insert_ticket_type_row(
        "tt_launch_std", "evt_launch_2027", "标准参会票", "免费",
        "全天主会场通行 + 行业白皮书 + 现场互动抽奖", "#2F7AE5", 90, true, 1, now,
      )
      self.insert_ticket_type_row(
        "tt_launch_live", "evt_launch_2027", "线上直播票", "免费",
        "4K 线上主会场直播 + 在线答疑", "#347D1A", 500, true, 2, now,
      )
      let a1 = prepare_stmt(
        self.conn,
        "UPDATE registrations SET ticket_type_id = 'tt_launch_vip', ticket_type_name = 'VIP 嘉宾票' WHERE id = 'reg_seed_201' AND ticket_type_id = ''",
      )
      defer finalize_stmt(a1)
      let _ = step_stmt(a1)
      let a2 = prepare_stmt(
        self.conn,
        "UPDATE registrations SET ticket_type_id = 'tt_launch_std', ticket_type_name = '标准参会票' WHERE id = 'reg_seed_202' AND ticket_type_id = ''",
      )
      defer finalize_stmt(a2)
      let _ = step_stmt(a2)
      let a3 = prepare_stmt(
        self.conn,
        "UPDATE registrations SET ticket_type_id = 'tt_launch_live', ticket_type_name = '线上直播票' WHERE id = 'reg_seed_203' AND ticket_type_id = ''",
      )
      defer finalize_stmt(a3)
      let _ = step_stmt(a3)
    }
    if self.list_event_sessions("evt_launch_2027").is_empty() {
      self.insert_session_row(
        "ses_launch_1", "evt_launch_2027", "主题演讲：新一代协同平台发布",
        "14:30 - 16:00", "国际会展中心 B 馆主会场", "陈思远",
        "重磅发布年度新品与自动化开放生态路线图。", 120, 0, now,
      )
      self.insert_session_row(
        "ses_launch_2", "evt_launch_2027", "标杆客户圆桌：组织数字化转型实战",
        "16:15 - 17:45", "B 馆贵宾厅", "特邀客户嘉宾",
        "制造、金融与互联网行业负责人面对面交流落地经验。", 60, 1, now,
      )
    }
  }

  // 3. Enrich evt_teambuilding_lake with sample post-event feedbacks
  if self.get_event_by_id("evt_teambuilding_lake") is Some(_) {
    if self.list_feedbacks("evt_teambuilding_lake").is_empty() {
      self.insert_seed_feedback(
        "fb_seed_401", "evt_teambuilding_lake", "reg_seed_401", "EVT-H26D4001",
        "吴思敏", 5, "东湖徒步路线风景超美，跨部门闯关游戏很破冰，卫衣质量也很好！",
        now - 8L * day,
      )
      self.insert_seed_feedback(
        "fb_seed_402", "evt_teambuilding_lake", "reg_seed_402", "EVT-H26D4002",
        "郑浩然", 4, "整体组织有序，围炉茶话会氛围特别好，建议下次补给站多配一点热水。",
        now - 8L * day + 3600_000L,
      )
      self.insert_seed_feedback(
        "fb_seed_403", "evt_teambuilding_lake", "reg_seed_403", "EVT-H26D4003",
        "冯安琪", 5, "和设计、研发同学一起打卡完成 8 公里非常有成就感，满分好评！",
        now - 8L * day + 7200_000L,
      )
    }
  }

  self.set_meta("seeded_v2", "1")
}

///|
pub fn Store::get_event_by_id(
  self : Store,
  id : String,
) -> EventRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{EVENT_SELECT_COLS} FROM events WHERE id = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some(read_event_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_event_by_slug(
  self : Store,
  slug : String,
) -> EventRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{EVENT_SELECT_COLS} FROM events WHERE slug = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(slug)])
  if step_stmt(stmt) {
    Some(read_event_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_event_stats(
  self : Store,
  event_id : String,
  capacity : Int32,
) -> EventStats raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT status, checked_in FROM registrations WHERE event_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  let mut approved = 0
  let mut pending = 0
  let mut waitlisted = 0
  let mut rejected = 0
  let mut cancelled = 0
  let mut checked_in = 0
  while step_stmt(stmt) {
    let st = col_str(stmt, 0)
    let ci = col_int(stmt, 1) != 0
    if st == "approved" {
      approved += 1
      if ci {
        checked_in += 1
      }
    } else if st == "pending" {
      pending += 1
    } else if st == "waitlisted" {
      waitlisted += 1
    } else if st == "rejected" {
      rejected += 1
    } else if st == "cancelled" {
      cancelled += 1
    }
  }
  let total = approved + pending + waitlisted
  let unchecked_in = if approved > checked_in { approved - checked_in } else { 0 }
  let ticket_types = self.list_ticket_types(event_id)
  let remaining_spots = if !ticket_types.is_empty() {
    let mut has_unlimited = false
    let mut sum_rem = 0
    for tt in ticket_types {
      if !tt.is_active {
        continue
      }
      if tt.remaining_spots < 0 {
        has_unlimited = true
        break
      }
      sum_rem += tt.remaining_spots
    }
    if has_unlimited { -1 } else { sum_rem }
  } else if capacity <= 0 {
    -1
  } else if capacity > approved {
    capacity - approved
  } else {
    0
  }
  let checkin_rate = if approved > 0 {
    (checked_in * 100 + approved / 2) / approved
  } else {
    0
  }
  {
    total,
    approved,
    pending,
    waitlisted,
    rejected,
    cancelled,
    checked_in,
    unchecked_in,
    remaining_spots,
    checkin_rate,
  }
}

///|
pub fn Store::get_global_kpi(self : Store) -> GlobalKpi raise @plugin_kit.ApiFail {
  let ev_stmt = prepare_stmt(self.conn, "SELECT id, status, capacity FROM events")
  defer finalize_stmt(ev_stmt)
  let mut total_events = 0
  let mut active_events = 0
  let mut total_registrations = 0
  let mut waitlisted_count = 0
  let mut checked_in_count = 0
  let mut rate_sum = 0
  let mut rate_events = 0
  let evs : Array[(String, String, Int32)] = []
  while step_stmt(ev_stmt) {
    evs.push((col_str(ev_stmt, 0), col_str(ev_stmt, 1), col_int(ev_stmt, 2)))
  }
  for item in evs {
    let (eid, st, cap) = item
    total_events += 1
    if st == "published" || st == "ongoing" {
      active_events += 1
    }
    let stats = self.get_event_stats(eid, cap)
    total_registrations += stats.total
    waitlisted_count += stats.waitlisted
    checked_in_count += stats.checked_in
    if stats.approved > 0 && (st == "ongoing" || st == "ended" || stats.checked_in > 0) {
      rate_sum += stats.checkin_rate
      rate_events += 1
    }
  }
  let avg_checkin_rate = if rate_events > 0 {
    (rate_sum + rate_events / 2) / rate_events
  } else {
    0
  }
  {
    total_events,
    active_events,
    total_registrations,
    waitlisted_count,
    checked_in_count,
    avg_checkin_rate,
  }
}

///|
pub fn Store::list_events(
  self : Store,
  status~ : String = "",
  event_type~ : String = "",
  visibility~ : String = "",
  keyword~ : String = "",
) -> Array[EventRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{EVENT_SELECT_COLS} FROM events ORDER BY CASE status WHEN 'ongoing' THEN 0 WHEN 'published' THEN 1 WHEN 'draft' THEN 2 WHEN 'ended' THEN 3 ELSE 4 END ASC, start_time DESC, created_at DESC",
  )
  defer finalize_stmt(stmt)
  let out : Array[EventRecord] = []
  let st_filter = status.trim().to_owned().to_lower()
  let ty_filter = event_type.trim().to_owned().to_lower()
  let vis_filter = visibility.trim().to_owned().to_lower()
  let kw = keyword.trim().to_owned().to_lower()
  while step_stmt(stmt) {
    let ev = read_event_row(stmt)
    if st_filter != "" && st_filter != "all" && ev.status != st_filter {
      continue
    }
    if ty_filter != "" && ty_filter != "all" && ev.event_type != ty_filter {
      continue
    }
    if vis_filter != "" && vis_filter != "all" && ev.visibility != vis_filter {
      continue
    }
    if kw != "" {
      let hay = "\{ev.title} \{ev.description} \{ev.location} \{ev.organizer_name} \{ev.slug}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push(ev)
  }
  out
}

///|
pub fn Store::create_event(
  self : Store,
  user : AuthUser,
  input : SaveEventInput,
) -> EventRecord raise @plugin_kit.ApiFail {
  let title = input.title.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "活动标题不能为空")
  }
  let start_time = input.start_time.trim().to_owned()
  let end_time = input.end_time.trim().to_owned()
  if start_time == "" || end_time == "" {
    raise @plugin_kit.BadRequest("TIME_REQUIRED", "请填写活动开始与结束时间")
  }
  if end_time < start_time {
    raise @plugin_kit.BadRequest("INVALID_TIME", "结束时间不能早于开始时间")
  }
  let now = @plugin_kit.now_ms()
  let raw_hash = @plugin_kit.sha256_hex(@utf8.encode("\{title}:\{user.userid}:\{now}"))
  let id = "evt_\{raw_hash[:12].to_owned()}"
  let desired_slug = if input.slug.trim().to_owned() != "" {
    input.slug
  } else {
    id
  }
  let slug = self.make_unique_slug(desired_slug, id)
  let cap = if input.capacity < 0 { 0 } else { input.capacity }
  let org_uid = if input.organizer_userid > 0 {
    input.organizer_userid
  } else {
    user.userid
  }
  let org_name = if input.organizer_name.trim().to_owned() != "" {
    input.organizer_name.trim().to_owned()
  } else {
    user.nickname
  }
  let org_avatar = if input.organizer_avatar.trim().to_owned() != "" {
    input.organizer_avatar.trim().to_owned()
  } else if org_uid == user.userid {
    user.avatar
  } else {
    ""
  }
  let cover_color = if input.cover_color.trim().to_owned() != "" {
    input.cover_color.trim().to_owned()
  } else {
    "#347D1A"
  }
  let reminder_hours = if input.reminder_hours < 0 { 0 } else { input.reminder_hours }
  let ev : EventRecord = {
    id,
    slug,
    title,
    description: input.description.trim().to_owned(),
    event_type: valid_event_type(input.event_type),
    status: valid_event_status(input.status),
    start_time,
    end_time,
    location: input.location.trim().to_owned(),
    online_url: input.online_url.trim().to_owned(),
    cover_color,
    cover_image: input.cover_image.trim().to_owned(),
    organizer_userid: org_uid,
    organizer_name: org_name,
    organizer_avatar: org_avatar,
    capacity: cap,
    enable_waitlist: input.enable_waitlist,
    require_approval: input.require_approval,
    visibility: valid_visibility(input.visibility),
    custom_fields: input.custom_fields,
    reminder_hours,
    reminder_dialog_id: if input.reminder_dialog_id > 0 { input.reminder_dialog_id } else { 0 },
    reminder_dialog_name: input.reminder_dialog_name.trim().to_owned(),
    reminded_at: 0L,
    enable_feedback: input.enable_feedback,
    enable_certificate: input.enable_certificate,
    certificate_issuer: input.certificate_issuer.trim().to_owned(),
    created_by: user.userid,
    created_at: now,
    updated_at: now,
  }
  self.insert_seed_event(ev)
  if input.ticket_types is Some(tts) {
    self.sync_ticket_types(id, tts)
  }
  if input.sessions is Some(ses) {
    self.sync_event_sessions(id, ses)
  }
  ev
}

///|
pub fn Store::can_manage_event(user : AuthUser, ev : EventRecord) -> Bool {
  user.is_admin || user.userid == ev.created_by || user.userid == ev.organizer_userid
}

///|
pub fn Store::update_event(
  self : Store,
  event_id : String,
  user : AuthUser,
  input : SaveEventInput,
) -> (EventRecord, Array[RegistrationRecord]) raise @plugin_kit.ApiFail {
  let existing = match self.get_event_by_id(event_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("活动不存在")
  }
  if !Store::can_manage_event(user, existing) {
    raise @plugin_kit.Forbidden("无权编辑该活动")
  }
  let title = input.title.trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("TITLE_REQUIRED", "活动标题不能为空")
  }
  let start_time = input.start_time.trim().to_owned()
  let end_time = input.end_time.trim().to_owned()
  if start_time == "" || end_time == "" {
    raise @plugin_kit.BadRequest("TIME_REQUIRED", "请填写活动开始与结束时间")
  }
  if end_time < start_time {
    raise @plugin_kit.BadRequest("INVALID_TIME", "结束时间不能早于开始时间")
  }
  let desired_slug = if input.slug.trim().to_owned() != "" {
    input.slug
  } else {
    existing.slug
  }
  let slug = self.make_unique_slug(desired_slug, existing.id, exclude_id=existing.id)
  let cap = if input.capacity < 0 { 0 } else { input.capacity }
  let org_uid = if input.organizer_userid > 0 {
    input.organizer_userid
  } else {
    existing.organizer_userid
  }
  let org_name = if input.organizer_name.trim().to_owned() != "" {
    input.organizer_name.trim().to_owned()
  } else {
    existing.organizer_name
  }
  let org_avatar = if input.organizer_avatar.trim().to_owned() != "" {
    input.organizer_avatar.trim().to_owned()
  } else {
    existing.organizer_avatar
  }
  let cover_color = if input.cover_color.trim().to_owned() != "" {
    input.cover_color.trim().to_owned()
  } else {
    existing.cover_color
  }
  let reminder_hours = if input.reminder_hours < 0 { 0 } else { input.reminder_hours }
  // Reset reminded_at if start_time or reminder_hours changed significantly
  let reminded_at = if start_time != existing.start_time || reminder_hours != existing.reminder_hours {
    0L
  } else {
    existing.reminded_at
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE events SET slug=?, title=?, description=?, event_type=?, status=?, start_time=?, end_time=?, location=?, online_url=?, cover_color=?, cover_image=?, organizer_userid=?, organizer_name=?, organizer_avatar=?, capacity=?, enable_waitlist=?, require_approval=?, visibility=?, custom_fields_json=?, reminder_hours=?, reminder_dialog_id=?, reminder_dialog_name=?, reminded_at=?, enable_feedback=?, enable_certificate=?, certificate_issuer=?, updated_at=? WHERE id=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(slug),
    @sqlite3.Text(title),
    @sqlite3.Text(input.description.trim().to_owned()),
    @sqlite3.Text(valid_event_type(input.event_type)),
    @sqlite3.Text(valid_event_status(input.status)),
    @sqlite3.Text(start_time),
    @sqlite3.Text(end_time),
    @sqlite3.Text(input.location.trim().to_owned()),
    @sqlite3.Text(input.online_url.trim().to_owned()),
    @sqlite3.Text(cover_color),
    @sqlite3.Text(input.cover_image.trim().to_owned()),
    @sqlite3.Integer(org_uid.to_int64()),
    @sqlite3.Text(org_name),
    @sqlite3.Text(org_avatar),
    @sqlite3.Integer(cap.to_int64()),
    @sqlite3.Integer(bool_to_i64(input.enable_waitlist)),
    @sqlite3.Integer(bool_to_i64(input.require_approval)),
    @sqlite3.Text(valid_visibility(input.visibility)),
    @sqlite3.Text(custom_fields_to_json(input.custom_fields).stringify()),
    @sqlite3.Integer(reminder_hours.to_int64()),
    @sqlite3.Integer(if input.reminder_dialog_id > 0 { input.reminder_dialog_id.to_int64() } else { 0L }),
    @sqlite3.Text(input.reminder_dialog_name.trim().to_owned()),
    @sqlite3.Integer(reminded_at),
    @sqlite3.Integer(bool_to_i64(input.enable_feedback)),
    @sqlite3.Integer(bool_to_i64(input.enable_certificate)),
    @sqlite3.Text(input.certificate_issuer.trim().to_owned()),
    @sqlite3.Integer(now),
    @sqlite3.Text(existing.id),
  ])
  let _ = step_stmt(stmt)
  if input.ticket_types is Some(tts) {
    self.sync_ticket_types(existing.id, tts)
  }
  if input.sessions is Some(ses) {
    self.sync_event_sessions(existing.id, ses)
  }
  // Auto-promote waitlisted registrations if capacity (overall or per-ticket-type) was expanded
  let promoted = self.promote_waitlist(existing.id)
  let updated = match self.get_event_by_id(existing.id) {
    Some(e) => e
    None => raise @plugin_kit.Internal("活动更新失败")
  }
  (updated, promoted)
}

///|
pub fn Store::delete_event(
  self : Store,
  event_id : String,
  user : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = match self.get_event_by_id(event_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("活动不存在")
  }
  if !Store::can_manage_event(user, existing) {
    raise @plugin_kit.Forbidden("无权删除该活动")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM events WHERE id = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::get_registration_by_id(
  self : Store,
  id : String,
) -> RegistrationRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations WHERE id = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some(read_reg_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_registration_by_ticket(
  self : Store,
  raw_code : String,
) -> RegistrationRecord? raise @plugin_kit.ApiFail {
  let code = normalize_ticket_code(raw_code)
  if code == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations WHERE UPPER(ticket_code) = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(code)])
  if step_stmt(stmt) {
    Some(read_reg_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_group_registrations(
  self : Store,
  event_id : String,
  group_code : String,
) -> Array[RegistrationRecord] raise @plugin_kit.ApiFail {
  let gc = group_code.trim().to_owned()
  if gc == "" {
    return []
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations WHERE event_id = ? AND group_code = ? ORDER BY is_companion ASC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id), @sqlite3.Text(gc)])
  let out : Array[RegistrationRecord] = []
  while step_stmt(stmt) {
    out.push(read_reg_row(stmt))
  }
  out
}

///|
pub fn Store::get_user_active_registration(
  self : Store,
  event_id : String,
  userid : Int32,
) -> RegistrationRecord? raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations WHERE event_id = ? AND userid = ? AND is_companion = 0 AND status IN ('approved', 'waitlisted', 'pending') ORDER BY created_at DESC LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id), @sqlite3.Integer(userid.to_int64())])
  if step_stmt(stmt) {
    Some(read_reg_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_user_registrations(
  self : Store,
  userid : Int32,
) -> Array[(RegistrationRecord, EventRecord)] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations WHERE userid = ? ORDER BY created_at DESC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(userid.to_int64())])
  let regs : Array[RegistrationRecord] = []
  while step_stmt(stmt) {
    regs.push(read_reg_row(stmt))
  }
  let out : Array[(RegistrationRecord, EventRecord)] = []
  for r in regs {
    if self.get_event_by_id(r.event_id) is Some(ev) {
      out.push((r, ev))
    }
  }
  out
}

///|
pub fn Store::list_registrations(
  self : Store,
  event_id : String,
  status~ : String = "",
  checked_in~ : String = "",
  ticket_type_id~ : String = "",
  keyword~ : String = "",
) -> Array[RegistrationRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations WHERE event_id = ? ORDER BY CASE status WHEN 'approved' THEN 0 WHEN 'pending' THEN 1 WHEN 'waitlisted' THEN 2 WHEN 'rejected' THEN 3 ELSE 4 END ASC, waitlist_position ASC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  let st_filter = status.trim().to_owned().to_lower()
  let ci_filter = checked_in.trim().to_owned().to_lower()
  let tt_filter = ticket_type_id.trim().to_owned()
  let kw = keyword.trim().to_owned().to_lower()
  let out : Array[RegistrationRecord] = []
  while step_stmt(stmt) {
    let r = read_reg_row(stmt)
    if st_filter != "" && st_filter != "all" && r.status != st_filter {
      continue
    }
    if tt_filter != "" && tt_filter != "all" && r.ticket_type_id != tt_filter {
      continue
    }
    if ci_filter == "true" || ci_filter == "1" {
      if !r.checked_in {
        continue
      }
    } else if ci_filter == "false" || ci_filter == "0" {
      if r.checked_in || r.status != "approved" {
        continue
      }
    }
    if kw != "" {
      let hay = "\{r.name} \{r.email} \{r.phone} \{r.department} \{r.company} \{r.ticket_code} \{r.group_code} \{r.ticket_type_name}".to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    out.push(r)
  }
  out
}

///|
fn Store::count_approved(
  self : Store,
  event_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM registrations WHERE event_id = ? AND status = 'approved'",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::count_approved_for_ticket(
  self : Store,
  event_id : String,
  ticket_type_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM registrations WHERE event_id = ? AND ticket_type_id = ? AND status = 'approved'",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id), @sqlite3.Text(ticket_type_id)])
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::count_waitlisted_for_ticket(
  self : Store,
  event_id : String,
  ticket_type_id : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM registrations WHERE event_id = ? AND ticket_type_id = ? AND status = 'waitlisted'",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id), @sqlite3.Text(ticket_type_id)])
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::reindex_waitlist_for_pool(
  self : Store,
  event_id : String,
  ticket_type_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM registrations WHERE event_id = ? AND ticket_type_id = ? AND status = 'waitlisted' ORDER BY created_at ASC, id ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id), @sqlite3.Text(ticket_type_id)])
  let ids : Array[String] = []
  while step_stmt(stmt) {
    ids.push(col_str(stmt, 0))
  }
  for i in 0..<ids.length() {
    let upd = prepare_stmt(
      self.conn,
      "UPDATE registrations SET waitlist_position = ? WHERE id = ?",
    )
    defer finalize_stmt(upd)
    bind_all(upd, [@sqlite3.Integer((i + 1).to_int64()), @sqlite3.Text(ids[i])])
    let _ = step_stmt(upd)
  }
}

///|
fn Store::reindex_waitlist(
  self : Store,
  event_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let tts = self.list_ticket_types(event_id)
  for tt in tts {
    self.reindex_waitlist_for_pool(event_id, tt.id)
  }
  self.reindex_waitlist_for_pool(event_id, "")
}

///|
fn Store::promote_waitlist_pool(
  self : Store,
  event_id : String,
  ticket_type_id : String,
  cap : Int32,
  promoted : Array[RegistrationRecord],
) -> Unit raise @plugin_kit.ApiFail {
  let mut approved_cnt = if ticket_type_id != "" {
    self.count_approved_for_ticket(event_id, ticket_type_id)
  } else {
    self.count_approved(event_id)
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations WHERE event_id = ? AND ticket_type_id = ? AND status = 'waitlisted' ORDER BY created_at ASC, id ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id), @sqlite3.Text(ticket_type_id)])
  let waiting : Array[RegistrationRecord] = []
  while step_stmt(stmt) {
    waiting.push(read_reg_row(stmt))
  }
  let now = @plugin_kit.now_ms()
  for r in waiting {
    if cap > 0 && approved_cnt >= cap {
      break
    }
    let code = if r.ticket_code != "" {
      r.ticket_code
    } else {
      self.make_unique_ticket_code("\{event_id}:\{r.id}")
    }
    let upd = prepare_stmt(
      self.conn,
      "UPDATE registrations SET status = 'approved', waitlist_position = 0, ticket_code = ?, updated_at = ? WHERE id = ?",
    )
    defer finalize_stmt(upd)
    bind_all(upd, [
      @sqlite3.Text(code),
      @sqlite3.Integer(now),
      @sqlite3.Text(r.id),
    ])
    let _ = step_stmt(upd)
    approved_cnt += 1
    if self.get_registration_by_id(r.id) is Some(updated_reg) {
      promoted.push(updated_reg)
    }
  }
  self.reindex_waitlist_for_pool(event_id, ticket_type_id)
}

///|
/// Automatically promotes waitlisted registrations in FIFO order per ticket type (and legacy pool).
pub fn Store::promote_waitlist(
  self : Store,
  event_id : String,
) -> Array[RegistrationRecord] raise @plugin_kit.ApiFail {
  let ev = match self.get_event_by_id(event_id) {
    Some(e) => e
    None => return []
  }
  let promoted : Array[RegistrationRecord] = []
  let tts = self.list_ticket_types(event_id)
  for tt in tts {
    self.promote_waitlist_pool(event_id, tt.id, tt.capacity, promoted)
  }
  // Legacy registrations without ticket_type_id use event.capacity
  self.promote_waitlist_pool(event_id, "", ev.capacity, promoted)
  promoted
}

///|
fn validate_custom_answers(
  fields : Array[CustomFieldDef],
  answers : Map[String, String],
) -> Unit raise @plugin_kit.ApiFail {
  for f in fields {
    if f.required {
      let val = answers.get(f.id).unwrap_or("").trim().to_owned()
      if val == "" {
        raise @plugin_kit.BadRequest(
          "REQUIRED_FIELD_MISSING",
          "请填写必填项：\{f.label}",
        )
      }
    }
  }
}

///|
fn Store::find_public_duplicate(
  self : Store,
  event_id : String,
  email : String,
  phone : String,
) -> RegistrationRecord? raise @plugin_kit.ApiFail {
  let e_norm = email.trim().to_owned().to_lower()
  let p_norm = phone.trim().to_owned()
  if e_norm == "" && p_norm == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{REG_SELECT_COLS} FROM registrations WHERE event_id = ? AND status IN ('approved', 'waitlisted', 'pending')",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(event_id)])
  while step_stmt(stmt) {
    let r = read_reg_row(stmt)
    if e_norm != "" && r.email.trim().to_owned().to_lower() == e_norm {
      return Some(r)
    }
    if p_norm != "" && r.phone.trim().to_owned() == p_norm {
      return Some(r)
    }
  }
  None
}

///|
fn resolve_ticket_type_for_reg(
  ticket_types : Array[TicketTypeRecord],
  requested_id : String,
) -> (String, String, Int32) raise @plugin_kit.ApiFail {
  if ticket_types.is_empty() {
    return ("", "", -1)
  }
  let req = requested_id.trim().to_owned()
  if req != "" {
    for tt in ticket_types {
      if tt.id == req {
        if !tt.is_active {
          raise @plugin_kit.BadRequest(
            "TICKET_TYPE_INACTIVE",
            "所选票种「\{tt.name}」已停售，请选择其他在售票种",
          )
        }
        return (tt.id, tt.name, tt.capacity)
      }
    }
    raise @plugin_kit.BadRequest("TICKET_TYPE_NOT_FOUND", "所选票种不存在")
  }
  // Default to first active ticket type
  for tt in ticket_types {
    if tt.is_active {
      return (tt.id, tt.name, tt.capacity)
    }
  }
  raise @plugin_kit.BadRequest("NO_ACTIVE_TICKET_TYPE", "当前活动暂无在售票种")
}

///|
fn validate_sessions_capacity(
  sessions : Array[EventSessionRecord],
  session_ids : Array[String],
  pending_counts : Map[String, Int32],
) -> Array[String] raise @plugin_kit.ApiFail {
  if session_ids.is_empty() || sessions.is_empty() {
    return []
  }
  let valid_ids : Array[String] = []
  let seen : Map[String, Bool] = Map([])
  for sid in session_ids {
    let trimmed = sid.trim().to_owned()
    if trimmed == "" || seen.get(trimmed).unwrap_or(false) {
      continue
    }
    let mut found : EventSessionRecord? = None
    for s in sessions {
      if s.id == trimmed {
        found = Some(s)
        break
      }
    }
    match found {
      None => raise @plugin_kit.BadRequest("SESSION_NOT_FOUND", "所选分会场不存在")
      Some(s) => {
        if s.capacity > 0 {
          let already = s.registered_count + pending_counts.get(s.id).unwrap_or(0)
          if already >= s.capacity {
            raise @plugin_kit.Conflict(
              "SESSION_FULL",
              "分会场「\{s.title}」名额已满，请取消勾选或选择其他场次",
            )
          }
        }
        seen[s.id] = true
        valid_ids.push(s.id)
      }
    }
  }
  valid_ids
}

///|
/// Registers primary attendee plus up to 4 companions in one atomic-like batch,
/// evaluating per-ticket-type capacity & waitlist independently and binding a shared `group_code`.
pub fn Store::register_batch(
  self : Store,
  ev : EventRecord,
  source : String,
  userid : Int32,
  input : RegisterInput,
) -> (Array[RegistrationRecord], String) raise @plugin_kit.ApiFail {
  if ev.status == "ended" || ev.status == "cancelled" {
    raise @plugin_kit.BadRequest("EVENT_CLOSED", "该活动已结束或已取消，无法报名")
  }
  if ev.status == "draft" && source == "public" {
    raise @plugin_kit.BadRequest("EVENT_NOT_PUBLISHED", "该活动尚未发布")
  }
  if source == "public" && ev.visibility == "internal" {
    raise @plugin_kit.Forbidden("该活动仅限内部组织成员报名")
  }
  if input.companions.length() > 4 {
    raise @plugin_kit.BadRequest(
      "TOO_MANY_COMPANIONS",
      "单次最多同时添加 4 位同行人（合计 5 人）",
    )
  }
  let primary_name = input.name.trim().to_owned()
  if primary_name == "" {
    raise @plugin_kit.BadRequest("NAME_REQUIRED", "请填写报名人姓名")
  }
  let primary_email = input.email.trim().to_owned()
  let primary_phone = input.phone.trim().to_owned()
  if source == "public" && primary_email == "" && primary_phone == "" {
    raise @plugin_kit.BadRequest(
      "CONTACT_REQUIRED",
      "请至少填写手机号或邮箱以便接收电子门票",
    )
  }
  validate_custom_answers(ev.custom_fields, input.answers)

  // Duplicate check for primary
  if source == "internal" && userid > 0 {
    if self.get_user_active_registration(ev.id, userid) is Some(_) {
      raise @plugin_kit.Conflict("DUPLICATE_REGISTRATION", "您已报名该活动，请勿重复报名")
    }
  } else if self.find_public_duplicate(ev.id, primary_email, primary_phone) is Some(_) {
    raise @plugin_kit.Conflict(
      "DUPLICATE_REGISTRATION",
      "该手机号或邮箱已报名本场活动",
    )
  }

  let ticket_types = self.list_ticket_types(ev.id)
  let sessions = self.list_event_sessions(ev.id)

  // Pre-validate all companions & batch-level duplicate contacts
  let seen_emails : Map[String, Bool] = Map([])
  let seen_phones : Map[String, Bool] = Map([])
  if primary_email != "" {
    seen_emails[primary_email.to_lower()] = true
  }
  if primary_phone != "" {
    seen_phones[primary_phone] = true
  }
  for c in input.companions {
    let cn = c.name.trim().to_owned()
    if cn == "" {
      raise @plugin_kit.BadRequest("COMPANION_NAME_REQUIRED", "请填写同行人姓名")
    }
    let ce = c.email.trim().to_owned()
    let cp = c.phone.trim().to_owned()
    if ce != "" {
      let low = ce.to_lower()
      if seen_emails.get(low).unwrap_or(false) {
        raise @plugin_kit.Conflict("DUPLICATE_COMPANION", "同行人邮箱不能重复：\{ce}")
      }
      if self.find_public_duplicate(ev.id, ce, "") is Some(_) {
        raise @plugin_kit.Conflict("DUPLICATE_REGISTRATION", "同行人邮箱已报名本场活动：\{ce}")
      }
      seen_emails[low] = true
    }
    if cp != "" {
      if seen_phones.get(cp).unwrap_or(false) {
        raise @plugin_kit.Conflict("DUPLICATE_COMPANION", "同行人手机号不能重复：\{cp}")
      }
      if self.find_public_duplicate(ev.id, "", cp) is Some(_) {
        raise @plugin_kit.Conflict("DUPLICATE_REGISTRATION", "同行人手机号已报名本场活动：\{cp}")
      }
      seen_phones[cp] = true
    }
  }

  let group_code = if input.companions.length() > 0 {
    Store::make_group_code("\{ev.id}:\{primary_name}:\{primary_phone}:\{primary_email}")
  } else {
    ""
  }

  // Build ordered list of entries to register: index 0 = primary, 1.. = companions
  let entries : Array[(Bool, Int32, String, String, String, String, String, String, String, Array[String])] = []
  entries.push((
    false,
    userid,
    primary_name,
    primary_email,
    primary_phone,
    input.department.trim().to_owned(),
    input.company.trim().to_owned(),
    input.notes.trim().to_owned(),
    input.ticket_type_id.trim().to_owned(),
    input.session_ids,
  ))
  for c in input.companions {
    let eff_tt = if c.ticket_type_id.trim().to_owned() != "" {
      c.ticket_type_id.trim().to_owned()
    } else {
      input.ticket_type_id.trim().to_owned()
    }
    let eff_ses = if !c.session_ids.is_empty() {
      c.session_ids
    } else {
      input.session_ids
    }
    entries.push((
      true,
      0,
      c.name.trim().to_owned(),
      c.email.trim().to_owned(),
      c.phone.trim().to_owned(),
      if c.department.trim().to_owned() != "" { c.department.trim().to_owned() } else { input.department.trim().to_owned() },
      if c.company.trim().to_owned() != "" { c.company.trim().to_owned() } else { input.company.trim().to_owned() },
      c.notes.trim().to_owned(),
      eff_tt,
      eff_ses,
    ))
  }

  // Pre-validate ticket types, capacities (when waitlist disabled), and session capacities before writing
  let pending_session_counts : Map[String, Int32] = Map([])
  let pending_ticket_adds : Map[String, Int32] = Map([])
  let resolved_entries : Array[(Bool, Int32, String, String, String, String, String, String, String, String, Int32, Array[String])] = []

  for ent in entries {
    let (is_comp, uid, nm, em, ph, dept, comp, nt, req_tt, req_ses) = ent
    let (tt_id, tt_name, tt_cap) = resolve_ticket_type_for_reg(ticket_types, req_tt)
    let eff_cap = if tt_id != "" { tt_cap } else { ev.capacity }
    let existing_approved = if tt_id != "" {
      self.count_approved_for_ticket(ev.id, tt_id)
    } else {
      self.count_approved(ev.id)
    }
    let add_so_far = pending_ticket_adds.get(tt_id).unwrap_or(0)
    let has_seat = eff_cap <= 0 || existing_approved + add_so_far < eff_cap
    if !has_seat && !ev.enable_waitlist {
      let label = if tt_name != "" { "票种「\{tt_name}」" } else { "活动" }
      raise @plugin_kit.Conflict("EVENT_FULL", "\{label}名额不足，暂不接受新报名")
    }
    let valid_ses = validate_sessions_capacity(
      sessions,
      req_ses,
      pending_session_counts,
    )
    if has_seat && !ev.require_approval {
      pending_ticket_adds[tt_id] = add_so_far + 1
      for sid in valid_ses {
        pending_session_counts[sid] = pending_session_counts.get(sid).unwrap_or(0) + 1
      }
    }
    resolved_entries.push((
      is_comp, uid, nm, em, ph, dept, comp, nt, tt_id, tt_name, eff_cap, valid_ses,
    ))
  }

  let saved_list : Array[RegistrationRecord] = []
  let base_now = @plugin_kit.now_ms()
  let mut idx = 0
  for ent in resolved_entries {
    let (is_comp, uid, nm, em, ph, dept, comp, nt, tt_id, tt_name, eff_cap, valid_ses) = ent
    let now = base_now + idx.to_int64()
    idx += 1
    let existing_approved = if tt_id != "" {
      self.count_approved_for_ticket(ev.id, tt_id)
    } else {
      self.count_approved(ev.id)
    }
    let has_seat = eff_cap <= 0 || existing_approved < eff_cap
    let raw_hash = @plugin_kit.sha256_hex(
      @utf8.encode("\{ev.id}:\{nm}:\{em}:\{ph}:\{uid}:\{now}:\{idx}"),
    )
    let reg_id = "reg_\{raw_hash[:12].to_owned()}"

    let mut status = "approved"
    let mut ticket_code = ""
    if ev.require_approval {
      status = "pending"
    } else if has_seat {
      status = "approved"
      ticket_code = self.make_unique_ticket_code("\{ev.id}:\{reg_id}")
    } else if ev.enable_waitlist {
      status = "waitlisted"
    } else {
      raise @plugin_kit.Conflict("EVENT_FULL", "名额已满，暂不接受新报名")
    }

    let rec : RegistrationRecord = {
      id: reg_id,
      event_id: ev.id,
      source,
      userid: uid,
      name: nm,
      email: em,
      phone: ph,
      department: dept,
      company: comp,
      notes: nt,
      answers: if is_comp { Map([]) } else { input.answers },
      ticket_type_id: tt_id,
      ticket_type_name: tt_name,
      session_ids: valid_ses,
      group_code,
      is_companion: is_comp,
      registered_by_name: if is_comp { primary_name } else { "" },
      status,
      waitlist_position: 0,
      ticket_code,
      checked_in: false,
      checked_in_at: 0L,
      checked_in_by: 0,
      checked_in_by_name: "",
      created_at: now,
      updated_at: now,
    }
    self.insert_seed_reg(rec)
    if status == "waitlisted" {
      self.reindex_waitlist_for_pool(ev.id, tt_id)
    }
    if self.get_registration_by_id(reg_id) is Some(saved) {
      saved_list.push(saved)
    }
  }
  (saved_list, group_code)
}

///|
pub fn Store::register_for_event(
  self : Store,
  ev : EventRecord,
  source : String,
  userid : Int32,
  input : RegisterInput,
) -> RegistrationRecord raise @plugin_kit.ApiFail {
  let (saved, _) = self.register_batch(ev, source, userid, input)
  if saved.is_empty() {
    raise @plugin_kit.Internal("保存报名记录失败")
  }
  saved[0]
}

///|
pub fn Store::approve_registration(
  self : Store,
  event_id : String,
  reg_id : String,
  user : AuthUser,
) -> RegistrationRecord raise @plugin_kit.ApiFail {
  let ev = match self.get_event_by_id(event_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("活动不存在")
  }
  if !Store::can_manage_event(user, ev) {
    raise @plugin_kit.Forbidden("无权审核报名")
  }
  let reg = match self.get_registration_by_id(reg_id) {
    Some(r) if r.event_id == event_id => r
    _ => raise @plugin_kit.NotFound("报名记录不存在")
  }
  if reg.status == "approved" {
    return reg
  }
  let (eff_cap, approved_cnt) = if reg.ticket_type_id != "" {
    let tt_cap = match self.get_ticket_type_by_id(reg.ticket_type_id) {
      Some(tt) => tt.capacity
      None => ev.capacity
    }
    (tt_cap, self.count_approved_for_ticket(event_id, reg.ticket_type_id))
  } else {
    (ev.capacity, self.count_approved(event_id))
  }
  let now = @plugin_kit.now_ms()
  if eff_cap <= 0 || approved_cnt < eff_cap {
    let code = if reg.ticket_code != "" {
      reg.ticket_code
    } else {
      self.make_unique_ticket_code("\{event_id}:\{reg.id}")
    }
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE registrations SET status = 'approved', waitlist_position = 0, ticket_code = ?, updated_at = ? WHERE id = ?",
    )
    defer finalize_stmt(stmt)
    bind_all(stmt, [@sqlite3.Text(code), @sqlite3.Integer(now), @sqlite3.Text(reg.id)])
    let _ = step_stmt(stmt)
  } else if ev.enable_waitlist {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE registrations SET status = 'waitlisted', updated_at = ? WHERE id = ?",
    )
    defer finalize_stmt(stmt)
    bind_all(stmt, [@sqlite3.Integer(now), @sqlite3.Text(reg.id)])
    let _ = step_stmt(stmt)
    self.reindex_waitlist_for_pool(event_id, reg.ticket_type_id)
  } else {
    raise @plugin_kit.Conflict("EVENT_FULL", "活动名额已满，请先扩容名额")
  }
  match self.get_registration_by_id(reg.id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("更新失败")
  }
}

///|
pub fn Store::reject_registration(
  self : Store,
  event_id : String,
  reg_id : String,
  user : AuthUser,
) -> (RegistrationRecord, Array[RegistrationRecord]) raise @plugin_kit.ApiFail {
  let ev = match self.get_event_by_id(event_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("活动不存在")
  }
  if !Store::can_manage_event(user, ev) {
    raise @plugin_kit.Forbidden("无权操作报名记录")
  }
  let reg = match self.get_registration_by_id(reg_id) {
    Some(r) if r.event_id == event_id => r
    _ => raise @plugin_kit.NotFound("报名记录不存在")
  }
  let was_approved = reg.status == "approved"
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE registrations SET status = 'rejected', waitlist_position = 0, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(now), @sqlite3.Text(reg.id)])
  let _ = step_stmt(stmt)
  let promoted = if was_approved {
    self.promote_waitlist(event_id)
  } else {
    self.reindex_waitlist(event_id)
    []
  }
  let updated = match self.get_registration_by_id(reg.id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("更新失败")
  }
  (updated, promoted)
}

///|
pub fn Store::cancel_registration(
  self : Store,
  event_id : String,
  reg_id : String,
  actor : AuthUser?,
  allow_public_self~ : Bool = false,
) -> (RegistrationRecord, Array[RegistrationRecord]) raise @plugin_kit.ApiFail {
  let ev = match self.get_event_by_id(event_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("活动不存在")
  }
  let reg = match self.get_registration_by_id(reg_id) {
    Some(r) if r.event_id == event_id => r
    _ => raise @plugin_kit.NotFound("报名记录不存在")
  }
  if !allow_public_self {
    match actor {
      Some(u) => {
        let is_owner = u.userid > 0 && reg.userid == u.userid
        if !is_owner && !Store::can_manage_event(u, ev) {
          raise @plugin_kit.Forbidden("无权取消该报名")
        }
      }
      None => raise @plugin_kit.Unauthorized("未登录")
    }
  }
  if reg.status == "cancelled" {
    return (reg, [])
  }
  let was_approved = reg.status == "approved"
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE registrations SET status = 'cancelled', waitlist_position = 0, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(now), @sqlite3.Text(reg.id)])
  let _ = step_stmt(stmt)
  let promoted = if was_approved {
    self.promote_waitlist(event_id)
  } else {
    self.reindex_waitlist(event_id)
    []
  }
  let updated = match self.get_registration_by_id(reg.id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("取消报名失败")
  }
  (updated, promoted)
}

///|
pub enum CheckinOutcome {
  CheckedIn(RegistrationRecord, EventRecord)
  AlreadyCheckedIn(RegistrationRecord, EventRecord)
}

///|
pub fn Store::checkin_ticket(
  self : Store,
  event_id_opt : String?,
  ticket_code_raw : String,
  reg_id_opt : String?,
  operator : AuthUser,
) -> CheckinOutcome raise @plugin_kit.ApiFail {
  let reg = match reg_id_opt {
    Some(rid) if rid.trim().to_owned() != "" =>
      match self.get_registration_by_id(rid.trim().to_owned()) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("未找到对应的报名记录")
      }
    _ => {
      let code = normalize_ticket_code(ticket_code_raw)
      if code == "" {
        raise @plugin_kit.BadRequest("TICKET_REQUIRED", "请扫描或输入有效的电子门票号")
      }
      match self.get_registration_by_ticket(code) {
        Some(r) => r
        None => raise @plugin_kit.NotFound("门票号无效或不存在：\{code}")
      }
    }
  }
  if event_id_opt is Some(eid) && eid != "" && reg.event_id != eid {
    raise @plugin_kit.BadRequest("EVENT_MISMATCH", "该门票不属于当前选中的活动")
  }
  let ev = match self.get_event_by_id(reg.event_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("活动不存在")
  }
  if reg.status != "approved" {
    let reason = if reg.status == "waitlisted" {
      "该报名仍在候补队列中（第 \{reg.waitlist_position} 位），尚未获得入场资格"
    } else if reg.status == "pending" {
      "该报名尚未审核通过，无法核销签到"
    } else if reg.status == "cancelled" {
      "该门票已被取消，无法签到"
    } else {
      "该报名状态不支持签到"
    }
    raise @plugin_kit.BadRequest("NOT_APPROVED", reason)
  }
  if reg.checked_in {
    return AlreadyCheckedIn(reg, ev)
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE registrations SET checked_in = 1, checked_in_at = ?, checked_in_by = ?, checked_in_by_name = ?, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Integer(now),
    @sqlite3.Integer(operator.userid.to_int64()),
    @sqlite3.Text(operator.nickname),
    @sqlite3.Integer(now),
    @sqlite3.Text(reg.id),
  ])
  let _ = step_stmt(stmt)
  let updated = match self.get_registration_by_id(reg.id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("签到状态保存失败")
  }
  CheckedIn(updated, ev)
}

///|
pub fn Store::undo_checkin(
  self : Store,
  event_id : String,
  reg_id : String,
  operator : AuthUser,
) -> RegistrationRecord raise @plugin_kit.ApiFail {
  let ev = match self.get_event_by_id(event_id) {
    Some(e) => e
    None => raise @plugin_kit.NotFound("活动不存在")
  }
  if !Store::can_manage_event(operator, ev) {
    raise @plugin_kit.Forbidden("无权撤销签到")
  }
  let reg = match self.get_registration_by_id(reg_id) {
    Some(r) if r.event_id == event_id => r
    _ => raise @plugin_kit.NotFound("报名记录不存在")
  }
  let now = @plugin_kit.now_ms()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE registrations SET checked_in = 0, checked_in_at = 0, checked_in_by = 0, checked_in_by_name = '', updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(now), @sqlite3.Text(reg.id)])
  let _ = step_stmt(stmt)
  match self.get_registration_by_id(reg.id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("撤销签到失败")
  }
}
