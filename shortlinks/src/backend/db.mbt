///|
/// SQLite WAL persistence layer for Shortlinks & Dynamic Live QR.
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
    #|PRAGMA journal_mode=WAL;
    #|PRAGMA foreign_keys=ON;
    #|PRAGMA busy_timeout=5000;
    #|
    #|CREATE TABLE IF NOT EXISTS app_meta (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS links (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  mode TEXT NOT NULL DEFAULT 'redirect',
    #|  target_url TEXT NOT NULL DEFAULT '',
    #|  group_name TEXT NOT NULL DEFAULT '',
    #|  tags_json TEXT NOT NULL DEFAULT '[]',
    #|  enabled INTEGER NOT NULL DEFAULT 1,
    #|  passcode_hash TEXT NOT NULL DEFAULT '',
    #|  starts_at TEXT NOT NULL DEFAULT '',
    #|  expires_at TEXT NOT NULL DEFAULT '',
    #|  max_clicks INTEGER NOT NULL DEFAULT 0,
    #|  click_count INTEGER NOT NULL DEFAULT 0,
    #|  rotation_mode TEXT NOT NULL DEFAULT 'manual',
    #|  rotation_cursor INTEGER NOT NULL DEFAULT 0,
    #|  announcement TEXT NOT NULL DEFAULT '',
    #|  qr_style_json TEXT NOT NULL DEFAULT '{}',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  routing_mode TEXT NOT NULL DEFAULT 'direct',
    #|  device_rules_json TEXT NOT NULL DEFAULT '{}',
    #|  ab_variants_json TEXT NOT NULL DEFAULT '[]',
    #|  health_status TEXT NOT NULL DEFAULT 'unknown',
    #|  last_http_code INTEGER NOT NULL DEFAULT 0,
    #|  last_checked_at TEXT NOT NULL DEFAULT '',
    #|  health_error TEXT NOT NULL DEFAULT ''
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS live_items (
    #|  id TEXT PRIMARY KEY,
    #|  link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  label TEXT NOT NULL DEFAULT '',
    #|  subtitle TEXT NOT NULL DEFAULT '',
    #|  qr_image_url TEXT NOT NULL DEFAULT '',
    #|  target_url TEXT NOT NULL DEFAULT '',
    #|  cta_text TEXT NOT NULL DEFAULT '',
    #|  enabled INTEGER NOT NULL DEFAULT 1,
    #|  is_active INTEGER NOT NULL DEFAULT 0,
    #|  scan_count INTEGER NOT NULL DEFAULT 0,
    #|  max_scans INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_live_items_link ON live_items(link_id, sort_order);
    #|
    #|CREATE TABLE IF NOT EXISTS target_history (
    #|  id TEXT PRIMARY KEY,
    #|  link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    #|  action TEXT NOT NULL,
    #|  previous_summary TEXT NOT NULL DEFAULT '',
    #|  next_summary TEXT NOT NULL DEFAULT '',
    #|  changed_by INTEGER NOT NULL DEFAULT 0,
    #|  changed_by_name TEXT NOT NULL DEFAULT '',
    #|  changed_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_target_history_link ON target_history(link_id, changed_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS click_events (
    #|  id TEXT PRIMARY KEY,
    #|  link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    #|  live_item_id TEXT NOT NULL DEFAULT '',
    #|  clicked_at_ms INTEGER NOT NULL,
    #|  clicked_date TEXT NOT NULL,
    #|  clicked_hour INTEGER NOT NULL,
    #|  device_type TEXT NOT NULL DEFAULT 'Desktop',
    #|  os_name TEXT NOT NULL DEFAULT 'Other',
    #|  browser_name TEXT NOT NULL DEFAULT 'Other',
    #|  referer_host TEXT NOT NULL DEFAULT 'Direct',
    #|  utm_source TEXT NOT NULL DEFAULT '',
    #|  utm_medium TEXT NOT NULL DEFAULT '',
    #|  utm_campaign TEXT NOT NULL DEFAULT '',
    #|  utm_term TEXT NOT NULL DEFAULT '',
    #|  utm_content TEXT NOT NULL DEFAULT '',
    #|  variant_id TEXT NOT NULL DEFAULT '',
    #|  is_bot INTEGER NOT NULL DEFAULT 0
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_click_events_link_time ON click_events(link_id, clicked_at_ms DESC);
    #|CREATE INDEX IF NOT EXISTS idx_click_events_date ON click_events(clicked_date);
  exec_sql(conn, schema_sql)
  let store : Store = { conn, }
  store.migrate_schema()
  if !skip_seed {
    store.seed_if_empty()
    store.seed_r2_demos_if_needed()
  }
  store
}

///|
fn Store::has_column(
  self : Store,
  table : String,
  col_name : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "PRAGMA table_info(\{table})")
  defer finalize_stmt(stmt)
  while step_stmt(stmt) {
    if col_str(stmt, 1) == col_name {
      return true
    }
  }
  false
}

///|
fn Store::ensure_column(
  self : Store,
  table : String,
  col_name : String,
  ddl_type : String,
) -> Unit raise @plugin_kit.ApiFail {
  if !self.has_column(table, col_name) {
    exec_sql(self.conn, "ALTER TABLE \{table} ADD COLUMN \{col_name} \{ddl_type};")
  }
}

///|
/// Idempotent schema migration for upgrading existing 0.1.0 SQLite volumes in-place without data loss.
fn Store::migrate_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  self.ensure_column("links", "routing_mode", "TEXT NOT NULL DEFAULT 'direct'")
  self.ensure_column("links", "device_rules_json", "TEXT NOT NULL DEFAULT '{}'")
  self.ensure_column("links", "ab_variants_json", "TEXT NOT NULL DEFAULT '[]'")
  self.ensure_column("links", "health_status", "TEXT NOT NULL DEFAULT 'unknown'")
  self.ensure_column("links", "last_http_code", "INTEGER NOT NULL DEFAULT 0")
  self.ensure_column("links", "last_checked_at", "TEXT NOT NULL DEFAULT ''")
  self.ensure_column("links", "health_error", "TEXT NOT NULL DEFAULT ''")
  self.ensure_column("live_items", "max_scans", "INTEGER NOT NULL DEFAULT 0")
  self.ensure_column("click_events", "variant_id", "TEXT NOT NULL DEFAULT ''")
  self.ensure_column("click_events", "is_bot", "INTEGER NOT NULL DEFAULT 0")
  exec_sql(
    self.conn,
    "CREATE INDEX IF NOT EXISTS idx_click_events_variant ON click_events(link_id, variant_id); CREATE INDEX IF NOT EXISTS idx_click_events_bot ON click_events(is_bot, clicked_at_ms);",
  )
}

///|
fn Store::get_meta(self : Store, key : String) -> String raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT value FROM app_meta WHERE key = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(key)])
  if step_stmt(stmt) {
    col_str(stmt, 0)
  } else {
    ""
  }
}

///|
fn Store::set_meta(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(key), @sqlite3.Text(value)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
fn Store::count_links(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM links")
  defer finalize_stmt(stmt)
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::today_clicks_map(
  self : Store,
  today_date : String,
) -> Map[String, Int32] raise @plugin_kit.ApiFail {
  let out : Map[String, Int32] = Map([])
  let stmt = prepare_stmt(
    self.conn,
    "SELECT link_id, COUNT(*) FROM click_events WHERE clicked_date = ? GROUP BY link_id",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(today_date)])
  while step_stmt(stmt) {
    out[col_str(stmt, 0)] = col_int(stmt, 1)
  }
  out
}

///|
fn Store::get_live_items_for_link(
  self : Store,
  link_id : String,
) -> Array[LiveItem] raise @plugin_kit.ApiFail {
  let out : Array[LiveItem] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, link_id, sort_order, label, subtitle, qr_image_url, target_url, cta_text, enabled, is_active, scan_count, max_scans, created_at FROM live_items WHERE link_id = ? ORDER BY sort_order ASC, created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(link_id)])
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      link_id: col_str(stmt, 1),
      sort_order: col_int(stmt, 2),
      label: col_str(stmt, 3),
      subtitle: col_str(stmt, 4),
      qr_image_url: col_str(stmt, 5),
      target_url: col_str(stmt, 6),
      cta_text: col_str(stmt, 7),
      enabled: col_int(stmt, 8) != 0,
      is_active: col_int(stmt, 9) != 0,
      scan_count: col_int(stmt, 10),
      max_scans: col_int(stmt, 11),
      created_at: col_str(stmt, 12),
    })
  }
  out
}

///|
const LINK_SELECT_COLS : String = "id, code, title, mode, target_url, group_name, tags_json, enabled, passcode_hash, starts_at, expires_at, max_clicks, click_count, rotation_mode, rotation_cursor, announcement, qr_style_json, note, created_by, created_by_name, created_at, updated_at, routing_mode, device_rules_json, ab_variants_json, health_status, last_http_code, last_checked_at, health_error"

///|
fn read_link_row(
  stmt : @sqlite3.Statement,
  today_map : Map[String, Int32],
  live_items : Array[LiveItem],
) -> ShortLinkRecord {
  let id = col_str(stmt, 0)
  let today_clicks = match today_map.get(id) {
    Some(v) => v
    None => 0
  }
  let rm_raw = col_str(stmt, 22)
  let routing_mode = if rm_raw == "device" || rm_raw == "ab_split" {
    rm_raw
  } else {
    "direct"
  }
  let hs_raw = col_str(stmt, 25)
  let health_status = if hs_raw == "ok" || hs_raw == "broken" {
    hs_raw
  } else {
    "unknown"
  }
  {
    id,
    code: col_str(stmt, 1),
    title: col_str(stmt, 2),
    mode: col_str(stmt, 3),
    routing_mode,
    target_url: col_str(stmt, 4),
    device_rules: parse_device_rules_json(col_str(stmt, 23)),
    ab_variants: parse_ab_variants_json(col_str(stmt, 24)),
    group_name: col_str(stmt, 5),
    tags: parse_tags_json(col_str(stmt, 6)),
    enabled: col_int(stmt, 7) != 0,
    passcode_hash: col_str(stmt, 8),
    starts_at: col_str(stmt, 9),
    expires_at: col_str(stmt, 10),
    max_clicks: col_int(stmt, 11),
    click_count: col_int(stmt, 12),
    today_clicks,
    rotation_mode: col_str(stmt, 13),
    rotation_cursor: col_int(stmt, 14),
    announcement: col_str(stmt, 15),
    qr_style: parse_qr_style_json(col_str(stmt, 16)),
    note: col_str(stmt, 17),
    health_status,
    last_http_code: col_int(stmt, 26),
    last_checked_at: col_str(stmt, 27),
    health_error: col_str(stmt, 28),
    created_by: col_int(stmt, 18),
    created_by_name: col_str(stmt, 19),
    created_at: col_str(stmt, 20),
    updated_at: col_str(stmt, 21),
    live_items,
  }
}

///|
pub fn Store::list_links(
  self : Store,
) -> Array[ShortLinkRecord] raise @plugin_kit.ApiFail {
  let today_date = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let today_map = self.today_clicks_map(today_date)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{LINK_SELECT_COLS} FROM links ORDER BY updated_at DESC, created_at DESC",
  )
  defer finalize_stmt(stmt)
  let raw_rows : Array[ShortLinkRecord] = []
  while step_stmt(stmt) {
    raw_rows.push(read_link_row(stmt, today_map, []))
  }
  let out : Array[ShortLinkRecord] = []
  for row in raw_rows {
    let items = self.get_live_items_for_link(row.id)
    out.push({ ..row, live_items: items })
  }
  out
}

///|
pub fn Store::get_link_by_id(
  self : Store,
  id : String,
) -> ShortLinkRecord? raise @plugin_kit.ApiFail {
  let today_date = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let today_map = self.today_clicks_map(today_date)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{LINK_SELECT_COLS} FROM links WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if !step_stmt(stmt) {
    return None
  }
  let base = read_link_row(stmt, today_map, [])
  let items = self.get_live_items_for_link(base.id)
  Some({ ..base, live_items: items })
}

///|
pub fn Store::get_link_by_code(
  self : Store,
  raw_code : String,
) -> ShortLinkRecord? raise @plugin_kit.ApiFail {
  let code = raw_code.trim().to_owned().to_lower()
  if code == "" {
    return None
  }
  let today_date = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let today_map = self.today_clicks_map(today_date)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{LINK_SELECT_COLS} FROM links WHERE code = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(code)])
  if !step_stmt(stmt) {
    return None
  }
  let base = read_link_row(stmt, today_map, [])
  let items = self.get_live_items_for_link(base.id)
  Some({ ..base, live_items: items })
}

///|
pub fn Store::code_exists(
  self : Store,
  code : String,
  exclude_id~ : String = "",
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = if exclude_id != "" {
    prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM links WHERE code = ? AND id != ?",
    )
  } else {
    prepare_stmt(self.conn, "SELECT COUNT(*) FROM links WHERE code = ?")
  }
  defer finalize_stmt(stmt)
  if exclude_id != "" {
    bind_all(stmt, [@sqlite3.Text(code), @sqlite3.Text(exclude_id)])
  } else {
    bind_all(stmt, [@sqlite3.Text(code)])
  }
  step_stmt(stmt) && col_int(stmt, 0) > 0
}

///|
fn Store::insert_history(
  self : Store,
  id : String,
  link_id : String,
  action : String,
  previous_summary : String,
  next_summary : String,
  changed_by : Int32,
  changed_by_name : String,
  changed_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO target_history (id, link_id, action, previous_summary, next_summary, changed_by, changed_by_name, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(link_id),
    @sqlite3.Text(action),
    @sqlite3.Text(previous_summary),
    @sqlite3.Text(next_summary),
    @sqlite3.Integer(changed_by.to_int64()),
    @sqlite3.Text(changed_by_name),
    @sqlite3.Text(changed_at),
  ])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::list_history(
  self : Store,
  link_id : String,
) -> Array[TargetHistoryRecord] raise @plugin_kit.ApiFail {
  let out : Array[TargetHistoryRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, link_id, action, previous_summary, next_summary, changed_by, changed_by_name, changed_at FROM target_history WHERE link_id = ? ORDER BY changed_at DESC LIMIT 50",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(link_id)])
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      link_id: col_str(stmt, 1),
      action: col_str(stmt, 2),
      previous_summary: col_str(stmt, 3),
      next_summary: col_str(stmt, 4),
      changed_by: col_int(stmt, 5),
      changed_by_name: col_str(stmt, 6),
      changed_at: col_str(stmt, 7),
    })
  }
  out
}

///|
fn Store::replace_live_items(
  self : Store,
  link_id : String,
  items : Array[LiveItemInput],
  now_iso : String,
) -> Unit raise @plugin_kit.ApiFail {
  // Preserve scan_count for existing items by id
  let old_counts : Map[String, Int32] = Map([])
  for old in self.get_live_items_for_link(link_id) {
    old_counts[old.id] = old.scan_count
  }
  let del = prepare_stmt(self.conn, "DELETE FROM live_items WHERE link_id = ?")
  defer finalize_stmt(del)
  bind_all(del, [@sqlite3.Text(link_id)])
  let _ = step_stmt(del)

  let mut has_active = false
  for it in items {
    if it.is_active && it.enabled {
      has_active = true
      break
    }
  }

  for i in 0..<items.length() {
    let it = items[i]
    let item_id = if it.id != "" {
      it.id
    } else {
      "li-\{link_id}-\{i + 1}-\{@plugin_kit.now_ms()}"
    }
    let is_active = if has_active {
      it.is_active && it.enabled
    } else {
      i == 0 && it.enabled
    }
    let scan_count = match old_counts.get(item_id) {
      Some(c) => c
      None => 0
    }
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO live_items (id, link_id, sort_order, label, subtitle, qr_image_url, target_url, cta_text, enabled, is_active, scan_count, max_scans, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_all(ins, [
      @sqlite3.Text(item_id),
      @sqlite3.Text(link_id),
      @sqlite3.Integer(i.to_int64()),
      @sqlite3.Text(it.label),
      @sqlite3.Text(it.subtitle),
      @sqlite3.Text(it.qr_image_url),
      @sqlite3.Text(it.target_url),
      @sqlite3.Text(it.cta_text),
      @sqlite3.Integer(if it.enabled { 1L } else { 0L }),
      @sqlite3.Integer(if is_active { 1L } else { 0L }),
      @sqlite3.Integer(scan_count.to_int64()),
      @sqlite3.Integer(it.max_scans.to_int64()),
      @sqlite3.Text(now_iso),
    ])
    let _ = step_stmt(ins)
    finalize_stmt(ins)
  }
}

///|
fn summarize_live_items(items : Array[LiveItem]) -> String {
  if items.length() == 0 {
    return "无落地页卡片"
  }
  let names : Array[String] = []
  for it in items {
    if it.enabled {
      names.push(if it.is_active { "★" + it.label } else { it.label })
    }
  }
  if names.length() == 0 {
    "\{items.length()} 项卡片（全部停用）"
  } else {
    "\{names.length()} 项活跃卡片: " + names.join(" / ")
  }
}

///|
pub fn Store::create_link(
  self : Store,
  id : String,
  code : String,
  payload : LinkPayload,
  user : AuthUser,
) -> ShortLinkRecord raise @plugin_kit.ApiFail {
  let norm_code = normalize_short_code(code)
  if self.code_exists(norm_code) {
    raise @plugin_kit.Conflict("CODE_EXISTS", "短码「\{norm_code}」已被占用，请更换其他短码")
  }
  let now_iso = @plugin_kit.now_iso()
  let pass_hash = hash_passcode(payload.passcode)
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO links (id, code, title, mode, routing_mode, target_url, device_rules_json, ab_variants_json, group_name, tags_json, enabled, passcode_hash, starts_at, expires_at, max_clicks, click_count, rotation_mode, rotation_cursor, announcement, qr_style_json, note, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(id),
    @sqlite3.Text(norm_code),
    @sqlite3.Text(payload.title),
    @sqlite3.Text(payload.mode),
    @sqlite3.Text(payload.routing_mode),
    @sqlite3.Text(payload.target_url),
    @sqlite3.Text(payload.device_rules.to_json().stringify()),
    @sqlite3.Text(ab_variants_to_json_str(payload.ab_variants)),
    @sqlite3.Text(payload.group_name),
    @sqlite3.Text(tags_to_json_str(payload.tags)),
    @sqlite3.Integer(if payload.enabled { 1L } else { 0L }),
    @sqlite3.Text(pass_hash),
    @sqlite3.Text(payload.starts_at),
    @sqlite3.Text(payload.expires_at),
    @sqlite3.Integer(payload.max_clicks.to_int64()),
    @sqlite3.Text(payload.rotation_mode),
    @sqlite3.Text(payload.announcement),
    @sqlite3.Text(payload.qr_style.to_json().stringify()),
    @sqlite3.Text(payload.note),
    @sqlite3.Integer(user.userid.to_int64()),
    @sqlite3.Text(user.nickname),
    @sqlite3.Text(now_iso),
    @sqlite3.Text(now_iso),
  ])
  let _ = step_stmt(stmt)

  if payload.has_live_items {
    self.replace_live_items(id, payload.live_items, now_iso)
  }

  let created = match self.get_link_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to load created link")
  }
  let next_summary = if created.mode == "live_qr" {
    summarize_live_items(created.live_items)
  } else {
    created.target_url
  }
  self.insert_history(
    "hist-\{id}-init",
    id,
    "created",
    "",
    next_summary,
    user.userid,
    user.nickname,
    now_iso,
  )
  created
}

///|
pub fn Store::update_link(
  self : Store,
  id : String,
  payload : LinkPayload,
  user : AuthUser,
  hist_id : String,
) -> ShortLinkRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_link_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
  }
  let next_code = if payload.code != "" {
    normalize_short_code(payload.code)
  } else {
    existing.code
  }
  if next_code != existing.code && self.code_exists(next_code, exclude_id=id) {
    raise @plugin_kit.Conflict("CODE_EXISTS", "短码「\{next_code}」已被占用，请更换其他短码")
  }

  let next_pass_hash = if payload.clear_passcode {
    ""
  } else if payload.passcode != "" {
    hash_passcode(payload.passcode)
  } else {
    existing.passcode_hash
  }

  let now_iso = @plugin_kit.now_iso()
  let reset_health = existing.target_url != payload.target_url
  let next_health = if reset_health { "unknown" } else { existing.health_status }
  let next_http = if reset_health { 0 } else { existing.last_http_code }
  let next_checked = if reset_health { "" } else { existing.last_checked_at }
  let next_err = if reset_health { "" } else { existing.health_error }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE links SET code=?, title=?, mode=?, routing_mode=?, target_url=?, device_rules_json=?, ab_variants_json=?, group_name=?, tags_json=?, enabled=?, passcode_hash=?, starts_at=?, expires_at=?, max_clicks=?, rotation_mode=?, announcement=?, qr_style_json=?, note=?, health_status=?, last_http_code=?, last_checked_at=?, health_error=?, updated_at=? WHERE id=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(next_code),
    @sqlite3.Text(payload.title),
    @sqlite3.Text(payload.mode),
    @sqlite3.Text(payload.routing_mode),
    @sqlite3.Text(payload.target_url),
    @sqlite3.Text(payload.device_rules.to_json().stringify()),
    @sqlite3.Text(ab_variants_to_json_str(payload.ab_variants)),
    @sqlite3.Text(payload.group_name),
    @sqlite3.Text(tags_to_json_str(payload.tags)),
    @sqlite3.Integer(if payload.enabled { 1L } else { 0L }),
    @sqlite3.Text(next_pass_hash),
    @sqlite3.Text(payload.starts_at),
    @sqlite3.Text(payload.expires_at),
    @sqlite3.Integer(payload.max_clicks.to_int64()),
    @sqlite3.Text(payload.rotation_mode),
    @sqlite3.Text(payload.announcement),
    @sqlite3.Text(payload.qr_style.to_json().stringify()),
    @sqlite3.Text(payload.note),
    @sqlite3.Text(next_health),
    @sqlite3.Integer(next_http.to_int64()),
    @sqlite3.Text(next_checked),
    @sqlite3.Text(next_err),
    @sqlite3.Text(now_iso),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)

  if payload.has_live_items {
    self.replace_live_items(id, payload.live_items, now_iso)
  }

  let updated = match self.get_link_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to load updated link")
  }

  // Record meaningful target/mode/live-items revision history
  if existing.mode != updated.mode {
    self.insert_history(
      hist_id,
      id,
      "mode_changed",
      existing.mode,
      updated.mode,
      user.userid,
      user.nickname,
      now_iso,
    )
  } else if updated.mode == "redirect" &&
    (existing.routing_mode != updated.routing_mode ||
      existing.device_rules.to_json().stringify() !=
        updated.device_rules.to_json().stringify() ||
      ab_variants_to_json_str(existing.ab_variants) !=
        ab_variants_to_json_str(updated.ab_variants)) {
    self.insert_history(
      hist_id,
      id,
      "routing_updated",
      existing.routing_mode,
      updated.routing_mode,
      user.userid,
      user.nickname,
      now_iso,
    )
  } else if updated.mode == "redirect" &&
    existing.target_url != updated.target_url {
    self.insert_history(
      hist_id,
      id,
      "target_updated",
      existing.target_url,
      updated.target_url,
      user.userid,
      user.nickname,
      now_iso,
    )
  } else if updated.mode == "live_qr" {
    let prev_sum = summarize_live_items(existing.live_items)
    let next_sum = summarize_live_items(updated.live_items)
    if prev_sum != next_sum ||
      existing.rotation_mode != updated.rotation_mode ||
      existing.announcement != updated.announcement ||
      existing.target_url != updated.target_url {
      self.insert_history(
        hist_id,
        id,
        "live_items_updated",
        prev_sum,
        next_sum,
        user.userid,
        user.nickname,
        now_iso,
      )
    }
  } else if existing.expires_at != updated.expires_at ||
    existing.starts_at != updated.starts_at ||
    existing.max_clicks != updated.max_clicks ||
    existing.passcode_hash != updated.passcode_hash {
    self.insert_history(
      hist_id,
      id,
      "policy_updated",
      "限流/有效期/口令已变更",
      "上限:\{updated.max_clicks} 口令:\{if updated.passcode_hash != "" { "已开启" } else { "关闭" }}",
      user.userid,
      user.nickname,
      now_iso,
    )
  }

  updated
}

///|
pub fn Store::toggle_link(
  self : Store,
  id : String,
  enabled : Bool,
) -> ShortLinkRecord raise @plugin_kit.ApiFail {
  let existing = match self.get_link_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
  }
  let now_iso = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE links SET enabled = ?, updated_at = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Integer(if enabled { 1L } else { 0L }),
    @sqlite3.Text(now_iso),
    @sqlite3.Text(existing.id),
  ])
  let _ = step_stmt(stmt)
  match self.get_link_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to reload toggled link")
  }
}

///|
pub fn Store::delete_link(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let existing = self.get_link_by_id(id)
  if existing is None {
    raise @plugin_kit.NotFound("未找到对应的短链或活码")
  }
  let stmt = prepare_stmt(self.conn, "DELETE FROM links WHERE id = ?")
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  let _ = step_stmt(stmt)
}

///|
pub fn Store::update_health_status(
  self : Store,
  id : String,
  status : String,
  http_code : Int32,
  checked_at : String,
  err_msg : String,
) -> ShortLinkRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE links SET health_status = ?, last_http_code = ?, last_checked_at = ?, health_error = ? WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(status),
    @sqlite3.Integer(http_code.to_int64()),
    @sqlite3.Text(checked_at),
    @sqlite3.Text(err_msg),
    @sqlite3.Text(id),
  ])
  let _ = step_stmt(stmt)
  match self.get_link_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到对应的短链或活码")
  }
}

///|
fn Store::promote_active_live_item(
  self : Store,
  link_id : String,
  next_item_id : String,
  prev_label : String,
  next_label : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE live_items SET is_active = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE link_id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(next_item_id), @sqlite3.Text(link_id)])
  let _ = step_stmt(stmt)
  if prev_label != next_label {
    let now_iso = @plugin_kit.now_iso()
    self.insert_history(
      "hist-fo-\{@plugin_kit.now_ms()}-\{next_item_id}",
      link_id,
      "auto_failover",
      prev_label,
      next_label,
      0,
      "系统自动切换",
      now_iso,
    )
  }
}

///|
/// Select active LiveItem for a live_qr link; respects per-card `max_scans` cap with seamless failover.
/// Returns `(selected_item, all_cards_full)`.
pub fn Store::select_live_item(
  self : Store,
  link : ShortLinkRecord,
  advance~ : Bool = true,
) -> (LiveItem?, Bool) raise @plugin_kit.ApiFail {
  let enabled_items : Array[LiveItem] = []
  let available_items : Array[LiveItem] = []
  for it in link.live_items {
    if it.enabled {
      enabled_items.push(it)
      if !it.is_full() {
        available_items.push(it)
      }
    }
  }
  if enabled_items.length() == 0 {
    return (None, false)
  }
  if available_items.length() == 0 {
    return (None, true)
  }

  if link.rotation_mode == "round_robin" {
    let idx = if link.rotation_cursor < 0 {
      0
    } else {
      link.rotation_cursor % available_items.length()
    }
    let chosen = available_items[idx]
    if advance {
      let next_cursor = (link.rotation_cursor + 1) % 1_000_000
      let stmt = prepare_stmt(
        self.conn,
        "UPDATE links SET rotation_cursor = ? WHERE id = ?",
      )
      defer finalize_stmt(stmt)
      bind_all(stmt, [
        @sqlite3.Integer(next_cursor.to_int64()),
        @sqlite3.Text(link.id),
      ])
      let _ = step_stmt(stmt)
    }
    return (Some(chosen), false)
  }

  // Manual mode: prefer active card if not full; otherwise failover to next available backup card
  let mut active_idx = -1
  for i in 0..<enabled_items.length() {
    if enabled_items[i].is_active {
      active_idx = i
      if !enabled_items[i].is_full() {
        return (Some(enabled_items[i]), false)
      }
      break
    }
  }

  let mut chosen = available_items[0]
  if active_idx >= 0 {
    let n = enabled_items.length()
    for step in 1..<n {
      let cand = enabled_items[(active_idx + step) % n]
      if !cand.is_full() {
        chosen = cand
        break
      }
    }
  }
  if advance {
    let prev_label = if active_idx >= 0 { enabled_items[active_idx].label } else { "" }
    self.promote_active_live_item(link.id, chosen.id, prev_label, chosen.label)
  }
  (Some(chosen), false)
}

///|
pub fn Store::record_click(
  self : Store,
  event_id : String,
  link_id : String,
  live_item_id : String,
  meta : ClickMeta,
  clicked_at_ms~ : Int64 = 0L,
  variant_id~ : String = "",
) -> Unit raise @plugin_kit.ApiFail {
  let ts = if clicked_at_ms > 0L { clicked_at_ms } else { @plugin_kit.now_ms() }
  let dt = @plugin_kit.unix_ms_to_datetime(ts)
  let date_str = @plugin_kit.format_date_utc(ts)

  let ins = prepare_stmt(
    self.conn,
    "INSERT INTO click_events (id, link_id, live_item_id, clicked_at_ms, clicked_date, clicked_hour, device_type, os_name, browser_name, referer_host, utm_source, utm_medium, utm_campaign, utm_term, utm_content, variant_id, is_bot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  defer finalize_stmt(ins)
  bind_all(ins, [
    @sqlite3.Text(event_id),
    @sqlite3.Text(link_id),
    @sqlite3.Text(live_item_id),
    @sqlite3.Integer(ts),
    @sqlite3.Text(date_str),
    @sqlite3.Integer(dt.hour.to_int64()),
    @sqlite3.Text(meta.device_type),
    @sqlite3.Text(meta.os_name),
    @sqlite3.Text(meta.browser_name),
    @sqlite3.Text(meta.referer_host),
    @sqlite3.Text(meta.utm_source),
    @sqlite3.Text(meta.utm_medium),
    @sqlite3.Text(meta.utm_campaign),
    @sqlite3.Text(meta.utm_term),
    @sqlite3.Text(meta.utm_content),
    @sqlite3.Text(variant_id),
    @sqlite3.Integer(if meta.is_bot { 1L } else { 0L }),
  ])
  let _ = step_stmt(ins)

  let upd = prepare_stmt(
    self.conn,
    "UPDATE links SET click_count = click_count + 1 WHERE id = ?",
  )
  defer finalize_stmt(upd)
  bind_all(upd, [@sqlite3.Text(link_id)])
  let _ = step_stmt(upd)

  if live_item_id != "" {
    let upd_item = prepare_stmt(
      self.conn,
      "UPDATE live_items SET scan_count = scan_count + 1 WHERE id = ?",
    )
    defer finalize_stmt(upd_item)
    bind_all(upd_item, [@sqlite3.Text(live_item_id)])
    let _ = step_stmt(upd_item)

    // Eagerly promote next available backup card if this manual active card just reached max_scans
    if self.get_link_by_id(link_id) is Some(reloaded) {
      if reloaded.mode == "live_qr" && reloaded.rotation_mode == "manual" {
        let mut cur_full_idx = -1
        let enabled_items : Array[LiveItem] = []
        for it in reloaded.live_items {
          if it.enabled {
            enabled_items.push(it)
          }
        }
        for i in 0..<enabled_items.length() {
          if enabled_items[i].id == live_item_id &&
            enabled_items[i].is_active &&
            enabled_items[i].is_full() {
            cur_full_idx = i
            break
          }
        }
        if cur_full_idx >= 0 {
          let n = enabled_items.length()
          for step in 1..<n {
            let cand = enabled_items[(cur_full_idx + step) % n]
            if !cand.is_full() {
              self.promote_active_live_item(
                link_id,
                cand.id,
                enabled_items[cur_full_idx].label,
                cand.label,
              )
              break
            }
          }
        }
      }
    }
  }
}

///|
fn Store::group_counts(
  self : Store,
  col : String,
  link_id : String,
  since_ms : Int64,
  ignore_empty~ : Bool = false,
  exclude_bots~ : Bool = false,
) -> Array[NameCount] raise @plugin_kit.ApiFail {
  let out : Array[NameCount] = []
  let where_parts : Array[String] = ["clicked_at_ms >= ?"]
  if link_id != "" {
    where_parts.push("link_id = ?")
  }
  if ignore_empty {
    where_parts.push("\{col} != ''")
  }
  if exclude_bots {
    where_parts.push("is_bot = 0")
  }
  let sql = "SELECT \{col}, COUNT(*) AS cnt FROM click_events WHERE " +
    where_parts.join(" AND ") +
    " GROUP BY \{col} ORDER BY cnt DESC LIMIT 10"
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_stmt(stmt)
  if link_id != "" {
    bind_all(stmt, [@sqlite3.Integer(since_ms), @sqlite3.Text(link_id)])
  } else {
    bind_all(stmt, [@sqlite3.Integer(since_ms)])
  }
  while step_stmt(stmt) {
    let name = col_str(stmt, 0)
    out.push({
      name: if name == "" { "Direct" } else { name },
      count: col_int(stmt, 1),
    })
  }
  out
}

///|
pub fn Store::get_analytics(
  self : Store,
  link_id~ : String = "",
  days~ : Int32 = 14,
  exclude_bots~ : Bool = false,
) -> AnalyticsPayload raise @plugin_kit.ApiFail {
  let clamped_days = if days < 1 {
    7
  } else if days > 90 {
    90
  } else {
    days
  }
  let now_ms = @plugin_kit.now_ms()
  let day_ms : Int64 = 86_400_000L
  let since_ms = now_ms - (clamped_days - 1).to_int64() * day_ms
  let today_date = @plugin_kit.format_date_utc(now_ms)
  let bot_clause = if exclude_bots { " AND is_bot = 0" } else { "" }

  // Bot clicks in period
  let bot_clicks = {
    let stmt = if link_id != "" {
      prepare_stmt(
        self.conn,
        "SELECT COUNT(*) FROM click_events WHERE link_id = ? AND clicked_at_ms >= ? AND is_bot = 1",
      )
    } else {
      prepare_stmt(
        self.conn,
        "SELECT COUNT(*) FROM click_events WHERE clicked_at_ms >= ? AND is_bot = 1",
      )
    }
    defer finalize_stmt(stmt)
    if link_id != "" {
      bind_all(stmt, [@sqlite3.Text(link_id), @sqlite3.Integer(since_ms)])
    } else {
      bind_all(stmt, [@sqlite3.Integer(since_ms)])
    }
    if step_stmt(stmt) {
      col_int(stmt, 0)
    } else {
      0
    }
  }

  // Total clicks all time
  let total_clicks = if exclude_bots {
    let stmt = if link_id != "" {
      prepare_stmt(
        self.conn,
        "SELECT COUNT(*) FROM click_events WHERE link_id = ? AND is_bot = 0",
      )
    } else {
      prepare_stmt(
        self.conn,
        "SELECT COUNT(*) FROM click_events WHERE is_bot = 0",
      )
    }
    defer finalize_stmt(stmt)
    if link_id != "" {
      bind_all(stmt, [@sqlite3.Text(link_id)])
    }
    if step_stmt(stmt) {
      col_int(stmt, 0)
    } else {
      0
    }
  } else {
    let stmt = if link_id != "" {
      prepare_stmt(self.conn, "SELECT click_count FROM links WHERE id = ?")
    } else {
      prepare_stmt(self.conn, "SELECT COALESCE(SUM(click_count), 0) FROM links")
    }
    defer finalize_stmt(stmt)
    if link_id != "" {
      bind_all(stmt, [@sqlite3.Text(link_id)])
    }
    if step_stmt(stmt) {
      col_int(stmt, 0)
    } else {
      0
    }
  }

  // Daily counts map in period
  let daily_map : Map[String, Int32] = Map([])
  let mut period_clicks : Int32 = 0
  {
    let stmt = if link_id != "" {
      prepare_stmt(
        self.conn,
        "SELECT clicked_date, COUNT(*) FROM click_events WHERE link_id = ? AND clicked_at_ms >= ?\{bot_clause} GROUP BY clicked_date",
      )
    } else {
      prepare_stmt(
        self.conn,
        "SELECT clicked_date, COUNT(*) FROM click_events WHERE clicked_at_ms >= ?\{bot_clause} GROUP BY clicked_date",
      )
    }
    defer finalize_stmt(stmt)
    if link_id != "" {
      bind_all(stmt, [@sqlite3.Text(link_id), @sqlite3.Integer(since_ms)])
    } else {
      bind_all(stmt, [@sqlite3.Integer(since_ms)])
    }
    while step_stmt(stmt) {
      let d = col_str(stmt, 0)
      let c = col_int(stmt, 1)
      daily_map[d] = c
      period_clicks = period_clicks + c
    }
  }

  let daily : Array[DailyPoint] = []
  for i in 0..<clamped_days {
    let ts = now_ms - (clamped_days - 1 - i).to_int64() * day_ms
    let d = @plugin_kit.format_date_utc(ts)
    let c = match daily_map.get(d) {
      Some(v) => v
      None => 0
    }
    daily.push({ date: d, clicks: c })
  }

  let today_clicks = match daily_map.get(today_date) {
    Some(v) => v
    None => 0
  }

  // Hourly 24h distribution
  let hourly : Array[Int32] = Array::make(24, 0)
  {
    let stmt = if link_id != "" {
      prepare_stmt(
        self.conn,
        "SELECT clicked_hour, COUNT(*) FROM click_events WHERE link_id = ? AND clicked_at_ms >= ?\{bot_clause} GROUP BY clicked_hour",
      )
    } else {
      prepare_stmt(
        self.conn,
        "SELECT clicked_hour, COUNT(*) FROM click_events WHERE clicked_at_ms >= ?\{bot_clause} GROUP BY clicked_hour",
      )
    }
    defer finalize_stmt(stmt)
    if link_id != "" {
      bind_all(stmt, [@sqlite3.Text(link_id), @sqlite3.Integer(since_ms)])
    } else {
      bind_all(stmt, [@sqlite3.Integer(since_ms)])
    }
    while step_stmt(stmt) {
      let h = col_int(stmt, 0)
      let c = col_int(stmt, 1)
      if h >= 0 && h < 24 {
        hourly[h] = c
      }
    }
  }

  let devices = self.group_counts("device_type", link_id, since_ms, exclude_bots~)
  let oses = self.group_counts("os_name", link_id, since_ms, exclude_bots~)
  let browsers = self.group_counts("browser_name", link_id, since_ms, exclude_bots~)
  let referers = self.group_counts("referer_host", link_id, since_ms, exclude_bots~)
  let utm_sources = self.group_counts(
    "utm_source",
    link_id,
    since_ms,
    ignore_empty=true,
    exclude_bots~,
  )
  let utm_campaigns = self.group_counts(
    "utm_campaign",
    link_id,
    since_ms,
    ignore_empty=true,
    exclude_bots~,
  )

  // A/B Variant breakdown for single link analytics
  let variants : Array[VariantStat] = []
  if link_id != "" {
    let counts_map : Map[String, Int32] = Map([])
    let mut total_var_clicks : Int32 = 0
    {
      let stmt = prepare_stmt(
        self.conn,
        "SELECT variant_id, COUNT(*) FROM click_events WHERE link_id = ? AND clicked_at_ms >= ? AND variant_id != ''\{bot_clause} GROUP BY variant_id",
      )
      defer finalize_stmt(stmt)
      bind_all(stmt, [@sqlite3.Text(link_id), @sqlite3.Integer(since_ms)])
      while step_stmt(stmt) {
        let vid = col_str(stmt, 0)
        let cnt = col_int(stmt, 1)
        counts_map[vid] = cnt
        total_var_clicks += cnt
      }
    }
    let seen : Array[String] = []
    if self.get_link_by_id(link_id) is Some(link) {
      for v in link.ab_variants {
        let c = match counts_map.get(v.id) {
          Some(n) => n
          None => 0
        }
        let pct = if total_var_clicks > 0 {
          (c * 100 + total_var_clicks / 2) / total_var_clicks
        } else {
          0
        }
        variants.push({
          variant_id: v.id,
          label: v.label,
          weight: v.weight,
          clicks: c,
          percentage: pct,
        })
        seen.push(v.id)
      }
    }
    counts_map.each(fn(vid, cnt) {
      if !seen.contains(vid) {
        let pct = if total_var_clicks > 0 {
          (cnt * 100 + total_var_clicks / 2) / total_var_clicks
        } else {
          0
        }
        variants.push({
          variant_id: vid,
          label: vid,
          weight: 0,
          clicks: cnt,
          percentage: pct,
        })
      }
    })
  }

  let top_links : Array[TopLinkStat] = []
  if link_id == "" {
    let stmt = if exclude_bots {
      prepare_stmt(
        self.conn,
        "SELECT l.id, l.code, l.title, l.mode, COUNT(c.id) AS cnt FROM links l LEFT JOIN click_events c ON c.link_id = l.id AND c.is_bot = 0 GROUP BY l.id ORDER BY cnt DESC LIMIT 8",
      )
    } else {
      prepare_stmt(
        self.conn,
        "SELECT id, code, title, mode, click_count FROM links ORDER BY click_count DESC LIMIT 8",
      )
    }
    defer finalize_stmt(stmt)
    while step_stmt(stmt) {
      top_links.push({
        id: col_str(stmt, 0),
        code: col_str(stmt, 1),
        title: col_str(stmt, 2),
        mode: col_str(stmt, 3),
        clicks: col_int(stmt, 4),
      })
    }
  }

  {
    total_clicks,
    period_clicks,
    today_clicks,
    bot_clicks,
    exclude_bots,
    daily,
    hourly,
    devices,
    oses,
    browsers,
    referers,
    utm_sources,
    utm_campaigns,
    variants,
    top_links,
  }
}

///|
pub fn Store::export_clicks_csv(
  self : Store,
  link_id~ : String = "",
  exclude_bots~ : Bool = false,
) -> String raise @plugin_kit.ApiFail {
  let sb = StringBuilder()
  // UTF-8 BOM for Excel compatibility
  sb.write_string("\u{FEFF}")
  sb.write_string(
    "Timestamp,Code,Title,Device,OS,Browser,Referer,UTM Source,UTM Medium,UTM Campaign,UTM Term,UTM Content,Variant,IsBot\r\n",
  )
  let where_parts : Array[String] = []
  if link_id != "" {
    where_parts.push("c.link_id = ?")
  }
  if exclude_bots {
    where_parts.push("c.is_bot = 0")
  }
  let where_sql = if where_parts.length() > 0 {
    " WHERE " + where_parts.join(" AND ")
  } else {
    ""
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT c.clicked_at_ms, l.code, l.title, c.device_type, c.os_name, c.browser_name, c.referer_host, c.utm_source, c.utm_medium, c.utm_campaign, c.utm_term, c.utm_content, c.variant_id, c.is_bot FROM click_events c JOIN links l ON l.id = c.link_id\{where_sql} ORDER BY c.clicked_at_ms DESC LIMIT 5000",
  )
  defer finalize_stmt(stmt)
  if link_id != "" {
    bind_all(stmt, [@sqlite3.Text(link_id)])
  }
  while step_stmt(stmt) {
    let ts_iso = @plugin_kit.format_iso_ms(col_int64(stmt, 0))
    let cols = [
      ts_iso,
      col_str(stmt, 1),
      col_str(stmt, 2),
      col_str(stmt, 3),
      col_str(stmt, 4),
      col_str(stmt, 5),
      col_str(stmt, 6),
      col_str(stmt, 7),
      col_str(stmt, 8),
      col_str(stmt, 9),
      col_str(stmt, 10),
      col_str(stmt, 11),
      col_str(stmt, 12),
      if col_int(stmt, 13) != 0 { "true" } else { "false" },
    ]
    let escaped = cols.map(fn(v) { @plugin_kit.csv_escape(v) })
    sb.write_string(escaped.join(","))
    sb.write_string("\r\n")
  }
  sb.to_string()
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_links() > 0 {
    return
  }
  let now_ms = @plugin_kit.now_ms()
  let day_ms : Int64 = 86_400_000L
  let hour_ms : Int64 = 3_600_000L
  let created_iso = @plugin_kit.format_iso_ms(now_ms - 14L * day_ms)
  let updated_iso = @plugin_kit.format_iso_ms(now_ms - 2L * hour_ms)
  let future_30d = @plugin_kit.format_iso_ms(now_ms + 30L * day_ms)
  let past_3d = @plugin_kit.format_iso_ms(now_ms - 3L * day_ms)

  let seed_user : AuthUser = {
    userid: 1,
    nickname: "运营管理员",
    email: "ops@example.com",
    userimg: "",
    is_admin: true,
    token: "",
  }

  // 1. Marketing Launch Short Link (302 Redirect)
  let _ = self.create_link(
    "sl-seed-1",
    "launch-2026",
    {
      title: "2026 春季新品发布会官网",
      code: "launch-2026",
      mode: "redirect",
      routing_mode: "direct",
      target_url: "https://example.com/launch-2026?utm_source=wechat&utm_medium=poster&utm_campaign=spring_launch",
      device_rules: DeviceRules::default(),
      ab_variants: [],
      group_name: "市场推广",
      tags: ["发布会", "UTM", "海报"],
      enabled: true,
      passcode: "",
      clear_passcode: false,
      starts_at: "",
      expires_at: "",
      max_clicks: 0,
      rotation_mode: "manual",
      announcement: "",
      qr_style: {
        foreground: "#1F2329",
        background: "#FFFFFF",
        dot_style: "rounded",
        ec_level: "M",
        label_text: "扫码预约新品发布会",
      },
      note: "户外易拉宝及公众号推文共用短链",
      live_items: [],
      has_live_items: false,
    },
    seed_user,
  )

  // 2. Dynamic Live QR: Multi Customer Service Round-Robin with per-card caps
  let _ = self.create_link(
    "sl-seed-2",
    "vip-support",
    {
      title: "企业客户专属顾问活码",
      code: "vip-support",
      mode: "live_qr",
      routing_mode: "direct",
      target_url: "https://example.com/support",
      device_rules: DeviceRules::default(),
      ab_variants: [],
      group_name: "客户服务",
      tags: ["客服活码", "轮询分配"],
      enabled: true,
      passcode: "",
      clear_passcode: false,
      starts_at: "",
      expires_at: "",
      max_clicks: 0,
      rotation_mode: "round_robin",
      announcement: "长按识别下方顾问二维码，工作日 09:00–21:00 极速响应产品演示与部署咨询。",
      qr_style: {
        foreground: "#1FA97C",
        background: "#FFFFFF",
        dot_style: "dots",
        ec_level: "H",
        label_text: "专属企业顾问",
      },
      note: "三名售前顾问自动轮询分流，满额自动切至未满额备用码",
      live_items: [
        {
          id: "li-seed-2-a",
          label: "华东区顾问 · 林晓明",
          subtitle: "专注企业协作与部署规划 · 在线响应",
          qr_image_url: "/apps/shortlinks/api/public/sample-qr/advisor-east",
          target_url: "https://example.com/book-demo?region=east",
          cta_text: "在线预约产品演示",
          enabled: true,
          is_active: true,
          max_scans: 50,
        },
        {
          id: "li-seed-2-b",
          label: "华南区顾问 · 陈思语",
          subtitle: "专注渠道生态与定制集成 · 在线响应",
          qr_image_url: "/apps/shortlinks/api/public/sample-qr/advisor-south",
          target_url: "https://example.com/book-demo?region=south",
          cta_text: "获取行业解决方案",
          enabled: true,
          is_active: false,
          max_scans: 50,
        },
        {
          id: "li-seed-2-c",
          label: "华北区顾问 · 周致远",
          subtitle: "专注大客户迁移与安全合规 · 在线响应",
          qr_image_url: "/apps/shortlinks/api/public/sample-qr/advisor-north",
          target_url: "https://example.com/book-demo?region=north",
          cta_text: "预约架构师 1v1",
          enabled: true,
          is_active: false,
          max_scans: 0,
        },
      ],
      has_live_items: true,
    },
    seed_user,
  )

  self.insert_history(
    "hist-seed-2-upd",
    "sl-seed-2",
    "live_items_updated",
    "2 项活跃卡片: ★华东区顾问 · 林晓明 / 华南区顾问 · 陈思语",
    "3 项活跃卡片: ★华东区顾问 · 林晓明 / 华南区顾问 · 陈思语 / 华北区顾问 · 周致远",
    1,
    "运营管理员",
    updated_iso,
  )

  // 3. Passcode-protected Partner Deck (passcode: 2026)
  let _ = self.create_link(
    "sl-seed-3",
    "partner-deck",
    {
      title: "渠道伙伴政策与报价白皮书",
      code: "partner-deck",
      mode: "redirect",
      routing_mode: "direct",
      target_url: "https://example.com/partner-deck-2026?utm_source=partner&utm_medium=email&utm_campaign=channel_q2",
      device_rules: DeviceRules::default(),
      ab_variants: [],
      group_name: "商务合作",
      tags: ["口令保护", "渠道资料"],
      enabled: true,
      passcode: "2026",
      clear_passcode: false,
      starts_at: "",
      expires_at: future_30d,
      max_clicks: 0,
      rotation_mode: "manual",
      announcement: "请输入合作邀约口令查看最新版渠道白皮书（演示口令：2026）",
      qr_style: QrStyle::default(),
      note: "对外口令 2026，季度更新 PDF 落地地址",
      live_items: [],
      has_live_items: false,
    },
    seed_user,
  )

  // 4. Dynamic Live QR: Offline Event Manual Switch
  let _ = self.create_link(
    "sl-seed-4",
    "event-checkin",
    {
      title: "生态大会现场签到与资料包活码",
      code: "event-checkin",
      mode: "live_qr",
      routing_mode: "direct",
      target_url: "https://example.com/summit-2026",
      device_rules: DeviceRules::default(),
      ab_variants: [],
      group_name: "线下活动",
      tags: ["大会", "现场签到"],
      enabled: true,
      passcode: "",
      clear_passcode: false,
      starts_at: "",
      expires_at: "",
      max_clicks: 0,
      rotation_mode: "manual",
      announcement: "欢迎参加 2026 数字协作峰会！上午场请扫码签到，下午 14:00 自动切换至演讲资料下载。",
      qr_style: {
        foreground: "#1C6BD5",
        background: "#FFFFFF",
        dot_style: "rounded",
        ec_level: "Q",
        label_text: "大会签到 / 领资料",
      },
      note: "会场大屏与胸牌同一二维码，按议程手动热切卡片",
      live_items: [
        {
          id: "li-seed-4-a",
          label: "上午场 · 嘉宾极速签到通道",
          subtitle: "凭签到凭证前往 B 厅领取峰会礼袋",
          qr_image_url: "/apps/shortlinks/api/public/sample-qr/event-checkin",
          target_url: "https://example.com/summit-2026/checkin",
          cta_text: "立即完成签到",
          enabled: true,
          is_active: true,
          max_scans: 200,
        },
        {
          id: "li-seed-4-b",
          label: "会后 · 主题演讲 PPT 合集下载",
          subtitle: "含 12 场主论坛与分论坛完整讲义",
          qr_image_url: "/apps/shortlinks/api/public/sample-qr/event-slides",
          target_url: "https://example.com/summit-2026/slides",
          cta_text: "下载大会资料包",
          enabled: true,
          is_active: false,
          max_scans: 0,
        },
      ],
      has_live_items: true,
    },
    seed_user,
  )

  // 5. Max-clicks Limited Flash Promo
  let _ = self.create_link(
    "sl-seed-5",
    "flash-promo",
    {
      title: "新客限时体验券领取通道",
      code: "flash-promo",
      mode: "redirect",
      routing_mode: "direct",
      target_url: "https://example.com/promo-pack?utm_source=xiaohongshu&utm_medium=kol&utm_campaign=summer_trial",
      device_rules: DeviceRules::default(),
      ab_variants: [],
      group_name: "促销活动",
      tags: ["限量", "拉新"],
      enabled: true,
      passcode: "",
      clear_passcode: false,
      starts_at: "",
      expires_at: future_30d,
      max_clicks: 500,
      rotation_mode: "manual",
      announcement: "",
      qr_style: QrStyle::default(),
      note: "限量 500 次访问，达上限后自动展示结束提示",
      live_items: [],
      has_live_items: false,
    },
    seed_user,
  )

  // 6. Expired Archive Link
  let _ = self.create_link(
    "sl-seed-6",
    "winter-archive",
    {
      title: "年终大促专题页（已归档）",
      code: "winter-archive",
      mode: "redirect",
      routing_mode: "direct",
      target_url: "https://example.com/winter-2025",
      device_rules: DeviceRules::default(),
      ab_variants: [],
      group_name: "历史归档",
      tags: ["已过期"],
      enabled: false,
      passcode: "",
      clear_passcode: false,
      starts_at: "",
      expires_at: past_3d,
      max_clicks: 0,
      rotation_mode: "manual",
      announcement: "",
      qr_style: QrStyle::default(),
      note: "历史活动归档留存数据",
      live_items: [],
      has_live_items: false,
    },
    seed_user,
  )

  // Backdate created_at so lists look realistic
  let upd_ts = prepare_stmt(
    self.conn,
    "UPDATE links SET created_at = ? WHERE id LIKE 'sl-seed-%'",
  )
  bind_all(upd_ts, [@sqlite3.Text(created_iso)])
  let _ = step_stmt(upd_ts)
  finalize_stmt(upd_ts)

  // Seed realistic anonymized click analytics across last 14 days
  let devices = ["Mobile", "Mobile", "Mobile", "Desktop", "Desktop", "Tablet"]
  let oses = ["iOS", "Android", "macOS", "Windows", "iOS", "Android"]
  let browsers = ["WeChat", "Chrome", "Safari", "WeChat", "Edge", "Chrome"]
  let referers = [
    "Direct", "mp.weixin.qq.com", "example.com", "xiaohongshu.com", "Direct", "bing.com",
  ]
  let link_ids = [
    "sl-seed-1", "sl-seed-2", "sl-seed-2", "sl-seed-4", "sl-seed-5", "sl-seed-3",
    "sl-seed-1", "sl-seed-2",
  ]
  let utm_sources = [
    "wechat", "poster", "partner", "xiaohongshu", "newsletter", "",
  ]
  let utm_mediums = ["social", "qr", "email", "kol", "cpc", ""]
  let utm_campaigns = [
    "spring_launch", "vip_qr", "channel_q2", "summer_trial", "summit_2026", "",
  ]
  let hours = [9, 10, 11, 14, 15, 16, 17, 19, 20, 21, 13, 18]

  for idx in 0..<132 {
    let day_offset = (idx * 5 + idx / 11) % 14
    let hour = hours[(idx * 3 + idx / 7) % hours.length()]
    let ts = now_ms -
      day_offset.to_int64() * day_ms -
      ((23 - hour) % 24).to_int64() * hour_ms +
      (idx % 55).to_int64() * 60_000L
    let lid = link_ids[idx % link_ids.length()]
    let item_id = if lid == "sl-seed-2" {
      if idx % 3 == 0 {
        "li-seed-2-a"
      } else if idx % 3 == 1 {
        "li-seed-2-b"
      } else {
        "li-seed-2-c"
      }
    } else if lid == "sl-seed-4" {
      "li-seed-4-a"
    } else {
      ""
    }
    self.record_click(
      "ck-seed-\{idx + 1}",
      lid,
      item_id,
      {
        device_type: devices[idx % devices.length()],
        os_name: oses[idx % oses.length()],
        browser_name: browsers[idx % browsers.length()],
        referer_host: referers[idx % referers.length()],
        utm_source: utm_sources[idx % utm_sources.length()],
        utm_medium: utm_mediums[idx % utm_mediums.length()],
        utm_campaign: utm_campaigns[idx % utm_campaigns.length()],
        utm_term: "",
        utm_content: "",
        is_bot: idx % 17 == 0,
      },
      clicked_at_ms=ts,
    )
  }
}

///|
/// Idempotently seed 2 smart-routing demo links (Device Routing + A/B Split) on fresh or upgraded DBs.
fn Store::seed_r2_demos_if_needed(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.get_meta("seed_r2_demos_v1") == "1" {
    return
  }
  let now_ms = @plugin_kit.now_ms()
  let day_ms : Int64 = 86_400_000L
  let hour_ms : Int64 = 3_600_000L
  let future_5d = @plugin_kit.format_iso_ms(now_ms + 5L * day_ms)

  let seed_user : AuthUser = {
    userid: 1,
    nickname: "运营管理员",
    email: "ops@example.com",
    userimg: "",
    is_admin: true,
    token: "",
  }

  if !self.code_exists("app-download") {
    let _ = self.create_link(
      "sl-seed-device",
      "app-download",
      {
        title: "移动端应用智能分流下载页",
        code: "app-download",
        mode: "redirect",
        routing_mode: "device",
        target_url: "https://example.com/download",
        device_rules: {
          ios: "https://apps.apple.com/app/id000000000",
          android: "https://play.google.com/store/apps/details?id=com.example.app",
          desktop: "https://example.com/download/desktop",
        },
        ab_variants: [],
        group_name: "产品分发",
        tags: ["设备分流", "客户端"],
        enabled: true,
        passcode: "",
        clear_passcode: false,
        starts_at: "",
        expires_at: "",
        max_clicks: 0,
        rotation_mode: "manual",
        announcement: "",
        qr_style: {
          foreground: "#1C6BD5",
          background: "#FFFFFF",
          dot_style: "rounded",
          ec_level: "M",
          label_text: "扫码自动识别设备下载",
        },
        note: "iOS 跳转应用商店、Android 跳转安卓安装包、桌面端直达官网下载页",
        live_items: [],
        has_live_items: false,
      },
      seed_user,
    )
  }

  if !self.code_exists("ab-landing") {
    let _ = self.create_link(
      "sl-seed-ab",
      "ab-landing",
      {
        title: "官网注册落地页 A/B 转化测试",
        code: "ab-landing",
        mode: "redirect",
        routing_mode: "ab_split",
        target_url: "https://example.com/signup-a",
        device_rules: DeviceRules::default(),
        ab_variants: [
          {
            id: "var-a",
            label: "版本 A（主推方案）",
            target_url: "https://example.com/signup-a",
            weight: 70,
          },
          {
            id: "var-b",
            label: "版本 B（极简表单）",
            target_url: "https://example.com/signup-b",
            weight: 30,
          },
        ],
        group_name: "增长实验",
        tags: ["A/B 测试", "转化率"],
        enabled: true,
        passcode: "",
        clear_passcode: false,
        starts_at: "",
        expires_at: future_5d,
        max_clicks: 0,
        rotation_mode: "manual",
        announcement: "",
        qr_style: QrStyle::default(),
        note: "70/30 权重分流测试不同注册转化路径，5 天后自动结束",
        live_items: [],
        has_live_items: false,
      },
      seed_user,
    )
    // Seed 24 clicks split across var-a (17) and var-b (7), including 2 bot clicks
    for i in 0..<24 {
      let vid = if i % 10 < 7 { "var-a" } else { "var-b" }
      let ts = now_ms - (i % 7).to_int64() * day_ms - (i % 10).to_int64() * hour_ms
      self.record_click(
        "ck-seed-ab-\{i + 1}",
        "sl-seed-ab",
        "",
        {
          device_type: if i % 2 == 0 { "Desktop" } else { "Mobile" },
          os_name: if i % 3 == 0 { "macOS" } else if i % 3 == 1 { "iOS" } else { "Android" },
          browser_name: if i % 2 == 0 { "Chrome" } else { "Safari" },
          referer_host: if i % 2 == 0 { "example.com" } else { "Direct" },
          utm_source: "ab_campaign",
          utm_medium: "web",
          utm_campaign: "signup_exp",
          utm_term: "",
          utm_content: vid,
          is_bot: i == 3 || i == 15,
        },
        clicked_at_ms=ts,
        variant_id=vid,
      )
    }
  }

  self.set_meta("seed_r2_demos_v1", "1")
}
