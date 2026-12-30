///|
/// SQLite WAL persistence layer for Team Lunch: schema, migrations, seed data,
/// and core entity CRUD (sites, vendors, roles, meal slots, menu items, subsidy policies).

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
fn run_stmt(
  conn : @sqlite3.Connection,
  sql : String,
  vals : Array[@sqlite3.Value],
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, sql)
  defer finalize_stmt(stmt)
  bind_all(stmt, vals)
  let _ = step_stmt(stmt)
}

///|
fn sql_changes(conn : @sqlite3.Connection) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(conn, "SELECT changes()")
  defer finalize_stmt(stmt)
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
fn[T] with_immediate_tx(
  conn : @sqlite3.Connection,
  f : () -> T raise @plugin_kit.ApiFail,
) -> T raise @plugin_kit.ApiFail {
  exec_sql(conn, "BEGIN IMMEDIATE")
  errdefer {
    exec_sql(conn, "ROLLBACK") catch { _ => () }
  }
  let res = f()
  exec_sql(conn, "COMMIT")
  res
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
    #|CREATE TABLE IF NOT EXISTS role_bindings (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  role TEXT NOT NULL,
    #|  scope_type TEXT NOT NULL DEFAULT 'global',
    #|  scope_id TEXT NOT NULL DEFAULT '',
    #|  scope_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_role_bindings_uniq
    #|  ON role_bindings(userid, role, scope_type, scope_id);
    #|
    #|CREATE TABLE IF NOT EXISTS sites (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    #|  tz_offset_minutes INTEGER NOT NULL DEFAULT 480,
    #|  pickup_points_json TEXT NOT NULL DEFAULT '[]',
    #|  calendar_exceptions_json TEXT NOT NULL DEFAULT '[]',
    #|  default_group_dialog_id INTEGER NOT NULL DEFAULT 0,
    #|  default_group_name TEXT NOT NULL DEFAULT '',
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS vendors (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  contact_name TEXT NOT NULL DEFAULT '',
    #|  contact_phone TEXT NOT NULL DEFAULT '',
    #|  contact_userid INTEGER NOT NULL DEFAULT 0,
    #|  rest_days_json TEXT NOT NULL DEFAULT '[]',
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS meal_slots (
    #|  id TEXT PRIMARY KEY,
    #|  site_id TEXT NOT NULL,
    #|  service_date TEXT NOT NULL,
    #|  meal_type TEXT NOT NULL DEFAULT 'lunch',
    #|  title TEXT NOT NULL DEFAULT '',
    #|  cutoff_at INTEGER NOT NULL,
    #|  pickup_start TEXT NOT NULL DEFAULT '11:45',
    #|  pickup_end TEXT NOT NULL DEFAULT '13:15',
    #|  cross_day INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'open',
    #|  halted_reason TEXT NOT NULL DEFAULT '',
    #|  locked_at INTEGER NOT NULL DEFAULT 0,
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY(site_id) REFERENCES sites(id)
    #|);
    #|CREATE UNIQUE INDEX IF NOT EXISTS idx_meal_slots_uniq
    #|  ON meal_slots(site_id, service_date, meal_type);
    #|CREATE INDEX IF NOT EXISTS idx_meal_slots_date
    #|  ON meal_slots(site_id, service_date, status);
    #|
    #|CREATE TABLE IF NOT EXISTS menu_items (
    #|  id TEXT PRIMARY KEY,
    #|  slot_id TEXT NOT NULL,
    #|  vendor_id TEXT NOT NULL,
    #|  name TEXT NOT NULL,
    #|  category TEXT NOT NULL DEFAULT 'set_meal',
    #|  description TEXT NOT NULL DEFAULT '',
    #|  price_cents INTEGER NOT NULL DEFAULT 0,
    #|  image_url TEXT NOT NULL DEFAULT '',
    #|  allergens_json TEXT NOT NULL DEFAULT '[]',
    #|  options_json TEXT NOT NULL DEFAULT '[]',
    #|  stock_limit INTEGER NOT NULL DEFAULT 0,
    #|  reserved_qty INTEGER NOT NULL DEFAULT 0,
    #|  shared_quota_group TEXT NOT NULL DEFAULT '',
    #|  shared_quota_limit INTEGER NOT NULL DEFAULT 0,
    #|  substitute_item_id TEXT NOT NULL DEFAULT '',
    #|  sold_out_status TEXT NOT NULL DEFAULT 'available',
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  sort_order INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY(slot_id) REFERENCES meal_slots(id),
    #|  FOREIGN KEY(vendor_id) REFERENCES vendors(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_menu_items_slot
    #|  ON menu_items(slot_id, sort_order, active);
    #|
    #|CREATE TABLE IF NOT EXISTS subsidy_policies (
    #|  id TEXT PRIMARY KEY,
    #|  name TEXT NOT NULL,
    #|  scope_type TEXT NOT NULL DEFAULT 'global',
    #|  scope_id TEXT NOT NULL DEFAULT '',
    #|  scope_name TEXT NOT NULL DEFAULT '',
    #|  period_type TEXT NOT NULL DEFAULT 'per_meal',
    #|  meal_types_json TEXT NOT NULL DEFAULT '["lunch","dinner"]',
    #|  amount_cents INTEGER NOT NULL DEFAULT 2000,
    #|  effective_from TEXT NOT NULL DEFAULT '2026-01-01',
    #|  effective_to TEXT NOT NULL DEFAULT '',
    #|  active INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_subsidy_policies_scope
    #|  ON subsidy_policies(scope_type, scope_id, active);
    #|
    #|CREATE TABLE IF NOT EXISTS orders (
    #|  id TEXT PRIMARY KEY,
    #|  order_no TEXT NOT NULL UNIQUE,
    #|  slot_id TEXT NOT NULL,
    #|  site_id TEXT NOT NULL,
    #|  service_date TEXT NOT NULL,
    #|  meal_type TEXT NOT NULL,
    #|  pickup_point_id TEXT NOT NULL DEFAULT '',
    #|  pickup_point_name TEXT NOT NULL DEFAULT '',
    #|  ordered_by_userid INTEGER NOT NULL,
    #|  ordered_by_name TEXT NOT NULL DEFAULT '',
    #|  owner_userid INTEGER NOT NULL DEFAULT 0,
    #|  owner_name TEXT NOT NULL DEFAULT '',
    #|  owner_dept_id INTEGER NOT NULL DEFAULT 0,
    #|  owner_dept_name TEXT NOT NULL DEFAULT '',
    #|  payer_type TEXT NOT NULL DEFAULT 'employee',
    #|  is_proxy INTEGER NOT NULL DEFAULT 0,
    #|  guest_name TEXT NOT NULL DEFAULT '',
    #|  total_price_cents INTEGER NOT NULL DEFAULT 0,
    #|  subsidy_cents INTEGER NOT NULL DEFAULT 0,
    #|  self_pay_cents INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'active',
    #|  pickup_code TEXT NOT NULL UNIQUE,
    #|  delegate_userid INTEGER NOT NULL DEFAULT 0,
    #|  delegate_name TEXT NOT NULL DEFAULT '',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  version INTEGER NOT NULL DEFAULT 1,
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY(slot_id) REFERENCES meal_slots(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_orders_slot ON orders(slot_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_orders_owner ON orders(owner_userid, service_date DESC);
    #|CREATE INDEX IF NOT EXISTS idx_orders_ordered_by ON orders(ordered_by_userid, service_date DESC);
    #|CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(service_date, site_id, status);
    #|
    #|CREATE TABLE IF NOT EXISTS portions (
    #|  id TEXT PRIMARY KEY,
    #|  order_id TEXT NOT NULL,
    #|  slot_id TEXT NOT NULL,
    #|  menu_item_id TEXT NOT NULL,
    #|  vendor_id TEXT NOT NULL,
    #|  item_name TEXT NOT NULL DEFAULT '',
    #|  vendor_name TEXT NOT NULL DEFAULT '',
    #|  option_selected TEXT NOT NULL DEFAULT '',
    #|  unit_price_cents INTEGER NOT NULL DEFAULT 0,
    #|  subsidy_cents INTEGER NOT NULL DEFAULT 0,
    #|  self_pay_cents INTEGER NOT NULL DEFAULT 0,
    #|  status TEXT NOT NULL DEFAULT 'ordered',
    #|  substitute_consent TEXT NOT NULL DEFAULT 'none',
    #|  picked_at INTEGER NOT NULL DEFAULT 0,
    #|  picked_by_userid INTEGER NOT NULL DEFAULT 0,
    #|  picked_by_name TEXT NOT NULL DEFAULT '',
    #|  verifier_userid INTEGER NOT NULL DEFAULT 0,
    #|  verifier_name TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY(order_id) REFERENCES orders(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_portions_order ON portions(order_id, status);
    #|CREATE INDEX IF NOT EXISTS idx_portions_slot_vendor ON portions(slot_id, vendor_id, status);
    #|
    #|CREATE TABLE IF NOT EXISTS subsidy_entries (
    #|  id TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  user_name TEXT NOT NULL DEFAULT '',
    #|  dept_id INTEGER NOT NULL DEFAULT 0,
    #|  service_date TEXT NOT NULL,
    #|  slot_id TEXT NOT NULL DEFAULT '',
    #|  order_id TEXT NOT NULL DEFAULT '',
    #|  entry_type TEXT NOT NULL,
    #|  amount_cents INTEGER NOT NULL,
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  operator_userid INTEGER NOT NULL DEFAULT 0,
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_subsidy_user_date ON subsidy_entries(userid, service_date);
    #|CREATE INDEX IF NOT EXISTS idx_subsidy_user_slot ON subsidy_entries(userid, slot_id);
    #|
    #|CREATE TABLE IF NOT EXISTS vendor_batches (
    #|  id TEXT PRIMARY KEY,
    #|  batch_no TEXT NOT NULL UNIQUE,
    #|  slot_id TEXT NOT NULL,
    #|  vendor_id TEXT NOT NULL,
    #|  vendor_name TEXT NOT NULL DEFAULT '',
    #|  batch_type TEXT NOT NULL DEFAULT 'initial',
    #|  status TEXT NOT NULL DEFAULT 'snapshot',
    #|  total_portions INTEGER NOT NULL DEFAULT 0,
    #|  total_amount_cents INTEGER NOT NULL DEFAULT 0,
    #|  snapshot_json TEXT NOT NULL DEFAULT '[]',
    #|  confirmed_at INTEGER NOT NULL DEFAULT 0,
    #|  confirmed_by TEXT NOT NULL DEFAULT '',
    #|  share_token_hash TEXT NOT NULL DEFAULT '',
    #|  share_expires_at INTEGER NOT NULL DEFAULT 0,
    #|  share_revoked INTEGER NOT NULL DEFAULT 0,
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL,
    #|  updated_at INTEGER NOT NULL,
    #|  FOREIGN KEY(slot_id) REFERENCES meal_slots(id),
    #|  FOREIGN KEY(vendor_id) REFERENCES vendors(id)
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_vendor_batches_slot ON vendor_batches(slot_id, vendor_id);
    #|CREATE INDEX IF NOT EXISTS idx_vendor_batches_token ON vendor_batches(share_token_hash);
    #|
    #|CREATE TABLE IF NOT EXISTS pickup_events (
    #|  id TEXT PRIMARY KEY,
    #|  order_id TEXT NOT NULL,
    #|  portion_id TEXT NOT NULL DEFAULT '',
    #|  slot_id TEXT NOT NULL,
    #|  pickup_code TEXT NOT NULL,
    #|  event_type TEXT NOT NULL DEFAULT 'verify',
    #|  picked_by_userid INTEGER NOT NULL DEFAULT 0,
    #|  picked_by_name TEXT NOT NULL DEFAULT '',
    #|  verifier_userid INTEGER NOT NULL DEFAULT 0,
    #|  verifier_name TEXT NOT NULL DEFAULT '',
    #|  note TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_pickup_events_slot ON pickup_events(slot_id, created_at DESC);
    #|
    #|CREATE TABLE IF NOT EXISTS reminder_prefs (
    #|  userid INTEGER PRIMARY KEY,
    #|  dnd_enabled INTEGER NOT NULL DEFAULT 0,
    #|  dnd_start TEXT NOT NULL DEFAULT '21:00',
    #|  dnd_end TEXT NOT NULL DEFAULT '08:30',
    #|  notify_open INTEGER NOT NULL DEFAULT 1,
    #|  notify_cutoff INTEGER NOT NULL DEFAULT 1,
    #|  notify_ready INTEGER NOT NULL DEFAULT 1,
    #|  updated_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS reminder_logs (
    #|  id TEXT PRIMARY KEY,
    #|  slot_id TEXT NOT NULL,
    #|  kind TEXT NOT NULL,
    #|  target_type TEXT NOT NULL DEFAULT 'group',
    #|  target_id TEXT NOT NULL DEFAULT '',
    #|  message TEXT NOT NULL DEFAULT '',
    #|  status TEXT NOT NULL DEFAULT 'sent',
    #|  sent_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS idempotency_keys (
    #|  key TEXT PRIMARY KEY,
    #|  userid INTEGER NOT NULL,
    #|  endpoint TEXT NOT NULL,
    #|  payload_hash TEXT NOT NULL,
    #|  response_status INTEGER NOT NULL,
    #|  response_body TEXT NOT NULL,
    #|  created_at INTEGER NOT NULL
    #|);
    #|
    #|CREATE TABLE IF NOT EXISTS audit_logs (
    #|  id TEXT PRIMARY KEY,
    #|  actor_userid INTEGER NOT NULL DEFAULT 0,
    #|  actor_name TEXT NOT NULL DEFAULT '',
    #|  action TEXT NOT NULL,
    #|  entity_type TEXT NOT NULL,
    #|  entity_id TEXT NOT NULL,
    #|  before_json TEXT NOT NULL DEFAULT '{}',
    #|  after_json TEXT NOT NULL DEFAULT '{}',
    #|  reason TEXT NOT NULL DEFAULT '',
    #|  created_at INTEGER NOT NULL
    #|);
    #|CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs(created_at DESC);
  exec_sql(conn, schema_sql)
  let store : Store = { conn, }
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
fn Store::count_table(
  self : Store,
  table : String,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM \{table}")
  defer finalize_stmt(stmt)
  if step_stmt(stmt) {
    col_int(stmt, 0)
  } else {
    0
  }
}

///|
/// Seed realistic demo workspace on first boot when sites table is empty.
pub fn Store::seed_if_empty(self : Store) -> Unit raise @plugin_kit.ApiFail {
  if self.count_table("sites") > 0 {
    return
  }
  let now = @plugin_kit.now_ms()
  let today = local_date_from_ms(now, 480)
  let yesterday = add_days_ymd(today, -1)

  with_immediate_tx(self.conn, () => {
    // 1. Sites (2 campuses with pickup points)
    run_stmt(
      self.conn,
      "INSERT INTO sites(id,name,timezone,tz_offset_minutes,pickup_points_json,calendar_exceptions_json,default_group_dialog_id,default_group_name,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?,?)",
      [
        @sqlite3.Text("site_hq"),
        @sqlite3.Text("总部园区 A 座"),
        @sqlite3.Text("Asia/Shanghai"),
        @sqlite3.Integer(480L),
        @sqlite3.Text(
          "[{\"id\":\"pp_a3\",\"name\":\"A座 3F 茶水间\",\"location\":\"3楼西侧取餐架\"},{\"id\":\"pp_a8\",\"name\":\"A座 8F 休闲区\",\"location\":\"8楼电梯厅北侧\"}]",
        ),
        @sqlite3.Text("[]"),
        @sqlite3.Integer(0L),
        @sqlite3.Text(""),
        @sqlite3.Integer(now),
        @sqlite3.Integer(now),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO sites(id,name,timezone,tz_offset_minutes,pickup_points_json,calendar_exceptions_json,default_group_dialog_id,default_group_name,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?,?)",
      [
        @sqlite3.Text("site_rd"),
        @sqlite3.Text("研发中心 B 座"),
        @sqlite3.Text("Asia/Shanghai"),
        @sqlite3.Integer(480L),
        @sqlite3.Text(
          "[{\"id\":\"pp_b2\",\"name\":\"B座 2F 食堂取餐窗\",\"location\":\"2楼南门取餐台\"}]",
        ),
        @sqlite3.Text("[]"),
        @sqlite3.Integer(0L),
        @sqlite3.Text(""),
        @sqlite3.Integer(now),
        @sqlite3.Integer(now),
      ],
    )

    // 2. Vendors (3 catering partners)
    run_stmt(
      self.conn,
      "INSERT INTO vendors(id,name,contact_name,contact_phone,contact_userid,rest_days_json,active,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)",
      [
        @sqlite3.Text("vnd_bento"),
        @sqlite3.Text("禾味精膳便当"),
        @sqlite3.Text("周厨师"),
        @sqlite3.Text("13800138001"),
        @sqlite3.Integer(0L),
        @sqlite3.Text("[0]"),
        @sqlite3.Integer(now),
        @sqlite3.Integer(now),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO vendors(id,name,contact_name,contact_phone,contact_userid,rest_days_json,active,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)",
      [
        @sqlite3.Text("vnd_salad"),
        @sqlite3.Text("轻氧能量轻食"),
        @sqlite3.Text("林店长"),
        @sqlite3.Text("13800138002"),
        @sqlite3.Integer(0L),
        @sqlite3.Text("[0,6]"),
        @sqlite3.Integer(now),
        @sqlite3.Integer(now),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO vendors(id,name,contact_name,contact_phone,contact_userid,rest_days_json,active,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)",
      [
        @sqlite3.Text("vnd_noodle"),
        @sqlite3.Text("匠心川味面馆"),
        @sqlite3.Text("陈老板"),
        @sqlite3.Text("13800138003"),
        @sqlite3.Integer(0L),
        @sqlite3.Text("[]"),
        @sqlite3.Integer(now),
        @sqlite3.Integer(now),
      ],
    )

    // 3. Subsidy policies (global ¥20/meal default + supper ¥25/meal)
    run_stmt(
      self.conn,
      "INSERT INTO subsidy_policies(id,name,scope_type,scope_id,scope_name,period_type,meal_types_json,amount_cents,effective_from,effective_to,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,?,?)",
      [
        @sqlite3.Text("pol_global_lunch"),
        @sqlite3.Text("全员工作餐补贴"),
        @sqlite3.Text("global"),
        @sqlite3.Text(""),
        @sqlite3.Text("全员默认"),
        @sqlite3.Text("per_meal"),
        @sqlite3.Text("[\"lunch\",\"dinner\"]"),
        @sqlite3.Integer(2000L),
        @sqlite3.Text("2026-01-01"),
        @sqlite3.Text(""),
        @sqlite3.Integer(now),
        @sqlite3.Integer(now),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO subsidy_policies(id,name,scope_type,scope_id,scope_name,period_type,meal_types_json,amount_cents,effective_from,effective_to,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,?,?)",
      [
        @sqlite3.Text("pol_supper"),
        @sqlite3.Text("加班夜宵补贴"),
        @sqlite3.Text("global"),
        @sqlite3.Text(""),
        @sqlite3.Text("全员默认"),
        @sqlite3.Text("per_meal"),
        @sqlite3.Text("[\"supper\"]"),
        @sqlite3.Integer(2500L),
        @sqlite3.Text("2026-01-01"),
        @sqlite3.Text(""),
        @sqlite3.Integer(now),
        @sqlite3.Integer(now),
      ],
    )

    // 4. Seed yesterday completed slot + today..+5 open slots for site_hq
    let y_slot_id = "slot_hq_\{yesterday}_lunch"
    let y_cutoff = local_datetime_to_ms(yesterday, "10:30", 480)
    run_stmt(
      self.conn,
      "INSERT INTO meal_slots(id,site_id,service_date,meal_type,title,cutoff_at,pickup_start,pickup_end,cross_day,status,halted_reason,locked_at,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,'completed','',?,1,?,?)",
      [
        @sqlite3.Text(y_slot_id),
        @sqlite3.Text("site_hq"),
        @sqlite3.Text(yesterday),
        @sqlite3.Text("lunch"),
        @sqlite3.Text("工作日午餐"),
        @sqlite3.Integer(y_cutoff),
        @sqlite3.Text("11:45"),
        @sqlite3.Text("13:15"),
        @sqlite3.Integer(y_cutoff),
        @sqlite3.Integer(now),
        @sqlite3.Integer(now),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO menu_items(id,slot_id,vendor_id,name,category,description,price_cents,image_url,allergens_json,options_json,stock_limit,reserved_qty,shared_quota_group,shared_quota_limit,substitute_item_id,sold_out_status,active,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,2,'',0,'','available',1,1,?,?)",
      [
        @sqlite3.Text("mi_y_1"),
        @sqlite3.Text(y_slot_id),
        @sqlite3.Text("vnd_bento"),
        @sqlite3.Text("照烧鸡腿饭套餐"),
        @sqlite3.Text("set_meal"),
        @sqlite3.Text("秘制照烧去骨鸡腿、时蔬两道、溏心蛋与紫菜汤"),
        @sqlite3.Integer(2600L),
        @sqlite3.Text(""),
        @sqlite3.Text("[\"大豆\",\"芝麻\"]"),
        @sqlite3.Text("[\"正常饭\",\"少饭\",\"加饭\"]"),
        @sqlite3.Integer(40L),
        @sqlite3.Integer(now),
        @sqlite3.Integer(now),
      ],
    )

    // Today & next 4 days (always ensure today's cutoff is at least +6h from now so demo can order right away!)
    for offset in 0..<5 {
      let d = add_days_ymd(today, offset)
      let lunch_id = "slot_hq_\{d}_lunch"
      let raw_lunch_cutoff = local_datetime_to_ms(d, "10:30", 480)
      let lunch_cutoff = if offset == 0 && raw_lunch_cutoff < now + 3_600_000L {
        now + 6 * 3_600_000L
      } else {
        raw_lunch_cutoff
      }
      run_stmt(
        self.conn,
        "INSERT INTO meal_slots(id,site_id,service_date,meal_type,title,cutoff_at,pickup_start,pickup_end,cross_day,status,halted_reason,locked_at,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,'open','',0,1,?,?)",
        [
          @sqlite3.Text(lunch_id),
          @sqlite3.Text("site_hq"),
          @sqlite3.Text(d),
          @sqlite3.Text("lunch"),
          @sqlite3.Text("工作日午餐"),
          @sqlite3.Integer(lunch_cutoff),
          @sqlite3.Text("11:45"),
          @sqlite3.Text("13:15"),
          @sqlite3.Integer(now),
          @sqlite3.Integer(now),
        ],
      )

      // 4 lunch menu items per day
      let items : Array[
        (String, String, String, String, String, Int64, String, String, Int64, Int64),
      ] = [
        (
          "mi_\{d}_1",
          "vnd_bento",
          "黑椒牛肉滑蛋饭",
          "set_meal",
          "现炒嫩牛肉配有机滑蛋、西兰花与例汤",
          2800L,
          "[\"牛肉\",\"蛋类\"]",
          "[\"正常饭\",\"少饭\",\"加饭\",\"免黑椒\"]",
          30L,
          1L,
        ),
        (
          "mi_\{d}_2",
          "vnd_bento",
          "香菇滑鸡炖菜套餐",
          "set_meal",
          "慢炖三黄鸡配花菇、清炒油麦菜与五常米饭",
          2200L,
          "[\"菌菇\"]",
          "[\"正常饭\",\"少饭\",\"免葱姜\"]",
          40L,
          2L,
        ),
        (
          "mi_\{d}_3",
          "vnd_salad",
          "炙烤三文鱼藜麦轻食碗",
          "light",
          "挪威三文鱼、三色藜麦、牛油果、圣女果配焙煎芝麻酱",
          3200L,
          "[\"鱼类\",\"芝麻\"]",
          "[\"芝麻酱\",\"油醋汁\",\"酱料分装\"]",
          15L,
          3L,
        ),
        (
          "mi_\{d}_4",
          "vnd_noodle",
          "手工番茄肥牛面",
          "noodle",
          "浓汤现熬新疆番茄配谷饲肥牛与手工碱面",
          1800L,
          "[\"麸质\",\"牛肉\"]",
          "[\"汤面分装\",\"少辣\",\"微辣\",\"免香菜\"]",
          25L,
          4L,
        ),
      ]
      for it in items {
        let (mid, vid, nm, cat, desc, price, allg, opts, limit, sort_o) = it
        run_stmt(
          self.conn,
          "INSERT INTO menu_items(id,slot_id,vendor_id,name,category,description,price_cents,image_url,allergens_json,options_json,stock_limit,reserved_qty,shared_quota_group,shared_quota_limit,substitute_item_id,sold_out_status,active,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'',?,?,?,0,'',0,'','available',1,?,?,?)",
          [
            @sqlite3.Text(mid),
            @sqlite3.Text(lunch_id),
            @sqlite3.Text(vid),
            @sqlite3.Text(nm),
            @sqlite3.Text(cat),
            @sqlite3.Text(desc),
            @sqlite3.Integer(price),
            @sqlite3.Text(allg),
            @sqlite3.Text(opts),
            @sqlite3.Integer(limit),
            @sqlite3.Integer(sort_o),
            @sqlite3.Integer(now),
            @sqlite3.Integer(now),
          ],
        )
      }

      // Today & tomorrow dinner slot
      if offset < 2 {
        let dinner_id = "slot_hq_\{d}_dinner"
        let raw_dinner_cutoff = local_datetime_to_ms(d, "16:30", 480)
        let dinner_cutoff = if offset == 0 && raw_dinner_cutoff < now + 3_600_000L {
          now + 8 * 3_600_000L
        } else {
          raw_dinner_cutoff
        }
        run_stmt(
          self.conn,
          "INSERT INTO meal_slots(id,site_id,service_date,meal_type,title,cutoff_at,pickup_start,pickup_end,cross_day,status,halted_reason,locked_at,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,'open','',0,1,?,?)",
          [
            @sqlite3.Text(dinner_id),
            @sqlite3.Text("site_hq"),
            @sqlite3.Text(d),
            @sqlite3.Text("dinner"),
            @sqlite3.Text("加班晚餐"),
            @sqlite3.Integer(dinner_cutoff),
            @sqlite3.Text("18:15"),
            @sqlite3.Text("19:30"),
            @sqlite3.Integer(now),
            @sqlite3.Integer(now),
          ],
        )
        run_stmt(
          self.conn,
          "INSERT INTO menu_items(id,slot_id,vendor_id,name,category,description,price_cents,image_url,allergens_json,options_json,stock_limit,reserved_qty,shared_quota_group,shared_quota_limit,substitute_item_id,sold_out_status,active,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'',?,?,?,0,'',0,'','available',1,1,?,?)",
          [
            @sqlite3.Text("mi_dn_\{d}_1"),
            @sqlite3.Text(dinner_id),
            @sqlite3.Text("vnd_noodle"),
            @sqlite3.Text("红烧牛腩刀削面"),
            @sqlite3.Text("noodle"),
            @sqlite3.Text("慢炖牛腩配卤蛋、青菜与红油浇头"),
            @sqlite3.Integer(2400L),
            @sqlite3.Text("[\"麸质\",\"牛肉\"]"),
            @sqlite3.Text("[\"汤面分装\",\"免辣\",\"微辣\"]"),
            @sqlite3.Integer(20L),
            @sqlite3.Integer(now),
            @sqlite3.Integer(now),
          ],
        )
        run_stmt(
          self.conn,
          "INSERT INTO menu_items(id,slot_id,vendor_id,name,category,description,price_cents,image_url,allergens_json,options_json,stock_limit,reserved_qty,shared_quota_group,shared_quota_limit,substitute_item_id,sold_out_status,active,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'',?,?,?,0,'',0,'','available',1,2,?,?)",
          [
            @sqlite3.Text("mi_dn_\{d}_2"),
            @sqlite3.Text(dinner_id),
            @sqlite3.Text("vnd_salad"),
            @sqlite3.Text("鸡胸肉烤时蔬能量碗"),
            @sqlite3.Text("light"),
            @sqlite3.Text("低温慢煮鸡胸肉、烤南瓜、杂粮饭与凯撒酱"),
            @sqlite3.Integer(2000L),
            @sqlite3.Text("[\"蛋奶\"]"),
            @sqlite3.Text("[\"酱料分装\",\"少主食\"]"),
            @sqlite3.Integer(20L),
            @sqlite3.Integer(now),
            @sqlite3.Integer(now),
          ],
        )
      }
    }

    // 5. Seed 2 historical completed orders & 1 vendor batch for yesterday so Settlement/Pickup look rich immediately
    run_stmt(
      self.conn,
      "INSERT INTO orders(id,order_no,slot_id,site_id,service_date,meal_type,pickup_point_id,pickup_point_name,ordered_by_userid,ordered_by_name,owner_userid,owner_name,owner_dept_id,owner_dept_name,payer_type,is_proxy,guest_name,total_price_cents,subsidy_cents,self_pay_cents,status,pickup_code,delegate_userid,delegate_name,note,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'employee',0,'',2600,2000,600,'picked','LC-DM0001',0,'','',1,?,?)",
      [
        @sqlite3.Text("ord_seed_1"),
        @sqlite3.Text("LCH-SEED-0001"),
        @sqlite3.Text(y_slot_id),
        @sqlite3.Text("site_hq"),
        @sqlite3.Text(yesterday),
        @sqlite3.Text("lunch"),
        @sqlite3.Text("pp_a3"),
        @sqlite3.Text("A座 3F 茶水间"),
        @sqlite3.Integer(101L),
        @sqlite3.Text("林晓晴"),
        @sqlite3.Integer(101L),
        @sqlite3.Text("林晓晴"),
        @sqlite3.Integer(10L),
        @sqlite3.Text("产品研发部"),
        @sqlite3.Integer(now - 86_400_000L),
        @sqlite3.Integer(now - 82_800_000L),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO portions(id,order_id,slot_id,menu_item_id,vendor_id,item_name,vendor_name,option_selected,unit_price_cents,subsidy_cents,self_pay_cents,status,substitute_consent,picked_at,picked_by_userid,picked_by_name,verifier_userid,verifier_name,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,2600,2000,600,'picked','none',?,101,'林晓晴',1,'行政值班',?,?)",
      [
        @sqlite3.Text("por_seed_1"),
        @sqlite3.Text("ord_seed_1"),
        @sqlite3.Text(y_slot_id),
        @sqlite3.Text("mi_y_1"),
        @sqlite3.Text("vnd_bento"),
        @sqlite3.Text("照烧鸡腿饭套餐"),
        @sqlite3.Text("禾味精膳便当"),
        @sqlite3.Text("少饭"),
        @sqlite3.Integer(now - 82_800_000L),
        @sqlite3.Integer(now - 86_400_000L),
        @sqlite3.Integer(now - 82_800_000L),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO orders(id,order_no,slot_id,site_id,service_date,meal_type,pickup_point_id,pickup_point_name,ordered_by_userid,ordered_by_name,owner_userid,owner_name,owner_dept_id,owner_dept_name,payer_type,is_proxy,guest_name,total_price_cents,subsidy_cents,self_pay_cents,status,pickup_code,delegate_userid,delegate_name,note,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'employee',0,'',2600,2000,600,'unclaimed','LC-DM0002',0,'','',1,?,?)",
      [
        @sqlite3.Text("ord_seed_2"),
        @sqlite3.Text("LCH-SEED-0002"),
        @sqlite3.Text(y_slot_id),
        @sqlite3.Text("site_hq"),
        @sqlite3.Text(yesterday),
        @sqlite3.Text("lunch"),
        @sqlite3.Text("pp_a8"),
        @sqlite3.Text("A座 8F 休闲区"),
        @sqlite3.Integer(102L),
        @sqlite3.Text("陈志远"),
        @sqlite3.Integer(102L),
        @sqlite3.Text("陈志远"),
        @sqlite3.Integer(10L),
        @sqlite3.Text("产品研发部"),
        @sqlite3.Integer(now - 86_400_000L),
        @sqlite3.Integer(now - 80_000_000L),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO portions(id,order_id,slot_id,menu_item_id,vendor_id,item_name,vendor_name,option_selected,unit_price_cents,subsidy_cents,self_pay_cents,status,substitute_consent,picked_at,picked_by_userid,picked_by_name,verifier_userid,verifier_name,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,2600,2000,600,'unclaimed','none',0,0,'',1,'行政值班',?,?)",
      [
        @sqlite3.Text("por_seed_2"),
        @sqlite3.Text("ord_seed_2"),
        @sqlite3.Text(y_slot_id),
        @sqlite3.Text("mi_y_1"),
        @sqlite3.Text("vnd_bento"),
        @sqlite3.Text("照烧鸡腿饭套餐"),
        @sqlite3.Text("禾味精膳便当"),
        @sqlite3.Text("正常饭"),
        @sqlite3.Integer(now - 86_400_000L),
        @sqlite3.Integer(now - 80_000_000L),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO vendor_batches(id,batch_no,slot_id,vendor_id,vendor_name,batch_type,status,total_portions,total_amount_cents,snapshot_json,confirmed_at,confirmed_by,share_token_hash,share_expires_at,share_revoked,note,created_at,updated_at) VALUES(?,?,?,?,?,'initial','completed',2,5200,?,?,?,?,0,0,'系统预置历史备餐批次',?,?)",
      [
        @sqlite3.Text("vb_seed_1"),
        @sqlite3.Text("VB-SEED-0001"),
        @sqlite3.Text(y_slot_id),
        @sqlite3.Text("vnd_bento"),
        @sqlite3.Text("禾味精膳便当"),
        @sqlite3.Text(
          "[{\"pickupPointName\":\"A座 3F 茶水间\",\"itemName\":\"照烧鸡腿饭套餐\",\"optionSelected\":\"少饭\",\"qty\":1,\"amountCents\":2600},{\"pickupPointName\":\"A座 8F 休闲区\",\"itemName\":\"照烧鸡腿饭套餐\",\"optionSelected\":\"正常饭\",\"qty\":1,\"amountCents\":2600}]",
        ),
        @sqlite3.Integer(now - 85_000_000L),
        @sqlite3.Text("周厨师"),
        @sqlite3.Text(""),
        @sqlite3.Integer(now - 86_000_000L),
        @sqlite3.Integer(now - 80_000_000L),
      ],
    )
  })
}

///|
pub fn Store::write_audit(
  self : Store,
  actor_userid : Int32,
  actor_name : String,
  action : String,
  entity_type : String,
  entity_id : String,
  before_json~ : String = "{}",
  after_json~ : String = "{}",
  reason~ : String = "",
  now_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  let id = "aud_\{now_ms}_\{actor_userid}_\{action}"
  run_stmt(
    self.conn,
    "INSERT OR IGNORE INTO audit_logs(id,actor_userid,actor_name,action,entity_type,entity_id,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    [
      @sqlite3.Text(id),
      @sqlite3.Integer(actor_userid.to_int64()),
      @sqlite3.Text(actor_name),
      @sqlite3.Text(action),
      @sqlite3.Text(entity_type),
      @sqlite3.Text(entity_id),
      @sqlite3.Text(before_json),
      @sqlite3.Text(after_json),
      @sqlite3.Text(reason),
      @sqlite3.Integer(now_ms),
    ],
  )
}

///|
pub fn Store::list_audit_logs(
  self : Store,
  limit~ : Int32 = 80,
) -> Array[AuditLogRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,actor_userid,actor_name,action,entity_type,entity_id,reason,created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(limit.to_int64())])
  let out : Array[AuditLogRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      actor_userid: col_int(stmt, 1),
      actor_name: col_str(stmt, 2),
      action: col_str(stmt, 3),
      entity_type: col_str(stmt, 4),
      entity_id: col_str(stmt, 5),
      reason: col_str(stmt, 6),
      created_at: col_int64(stmt, 7),
    })
  }
  out
}

///|
pub fn Store::list_roles(
  self : Store,
  userid_filter~ : Int32 = 0,
) -> Array[RoleBinding] raise @plugin_kit.ApiFail {
  let sql = if userid_filter > 0 {
    "SELECT id,userid,user_name,role,scope_type,scope_id,scope_name,created_at FROM role_bindings WHERE userid = ? ORDER BY created_at DESC"
  } else {
    "SELECT id,userid,user_name,role,scope_type,scope_id,scope_name,created_at FROM role_bindings ORDER BY created_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_stmt(stmt)
  if userid_filter > 0 {
    bind_all(stmt, [@sqlite3.Integer(userid_filter.to_int64())])
  }
  let out : Array[RoleBinding] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      user_name: col_str(stmt, 2),
      role: col_str(stmt, 3),
      scope_type: col_str(stmt, 4),
      scope_id: col_str(stmt, 5),
      scope_name: col_str(stmt, 6),
      created_at: col_int64(stmt, 7),
    })
  }
  out
}

///|
pub fn Store::upsert_role(
  self : Store,
  id : String,
  userid : Int32,
  user_name : String,
  role : String,
  scope_type : String,
  scope_id : String,
  scope_name : String,
  now_ms : Int64,
) -> RoleBinding raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT INTO role_bindings(id,userid,user_name,role,scope_type,scope_id,scope_name,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(userid,role,scope_type,scope_id) DO UPDATE SET user_name=excluded.user_name, scope_name=excluded.scope_name",
    [
      @sqlite3.Text(id),
      @sqlite3.Integer(userid.to_int64()),
      @sqlite3.Text(user_name),
      @sqlite3.Text(role),
      @sqlite3.Text(scope_type),
      @sqlite3.Text(scope_id),
      @sqlite3.Text(scope_name),
      @sqlite3.Integer(now_ms),
    ],
  )
  {
    id,
    userid,
    user_name,
    role,
    scope_type,
    scope_id,
    scope_name,
    created_at: now_ms,
  }
}

///|
pub fn Store::delete_role(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(self.conn, "DELETE FROM role_bindings WHERE id = ?", [
    @sqlite3.Text(id),
  ])
}

///|
pub fn Store::list_sites(
  self : Store,
) -> Array[SiteRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,name,timezone,tz_offset_minutes,pickup_points_json,calendar_exceptions_json,default_group_dialog_id,default_group_name,active,created_at,updated_at FROM sites ORDER BY created_at ASC",
  )
  defer finalize_stmt(stmt)
  let out : Array[SiteRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      timezone: col_str(stmt, 2),
      tz_offset_minutes: col_int(stmt, 3),
      pickup_points: parse_pickup_points_json(col_str(stmt, 4)),
      calendar_exceptions: parse_calendar_exceptions_json(col_str(stmt, 5)),
      default_group_dialog_id: col_int(stmt, 6),
      default_group_name: col_str(stmt, 7),
      active: col_int(stmt, 8) != 0,
      created_at: col_int64(stmt, 9),
      updated_at: col_int64(stmt, 10),
    })
  }
  out
}

///|
pub fn Store::get_site(
  self : Store,
  id : String,
) -> SiteRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,name,timezone,tz_offset_minutes,pickup_points_json,calendar_exceptions_json,default_group_dialog_id,default_group_name,active,created_at,updated_at FROM sites WHERE id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(id)])
  if step_stmt(stmt) {
    Some({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      timezone: col_str(stmt, 2),
      tz_offset_minutes: col_int(stmt, 3),
      pickup_points: parse_pickup_points_json(col_str(stmt, 4)),
      calendar_exceptions: parse_calendar_exceptions_json(col_str(stmt, 5)),
      default_group_dialog_id: col_int(stmt, 6),
      default_group_name: col_str(stmt, 7),
      active: col_int(stmt, 8) != 0,
      created_at: col_int64(stmt, 9),
      updated_at: col_int64(stmt, 10),
    })
  } else {
    None
  }
}

///|
pub fn Store::save_site(
  self : Store,
  id : String,
  name : String,
  timezone : String,
  tz_offset_minutes : Int32,
  pickup_points_json : String,
  calendar_exceptions_json : String,
  default_group_dialog_id : Int32,
  default_group_name : String,
  active : Bool,
  now_ms : Int64,
) -> SiteRecord raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT INTO sites(id,name,timezone,tz_offset_minutes,pickup_points_json,calendar_exceptions_json,default_group_dialog_id,default_group_name,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, timezone=excluded.timezone, tz_offset_minutes=excluded.tz_offset_minutes, pickup_points_json=excluded.pickup_points_json, calendar_exceptions_json=excluded.calendar_exceptions_json, default_group_dialog_id=excluded.default_group_dialog_id, default_group_name=excluded.default_group_name, active=excluded.active, updated_at=excluded.updated_at",
    [
      @sqlite3.Text(id),
      @sqlite3.Text(name),
      @sqlite3.Text(timezone),
      @sqlite3.Integer(tz_offset_minutes.to_int64()),
      @sqlite3.Text(pickup_points_json),
      @sqlite3.Text(calendar_exceptions_json),
      @sqlite3.Integer(default_group_dialog_id.to_int64()),
      @sqlite3.Text(default_group_name),
      @sqlite3.Integer(bool_to_i64(active)),
      @sqlite3.Integer(now_ms),
      @sqlite3.Integer(now_ms),
    ],
  )
  match self.get_site(id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("Failed to load saved site")
  }
}

///|
pub fn Store::list_vendors(
  self : Store,
) -> Array[VendorRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,name,contact_name,contact_phone,contact_userid,rest_days_json,active,created_at,updated_at FROM vendors ORDER BY created_at ASC",
  )
  defer finalize_stmt(stmt)
  let out : Array[VendorRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      contact_name: col_str(stmt, 2),
      contact_phone: col_str(stmt, 3),
      contact_userid: col_int(stmt, 4),
      rest_days: parse_int_array_json(col_str(stmt, 5)),
      active: col_int(stmt, 6) != 0,
      created_at: col_int64(stmt, 7),
      updated_at: col_int64(stmt, 8),
    })
  }
  out
}

///|
pub fn Store::save_vendor(
  self : Store,
  id : String,
  name : String,
  contact_name : String,
  contact_phone : String,
  contact_userid : Int32,
  rest_days_json : String,
  active : Bool,
  now_ms : Int64,
) -> VendorRecord raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT INTO vendors(id,name,contact_name,contact_phone,contact_userid,rest_days_json,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, contact_name=excluded.contact_name, contact_phone=excluded.contact_phone, contact_userid=excluded.contact_userid, rest_days_json=excluded.rest_days_json, active=excluded.active, updated_at=excluded.updated_at",
    [
      @sqlite3.Text(id),
      @sqlite3.Text(name),
      @sqlite3.Text(contact_name),
      @sqlite3.Text(contact_phone),
      @sqlite3.Integer(contact_userid.to_int64()),
      @sqlite3.Text(rest_days_json),
      @sqlite3.Integer(bool_to_i64(active)),
      @sqlite3.Integer(now_ms),
      @sqlite3.Integer(now_ms),
    ],
  )
  {
    id,
    name,
    contact_name,
    contact_phone,
    contact_userid,
    rest_days: parse_int_array_json(rest_days_json),
    active,
    created_at: now_ms,
    updated_at: now_ms,
  }
}

///|
pub fn Store::list_menu_items_for_slot(
  self : Store,
  slot_id : String,
) -> Array[MenuItemRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT m.id,m.slot_id,m.vendor_id,COALESCE(v.name,''),m.name,m.category,m.description,m.price_cents,m.image_url,m.allergens_json,m.options_json,m.stock_limit,m.reserved_qty,m.shared_quota_group,m.shared_quota_limit,m.substitute_item_id,m.sold_out_status,m.active,m.sort_order,m.created_at,m.updated_at FROM menu_items m LEFT JOIN vendors v ON v.id = m.vendor_id WHERE m.slot_id = ? AND m.active = 1 ORDER BY m.sort_order ASC, m.created_at ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(slot_id)])
  let out : Array[MenuItemRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      slot_id: col_str(stmt, 1),
      vendor_id: col_str(stmt, 2),
      vendor_name: col_str(stmt, 3),
      name: col_str(stmt, 4),
      category: col_str(stmt, 5),
      description: col_str(stmt, 6),
      price_cents: col_int(stmt, 7),
      image_url: col_str(stmt, 8),
      allergens: parse_str_array_json(col_str(stmt, 9)),
      options: parse_str_array_json(col_str(stmt, 10)),
      stock_limit: col_int(stmt, 11),
      reserved_qty: col_int(stmt, 12),
      shared_quota_group: col_str(stmt, 13),
      shared_quota_limit: col_int(stmt, 14),
      substitute_item_id: col_str(stmt, 15),
      sold_out_status: col_str(stmt, 16),
      active: col_int(stmt, 17) != 0,
      sort_order: col_int(stmt, 18),
      created_at: col_int64(stmt, 19),
      updated_at: col_int64(stmt, 20),
    })
  }
  out
}

///|
pub fn Store::get_meal_slot(
  self : Store,
  slot_id : String,
) -> MealSlotRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id,s.site_id,COALESCE(st.name,''),s.service_date,s.meal_type,s.title,s.cutoff_at,s.pickup_start,s.pickup_end,s.cross_day,s.status,s.halted_reason,s.locked_at,s.version,s.created_at,s.updated_at FROM meal_slots s LEFT JOIN sites st ON st.id = s.site_id WHERE s.id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(slot_id)])
  if step_stmt(stmt) {
    let id = col_str(stmt, 0)
    Some({
      id,
      site_id: col_str(stmt, 1),
      site_name: col_str(stmt, 2),
      service_date: col_str(stmt, 3),
      meal_type: col_str(stmt, 4),
      title: col_str(stmt, 5),
      cutoff_at: col_int64(stmt, 6),
      pickup_start: col_str(stmt, 7),
      pickup_end: col_str(stmt, 8),
      cross_day: col_int(stmt, 9) != 0,
      status: col_str(stmt, 10),
      halted_reason: col_str(stmt, 11),
      locked_at: col_int64(stmt, 12),
      version: col_int(stmt, 13),
      created_at: col_int64(stmt, 14),
      updated_at: col_int64(stmt, 15),
      items: self.list_menu_items_for_slot(id),
    })
  } else {
    None
  }
}

///|
pub fn Store::list_meal_slots(
  self : Store,
  site_id~ : String = "",
  from_date~ : String = "",
  to_date~ : String = "",
  meal_type~ : String = "",
) -> Array[MealSlotRecord] raise @plugin_kit.ApiFail {
  let clauses : Array[String] = ["1=1"]
  let vals : Array[@sqlite3.Value] = []
  if site_id != "" {
    clauses.push("s.site_id = ?")
    vals.push(@sqlite3.Text(site_id))
  }
  if from_date != "" {
    clauses.push("s.service_date >= ?")
    vals.push(@sqlite3.Text(from_date))
  }
  if to_date != "" {
    clauses.push("s.service_date <= ?")
    vals.push(@sqlite3.Text(to_date))
  }
  if meal_type != "" && meal_type != "all" {
    clauses.push("s.meal_type = ?")
    vals.push(@sqlite3.Text(meal_type))
  }
  let where_sql = clauses.join(" AND ")
  let stmt = prepare_stmt(
    self.conn,
    "SELECT s.id,s.site_id,COALESCE(st.name,''),s.service_date,s.meal_type,s.title,s.cutoff_at,s.pickup_start,s.pickup_end,s.cross_day,s.status,s.halted_reason,s.locked_at,s.version,s.created_at,s.updated_at FROM meal_slots s LEFT JOIN sites st ON st.id = s.site_id WHERE \{where_sql} ORDER BY s.service_date ASC, CASE s.meal_type WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 WHEN 'dinner' THEN 3 ELSE 4 END ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, vals)
  let raw_slots : Array[MealSlotRecord] = []
  while step_stmt(stmt) {
    raw_slots.push({
      id: col_str(stmt, 0),
      site_id: col_str(stmt, 1),
      site_name: col_str(stmt, 2),
      service_date: col_str(stmt, 3),
      meal_type: col_str(stmt, 4),
      title: col_str(stmt, 5),
      cutoff_at: col_int64(stmt, 6),
      pickup_start: col_str(stmt, 7),
      pickup_end: col_str(stmt, 8),
      cross_day: col_int(stmt, 9) != 0,
      status: col_str(stmt, 10),
      halted_reason: col_str(stmt, 11),
      locked_at: col_int64(stmt, 12),
      version: col_int(stmt, 13),
      created_at: col_int64(stmt, 14),
      updated_at: col_int64(stmt, 15),
      items: [],
    })
  }
  let out : Array[MealSlotRecord] = []
  for s in raw_slots {
    out.push({ ..s, items: self.list_menu_items_for_slot(s.id) })
  }
  out
}

///|
pub fn Store::save_meal_slot(
  self : Store,
  id : String,
  site_id : String,
  service_date : String,
  meal_type : String,
  title : String,
  cutoff_at : Int64,
  pickup_start : String,
  pickup_end : String,
  cross_day : Bool,
  now_ms : Int64,
) -> MealSlotRecord raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT INTO meal_slots(id,site_id,service_date,meal_type,title,cutoff_at,pickup_start,pickup_end,cross_day,status,halted_reason,locked_at,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'open','',0,1,?,?) ON CONFLICT(site_id,service_date,meal_type) DO UPDATE SET title=excluded.title, cutoff_at=excluded.cutoff_at, pickup_start=excluded.pickup_start, pickup_end=excluded.pickup_end, cross_day=excluded.cross_day, updated_at=excluded.updated_at",
    [
      @sqlite3.Text(id),
      @sqlite3.Text(site_id),
      @sqlite3.Text(service_date),
      @sqlite3.Text(meal_type),
      @sqlite3.Text(title),
      @sqlite3.Integer(cutoff_at),
      @sqlite3.Text(pickup_start),
      @sqlite3.Text(pickup_end),
      @sqlite3.Integer(bool_to_i64(cross_day)),
      @sqlite3.Integer(now_ms),
      @sqlite3.Integer(now_ms),
    ],
  )
  // Find actual id in case conflict updated existing row
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM meal_slots WHERE site_id=? AND service_date=? AND meal_type=?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Text(site_id),
    @sqlite3.Text(service_date),
    @sqlite3.Text(meal_type),
  ])
  let actual_id = if step_stmt(stmt) { col_str(stmt, 0) } else { id }
  match self.get_meal_slot(actual_id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("Failed to load saved meal slot")
  }
}

///|
pub fn Store::save_menu_item(
  self : Store,
  id : String,
  slot_id : String,
  vendor_id : String,
  name : String,
  category : String,
  description : String,
  price_cents : Int32,
  image_url : String,
  allergens_json : String,
  options_json : String,
  stock_limit : Int32,
  shared_quota_group : String,
  shared_quota_limit : Int32,
  substitute_item_id : String,
  sold_out_status : String,
  sort_order : Int32,
  now_ms : Int64,
) -> MenuItemRecord raise @plugin_kit.ApiFail {
  if price_cents < 0 {
    raise @plugin_kit.BadRequest("INVALID_PRICE", "餐品价格不能为负")
  }
  if stock_limit < 0 {
    raise @plugin_kit.BadRequest("INVALID_STOCK", "限购数量不能为负")
  }
  run_stmt(
    self.conn,
    "INSERT INTO menu_items(id,slot_id,vendor_id,name,category,description,price_cents,image_url,allergens_json,options_json,stock_limit,reserved_qty,shared_quota_group,shared_quota_limit,substitute_item_id,sold_out_status,active,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,1,?,?,?) ON CONFLICT(id) DO UPDATE SET vendor_id=excluded.vendor_id, name=excluded.name, category=excluded.category, description=excluded.description, price_cents=excluded.price_cents, image_url=excluded.image_url, allergens_json=excluded.allergens_json, options_json=excluded.options_json, stock_limit=excluded.stock_limit, shared_quota_group=excluded.shared_quota_group, shared_quota_limit=excluded.shared_quota_limit, substitute_item_id=excluded.substitute_item_id, sold_out_status=excluded.sold_out_status, sort_order=excluded.sort_order, updated_at=excluded.updated_at",
    [
      @sqlite3.Text(id),
      @sqlite3.Text(slot_id),
      @sqlite3.Text(vendor_id),
      @sqlite3.Text(name),
      @sqlite3.Text(category),
      @sqlite3.Text(description),
      @sqlite3.Integer(price_cents.to_int64()),
      @sqlite3.Text(image_url),
      @sqlite3.Text(allergens_json),
      @sqlite3.Text(options_json),
      @sqlite3.Integer(stock_limit.to_int64()),
      @sqlite3.Text(shared_quota_group),
      @sqlite3.Integer(shared_quota_limit.to_int64()),
      @sqlite3.Text(substitute_item_id),
      @sqlite3.Text(sold_out_status),
      @sqlite3.Integer(sort_order.to_int64()),
      @sqlite3.Integer(now_ms),
      @sqlite3.Integer(now_ms),
    ],
  )
  // If marked substituted and substitute_item_id set, mark existing active portions as needing user consent!
  if sold_out_status == "substituted" && substitute_item_id != "" {
    run_stmt(
      self.conn,
      "UPDATE portions SET substitute_consent = 'pending', updated_at = ? WHERE menu_item_id = ? AND status IN ('ordered','locked')",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(id)],
    )
  }
  let items = self.list_menu_items_for_slot(slot_id)
  for it in items {
    if it.id == id {
      return it
    }
  }
  raise @plugin_kit.NotFound("餐品不存在")
}

///|
pub fn Store::delete_menu_item(
  self : Store,
  id : String,
  now_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "UPDATE menu_items SET active = 0, updated_at = ? WHERE id = ?",
    [@sqlite3.Integer(now_ms), @sqlite3.Text(id)],
  )
}

///|
pub fn Store::list_subsidy_policies(
  self : Store,
) -> Array[SubsidyPolicyRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,name,scope_type,scope_id,scope_name,period_type,meal_types_json,amount_cents,effective_from,effective_to,active,created_at,updated_at FROM subsidy_policies ORDER BY CASE scope_type WHEN 'user' THEN 1 WHEN 'department' THEN 2 WHEN 'site' THEN 3 ELSE 4 END ASC, created_at DESC",
  )
  defer finalize_stmt(stmt)
  let out : Array[SubsidyPolicyRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      name: col_str(stmt, 1),
      scope_type: col_str(stmt, 2),
      scope_id: col_str(stmt, 3),
      scope_name: col_str(stmt, 4),
      period_type: col_str(stmt, 5),
      meal_types: parse_str_array_json(col_str(stmt, 6)),
      amount_cents: col_int(stmt, 7),
      effective_from: col_str(stmt, 8),
      effective_to: col_str(stmt, 9),
      active: col_int(stmt, 10) != 0,
      created_at: col_int64(stmt, 11),
      updated_at: col_int64(stmt, 12),
    })
  }
  out
}

///|
pub fn Store::save_subsidy_policy(
  self : Store,
  id : String,
  name : String,
  scope_type : String,
  scope_id : String,
  scope_name : String,
  period_type : String,
  meal_types_json : String,
  amount_cents : Int32,
  effective_from : String,
  effective_to : String,
  active : Bool,
  now_ms : Int64,
) -> SubsidyPolicyRecord raise @plugin_kit.ApiFail {
  if amount_cents < 0 {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "餐补额度不能为负")
  }
  run_stmt(
    self.conn,
    "INSERT INTO subsidy_policies(id,name,scope_type,scope_id,scope_name,period_type,meal_types_json,amount_cents,effective_from,effective_to,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, scope_type=excluded.scope_type, scope_id=excluded.scope_id, scope_name=excluded.scope_name, period_type=excluded.period_type, meal_types_json=excluded.meal_types_json, amount_cents=excluded.amount_cents, effective_from=excluded.effective_from, effective_to=excluded.effective_to, active=excluded.active, updated_at=excluded.updated_at",
    [
      @sqlite3.Text(id),
      @sqlite3.Text(name),
      @sqlite3.Text(scope_type),
      @sqlite3.Text(scope_id),
      @sqlite3.Text(scope_name),
      @sqlite3.Text(period_type),
      @sqlite3.Text(meal_types_json),
      @sqlite3.Integer(amount_cents.to_int64()),
      @sqlite3.Text(effective_from),
      @sqlite3.Text(effective_to),
      @sqlite3.Integer(bool_to_i64(active)),
      @sqlite3.Integer(now_ms),
      @sqlite3.Integer(now_ms),
    ],
  )
  {
    id,
    name,
    scope_type,
    scope_id,
    scope_name,
    period_type,
    meal_types: parse_str_array_json(meal_types_json),
    amount_cents,
    effective_from,
    effective_to,
    active,
    created_at: now_ms,
    updated_at: now_ms,
  }
}

///|
pub fn Store::delete_subsidy_policy(
  self : Store,
  id : String,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(self.conn, "DELETE FROM subsidy_policies WHERE id = ?", [
    @sqlite3.Text(id),
  ])
}

///|
pub fn Store::get_reminder_pref(
  self : Store,
  userid : Int32,
) -> ReminderPref raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid,dnd_enabled,dnd_start,dnd_end,notify_open,notify_cutoff,notify_ready,updated_at FROM reminder_prefs WHERE userid = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(userid.to_int64())])
  if step_stmt(stmt) {
    {
      userid: col_int(stmt, 0),
      dnd_enabled: col_int(stmt, 1) != 0,
      dnd_start: col_str(stmt, 2),
      dnd_end: col_str(stmt, 3),
      notify_open: col_int(stmt, 4) != 0,
      notify_cutoff: col_int(stmt, 5) != 0,
      notify_ready: col_int(stmt, 6) != 0,
      updated_at: col_int64(stmt, 7),
    }
  } else {
    {
      userid,
      dnd_enabled: false,
      dnd_start: "21:00",
      dnd_end: "08:30",
      notify_open: true,
      notify_cutoff: true,
      notify_ready: true,
      updated_at: 0L,
    }
  }
}

///|
pub fn Store::save_reminder_pref(
  self : Store,
  pref : ReminderPref,
  now_ms : Int64,
) -> ReminderPref raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT INTO reminder_prefs(userid,dnd_enabled,dnd_start,dnd_end,notify_open,notify_cutoff,notify_ready,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(userid) DO UPDATE SET dnd_enabled=excluded.dnd_enabled, dnd_start=excluded.dnd_start, dnd_end=excluded.dnd_end, notify_open=excluded.notify_open, notify_cutoff=excluded.notify_cutoff, notify_ready=excluded.notify_ready, updated_at=excluded.updated_at",
    [
      @sqlite3.Integer(pref.userid.to_int64()),
      @sqlite3.Integer(bool_to_i64(pref.dnd_enabled)),
      @sqlite3.Text(pref.dnd_start),
      @sqlite3.Text(pref.dnd_end),
      @sqlite3.Integer(bool_to_i64(pref.notify_open)),
      @sqlite3.Integer(bool_to_i64(pref.notify_cutoff)),
      @sqlite3.Integer(bool_to_i64(pref.notify_ready)),
      @sqlite3.Integer(now_ms),
    ],
  )
  { ..pref, updated_at: now_ms }
}
