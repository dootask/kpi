///|
/// Core SQLite operations, state machine transitions, quantity conservation
/// invariants (`ordered = shipped + remaining`, `shipped = ok + ng + short + pending`),
/// idempotent box receiving, drawing change re-confirmation, restricted vendor
/// portal grants (hash-only + uniform 404), closed-order vendor scorecards,
/// attachments with watermark control, CSV UTF-8 BOM safe export, audit & outbox.

///|
fn Store::append_audit(
  self : Store,
  entity_type : String,
  entity_id : String,
  sub_order_id : String,
  action : String,
  actor : AuthUser,
  payload : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events (id, entity_type, entity_id, sub_order_id, action, actor_id, actor_name, actor_role, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, entity_type)
  bind_str(stmt, 3, entity_id)
  bind_str(stmt, 4, sub_order_id)
  bind_str(stmt, 5, action)
  bind_int(stmt, 6, actor.userid)
  bind_str(stmt, 7, actor.nickname)
  bind_str(stmt, 8, actor.primary_role())
  bind_str(stmt, 9, payload.stringify())
  bind_str(stmt, 10, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::enqueue_outbox(
  self : Store,
  topic : String,
  aggregate_id : String,
  payload : Json,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO outbox_events (id, topic, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 0, '', ?, ?)",
  )
  bind_str(stmt, 1, next_id("obx"))
  bind_str(stmt, 2, topic)
  bind_str(stmt, 3, aggregate_id)
  bind_str(stmt, 4, payload.stringify())
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, now)
  step_and_finalize(stmt)
}

///|
pub fn Store::check_idempotency(
  self : Store,
  key : String,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  if key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE idempotency_key = ?",
  )
  bind_str(stmt, 1, key)
  let mut found : (String, Int32, String)? = None
  try {
    if stmt.step() {
      found = Some((col_str(stmt, 0), col_int(stmt, 1), col_str(stmt, 2)))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "idempotency lookup failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => None
    Some((stored_hash, status_code, resp_json)) =>
      if stored_hash == payload_hash {
        Some((status_code, resp_json))
      } else {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_CONFLICT",
          "幂等键已被不同载荷使用，拒绝重复提交",
        )
      }
  }
}

///|
pub fn Store::save_idempotency(
  self : Store,
  key : String,
  http_method : String,
  path : String,
  actor_user_id : Int32,
  payload_hash : String,
  status_code : Int32,
  response_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  if key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (idempotency_key, method, path, actor_user_id, payload_hash, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
  bind_str(stmt, 1, key)
  bind_str(stmt, 2, http_method)
  bind_str(stmt, 3, path)
  bind_int(stmt, 4, actor_user_id)
  bind_str(stmt, 5, payload_hash)
  bind_int(stmt, 6, status_code)
  bind_str(stmt, 7, response_json)
  bind_str(stmt, 8, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
/// Resolve linked vendor_id for a vendor_contact user ID (if configured on vendors.linked_user_ids).
pub fn Store::find_vendor_id_for_user(
  self : Store,
  userid : Int32,
) -> String raise @plugin_kit.ApiFail {
  let target = userid.to_string()
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, linked_user_ids FROM vendors WHERE linked_user_ids != ''",
  )
  let mut matched = ""
  try {
    while stmt.step() {
      let vid = col_str(stmt, 0)
      let raw = col_str(stmt, 1)
      let parts = raw.split(",")
      for p in parts {
        if p.trim().to_owned() == target {
          matched = vid
          break
        }
      }
      if matched != "" {
        break
      }
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("vendor lookup failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  matched
}

///|
fn check_vendor_scope(
  actor : AuthUser,
  target_vendor_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  if actor.is_vendor_only() {
    if actor.scoped_vendor_id == "" || actor.scoped_vendor_id != target_vendor_id {
      raise @plugin_kit.Forbidden("无权访问其他外协厂的数据或附件")
    }
  }
}

///|
pub fn Store::list_vendors(
  self : Store,
  actor : AuthUser,
  status_filter~ : String = "",
) -> Array[VendorRecord] raise @plugin_kit.ApiFail {
  let sql = StringBuilder::new()
  sql.write_string(
    "SELECT id, vendor_code, name, factory_code, factory_name, contact_name, contact_phone, contact_email, linked_user_ids, status, capabilities, rating_grade, notes, created_at, updated_at FROM vendors WHERE 1=1",
  )
  let params : Array[String] = []
  if actor.is_vendor_only() {
    sql.write_string(" AND id = ?")
    params.push(actor.scoped_vendor_id)
  }
  if status_filter != "" && status_filter != "all" {
    sql.write_string(" AND status = ?")
    params.push(status_filter)
  }
  sql.write_string(" ORDER BY vendor_code ASC")
  let stmt = prepare_stmt(self.conn, sql.to_string())
  for i = 0; i < params.length(); i = i + 1 {
    bind_str(stmt, i + 1, params[i])
  }
  let out : Array[VendorRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        vendor_code: col_str(stmt, 1),
        name: col_str(stmt, 2),
        factory_code: col_str(stmt, 3),
        factory_name: col_str(stmt, 4),
        contact_name: col_str(stmt, 5),
        contact_phone: col_str(stmt, 6),
        contact_email: col_str(stmt, 7),
        linked_user_ids: col_str(stmt, 8),
        status: col_str(stmt, 9),
        capabilities: col_str(stmt, 10),
        rating_grade: col_str(stmt, 11),
        notes: col_str(stmt, 12),
        created_at: col_str(stmt, 13),
        updated_at: col_str(stmt, 14),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list vendors failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::create_vendor(
  self : Store,
  actor : AuthUser,
  vendor_code : String,
  name : String,
  factory_code : String,
  factory_name : String,
  contact_name : String,
  contact_phone : String,
  contact_email : String,
  linked_user_ids : String,
  capabilities : String,
  notes : String,
) -> VendorRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_orders() {
    raise @plugin_kit.Forbidden("仅管理员或计划员可新增合格外协厂")
  }
  if vendor_code == "" || name == "" {
    raise @plugin_kit.BadRequest("INVALID_VENDOR", "外协厂编码与名称不能为空")
  }
  let now = @plugin_kit.now_iso()
  let id = next_id("vnd")
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO vendors (id, vendor_code, name, factory_code, factory_name, contact_name, contact_phone, contact_email, linked_user_ids, status, capabilities, rating_grade, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'qualified', ?, 'B', ?, ?, ?)",
    )
    bind_str(stmt, 1, id)
    bind_str(stmt, 2, vendor_code)
    bind_str(stmt, 3, name)
    bind_str(stmt, 4, factory_code)
    bind_str(stmt, 5, factory_name)
    bind_str(stmt, 6, contact_name)
    bind_str(stmt, 7, contact_phone)
    bind_str(stmt, 8, contact_email)
    bind_str(stmt, 9, linked_user_ids)
    bind_str(stmt, 10, capabilities)
    bind_str(stmt, 11, notes)
    bind_str(stmt, 12, now)
    bind_str(stmt, 13, now)
    step_and_finalize(stmt)

    let p : Map[String, Json] = Map([])
    p["vendorCode"] = Json::string(vendor_code)
    p["name"] = Json::string(name)
    self.append_audit("vendor", id, "", "vendor.created", actor, Json::object(p))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  {
    id,
    vendor_code,
    name,
    factory_code,
    factory_name,
    contact_name,
    contact_phone,
    contact_email,
    linked_user_ids,
    status: "qualified",
    capabilities,
    rating_grade: "B",
    notes,
    created_at: now,
    updated_at: now,
  }
}

///|
fn read_sub_order_row(stmt : @sqlite3.Statement) -> SubOrderRecord {
  {
    id: col_str(stmt, 0),
    order_no: col_str(stmt, 1),
    scope: col_str(stmt, 2),
    vendor_id: col_str(stmt, 3),
    vendor_name: col_str(stmt, 4),
    vendor_code: col_str(stmt, 5),
    factory_id: col_str(stmt, 6),
    factory_name: col_str(stmt, 7),
    title: col_str(stmt, 8),
    process_type: col_str(stmt, 9),
    drawing_code: col_str(stmt, 10),
    drawing_version: col_str(stmt, 11),
    watermark_enabled: col_bool(stmt, 12),
    quality_threshold: col_str(stmt, 13),
    packaging_spec: col_str(stmt, 14),
    promised_date: col_str(stmt, 15),
    due_date: col_str(stmt, 16),
    status: col_str(stmt, 17),
    hold_reason: col_str(stmt, 18),
    cancel_reason: col_str(stmt, 19),
    version: col_int(stmt, 20),
    frozen_version_no: col_int(stmt, 21),
    pending_reconfirm: col_bool(stmt, 22),
    vendor_confirmed_qty: col_i64(stmt, 23),
    vendor_promised_date: col_str(stmt, 24),
    vendor_price_note: col_str(stmt, 25),
    vendor_process_commitment: col_str(stmt, 26),
    vendor_confirmed_at: col_str(stmt, 27),
    first_response_hours: col_dbl(stmt, 28),
    ordered_total: col_i64(stmt, 29),
    shipped_total: col_i64(stmt, 30),
    remaining_total: col_i64(stmt, 31),
    received_ok_total: col_i64(stmt, 32),
    received_ng_total: col_i64(stmt, 33),
    short_total: col_i64(stmt, 34),
    pending_total: col_i64(stmt, 35),
    created_by: col_int(stmt, 36),
    created_at: col_str(stmt, 37),
    updated_at: col_str(stmt, 38),
    closed_at: col_str(stmt, 39),
  }
}

///|
const SUB_ORDER_SELECT_SQL : String =
  #|SELECT o.id, o.order_no, o.scope, o.vendor_id, v.name, v.vendor_code,
  #|       o.factory_id, o.factory_name, o.title, o.process_type,
  #|       o.drawing_code, o.drawing_version, o.watermark_enabled,
  #|       o.quality_threshold, o.packaging_spec, o.promised_date, o.due_date,
  #|       o.status, o.hold_reason, o.cancel_reason, o.version, o.frozen_version_no,
  #|       o.pending_reconfirm, o.vendor_confirmed_qty, o.vendor_promised_date,
  #|       o.vendor_price_note, o.vendor_process_commitment, o.vendor_confirmed_at,
  #|       o.first_response_hours,
  #|       COALESCE((SELECT SUM(l.ordered_qty) FROM sub_order_lines l WHERE l.sub_order_id = o.id), 0),
  #|       COALESCE((SELECT SUM(l.shipped_qty) FROM sub_order_lines l WHERE l.sub_order_id = o.id), 0),
  #|       COALESCE((SELECT SUM(l.remaining_qty) FROM sub_order_lines l WHERE l.sub_order_id = o.id), 0),
  #|       COALESCE((SELECT SUM(l.received_ok) FROM sub_order_lines l WHERE l.sub_order_id = o.id), 0),
  #|       COALESCE((SELECT SUM(l.received_ng) FROM sub_order_lines l WHERE l.sub_order_id = o.id), 0),
  #|       COALESCE((SELECT SUM(l.short_qty) FROM sub_order_lines l WHERE l.sub_order_id = o.id), 0),
  #|       COALESCE((SELECT SUM(l.pending_qty) FROM sub_order_lines l WHERE l.sub_order_id = o.id), 0),
  #|       o.created_by, o.created_at, o.updated_at, o.closed_at
  #|FROM sub_orders o
  #|JOIN vendors v ON v.id = o.vendor_id

///|
pub fn Store::list_sub_orders(
  self : Store,
  actor : AuthUser,
  order_no~ : String = "",
  lot_no~ : String = "",
  status~ : String = "",
  vendor_id~ : String = "",
  include_closed~ : Bool = true,
  page~ : Int32 = 1,
  page_size~ : Int32 = 50,
) -> (Array[SubOrderRecord], Int32) raise @plugin_kit.ApiFail {
  let wh = StringBuilder::new()
  wh.write_string(" WHERE 1=1")
  let params : Array[String] = []
  if actor.is_vendor_only() {
    wh.write_string(" AND o.vendor_id = ?")
    params.push(actor.scoped_vendor_id)
  } else if vendor_id != "" && vendor_id != "all" {
    wh.write_string(" AND o.vendor_id = ?")
    params.push(vendor_id)
  }
  if order_no != "" {
    wh.write_string(" AND (o.order_no LIKE ? OR o.title LIKE ? OR o.drawing_code LIKE ?)")
    let pat = "%\{order_no}%"
    params.push(pat)
    params.push(pat)
    params.push(pat)
  }
  if lot_no != "" {
    wh.write_string(
      " AND EXISTS (SELECT 1 FROM shipments s WHERE s.sub_order_id = o.id AND (s.lot_no LIKE ? OR s.box_no LIKE ?))",
    )
    let pat = "%\{lot_no}%"
    params.push(pat)
    params.push(pat)
  }
  if status != "" && status != "all" {
    if status == "active" {
      wh.write_string(" AND o.status NOT IN ('closed', 'cancelled')")
    } else {
      wh.write_string(" AND o.status = ?")
      params.push(status)
    }
  } else if !include_closed {
    wh.write_string(" AND o.status != 'closed'")
  }

  let where_sql = wh.to_string()
  let cnt_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM sub_orders o\{where_sql}",
  )
  for i = 0; i < params.length(); i = i + 1 {
    bind_str(cnt_stmt, i + 1, params[i])
  }
  let mut total = 0
  try {
    if cnt_stmt.step() {
      total = col_int(cnt_stmt, 0)
    }
  } catch {
    e => {
      cnt_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("count sub_orders failed: \{@debug.to_string(e)}")
    }
  }
  cnt_stmt.finalize() catch { _ => () }

  let safe_ps = if page_size < 1 { 20 } else if page_size > 200 { 200 } else { page_size }
  let safe_pg = if page < 1 { 1 } else { page }
  let offset = (safe_pg - 1) * safe_ps

  let q_sql = "\{SUB_ORDER_SELECT_SQL}\{where_sql} ORDER BY CASE WHEN o.status IN ('closed','cancelled') THEN 1 ELSE 0 END, o.updated_at DESC LIMIT \{safe_ps} OFFSET \{offset}"
  let stmt = prepare_stmt(self.conn, q_sql)
  for i = 0; i < params.length(); i = i + 1 {
    bind_str(stmt, i + 1, params[i])
  }
  let items : Array[SubOrderRecord] = []
  try {
    while stmt.step() {
      items.push(read_sub_order_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list sub_orders failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  (items, total)
}

///|
pub fn Store::get_sub_order_raw(
  self : Store,
  id_or_no : String,
) -> SubOrderRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "\{SUB_ORDER_SELECT_SQL} WHERE o.id = ? OR o.order_no = ? LIMIT 1",
  )
  bind_str(stmt, 1, id_or_no)
  bind_str(stmt, 2, id_or_no)
  let mut found : SubOrderRecord? = None
  try {
    if stmt.step() {
      found = Some(read_sub_order_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("get sub_order failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  match found {
    Some(r) => r
    None => raise @plugin_kit.NotFound("未找到指定的外协任务")
  }
}

///|
pub fn Store::get_sub_order_lines(
  self : Store,
  sub_order_id : String,
) -> Array[SubOrderLine] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, sub_order_id, line_no, part_code, part_name, spec, uom_code, qty_precision, ordered_qty, shipped_qty, remaining_qty, received_ok, received_ng, short_qty, pending_qty, drawing_version, requires_reconfirm, notes FROM sub_order_lines WHERE sub_order_id = ? ORDER BY line_no ASC",
  )
  bind_str(stmt, 1, sub_order_id)
  let out : Array[SubOrderLine] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        sub_order_id: col_str(stmt, 1),
        line_no: col_int(stmt, 2),
        part_code: col_str(stmt, 3),
        part_name: col_str(stmt, 4),
        spec: col_str(stmt, 5),
        uom_code: col_str(stmt, 6),
        qty_precision: col_int(stmt, 7),
        ordered_qty: col_i64(stmt, 8),
        shipped_qty: col_i64(stmt, 9),
        remaining_qty: col_i64(stmt, 10),
        received_ok: col_i64(stmt, 11),
        received_ng: col_i64(stmt, 12),
        short_qty: col_i64(stmt, 13),
        pending_qty: col_i64(stmt, 14),
        drawing_version: col_str(stmt, 15),
        requires_reconfirm: col_bool(stmt, 16),
        notes: col_str(stmt, 17),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list lines failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_vendor_revisions(
  self : Store,
  sub_order_id : String,
) -> Array[VendorRevisionRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id, r.sub_order_id, r.vendor_id, v.name, r.revision_no, r.offered_qty, r.promised_date, r.price_note, r.process_commitment, r.drawing_version, r.status, r.submitted_by, r.created_at FROM vendor_revisions r JOIN vendors v ON v.id = r.vendor_id WHERE r.sub_order_id = ? ORDER BY r.revision_no DESC",
  )
  bind_str(stmt, 1, sub_order_id)
  let out : Array[VendorRevisionRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        sub_order_id: col_str(stmt, 1),
        vendor_id: col_str(stmt, 2),
        vendor_name: col_str(stmt, 3),
        revision_no: col_int(stmt, 4),
        offered_qty: col_i64(stmt, 5),
        promised_date: col_str(stmt, 6),
        price_note: col_str(stmt, 7),
        process_commitment: col_str(stmt, 8),
        drawing_version: col_str(stmt, 9),
        status: col_str(stmt, 10),
        submitted_by: col_str(stmt, 11),
        created_at: col_str(stmt, 12),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list vendor_revisions failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_shipments(
  self : Store,
  actor : AuthUser,
  sub_order_id~ : String = "",
  lot_no~ : String = "",
  status~ : String = "",
) -> Array[ShipmentRecord] raise @plugin_kit.ApiFail {
  let sql = StringBuilder::new()
  sql.write_string(
    "SELECT s.id, s.shipment_no, s.sub_order_id, o.order_no, s.vendor_id, v.name, sl.sub_order_line_id, l.part_code, l.part_name, s.box_no, s.lot_no, s.prod_date, s.tracking_no, s.carrier, s.status, sl.shipped_qty, sl.received_ok, sl.received_ng, sl.short_qty, sl.pending_qty, sl.over_qty, s.dispatched_at, s.created_by, s.created_at, s.updated_at FROM shipments s JOIN sub_orders o ON o.id = s.sub_order_id JOIN vendors v ON v.id = s.vendor_id JOIN shipment_lines sl ON sl.shipment_id = s.id JOIN sub_order_lines l ON l.id = sl.sub_order_line_id WHERE 1=1",
  )
  let params : Array[String] = []
  if actor.is_vendor_only() {
    sql.write_string(" AND s.vendor_id = ?")
    params.push(actor.scoped_vendor_id)
  }
  if sub_order_id != "" {
    sql.write_string(" AND s.sub_order_id = ?")
    params.push(sub_order_id)
  }
  if lot_no != "" {
    sql.write_string(" AND (s.lot_no LIKE ? OR s.box_no LIKE ? OR o.order_no LIKE ?)")
    let p = "%\{lot_no}%"
    params.push(p)
    params.push(p)
    params.push(p)
  }
  if status != "" && status != "all" {
    sql.write_string(" AND s.status = ?")
    params.push(status)
  }
  sql.write_string(" ORDER BY s.created_at DESC")
  let stmt = prepare_stmt(self.conn, sql.to_string())
  for i = 0; i < params.length(); i = i + 1 {
    bind_str(stmt, i + 1, params[i])
  }
  let out : Array[ShipmentRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        shipment_no: col_str(stmt, 1),
        sub_order_id: col_str(stmt, 2),
        order_no: col_str(stmt, 3),
        vendor_id: col_str(stmt, 4),
        vendor_name: col_str(stmt, 5),
        sub_order_line_id: col_str(stmt, 6),
        part_code: col_str(stmt, 7),
        part_name: col_str(stmt, 8),
        box_no: col_str(stmt, 9),
        lot_no: col_str(stmt, 10),
        prod_date: col_str(stmt, 11),
        tracking_no: col_str(stmt, 12),
        carrier: col_str(stmt, 13),
        status: col_str(stmt, 14),
        shipped_qty: col_i64(stmt, 15),
        received_ok: col_i64(stmt, 16),
        received_ng: col_i64(stmt, 17),
        short_qty: col_i64(stmt, 18),
        pending_qty: col_i64(stmt, 19),
        over_qty: col_i64(stmt, 20),
        dispatched_at: col_str(stmt, 21),
        created_by: col_int(stmt, 22),
        created_at: col_str(stmt, 23),
        updated_at: col_str(stmt, 24),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list shipments failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_receipts(
  self : Store,
  actor : AuthUser,
  sub_order_id~ : String = "",
  status~ : String = "",
) -> Array[ReceiptRecord] raise @plugin_kit.ApiFail {
  let sql = StringBuilder::new()
  sql.write_string(
    "SELECT r.id, r.receipt_no, r.sub_order_id, o.order_no, o.vendor_id, v.name, r.shipment_id, s.shipment_no, r.sub_order_line_id, r.box_no, r.lot_no, r.shipped_qty, r.received_ok, r.received_ng, r.short_qty, r.over_qty, r.has_exception, r.exception_type, r.exception_note, r.status, r.received_by, r.received_by_name, r.received_at, r.created_at FROM receipts r JOIN sub_orders o ON o.id = r.sub_order_id JOIN vendors v ON v.id = o.vendor_id JOIN shipments s ON s.id = r.shipment_id WHERE 1=1",
  )
  let params : Array[String] = []
  if actor.is_vendor_only() {
    sql.write_string(" AND o.vendor_id = ?")
    params.push(actor.scoped_vendor_id)
  }
  if sub_order_id != "" {
    sql.write_string(" AND r.sub_order_id = ?")
    params.push(sub_order_id)
  }
  if status != "" && status != "all" {
    sql.write_string(" AND r.status = ?")
    params.push(status)
  }
  sql.write_string(" ORDER BY r.received_at DESC")
  let stmt = prepare_stmt(self.conn, sql.to_string())
  for i = 0; i < params.length(); i = i + 1 {
    bind_str(stmt, i + 1, params[i])
  }
  let out : Array[ReceiptRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        receipt_no: col_str(stmt, 1),
        sub_order_id: col_str(stmt, 2),
        order_no: col_str(stmt, 3),
        vendor_id: col_str(stmt, 4),
        vendor_name: col_str(stmt, 5),
        shipment_id: col_str(stmt, 6),
        shipment_no: col_str(stmt, 7),
        sub_order_line_id: col_str(stmt, 8),
        box_no: col_str(stmt, 9),
        lot_no: col_str(stmt, 10),
        shipped_qty: col_i64(stmt, 11),
        received_ok: col_i64(stmt, 12),
        received_ng: col_i64(stmt, 13),
        short_qty: col_i64(stmt, 14),
        over_qty: col_i64(stmt, 15),
        has_exception: col_bool(stmt, 16),
        exception_type: col_str(stmt, 17),
        exception_note: col_str(stmt, 18),
        status: col_str(stmt, 19),
        received_by: col_int(stmt, 20),
        received_by_name: col_str(stmt, 21),
        received_at: col_str(stmt, 22),
        created_at: col_str(stmt, 23),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list receipts failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_quality_feedback(
  self : Store,
  actor : AuthUser,
  sub_order_id~ : String = "",
  status~ : String = "",
) -> Array[QualityFeedbackRecord] raise @plugin_kit.ApiFail {
  let sql = StringBuilder::new()
  sql.write_string(
    "SELECT q.id, q.feedback_no, q.sub_order_id, o.order_no, q.vendor_id, v.name, q.receipt_id, q.box_no, q.lot_no, q.defect_qty, q.defect_desc, q.severity, q.disposition, q.rectification_due_date, q.vendor_response, q.status, q.created_by, q.created_at, q.updated_at FROM quality_feedback q JOIN sub_orders o ON o.id = q.sub_order_id JOIN vendors v ON v.id = q.vendor_id WHERE 1=1",
  )
  let params : Array[String] = []
  if actor.is_vendor_only() {
    sql.write_string(" AND q.vendor_id = ?")
    params.push(actor.scoped_vendor_id)
  }
  if sub_order_id != "" {
    sql.write_string(" AND q.sub_order_id = ?")
    params.push(sub_order_id)
  }
  if status != "" && status != "all" {
    sql.write_string(" AND q.status = ?")
    params.push(status)
  }
  sql.write_string(" ORDER BY q.created_at DESC")
  let stmt = prepare_stmt(self.conn, sql.to_string())
  for i = 0; i < params.length(); i = i + 1 {
    bind_str(stmt, i + 1, params[i])
  }
  let out : Array[QualityFeedbackRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        feedback_no: col_str(stmt, 1),
        sub_order_id: col_str(stmt, 2),
        order_no: col_str(stmt, 3),
        vendor_id: col_str(stmt, 4),
        vendor_name: col_str(stmt, 5),
        receipt_id: col_str(stmt, 6),
        box_no: col_str(stmt, 7),
        lot_no: col_str(stmt, 8),
        defect_qty: col_i64(stmt, 9),
        defect_desc: col_str(stmt, 10),
        severity: col_str(stmt, 11),
        disposition: col_str(stmt, 12),
        rectification_due_date: col_str(stmt, 13),
        vendor_response: col_str(stmt, 14),
        status: col_str(stmt, 15),
        created_by: col_int(stmt, 16),
        created_at: col_str(stmt, 17),
        updated_at: col_str(stmt, 18),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list quality_feedback failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_change_requests(
  self : Store,
  sub_order_id : String,
) -> Array[ChangeRequestRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT c.id, c.cr_no, c.sub_order_id, o.order_no, c.vendor_id, c.change_type, c.old_drawing_version, c.new_drawing_version, c.affected_line_ids_json, c.summary, c.reason, c.status, c.requested_by, c.requested_by_name, c.reconfirmed_by, c.reconfirmed_at, c.created_at, c.updated_at FROM change_requests c JOIN sub_orders o ON o.id = c.sub_order_id WHERE c.sub_order_id = ? ORDER BY c.created_at DESC",
  )
  bind_str(stmt, 1, sub_order_id)
  let out : Array[ChangeRequestRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        cr_no: col_str(stmt, 1),
        sub_order_id: col_str(stmt, 2),
        order_no: col_str(stmt, 3),
        vendor_id: col_str(stmt, 4),
        change_type: col_str(stmt, 5),
        old_drawing_version: col_str(stmt, 6),
        new_drawing_version: col_str(stmt, 7),
        affected_line_ids_json: col_str(stmt, 8),
        summary: col_str(stmt, 9),
        reason: col_str(stmt, 10),
        status: col_str(stmt, 11),
        requested_by: col_int(stmt, 12),
        requested_by_name: col_str(stmt, 13),
        reconfirmed_by: col_str(stmt, 14),
        reconfirmed_at: col_str(stmt, 15),
        created_at: col_str(stmt, 16),
        updated_at: col_str(stmt, 17),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list change_requests failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_attachments(
  self : Store,
  sub_order_id : String,
) -> Array[AttachmentRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, sub_order_id, vendor_id, drawing_version, filename, stored_path, mime_type, size_bytes, sha256_hex, watermark_required, watermark_text, uploaded_by, created_at FROM attachments WHERE sub_order_id = ? ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, sub_order_id)
  let out : Array[AttachmentRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        entity_type: col_str(stmt, 1),
        entity_id: col_str(stmt, 2),
        sub_order_id: col_str(stmt, 3),
        vendor_id: col_str(stmt, 4),
        drawing_version: col_str(stmt, 5),
        filename: col_str(stmt, 6),
        stored_path: col_str(stmt, 7),
        mime_type: col_str(stmt, 8),
        size_bytes: col_int(stmt, 9),
        sha256_hex: col_str(stmt, 10),
        watermark_required: col_bool(stmt, 11),
        watermark_text: col_str(stmt, 12),
        uploaded_by: col_int(stmt, 13),
        created_at: col_str(stmt, 14),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "list attachments failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_audit_events(
  self : Store,
  sub_order_id : String,
) -> Array[AuditEventRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, sub_order_id, action, actor_id, actor_name, actor_role, payload_json, created_at FROM audit_events WHERE sub_order_id = ? ORDER BY created_at DESC LIMIT 100",
  )
  bind_str(stmt, 1, sub_order_id)
  let out : Array[AuditEventRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        entity_type: col_str(stmt, 1),
        entity_id: col_str(stmt, 2),
        sub_order_id: col_str(stmt, 3),
        action: col_str(stmt, 4),
        actor_id: col_int(stmt, 5),
        actor_name: col_str(stmt, 6),
        actor_role: col_str(stmt, 7),
        payload_json: col_str(stmt, 8),
        created_at: col_str(stmt, 9),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list audit failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_sub_order_detail(
  self : Store,
  actor : AuthUser,
  id_or_no : String,
) -> Json raise @plugin_kit.ApiFail {
  let order = self.get_sub_order_raw(id_or_no)
  check_vendor_scope(actor, order.vendor_id)
  let lines = self.get_sub_order_lines(order.id)
  let revisions = self.list_vendor_revisions(order.id)
  let shipments = self.list_shipments(actor, sub_order_id=order.id)
  let receipts = self.list_receipts(actor, sub_order_id=order.id)
  let feedback = self.list_quality_feedback(actor, sub_order_id=order.id)
  let crs = self.list_change_requests(order.id)
  let attachments = self.list_attachments(order.id)
  let grants = if actor.is_internal() {
    self.list_share_grants(actor, sub_order_id=order.id)
  } else {
    []
  }
  let audits = self.list_audit_events(order.id)
  let show_price = actor.can_view_internal_quotes()

  let obj : Map[String, Json] = Map([])
  obj["order"] = order.to_json(include_price_note=show_price)
  obj["lines"] = Json::array(lines.map(fn(x) { x.to_json() }))
  obj["vendorRevisions"] = Json::array(
    revisions.map(fn(x) { x.to_json(include_price_note=show_price) }),
  )
  obj["shipments"] = Json::array(shipments.map(fn(x) { x.to_json() }))
  obj["receipts"] = Json::array(receipts.map(fn(x) { x.to_json() }))
  obj["qualityFeedback"] = Json::array(feedback.map(fn(x) { x.to_json() }))
  obj["changeRequests"] = Json::array(crs.map(fn(x) { x.to_json() }))
  obj["attachments"] = Json::array(attachments.map(fn(x) { x.to_json() }))
  obj["shareGrants"] = Json::array(grants.map(fn(x) { x.to_json() }))
  obj["auditEvents"] = Json::array(audits.map(fn(x) { x.to_json() }))
  Json::object(obj)
}

///|
pub fn Store::create_sub_order(
  self : Store,
  actor : AuthUser,
  input : CreateSubOrderInput,
) -> SubOrderRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_orders() {
    raise @plugin_kit.Forbidden("仅管理员或计划员可创建外协任务")
  }
  if input.vendor_id == "" || input.title == "" {
    raise @plugin_kit.BadRequest("INVALID_ORDER", "外协厂与任务标题不能为空")
  }
  if input.lines.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_LINES", "外协任务至少包含一条物料明细行")
  }
  for l in input.lines {
    if l.part_code == "" || l.part_name == "" || l.ordered_qty <= 0L {
      raise @plugin_kit.BadRequest(
        "INVALID_LINE",
        "明细行料号、品名不能为空且委外数量必须大于 0",
      )
    }
  }
  let now = @plugin_kit.now_iso()
  let oid = next_id("ord")
  let order_no = if input.order_no != "" {
    input.order_no
  } else {
    let dt = @plugin_kit.unix_ms_to_datetime(@plugin_kit.now_ms())
    let yy = (dt.year % 100).to_string().pad_start(2, '0')
    let mm = dt.month.to_string().pad_start(2, '0')
    let dd = dt.day.to_string().pad_start(2, '0')
    let seq = (id_counter.val % 100L).to_string().pad_start(2, '0')
    "SC-\{yy}\{mm}\{dd}-\{seq}"
  }
  let dwg_ver = if input.drawing_version == "" {
    "V1.0"
  } else {
    input.drawing_version
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    // Verify vendor exists and is qualified
    let vstmt = prepare_stmt(
      self.conn,
      "SELECT status FROM vendors WHERE id = ?",
    )
    bind_str(vstmt, 1, input.vendor_id)
    let mut vstatus = ""
    if safe_step(vstmt) {
      vstatus = col_str(vstmt, 0)
    }
    vstmt.finalize() catch { _ => () }
    if vstatus == "" {
      raise @plugin_kit.NotFound("指定的合格外协厂不存在")
    }
    if vstatus != "qualified" {
      raise @plugin_kit.Conflict(
        "VENDOR_NOT_QUALIFIED",
        "外协厂当前非合格状态，无法下发新任务",
      )
    }

    let stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO sub_orders (
        #|  id, order_no, scope, vendor_id, factory_id, factory_name,
        #|  title, process_type, drawing_code, drawing_version, watermark_enabled,
        #|  quality_threshold, packaging_spec, promised_date, due_date,
        #|  status, version, frozen_version_no, pending_reconfirm,
        #|  created_by, created_at, updated_at
        #|) VALUES (?, ?, 'default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 1, 0, 0, ?, ?, ?)
      ),
    )
    bind_str(stmt, 1, oid)
    bind_str(stmt, 2, order_no)
    bind_str(stmt, 3, input.vendor_id)
    bind_str(
      stmt,
      4,
      if input.factory_id == "" { "FAC-SZ-01" } else { input.factory_id },
    )
    bind_str(
      stmt,
      5,
      if input.factory_name == "" { "深圳一厂总装线" } else { input.factory_name },
    )
    bind_str(stmt, 6, input.title)
    bind_str(stmt, 7, input.process_type)
    bind_str(stmt, 8, input.drawing_code)
    bind_str(stmt, 9, dwg_ver)
    bind_bool(stmt, 10, input.watermark_enabled)
    bind_str(stmt, 11, input.quality_threshold)
    bind_str(stmt, 12, input.packaging_spec)
    bind_str(stmt, 13, input.promised_date)
    bind_str(stmt, 14, input.due_date)
    bind_int(stmt, 15, actor.userid)
    bind_str(stmt, 16, now)
    bind_str(stmt, 17, now)
    step_and_finalize(stmt)

    for i = 0; i < input.lines.length(); i = i + 1 {
      let l = input.lines[i]
      let lstmt = prepare_stmt(
        self.conn,
        (
          #|INSERT INTO sub_order_lines (
          #|  id, sub_order_id, line_no, part_code, part_name, spec, uom_code, qty_precision,
          #|  ordered_qty, shipped_qty, remaining_qty, received_ok, received_ng, short_qty, pending_qty,
          #|  drawing_version, requires_reconfirm, notes
          #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0, 0, 0, ?, 0, ?)
        ),
      )
      bind_str(lstmt, 1, next_id("line"))
      bind_str(lstmt, 2, oid)
      bind_int(lstmt, 3, (i + 1) * 10)
      bind_str(lstmt, 4, l.part_code)
      bind_str(lstmt, 5, l.part_name)
      bind_str(lstmt, 6, l.spec)
      bind_str(lstmt, 7, if l.uom_code == "" { "PCS" } else { l.uom_code })
      bind_int(lstmt, 8, l.qty_precision)
      bind_i64(lstmt, 9, l.ordered_qty)
      bind_i64(lstmt, 10, l.ordered_qty)
      bind_str(lstmt, 11, dwg_ver)
      bind_str(lstmt, 12, l.notes)
      step_and_finalize(lstmt)
    }

    let p : Map[String, Json] = Map([])
    p["orderNo"] = Json::string(order_no)
    p["vendorId"] = Json::string(input.vendor_id)
    p["drawingCode"] = Json::string(input.drawing_code)
    p["drawingVersion"] = Json::string(dwg_ver)
    self.append_audit("sub_order", oid, oid, "order.created", actor, Json::object(p))
    self.enqueue_outbox("subcontract.order.created", oid, Json::object(p))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_sub_order_raw(oid)
}

///|
pub fn Store::invite_sub_order(
  self : Store,
  actor : AuthUser,
  order_id : String,
  expected_version : Int32,
  note : String,
) -> SubOrderRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_orders() {
    raise @plugin_kit.Forbidden("仅管理员或计划员可向外协厂发出协同邀约")
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let cur = self.get_sub_order_raw(order_id)
    if expected_version > 0 && cur.version != expected_version {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "任务版本已变化，请刷新后重试")
    }
    if cur.status != "draft" && cur.status != "invited" {
      raise @plugin_kit.Conflict(
        "INVALID_STATE",
        "仅草稿或待确认状态的任务可发送协同邀约",
      )
    }
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE sub_orders SET status = 'invited', version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(stmt, 1, now)
    bind_str(stmt, 2, cur.id)
    step_and_finalize(stmt)

    let p : Map[String, Json] = Map([])
    p["orderNo"] = Json::string(cur.order_no)
    p["note"] = Json::string(note)
    self.append_audit("sub_order", cur.id, cur.id, "order.invited", actor, Json::object(p))
    self.enqueue_outbox("subcontract.order.invited", cur.id, Json::object(p))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_sub_order_raw(order_id)
}

///|
/// Confirm order (invited -> confirmed) OR re-confirm drawing/spec change request
/// (`pending_reconfirm == true`). Freezes snapshot version and records `vendor_revisions`.
pub fn Store::confirm_sub_order(
  self : Store,
  actor : AuthUser,
  order_id : String,
  expected_version : Int32,
  offered_qty : Int64,
  promised_date : String,
  price_note : String,
  process_commitment : String,
  response_hours : Double,
  submitted_by_label~ : String = "",
) -> SubOrderRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let cur = self.get_sub_order_raw(order_id)
    check_vendor_scope(actor, cur.vendor_id)
    if expected_version > 0 && cur.version != expected_version {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "任务版本已变化，请刷新后重试")
    }
    let is_reconfirm = cur.pending_reconfirm
    if !is_reconfirm && cur.status != "invited" && cur.status != "draft" {
      raise @plugin_kit.Conflict(
        "INVALID_STATE",
        "当前状态不支持确认接单（若需变更图纸请发起变更单）",
      )
    }
    let eff_qty = if offered_qty > 0L { offered_qty } else { cur.ordered_total }
    let eff_date = if promised_date != "" { promised_date } else { cur.promised_date }
    let next_status = if is_reconfirm {
      if cur.status == "invited" || cur.status == "draft" {
        "confirmed"
      } else {
        cur.status
      }
    } else {
      "confirmed"
    }
    let next_frozen = cur.frozen_version_no + 1

    // Mark previous vendor revisions superseded
    let sup = prepare_stmt(
      self.conn,
      "UPDATE vendor_revisions SET status = 'superseded' WHERE sub_order_id = ? AND status = 'accepted'",
    )
    bind_str(sup, 1, cur.id)
    step_and_finalize(sup)

    let submitter = if submitted_by_label != "" {
      submitted_by_label
    } else {
      actor.nickname
    }
    let rev_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO vendor_revisions (id, sub_order_id, vendor_id, revision_no, offered_qty, promised_date, price_note, process_commitment, drawing_version, status, submitted_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'accepted', ?, ?)",
    )
    bind_str(rev_stmt, 1, next_id("vrev"))
    bind_str(rev_stmt, 2, cur.id)
    bind_str(rev_stmt, 3, cur.vendor_id)
    bind_int(rev_stmt, 4, next_frozen)
    bind_i64(rev_stmt, 5, eff_qty)
    bind_str(rev_stmt, 6, eff_date)
    bind_str(rev_stmt, 7, price_note)
    bind_str(rev_stmt, 8, process_commitment)
    bind_str(rev_stmt, 9, cur.drawing_version)
    bind_str(rev_stmt, 10, submitter)
    bind_str(rev_stmt, 11, now)
    step_and_finalize(rev_stmt)

    let snap : Map[String, Json] = Map([])
    snap["orderNo"] = Json::string(cur.order_no)
    snap["drawingCode"] = Json::string(cur.drawing_code)
    snap["drawingVersion"] = Json::string(cur.drawing_version)
    snap["orderedQty"] = Json::number(cur.ordered_total.to_double())
    snap["confirmedQty"] = Json::number(eff_qty.to_double())
    snap["promisedDate"] = Json::string(eff_date)
    snap["frozenVersionNo"] = Json::number(next_frozen.to_double())

    let resp_h = if response_hours > 0.0 {
      response_hours
    } else if cur.first_response_hours > 0.0 {
      cur.first_response_hours
    } else {
      2.5
    }

    let up = prepare_stmt(
      self.conn,
      (
        #|UPDATE sub_orders
        #|SET status = ?, version = version + 1, frozen_version_no = ?,
        #|    frozen_snapshot_json = ?, pending_reconfirm = 0,
        #|    vendor_confirmed_qty = ?, vendor_promised_date = ?,
        #|    vendor_price_note = CASE WHEN ? != '' THEN ? ELSE vendor_price_note END,
        #|    vendor_process_commitment = CASE WHEN ? != '' THEN ? ELSE vendor_process_commitment END,
        #|    vendor_confirmed_at = ?, first_response_hours = ?, updated_at = ?
        #|WHERE id = ?
      ),
    )
    bind_str(up, 1, next_status)
    bind_int(up, 2, next_frozen)
    bind_str(up, 3, Json::object(snap).stringify())
    bind_i64(up, 4, eff_qty)
    bind_str(up, 5, eff_date)
    bind_str(up, 6, price_note)
    bind_str(up, 7, price_note)
    bind_str(up, 8, process_commitment)
    bind_str(up, 9, process_commitment)
    bind_str(up, 10, now)
    bind_dbl(up, 11, resp_h)
    bind_str(up, 12, now)
    bind_str(up, 13, cur.id)
    step_and_finalize(up)

    // Clear line reconfirmation flags & resolve open pending_reconfirm change requests
    let lclr = prepare_stmt(
      self.conn,
      "UPDATE sub_order_lines SET requires_reconfirm = 0, drawing_version = ? WHERE sub_order_id = ?",
    )
    bind_str(lclr, 1, cur.drawing_version)
    bind_str(lclr, 2, cur.id)
    step_and_finalize(lclr)

    if is_reconfirm {
      let crc = prepare_stmt(
        self.conn,
        "UPDATE change_requests SET status = 'reconfirmed', reconfirmed_by = ?, reconfirmed_at = ?, updated_at = ? WHERE sub_order_id = ? AND status = 'pending_reconfirm'",
      )
      bind_str(crc, 1, submitter)
      bind_str(crc, 2, now)
      bind_str(crc, 3, now)
      bind_str(crc, 4, cur.id)
      step_and_finalize(crc)
    }

    let action = if is_reconfirm {
      "change_request.reconfirmed"
    } else {
      "order.confirmed"
    }
    self.append_audit("sub_order", cur.id, cur.id, action, actor, Json::object(snap))
    self.enqueue_outbox("subcontract.\{action}", cur.id, Json::object(snap))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_sub_order_raw(order_id)
}

///|
/// Create a drawing/spec change request on an existing order.
/// Enforces invariant: drawing version after confirm CANNOT be silently replaced;
/// sets `pending_reconfirm = 1` on order and `requires_reconfirm = 1` on affected lines.
pub fn Store::create_change_request(
  self : Store,
  actor : AuthUser,
  order_id : String,
  change_type : String,
  new_drawing_version : String,
  summary : String,
  reason : String,
  expected_version : Int32,
) -> ChangeRequestRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_orders() {
    raise @plugin_kit.Forbidden("仅管理员或计划员可发起图纸或规格变更单")
  }
  if summary == "" {
    raise @plugin_kit.BadRequest("EMPTY_SUMMARY", "变更内容摘要不能为空")
  }
  let now = @plugin_kit.now_iso()
  let cr_id = next_id("cr")
  let mut result_cr : ChangeRequestRecord? = None

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let cur = self.get_sub_order_raw(order_id)
    if expected_version > 0 && cur.version != expected_version {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "任务版本已变化，请刷新后重试")
    }
    if cur.status == "closed" || cur.status == "cancelled" {
      raise @plugin_kit.Conflict("ORDER_FINALIZED", "已关闭或已取消的任务不能发起变更单")
    }
    let ctype = if change_type == "" { "drawing_revision" } else { change_type }
    let next_ver = if new_drawing_version != "" {
      new_drawing_version
    } else {
      cur.drawing_version
    }
    if ctype == "drawing_revision" && next_ver == cur.drawing_version {
      raise @plugin_kit.BadRequest(
        "SAME_DRAWING_VERSION",
        "图纸变更必须填写不同于当前版本的新版本号",
      )
    }

    let lines = self.get_sub_order_lines(cur.id)
    let line_ids : Array[Json] = []
    for l in lines {
      line_ids.push(Json::string(l.id))
    }
    let affected_json = Json::array(line_ids).stringify()
    let cr_no = "CR-\{(@plugin_kit.now_ms() % 1000000L).to_string().pad_start(6, '0')}"

    let stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO change_requests (
        #|  id, cr_no, sub_order_id, vendor_id, change_type,
        #|  old_drawing_version, new_drawing_version, affected_line_ids_json,
        #|  summary, reason, status, requested_by, requested_by_name,
        #|  reconfirmed_by, reconfirmed_at, created_at, updated_at
        #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_reconfirm', ?, ?, '', '', ?, ?)
      ),
    )
    bind_str(stmt, 1, cr_id)
    bind_str(stmt, 2, cr_no)
    bind_str(stmt, 3, cur.id)
    bind_str(stmt, 4, cur.vendor_id)
    bind_str(stmt, 5, ctype)
    bind_str(stmt, 6, cur.drawing_version)
    bind_str(stmt, 7, next_ver)
    bind_str(stmt, 8, affected_json)
    bind_str(stmt, 9, summary)
    bind_str(stmt, 10, reason)
    bind_int(stmt, 11, actor.userid)
    bind_str(stmt, 12, actor.nickname)
    bind_str(stmt, 13, now)
    bind_str(stmt, 14, now)
    step_and_finalize(stmt)

    // Update order drawing_version & force pending_reconfirm = 1
    let uo = prepare_stmt(
      self.conn,
      "UPDATE sub_orders SET drawing_version = ?, pending_reconfirm = 1, version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(uo, 1, next_ver)
    bind_str(uo, 2, now)
    bind_str(uo, 3, cur.id)
    step_and_finalize(uo)

    let ul = prepare_stmt(
      self.conn,
      "UPDATE sub_order_lines SET drawing_version = ?, requires_reconfirm = 1 WHERE sub_order_id = ?",
    )
    bind_str(ul, 1, next_ver)
    bind_str(ul, 2, cur.id)
    step_and_finalize(ul)

    let p : Map[String, Json] = Map([])
    p["crNo"] = Json::string(cr_no)
    p["orderNo"] = Json::string(cur.order_no)
    p["oldDrawingVersion"] = Json::string(cur.drawing_version)
    p["newDrawingVersion"] = Json::string(next_ver)
    p["summary"] = Json::string(summary)
    self.append_audit(
      "change_request",
      cr_id,
      cur.id,
      "change_request.created",
      actor,
      Json::object(p),
    )
    self.enqueue_outbox("subcontract.change_request.pending", cur.id, Json::object(p))

    result_cr = Some({
      id: cr_id,
      cr_no,
      sub_order_id: cur.id,
      order_no: cur.order_no,
      vendor_id: cur.vendor_id,
      change_type: ctype,
      old_drawing_version: cur.drawing_version,
      new_drawing_version: next_ver,
      affected_line_ids_json: affected_json,
      summary,
      reason,
      status: "pending_reconfirm",
      requested_by: actor.userid,
      requested_by_name: actor.nickname,
      reconfirmed_by: "",
      reconfirmed_at: "",
      created_at: now,
      updated_at: now,
    })
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  result_cr.unwrap()
}

///|
/// Put order on_hold / resume / cancel (with mandatory reason) / close.
pub fn Store::transition_sub_order(
  self : Store,
  actor : AuthUser,
  order_id : String,
  action : String,
  reason : String,
  expected_version : Int32,
) -> SubOrderRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_orders() {
    raise @plugin_kit.Forbidden("仅管理员或计划员可执行任务状态流转")
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let cur = self.get_sub_order_raw(order_id)
    if expected_version > 0 && cur.version != expected_version {
      raise @plugin_kit.Conflict("VERSION_CONFLICT", "任务版本已变化，请刷新后重试")
    }
    match action {
      "hold" => {
        if reason == "" {
          raise @plugin_kit.BadRequest("REASON_REQUIRED", "挂起任务必须填写异常原因")
        }
        if cur.status == "closed" || cur.status == "cancelled" {
          raise @plugin_kit.Conflict("INVALID_STATE", "已关闭或已取消任务不可挂起")
        }
        let s = prepare_stmt(
          self.conn,
          "UPDATE sub_orders SET status = 'on_hold', hold_reason = ?, version = version + 1, updated_at = ? WHERE id = ?",
        )
        bind_str(s, 1, reason)
        bind_str(s, 2, now)
        bind_str(s, 3, cur.id)
        step_and_finalize(s)
      }
      "resume" => {
        if cur.status != "on_hold" {
          raise @plugin_kit.Conflict("INVALID_STATE", "仅挂起状态的任务可恢复")
        }
        let restored = if cur.received_ok_total + cur.received_ng_total + cur.short_total > 0L {
          if cur.remaining_total == 0L && cur.pending_total == 0L {
            "received"
          } else {
            "partially_received"
          }
        } else if cur.shipped_total > 0L {
          "in_progress"
        } else {
          "confirmed"
        }
        let s = prepare_stmt(
          self.conn,
          "UPDATE sub_orders SET status = ?, hold_reason = '', version = version + 1, updated_at = ? WHERE id = ?",
        )
        bind_str(s, 1, restored)
        bind_str(s, 2, now)
        bind_str(s, 3, cur.id)
        step_and_finalize(s)
      }
      "cancel" => {
        if reason == "" {
          raise @plugin_kit.BadRequest("REASON_REQUIRED", "取消外协任务必须填写取消说明")
        }
        if cur.status == "closed" || cur.status == "cancelled" {
          raise @plugin_kit.Conflict("INVALID_STATE", "任务已处于终态")
        }
        if cur.received_ok_total > 0L {
          raise @plugin_kit.Conflict(
            "HAS_RECEIPTS",
            "已存在合格入库记录的任务不可直接取消，请走异常处理后结单",
          )
        }
        let s = prepare_stmt(
          self.conn,
          "UPDATE sub_orders SET status = 'cancelled', cancel_reason = ?, version = version + 1, updated_at = ? WHERE id = ?",
        )
        bind_str(s, 1, reason)
        bind_str(s, 2, now)
        bind_str(s, 3, cur.id)
        step_and_finalize(s)
      }
      "close" => {
        if cur.pending_reconfirm {
          raise @plugin_kit.Conflict(
            "PENDING_RECONFIRM",
            "存在未确认的图纸变更单，禁止结单",
          )
        }
        if cur.pending_total > 0L {
          raise @plugin_kit.Conflict(
            "PENDING_SHIPMENTS",
            "尚有在途待收货箱件，请完成逐箱核收后再结单",
          )
        }
        if cur.status != "received" && cur.status != "partially_received" {
          raise @plugin_kit.Conflict(
            "INVALID_STATE",
            "仅已完成收货核对的任务允许结单",
          )
        }
        let s = prepare_stmt(
          self.conn,
          "UPDATE sub_orders SET status = 'closed', closed_at = ?, version = version + 1, updated_at = ? WHERE id = ?",
        )
        bind_str(s, 1, now)
        bind_str(s, 2, now)
        bind_str(s, 3, cur.id)
        step_and_finalize(s)
      }
      _ => raise @plugin_kit.BadRequest("UNKNOWN_ACTION", "不支持的状态操作")
    }

    let p : Map[String, Json] = Map([])
    p["action"] = Json::string(action)
    p["reason"] = Json::string(reason)
    self.append_audit("sub_order", cur.id, cur.id, "order.\{action}", actor, Json::object(p))
    self.enqueue_outbox("subcontract.order.\{action}", cur.id, Json::object(p))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.get_sub_order_raw(order_id)
}

///|
/// Create a carton shipment (and optionally dispatch immediately).
/// Enforces:
/// - `pending_reconfirm == false` (blocks shipping until drawing change is reconfirmed)
/// - `shipped_qty <= remaining_qty`
/// - Unique `(sub_order_id, box_no)`
/// - Exact conservation: `ordered_qty = shipped_qty + remaining_qty`, `shipped_qty = ok + ng + short + pending`.
pub fn Store::create_shipment(
  self : Store,
  actor : AuthUser,
  input : CreateShipmentInput,
) -> ShipmentRecord raise @plugin_kit.ApiFail {
  if input.sub_order_id == "" || input.box_no == "" || input.shipped_qty <= 0L {
    raise @plugin_kit.BadRequest(
      "INVALID_SHIPMENT",
      "任务、箱号不能为空且发货数量必须大于 0",
    )
  }
  let now = @plugin_kit.now_iso()
  let sid = next_id("shp")
  let slid = next_id("shpl")
  let shipment_no = "SHP-\{(@plugin_kit.now_ms() % 1000000L).to_string().pad_start(6, '0')}"

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let order = self.get_sub_order_raw(input.sub_order_id)
    check_vendor_scope(actor, order.vendor_id)
    if order.status == "draft" || order.status == "invited" {
      raise @plugin_kit.Conflict("ORDER_NOT_CONFIRMED", "外协任务尚未确认，无法创建发货单")
    }
    if order.status == "on_hold" || order.status == "cancelled" || order.status == "closed" {
      raise @plugin_kit.Conflict("ORDER_LOCKED", "任务当前处于挂起/取消/关闭状态，禁止发货")
    }
    if order.pending_reconfirm {
      raise @plugin_kit.Conflict(
        "PENDING_RECONFIRM",
        "当前任务存在待外协重新确认的图纸变更单，请先确认新版本图纸后再发货",
      )
    }

    let lines = self.get_sub_order_lines(order.id)
    if lines.length() == 0 {
      raise @plugin_kit.BadRequest("NO_LINES", "外协任务无有效明细行")
    }
    let mut target_line = lines[0]
    if input.sub_order_line_id != "" {
      let mut matched = false
      for l in lines {
        if l.id == input.sub_order_line_id {
          target_line = l
          matched = true
          break
        }
      }
      if !matched {
        raise @plugin_kit.NotFound("未找到指定的任务明细行")
      }
    }
    if target_line.requires_reconfirm {
      raise @plugin_kit.Conflict(
        "LINE_RECONFIRM_REQUIRED",
        "该明细行图纸已变更，需外协重新确认后方可发货",
      )
    }
    if input.shipped_qty > target_line.remaining_qty {
      raise @plugin_kit.Conflict(
        "EXCEEDS_REMAINING_QTY",
        "发货数量(\{input.shipped_qty})超出可发余额(\{target_line.remaining_qty})",
      )
    }

    let init_status = if input.auto_dispatch { "dispatched" } else { "draft" }
    let disp_at = if input.auto_dispatch { now } else { "" }

    let s = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO shipments (
        #|  id, shipment_no, sub_order_id, vendor_id, box_no, lot_no, prod_date,
        #|  tracking_no, carrier, status, total_qty, dispatched_at, created_by, created_at, updated_at
        #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ),
    )
    bind_str(s, 1, sid)
    bind_str(s, 2, shipment_no)
    bind_str(s, 3, order.id)
    bind_str(s, 4, order.vendor_id)
    bind_str(s, 5, input.box_no)
    bind_str(s, 6, input.lot_no)
    bind_str(s, 7, input.prod_date)
    bind_str(s, 8, input.tracking_no)
    bind_str(s, 9, input.carrier)
    bind_str(s, 10, init_status)
    bind_i64(s, 11, input.shipped_qty)
    bind_str(s, 12, disp_at)
    bind_int(s, 13, actor.userid)
    bind_str(s, 14, now)
    bind_str(s, 15, now)
    step_and_finalize(s)

    let sl = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO shipment_lines (
        #|  id, shipment_id, sub_order_line_id, box_no, lot_no, shipped_qty,
        #|  received_ok, received_ng, short_qty, pending_qty, over_qty, prod_date, notes
        #|) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 0, ?, '')
      ),
    )
    bind_str(sl, 1, slid)
    bind_str(sl, 2, sid)
    bind_str(sl, 3, target_line.id)
    bind_str(sl, 4, input.box_no)
    bind_str(sl, 5, input.lot_no)
    bind_i64(sl, 6, input.shipped_qty)
    bind_i64(sl, 7, if input.auto_dispatch { input.shipped_qty } else { 0L })
    bind_str(sl, 8, input.prod_date)
    step_and_finalize(sl)

    if input.auto_dispatch {
      // Conservation update: shipped += qty, remaining -= qty, pending += qty
      let ul = prepare_stmt(
        self.conn,
        "UPDATE sub_order_lines SET shipped_qty = shipped_qty + ?, remaining_qty = remaining_qty - ?, pending_qty = pending_qty + ? WHERE id = ?",
      )
      bind_i64(ul, 1, input.shipped_qty)
      bind_i64(ul, 2, input.shipped_qty)
      bind_i64(ul, 3, input.shipped_qty)
      bind_str(ul, 4, target_line.id)
      step_and_finalize(ul)

      let uo = prepare_stmt(
        self.conn,
        "UPDATE sub_orders SET status = CASE WHEN status = 'confirmed' THEN 'in_progress' ELSE status END, version = version + 1, updated_at = ? WHERE id = ?",
      )
      bind_str(uo, 1, now)
      bind_str(uo, 2, order.id)
      step_and_finalize(uo)
    }

    let p : Map[String, Json] = Map([])
    p["shipmentNo"] = Json::string(shipment_no)
    p["boxNo"] = Json::string(input.box_no)
    p["lotNo"] = Json::string(input.lot_no)
    p["shippedQty"] = Json::number(input.shipped_qty.to_double())
    p["autoDispatch"] = Json::boolean(input.auto_dispatch)
    self.append_audit(
      "shipment",
      sid,
      order.id,
      if input.auto_dispatch { "shipment.dispatched" } else { "shipment.created" },
      actor,
      Json::object(p),
    )
    if input.auto_dispatch {
      self.enqueue_outbox("subcontract.shipment.dispatched", sid, Json::object(p))
    }
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let list = self.list_shipments(actor, sub_order_id=input.sub_order_id)
  for item in list {
    if item.id == sid {
      return item
    }
  }
  raise @plugin_kit.Internal("shipment created but not found")
}

///|
pub fn Store::dispatch_shipment(
  self : Store,
  actor : AuthUser,
  shipment_id : String,
  tracking_no : String,
  carrier : String,
) -> ShipmentRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let mut order_id = ""
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let q = prepare_stmt(
      self.conn,
      "SELECT s.sub_order_id, s.vendor_id, s.status, sl.id, sl.sub_order_line_id, sl.shipped_qty, s.box_no FROM shipments s JOIN shipment_lines sl ON sl.shipment_id = s.id WHERE s.id = ? LIMIT 1",
    )
    bind_str(q, 1, shipment_id)
    let mut found = false
    let mut vendor_id = ""
    let mut st = ""
    let mut slid = ""
    let mut line_id = ""
    let mut qty = 0L
    let mut box_no = ""
    if safe_step(q) {
      found = true
      order_id = col_str(q, 0)
      vendor_id = col_str(q, 1)
      st = col_str(q, 2)
      slid = col_str(q, 3)
      line_id = col_str(q, 4)
      qty = col_i64(q, 5)
      box_no = col_str(q, 6)
    }
    q.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("未找到指定的发货箱单")
    }
    check_vendor_scope(actor, vendor_id)
    if st != "draft" {
      raise @plugin_kit.Conflict("ALREADY_DISPATCHED", "该发货箱单已发运，请勿重复发货")
    }
    let order = self.get_sub_order_raw(order_id)
    if order.pending_reconfirm {
      raise @plugin_kit.Conflict(
        "PENDING_RECONFIRM",
        "任务存在待重新确认的图纸变更单，禁止发运",
      )
    }
    let lines = self.get_sub_order_lines(order_id)
    let mut rem = 0L
    for l in lines {
      if l.id == line_id {
        rem = l.remaining_qty
      }
    }
    if qty > rem {
      raise @plugin_kit.Conflict(
        "EXCEEDS_REMAINING_QTY",
        "发货数量(\{qty})超出当前可发余额(\{rem})",
      )
    }

    let us = prepare_stmt(
      self.conn,
      "UPDATE shipments SET status = 'dispatched', tracking_no = CASE WHEN ? != '' THEN ? ELSE tracking_no END, carrier = CASE WHEN ? != '' THEN ? ELSE carrier END, dispatched_at = ?, updated_at = ? WHERE id = ?",
    )
    bind_str(us, 1, tracking_no)
    bind_str(us, 2, tracking_no)
    bind_str(us, 3, carrier)
    bind_str(us, 4, carrier)
    bind_str(us, 5, now)
    bind_str(us, 6, now)
    bind_str(us, 7, shipment_id)
    step_and_finalize(us)

    let usl = prepare_stmt(
      self.conn,
      "UPDATE shipment_lines SET pending_qty = shipped_qty WHERE id = ?",
    )
    bind_str(usl, 1, slid)
    step_and_finalize(usl)

    let ul = prepare_stmt(
      self.conn,
      "UPDATE sub_order_lines SET shipped_qty = shipped_qty + ?, remaining_qty = remaining_qty - ?, pending_qty = pending_qty + ? WHERE id = ?",
    )
    bind_i64(ul, 1, qty)
    bind_i64(ul, 2, qty)
    bind_i64(ul, 3, qty)
    bind_str(ul, 4, line_id)
    step_and_finalize(ul)

    let uo = prepare_stmt(
      self.conn,
      "UPDATE sub_orders SET status = CASE WHEN status = 'confirmed' THEN 'in_progress' ELSE status END, version = version + 1, updated_at = ? WHERE id = ?",
    )
    bind_str(uo, 1, now)
    bind_str(uo, 2, order_id)
    step_and_finalize(uo)

    let p : Map[String, Json] = Map([])
    p["boxNo"] = Json::string(box_no)
    p["shippedQty"] = Json::number(qty.to_double())
    p["trackingNo"] = Json::string(tracking_no)
    self.append_audit("shipment", shipment_id, order_id, "shipment.dispatched", actor, Json::object(p))
    self.enqueue_outbox("subcontract.shipment.dispatched", shipment_id, Json::object(p))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let list = self.list_shipments(actor, sub_order_id=order_id)
  for item in list {
    if item.id == shipment_id {
      return item
    }
  }
  raise @plugin_kit.Internal("shipment dispatched but not found")
}

///|
/// Book a carton receipt (`POST /receipts`).
/// Enforces:
/// 1. Box uniqueness lock in `BEGIN IMMEDIATE` transaction:
///    - If the same `(sub_order_id, box_no)` was already booked with the SAME quantities,
///      returns the original receipt idempotently (no double booking!).
///    - If the same `(sub_order_id, box_no)` was already booked with DIFFERENT quantities,
///      raises `409 Conflict` (`BOX_ALREADY_RECEIVED`).
/// 2. Original `shipped_qty` is NEVER mutated!
/// 3. Over-receipt (`ok + ng > shipped_qty`): tracks `over_qty = (ok + ng) - shipped_qty`,
///    books `booked_ok/booked_ng` capped to `shipped_qty`, automatically sets `exception_type = 'overage'`
///    and `status = 'exception_open'`.
/// 4. Exact quantity conservation invariant:
///    `shipped_qty = received_ok + received_ng + short_qty + pending_qty`
///    `ordered_qty = shipped_qty + remaining_qty`.
pub fn Store::create_receipt(
  self : Store,
  actor : AuthUser,
  input : CreateReceiptInput,
) -> (ReceiptRecord, Bool) raise @plugin_kit.ApiFail {
  if !actor.can_receive() {
    raise @plugin_kit.Forbidden("仅管理员、收货员或计划员可登记收货核验")
  }
  if input.received_ok < 0L || input.received_ng < 0L || input.short_qty < 0L {
    raise @plugin_kit.BadRequest("NEGATIVE_QTY", "合格数、不合格数与短装数不能为负数")
  }
  let now = @plugin_kit.now_iso()
  let mut target_order_id = input.sub_order_id
  let mut replayed_id = ""
  let mut created_id = ""

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    // Locate shipment by shipment_id or (sub_order_id, box_no)
    let find_sql = if input.shipment_id != "" {
      "SELECT s.id, s.sub_order_id, s.box_no, s.lot_no, s.status, sl.id, sl.sub_order_line_id, sl.shipped_qty, sl.pending_qty FROM shipments s JOIN shipment_lines sl ON sl.shipment_id = s.id WHERE s.id = ? LIMIT 1"
    } else {
      "SELECT s.id, s.sub_order_id, s.box_no, s.lot_no, s.status, sl.id, sl.sub_order_line_id, sl.shipped_qty, sl.pending_qty FROM shipments s JOIN shipment_lines sl ON sl.shipment_id = s.id WHERE s.sub_order_id = ? AND s.box_no = ? LIMIT 1"
    }
    let fs = prepare_stmt(self.conn, find_sql)
    if input.shipment_id != "" {
      bind_str(fs, 1, input.shipment_id)
    } else {
      bind_str(fs, 1, input.sub_order_id)
      bind_str(fs, 2, input.box_no)
    }
    let mut found = false
    let mut shp_id = ""
    let mut box_no = ""
    let mut lot_no = ""
    let mut shp_status = ""
    let mut slid = ""
    let mut line_id = ""
    let mut shipped_qty = 0L
    let mut pending_qty = 0L
    if safe_step(fs) {
      found = true
      shp_id = col_str(fs, 0)
      target_order_id = col_str(fs, 1)
      box_no = col_str(fs, 2)
      lot_no = col_str(fs, 3)
      shp_status = col_str(fs, 4)
      slid = col_str(fs, 5)
      line_id = col_str(fs, 6)
      shipped_qty = col_i64(fs, 7)
      pending_qty = col_i64(fs, 8)
    }
    fs.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("未找到对应的已发运箱单，请核对任务与箱号")
    }
    if shp_status == "draft" {
      raise @plugin_kit.Conflict("SHIPMENT_NOT_DISPATCHED", "该箱单尚未发运，无法收货入账")
    }

    // Check existing receipt for (sub_order_id, box_no) -> idempotent return or 409 conflict!
    let ex = prepare_stmt(
      self.conn,
      "SELECT id, received_ok, received_ng, short_qty, over_qty FROM receipts WHERE sub_order_id = ? AND box_no = ? LIMIT 1",
    )
    bind_str(ex, 1, target_order_id)
    bind_str(ex, 2, box_no)
    let mut existing : (String, Int64, Int64, Int64, Int64)? = None
    if safe_step(ex) {
      existing = Some(
        (
          col_str(ex, 0),
          col_i64(ex, 1),
          col_i64(ex, 2),
          col_i64(ex, 3),
          col_i64(ex, 4),
        ),
      )
    }
    ex.finalize() catch { _ => () }

    let raw_counted = input.received_ok + input.received_ng
    let mut over_qty = 0L
    let mut booked_ok = input.received_ok
    let mut booked_ng = input.received_ng
    let mut booked_short = input.short_qty
    let mut exc_type = input.exception_type

    if raw_counted > shipped_qty {
      // Over-receipt: do NOT mutate shipped_qty; record over_qty & open overage exception
      over_qty = raw_counted - shipped_qty
      booked_ok = if input.received_ok > shipped_qty {
        shipped_qty
      } else {
        input.received_ok
      }
      booked_ng = shipped_qty - booked_ok
      booked_short = 0L
      exc_type = "overage"
    } else if raw_counted + booked_short > shipped_qty {
      raise @plugin_kit.BadRequest(
        "QTY_CONSERVATION_VIOLATION",
        "合格数(\{booked_ok}) + 不合格数(\{booked_ng}) + 短装数(\{booked_short}) 超过原箱发货数(\{shipped_qty})",
      )
    } else if raw_counted + booked_short < shipped_qty {
      // Auto-derive shortage when explicitly flagged as shortage, else reject partial mismatch
      if exc_type == "shortage" && booked_short == 0L {
        booked_short = shipped_qty - raw_counted
      } else {
        raise @plugin_kit.BadRequest(
          "QTY_CONSERVATION_VIOLATION",
          "逐箱核收须满足 合格数 + 不合格数 + 短装数 = 发货数(\{shipped_qty})，当前合计 \{raw_counted + booked_short}",
        )
      }
    }

    match existing {
      Some((ex_id, ex_ok, ex_ng, ex_sh, ex_ov)) => {
        if ex_ok == booked_ok && ex_ng == booked_ng && ex_sh == booked_short && ex_ov == over_qty {
          replayed_id = ex_id
          exec_sql(self.conn, "COMMIT;")
        } else {
          raise @plugin_kit.Conflict(
            "BOX_ALREADY_RECEIVED",
            "箱号 \{box_no} 已完成收货入账，不能重复入账或篡改数量",
          )
        }
      }
      None => {
        if pending_qty < shipped_qty {
          raise @plugin_kit.Conflict(
            "BOX_ALREADY_RECEIVED",
            "箱号 \{box_no} 待收余额已清零，禁止重复入账",
          )
        }
        if booked_short > 0L && exc_type == "" {
          exc_type = "shortage"
        }
        let has_exc = exc_type != "" || over_qty > 0L || booked_short > 0L
        let rec_status = if has_exc { "exception_open" } else { "confirmed" }
        let rec_id = next_id("rec")
        created_id = rec_id
        let receipt_no = "REC-\{(@plugin_kit.now_ms() % 1000000L).to_string().pad_start(6, '0')}"

        let ins = prepare_stmt(
          self.conn,
          (
            #|INSERT INTO receipts (
            #|  id, receipt_no, sub_order_id, shipment_id, shipment_line_id, sub_order_line_id,
            #|  box_no, lot_no, shipped_qty, received_ok, received_ng, short_qty, over_qty,
            #|  has_exception, exception_type, exception_note, status,
            #|  received_by, received_by_name, received_at, created_at
            #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ),
        )
        bind_str(ins, 1, rec_id)
        bind_str(ins, 2, receipt_no)
        bind_str(ins, 3, target_order_id)
        bind_str(ins, 4, shp_id)
        bind_str(ins, 5, slid)
        bind_str(ins, 6, line_id)
        bind_str(ins, 7, box_no)
        bind_str(ins, 8, lot_no)
        bind_i64(ins, 9, shipped_qty)
        bind_i64(ins, 10, booked_ok)
        bind_i64(ins, 11, booked_ng)
        bind_i64(ins, 12, booked_short)
        bind_i64(ins, 13, over_qty)
        bind_bool(ins, 14, has_exc)
        bind_str(ins, 15, exc_type)
        bind_str(ins, 16, input.exception_note)
        bind_str(ins, 17, rec_status)
        bind_int(ins, 18, actor.userid)
        bind_str(ins, 19, actor.nickname)
        bind_str(ins, 20, now)
        bind_str(ins, 21, now)
        step_and_finalize(ins)

        // Update shipment_lines (shipped_qty stays IMMUTABLE!)
        let usl = prepare_stmt(
          self.conn,
          "UPDATE shipment_lines SET received_ok = ?, received_ng = ?, short_qty = ?, pending_qty = 0, over_qty = ? WHERE id = ?",
        )
        bind_i64(usl, 1, booked_ok)
        bind_i64(usl, 2, booked_ng)
        bind_i64(usl, 3, booked_short)
        bind_i64(usl, 4, over_qty)
        bind_str(usl, 5, slid)
        step_and_finalize(usl)

        let shp_next = if has_exc { "exception" } else { "received" }
        let us = prepare_stmt(
          self.conn,
          "UPDATE shipments SET status = ?, updated_at = ? WHERE id = ?",
        )
        bind_str(us, 1, shp_next)
        bind_str(us, 2, now)
        bind_str(us, 3, shp_id)
        step_and_finalize(us)

        // Update sub_order_lines keeping strict conservation:
        // shipped_qty = received_ok + received_ng + short_qty + pending_qty
        let ul = prepare_stmt(
          self.conn,
          "UPDATE sub_order_lines SET received_ok = received_ok + ?, received_ng = received_ng + ?, short_qty = short_qty + ?, pending_qty = pending_qty - ? WHERE id = ?",
        )
        bind_i64(ul, 1, booked_ok)
        bind_i64(ul, 2, booked_ng)
        bind_i64(ul, 3, booked_short)
        bind_i64(ul, 4, shipped_qty)
        bind_str(ul, 5, line_id)
        step_and_finalize(ul)

        // Re-evaluate sub_order status
        let ord_after = self.get_sub_order_raw(target_order_id)
        let ord_next_status = if ord_after.remaining_total == 0L && ord_after.pending_total == 0L {
          "received"
        } else {
          "partially_received"
        }
        let uo = prepare_stmt(
          self.conn,
          "UPDATE sub_orders SET status = ?, version = version + 1, updated_at = ? WHERE id = ?",
        )
        bind_str(uo, 1, ord_next_status)
        bind_str(uo, 2, now)
        bind_str(uo, 3, target_order_id)
        step_and_finalize(uo)

        let p : Map[String, Json] = Map([])
        p["receiptNo"] = Json::string(receipt_no)
        p["boxNo"] = Json::string(box_no)
        p["shippedQty"] = Json::number(shipped_qty.to_double())
        p["receivedOk"] = Json::number(booked_ok.to_double())
        p["receivedNg"] = Json::number(booked_ng.to_double())
        p["shortQty"] = Json::number(booked_short.to_double())
        p["overQty"] = Json::number(over_qty.to_double())
        p["exceptionType"] = Json::string(exc_type)
        self.append_audit(
          "receipt",
          rec_id,
          target_order_id,
          if has_exc { "receipt.booked_with_exception" } else { "receipt.booked" },
          actor,
          Json::object(p),
        )
        if has_exc {
          self.enqueue_outbox("subcontract.receipt.exception", rec_id, Json::object(p))
        }
        exec_sql(self.conn, "COMMIT;")
      }
    }
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let lookup_id = if replayed_id != "" { replayed_id } else { created_id }
  let all = self.list_receipts(actor, sub_order_id=target_order_id)
  for r in all {
    if r.id == lookup_id {
      return (r, replayed_id != "")
    }
  }
  raise @plugin_kit.Internal("receipt saved but not found")
}

///|
/// Log or resolve an exception on an existing receipt without mutating `shipped_qty`.
pub fn Store::update_receipt_exception(
  self : Store,
  actor : AuthUser,
  receipt_id : String,
  exception_type : String,
  exception_note : String,
  resolve : Bool,
) -> ReceiptRecord raise @plugin_kit.ApiFail {
  if !actor.can_receive() && !actor.can_manage_quality() {
    raise @plugin_kit.Forbidden("无权登记或处置收货异常")
  }
  let mut order_id = ""
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let q = prepare_stmt(
      self.conn,
      "SELECT sub_order_id, shipment_id, box_no FROM receipts WHERE id = ? LIMIT 1",
    )
    bind_str(q, 1, receipt_id)
    let mut found = false
    let mut shp_id = ""
    let mut box_no = ""
    if safe_step(q) {
      found = true
      order_id = col_str(q, 0)
      shp_id = col_str(q, 1)
      box_no = col_str(q, 2)
    }
    q.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("未找到指定的收货记录")
    }
    let next_status = if resolve { "exception_resolved" } else { "exception_open" }
    let etype = if exception_type != "" { exception_type } else { "damaged_packaging" }
    let up = prepare_stmt(
      self.conn,
      "UPDATE receipts SET has_exception = 1, exception_type = CASE WHEN ? != '' THEN ? ELSE exception_type END, exception_note = CASE WHEN ? != '' THEN ? ELSE exception_note END, status = ? WHERE id = ?",
    )
    bind_str(up, 1, if resolve { "" } else { etype })
    bind_str(up, 2, etype)
    bind_str(up, 3, exception_note)
    bind_str(up, 4, exception_note)
    bind_str(up, 5, next_status)
    bind_str(up, 6, receipt_id)
    step_and_finalize(up)

    if !resolve {
      let us = prepare_stmt(
        self.conn,
        "UPDATE shipments SET status = 'exception', updated_at = ? WHERE id = ?",
      )
      bind_str(us, 1, @plugin_kit.now_iso())
      bind_str(us, 2, shp_id)
      step_and_finalize(us)
    }

    let p : Map[String, Json] = Map([])
    p["boxNo"] = Json::string(box_no)
    p["exceptionType"] = Json::string(etype)
    p["resolve"] = Json::boolean(resolve)
    p["note"] = Json::string(exception_note)
    self.append_audit(
      "receipt",
      receipt_id,
      order_id,
      if resolve { "receipt.exception_resolved" } else { "receipt.exception_logged" },
      actor,
      Json::object(p),
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  let all = self.list_receipts(actor, sub_order_id=order_id)
  for r in all {
    if r.id == receipt_id {
      return r
    }
  }
  raise @plugin_kit.Internal("receipt updated but not found")
}

///|
pub fn Store::create_quality_feedback(
  self : Store,
  actor : AuthUser,
  sub_order_id : String,
  receipt_id : String,
  box_no : String,
  lot_no : String,
  defect_qty : Int64,
  defect_desc : String,
  severity : String,
  disposition : String,
  rectification_due_date : String,
) -> QualityFeedbackRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_quality() && !actor.can_manage_orders() {
    raise @plugin_kit.Forbidden("仅质量员或管理员可下达来料不合格处置反馈")
  }
  if defect_desc == "" || defect_qty <= 0L {
    raise @plugin_kit.BadRequest("INVALID_FEEDBACK", "缺陷描述不能为空且不良数量须大于 0")
  }
  let disp = match disposition {
    "rework" | "reship" | "concession" | "return" => disposition
    _ => raise @plugin_kit.BadRequest("INVALID_DISPOSITION", "处置方式仅支持返工、补发、让步接收或退回")
  }
  let sev = match severity {
    "minor" | "major" | "critical" => severity
    _ => "major"
  }
  let now = @plugin_kit.now_iso()
  let qid = next_id("qf")
  let fno = "QF-\{(@plugin_kit.now_ms() % 1000000L).to_string().pad_start(6, '0')}"
  let order = self.get_sub_order_raw(sub_order_id)

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO quality_feedback (
        #|  id, feedback_no, sub_order_id, vendor_id, receipt_id, box_no, lot_no,
        #|  defect_qty, defect_desc, severity, disposition, rectification_due_date,
        #|  vendor_response, status, created_by, created_at, updated_at
        #|) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'open', ?, ?, ?)
      ),
    )
    bind_str(stmt, 1, qid)
    bind_str(stmt, 2, fno)
    bind_str(stmt, 3, order.id)
    bind_str(stmt, 4, order.vendor_id)
    bind_str(stmt, 5, receipt_id)
    bind_str(stmt, 6, box_no)
    bind_str(stmt, 7, lot_no)
    bind_i64(stmt, 8, defect_qty)
    bind_str(stmt, 9, defect_desc)
    bind_str(stmt, 10, sev)
    bind_str(stmt, 11, disp)
    bind_str(stmt, 12, rectification_due_date)
    bind_int(stmt, 13, actor.userid)
    bind_str(stmt, 14, now)
    bind_str(stmt, 15, now)
    step_and_finalize(stmt)

    let p : Map[String, Json] = Map([])
    p["feedbackNo"] = Json::string(fno)
    p["defectQty"] = Json::number(defect_qty.to_double())
    p["disposition"] = Json::string(disp)
    p["dueDate"] = Json::string(rectification_due_date)
    self.append_audit(
      "quality_feedback",
      qid,
      order.id,
      "quality.disposition_issued",
      actor,
      Json::object(p),
    )
    self.enqueue_outbox("subcontract.quality.disposition", qid, Json::object(p))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let list = self.list_quality_feedback(actor, sub_order_id=order.id)
  for item in list {
    if item.id == qid {
      return item
    }
  }
  raise @plugin_kit.Internal("quality feedback created but not found")
}

///|
pub fn Store::respond_quality_feedback(
  self : Store,
  actor : AuthUser,
  feedback_id : String,
  vendor_response : String,
  next_status : String,
) -> QualityFeedbackRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let mut order_id = ""
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let q = prepare_stmt(
      self.conn,
      "SELECT sub_order_id, vendor_id FROM quality_feedback WHERE id = ? LIMIT 1",
    )
    bind_str(q, 1, feedback_id)
    let mut found = false
    let mut vendor_id = ""
    if safe_step(q) {
      found = true
      order_id = col_str(q, 0)
      vendor_id = col_str(q, 1)
    }
    q.finalize() catch { _ => () }
    if !found {
      raise @plugin_kit.NotFound("未找到质量反馈记录")
    }
    check_vendor_scope(actor, vendor_id)
    let st = if actor.is_vendor_only() {
      "in_rectification"
    } else if next_status == "verified" || next_status == "closed" || next_status == "in_rectification" {
      next_status
    } else {
      "in_rectification"
    }
    let up = prepare_stmt(
      self.conn,
      "UPDATE quality_feedback SET vendor_response = CASE WHEN ? != '' THEN ? ELSE vendor_response END, status = ?, updated_at = ? WHERE id = ?",
    )
    bind_str(up, 1, vendor_response)
    bind_str(up, 2, vendor_response)
    bind_str(up, 3, st)
    bind_str(up, 4, now)
    bind_str(up, 5, feedback_id)
    step_and_finalize(up)

    let p : Map[String, Json] = Map([])
    p["status"] = Json::string(st)
    p["vendorResponse"] = Json::string(vendor_response)
    self.append_audit(
      "quality_feedback",
      feedback_id,
      order_id,
      "quality.updated",
      actor,
      Json::object(p),
    )
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  let list = self.list_quality_feedback(actor, sub_order_id=order_id)
  for item in list {
    if item.id == feedback_id {
      return item
    }
  }
  raise @plugin_kit.Internal("quality feedback updated but not found")
}

fn is_iso_expired(exp : String, now_ms : Int64) -> Bool {
  if exp == "" {
    return false
  }
  match @plugin_kit.parse_iso_to_ms(exp) {
    Some(exp_ms) => exp_ms <= now_ms
    None => false
  }
}

///|
/// List restricted vendor share grants (never exposes plaintext token or hash).
pub fn Store::list_share_grants(
  self : Store,
  actor : AuthUser,
  sub_order_id~ : String = "",
) -> Array[VendorGrantRecord] raise @plugin_kit.ApiFail {
  if !actor.is_internal() {
    raise @plugin_kit.Forbidden("仅内部角色可管理外协协同短链")
  }
  let now_ms = @plugin_kit.now_ms()
  let sql = StringBuilder::new()
  sql.write_string(
    "SELECT g.id, g.sub_order_id, o.order_no, g.vendor_id, v.name, g.token_prefix, g.scope_level, g.watermark_text, g.expires_at, g.revoked_at, g.last_accessed_at, g.access_count, g.created_by, g.created_at FROM vendor_grants g JOIN sub_orders o ON o.id = g.sub_order_id JOIN vendors v ON v.id = g.vendor_id WHERE 1=1",
  )
  if sub_order_id != "" {
    sql.write_string(" AND g.sub_order_id = ?")
  }
  sql.write_string(" ORDER BY g.created_at DESC")
  let stmt = prepare_stmt(self.conn, sql.to_string())
  if sub_order_id != "" {
    bind_str(stmt, 1, sub_order_id)
  }
  let out : Array[VendorGrantRecord] = []
  try {
    while stmt.step() {
      let exp = col_str(stmt, 8)
      let rev = col_str(stmt, 9)
      let st = if rev != "" {
        "revoked"
      } else if is_iso_expired(exp, now_ms) {
        "expired"
      } else {
        "active"
      }
      out.push({
        id: col_str(stmt, 0),
        sub_order_id: col_str(stmt, 1),
        order_no: col_str(stmt, 2),
        vendor_id: col_str(stmt, 3),
        vendor_name: col_str(stmt, 4),
        token_prefix: col_str(stmt, 5),
        scope_level: col_str(stmt, 6),
        watermark_text: col_str(stmt, 7),
        expires_at: exp,
        revoked_at: rev,
        last_accessed_at: col_str(stmt, 10),
        access_count: col_int(stmt, 11),
        created_by: col_int(stmt, 12),
        created_at: col_str(stmt, 13),
        status: st,
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list grants failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Create a restricted vendor share grant.
/// Stores ONLY SHA-256 digest (`token_hash`) in SQLite; returns plaintext token ONCE.
pub fn Store::create_share_grant(
  self : Store,
  actor : AuthUser,
  sub_order_id : String,
  scope_level : String,
  expires_in_hours : Int32,
  watermark_text : String,
  raw_token : String,
) -> (VendorGrantRecord, String) raise @plugin_kit.ApiFail {
  if !actor.can_manage_orders() {
    raise @plugin_kit.Forbidden("仅管理员或计划员可签发受限外协协同链接")
  }
  let order = self.get_sub_order_raw(sub_order_id)
  let hours = if expires_in_hours <= 0 {
    72
  } else if expires_in_hours > 720 {
    720
  } else {
    expires_in_hours
  }
  let now_ms = @plugin_kit.now_ms()
  let now = @plugin_kit.format_iso_ms(now_ms)
  let exp = @plugin_kit.format_iso_ms(now_ms + hours.to_int64() * 3_600_000L)
  let token_hash = @plugin_kit.sha256_hex(@utf8.encode(raw_token))
  let prefix = if raw_token.length() >= 8 {
    raw_token[:8].to_owned()
  } else {
    raw_token
  }
  let scope = match scope_level {
    "order_collaborate" | "order_readonly" | "drawing_view" => scope_level
    _ => "order_collaborate"
  }
  let wm = if watermark_text != "" {
    watermark_text
  } else {
    "仅供\{order.vendor_name} \{order.order_no} 受控使用·严禁外传"
  }
  let gid = next_id("grt")

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO vendor_grants (id, sub_order_id, vendor_id, token_hash, token_prefix, scope_level, watermark_text, expires_at, revoked_at, last_accessed_at, access_count, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', 0, ?, ?)",
    )
    bind_str(stmt, 1, gid)
    bind_str(stmt, 2, order.id)
    bind_str(stmt, 3, order.vendor_id)
    bind_str(stmt, 4, token_hash)
    bind_str(stmt, 5, prefix)
    bind_str(stmt, 6, scope)
    bind_str(stmt, 7, wm)
    bind_str(stmt, 8, exp)
    bind_int(stmt, 9, actor.userid)
    bind_str(stmt, 10, now)
    step_and_finalize(stmt)

    let p : Map[String, Json] = Map([])
    p["grantId"] = Json::string(gid)
    p["tokenPrefix"] = Json::string(prefix)
    p["scopeLevel"] = Json::string(scope)
    p["expiresAt"] = Json::string(exp)
    self.append_audit("vendor_grant", gid, order.id, "grant.created", actor, Json::object(p))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  let rec : VendorGrantRecord = {
    id: gid,
    sub_order_id: order.id,
    order_no: order.order_no,
    vendor_id: order.vendor_id,
    vendor_name: order.vendor_name,
    token_prefix: prefix,
    scope_level: scope,
    watermark_text: wm,
    expires_at: exp,
    revoked_at: "",
    last_accessed_at: "",
    access_count: 0,
    created_by: actor.userid,
    created_at: now,
    status: "active",
  }
  (rec, raw_token)
}

///|
pub fn Store::revoke_share_grant(
  self : Store,
  actor : AuthUser,
  grant_id : String,
) -> VendorGrantRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_orders() {
    raise @plugin_kit.Forbidden("仅管理员或计划员可撤销外协协同链接")
  }
  let now = @plugin_kit.now_iso()
  let mut order_id = ""
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let q = prepare_stmt(
      self.conn,
      "SELECT sub_order_id FROM vendor_grants WHERE id = ? LIMIT 1",
    )
    bind_str(q, 1, grant_id)
    if safe_step(q) {
      order_id = col_str(q, 0)
    }
    q.finalize() catch { _ => () }
    if order_id == "" {
      raise @plugin_kit.NotFound("未找到指定的协同链接")
    }
    let up = prepare_stmt(
      self.conn,
      "UPDATE vendor_grants SET revoked_at = ? WHERE id = ? AND revoked_at = ''",
    )
    bind_str(up, 1, now)
    bind_str(up, 2, grant_id)
    step_and_finalize(up)

    let p : Map[String, Json] = Map([])
    p["grantId"] = Json::string(grant_id)
    self.append_audit("vendor_grant", grant_id, order_id, "grant.revoked", actor, Json::object(p))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  let list = self.list_share_grants(actor, sub_order_id=order_id)
  for g in list {
    if g.id == grant_id {
      return g
    }
  }
  raise @plugin_kit.NotFound("未找到指定的协同链接")
}

///|
/// Resolve a restricted external portal token by SHA-256 digest.
/// Security invariant: nonexistent, expired, and revoked tokens ALL return
/// the exact same uniform `404 NotFound("对象不存在或访问链接已失效")`.
pub fn Store::resolve_portal_grant(
  self : Store,
  raw_token : String,
) -> (String, String, String, String, String) raise @plugin_kit.ApiFail {
  let uniform_err = @plugin_kit.NotFound("对象不存在或访问链接已失效")
  if raw_token == "" {
    raise uniform_err
  }
  let digest = @plugin_kit.sha256_hex(@utf8.encode(raw_token))
  let now_ms = @plugin_kit.now_ms()
  let now = @plugin_kit.format_iso_ms(now_ms)
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, sub_order_id, vendor_id, scope_level, watermark_text, expires_at, revoked_at FROM vendor_grants WHERE token_hash = ? LIMIT 1",
  )
  bind_str(stmt, 1, digest)
  let mut found : (String, String, String, String, String, String, String)? = None
  if safe_step(stmt) {
    found = Some(
      (
        col_str(stmt, 0),
        col_str(stmt, 1),
        col_str(stmt, 2),
        col_str(stmt, 3),
        col_str(stmt, 4),
        col_str(stmt, 5),
        col_str(stmt, 6),
      ),
    )
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => raise uniform_err
    Some((gid, oid, vid, scope, wm, exp, rev)) => {
      if rev != "" || is_iso_expired(exp, now_ms) {
        raise uniform_err
      }
      let touch = prepare_stmt(
        self.conn,
        "UPDATE vendor_grants SET last_accessed_at = ?, access_count = access_count + 1 WHERE id = ?",
      )
      bind_str(touch, 1, now)
      bind_str(touch, 2, gid)
      step_and_finalize(touch)
      (gid, oid, vid, scope, wm)
    }
  }
}

///|
/// Return restricted portal view for a single authorized sub-order only.
/// Never leaks internal quotes from other vendors or unrelated orders.
pub fn Store::get_portal_payload(
  self : Store,
  raw_token : String,
) -> Json raise @plugin_kit.ApiFail {
  let (gid, oid, vid, scope, wm) = self.resolve_portal_grant(raw_token)
  let portal_actor : AuthUser = {
    userid: 0,
    nickname: "外协协同访客",
    email: "",
    avatar: "",
    is_admin: false,
    is_planner: false,
    is_receiver: false,
    is_quality: false,
    is_vendor_contact: true,
    scoped_vendor_id: vid,
    token: "",
  }
  let order = self.get_sub_order_raw(oid)
  let lines = self.get_sub_order_lines(oid)
  let shipments = self.list_shipments(portal_actor, sub_order_id=oid)
  let feedback = self.list_quality_feedback(portal_actor, sub_order_id=oid)
  let crs = self.list_change_requests(oid)
  let attachments = self.list_attachments(oid)

  let obj : Map[String, Json] = Map([])
  obj["grantId"] = Json::string(gid)
  obj["scopeLevel"] = Json::string(scope)
  obj["watermarkText"] = Json::string(wm)
  obj["order"] = order.to_json(include_price_note=false)
  obj["lines"] = Json::array(lines.map(fn(x) { x.to_json() }))
  obj["shipments"] = Json::array(shipments.map(fn(x) { x.to_json() }))
  obj["qualityFeedback"] = Json::array(feedback.map(fn(x) { x.to_json() }))
  obj["changeRequests"] = Json::array(crs.map(fn(x) { x.to_json() }))
  obj["attachments"] = Json::array(attachments.map(fn(x) { x.to_json() }))
  Json::object(obj)
}

///|
/// Compute vendor scorecards strictly over `status = 'closed'` orders.
/// Denominator is fixed to closed orders count so open/in-progress orders NEVER dilute KPIs.
pub fn Store::compute_vendor_scorecards(
  self : Store,
  actor : AuthUser,
  vendor_id~ : String = "",
) -> Array[VendorScorecard] raise @plugin_kit.ApiFail {
  let vendors = self.list_vendors(actor)
  let now = @plugin_kit.now_iso()
  let out : Array[VendorScorecard] = []

  for v in vendors {
    if vendor_id != "" && vendor_id != "all" && v.id != vendor_id {
      continue
    }
    // Count open orders separately (informational only, NOT in denominator)
    let act_stmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM sub_orders WHERE vendor_id = ? AND status NOT IN ('closed', 'cancelled')",
    )
    bind_str(act_stmt, 1, v.id)
    let mut active_cnt = 0
    if safe_step(act_stmt) {
      active_cnt = col_int(act_stmt, 0)
    }
    act_stmt.finalize() catch { _ => () }

    // Aggregate strictly over status = 'closed'
    let q = prepare_stmt(
      self.conn,
      (
        #|SELECT
        #|  COUNT(*) AS closed_cnt,
        #|  COALESCE(SUM(CASE WHEN substr(o.closed_at, 1, 10) <= o.due_date THEN 1 ELSE 0 END), 0) AS on_time_cnt,
        #|  COALESCE(AVG(o.first_response_hours), 0.0) AS avg_resp,
        #|  COALESCE(SUM((SELECT SUM(l.ordered_qty) FROM sub_order_lines l WHERE l.sub_order_id = o.id)), 0) AS ord_qty,
        #|  COALESCE(SUM((SELECT SUM(l.received_ok) FROM sub_order_lines l WHERE l.sub_order_id = o.id)), 0) AS ok_qty,
        #|  COALESCE(SUM((SELECT SUM(l.received_ng) FROM sub_order_lines l WHERE l.sub_order_id = o.id)), 0) AS ng_qty,
        #|  COALESCE(SUM((SELECT SUM(l.short_qty) FROM sub_order_lines l WHERE l.sub_order_id = o.id)), 0) AS sh_qty
        #|FROM sub_orders o
        #|WHERE o.vendor_id = ? AND o.status = 'closed'
      ),
    )
    bind_str(q, 1, v.id)
    let mut closed_cnt = 0
    let mut on_time_cnt = 0
    let mut avg_resp = 0.0
    let mut ord_qty = 0L
    let mut ok_qty = 0L
    let mut ng_qty = 0L
    let mut sh_qty = 0L
    if safe_step(q) {
      closed_cnt = col_int(q, 0)
      on_time_cnt = col_int(q, 1)
      avg_resp = col_dbl(q, 2)
      ord_qty = col_i64(q, 3)
      ok_qty = col_i64(q, 4)
      ng_qty = col_i64(q, 5)
      sh_qty = col_i64(q, 6)
    }
    q.finalize() catch { _ => () }

    let on_time_pct = if closed_cnt > 0 {
      round_1dp(on_time_cnt.to_double() * 100.0 / closed_cnt.to_double())
    } else {
      0.0
    }
    let inspected_total = ok_qty + ng_qty + sh_qty
    let pass_pct = if inspected_total > 0L {
      round_2dp(ok_qty.to_double() * 100.0 / inspected_total.to_double())
    } else {
      0.0
    }
    let short_pct = if inspected_total > 0L {
      round_2dp(sh_qty.to_double() * 100.0 / inspected_total.to_double())
    } else {
      0.0
    }
    let resp_1dp = round_1dp(avg_resp)
    // Weighted composite score (0-100): 40% on-time + 40% pass rate + 10% (100 - shortage*10) + 10% response speed
    let resp_score = if closed_cnt == 0 {
      0.0
    } else if resp_1dp <= 4.0 {
      100.0
    } else if resp_1dp >= 24.0 {
      40.0
    } else {
      100.0 - (resp_1dp - 4.0) * 3.0
    }
    let short_score = if closed_cnt == 0 {
      0.0
    } else {
      let s = 100.0 - short_pct * 10.0
      if s < 0.0 { 0.0 } else { s }
    }
    let composite = if closed_cnt > 0 {
      round_1dp(
        on_time_pct * 0.4 + pass_pct * 0.4 + short_score * 0.1 + resp_score * 0.1,
      )
    } else {
      0.0
    }

    // Persist snapshot in scorecards table
    let up = prepare_stmt(
      self.conn,
      (
        #|INSERT INTO scorecards (
        #|  id, vendor_id, period_label, closed_orders_count, on_time_orders_count,
        #|  on_time_rate_bps, total_ordered_qty, total_received_ok, total_received_ng,
        #|  total_short_qty, pass_rate_bps, shortage_rate_bps, avg_response_hours_x10,
        #|  composite_score_x10, computed_at
        #|) VALUES (?, ?, 'all_closed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        #|ON CONFLICT(vendor_id, period_label) DO UPDATE SET
        #|  closed_orders_count = excluded.closed_orders_count,
        #|  on_time_orders_count = excluded.on_time_orders_count,
        #|  on_time_rate_bps = excluded.on_time_rate_bps,
        #|  total_ordered_qty = excluded.total_ordered_qty,
        #|  total_received_ok = excluded.total_received_ok,
        #|  total_received_ng = excluded.total_received_ng,
        #|  total_short_qty = excluded.total_short_qty,
        #|  pass_rate_bps = excluded.pass_rate_bps,
        #|  shortage_rate_bps = excluded.shortage_rate_bps,
        #|  avg_response_hours_x10 = excluded.avg_response_hours_x10,
        #|  composite_score_x10 = excluded.composite_score_x10,
        #|  computed_at = excluded.computed_at
      ),
    )
    bind_str(up, 1, "sc_\{v.id}")
    bind_str(up, 2, v.id)
    bind_int(up, 3, closed_cnt)
    bind_int(up, 4, on_time_cnt)
    bind_int(up, 5, (on_time_pct * 100.0).to_int())
    bind_i64(up, 6, ord_qty)
    bind_i64(up, 7, ok_qty)
    bind_i64(up, 8, ng_qty)
    bind_i64(up, 9, sh_qty)
    bind_int(up, 10, (pass_pct * 100.0).to_int())
    bind_int(up, 11, (short_pct * 100.0).to_int())
    bind_int(up, 12, (resp_1dp * 10.0).to_int())
    bind_int(up, 13, (composite * 10.0).to_int())
    bind_str(up, 14, now)
    step_and_finalize(up)

    out.push({
      vendor_id: v.id,
      vendor_code: v.vendor_code,
      vendor_name: v.name,
      factory_name: v.factory_name,
      rating_grade: v.rating_grade,
      closed_orders_count: closed_cnt,
      active_orders_count: active_cnt,
      on_time_orders_count: on_time_cnt,
      on_time_rate_pct: on_time_pct,
      total_ordered_qty: ord_qty,
      total_received_ok: ok_qty,
      total_received_ng: ng_qty,
      total_short_qty: sh_qty,
      pass_rate_pct: pass_pct,
      shortage_rate_pct: short_pct,
      avg_response_hours: resp_1dp,
      composite_score: composite,
      denominator_note: "统计口径：仅计入已关闭(closed)外协任务（共 \{closed_cnt} 单），未结单(\{active_cnt} 单)不稀释分母",
      computed_at: now,
    })
  }
  out
}

///|
pub fn Store::get_dashboard(
  self : Store,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let (all_orders, _) = self.list_sub_orders(actor, page=1, page_size=200)
  let mut active_orders = 0
  let mut closed_orders = 0
  let mut pending_reconfirm = 0
  let mut in_transit_qty = 0L
  let mut total_short_qty = 0L
  for o in all_orders {
    if o.status == "closed" {
      closed_orders = closed_orders + 1
    } else if o.status != "cancelled" {
      active_orders = active_orders + 1
      in_transit_qty = in_transit_qty + o.pending_total
      total_short_qty = total_short_qty + o.short_total
      if o.pending_reconfirm {
        pending_reconfirm = pending_reconfirm + 1
      }
    }
  }
  let receipts = self.list_receipts(actor, status="exception_open")
  let open_feedback = self.list_quality_feedback(actor)
  let mut open_qf_cnt = 0
  for q in open_feedback {
    if q.status != "closed" && q.status != "verified" {
      open_qf_cnt = open_qf_cnt + 1
    }
  }
  let scorecards = self.compute_vendor_scorecards(actor)
  let vendors = self.list_vendors(actor)

  let obj : Map[String, Json] = Map([])
  obj["activeOrders"] = Json::number(active_orders.to_double())
  obj["closedOrders"] = Json::number(closed_orders.to_double())
  obj["pendingReconfirm"] = Json::number(pending_reconfirm.to_double())
  obj["inTransitQty"] = Json::number(in_transit_qty.to_double())
  obj["openReceiptExceptions"] = Json::number(receipts.length().to_double())
  obj["openQualityIssues"] = Json::number(open_qf_cnt.to_double())
  obj["activeShortQty"] = Json::number(total_short_qty.to_double())
  obj["vendorCount"] = Json::number(vendors.length().to_double())
  obj["scorecards"] = Json::array(scorecards.map(fn(s) { s.to_json() }))
  obj["computedAt"] = Json::string(@plugin_kit.now_iso())
  Json::object(obj)
}

///|
pub fn Store::save_attachment_record(
  self : Store,
  actor : AuthUser,
  sub_order_id : String,
  entity_type : String,
  filename : String,
  stored_path : String,
  mime_type : String,
  size_bytes : Int32,
  sha256_hex : String,
  watermark_required : Bool,
) -> AttachmentRecord raise @plugin_kit.ApiFail {
  let order = self.get_sub_order_raw(sub_order_id)
  check_vendor_scope(actor, order.vendor_id)
  let aid = next_id("att")
  let now = @plugin_kit.now_iso()
  let wm_text = if watermark_required {
    "受控图纸 \{order.drawing_code} \{order.drawing_version} · \{order.vendor_name}专用 · 禁止外传"
  } else {
    ""
  }
  let et = if entity_type == "" { "sub_order_drawing" } else { entity_type }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let stmt = prepare_stmt(
      self.conn,
      "INSERT INTO attachments (id, entity_type, entity_id, sub_order_id, vendor_id, drawing_version, filename, stored_path, mime_type, size_bytes, sha256_hex, watermark_required, watermark_text, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    bind_str(stmt, 1, aid)
    bind_str(stmt, 2, et)
    bind_str(stmt, 3, order.id)
    bind_str(stmt, 4, order.id)
    bind_str(stmt, 5, order.vendor_id)
    bind_str(stmt, 6, order.drawing_version)
    bind_str(stmt, 7, filename)
    bind_str(stmt, 8, stored_path)
    bind_str(stmt, 9, mime_type)
    bind_int(stmt, 10, size_bytes)
    bind_str(stmt, 11, sha256_hex)
    bind_bool(stmt, 12, watermark_required)
    bind_str(stmt, 13, wm_text)
    bind_int(stmt, 14, actor.userid)
    bind_str(stmt, 15, now)
    step_and_finalize(stmt)

    let p : Map[String, Json] = Map([])
    p["filename"] = Json::string(filename)
    p["drawingVersion"] = Json::string(order.drawing_version)
    p["watermarkRequired"] = Json::boolean(watermark_required)
    self.append_audit("attachment", aid, order.id, "attachment.uploaded", actor, Json::object(p))
    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  {
    id: aid,
    entity_type: et,
    entity_id: order.id,
    sub_order_id: order.id,
    vendor_id: order.vendor_id,
    drawing_version: order.drawing_version,
    filename,
    stored_path,
    mime_type,
    size_bytes,
    sha256_hex,
    watermark_required,
    watermark_text: wm_text,
    uploaded_by: actor.userid,
    created_at: now,
  }
}

///|
pub fn Store::get_attachment(
  self : Store,
  actor : AuthUser,
  attachment_id : String,
) -> AttachmentRecord raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, entity_type, entity_id, sub_order_id, vendor_id, drawing_version, filename, stored_path, mime_type, size_bytes, sha256_hex, watermark_required, watermark_text, uploaded_by, created_at FROM attachments WHERE id = ? LIMIT 1",
  )
  bind_str(stmt, 1, attachment_id)
  let mut found : AttachmentRecord? = None
  if safe_step(stmt) {
    found = Some({
      id: col_str(stmt, 0),
      entity_type: col_str(stmt, 1),
      entity_id: col_str(stmt, 2),
      sub_order_id: col_str(stmt, 3),
      vendor_id: col_str(stmt, 4),
      drawing_version: col_str(stmt, 5),
      filename: col_str(stmt, 6),
      stored_path: col_str(stmt, 7),
      mime_type: col_str(stmt, 8),
      size_bytes: col_int(stmt, 9),
      sha256_hex: col_str(stmt, 10),
      watermark_required: col_bool(stmt, 11),
      watermark_text: col_str(stmt, 12),
      uploaded_by: col_int(stmt, 13),
      created_at: col_str(stmt, 14),
    })
  }
  stmt.finalize() catch { _ => () }
  match found {
    None => raise @plugin_kit.NotFound("未找到指定附件")
    Some(att) => {
      check_vendor_scope(actor, att.vendor_id)
      att
    }
  }
}

///|
pub fn Store::list_outbox(
  self : Store,
  actor : AuthUser,
) -> Array[OutboxEventRecord] raise @plugin_kit.ApiFail {
  if !actor.is_internal() {
    raise @plugin_kit.Forbidden("仅内部角色可查看本地事件发件箱")
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, topic, aggregate_id, payload_json, status, attempts, last_error, created_at, updated_at FROM outbox_events ORDER BY created_at DESC LIMIT 100",
  )
  let out : Array[OutboxEventRecord] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        topic: col_str(stmt, 1),
        aggregate_id: col_str(stmt, 2),
        payload_json: col_str(stmt, 3),
        status: col_str(stmt, 4),
        attempts: col_int(stmt, 5),
        last_error: col_str(stmt, 6),
        created_at: col_str(stmt, 7),
        updated_at: col_str(stmt, 8),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal("list outbox failed: \{@debug.to_string(e)}")
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::retry_outbox(
  self : Store,
  actor : AuthUser,
  outbox_id : String,
) -> OutboxEventRecord raise @plugin_kit.ApiFail {
  if !actor.can_manage_orders() {
    raise @plugin_kit.Forbidden("仅管理员或计划员可重试发件箱事件")
  }
  let now = @plugin_kit.now_iso()
  let up = prepare_stmt(
    self.conn,
    "UPDATE outbox_events SET status = 'sent', attempts = attempts + 1, last_error = '', updated_at = ? WHERE id = ?",
  )
  bind_str(up, 1, now)
  bind_str(up, 2, outbox_id)
  step_and_finalize(up)
  let list = self.list_outbox(actor)
  for item in list {
    if item.id == outbox_id {
      return item
    }
  }
  raise @plugin_kit.NotFound("未找到指定发件箱任务")
}

///|
/// Build UTF-8 BOM CSV with formula-injection neutralization, scope filtering,
/// and statistical scope & timezone metadata.
pub fn Store::export_sub_orders_csv(
  self : Store,
  actor : AuthUser,
  status~ : String = "",
  vendor_id~ : String = "",
) -> String raise @plugin_kit.ApiFail {
  let (orders, _) = self.list_sub_orders(
    actor,
    status~,
    vendor_id~,
    page=1,
    page_size=200,
  )
  let show_price = actor.can_view_internal_quotes()
  let sb = StringBuilder::new()
  // UTF-8 BOM
  sb.write_char('\uFEFF')
  sb.write_string(
    "# 统计口径: 外协任务清单(按当前权限与筛选) | 导出时区: UTC/工作区日期 | 导出时间: \{@plugin_kit.now_iso()}\r\n",
  )
  if show_price {
    sb.write_string(
      "订单号,外协厂,任务标题,工艺,图纸号,图纸版本,状态,待重确认,委外总数,已发数,待发余额,合格数,不合格数,短装数,在途待收,承诺交期,内部核价备注\r\n",
    )
  } else {
    sb.write_string(
      "订单号,外协厂,任务标题,工艺,图纸号,图纸版本,状态,待重确认,委外总数,已发数,待发余额,合格数,不合格数,短装数,在途待收,承诺交期\r\n",
    )
  }
  for o in orders {
    let cols : Array[String] = [
      csv_safe_cell(o.order_no),
      csv_safe_cell(o.vendor_name),
      csv_safe_cell(o.title),
      csv_safe_cell(o.process_type),
      csv_safe_cell(o.drawing_code),
      csv_safe_cell(o.drawing_version),
      csv_safe_cell(o.status),
      csv_safe_cell(if o.pending_reconfirm { "是" } else { "否" }),
      o.ordered_total.to_string(),
      o.shipped_total.to_string(),
      o.remaining_total.to_string(),
      o.received_ok_total.to_string(),
      o.received_ng_total.to_string(),
      o.short_total.to_string(),
      o.pending_total.to_string(),
      csv_safe_cell(o.promised_date),
    ]
    if show_price {
      cols.push(csv_safe_cell(o.vendor_price_note))
    }
    for i = 0; i < cols.length(); i = i + 1 {
      if i > 0 {
        sb.write_char(',')
      }
      sb.write_string(cols[i])
    }
    sb.write_string("\r\n")
  }
  sb.to_string()
}

///|
pub fn Store::export_scorecards_csv(
  self : Store,
  actor : AuthUser,
) -> String raise @plugin_kit.ApiFail {
  let cards = self.compute_vendor_scorecards(actor)
  let sb = StringBuilder::new()
  sb.write_char('\uFEFF')
  sb.write_string(
    "# 统计口径: 仅统计已关闭(closed)外协任务(未结单不稀释分母) | 导出时区: UTC | 导出时间: \{@plugin_kit.now_iso()}\r\n",
  )
  sb.write_string(
    "外协厂编码,外协厂名称,等级,已关闭单数(分母),进行中单数,准时单数,准时交付率(%),合格率(%),短装率(%),平均响应时长(h),综合评分\r\n",
  )
  for c in cards {
    let row = [
      csv_safe_cell(c.vendor_code),
      csv_safe_cell(c.vendor_name),
      csv_safe_cell(c.rating_grade),
      c.closed_orders_count.to_string(),
      c.active_orders_count.to_string(),
      c.on_time_orders_count.to_string(),
      c.on_time_rate_pct.to_string(),
      c.pass_rate_pct.to_string(),
      c.shortage_rate_pct.to_string(),
      c.avg_response_hours.to_string(),
      c.composite_score.to_string(),
    ]
    for i = 0; i < row.length(); i = i + 1 {
      if i > 0 {
        sb.write_char(',')
      }
      sb.write_string(row[i])
    }
    sb.write_string("\r\n")
  }
  sb.to_string()
}

///|
priv struct UnifiedSearchCandidate {
  rank : Int
  activity : String
  id : String
  json : Json
}

///|
fn escape_like_term(raw : String) -> String {
  let sb = StringBuilder()
  for ch in raw {
    if ch == '\\' || ch == '%' || ch == '_' {
      sb.write_char('\\')
    }
    sb.write_char(ch)
  }
  sb.to_string()
}

///|
fn format_search_activity(raw : String) -> String {
  let s = raw.trim().to_owned()
  if s == "" {
    return ""
  }
  let sb = StringBuilder()
  let mut count = 0
  for ch in s {
    if ch == 'T' && count == 10 {
      sb.write_char(' ')
    } else if ch == 'Z' || ch == '.' {
      break
    } else {
      sb.write_char(ch)
    }
    count += 1
  }
  sb.to_string()
}

///|
fn truncate_search_text(raw : String, max_chars : Int) -> String {
  let s = raw.trim().to_owned()
  let sb = StringBuilder()
  let mut n = 0
  for ch in s {
    if n >= max_chars {
      sb.write_char('…')
      return sb.to_string()
    }
    if ch == '\n' || ch == '\r' || ch == '\t' {
      sb.write_char(' ')
    } else {
      sb.write_char(ch)
    }
    n += 1
  }
  sb.to_string()
}

///|
fn join_non_empty(parts : Array[String], sep : String) -> String {
  let sb = StringBuilder()
  let mut first = true
  for p in parts {
    let trimmed = p.trim().to_owned()
    if trimmed == "" {
      continue
    }
    if !first {
      sb.write_string(sep)
    }
    sb.write_string(trimmed)
    first = false
  }
  sb.to_string()
}

///|
fn search_tag(name : String, tone : String) -> Json {
  let safe_tone = match tone {
    "success" | "danger" | "warning" | "info" | "muted" => tone
    _ => "muted"
  }
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(name)
  obj["tone"] = Json::string(safe_tone)
  Json::object(obj)
}

///|
fn order_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
    "invited" => (if is_en { "Invited" } else { "已邀约" }, "warning")
    "confirmed" => (if is_en { "Confirmed" } else { "已确认" }, "info")
    "in_progress" => (if is_en { "In Progress" } else { "加工发运中" }, "info")
    "partially_received" =>
      (if is_en { "Partially Received" } else { "部分核收" }, "info")
    "received" => (if is_en { "Received" } else { "已收货待结" }, "success")
    "closed" => (if is_en { "Closed" } else { "已关闭" }, "success")
    "on_hold" => (if is_en { "On Hold" } else { "异常挂起" }, "warning")
    "cancelled" => (if is_en { "Cancelled" } else { "已取消" }, "danger")
    _ => (status, "muted")
  }
}

///|
fn shipment_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "draft" => (if is_en { "Draft" } else { "草稿" }, "muted")
    "dispatched" => (if is_en { "Dispatched" } else { "在途已发" }, "info")
    "received" => (if is_en { "Received" } else { "已核收" }, "success")
    "exception" => (if is_en { "Exception" } else { "收货异常" }, "danger")
    _ => (status, "muted")
  }
}

///|
fn receipt_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "exception_open" =>
      (if is_en { "Exception Open" } else { "异常待处" }, "warning")
    "exception_resolved" =>
      (if is_en { "Resolved" } else { "异常已解" }, "success")
    "confirmed" => (if is_en { "Confirmed" } else { "已核收" }, "success")
    _ => (status, "muted")
  }
}

///|
fn quality_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "open" => (if is_en { "Open" } else { "待整改" }, "danger")
    "in_rectification" =>
      (if is_en { "In Rectification" } else { "整改中" }, "warning")
    "verified" | "closed" =>
      (if is_en { "Verified" } else { "已验证" }, "success")
    _ => (status, "muted")
  }
}

///|
fn quality_disposition_label(disp : String, is_en : Bool) -> String {
  match disp {
    "rework" => if is_en { "Rework" } else { "返工" }
    "reship" => if is_en { "Reship" } else { "补发" }
    "concession" => if is_en { "Concession" } else { "让步接收" }
    "return" => if is_en { "Return" } else { "退回" }
    _ => disp
  }
}

///|
fn vendor_grade_tone(grade : String) -> String {
  match grade {
    "A" => "success"
    "B" => "info"
    "C" => "warning"
    _ => "muted"
  }
}

///|
fn vendor_status_tag(status : String, is_en : Bool) -> (String, String) {
  match status {
    "qualified" => (if is_en { "Qualified" } else { "合格" }, "success")
    "probation" => (if is_en { "Probation" } else { "考察中" }, "warning")
    "suspended" => (if is_en { "Suspended" } else { "已暂停" }, "danger")
    _ => (status, "muted")
  }
}

///|
fn build_unified_entry(
  id : String,
  title : String,
  desc : String,
  activity : String,
  tags : Array[Json],
  open_query : Map[String, Json],
) -> Json {
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(open_query)
  let capped_tags : Array[Json] = []
  for i = 0; i < tags.length() && i < 3; i = i + 1 {
    capped_tags.push(tags[i])
  }
  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(id)
  entry["title"] = Json::string(title)
  entry["desc"] = Json::string(truncate_search_text(desc, 160))
  entry["activity"] = Json::string(activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(capped_tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
/// Federated search across subcontract core entities (orders, vendors,
/// quality feedback, shipments, receipts) with strict RBAC vendor scoping
/// and zero exposure of internal pricing/quote notes.
pub fn Store::unified_search(
  self : Store,
  actor : AuthUser,
  raw_term : String,
  limit : Int,
  offset : Int,
  is_en : Bool,
) -> (Array[Json], Bool) raise @plugin_kit.ApiFail {
  let term = raw_term.trim().to_owned()
  if term == "" {
    return ([], false)
  }
  if actor.is_vendor_only() && actor.scoped_vendor_id == "" {
    return ([], false)
  }
  let term_lower = term.to_lower()
  let pat = "%\{escape_like_term(term)}%"
  let per_table_limit = offset + limit + 50
  let candidates : Array[UnifiedSearchCandidate] = []

  // 1. Subcontract Orders (NEVER match or expose vendor_price_note!)
  let ord_sql = StringBuilder()
  ord_sql.write_string(SUB_ORDER_SELECT_SQL)
  ord_sql.write_string(" WHERE (")
  ord_sql.write_string(
    "LOWER(o.order_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.title) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.process_type) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.drawing_code) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.drawing_version) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.factory_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.promised_date) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.due_date) LIKE LOWER(?) ESCAPE '\\' OR LOWER(v.name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(v.vendor_code) LIKE LOWER(?) ESCAPE '\\' OR EXISTS (SELECT 1 FROM sub_order_lines l WHERE l.sub_order_id = o.id AND (LOWER(l.part_code) LIKE LOWER(?) ESCAPE '\\' OR LOWER(l.part_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(l.spec) LIKE LOWER(?) ESCAPE '\\'))",
  )
  ord_sql.write_string(")")
  if actor.is_vendor_only() {
    ord_sql.write_string(" AND o.vendor_id = ?")
  }
  ord_sql.write_string(
    " ORDER BY CASE WHEN o.status IN ('closed','cancelled') THEN 1 ELSE 0 END, o.updated_at DESC LIMIT \{per_table_limit}",
  )
  let ord_stmt = prepare_stmt(self.conn, ord_sql.to_string())
  for i = 1; i <= 13; i = i + 1 {
    bind_str(ord_stmt, i, pat)
  }
  if actor.is_vendor_only() {
    bind_str(ord_stmt, 14, actor.scoped_vendor_id)
  }
  try {
    while ord_stmt.step() {
      let o = read_sub_order_row(ord_stmt)
      let act = format_search_activity(o.updated_at)
      let (st_label, st_tone) = order_status_tag(o.status, is_en)
      let tags : Array[Json] = [
        search_tag(if is_en { "Order" } else { "外协任务" }, "info"),
        search_tag(st_label, st_tone),
      ]
      if o.pending_reconfirm {
        tags.push(
          search_tag(
            if is_en { "Reconfirm Req." } else { "待重确认图纸" },
            "warning",
          ),
        )
      } else if o.drawing_code != "" {
        tags.push(search_tag(o.drawing_code, "muted"))
      }
      let qty_text = if is_en {
        "Qty \{o.ordered_total} / OK \{o.received_ok_total}"
      } else {
        "委外 \{o.ordered_total} / 合格 \{o.received_ok_total}"
      }
      let dwg_text = if o.drawing_code != "" {
        "\{o.drawing_code} \{o.drawing_version}"
      } else {
        ""
      }
      let desc = join_non_empty(
        [o.vendor_name, o.process_type, dwg_text, qty_text],
        " · ",
      )
      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("orders")
      open_q["order_id"] = Json::string(o.id)
      let is_closed = o.status == "closed" || o.status == "cancelled"
      let rank = if o.order_no.to_lower() == term_lower {
        1
      } else if !is_closed {
        10
      } else {
        50
      }
      candidates.push({
        rank,
        activity: act,
        id: o.id,
        json: build_unified_entry(
          o.id,
          "\{o.order_no} · \{o.title}",
          desc,
          act,
          tags,
          open_q,
        ),
      })
    }
  } catch {
    e => {
      ord_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "unified search orders failed: \{@debug.to_string(e)}",
      )
    }
  }
  ord_stmt.finalize() catch { _ => () }

  // 2. Vendors (Suppliers)
  let vnd_sql = StringBuilder()
  vnd_sql.write_string(
    "SELECT id, vendor_code, name, factory_code, factory_name, contact_name, status, capabilities, rating_grade, notes, updated_at FROM vendors WHERE (LOWER(vendor_code) LIKE LOWER(?) ESCAPE '\\' OR LOWER(name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(factory_code) LIKE LOWER(?) ESCAPE '\\' OR LOWER(factory_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(capabilities) LIKE LOWER(?) ESCAPE '\\' OR LOWER(contact_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(rating_grade) LIKE LOWER(?) ESCAPE '\\' OR LOWER(notes) LIKE LOWER(?) ESCAPE '\\')",
  )
  if actor.is_vendor_only() {
    vnd_sql.write_string(" AND id = ?")
  }
  vnd_sql.write_string(" ORDER BY updated_at DESC LIMIT \{per_table_limit}")
  let vnd_stmt = prepare_stmt(self.conn, vnd_sql.to_string())
  for i = 1; i <= 8; i = i + 1 {
    bind_str(vnd_stmt, i, pat)
  }
  if actor.is_vendor_only() {
    bind_str(vnd_stmt, 9, actor.scoped_vendor_id)
  }
  try {
    while vnd_stmt.step() {
      let vid = col_str(vnd_stmt, 0)
      let vcode = col_str(vnd_stmt, 1)
      let vname = col_str(vnd_stmt, 2)
      let fname = col_str(vnd_stmt, 4)
      let cname = col_str(vnd_stmt, 5)
      let vstatus = col_str(vnd_stmt, 6)
      let caps = col_str(vnd_stmt, 7)
      let grade = col_str(vnd_stmt, 8)
      let act = format_search_activity(col_str(vnd_stmt, 10))
      let (st_label, st_tone) = vendor_status_tag(vstatus, is_en)
      let tags : Array[Json] = [
        search_tag(if is_en { "Vendor" } else { "外协供应商" }, "info"),
      ]
      if grade != "" {
        tags.push(
          search_tag(
            if is_en { "Grade \{grade}" } else { "评级 \{grade}" },
            vendor_grade_tone(grade),
          ),
        )
      }
      tags.push(search_tag(st_label, st_tone))
      let contact_seg = if cname != "" {
        if is_en { "Contact: \{cname}" } else { "联系人：\{cname}" }
      } else {
        ""
      }
      let desc = join_non_empty([fname, caps, contact_seg], " · ")
      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("scorecards")
      open_q["vendor_id"] = Json::string(vid)
      let rank = if vcode.to_lower() == term_lower ||
        vname.to_lower() == term_lower {
        2
      } else {
        20
      }
      candidates.push({
        rank,
        activity: act,
        id: vid,
        json: build_unified_entry(
          vid,
          "\{vname} (\{vcode})",
          desc,
          act,
          tags,
          open_q,
        ),
      })
    }
  } catch {
    e => {
      vnd_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "unified search vendors failed: \{@debug.to_string(e)}",
      )
    }
  }
  vnd_stmt.finalize() catch { _ => () }

  // 3. Quality Feedback
  let qf_sql = StringBuilder()
  qf_sql.write_string(
    "SELECT q.id, q.feedback_no, q.sub_order_id, o.order_no, v.name, q.box_no, q.lot_no, q.defect_qty, q.defect_desc, q.severity, q.disposition, q.status, q.updated_at FROM quality_feedback q JOIN sub_orders o ON o.id = q.sub_order_id JOIN vendors v ON v.id = q.vendor_id WHERE (LOWER(q.feedback_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(q.defect_desc) LIKE LOWER(?) ESCAPE '\\' OR LOWER(q.vendor_response) LIKE LOWER(?) ESCAPE '\\' OR LOWER(q.box_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(q.lot_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(q.disposition) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.order_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(v.name) LIKE LOWER(?) ESCAPE '\\')",
  )
  if actor.is_vendor_only() {
    qf_sql.write_string(" AND q.vendor_id = ?")
  }
  qf_sql.write_string(" ORDER BY q.updated_at DESC LIMIT \{per_table_limit}")
  let qf_stmt = prepare_stmt(self.conn, qf_sql.to_string())
  for i = 1; i <= 8; i = i + 1 {
    bind_str(qf_stmt, i, pat)
  }
  if actor.is_vendor_only() {
    bind_str(qf_stmt, 9, actor.scoped_vendor_id)
  }
  try {
    while qf_stmt.step() {
      let qid = col_str(qf_stmt, 0)
      let fno = col_str(qf_stmt, 1)
      let oid = col_str(qf_stmt, 2)
      let ono = col_str(qf_stmt, 3)
      let vname = col_str(qf_stmt, 4)
      let box_no = col_str(qf_stmt, 5)
      let defect_qty = col_i64(qf_stmt, 7)
      let ddesc = col_str(qf_stmt, 8)
      let sev = col_str(qf_stmt, 9)
      let disp = col_str(qf_stmt, 10)
      let qstatus = col_str(qf_stmt, 11)
      let act = format_search_activity(col_str(qf_stmt, 12))
      let (st_label, st_tone) = quality_status_tag(qstatus, is_en)
      let qf_tone = if sev == "critical" { "danger" } else { "warning" }
      let tags : Array[Json] = [
        search_tag(if is_en { "Quality" } else { "质量反馈" }, qf_tone),
        search_tag(st_label, st_tone),
        search_tag(quality_disposition_label(disp, is_en), "muted"),
      ]
      let qty_seg = if is_en {
        "Defects: \{defect_qty}"
      } else {
        "不良 \{defect_qty} 件"
      }
      let desc = join_non_empty([vname, box_no, qty_seg, ddesc], " · ")
      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("quality")
      open_q["order_id"] = Json::string(oid)
      open_q["detail_tab"] = Json::string("quality")
      let rank = if fno.to_lower() == term_lower { 3 } else { 30 }
      candidates.push({
        rank,
        activity: act,
        id: qid,
        json: build_unified_entry(
          qid,
          "\{fno} · \{ono}",
          desc,
          act,
          tags,
          open_q,
        ),
      })
    }
  } catch {
    e => {
      qf_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "unified search quality_feedback failed: \{@debug.to_string(e)}",
      )
    }
  }
  qf_stmt.finalize() catch { _ => () }

  // 4. Shipments
  let shp_sql = StringBuilder()
  shp_sql.write_string(
    "SELECT s.id, s.shipment_no, s.sub_order_id, o.order_no, v.name, l.part_name, s.box_no, s.lot_no, s.tracking_no, s.status, sl.shipped_qty, sl.received_ok, s.updated_at FROM shipments s JOIN sub_orders o ON o.id = s.sub_order_id JOIN vendors v ON v.id = s.vendor_id JOIN shipment_lines sl ON sl.shipment_id = s.id JOIN sub_order_lines l ON l.id = sl.sub_order_line_id WHERE (LOWER(s.shipment_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(s.box_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(s.lot_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(s.tracking_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(s.carrier) LIKE LOWER(?) ESCAPE '\\' OR LOWER(s.prod_date) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.order_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(l.part_code) LIKE LOWER(?) ESCAPE '\\' OR LOWER(l.part_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(v.name) LIKE LOWER(?) ESCAPE '\\')",
  )
  if actor.is_vendor_only() {
    shp_sql.write_string(" AND s.vendor_id = ?")
  }
  shp_sql.write_string(" ORDER BY s.updated_at DESC LIMIT \{per_table_limit}")
  let shp_stmt = prepare_stmt(self.conn, shp_sql.to_string())
  for i = 1; i <= 10; i = i + 1 {
    bind_str(shp_stmt, i, pat)
  }
  if actor.is_vendor_only() {
    bind_str(shp_stmt, 11, actor.scoped_vendor_id)
  }
  try {
    while shp_stmt.step() {
      let sid = col_str(shp_stmt, 0)
      let sno = col_str(shp_stmt, 1)
      let oid = col_str(shp_stmt, 2)
      let ono = col_str(shp_stmt, 3)
      let vname = col_str(shp_stmt, 4)
      let pname = col_str(shp_stmt, 5)
      let box_no = col_str(shp_stmt, 6)
      let lot_no = col_str(shp_stmt, 7)
      let sstatus = col_str(shp_stmt, 9)
      let sqty = col_i64(shp_stmt, 10)
      let rok = col_i64(shp_stmt, 11)
      let act = format_search_activity(col_str(shp_stmt, 12))
      let (st_label, st_tone) = shipment_status_tag(sstatus, is_en)
      let tags : Array[Json] = [
        search_tag(if is_en { "Shipment" } else { "送货单" }, "info"),
        search_tag(st_label, st_tone),
        search_tag(ono, "muted"),
      ]
      let qty_seg = if is_en {
        "Shipped \{sqty} / OK \{rok}"
      } else {
        "发货 \{sqty} / 合格 \{rok}"
      }
      let desc = join_non_empty([vname, pname, lot_no, qty_seg], " · ")
      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("shipments")
      open_q["order_id"] = Json::string(oid)
      open_q["detail_tab"] = Json::string("shipments")
      open_q["lot_no"] = Json::string(box_no)
      let rank = if sno.to_lower() == term_lower ||
        box_no.to_lower() == term_lower ||
        lot_no.to_lower() == term_lower {
        4
      } else {
        35
      }
      candidates.push({
        rank,
        activity: act,
        id: sid,
        json: build_unified_entry(
          sid,
          "\{sno} · \{box_no}",
          desc,
          act,
          tags,
          open_q,
        ),
      })
    }
  } catch {
    e => {
      shp_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "unified search shipments failed: \{@debug.to_string(e)}",
      )
    }
  }
  shp_stmt.finalize() catch { _ => () }

  // 5. Receipts
  let rec_sql = StringBuilder()
  rec_sql.write_string(
    "SELECT r.id, r.receipt_no, r.sub_order_id, o.order_no, v.name, r.box_no, r.lot_no, r.shipped_qty, r.received_ok, r.received_ng, r.short_qty, r.exception_note, r.status, r.received_at FROM receipts r JOIN sub_orders o ON o.id = r.sub_order_id JOIN vendors v ON v.id = o.vendor_id WHERE (LOWER(r.receipt_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(r.box_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(r.lot_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(r.exception_note) LIKE LOWER(?) ESCAPE '\\' OR LOWER(r.exception_type) LIKE LOWER(?) ESCAPE '\\' OR LOWER(o.order_no) LIKE LOWER(?) ESCAPE '\\' OR LOWER(v.name) LIKE LOWER(?) ESCAPE '\\')",
  )
  if actor.is_vendor_only() {
    rec_sql.write_string(" AND o.vendor_id = ?")
  }
  rec_sql.write_string(" ORDER BY r.received_at DESC LIMIT \{per_table_limit}")
  let rec_stmt = prepare_stmt(self.conn, rec_sql.to_string())
  for i = 1; i <= 7; i = i + 1 {
    bind_str(rec_stmt, i, pat)
  }
  if actor.is_vendor_only() {
    bind_str(rec_stmt, 8, actor.scoped_vendor_id)
  }
  try {
    while rec_stmt.step() {
      let rid = col_str(rec_stmt, 0)
      let rno = col_str(rec_stmt, 1)
      let oid = col_str(rec_stmt, 2)
      let ono = col_str(rec_stmt, 3)
      let vname = col_str(rec_stmt, 4)
      let box_no = col_str(rec_stmt, 5)
      let sqty = col_i64(rec_stmt, 7)
      let rok = col_i64(rec_stmt, 8)
      let rng = col_i64(rec_stmt, 9)
      let rsh = col_i64(rec_stmt, 10)
      let enote = col_str(rec_stmt, 11)
      let rstatus = col_str(rec_stmt, 12)
      let act = format_search_activity(col_str(rec_stmt, 13))
      let (st_label, st_tone) = receipt_status_tag(rstatus, is_en)
      let tags : Array[Json] = [
        search_tag(if is_en { "Receipt" } else { "收货单" }, "info"),
        search_tag(st_label, st_tone),
        search_tag(ono, "muted"),
      ]
      let qty_seg = if is_en {
        "Shipped \{sqty} → OK \{rok} / NG \{rng} / Short \{rsh}"
      } else {
        "发货 \{sqty} → 合格 \{rok} / 不良 \{rng} / 短装 \{rsh}"
      }
      let desc = join_non_empty([vname, qty_seg, enote], " · ")
      let open_q : Map[String, Json] = Map([])
      open_q["tab"] = Json::string("shipments")
      open_q["order_id"] = Json::string(oid)
      open_q["detail_tab"] = Json::string("shipments")
      let rank = if rno.to_lower() == term_lower { 5 } else { 40 }
      candidates.push({
        rank,
        activity: act,
        id: rid,
        json: build_unified_entry(
          rid,
          "\{rno} · \{box_no}",
          desc,
          act,
          tags,
          open_q,
        ),
      })
    }
  } catch {
    e => {
      rec_stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "unified search receipts failed: \{@debug.to_string(e)}",
      )
    }
  }
  rec_stmt.finalize() catch { _ => () }

  // Deterministic ordering: rank ASC, activity DESC, id ASC
  candidates.sort_by(fn(a, b) {
    if a.rank != b.rank {
      a.rank.compare(b.rank)
    } else if a.activity != b.activity {
      b.activity.compare(a.activity)
    } else {
      a.id.compare(b.id)
    }
  })

  let total = candidates.length()
  if offset >= total {
    return ([], false)
  }
  let end_idx = if offset + limit < total { offset + limit } else { total }
  let entries : Array[Json] = []
  for i = offset; i < end_idx; i = i + 1 {
    entries.push(candidates[i].json)
  }
  let has_more = total > offset + limit
  (entries, has_more)
}
