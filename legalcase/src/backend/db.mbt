///|
/// SQLite WAL persistence layer for Legal Case (案件管理):
/// Schema initialization, query helpers, and realistic Chinese legal case seed data.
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
fn col_i64(stmt : @sqlite3.Statement, index : Int32) -> Int64 {
  let v : @sqlite3.Value = stmt.column(index~) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(i) => i
    @sqlite3.Real(d) => d.to_int64()
    @sqlite3.Text(s) => @string.parse_int64(s) catch { _ => 0L }
    _ => 0L
  }
}

///|
fn col_bool(stmt : @sqlite3.Statement, index : Int32) -> Bool {
  col_i64(stmt, index) != 0L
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
fn bind_i64(stmt : @sqlite3.Statement, index : Int32, val : Int64) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(val)) catch { _ => () }
}

///|
fn bind_bool(stmt : @sqlite3.Statement, index : Int32, val : Bool) -> Unit {
  stmt.bind(index~, @sqlite3.Integer(if val { 1L } else { 0L })) catch { _ => () }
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
fn finish_stmt(stmt : @sqlite3.Statement) -> Unit {
  stmt.finalize() catch { _ => () }
}

///|
fn scalar_i64(
  conn : @sqlite3.Connection,
  sql : String,
) -> Int64 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, sql)
  let mut out = 0L
  try {
    if stmt.step() {
      out = col_i64(stmt, 0)
    }
  } catch {
    e => {
      finish_stmt(stmt)
      raise @plugin_kit.Internal("SQL scalar failed: \{@debug.to_string(e)}")
    }
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::open(
  path : String,
  skip_seed~ : Bool = false,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(path) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to open SQLite database '\{path}': \{@debug.to_string(e)}",
      )
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 8000;",
  )
  let store : Store = { conn, }
  store.init_schema()
  store.seed_holidays_if_empty()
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
fn Store::init_schema(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS meta_kv (
    #|  k TEXT PRIMARY KEY,
    #|  v TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS cases (
    #|  id TEXT PRIMARY KEY,
    #|  case_no TEXT NOT NULL UNIQUE,
    #|  external_docket_no TEXT NOT NULL DEFAULT '',
    #|  title TEXT NOT NULL,
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  case_type TEXT NOT NULL DEFAULT 'dispute',
    #|  jurisdiction TEXT NOT NULL DEFAULT '中国大陆',
    #|  forum TEXT NOT NULL DEFAULT '',
    #|  dispute_amount_cents INTEGER NOT NULL DEFAULT 0,
    #|  currency TEXT NOT NULL DEFAULT 'CNY',
    #|  stage TEXT NOT NULL DEFAULT 'intake',
    #|  status TEXT NOT NULL DEFAULT 'intake',
    #|  priority TEXT NOT NULL DEFAULT 'normal',
    #|  privilege_level TEXT NOT NULL DEFAULT 'confidential',
    #|  strategy_notes TEXT NOT NULL DEFAULT '',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  urgent_deadline TEXT NOT NULL DEFAULT '',
    #|  hearing_date TEXT NOT NULL DEFAULT '',
    #|  retention_until TEXT NOT NULL DEFAULT '',
    #|  fee_reference TEXT NOT NULL DEFAULT '',
    #|  closing_summary TEXT NOT NULL DEFAULT '',
    #|  closing_package_json TEXT NOT NULL DEFAULT '',
    #|  external_source_system TEXT NOT NULL DEFAULT '',
    #|  external_source_id TEXT NOT NULL DEFAULT '',
    #|  external_source_version TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status, stage);
    #|CREATE INDEX IF NOT EXISTS idx_cases_jurisdiction ON cases(jurisdiction);
    #|CREATE INDEX IF NOT EXISTS idx_cases_owner ON cases(owner_userid);
    #|CREATE TABLE IF NOT EXISTS parties (
    #|  id TEXT PRIMARY KEY,
    #|  case_id TEXT NOT NULL,
    #|  role TEXT NOT NULL DEFAULT 'applicant',
    #|  name TEXT NOT NULL,
    #|  entity_type TEXT NOT NULL DEFAULT 'company',
    #|  identifier TEXT NOT NULL DEFAULT '',
    #|  contact_info TEXT NOT NULL DEFAULT '',
    #|  is_adverse INTEGER NOT NULL DEFAULT 0,
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_parties_case ON parties(case_id);
    #|CREATE INDEX IF NOT EXISTS idx_parties_name ON parties(name);
    #|CREATE TABLE IF NOT EXISTS conflict_checks (
    #|  id TEXT PRIMARY KEY,
    #|  case_id TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  matched_case_id TEXT NOT NULL DEFAULT '',
    #|  matched_case_no TEXT NOT NULL DEFAULT '',
    #|  matched_party_name TEXT NOT NULL DEFAULT '',
    #|  match_reason TEXT NOT NULL DEFAULT '',
    #|  risk_level TEXT NOT NULL DEFAULT 'low',
    #|  checked_by INTEGER NOT NULL DEFAULT 0,
    #|  checked_by_name TEXT NOT NULL DEFAULT '',
    #|  reviewer_userid INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  resolution_notes TEXT NOT NULL DEFAULT '',
    #|  resolved_at TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_conflict_case ON conflict_checks(case_id, status);
    #|CREATE TABLE IF NOT EXISTS case_members (
    #|  id TEXT PRIMARY KEY,
    #|  case_id TEXT NOT NULL,
    #|  userid INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL DEFAULT 'co_counsel',
    #|  can_view_privileged INTEGER NOT NULL DEFAULT 0,
    #|  can_export INTEGER NOT NULL DEFAULT 0,
    #|  can_share INTEGER NOT NULL DEFAULT 0,
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  revoked_at TEXT NOT NULL DEFAULT '',
    #|  assigned_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_case_member_uniq ON case_members(case_id, userid);
    #|CREATE TABLE IF NOT EXISTS deadlines (
    #|  id TEXT PRIMARY KEY,
    #|  case_id TEXT NOT NULL,
    #|  deadline_key TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT 'statutory',
    #|  calendar_code TEXT NOT NULL DEFAULT 'CN_STATUTORY',
    #|  base_date TEXT NOT NULL DEFAULT '',
    #|  statutory_days INTEGER NOT NULL DEFAULT 0,
    #|  due_date TEXT NOT NULL,
    #|  grace_days INTEGER NOT NULL DEFAULT 0,
    #|  effective_due_date TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  pause_reason TEXT NOT NULL DEFAULT '',
    #|  paused_at TEXT NOT NULL DEFAULT '',
    #|  version_no INTEGER NOT NULL DEFAULT 1,
    #|  previous_due_date TEXT NOT NULL DEFAULT '',
    #|  change_reason TEXT NOT NULL DEFAULT '',
    #|  reminder_sent_count INTEGER NOT NULL DEFAULT 0,
    #|  escalated_at TEXT NOT NULL DEFAULT '',
    #|  acknowledged_by INTEGER NOT NULL DEFAULT 0,
    #|  acknowledged_at TEXT NOT NULL DEFAULT '',
    #|  assigned_userid INTEGER NOT NULL DEFAULT 0,
    #|  assigned_name TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_deadlines_case ON deadlines(case_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_deadlines_due ON deadlines(effective_due_date, status);
    #|CREATE TABLE IF NOT EXISTS evidence_items (
    #|  id TEXT PRIMARY KEY,
    #|  case_id TEXT NOT NULL,
    #|  evidence_no TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT 'electronic',
    #|  source TEXT NOT NULL,
    #|  collected_at TEXT NOT NULL,
    #|  custodian TEXT NOT NULL DEFAULT '',
    #|  preservation_status TEXT NOT NULL DEFAULT 'collected',
    #|  sha256_hash TEXT NOT NULL,
    #|  duplicate_of_id TEXT NOT NULL DEFAULT '',
    #|  duplicate_of_no TEXT NOT NULL DEFAULT '',
    #|  privilege_level TEXT NOT NULL DEFAULT 'confidential',
    #|  file_key TEXT NOT NULL DEFAULT '',
    #|  file_name TEXT NOT NULL DEFAULT '',
    #|  file_size INTEGER NOT NULL DEFAULT 0,
    #|  file_mime TEXT NOT NULL DEFAULT '',
    #|  notes TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_evidence_case ON evidence_items(case_id);
    #|CREATE INDEX IF NOT EXISTS idx_evidence_hash ON evidence_items(sha256_hash);
    #|CREATE TABLE IF NOT EXISTS documents (
    #|  id TEXT PRIMARY KEY,
    #|  case_id TEXT NOT NULL,
    #|  doc_no TEXT NOT NULL,
    #|  title TEXT NOT NULL,
    #|  doc_type TEXT NOT NULL DEFAULT 'pleading',
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  privilege_level TEXT NOT NULL DEFAULT 'confidential',
    #|  current_revision_no INTEGER NOT NULL DEFAULT 1,
    #|  is_external_visible INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_documents_case ON documents(case_id, status);
    #|CREATE TABLE IF NOT EXISTS document_revisions (
    #|  id TEXT PRIMARY KEY,
    #|  document_id TEXT NOT NULL,
    #|  case_id TEXT NOT NULL,
    #|  revision_no INTEGER NOT NULL,
    #|  change_summary TEXT NOT NULL DEFAULT '',
    #|  content_text TEXT NOT NULL DEFAULT '',
    #|  file_key TEXT NOT NULL DEFAULT '',
    #|  file_name TEXT NOT NULL DEFAULT '',
    #|  file_size INTEGER NOT NULL DEFAULT 0,
    #|  file_mime TEXT NOT NULL DEFAULT '',
    #|  sha256_hash TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'draft',
    #|  is_correction_of_rev INTEGER NOT NULL DEFAULT 0,
    #|  privilege_level TEXT NOT NULL DEFAULT 'confidential',
    #|  reviewer_userid INTEGER NOT NULL DEFAULT 0,
    #|  reviewer_name TEXT NOT NULL DEFAULT '',
    #|  review_comment TEXT NOT NULL DEFAULT '',
    #|  reviewed_at TEXT NOT NULL DEFAULT '',
    #|  issued_at TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_rev_uniq ON document_revisions(document_id, revision_no);
    #|CREATE TABLE IF NOT EXISTS external_grants (
    #|  id TEXT PRIMARY KEY,
    #|  case_id TEXT NOT NULL,
    #|  token TEXT NOT NULL UNIQUE,
    #|  counsel_name TEXT NOT NULL,
    #|  firm_name TEXT NOT NULL DEFAULT '',
    #|  counsel_email TEXT NOT NULL DEFAULT '',
    #|  scope TEXT NOT NULL DEFAULT 'upload_receipts',
    #|  allowed_doc_ids TEXT NOT NULL DEFAULT '[]',
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  expires_at TEXT NOT NULL,
    #|  revoked_at TEXT NOT NULL DEFAULT '',
    #|  revoked_by INTEGER NOT NULL DEFAULT 0,
    #|  access_count INTEGER NOT NULL DEFAULT 0,
    #|  last_accessed_at TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_ext_grants_case ON external_grants(case_id, status);
    #|CREATE TABLE IF NOT EXISTS external_submissions (
    #|  id TEXT PRIMARY KEY,
    #|  grant_id TEXT NOT NULL,
    #|  case_id TEXT NOT NULL,
    #|  submitter_name TEXT NOT NULL,
    #|  submission_type TEXT NOT NULL DEFAULT 'receipt',
    #|  title TEXT NOT NULL,
    #|  content TEXT NOT NULL DEFAULT '',
    #|  file_key TEXT NOT NULL DEFAULT '',
    #|  file_name TEXT NOT NULL DEFAULT '',
    #|  file_size INTEGER NOT NULL DEFAULT 0,
    #|  sha256_hash TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (grant_id) REFERENCES external_grants(id) ON DELETE CASCADE,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE TABLE IF NOT EXISTS case_events (
    #|  id TEXT PRIMARY KEY,
    #|  case_id TEXT NOT NULL,
    #|  event_type TEXT NOT NULL,
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  actor_role TEXT NOT NULL DEFAULT '',
    #|  summary TEXT NOT NULL,
    #|  payload_json TEXT NOT NULL DEFAULT '{}',
    #|  is_preservation_event INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_case_events_case ON case_events(case_id, created_at);
    #|CREATE TABLE IF NOT EXISTS attachments (
    #|  file_key TEXT PRIMARY KEY,
    #|  sha256_hash TEXT NOT NULL,
    #|  storage_path TEXT NOT NULL,
    #|  original_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL DEFAULT 0,
    #|  case_id TEXT NOT NULL DEFAULT '',
    #|  entity_type TEXT NOT NULL DEFAULT 'case',
    #|  entity_id TEXT NOT NULL DEFAULT '',
    #|  privilege_level TEXT NOT NULL DEFAULT 'confidential',
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_attachments_hash ON attachments(sha256_hash);
    #|CREATE INDEX IF NOT EXISTS idx_attachments_case ON attachments(case_id);
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  key_hash TEXT PRIMARY KEY,
    #|  endpoint TEXT NOT NULL,
    #|  userid INTEGER NOT NULL DEFAULT 0,
    #|  payload_hash TEXT NOT NULL,
    #|  status_code INTEGER NOT NULL,
    #|  response_json TEXT NOT NULL,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS outbox_notifications (
    #|  id TEXT PRIMARY KEY,
    #|  dedup_key TEXT NOT NULL UNIQUE,
    #|  case_id TEXT NOT NULL DEFAULT '',
    #|  target_userid INTEGER NOT NULL DEFAULT 0,
    #|  channel TEXT NOT NULL DEFAULT 'bot_dm',
    #|  title TEXT NOT NULL,
    #|  body TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  attempts INTEGER NOT NULL DEFAULT 0,
    #|  last_error TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  sent_at TEXT NOT NULL DEFAULT ''
    #|);
    #|CREATE TABLE IF NOT EXISTS saved_views (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL DEFAULT 0,
    #|  name TEXT NOT NULL,
    #|  filters_json TEXT NOT NULL,
    #|  is_shared INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS statutory_holidays (
    #|  calendar_code TEXT NOT NULL,
    #|  holiday_date TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  PRIMARY KEY (calendar_code, holiday_date)
    #|);
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL,
    #|  can_export_privileged INTEGER NOT NULL DEFAULT 0,
    #|  can_share_external INTEGER NOT NULL DEFAULT 0,
    #|  is_active INTEGER NOT NULL DEFAULT 1,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_role_bindings_uniq ON role_bindings(userid, role);
  exec_sql(self.conn, schema)
}

///|
fn Store::seed_holidays_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM statutory_holidays")
  if cnt > 0L {
    return
  }
  let holidays : Array[(String, String, String)] = [
    // CN_STATUTORY 2026 & 2027 key public holidays
    ("CN_STATUTORY", "2026-01-01", "元旦"),
    ("CN_STATUTORY", "2026-02-17", "春节"),
    ("CN_STATUTORY", "2026-02-18", "春节"),
    ("CN_STATUTORY", "2026-02-19", "春节"),
    ("CN_STATUTORY", "2026-04-05", "清明节"),
    ("CN_STATUTORY", "2026-04-06", "清明节调休"),
    ("CN_STATUTORY", "2026-05-01", "劳动节"),
    ("CN_STATUTORY", "2026-05-04", "劳动节调休"),
    ("CN_STATUTORY", "2026-05-05", "劳动节调休"),
    ("CN_STATUTORY", "2026-06-19", "端午节"),
    ("CN_STATUTORY", "2026-09-25", "中秋节"),
    ("CN_STATUTORY", "2026-10-01", "国庆节"),
    ("CN_STATUTORY", "2026-10-02", "国庆节"),
    ("CN_STATUTORY", "2026-10-05", "国庆节调休"),
    ("CN_STATUTORY", "2026-10-06", "国庆节调休"),
    ("CN_STATUTORY", "2026-10-07", "国庆节调休"),
    ("CN_STATUTORY", "2027-01-01", "元旦"),
    ("CN_STATUTORY", "2027-02-06", "春节"),
    ("CN_STATUTORY", "2027-02-08", "春节"),
    ("CN_STATUTORY", "2027-05-01", "劳动节"),
    ("CN_STATUTORY", "2027-05-03", "劳动节调休"),
    // HK_STATUTORY 2026 key public holidays
    ("HK_STATUTORY", "2026-01-01", "New Year Day"),
    ("HK_STATUTORY", "2026-05-01", "Labour Day"),
    ("HK_STATUTORY", "2026-06-19", "Tuen Ng Festival"),
    ("HK_STATUTORY", "2026-07-01", "HKSAR Establishment Day"),
    ("HK_STATUTORY", "2026-10-01", "National Day"),
    ("HK_STATUTORY", "2026-12-25", "Christmas Day"),
    // US_FEDERAL 2026 key public holidays
    ("US_FEDERAL", "2026-01-01", "New Year's Day"),
    ("US_FEDERAL", "2026-05-25", "Memorial Day"),
    ("US_FEDERAL", "2026-07-03", "Independence Day (Observed)"),
    ("US_FEDERAL", "2026-09-07", "Labor Day"),
    ("US_FEDERAL", "2026-11-26", "Thanksgiving Day"),
    ("US_FEDERAL", "2026-12-25", "Christmas Day"),
  ]
  for h in holidays {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT OR IGNORE INTO statutory_holidays (calendar_code, holiday_date, name) VALUES (?, ?, ?)",
    )
    bind_str(stmt, 1, h.0)
    bind_str(stmt, 2, h.1)
    bind_str(stmt, 3, h.2)
    step_and_finalize(stmt)
  }
}

///|
/// Rich Chinese demonstration seed data covering PRD §03.6 exact scenario & all workflow states:
/// - LC-2026-0088: 华南区劳动争议，申请人“星河科技”，对方“陈某”，中国大陆，开庭日 2026-06-12，负责人赵律师
/// - LC-2026-0091: 利益冲突命中冻结（conflict_hold）
/// - LC-2026-0076: 待结案但缺少判决书（pending_close -> demonstrates closure checklist gate）
/// - LC-2025-0042: 已归档结案（closed -> demonstrates read-only closing package & preservation events）
/// - LC-2026-0082: 跨境商业仲裁（香港 / stayed）
/// - LC-2026-0095: 商标异议复审（opened / urgent statutory deadline）
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM cases")
  if cnt > 0L {
    return
  }
  let now = "2026-05-18T09:30:00.000Z"

  // 1. Seed 6 representative cases
  let seed_sql =
    #|INSERT INTO cases (
    #|  id, case_no, external_docket_no, title, summary, case_type, jurisdiction, forum,
    #|  dispute_amount_cents, currency, stage, status, priority, privilege_level, strategy_notes,
    #|  owner_userid, owner_name, urgent_deadline, hearing_date, retention_until, fee_reference,
    #|  closing_summary, closing_package_json, external_source_system, external_source_id, external_source_version,
    #|  created_by, created_at, updated_at, version
    #|) VALUES
    #|('case_0088', 'LC-2026-0088', '穗天劳人仲案〔2026〕第1428号',
    #| '华南区劳动争议：星河科技与陈某竞业限制及经济补偿纠纷',
    #| '前华南区研发总监陈某离职后入职同业竞争企业并主张未足额支付竞业补偿及年终奖。申请人星河科技已提供竞业限制协议、按月银行转账流水及公证取证材料，拟于 2026-06-12 开庭审理。',
    #| 'labor', '中国大陆', '广州市天河区劳动人事争议仲裁委员会',
    #| 68000000, 'CNY', 'hearing', 'active', 'urgent', 'attorney_client',
    #| '【内部保密策略】核心抗辩逻辑：1) 举证2025-11至2026-04连续6个月按月足额发放竞业限制补偿金银行电子回单；2) 提交公证处对陈某在竞品公司公开技术分享会的网页保全公证书；3) 如仲裁庭主持调解，经济补偿让步底线控制在18万元以内，但须坚持继续履行竞业义务至期满。',
    #| 101, '赵律师', '2026-06-05', '2026-06-12', '2031-06-30', 'FEE-2026-0088',
    #| '', '', 'HR-CasePortal', 'HR-DISP-2026-019', 'v2',
    #| 101, '2026-04-20T08:15:00.000Z', '2026-05-18T09:30:00.000Z', 3),
    #|('case_0091', 'LC-2026-0091', '',
    #| '华东区软件许可侵权及违约索赔预立项',
    #| '星河科技拟就工业视觉算法 SDK 超范围部署事宜向启明智造提起违约与著作权侵权之诉。系统自动利益冲突筛查命中历史顾问客户“启明智造”，已自动冻结立项等待合规审查官裁定。',
    #| 'ip', '中国大陆', '上海知识产权法院',
    #| 245000000, 'CNY', 'conflict_review', 'conflict_hold', 'high', 'attorney_client',
    #| '【合规冻结前保密备注】如冲突审查获准豁免，需立即申请诉前行为保全并固定客户现场部署日志。',
    #| 102, '沈律师', '2026-06-20', '', '', '',
    #| '', '', 'CRM-Contract', 'CTR-2024-8812', 'v1',
    #| 102, '2026-05-15T14:20:00.000Z', '2026-05-18T09:00:00.000Z', 1),
    #|('case_0076', 'LC-2026-0076', '（2026）粤0305民初4912号',
    #| '供应链精密结构件交付违约赔偿案',
    #| '星河科技诉宏达精密制造未按期交付定制外壳导致产线停工。一审庭审及全部举证期限已完成，案件处于待结案复核阶段，尚缺法院正式生效判决书/和解书入库方可完成结案归档。',
    #| 'contract', '中国大陆', '深圳市南山区人民法院',
    #| 132000000, 'CNY', 'judgment', 'pending_close', 'high', 'confidential',
    #| '已口头获知一审支持我方违约金主张 96 万元，待领取加盖院印的书面民事判决书并登记归档后即可结案。',
    #| 101, '赵律师', '', '2026-04-28', '2032-12-31', 'FEE-2026-0076',
    #| '', '', 'ERP-SCM', 'PO-2025-7741', 'v3',
    #| 101, '2026-02-10T10:00:00.000Z', '2026-05-16T17:45:00.000Z', 4),
    #|('case_0042', 'LC-2025-0042', '（2025）沪0115民初18820号',
    #| '商业秘密保护与软件著作权确权专项',
    #| '针对启明智造联合研发项目中的核心代码权属与保密边界确认，已达成生效民事调解书并完成全部档案核验，进入十年法定只读保全归档期。',
    #| 'ip', '中国大陆', '上海市浦东新区人民法院',
    #| 90000000, 'CNY', 'archive', 'closed', 'normal', 'work_product',
    #| '已签署附保密条款的司法确认调解协议，原件存于法务档案柜 B-04。',
    #| 103, '周律师', '', '2025-11-18', '2035-12-31', 'FEE-2025-0042',
    #| '已按司法确认调解书履行完毕，全套证据原件及公证书完成十年保全归档。',
    #| '{"caseNo":"LC-2025-0042","closedAt":"2026-01-12T11:00:00.000Z","closedBy":"周律师","retentionUntil":"2035-12-31","feeReference":"FEE-2025-0042","evidenceCount":2,"dispositionDoc":"DOC-0042-01 民事调解书（生效版）","readOnly":true}',
    #| '', '', '',
    #| 103, '2025-07-08T09:00:00.000Z', '2026-01-12T11:00:00.000Z', 6),
    #|('case_0082', 'LC-2026-0082', 'HKIAC/A26041',
    #| '亚太区云服务年度框架协议跨境仲裁案',
    #| '涉及香港及新加坡主体之 SaaS 订阅计费与 SLA 违约金争议，双方于 2026-05-10 向香港国际仲裁中心申请中止审理 30 日以推进商业和解方案。',
    #| 'commercial', '香港', '香港国际仲裁中心 (HKIAC)',
    #| 380000000, 'HKD', 'discovery', 'stayed', 'high', 'attorney_client',
    #| '和解谈判窗口期内暂缓文件披露（Document Production），若 2026-06-10 前未签和解协议即恢复仲裁程序。',
    #| 102, '沈律师', '2026-06-22', '2026-08-14', '2033-12-31', 'FEE-2026-0082',
    #| '', '', '', '', '',
    #| 102, '2026-03-04T11:30:00.000Z', '2026-05-10T16:10:00.000Z', 2),
    #|('case_0095', 'LC-2026-0095', '商评字〔2026〕第000084129号',
    #| '“星河智联”第9类商标异议复审行政程序',
    #| '针对近似商标抢注提出异议复审，需在法定补证期限内向国家知识产权局商标评审委员会提交在先使用证据汇编。',
    #| 'compliance', '中国大陆', '国家知识产权局商标评审委员会',
    #| 35000000, 'CNY', 'pleading', 'opened', 'urgent', 'confidential',
    #| '重点整理 2023-2025 年参展合同、软件著作权登记证及全国经销商销售发票形成完整证据链。',
    #| 101, '赵律师', '2026-05-25', '', '2031-12-31', 'FEE-2026-0095',
    #| '', '', '', '', '',
    #| 101, '2026-05-08T10:20:00.000Z', '2026-05-18T08:45:00.000Z', 1);
  exec_sql(self.conn, seed_sql)

  // 2. Seed parties (including exact PRD entities: 星河科技, 陈某, and conflict target 启明智造)
  let parties_sql =
    #|INSERT INTO parties (id, case_id, role, name, entity_type, identifier, contact_info, is_adverse, notes, created_at) VALUES
    #|('pty_01', 'case_0088', 'applicant', '星河科技', 'company', '91440101MA5D8821X4', '法务部 020-88901234', 0, '申请人（华南区总部主体）', '2026-04-20T08:15:00.000Z'),
    #|('pty_02', 'case_0088', 'respondent', '陈某', 'individual', '4401061989****381X', '代理律师转达', 1, '原华南区研发总监，竞业协议签署方', '2026-04-20T08:15:00.000Z'),
    #|('pty_03', 'case_0088', 'counsel_firm', '金诚同达（广州）律师事务所', 'company', '31440000MD019821X0', '林律师 lin@jtn-demo.example', 0, '外聘出庭代理律所', '2026-04-22T09:00:00.000Z'),
    #|('pty_04', 'case_0091', 'plaintiff', '星河科技', 'company', '91440101MA5D8821X4', '法务部', 0, '拟起诉主体', '2026-05-15T14:20:00.000Z'),
    #|('pty_05', 'case_0091', 'defendant', '启明智造', 'company', '91310115MA1K9902B7', '上海张江高科园区', 1, '利益冲突命中对象：历史案件 LC-2025-0042 顾问主体', '2026-05-15T14:20:00.000Z'),
    #|('pty_06', 'case_0076', 'plaintiff', '星河科技', 'company', '91440101MA5D8821X4', '法务部', 0, '采购方', '2026-02-10T10:00:00.000Z'),
    #|('pty_07', 'case_0076', 'defendant', '宏达精密制造', 'company', '91440300MA5E7731Q2', '深圳市宝安区', 1, '违约供应商', '2026-02-10T10:00:00.000Z'),
    #|('pty_08', 'case_0042', 'applicant', '启明智造', 'company', '91310115MA1K9902B7', '法务联络人', 0, '历史合作与确权主方', '2025-07-08T09:00:00.000Z'),
    #|('pty_09', 'case_0082', 'claimant', '星河科技（香港）有限公司', 'company', 'HK-CR-2984120', '香港中环', 0, '仲裁申请人', '2026-03-04T11:30:00.000Z'),
    #|('pty_10', 'case_0082', 'respondent', 'Pacific Cloud Ventures Pte. Ltd.', 'company', 'SG-UEN-201933102K', 'Singapore Marina Bay', 1, '仲裁被申请人', '2026-03-04T11:30:00.000Z'),
    #|('pty_11', 'case_0095', 'applicant', '星河科技', 'company', '91440101MA5D8821X4', '知产组', 0, '异议复审申请人', '2026-05-08T10:20:00.000Z');
  exec_sql(self.conn, parties_sql)

  // 3. Seed conflict checks (LC-2026-0088 cleared, LC-2026-0091 HIT!)
  let conflict_sql =
    #|INSERT INTO conflict_checks (
    #|  id, case_id, status, matched_case_id, matched_case_no, matched_party_name,
    #|  match_reason, risk_level, checked_by, checked_by_name, reviewer_userid, reviewer_name,
    #|  resolution_notes, resolved_at, created_at
    #|) VALUES
    #|('chk_0088', 'case_0088', 'cleared', '', '', '', '自动检索全库当事人及统一社会信用代码，无利益冲突命中。', 'low', 101, '赵律师', 104, '合规官-许晴', '确认无利益冲突，准予立项。', '2026-04-20T10:00:00.000Z', '2026-04-20T08:16:00.000Z'),
    #|('chk_0091', 'case_0091', 'hit', 'case_0042', 'LC-2025-0042', '启明智造', '对方当事人“启明智造”（91310115MA1K9902B7）在历史案件 LC-2025-0042 中曾作为我方关联主体，存在直接利益冲突风险。', 'high', 102, '沈律师', 0, '', '', '', '2026-05-15T14:21:00.000Z'),
    #|('chk_0076', 'case_0076', 'cleared', '', '', '', '未检出历史代理或关联利益冲突。', 'low', 101, '赵律师', 104, '合规官-许晴', '审核通过。', '2026-02-10T11:30:00.000Z', '2026-02-10T10:05:00.000Z'),
    #|('chk_0082', 'case_0082', 'cleared', '', '', '', '跨境主体筛查无冲突命中。', 'low', 102, '沈律师', 104, '合规官-许晴', '审核通过。', '2026-03-04T15:00:00.000Z', '2026-03-04T11:35:00.000Z'),
    #|('chk_0095', 'case_0095', 'cleared', '', '', '', '无利益冲突命中。', 'low', 101, '赵律师', 104, '合规官-许晴', '行政复审程序无利益冲突。', '2026-05-08T11:00:00.000Z', '2026-05-08T10:25:00.000Z');
  exec_sql(self.conn, conflict_sql)

  // 4. Seed case members
  let members_sql =
    #|INSERT INTO case_members (id, case_id, userid, user_name, role, can_view_privileged, can_export, can_share, is_active, revoked_at, assigned_by, created_at) VALUES
    #|('mem_01', 'case_0088', 101, '赵律师', 'owner', 1, 1, 1, 1, '', 101, '2026-04-20T10:05:00.000Z'),
    #|('mem_02', 'case_0088', 105, '林助理', 'paralegal', 1, 0, 0, 1, '', 101, '2026-04-21T09:00:00.000Z'),
    #|('mem_03', 'case_0088', 106, '吴前法务（已离职）', 'co_counsel', 0, 0, 0, 0, '2026-05-01T00:00:00.000Z', 101, '2026-04-20T10:10:00.000Z'),
    #|('mem_04', 'case_0091', 102, '沈律师', 'owner', 1, 0, 0, 1, '', 102, '2026-05-15T14:20:00.000Z'),
    #|('mem_05', 'case_0076', 101, '赵律师', 'owner', 1, 1, 1, 1, '', 101, '2026-02-10T11:35:00.000Z'),
    #|('mem_06', 'case_0042', 103, '周律师', 'owner', 1, 1, 0, 1, '', 103, '2025-07-08T09:10:00.000Z'),
    #|('mem_07', 'case_0082', 102, '沈律师', 'owner', 1, 1, 1, 1, '', 102, '2026-03-04T15:05:00.000Z'),
    #|('mem_08', 'case_0095', 101, '赵律师', 'owner', 1, 1, 0, 1, '', 101, '2026-05-08T11:05:00.000Z');
  exec_sql(self.conn, members_sql)

  // 5. Seed deadlines (including LC-2026-0088 hearing date 2026-06-12 & statutory deadlines)
  let deadlines_sql =
    #|INSERT INTO deadlines (
    #|  id, case_id, deadline_key, title, category, calendar_code, base_date, statutory_days,
    #|  due_date, grace_days, effective_due_date, status, pause_reason, paused_at,
    #|  version_no, previous_due_date, change_reason, reminder_sent_count, escalated_at,
    #|  acknowledged_by, acknowledged_at, assigned_userid, assigned_name, created_by, created_at, updated_at, version
    #|) VALUES
    #|('dl_0088_1', 'case_0088', 'case_0088:evidence_exchange:v1', '仲裁举证截止日（法定15日）', 'evidence_exchange', 'CN_STATUTORY', '2026-05-21', 15, '2026-06-05', 0, '2026-06-05', 'pending', '', '', 1, '', '', 1, '', 0, '', 101, '赵律师', 101, '2026-04-22T09:00:00.000Z', '2026-05-16T09:00:00.000Z', 1),
    #|('dl_0088_2', 'case_0088', 'case_0088:court_hearing:v1', '天河仲裁委正式开庭日', 'court_hearing', 'CN_STATUTORY', '2026-06-12', 0, '2026-06-12', 0, '2026-06-12', 'pending', '', '', 1, '', '', 1, '', 101, '2026-05-12T10:00:00.000Z', 101, '赵律师', 101, '2026-04-25T10:00:00.000Z', '2026-05-12T10:00:00.000Z', 1),
    #|('dl_0088_3', 'case_0088', 'case_0088:supplement_brief:v1', '庭后补充代理词提交期限（含2日宽限）', 'filing', 'CN_STATUTORY', '2026-06-12', 5, '2026-06-17', 2, '2026-06-22', 'pending', '', '', 1, '', '', 0, '', 0, '', 105, '林助理', 101, '2026-05-02T14:00:00.000Z', '2026-05-02T14:00:00.000Z', 1),
    #|('dl_0076_1', 'case_0076', 'case_0076:first_hearing:v1', '南山法院一审开庭及质证', 'court_hearing', 'CN_STATUTORY', '2026-04-28', 0, '2026-04-28', 0, '2026-04-28', 'completed', '', '', 1, '', '', 2, '', 101, '2026-04-20T09:00:00.000Z', 101, '赵律师', 101, '2026-03-01T09:00:00.000Z', '2026-04-29T11:00:00.000Z', 2),
    #|('dl_0082_1', 'case_0082', 'case_0082:doc_production:v1', 'HKIAC 文件披露清单提交期限', 'statutory', 'HK_STATUTORY', '2026-05-01', 45, '2026-06-15', 0, '2026-06-15', 'paused', '双方书面申请中止仲裁 30 日推进和解谈判', '2026-05-10T16:10:00.000Z', 1, '', '', 1, '', 102, '2026-05-05T09:00:00.000Z', 102, '沈律师', 102, '2026-04-01T10:00:00.000Z', '2026-05-10T16:10:00.000Z', 2),
    #|('dl_0095_1', 'case_0095', 'case_0095:trademark_evidence:v2', '商标异议复审在先使用补证截止日', 'statutory', 'CN_STATUTORY', '2026-05-08', 15, '2026-05-25', 0, '2026-05-25', 'pending', '', '', 2, '2026-05-23', '2026-05-23 为周六，按 CN_STATUTORY 顺延至周一 2026-05-25', 2, '', 0, '', 101, '赵律师', 101, '2026-05-08T11:10:00.000Z', '2026-05-14T15:00:00.000Z', 2);
  exec_sql(self.conn, deadlines_sql)

  // 6. Seed evidence items (immutable source & SHA-256 hash)
  let evidence_sql =
    #|INSERT INTO evidence_items (
    #|  id, case_id, evidence_no, title, category, source, collected_at, custodian,
    #|  preservation_status, sha256_hash, duplicate_of_id, duplicate_of_no, privilege_level,
    #|  file_key, file_name, file_size, file_mime, notes, created_by, created_by_name, created_at
    #|) VALUES
    #|('ev_0088_1', 'case_0088', 'EV-0088-01', '劳动合同及《保密与竞业限制协议》原件扫描件', 'contract', '人力资源部档案库原件扫描（签字盖章版）', '2026-04-21', '人力资源部-陈主管', 'notarized', 'a4c8e91f3b2d7041c56f8e2a9103b4d8e7f6a1c2d3e4f5a6b7c8d9e0f1a2b3c4', '', '', 'attorney_client', '', 'labor_noncompete_2022.pdf', 1843200, 'application/pdf', '广州公证处（2026）粤广公证字第3102号核验原件一致。', 101, '赵律师', '2026-04-21T11:20:00.000Z'),
    #|('ev_0088_2', 'case_0088', 'EV-0088-02', '2025-11至2026-04竞业补偿金银行电子回单汇总', 'financial', '招商银行企业网银导出电子回单（带银行电子签章）', '2026-04-23', '财务共享中心', 'blockchain_anchored', '7f1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef', '', '', 'attorney_client', '', 'noncompete_bank_receipts.pdf', 924160, 'application/pdf', '已完成司法区块链时间戳锚定。', 105, '林助理', '2026-04-23T15:10:00.000Z'),
    #|('ev_0088_3', 'case_0088', 'EV-0088-03', '陈某公开技术峰会以竞品公司总监身份演讲录屏公证', 'notarization', '广州市南粤公证处现场网页及直播录屏保全', '2026-05-06', '赵律师', 'submitted', '3d9e1a2b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f7', '', '', 'attorney_client', '', 'notary_conference_video_hash.pdf', 4120500, 'application/pdf', '已作为核心违约证据随答辩状提交仲裁庭。', 101, '赵律师', '2026-05-06T16:40:00.000Z'),
    #|('ev_0076_1', 'case_0076', 'EV-0076-01', '框架采购合同及三份逾期交货催告函', 'contract', '供应链合同系统导出盖章件与EMS妥投回执', '2026-02-15', '采购部', 'submitted', '9c8b7a6f5e4d3c2b1a098f7e6d5c4b3a291807f6e5d4c3b2a1908f7e6d5c4b3a', '', '', 'confidential', '', 'po_breach_bundle.pdf', 3150200, 'application/pdf', '一审庭审对方无异议。', 101, '赵律师', '2026-02-15T10:30:00.000Z'),
    #|('ev_0042_1', 'case_0042', 'EV-0042-01', '核心算法源码版本库哈希公证与研发日志', 'electronic', '研发 Git 仓库离线封存镜像与公证书', '2025-07-12', '研发安全组', 'sealed', '5566778899aabbccddeeff00112233445566778899aabbccddeeff0011223344', '', '', 'work_product', '', 'source_escrow_notary.pdf', 5242880, 'application/pdf', '封存于十年归档保全包。', 103, '周律师', '2025-07-12T14:00:00.000Z');
  exec_sql(self.conn, evidence_sql)

  // 7. Seed documents & revisions (demonstrating issued + correction revision, and pending_close missing judgment!)
  let docs_sql =
    #|INSERT INTO documents (id, case_id, doc_no, title, doc_type, status, privilege_level, current_revision_no, is_external_visible, created_by, created_by_name, created_at, updated_at, version) VALUES
    #|('doc_0088_1', 'case_0088', 'DOC-0088-01', '劳动争议仲裁答辩状（穗天劳人仲案〔2026〕第1428号）', 'defense', 'issued', 'attorney_client', 2, 1, 101, '赵律师', '2026-05-04T09:00:00.000Z', '2026-05-14T16:20:00.000Z', 2),
    #|('doc_0088_2', 'case_0088', 'DOC-0088-02', '证据目录及质证意见汇编', 'pleading', 'approved', 'attorney_client', 1, 1, 105, '林助理', '2026-05-10T11:00:00.000Z', '2026-05-15T10:00:00.000Z', 1),
    #|('doc_0088_3', 'case_0088', 'DOC-0088-03', '内部风险评估与调解底线备忘录（禁止外发）', 'legal_opinion', 'approved', 'attorney_client', 1, 0, 101, '赵律师', '2026-05-11T15:00:00.000Z', '2026-05-11T17:30:00.000Z', 1),
    #|('doc_0076_1', 'case_0076', 'DOC-0076-01', '民事起诉状与一审代理词', 'pleading', 'issued', 'confidential', 1, 1, 101, '赵律师', '2026-02-18T10:00:00.000Z', '2026-04-28T16:00:00.000Z', 1),
    #|('doc_0042_1', 'case_0042', 'DOC-0042-01', '（2025）沪0115民初18820号民事调解书（生效归档版）', 'settlement', 'issued', 'work_product', 1, 0, 103, '周律师', '2025-12-20T14:00:00.000Z', '2026-01-10T10:00:00.000Z', 1);
    #|INSERT INTO document_revisions (
    #|  id, document_id, case_id, revision_no, change_summary, content_text, file_key, file_name,
    #|  file_size, file_mime, sha256_hash, status, is_correction_of_rev, privilege_level,
    #|  reviewer_userid, reviewer_name, review_comment, reviewed_at, issued_at, created_by, created_by_name, created_at
    #|) VALUES
    #|('rev_0088_1a', 'doc_0088_1', 'case_0088', 1, '首版提交仲裁委答辩状', '答辩人星河科技依法按月足额支付竞业限制经济补偿金，申请人陈某违反竞业义务应承担违约责任。', '', 'defense_v1_issued.pdf', 428000, 'application/pdf', '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff', 'issued', 0, 'attorney_client', 101, '赵律师', '核准发出并提交天河仲裁委。', '2026-05-05T14:00:00.000Z', '2026-05-05T15:00:00.000Z', 101, '赵律师', '2026-05-04T09:00:00.000Z'),
    #|('rev_0088_1b', 'doc_0088_1', 'case_0088', 2, '补充第3组网页公证书页码索引（更正版，不覆盖原Rev 1）', '在原答辩状第1版基础上补充（2026）粤广公证字第3102号附件页码对照表，原已发第1版完整留存。', '', 'defense_v2_correction.pdf', 451200, 'application/pdf', '22334455667788990011bbccddeeff22334455667788990011bbccddeeff2233', 'in_review', 1, 'attorney_client', 0, '', '', '', '', 105, '林助理', '2026-05-14T16:20:00.000Z'),
    #|('rev_0088_2a', 'doc_0088_2', 'case_0088', 1, '整理三组核心证据清单及证明目的', '证据一：劳动合同及竞业协议；证据二：银行补偿流水；证据三：公证录屏。', '', 'evidence_catalog_v1.pdf', 310400, 'application/pdf', '33445566778899001122ccddeeff33445566778899001122ccddeeff33445566', 'approved', 0, 'attorney_client', 101, '赵律师', '目录结构清晰，可共享外聘出庭律师核对。', '2026-05-15T10:00:00.000Z', '', 105, '林助理', '2026-05-10T11:00:00.000Z'),
    #|('rev_0088_3a', 'doc_0088_3', 'case_0088', 1, '内部管理层汇报及和解授权边界', '本备忘录仅限内部法务及管理层查阅，严禁对外律师或对方当事人披露。', '', 'internal_strategy_memo.pdf', 198000, 'application/pdf', '44556677889900112233ddeeff44556677889900112233ddeeff445566778899', 'approved', 0, 'attorney_client', 101, '赵律师', '仅内部归档。', '2026-05-11T17:30:00.000Z', '', 101, '赵律师', '2026-05-11T15:00:00.000Z'),
    #|('rev_0076_1a', 'doc_0076_1', 'case_0076', 1, '正式提交起诉状及一审代理词', '请求判令被告支付逾期交货违约金及产线停工损失。', '', 'civil_complaint_0076.pdf', 512000, 'application/pdf', '55667788990011223344eeff55667788990011223344eeff5566778899001122', 'issued', 0, 'confidential', 101, '赵律师', '已庭审提交。', '2026-04-28T15:00:00.000Z', '2026-04-28T16:00:00.000Z', 101, '赵律师', '2026-02-18T10:00:00.000Z'),
    #|('rev_0042_1a', 'doc_0042_1', 'case_0042', 1, '生效民事调解书归档件', '双方确认核心算法知识产权归属及十年保密责任。', '', 'settlement_0042_final.pdf', 689000, 'application/pdf', '66778899001122334455ff66778899001122334455ff66778899001122334455', 'issued', 0, 'work_product', 103, '周律师', '生效文书核验无误。', '2026-01-10T09:30:00.000Z', '2026-01-10T10:00:00.000Z', 103, '周律师', '2025-12-20T14:00:00.000Z');
  exec_sql(self.conn, docs_sql)

  // 8. Seed external counsel grant & receipt for LC-2026-0088
  let ext_sql =
    #|INSERT INTO external_grants (
    #|  id, case_id, token, counsel_name, firm_name, counsel_email, scope, allowed_doc_ids,
    #|  status, expires_at, revoked_at, revoked_by, access_count, last_accessed_at, created_by, created_at
    #|) VALUES
    #|('ext_0088_1', 'case_0088', 'ext_demo_0088_lin_9f8a7b6c5d4e', '林律师', '金诚同达（广州）律师事务所', 'lin@jtn-demo.example', 'review_and_upload', '["doc_0088_1","doc_0088_2"]', 'active', '2027-06-30T23:59:59.000Z', '', 0, 3, '2026-05-17T11:20:00.000Z', 101, '2026-05-06T09:30:00.000Z');
    #|INSERT INTO external_submissions (
    #|  id, grant_id, case_id, submitter_name, submission_type, title, content,
    #|  file_key, file_name, file_size, sha256_hash, created_at
    #|) VALUES
    #|('sub_0088_1', 'ext_0088_1', 'case_0088', '林律师（金诚同达）', 'receipt', '天河仲裁委立案答辩回执与出庭通知书签收单', '已于 2026-05-15 向广州市天河区劳动人事争议仲裁委员会窗口提交纸质答辩状及三组证据副本，取得立案回执并确认 2026-06-12 上午 09:30 第二仲裁庭开庭。', '', 'arbitration_filing_receipt.pdf', 265400, '99887766554433221100aabbccddeeff99887766554433221100aabbccddeeff', '2026-05-15T17:15:00.000Z');
  exec_sql(self.conn, ext_sql)

  // 9. Seed case timeline / audit events
  let events_sql =
    #|INSERT INTO case_events (id, case_id, event_type, actor_userid, actor_name, actor_role, summary, payload_json, is_preservation_event, created_at) VALUES
    #|('evt_01', 'case_0088', 'case_created', 101, '赵律师', 'owner', '提交华南区劳动争议立项申请（星河科技 诉 陈某）', '{"caseNo":"LC-2026-0088"}', 0, '2026-04-20T08:15:00.000Z'),
    #|('evt_02', 'case_0088', 'conflict_cleared', 104, '合规官-许晴', 'compliance', '利益冲突审查通过，解除前置校验锁', '{"checkId":"chk_0088"}', 0, '2026-04-20T10:00:00.000Z'),
    #|('evt_03', 'case_0088', 'case_opened', 101, '赵律师', 'legal_head', '正式立项并登记外部案号 穗天劳人仲案〔2026〕第1428号，指定开庭日 2026-06-12', '{"externalDocketNo":"穗天劳人仲案〔2026〕第1428号"}', 0, '2026-04-20T10:05:00.000Z'),
    #|('evt_04', 'case_0088', 'evidence_registered', 101, '赵律师', 'owner', '登记公证保全证据 EV-0088-01（SHA-256 已固化）', '{"evidenceNo":"EV-0088-01"}', 1, '2026-04-21T11:20:00.000Z'),
    #|('evt_05', 'case_0088', 'document_issued', 101, '赵律师', 'owner', '签发 DOC-0088-01 Rev 1《劳动争议仲裁答辩状》', '{"docNo":"DOC-0088-01","rev":1}', 0, '2026-05-05T15:00:00.000Z'),
    #|('evt_06', 'case_0088', 'external_grant_issued', 101, '赵律师', 'owner', '向金诚同达林律师签发受限协作空间（仅开放 DOC-0088-01/02，隔离内部策略）', '{"grantId":"ext_0088_1"}', 0, '2026-05-06T09:30:00.000Z'),
    #|('evt_07', 'case_0088', 'external_submission', 0, '林律师（外聘）', 'external_counsel', '外部律师上传立案答辩回执与出庭通知书签收单', '{"submissionId":"sub_0088_1"}', 0, '2026-05-15T17:15:00.000Z'),
    #|('evt_08', 'case_0091', 'conflict_hit', 102, '沈律师', 'counsel', '利益冲突命中历史案件 LC-2025-0042（启明智造），案件自动进入 conflict_hold 冻结状态', '{"matchedCaseNo":"LC-2025-0042"}', 0, '2026-05-15T14:21:00.000Z'),
    #|('evt_09', 'case_0076', 'stage_changed', 101, '赵律师', 'owner', '一审庭审完毕，案件进入待结案复核（尚缺生效判决书）', '{"status":"pending_close"}', 0, '2026-05-16T17:45:00.000Z'),
    #|('evt_10', 'case_0042', 'case_closed', 103, '周律师', 'legal_head', '完成强制结案清单核验，生成只读归档结案包（保留期至 2035-12-31）', '{"retentionUntil":"2035-12-31"}', 1, '2026-01-12T11:00:00.000Z'),
    #|('evt_11', 'case_0042', 'preservation_append', 103, '周律师', 'legal_head', '年度档案复核：确认公证原件封条完整与哈希校验一致', '{"auditYear":2026}', 1, '2026-05-01T10:00:00.000Z');
  exec_sql(self.conn, events_sql)

  // 10. Seed default saved views & outbox sample
  let views_sql =
    #|INSERT INTO saved_views (id, userid, name, filters_json, is_shared, created_at) VALUES
    #|('view_active_cn', 0, '中国大陆在办案件', '{"jurisdiction":"中国大陆","status":"active"}', 1, '2026-05-01T08:00:00.000Z'),
    #|('view_conflict_hold', 0, '利益冲突待解冻', '{"status":"conflict_hold"}', 1, '2026-05-01T08:00:00.000Z'),
    #|('view_pending_close', 0, '待结案核验清单', '{"status":"pending_close"}', 1, '2026-05-01T08:00:00.000Z');
    #|INSERT INTO outbox_notifications (id, dedup_key, case_id, target_userid, channel, title, body, status, attempts, last_error, created_at, sent_at) VALUES
    #|('ob_01', 'deadline_remind:dl_0088_2:2026-05-18', 'case_0088', 101, 'bot_dm', '【开庭提醒】LC-2026-0088 天河仲裁委正式开庭日', '案件 LC-2026-0088 将于 2026-06-12 开庭，请提前核对公证原件与质证意见。', 'sent', 1, '', '2026-05-18T08:00:00.000Z', '2026-05-18T08:00:02.000Z'),
    #|('ob_02', 'conflict_hold:case_0091', 'case_0091', 104, 'bot_dm', '【利益冲突冻结】LC-2026-0091 待合规审查', '新立项案件 LC-2026-0091 命中历史案件 LC-2025-0042（启明智造），请尽快完成合规评估。', 'pending', 0, '', '2026-05-15T14:21:05.000Z', '');
  exec_sql(self.conn, views_sql)

  let _ = now
}
