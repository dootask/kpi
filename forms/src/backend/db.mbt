///|
/// SQLite WAL persistence layer for DooTask Forms.
/// 100% schema-compatible with legacy 0.3.2 Node/better-sqlite3 `forms.db`.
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
fn bind_opt_str(stmt : @sqlite3.Statement, idx : Int32, val : String?) -> Unit {
  match val {
    Some(s) => stmt.bind(index=idx, @sqlite3.Value::Text(s)) catch { _ => () }
    None => stmt.bind(index=idx, @sqlite3.Value::Null) catch { _ => () }
  }
}

///|
fn bind_opt_int(stmt : @sqlite3.Statement, idx : Int32, val : Int32?) -> Unit {
  match val {
    Some(n) =>
      stmt.bind(index=idx, @sqlite3.Value::Integer(n.to_int64())) catch {
        _ => ()
      }
    None => stmt.bind(index=idx, @sqlite3.Value::Null) catch { _ => () }
  }
}

///|
fn col_str(stmt : @sqlite3.Statement, idx : Int32) -> String {
  let v : @sqlite3.Value = stmt.column(index=idx) catch { _ => @sqlite3.Value::Null }
  match v {
    Text(s) => s
    Integer(i) => i.to_string()
    Real(d) => d.to_string()
    _ => ""
  }
}

///|
fn col_opt_str(stmt : @sqlite3.Statement, idx : Int32) -> String? {
  let v : @sqlite3.Value = stmt.column(index=idx) catch { _ => @sqlite3.Value::Null }
  match v {
    Text(s) => Some(s)
    Integer(i) => Some(i.to_string())
    _ => None
  }
}

///|
fn col_int(stmt : @sqlite3.Statement, idx : Int32) -> Int32 {
  let v : @sqlite3.Value = stmt.column(index=idx) catch { _ => @sqlite3.Value::Null }
  match v {
    Integer(i) => i.to_int()
    Real(d) => d.to_int()
    Text(s) => @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
    _ => 0
  }
}

///|
fn col_opt_int(stmt : @sqlite3.Statement, idx : Int32) -> Int32? {
  let v : @sqlite3.Value = stmt.column(index=idx) catch { _ => @sqlite3.Value::Null }
  match v {
    Integer(i) => Some(i.to_int())
    Real(d) => Some(d.to_int())
    Text(s) => {
      let parsed = @string.parse_int(s.trim().to_owned()) catch {
        _ => return None
      }
      Some(parsed)
    }
    _ => None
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
    e => raise @plugin_kit.Internal("journal_mode: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("journal_mode step: \{@debug.to_string(e)}")
  }
  if has { col_str(stmt, 0) } else { "" }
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
  stmt.bind(index=1, num_bytes.to_int64()) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("random_hex step: \{@debug.to_string(e)}")
  }
  if has { col_str(stmt, 0) } else { "000000000000" }
}

///|
fn Store::gen_id(
  self : Store,
  prefix : String,
) -> String raise @plugin_kit.ApiFail {
  let hex = self.random_hex_sync(6)
  "\{prefix}_\{hex}"
}

///|
fn Store::gen_share_token(self : Store) -> String raise @plugin_kit.ApiFail {
  let hex = self.random_hex_sync(9)
  match @plugin_kit.hex_to_bytes(hex) {
    Some(b) => @plugin_kit.base64_encode_url(b)
    None => hex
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
  col_name : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("PRAGMA table_info(\{table})") catch {
    e => raise @plugin_kit.Internal("table_info: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  while (stmt.step() catch { _ => false }) {
    if col_str(stmt, 1) == col_name {
      return true
    }
  }
  false
}

///|
/// Idempotent schema migration 100% aligned with 0.3.2 `src/src/lib/db.ts`.
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS forms (
    #|  id TEXT PRIMARY KEY,
    #|  share_token TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  fields_json TEXT NOT NULL DEFAULT '[]',
    #|  settings_json TEXT NOT NULL DEFAULT '{}',
    #|  creator_id INTEGER NOT NULL DEFAULT 0,
    #|  creator_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_forms_status_updated
    #|  ON forms(status, updated_at DESC);
    #|CREATE TABLE IF NOT EXISTS form_responses (
    #|  id TEXT PRIMARY KEY,
    #|  form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    #|  answers_json TEXT NOT NULL DEFAULT '{}',
    #|  submitter_id INTEGER,
    #|  submitter_name TEXT NOT NULL DEFAULT '',
    #|  submitter_avatar TEXT NOT NULL DEFAULT '',
    #|  is_anonymous INTEGER NOT NULL DEFAULT 0,
    #|  client_fingerprint TEXT,
    #|  linked_task_id INTEGER,
    #|  linked_project_id INTEGER,
    #|  linked_task_title TEXT,
    #|  submitted_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_responses_form_submitted
    #|  ON form_responses(form_id, submitted_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_responses_form_submitter
    #|  ON form_responses(form_id, submitter_id);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS user_unread_counts (
    #|  userid INTEGER PRIMARY KEY,
    #|  unread_count INTEGER NOT NULL DEFAULT 0,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS uploaded_files (
    #|  id TEXT PRIMARY KEY,
    #|  form_id TEXT,
    #|  field_id TEXT,
    #|  kind TEXT NOT NULL,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)

  if !self.has_column("form_responses", "receipt_code") {
    exec_sql(self.conn, "ALTER TABLE form_responses ADD COLUMN receipt_code TEXT;")
  }
  exec_sql(
    self.conn,
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_responses_receipt_code ON form_responses(receipt_code) WHERE receipt_code IS NOT NULL;",
  )
}

///|
pub fn Store::count_forms(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM forms") catch {
    e => raise @plugin_kit.Internal("count_forms: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("count_forms step: \{@debug.to_string(e)}")
  }
  if has { col_int(stmt, 0) } else { 0 }
}

///|
fn days_ago_iso(now_ms : Int64, days : Int32, hour_offset : Int32) -> String {
  let shifted = now_ms - days.to_int64() * 86_400_000L
  let dt = @plugin_kit.unix_ms_to_datetime(shifted)
  let minute = (days * 17) % 50
  let ms = @plugin_kit.datetime_to_unix_ms(
    dt.year,
    dt.month,
    dt.day,
    hour=hour_offset,
    minute~,
    second=0,
    millisecond=0,
  )
  @plugin_kit.format_iso_ms(ms)
}

///|
fn Store::insert_seed_form(
  self : Store,
  id : String,
  share_token : String,
  title : String,
  description : String,
  status : String,
  fields_json : String,
  settings_json : String,
  creator_id : Int32,
  creator_name : String,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO forms (id, share_token, title, description, status, fields_json, settings_json, creator_id, creator_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_seed_form: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, share_token) catch { _ => () }
  stmt.bind(index=3, title) catch { _ => () }
  stmt.bind(index=4, description) catch { _ => () }
  stmt.bind(index=5, status) catch { _ => () }
  stmt.bind(index=6, fields_json) catch { _ => () }
  stmt.bind(index=7, settings_json) catch { _ => () }
  stmt.bind(index=8, creator_id.to_int64()) catch { _ => () }
  stmt.bind(index=9, creator_name) catch { _ => () }
  stmt.bind(index=10, created_at) catch { _ => () }
  stmt.bind(index=11, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_seed_form step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_seed_response(
  self : Store,
  id : String,
  form_id : String,
  answers_json : String,
  submitter_name : String,
  submitted_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO form_responses (id, form_id, answers_json, submitter_id, submitter_name, submitter_avatar, is_anonymous, client_fingerprint, receipt_code, linked_task_id, linked_project_id, linked_task_title, submitted_at) VALUES (?1, ?2, ?3, NULL, ?4, '', 0, NULL, NULL, NULL, NULL, NULL, ?5)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_seed_resp: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, form_id) catch { _ => () }
  stmt.bind(index=3, answers_json) catch { _ => () }
  stmt.bind(index=4, submitter_name) catch { _ => () }
  stmt.bind(index=5, submitted_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_seed_resp step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_forms() > 0 {
    return
  }
  let csat_tpl = match get_template_by_key("customer-csat") {
    Some(t) => t
    None => return
  }
  let event_tpl = match get_template_by_key("team-event") {
    Some(t) => t
    None => return
  }
  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let form1_id = "frm_demo_csat"
  let form2_id = "frm_demo_event"

  let csat_settings : FormSettings = {
    ..default_form_settings(),
    access_mode: "public",
    success_message: csat_tpl.success_message_zh,
  }
  let event_settings : FormSettings = {
    ..default_form_settings(),
    access_mode: "internal",
    max_responses: Some(50),
    limit_one_per_user: true,
    success_message: event_tpl.success_message_zh,
  }

  let csat_fields_json = Json::array(csat_tpl.fields.map(f => f.to_json())).stringify()
  let event_fields_json = Json::array(event_tpl.fields.map(f => f.to_json())).stringify()

  self.with_immediate_tx(() => {
    if self.count_forms() > 0 {
      return
    }
    self.insert_seed_form(
      form1_id,
      "demo-satisfaction",
      "2026 产品体验与客户满意度调研",
      "这是一份开箱即用的对外免登录公开问卷示例，包含星级评分、单选、多选与条件显示题，并预置了多条模拟回复供体验统计图表。",
      "published",
      csat_fields_json,
      csat_settings.to_json().stringify(),
      1,
      "系统预置",
      days_ago_iso(now_ms, 7, 9),
      now_iso,
    )

    let csat_samples : Array[(String, String, Int32, Int32, String)] = [
      (
        "rsp_demo_01",
        "林晨",
        6,
        10,
        "{\"f_overall\":5,\"f_channel\":\"项目与任务协作\",\"f_highlights\":[\"界面简洁易用\",\"响应速度快\",\"技术支持及时\"],\"f_recommend\":\"非常愿意\",\"f_email\":\"linchen@example.com\"}",
      ),
      (
        "rsp_demo_02",
        "周敏",
        5,
        14,
        "{\"f_overall\":4,\"f_channel\":\"即时通讯与会议\",\"f_highlights\":[\"界面简洁易用\",\"移动端体验好\"],\"f_recommend\":\"非常愿意\",\"f_email\":\"zhoumin@example.com\"}",
      ),
      (
        "rsp_demo_03",
        "陈宇",
        4,
        11,
        "{\"f_overall\":3,\"f_channel\":\"审批与人事应用\",\"f_highlights\":[\"性价比高\"],\"f_recommend\":\"可能会考虑\",\"f_reason\":\"希望移动端导出统计报表更加快捷，支持自定义筛选条件。\",\"f_email\":\"chenyu@example.com\"}",
      ),
      (
        "rsp_demo_04",
        "王雪",
        3,
        16,
        "{\"f_overall\":5,\"f_channel\":\"项目与任务协作\",\"f_highlights\":[\"界面简洁易用\",\"响应速度快\",\"移动端体验好\",\"性价比高\"],\"f_recommend\":\"非常愿意\"}",
      ),
      (
        "rsp_demo_05",
        "张浩",
        2,
        9,
        "{\"f_overall\":4,\"f_channel\":\"定制插件与集成\",\"f_highlights\":[\"技术支持及时\",\"响应速度快\"],\"f_recommend\":\"非常愿意\",\"f_email\":\"zhanghao@example.com\"}",
      ),
      (
        "rsp_demo_06",
        "赵琳",
        1,
        15,
        "{\"f_overall\":5,\"f_channel\":\"项目与任务协作\",\"f_highlights\":[\"界面简洁易用\",\"技术支持及时\"],\"f_recommend\":\"非常愿意\"}",
      ),
      (
        "rsp_demo_07",
        "刘洋",
        0,
        9,
        "{\"f_overall\":4,\"f_channel\":\"即时通讯与会议\",\"f_highlights\":[\"移动端体验好\",\"性价比高\"],\"f_recommend\":\"可能会考虑\",\"f_reason\":\"希望增加更多内置表单模板和通知自定义能力。\",\"f_email\":\"liuyang@example.com\"}",
      ),
      (
        "rsp_demo_08",
        "孙悦",
        0,
        11,
        "{\"f_overall\":5,\"f_channel\":\"定制插件与集成\",\"f_highlights\":[\"界面简洁易用\",\"响应速度快\",\"技术支持及时\"],\"f_recommend\":\"非常愿意\"}",
      ),
    ]
    for sample in csat_samples {
      let (rid, name, days, hr, ans_json) = sample
      self.insert_seed_response(
        rid,
        form1_id,
        ans_json,
        name,
        days_ago_iso(now_ms, days, hr),
      )
    }

    self.insert_seed_form(
      form2_id,
      "demo-team-event",
      "季度团队户外徒步与露营报名表",
      "内部成员实名报名示例，支持条件显示餐饮偏好与紧急联系电话。",
      "published",
      event_fields_json,
      event_settings.to_json().stringify(),
      1,
      "系统预置",
      days_ago_iso(now_ms, 4, 10),
      now_iso,
    )

    let event_samples : Array[(String, String, Int32, Int32, String)] = [
      (
        "rsp_evt_01",
        "李明",
        3,
        11,
        "{\"f_name\":\"李明\",\"f_dept\":\"研发部\",\"f_attend\":\"全程参加\",\"f_diet\":[\"常规餐\"],\"f_phone\":\"13800138001\",\"f_note\":\"可以帮忙带露营桌椅\"}",
      ),
      (
        "rsp_evt_02",
        "陈静",
        2,
        15,
        "{\"f_name\":\"陈静\",\"f_dept\":\"产品设计\",\"f_attend\":\"全程参加\",\"f_diet\":[\"素食\",\"不吃辣\"],\"f_phone\":\"13800138002\"}",
      ),
      (
        "rsp_evt_03",
        "吴涛",
        0,
        10,
        "{\"f_name\":\"吴涛\",\"f_dept\":\"市场运营\",\"f_attend\":\"仅参加下午场\",\"f_diet\":[\"常规餐\"],\"f_note\":\"上午有客户会议，下午两点汇合\"}",
      ),
    ]
    for sample in event_samples {
      let (rid, name, days, hr, ans_json) = sample
      self.insert_seed_response(
        rid,
        form2_id,
        ans_json,
        name,
        days_ago_iso(now_ms, days, hr),
      )
    }
  })
}

// ============================================================
// Forms CRUD & Option Usage
// ============================================================

///|
fn read_form_row(stmt : @sqlite3.Statement) -> FormDTO {
  {
    id: col_str(stmt, 0),
    share_token: col_str(stmt, 1),
    title: col_str(stmt, 2),
    description: col_str(stmt, 3),
    status: col_str(stmt, 4),
    fields: parse_form_fields_str(col_str(stmt, 5)),
    settings: parse_settings_str(col_str(stmt, 6)),
    creator_id: col_int(stmt, 7),
    creator_name: col_str(stmt, 8),
    created_at: col_str(stmt, 9),
    updated_at: col_str(stmt, 10),
    response_count: col_int(stmt, 11),
    option_usage: None,
  }
}

///|
pub fn Store::compute_option_usage(
  self : Store,
  form_id : String,
  fields : Array[FormField],
) -> Map[String, Map[String, Int32]] raise @plugin_kit.ApiFail {
  let quota_fields : Array[FormField] = []
  for f in fields {
    if f.ftype == "radio" || f.ftype == "checkbox" || f.ftype == "select" {
      quota_fields.push(f)
    }
  }
  let usage : Map[String, Map[String, Int32]] = Map([])
  if quota_fields.is_empty() {
    return usage
  }
  for f in quota_fields {
    usage[f.id] = Map([])
  }

  let stmt = self.conn.prepare(
    "SELECT answers_json FROM form_responses WHERE form_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("compute_option_usage: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, form_id) catch { _ => () }

  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("compute_option_usage step: \{@debug.to_string(e)}")
  }) {
    let answers = parse_answers_str(col_str(stmt, 0))
    for f in quota_fields {
      match answers.get(f.id) {
        None | Some(Null) => continue
        Some(String("")) => continue
        Some(v) => {
          let selected : Array[String] = match v {
            Array(arr) => arr.map(json_value_to_string)
            _ => [json_value_to_string(v)]
          }
          let field_map = usage.get(f.id).unwrap_or(Map([]))
          for opt in selected {
            if is_other_option_value(opt) || opt == "" {
              continue
            }
            let prev = field_map.get(opt).unwrap_or(0)
            field_map[opt] = prev + 1
          }
          usage[f.id] = field_map
        }
      }
    }
  }
  usage
}

///|
pub fn Store::list_forms(
  self : Store,
  status~ : String = "",
  keyword~ : String = "",
) -> Array[FormDTO] raise @plugin_kit.ApiFail {
  let wheres : Array[String] = []
  let args : Array[String] = []
  if is_valid_form_status(status) {
    args.push(status)
    wheres.push("f.status = ?\{args.length()}")
  }
  let kw = keyword.trim().to_owned()
  if kw != "" {
    let like = "%\{kw}%"
    args.push(like)
    let p1 = args.length()
    args.push(like)
    let p2 = args.length()
    wheres.push("(f.title LIKE ?\{p1} OR f.description LIKE ?\{p2})")
  }
  let where_sql = if wheres.is_empty() {
    ""
  } else {
    "WHERE " + wheres.join(" AND ")
  }
  let sql =
    "SELECT f.id, f.share_token, f.title, f.description, f.status, f.fields_json, f.settings_json, f.creator_id, f.creator_name, f.created_at, f.updated_at, COUNT(r.id) AS response_count FROM forms f LEFT JOIN form_responses r ON r.form_id = f.id \{where_sql} GROUP BY f.id ORDER BY f.updated_at DESC"
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_forms: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  for i, a in args {
    stmt.bind(index=i + 1, a) catch { _ => () }
  }
  let out : Array[FormDTO] = []
  while (stmt.step() catch {
    e => raise @plugin_kit.Internal("list_forms step: \{@debug.to_string(e)}")
  }) {
    out.push(read_form_row(stmt))
  }
  out
}

///|
pub fn Store::get_form_by_id(
  self : Store,
  id : String,
) -> FormDTO? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT f.id, f.share_token, f.title, f.description, f.status, f.fields_json, f.settings_json, f.creator_id, f.creator_name, f.created_at, f.updated_at, (SELECT COUNT(*) FROM form_responses r WHERE r.form_id = f.id) AS response_count FROM forms f WHERE f.id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_form_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("get_form_by_id step: \{@debug.to_string(e)}")
  }
  if !has {
    return None
  }
  let form = read_form_row(stmt)
  let usage = self.compute_option_usage(form.id, form.fields)
  Some({ ..form, option_usage: Some(usage) })
}

///|
pub fn Store::get_form_by_share_token(
  self : Store,
  token : String,
) -> FormDTO? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT f.id, f.share_token, f.title, f.description, f.status, f.fields_json, f.settings_json, f.creator_id, f.creator_name, f.created_at, f.updated_at, (SELECT COUNT(*) FROM form_responses r WHERE r.form_id = f.id) AS response_count FROM forms f WHERE f.share_token = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_form_by_share_token: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, token) catch { _ => () }
  let has = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "get_form_by_share_token step: \{@debug.to_string(e)}",
      )
  }
  if !has {
    return None
  }
  let form = read_form_row(stmt)
  let usage = self.compute_option_usage(form.id, form.fields)
  Some({ ..form, option_usage: Some(usage) })
}

///|
pub fn Store::create_form(
  self : Store,
  title : String,
  description~ : String = "",
  status~ : String = "draft",
  fields~ : Array[FormField] = [],
  settings~ : FormSettings = default_form_settings(),
  creator_id~ : Int32 = 0,
  creator_name~ : String = "",
) -> FormDTO raise @plugin_kit.ApiFail {
  let id = self.gen_id("frm")
  let share_token = self.gen_share_token()
  let now = @plugin_kit.now_iso()
  let safe_status = if is_valid_form_status(status) { status } else { "draft" }
  let fields_json = Json::array(fields.map(f => f.to_json())).stringify()
  let settings_json = settings.to_json().stringify()

  let stmt = self.conn.prepare(
    "INSERT INTO forms (id, share_token, title, description, status, fields_json, settings_json, creator_id, creator_name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
  ) catch {
    e => raise @plugin_kit.Internal("create_form: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, share_token) catch { _ => () }
  stmt.bind(index=3, title.trim().to_owned()) catch { _ => () }
  stmt.bind(index=4, description.trim().to_owned()) catch { _ => () }
  stmt.bind(index=5, safe_status) catch { _ => () }
  stmt.bind(index=6, fields_json) catch { _ => () }
  stmt.bind(index=7, settings_json) catch { _ => () }
  stmt.bind(index=8, creator_id.to_int64()) catch { _ => () }
  stmt.bind(index=9, creator_name) catch { _ => () }
  stmt.bind(index=10, now) catch { _ => () }
  stmt.bind(index=11, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_form step: \{@debug.to_string(e)}")
  }
  match self.get_form_by_id(id) {
    Some(f) => f
    None => raise @plugin_kit.Internal("Failed to reload created form")
  }
}

///|
pub fn Store::update_form(
  self : Store,
  id : String,
  patch : Map[String, Json],
) -> FormDTO? raise @plugin_kit.ApiFail {
  let existing = match self.get_form_by_id(id) {
    Some(f) => f
    None => return None
  }
  let next_title = match json_opt_str(patch, "title") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.title
  }
  let next_desc = match json_opt_str(patch, "description") {
    Some(s) => s.trim().to_owned()
    None => existing.description
  }
  let next_status = match json_opt_str(patch, "status") {
    Some(s) if is_valid_form_status(s) => s
    _ => existing.status
  }
  let next_fields = match patch.get("fields") {
    Some(Array(_)) as arr => parse_form_fields_json(arr.unwrap())
    _ => existing.fields
  }
  let next_settings = match patch.get("settings") {
    Some(Object(sm)) => normalize_settings_from_map(sm, base=existing.settings)
    _ => existing.settings
  }
  let now = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE forms SET title = ?1, description = ?2, status = ?3, fields_json = ?4, settings_json = ?5, updated_at = ?6 WHERE id = ?7",
  ) catch {
    e => raise @plugin_kit.Internal("update_form: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_title) catch { _ => () }
  stmt.bind(index=2, next_desc) catch { _ => () }
  stmt.bind(index=3, next_status) catch { _ => () }
  stmt.bind(
    index=4,
    Json::array(next_fields.map(f => f.to_json())).stringify(),
  ) catch {
    _ => ()
  }
  stmt.bind(index=5, next_settings.to_json().stringify()) catch { _ => () }
  stmt.bind(index=6, now) catch { _ => () }
  stmt.bind(index=7, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_form step: \{@debug.to_string(e)}")
  }
  self.get_form_by_id(id)
}

///|
pub fn Store::duplicate_form(
  self : Store,
  id : String,
  creator_id : Int32,
  creator_name : String,
) -> FormDTO? raise @plugin_kit.ApiFail {
  let existing = match self.get_form_by_id(id) {
    Some(f) => f
    None => return None
  }
  Some(
    self.create_form(
      "\{existing.title}（副本）",
      description=existing.description,
      status="draft",
      fields=existing.fields,
      settings=existing.settings,
      creator_id~,
      creator_name~,
    ),
  )
}

///|
pub fn Store::delete_form(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM forms WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_form: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("delete_form step: \{@debug.to_string(e)}")
  }
  let ch = self.conn.changes() catch { _ => 0L }
  ch > 0L
}

// ============================================================
// Responses CRUD, Receipt Code & Transactional Quota Protection
// ============================================================

///|
fn read_response_row(stmt : @sqlite3.Statement) -> FormResponseDTO {
  {
    id: col_str(stmt, 0),
    form_id: col_str(stmt, 1),
    answers: parse_answers_str(col_str(stmt, 2)),
    submitter_id: col_opt_int(stmt, 3),
    submitter_name: col_str(stmt, 4),
    submitter_avatar: col_str(stmt, 5),
    is_anonymous: col_int(stmt, 6) != 0,
    receipt_code: col_opt_str(stmt, 8),
    linked_task_id: col_opt_int(stmt, 9),
    linked_project_id: col_opt_int(stmt, 10),
    linked_task_title: col_opt_str(stmt, 11),
    submitted_at: col_str(stmt, 12),
  }
}

///|
const RESP_SELECT_COLS : String = "id, form_id, answers_json, submitter_id, submitter_name, submitter_avatar, is_anonymous, client_fingerprint, receipt_code, linked_task_id, linked_project_id, linked_task_title, submitted_at"

///|
pub fn Store::has_submitted_before(
  self : Store,
  form_id : String,
  submitter_id~ : Int32? = None,
  client_fingerprint~ : String? = None,
) -> Bool raise @plugin_kit.ApiFail {
  if submitter_id is Some(uid) && uid > 0 {
    let stmt = self.conn.prepare(
      "SELECT 1 FROM form_responses WHERE form_id = ?1 AND submitter_id = ?2 LIMIT 1",
    ) catch {
      e => raise @plugin_kit.Internal("has_submitted uid: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, form_id) catch { _ => () }
    stmt.bind(index=2, uid.to_int64()) catch { _ => () }
    if (stmt.step() catch { _ => false }) {
      return true
    }
  }
  if client_fingerprint is Some(fp) {
    let t = fp.trim().to_owned()
    if t != "" {
      let stmt = self.conn.prepare(
        "SELECT 1 FROM form_responses WHERE form_id = ?1 AND client_fingerprint = ?2 LIMIT 1",
      ) catch {
        e => raise @plugin_kit.Internal("has_submitted fp: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, form_id) catch { _ => () }
      stmt.bind(index=2, t) catch { _ => () }
      if (stmt.step() catch { _ => false }) {
        return true
      }
    }
  }
  false
}

///|
fn Store::allocate_unique_receipt_code(
  self : Store,
) -> String raise @plugin_kit.ApiFail {
  for _ in 0..<10 {
    let seed = self.random_hex_sync(4)
    let code = generate_receipt_code(seed)
    let stmt = self.conn.prepare(
      "SELECT 1 FROM form_responses WHERE receipt_code = ?1 LIMIT 1",
    ) catch {
      e => raise @plugin_kit.Internal("receipt check: \{@debug.to_string(e)}")
    }
    let exists = stmt.step() catch { _ => false }
    stmt.finalize() catch { _ => () }
    if !exists {
      return code
    }
  }
  let seed = self.random_hex_sync(4)
  let extra = self.random_hex_sync(1).to_upper()
  generate_receipt_code(seed) + extra
}

///|
pub(all) enum TransactionalSubmitResult {
  Created(FormResponseDTO, Int32)
  QuotaReached(String)
  OptionQuotaFull(String, Map[String, String])
}

///|
/// Transactional response creation using `BEGIN IMMEDIATE`:
/// atomically re-checks total `maxResponses` cap AND per-option `optionQuotas`
/// before inserting the new response, strictly preventing concurrent overselling.
pub fn Store::create_response_transactional(
  self : Store,
  form : FormDTO,
  answers : Map[String, Json],
  submitter_id~ : Int32? = None,
  submitter_name~ : String = "外部访客",
  submitter_avatar~ : String = "",
  is_anonymous~ : Bool = false,
  client_fingerprint~ : String? = None,
) -> TransactionalSubmitResult raise @plugin_kit.ApiFail {
  let mut result : TransactionalSubmitResult = QuotaReached("未执行")

  self.with_immediate_tx(() => {
    let cnt_stmt = self.conn.prepare(
      "SELECT COUNT(*) FROM form_responses WHERE form_id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("tx count: \{@debug.to_string(e)}")
    }
    cnt_stmt.bind(index=1, form.id) catch { _ => () }
    let has_cnt = cnt_stmt.step() catch {
      e => {
        cnt_stmt.finalize() catch { _ => () }
        raise @plugin_kit.Internal("tx count step: \{@debug.to_string(e)}")
      }
    }
    let current_count = if has_cnt { col_int(cnt_stmt, 0) } else { 0 }
    cnt_stmt.finalize() catch { _ => () }

    if form.settings.max_responses is Some(max_r) && current_count >= max_r {
      result = QuotaReached("该表单已达到收集份数上限")
      return
    }

    let usage = self.compute_option_usage(form.id, form.fields)
    let quota_errors = validate_option_quotas(form.fields, answers, usage)
    if !quota_errors.is_empty() {
      result = OptionQuotaFull("部分选项名额已满，请重新选择", quota_errors)
      return
    }

    let id = self.gen_id("rsp")
    let receipt_code = self.allocate_unique_receipt_code()
    let now = @plugin_kit.now_iso()
    let answers_json = Json::object(answers).stringify()

    let eff_uid : Int32? = if is_anonymous { None } else { submitter_id }
    let eff_name = if is_anonymous { "匿名成员" } else { submitter_name }
    let eff_avatar = if is_anonymous { "" } else { submitter_avatar }
    let eff_fp : String? = match client_fingerprint {
      Some(s) => {
        let t = s.trim().to_owned()
        if t == "" { None } else { Some(t) }
      }
      None => None
    }

    let ins = self.conn.prepare(
      "INSERT INTO form_responses (id, form_id, answers_json, submitter_id, submitter_name, submitter_avatar, is_anonymous, client_fingerprint, receipt_code, linked_task_id, linked_project_id, linked_task_title, submitted_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL, NULL, NULL, ?10)",
    ) catch {
      e => raise @plugin_kit.Internal("tx insert resp: \{@debug.to_string(e)}")
    }
    defer (ins.finalize() catch { _ => () })
    ins.bind(index=1, id) catch { _ => () }
    ins.bind(index=2, form.id) catch { _ => () }
    ins.bind(index=3, answers_json) catch { _ => () }
    bind_opt_int(ins, 4, eff_uid)
    ins.bind(index=5, eff_name) catch { _ => () }
    ins.bind(index=6, eff_avatar) catch { _ => () }
    ins.bind(index=7, if is_anonymous { 1L } else { 0L }) catch { _ => () }
    bind_opt_str(ins, 8, eff_fp)
    ins.bind(index=9, receipt_code) catch { _ => () }
    ins.bind(index=10, now) catch { _ => () }
    let _ = ins.step() catch {
      e =>
        raise @plugin_kit.Internal("tx insert resp step: \{@debug.to_string(e)}")
    }

    let created : FormResponseDTO = {
      id,
      form_id: form.id,
      answers,
      submitter_id: eff_uid,
      submitter_name: eff_name,
      submitter_avatar: eff_avatar,
      is_anonymous,
      receipt_code: Some(receipt_code),
      linked_task_id: None,
      linked_project_id: None,
      linked_task_title: None,
      submitted_at: now,
    }
    result = Created(created, current_count + 1)
  })

  result
}

///|
pub fn Store::list_responses(
  self : Store,
  form_id : String,
  keyword~ : String = "",
  page~ : Int32 = 1,
  page_size~ : Int32 = 20,
) -> (Array[FormResponseDTO], Int32, Int32, Int32) raise @plugin_kit.ApiFail {
  let safe_page = if page < 1 { 1 } else { page }
  let safe_size = if page_size < 1 {
    1
  } else if page_size > 100 {
    100
  } else {
    page_size
  }
  let offset = (safe_page - 1) * safe_size

  let kw = keyword.trim().to_owned()
  let total : Int32 = if kw != "" {
    let like = "%\{kw}%"
    let stmt = self.conn.prepare(
      "SELECT COUNT(*) FROM form_responses WHERE form_id = ?1 AND (submitter_name LIKE ?2 OR answers_json LIKE ?3 OR receipt_code LIKE ?4)",
    ) catch {
      e => raise @plugin_kit.Internal("list_responses cnt: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, form_id) catch { _ => () }
    stmt.bind(index=2, like) catch { _ => () }
    stmt.bind(index=3, like) catch { _ => () }
    stmt.bind(index=4, like) catch { _ => () }
    if (stmt.step() catch { _ => false }) { col_int(stmt, 0) } else { 0 }
  } else {
    let stmt = self.conn.prepare(
      "SELECT COUNT(*) FROM form_responses WHERE form_id = ?1",
    ) catch {
      e => raise @plugin_kit.Internal("list_responses cnt: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, form_id) catch { _ => () }
    if (stmt.step() catch { _ => false }) { col_int(stmt, 0) } else { 0 }
  }

  let items : Array[FormResponseDTO] = []
  if kw != "" {
    let like = "%\{kw}%"
    let stmt = self.conn.prepare(
      "SELECT \{RESP_SELECT_COLS} FROM form_responses WHERE form_id = ?1 AND (submitter_name LIKE ?2 OR answers_json LIKE ?3 OR receipt_code LIKE ?4) ORDER BY submitted_at DESC LIMIT ?5 OFFSET ?6",
    ) catch {
      e => raise @plugin_kit.Internal("list_responses: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, form_id) catch { _ => () }
    stmt.bind(index=2, like) catch { _ => () }
    stmt.bind(index=3, like) catch { _ => () }
    stmt.bind(index=4, like) catch { _ => () }
    stmt.bind(index=5, safe_size.to_int64()) catch { _ => () }
    stmt.bind(index=6, offset.to_int64()) catch { _ => () }
    while (stmt.step() catch { _ => false }) {
      items.push(read_response_row(stmt))
    }
  } else {
    let stmt = self.conn.prepare(
      "SELECT \{RESP_SELECT_COLS} FROM form_responses WHERE form_id = ?1 ORDER BY submitted_at DESC LIMIT ?2 OFFSET ?3",
    ) catch {
      e => raise @plugin_kit.Internal("list_responses: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, form_id) catch { _ => () }
    stmt.bind(index=2, safe_size.to_int64()) catch { _ => () }
    stmt.bind(index=3, offset.to_int64()) catch { _ => () }
    while (stmt.step() catch { _ => false }) {
      items.push(read_response_row(stmt))
    }
  }
  (items, total, safe_page, safe_size)
}

///|
pub fn Store::get_response_by_id(
  self : Store,
  form_id : String,
  response_id : String,
) -> FormResponseDTO? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{RESP_SELECT_COLS} FROM form_responses WHERE form_id = ?1 AND id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("get_response_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, form_id) catch { _ => () }
  stmt.bind(index=2, response_id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_response_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_response_by_receipt_code(
  self : Store,
  form_id : String,
  receipt_code : String,
) -> FormResponseDTO? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{RESP_SELECT_COLS} FROM form_responses WHERE form_id = ?1 AND receipt_code = ?2 LIMIT 1",
  ) catch {
    e =>
      raise @plugin_kit.Internal(
        "get_response_by_receipt_code: \{@debug.to_string(e)}",
      )
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, form_id) catch { _ => () }
  stmt.bind(index=2, receipt_code.trim().to_owned().to_upper()) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_response_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::delete_response(
  self : Store,
  form_id : String,
  response_id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "DELETE FROM form_responses WHERE form_id = ?1 AND id = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("delete_response: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, form_id) catch { _ => () }
  stmt.bind(index=2, response_id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  let ch = self.conn.changes() catch { _ => 0L }
  ch > 0L
}

///|
pub fn Store::link_response_task(
  self : Store,
  form_id : String,
  response_id : String,
  task_id : Int32,
  project_id : Int32,
  task_title : String,
) -> FormResponseDTO? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE form_responses SET linked_task_id = ?1, linked_project_id = ?2, linked_task_title = ?3 WHERE form_id = ?4 AND id = ?5",
  ) catch {
    e => raise @plugin_kit.Internal("link_response_task: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, task_id.to_int64()) catch { _ => () }
  stmt.bind(index=2, project_id.to_int64()) catch { _ => () }
  stmt.bind(index=3, task_title) catch { _ => () }
  stmt.bind(index=4, form_id) catch { _ => () }
  stmt.bind(index=5, response_id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  self.get_response_by_id(form_id, response_id)
}

// ============================================================
// Form Statistics & CSV Export
// ============================================================

///|
fn local_date_key(iso : String) -> String {
  match @plugin_kit.parse_iso_to_ms(iso) {
    Some(ms) => {
      // Align with TZ=PRC (UTC+8)
      let dt = @plugin_kit.unix_ms_to_datetime(ms + 8L * 3600L * 1000L)
      "\{dt.year}-\{pad2(dt.month)}-\{pad2(dt.day)}"
    }
    None => if iso.length() >= 10 { iso[:10].to_owned() } else { iso }
  }
}

///|
fn round2(v : Double) -> Double {
  let scaled = (v * 100.0).round()
  scaled / 100.0
}

///|
pub fn Store::get_form_stats_json(
  self : Store,
  form_id : String,
  trend_days~ : Int32 = 7,
) -> Json? raise @plugin_kit.ApiFail {
  let form = match self.get_form_by_id(form_id) {
    Some(f) => f
    None => return None
  }
  let days : Int32 = if trend_days == 14 { 14 } else { 7 }

  let stmt = self.conn.prepare(
    "SELECT answers_json, submitted_at FROM form_responses WHERE form_id = ?1 ORDER BY submitted_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("get_form_stats: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, form_id) catch { _ => () }

  let now_ms = @plugin_kit.now_ms()
  let today_key = local_date_key(@plugin_kit.format_iso_ms(now_ms))
  let trend_map : Map[String, Int32] = Map([])
  let trend_dates : Array[String] = []
  let mut i = days - 1
  while i >= 0 {
    let key = local_date_key(
      @plugin_kit.format_iso_ms(now_ms - i.to_int64() * 86_400_000L),
    )
    trend_dates.push(key)
    trend_map[key] = 0
    i -= 1
  }

  let mut today_responses : Int32 = 0
  let mut total_responses : Int32 = 0
  let parsed_answers : Array[Map[String, Json]] = []

  while (stmt.step() catch { _ => false }) {
    total_responses += 1
    let ans_raw = col_str(stmt, 0)
    let sub_at = col_str(stmt, 1)
    let day_key = local_date_key(sub_at)
    if day_key == today_key {
      today_responses += 1
    }
    if trend_map.get(day_key) is Some(prev) {
      trend_map[day_key] = prev + 1
    }
    parsed_answers.push(parse_answers_str(ans_raw))
  }

  let field_stats : Array[Json] = []
  for field in form.fields {
    if field.ftype == "section" || field.ftype == "page_break" {
      continue
    }
    let vals : Array[Json] = []
    for a in parsed_answers {
      let v = a.get(field.id)
      if !is_answer_empty(v) {
        vals.push(v.unwrap())
      }
    }
    let fobj : Map[String, Json] = Map([])
    fobj["fieldId"] = Json::string(field.id)
    fobj["title"] = Json::string(field.title)
    fobj["type"] = Json::string(field.ftype)
    fobj["answeredCount"] = Json::number(vals.length().to_double())

    if field.ftype == "radio" ||
      field.ftype == "select" ||
      field.ftype == "checkbox" {
      let order : Array[String] = []
      let counts : Map[String, Int32] = Map([])
      if field.options is Some(opts) {
        for opt in opts {
          if !counts.contains(opt) {
            order.push(opt)
            counts[opt] = 0
          }
        }
      }
      if field.allow_other == Some(true) && !counts.contains("其他") {
        order.push("其他")
        counts["其他"] = 0
      }
      let other_texts : Array[String] = []
      for v in vals {
        let items : Array[Json] = match v {
          Array(arr) => arr
          _ => [v]
        }
        for it in items {
          let s = json_value_to_string(it)
          if is_other_option_value(s) {
            if !counts.contains("其他") {
              order.push("其他")
              counts["其他"] = 0
            }
            counts["其他"] = counts.get("其他").unwrap_or(0) + 1
            let txt = extract_other_option_text(s).trim().to_owned()
            if txt != "" {
              other_texts.push(txt)
            }
          } else {
            if !counts.contains(s) {
              order.push(s)
              counts[s] = 0
            }
            counts[s] = counts.get(s).unwrap_or(0) + 1
          }
        }
      }
      let denom = if vals.is_empty() { 1 } else { vals.length() }
      let opt_arr : Array[Json] = []
      for opt in order {
        let cnt = counts.get(opt).unwrap_or(0)
        let pct = ((cnt.to_double() / denom.to_double()) * 100.0).round().to_int()
        let o : Map[String, Json] = Map([])
        o["option"] = Json::string(opt)
        o["count"] = Json::number(cnt.to_double())
        o["percentage"] = Json::number(pct.to_double())
        opt_arr.push(Json::object(o))
      }
      fobj["options"] = Json::array(opt_arr)
      if !other_texts.is_empty() {
        let capped : Array[Json] = []
        for idx in 0..<other_texts.length() {
          if idx >= 10 {
            break
          }
          capped.push(Json::string(other_texts[idx]))
        }
        fobj["otherTexts"] = Json::array(capped)
      }
    } else if field.ftype == "consent" {
      let mut agreed : Int32 = 0
      let mut disagreed : Int32 = 0
      for v in vals {
        let is_yes = match v {
          True | String("true") => true
          Number(n, ..) => n == 1.0
          _ => false
        }
        if is_yes { agreed += 1 } else { disagreed += 1 }
      }
      fobj["agreedCount"] = Json::number(agreed.to_double())
      fobj["disagreedCount"] = Json::number(disagreed.to_double())
      let denom = if vals.is_empty() { 1 } else { vals.length() }
      let o1 : Map[String, Json] = Map([])
      o1["option"] = Json::string("已同意")
      o1["count"] = Json::number(agreed.to_double())
      o1["percentage"] = Json::number(
        ((agreed.to_double() / denom.to_double()) * 100.0).round(),
      )
      let o2 : Map[String, Json] = Map([])
      o2["option"] = Json::string("未勾选")
      o2["count"] = Json::number(disagreed.to_double())
      o2["percentage"] = Json::number(
        ((disagreed.to_double() / denom.to_double()) * 100.0).round(),
      )
      fobj["options"] = Json::array([Json::object(o1), Json::object(o2)])
    } else if field.ftype == "rating" || field.ftype == "number" {
      let nums : Array[Double] = []
      for v in vals {
        if parse_number_json(v) is Some(n) {
          nums.push(n)
        }
      }
      if !nums.is_empty() {
        let mut sum = 0.0
        let mut min_v = nums[0]
        let mut max_v = nums[0]
        for n in nums {
          sum += n
          if n < min_v {
            min_v = n
          }
          if n > max_v {
            max_v = n
          }
        }
        fobj["average"] = Json::number(round2(sum / nums.length().to_double()))
        fobj["min"] = Json::number(min_v)
        fobj["max"] = Json::number(max_v)
      }
      if field.ftype == "rating" {
        let max_s : Int32 = if field.rating_max == Some(10) { 10 } else { 5 }
        fobj["ratingMax"] = Json::number(max_s.to_double())
        let dist : Map[Int32, Int32] = Map([])
        for s in 1..<=max_s {
          dist[s] = 0
        }
        for n in nums {
          let sc = n.to_int()
          if sc.to_double() == n && dist.contains(sc) {
            dist[sc] = dist.get(sc).unwrap_or(0) + 1
          }
        }
        let dist_arr : Array[Json] = []
        for s in 1..<=max_s {
          let d : Map[String, Json] = Map([])
          d["score"] = Json::number(s.to_double())
          d["count"] = Json::number(dist.get(s).unwrap_or(0).to_double())
          dist_arr.push(Json::object(d))
        }
        fobj["ratingDistribution"] = Json::array(dist_arr)
      }
    } else if field.ftype == "image" || field.ftype == "file" {
      let recent : Array[Json] = []
      for idx in 0..<vals.length() {
        if idx >= 5 {
          break
        }
        let txt = format_answer_text(field, Some(vals[idx]))
        if txt != "" {
          recent.push(Json::string(txt))
        } else if vals[idx] is Array(arr) {
          let unit = if field.ftype == "image" { "图片" } else { "文件" }
          recent.push(Json::string("\{arr.length()} 个\{unit}"))
        }
      }
      fobj["recentValues"] = Json::array(recent)
    } else if field.ftype == "signature" {
      let recent : Array[Json] = if !vals.is_empty() {
        [Json::string("已收集 \{vals.length()} 份手写签名")]
      } else {
        []
      }
      fobj["recentValues"] = Json::array(recent)
    } else if field.ftype == "datetime" {
      let recent : Array[Json] = []
      for idx in 0..<vals.length() {
        if idx >= 5 {
          break
        }
        recent.push(
          Json::string(
            json_value_to_string(vals[idx]).replace_all(old="T", new=" "),
          ),
        )
      }
      fobj["recentValues"] = Json::array(recent)
    } else {
      let recent : Array[Json] = []
      for idx in 0..<vals.length() {
        if idx >= 5 {
          break
        }
        recent.push(Json::string(json_value_to_string(vals[idx])))
      }
      fobj["recentValues"] = Json::array(recent)
    }

    field_stats.push(Json::object(fobj))
  }

  let trend_arr : Array[Json] = []
  for date in trend_dates {
    let pt : Map[String, Json] = Map([])
    pt["date"] = Json::string(date)
    pt["count"] = Json::number(trend_map.get(date).unwrap_or(0).to_double())
    trend_arr.push(Json::object(pt))
  }

  let res : Map[String, Json] = Map([])
  res["formId"] = Json::string(form.id)
  res["title"] = Json::string(form.title)
  res["status"] = Json::string(form.status)
  res["totalResponses"] = Json::number(total_responses.to_double())
  res["todayResponses"] = Json::number(today_responses.to_double())
  res["trendDays"] = Json::number(days.to_double())
  res["trend"] = Json::array(trend_arr)
  res["fields"] = Json::array(field_stats)
  Some(Json::object(res))
}

///|
pub fn Store::export_responses_csv(
  self : Store,
  form_id : String,
) -> (String, String)? raise @plugin_kit.ApiFail {
  let form = match self.get_form_by_id(form_id) {
    Some(f) => f
    None => return None
  }
  let stmt = self.conn.prepare(
    "SELECT \{RESP_SELECT_COLS} FROM form_responses WHERE form_id = ?1 ORDER BY submitted_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("export_csv: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, form_id) catch { _ => () }

  let answer_fields : Array[FormField] = []
  for f in form.fields {
    if f.ftype != "section" && f.ftype != "page_break" {
      answer_fields.push(f)
    }
  }

  let header_cells : Array[String] = [
    "回复ID",
    "回执编号",
    "提交时间",
    "提交人",
    "关联任务ID",
  ]
  for f in answer_fields {
    header_cells.push(f.title)
  }

  let lines : Array[String] = [
    header_cells.map(@plugin_kit.csv_escape).join(","),
  ]

  while (stmt.step() catch { _ => false }) {
    let r = read_response_row(stmt)
    let cells : Array[String] = [
      r.id,
      r.receipt_code.unwrap_or(""),
      r.submitted_at,
      if r.is_anonymous { "匿名成员" } else { r.submitter_name },
      match r.linked_task_id {
        Some(tid) => tid.to_string()
        None => ""
      },
    ]
    for f in answer_fields {
      cells.push(format_answer_text(f, r.answers.get(f.id), sep="; "))
    }
    lines.push(cells.map(@plugin_kit.csv_escape).join(","))
  }

  let safe_title = @plugin_kit.sanitize_filename(form.title, fallback="forms")
  let clipped = if safe_title.length() > 40 {
    safe_title[:40].to_owned()
  } else {
    safe_title
  }
  let filename = "\{clipped}_responses.csv"
  let csv = "\u{FEFF}" + lines.join("\r\n")
  Some((filename, csv))
}

// ============================================================
// Uploaded Files Persistence
// ============================================================

///|
pub fn Store::save_uploaded_file_record(
  self : Store,
  rec : UploadedFileRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO uploaded_files (id, form_id, field_id, kind, original_name, stored_name, mime_type, size, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
  ) catch {
    e => raise @plugin_kit.Internal("save_uploaded_file: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, rec.id) catch { _ => () }
  bind_opt_str(stmt, 2, rec.form_id)
  bind_opt_str(stmt, 3, rec.field_id)
  stmt.bind(index=4, rec.kind) catch { _ => () }
  stmt.bind(index=5, rec.original_name) catch { _ => () }
  stmt.bind(index=6, rec.stored_name) catch { _ => () }
  stmt.bind(index=7, rec.mime_type) catch { _ => () }
  stmt.bind(index=8, rec.size.to_int64()) catch { _ => () }
  stmt.bind(index=9, rec.created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal(
        "save_uploaded_file step: \{@debug.to_string(e)}",
      )
  }
}

///|
fn is_valid_upload_id(id : String) -> Bool {
  if !id.has_prefix("upl_") || id.length() != 24 {
    return false
  }
  for i in 4..<24 {
    let c = id[i]
    let hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')
    if !hex {
      return false
    }
  }
  true
}

///|
pub fn Store::get_uploaded_file_record(
  self : Store,
  id : String,
) -> UploadedFileRecord? raise @plugin_kit.ApiFail {
  if !is_valid_upload_id(id) {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT id, form_id, field_id, kind, original_name, stored_name, mime_type, size, created_at FROM uploaded_files WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_uploaded_file: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if !(stmt.step() catch { _ => false }) {
    return None
  }
  Some({
    id: col_str(stmt, 0),
    form_id: col_opt_str(stmt, 1),
    field_id: col_opt_str(stmt, 2),
    kind: col_str(stmt, 3),
    original_name: col_str(stmt, 4),
    stored_name: col_str(stmt, 5),
    mime_type: col_str(stmt, 6),
    size: col_int(stmt, 7),
    created_at: col_str(stmt, 8),
  })
}

// ============================================================
// Settings & Unread Counts (Bot Config + Menu Badge)
// ============================================================

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT key, value FROM sys_settings WHERE key IN ('bot_userid', 'bot_token', 'bot_name')",
  ) catch {
    e => raise @plugin_kit.Internal("get_bot_config: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let mut userid : Int32? = None
  let mut token : String? = None
  let mut name = DEFAULT_BOT_NAME
  while (stmt.step() catch { _ => false }) {
    let k = col_str(stmt, 0)
    let v = col_str(stmt, 1).trim().to_owned()
    if k == "bot_userid" {
      let n = @string.parse_int(v) catch { _ => 0 }
      if n > 0 {
        userid = Some(n)
      }
    } else if k == "bot_token" {
      if v != "" {
        token = Some(v)
      }
    } else if k == "bot_name" {
      if v != "" {
        name = v
      }
    }
  }
  { userid, token, name }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  self.with_immediate_tx(() => {
    let upsert = (k : String, v : String) => {
      let stmt = self.conn.prepare(
        "INSERT INTO sys_settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ) catch {
        e => raise @plugin_kit.Internal("set_bot_config: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      stmt.bind(index=1, k) catch { _ => () }
      stmt.bind(index=2, v) catch { _ => () }
      let _ = stmt.step() catch { _ => false }
    }
    if cfg.userid is Some(uid) {
      upsert("bot_userid", uid.to_string())
    }
    if cfg.token is Some(tok) {
      upsert("bot_token", tok)
    }
    upsert("bot_name", cfg.name)
  })
}

///|
pub fn Store::increment_user_unread_count(
  self : Store,
  userid : Int32,
) -> Int32 raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let ins = self.conn.prepare(
    "INSERT INTO user_unread_counts (userid, unread_count, updated_at) VALUES (?1, 1, ?2) ON CONFLICT(userid) DO UPDATE SET unread_count = user_unread_counts.unread_count + 1, updated_at = excluded.updated_at",
  ) catch {
    e => raise @plugin_kit.Internal("inc_unread: \{@debug.to_string(e)}")
  }
  defer (ins.finalize() catch { _ => () })
  ins.bind(index=1, userid.to_int64()) catch { _ => () }
  ins.bind(index=2, now) catch { _ => () }
  let _ = ins.step() catch { _ => false }

  let sel = self.conn.prepare(
    "SELECT unread_count FROM user_unread_counts WHERE userid = ?1",
  ) catch {
    _ => return 1
  }
  defer (sel.finalize() catch { _ => () })
  sel.bind(index=1, userid.to_int64()) catch { _ => () }
  if (sel.step() catch { _ => false }) { col_int(sel, 0) } else { 1 }
}

///|
pub fn Store::clear_user_unread_count(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = self.conn.prepare(
    "INSERT INTO user_unread_counts (userid, unread_count, updated_at) VALUES (?1, 0, ?2) ON CONFLICT(userid) DO UPDATE SET unread_count = 0, updated_at = excluded.updated_at",
  ) catch {
    e => raise @plugin_kit.Internal("clear_unread: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, userid.to_int64()) catch { _ => () }
  stmt.bind(index=2, now) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}
