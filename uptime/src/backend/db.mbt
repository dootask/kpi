///|
/// SQLite WAL persistence layer for DooTask Uptime (monitors, checks, daily SLA stats,
/// incidents & timeline updates, status pages, uploaded logos, alert settings & dedup logs).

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
fn col_val(stmt : @sqlite3.Statement, idx : Int32) -> @sqlite3.Value {
  stmt.column(index=idx) catch { _ => @sqlite3.Value::Null }
}

///|
fn col_str(stmt : @sqlite3.Statement, idx : Int32) -> String {
  match col_val(stmt, idx) {
    Text(s) => s
    Integer(n) => n.to_string()
    Real(d) => d.to_string()
    _ => ""
  }
}

///|
fn col_opt_str(stmt : @sqlite3.Statement, idx : Int32) -> String? {
  match col_val(stmt, idx) {
    Text(s) => Some(s)
    _ => None
  }
}

///|
fn col_i64(stmt : @sqlite3.Statement, idx : Int32) -> Int64 {
  match col_val(stmt, idx) {
    Integer(n) => n
    Real(d) => d.to_int64()
    _ => 0L
  }
}

///|
fn col_i32(stmt : @sqlite3.Statement, idx : Int32) -> Int32 {
  col_i64(stmt, idx).to_int()
}

///|
fn col_opt_i32(stmt : @sqlite3.Statement, idx : Int32) -> Int32? {
  match col_val(stmt, idx) {
    Integer(n) => Some(n.to_int())
    Real(d) => Some(d.to_int())
    _ => None
  }
}

///|
fn col_f64(stmt : @sqlite3.Statement, idx : Int32) -> Double {
  match col_val(stmt, idx) {
    Real(d) => d
    Integer(n) => n.to_double()
    _ => 0.0
  }
}

///|
fn col_opt_f64(stmt : @sqlite3.Statement, idx : Int32) -> Double? {
  match col_val(stmt, idx) {
    Real(d) => Some(d)
    Integer(n) => Some(n.to_double())
    _ => None
  }
}

///|
fn bind_opt_str(
  stmt : @sqlite3.Statement,
  idx : Int32,
  val : String?,
) -> Unit {
  match val {
    Some(s) => stmt.bind(index=idx, s) catch { _ => () }
    None => stmt.bind(index=idx, @sqlite3.Value::Null) catch { _ => () }
  }
}

///|
fn bind_opt_i32(
  stmt : @sqlite3.Statement,
  idx : Int32,
  val : Int32?,
) -> Unit {
  match val {
    Some(n) => stmt.bind(index=idx, n.to_int64()) catch { _ => () }
    None => stmt.bind(index=idx, @sqlite3.Value::Null) catch { _ => () }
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
  if has {
    col_str(stmt, 0)
  } else {
    ""
  }
}

///|
fn Store::random_hex_sync(
  self : Store,
  num_bytes : Int32,
) -> String raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT lower(hex(randomblob(?1)))") catch {
    e => raise @plugin_kit.Internal("random_hex: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, num_bytes.to_int64()) catch { _ => () }
  let has = stmt.step() catch {
    e => raise @plugin_kit.Internal("random_hex step: \{@debug.to_string(e)}")
  }
  if has {
    col_str(stmt, 0)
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
fn Store::migrate(self : Store) -> Unit raise @plugin_kit.ApiFail {
  let schema =
    #|CREATE TABLE IF NOT EXISTS monitors (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  group_name TEXT NOT NULL DEFAULT '核心业务',
    #|  type TEXT NOT NULL,
    #|  target TEXT NOT NULL,
    #|  method TEXT NOT NULL DEFAULT 'GET',
    #|  expected_status INTEGER NOT NULL DEFAULT 200,
    #|  keyword TEXT NOT NULL DEFAULT '',
    #|  headers_json TEXT NOT NULL DEFAULT '{}',
    #|  dns_record_type TEXT NOT NULL DEFAULT 'A',
    #|  dns_expected TEXT NOT NULL DEFAULT '',
    #|  heartbeat_token TEXT UNIQUE,
    #|  interval_sec INTEGER NOT NULL DEFAULT 60,
    #|  timeout_ms INTEGER NOT NULL DEFAULT 5000,
    #|  retry_threshold INTEGER NOT NULL DEFAULT 2,
    #|  paused INTEGER NOT NULL DEFAULT 0,
    #|  demo_mode INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  consecutive_failures INTEGER NOT NULL DEFAULT 0,
    #|  last_latency_ms INTEGER,
    #|  last_checked_at TEXT,
    #|  last_error TEXT NOT NULL DEFAULT '',
    #|  ssl_days_remaining INTEGER,
    #|  ssl_expires_at TEXT,
    #|  ssl_issuer TEXT,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS monitor_checks (
    #|  id INTEGER PRIMARY KEY AUTOINCREMENT,
    #|  monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
    #|  status TEXT NOT NULL,
    #|  latency_ms INTEGER NOT NULL DEFAULT 0,
    #|  status_code INTEGER,
    #|  message TEXT NOT NULL DEFAULT '',
    #|  ssl_days_remaining INTEGER,
    #|  checked_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_monitor_checks_mon_time
    #|  ON monitor_checks(monitor_id, checked_at DESC);
    #|CREATE TABLE IF NOT EXISTS monitor_daily_stats (
    #|  monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
    #|  stat_date TEXT NOT NULL,
    #|  total_checks INTEGER NOT NULL DEFAULT 0,
    #|  up_checks INTEGER NOT NULL DEFAULT 0,
    #|  degraded_checks INTEGER NOT NULL DEFAULT 0,
    #|  down_checks INTEGER NOT NULL DEFAULT 0,
    #|  avg_latency_ms REAL NOT NULL DEFAULT 0,
    #|  downtime_minutes REAL NOT NULL DEFAULT 0,
    #|  PRIMARY KEY (monitor_id, stat_date)
    #|);
    #|CREATE TABLE IF NOT EXISTS incidents (
    #|  id TEXT PRIMARY KEY,
    #|  kind TEXT NOT NULL DEFAULT 'incident',
    #|  title TEXT NOT NULL,
    #|  status TEXT NOT NULL DEFAULT 'investigating',
    #|  severity TEXT NOT NULL DEFAULT 'major',
    #|  monitor_id TEXT REFERENCES monitors(id) ON DELETE SET NULL,
    #|  monitor_name TEXT NOT NULL DEFAULT '',
    #|  auto_generated INTEGER NOT NULL DEFAULT 0,
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  error_detail TEXT NOT NULL DEFAULT '',
    #|  started_at TEXT NOT NULL,
    #|  scheduled_start TEXT,
    #|  scheduled_end TEXT,
    #|  resolved_at TEXT,
    #|  mttr_seconds INTEGER,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_by_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_incidents_status
    #|  ON incidents(status, started_at DESC);
    #|CREATE TABLE IF NOT EXISTS incident_updates (
    #|  id TEXT PRIMARY KEY,
    #|  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    #|  status TEXT NOT NULL,
    #|  message TEXT NOT NULL,
    #|  author_id INTEGER NOT NULL DEFAULT 0,
    #|  author_name TEXT NOT NULL DEFAULT '',
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_incident_updates_inc
    #|  ON incident_updates(incident_id, created_at ASC);
    #|CREATE TABLE IF NOT EXISTS status_pages (
    #|  id TEXT PRIMARY KEY,
    #|  slug TEXT NOT NULL UNIQUE,
    #|  title TEXT NOT NULL,
    #|  subtitle TEXT NOT NULL DEFAULT '',
    #|  logo_file_id TEXT,
    #|  logo_url TEXT NOT NULL DEFAULT '',
    #|  groups_json TEXT NOT NULL DEFAULT '[]',
    #|  show_incidents INTEGER NOT NULL DEFAULT 1,
    #|  published INTEGER NOT NULL DEFAULT 1,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS uploaded_logos (
    #|  id TEXT PRIMARY KEY,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size INTEGER NOT NULL,
    #|  uploader_id INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS app_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value_json TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS alert_logs (
    #|  dedup_key TEXT PRIMARY KEY,
    #|  alert_type TEXT NOT NULL,
    #|  monitor_id TEXT,
    #|  incident_id TEXT,
    #|  sent_at TEXT NOT NULL
    #|);
  exec_sql(self.conn, schema)
}

///|
pub fn Store::count_monitors(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM monitors") catch {
    e => raise @plugin_kit.Internal("count_monitors: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    col_i32(stmt, 0)
  } else {
    0
  }
}

///|
pub fn Store::count_incidents(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM incidents") catch {
    e => raise @plugin_kit.Internal("count_incidents: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    col_i32(stmt, 0)
  } else {
    0
  }
}

///|
pub fn Store::count_status_pages(self : Store) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("SELECT COUNT(*) FROM status_pages") catch {
    e => raise @plugin_kit.Internal("count_status_pages: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    col_i32(stmt, 0)
  } else {
    0
  }
}

///|
/// Idempotently seed 4 realistic demo monitors (with 30 recent heartbeats + 90 days daily SLA stats),
/// 2 sample incidents/maintenance notices, and 1 default `main` published public status page.
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_monitors() > 0 {
    return
  }
  if self.read_setting_raw("demo_seeded") is Some(_) {
    return
  }

  let now_ms = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now_ms)
  let ssl_date = @plugin_kit.format_iso_ms(now_ms + 76L * 86_400_000L)
  let ssl_date_soon = @plugin_kit.format_iso_ms(now_ms + 21L * 86_400_000L)
  let hb_token = "hb_\{self.random_hex_sync(12)}"

  let demo_monitors : Array[
    (
      String,
      String,
      String,
      String,
      String,
      String,
      Int32,
      String,
      String?,
      Int32,
      Int32,
      Int32,
      Int32?,
      String?,
      String?,
    ),
  ] = [
    (
      "mon_demo_portal",
      "企业门户与统一登录网关",
      "核心业务",
      "http",
      "https://example.com",
      "GET",
      200,
      "",
      None,
      60,
      5000,
      64,
      Some(76),
      Some(ssl_date),
      Some("Let's Encrypt R11"),
    ),
    (
      "mon_demo_api",
      "内部审批与协作 API 集群",
      "核心业务",
      "http",
      "http://127.0.0.1:3000/api/public/health",
      "GET",
      200,
      "ok",
      None,
      60,
      4000,
      18,
      Some(21),
      Some(ssl_date_soon),
      Some("DigiCert TLS RSA4096"),
    ),
    (
      "mon_demo_tcp",
      "主业务服务端口连通性 (TCP)",
      "基础设施",
      "tcp",
      "127.0.0.1:3000",
      "GET",
      200,
      "",
      None,
      180,
      3000,
      5,
      None,
      None,
      None,
    ),
    (
      "mon_demo_heartbeat",
      "夜间数据库全量备份脚本",
      "定时脚本",
      "heartbeat",
      "cron-nightly-db-backup",
      "GET",
      200,
      "",
      Some(hb_token),
      300,
      5000,
      11,
      None,
      None,
      None,
    ),
  ]

  self.with_immediate_tx(() => {
    if self.count_monitors() > 0 {
      return
    }
    let ins_mon = self.conn.prepare(
      "INSERT INTO monitors (" +
      "id, name, group_name, type, target, method, expected_status, keyword, " +
      "headers_json, dns_record_type, dns_expected, heartbeat_token, " +
      "interval_sec, timeout_ms, retry_threshold, paused, demo_mode, status, " +
      "consecutive_failures, last_latency_ms, last_checked_at, last_error, " +
      "ssl_days_remaining, ssl_expires_at, ssl_issuer, created_by, created_at, updated_at" +
      ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'{}','A','',?9,?10,?11,2,0,1,'up',0,?12,?13,'',?14,?15,?16,0,?17,?18)",
    ) catch {
      e => raise @plugin_kit.Internal("seed ins_mon: \{@debug.to_string(e)}")
    }
    defer (ins_mon.finalize() catch { _ => () })

    let ins_chk = self.conn.prepare(
      "INSERT INTO monitor_checks (" +
      "monitor_id, status, latency_ms, status_code, message, ssl_days_remaining, checked_at" +
      ") VALUES (?1,?2,?3,?4,?5,?6,?7)",
    ) catch {
      e => raise @plugin_kit.Internal("seed ins_chk: \{@debug.to_string(e)}")
    }
    defer (ins_chk.finalize() catch { _ => () })

    let ins_daily = self.conn.prepare(
      "INSERT INTO monitor_daily_stats (" +
      "monitor_id, stat_date, total_checks, up_checks, degraded_checks, down_checks, avg_latency_ms, downtime_minutes" +
      ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
    ) catch {
      e => raise @plugin_kit.Internal("seed ins_daily: \{@debug.to_string(e)}")
    }
    defer (ins_daily.finalize() catch { _ => () })

    for m_idx, m in demo_monitors {
      let (
        id,
        name,
        group_name,
        mtype,
        target,
        meth,
        exp_status,
        keyword,
        hb_tok,
        interval_sec,
        timeout_ms,
        base_lat,
        ssl_days,
        ssl_exp,
        ssl_iss,
      ) = m

      ins_mon.reset(clear_bindings=true) catch { _ => () }
      ins_mon.bind(index=1, id) catch { _ => () }
      ins_mon.bind(index=2, name) catch { _ => () }
      ins_mon.bind(index=3, group_name) catch { _ => () }
      ins_mon.bind(index=4, mtype) catch { _ => () }
      ins_mon.bind(index=5, target) catch { _ => () }
      ins_mon.bind(index=6, meth) catch { _ => () }
      ins_mon.bind(index=7, exp_status.to_int64()) catch { _ => () }
      ins_mon.bind(index=8, keyword) catch { _ => () }
      bind_opt_str(ins_mon, 9, hb_tok)
      ins_mon.bind(index=10, interval_sec.to_int64()) catch { _ => () }
      ins_mon.bind(index=11, timeout_ms.to_int64()) catch { _ => () }
      ins_mon.bind(index=12, base_lat.to_int64()) catch { _ => () }
      ins_mon.bind(index=13, now_iso) catch { _ => () }
      bind_opt_i32(ins_mon, 14, ssl_days)
      bind_opt_str(ins_mon, 15, ssl_exp)
      bind_opt_str(ins_mon, 16, ssl_iss)
      ins_mon.bind(index=17, now_iso) catch { _ => () }
      ins_mon.bind(index=18, now_iso) catch { _ => () }
      let _ = ins_mon.step() catch {
        e => raise @plugin_kit.Internal("seed mon step: \{@debug.to_string(e)}")
      }

      // 30 recent checks
      let mut i = 29
      while i >= 0 {
        let ts = @plugin_kit.format_iso_ms(
          now_ms - i.to_int64() * interval_sec.to_int64() * 1000L,
        )
        let jitter = (i * 13 + m_idx * 7) % 19 - 6
        let is_spike = m_idx == 0 && i == 9
        let raw_lat = base_lat + jitter + (if is_spike { 260 } else { 0 })
        let latency = if raw_lat < 2 { 2 } else { raw_lat }
        let chk_status = if is_spike { "degraded" } else { "up" }
        let msg = if is_spike {
          "响应耗时略高 (边缘节点回源波动)"
        } else if mtype == "heartbeat" {
          "Heartbeat push OK"
        } else {
          "OK"
        }
        ins_chk.reset(clear_bindings=true) catch { _ => () }
        ins_chk.bind(index=1, id) catch { _ => () }
        ins_chk.bind(index=2, chk_status) catch { _ => () }
        ins_chk.bind(index=3, latency.to_int64()) catch { _ => () }
        bind_opt_i32(ins_chk, 4, if mtype == "http" { Some(200) } else { None })
        ins_chk.bind(index=5, msg) catch { _ => () }
        bind_opt_i32(ins_chk, 6, ssl_days)
        ins_chk.bind(index=7, ts) catch { _ => () }
        let _ = ins_chk.step() catch { _ => false }
        i -= 1
      }

      // 90 days daily SLA stats
      let mut day_ago = 89
      while day_ago >= 0 {
        let stat_date = iso_date_days_ago(day_ago, now_ms~)
        let total = 86400 / interval_sec
        let mut down : Int32 = 0
        let mut degraded : Int32 = 0
        let mut downtime_min : Double = 0.0
        if m_idx == 0 && day_ago == 6 {
          down = 14
          downtime_min = 14.0
        } else if m_idx == 1 && day_ago == 18 {
          degraded = 6
          downtime_min = 3.0
        } else if m_idx == 2 && day_ago == 37 {
          down = 3
          downtime_min = 9.0
        }
        let up_raw = total - down - degraded
        let up = if up_raw < 0 { 0 } else { up_raw }
        let lat_raw = base_lat + ((day_ago * 11 + m_idx * 5) % 15 - 5)
        let day_lat = (if lat_raw < 2 { 2 } else { lat_raw }).to_double()

        ins_daily.reset(clear_bindings=true) catch { _ => () }
        ins_daily.bind(index=1, id) catch { _ => () }
        ins_daily.bind(index=2, stat_date) catch { _ => () }
        ins_daily.bind(index=3, total.to_int64()) catch { _ => () }
        ins_daily.bind(index=4, up.to_int64()) catch { _ => () }
        ins_daily.bind(index=5, degraded.to_int64()) catch { _ => () }
        ins_daily.bind(index=6, down.to_int64()) catch { _ => () }
        ins_daily.bind(index=7, day_lat) catch { _ => () }
        ins_daily.bind(index=8, downtime_min) catch { _ => () }
        let _ = ins_daily.step() catch { _ => false }
        day_ago -= 1
      }
    }

    // 2 sample incidents/maintenance
    let inc_start = @plugin_kit.format_iso_ms(
      now_ms - 6L * 86_400_000L - 14L * 60_000L,
    )
    let inc_ident = @plugin_kit.format_iso_ms(
      now_ms - 6L * 86_400_000L - 9L * 60_000L,
    )
    let inc_mon = @plugin_kit.format_iso_ms(
      now_ms - 6L * 86_400_000L - 4L * 60_000L,
    )
    let inc_res = @plugin_kit.format_iso_ms(now_ms - 6L * 86_400_000L)

    self.insert_incident_raw(
      "inc_demo_gateway",
      "incident",
      "企业门户华东接入节点短暂超时",
      "resolved",
      "major",
      Some("mon_demo_portal"),
      "企业门户与统一登录网关",
      true,
      "华东 BGP 线路出现瞬时丢包导致部分请求响应超时，已自动切流至备用入口并完成恢复。",
      "HTTP timeout after 5000ms (consecutive failures: 2)",
      inc_start,
      None,
      None,
      Some(inc_res),
      Some(840),
      0,
      "巡检引擎",
      inc_start,
      inc_res,
    )
    self.insert_incident_update_raw(
      "upd_demo_1",
      "inc_demo_gateway",
      "investigating",
      "探针检测到连续 2 次 HTTP 超时，已自动创建故障事件并通知值班团队排查。",
      0,
      "巡检引擎",
      inc_start,
    )
    self.insert_incident_update_raw(
      "upd_demo_2",
      "inc_demo_gateway",
      "identified",
      "已定位为华东入口上游运营商链路波动，正在将流量平滑切换至华南双活节点。",
      0,
      "SRE 值班组",
      inc_ident,
    )
    self.insert_incident_update_raw(
      "upd_demo_3",
      "inc_demo_gateway",
      "monitoring",
      "备用节点接管完成，接口成功率恢复至 100%，持续观察延迟指标。",
      0,
      "SRE 值班组",
      inc_mon,
    )
    self.insert_incident_update_raw(
      "upd_demo_4",
      "inc_demo_gateway",
      "resolved",
      "服务已全面恢复稳定，总恢复耗时（MTTR）14 分钟。",
      0,
      "巡检引擎",
      inc_res,
    )

    let maint_start = @plugin_kit.format_iso_ms(now_ms + 3L * 86_400_000L)
    let maint_end = @plugin_kit.format_iso_ms(
      now_ms + 3L * 86_400_000L + 2L * 3_600_000L,
    )
    self.insert_incident_raw(
      "inc_demo_maint",
      "maintenance",
      "数据库主从集群例行索引与参数优化维护",
      "scheduled",
      "maintenance",
      Some("mon_demo_tcp"),
      "主业务服务端口连通性 (TCP)",
      false,
      "为提升高峰期查询性能，计划在低峰时段对业务库执行在线索引重建与连接池调优，期间预计存在 1-2 分钟只读闪断。",
      "",
      maint_start,
      Some(maint_start),
      Some(maint_end),
      None,
      None,
      0,
      "平台运维",
      now_iso,
      now_iso,
    )
    self.insert_incident_update_raw(
      "upd_demo_5",
      "inc_demo_maint",
      "scheduled",
      "维护窗口已审批排期，请各业务线提前做好低峰期重试配置。",
      0,
      "平台运维",
      now_iso,
    )

    // Default published public status page (slug: main)
    let sp_stmt = self.conn.prepare(
      "INSERT INTO status_pages (" +
      "id, slug, title, subtitle, logo_file_id, logo_url, groups_json, " +
      "show_incidents, published, created_by, created_at, updated_at" +
      ") VALUES ('sp_demo_main', 'main', ?1, ?2, NULL, '', '[]', 1, 1, 0, ?3, ?4)",
    ) catch {
      e => raise @plugin_kit.Internal("seed sp: \{@debug.to_string(e)}")
    }
    defer (sp_stmt.finalize() catch { _ => () })
    sp_stmt.bind(index=1, "企业核心服务状态页") catch { _ => () }
    sp_stmt.bind(
      index=2,
      "实时呈现门户网关、协作接口、基础设施与定时作业运行健康度",
    ) catch { _ => () }
    sp_stmt.bind(index=3, now_iso) catch { _ => () }
    sp_stmt.bind(index=4, now_iso) catch { _ => () }
    let _ = sp_stmt.step() catch {
      e => raise @plugin_kit.Internal("seed sp step: \{@debug.to_string(e)}")
    }

    self.write_setting_raw("demo_seeded", "true", now_iso)
  })
}

///|
/// ---------- App Settings & Alert Dedup ----------

///|
fn Store::read_setting_raw(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT value_json FROM app_settings WHERE key = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("read_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(col_str(stmt, 0))
  } else {
    None
  }
}

///|
fn Store::write_setting_raw(
  self : Store,
  key : String,
  value_json : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES (?1, ?2, ?3)",
  ) catch {
    e => raise @plugin_kit.Internal("write_setting: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, key) catch { _ => () }
  stmt.bind(index=2, value_json) catch { _ => () }
  stmt.bind(index=3, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("write_setting step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_bot_config(
  self : Store,
) -> BotConfig raise @plugin_kit.ApiFail {
  match self.read_setting_raw("bot_config") {
    None => { userid: None, token: None, name: DEFAULT_BOT_NAME }
    Some(raw) => {
      let parsed = @json.parse(raw) catch {
        _ => return { userid: None, token: None, name: DEFAULT_BOT_NAME }
      }
      match parsed {
        Object(m) => {
          let uid = json_opt_int(m, "userid")
          let tok = match json_opt_str(m, "token") {
            Some(s) if s != "" => Some(s)
            _ => None
          }
          let name_raw = json_str(m, "name", DEFAULT_BOT_NAME).trim().to_owned()
          {
            userid: uid,
            token: tok,
            name: if name_raw == "" { DEFAULT_BOT_NAME } else { name_raw },
          }
        }
        _ => { userid: None, token: None, name: DEFAULT_BOT_NAME }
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
  obj["userid"] = opt_int_json(cfg.userid)
  obj["token"] = opt_str_json(cfg.token)
  obj["name"] = Json::string(cfg.name)
  self.write_setting_raw(
    "bot_config",
    Json::object(obj).stringify(),
    @plugin_kit.now_iso(),
  )
}

///|
pub fn Store::get_known_admin_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  match self.read_setting_raw("known_admin_ids") {
    None => []
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return [] }
      match parsed {
        Array(arr) => {
          let out : Array[Int32] = []
          for v in arr {
            if v is Number(n, ..) {
              let id = n.to_int()
              if id > 0 && !out.contains(id) {
                out.push(id)
              }
            }
          }
          out
        }
        _ => []
      }
    }
  }
}

///|
pub fn Store::remember_admin_id(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let current = self.get_known_admin_ids()
  if current.contains(userid) {
    return
  }
  current.push(userid)
  let json_arr = Json::array(current.map(id => Json::number(id.to_double())))
  self.write_setting_raw(
    "known_admin_ids",
    json_arr.stringify(),
    @plugin_kit.now_iso(),
  )
}

///|
fn parse_alert_settings_from_map(
  m : Map[String, Json],
  base : AlertSettings,
) -> AlertSettings {
  let enabled = json_bool(m, "enabled", base.enabled)
  let ssl_alert_enabled = json_bool(m, "sslAlertEnabled", base.ssl_alert_enabled)

  let ssl_alert_days = match m.get("sslAlertDays") {
    Some(Array(arr)) => {
      let tmp : Array[Int32] = []
      for item in arr {
        let d : Int32 = match item {
          Number(n, ..) => n.to_int()
          String(s) => parse_i32_or(s, 0)
          _ => 0
        }
        if d > 0 && d <= 180 && !tmp.contains(d) {
          tmp.push(d)
        }
      }
      if tmp.is_empty() {
        [30, 14, 7]
      } else {
        tmp.sort_by((a, b) => b - a)
        tmp
      }
    }
    _ => base.ssl_alert_days
  }

  let recipient_users = match m.get("recipientUsers") {
    Some(Array(arr)) => {
      let out : Array[UserLite] = []
      for item in arr {
        if item is Object(um) {
          let uid = json_int(um, "userid", 0)
          if uid > 0 {
            let nick = json_str(um, "nickname", "用户#\{uid}")
            out.push({
              userid: uid,
              nickname: if nick == "" { "用户#\{uid}" } else { nick },
              email: json_str(um, "email", ""),
              avatar: json_str(um, "avatar", ""),
            })
          }
        }
      }
      out
    }
    _ => base.recipient_users
  }

  let recipient_groups = match m.get("recipientGroups") {
    Some(Array(arr)) => {
      let out : Array[GroupLite] = []
      for item in arr {
        if item is Object(gm) {
          let did = json_int(gm, "dialogId", 0)
          if did > 0 {
            let gname = json_str(gm, "name", "群组 #\{did}")
            out.push({
              dialog_id: did,
              name: if gname == "" { "群组 #\{did}" } else { gname },
            })
          }
        }
      }
      out
    }
    _ => base.recipient_groups
  }

  let oncall_enabled = json_bool(m, "oncallEnabled", base.oncall_enabled)
  let oncall_schedule_slug = match json_opt_str(m, "oncallScheduleSlug") {
    Some(s) => s.trim().to_owned()
    None => base.oncall_schedule_slug
  }
  let oncall_base_url = match json_opt_str(m, "oncallBaseUrl") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => base.oncall_base_url
  }

  {
    enabled,
    ssl_alert_enabled,
    ssl_alert_days,
    recipient_users,
    recipient_groups,
    oncall_enabled,
    oncall_schedule_slug,
    oncall_base_url,
  }
}

///|
pub fn Store::get_alert_settings(
  self : Store,
) -> AlertSettings raise @plugin_kit.ApiFail {
  let def = default_alert_settings()
  match self.read_setting_raw("alert_settings") {
    None => def
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return def }
      match parsed {
        Object(m) => parse_alert_settings_from_map(m, def)
        _ => def
      }
    }
  }
}

///|
pub fn Store::update_alert_settings(
  self : Store,
  patch : Map[String, Json],
) -> AlertSettings raise @plugin_kit.ApiFail {
  let prev = self.get_alert_settings()
  let next = parse_alert_settings_from_map(patch, prev)
  self.write_setting_raw(
    "alert_settings",
    next.to_json().stringify(),
    @plugin_kit.now_iso(),
  )
  next
}

///|
pub fn Store::has_alert_sent(
  self : Store,
  dedup_key : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT 1 FROM alert_logs WHERE dedup_key = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("has_alert_sent: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, dedup_key) catch { _ => () }
  stmt.step() catch { _ => false }
}

///|
pub fn Store::mark_alert_sent(
  self : Store,
  dedup_key : String,
  alert_type : String,
  monitor_id~ : String? = None,
  incident_id~ : String? = None,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT OR IGNORE INTO alert_logs (dedup_key, alert_type, monitor_id, incident_id, sent_at) VALUES (?1, ?2, ?3, ?4, ?5)",
  ) catch {
    e => raise @plugin_kit.Internal("mark_alert_sent: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, dedup_key) catch { _ => () }
  stmt.bind(index=2, alert_type) catch { _ => () }
  bind_opt_str(stmt, 3, monitor_id)
  bind_opt_str(stmt, 4, incident_id)
  stmt.bind(index=5, @plugin_kit.now_iso()) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
}

///|
/// ---------- Monitors Repository ----------

///|
priv struct MonitorRowRaw {
  id : String
  name : String
  group_name : String
  mtype : String
  target : String
  http_method : String
  expected_status : Int32
  keyword : String
  headers_json : String
  dns_record_type : String
  dns_expected : String
  heartbeat_token : String?
  interval_sec : Int32
  timeout_ms : Int32
  retry_threshold : Int32
  paused : Bool
  demo_mode : Bool
  status : String
  consecutive_failures : Int32
  last_latency_ms : Int32?
  last_checked_at : String?
  last_error : String
  ssl_days_remaining : Int32?
  ssl_expires_at : String?
  ssl_issuer : String?
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
fn read_monitor_row_raw(stmt : @sqlite3.Statement) -> MonitorRowRaw {
  {
    id: col_str(stmt, 0),
    name: col_str(stmt, 1),
    group_name: col_str(stmt, 2),
    mtype: col_str(stmt, 3),
    target: col_str(stmt, 4),
    http_method: col_str(stmt, 5),
    expected_status: col_i32(stmt, 6),
    keyword: col_str(stmt, 7),
    headers_json: col_str(stmt, 8),
    dns_record_type: col_str(stmt, 9),
    dns_expected: col_str(stmt, 10),
    heartbeat_token: col_opt_str(stmt, 11),
    interval_sec: col_i32(stmt, 12),
    timeout_ms: col_i32(stmt, 13),
    retry_threshold: col_i32(stmt, 14),
    paused: col_i32(stmt, 15) != 0,
    demo_mode: col_i32(stmt, 16) != 0,
    status: col_str(stmt, 17),
    consecutive_failures: col_i32(stmt, 18),
    last_latency_ms: col_opt_i32(stmt, 19),
    last_checked_at: col_opt_str(stmt, 20),
    last_error: col_str(stmt, 21),
    ssl_days_remaining: col_opt_i32(stmt, 22),
    ssl_expires_at: col_opt_str(stmt, 23),
    ssl_issuer: col_opt_str(stmt, 24),
    created_by: col_i32(stmt, 25),
    created_at: col_str(stmt, 26),
    updated_at: col_str(stmt, 27),
  }
}

///|
const MONITOR_SELECT_COLS : String = "id, name, group_name, type, target, method, expected_status, keyword, " +
  "headers_json, dns_record_type, dns_expected, heartbeat_token, " +
  "interval_sec, timeout_ms, retry_threshold, paused, demo_mode, status, " +
  "consecutive_failures, last_latency_ms, last_checked_at, last_error, " +
  "ssl_days_remaining, ssl_expires_at, ssl_issuer, created_by, created_at, updated_at"

///|
fn Store::hydrate_monitor(
  self : Store,
  row : MonitorRowRaw,
) -> Monitor raise @plugin_kit.ApiFail {
  let now_ms = @plugin_kit.now_ms()

  // Recent 30 checks (descending then reversed to ascending)
  let chk_stmt = self.conn.prepare(
    "SELECT id, status, latency_ms, status_code, message, checked_at " +
    "FROM monitor_checks WHERE monitor_id = ?1 ORDER BY checked_at DESC, id DESC LIMIT 30",
  ) catch {
    e => raise @plugin_kit.Internal("hydrate checks: \{@debug.to_string(e)}")
  }
  defer (chk_stmt.finalize() catch { _ => () })
  chk_stmt.bind(index=1, row.id) catch { _ => () }
  let checks_desc : Array[HeartbeatBar] = []
  while (chk_stmt.step() catch { _ => false }) {
    checks_desc.push({
      id: col_i64(chk_stmt, 0),
      status: col_str(chk_stmt, 1),
      latency_ms: col_i32(chk_stmt, 2),
      status_code: col_opt_i32(chk_stmt, 3),
      message: col_str(chk_stmt, 4),
      checked_at: col_str(chk_stmt, 5),
    })
  }
  let recent_heartbeats : Array[HeartbeatBar] = []
  let mut k = checks_desc.length() - 1
  while k >= 0 {
    recent_heartbeats.push(checks_desc[k])
    k -= 1
  }

  // 24h uptime from monitor_checks
  let since_24h = @plugin_kit.format_iso_ms(now_ms - 86_400_000L)
  let s24_stmt = self.conn.prepare(
    "SELECT COUNT(*), SUM(CASE WHEN status != 'down' THEN 1 ELSE 0 END), " +
    "AVG(CASE WHEN latency_ms > 0 THEN latency_ms ELSE NULL END) " +
    "FROM monitor_checks WHERE monitor_id = ?1 AND checked_at >= ?2",
  ) catch {
    e => raise @plugin_kit.Internal("hydrate 24h: \{@debug.to_string(e)}")
  }
  defer (s24_stmt.finalize() catch { _ => () })
  s24_stmt.bind(index=1, row.id) catch { _ => () }
  s24_stmt.bind(index=2, since_24h) catch { _ => () }
  let mut total_24h : Int32 = 0
  let mut ok_24h : Int32 = 0
  let mut avg_lat_24h : Double? = None
  if (s24_stmt.step() catch { _ => false }) {
    total_24h = col_i32(s24_stmt, 0)
    ok_24h = col_i32(s24_stmt, 1)
    avg_lat_24h = col_opt_f64(s24_stmt, 2)
  }

  // 30d uptime from monitor_daily_stats
  let since_30d = iso_date_days_ago(29, now_ms~)
  let s30_stmt = self.conn.prepare(
    "SELECT SUM(total_checks), SUM(up_checks + degraded_checks), " +
    "AVG(CASE WHEN avg_latency_ms > 0 THEN avg_latency_ms ELSE NULL END) " +
    "FROM monitor_daily_stats WHERE monitor_id = ?1 AND stat_date >= ?2",
  ) catch {
    e => raise @plugin_kit.Internal("hydrate 30d: \{@debug.to_string(e)}")
  }
  defer (s30_stmt.finalize() catch { _ => () })
  s30_stmt.bind(index=1, row.id) catch { _ => () }
  s30_stmt.bind(index=2, since_30d) catch { _ => () }
  let mut total_30d : Int32 = 0
  let mut ok_30d : Int32 = 0
  let mut avg_lat_30d : Double? = None
  if (s30_stmt.step() catch { _ => false }) {
    total_30d = col_i32(s30_stmt, 0)
    ok_30d = col_i32(s30_stmt, 1)
    avg_lat_30d = col_opt_f64(s30_stmt, 2)
  }

  let uptime_24h = if total_24h > 0 {
    round2(ok_24h.to_double() / total_24h.to_double() * 100.0)
  } else if row.status == "down" {
    0.0
  } else {
    100.0
  }

  let uptime_30d = if total_30d > 0 {
    round2(ok_30d.to_double() / total_30d.to_double() * 100.0)
  } else {
    uptime_24h
  }

  let avg_latency_ms = match avg_lat_24h {
    Some(v) => v.round().to_int()
    None =>
      match avg_lat_30d {
        Some(v) => v.round().to_int()
        None => row.last_latency_ms.unwrap_or(0)
      }
  }

  {
    id: row.id,
    name: row.name,
    group_name: row.group_name,
    mtype: row.mtype,
    target: row.target,
    http_method: row.http_method,
    expected_status: row.expected_status,
    keyword: row.keyword,
    headers: parse_headers_json(row.headers_json),
    dns_record_type: row.dns_record_type,
    dns_expected: row.dns_expected,
    heartbeat_token: row.heartbeat_token,
    interval_sec: row.interval_sec,
    timeout_ms: row.timeout_ms,
    retry_threshold: row.retry_threshold,
    paused: row.paused,
    demo_mode: row.demo_mode,
    status: if row.paused { "paused" } else { row.status },
    consecutive_failures: row.consecutive_failures,
    last_latency_ms: row.last_latency_ms,
    last_checked_at: row.last_checked_at,
    last_error: row.last_error,
    ssl_days_remaining: row.ssl_days_remaining,
    ssl_expires_at: row.ssl_expires_at,
    ssl_issuer: row.ssl_issuer,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    avg_latency_ms,
    uptime_24h,
    uptime_30d,
    recent_heartbeats,
  }
}

///|
pub fn Store::list_monitors(
  self : Store,
  status~ : String = "all",
  mtype~ : String = "all",
  group~ : String = "all",
  keyword~ : String = "",
) -> (Array[Monitor], MonitorKpi, Array[String]) raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{MONITOR_SELECT_COLS} FROM monitors ORDER BY created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_monitors: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })

  let raw_rows : Array[MonitorRowRaw] = []
  while (stmt.step() catch { _ => false }) {
    raw_rows.push(read_monitor_row_raw(stmt))
  }

  let all : Array[Monitor] = []
  let groups : Array[String] = []
  for r in raw_rows {
    let m = self.hydrate_monitor(r)
    all.push(m)
    if !groups.contains(m.group_name) {
      groups.push(m.group_name)
    }
  }
  groups.sort()

  let total = all.length()
  let mut up : Int32 = 0
  let mut down : Int32 = 0
  let mut paused : Int32 = 0
  let mut expiring_ssl : Int32 = 0
  let mut uptime_sum : Double = 0.0
  for m in all {
    uptime_sum += m.uptime_30d
    if m.paused {
      paused += 1
    } else if m.status == "up" || m.status == "degraded" {
      up += 1
    } else if m.status == "down" {
      down += 1
    }
    if m.ssl_days_remaining is Some(d) && d <= 30 {
      expiring_ssl += 1
    }
  }
  let avg_uptime_30d = if total > 0 {
    round2(uptime_sum / total.to_double())
  } else {
    100.0
  }

  let kw_lower = keyword.trim().to_owned().to_lower()
  let filtered : Array[Monitor] = []
  for m in all {
    if status != "" && status != "all" && m.status != status {
      continue
    }
    if mtype != "" && mtype != "all" && m.mtype != mtype {
      continue
    }
    if group != "" && group != "all" && m.group_name != group {
      continue
    }
    if kw_lower != "" {
      if !m.name.to_lower().contains(kw_lower) &&
        !m.target.to_lower().contains(kw_lower) &&
        !m.group_name.to_lower().contains(kw_lower) {
        continue
      }
    }
    filtered.push(m)
  }

  let kpi : MonitorKpi = {
    total,
    up,
    down,
    paused,
    avg_uptime_30d,
    expiring_ssl_count: expiring_ssl,
    unresolved_incidents: self.count_unresolved_incidents(),
  }
  (filtered, kpi, groups)
}

///|
pub fn Store::get_monitor_by_id(
  self : Store,
  id : String,
) -> Monitor? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{MONITOR_SELECT_COLS} FROM monitors WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_monitor: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(self.hydrate_monitor(read_monitor_row_raw(stmt)))
  } else {
    None
  }
}

///|
pub fn Store::get_monitor_by_heartbeat_token(
  self : Store,
  token : String,
) -> Monitor? raise @plugin_kit.ApiFail {
  let clean = token.trim().to_owned()
  if clean == "" {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT \{MONITOR_SELECT_COLS} FROM monitors WHERE heartbeat_token = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_mon_hb: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, clean) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(self.hydrate_monitor(read_monitor_row_raw(stmt)))
  } else {
    None
  }
}

///|
pub fn Store::get_monitor_daily_stats(
  self : Store,
  monitor_id : String,
  days~ : Int32 = 90,
) -> Array[DailyStat] raise @plugin_kit.ApiFail {
  let now_ms = @plugin_kit.now_ms()
  let start_date = iso_date_days_ago(days - 1, now_ms~)
  let stmt = self.conn.prepare(
    "SELECT stat_date, total_checks, up_checks, degraded_checks, down_checks, avg_latency_ms, downtime_minutes " +
    "FROM monitor_daily_stats WHERE monitor_id = ?1 AND stat_date >= ?2 ORDER BY stat_date ASC",
  ) catch {
    e => raise @plugin_kit.Internal("daily_stats: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, monitor_id) catch { _ => () }
  stmt.bind(index=2, start_date) catch { _ => () }

  let map : Map[String, (Int32, Int32, Int32, Int32, Double, Double)] = Map([])
  while (stmt.step() catch { _ => false }) {
    let dt = col_str(stmt, 0)
    map[dt] = (
      col_i32(stmt, 1),
      col_i32(stmt, 2),
      col_i32(stmt, 3),
      col_i32(stmt, 4),
      col_f64(stmt, 5),
      col_f64(stmt, 6),
    )
  }

  let out : Array[DailyStat] = []
  let mut i = days - 1
  while i >= 0 {
    let d = iso_date_days_ago(i, now_ms~)
    match map.get(d) {
      None =>
        out.push({
          date: d,
          total_checks: 0,
          up_checks: 0,
          degraded_checks: 0,
          down_checks: 0,
          uptime_pct: 100.0,
          avg_latency_ms: 0,
          downtime_minutes: 0.0,
          status: "none",
        })
      Some((total, up_c, deg_c, down_c, avg_lat, dt_min)) =>
        if total <= 0 {
          out.push({
            date: d,
            total_checks: 0,
            up_checks: 0,
            degraded_checks: 0,
            down_checks: 0,
            uptime_pct: 100.0,
            avg_latency_ms: 0,
            downtime_minutes: 0.0,
            status: "none",
          })
        } else {
          let ok_c = up_c + deg_c
          let pct = round2(ok_c.to_double() / total.to_double() * 100.0)
          let st = if down_c > 0 && pct < 99.0 {
            "down"
          } else if down_c > 0 || deg_c > 0 {
            "degraded"
          } else {
            "up"
          }
          out.push({
            date: d,
            total_checks: total,
            up_checks: up_c,
            degraded_checks: deg_c,
            down_checks: down_c,
            uptime_pct: pct,
            avg_latency_ms: avg_lat.round().to_int(),
            downtime_minutes: round1(dt_min),
            status: st,
          })
        }
    }
    i -= 1
  }
  out
}

///|
pub fn Store::get_monitor_detail(
  self : Store,
  id : String,
) -> MonitorDetail? raise @plugin_kit.ApiFail {
  let mon = match self.get_monitor_by_id(id) {
    Some(m) => m
    None => return None
  }
  let stmt = self.conn.prepare(
    "SELECT id, status, latency_ms, status_code, message, checked_at " +
    "FROM monitor_checks WHERE monitor_id = ?1 ORDER BY checked_at DESC, id DESC LIMIT 60",
  ) catch {
    e => raise @plugin_kit.Internal("detail checks: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let checks : Array[HeartbeatBar] = []
  while (stmt.step() catch { _ => false }) {
    checks.push({
      id: col_i64(stmt, 0),
      status: col_str(stmt, 1),
      latency_ms: col_i32(stmt, 2),
      status_code: col_opt_i32(stmt, 3),
      message: col_str(stmt, 4),
      checked_at: col_str(stmt, 5),
    })
  }
  Some({
    monitor: mon,
    checks,
    daily_stats: self.get_monitor_daily_stats(id, days=90),
    recent_incidents: self.list_incidents(monitor_id=Some(id), limit=10),
  })
}

///|
pub fn Store::create_monitor(
  self : Store,
  input : CreateMonitorInput,
  created_by : Int32,
) -> Monitor raise @plugin_kit.ApiFail {
  let id = "mon_\{self.random_hex_sync(8)}"
  let now = @plugin_kit.now_iso()
  let interval_sec = normalize_interval_sec(input.interval_sec)
  let timeout_ms = clamp_timeout_ms(input.timeout_ms)
  let retry_threshold = clamp_retry_threshold(input.retry_threshold)
  let hb_token : String? = if input.mtype == "heartbeat" {
    Some("hb_\{self.random_hex_sync(12)}")
  } else {
    None
  }
  let grp = input.group_name.trim().to_owned()
  let group_name = if grp == "" { "核心业务" } else { grp }
  let exp_status = if input.expected_status > 0 {
    input.expected_status
  } else {
    200
  }
  let init_status = if input.paused { "paused" } else { "pending" }

  let stmt = self.conn.prepare(
    "INSERT INTO monitors (" +
    "id, name, group_name, type, target, method, expected_status, keyword, " +
    "headers_json, dns_record_type, dns_expected, heartbeat_token, " +
    "interval_sec, timeout_ms, retry_threshold, paused, demo_mode, status, " +
    "consecutive_failures, last_latency_ms, last_checked_at, last_error, " +
    "created_by, created_at, updated_at" +
    ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,0,?17,0,NULL,NULL,'',?18,?19,?20)",
  ) catch {
    e => raise @plugin_kit.Internal("create_monitor: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, input.name.trim().to_owned()) catch { _ => () }
  stmt.bind(index=3, group_name) catch { _ => () }
  stmt.bind(index=4, input.mtype) catch { _ => () }
  stmt.bind(index=5, input.target.trim().to_owned()) catch { _ => () }
  stmt.bind(index=6, input.http_method) catch { _ => () }
  stmt.bind(index=7, exp_status.to_int64()) catch { _ => () }
  stmt.bind(index=8, input.keyword.trim().to_owned()) catch { _ => () }
  stmt.bind(index=9, headers_to_json_str(input.headers)) catch { _ => () }
  stmt.bind(index=10, input.dns_record_type) catch { _ => () }
  stmt.bind(index=11, input.dns_expected.trim().to_owned()) catch { _ => () }
  bind_opt_str(stmt, 12, hb_token)
  stmt.bind(index=13, interval_sec.to_int64()) catch { _ => () }
  stmt.bind(index=14, timeout_ms.to_int64()) catch { _ => () }
  stmt.bind(index=15, retry_threshold.to_int64()) catch { _ => () }
  stmt.bind(index=16, if input.paused { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=17, init_status) catch { _ => () }
  stmt.bind(index=18, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=19, now) catch { _ => () }
  stmt.bind(index=20, now) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("create_monitor step: \{@debug.to_string(e)}")
  }
  match self.get_monitor_by_id(id) {
    Some(m) => m
    None => raise @plugin_kit.Internal("Failed to load created monitor")
  }
}

///|
pub fn Store::update_monitor(
  self : Store,
  id : String,
  patch : Map[String, Json],
) -> Monitor? raise @plugin_kit.ApiFail {
  let existing = match self.get_monitor_by_id(id) {
    Some(m) => m
    None => return None
  }
  let now = @plugin_kit.now_iso()
  let next_name = match json_opt_str(patch, "name") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.name
  }
  let next_group = match json_opt_str(patch, "groupName") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.group_name
  }
  let next_type = match json_opt_str(patch, "type") {
    Some(s) if is_valid_monitor_type(s) => s
    _ => existing.mtype
  }
  let next_target = match json_opt_str(patch, "target") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.target
  }
  let next_method = match json_opt_str(patch, "method") {
    Some(s) if is_valid_http_method(s) => s
    _ => existing.http_method
  }
  let next_expected_status = match json_opt_int(patch, "expectedStatus") {
    Some(n) if n > 0 => n
    _ => existing.expected_status
  }
  let next_keyword = match json_opt_str(patch, "keyword") {
    Some(s) => s.trim().to_owned()
    None => existing.keyword
  }
  let next_headers = match patch.get("headers") {
    Some(Object(hm)) => {
      let out : Map[String, String] = Map([])
      for k, v in hm {
        let tk = k.trim().to_owned()
        if tk != "" && v is String(s) {
          out[tk] = s
        }
      }
      out
    }
    _ => existing.headers
  }
  let next_dns_type = match json_opt_str(patch, "dnsRecordType") {
    Some(s) if is_valid_dns_type(s) => s
    _ => existing.dns_record_type
  }
  let next_dns_expected = match json_opt_str(patch, "dnsExpected") {
    Some(s) => s.trim().to_owned()
    None => existing.dns_expected
  }
  let next_interval = match json_opt_int(patch, "intervalSec") {
    Some(n) => normalize_interval_sec(n)
    None => existing.interval_sec
  }
  let next_timeout = match json_opt_int(patch, "timeoutMs") {
    Some(n) => clamp_timeout_ms(n)
    None => existing.timeout_ms
  }
  let next_retry = match json_opt_int(patch, "retryThreshold") {
    Some(n) => clamp_retry_threshold(n)
    None => existing.retry_threshold
  }
  let next_paused = json_opt_bool(patch, "paused").unwrap_or(existing.paused)
  let next_demo = json_opt_bool(patch, "demoMode").unwrap_or(existing.demo_mode)
  let next_status = if next_paused {
    "paused"
  } else if existing.status == "paused" {
    "pending"
  } else {
    existing.status
  }
  let next_hb_token : String? = if next_type == "heartbeat" {
    match existing.heartbeat_token {
      Some(t) if t != "" => Some(t)
      _ => Some("hb_\{self.random_hex_sync(12)}")
    }
  } else {
    None
  }

  let stmt = self.conn.prepare(
    "UPDATE monitors SET " +
    "name=?1, group_name=?2, type=?3, target=?4, method=?5, expected_status=?6, keyword=?7, " +
    "headers_json=?8, dns_record_type=?9, dns_expected=?10, heartbeat_token=?11, " +
    "interval_sec=?12, timeout_ms=?13, retry_threshold=?14, paused=?15, demo_mode=?16, " +
    "status=?17, updated_at=?18 WHERE id=?19",
  ) catch {
    e => raise @plugin_kit.Internal("update_monitor: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_name) catch { _ => () }
  stmt.bind(index=2, next_group) catch { _ => () }
  stmt.bind(index=3, next_type) catch { _ => () }
  stmt.bind(index=4, next_target) catch { _ => () }
  stmt.bind(index=5, next_method) catch { _ => () }
  stmt.bind(index=6, next_expected_status.to_int64()) catch { _ => () }
  stmt.bind(index=7, next_keyword) catch { _ => () }
  stmt.bind(index=8, headers_to_json_str(next_headers)) catch { _ => () }
  stmt.bind(index=9, next_dns_type) catch { _ => () }
  stmt.bind(index=10, next_dns_expected) catch { _ => () }
  bind_opt_str(stmt, 11, next_hb_token)
  stmt.bind(index=12, next_interval.to_int64()) catch { _ => () }
  stmt.bind(index=13, next_timeout.to_int64()) catch { _ => () }
  stmt.bind(index=14, next_retry.to_int64()) catch { _ => () }
  stmt.bind(index=15, if next_paused { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=16, if next_demo { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=17, next_status) catch { _ => () }
  stmt.bind(index=18, now) catch { _ => () }
  stmt.bind(index=19, id) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("update_monitor step: \{@debug.to_string(e)}")
  }
  self.get_monitor_by_id(id)
}

///|
pub fn Store::delete_monitor(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM monitors WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_monitor: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  let changes = self.conn.changes() catch { _ => 0L }
  changes > 0L
}

///|
/// Record a single probe outcome, apply consecutive failure debounce (`retry_threshold`),
/// roll up `monitor_daily_stats`, and detect `flipped_to_down` / `flipped_to_up`.
pub fn Store::record_probe_result(
  self : Store,
  monitor_id : String,
  outcome : ProbeOutcome,
  checked_at~ : String = @plugin_kit.now_iso(),
) -> RecordedCheckResult? raise @plugin_kit.ApiFail {
  let row_stmt = self.conn.prepare(
    "SELECT \{MONITOR_SELECT_COLS} FROM monitors WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("record_probe fetch: \{@debug.to_string(e)}")
  }
  defer (row_stmt.finalize() catch { _ => () })
  row_stmt.bind(index=1, monitor_id) catch { _ => () }
  if !(row_stmt.step() catch { _ => false }) {
    return None
  }
  let row = read_monitor_row_raw(row_stmt)

  let previous_status = if row.paused { "paused" } else { row.status }
  let threshold = if row.retry_threshold > 1 { row.retry_threshold } else { 1 }
  let mut consecutive_failures = row.consecutive_failures
  let next_status = if outcome.status == "down" {
    consecutive_failures += 1
    if consecutive_failures >= threshold {
      "down"
    } else {
      "degraded"
    }
  } else {
    consecutive_failures = 0
    if outcome.status == "degraded" {
      "degraded"
    } else {
      "up"
    }
  }

  let stat_date = if checked_at.length() >= 10 {
    checked_at[:10].to_owned()
  } else {
    @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  }
  let downtime_delta = if outcome.status == "down" {
    round2(row.interval_sec.to_double() / 60.0)
  } else {
    0.0
  }
  let safe_latency = if outcome.latency_ms < 0 { 0 } else { outcome.latency_ms }
  let msg_trunc = truncate_str(outcome.message, 500)

  let next_ssl_days = match outcome.ssl_days_remaining {
    Some(d) => Some(d)
    None => row.ssl_days_remaining
  }
  let next_ssl_exp = match outcome.ssl_expires_at {
    Some(s) => Some(s)
    None => row.ssl_expires_at
  }
  let next_ssl_issuer = match outcome.ssl_issuer {
    Some(s) => Some(s)
    None => row.ssl_issuer
  }

  self.with_immediate_tx(() => {
    let ins_chk = self.conn.prepare(
      "INSERT INTO monitor_checks (monitor_id, status, latency_ms, status_code, message, ssl_days_remaining, checked_at) " +
      "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    ) catch {
      e => raise @plugin_kit.Internal("ins_chk: \{@debug.to_string(e)}")
    }
    defer (ins_chk.finalize() catch { _ => () })
    ins_chk.bind(index=1, monitor_id) catch { _ => () }
    ins_chk.bind(index=2, outcome.status) catch { _ => () }
    ins_chk.bind(index=3, safe_latency.to_int64()) catch { _ => () }
    bind_opt_i32(ins_chk, 4, outcome.status_code)
    ins_chk.bind(index=5, msg_trunc) catch { _ => () }
    bind_opt_i32(ins_chk, 6, outcome.ssl_days_remaining)
    ins_chk.bind(index=7, checked_at) catch { _ => () }
    let _ = ins_chk.step() catch { _ => false }

    // Cap raw check logs to 500 per monitor
    let prune = self.conn.prepare(
      "DELETE FROM monitor_checks WHERE monitor_id = ?1 AND id NOT IN (" +
      "SELECT id FROM monitor_checks WHERE monitor_id = ?2 ORDER BY id DESC LIMIT 500)",
    ) catch {
      e => raise @plugin_kit.Internal("prune checks: \{@debug.to_string(e)}")
    }
    defer (prune.finalize() catch { _ => () })
    prune.bind(index=1, monitor_id) catch { _ => () }
    prune.bind(index=2, monitor_id) catch { _ => () }
    let _ = prune.step() catch { _ => false }

    // Upsert monitor_daily_stats
    let sel_day = self.conn.prepare(
      "SELECT total_checks, avg_latency_ms FROM monitor_daily_stats WHERE monitor_id = ?1 AND stat_date = ?2",
    ) catch {
      e => raise @plugin_kit.Internal("sel_day: \{@debug.to_string(e)}")
    }
    defer (sel_day.finalize() catch { _ => () })
    sel_day.bind(index=1, monitor_id) catch { _ => () }
    sel_day.bind(index=2, stat_date) catch { _ => () }
    let up_inc : Int64 = if outcome.status == "up" { 1L } else { 0L }
    let deg_inc : Int64 = if outcome.status == "degraded" { 1L } else { 0L }
    let down_inc : Int64 = if outcome.status == "down" { 1L } else { 0L }

    if (sel_day.step() catch { _ => false }) {
      let prev_total = col_i32(sel_day, 0)
      let prev_avg = col_f64(sel_day, 1)
      let next_total = prev_total + 1
      let next_avg = (prev_avg * prev_total.to_double() +
        safe_latency.to_double()) /
        next_total.to_double()
      let upd_day = self.conn.prepare(
        "UPDATE monitor_daily_stats SET " +
        "total_checks = ?1, up_checks = up_checks + ?2, degraded_checks = degraded_checks + ?3, " +
        "down_checks = down_checks + ?4, avg_latency_ms = ?5, downtime_minutes = downtime_minutes + ?6 " +
        "WHERE monitor_id = ?7 AND stat_date = ?8",
      ) catch {
        e => raise @plugin_kit.Internal("upd_day: \{@debug.to_string(e)}")
      }
      defer (upd_day.finalize() catch { _ => () })
      upd_day.bind(index=1, next_total.to_int64()) catch { _ => () }
      upd_day.bind(index=2, up_inc) catch { _ => () }
      upd_day.bind(index=3, deg_inc) catch { _ => () }
      upd_day.bind(index=4, down_inc) catch { _ => () }
      upd_day.bind(index=5, next_avg) catch { _ => () }
      upd_day.bind(index=6, downtime_delta) catch { _ => () }
      upd_day.bind(index=7, monitor_id) catch { _ => () }
      upd_day.bind(index=8, stat_date) catch { _ => () }
      let _ = upd_day.step() catch { _ => false }
    } else {
      let ins_day = self.conn.prepare(
        "INSERT INTO monitor_daily_stats (" +
        "monitor_id, stat_date, total_checks, up_checks, degraded_checks, down_checks, avg_latency_ms, downtime_minutes" +
        ") VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6, ?7)",
      ) catch {
        e => raise @plugin_kit.Internal("ins_day: \{@debug.to_string(e)}")
      }
      defer (ins_day.finalize() catch { _ => () })
      ins_day.bind(index=1, monitor_id) catch { _ => () }
      ins_day.bind(index=2, stat_date) catch { _ => () }
      ins_day.bind(index=3, up_inc) catch { _ => () }
      ins_day.bind(index=4, deg_inc) catch { _ => () }
      ins_day.bind(index=5, down_inc) catch { _ => () }
      ins_day.bind(index=6, safe_latency.to_double()) catch { _ => () }
      ins_day.bind(index=7, downtime_delta) catch { _ => () }
      let _ = ins_day.step() catch { _ => false }
    }

    let upd_mon = self.conn.prepare(
      "UPDATE monitors SET " +
      "status=?1, consecutive_failures=?2, last_latency_ms=?3, last_checked_at=?4, " +
      "last_error=?5, ssl_days_remaining=?6, ssl_expires_at=?7, ssl_issuer=?8, updated_at=?9 " +
      "WHERE id=?10",
    ) catch {
      e => raise @plugin_kit.Internal("upd_mon: \{@debug.to_string(e)}")
    }
    defer (upd_mon.finalize() catch { _ => () })
    upd_mon.bind(index=1, if row.paused { "paused" } else { next_status }) catch {
      _ => ()
    }
    upd_mon.bind(index=2, consecutive_failures.to_int64()) catch { _ => () }
    upd_mon.bind(index=3, safe_latency.to_int64()) catch { _ => () }
    upd_mon.bind(index=4, checked_at) catch { _ => () }
    upd_mon.bind(index=5, if outcome.status == "down" { msg_trunc } else { "" }) catch {
      _ => ()
    }
    bind_opt_i32(upd_mon, 6, next_ssl_days)
    bind_opt_str(upd_mon, 7, next_ssl_exp)
    bind_opt_str(upd_mon, 8, next_ssl_issuer)
    upd_mon.bind(index=9, checked_at) catch { _ => () }
    upd_mon.bind(index=10, monitor_id) catch { _ => () }
    let _ = upd_mon.step() catch { _ => false }
  })

  let flipped_to_down = previous_status != "down" && next_status == "down"
  let flipped_to_up = previous_status == "down" &&
    (next_status == "up" || next_status == "degraded")

  match self.get_monitor_by_id(monitor_id) {
    Some(mon) =>
      Some({
        monitor: mon,
        previous_status,
        next_status,
        flipped_to_down,
        flipped_to_up,
      })
    None => None
  }
}

///|
pub fn Store::list_due_monitors_for_scheduler(
  self : Store,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Array[Monitor] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{MONITOR_SELECT_COLS} FROM monitors WHERE paused = 0 AND demo_mode = 0 ORDER BY last_checked_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("due_monitors: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let rows : Array[MonitorRowRaw] = []
  while (stmt.step() catch { _ => false }) {
    rows.push(read_monitor_row_raw(stmt))
  }
  let due : Array[Monitor] = []
  for r in rows {
    match r.last_checked_at {
      None => due.push(self.hydrate_monitor(r))
      Some(ts) => {
        let last_ms = @plugin_kit.parse_iso_to_ms(ts).unwrap_or(0L)
        let elapsed = now_ms - last_ms
        if elapsed >= r.interval_sec.to_int64() * 1000L - 2000L {
          due.push(self.hydrate_monitor(r))
        }
      }
    }
  }
  due
}

///|
pub fn Store::query_sla_summary_for_range(
  self : Store,
  start_date : String,
  end_date : String,
) -> Array[SlaSummaryRow] raise @plugin_kit.ApiFail {
  let mstmt = self.conn.prepare(
    "SELECT \{MONITOR_SELECT_COLS} FROM monitors ORDER BY group_name ASC, name ASC",
  ) catch {
    e => raise @plugin_kit.Internal("sla_monitors: \{@debug.to_string(e)}")
  }
  defer (mstmt.finalize() catch { _ => () })
  let rows : Array[MonitorRowRaw] = []
  while (mstmt.step() catch { _ => false }) {
    rows.push(read_monitor_row_raw(mstmt))
  }

  let astmt = self.conn.prepare(
    "SELECT SUM(total_checks), SUM(up_checks + degraded_checks), " +
    "AVG(CASE WHEN avg_latency_ms > 0 THEN avg_latency_ms ELSE NULL END), " +
    "SUM(downtime_minutes) " +
    "FROM monitor_daily_stats WHERE monitor_id = ?1 AND stat_date >= ?2 AND stat_date <= ?3",
  ) catch {
    e => raise @plugin_kit.Internal("sla_agg: \{@debug.to_string(e)}")
  }
  defer (astmt.finalize() catch { _ => () })

  let out : Array[SlaSummaryRow] = []
  for m in rows {
    astmt.reset(clear_bindings=true) catch { _ => () }
    astmt.bind(index=1, m.id) catch { _ => () }
    astmt.bind(index=2, start_date) catch { _ => () }
    astmt.bind(index=3, end_date) catch { _ => () }
    let mut total_checks : Int32 = 0
    let mut ok_checks : Int32 = 0
    let mut avg_lat : Double = 0.0
    let mut downtime_min : Double = 0.0
    if (astmt.step() catch { _ => false }) {
      total_checks = col_i32(astmt, 0)
      ok_checks = col_i32(astmt, 1)
      avg_lat = col_opt_f64(astmt, 2).unwrap_or(
        m.last_latency_ms.unwrap_or(0).to_double(),
      )
      downtime_min = col_f64(astmt, 3)
    }
    let uptime_pct = if total_checks > 0 {
      round2(ok_checks.to_double() / total_checks.to_double() * 100.0)
    } else if m.status == "down" {
      0.0
    } else {
      100.0
    }
    out.push({
      monitor_id: m.id,
      name: m.name,
      group_name: m.group_name,
      mtype: m.mtype,
      status: if m.paused { "paused" } else { m.status },
      total_checks,
      ok_checks,
      uptime_pct,
      avg_latency_ms: avg_lat.round().to_int(),
      downtime_minutes: round1(downtime_min),
      ssl_days_remaining: m.ssl_days_remaining,
    })
  }
  out
}

///|
/// ---------- Incidents Repository ----------

///|
const INCIDENT_SELECT_COLS : String = "id, kind, title, status, severity, monitor_id, monitor_name, " +
  "auto_generated, summary, error_detail, started_at, scheduled_start, scheduled_end, " +
  "resolved_at, mttr_seconds, created_by, created_by_name, created_at, updated_at"

///|
fn Store::insert_incident_raw(
  self : Store,
  id : String,
  kind : String,
  title : String,
  status : String,
  severity : String,
  monitor_id : String?,
  monitor_name : String,
  auto_generated : Bool,
  summary : String,
  error_detail : String,
  started_at : String,
  scheduled_start : String?,
  scheduled_end : String?,
  resolved_at : String?,
  mttr_seconds : Int32?,
  created_by : Int32,
  created_by_name : String,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO incidents (" +
    INCIDENT_SELECT_COLS +
    ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_incident: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, kind) catch { _ => () }
  stmt.bind(index=3, title) catch { _ => () }
  stmt.bind(index=4, status) catch { _ => () }
  stmt.bind(index=5, severity) catch { _ => () }
  bind_opt_str(stmt, 6, monitor_id)
  stmt.bind(index=7, monitor_name) catch { _ => () }
  stmt.bind(index=8, if auto_generated { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, summary) catch { _ => () }
  stmt.bind(index=10, error_detail) catch { _ => () }
  stmt.bind(index=11, started_at) catch { _ => () }
  bind_opt_str(stmt, 12, scheduled_start)
  bind_opt_str(stmt, 13, scheduled_end)
  bind_opt_str(stmt, 14, resolved_at)
  bind_opt_i32(stmt, 15, mttr_seconds)
  stmt.bind(index=16, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=17, created_by_name) catch { _ => () }
  stmt.bind(index=18, created_at) catch { _ => () }
  stmt.bind(index=19, updated_at) catch { _ => () }
  let _ = stmt.step() catch {
    e =>
      raise @plugin_kit.Internal("insert_incident step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::insert_incident_update_raw(
  self : Store,
  id : String,
  incident_id : String,
  status : String,
  message : String,
  author_id : Int32,
  author_name : String,
  created_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO incident_updates (id, incident_id, status, message, author_id, author_name, created_at) " +
    "VALUES (?1,?2,?3,?4,?5,?6,?7)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_upd: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, incident_id) catch { _ => () }
  stmt.bind(index=3, status) catch { _ => () }
  stmt.bind(index=4, message) catch { _ => () }
  stmt.bind(index=5, author_id.to_int64()) catch { _ => () }
  stmt.bind(index=6, author_name) catch { _ => () }
  stmt.bind(index=7, created_at) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_upd step: \{@debug.to_string(e)}")
  }
}

///|
fn Store::load_incident_updates(
  self : Store,
  incident_id : String,
) -> Array[IncidentUpdate] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id, incident_id, status, message, author_id, author_name, created_at " +
    "FROM incident_updates WHERE incident_id = ?1 ORDER BY created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("load_updates: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, incident_id) catch { _ => () }
  let out : Array[IncidentUpdate] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      incident_id: col_str(stmt, 1),
      status: col_str(stmt, 2),
      message: col_str(stmt, 3),
      author_id: col_i32(stmt, 4),
      author_name: col_str(stmt, 5),
      created_at: col_str(stmt, 6),
    })
  }
  out
}

///|
fn Store::read_incident_from_stmt(
  self : Store,
  stmt : @sqlite3.Statement,
) -> Incident raise @plugin_kit.ApiFail {
  let id = col_str(stmt, 0)
  {
    id,
    kind: col_str(stmt, 1),
    title: col_str(stmt, 2),
    status: col_str(stmt, 3),
    severity: col_str(stmt, 4),
    monitor_id: col_opt_str(stmt, 5),
    monitor_name: col_str(stmt, 6),
    auto_generated: col_i32(stmt, 7) != 0,
    summary: col_str(stmt, 8),
    error_detail: col_str(stmt, 9),
    started_at: col_str(stmt, 10),
    scheduled_start: col_opt_str(stmt, 11),
    scheduled_end: col_opt_str(stmt, 12),
    resolved_at: col_opt_str(stmt, 13),
    mttr_seconds: col_opt_i32(stmt, 14),
    created_by: col_i32(stmt, 15),
    created_by_name: col_str(stmt, 16),
    created_at: col_str(stmt, 17),
    updated_at: col_str(stmt, 18),
    updates: self.load_incident_updates(id),
  }
}

///|
pub fn Store::count_unresolved_incidents(
  self : Store,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT COUNT(*) FROM incidents WHERE kind = 'incident' AND status NOT IN ('resolved', 'completed')",
  ) catch {
    e => raise @plugin_kit.Internal("count_unresolved: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  if (stmt.step() catch { _ => false }) {
    col_i32(stmt, 0)
  } else {
    0
  }
}

///|
pub fn Store::list_incidents(
  self : Store,
  kind~ : String = "all",
  status~ : String = "all",
  monitor_id~ : String? = None,
  limit~ : Int32 = 100,
) -> Array[Incident] raise @plugin_kit.ApiFail {
  let clauses : Array[String] = []
  let bind_vals : Array[String] = []
  let mut p_idx : Int32 = 1

  if kind != "" && kind != "all" {
    clauses.push("kind = ?\{p_idx}")
    bind_vals.push(kind)
    p_idx += 1
  }
  if status != "" && status != "all" {
    if status == "open" {
      clauses.push("status NOT IN ('resolved', 'completed')")
    } else {
      clauses.push("status = ?\{p_idx}")
      bind_vals.push(status)
      p_idx += 1
    }
  }
  if monitor_id is Some(mid) && mid != "" {
    clauses.push("monitor_id = ?\{p_idx}")
    bind_vals.push(mid)
    p_idx += 1
  }

  let where_sql = if clauses.is_empty() {
    ""
  } else {
    "WHERE " + clauses.join(" AND ")
  }
  let safe_limit = if limit < 1 {
    1
  } else if limit > 200 {
    200
  } else {
    limit
  }
  let sql = "SELECT \{INCIDENT_SELECT_COLS} FROM incidents \{where_sql} ORDER BY started_at DESC LIMIT ?\{p_idx}"
  let stmt = self.conn.prepare(sql) catch {
    e => raise @plugin_kit.Internal("list_incidents: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  for idx, val in bind_vals {
    stmt.bind(index=idx + 1, val) catch { _ => () }
  }
  stmt.bind(index=p_idx, safe_limit.to_int64()) catch { _ => () }

  let out : Array[Incident] = []
  while (stmt.step() catch { _ => false }) {
    out.push(self.read_incident_from_stmt(stmt))
  }
  out
}

///|
pub fn Store::list_incidents_in_date_range(
  self : Store,
  start_date : String,
  end_date : String,
) -> Array[Incident] raise @plugin_kit.ApiFail {
  let start_iso = "\{start_date}T00:00:00.000Z"
  let end_iso = "\{end_date}T23:59:59.999Z"
  let stmt = self.conn.prepare(
    "SELECT \{INCIDENT_SELECT_COLS} FROM incidents WHERE started_at >= ?1 AND started_at <= ?2 ORDER BY started_at DESC",
  ) catch {
    e => raise @plugin_kit.Internal("incidents_range: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, start_iso) catch { _ => () }
  stmt.bind(index=2, end_iso) catch { _ => () }
  let out : Array[Incident] = []
  while (stmt.step() catch { _ => false }) {
    out.push(self.read_incident_from_stmt(stmt))
  }
  out
}

///|
pub fn Store::get_incident_by_id(
  self : Store,
  id : String,
) -> Incident? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{INCIDENT_SELECT_COLS} FROM incidents WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_incident: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(self.read_incident_from_stmt(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_incident(
  self : Store,
  kind~ : String = "incident",
  title~ : String,
  severity~ : String = "",
  status~ : String = "",
  monitor_id~ : String? = None,
  monitor_name~ : String = "",
  auto_generated~ : Bool = false,
  summary~ : String = "",
  error_detail~ : String = "",
  scheduled_start~ : String? = None,
  scheduled_end~ : String? = None,
  initial_message~ : String = "",
  created_by~ : Int32 = 0,
  created_by_name~ : String = "系统",
) -> Incident raise @plugin_kit.ApiFail {
  let id = "inc_\{self.random_hex_sync(8)}"
  let upd_id = "upd_\{self.random_hex_sync(8)}"
  let now = @plugin_kit.now_iso()

  let resolved_kind = if kind == "maintenance" {
    "maintenance"
  } else {
    "incident"
  }
  let resolved_status = if is_valid_incident_status(status) {
    status
  } else if resolved_kind == "maintenance" {
    "scheduled"
  } else {
    "investigating"
  }
  let resolved_sev = if is_valid_severity(severity) {
    severity
  } else if resolved_kind == "maintenance" {
    "maintenance"
  } else {
    "major"
  }
  let started_at = match scheduled_start {
    Some(s) if resolved_kind == "maintenance" && s != "" => s
    _ => now
  }
  let resolved_at : String? = if is_resolved_status(resolved_status) {
    Some(now)
  } else {
    None
  }
  let mttr_seconds : Int32? = if resolved_at is Some(_) {
    Some(0)
  } else {
    None
  }
  let author = if created_by_name.trim().to_owned() == "" {
    "系统"
  } else {
    created_by_name.trim().to_owned()
  }
  let init_msg = if initial_message.trim().to_owned() != "" {
    initial_message.trim().to_owned()
  } else if summary.trim().to_owned() != "" {
    summary.trim().to_owned()
  } else if resolved_kind == "maintenance" {
    "已发布计划维护窗口。"
  } else {
    "故障已记录，正在排查处理中。"
  }

  self.with_immediate_tx(() => {
    self.insert_incident_raw(
      id,
      resolved_kind,
      title.trim().to_owned(),
      resolved_status,
      resolved_sev,
      monitor_id,
      monitor_name.trim().to_owned(),
      auto_generated,
      summary.trim().to_owned(),
      error_detail.trim().to_owned(),
      started_at,
      scheduled_start,
      scheduled_end,
      resolved_at,
      mttr_seconds,
      created_by,
      author,
      now,
      now,
    )
    self.insert_incident_update_raw(
      upd_id, id, resolved_status, init_msg, created_by, author, now,
    )
  })

  match self.get_incident_by_id(id) {
    Some(inc) => inc
    None => raise @plugin_kit.Internal("Failed to load created incident")
  }
}

///|
pub fn Store::add_incident_timeline_update(
  self : Store,
  incident_id : String,
  status : String,
  message : String,
  author_id : Int32,
  author_name : String,
) -> Incident? raise @plugin_kit.ApiFail {
  let existing = match self.get_incident_by_id(incident_id) {
    Some(i) => i
    None => return None
  }
  let upd_id = "upd_\{self.random_hex_sync(8)}"
  let now_ms = @plugin_kit.now_ms()
  let now = @plugin_kit.format_iso_ms(now_ms)
  let resolved = is_resolved_status(status)

  let mut resolved_at = existing.resolved_at
  let mut mttr_seconds = existing.mttr_seconds
  if resolved && existing.resolved_at is None {
    resolved_at = Some(now)
    let start_ms = @plugin_kit.parse_iso_to_ms(existing.started_at).unwrap_or(
      now_ms,
    )
    let diff_sec = ((now_ms - start_ms) / 1000L).to_int()
    mttr_seconds = Some(if diff_sec < 0 { 0 } else { diff_sec })
  } else if !resolved {
    resolved_at = None
    mttr_seconds = None
  }

  let author = if author_name.trim().to_owned() == "" {
    "系统"
  } else {
    author_name.trim().to_owned()
  }

  self.with_immediate_tx(() => {
    self.insert_incident_update_raw(
      upd_id,
      incident_id,
      status,
      message.trim().to_owned(),
      author_id,
      author,
      now,
    )
    let stmt = self.conn.prepare(
      "UPDATE incidents SET status=?1, resolved_at=?2, mttr_seconds=?3, updated_at=?4 WHERE id=?5",
    ) catch {
      e => raise @plugin_kit.Internal("upd_incident: \{@debug.to_string(e)}")
    }
    defer (stmt.finalize() catch { _ => () })
    stmt.bind(index=1, status) catch { _ => () }
    bind_opt_str(stmt, 2, resolved_at)
    bind_opt_i32(stmt, 3, mttr_seconds)
    stmt.bind(index=4, now) catch { _ => () }
    stmt.bind(index=5, incident_id) catch { _ => () }
    let _ = stmt.step() catch { _ => false }
  })

  self.get_incident_by_id(incident_id)
}

///|
pub fn Store::delete_incident(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM incidents WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_incident: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  let changes = self.conn.changes() catch { _ => 0L }
  changes > 0L
}

///|
pub fn Store::ensure_auto_incident_for_monitor(
  self : Store,
  monitor_id : String,
  monitor_name : String,
  error_detail : String,
) -> (Incident, Bool) raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id FROM incidents WHERE monitor_id = ?1 AND kind = 'incident' " +
    "AND status NOT IN ('resolved', 'completed') ORDER BY started_at DESC LIMIT 1",
  ) catch {
    e => raise @plugin_kit.Internal("ensure_auto_inc: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, monitor_id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    let id = col_str(stmt, 0)
    if self.get_incident_by_id(id) is Some(inc) {
      return (inc, false)
    }
  }
  let detail = if error_detail.trim().to_owned() == "" {
    "服务无响应"
  } else {
    error_detail.trim().to_owned()
  }
  let inc = self.create_incident(
    kind="incident",
    title="\{monitor_name} 服务异常",
    severity="major",
    status="investigating",
    monitor_id=Some(monitor_id),
    monitor_name~,
    auto_generated=true,
    summary="探针连续探测失败：\{detail}",
    error_detail=detail,
    initial_message="系统探针检测到服务异常并触发告警：\{detail}",
    created_by=0,
    created_by_name="巡检引擎",
  )
  (inc, true)
}

///|
pub fn Store::resolve_auto_incidents_for_monitor(
  self : Store,
  monitor_id : String,
) -> Array[Incident] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT id FROM incidents WHERE monitor_id = ?1 AND kind = 'incident' " +
    "AND auto_generated = 1 AND status NOT IN ('resolved', 'completed')",
  ) catch {
    e => raise @plugin_kit.Internal("resolve_auto_inc: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, monitor_id) catch { _ => () }
  let ids : Array[String] = []
  while (stmt.step() catch { _ => false }) {
    ids.push(col_str(stmt, 0))
  }
  let resolved : Array[Incident] = []
  for id in ids {
    if self.add_incident_timeline_update(
        id,
        "resolved",
        "探针检测服务已恢复正常，系统自动标记故障已恢复并结算 MTTR。",
        0,
        "巡检引擎",
      )
      is Some(inc) {
      resolved.push(inc)
    }
  }
  resolved
}

///|
/// ---------- Status Pages & Sanitized Public Payload ----------

///|
pub fn normalize_slug(raw : String) -> String {
  let lower = raw.trim().to_owned().to_lower()
  let buf = StringBuilder()
  let mut last_dash = false
  for ch in lower {
    let valid = (ch >= 'a' && ch <= 'z') ||
      (ch >= '0' && ch <= '9') ||
      ch == '_'
    if valid {
      buf.write_char(ch)
      last_dash = false
    } else if !last_dash {
      buf.write_char('-')
      last_dash = true
    }
  }
  let mut s = buf.to_string()
  while s.has_prefix("-") {
    s = s[1:].to_owned()
  }
  while s.has_suffix("-") {
    s = s[:s.length() - 1].to_owned()
  }
  truncate_str(s, 64)
}

///|
fn parse_groups_json(raw : String) -> Array[String] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(arr) => {
      let out : Array[String] = []
      for v in arr {
        if v is String(s) {
          let ts = s.trim().to_owned()
          if ts != "" {
            out.push(ts)
          }
        }
      }
      out
    }
    _ => []
  }
}

///|
fn read_status_page_stmt(stmt : @sqlite3.Statement) -> StatusPageConfig {
  {
    id: col_str(stmt, 0),
    slug: col_str(stmt, 1),
    title: col_str(stmt, 2),
    subtitle: col_str(stmt, 3),
    logo_file_id: col_opt_str(stmt, 4),
    logo_url: col_str(stmt, 5),
    groups: parse_groups_json(col_str(stmt, 6)),
    show_incidents: col_i32(stmt, 7) != 0,
    published: col_i32(stmt, 8) != 0,
    created_by: col_i32(stmt, 9),
    created_at: col_str(stmt, 10),
    updated_at: col_str(stmt, 11),
  }
}

///|
const SP_SELECT_COLS : String = "id, slug, title, subtitle, logo_file_id, logo_url, groups_json, show_incidents, published, created_by, created_at, updated_at"

///|
pub fn Store::list_status_pages(
  self : Store,
) -> Array[StatusPageConfig] raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{SP_SELECT_COLS} FROM status_pages ORDER BY created_at ASC",
  ) catch {
    e => raise @plugin_kit.Internal("list_sp: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  let out : Array[StatusPageConfig] = []
  while (stmt.step() catch { _ => false }) {
    out.push(read_status_page_stmt(stmt))
  }
  out
}

///|
pub fn Store::get_status_page_by_id(
  self : Store,
  id : String,
) -> StatusPageConfig? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{SP_SELECT_COLS} FROM status_pages WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_sp_id: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_status_page_stmt(stmt))
  } else {
    None
  }
}

///|
pub fn Store::get_status_page_by_slug(
  self : Store,
  slug : String,
) -> StatusPageConfig? raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "SELECT \{SP_SELECT_COLS} FROM status_pages WHERE slug = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_sp_slug: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, slug.trim().to_owned().to_lower()) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some(read_status_page_stmt(stmt))
  } else {
    None
  }
}

///|
pub fn Store::create_status_page(
  self : Store,
  slug_raw : String,
  title : String,
  subtitle : String,
  logo_file_id : String?,
  logo_url : String,
  groups : Array[String],
  show_incidents : Bool,
  published : Bool,
  created_by : Int32,
) -> StatusPageConfig raise @plugin_kit.ApiFail {
  let slug = normalize_slug(slug_raw)
  if slug == "" {
    raise @plugin_kit.BadRequest(
      "INVALID_SLUG",
      "状态页路径标识 (slug) 不能为空且仅支持字母/数字/连字符",
    )
  }
  if self.get_status_page_by_slug(slug) is Some(_) {
    raise @plugin_kit.BadRequest(
      "SLUG_EXISTS",
      "路径标识 \"\{slug}\" 已被占用",
    )
  }
  let id = "sp_\{self.random_hex_sync(8)}"
  let now = @plugin_kit.now_iso()
  let groups_json = Json::array(groups.map(g => Json::string(g))).stringify()

  let stmt = self.conn.prepare(
    "INSERT INTO status_pages (" +
    SP_SELECT_COLS +
    ") VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
  ) catch {
    e => raise @plugin_kit.Internal("create_sp: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, slug) catch { _ => () }
  stmt.bind(index=3, title.trim().to_owned()) catch { _ => () }
  stmt.bind(index=4, subtitle.trim().to_owned()) catch { _ => () }
  bind_opt_str(stmt, 5, logo_file_id)
  stmt.bind(index=6, logo_url.trim().to_owned()) catch { _ => () }
  stmt.bind(index=7, groups_json) catch { _ => () }
  stmt.bind(index=8, if show_incidents { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, if published { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=10, created_by.to_int64()) catch { _ => () }
  stmt.bind(index=11, now) catch { _ => () }
  stmt.bind(index=12, now) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("create_sp step: \{@debug.to_string(e)}")
  }
  match self.get_status_page_by_id(id) {
    Some(sp) => sp
    None => raise @plugin_kit.Internal("Failed to load created status page")
  }
}

///|
pub fn Store::update_status_page(
  self : Store,
  id : String,
  patch : Map[String, Json],
) -> StatusPageConfig? raise @plugin_kit.ApiFail {
  let existing = match self.get_status_page_by_id(id) {
    Some(p) => p
    None => return None
  }
  let mut next_slug = existing.slug
  if json_opt_str(patch, "slug") is Some(raw_slug) {
    let norm = normalize_slug(raw_slug)
    if norm == "" {
      raise @plugin_kit.BadRequest("INVALID_SLUG", "路径标识 (slug) 格式无效")
    }
    if self.get_status_page_by_slug(norm) is Some(conflict) &&
      conflict.id != id {
      raise @plugin_kit.BadRequest(
        "SLUG_EXISTS",
        "路径标识 \"\{norm}\" 已被占用",
      )
    }
    next_slug = norm
  }
  let next_title = match json_opt_str(patch, "title") {
    Some(s) if s.trim().to_owned() != "" => s.trim().to_owned()
    _ => existing.title
  }
  let next_subtitle = match json_opt_str(patch, "subtitle") {
    Some(s) => s.trim().to_owned()
    None => existing.subtitle
  }
  let next_logo_file_id = if patch.contains("logoFileId") {
    match patch.get("logoFileId") {
      Some(String(s)) if s != "" => Some(s)
      _ => None
    }
  } else {
    existing.logo_file_id
  }
  let next_logo_url = match json_opt_str(patch, "logoUrl") {
    Some(s) => s.trim().to_owned()
    None => existing.logo_url
  }
  let next_groups = match patch.get("groups") {
    Some(Array(arr)) => {
      let out : Array[String] = []
      for item in arr {
        if item is String(s) && s.trim().to_owned() != "" {
          out.push(s.trim().to_owned())
        }
      }
      out
    }
    _ => existing.groups
  }
  let next_show_incidents = json_opt_bool(patch, "showIncidents").unwrap_or(
    existing.show_incidents,
  )
  let next_published = json_opt_bool(patch, "published").unwrap_or(
    existing.published,
  )
  let now = @plugin_kit.now_iso()

  let stmt = self.conn.prepare(
    "UPDATE status_pages SET slug=?1, title=?2, subtitle=?3, logo_file_id=?4, logo_url=?5, " +
    "groups_json=?6, show_incidents=?7, published=?8, updated_at=?9 WHERE id=?10",
  ) catch {
    e => raise @plugin_kit.Internal("update_sp: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, next_slug) catch { _ => () }
  stmt.bind(index=2, next_title) catch { _ => () }
  stmt.bind(index=3, next_subtitle) catch { _ => () }
  bind_opt_str(stmt, 4, next_logo_file_id)
  stmt.bind(index=5, next_logo_url) catch { _ => () }
  stmt.bind(
    index=6,
    Json::array(next_groups.map(g => Json::string(g))).stringify(),
  ) catch { _ => () }
  stmt.bind(index=7, if next_show_incidents { 1L } else { 0L }) catch {
    _ => ()
  }
  stmt.bind(index=8, if next_published { 1L } else { 0L }) catch { _ => () }
  stmt.bind(index=9, now) catch { _ => () }
  stmt.bind(index=10, id) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("update_sp step: \{@debug.to_string(e)}")
  }
  self.get_status_page_by_id(id)
}

///|
pub fn Store::delete_status_page(
  self : Store,
  id : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare("DELETE FROM status_pages WHERE id = ?1") catch {
    e => raise @plugin_kit.Internal("delete_sp: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  let _ = stmt.step() catch { _ => false }
  let changes = self.conn.changes() catch { _ => 0L }
  changes > 0L
}

///|
/// Build strictly sanitized 90-day public status page JSON.
/// Never leaks target URL, headers, heartbeatToken, lastError, alert groups, or internal IDs.
pub fn Store::build_public_status_page_json(
  self : Store,
  slug : String,
) -> Json? raise @plugin_kit.ApiFail {
  let page = match self.get_status_page_by_slug(slug) {
    Some(p) if p.published => p
    _ => return None
  }
  let (all_monitors, _, _) = self.list_monitors()
  let visible_monitors : Array[Monitor] = []
  let visible_ids : Array[String] = []
  for m in all_monitors {
    if page.groups.is_empty() || page.groups.contains(m.group_name) {
      visible_monitors.push(m)
      visible_ids.push(m.id)
    }
  }

  let group_order : Array[String] = []
  let group_map : Map[String, Array[Json]] = Map([])
  let mut sum_uptime_90d : Double = 0.0
  let mut has_down = false
  let mut has_degraded = false

  for m in visible_monitors {
    if m.status == "down" {
      has_down = true
    } else if m.status == "degraded" {
      has_degraded = true
    }
    let daily_90 = self.get_monitor_daily_stats(m.id, days=90)
    let mut total_checks_90 : Int32 = 0
    let mut ok_checks_90 : Int32 = 0
    for d in daily_90 {
      if d.total_checks > 0 {
        total_checks_90 += d.total_checks
        ok_checks_90 += d.up_checks + d.degraded_checks
      }
    }
    let uptime_90d = if total_checks_90 > 0 {
      round2(ok_checks_90.to_double() / total_checks_90.to_double() * 100.0)
    } else if m.status == "down" {
      0.0
    } else {
      100.0
    }
    sum_uptime_90d += uptime_90d

    let pub_mon : Map[String, Json] = Map([])
    pub_mon["id"] = Json::string(m.id)
    pub_mon["name"] = Json::string(m.name)
    pub_mon["groupName"] = Json::string(m.group_name)
    pub_mon["status"] = Json::string(m.status)
    pub_mon["uptime90d"] = Json::number(uptime_90d)
    pub_mon["daily90"] = Json::array(daily_90.map(d => d.to_public_json()))

    match group_map.get(m.group_name) {
      Some(arr) => arr.push(Json::object(pub_mon))
      None => {
        group_order.push(m.group_name)
        group_map[m.group_name] = [Json::object(pub_mon)]
      }
    }
  }

  let all_incidents = if page.show_incidents {
    self.list_incidents(limit=15)
  } else {
    []
  }
  let pub_incidents : Array[Json] = []
  let mut has_active_maint = false
  for inc in all_incidents {
    let keep = match inc.monitor_id {
      None => true
      Some(mid) => visible_ids.contains(mid)
    }
    if keep {
      if inc.kind == "maintenance" && inc.status == "in_progress" {
        has_active_maint = true
      }
      pub_incidents.push(inc.to_public_json())
    }
  }

  let overall_status = if has_down {
    "outage"
  } else if has_active_maint {
    "maintenance"
  } else if has_degraded {
    "degraded"
  } else {
    "operational"
  }

  let overall_uptime_90d = if !visible_monitors.is_empty() {
    round2(sum_uptime_90d / visible_monitors.length().to_double())
  } else {
    100.0
  }

  let groups_json : Array[Json] = []
  for gname in group_order {
    let gobj : Map[String, Json] = Map([])
    gobj["name"] = Json::string(gname)
    gobj["monitors"] = Json::array(group_map.get(gname).unwrap_or([]))
    groups_json.push(Json::object(gobj))
  }

  let payload : Map[String, Json] = Map([])
  payload["slug"] = Json::string(page.slug)
  payload["title"] = Json::string(page.title)
  payload["subtitle"] = Json::string(page.subtitle)
  payload["logoUrl"] = Json::string(page.logo_url)
  payload["overallStatus"] = Json::string(overall_status)
  payload["overallUptime90d"] = Json::number(overall_uptime_90d)
  payload["updatedAt"] = Json::string(@plugin_kit.now_iso())
  payload["groups"] = Json::array(groups_json)
  payload["showIncidents"] = Json::boolean(page.show_incidents)
  payload["incidents"] = Json::array(pub_incidents)
  Some(Json::object(payload))
}

///|
/// ---------- Uploaded Logos ----------

///|
pub fn Store::insert_uploaded_logo(
  self : Store,
  id : String,
  original_name : String,
  stored_name : String,
  mime_type : String,
  size : Int32,
  uploader_id : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = self.conn.prepare(
    "INSERT INTO uploaded_logos (id, original_name, stored_name, mime_type, size, uploader_id, created_at) " +
    "VALUES (?1,?2,?3,?4,?5,?6,?7)",
  ) catch {
    e => raise @plugin_kit.Internal("insert_logo: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  stmt.bind(index=2, original_name) catch { _ => () }
  stmt.bind(index=3, stored_name) catch { _ => () }
  stmt.bind(index=4, mime_type) catch { _ => () }
  stmt.bind(index=5, size.to_int64()) catch { _ => () }
  stmt.bind(index=6, uploader_id.to_int64()) catch { _ => () }
  stmt.bind(index=7, @plugin_kit.now_iso()) catch { _ => () }
  let _ = stmt.step() catch {
    e => raise @plugin_kit.Internal("insert_logo step: \{@debug.to_string(e)}")
  }
}

///|
pub fn Store::get_uploaded_logo(
  self : Store,
  id : String,
) -> UploadedLogoRow? raise @plugin_kit.ApiFail {
  if !is_valid_logo_id(id) {
    return None
  }
  let stmt = self.conn.prepare(
    "SELECT id, original_name, stored_name, mime_type, size, uploader_id, created_at " +
    "FROM uploaded_logos WHERE id = ?1",
  ) catch {
    e => raise @plugin_kit.Internal("get_logo: \{@debug.to_string(e)}")
  }
  defer (stmt.finalize() catch { _ => () })
  stmt.bind(index=1, id) catch { _ => () }
  if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      original_name: col_str(stmt, 1),
      stored_name: col_str(stmt, 2),
      mime_type: col_str(stmt, 3),
      size: col_i32(stmt, 4),
      uploader_id: col_i32(stmt, 5),
      created_at: col_str(stmt, 6),
    })
  } else {
    None
  }
}

///|
pub fn is_valid_logo_id(id : String) -> Bool {
  if !id.has_prefix("logo_") || id.length() != 25 {
    return false
  }
  for i in 5..<25 {
    let ch = id[i]
    let ok = (ch >= 'a' && ch <= 'f') || (ch >= '0' && ch <= '9')
    if !ok {
      return false
    }
  }
  true
}

///|
pub fn Store::next_logo_id(self : Store) -> String raise @plugin_kit.ApiFail {
  "logo_\{self.random_hex_sync(10)}"
}
