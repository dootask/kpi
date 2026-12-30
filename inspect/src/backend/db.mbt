///|
/// SQLite WAL persistence layer for DooTask Inspect.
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
fn bind_values(
  stmt : @sqlite3.Statement,
  values : Array[@sqlite3.Value],
) -> Unit raise @plugin_kit.ApiFail {
  for i in 0..<values.length() {
    stmt.bind(index=i + 1, values[i]) catch {
      e => raise @plugin_kit.Internal("SQL bind failed: \{@debug.to_string(e)}")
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
fn run_stmt(
  conn : @sqlite3.Connection,
  sql : String,
  values : Array[@sqlite3.Value],
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, sql)
  try {
    bind_values(stmt, values)
    let _ = step_stmt(stmt)
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch {
    e => raise @plugin_kit.Internal("SQL finalize failed: \{@debug.to_string(e)}")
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
    @sqlite3.Text(s) if s != "" => Some(s)
    @sqlite3.Null => None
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
fn col_bool(stmt : @sqlite3.Statement, index : Int32) -> Bool {
  col_int(stmt, index) != 0
}

///|
fn opt_text_val(v : String?) -> @sqlite3.Value {
  match v {
    Some(s) => @sqlite3.Text(s)
    None => @sqlite3.Null
  }
}

///|
/// Open SQLite WAL database and initialize schema idempotently.
pub fn Store::open(
  db_path : String,
  default_alert_dialog_id~ : Int32 = 0,
) -> Store raise @plugin_kit.ApiFail {
  let conn = @sqlite3.Connection::open(db_path) catch {
    e => raise @plugin_kit.Internal("Failed to open SQLite: \{@debug.to_string(e)}")
  }
  exec_sql(
    conn,
    "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;",
  )
  let schema_sql =
    #|CREATE TABLE IF NOT EXISTS templates (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT '',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  items_json TEXT NOT NULL,
    #|  require_photo_on_abnormal INTEGER NOT NULL DEFAULT 1,
    #|  force_camera INTEGER NOT NULL DEFAULT 0,
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS points (
    #|  id TEXT PRIMARY KEY,
    #|  code TEXT NOT NULL UNIQUE,
    #|  scan_token TEXT NOT NULL UNIQUE,
    #|  name TEXT NOT NULL,
    #|  area TEXT NOT NULL DEFAULT '',
    #|  category TEXT NOT NULL DEFAULT '',
    #|  location TEXT NOT NULL DEFAULT '',
    #|  owner_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_avatar TEXT NOT NULL DEFAULT '',
    #|  template_id TEXT NOT NULL,
    #|  frequency TEXT NOT NULL DEFAULT 'daily',
    #|  public_scan_enabled INTEGER NOT NULL DEFAULT 1,
    #|  verify_code TEXT NOT NULL DEFAULT '',
    #|  cooldown_minutes INTEGER NOT NULL DEFAULT 10,
    #|  alert_dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  last_checked_at TEXT,
    #|  last_checked_at_ms INTEGER NOT NULL DEFAULT 0,
    #|  last_status TEXT NOT NULL DEFAULT 'never',
    #|  last_inspector_name TEXT NOT NULL DEFAULT '',
    #|  created_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_points_scan_token ON points(scan_token);
    #|CREATE INDEX IF NOT EXISTS idx_points_template ON points(template_id);
    #|CREATE TABLE IF NOT EXISTS inspection_records (
    #|  id TEXT PRIMARY KEY,
    #|  point_id TEXT NOT NULL,
    #|  point_code TEXT NOT NULL,
    #|  point_name TEXT NOT NULL,
    #|  point_area TEXT NOT NULL DEFAULT '',
    #|  template_id TEXT NOT NULL,
    #|  template_name TEXT NOT NULL DEFAULT '',
    #|  inspector_id INTEGER NOT NULL DEFAULT 0,
    #|  inspector_name TEXT NOT NULL DEFAULT '',
    #|  inspector_avatar TEXT NOT NULL DEFAULT '',
    #|  source TEXT NOT NULL DEFAULT 'internal',
    #|  result TEXT NOT NULL DEFAULT 'normal',
    #|  abnormal_count INTEGER NOT NULL DEFAULT 0,
    #|  answers_json TEXT NOT NULL,
    #|  photos_json TEXT NOT NULL DEFAULT '[]',
    #|  remark TEXT NOT NULL DEFAULT '',
    #|  checked_at TEXT NOT NULL,
    #|  checked_at_ms INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_records_point_ms ON inspection_records(point_id, checked_at_ms DESC);
    #|CREATE INDEX IF NOT EXISTS idx_records_ms ON inspection_records(checked_at_ms DESC);
    #|CREATE TABLE IF NOT EXISTS abnormal_tickets (
    #|  id TEXT PRIMARY KEY,
    #|  ticket_no TEXT NOT NULL UNIQUE,
    #|  record_id TEXT NOT NULL,
    #|  point_id TEXT NOT NULL,
    #|  point_code TEXT NOT NULL,
    #|  point_name TEXT NOT NULL,
    #|  point_area TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'pending',
    #|  severity TEXT NOT NULL DEFAULT 'medium',
    #|  summary TEXT NOT NULL DEFAULT '',
    #|  abnormal_items_json TEXT NOT NULL DEFAULT '[]',
    #|  issue_photos_json TEXT NOT NULL DEFAULT '[]',
    #|  assignee_id INTEGER NOT NULL DEFAULT 0,
    #|  assignee_name TEXT NOT NULL DEFAULT '',
    #|  assignee_avatar TEXT NOT NULL DEFAULT '',
    #|  reporter_id INTEGER NOT NULL DEFAULT 0,
    #|  reporter_name TEXT NOT NULL DEFAULT '',
    #|  dootask_task_id INTEGER NOT NULL DEFAULT 0,
    #|  dootask_project_id INTEGER NOT NULL DEFAULT 0,
    #|  rectify_note TEXT NOT NULL DEFAULT '',
    #|  rectify_photos_json TEXT NOT NULL DEFAULT '[]',
    #|  rectified_by INTEGER NOT NULL DEFAULT 0,
    #|  rectified_by_name TEXT NOT NULL DEFAULT '',
    #|  rectified_at TEXT,
    #|  review_note TEXT NOT NULL DEFAULT '',
    #|  reviewed_by INTEGER NOT NULL DEFAULT 0,
    #|  reviewed_by_name TEXT NOT NULL DEFAULT '',
    #|  reviewed_at TEXT,
    #|  created_at TEXT NOT NULL,
    #|  updated_at TEXT NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_tickets_status ON abnormal_tickets(status);
    #|CREATE INDEX IF NOT EXISTS idx_tickets_point ON abnormal_tickets(point_id);
    #|CREATE TABLE IF NOT EXISTS uploaded_files (
    #|  id TEXT PRIMARY KEY,
    #|  original_name TEXT NOT NULL,
    #|  stored_name TEXT NOT NULL,
    #|  mime_type TEXT NOT NULL,
    #|  size_bytes INTEGER NOT NULL,
    #|  purpose TEXT NOT NULL DEFAULT 'inspection',
    #|  point_id TEXT NOT NULL DEFAULT '',
    #|  uploaded_by INTEGER NOT NULL DEFAULT 0,
    #|  created_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS alert_logs (
    #|  dedup_key TEXT PRIMARY KEY,
    #|  alert_type TEXT NOT NULL,
    #|  point_id TEXT NOT NULL,
    #|  sent_at TEXT NOT NULL
    #|);
    #|CREATE TABLE IF NOT EXISTS sys_settings (
    #|  key TEXT PRIMARY KEY,
    #|  value TEXT NOT NULL
    #|);
  exec_sql(conn, schema_sql)
  let store : Store = { conn, }
  // Initialize default alert_settings if not already persisted
  if store.get_setting("alert_settings") is None {
    let def = AlertSettings::default_with_dialog(default_alert_dialog_id)
    store.set_setting("alert_settings", def.to_json().stringify())
  }
  store
}

///|
pub fn Store::close(self : Store) -> Unit {
  self.conn.close() catch { _ => () }
}

///|
pub fn Store::get_setting(
  self : Store,
  key : String,
) -> String? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT value FROM sys_settings WHERE key = ?1 LIMIT 1",
  )
  let mut out : String? = None
  try {
    bind_values(stmt, [@sqlite3.Text(key)])
    if step_stmt(stmt) {
      out = Some(col_str(stmt, 0))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::set_setting(
  self : Store,
  key : String,
  value : String,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT INTO sys_settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [@sqlite3.Text(key), @sqlite3.Text(value)],
  )
}

///|
pub fn Store::get_alert_settings(
  self : Store,
  fallback_dialog_id~ : Int32 = 0,
) -> AlertSettings raise @plugin_kit.ApiFail {
  let def = AlertSettings::default_with_dialog(fallback_dialog_id)
  match self.get_setting("alert_settings") {
    None => def
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return def }
      match parsed {
        Object(m) => {
          default_alert_dialog_id: json_int(
            m,
            "defaultAlertDialogId",
            fallback_dialog_id,
          ),
          default_alert_dialog_name: json_str(m, "defaultAlertDialogName", ""),
          missed_alert_enabled: json_bool(m, "missedAlertEnabled", true),
          abnormal_alert_enabled: json_bool(m, "abnormalAlertEnabled", true),
          notify_owner_on_abnormal: json_bool(m, "notifyOwnerOnAbnormal", true),
          notify_group_on_abnormal: json_bool(m, "notifyGroupOnAbnormal", true),
          notify_group_on_missed: json_bool(m, "notifyGroupOnMissed", true),
        }
        _ => def
      }
    }
  }
}

///|
pub fn Store::update_alert_settings(
  self : Store,
  patch : Map[String, Json],
  fallback_dialog_id~ : Int32 = 0,
) -> AlertSettings raise @plugin_kit.ApiFail {
  let cur = self.get_alert_settings(fallback_dialog_id~)
  let next : AlertSettings = {
    default_alert_dialog_id: if patch.contains("defaultAlertDialogId") {
      json_int(patch, "defaultAlertDialogId", cur.default_alert_dialog_id)
    } else {
      cur.default_alert_dialog_id
    },
    default_alert_dialog_name: if patch.contains("defaultAlertDialogName") {
      json_str(patch, "defaultAlertDialogName", cur.default_alert_dialog_name)
    } else {
      cur.default_alert_dialog_name
    },
    missed_alert_enabled: if patch.contains("missedAlertEnabled") {
      json_bool(patch, "missedAlertEnabled", cur.missed_alert_enabled)
    } else {
      cur.missed_alert_enabled
    },
    abnormal_alert_enabled: if patch.contains("abnormalAlertEnabled") {
      json_bool(patch, "abnormalAlertEnabled", cur.abnormal_alert_enabled)
    } else {
      cur.abnormal_alert_enabled
    },
    notify_owner_on_abnormal: if patch.contains("notifyOwnerOnAbnormal") {
      json_bool(patch, "notifyOwnerOnAbnormal", cur.notify_owner_on_abnormal)
    } else {
      cur.notify_owner_on_abnormal
    },
    notify_group_on_abnormal: if patch.contains("notifyGroupOnAbnormal") {
      json_bool(patch, "notifyGroupOnAbnormal", cur.notify_group_on_abnormal)
    } else {
      cur.notify_group_on_abnormal
    },
    notify_group_on_missed: if patch.contains("notifyGroupOnMissed") {
      json_bool(patch, "notifyGroupOnMissed", cur.notify_group_on_missed)
    } else {
      cur.notify_group_on_missed
    },
  }
  self.set_setting("alert_settings", next.to_json().stringify())
  next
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
  let m : Map[String, Json] = Map([])
  match cfg.userid {
    Some(id) => m["userid"] = Json::number(id.to_double())
    None => m["userid"] = Json::null()
  }
  m["token"] = Json::string(cfg.token)
  m["name"] = Json::string(cfg.name)
  self.set_setting("bot_config", Json::object(m).stringify())
}

///|
pub fn Store::record_known_admin(
  self : Store,
  userid : Int32,
) -> Unit raise @plugin_kit.ApiFail {
  if userid <= 0 {
    return
  }
  let ids = self.get_known_admins()
  if !ids.contains(userid) {
    ids.push(userid)
    let arr = Json::array(ids.map(id => Json::number(id.to_double())))
    self.set_setting("known_admins", arr.stringify())
  }
}

///|
pub fn Store::get_known_admins(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  match self.get_setting("known_admins") {
    None => []
    Some(raw) => {
      let parsed = @json.parse(raw) catch { _ => return [] }
      let out : Array[Int32] = []
      if parsed is Array(arr) {
        for item in arr {
          if item is Number(n, ..) {
            let id = n.to_int()
            if id > 0 && !out.contains(id) {
              out.push(id)
            }
          }
        }
      }
      out
    }
  }
}

///|
pub fn Store::has_alert_sent(
  self : Store,
  dedup_key : String,
) -> Bool raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT 1 FROM alert_logs WHERE dedup_key = ?1 LIMIT 1",
  )
  let mut found = false
  try {
    bind_values(stmt, [@sqlite3.Text(dedup_key)])
    if step_stmt(stmt) {
      found = true
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  found
}

///|
pub fn Store::mark_alert_sent(
  self : Store,
  dedup_key : String,
  alert_type : String,
  point_id : String,
  sent_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT OR IGNORE INTO alert_logs (dedup_key, alert_type, point_id, sent_at) VALUES (?1, ?2, ?3, ?4)",
    [
      @sqlite3.Text(dedup_key),
      @sqlite3.Text(alert_type),
      @sqlite3.Text(point_id),
      @sqlite3.Text(sent_at),
    ],
  )
}

///|
/// Idempotent seed data on first startup (when INSPECT_SKIP_SEED != true):
/// - 3 professional templates: 核心机房日检 / 消防器材月检 / 门店开闭店巡检
/// - 5 realistic points across different areas (including 1 overdue point)
/// - 6 inspection records (temperature trend + 2 abnormal tickets: 1 pending, 1 closed)
pub async fn Store::seed_if_needed(
  self : Store,
  skip_seed : Bool,
) -> Unit raise @plugin_kit.ApiFail {
  if skip_seed {
    return
  }
  if self.get_setting("seeded") is Some("1") {
    return
  }
  // Also skip if templates already exist
  let existing = self.list_templates()
  if !existing.is_empty() {
    self.set_setting("seeded", "1")
    return
  }

  let now = @plugin_kit.now_ms()
  let now_iso = @plugin_kit.format_iso_ms(now)
  let h1 = 3_600_000L

  // 1. Templates
  let tpl_dc_items : Array[TemplateItem] = [
    {
      id: "dc_temp",
      label: "机房环境温度",
      item_type: "number",
      required: true,
      min_value: Some(18.0),
      max_value: Some(26.0),
      unit: "℃",
      hint: "标准区间 18–26℃，超限自动标异常",
    },
    {
      id: "dc_humidity",
      label: "机房相对湿度",
      item_type: "number",
      required: true,
      min_value: Some(35.0),
      max_value: Some(65.0),
      unit: "%RH",
      hint: "精密空调建议保持 35–65%RH",
    },
    {
      id: "dc_ups",
      label: "UPS 供电状态与面板告警灯",
      item_type: "status",
      required: true,
      min_value: None,
      max_value: None,
      unit: "",
      hint: "确认无红灯/蜂鸣器告警，市电切换正常",
    },
    {
      id: "dc_leak",
      label: "精密空调无漏水且机房门禁已闭锁",
      item_type: "checkbox",
      required: true,
      min_value: None,
      max_value: None,
      unit: "",
      hint: "检查地板下漏水感应绳与门禁磁力锁",
    },
    {
      id: "dc_note",
      label: "值守补充说明",
      item_type: "text",
      required: false,
      min_value: None,
      max_value: None,
      unit: "",
      hint: "可记录进出施工人员或异响说明",
    },
  ]

  let tpl_fire_items : Array[TemplateItem] = [
    {
      id: "fire_gauge",
      label: "灭火器压力表指针处于绿区",
      item_type: "status",
      required: true,
      min_value: None,
      max_value: None,
      unit: "",
      hint: "红区偏低或黄区过高均判定异常",
    },
    {
      id: "fire_pressure",
      label: "压力表读数",
      item_type: "number",
      required: true,
      min_value: Some(1.0),
      max_value: Some(1.4),
      unit: "MPa",
      hint: "干粉灭火器正常工作压力 1.0–1.4 MPa",
    },
    {
      id: "fire_seal",
      label: "铅封与保险销完好未脱落",
      item_type: "checkbox",
      required: true,
      min_value: None,
      max_value: None,
      unit: "",
      hint: "确认喷管无龟裂、瓶体无锈蚀",
    },
    {
      id: "fire_passage",
      label: "消防通道及栓箱前无杂物遮挡",
      item_type: "status",
      required: true,
      min_value: None,
      max_value: None,
      unit: "",
      hint: "周边 1 米内禁止堆放纸箱或杂物",
    },
  ]

  let tpl_store_items : Array[TemplateItem] = [
    {
      id: "store_sign",
      label: "门头灯箱与收银 POS 系统状态",
      item_type: "status",
      required: true,
      min_value: None,
      max_value: None,
      unit: "",
      hint: "确认网络畅通、扫码枪与小票机正常",
    },
    {
      id: "store_fridge",
      label: "冷藏展示柜实测温度",
      item_type: "number",
      required: true,
      min_value: Some(2.0),
      max_value: Some(8.0),
      unit: "℃",
      hint: "冷链标准 2–8℃，超出需立即排查压缩机",
    },
    {
      id: "store_clean",
      label: "地面清洁干燥且防滑垫已归位",
      item_type: "checkbox",
      required: true,
      min_value: None,
      max_value: None,
      unit: "",
      hint: "开闭店必检安全项",
    },
    {
      id: "store_shelf",
      label: "货架陈列饱满与价签一致",
      item_type: "status",
      required: true,
      min_value: None,
      max_value: None,
      unit: "",
      hint: "检查临期商品与促销价签",
    },
  ]

  let _ = self.insert_template({
    id: "tpl_dc_daily",
    name: "核心机房日检",
    category: "机房运维",
    description: "适用于数据中心、配电室与核心服务器机柜日常温湿度及供电巡检",
    items: tpl_dc_items,
    require_photo_on_abnormal: true,
    force_camera: true,
    created_by: 0,
    created_at: now_iso,
    updated_at: now_iso,
  })
  let _ = self.insert_template({
    id: "tpl_fire_monthly",
    name: "消防器材月检",
    category: "消防安全",
    description: "适用于办公楼及园区灭火器、消火栓与安全通道月度合规点检",
    items: tpl_fire_items,
    require_photo_on_abnormal: true,
    force_camera: false,
    created_by: 0,
    created_at: now_iso,
    updated_at: now_iso,
  })
  let _ = self.insert_template({
    id: "tpl_store_daily",
    name: "门店开闭店巡检",
    category: "门店运营",
    description: "适用于连锁零售与餐饮门店开闭店设备、冷链温度与环境标准自查",
    items: tpl_store_items,
    require_photo_on_abnormal: true,
    force_camera: false,
    created_by: 0,
    created_at: now_iso,
    updated_at: now_iso,
  })

  // 2. Five realistic points across areas (using cryptographic random scan tokens)
  let tok1 = generate_scan_token()
  let tok2 = generate_scan_token()
  let tok3 = generate_scan_token()
  let tok4 = generate_scan_token()
  let tok5 = generate_scan_token()
  let vcode2 = generate_verify_code()

  let created_base_iso = @plugin_kit.format_iso_ms(now - 72L * h1)
  let t_dc1_r1 = now - 50L * h1
  let t_dc1_r2 = now - 26L * h1
  let t_dc1_r3 = now - 3L * h1
  let t_dc2_r1 = now - 38L * h1 // > 24h => OVERDUE!
  let t_fire1_r1 = now - 18L * h1
  let t_store1_r1 = now - 20L * h1

  self.insert_point_raw(
    "pt_dc_01",
    "DC-A01",
    tok1,
    "A01 核心机柜区",
    "A栋3楼核心机房",
    "机房设备",
    "3F 北侧冷通道 1 号机柜旁",
    0,
    "陈工（运维）",
    "",
    "tpl_dc_daily",
    "daily",
    true,
    "",
    10,
    0,
    true,
    Some(@plugin_kit.format_iso_ms(t_dc1_r3)),
    t_dc1_r3,
    "normal",
    "陈工（运维）",
    0,
    created_base_iso,
    now_iso,
  )
  self.insert_point_raw(
    "pt_dc_02",
    "DC-UPS02",
    tok2,
    "备用配电与 UPS 间",
    "A栋3楼核心机房",
    "机房设备",
    "3F 南侧配电室 2 号 UPS 柜",
    0,
    "林工（强电）",
    "",
    "tpl_dc_daily",
    "daily",
    true,
    vcode2,
    15,
    0,
    true,
    Some(@plugin_kit.format_iso_ms(t_dc2_r1)),
    t_dc2_r1,
    "normal",
    "林工（强电）",
    0,
    created_base_iso,
    now_iso,
  )
  self.insert_point_raw(
    "pt_fire_01",
    "FIRE-3F-01",
    tok3,
    "3楼东侧消防栓与灭火器箱",
    "B栋办公区3F",
    "消防设施",
    "3F 东侧安全出口楼梯口",
    0,
    "周安（安保）",
    "",
    "tpl_fire_monthly",
    "monthly",
    true,
    "",
    30,
    0,
    true,
    Some(@plugin_kit.format_iso_ms(t_fire1_r1)),
    t_fire1_r1,
    "abnormal",
    "周安（安保）",
    0,
    created_base_iso,
    now_iso,
  )
  self.insert_point_raw(
    "pt_fire_02",
    "FIRE-1F-05",
    tok4,
    "1楼大堂干粉灭火器点位",
    "B栋办公区1F",
    "消防设施",
    "1F 前台右侧消防立柱旁",
    0,
    "周安（安保）",
    "",
    "tpl_fire_monthly",
    "monthly",
    true,
    "",
    30,
    0,
    true,
    Some(@plugin_kit.format_iso_ms(now - 96L * h1)),
    now - 96L * h1,
    "normal",
    "周安（安保）",
    0,
    created_base_iso,
    now_iso,
  )
  self.insert_point_raw(
    "pt_store_01",
    "STORE-PD-01",
    tok5,
    "浦东旗舰店冷链与前厅",
    "上海浦东旗舰店",
    "门店运营",
    "1F 收银台及生鲜冷藏展示区",
    0,
    "吴店长",
    "",
    "tpl_store_daily",
    "daily",
    true,
    "",
    5,
    0,
    true,
    Some(@plugin_kit.format_iso_ms(t_store1_r1)),
    t_store1_r1,
    "normal",
    "吴店长",
    0,
    created_base_iso,
    now_iso,
  )

  // 3. Six historical inspection records (temperature trend + 2 abnormal tickets)
  let dc_r1_answers : Array[RecordAnswer] = [
    {
      item_id: "dc_temp",
      label: "机房环境温度",
      item_type: "number",
      status: "normal",
      value: "21.8",
      numeric_value: Some(21.8),
      prev_numeric_value: None,
      delta: None,
      unit: "℃",
      min_value: Some(18.0),
      max_value: Some(26.0),
      note: "",
    },
    {
      item_id: "dc_humidity",
      label: "机房相对湿度",
      item_type: "number",
      status: "normal",
      value: "46",
      numeric_value: Some(46.0),
      prev_numeric_value: None,
      delta: None,
      unit: "%RH",
      min_value: Some(35.0),
      max_value: Some(65.0),
      note: "",
    },
    {
      item_id: "dc_ups",
      label: "UPS 供电状态与面板告警灯",
      item_type: "status",
      status: "normal",
      value: "normal",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
    {
      item_id: "dc_leak",
      label: "精密空调无漏水且机房门禁已闭锁",
      item_type: "checkbox",
      status: "normal",
      value: "true",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
  ]

  let dc_r2_answers : Array[RecordAnswer] = [
    {
      item_id: "dc_temp",
      label: "机房环境温度",
      item_type: "number",
      status: "normal",
      value: "22.6",
      numeric_value: Some(22.6),
      prev_numeric_value: Some(21.8),
      delta: Some(0.8),
      unit: "℃",
      min_value: Some(18.0),
      max_value: Some(26.0),
      note: "",
    },
    {
      item_id: "dc_humidity",
      label: "机房相对湿度",
      item_type: "number",
      status: "normal",
      value: "48",
      numeric_value: Some(48.0),
      prev_numeric_value: Some(46.0),
      delta: Some(2.0),
      unit: "%RH",
      min_value: Some(35.0),
      max_value: Some(65.0),
      note: "",
    },
    {
      item_id: "dc_ups",
      label: "UPS 供电状态与面板告警灯",
      item_type: "status",
      status: "normal",
      value: "normal",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
    {
      item_id: "dc_leak",
      label: "精密空调无漏水且机房门禁已闭锁",
      item_type: "checkbox",
      status: "normal",
      value: "true",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
  ]

  let dc_r3_answers : Array[RecordAnswer] = [
    {
      item_id: "dc_temp",
      label: "机房环境温度",
      item_type: "number",
      status: "normal",
      value: "23.1",
      numeric_value: Some(23.1),
      prev_numeric_value: Some(22.6),
      delta: Some(0.5),
      unit: "℃",
      min_value: Some(18.0),
      max_value: Some(26.0),
      note: "",
    },
    {
      item_id: "dc_humidity",
      label: "机房相对湿度",
      item_type: "number",
      status: "normal",
      value: "47",
      numeric_value: Some(47.0),
      prev_numeric_value: Some(48.0),
      delta: Some(-1.0),
      unit: "%RH",
      min_value: Some(35.0),
      max_value: Some(65.0),
      note: "",
    },
    {
      item_id: "dc_ups",
      label: "UPS 供电状态与面板告警灯",
      item_type: "status",
      status: "normal",
      value: "normal",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
    {
      item_id: "dc_leak",
      label: "精密空调无漏水且机房门禁已闭锁",
      item_type: "checkbox",
      status: "normal",
      value: "true",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
  ]

  let dc2_r1_answers : Array[RecordAnswer] = [
    {
      item_id: "dc_temp",
      label: "机房环境温度",
      item_type: "number",
      status: "normal",
      value: "22.4",
      numeric_value: Some(22.4),
      prev_numeric_value: None,
      delta: None,
      unit: "℃",
      min_value: Some(18.0),
      max_value: Some(26.0),
      note: "",
    },
    {
      item_id: "dc_humidity",
      label: "机房相对湿度",
      item_type: "number",
      status: "normal",
      value: "44",
      numeric_value: Some(44.0),
      prev_numeric_value: None,
      delta: None,
      unit: "%RH",
      min_value: Some(35.0),
      max_value: Some(65.0),
      note: "",
    },
    {
      item_id: "dc_ups",
      label: "UPS 供电状态与面板告警灯",
      item_type: "status",
      status: "normal",
      value: "normal",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
    {
      item_id: "dc_leak",
      label: "精密空调无漏水且机房门禁已闭锁",
      item_type: "checkbox",
      status: "normal",
      value: "true",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
  ]

  let fire1_answers : Array[RecordAnswer] = [
    {
      item_id: "fire_gauge",
      label: "灭火器压力表指针处于绿区",
      item_type: "status",
      status: "abnormal",
      value: "abnormal",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "指针落入红区，需更换瓶体",
    },
    {
      item_id: "fire_pressure",
      label: "压力表读数",
      item_type: "number",
      status: "abnormal",
      value: "0.75",
      numeric_value: Some(0.75),
      prev_numeric_value: Some(1.2),
      delta: Some(-0.45),
      unit: "MPa",
      min_value: Some(1.0),
      max_value: Some(1.4),
      note: "低于 1.0 MPa 下限",
    },
    {
      item_id: "fire_seal",
      label: "铅封与保险销完好未脱落",
      item_type: "checkbox",
      status: "normal",
      value: "true",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
    {
      item_id: "fire_passage",
      label: "消防通道及栓箱前无杂物遮挡",
      item_type: "status",
      status: "normal",
      value: "normal",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
  ]

  let store1_answers : Array[RecordAnswer] = [
    {
      item_id: "store_sign",
      label: "门头灯箱与收银 POS 系统状态",
      item_type: "status",
      status: "normal",
      value: "normal",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
    {
      item_id: "store_fridge",
      label: "冷藏展示柜实测温度",
      item_type: "number",
      status: "abnormal",
      value: "10.6",
      numeric_value: Some(10.6),
      prev_numeric_value: Some(4.8),
      delta: Some(5.8),
      unit: "℃",
      min_value: Some(2.0),
      max_value: Some(8.0),
      note: "门封条未严密导致升温",
    },
    {
      item_id: "store_clean",
      label: "地面清洁干燥且防滑垫已归位",
      item_type: "checkbox",
      status: "normal",
      value: "true",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
    {
      item_id: "store_shelf",
      label: "货架陈列饱满与价签一致",
      item_type: "status",
      status: "normal",
      value: "normal",
      numeric_value: None,
      prev_numeric_value: None,
      delta: None,
      unit: "",
      min_value: None,
      max_value: None,
      note: "",
    },
  ]

  self.insert_record({
    id: "rec_seed_01",
    point_id: "pt_dc_01",
    point_code: "DC-A01",
    point_name: "A01 核心机柜区",
    point_area: "A栋3楼核心机房",
    template_id: "tpl_dc_daily",
    template_name: "核心机房日检",
    inspector_id: 0,
    inspector_name: "陈工（运维）",
    inspector_avatar: "",
    source: "internal",
    result: "normal",
    abnormal_count: 0,
    answers: dc_r1_answers,
    photos: [],
    remark: "机房运行平稳，冷通道温湿度正常",
    checked_at: @plugin_kit.format_iso_ms(t_dc1_r1),
    checked_at_ms: t_dc1_r1,
  })
  self.insert_record({
    id: "rec_seed_02",
    point_id: "pt_dc_01",
    point_code: "DC-A01",
    point_name: "A01 核心机柜区",
    point_area: "A栋3楼核心机房",
    template_id: "tpl_dc_daily",
    template_name: "核心机房日检",
    inspector_id: 0,
    inspector_name: "陈工（运维）",
    inspector_avatar: "",
    source: "public_qr",
    result: "normal",
    abnormal_count: 0,
    answers: dc_r2_answers,
    photos: [],
    remark: "温度较前日上升 0.8℃，仍在正常范围",
    checked_at: @plugin_kit.format_iso_ms(t_dc1_r2),
    checked_at_ms: t_dc1_r2,
  })
  self.insert_record({
    id: "rec_seed_03",
    point_id: "pt_dc_01",
    point_code: "DC-A01",
    point_name: "A01 核心机柜区",
    point_area: "A栋3楼核心机房",
    template_id: "tpl_dc_daily",
    template_name: "核心机房日检",
    inspector_id: 0,
    inspector_name: "陈工（运维）",
    inspector_avatar: "",
    source: "public_qr",
    result: "normal",
    abnormal_count: 0,
    answers: dc_r3_answers,
    photos: [],
    remark: "今日巡检各项指标正常",
    checked_at: @plugin_kit.format_iso_ms(t_dc1_r3),
    checked_at_ms: t_dc1_r3,
  })
  self.insert_record({
    id: "rec_seed_04",
    point_id: "pt_dc_02",
    point_code: "DC-UPS02",
    point_name: "备用配电与 UPS 间",
    point_area: "A栋3楼核心机房",
    template_id: "tpl_dc_daily",
    template_name: "核心机房日检",
    inspector_id: 0,
    inspector_name: "林工（强电）",
    inspector_avatar: "",
    source: "public_qr",
    result: "normal",
    abnormal_count: 0,
    answers: dc2_r1_answers,
    photos: [],
    remark: "配电柜电压平稳",
    checked_at: @plugin_kit.format_iso_ms(t_dc2_r1),
    checked_at_ms: t_dc2_r1,
  })
  self.insert_record({
    id: "rec_seed_05",
    point_id: "pt_fire_01",
    point_code: "FIRE-3F-01",
    point_name: "3楼东侧消防栓与灭火器箱",
    point_area: "B栋办公区3F",
    template_id: "tpl_fire_monthly",
    template_name: "消防器材月检",
    inspector_id: 0,
    inspector_name: "周安（安保）",
    inspector_avatar: "",
    source: "public_qr",
    result: "abnormal",
    abnormal_count: 2,
    answers: fire1_answers,
    photos: [],
    remark: "2 号干粉灭火器失压，已贴停用标签待更换",
    checked_at: @plugin_kit.format_iso_ms(t_fire1_r1),
    checked_at_ms: t_fire1_r1,
  })
  self.insert_record({
    id: "rec_seed_06",
    point_id: "pt_store_01",
    point_code: "STORE-PD-01",
    point_name: "浦东旗舰店冷链与前厅",
    point_area: "上海浦东旗舰店",
    template_id: "tpl_store_daily",
    template_name: "门店开闭店巡检",
    inspector_id: 0,
    inspector_name: "吴店长",
    inspector_avatar: "",
    source: "public_qr",
    result: "abnormal",
    abnormal_count: 1,
    answers: store1_answers,
    photos: [],
    remark: "早班自查发现冷藏柜温度偏高，已报修并完成胶条更换",
    checked_at: @plugin_kit.format_iso_ms(t_store1_r1),
    checked_at_ms: t_store1_r1,
  })

  // 4. Two abnormal tickets: 1 pending, 1 closed (rectified + reviewed)
  let fire_ab = fire1_answers.filter(a => a.status == "abnormal")
  self.insert_ticket({
    id: "tkt_seed_01",
    ticket_no: "INS-2026-0001",
    record_id: "rec_seed_05",
    point_id: "pt_fire_01",
    point_code: "FIRE-3F-01",
    point_name: "3楼东侧消防栓与灭火器箱",
    point_area: "B栋办公区3F",
    status: "pending",
    severity: "high",
    summary: "灭火器压力表指针处于绿区：异常（指针落入红区，需更换瓶体）；压力表读数：0.75MPa（正常 1–1.4MPa）",
    abnormal_items: fire_ab,
    issue_photos: [],
    assignee_id: 0,
    assignee_name: "周安（安保）",
    assignee_avatar: "",
    reporter_id: 0,
    reporter_name: "周安（安保）",
    dootask_task_id: 0,
    dootask_project_id: 0,
    rectify_note: "",
    rectify_photos: [],
    rectified_by: 0,
    rectified_by_name: "",
    rectified_at: None,
    review_note: "",
    reviewed_by: 0,
    reviewed_by_name: "",
    reviewed_at: None,
    created_at: @plugin_kit.format_iso_ms(t_fire1_r1),
    updated_at: @plugin_kit.format_iso_ms(t_fire1_r1),
  })

  let store_ab = store1_answers.filter(a => a.status == "abnormal")
  self.insert_ticket({
    id: "tkt_seed_02",
    ticket_no: "INS-2026-0002",
    record_id: "rec_seed_06",
    point_id: "pt_store_01",
    point_code: "STORE-PD-01",
    point_name: "浦东旗舰店冷链与前厅",
    point_area: "上海浦东旗舰店",
    status: "closed",
    severity: "medium",
    summary: "冷藏展示柜实测温度：10.6℃（正常 2–8℃）",
    abnormal_items: store_ab,
    issue_photos: [],
    assignee_id: 0,
    assignee_name: "吴店长",
    assignee_avatar: "",
    reporter_id: 0,
    reporter_name: "吴店长",
    dootask_task_id: 0,
    dootask_project_id: 0,
    rectify_note: "已更换冷藏柜门封条并清理冷凝器灰尘，30 分钟后复测温度回落至 4.6℃",
    rectify_photos: [],
    rectified_by: 0,
    rectified_by_name: "冷链维保张师傅",
    rectified_at: Some(@plugin_kit.format_iso_ms(t_store1_r1 + 2L * h1)),
    review_note: "现场复测 4.5℃，密封良好，予以销项",
    reviewed_by: 0,
    reviewed_by_name: "吴店长",
    reviewed_at: Some(@plugin_kit.format_iso_ms(t_store1_r1 + 3L * h1)),
    created_at: @plugin_kit.format_iso_ms(t_store1_r1),
    updated_at: @plugin_kit.format_iso_ms(t_store1_r1 + 3L * h1),
  })

  self.set_setting("seeded", "1")
}

///|
/// ---------- Templates CRUD ----------
fn read_template_row(stmt : @sqlite3.Statement) -> ChecklistTemplate {
  {
    id: col_str(stmt, 0),
    name: col_str(stmt, 1),
    category: col_str(stmt, 2),
    description: col_str(stmt, 3),
    items: parse_template_items_json(col_str(stmt, 4)),
    require_photo_on_abnormal: col_bool(stmt, 5),
    force_camera: col_bool(stmt, 6),
    created_by: col_int(stmt, 7),
    created_at: col_str(stmt, 8),
    updated_at: col_str(stmt, 9),
  }
}

///|
pub fn Store::list_templates(
  self : Store,
) -> Array[ChecklistTemplate] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, category, description, items_json, require_photo_on_abnormal, force_camera, created_by, created_at, updated_at FROM templates ORDER BY updated_at DESC",
  )
  let out : Array[ChecklistTemplate] = []
  try {
    while step_stmt(stmt) {
      out.push(read_template_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_template(
  self : Store,
  id : String,
) -> ChecklistTemplate? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, name, category, description, items_json, require_photo_on_abnormal, force_camera, created_by, created_at, updated_at FROM templates WHERE id = ?1 LIMIT 1",
  )
  let mut out : ChecklistTemplate? = None
  try {
    bind_values(stmt, [@sqlite3.Text(id)])
    if step_stmt(stmt) {
      out = Some(read_template_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::insert_template(
  self : Store,
  tpl : ChecklistTemplate,
) -> ChecklistTemplate raise @plugin_kit.ApiFail {
  let items_json = Json::array(tpl.items.map(i => i.to_json())).stringify()
  run_stmt(
    self.conn,
    "INSERT INTO templates (id, name, category, description, items_json, require_photo_on_abnormal, force_camera, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
    [
      @sqlite3.Text(tpl.id),
      @sqlite3.Text(tpl.name),
      @sqlite3.Text(tpl.category),
      @sqlite3.Text(tpl.description),
      @sqlite3.Text(items_json),
      @sqlite3.Integer(if tpl.require_photo_on_abnormal { 1L } else { 0L }),
      @sqlite3.Integer(if tpl.force_camera { 1L } else { 0L }),
      @sqlite3.Integer(tpl.created_by.to_int64()),
      @sqlite3.Text(tpl.created_at),
      @sqlite3.Text(tpl.updated_at),
    ],
  )
  tpl
}

///|
pub fn Store::update_template(
  self : Store,
  tpl : ChecklistTemplate,
) -> ChecklistTemplate raise @plugin_kit.ApiFail {
  let items_json = Json::array(tpl.items.map(i => i.to_json())).stringify()
  run_stmt(
    self.conn,
    "UPDATE templates SET name = ?2, category = ?3, description = ?4, items_json = ?5, require_photo_on_abnormal = ?6, force_camera = ?7, updated_at = ?8 WHERE id = ?1",
    [
      @sqlite3.Text(tpl.id),
      @sqlite3.Text(tpl.name),
      @sqlite3.Text(tpl.category),
      @sqlite3.Text(tpl.description),
      @sqlite3.Text(items_json),
      @sqlite3.Integer(if tpl.require_photo_on_abnormal { 1L } else { 0L }),
      @sqlite3.Integer(if tpl.force_camera { 1L } else { 0L }),
      @sqlite3.Text(tpl.updated_at),
    ],
  )
  tpl
}

///|
pub fn Store::delete_template(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM points WHERE template_id = ?1",
  )
  let mut used_count : Int32 = 0
  try {
    bind_values(stmt, [@sqlite3.Text(id)])
    if step_stmt(stmt) {
      used_count = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  if used_count > 0 {
    raise @plugin_kit.Conflict(
      "TEMPLATE_IN_USE",
      "该模板正被 \{used_count} 个巡检点位使用，请先更换点位绑定的模板",
    )
  }
  run_stmt(self.conn, "DELETE FROM templates WHERE id = ?1", [@sqlite3.Text(id)])
}

///|
/// ---------- Points CRUD ----------
fn Store::insert_point_raw(
  self : Store,
  id : String,
  code : String,
  scan_token : String,
  name : String,
  area : String,
  category : String,
  location : String,
  owner_id : Int32,
  owner_name : String,
  owner_avatar : String,
  template_id : String,
  frequency : String,
  public_scan_enabled : Bool,
  verify_code : String,
  cooldown_minutes : Int32,
  alert_dialog_id : Int32,
  active : Bool,
  last_checked_at : String?,
  last_checked_at_ms : Int64,
  last_status : String,
  last_inspector_name : String,
  created_by : Int32,
  created_at : String,
  updated_at : String,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT INTO points (id, code, scan_token, name, area, category, location, owner_id, owner_name, owner_avatar, template_id, frequency, public_scan_enabled, verify_code, cooldown_minutes, alert_dialog_id, active, last_checked_at, last_checked_at_ms, last_status, last_inspector_name, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)",
    [
      @sqlite3.Text(id),
      @sqlite3.Text(code),
      @sqlite3.Text(scan_token),
      @sqlite3.Text(name),
      @sqlite3.Text(area),
      @sqlite3.Text(category),
      @sqlite3.Text(location),
      @sqlite3.Integer(owner_id.to_int64()),
      @sqlite3.Text(owner_name),
      @sqlite3.Text(owner_avatar),
      @sqlite3.Text(template_id),
      @sqlite3.Text(frequency),
      @sqlite3.Integer(if public_scan_enabled { 1L } else { 0L }),
      @sqlite3.Text(verify_code),
      @sqlite3.Integer(cooldown_minutes.to_int64()),
      @sqlite3.Integer(alert_dialog_id.to_int64()),
      @sqlite3.Integer(if active { 1L } else { 0L }),
      opt_text_val(last_checked_at),
      @sqlite3.Integer(last_checked_at_ms),
      @sqlite3.Text(last_status),
      @sqlite3.Text(last_inspector_name),
      @sqlite3.Integer(created_by.to_int64()),
      @sqlite3.Text(created_at),
      @sqlite3.Text(updated_at),
    ],
  )
}

///|
fn read_point_row(
  stmt : @sqlite3.Statement,
  now_ms : Int64,
) -> InspectionPoint {
  let frequency = col_str(stmt, 11)
  let active = col_bool(stmt, 16)
  let last_checked_at = col_opt_str(stmt, 17)
  let last_checked_at_ms = col_int64(stmt, 18)
  let created_at = col_str(stmt, 22)
  let created_ms = @plugin_kit.parse_iso_to_ms(created_at).unwrap_or(now_ms)
  let (is_overdue, overdue_hours) = compute_overdue_status(
    active,
    frequency,
    last_checked_at_ms,
    created_ms,
    now_ms,
  )
  {
    id: col_str(stmt, 0),
    code: col_str(stmt, 1),
    scan_token: col_str(stmt, 2),
    name: col_str(stmt, 3),
    area: col_str(stmt, 4),
    category: col_str(stmt, 5),
    location: col_str(stmt, 6),
    owner_id: col_int(stmt, 7),
    owner_name: col_str(stmt, 8),
    owner_avatar: col_str(stmt, 9),
    template_id: col_str(stmt, 10),
    template_name: col_str(stmt, 24),
    frequency,
    public_scan_enabled: col_bool(stmt, 12),
    verify_code: col_str(stmt, 13),
    cooldown_minutes: col_int(stmt, 14),
    alert_dialog_id: col_int(stmt, 15),
    active,
    last_checked_at,
    last_checked_at_ms,
    last_status: col_str(stmt, 19),
    last_inspector_name: col_str(stmt, 20),
    is_overdue,
    overdue_hours,
    open_ticket_count: col_int(stmt, 25),
    created_by: col_int(stmt, 21),
    created_at,
    updated_at: col_str(stmt, 23),
  }
}

///|
const POINT_SELECT_SQL : String = "SELECT p.id, p.code, p.scan_token, p.name, p.area, p.category, p.location, p.owner_id, p.owner_name, p.owner_avatar, p.template_id, p.frequency, p.public_scan_enabled, p.verify_code, p.cooldown_minutes, p.alert_dialog_id, p.active, p.last_checked_at, p.last_checked_at_ms, p.last_status, p.last_inspector_name, p.created_by, p.created_at, p.updated_at, COALESCE(t.name, ''), (SELECT COUNT(1) FROM abnormal_tickets tk WHERE tk.point_id = p.id AND tk.status != 'closed') FROM points p LEFT JOIN templates t ON t.id = p.template_id"

///|
pub fn Store::list_points(
  self : Store,
  now_ms~ : Int64 = 0L,
) -> Array[InspectionPoint] raise @plugin_kit.ApiFail {
  let effective_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let stmt = prepare_stmt(
    self.conn,
    "\{POINT_SELECT_SQL} ORDER BY p.active DESC, p.created_at ASC",
  )
  let out : Array[InspectionPoint] = []
  try {
    while step_stmt(stmt) {
      out.push(read_point_row(stmt, effective_now))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_point_by_id(
  self : Store,
  id : String,
  now_ms~ : Int64 = 0L,
) -> InspectionPoint? raise @plugin_kit.ApiFail {
  let effective_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let stmt = prepare_stmt(
    self.conn,
    "\{POINT_SELECT_SQL} WHERE p.id = ?1 LIMIT 1",
  )
  let mut out : InspectionPoint? = None
  try {
    bind_values(stmt, [@sqlite3.Text(id)])
    if step_stmt(stmt) {
      out = Some(read_point_row(stmt, effective_now))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_point_by_scan_code(
  self : Store,
  code : String,
  now_ms~ : Int64 = 0L,
) -> InspectionPoint? raise @plugin_kit.ApiFail {
  let effective_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let stmt = prepare_stmt(
    self.conn,
    "\{POINT_SELECT_SQL} WHERE p.scan_token = ?1 OR UPPER(p.code) = UPPER(?1) LIMIT 1",
  )
  let mut out : InspectionPoint? = None
  try {
    bind_values(stmt, [@sqlite3.Text(code)])
    if step_stmt(stmt) {
      out = Some(read_point_row(stmt, effective_now))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::create_point(
  self : Store,
  p : InspectionPoint,
) -> InspectionPoint raise @plugin_kit.ApiFail {
  self.insert_point_raw(
    p.id,
    p.code,
    p.scan_token,
    p.name,
    p.area,
    p.category,
    p.location,
    p.owner_id,
    p.owner_name,
    p.owner_avatar,
    p.template_id,
    p.frequency,
    p.public_scan_enabled,
    p.verify_code,
    p.cooldown_minutes,
    p.alert_dialog_id,
    p.active,
    p.last_checked_at,
    p.last_checked_at_ms,
    p.last_status,
    p.last_inspector_name,
    p.created_by,
    p.created_at,
    p.updated_at,
  )
  self.get_point_by_id(p.id).unwrap_or(p)
}

///|
pub fn Store::update_point(
  self : Store,
  p : InspectionPoint,
) -> InspectionPoint raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "UPDATE points SET code = ?2, name = ?3, area = ?4, category = ?5, location = ?6, owner_id = ?7, owner_name = ?8, owner_avatar = ?9, template_id = ?10, frequency = ?11, public_scan_enabled = ?12, verify_code = ?13, cooldown_minutes = ?14, alert_dialog_id = ?15, active = ?16, updated_at = ?17 WHERE id = ?1",
    [
      @sqlite3.Text(p.id),
      @sqlite3.Text(p.code),
      @sqlite3.Text(p.name),
      @sqlite3.Text(p.area),
      @sqlite3.Text(p.category),
      @sqlite3.Text(p.location),
      @sqlite3.Integer(p.owner_id.to_int64()),
      @sqlite3.Text(p.owner_name),
      @sqlite3.Text(p.owner_avatar),
      @sqlite3.Text(p.template_id),
      @sqlite3.Text(p.frequency),
      @sqlite3.Integer(if p.public_scan_enabled { 1L } else { 0L }),
      @sqlite3.Text(p.verify_code),
      @sqlite3.Integer(p.cooldown_minutes.to_int64()),
      @sqlite3.Integer(p.alert_dialog_id.to_int64()),
      @sqlite3.Integer(if p.active { 1L } else { 0L }),
      @sqlite3.Text(p.updated_at),
    ],
  )
  self.get_point_by_id(p.id).unwrap_or(p)
}

///|
pub fn Store::update_point_tokens(
  self : Store,
  id : String,
  scan_token : String,
  verify_code : String,
  updated_at : String,
) -> InspectionPoint raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "UPDATE points SET scan_token = ?2, verify_code = ?3, updated_at = ?4 WHERE id = ?1",
    [
      @sqlite3.Text(id),
      @sqlite3.Text(scan_token),
      @sqlite3.Text(verify_code),
      @sqlite3.Text(updated_at),
    ],
  )
  match self.get_point_by_id(id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("巡检点位不存在")
  }
}

///|
pub fn Store::update_point_last_check(
  self : Store,
  point_id : String,
  checked_at : String,
  checked_at_ms : Int64,
  result : String,
  inspector_name : String,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "UPDATE points SET last_checked_at = ?2, last_checked_at_ms = ?3, last_status = ?4, last_inspector_name = ?5, updated_at = ?2 WHERE id = ?1",
    [
      @sqlite3.Text(point_id),
      @sqlite3.Text(checked_at),
      @sqlite3.Integer(checked_at_ms),
      @sqlite3.Text(result),
      @sqlite3.Text(inspector_name),
    ],
  )
}

///|
pub fn Store::delete_point(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(self.conn, "DELETE FROM points WHERE id = ?1", [@sqlite3.Text(id)])
}

///|
/// ---------- Inspection Records ----------
fn read_record_row(stmt : @sqlite3.Statement) -> InspectionRecord {
  {
    id: col_str(stmt, 0),
    point_id: col_str(stmt, 1),
    point_code: col_str(stmt, 2),
    point_name: col_str(stmt, 3),
    point_area: col_str(stmt, 4),
    template_id: col_str(stmt, 5),
    template_name: col_str(stmt, 6),
    inspector_id: col_int(stmt, 7),
    inspector_name: col_str(stmt, 8),
    inspector_avatar: col_str(stmt, 9),
    source: col_str(stmt, 10),
    result: col_str(stmt, 11),
    abnormal_count: col_int(stmt, 12),
    answers: parse_record_answers_json(col_str(stmt, 13)),
    photos: parse_string_array_json(col_str(stmt, 14)),
    remark: col_str(stmt, 15),
    checked_at: col_str(stmt, 16),
    checked_at_ms: col_int64(stmt, 17),
  }
}

///|
pub fn Store::insert_record(
  self : Store,
  rec : InspectionRecord,
) -> Unit raise @plugin_kit.ApiFail {
  let answers_json = Json::array(rec.answers.map(a => a.to_json())).stringify()
  let photos_json = Json::array(rec.photos.map(p => Json::string(p))).stringify()
  run_stmt(
    self.conn,
    "INSERT INTO inspection_records (id, point_id, point_code, point_name, point_area, template_id, template_name, inspector_id, inspector_name, inspector_avatar, source, result, abnormal_count, answers_json, photos_json, remark, checked_at, checked_at_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
    [
      @sqlite3.Text(rec.id),
      @sqlite3.Text(rec.point_id),
      @sqlite3.Text(rec.point_code),
      @sqlite3.Text(rec.point_name),
      @sqlite3.Text(rec.point_area),
      @sqlite3.Text(rec.template_id),
      @sqlite3.Text(rec.template_name),
      @sqlite3.Integer(rec.inspector_id.to_int64()),
      @sqlite3.Text(rec.inspector_name),
      @sqlite3.Text(rec.inspector_avatar),
      @sqlite3.Text(rec.source),
      @sqlite3.Text(rec.result),
      @sqlite3.Integer(rec.abnormal_count.to_int64()),
      @sqlite3.Text(answers_json),
      @sqlite3.Text(photos_json),
      @sqlite3.Text(rec.remark),
      @sqlite3.Text(rec.checked_at),
      @sqlite3.Integer(rec.checked_at_ms),
    ],
  )
}

///|
pub fn Store::get_last_numeric_readings(
  self : Store,
  point_id : String,
) -> Map[String, Double] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT answers_json FROM inspection_records WHERE point_id = ?1 ORDER BY checked_at_ms DESC LIMIT 1",
  )
  let out : Map[String, Double] = Map([])
  try {
    bind_values(stmt, [@sqlite3.Text(point_id)])
    if step_stmt(stmt) {
      let answers = parse_record_answers_json(col_str(stmt, 0))
      for a in answers {
        if a.numeric_value is Some(v) {
          out[a.item_id] = v
        }
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_records(
  self : Store,
  point_id~ : String = "",
  result~ : String = "all",
  keyword~ : String = "",
  limit~ : Int32 = 200,
) -> Array[InspectionRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, point_id, point_code, point_name, point_area, template_id, template_name, inspector_id, inspector_name, inspector_avatar, source, result, abnormal_count, answers_json, photos_json, remark, checked_at, checked_at_ms FROM inspection_records ORDER BY checked_at_ms DESC LIMIT ?1",
  )
  let out : Array[InspectionRecord] = []
  let kw = keyword.trim().to_owned().to_lower()
  try {
    bind_values(stmt, [@sqlite3.Integer(limit.to_int64())])
    while step_stmt(stmt) {
      let r = read_record_row(stmt)
      if point_id != "" && r.point_id != point_id {
        continue
      }
      if result != "" && result != "all" && r.result != result {
        continue
      }
      if kw != "" {
        let hay = "\{r.point_name} \{r.point_code} \{r.point_area} \{r.inspector_name} \{r.remark}".to_lower()
        if !hay.contains(kw) {
          continue
        }
      }
      out.push(r)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_record_by_id(
  self : Store,
  id : String,
) -> InspectionRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, point_id, point_code, point_name, point_area, template_id, template_name, inspector_id, inspector_name, inspector_avatar, source, result, abnormal_count, answers_json, photos_json, remark, checked_at, checked_at_ms FROM inspection_records WHERE id = ?1 LIMIT 1",
  )
  let mut out : InspectionRecord? = None
  try {
    bind_values(stmt, [@sqlite3.Text(id)])
    if step_stmt(stmt) {
      out = Some(read_record_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// ---------- Abnormal Tickets ----------
fn read_ticket_row(stmt : @sqlite3.Statement) -> AbnormalTicket {
  {
    id: col_str(stmt, 0),
    ticket_no: col_str(stmt, 1),
    record_id: col_str(stmt, 2),
    point_id: col_str(stmt, 3),
    point_code: col_str(stmt, 4),
    point_name: col_str(stmt, 5),
    point_area: col_str(stmt, 6),
    status: col_str(stmt, 7),
    severity: col_str(stmt, 8),
    summary: col_str(stmt, 9),
    abnormal_items: parse_record_answers_json(col_str(stmt, 10)),
    issue_photos: parse_string_array_json(col_str(stmt, 11)),
    assignee_id: col_int(stmt, 12),
    assignee_name: col_str(stmt, 13),
    assignee_avatar: col_str(stmt, 14),
    reporter_id: col_int(stmt, 15),
    reporter_name: col_str(stmt, 16),
    dootask_task_id: col_int(stmt, 17),
    dootask_project_id: col_int(stmt, 18),
    rectify_note: col_str(stmt, 19),
    rectify_photos: parse_string_array_json(col_str(stmt, 20)),
    rectified_by: col_int(stmt, 21),
    rectified_by_name: col_str(stmt, 22),
    rectified_at: col_opt_str(stmt, 23),
    review_note: col_str(stmt, 24),
    reviewed_by: col_int(stmt, 25),
    reviewed_by_name: col_str(stmt, 26),
    reviewed_at: col_opt_str(stmt, 27),
    created_at: col_str(stmt, 28),
    updated_at: col_str(stmt, 29),
  }
}

///|
const TICKET_SELECT_SQL : String = "SELECT id, ticket_no, record_id, point_id, point_code, point_name, point_area, status, severity, summary, abnormal_items_json, issue_photos_json, assignee_id, assignee_name, assignee_avatar, reporter_id, reporter_name, dootask_task_id, dootask_project_id, rectify_note, rectify_photos_json, rectified_by, rectified_by_name, rectified_at, review_note, reviewed_by, reviewed_by_name, reviewed_at, created_at, updated_at FROM abnormal_tickets"

///|
pub fn Store::next_ticket_no(
  self : Store,
  now_ms : Int64,
) -> String raise @plugin_kit.ApiFail {
  let year = today_utc_date_from_ms(now_ms)[:4].to_owned()
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(1) FROM abnormal_tickets")
  let mut cnt : Int32 = 0
  try {
    if step_stmt(stmt) {
      cnt = col_int(stmt, 0)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  let seq = cnt + 1
  let padded = if seq < 10 {
    "000\{seq}"
  } else if seq < 100 {
    "00\{seq}"
  } else if seq < 1000 {
    "0\{seq}"
  } else {
    seq.to_string()
  }
  "INS-\{year}-\{padded}"
}

///|
pub fn Store::insert_ticket(
  self : Store,
  t : AbnormalTicket,
) -> Unit raise @plugin_kit.ApiFail {
  let ab_json = Json::array(t.abnormal_items.map(a => a.to_json())).stringify()
  let issue_json = Json::array(
    t.issue_photos.map(p => Json::string(p)),
  ).stringify()
  let rectify_json = Json::array(
    t.rectify_photos.map(p => Json::string(p)),
  ).stringify()
  run_stmt(
    self.conn,
    "INSERT INTO abnormal_tickets (id, ticket_no, record_id, point_id, point_code, point_name, point_area, status, severity, summary, abnormal_items_json, issue_photos_json, assignee_id, assignee_name, assignee_avatar, reporter_id, reporter_name, dootask_task_id, dootask_project_id, rectify_note, rectify_photos_json, rectified_by, rectified_by_name, rectified_at, review_note, reviewed_by, reviewed_by_name, reviewed_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30)",
    [
      @sqlite3.Text(t.id),
      @sqlite3.Text(t.ticket_no),
      @sqlite3.Text(t.record_id),
      @sqlite3.Text(t.point_id),
      @sqlite3.Text(t.point_code),
      @sqlite3.Text(t.point_name),
      @sqlite3.Text(t.point_area),
      @sqlite3.Text(t.status),
      @sqlite3.Text(t.severity),
      @sqlite3.Text(t.summary),
      @sqlite3.Text(ab_json),
      @sqlite3.Text(issue_json),
      @sqlite3.Integer(t.assignee_id.to_int64()),
      @sqlite3.Text(t.assignee_name),
      @sqlite3.Text(t.assignee_avatar),
      @sqlite3.Integer(t.reporter_id.to_int64()),
      @sqlite3.Text(t.reporter_name),
      @sqlite3.Integer(t.dootask_task_id.to_int64()),
      @sqlite3.Integer(t.dootask_project_id.to_int64()),
      @sqlite3.Text(t.rectify_note),
      @sqlite3.Text(rectify_json),
      @sqlite3.Integer(t.rectified_by.to_int64()),
      @sqlite3.Text(t.rectified_by_name),
      opt_text_val(t.rectified_at),
      @sqlite3.Text(t.review_note),
      @sqlite3.Integer(t.reviewed_by.to_int64()),
      @sqlite3.Text(t.reviewed_by_name),
      opt_text_val(t.reviewed_at),
      @sqlite3.Text(t.created_at),
      @sqlite3.Text(t.updated_at),
    ],
  )
}

///|
pub fn Store::list_tickets(
  self : Store,
  status~ : String = "all",
  point_id~ : String = "",
  keyword~ : String = "",
) -> Array[AbnormalTicket] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{TICKET_SELECT_SQL} ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'pending_review' THEN 2 ELSE 3 END, updated_at DESC",
  )
  let out : Array[AbnormalTicket] = []
  let kw = keyword.trim().to_owned().to_lower()
  try {
    while step_stmt(stmt) {
      let t = read_ticket_row(stmt)
      if status == "open" {
        if t.status == "closed" {
          continue
        }
      } else if status != "" && status != "all" && t.status != status {
        continue
      }
      if point_id != "" && t.point_id != point_id {
        continue
      }
      if kw != "" {
        let hay = "\{t.ticket_no} \{t.point_name} \{t.point_code} \{t.point_area} \{t.summary} \{t.assignee_name}".to_lower()
        if !hay.contains(kw) {
          continue
        }
      }
      out.push(t)
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_ticket_by_id(
  self : Store,
  id : String,
) -> AbnormalTicket? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{TICKET_SELECT_SQL} WHERE id = ?1 LIMIT 1",
  )
  let mut out : AbnormalTicket? = None
  try {
    bind_values(stmt, [@sqlite3.Text(id)])
    if step_stmt(stmt) {
      out = Some(read_ticket_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::update_ticket(
  self : Store,
  t : AbnormalTicket,
) -> AbnormalTicket raise @plugin_kit.ApiFail {
  let rectify_json = Json::array(
    t.rectify_photos.map(p => Json::string(p)),
  ).stringify()
  run_stmt(
    self.conn,
    "UPDATE abnormal_tickets SET status = ?2, severity = ?3, assignee_id = ?4, assignee_name = ?5, assignee_avatar = ?6, dootask_task_id = ?7, dootask_project_id = ?8, rectify_note = ?9, rectify_photos_json = ?10, rectified_by = ?11, rectified_by_name = ?12, rectified_at = ?13, review_note = ?14, reviewed_by = ?15, reviewed_by_name = ?16, reviewed_at = ?17, updated_at = ?18 WHERE id = ?1",
    [
      @sqlite3.Text(t.id),
      @sqlite3.Text(t.status),
      @sqlite3.Text(t.severity),
      @sqlite3.Integer(t.assignee_id.to_int64()),
      @sqlite3.Text(t.assignee_name),
      @sqlite3.Text(t.assignee_avatar),
      @sqlite3.Integer(t.dootask_task_id.to_int64()),
      @sqlite3.Integer(t.dootask_project_id.to_int64()),
      @sqlite3.Text(t.rectify_note),
      @sqlite3.Text(rectify_json),
      @sqlite3.Integer(t.rectified_by.to_int64()),
      @sqlite3.Text(t.rectified_by_name),
      opt_text_val(t.rectified_at),
      @sqlite3.Text(t.review_note),
      @sqlite3.Integer(t.reviewed_by.to_int64()),
      @sqlite3.Text(t.reviewed_by_name),
      opt_text_val(t.reviewed_at),
      @sqlite3.Text(t.updated_at),
    ],
  )
  self.get_ticket_by_id(t.id).unwrap_or(t)
}

///|
/// ---------- Uploaded Files ----------
pub fn Store::insert_uploaded_file(
  self : Store,
  rec : UploadedFileRecord,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT INTO uploaded_files (id, original_name, stored_name, mime_type, size_bytes, purpose, point_id, uploaded_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
    [
      @sqlite3.Text(rec.id),
      @sqlite3.Text(rec.original_name),
      @sqlite3.Text(rec.stored_name),
      @sqlite3.Text(rec.mime_type),
      @sqlite3.Integer(rec.size_bytes.to_int64()),
      @sqlite3.Text(rec.purpose),
      @sqlite3.Text(rec.point_id),
      @sqlite3.Integer(rec.uploaded_by.to_int64()),
      @sqlite3.Text(rec.created_at),
    ],
  )
}

///|
pub fn Store::get_uploaded_file(
  self : Store,
  id : String,
) -> UploadedFileRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, original_name, stored_name, mime_type, size_bytes, purpose, point_id, uploaded_by, created_at FROM uploaded_files WHERE id = ?1 LIMIT 1",
  )
  let mut out : UploadedFileRecord? = None
  try {
    bind_values(stmt, [@sqlite3.Text(id)])
    if step_stmt(stmt) {
      out = Some({
        id: col_str(stmt, 0),
        original_name: col_str(stmt, 1),
        stored_name: col_str(stmt, 2),
        mime_type: col_str(stmt, 3),
        size_bytes: col_int(stmt, 4),
        purpose: col_str(stmt, 5),
        point_id: col_str(stmt, 6),
        uploaded_by: col_int(stmt, 7),
        created_at: col_str(stmt, 8),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// ---------- Dashboard Analytics & Badge Count ----------
pub fn Store::compute_dashboard(
  self : Store,
  now_ms~ : Int64 = 0L,
) -> DashboardSummary raise @plugin_kit.ApiFail {
  let eff_now = if now_ms > 0L { now_ms } else { @plugin_kit.now_ms() }
  let points = self.list_points(now_ms=eff_now)
  let tickets = self.list_tickets()
  let records = self.list_records(limit=500)

  let mut active_points : Int32 = 0
  let mut overdue_points : Int32 = 0
  let mut normal_points : Int32 = 0
  let mut abnormal_points : Int32 = 0
  for p in points {
    if p.active {
      active_points += 1
      if p.is_overdue {
        overdue_points += 1
      }
      if p.last_status == "abnormal" || p.open_ticket_count > 0 {
        abnormal_points += 1
      } else if p.last_status == "normal" {
        normal_points += 1
      }
    }
  }

  let mut pending_tickets : Int32 = 0
  let mut in_progress_tickets : Int32 = 0
  let mut pending_review_tickets : Int32 = 0
  let mut closed_tickets : Int32 = 0
  for t in tickets {
    match t.status {
      "pending" => pending_tickets += 1
      "in_progress" => in_progress_tickets += 1
      "pending_review" => pending_review_tickets += 1
      "closed" => closed_tickets += 1
      _ => ()
    }
  }
  let open_tickets = pending_tickets + in_progress_tickets + pending_review_tickets

  // Pass rate: active points without open abnormal issue / active points (or 100% if 0)
  let pass_rate : Int32 = if active_points == 0 {
    100
  } else {
    let healthy = active_points - abnormal_points
    (healthy * 100 + active_points / 2) / active_points
  }

  // 7-day trend using millisecond timestamps with @plugin_kit.format_date_utc
  let day_ms = 86_400_000L
  let today_str = today_utc_date_from_ms(eff_now)
  let trend_dates : Array[String] = []
  let day_totals : Map[String, Int32] = Map([])
  let day_normals : Map[String, Int32] = Map([])
  let day_abnormals : Map[String, Int32] = Map([])
  for offset in 0..<7 {
    let d_ms = eff_now - (6 - offset).to_int64() * day_ms
    let d_str = today_utc_date_from_ms(d_ms)
    trend_dates.push(d_str)
    day_totals[d_str] = 0
    day_normals[d_str] = 0
    day_abnormals[d_str] = 0
  }

  let mut today_records : Int32 = 0
  for r in records {
    let r_date = today_utc_date_from_ms(r.checked_at_ms)
    if r_date == today_str {
      today_records += 1
    }
    if day_totals.contains(r_date) {
      day_totals[r_date] = day_totals.get(r_date).unwrap_or(0) + 1
      if r.result == "abnormal" {
        day_abnormals[r_date] = day_abnormals.get(r_date).unwrap_or(0) + 1
      } else {
        day_normals[r_date] = day_normals.get(r_date).unwrap_or(0) + 1
      }
    }
  }

  let trend_7d : Array[TrendDay] = []
  for d_str in trend_dates {
    trend_7d.push({
      date: d_str,
      total: day_totals.get(d_str).unwrap_or(0),
      normal: day_normals.get(d_str).unwrap_or(0),
      abnormal: day_abnormals.get(d_str).unwrap_or(0),
    })
  }

  {
    total_points: points.length(),
    active_points,
    overdue_points,
    normal_points,
    abnormal_points,
    pass_rate,
    today_records,
    open_tickets,
    pending_tickets,
    in_progress_tickets,
    pending_review_tickets,
    closed_tickets,
    badge_count: open_tickets + overdue_points,
    trend_7d,
  }
}

///|
pub fn Store::get_known_owner_ids(
  self : Store,
) -> Array[Int32] raise @plugin_kit.ApiFail {
  let out : Array[Int32] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT DISTINCT owner_id FROM points WHERE owner_id > 0 UNION SELECT DISTINCT assignee_id FROM abnormal_tickets WHERE assignee_id > 0",
  )
  try {
    while step_stmt(stmt) {
      let id = col_int(stmt, 0)
      if id > 0 && !out.contains(id) {
        out.push(id)
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise e
    }
  }
  stmt.finalize() catch { _ => () }
  out
}
