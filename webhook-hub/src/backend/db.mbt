///|
/// SQLite WAL persistence layer for DooTask Webhook & DevOps Hub.
/// 100% schema-compatible with v0.1.0 / v0.2.0 / v0.3.0 / v0.3.1 (`webhook-hub.db`).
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
/// Open SQLite database at `db_path`, configure WAL + foreign_keys, run idempotent migrations & optional seed.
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
pub fn Store::random_hex(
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
pub fn Store::generate_secret(self : Store) -> String raise @plugin_kit.ApiFail {
  let hex = self.random_hex(20)
  "whsec_\{hex}"
}

///|
fn Store::with_tx(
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
fn col_str(stmt : @sqlite3.Statement, idx : Int32) -> String {
  let v : @sqlite3.Value = stmt.column(index=idx) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Text(s) => s
    @sqlite3.Integer(n) => n.to_string()
    @sqlite3.Real(r) => r.to_string()
    _ => ""
  }
}

///|
fn col_opt_str(stmt : @sqlite3.Statement, idx : Int32) -> String? {
  let v : @sqlite3.Value = stmt.column(index=idx) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Text(s) => Some(s)
    _ => None
  }
}

///|
fn col_int(stmt : @sqlite3.Statement, idx : Int32) -> Int32 {
  let v : @sqlite3.Value = stmt.column(index=idx) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Integer(n) => n.to_int()
    @sqlite3.Real(r) => r.to_int()
    @sqlite3.Text(s) =>
      @string.parse_int(s.trim().to_owned()) catch {
        _ => 0
      }
    _ => 0
  }
}

///|
fn col_double(stmt : @sqlite3.Statement, idx : Int32) -> Double {
  let v : @sqlite3.Value = stmt.column(index=idx) catch { _ => @sqlite3.Null }
  match v {
    @sqlite3.Real(r) => r
    @sqlite3.Integer(n) => n.to_double()
    _ => 0.0
  }
}

///|
fn bind_opt_str(
  stmt : @sqlite3.Statement,
  idx : Int32,
  val : String?,
) -> Unit raise @sqlite3.SqliteError {
  match val {
    Some(s) => stmt.bind(index=idx, @sqlite3.Text(s))
    None => stmt.bind(index=idx, @sqlite3.Null)
  }
}

///|
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS connectors (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  provider TEXT NOT NULL,
    #|  description TEXT NOT NULL DEFAULT '',
    #|  enabled INTEGER NOT NULL DEFAULT 1,
    #|  secret TEXT NOT NULL DEFAULT '',
    #|  field_mapping_json TEXT NOT NULL DEFAULT '{}',
    #|  owner_user_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  allowed_user_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_connectors_updated
    #|  ON connectors(updated_at DESC);
    #|CREATE TABLE IF NOT EXISTS routing_rules (
    #|  id TEXT PRIMARY KEY,
    #|  connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
    #|  name TEXT NOT NULL,
    #|  enabled INTEGER NOT NULL DEFAULT 1,
    #|  priority INTEGER NOT NULL DEFAULT 10,
    #|  conditions_json TEXT NOT NULL DEFAULT '{}',
    #|  actions_json TEXT NOT NULL DEFAULT '[]',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_rules_connector_priority
    #|  ON routing_rules(connector_id, priority ASC);
    #|CREATE TABLE IF NOT EXISTS deliveries (
    #|  id TEXT PRIMARY KEY,
    #|  connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
    #|  connector_name TEXT NOT NULL,
    #|  connector_slug TEXT NOT NULL,
    #|  provider TEXT NOT NULL,
    #|  status TEXT NOT NULL,
    #|  http_status INTEGER NOT NULL DEFAULT 200,
    #|  event_type TEXT NOT NULL DEFAULT '',
    #|  signature_valid INTEGER NOT NULL DEFAULT 1,
    #|  request_headers_json TEXT NOT NULL DEFAULT '{}',
    #|  raw_payload TEXT NOT NULL DEFAULT '{}',
    #|  normalized_json TEXT,
    #|  matched_rule_ids_json TEXT NOT NULL DEFAULT '[]',
    #|  matched_rule_names_json TEXT NOT NULL DEFAULT '[]',
    #|  action_results_json TEXT NOT NULL DEFAULT '[]',
    #|  error_message TEXT,
    #|  duration_ms INTEGER NOT NULL DEFAULT 0,
    #|  is_test INTEGER NOT NULL DEFAULT 0,
    #|  replayed_from_id TEXT,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_deliveries_created
    #|  ON deliveries(created_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_deliveries_connector_created
    #|  ON deliveries(connector_id, created_at DESC);
    #|CREATE INDEX IF NOT EXISTS idx_deliveries_status_created
    #|  ON deliveries(status, created_at DESC);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS alert_debounce (
    #|  connector_id TEXT PRIMARY KEY,
    #|  last_alerted_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS rule_suppression_state (
    #|  rule_id TEXT NOT NULL,
    #|  fingerprint TEXT NOT NULL,
    #|  window_started_at TEXT NOT NULL,
    #|  suppressed_count INTEGER NOT NULL DEFAULT 0,
    #|  last_delivery_id TEXT,
    #|  PRIMARY KEY (rule_id, fingerprint)
    #|);
  exec_sql(self.conn, schema)

  // Idempotent v0.2.0 column migrations for 0.1.0 databases
  let existing_cols : Map[String, Bool] = Map([])
  let pragma_stmt = self.conn.prepare("PRAGMA table_info(routing_rules)") catch {
    e =>
      raise @plugin_kit.Internal(
        "PRAGMA table_info failed: \{@debug.to_string(e)}",
      )
  }
  defer (pragma_stmt.finalize() catch { _ => () })
  while (pragma_stmt.step() catch { _ => false }) {
    let col_name = col_str(pragma_stmt, 1)
    if col_name != "" {
      existing_cols[col_name] = true
    }
  }

  let migrations : Array[(String, String)] = [
    ("dedup_window_sec", "INTEGER NOT NULL DEFAULT 0"),
    ("dedup_key_template", "TEXT NOT NULL DEFAULT '{{event}}:{{title}}'"),
    ("quiet_hours_enabled", "INTEGER NOT NULL DEFAULT 0"),
    ("quiet_hours_start", "TEXT NOT NULL DEFAULT '23:00'"),
    ("quiet_hours_end", "TEXT NOT NULL DEFAULT '08:00'"),
    ("quiet_bypass_critical", "INTEGER NOT NULL DEFAULT 1"),
  ]
  for pair in migrations {
    let (col, def) = pair
    if existing_cols.get(col) is None {
      exec_sql(self.conn, "ALTER TABLE routing_rules ADD COLUMN \{col} \{def};")
    }
  }
}

///|
fn days_ago_iso(days : Int32, hour_offset : Int32, min_offset : Int32) -> String {
  let now_ms = @plugin_kit.now_ms()
  let target_day_ms = now_ms - days.to_int64() * 86_400_000L
  let dt = @plugin_kit.unix_ms_to_datetime(target_day_ms)
  let ts = @plugin_kit.datetime_to_unix_ms(
    dt.year,
    dt.month,
    dt.day,
    hour=hour_offset,
    minute=min_offset,
    second=0,
    millisecond=0,
  )
  @plugin_kit.format_iso_ms(ts)
}

///|
pub fn Store::count_connectors(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM connectors") catch {
    e => raise @plugin_kit.Internal("count_connectors: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_connectors() > 0 {
    return
  }
  let now_iso = @plugin_kit.now_iso()
  self.with_tx(() => {
    let insert_conn = self.conn.prepare(
      "INSERT INTO connectors (id, name, slug, provider, description, enabled, secret, field_mapping_json, owner_user_id, owner_name, allowed_user_ids_json, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
    ) catch {
      e => raise @plugin_kit.Internal("seed conn prep: \{@debug.to_string(e)}")
    }
    defer (insert_conn.finalize() catch { _ => () })

    let seed_conns : Array[(String, String, String, String, String, String, Int32, Int32)] = [
      (
        "conn_github_main",
        "GitHub 主仓库代码与发布",
        "github-main",
        "github",
        "接收主仓库 Push、PR 合并、Release 发布与 CI 构建失败事件，推送到研发协作群。",
        "whsec_demo_github_main_2026",
        7,
        9,
      ),
      (
        "conn_sentry_prod",
        "Sentry 线上异常告警",
        "sentry-prod",
        "sentry",
        "接收生产环境未捕获异常与性能告警，自动推送堆栈摘要并支持一键转缺陷任务。",
        "whsec_demo_sentry_prod_2026",
        6,
        10,
      ),
      (
        "conn_prometheus_ops",
        "Prometheus 集群监控告警",
        "prometheus-ops",
        "prometheus",
        "对接 Alertmanager 接收节点 CPU、内存、磁盘及数据库关键指标 firing / resolved 告警。",
        "whsec_demo_prom_ops_2026",
        5,
        11,
      ),
    ]
    for c in seed_conns {
      let (id, name, slug, prov, desc, sec, days, hr) = c
      try {
        insert_conn.reset(clear_bindings=true)
        insert_conn.bind(index=1, id)
        insert_conn.bind(index=2, name)
        insert_conn.bind(index=3, slug)
        insert_conn.bind(index=4, prov)
        insert_conn.bind(index=5, desc)
        insert_conn.bind(index=6, 1)
        insert_conn.bind(index=7, sec)
        insert_conn.bind(index=8, "{}")
        insert_conn.bind(index=9, 1)
        insert_conn.bind(index=10, "系统预置")
        insert_conn.bind(index=11, "[]")
        insert_conn.bind(index=12, days_ago_iso(days, hr, 0))
        insert_conn.bind(index=13, now_iso)
        let _ = insert_conn.step()
      } catch {
        e => raise @plugin_kit.Internal("seed conn: \{@debug.to_string(e)}")
      }
    }

    let insert_rule = self.conn.prepare(
      "INSERT INTO routing_rules (id, connector_id, name, enabled, priority, conditions_json, actions_json, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
    ) catch {
      e => raise @plugin_kit.Internal("seed rule prep: \{@debug.to_string(e)}")
    }
    defer (insert_rule.finalize() catch { _ => () })

    let seed_rules : Array[(String, String, String, Int32, String, String, String)] = [
      (
        "rule_gh_main_push",
        "conn_github_main",
        "主干分支推送与 PR 合并通知",
        10,
        "{\"eventTypes\":[\"push\",\"pull_request.closed\",\"release\"],\"fieldConditions\":[{\"path\":\"branch\",\"operator\":\"equals\",\"value\":\"main\"}]}",
        "[{\"type\":\"dootask_message\",\"enabled\":true,\"targetType\":\"user\",\"targetUserIds\":[1],\"targetDialogId\":null,\"targetDialogName\":\"\",\"titleTemplate\":\"**【GitHub】{{repo}} {{event}}**\",\"bodyTemplate\":\"- **标题**：{{title}}\\n- **操作人**：{{actor}}\\n- **分支**：{{branch}}\\n- **摘要**：{{summary}}\"}]",
        days_ago_iso(7, 9, 5),
      ),
      (
        "rule_gh_ci_fail",
        "conn_github_main",
        "CI 构建失败告警",
        20,
        "{\"eventTypes\":[\"workflow_run\"],\"fieldConditions\":[{\"path\":\"severity\",\"operator\":\"equals\",\"value\":\"error\"}]}",
        "[{\"type\":\"dootask_message\",\"enabled\":true,\"targetType\":\"user\",\"targetUserIds\":[1],\"targetDialogId\":null,\"targetDialogName\":\"\",\"titleTemplate\":\"**【CI 构建失败】{{repo}}**\",\"bodyTemplate\":\"- **流水线**：{{title}}\\n- **分支**：{{branch}}\\n- **详情**：{{summary}}\"}]",
        days_ago_iso(7, 9, 10),
      ),
      (
        "rule_sentry_error",
        "conn_sentry_prod",
        "生产高危异常实时告警",
        10,
        "{\"eventTypes\":[\"event_alert\",\"error\",\"issue\"],\"fieldConditions\":[{\"path\":\"severity\",\"operator\":\"regex\",\"value\":\"error|fatal\"}]}",
        "[{\"type\":\"dootask_message\",\"enabled\":true,\"targetType\":\"user\",\"targetUserIds\":[1],\"targetDialogId\":null,\"targetDialogName\":\"\",\"titleTemplate\":\"**【Sentry 异常】{{repo}} ({{severity}})**\",\"bodyTemplate\":\"- **异常**：{{title}}\\n- **项目**：{{repo}}\\n- **堆栈与上下文**：{{summary}}\"}]",
        days_ago_iso(6, 10, 5),
      ),
      (
        "rule_prom_critical",
        "conn_prometheus_ops",
        "Critical 级别告警推送与值班通知",
        10,
        "{\"eventTypes\":[\"firing\",\"resolved\"],\"fieldConditions\":[{\"path\":\"severity\",\"operator\":\"equals\",\"value\":\"critical\"}]}",
        "[{\"type\":\"dootask_message\",\"enabled\":true,\"targetType\":\"user\",\"targetUserIds\":[1],\"targetDialogId\":null,\"targetDialogName\":\"\",\"titleTemplate\":\"**【告警通知 {{status}}】{{title}}**\",\"bodyTemplate\":\"- **级别**：{{severity}}\\n- **集群**：{{repo}}\\n- **详情**：\\n{{summary}}\"}]",
        days_ago_iso(5, 11, 5),
      ),
    ]
    for r in seed_rules {
      let (id, cid, name, prio, conds, acts, created_at) = r
      try {
        insert_rule.reset(clear_bindings=true)
        insert_rule.bind(index=1, id)
        insert_rule.bind(index=2, cid)
        insert_rule.bind(index=3, name)
        insert_rule.bind(index=4, 1)
        insert_rule.bind(index=5, prio)
        insert_rule.bind(index=6, conds)
        insert_rule.bind(index=7, acts)
        insert_rule.bind(index=8, created_at)
        insert_rule.bind(index=9, now_iso)
        let _ = insert_rule.step()
      } catch {
        e => raise @plugin_kit.Internal("seed rule: \{@debug.to_string(e)}")
      }
    }

    let insert_dlv = self.conn.prepare(
      "INSERT INTO deliveries (id, connector_id, connector_name, connector_slug, provider, status, http_status, event_type, signature_valid, request_headers_json, raw_payload, normalized_json, matched_rule_ids_json, matched_rule_names_json, action_results_json, error_message, duration_ms, is_test, replayed_from_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, 0, NULL, ?18)",
    ) catch {
      e => raise @plugin_kit.Internal("seed dlv prep: \{@debug.to_string(e)}")
    }
    defer (insert_dlv.finalize() catch { _ => () })

    let ts1 = days_ago_iso(6, 14, 22)
    let ts2 = days_ago_iso(5, 16, 40)
    let ts3 = days_ago_iso(4, 11, 5)
    let ts4 = days_ago_iso(3, 19, 12)
    let ts5 = days_ago_iso(2, 15, 30)
    let ts6 = days_ago_iso(1, 10, 18)
    let ts7 = days_ago_iso(0, 8, 45)
    let ts8 = days_ago_iso(0, 10, 5)

    let seed_dlvs : Array[
      (
        String,
        String,
        String,
        String,
        String,
        String,
        Int32,
        String,
        Int32,
        String,
        String,
        String?,
        String,
        String,
        String,
        String?,
        Int32,
        String,
      ),
    ] = [
      (
        "dlv_demo_01",
        "conn_github_main",
        "GitHub 主仓库代码与发布",
        "github-main",
        "github",
        "success",
        200,
        "pull_request.closed",
        1,
        "{\"x-github-event\":\"pull_request\",\"x-hub-signature-256\":\"sha256=demo1\"}",
        "{\"action\":\"closed\",\"number\":412,\"pull_request\":{\"title\":\"feat(sync): add incremental webhook cursor\",\"merged\":true,\"base\":{\"ref\":\"main\"},\"html_url\":\"https://github.com/acme/core/pull/412\"},\"repository\":{\"full_name\":\"acme/core\"},\"sender\":{\"login\":\"kuaifan\"}}",
        Some(
          "{\"provider\":\"github\",\"event\":\"pull_request.closed\",\"title\":\"PR #412 feat(sync): add incremental webhook cursor\",\"summary\":\"PR 状态：merged\",\"actor\":\"kuaifan\",\"repo\":\"acme/core\",\"branch\":\"main\",\"severity\":\"info\",\"status\":\"merged\",\"url\":\"https://github.com/acme/core/pull/412\",\"timestamp\":\"\{ts1}\",\"extra\":{\"merged\":true}}",
        ),
        "[\"rule_gh_main_push\"]",
        "[\"主干分支推送与 PR 合并通知\"]",
        "[{\"ruleId\":\"rule_gh_main_push\",\"ruleName\":\"主干分支推送与 PR 合并通知\",\"actionType\":\"dootask_message\",\"targetLabel\":\"成员 #1\",\"ok\":true,\"message\":\"已推送 Markdown 卡片\",\"durationMs\":48}]",
        None,
        62,
        ts1,
      ),
      (
        "dlv_demo_02",
        "conn_sentry_prod",
        "Sentry 线上异常告警",
        "sentry-prod",
        "sentry",
        "success",
        200,
        "event_alert",
        1,
        "{\"sentry-hook-resource\":\"event_alert\"}",
        "{\"action\":\"triggered\",\"project\":\"checkout-api\",\"level\":\"error\",\"culprit\":\"src/services/payment.ts in chargeOrder\",\"event\":{\"title\":\"TypeError: Cannot read properties of undefined (reading \\\"transactionId\\\")\",\"environment\":\"production\"}}",
        Some(
          "{\"provider\":\"sentry\",\"event\":\"event_alert\",\"title\":\"TypeError: Cannot read properties of undefined (reading \\\"transactionId\\\")\",\"summary\":\"位置：src/services/payment.ts in chargeOrder | 环境：production\",\"actor\":\"Sentry\",\"repo\":\"checkout-api\",\"branch\":\"production\",\"severity\":\"error\",\"status\":\"triggered\",\"url\":\"https://sentry.example.com/issues/77123/\",\"timestamp\":\"\{ts2}\",\"extra\":{}}",
        ),
        "[\"rule_sentry_error\"]",
        "[\"生产高危异常实时告警\"]",
        "[{\"ruleId\":\"rule_sentry_error\",\"ruleName\":\"生产高危异常实时告警\",\"actionType\":\"dootask_message\",\"targetLabel\":\"成员 #1\",\"ok\":true,\"message\":\"已推送 Markdown 卡片\",\"durationMs\":53}]",
        None,
        71,
        ts2,
      ),
      (
        "dlv_demo_03",
        "conn_prometheus_ops",
        "Prometheus 集群监控告警",
        "prometheus-ops",
        "prometheus",
        "success",
        200,
        "firing",
        1,
        "{\"content-type\":\"application/json\"}",
        "{\"status\":\"firing\",\"groupLabels\":{\"alertname\":\"HighNodeCPU\",\"cluster\":\"prod-cn-east\"},\"commonLabels\":{\"severity\":\"critical\"},\"alerts\":[{\"status\":\"firing\",\"labels\":{\"instance\":\"10.0.12.21:9100\",\"severity\":\"critical\"},\"annotations\":{\"summary\":\"节点 CPU 使用率达到 95.4%\"}}]}",
        Some(
          "{\"provider\":\"prometheus\",\"event\":\"firing\",\"title\":\"HighNodeCPU (1 条触发中)\",\"summary\":\"- [firing] 10.0.12.21:9100: 节点 CPU 使用率达到 95.4%\",\"actor\":\"Alertmanager\",\"repo\":\"prod-cn-east\",\"branch\":\"\",\"severity\":\"critical\",\"status\":\"firing\",\"url\":\"https://alertmanager.example.com/#/alerts\",\"timestamp\":\"\{ts3}\",\"extra\":{\"alertCount\":1}}",
        ),
        "[\"rule_prom_critical\"]",
        "[\"Critical 级别告警推送与值班通知\"]",
        "[{\"ruleId\":\"rule_prom_critical\",\"ruleName\":\"Critical 级别告警推送与值班通知\",\"actionType\":\"dootask_message\",\"targetLabel\":\"成员 #1\",\"ok\":true,\"message\":\"已推送 Markdown 卡片\",\"durationMs\":41}]",
        None,
        55,
        ts3,
      ),
      (
        "dlv_demo_04",
        "conn_github_main",
        "GitHub 主仓库代码与发布",
        "github-main",
        "github",
        "rejected",
        401,
        "push",
        0,
        "{\"x-github-event\":\"push\",\"x-hub-signature-256\":\"sha256=invalid_sig\"}",
        "{\"ref\":\"refs/heads/main\",\"repository\":{\"full_name\":\"acme/core\"}}",
        None,
        "[]",
        "[]",
        "[]",
        Some("X-Hub-Signature-256 签名校验失败"),
        4,
        ts4,
      ),
      (
        "dlv_demo_05",
        "conn_github_main",
        "GitHub 主仓库代码与发布",
        "github-main",
        "github",
        "skipped",
        200,
        "push",
        1,
        "{\"x-github-event\":\"push\"}",
        "{\"ref\":\"refs/heads/feat/ui-polish\",\"repository\":{\"full_name\":\"acme/core\"},\"pusher\":{\"name\":\"chenyu\"}}",
        Some(
          "{\"provider\":\"github\",\"event\":\"push\",\"title\":\"Push to feat/ui-polish\",\"summary\":\"推送至分支 feat/ui-polish\",\"actor\":\"chenyu\",\"repo\":\"acme/core\",\"branch\":\"feat/ui-polish\",\"severity\":\"info\",\"status\":\"pushed\",\"url\":\"\",\"timestamp\":\"\{ts5}\",\"extra\":{}}",
        ),
        "[]",
        "[]",
        "[]",
        None,
        9,
        ts5,
      ),
      (
        "dlv_demo_06",
        "conn_prometheus_ops",
        "Prometheus 集群监控告警",
        "prometheus-ops",
        "prometheus",
        "success",
        200,
        "resolved",
        1,
        "{\"content-type\":\"application/json\"}",
        "{\"status\":\"resolved\",\"groupLabels\":{\"alertname\":\"HighNodeCPU\",\"cluster\":\"prod-cn-east\"},\"commonLabels\":{\"severity\":\"critical\"},\"alerts\":[{\"status\":\"resolved\",\"labels\":{\"instance\":\"10.0.12.21:9100\",\"severity\":\"critical\"},\"annotations\":{\"summary\":\"节点 CPU 使用率已恢复至 36.8%\"}}]}",
        Some(
          "{\"provider\":\"prometheus\",\"event\":\"resolved\",\"title\":\"HighNodeCPU (1 条已恢复)\",\"summary\":\"- [resolved] 10.0.12.21:9100: 节点 CPU 使用率已恢复至 36.8%\",\"actor\":\"Alertmanager\",\"repo\":\"prod-cn-east\",\"branch\":\"\",\"severity\":\"critical\",\"status\":\"resolved\",\"url\":\"https://alertmanager.example.com/#/alerts\",\"timestamp\":\"\{ts6}\",\"extra\":{\"alertCount\":1}}",
        ),
        "[\"rule_prom_critical\"]",
        "[\"Critical 级别告警推送与值班通知\"]",
        "[{\"ruleId\":\"rule_prom_critical\",\"ruleName\":\"Critical 级别告警推送与值班通知\",\"actionType\":\"dootask_message\",\"targetLabel\":\"成员 #1\",\"ok\":true,\"message\":\"已推送 Markdown 卡片\",\"durationMs\":39}]",
        None,
        52,
        ts6,
      ),
      (
        "dlv_demo_07",
        "conn_sentry_prod",
        "Sentry 线上异常告警",
        "sentry-prod",
        "sentry",
        "failed",
        200,
        "event_alert",
        1,
        "{\"sentry-hook-resource\":\"event_alert\"}",
        "{\"action\":\"triggered\",\"project\":\"order-worker\",\"level\":\"fatal\",\"culprit\":\"src/queue/consumer.ts in ackJob\",\"event\":{\"title\":\"RedisConnectionError: ETIMEDOUT 10.0.4.18:6379\",\"environment\":\"production\"}}",
        Some(
          "{\"provider\":\"sentry\",\"event\":\"event_alert\",\"title\":\"RedisConnectionError: ETIMEDOUT 10.0.4.18:6379\",\"summary\":\"位置：src/queue/consumer.ts in ackJob | 环境：production\",\"actor\":\"Sentry\",\"repo\":\"order-worker\",\"branch\":\"production\",\"severity\":\"fatal\",\"status\":\"triggered\",\"url\":\"https://sentry.example.com/issues/77209/\",\"timestamp\":\"\{ts7}\",\"extra\":{}}",
        ),
        "[\"rule_sentry_error\"]",
        "[\"生产高危异常实时告警\"]",
        "[{\"ruleId\":\"rule_sentry_error\",\"ruleName\":\"生产高危异常实时告警\",\"actionType\":\"dootask_message\",\"targetLabel\":\"成员 #1\",\"ok\":false,\"message\":\"尚未初始化「集成助手」机器人凭据，请管理员保存任一规则后自动激活\",\"durationMs\":12}]",
        Some("1 个动作执行失败"),
        28,
        ts7,
      ),
      (
        "dlv_demo_08",
        "conn_github_main",
        "GitHub 主仓库代码与发布",
        "github-main",
        "github",
        "success",
        200,
        "push",
        1,
        "{\"x-github-event\":\"push\"}",
        "{\"ref\":\"refs/heads/main\",\"pusher\":{\"name\":\"linmiao\"},\"repository\":{\"full_name\":\"acme/core\"},\"head_commit\":{\"message\":\"perf(db): add composite index on deliveries\"},\"commits\":[{\"id\":\"a91f02b\",\"message\":\"perf(db): add composite index on deliveries\"}]}",
        Some(
          "{\"provider\":\"github\",\"event\":\"push\",\"title\":\"perf(db): add composite index on deliveries\",\"summary\":\"共推送 1 个提交：perf(db): add composite index on deliveries\",\"actor\":\"linmiao\",\"repo\":\"acme/core\",\"branch\":\"main\",\"severity\":\"info\",\"status\":\"pushed\",\"url\":\"https://github.com/acme/core\",\"timestamp\":\"\{ts8}\",\"extra\":{\"commitCount\":1}}",
        ),
        "[\"rule_gh_main_push\"]",
        "[\"主干分支推送与 PR 合并通知\"]",
        "[{\"ruleId\":\"rule_gh_main_push\",\"ruleName\":\"主干分支推送与 PR 合并通知\",\"actionType\":\"dootask_message\",\"targetLabel\":\"成员 #1\",\"ok\":true,\"message\":\"已推送 Markdown 卡片\",\"durationMs\":44}]",
        None,
        58,
        ts8,
      ),
    ]
    for s in seed_dlvs {
      let (
        id,
        cid,
        cname,
        cslug,
        prov,
        st,
        hst,
        ev,
        sv,
        hdr,
        raw,
        norm,
        rids,
        rnames,
        ares,
        err,
        dur,
        cat,
      ) = s
      try {
        insert_dlv.reset(clear_bindings=true)
        insert_dlv.bind(index=1, id)
        insert_dlv.bind(index=2, cid)
        insert_dlv.bind(index=3, cname)
        insert_dlv.bind(index=4, cslug)
        insert_dlv.bind(index=5, prov)
        insert_dlv.bind(index=6, st)
        insert_dlv.bind(index=7, hst)
        insert_dlv.bind(index=8, ev)
        insert_dlv.bind(index=9, sv)
        insert_dlv.bind(index=10, hdr)
        insert_dlv.bind(index=11, raw)
        bind_opt_str(insert_dlv, 12, norm)
        insert_dlv.bind(index=13, rids)
        insert_dlv.bind(index=14, rnames)
        insert_dlv.bind(index=15, ares)
        bind_opt_str(insert_dlv, 16, err)
        insert_dlv.bind(index=17, dur)
        insert_dlv.bind(index=18, cat)
        let _ = insert_dlv.step()
      } catch {
        e => raise @plugin_kit.Internal("seed dlv: \{@debug.to_string(e)}")
      }
    }
  })
}

///|
// ==================== Connectors ====================

///|
fn parse_int_array_json(raw : String) -> Array[Int32] {
  let out : Array[Int32] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for item in arr {
      match item {
        Number(n, ..) => {
          let v = n.to_int()
          if v > 0 {
            out.push(v)
          }
        }
        String(s) => {
          let v = @string.parse_int(s.trim().to_owned()) catch { _ => continue }
          if v > 0 {
            out.push(v)
          }
        }
        _ => ()
      }
    }
  }
  out
}

///|
fn parse_str_array_json(raw : String) -> Array[String] {
  let out : Array[String] = []
  let parsed = @json.parse(raw) catch { _ => return out }
  if parsed is Array(arr) {
    for item in arr {
      if item is String(s) {
        out.push(s)
      }
    }
  }
  out
}

///|
fn parse_json_array_raw(raw : String) -> Array[Json] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(arr) => arr
    _ => []
  }
}

///|
fn read_connector_row(stmt : @sqlite3.Statement) -> ConnectorRecord {
  {
    id: col_str(stmt, 0),
    name: col_str(stmt, 1),
    slug: col_str(stmt, 2),
    provider: col_str(stmt, 3),
    description: col_str(stmt, 4),
    enabled: col_int(stmt, 5) == 1,
    secret: col_str(stmt, 6),
    field_mapping: parse_field_mapping_json(col_str(stmt, 7)),
    owner_user_id: col_int(stmt, 8),
    owner_name: col_str(stmt, 9),
    allowed_user_ids: parse_int_array_json(col_str(stmt, 10)),
    created_at: col_str(stmt, 11),
    updated_at: col_str(stmt, 12),
  }
}

///|
const CONNECTOR_COLS : String = "id, name, slug, provider, description, enabled, secret, field_mapping_json, owner_user_id, owner_name, allowed_user_ids_json, created_at, updated_at"

///|
pub fn can_access_connector(connector : ConnectorRecord, user : AuthUser) -> Bool {
  if user.is_admin {
    return true
  }
  if connector.owner_user_id == user.userid {
    return true
  }
  if connector.allowed_user_ids.contains(user.userid) {
    return true
  }
  connector.allowed_user_ids.is_empty()
}

///|
pub fn Store::enrich_connector_dto(
  self : Store,
  record : ConnectorRecord,
  include_secret~ : Bool = false,
) -> ConnectorDto raise @plugin_kit.ApiFail {
  let rule_stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM routing_rules WHERE connector_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("rule count prep: \{@debug.to_string(e)}")
  }
  defer (rule_stmt.finalize() catch { _ => () })
  let mut rule_count : Int32 = 0
  try {
    rule_stmt.bind(index=1, record.id)
    if rule_stmt.step() {
      rule_count = col_int(rule_stmt, 0)
    }
  } catch {
    _ => ()
  }

  let since_24h = @plugin_kit.format_iso_ms(@plugin_kit.now_ms() - 86_400_000L)
  let stats_stmt = self.conn.prepare(
    "SELECT COUNT(*), SUM(CASE WHEN status IN ('failed', 'rejected', 'partial') THEN 1 ELSE 0 END) FROM deliveries WHERE connector_id = ?1 AND created_at >= ?2",
  ) catch {
    e => raise @plugin_kit.Internal("dlv stats prep: \{@debug.to_string(e)}")
  }
  defer (stats_stmt.finalize() catch { _ => () })
  let mut deliveries_24h : Int32 = 0
  let mut failed_24h : Int32 = 0
  try {
    stats_stmt.bind(index=1, record.id)
    stats_stmt.bind(index=2, since_24h)
    if stats_stmt.step() {
      deliveries_24h = col_int(stats_stmt, 0)
      failed_24h = col_int(stats_stmt, 1)
    }
  } catch {
    _ => ()
  }

  let last_stmt = self.conn.prepare(
    "SELECT status, created_at FROM deliveries WHERE connector_id = ?1 ORDER BY created_at DESC LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("last dlv prep: \{@debug.to_string(e)}")
  }
  defer (last_stmt.finalize() catch { _ => () })
  let mut last_status : String? = None
  let mut last_at : String? = None
  try {
    last_stmt.bind(index=1, record.id)
    if last_stmt.step() {
      last_status = col_opt_str(last_stmt, 0)
      last_at = col_opt_str(last_stmt, 1)
    }
  } catch {
    _ => ()
  }

  {
    id: record.id,
    name: record.name,
    slug: record.slug,
    provider: record.provider,
    description: record.description,
    enabled: record.enabled,
    has_secret: record.secret.trim().to_owned() != "",
    secret_masked: mask_secret(record.secret),
    secret: if include_secret { Some(record.secret) } else { None },
    field_mapping: record.field_mapping,
    owner_user_id: record.owner_user_id,
    owner_name: record.owner_name,
    allowed_user_ids: record.allowed_user_ids,
    rule_count,
    last_delivery_at: last_at,
    last_delivery_status: last_status,
    deliveries_24h,
    failed_24h,
    created_at: record.created_at,
    updated_at: record.updated_at,
  }
}

///|
pub fn Store::list_connectors(
  self : Store,
  user : AuthUser,
) -> Array[ConnectorDto] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{CONNECTOR_COLS} FROM connectors ORDER BY updated_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("list_connectors: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let records : Array[ConnectorRecord] = []
  while (stmt.step() catch { _ => false }) {
    let rec = read_connector_row(stmt)
    if can_access_connector(rec, user) {
      records.push(rec)
    }
  }
  let dtos : Array[ConnectorDto] = []
  for r in records {
    dtos.push(self.enrich_connector_dto(r, include_secret=false))
  }
  dtos
}

///|
pub fn Store::get_connector_by_id(
  self : Store,
  id : String,
) -> ConnectorRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{CONNECTOR_COLS} FROM connectors WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_connector_by_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch {
    e => raise @plugin_kit.Internal("bind: \{@debug.to_string(e)}")
  }
  if (stmt.step() catch { _ => false }) {
    Some(read_connector_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_connector_by_slug(
  self : Store,
  slug : String,
) -> ConnectorRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{CONNECTOR_COLS} FROM connectors WHERE slug = ?1",
  ) catch {
    e =>
      raise @plugin_kit.Internal("get_connector_by_slug: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, slug) catch {
    e => raise @plugin_kit.Internal("bind: \{@debug.to_string(e)}")
  }
  if (stmt.step() catch { _ => false }) {
    Some(read_connector_row(stmt))
  } else {
    None
  }
}

///|
fn sanitize_slug(raw : String) -> String {
  let lower = raw.trim().to_owned().to_lower()
  let buf = StringBuilder()
  let mut prev_dash = true
  for ch in lower {
    let ok = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
    if ok {
      buf.write_char(ch)
      prev_dash = false
    } else if !prev_dash {
      buf.write_char('-')
      prev_dash = true
    }
  }
  let mut s = buf.to_string()
  while s.has_prefix("-") {
    s = s[1:].to_owned()
  }
  while s.has_suffix("-") {
    s = s[:s.length() - 1].to_owned()
  }
  s
}

///|
pub fn Store::create_connector(
  self : Store,
  name : String,
  provider : String,
  owner : AuthUser,
  slug~ : String? = None,
  description~ : String = "",
  enabled~ : Bool = true,
  secret~ : String? = None,
  field_mapping~ : GenericFieldMapping = GenericFieldMapping::empty(),
  allowed_user_ids~ : Array[Int32] = [],
) -> ConnectorRecord raise @plugin_kit.ApiFail {
  let id = "conn_\{self.random_hex(6)}"
  let now = @plugin_kit.now_iso()

  let mut final_slug = match slug {
    Some(raw) => sanitize_slug(raw)
    None => ""
  }
  if final_slug == "" {
    let base = truncate_str(sanitize_slug(name), 32)
    let suffix = self.random_hex(3)
    final_slug = if base != "" { "\{base}-\{suffix}" } else { "\{provider}-\{suffix}" }
  }
  if self.get_connector_by_slug(final_slug) is Some(_) {
    final_slug = "\{final_slug}-\{self.random_hex(2)}"
  }

  let final_secret = match secret {
    Some(s) => s.trim().to_owned()
    None => self.generate_secret()
  }

  let stmt = self.conn.prepare(
    "INSERT INTO connectors (id, name, slug, provider, description, enabled, secret, field_mapping_json, owner_user_id, owner_name, allowed_user_ids_json, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
  ) catch {
    e => raise @plugin_kit.Internal("create_connector prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let allowed_json = Json::array(
    allowed_user_ids.map(fn(uid) { Json::number(uid.to_double()) }),
  ).stringify()
  try {
    stmt.bind(index=1, id)
    stmt.bind(index=2, name.trim().to_owned())
    stmt.bind(index=3, final_slug)
    stmt.bind(index=4, provider)
    stmt.bind(index=5, description.trim().to_owned())
    stmt.bind(index=6, if enabled { 1 } else { 0 })
    stmt.bind(index=7, final_secret)
    stmt.bind(index=8, field_mapping.to_json().stringify())
    stmt.bind(index=9, owner.userid)
    stmt.bind(index=10, owner.nickname)
    stmt.bind(index=11, allowed_json)
    stmt.bind(index=12, now)
    stmt.bind(index=13, now)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("create_connector exec: \{@debug.to_string(e)}")
  }

  match self.get_connector_by_id(id) {
    Some(rec) => rec
    None => raise @plugin_kit.Internal("Failed to read created connector")
  }
}

///|
pub fn Store::update_connector(
  self : Store,
  id : String,
  name~ : String? = None,
  description~ : String? = None,
  enabled~ : Bool? = None,
  secret~ : String? = None,
  field_mapping~ : GenericFieldMapping? = None,
  allowed_user_ids~ : Array[Int32]? = None,
) -> ConnectorRecord? raise @plugin_kit.ApiFail {
  let existing = match self.get_connector_by_id(id) {
    Some(c) => c
    None => return None
  }
  let now = @plugin_kit.now_iso()
  let next_name = match name {
    Some(v) => v.trim().to_owned()
    None => existing.name
  }
  let next_desc = match description {
    Some(v) => v.trim().to_owned()
    None => existing.description
  }
  let next_enabled = enabled.unwrap_or(existing.enabled)
  let next_secret = match secret {
    Some(v) => v.trim().to_owned()
    None => existing.secret
  }
  let next_mapping = field_mapping.unwrap_or(existing.field_mapping)
  let next_allowed = allowed_user_ids.unwrap_or(existing.allowed_user_ids)

  let stmt = self.conn.prepare(
    "UPDATE connectors SET name = ?1, description = ?2, enabled = ?3, secret = ?4, field_mapping_json = ?5, allowed_user_ids_json = ?6, updated_at = ?7 WHERE id = ?8",
  ) catch {
    e => raise @plugin_kit.Internal("update_connector prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let allowed_json = Json::array(
    next_allowed.map(fn(uid) { Json::number(uid.to_double()) }),
  ).stringify()
  try {
    stmt.bind(index=1, next_name)
    stmt.bind(index=2, next_desc)
    stmt.bind(index=3, if next_enabled { 1 } else { 0 })
    stmt.bind(index=4, next_secret)
    stmt.bind(index=5, next_mapping.to_json().stringify())
    stmt.bind(index=6, allowed_json)
    stmt.bind(index=7, now)
    stmt.bind(index=8, id)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("update_connector exec: \{@debug.to_string(e)}")
  }
  self.get_connector_by_id(id)
}

///|
pub fn Store::rotate_connector_secret(
  self : Store,
  id : String,
) -> ConnectorRecord? raise @plugin_kit.ApiFail {
  let next_secret = self.generate_secret()
  self.update_connector(id, secret=Some(next_secret))
}

///|
pub fn Store::delete_connector(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM connectors WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_connector prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    let _ = stmt.step()
    (self.conn.changes() catch { _ => 0L }) > 0L
  } catch {
    e => raise @plugin_kit.Internal("delete_connector exec: \{@debug.to_string(e)}")
  }
}

///|
// ==================== Routing Rules ====================

///|
const RULE_COLS : String = "id, connector_id, name, enabled, priority, conditions_json, actions_json, dedup_window_sec, dedup_key_template, quiet_hours_enabled, quiet_hours_start, quiet_hours_end, quiet_bypass_critical, created_at, updated_at"

///|
fn read_rule_row(stmt : @sqlite3.Statement) -> RoutingRuleRecord {
  let dedup_key = col_str(stmt, 8)
  let q_start = col_str(stmt, 10)
  let q_end = col_str(stmt, 11)
  {
    id: col_str(stmt, 0),
    connector_id: col_str(stmt, 1),
    name: col_str(stmt, 2),
    enabled: col_int(stmt, 3) == 1,
    priority: col_int(stmt, 4),
    conditions: parse_rule_conditions_json(col_str(stmt, 5)),
    actions: parse_json_array_raw(col_str(stmt, 6)),
    dedup_window_sec: col_int(stmt, 7),
    dedup_key_template: if dedup_key != "" {
      dedup_key
    } else {
      "{{event}}:{{title}}"
    },
    quiet_hours_enabled: col_int(stmt, 9) == 1,
    quiet_hours_start: if q_start != "" { q_start } else { "23:00" },
    quiet_hours_end: if q_end != "" { q_end } else { "08:00" },
    quiet_bypass_critical: col_int(stmt, 12) == 1,
    created_at: col_str(stmt, 13),
    updated_at: col_str(stmt, 14),
  }
}

///|
pub fn Store::list_rules_by_connector(
  self : Store,
  connector_id : String,
) -> Array[RoutingRuleRecord] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{RULE_COLS} FROM routing_rules WHERE connector_id = ?1 ORDER BY priority ASC, created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_rules prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, connector_id) catch {
    e => raise @plugin_kit.Internal("list_rules bind: \{@debug.to_string(e)}")
  }
  let out : Array[RoutingRuleRecord] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_rule_row(stmt))
  }
  out
}

///|
pub fn Store::get_rule_by_id(
  self : Store,
  id : String,
) -> RoutingRuleRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{RULE_COLS} FROM routing_rules WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_rule prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch {
    e => raise @plugin_kit.Internal("get_rule bind: \{@debug.to_string(e)}")
  }
  if (stmt.step() catch { _ => false }) {
    Some(read_rule_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_rule(
  self : Store,
  connector_id : String,
  name : String,
  conditions : RuleConditions,
  actions : Array[Json],
  enabled~ : Bool = true,
  priority~ : Int32 = 10,
  dedup_window_sec~ : Int32 = 0,
  dedup_key_template~ : String = "{{event}}:{{title}}",
  quiet_hours_enabled~ : Bool = false,
  quiet_hours_start~ : String = "23:00",
  quiet_hours_end~ : String = "08:00",
  quiet_bypass_critical~ : Bool = true,
) -> RoutingRuleRecord raise @plugin_kit.ApiFail {
  let id = "rule_\{self.random_hex(6)}"
  let now = @plugin_kit.now_iso()
  let d_sec = if dedup_window_sec > 0 { dedup_window_sec } else { 0 }
  let d_tpl = {
    let t = dedup_key_template.trim().to_owned()
    if t != "" { t } else { "{{event}}:{{title}}" }
  }
  let q_start = {
    let t = quiet_hours_start.trim().to_owned()
    if t != "" { t } else { "23:00" }
  }
  let q_end = {
    let t = quiet_hours_end.trim().to_owned()
    if t != "" { t } else { "08:00" }
  }

  let stmt = self.conn.prepare(
    "INSERT INTO routing_rules (id, connector_id, name, enabled, priority, conditions_json, actions_json, dedup_window_sec, dedup_key_template, quiet_hours_enabled, quiet_hours_start, quiet_hours_end, quiet_bypass_critical, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
  ) catch {
    e => raise @plugin_kit.Internal("create_rule prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    stmt.bind(index=2, connector_id)
    stmt.bind(index=3, name.trim().to_owned())
    stmt.bind(index=4, if enabled { 1 } else { 0 })
    stmt.bind(index=5, priority)
    stmt.bind(index=6, conditions.to_json().stringify())
    stmt.bind(index=7, Json::array(actions).stringify())
    stmt.bind(index=8, d_sec)
    stmt.bind(index=9, d_tpl)
    stmt.bind(index=10, if quiet_hours_enabled { 1 } else { 0 })
    stmt.bind(index=11, q_start)
    stmt.bind(index=12, q_end)
    stmt.bind(index=13, if quiet_bypass_critical { 1 } else { 0 })
    stmt.bind(index=14, now)
    stmt.bind(index=15, now)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("create_rule exec: \{@debug.to_string(e)}")
  }
  match self.get_rule_by_id(id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("Failed to read created rule")
  }
}

///|
pub fn Store::update_rule(
  self : Store,
  id : String,
  name~ : String? = None,
  enabled~ : Bool? = None,
  priority~ : Int32? = None,
  conditions~ : RuleConditions? = None,
  actions~ : Array[Json]? = None,
  dedup_window_sec~ : Int32? = None,
  dedup_key_template~ : String? = None,
  quiet_hours_enabled~ : Bool? = None,
  quiet_hours_start~ : String? = None,
  quiet_hours_end~ : String? = None,
  quiet_bypass_critical~ : Bool? = None,
) -> RoutingRuleRecord? raise @plugin_kit.ApiFail {
  let existing = match self.get_rule_by_id(id) {
    Some(r) => r
    None => return None
  }
  let now = @plugin_kit.now_iso()
  let next_name = match name {
    Some(v) => v.trim().to_owned()
    None => existing.name
  }
  let next_enabled = enabled.unwrap_or(existing.enabled)
  let next_priority = priority.unwrap_or(existing.priority)
  let next_conds = conditions.unwrap_or(existing.conditions)
  let next_actions = actions.unwrap_or(existing.actions)
  let next_dedup_sec = match dedup_window_sec {
    Some(v) => if v > 0 { v } else { 0 }
    None => existing.dedup_window_sec
  }
  let next_dedup_tpl = match dedup_key_template {
    Some(v) => {
      let t = v.trim().to_owned()
      if t != "" { t } else { "{{event}}:{{title}}" }
    }
    None => existing.dedup_key_template
  }
  let next_q_enabled = quiet_hours_enabled.unwrap_or(existing.quiet_hours_enabled)
  let next_q_start = match quiet_hours_start {
    Some(v) => {
      let t = v.trim().to_owned()
      if t != "" { t } else { "23:00" }
    }
    None => existing.quiet_hours_start
  }
  let next_q_end = match quiet_hours_end {
    Some(v) => {
      let t = v.trim().to_owned()
      if t != "" { t } else { "08:00" }
    }
    None => existing.quiet_hours_end
  }
  let next_q_bypass = quiet_bypass_critical.unwrap_or(
    existing.quiet_bypass_critical,
  )

  let stmt = self.conn.prepare(
    "UPDATE routing_rules SET name = ?1, enabled = ?2, priority = ?3, conditions_json = ?4, actions_json = ?5, dedup_window_sec = ?6, dedup_key_template = ?7, quiet_hours_enabled = ?8, quiet_hours_start = ?9, quiet_hours_end = ?10, quiet_bypass_critical = ?11, updated_at = ?12 WHERE id = ?13",
  ) catch {
    e => raise @plugin_kit.Internal("update_rule prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, next_name)
    stmt.bind(index=2, if next_enabled { 1 } else { 0 })
    stmt.bind(index=3, next_priority)
    stmt.bind(index=4, next_conds.to_json().stringify())
    stmt.bind(index=5, Json::array(next_actions).stringify())
    stmt.bind(index=6, next_dedup_sec)
    stmt.bind(index=7, next_dedup_tpl)
    stmt.bind(index=8, if next_q_enabled { 1 } else { 0 })
    stmt.bind(index=9, next_q_start)
    stmt.bind(index=10, next_q_end)
    stmt.bind(index=11, if next_q_bypass { 1 } else { 0 })
    stmt.bind(index=12, now)
    stmt.bind(index=13, id)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("update_rule exec: \{@debug.to_string(e)}")
  }
  self.get_rule_by_id(id)
}

///|
pub fn Store::delete_rule(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM routing_rules WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_rule prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, id)
    let _ = stmt.step()
    (self.conn.changes() catch { _ => 0L }) > 0L
  } catch {
    e => raise @plugin_kit.Internal("delete_rule exec: \{@debug.to_string(e)}")
  }
}

///|
// ==================== Deliveries ====================

///|
const DELIVERY_COLS : String = "id, connector_id, connector_name, connector_slug, provider, status, http_status, event_type, signature_valid, request_headers_json, raw_payload, normalized_json, matched_rule_ids_json, matched_rule_names_json, action_results_json, error_message, duration_ms, is_test, replayed_from_id, created_at"

///|
fn read_delivery_row(stmt : @sqlite3.Statement) -> DeliveryRecord {
  {
    id: col_str(stmt, 0),
    connector_id: col_str(stmt, 1),
    connector_name: col_str(stmt, 2),
    connector_slug: col_str(stmt, 3),
    provider: col_str(stmt, 4),
    status: col_str(stmt, 5),
    http_status: col_int(stmt, 6),
    event_type: col_str(stmt, 7),
    signature_valid: col_int(stmt, 8) == 1,
    request_headers: parse_string_map_json(col_str(stmt, 9)),
    raw_payload: col_str(stmt, 10),
    normalized: parse_normalized_event_json(col_opt_str(stmt, 11)),
    matched_rule_ids: parse_str_array_json(col_str(stmt, 12)),
    matched_rule_names: parse_str_array_json(col_str(stmt, 13)),
    action_results: parse_action_results_json(col_str(stmt, 14)),
    error_message: col_opt_str(stmt, 15),
    duration_ms: col_int(stmt, 16),
    is_test: col_int(stmt, 17) == 1,
    replayed_from_id: col_opt_str(stmt, 18),
    created_at: col_str(stmt, 19),
  }
}

///|
pub fn Store::insert_delivery(
  self : Store,
  id~ : String? = None,
  connector_id : String,
  connector_name : String,
  connector_slug : String,
  provider : String,
  status : String,
  http_status : Int32,
  event_type : String,
  signature_valid : Bool,
  request_headers : Map[String, String],
  raw_payload : String,
  normalized : NormalizedEvent?,
  matched_rule_ids : Array[String],
  matched_rule_names : Array[String],
  action_results : Array[ActionExecutionResult],
  error_message : String?,
  duration_ms : Int32,
  is_test~ : Bool = false,
  replayed_from_id~ : String? = None,
) -> DeliveryRecord raise @plugin_kit.ApiFail {
  let final_id = match id {
    Some(v) if v != "" => v
    _ => "dlv_\{self.random_hex(6)}"
  }
  let now = @plugin_kit.now_iso()
  let h_obj : Map[String, Json] = Map([])
  for k, v in request_headers {
    h_obj[k] = Json::string(v)
  }
  let norm_opt = match normalized {
    Some(n) => Some(n.to_json().stringify())
    None => None
  }
  let dur = if duration_ms > 0 { duration_ms } else { 0 }

  let stmt = self.conn.prepare(
    "INSERT INTO deliveries (id, connector_id, connector_name, connector_slug, provider, status, http_status, event_type, signature_valid, request_headers_json, raw_payload, normalized_json, matched_rule_ids_json, matched_rule_names_json, action_results_json, error_message, duration_ms, is_test, replayed_from_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_delivery prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, final_id)
    stmt.bind(index=2, connector_id)
    stmt.bind(index=3, connector_name)
    stmt.bind(index=4, connector_slug)
    stmt.bind(index=5, provider)
    stmt.bind(index=6, status)
    stmt.bind(index=7, http_status)
    stmt.bind(index=8, event_type)
    stmt.bind(index=9, if signature_valid { 1 } else { 0 })
    stmt.bind(index=10, Json::object(h_obj).stringify())
    stmt.bind(index=11, raw_payload)
    bind_opt_str(stmt, 12, norm_opt)
    stmt.bind(
      index=13,
      Json::array(matched_rule_ids.map(Json::string)).stringify(),
    )
    stmt.bind(
      index=14,
      Json::array(matched_rule_names.map(Json::string)).stringify(),
    )
    stmt.bind(
      index=15,
      Json::array(action_results.map(fn(a) { a.to_json() })).stringify(),
    )
    bind_opt_str(stmt, 16, error_message)
    stmt.bind(index=17, dur)
    stmt.bind(index=18, if is_test { 1 } else { 0 })
    bind_opt_str(stmt, 19, replayed_from_id)
    stmt.bind(index=20, now)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("insert_delivery exec: \{@debug.to_string(e)}")
  }
  match self.get_delivery_by_id(final_id) {
    Some(d) => d
    None => raise @plugin_kit.Internal("Failed to read inserted delivery")
  }
}

///|
pub fn Store::get_delivery_by_id(
  self : Store,
  id : String,
) -> DeliveryRecord? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{DELIVERY_COLS} FROM deliveries WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_delivery prep: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch {
    e => raise @plugin_kit.Internal("get_delivery bind: \{@debug.to_string(e)}")
  }
  if (stmt.step() catch { _ => false }) {
    Some(read_delivery_row(stmt))
  } else {
    None
  }
}

///|
pub fn Store::list_deliveries(
  self : Store,
  connector_id~ : String? = None,
  status~ : String? = None,
  q~ : String? = None,
  allowed_connector_ids~ : Array[String]? = None,
  limit~ : Int32 = 50,
  offset~ : Int32 = 0,
) -> (Array[DeliveryRecord], Int32) raise @plugin_kit.ApiFail {
  let where_parts : Array[String] = []
  let bind_vals : Array[String] = []
  let mut idx : Int32 = 1

  if allowed_connector_ids is Some(allowed) {
    if allowed.is_empty() {
      return ([], 0)
    }
    let phs : Array[String] = []
    for cid in allowed {
      phs.push("?\{idx}")
      bind_vals.push(cid)
      idx += 1
    }
    where_parts.push("connector_id IN (\{join_non_empty(phs, ",")})")
  }

  if connector_id is Some(cid) && cid != "" && cid != "all" {
    where_parts.push("connector_id = ?\{idx}")
    bind_vals.push(cid)
    idx += 1
  }

  if status is Some(st) && st != "" && st != "all" {
    where_parts.push("status = ?\{idx}")
    bind_vals.push(st)
    idx += 1
  }

  if q is Some(kw_raw) {
    let kw_trim = kw_raw.trim().to_owned()
    if kw_trim != "" {
      let kw = "%\{kw_trim}%"
      let p1 = idx
      let p2 = idx + 1
      let p3 = idx + 2
      let p4 = idx + 3
      let p5 = idx + 4
      where_parts.push(
        "(connector_name LIKE ?\{p1} OR event_type LIKE ?\{p2} OR raw_payload LIKE ?\{p3} OR normalized_json LIKE ?\{p4} OR error_message LIKE ?\{p5})",
      )
      for _ in 0..<5 {
        bind_vals.push(kw)
      }
      idx += 5
    }
  }

  let where_sql = if where_parts.is_empty() {
    ""
  } else {
    "WHERE " + join_non_empty(where_parts, " AND ")
  }

  let count_stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM deliveries \{where_sql}",
  ) catch {
    e => raise @plugin_kit.Internal("list_deliveries count: \{@debug.to_string(e)}")
  }
  defer (count_stmt.finalize() catch { _ => () })
  let mut total : Int32 = 0
  try {
    for i, v in bind_vals {
      count_stmt.bind(index=(i + 1), v)
    }
    if count_stmt.step() {
      total = col_int(count_stmt, 0)
    }
  } catch {
    e => raise @plugin_kit.Internal("list_deliveries count exec: \{@debug.to_string(e)}")
  }

  let lim = if limit < 1 {
    1
  } else if limit > 500 {
    500
  } else {
    limit
  }
  let off = if offset < 0 { 0 } else { offset }
  let lim_idx = idx
  let off_idx = idx + 1
  let list_stmt = self.conn.prepare(
    "SELECT \{DELIVERY_COLS} FROM deliveries \{where_sql} ORDER BY created_at DESC LIMIT ?\{lim_idx} OFFSET ?\{off_idx}",
  ) catch {
    e => raise @plugin_kit.Internal("list_deliveries query: \{@debug.to_string(e)}")
  }
  defer (list_stmt.finalize() catch { _ => () })
  let items : Array[DeliveryRecord] = []
  try {
    for i, v in bind_vals {
      list_stmt.bind(index=(i + 1), v)
    }
    list_stmt.bind(index=lim_idx, lim)
    list_stmt.bind(index=off_idx, off)
    while list_stmt.step() {
      items.push(read_delivery_row(list_stmt))
    }
  } catch {
    e => raise @plugin_kit.Internal("list_deliveries exec: \{@debug.to_string(e)}")
  }
  (items, total)
}

///|
pub fn Store::clear_deliveries(
  self : Store,
  connector_id~ : String? = None,
) -> Int32 raise @plugin_kit.ApiFail {
  match connector_id {
    Some(cid) if cid != "" && cid != "all" => {
      let stmt = self.conn.prepare(
        "DELETE FROM deliveries WHERE connector_id = ?1",
      ) catch {
        e => raise @plugin_kit.Internal("clear_deliveries: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      try {
        stmt.bind(index=1, cid)
        let _ = stmt.step()
        (self.conn.changes() catch { _ => 0L }).to_int()
      } catch {
        e => raise @plugin_kit.Internal("clear_deliveries exec: \{@debug.to_string(e)}")
      }
    }
    _ => {
      let stmt = self.conn.prepare("DELETE FROM deliveries") catch {
        e => raise @plugin_kit.Internal("clear_deliveries: \{@debug.to_string(e)}")
      }
      defer (stmt.finalize() catch { _ => () })
      try {
        let _ = stmt.step()
        (self.conn.changes() catch { _ => 0L }).to_int()
      } catch {
        e => raise @plugin_kit.Internal("clear_deliveries exec: \{@debug.to_string(e)}")
      }
    }
  }
}

///|
pub fn Store::count_recent_failed_deliveries(
  self : Store,
  hours~ : Int32 = 24,
) -> Int32 raise @plugin_kit.ApiFail {
  let since = @plugin_kit.format_iso_ms(
    @plugin_kit.now_ms() - hours.to_int64() * 3_600_000L,
  )
  let stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM deliveries WHERE status IN ('failed', 'rejected', 'partial') AND created_at >= ?1",
  ) catch {
    e => raise @plugin_kit.Internal("count_recent_failed: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, since)
    if stmt.step() {
      col_int(stmt, 0)
    } else {
      0
    }
  } catch {
    _ => 0
  }
}

///|
fn build_empty_trend_7d() -> Array[TrendPoint] {
  let out : Array[TrendPoint] = []
  let now_ms = @plugin_kit.now_ms()
  let mut i : Int32 = 6
  while i >= 0 {
    let day_ms = now_ms - i.to_int64() * 86_400_000L
    let d = @plugin_kit.format_date_utc(day_ms)
    out.push({ date: d, total: 0, success: 0, failed: 0 })
    i -= 1
  }
  out
}

///|
pub fn Store::get_overview_stats(
  self : Store,
  allowed_connector_ids : Array[String]?,
) -> OverviewStats raise @plugin_kit.ApiFail {
  let mut conn_filter_sql = ""
  let mut dlv_filter_sql = ""
  let allowed_list : Array[String] = []

  if allowed_connector_ids is Some(allowed) {
    if allowed.is_empty() {
      return {
        active_connectors: 0,
        total_connectors: 0,
        deliveries_24h: 0,
        success_rate_24h: 100.0,
        failed_24h: 0,
        avg_duration_ms_24h: 0,
        trend_7d: build_empty_trend_7d(),
        provider_breakdown: [],
      }
    }
    let c_phs : Array[String] = []
    let d_phs : Array[String] = []
    for i, cid in allowed {
      c_phs.push("?\{i + 1}")
      d_phs.push("?\{i + 2}")
      allowed_list.push(cid)
    }
    conn_filter_sql = "WHERE id IN (\{join_non_empty(c_phs, ",")})"
    dlv_filter_sql = "AND connector_id IN (\{join_non_empty(d_phs, ",")})"
  }

  let conn_stmt = self.conn.prepare(
    "SELECT COUNT(*), SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) FROM connectors \{conn_filter_sql}",
  ) catch {
    e => raise @plugin_kit.Internal("overview conn prep: \{@debug.to_string(e)}")
  }
  defer (conn_stmt.finalize() catch { _ => () })
  let mut total_connectors : Int32 = 0
  let mut active_connectors : Int32 = 0
  try {
    for i, cid in allowed_list {
      conn_stmt.bind(index=(i + 1), cid)
    }
    if conn_stmt.step() {
      total_connectors = col_int(conn_stmt, 0)
      active_connectors = col_int(conn_stmt, 1)
    }
  } catch {
    _ => ()
  }

  let since_24h = @plugin_kit.format_iso_ms(@plugin_kit.now_ms() - 86_400_000L)
  let s24_stmt = self.conn.prepare(
    "SELECT COUNT(*), SUM(CASE WHEN status IN ('success', 'skipped', 'aggregated', 'suppressed') THEN 1 ELSE 0 END), SUM(CASE WHEN status IN ('failed', 'rejected', 'partial') THEN 1 ELSE 0 END), AVG(duration_ms) FROM deliveries WHERE created_at >= ?1 \{dlv_filter_sql}",
  ) catch {
    e => raise @plugin_kit.Internal("overview 24h prep: \{@debug.to_string(e)}")
  }
  defer (s24_stmt.finalize() catch { _ => () })
  let mut total_24h : Int32 = 0
  let mut ok_24h : Int32 = 0
  let mut fail_24h : Int32 = 0
  let mut avg_ms : Double = 0.0
  try {
    s24_stmt.bind(index=1, since_24h)
    for i, cid in allowed_list {
      s24_stmt.bind(index=(i + 2), cid)
    }
    if s24_stmt.step() {
      total_24h = col_int(s24_stmt, 0)
      ok_24h = col_int(s24_stmt, 1)
      fail_24h = col_int(s24_stmt, 2)
      avg_ms = col_double(s24_stmt, 3)
    }
  } catch {
    _ => ()
  }

  let trend_points = build_empty_trend_7d()
  let trend_idx : Map[String, Int] = Map([])
  for i, tp in trend_points {
    trend_idx[tp.date] = i
  }
  let since_7d = "\{trend_points[0].date}T00:00:00.000Z"

  let r7_stmt = self.conn.prepare(
    "SELECT substr(created_at, 1, 10), status FROM deliveries WHERE created_at >= ?1 \{dlv_filter_sql}",
  ) catch {
    e => raise @plugin_kit.Internal("overview 7d prep: \{@debug.to_string(e)}")
  }
  defer (r7_stmt.finalize() catch { _ => () })
  try {
    r7_stmt.bind(index=1, since_7d)
    for i, cid in allowed_list {
      r7_stmt.bind(index=(i + 2), cid)
    }
    while r7_stmt.step() {
      let day = col_str(r7_stmt, 0)
      let st = col_str(r7_stmt, 1)
      if trend_idx.get(day) is Some(pos) {
        let cur = trend_points[pos]
        let is_fail = st == "failed" || st == "rejected" || st == "partial"
        trend_points[pos] = {
          date: cur.date,
          total: cur.total + 1,
          success: if is_fail { cur.success } else { cur.success + 1 },
          failed: if is_fail { cur.failed + 1 } else { cur.failed },
        }
      }
    }
  } catch {
    _ => ()
  }

  let prov_stmt = self.conn.prepare(
    "SELECT provider, COUNT(*), SUM(CASE WHEN status IN ('failed', 'rejected', 'partial') THEN 1 ELSE 0 END) FROM deliveries WHERE created_at >= ?1 \{dlv_filter_sql} GROUP BY provider ORDER BY COUNT(*) DESC",
  ) catch {
    e => raise @plugin_kit.Internal("overview prov prep: \{@debug.to_string(e)}")
  }
  defer (prov_stmt.finalize() catch { _ => () })
  let provider_breakdown : Array[ProviderStat] = []
  try {
    prov_stmt.bind(index=1, since_7d)
    for i, cid in allowed_list {
      prov_stmt.bind(index=(i + 2), cid)
    }
    while prov_stmt.step() {
      provider_breakdown.push({
        provider: col_str(prov_stmt, 0),
        total: col_int(prov_stmt, 1),
        failed: col_int(prov_stmt, 2),
      })
    }
  } catch {
    _ => ()
  }

  let success_rate = if total_24h > 0 {
    ((ok_24h.to_double() / total_24h.to_double()) * 1000.0).round() / 10.0
  } else {
    100.0
  }

  {
    active_connectors,
    total_connectors,
    deliveries_24h: total_24h,
    success_rate_24h: success_rate,
    failed_24h: fail_24h,
    avg_duration_ms_24h: avg_ms.round().to_int(),
    trend_7d: trend_points,
    provider_breakdown,
  }
}

///|
pub fn build_deliveries_csv(items : Array[DeliveryRecord]) -> String {
  let buf = StringBuilder()
  // UTF-8 BOM for Excel compatibility
  buf.write_char('\u{FEFF}')
  let headers = [
    "ID", "时间", "连接器", "来源平台", "事件类型", "状态", "HTTP状态", "验签",
    "耗时(ms)", "标题", "命中规则", "错误信息",
  ]
  for i, h in headers {
    if i > 0 {
      buf.write_char(',')
    }
    buf.write_string(@plugin_kit.csv_escape(h))
  }
  for d in items {
    buf.write_string("\r\n")
    let title = match d.normalized {
      Some(n) => n.title
      None => ""
    }
    let cols = [
      d.id,
      d.created_at,
      d.connector_name,
      d.provider,
      d.event_type,
      d.status,
      d.http_status.to_string(),
      if d.signature_valid { "通过" } else { "拒绝" },
      d.duration_ms.to_string(),
      title,
      join_non_empty(d.matched_rule_names, " / "),
      d.error_message.unwrap_or(""),
    ]
    for i, c in cols {
      if i > 0 {
        buf.write_char(',')
      }
      buf.write_string(@plugin_kit.csv_escape(c))
    }
  }
  buf.to_string()
}

///|
// ==================== Settings & Debounce & Suppression State ====================

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT value FROM sys_settings WHERE key = ?1") catch {
    e => raise @plugin_kit.Internal("get_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch {
    e => raise @plugin_kit.Internal("get_setting bind: \{@debug.to_string(e)}")
  }
  if (stmt.step() catch { _ => false }) {
    col_opt_str(stmt, 0)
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
  let stmt = self.conn.prepare(
    "INSERT INTO sys_settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ) catch {
    e => raise @plugin_kit.Internal("set_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, key)
    stmt.bind(index=2, value)
    let _ = stmt.step()
  } catch {
    e => raise @plugin_kit.Internal("set_setting exec: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_bot_config(self : Store) -> BotConfig raise @plugin_kit.ApiFail {
  let uid_opt : Int32? = match self.get_setting("bot_user_id") {
    Some(s) => {
      let v = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
      if v > 0 { Some(v) } else { None }
    }
    None => None
  }
  let tok_opt : String? = match self.get_setting("bot_token") {
    Some(s) => {
      let t = s.trim().to_owned()
      if t != "" { Some(t) } else { None }
    }
    None => None
  }
  let name = match self.get_setting("bot_name") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => DEFAULT_BOT_NAME
  }
  { userid: uid_opt, token: tok_opt, name }
}

///|
pub fn Store::set_bot_config(
  self : Store,
  cfg : BotConfig,
) -> Unit raise @plugin_kit.ApiFail {
  if cfg.userid is Some(uid) && uid > 0 {
    self.set_setting("bot_user_id", uid.to_string())
  }
  if cfg.token is Some(tok) && tok != "" {
    self.set_setting("bot_token", tok)
  }
  if cfg.name != "" {
    self.set_setting("bot_name", cfg.name)
  }
}

///|
pub fn Store::get_alert_settings(
  self : Store,
) -> AlertSettings raise @plugin_kit.ApiFail {
  let bot = self.get_bot_config()
  let enabled = match self.get_setting("failure_alert_enabled") {
    None => true
    Some(s) => s == "true"
  }
  let admin_ids = match self.get_setting("alert_admin_user_ids") {
    Some(raw) => parse_int_array_json(raw)
    None => []
  }
  let debounce = match self.get_setting("alert_debounce_minutes") {
    Some(s) => {
      let v = @string.parse_int(s.trim().to_owned()) catch { _ => 5 }
      if v >= 1 && v <= 120 { v } else { 5 }
    }
    None => 5
  }
  {
    failure_alert_enabled: enabled,
    alert_admin_user_ids: admin_ids,
    debounce_minutes: debounce,
    bot_configured: bot.token is Some(_),
    bot_name: bot.name,
    bot_user_id: bot.userid,
  }
}

///|
pub fn Store::update_alert_settings(
  self : Store,
  failure_alert_enabled~ : Bool? = None,
  alert_admin_user_ids~ : Array[Int32]? = None,
  debounce_minutes~ : Int32? = None,
) -> AlertSettings raise @plugin_kit.ApiFail {
  if failure_alert_enabled is Some(b) {
    self.set_setting("failure_alert_enabled", if b { "true" } else { "false" })
  }
  if alert_admin_user_ids is Some(ids) {
    let seen : Map[Int32, Bool] = Map([])
    let clean : Array[Json] = []
    for uid in ids {
      if uid > 0 && seen.get(uid) is None {
        seen[uid] = true
        clean.push(Json::number(uid.to_double()))
      }
    }
    self.set_setting("alert_admin_user_ids", Json::array(clean).stringify())
  }
  if debounce_minutes is Some(m) {
    let clamped = if m < 1 { 1 } else if m > 120 { 120 } else { m }
    self.set_setting("alert_debounce_minutes", clamped.to_string())
  }
  self.get_alert_settings()
}

///|
pub fn Store::claim_alert_debounce(
  self : Store,
  connector_id : String,
  debounce_minutes : Int32,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT last_alerted_at FROM alert_debounce WHERE connector_id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("claim_alert_debounce: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let mut last_opt : String? = None
  try {
    stmt.bind(index=1, connector_id)
    if stmt.step() {
      last_opt = col_opt_str(stmt, 0)
    }
  } catch {
    _ => ()
  }

  if last_opt is Some(last_iso) {
    if @plugin_kit.parse_iso_to_ms(last_iso) is Some(last_ms) {
      if now_ms - last_ms < debounce_minutes.to_int64() * 60_000L {
        return false
      }
    }
  }

  let up = self.conn.prepare(
    "INSERT INTO alert_debounce (connector_id, last_alerted_at) VALUES (?1, ?2) ON CONFLICT(connector_id) DO UPDATE SET last_alerted_at = excluded.last_alerted_at",
  ) catch {
    e => raise @plugin_kit.Internal("debounce upsert: \{@debug.to_string(e)}")
  }
  defer (up.finalize() catch { _ => () })
  try {
    up.bind(index=1, connector_id)
    up.bind(index=2, @plugin_kit.format_iso_ms(now_ms))
    let _ = up.step()
  } catch {
    _ => ()
  }
  true
}

///|
pub fn Store::get_suppression_state(
  self : Store,
  rule_id : String,
  fingerprint : String,
) -> (String, Int32)? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT window_started_at, suppressed_count FROM rule_suppression_state WHERE rule_id = ?1 AND fingerprint = ?2",
  ) catch {
    e => raise @plugin_kit.Internal("get_suppression: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, rule_id)
    stmt.bind(index=2, fingerprint)
    if stmt.step() {
      Some((col_str(stmt, 0), col_int(stmt, 1)))
    } else {
      None
    }
  } catch {
    e => raise @plugin_kit.Internal("get_suppression exec: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::insert_suppression_state(
  self : Store,
  rule_id : String,
  fingerprint : String,
  window_started_at : String,
  delivery_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO rule_suppression_state (rule_id, fingerprint, window_started_at, suppressed_count, last_delivery_id) VALUES (?1, ?2, ?3, 0, ?4)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_suppression: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, rule_id)
    stmt.bind(index=2, fingerprint)
    stmt.bind(index=3, window_started_at)
    stmt.bind(index=4, delivery_id)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal("insert_suppression exec: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::update_suppression_count(
  self : Store,
  rule_id : String,
  fingerprint : String,
  suppressed_count : Int32,
  delivery_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE rule_suppression_state SET suppressed_count = ?1, last_delivery_id = ?2 WHERE rule_id = ?3 AND fingerprint = ?4",
  ) catch {
    e => raise @plugin_kit.Internal("update_suppression: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, suppressed_count)
    stmt.bind(index=2, delivery_id)
    stmt.bind(index=3, rule_id)
    stmt.bind(index=4, fingerprint)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal("update_suppression exec: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::reset_suppression_window(
  self : Store,
  rule_id : String,
  fingerprint : String,
  window_started_at : String,
  delivery_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "UPDATE rule_suppression_state SET window_started_at = ?1, suppressed_count = 0, last_delivery_id = ?2 WHERE rule_id = ?3 AND fingerprint = ?4",
  ) catch {
    e => raise @plugin_kit.Internal("reset_suppression: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  try {
    stmt.bind(index=1, window_started_at)
    stmt.bind(index=2, delivery_id)
    stmt.bind(index=3, rule_id)
    stmt.bind(index=4, fingerprint)
    let _ = stmt.step()
  } catch {
    e =>
      raise @plugin_kit.Internal("reset_suppression exec: \{@debug.to_string(e)}")
  }
}
