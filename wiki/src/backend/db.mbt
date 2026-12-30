///|
/// SQLite WAL persistence + FTS5 / Inverted-Index full-text search layer for DooTask Wiki.
pub struct Store {
  conn : @sqlite3.Connection
  mut fts5_enabled : Bool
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
  let store : Store = { conn, fts5_enabled: false }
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
pub fn Store::is_fts5_enabled(self : Store) -> Bool {
  self.fts5_enabled
}

///|
pub fn Store::search_engine(self : Store) -> String {
  if self.fts5_enabled {
    "sqlite-fts5"
  } else {
    "sqlite-inverted-index"
  }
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
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  errdefer (exec_sql(self.conn, "ROLLBACK") catch { _ => () })
  body()
  exec_sql(self.conn, "COMMIT")
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS wiki_spaces (
    #|  id TEXT PRIMARY KEY,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  icon TEXT NOT NULL DEFAULT 'book-open',
    #|  access_scope TEXT NOT NULL DEFAULT 'all_write',
    #|  allowed_user_ids TEXT NOT NULL DEFAULT '[]',
    #|  allowed_dept_ids TEXT NOT NULL DEFAULT '[]',
    #|  is_public INTEGER NOT NULL DEFAULT 0,
    #|  public_title TEXT NOT NULL DEFAULT '',
    #|  public_subtitle TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS wiki_docs (
    #|  id TEXT PRIMARY KEY,
    #|  space_id TEXT NOT NULL REFERENCES wiki_spaces(id) ON DELETE CASCADE,
    #|  parent_id TEXT,
    #|  slug TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  content_md TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  is_pinned INTEGER NOT NULL DEFAULT 0,
    #|  require_ack INTEGER NOT NULL DEFAULT 0,
    #|  review_cycle_days INTEGER NOT NULL DEFAULT 0,
    #|  review_due_at TEXT NOT NULL DEFAULT '',
    #|  owner_user_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  updated_by INTEGER NOT NULL DEFAULT 0,
    #|  updated_by_name TEXT NOT NULL DEFAULT '',
    #|  version_num INTEGER NOT NULL DEFAULT 1,
    #|  view_count INTEGER NOT NULL DEFAULT 0,
    #|  published_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  UNIQUE(space_id, slug)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_wiki_docs_space_parent_sort
    #|  ON wiki_docs(space_id, parent_id, sort_order);
    #|CREATE INDEX IF NOT EXISTS idx_wiki_docs_space_status
    #|  ON wiki_docs(space_id, status);
    #|CREATE TABLE IF NOT EXISTS wiki_doc_versions (
    #|  id TEXT PRIMARY KEY,
    #|  doc_id TEXT NOT NULL REFERENCES wiki_docs(id) ON DELETE CASCADE,
    #|  version_num INTEGER NOT NULL,
    #|  title TEXT NOT NULL,
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  content_md TEXT NOT NULL DEFAULT '',
    #|  change_note TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'published',
    #|  author_id INTEGER NOT NULL DEFAULT 0,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_wiki_versions_doc_num
    #|  ON wiki_doc_versions(doc_id, version_num DESC);
    #|CREATE TABLE IF NOT EXISTS wiki_doc_acks (
    #|  doc_id TEXT NOT NULL REFERENCES wiki_docs(id) ON DELETE CASCADE,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  user_avatar TEXT NOT NULL DEFAULT '',
    #|  acked_version INTEGER NOT NULL DEFAULT 1,
    #|  acked_at TEXT NOT NULL,
    #|  PRIMARY KEY (doc_id, user_id)
    #|);
    #|CREATE TABLE IF NOT EXISTS wiki_doc_comments (
    #|  id TEXT PRIMARY KEY,
    #|  doc_id TEXT NOT NULL REFERENCES wiki_docs(id) ON DELETE CASCADE,
    #|  user_id INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  user_avatar TEXT NOT NULL DEFAULT '',
    #|  content TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_wiki_comments_doc
    #|  ON wiki_doc_comments(doc_id, created_at ASC);
    #|CREATE TABLE IF NOT EXISTS wiki_doc_feedback (
    #|  id TEXT PRIMARY KEY,
    #|  space_id TEXT NOT NULL REFERENCES wiki_spaces(id) ON DELETE CASCADE,
    #|  doc_id TEXT NOT NULL REFERENCES wiki_docs(id) ON DELETE CASCADE,
    #|  helpful INTEGER NOT NULL,
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  visitor_hash TEXT NOT NULL DEFAULT '',
    #|  resolved INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_wiki_feedback_space
    #|  ON wiki_doc_feedback(space_id, created_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_wiki_feedback_doc
    #|  ON wiki_doc_feedback(doc_id, helpful);
    #|CREATE TABLE IF NOT EXISTS wiki_attachments (
    #|  id TEXT PRIMARY KEY,
    #|  space_id TEXT NOT NULL DEFAULT '',
    #|  doc_id TEXT NOT NULL DEFAULT '',
    #|  filename TEXT NOT NULL,
    #|  storage_name TEXT NOT NULL,
    #|  mime TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL DEFAULT 0,
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  is_public INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS wiki_search_index (
    #|  doc_id TEXT PRIMARY KEY REFERENCES wiki_docs(id) ON DELETE CASCADE,
    #|  space_id TEXT NOT NULL,
    #|  title_norm TEXT NOT NULL,
    #|  summary_norm TEXT NOT NULL,
    #|  body_norm TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS wiki_search_tokens (
    #|  token TEXT NOT NULL,
    #|  doc_id TEXT NOT NULL REFERENCES wiki_docs(id) ON DELETE CASCADE,
    #|  space_id TEXT NOT NULL,
    #|  weight REAL NOT NULL DEFAULT 1.0,
    #|  PRIMARY KEY (token, doc_id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_wiki_search_tokens_lookup
    #|  ON wiki_search_tokens(token, space_id);
  exec_sql(self.conn, schema)

  // Probe SQLite FTS5 availability dynamically
  let fts_sql =
    #|CREATE VIRTUAL TABLE IF NOT EXISTS wiki_docs_fts USING fts5(
    #|  doc_id UNINDEXED,
    #|  space_id UNINDEXED,
    #|  title,
    #|  summary,
    #|  body_text,
    #|  tokenize='unicode61'
    #|);
  let ok = try {
    exec_sql(self.conn, fts_sql)
    true
  } catch {
    _ => false
  }
  self.fts5_enabled = ok
}

///|
fn col_str(stmt : @sqlite3.Statement, idx : Int32) -> String {
  stmt.column(index=idx) catch { _ => "" }
}

///|
fn col_int(stmt : @sqlite3.Statement, idx : Int32) -> Int32 {
  let v : Int64 = stmt.column(index=idx) catch { _ => 0L }
  v.to_int()
}

///|
fn col_bool(stmt : @sqlite3.Statement, idx : Int32) -> Bool {
  col_int(stmt, idx) != 0
}

///|
fn col_opt_str(stmt : @sqlite3.Statement, idx : Int32) -> String? {
  let v : @sqlite3.Value = stmt.column(index=idx) catch { _ => Null }
  match v {
    Text(s) if s != "" => Some(s)
    _ => None
  }
}

///|
fn bind_opt_str(
  stmt : @sqlite3.Statement,
  idx : Int32,
  val : String?,
) -> Unit raise @plugin_kit.ApiFail {
  match val {
    Some(s) if s != "" =>
      stmt.bind(index=idx, s) catch {
        e => raise @plugin_kit.Internal("bind str: \{@debug.to_string(e)}")
      }
    _ =>
      stmt.bind(index=idx, @sqlite3.Value::Null) catch {
        e => raise @plugin_kit.Internal("bind null: \{@debug.to_string(e)}")
      }
  }
}

///|
/// Re-index a single document in FTS5 (when enabled) and inverted token index.
pub fn Store::index_doc(
  self : Store,
  doc_id : String,
  space_id : String,
  title : String,
  summary : String,
  content_md : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let body_plain = markdown_to_plain_text(content_md)
  let title_norm = title.to_lower()
  let summary_norm = summary.to_lower()
  let body_norm = body_plain.to_lower()

  // 1. Update normalized index
  let up = self.conn.prepare(
    "INSERT OR REPLACE INTO wiki_search_index (doc_id, space_id, title_norm, summary_norm, body_norm, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
  ) catch {
    e => raise @plugin_kit.Internal("index_doc norm prepare: \{@debug.to_string(e)}")
  }
  defer (up.finalize() catch { _ => () })
  up.bind(index=1, doc_id) catch { _ => () }
  up.bind(index=2, space_id) catch { _ => () }
  up.bind(index=3, title_norm) catch { _ => () }
  up.bind(index=4, summary_norm) catch { _ => () }
  up.bind(index=5, body_norm) catch { _ => () }
  up.bind(index=6, updated_at) catch { _ => () }
  let _ = up.step() catch {
    e => raise @plugin_kit.Internal("index_doc norm step: \{@debug.to_string(e)}")
  }

  // 2. Update inverted token table (weighted by title=5.0, summary=2.5, body=1.0)
  let del_tok = self.conn.prepare("DELETE FROM wiki_search_tokens WHERE doc_id = ?1") catch {
    e => raise @plugin_kit.Internal("del tokens prepare: \{@debug.to_string(e)}")
  }
  defer (del_tok.finalize() catch { _ => () })
  del_tok.bind(index=1, doc_id) catch { _ => () }
  let _ = del_tok.step() catch { _ => false }

  let weights : Map[String, Double] = Map([])
  for tok in tokenize_search_text(title) {
    weights[tok] = weights.get(tok).unwrap_or(0.0) + 5.0
  }
  for tok in tokenize_search_text(summary) {
    weights[tok] = weights.get(tok).unwrap_or(0.0) + 2.5
  }
  for tok in tokenize_search_text(body_plain) {
    weights[tok] = weights.get(tok).unwrap_or(0.0) + 1.0
  }

  if !weights.is_empty() {
    let ins = self.conn.prepare(
      "INSERT OR REPLACE INTO wiki_search_tokens (token, doc_id, space_id, weight) VALUES (?1, ?2, ?3, ?4)",
    ) catch {
      e => raise @plugin_kit.Internal("ins token prepare: \{@debug.to_string(e)}")
    }
    defer (ins.finalize() catch { _ => () })
    for tok, w in weights {
      ins.reset() catch { _ => () }
      ins.bind(index=1, tok) catch { _ => () }
      ins.bind(index=2, doc_id) catch { _ => () }
      ins.bind(index=3, space_id) catch { _ => () }
      ins.bind(index=4, w) catch { _ => () }
      let _ = ins.step() catch { _ => false }
    }
  }

  // 3. Update FTS5 virtual table if enabled
  if self.fts5_enabled {
    let del_fts = self.conn.prepare("DELETE FROM wiki_docs_fts WHERE doc_id = ?1") catch {
      _ => return
    }
    defer (del_fts.finalize() catch { _ => () })
    del_fts.bind(index=1, doc_id) catch { _ => () }
    let _ = del_fts.step() catch { _ => false }

    let ins_fts = self.conn.prepare(
      "INSERT INTO wiki_docs_fts (doc_id, space_id, title, summary, body_text) VALUES (?1, ?2, ?3, ?4, ?5)",
    ) catch {
      _ => return
    }
    defer (ins_fts.finalize() catch { _ => () })
    ins_fts.bind(index=1, doc_id) catch { _ => () }
    ins_fts.bind(index=2, space_id) catch { _ => () }
    ins_fts.bind(index=3, title) catch { _ => () }
    ins_fts.bind(index=4, summary) catch { _ => () }
    ins_fts.bind(index=5, body_plain) catch { _ => () }
    let _ = ins_fts.step() catch { _ => false }
  }
}

///|
fn Store::delete_doc_from_fts(self : Store, doc_id : String) -> Unit {
  if !self.fts5_enabled {
    return
  }
  let del = self.conn.prepare("DELETE FROM wiki_docs_fts WHERE doc_id = ?1") catch {
    _ => return
  }
  defer (del.finalize() catch { _ => () })
  del.bind(index=1, doc_id) catch { _ => () }
  let _ = del.step() catch { _ => false }
}

///|
pub fn Store::count_spaces(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM wiki_spaces") catch {
    e => raise @plugin_kit.Internal("count_spaces: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::read_space_row(
  stmt : @sqlite3.Statement,
) -> WikiSpace {
  {
    id: col_str(stmt, 0),
    slug: col_str(stmt, 1),
    name: col_str(stmt, 2),
    description: col_str(stmt, 3),
    icon: col_str(stmt, 4),
    access_scope: col_str(stmt, 5),
    allowed_user_ids: parse_int_array_json(col_str(stmt, 6)),
    allowed_dept_ids: parse_int_array_json(col_str(stmt, 7)),
    is_public: col_bool(stmt, 8),
    public_title: col_str(stmt, 9),
    public_subtitle: col_str(stmt, 10),
    created_by: col_int(stmt, 11),
    created_by_name: col_str(stmt, 12),
    created_at: col_str(stmt, 13),
    updated_at: col_str(stmt, 14),
    doc_count: col_int(stmt, 15),
    published_count: col_int(stmt, 16),
    stale_count: col_int(stmt, 17),
  }
}

///|
fn space_select_sql() -> String {
  "SELECT s.id, s.slug, s.name, s.description, s.icon, s.access_scope, " +
  "s.allowed_user_ids, s.allowed_dept_ids, s.is_public, s.public_title, " +
  "s.public_subtitle, s.created_by, s.created_by_name, s.created_at, s.updated_at, " +
  "(SELECT COUNT(*) FROM wiki_docs d WHERE d.space_id = s.id), " +
  "(SELECT COUNT(*) FROM wiki_docs d WHERE d.space_id = s.id AND d.status = 'published'), " +
  "(SELECT COUNT(*) FROM wiki_docs d WHERE d.space_id = s.id AND (d.status = 'needs_review' OR (d.status = 'published' AND d.review_due_at != '' AND substr(d.review_due_at, 1, 10) < ?1))) " +
  "FROM wiki_spaces s "
}

///|
pub fn Store::list_spaces(
  self : Store,
  today_ymd : String,
) -> Array[WikiSpace] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    space_select_sql() + "ORDER BY s.is_public DESC, s.created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_spaces prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, today_ymd) catch { _ => () }
  let out : Array[WikiSpace] = []
  while (stmt.step() catch {
          e => raise @plugin_kit.Internal("list_spaces step: \{@debug.to_string(e)}")
        }) {
    out.push(Store::read_space_row(stmt))
  }
  out
}

///|
pub fn Store::get_space_by_id(
  self : Store,
  id : String,
  today_ymd : String,
) -> WikiSpace? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(space_select_sql() + "WHERE s.id = ?2") catch {
    e => raise @plugin_kit.Internal("get_space_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, today_ymd) catch { _ => () }
  stmt.bind(index=2, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(Store::read_space_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_space_by_slug(
  self : Store,
  slug : String,
  today_ymd : String,
) -> WikiSpace? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(space_select_sql() + "WHERE s.slug = ?2") catch {
    e => raise @plugin_kit.Internal("get_space_by_slug: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, today_ymd) catch { _ => () }
  stmt.bind(index=2, slug) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(Store::read_space_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_space(
  self : Store,
  name : String,
  slug_raw : String,
  description : String,
  icon : String,
  access_scope : String,
  allowed_user_ids : Array[Int32],
  allowed_dept_ids : Array[Int32],
  is_public : Bool,
  public_title : String,
  public_subtitle : String,
  user : AuthUser,
) -> WikiSpace raise @plugin_kit.ApiFail {
  let clean_name = name.trim().to_owned()
  if clean_name == "" {
    raise @plugin_kit.BadRequest("INVALID_NAME", "知识空间名称不能为空")
  }
  let today_ymd = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let base_slug = normalize_slug(
    if slug_raw.trim().to_owned() != "" { slug_raw } else { clean_name },
    fallback="space",
  )
  if self.get_space_by_slug(base_slug, today_ymd) is Some(_) {
    raise @plugin_kit.Conflict("SLUG_EXISTS", "空间 URL 标识 '\{base_slug}' 已被占用")
  }
  let id = "spc_" + self.random_hex_sync(6)
  let now_iso = @plugin_kit.now_iso()
  let scope = normalize_access_scope(access_scope)
  let clean_icon = if icon.trim().to_owned() == "" { "book-open" } else { icon.trim().to_owned() }

  let stmt = self.conn.prepare(
    "INSERT INTO wiki_spaces (id, slug, name, description, icon, access_scope, allowed_user_ids, allowed_dept_ids, is_public, public_title, public_subtitle, created_by, created_by_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
  ) catch {
    e => raise @plugin_kit.Internal("create_space prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, base_slug) catch { _ => () }
  stmt.bind(index=3, clean_name) catch { _ => () }
  stmt.bind(index=4, description.trim().to_owned()) catch { _ => () }
  stmt.bind(index=5, clean_icon) catch { _ => () }
  stmt.bind(index=6, scope) catch { _ => () }
  stmt.bind(index=7, int_array_to_json_str(allowed_user_ids)) catch { _ => () }
  stmt.bind(index=8, int_array_to_json_str(allowed_dept_ids)) catch { _ => () }
  stmt.bind(index=9, if is_public { 1 } else { 0 }) catch { _ => () }
  stmt.bind(index=10, public_title.trim().to_owned()) catch { _ => () }
  stmt.bind(index=11, public_subtitle.trim().to_owned()) catch { _ => () }
  stmt.bind(index=12, user.userid) catch { _ => () }
  stmt.bind(index=13, user.nickname) catch { _ => () }
  stmt.bind(index=14, now_iso) catch { _ => () }
  stmt.bind(index=15, now_iso) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_space step: \{@debug.to_string(e)}")
  }
  match self.get_space_by_id(id, today_ymd) {
    Some(s) => s
    None => raise @plugin_kit.Internal("Created space could not be loaded")
  }
}

///|
pub fn Store::update_space(
  self : Store,
  id : String,
  body : Map[String, Json],
) -> WikiSpace raise @plugin_kit.ApiFail {
  let today_ymd = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let existing = match self.get_space_by_id(id, today_ymd) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("知识空间不存在")
  }
  let name = match json_opt_str(body, "name") {
    Some(n) if n.trim().to_owned() != "" => n.trim().to_owned()
    _ => existing.name
  }
  let slug = match json_opt_str(body, "slug") {
    Some(s) if s.trim().to_owned() != "" => {
      let ns = normalize_slug(s, fallback=existing.slug)
      if ns != existing.slug {
        if self.get_space_by_slug(ns, today_ymd) is Some(_) {
          raise @plugin_kit.Conflict("SLUG_EXISTS", "空间 URL 标识 '\{ns}' 已被占用")
        }
      }
      ns
    }
    _ => existing.slug
  }
  let description = match json_opt_str(body, "description") {
    Some(d) => d.trim().to_owned()
    None => existing.description
  }
  let icon = match json_opt_str(body, "icon") {
    Some(ic) if ic.trim().to_owned() != "" => ic.trim().to_owned()
    _ => existing.icon
  }
  let access_scope = match json_opt_str(body, "accessScope") {
    Some(sc) => normalize_access_scope(sc)
    None => existing.access_scope
  }
  let allowed_user_ids = if body.contains("allowedUserIds") {
    json_int_array(body, "allowedUserIds")
  } else {
    existing.allowed_user_ids
  }
  let allowed_dept_ids = if body.contains("allowedDeptIds") {
    json_int_array(body, "allowedDeptIds")
  } else {
    existing.allowed_dept_ids
  }
  let is_public = if body.contains("isPublic") {
    json_bool(body, "isPublic", existing.is_public)
  } else {
    existing.is_public
  }
  let public_title = match json_opt_str(body, "publicTitle") {
    Some(t) => t.trim().to_owned()
    None => existing.public_title
  }
  let public_subtitle = match json_opt_str(body, "publicSubtitle") {
    Some(t) => t.trim().to_owned()
    None => existing.public_subtitle
  }
  let now_iso = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE wiki_spaces SET slug=?1, name=?2, description=?3, icon=?4, access_scope=?5, allowed_user_ids=?6, allowed_dept_ids=?7, is_public=?8, public_title=?9, public_subtitle=?10, updated_at=?11 WHERE id=?12",
  ) catch {
    e => raise @plugin_kit.Internal("update_space prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, slug) catch { _ => () }
  stmt.bind(index=2, name) catch { _ => () }
  stmt.bind(index=3, description) catch { _ => () }
  stmt.bind(index=4, icon) catch { _ => () }
  stmt.bind(index=5, access_scope) catch { _ => () }
  stmt.bind(index=6, int_array_to_json_str(allowed_user_ids)) catch { _ => () }
  stmt.bind(index=7, int_array_to_json_str(allowed_dept_ids)) catch { _ => () }
  stmt.bind(index=8, if is_public { 1 } else { 0 }) catch { _ => () }
  stmt.bind(index=9, public_title) catch { _ => () }
  stmt.bind(index=10, public_subtitle) catch { _ => () }
  stmt.bind(index=11, now_iso) catch { _ => () }
  stmt.bind(index=12, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_space step: \{@debug.to_string(e)}")
  }
  match self.get_space_by_id(id, today_ymd) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("知识空间不存在")
  }
}

///|
pub fn Store::delete_space(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  // Clean up FTS entries for docs in this space
  if self.fts5_enabled {
    let stmt_fts = self.conn.prepare("DELETE FROM wiki_docs_fts WHERE space_id = ?1") catch {
      _ => return false
    }
    defer (stmt_fts.finalize() catch { _ => () })
    stmt_fts.bind(index=1, id) catch { _ => () }
    let _ = stmt_fts.step() catch { _ => false }
  }
  let stmt = self.conn.prepare("DELETE FROM wiki_spaces WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_space prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_space step: \{@debug.to_string(e)}")
  }
  (self.conn.changes() catch { _ => 0L }) > 0L
}

///|
fn Store::read_doc_row(stmt : @sqlite3.Statement) -> WikiDoc {
  {
    id: col_str(stmt, 0),
    space_id: col_str(stmt, 1),
    parent_id: col_opt_str(stmt, 2),
    slug: col_str(stmt, 3),
    title: col_str(stmt, 4),
    summary: col_str(stmt, 5),
    content_md: col_str(stmt, 6),
    status: col_str(stmt, 7),
    sort_order: col_int(stmt, 8),
    is_pinned: col_bool(stmt, 9),
    require_ack: col_bool(stmt, 10),
    review_cycle_days: col_int(stmt, 11),
    review_due_at: col_str(stmt, 12),
    owner_user_id: col_int(stmt, 13),
    owner_name: col_str(stmt, 14),
    updated_by: col_int(stmt, 15),
    updated_by_name: col_str(stmt, 16),
    version_num: col_int(stmt, 17),
    view_count: col_int(stmt, 18),
    published_at: col_str(stmt, 19),
    created_at: col_str(stmt, 20),
    updated_at: col_str(stmt, 21),
  }
}

///|
fn doc_select_cols() -> String {
  "SELECT id, space_id, parent_id, slug, title, summary, content_md, status, sort_order, is_pinned, require_ack, review_cycle_days, review_due_at, owner_user_id, owner_name, updated_by, updated_by_name, version_num, view_count, published_at, created_at, updated_at FROM wiki_docs "
}

///|
pub fn Store::list_space_docs(
  self : Store,
  space_id : String,
  published_only~ : Bool = false,
) -> Array[WikiDoc] raise @plugin_kit.ApiFail {
  let sql = if published_only {
    doc_select_cols() +
    "WHERE space_id = ?1 AND status = 'published' ORDER BY sort_order ASC, created_at ASC"
  } else {
    doc_select_cols() +
    "WHERE space_id = ?1 ORDER BY sort_order ASC, created_at ASC"
  }
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_space_docs: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, space_id) catch { _ => () }
  let out : Array[WikiDoc] = []
  while (stmt.step() catch {
          e => raise @plugin_kit.Internal("list_space_docs step: \{@debug.to_string(e)}")
        }) {
    out.push(Store::read_doc_row(stmt))
  }
  out
}

///|
pub fn Store::get_doc_by_id(
  self : Store,
  doc_id : String,
) -> WikiDoc? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(doc_select_cols() + "WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("get_doc_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, doc_id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(Store::read_doc_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_doc_by_slug(
  self : Store,
  space_id : String,
  slug : String,
) -> WikiDoc? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    doc_select_cols() + "WHERE space_id = ?1 AND slug = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("get_doc_by_slug: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, space_id) catch { _ => () }
  stmt.bind(index=2, slug) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(Store::read_doc_row(stmt))
  } else {
    None
  }
}

///|
fn Store::next_sort_order(
  self : Store,
  space_id : String,
  parent_id : String?,
) -> Int32 {
  let sql = match parent_id {
    Some(pid) if pid != "" =>
      "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM wiki_docs WHERE space_id = ?1 AND parent_id = ?2"
    _ =>
      "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM wiki_docs WHERE space_id = ?1 AND parent_id IS NULL"
  }
  let stmt = self.conn.prepare(sql) catch { _ => return 0 }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, space_id) catch { _ => () }
  if parent_id is Some(pid) && pid != "" {
    stmt.bind(index=2, pid) catch { _ => () }
  }
  if (stmt.step() catch { _ => false }) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::ensure_unique_doc_slug(
  self : Store,
  space_id : String,
  desired : String,
  exclude_doc_id~ : String = "",
) -> String raise @plugin_kit.ApiFail {
  let base = normalize_slug(desired, fallback="doc")
  let mut candidate = base
  let mut attempt = 1
  while true {
    match self.get_doc_by_slug(space_id, candidate) {
      Some(d) if d.id != exclude_doc_id => {
        attempt += 1
        candidate = "\{base}-\{attempt}"
      }
      _ => return candidate
    }
  }
  base
}

///|
fn Store::insert_version_snapshot(
  self : Store,
  doc_id : String,
  version_num : Int32,
  title : String,
  summary : String,
  content_md : String,
  change_note : String,
  status : String,
  author_id : Int32,
  author_name : String,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let vid = "ver_" + self.random_hex_sync(6)
  let stmt = self.conn.prepare(
    "INSERT INTO wiki_doc_versions (id, doc_id, version_num, title, summary, content_md, change_note, status, author_id, author_name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_version prepare: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, vid) catch { _ => () }
  stmt.bind(index=2, doc_id) catch { _ => () }
  stmt.bind(index=3, version_num) catch { _ => () }
  stmt.bind(index=4, title) catch { _ => () }
  stmt.bind(index=5, summary) catch { _ => () }
  stmt.bind(index=6, content_md) catch { _ => () }
  stmt.bind(index=7, change_note) catch { _ => () }
  stmt.bind(index=8, status) catch { _ => () }
  stmt.bind(index=9, author_id) catch { _ => () }
  stmt.bind(index=10, author_name) catch { _ => () }
  stmt.bind(index=11, created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_version step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::create_doc(
  self : Store,
  space_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> WikiDoc raise @plugin_kit.ApiFail {
  let title = json_str(body, "title", "").trim().to_owned()
  if title == "" {
    raise @plugin_kit.BadRequest("INVALID_TITLE", "文档标题不能为空")
  }
  let parent_id : String? = match json_opt_str(body, "parentId") {
    Some(pid) if pid.trim().to_owned() != "" => {
      let clean_pid = pid.trim().to_owned()
      match self.get_doc_by_id(clean_pid) {
        Some(p) if p.space_id == space_id => Some(clean_pid)
        _ => raise @plugin_kit.BadRequest("INVALID_PARENT", "指定的父文档不存在或不在当前空间")
      }
    }
    _ => None
  }
  let id = "doc_" + self.random_hex_sync(6)
  let raw_slug = json_str(body, "slug", "").trim().to_owned()
  let slug = self.ensure_unique_doc_slug(
    space_id,
    if raw_slug != "" { raw_slug } else { title },
    exclude_doc_id="",
  )
  let summary = json_str(body, "summary", "").trim().to_owned()
  let content_md = sanitize_markdown(json_str(body, "contentMd", ""))
  let status = normalize_doc_status(json_str(body, "status", "draft"))
  let require_ack = json_bool(body, "requireAck", false)
  let is_pinned = json_bool(body, "isPinned", false)
  let review_cycle_days = {
    let d = json_int(body, "reviewCycleDays", 0)
    if d < 0 { 0 } else { d }
  }
  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let raw_due = json_str(body, "reviewDueAt", "").trim().to_owned()
  let review_due_at = if raw_due != "" {
    raw_due
  } else if review_cycle_days > 0 {
    add_days_to_utc_date(now_ms, review_cycle_days)
  } else {
    ""
  }
  let owner_user_id = {
    let oid = json_int(body, "ownerUserId", 0)
    if oid > 0 { oid } else { user.userid }
  }
  let owner_name = {
    let on = json_str(body, "ownerName", "").trim().to_owned()
    if on != "" { on } else { user.nickname }
  }
  let change_note = {
    let cn = json_str(body, "changeNote", "").trim().to_owned()
    if cn != "" { cn } else { "初始创建" }
  }
  let sort_order = self.next_sort_order(space_id, parent_id)
  let published_at = if status == "published" { now_iso } else { "" }

  self.with_immediate_tx(() => {
    let stmt = self.conn.prepare(
      "INSERT INTO wiki_docs (id, space_id, parent_id, slug, title, summary, content_md, status, sort_order, is_pinned, require_ack, review_cycle_days, review_due_at, owner_user_id, owner_name, updated_by, updated_by_name, version_num, view_count, published_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, 1, 0, ?18, ?19, ?20)",
    ) catch {
      e => raise @plugin_kit.Internal("create_doc prepare: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, id) catch { _ => () }
    stmt.bind(index=2, space_id) catch { _ => () }
    bind_opt_str(stmt, 3, parent_id)
    stmt.bind(index=4, slug) catch { _ => () }
    stmt.bind(index=5, title) catch { _ => () }
    stmt.bind(index=6, summary) catch { _ => () }
    stmt.bind(index=7, content_md) catch { _ => () }
    stmt.bind(index=8, status) catch { _ => () }
    stmt.bind(index=9, sort_order) catch { _ => () }
    stmt.bind(index=10, if is_pinned { 1 } else { 0 }) catch { _ => () }
    stmt.bind(index=11, if require_ack { 1 } else { 0 }) catch { _ => () }
    stmt.bind(index=12, review_cycle_days) catch { _ => () }
    stmt.bind(index=13, review_due_at) catch { _ => () }
    stmt.bind(index=14, owner_user_id) catch { _ => () }
    stmt.bind(index=15, owner_name) catch { _ => () }
    stmt.bind(index=16, user.userid) catch { _ => () }
    stmt.bind(index=17, user.nickname) catch { _ => () }
    stmt.bind(index=18, published_at) catch { _ => () }
    stmt.bind(index=19, now_iso) catch { _ => () }
    stmt.bind(index=20, now_iso) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("create_doc step: \{@debug.to_string(e)}")
    }

    self.insert_version_snapshot(
      id, 1, title, summary, content_md, change_note, status, user.userid, user.nickname,
      now_iso,
    )
    self.index_doc(id, space_id, title, summary, content_md, now_iso)
  })

  match self.get_doc_by_id(id) {
    Some(d) => d
    None => raise @plugin_kit.Internal("Created doc could not be loaded")
  }
}

///|
/// Prevent reparenting a document under itself or any of its descendants.
fn Store::would_create_cycle(
  self : Store,
  doc_id : String,
  target_parent_id : String?,
) -> Bool raise @plugin_kit.ApiFail {
  let mut cursor = target_parent_id
  let mut depth = 0
  while depth < 64 {
    match cursor {
      None => return false
      Some(pid) if pid == "" => return false
      Some(pid) => {
        if pid == doc_id {
          return true
        }
        match self.get_doc_by_id(pid) {
          Some(parent_doc) => cursor = parent_doc.parent_id
          None => return false
        }
      }
    }
    depth += 1
  }
  true
}

///|
pub fn Store::update_doc(
  self : Store,
  doc_id : String,
  body : Map[String, Json],
  user : AuthUser,
) -> WikiDoc raise @plugin_kit.ApiFail {
  let existing = match self.get_doc_by_id(doc_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("文档不存在")
  }
  let title = match json_opt_str(body, "title") {
    Some(t) if t.trim().to_owned() != "" => t.trim().to_owned()
    _ => existing.title
  }
  let slug = match json_opt_str(body, "slug") {
    Some(s) if s.trim().to_owned() != "" =>
      self.ensure_unique_doc_slug(existing.space_id, s, exclude_doc_id=doc_id)
    _ => existing.slug
  }
  let summary = match json_opt_str(body, "summary") {
    Some(s) => s.trim().to_owned()
    None => existing.summary
  }
  let content_md = match json_opt_str(body, "contentMd") {
    Some(c) => sanitize_markdown(c)
    None => existing.content_md
  }
  let status = match json_opt_str(body, "status") {
    Some(st) => normalize_doc_status(st)
    None => existing.status
  }
  let parent_id : String? = if body.contains("parentId") {
    match body.get("parentId") {
      Some(Null) | Some(String("")) => None
      Some(String(pid)) => {
        let clean = pid.trim().to_owned()
        if clean == "" {
          None
        } else {
          match self.get_doc_by_id(clean) {
            Some(p) if p.space_id == existing.space_id => {
              if self.would_create_cycle(doc_id, Some(clean)) {
                raise @plugin_kit.BadRequest("CYCLE_DETECTED", "不能将文档移动到自身或子文档下")
              }
              Some(clean)
            }
            _ => raise @plugin_kit.BadRequest("INVALID_PARENT", "目标父文档不存在")
          }
        }
      }
      _ => existing.parent_id
    }
  } else {
    existing.parent_id
  }
  let sort_order = if body.contains("sortOrder") {
    json_int(body, "sortOrder", existing.sort_order)
  } else {
    existing.sort_order
  }
  let is_pinned = if body.contains("isPinned") {
    json_bool(body, "isPinned", existing.is_pinned)
  } else {
    existing.is_pinned
  }
  let require_ack = if body.contains("requireAck") {
    json_bool(body, "requireAck", existing.require_ack)
  } else {
    existing.require_ack
  }
  let review_cycle_days = if body.contains("reviewCycleDays") {
    let d = json_int(body, "reviewCycleDays", existing.review_cycle_days)
    if d < 0 { 0 } else { d }
  } else {
    existing.review_cycle_days
  }
  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let review_due_at = if body.contains("reviewDueAt") {
    json_str(body, "reviewDueAt", "").trim().to_owned()
  } else if body.contains("reviewCycleDays") && review_cycle_days > 0 && existing.review_due_at == "" {
    add_days_to_utc_date(now_ms, review_cycle_days)
  } else {
    existing.review_due_at
  }
  let owner_user_id = if body.contains("ownerUserId") {
    let oid = json_int(body, "ownerUserId", existing.owner_user_id)
    if oid > 0 { oid } else { existing.owner_user_id }
  } else {
    existing.owner_user_id
  }
  let owner_name = match json_opt_str(body, "ownerName") {
    Some(on) if on.trim().to_owned() != "" => on.trim().to_owned()
    _ => existing.owner_name
  }
  let published_at = if status == "published" && existing.published_at == "" {
    now_iso
  } else {
    existing.published_at
  }

  let content_changed = title != existing.title ||
    summary != existing.summary ||
    content_md != existing.content_md ||
    status != existing.status
  let force_snapshot = json_bool(body, "createVersion", false)
  let should_snapshot = content_changed || force_snapshot
  let next_ver = if should_snapshot {
    existing.version_num + 1
  } else {
    existing.version_num
  }
  let change_note = {
    let cn = json_str(body, "changeNote", "").trim().to_owned()
    if cn != "" {
      cn
    } else if status == "published" && existing.status != "published" {
      "发布文档"
    } else {
      "更新文档内容"
    }
  }

  self.with_immediate_tx(() => {
    let stmt = self.conn.prepare(
      "UPDATE wiki_docs SET parent_id=?1, slug=?2, title=?3, summary=?4, content_md=?5, status=?6, sort_order=?7, is_pinned=?8, require_ack=?9, review_cycle_days=?10, review_due_at=?11, owner_user_id=?12, owner_name=?13, updated_by=?14, updated_by_name=?15, version_num=?16, published_at=?17, updated_at=?18 WHERE id=?19",
    ) catch {
      e => raise @plugin_kit.Internal("update_doc prepare: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    bind_opt_str(stmt, 1, parent_id)
    stmt.bind(index=2, slug) catch { _ => () }
    stmt.bind(index=3, title) catch { _ => () }
    stmt.bind(index=4, summary) catch { _ => () }
    stmt.bind(index=5, content_md) catch { _ => () }
    stmt.bind(index=6, status) catch { _ => () }
    stmt.bind(index=7, sort_order) catch { _ => () }
    stmt.bind(index=8, if is_pinned { 1 } else { 0 }) catch { _ => () }
    stmt.bind(index=9, if require_ack { 1 } else { 0 }) catch { _ => () }
    stmt.bind(index=10, review_cycle_days) catch { _ => () }
    stmt.bind(index=11, review_due_at) catch { _ => () }
    stmt.bind(index=12, owner_user_id) catch { _ => () }
    stmt.bind(index=13, owner_name) catch { _ => () }
    stmt.bind(index=14, user.userid) catch { _ => () }
    stmt.bind(index=15, user.nickname) catch { _ => () }
    stmt.bind(index=16, next_ver) catch { _ => () }
    stmt.bind(index=17, published_at) catch { _ => () }
    stmt.bind(index=18, now_iso) catch { _ => () }
    stmt.bind(index=19, doc_id) catch { _ => () }
    let _ = stmt.step() catch {
      e => raise @plugin_kit.Internal("update_doc step: \{@debug.to_string(e)}")
    }

    if should_snapshot {
      self.insert_version_snapshot(
        doc_id, next_ver, title, summary, content_md, change_note, status, user.userid,
        user.nickname, now_iso,
      )
    }
    self.index_doc(doc_id, existing.space_id, title, summary, content_md, now_iso)
  })

  match self.get_doc_by_id(doc_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("文档不存在")
  }
}

///|
/// Move document up/down among siblings or reparent to a new parent_id.
pub fn Store::move_doc(
  self : Store,
  doc_id : String,
  direction : String,
  new_parent_id : String?,
  has_parent_change : Bool,
) -> Unit raise @plugin_kit.ApiFail {
  let doc = match self.get_doc_by_id(doc_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("文档不存在")
  }
  self.with_immediate_tx(() => {
    let target_parent = if has_parent_change {
      if new_parent_id is Some(pid) && pid != "" {
        match self.get_doc_by_id(pid) {
          Some(p) if p.space_id == doc.space_id => ()
          _ => raise @plugin_kit.BadRequest("INVALID_PARENT", "目标父文档不存在")
        }
        if self.would_create_cycle(doc_id, Some(pid)) {
          raise @plugin_kit.BadRequest("CYCLE_DETECTED", "不能将文档移动到自身或子文档下")
        }
      }
      let next_order = self.next_sort_order(doc.space_id, new_parent_id)
      let up = self.conn.prepare(
        "UPDATE wiki_docs SET parent_id=?1, sort_order=?2 WHERE id=?3",
      ) catch {
        e => raise @plugin_kit.Internal("move reparent: \{@debug.to_string(e)}")
      }
      defer (up.finalize() catch { _ => () })
      bind_opt_str(up, 1, new_parent_id)
      up.bind(index=2, next_order) catch { _ => () }
      up.bind(index=3, doc_id) catch { _ => () }
      let _ = up.step() catch { _ => false }
      new_parent_id
    } else {
      doc.parent_id
    }

    if direction == "up" || direction == "down" {
      let sql = match target_parent {
        Some(pid) if pid != "" =>
          "SELECT id FROM wiki_docs WHERE space_id = ?1 AND parent_id = ?2 ORDER BY sort_order ASC, created_at ASC"
        _ =>
          "SELECT id FROM wiki_docs WHERE space_id = ?1 AND parent_id IS NULL ORDER BY sort_order ASC, created_at ASC"
      }
      let stmt = self.conn.prepare(sql) catch {
        e => raise @plugin_kit.Internal("move siblings: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, doc.space_id) catch { _ => () }
      if target_parent is Some(pid) && pid != "" {
        stmt.bind(index=2, pid) catch { _ => () }
      }
      let siblings : Array[String] = []
      while (stmt.step() catch { _ => false }) {
        siblings.push(col_str(stmt, 0))
      }
      let mut idx = -1
      for i, sid in siblings {
        if sid == doc_id {
          idx = i
          break
        }
      }
      if idx >= 0 {
        let swap_idx = if direction == "up" { idx - 1 } else { idx + 1 }
        if swap_idx >= 0 && swap_idx < siblings.length() {
          let tmp = siblings[idx]
          siblings[idx] = siblings[swap_idx]
          siblings[swap_idx] = tmp
        }
        let upd = self.conn.prepare(
          "UPDATE wiki_docs SET sort_order = ?1 WHERE id = ?2",
        ) catch {
          e => raise @plugin_kit.Internal("reorder: \{@debug.to_string(e)}")
        }
        defer (upd.finalize() catch { _ => () })
        for i, sid in siblings {
          upd.reset() catch { _ => () }
          upd.bind(index=1, i) catch { _ => () }
          upd.bind(index=2, sid) catch { _ => () }
          let _ = upd.step() catch { _ => false }
        }
      }
    }
  })
}

///|
/// Delete a document and promote its direct children to the deleted document's parent.
pub fn Store::delete_doc(
  self : Store,
  doc_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let doc = match self.get_doc_by_id(doc_id) {
    Some(d) => d
    None => return false
  }
  self.with_immediate_tx(() => {
    let promote = self.conn.prepare(
      "UPDATE wiki_docs SET parent_id = ?1 WHERE parent_id = ?2",
    ) catch {
      e => raise @plugin_kit.Internal("promote children: \{@debug.to_string(e)}")
    }
    defer (promote.finalize() catch { _ => () })
    bind_opt_str(promote, 1, doc.parent_id)
    promote.bind(index=2, doc_id) catch { _ => () }
    let _ = promote.step() catch { _ => false }

    self.delete_doc_from_fts(doc_id)

    let del = self.conn.prepare("DELETE FROM wiki_docs WHERE id = ?1") catch {
      e => raise @plugin_kit.Internal("delete_doc: \{@debug.to_string(e)}")
    }
    defer (del.finalize() catch { _ => () })
    del.bind(index=1, doc_id) catch { _ => () }
    let _ = del.step() catch {
      e => raise @plugin_kit.Internal("delete_doc step: \{@debug.to_string(e)}")
    }
  })
  true
}

///|
pub fn Store::increment_doc_view(self : Store, doc_id : String) -> Unit {
  let stmt = self.conn.prepare(
    "UPDATE wiki_docs SET view_count = view_count + 1 WHERE id = ?1",
  ) catch {
    _ => return
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, doc_id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
/// Confirm freshness review: sets status to published and advances review_due_at.
pub fn Store::confirm_doc_review(
  self : Store,
  doc_id : String,
  user : AuthUser,
) -> WikiDoc raise @plugin_kit.ApiFail {
  let doc = match self.get_doc_by_id(doc_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("文档不存在")
  }
  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let cycle = if doc.review_cycle_days > 0 { doc.review_cycle_days } else { 90 }
  let next_due = add_days_to_utc_date(now_ms, cycle)
  let next_ver = doc.version_num + 1
  let published_at = if doc.published_at == "" { now_iso } else { doc.published_at }

  self.with_immediate_tx(() => {
    let stmt = self.conn.prepare(
      "UPDATE wiki_docs SET status='published', review_cycle_days=?1, review_due_at=?2, updated_by=?3, updated_by_name=?4, version_num=?5, published_at=?6, updated_at=?7 WHERE id=?8",
    ) catch {
      e => raise @plugin_kit.Internal("confirm_review: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, cycle) catch { _ => () }
    stmt.bind(index=2, next_due) catch { _ => () }
    stmt.bind(index=3, user.userid) catch { _ => () }
    stmt.bind(index=4, user.nickname) catch { _ => () }
    stmt.bind(index=5, next_ver) catch { _ => () }
    stmt.bind(index=6, published_at) catch { _ => () }
    stmt.bind(index=7, now_iso) catch { _ => () }
    stmt.bind(index=8, doc_id) catch { _ => () }
    let _ = stmt.step() catch { _ => false }

    self.insert_version_snapshot(
      doc_id, next_ver, doc.title, doc.summary, doc.content_md, "保鲜期复核确认（顺延至 \{next_due}）",
      "published", user.userid, user.nickname, now_iso,
    )
  })
  match self.get_doc_by_id(doc_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("文档不存在")
  }
}

///|
pub fn Store::list_doc_versions(
  self : Store,
  doc_id : String,
) -> Array[DocVersion] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, doc_id, version_num, title, summary, content_md, change_note, status, author_id, author_name, created_at FROM wiki_doc_versions WHERE doc_id = ?1 ORDER BY version_num DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_doc_versions: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, doc_id) catch { _ => () }
  let out : Array[DocVersion] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      doc_id: col_str(stmt, 1),
      version_num: col_int(stmt, 2),
      title: col_str(stmt, 3),
      summary: col_str(stmt, 4),
      content_md: col_str(stmt, 5),
      change_note: col_str(stmt, 6),
      status: col_str(stmt, 7),
      author_id: col_int(stmt, 8),
      author_name: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
    })
  }
  out
}

///|
pub fn Store::get_doc_version(
  self : Store,
  doc_id : String,
  version_id : String,
) -> DocVersion? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, doc_id, version_num, title, summary, content_md, change_note, status, author_id, author_name, created_at FROM wiki_doc_versions WHERE id = ?1 AND doc_id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("get_doc_version: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, version_id) catch { _ => () }
  stmt.bind(index=2, doc_id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      doc_id: col_str(stmt, 1),
      version_num: col_int(stmt, 2),
      title: col_str(stmt, 3),
      summary: col_str(stmt, 4),
      content_md: col_str(stmt, 5),
      change_note: col_str(stmt, 6),
      status: col_str(stmt, 7),
      author_id: col_int(stmt, 8),
      author_name: col_str(stmt, 9),
      created_at: col_str(stmt, 10),
    })
  } else {
    None
  }
}

///|
pub fn Store::rollback_doc_version(
  self : Store,
  doc_id : String,
  version_id : String,
  user : AuthUser,
) -> WikiDoc raise @plugin_kit.ApiFail {
  let doc = match self.get_doc_by_id(doc_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("文档不存在")
  }
  let target = match self.get_doc_version(doc_id, version_id) {
    Some(v) => v
    None => raise @plugin_kit.NotFound("历史版本不存在")
  }
  let now_iso = @plugin_kit.now_iso()
  let next_ver = doc.version_num + 1
  let note = "回滚至 v\{target.version_num}"

  self.with_immediate_tx(() => {
    let stmt = self.conn.prepare(
      "UPDATE wiki_docs SET title=?1, summary=?2, content_md=?3, updated_by=?4, updated_by_name=?5, version_num=?6, updated_at=?7 WHERE id=?8",
    ) catch {
      e => raise @plugin_kit.Internal("rollback prepare: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, target.title) catch { _ => () }
    stmt.bind(index=2, target.summary) catch { _ => () }
    stmt.bind(index=3, target.content_md) catch { _ => () }
    stmt.bind(index=4, user.userid) catch { _ => () }
    stmt.bind(index=5, user.nickname) catch { _ => () }
    stmt.bind(index=6, next_ver) catch { _ => () }
    stmt.bind(index=7, now_iso) catch { _ => () }
    stmt.bind(index=8, doc_id) catch { _ => () }
    let _ = stmt.step() catch { _ => false }

    self.insert_version_snapshot(
      doc_id, next_ver, target.title, target.summary, target.content_md, note,
      doc.status, user.userid, user.nickname, now_iso,
    )
    self.index_doc(
      doc_id, doc.space_id, target.title, target.summary, target.content_md, now_iso,
    )
  })
  match self.get_doc_by_id(doc_id) {
    Some(d) => d
    None => raise @plugin_kit.NotFound("文档不存在")
  }
}

///|
pub fn Store::ack_doc(
  self : Store,
  doc_id : String,
  version_num : Int32,
  user : AuthUser,
) -> DocAck raise @plugin_kit.ApiFail {
  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT OR REPLACE INTO wiki_doc_acks (doc_id, user_id, user_name, user_avatar, acked_version, acked_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
  ) catch {
    e => raise @plugin_kit.Internal("ack_doc: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, doc_id) catch { _ => () }
  stmt.bind(index=2, user.userid) catch { _ => () }
  stmt.bind(index=3, user.nickname) catch { _ => () }
  stmt.bind(index=4, user.avatar) catch { _ => () }
  stmt.bind(index=5, version_num) catch { _ => () }
  stmt.bind(index=6, now_iso) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  {
    doc_id,
    user_id: user.userid,
    user_name: user.nickname,
    user_avatar: user.avatar,
    acked_version: version_num,
    acked_at: now_iso,
  }
}

///|
pub fn Store::list_doc_acks(
  self : Store,
  doc_id : String,
) -> Array[DocAck] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT doc_id, user_id, user_name, user_avatar, acked_version, acked_at FROM wiki_doc_acks WHERE doc_id = ?1 ORDER BY acked_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_doc_acks: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, doc_id) catch { _ => () }
  let out : Array[DocAck] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      doc_id: col_str(stmt, 0),
      user_id: col_int(stmt, 1),
      user_name: col_str(stmt, 2),
      user_avatar: col_str(stmt, 3),
      acked_version: col_int(stmt, 4),
      acked_at: col_str(stmt, 5),
    })
  }
  out
}

///|
pub fn Store::list_doc_comments(
  self : Store,
  doc_id : String,
) -> Array[DocComment] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, doc_id, user_id, user_name, user_avatar, content, created_at FROM wiki_doc_comments WHERE doc_id = ?1 ORDER BY created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_doc_comments: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, doc_id) catch { _ => () }
  let out : Array[DocComment] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      doc_id: col_str(stmt, 1),
      user_id: col_int(stmt, 2),
      user_name: col_str(stmt, 3),
      user_avatar: col_str(stmt, 4),
      content: col_str(stmt, 5),
      created_at: col_str(stmt, 6),
    })
  }
  out
}

///|
pub fn Store::create_doc_comment(
  self : Store,
  doc_id : String,
  content : String,
  user : AuthUser,
) -> DocComment raise @plugin_kit.ApiFail {
  let clean = content.trim().to_owned()
  if clean == "" {
    raise @plugin_kit.BadRequest("EMPTY_COMMENT", "评论内容不能为空")
  }
  let id = "cmt_" + self.random_hex_sync(6)
  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT INTO wiki_doc_comments (id, doc_id, user_id, user_name, user_avatar, content, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
  ) catch {
    e => raise @plugin_kit.Internal("create_comment: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, doc_id) catch { _ => () }
  stmt.bind(index=3, user.userid) catch { _ => () }
  stmt.bind(index=4, user.nickname) catch { _ => () }
  stmt.bind(index=5, user.avatar) catch { _ => () }
  stmt.bind(index=6, clean) catch { _ => () }
  stmt.bind(index=7, now_iso) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  {
    id,
    doc_id,
    user_id: user.userid,
    user_name: user.nickname,
    user_avatar: user.avatar,
    content: clean,
    created_at: now_iso,
  }
}

///|
pub fn Store::delete_doc_comment(
  self : Store,
  doc_id : String,
  comment_id : String,
  user : AuthUser,
) -> Bool raise @plugin_kit.ApiFail {
  let check = self.conn.prepare(
    "SELECT user_id FROM wiki_doc_comments WHERE id = ?1 AND doc_id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("check comment: \{@debug.to_string(e)}")
  }
  defer (check.finalize() catch { _ => () })
  check.bind(index=1, comment_id) catch { _ => () }
  check.bind(index=2, doc_id) catch { _ => () }
  if !(check.step() catch { _ => false }) {
    return false
  }
  let author_id = col_int(check, 0)
  if !user.is_admin && author_id != user.userid {
    raise @plugin_kit.Forbidden("仅作者或管理员可删除此评论")
  }
  let del = self.conn.prepare("DELETE FROM wiki_doc_comments WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("del comment: \{@debug.to_string(e)}")
  }
  defer (del.finalize() catch { _ => () })
  del.bind(index=1, comment_id) catch { _ => () }
  let _ = del.step() catch { _ => false }
  (self.conn.changes() catch { _ => 0L }) > 0L
}

///|
pub fn Store::create_doc_feedback(
  self : Store,
  space_id : String,
  doc_id : String,
  helpful : Bool,
  reason : String,
  visitor_hash : String,
) -> String raise @plugin_kit.ApiFail {
  let id = "fb_" + self.random_hex_sync(6)
  let now_iso = @plugin_kit.now_iso()
  let clean_reason = {
    let r = reason.trim().to_owned()
    if r.length() > 500 { r[:500].to_owned() } else { r }
  }
  let stmt = self.conn.prepare(
    "INSERT INTO wiki_doc_feedback (id, space_id, doc_id, helpful, reason, visitor_hash, resolved, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7)",
  ) catch {
    e => raise @plugin_kit.Internal("create_feedback: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, space_id) catch { _ => () }
  stmt.bind(index=3, doc_id) catch { _ => () }
  stmt.bind(index=4, if helpful { 1 } else { 0 }) catch { _ => () }
  stmt.bind(index=5, clean_reason) catch { _ => () }
  stmt.bind(index=6, visitor_hash) catch { _ => () }
  stmt.bind(index=7, now_iso) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  id
}

///|
pub fn Store::get_doc_feedback_counts(
  self : Store,
  doc_id : String,
) -> (Int32, Int32) {
  let stmt = self.conn.prepare(
    "SELECT COALESCE(SUM(CASE WHEN helpful = 1 THEN 1 ELSE 0 END), 0), COALESCE(SUM(CASE WHEN helpful = 0 THEN 1 ELSE 0 END), 0) FROM wiki_doc_feedback WHERE doc_id = ?1",
  ) catch {
    _ => return (0, 0)
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, doc_id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    (col_int(stmt, 0), col_int(stmt, 1))
  } else {
    (0, 0)
  }
}

///|
pub fn Store::list_space_feedback(
  self : Store,
  space_id : String,
) -> Array[DocFeedback] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT f.id, f.space_id, f.doc_id, d.title, d.slug, f.helpful, f.reason, f.resolved, f.created_at FROM wiki_doc_feedback f JOIN wiki_docs d ON d.id = f.doc_id WHERE f.space_id = ?1 ORDER BY f.created_at DESC LIMIT 200",
  ) catch {
    e => raise @plugin_kit.Internal("list_feedback: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, space_id) catch { _ => () }
  let out : Array[DocFeedback] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      space_id: col_str(stmt, 1),
      doc_id: col_str(stmt, 2),
      doc_title: col_str(stmt, 3),
      doc_slug: col_str(stmt, 4),
      helpful: col_bool(stmt, 5),
      reason: col_str(stmt, 6),
      resolved: col_bool(stmt, 7),
      created_at: col_str(stmt, 8),
    })
  }
  out
}

///|
pub fn Store::get_feedback_space_id(
  self : Store,
  feedback_id : String,
) -> String? {
  let stmt = self.conn.prepare(
    "SELECT space_id FROM wiki_doc_feedback WHERE id = ?1",
  ) catch {
    _ => return None
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, feedback_id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
pub fn Store::set_feedback_resolved(
  self : Store,
  feedback_id : String,
  resolved : Bool,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE wiki_doc_feedback SET resolved = ?1 WHERE id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("resolve feedback: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, if resolved { 1 } else { 0 }) catch { _ => () }
  stmt.bind(index=2, feedback_id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  (self.conn.changes() catch { _ => 0L }) > 0L
}

///|
pub fn Store::create_attachment(
  self : Store,
  space_id : String,
  doc_id : String,
  filename : String,
  storage_name : String,
  mime : String,
  size_bytes : Int32,
  uploaded_by : Int32,
  is_public : Bool,
) -> AttachmentRecord raise @plugin_kit.ApiFail {
  let id = "att_" + self.random_hex_sync(8)
  let now_iso = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT INTO wiki_attachments (id, space_id, doc_id, filename, storage_name, mime, size_bytes, uploaded_by, is_public, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
  ) catch {
    e => raise @plugin_kit.Internal("create_attachment: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, space_id) catch { _ => () }
  stmt.bind(index=3, doc_id) catch { _ => () }
  stmt.bind(index=4, filename) catch { _ => () }
  stmt.bind(index=5, storage_name) catch { _ => () }
  stmt.bind(index=6, mime) catch { _ => () }
  stmt.bind(index=7, size_bytes) catch { _ => () }
  stmt.bind(index=8, uploaded_by) catch { _ => () }
  stmt.bind(index=9, if is_public { 1 } else { 0 }) catch { _ => () }
  stmt.bind(index=10, now_iso) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  {
    id,
    space_id,
    doc_id,
    filename,
    storage_name,
    mime,
    size_bytes,
    uploaded_by,
    is_public,
    created_at: now_iso,
  }
}

///|
pub fn Store::get_attachment(
  self : Store,
  id : String,
) -> AttachmentRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, space_id, doc_id, filename, storage_name, mime, size_bytes, uploaded_by, is_public, created_at FROM wiki_attachments WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_attachment: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      space_id: col_str(stmt, 1),
      doc_id: col_str(stmt, 2),
      filename: col_str(stmt, 3),
      storage_name: col_str(stmt, 4),
      mime: col_str(stmt, 5),
      size_bytes: col_int(stmt, 6),
      uploaded_by: col_int(stmt, 7),
      is_public: col_bool(stmt, 8),
      created_at: col_str(stmt, 9),
    })
  } else {
    None
  }
}

///|
/// Full-text search across allowed spaces (using SQLite FTS5 when compiled in,
/// combined with inverted token + substring scoring for CJK and exact phrases).
pub fn Store::search_docs(
  self : Store,
  query : String,
  allowed_space_ids : Array[String],
  published_only~ : Bool = false,
  limit~ : Int32 = 30,
) -> Array[SearchHit] raise @plugin_kit.ApiFail {
  let clean_q = query.trim().to_owned()
  if clean_q == "" || allowed_space_ids.is_empty() {
    return []
  }
  let allowed_set : Map[String, Bool] = Map([])
  for sid in allowed_space_ids {
    allowed_set[sid] = true
  }

  let scores : Map[String, Double] = Map([])

  // Engine A: SQLite FTS5 BM25 match when enabled
  if self.fts5_enabled {
    let fts_q = build_fts5_match_query(clean_q)
    if fts_q != "" {
      let fts_stmt_res = try {
        Some(
          self.conn.prepare(
            "SELECT doc_id, space_id, bm25(wiki_docs_fts, 10.0, 5.0, 1.0) FROM wiki_docs_fts WHERE wiki_docs_fts MATCH ?1 LIMIT 100",
          ),
        )
      } catch {
        _ => None
      }
      if fts_stmt_res is Some(fts_stmt) {
        defer (fts_stmt.finalize() catch { _ => () })
        fts_stmt.bind(index=1, fts_q) catch { _ => () }
        while (fts_stmt.step() catch { _ => false }) {
          let did = col_str(fts_stmt, 0)
          let sid = col_str(fts_stmt, 1)
          if allowed_set.contains(sid) {
            let raw_rank : Double = fts_stmt.column(index=2) catch { _ => -1.0 }
            let score = 20.0 - raw_rank
            scores[did] = scores.get(did).unwrap_or(0.0) + score
          }
        }
      }
    }
  }

  // Engine B: Inverted token index (handles CJK bigrams & acts as primary engine if FTS5 is absent)
  let q_tokens = tokenize_query_for_index(clean_q)
  if !q_tokens.is_empty() {
    let tok_stmt = self.conn.prepare(
      "SELECT doc_id, space_id, weight FROM wiki_search_tokens WHERE token = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("search token prepare: \{@debug.to_string(e)}")
    }
    defer (tok_stmt.finalize() catch { _ => () })
    let seen_qtok : Map[String, Bool] = Map([])
    let unique_qtoks : Array[String] = []
    for tok in q_tokens {
      if !seen_qtok.contains(tok) {
        seen_qtok[tok] = true
        unique_qtoks.push(tok)
      }
    }
    let hit_counts : Map[String, Int32] = Map([])
    let raw_scores : Map[String, Double] = Map([])
    for tok in unique_qtoks {
      tok_stmt.reset() catch { _ => () }
      tok_stmt.bind(index=1, tok) catch { _ => () }
      while (tok_stmt.step() catch { _ => false }) {
        let did = col_str(tok_stmt, 0)
        let sid = col_str(tok_stmt, 1)
        if allowed_set.contains(sid) {
          let w : Double = tok_stmt.column(index=2) catch { _ => 1.0 }
          hit_counts[did] = hit_counts.get(did).unwrap_or(0) + 1
          raw_scores[did] = raw_scores.get(did).unwrap_or(0.0) + w
        }
      }
    }
    // Require matching all tokens for short phrases (<= 4 tokens), or >= half for long queries
    let min_match = if unique_qtoks.length() <= 4 {
      unique_qtoks.length()
    } else {
      (unique_qtoks.length() + 1) / 2
    }
    for did, cnt in hit_counts {
      if cnt >= min_match {
        scores[did] = scores.get(did).unwrap_or(0.0) +
          raw_scores.get(did).unwrap_or(0.0)
      }
    }
  }

  // Engine C: Exact substring bonus on normalized index (catches partial words / exact phrases)
  let like_pattern = "%" + clean_q.to_lower() + "%"
  let sub_stmt = self.conn.prepare(
    "SELECT doc_id, space_id, title_norm, summary_norm FROM wiki_search_index WHERE title_norm LIKE ?1 OR summary_norm LIKE ?1 OR body_norm LIKE ?1 LIMIT 100",
  ) catch {
    e => raise @plugin_kit.Internal("search sub prepare: \{@debug.to_string(e)}")
  }
  defer (sub_stmt.finalize() catch { _ => () })
  sub_stmt.bind(index=1, like_pattern) catch { _ => () }
  let lower_q = clean_q.to_lower()
  while (sub_stmt.step() catch { _ => false }) {
    let did = col_str(sub_stmt, 0)
    let sid = col_str(sub_stmt, 1)
    if allowed_set.contains(sid) {
      let t_norm = col_str(sub_stmt, 2)
      let s_norm = col_str(sub_stmt, 3)
      let bonus = if t_norm.contains(lower_q) {
        15.0
      } else if s_norm.contains(lower_q) {
        8.0
      } else {
        4.0
      }
      scores[did] = scores.get(did).unwrap_or(0.0) + bonus
    }
  }

  if scores.is_empty() {
    return []
  }

  // Hydrate matched documents with space metadata and filter published_only
  let hits : Array[SearchHit] = []
  let hydrate = self.conn.prepare(
    "SELECT d.id, d.space_id, s.name, s.slug, d.slug, d.title, d.summary, d.content_md, d.status, d.updated_at FROM wiki_docs d JOIN wiki_spaces s ON s.id = d.space_id WHERE d.id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("search hydrate prepare: \{@debug.to_string(e)}")
  }
  defer (hydrate.finalize() catch { _ => () })

  for doc_id, sc in scores {
    hydrate.reset() catch { _ => () }
    hydrate.bind(index=1, doc_id) catch { _ => () }
    if (hydrate.step() catch { _ => false }) {
      let st = col_str(hydrate, 8)
      if published_only && st != "published" {
        continue
      }
      let title = col_str(hydrate, 5)
      let summary = col_str(hydrate, 6)
      let body_md = col_str(hydrate, 7)
      hits.push({
        doc_id,
        space_id: col_str(hydrate, 1),
        space_name: col_str(hydrate, 2),
        space_slug: col_str(hydrate, 3),
        doc_slug: col_str(hydrate, 4),
        title,
        snippet: build_search_snippet(title, summary, body_md, clean_q),
        status: st,
        score: sc,
        updated_at: col_str(hydrate, 9),
      })
    }
  }

  // Sort hits descending by score, then updated_at desc
  hits.sort_by((a, b) => {
    if a.score > b.score {
      -1
    } else if a.score < b.score {
      1
    } else if a.updated_at > b.updated_at {
      -1
    } else if a.updated_at < b.updated_at {
      1
    } else {
      0
    }
  })

  if hits.length() > limit {
    let trimmed : Array[SearchHit] = []
    for i in 0..<limit {
      trimmed.push(hits[i])
    }
    trimmed
  } else {
    hits
  }
}

///|
/// Idempotent first-startup seed data:
/// 1) 「对外产品帮助中心」(slug `help`, public, 4 published hierarchical docs + 1 draft + 5 feedbacks)
/// 2) 「研发 SOP 与团队手册」(slug `eng-sop`, private internal, 3 docs with multi-version history, stale doc & ack records)
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_spaces() > 0 {
    return
  }
  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let past_15d_iso = @plugin_kit.format_iso_ms(now_ms - 15L * 86_400_000L)
  let past_7d_iso = @plugin_kit.format_iso_ms(now_ms - 7L * 86_400_000L)
  let past_2d_iso = @plugin_kit.format_iso_ms(now_ms - 2L * 86_400_000L)
  let due_future_90 = add_days_to_utc_date(now_ms, 90)
  let due_future_180 = add_days_to_utc_date(now_ms, 180)
  let due_past_10 = add_days_to_utc_date(now_ms, -10)

  self.with_immediate_tx(() => {
    if self.count_spaces() > 0 {
      return
    }

    // Space 1: Public Help Center (slug: help)
    let sp1_stmt = self.conn.prepare(
      "INSERT INTO wiki_spaces (id, slug, name, description, icon, access_scope, allowed_user_ids, allowed_dept_ids, is_public, public_title, public_subtitle, created_by, created_by_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, '[]', '[]', 1, ?7, ?8, 1, ?9, ?10, ?11)",
    ) catch {
      e => raise @plugin_kit.Internal("seed sp1: \{@debug.to_string(e)}")
    }
    defer (sp1_stmt.finalize() catch { _ => () })
    sp1_stmt.bind(index=1, "spc_demo_help") catch { _ => () }
    sp1_stmt.bind(index=2, "help") catch { _ => () }
    sp1_stmt.bind(index=3, "对外产品帮助中心") catch { _ => () }
    sp1_stmt.bind(index=4, "面向客户与合作伙伴的公开使用手册、快速上手与常见问题解答。") catch { _ => () }
    sp1_stmt.bind(index=5, "book-open") catch { _ => () }
    sp1_stmt.bind(index=6, "all_write") catch { _ => () }
    sp1_stmt.bind(index=7, "产品帮助中心") catch { _ => () }
    sp1_stmt.bind(index=8, "快速了解空间配置、协同文档、公开嵌入与常见问题") catch { _ => () }
    sp1_stmt.bind(index=9, "产品文档团队") catch { _ => () }
    sp1_stmt.bind(index=10, past_15d_iso) catch { _ => () }
    sp1_stmt.bind(index=11, now_iso) catch { _ => () }
    let _ = sp1_stmt.step() catch { _ => false }

    // Space 2: Engineering SOP & Team Handbook (slug: eng-sop, internal only)
    let sp2_stmt = self.conn.prepare(
      "INSERT INTO wiki_spaces (id, slug, name, description, icon, access_scope, allowed_user_ids, allowed_dept_ids, is_public, public_title, public_subtitle, created_by, created_by_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, '[]', '[]', 0, '', '', 1, ?7, ?8, ?9)",
    ) catch {
      e => raise @plugin_kit.Internal("seed sp2: \{@debug.to_string(e)}")
    }
    defer (sp2_stmt.finalize() catch { _ => () })
    sp2_stmt.bind(index=1, "spc_demo_sop") catch { _ => () }
    sp2_stmt.bind(index=2, "eng-sop") catch { _ => () }
    sp2_stmt.bind(index=3, "研发 SOP 与团队手册") catch { _ => () }
    sp2_stmt.bind(index=4, "内部研发上线规范、值班应急预案、故障复盘与新人入职指引。") catch { _ => () }
    sp2_stmt.bind(index=5, "shield-check") catch { _ => () }
    sp2_stmt.bind(index=6, "all_write") catch { _ => () }
    sp2_stmt.bind(index=7, "研发效能组") catch { _ => () }
    sp2_stmt.bind(index=8, past_15d_iso) catch { _ => () }
    sp2_stmt.bind(index=9, now_iso) catch { _ => () }
    let _ = sp2_stmt.step() catch { _ => false }

    // Helper closure to insert seeded doc
    fn seed_doc(
      id : String,
      space_id : String,
      parent_id : String?,
      slug : String,
      title : String,
      summary : String,
      content_md : String,
      status : String,
      sort_order : Int32,
      require_ack : Bool,
      review_cycle_days : Int32,
      review_due_at : String,
      owner_id : Int32,
      owner_name : String,
      version_num : Int32,
      view_count : Int32,
      created_at : String,
      updated_at : String,
    ) -> Unit raise @plugin_kit.ApiFail {
      let s = self.conn.prepare(
        "INSERT INTO wiki_docs (id, space_id, parent_id, slug, title, summary, content_md, status, sort_order, is_pinned, require_ack, review_cycle_days, review_due_at, owner_user_id, owner_name, updated_by, updated_by_name, version_num, view_count, published_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, ?10, ?11, ?12, ?13, ?14, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
      ) catch {
        e => raise @plugin_kit.Internal("seed_doc prepare: \{@debug.to_string(e)}")
      }
      defer (s.finalize() catch { _ => () })
      s.bind(index=1, id) catch { _ => () }
      s.bind(index=2, space_id) catch { _ => () }
      bind_opt_str(s, 3, parent_id)
      s.bind(index=4, slug) catch { _ => () }
      s.bind(index=5, title) catch { _ => () }
      s.bind(index=6, summary) catch { _ => () }
      s.bind(index=7, content_md) catch { _ => () }
      s.bind(index=8, status) catch { _ => () }
      s.bind(index=9, sort_order) catch { _ => () }
      s.bind(index=10, if require_ack { 1 } else { 0 }) catch { _ => () }
      s.bind(index=11, review_cycle_days) catch { _ => () }
      s.bind(index=12, review_due_at) catch { _ => () }
      s.bind(index=13, owner_id) catch { _ => () }
      s.bind(index=14, owner_name) catch { _ => () }
      s.bind(index=15, version_num) catch { _ => () }
      s.bind(index=16, view_count) catch { _ => () }
      s.bind(index=17, if status == "published" { created_at } else { "" }) catch { _ => () }
      s.bind(index=18, created_at) catch { _ => () }
      s.bind(index=19, updated_at) catch { _ => () }
      let _ = s.step() catch { _ => false }
      self.index_doc(id, space_id, title, summary, content_md, updated_at)
    }

    // ---- Space 1 Docs (4 published hierarchical + 1 draft) ----
    let doc_h1_md =
      #|## 欢迎使用团队知识库
      #|
      #|本帮助中心旨在帮助团队与外部客户在 **5 分钟内** 搭建结构化知识体系，支持内部协作沉淀与免登录对外发布。
      #|
      #|:::tip
      #|你可以直接在左侧目录树中切换章节，或使用顶部搜索框快速定位关键词。
      #|:::
      #|
      #|### 核心能力一览
      #|
      #|| 能力模块 | 适用场景 | 亮点特性 |
      #|| --- | --- | --- |
      #|| 多知识空间 | 按部门/产品线隔离 | 支持全员可写、全员只读或指定部门可见 |
      #|| 对外帮助中心 | 客户自助文档与官网嵌入 | 免登录访问、支持 `?embed=1&theme=dark` |
      #|| 版本与保鲜期 | 防止文档沦为文档坟场 | 自动版本快照、行级 Diff 回滚与到期复核 |
      #|
      #|### 快速开始清单
      #|
      #|- [x] 创建首个知识空间并设置访问范围
      #|- [x] 使用内置模板编写团队核心规范文档
      #|- [ ] 开启「对外公开帮助中心」并将链接嵌入官网
    seed_doc(
      "doc_help_quickstart", "spc_demo_help", None, "quick-start", "快速入门指南",
      "5 分钟了解如何搭建团队知识空间与对外产品帮助中心。", doc_h1_md, "published",
      0, false, 180, due_future_180, 1, "林晓雨", 1, 128, past_15d_iso, past_2d_iso,
    )
    self.insert_version_snapshot(
      "doc_help_quickstart", 1, "快速入门指南", "5 分钟了解如何搭建团队知识空间与对外产品帮助中心。",
      doc_h1_md, "首发上线", "published", 1, "林晓雨", past_15d_iso,
    )

    let doc_h2_md =
      #|## 创建首个团队空间与权限配置
      #|
      #|进入 **空间管理** 标签页，点击右上角「新建空间」即可配置独立知识库。
      #|
      #|### 权限模式说明
      #|
      #|1. **全员可写（all_write）**：适合开放协作的团队知识库与产品文档。
      #|2. **全员只读（all_read）**：适合公司规章制度、对外帮助中心，仅管理员与创建人可编辑。
      #|3. **指定成员与部门可见（restricted）**：适合研发核心架构、财务与法务敏感文档，未授权成员不可查看也搜索不到。
      #|
      #|:::info
      #|公开帮助中心仅展示 `published`（已发布）状态的文档，草稿（`draft`）与内部评论永远不会对外部访客暴露。
      #|:::
    seed_doc(
      "doc_help_spaces", "spc_demo_help", Some("doc_help_quickstart"), "space-permissions",
      "空间创建与权限配置", "详解全员可写、全员只读与指定部门可见三种空间权限模型。",
      doc_h2_md, "published", 0, false, 180, due_future_180, 1, "林晓雨", 1, 86,
      past_15d_iso, past_7d_iso,
    )
    self.insert_version_snapshot(
      "doc_help_spaces", 1, "空间创建与权限配置", "详解全员可写、全员只读与指定部门可见三种空间权限模型。",
      doc_h2_md, "初始发布", "published", 1, "林晓雨", past_15d_iso,
    )

    let doc_h3_md =
      #|## 配置对外公开帮助中心与官网 iframe 嵌入
      #|
      #|开启空间的「对外公开帮助中心」开关后，系统会自动生成免登录阅读地址：
      #|
      #|```text
      #|https://your-domain.com/apps/wiki/p/help
      #|```
      #|
      #|### 官网无痕嵌入代码
      #|
      #|点击顶部「分享与嵌入」按钮，切换到「官网 iframe 嵌入」Tab，按需勾选 **隐藏顶部栏（hideHeader=1）** 与 **深色模式（theme=dark）**：
      #|
      #|```html
      #|<iframe
      #|  src="https://your-domain.com/apps/wiki/p/help?embed=1&hideHeader=1&theme=light"
      #|  width="100%"
      #|  height="720"
      #|  frameborder="0"
      #|  style="border:0;background:transparent;"
      #|></iframe>
      #|```
      #|
      #|:::tip
      #|嵌入模式下页面背景自动保持透明，并会通过 `window.parent.postMessage` 发送 `{ type: "wiki:resize", height }` 事件以便宿主自动同步高度。
      #|:::
    seed_doc(
      "doc_help_embed", "spc_demo_help", None, "public-help-center", "公开帮助中心与官网嵌入",
      "一步开启免登录公开文档站，并通过 iframe 透明嵌入企业官网或 Helpdesk。",
      doc_h3_md, "published", 1, false, 90, due_future_90, 2, "陈思远", 1, 94,
      past_15d_iso, past_2d_iso,
    )
    self.insert_version_snapshot(
      "doc_help_embed", 1, "公开帮助中心与官网嵌入", "一步开启免登录公开文档站，并通过 iframe 透明嵌入企业官网或 Helpdesk。",
      doc_h3_md, "初始发布", "published", 2, "陈思远", past_15d_iso,
    )

    let doc_h4_md =
      #|## Markdown 快捷命令与常见 FAQ
      #|
      #|### 斜杠命令（Slash Commands）
      #|
      #|在编辑器行首或空格后输入 `/` 即可唤起快捷插入菜单：
      #|
      #|- **标题**：二级标题（`##`）、三级标题（`###`）
      #|- **结构化内容**：Markdown 表格、任务清单（`- [ ]`）、代码块、分割线
      #|- **提示块（Callout）**：`info` 信息、`tip` 技巧、`warning` 注意、`danger` 危险告警
      #|
      #|### 截图粘贴上传
      #|
      #|直接复制系统截图并在编辑区按 `Ctrl+V` / `Cmd+V`，图片将自动校验格式（JPG/PNG/GIF/WebP）并上传插入。
      #|
      #|:::warning
      #|出于安全合规要求，系统严格拦截 SVG、HTML 及任何包含脚本标记的文件上传。
      #|:::
    seed_doc(
      "doc_help_faq", "spc_demo_help", None, "shortcuts-and-faq", "快捷命令与常见问题 FAQ",
      "掌握 `/` 斜杠快捷菜单、截图粘贴上传以及图片安全白名单规范。", doc_h4_md,
      "published", 2, false, 90, due_future_90, 2, "陈思远", 1, 63, past_7d_iso,
      past_2d_iso,
    )
    self.insert_version_snapshot(
      "doc_help_faq", 1, "快捷命令与常见问题 FAQ", "掌握 `/` 斜杠快捷菜单、截图粘贴上传以及图片安全白名单规范。",
      doc_h4_md, "初始发布", "published", 2, "陈思远", past_7d_iso,
    )

    // Draft doc in public space (MUST NOT appear on public endpoints)
    let doc_h_draft_md =
      #|## [内部草稿] Q3 商业化定价与私有化部署方案
      #|
      #|本草稿仅限内部评审使用，包含未公开报价策略与内部 SLA 目标，**对外帮助中心不可见**。
      #|
      #|- 标准版：按团队席位计费
      #|- 私有化旗舰版：含专属部署与 SSO 集成
    seed_doc(
      "doc_help_draft", "spc_demo_help", None, "v2-roadmap-draft",
      "内部草稿：Q3 商业化规划（未公开）", "内部评审草稿，对外公开帮助中心严格隐藏。",
      doc_h_draft_md, "draft", 3, false, 0, "", 1, "林晓雨", 1, 4, past_2d_iso,
      now_iso,
    )
    self.insert_version_snapshot(
      "doc_help_draft", 1, "内部草稿：Q3 商业化规划（未公开）", "内部评审草稿，对外公开帮助中心严格隐藏。",
      doc_h_draft_md, "保存草稿", "draft", 1, "林晓雨", past_2d_iso,
    )

    // Sample visitor feedback on public help center
    let fb_stmt = self.conn.prepare(
      "INSERT INTO wiki_doc_feedback (id, space_id, doc_id, helpful, reason, visitor_hash, resolved, created_at) VALUES (?1, 'spc_demo_help', ?2, ?3, ?4, ?5, 0, ?6)",
    ) catch {
      e => raise @plugin_kit.Internal("seed fb: \{@debug.to_string(e)}")
    }
    defer (fb_stmt.finalize() catch { _ => () })
    let fb_rows : Array[(String, String, Int32, String, String, String)] = [
      ("fb_demo_1", "doc_help_quickstart", 1, "", "v_001", past_7d_iso),
      ("fb_demo_2", "doc_help_quickstart", 1, "目录结构很清晰，5 分钟就跑通了", "v_002", past_2d_iso),
      ("fb_demo_3", "doc_help_embed", 0, "希望补充 iframe 接收 wiki:resize 自动调整高度的完整 JS 监听代码", "v_003", past_2d_iso),
      ("fb_demo_4", "doc_help_spaces", 1, "", "v_004", now_iso),
      ("fb_demo_5", "doc_help_faq", 0, "建议增加单篇文档导出 PDF 与打印样式的说明", "v_005", now_iso),
    ]
    for row in fb_rows {
      fb_stmt.reset() catch { _ => () }
      fb_stmt.bind(index=1, row.0) catch { _ => () }
      fb_stmt.bind(index=2, row.1) catch { _ => () }
      fb_stmt.bind(index=3, row.2) catch { _ => () }
      fb_stmt.bind(index=4, row.3) catch { _ => () }
      fb_stmt.bind(index=5, row.4) catch { _ => () }
      fb_stmt.bind(index=6, row.5) catch { _ => () }
      let _ = fb_stmt.step() catch { _ => false }
    }

    // ---- Space 2 Docs (Internal Engineering SOPs with multi-version history & acks) ----
    let sop1_v1 =
      #|## 线上发版标准作业流程（SOP）
      #|
      #|### 1. 发布前检查
      #|- [ ] 单元测试全部通过
      #|- [ ] 代码评审已获至少 1 位同事批准
      #|
      #|### 2. 发布执行
      #|合并至 main 分支并推送版本 Tag 触发 CI/CD。
    let sop1_v2 =
      #|## 线上发版标准作业流程（SOP）
      #|
      #|### 1. 发布前检查
      #|- [ ] 单元测试全部通过（后端 `moon test` + 前端 `tsc`）
      #|- [ ] 代码评审已获至少 1 位核心维护者批准
      #|- [ ] 数据库变更具备向后兼容性并完成备份
      #|
      #|### 2. 灰度与全量发布
      #|1. 先发布至预发环境验证健康检查 `/api/health`。
      #|2. 观察核心接口延迟与错误率 15 分钟无异常后全量发布。
    let sop1_v3 =
      #|## 线上发版标准作业流程（SOP）
      #|
      #|:::danger
      #|严禁在周五 17:00 之后执行非紧急生产变更，所有变更必须关联回滚预案！
      #|:::
      #|
      #|### 1. 发布前强制门禁
      #|- [x] 后端单测 `moon test --target native` 与前端 `npx tsc --noEmit && pnpm build` 0 报错
      #|- [x] 代码评审已获至少 1 位核心维护者 Approve
      #|- [x] SQLite / MySQL Schema 变更具备幂等迁移脚本与发版前快照备份
      #|
      #|### 2. 灰度与全量发布步骤
      #|1. 推送纯数字语义化 Tag 触发多架构构建，校验容器镜像体积与健康检查 `/api/health`。
      #|2. 灰度节点观察 15 分钟错误率（5xx < 0.1%）及 P95 响应时间。
      #|3. 全量放量并在团队群同步变更公告与回滚命令。
      #|
      #|### 3. 紧急回滚方案
      #|若出现 P1/P2 异常，立即切换镜像至上一稳定版本并保留现场日志，30 分钟内拉起复盘会。
    seed_doc(
      "doc_sop_release", "spc_demo_sop", None, "release-sop",
      "线上发版标准作业流程（SOP）",
      "所有研发成员必读：发布前门禁检查、灰度验证步骤与紧急回滚预案。",
      sop1_v3, "published", 0, true, 90, due_future_90, 2, "陈思远", 3, 47,
      past_15d_iso, now_iso,
    )
    self.insert_version_snapshot(
      "doc_sop_release", 1, "线上发版标准作业流程（SOP）", "初版发版流程草案", sop1_v1,
      "初版创建", "published", 2, "陈思远", past_15d_iso,
    )
    self.insert_version_snapshot(
      "doc_sop_release", 2, "线上发版标准作业流程（SOP）", "补充预发灰度观察 15 分钟要求",
      sop1_v2, "补充数据库备份与灰度观察指标", "published", 2, "陈思远", past_7d_iso,
    )
    self.insert_version_snapshot(
      "doc_sop_release", 3, "线上发版标准作业流程（SOP）",
      "所有研发成员必读：发布前门禁检查、灰度验证步骤与紧急回滚预案。", sop1_v3,
      "新增周五封网红线与紧急回滚标准动作", "published", 2, "陈思远", now_iso,
    )

    let sop2_v1 =
      #|## 线上故障应急响应与复盘模板（Postmortem）
      #|
      #|### 事故等级定义
      #|- **P0**：核心服务完全不可用 > 10 分钟
      #|- **P1**：核心功能降级或部分租户受影响
      #|
      #|### 复盘原则
      #|对事不对人（Blameless），聚焦根因分析（5 Whys）与可落地的改进项。
    let sop2_v2 =
      #|## 线上故障应急响应与复盘模板（Postmortem）
      #|
      #|:::warning
      #|本文档已超过既定保鲜期，请值班负责人核对最新 Oncall 排班与告警群配置后点击「确认已复核」。
      #|:::
      #|
      #|### 1. 应急响应黄金 15 分钟
      #|1. **止血优先**：先降级/回滚恢复业务，再排查根因。
      #|2. **统一指挥**：指定 Incident Commander（IC）在故障群每 15 分钟同步进展。
      #|
      #|### 2. 复盘报告必填项
      #|| 维度 | 说明 |
      #|| --- | --- |
      #|| 影响范围 | 受影响用户数、持续时长、核心报错指标 |
      #|| 完整时间线 | 发现 -> 响应 -> 定位 -> 止血 -> 恢复 |
      #|| 根本原因 | 5 Whys 逐层拆解技术与流程缺陷 |
      #|| Action Items | 每条改进措施必须明确负责人与 DDL，并一键转任务跟进 |
    seed_doc(
      "doc_sop_postmortem", "spc_demo_sop", None, "incident-postmortem",
      "线上故障应急响应与复盘指南",
      "P0/P1 故障止血流程、时间线记录规范与 Blameless 复盘模板（已到期需复核）。",
      sop2_v2, "published", 1, false, 90, due_past_10, 1, "张明", 2, 31,
      past_15d_iso, past_7d_iso,
    )
    self.insert_version_snapshot(
      "doc_sop_postmortem", 1, "线上故障应急响应与复盘指南", "初版故障等级与复盘原则",
      sop2_v1, "初始版本", "published", 1, "张明", past_15d_iso,
    )
    self.insert_version_snapshot(
      "doc_sop_postmortem", 2, "线上故障应急响应与复盘指南",
      "P0/P1 故障止血流程、时间线记录规范与 Blameless 复盘模板（已到期需复核）。",
      sop2_v2, "补充黄金 15 分钟止血步骤与复盘表格", "published", 1, "张明",
      past_7d_iso,
    )

    let sop3_v1 =
      #|## 研发新人入职第一周指南
      #|
      #|欢迎加入研发团队！请按以下清单完成环境搭建：
      #|- [ ] 开通 Git 仓库、VPN 与研发沟通群权限
      #|- [ ] 本地跑通首个插件项目单测
    let sop3_v2 =
      #|## 研发新人入职第一周指南
      #|
      #|欢迎加入研发团队！为了帮助你平滑度过第一周，请依次完成以下必做清单并点击底部「我已阅读并确认」：
      #|
      #|### Day 1：账号与开发环境
      #|- [x] 开通企业邮箱、研发沟通群与 Git 仓库 SSH 权限
      #|- [ ] 配置 Node 22 + pnpm 10 + MoonBit 1.0 Native + Docker 本地环境
      #|
      #|### Day 2-3：架构走读与首个 PR
      #|- [ ] 阅读《线上发版标准作业流程（SOP）》并完成已读签收
      #|- [ ] 认领一个 `good-first-issue` 并提交首个带单元测试的 PR
      #|
      #|:::info
      #|遇到任何环境问题，可直接在本文档底部评论区留言或联系你的入职导师（Buddy）。
      #|:::
    seed_doc(
      "doc_sop_onboarding", "spc_demo_sop", None, "new-hire-onboarding",
      "研发新人入职第一周指南", "新人必读：开发环境配置、代码规范、首个 PR 清单与导师对接。",
      sop3_v2, "published", 2, true, 180, due_future_180, 3, "林晓雨", 2, 29,
      past_15d_iso, past_2d_iso,
    )
    self.insert_version_snapshot(
      "doc_sop_onboarding", 1, "研发新人入职第一周指南", "初版入职清单", sop3_v1, "初始创建",
      "published", 3, "林晓雨", past_15d_iso,
    )
    self.insert_version_snapshot(
      "doc_sop_onboarding", 2, "研发新人入职第一周指南",
      "新人必读：开发环境配置、代码规范、首个 PR 清单与导师对接。", sop3_v2,
      "细化 Day 1-3 里程碑并开启必读签收", "published", 3, "林晓雨", past_2d_iso,
    )

    // Sample read acks for SOP docs
    let ack_stmt = self.conn.prepare(
      "INSERT INTO wiki_doc_acks (doc_id, user_id, user_name, user_avatar, acked_version, acked_at) VALUES (?1, ?2, ?3, '', ?4, ?5)",
    ) catch {
      e => raise @plugin_kit.Internal("seed ack: \{@debug.to_string(e)}")
    }
    defer (ack_stmt.finalize() catch { _ => () })
    let acks : Array[(String, Int32, String, Int32, String)] = [
      ("doc_sop_release", 2, "陈思远", 3, now_iso),
      ("doc_sop_release", 3, "林晓雨", 3, now_iso),
      ("doc_sop_onboarding", 3, "林晓雨", 2, past_2d_iso),
    ]
    for a in acks {
      ack_stmt.reset() catch { _ => () }
      ack_stmt.bind(index=1, a.0) catch { _ => () }
      ack_stmt.bind(index=2, a.1) catch { _ => () }
      ack_stmt.bind(index=3, a.2) catch { _ => () }
      ack_stmt.bind(index=4, a.3) catch { _ => () }
      ack_stmt.bind(index=5, a.4) catch { _ => () }
      let _ = ack_stmt.step() catch { _ => false }
    }

    // Sample comment on release SOP
    let cmt_stmt = self.conn.prepare(
      "INSERT INTO wiki_doc_comments (id, doc_id, user_id, user_name, user_avatar, content, created_at) VALUES ('cmt_demo_1', 'doc_sop_release', 3, '林晓雨', '', '已确认 v3 新增的周五封网规范，建议后续补充回滚演练记录链接。', ?1)",
    ) catch {
      e => raise @plugin_kit.Internal("seed comment: \{@debug.to_string(e)}")
    }
    defer (cmt_stmt.finalize() catch { _ => () })
    cmt_stmt.bind(index=1, past_2d_iso) catch { _ => () }
    let _ = cmt_stmt.step() catch { _ => false }
  })
}
