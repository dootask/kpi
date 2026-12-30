///|
/// Secondary persistence operations for Mailroom (收发室):
/// - Outbound shipments & department cost allocation
/// - Inventory counts, shift handover & mid-count custody-event auto-reconciliation
/// - Damage/waybill photos with retention cleanup (dispute-frozen exempt)
/// - Shelf & historical parcel CSV import/export
/// - Dashboard analytics, overdue scan, audit logs & idempotency cache.

///|
pub async fn Store::create_outbound_shipment(
  self : Store,
  depot_id : Int32,
  department_id : Int32,
  department_name : String,
  recipient_name : String,
  recipient_phone_tail : String,
  destination : String,
  carrier : String,
  weight_kg : Double,
  fee_cents : Int32,
  cost_center : String,
  notes : String,
  actor : AuthUser,
) -> OutboundShipment raise @plugin_kit.ApiFail {
  if depot_id <= 0 {
    raise @plugin_kit.BadRequest("DEPOT_REQUIRED", "请选择寄件站点")
  }
  if recipient_name.trim().to_owned() == "" || destination.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_SHIPMENT", "收件人名称和目的地不能为空")
  }
  let mut dept_id = department_id
  let mut dept_name = department_name.trim().to_owned()
  if dept_name == "" {
    match self.get_directory_user(actor.userid) {
      Some(du) => {
        if dept_id <= 0 { dept_id = du.department_id }
        dept_name = du.department_name
      }
      None => ()
    }
  }
  if dept_name == "" {
    dept_name = "未分配部门"
  }

  let id = "out_" + @plugin_kit.random_hex(8)
  let dt = @plugin_kit.unix_sec_to_datetime(@plugin_kit.now_sec())
  let mm = dt.month.to_string().pad_start(2, '0')
  let dd = dt.day.to_string().pad_start(2, '0')
  let shipment_no = "OUT-\{dt.year}\{mm}\{dd}-\{@plugin_kit.random_hex(2).to_upper()}"
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO outbound_shipments (id, shipment_no, depot_id, sender_userid, sender_name, department_id, department_name, recipient_name, recipient_phone_tail, destination, carrier, tracking_no, weight_kg, fee_cents, currency, cost_center, status, notes, handed_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'',?,?,'CNY',?,'requested',?,'',?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, shipment_no)
  bind_int(stmt, 3, depot_id)
  bind_int(stmt, 4, actor.userid)
  bind_str(stmt, 5, actor.nickname)
  bind_int(stmt, 6, dept_id)
  bind_str(stmt, 7, dept_name)
  bind_str(stmt, 8, recipient_name.trim().to_owned())
  bind_str(stmt, 9, recipient_phone_tail.trim().to_owned())
  bind_str(stmt, 10, destination.trim().to_owned())
  bind_str(stmt, 11, carrier.trim().to_owned())
  bind_double(stmt, 12, if weight_kg >= 0.0 { weight_kg } else { 0.0 })
  bind_int(stmt, 13, if fee_cents >= 0 { fee_cents } else { 0 })
  bind_str(stmt, 14, cost_center.trim().to_owned())
  bind_str(stmt, 15, notes.trim().to_owned())
  bind_str(stmt, 16, now)
  bind_str(stmt, 17, now)
  run_stmt(stmt)

  let audit_id = "aud_" + @plugin_kit.random_hex(8)
  self.write_audit(
    audit_id,
    depot_id,
    actor.userid,
    actor.nickname,
    "outbound.create",
    "outbound",
    id,
    "",
    "requested",
    shipment_no,
  )
  match self.get_outbound_shipment(id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("创建寄件申请失败")
  }
}

///|
pub fn Store::get_outbound_shipment(
  self : Store,
  id : String,
) -> OutboundShipment? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT o.id, o.shipment_no, o.depot_id, d.name, o.sender_userid, o.sender_name, o.department_id, o.department_name, o.recipient_name, o.recipient_phone_tail, o.destination, o.carrier, o.tracking_no, o.weight_kg, o.fee_cents, o.currency, o.cost_center, o.status, o.notes, o.handed_at, o.created_at, o.updated_at FROM outbound_shipments o JOIN depots d ON d.id = o.depot_id WHERE o.id = ?",
  )
  bind_str(stmt, 1, id)
  let mut res : OutboundShipment? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_str(stmt, 0),
      shipment_no: col_str(stmt, 1),
      depot_id: col_int(stmt, 2),
      depot_name: col_str(stmt, 3),
      sender_userid: col_int(stmt, 4),
      sender_name: col_str(stmt, 5),
      department_id: col_int(stmt, 6),
      department_name: col_str(stmt, 7),
      recipient_name: col_str(stmt, 8),
      recipient_phone_tail: col_str(stmt, 9),
      destination: col_str(stmt, 10),
      carrier: col_str(stmt, 11),
      tracking_no: col_str(stmt, 12),
      weight_kg: col_double(stmt, 13),
      fee_cents: col_int(stmt, 14),
      currency: col_str(stmt, 15),
      cost_center: col_str(stmt, 16),
      status: col_str(stmt, 17),
      notes: col_str(stmt, 18),
      handed_at: col_str(stmt, 19),
      created_at: col_str(stmt, 20),
      updated_at: col_str(stmt, 21),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::list_outbound_shipments(
  self : Store,
  depot_ids~ : Array[Int32] = [],
  allow_all~ : Bool = false,
  sender_userid~ : Int32 = 0,
  status~ : String = "",
) -> Array[OutboundShipment] raise @plugin_kit.ApiFail {
  let conds : Array[String] = ["1=1"]
  let params : Array[@sqlite3.Value] = []
  if sender_userid > 0 {
    conds.push("o.sender_userid = ?")
    params.push(@sqlite3.Integer(sender_userid.to_int64()))
  } else if !allow_all {
    if depot_ids.is_empty() {
      return []
    }
    let ph = depot_ids.map(_ => "?").join(",")
    conds.push("o.depot_id IN (\{ph})")
    for did in depot_ids {
      params.push(@sqlite3.Integer(did.to_int64()))
    }
  } else if !depot_ids.is_empty() {
    let ph = depot_ids.map(_ => "?").join(",")
    conds.push("o.depot_id IN (\{ph})")
    for did in depot_ids {
      params.push(@sqlite3.Integer(did.to_int64()))
    }
  }
  if status != "" && status != "all" {
    conds.push("o.status = ?")
    params.push(@sqlite3.Text(status))
  }
  let where_clause = conds.join(" AND ")
  let stmt = prepare_stmt(
    self.conn,
    "SELECT o.id, o.shipment_no, o.depot_id, d.name, o.sender_userid, o.sender_name, o.department_id, o.department_name, o.recipient_name, o.recipient_phone_tail, o.destination, o.carrier, o.tracking_no, o.weight_kg, o.fee_cents, o.currency, o.cost_center, o.status, o.notes, o.handed_at, o.created_at, o.updated_at FROM outbound_shipments o JOIN depots d ON d.id = o.depot_id WHERE \{where_clause} ORDER BY o.created_at DESC LIMIT 200",
  )
  for i in 0..<params.length() {
    stmt.bind(index=i + 1, params[i]) catch { _ => () }
  }
  let out : Array[OutboundShipment] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        shipment_no: col_str(stmt, 1),
        depot_id: col_int(stmt, 2),
        depot_name: col_str(stmt, 3),
        sender_userid: col_int(stmt, 4),
        sender_name: col_str(stmt, 5),
        department_id: col_int(stmt, 6),
        department_name: col_str(stmt, 7),
        recipient_name: col_str(stmt, 8),
        recipient_phone_tail: col_str(stmt, 9),
        destination: col_str(stmt, 10),
        carrier: col_str(stmt, 11),
        tracking_no: col_str(stmt, 12),
        weight_kg: col_double(stmt, 13),
        fee_cents: col_int(stmt, 14),
        currency: col_str(stmt, 15),
        cost_center: col_str(stmt, 16),
        status: col_str(stmt, 17),
        notes: col_str(stmt, 18),
        handed_at: col_str(stmt, 19),
        created_at: col_str(stmt, 20),
        updated_at: col_str(stmt, 21),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Transition outbound shipment: requested -> received_at_desk -> handed_to_carrier -> completed (or cancelled).
pub async fn Store::advance_outbound_shipment(
  self : Store,
  id : String,
  next_status : String,
  carrier : String,
  tracking_no : String,
  weight_kg : Double,
  fee_cents : Int32,
  cost_center : String,
  notes : String,
  actor : AuthUser,
) -> OutboundShipment raise @plugin_kit.ApiFail {
  let cur = match self.get_outbound_shipment(id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("寄件单不存在")
  }
  if next_status == "cancelled" {
    if cur.sender_userid != actor.userid && !actor.can_access_depot(cur.depot_id) {
      raise @plugin_kit.Forbidden("无权取消该寄件申请")
    }
    if cur.status != "requested" && cur.status != "received_at_desk" {
      raise @plugin_kit.Conflict("CANNOT_CANCEL", "已交承运商的寄件不可取消")
    }
  } else {
    if !actor.can_access_depot(cur.depot_id) && !actor.is_finance {
      raise @plugin_kit.NotFound("未在本园区找到该寄件单")
    }
    let valid_edge = (cur.status == "requested" && next_status == "received_at_desk") ||
      ((cur.status == "requested" || cur.status == "received_at_desk") &&
        next_status == "handed_to_carrier") ||
      (cur.status == "handed_to_carrier" && next_status == "completed") ||
      (cur.status == next_status)
    if !valid_edge {
      raise @plugin_kit.Conflict("INVALID_TRANSITION", "不允许从 \{cur.status} 变更为 \{next_status}")
    }
  }

  let eff_carrier = if carrier.trim().to_owned() != "" {
    carrier.trim().to_owned()
  } else {
    cur.carrier
  }
  let eff_trk = if tracking_no.trim().to_owned() != "" {
    tracking_no.trim().to_owned()
  } else {
    cur.tracking_no
  }
  let eff_wt = if weight_kg > 0.0 { weight_kg } else { cur.weight_kg }
  let eff_fee = if fee_cents >= 0 { fee_cents } else { cur.fee_cents }
  let eff_cc = if cost_center.trim().to_owned() != "" {
    cost_center.trim().to_owned()
  } else {
    cur.cost_center
  }
  let eff_notes = if notes.trim().to_owned() != "" {
    notes.trim().to_owned()
  } else {
    cur.notes
  }
  let now = @plugin_kit.now_iso()
  let handed_at = if next_status == "handed_to_carrier" && cur.handed_at == "" {
    now
  } else {
    cur.handed_at
  }

  let stmt = prepare_stmt(
    self.conn,
    "UPDATE outbound_shipments SET status=?, carrier=?, tracking_no=?, weight_kg=?, fee_cents=?, cost_center=?, notes=?, handed_at=?, updated_at=? WHERE id=?",
  )
  bind_str(stmt, 1, next_status)
  bind_str(stmt, 2, eff_carrier)
  bind_str(stmt, 3, eff_trk)
  bind_double(stmt, 4, eff_wt)
  bind_int(stmt, 5, eff_fee)
  bind_str(stmt, 6, eff_cc)
  bind_str(stmt, 7, eff_notes)
  bind_str(stmt, 8, handed_at)
  bind_str(stmt, 9, now)
  bind_str(stmt, 10, id)
  run_stmt(stmt)

  let audit_id = "aud_" + @plugin_kit.random_hex(8)
  self.write_audit(
    audit_id,
    cur.depot_id,
    actor.userid,
    actor.nickname,
    "outbound.advance",
    "outbound",
    id,
    cur.status,
    next_status,
    "运单:\{eff_trk} 费用:\{eff_fee}分",
  )
  match self.get_outbound_shipment(id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("寄件单不存在")
  }
}

///|
/// Department cost allocation summary for finance & admins.
pub fn Store::outbound_cost_allocation(
  self : Store,
  depot_id~ : Int32 = 0,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let sql = if depot_id > 0 {
    "SELECT department_name, cost_center, COUNT(*), SUM(fee_cents), SUM(weight_kg) FROM outbound_shipments WHERE status != 'cancelled' AND depot_id = ? GROUP BY department_name, cost_center ORDER BY SUM(fee_cents) DESC"
  } else {
    "SELECT department_name, cost_center, COUNT(*), SUM(fee_cents), SUM(weight_kg) FROM outbound_shipments WHERE status != 'cancelled' GROUP BY department_name, cost_center ORDER BY SUM(fee_cents) DESC"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if depot_id > 0 {
    bind_int(stmt, 1, depot_id)
  }
  let out : Array[Json] = []
  try {
    while stmt.step() {
      let m : Map[String, Json] = Map([])
      m["department_name"] = Json::string(col_str(stmt, 0))
      m["cost_center"] = Json::string(col_str(stmt, 1))
      m["shipment_count"] = Json::number(col_int(stmt, 2).to_double())
      m["total_fee_cents"] = Json::number(col_int(stmt, 3).to_double())
      m["total_weight_kg"] = Json::number(col_double(stmt, 4))
      out.push(Json::object(m))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Start an inventory count / shift handover snapshot for all `stored` units in a depot (or shelf).
pub async fn Store::start_inventory_count(
  self : Store,
  depot_id : Int32,
  shelf_id : Int32,
  shift_name : String,
  handover_to : Int32,
  handover_to_name : String,
  handover_note : String,
  actor : AuthUser,
) -> InventoryCount raise @plugin_kit.ApiFail {
  if !actor.can_access_depot(depot_id) {
    raise @plugin_kit.Forbidden("无权发起非所属园区的盘点任务")
  }
  let mut shelf_code = ""
  if shelf_id > 0 {
    match self.get_shelf(shelf_id) {
      Some(s) if s.depot_id == depot_id => shelf_code = s.code
      _ => raise @plugin_kit.BadRequest("INVALID_SHELF", "目标货架不属于本园区")
    }
  }

  let id = "cnt_" + @plugin_kit.random_hex(8)
  let dt = @plugin_kit.unix_sec_to_datetime(@plugin_kit.now_sec())
  let mm = dt.month.to_string().pad_start(2, '0')
  let dd = dt.day.to_string().pad_start(2, '0')
  let count_no = "CNT-\{dt.year}\{mm}\{dd}-\{@plugin_kit.random_hex(2).to_upper()}"
  let now = @plugin_kit.now_iso()
  let sh = if shift_name.trim().to_owned() == "" {
    "班次盘点"
  } else {
    shift_name.trim().to_owned()
  }

  // Snapshot all currently stored units for this depot (or specific shelf)
  let qsql = if shelf_id > 0 {
    "SELECT u.id, u.parcel_id, p.parcel_no, p.tracking_no, u.unit_code, u.shelf_code FROM package_units u JOIN parcels p ON p.id = u.parcel_id WHERE p.depot_id = ? AND u.shelf_id = ? AND u.status = 'stored' ORDER BY u.shelf_code ASC, u.unit_code ASC"
  } else {
    "SELECT u.id, u.parcel_id, p.parcel_no, p.tracking_no, u.unit_code, u.shelf_code FROM package_units u JOIN parcels p ON p.id = u.parcel_id WHERE p.depot_id = ? AND u.status = 'stored' ORDER BY u.shelf_code ASC, u.unit_code ASC"
  }
  let qstmt = prepare_stmt(self.conn, qsql)
  bind_int(qstmt, 1, depot_id)
  if shelf_id > 0 {
    bind_int(qstmt, 2, shelf_id)
  }
  let expected : Array[(String, String, String, String, String, String)] = []
  try {
    while qstmt.step() {
      expected.push((
        col_str(qstmt, 0),
        col_str(qstmt, 1),
        col_str(qstmt, 2),
        col_str(qstmt, 3),
        col_str(qstmt, 4),
        col_str(qstmt, 5),
      ))
    }
  } catch {
    _ => ()
  }
  qstmt.finalize() catch { _ => () }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let cs = prepare_stmt(
      self.conn,
      "INSERT INTO inventory_counts (id, count_no, depot_id, shift_name, shelf_id, shelf_code, status, started_by, started_by_name, handover_to, handover_note, expected_total, scanned_total, auto_reconciled_total, missing_total, extra_total, started_at, completed_at) VALUES (?,?,?,?,?,?,'in_progress',?,?,?,?,?,0,0,?,0,?,'')",
    )
    bind_str(cs, 1, id)
    bind_str(cs, 2, count_no)
    bind_int(cs, 3, depot_id)
    bind_str(cs, 4, sh)
    bind_int(cs, 5, shelf_id)
    bind_str(cs, 6, shelf_code)
    bind_int(cs, 7, actor.userid)
    bind_str(cs, 8, actor.nickname)
    bind_int(cs, 9, handover_to)
    let hnote = if handover_to_name != "" && handover_note != "" {
      "交接给 \{handover_to_name}：\{handover_note}"
    } else if handover_to_name != "" {
      "交接给 \{handover_to_name}"
    } else {
      handover_note
    }
    bind_str(cs, 10, hnote)
    bind_int(cs, 11, expected.length())
    bind_int(cs, 12, expected.length())
    bind_str(cs, 13, now)
    run_stmt(cs)

    for idx in 0..<expected.length() {
      let row = expected[idx]
      let item_id = "\{id}_i\{idx + 1}"
      let is_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO inventory_count_items (id, count_id, parcel_id, parcel_no, tracking_no, unit_id, unit_code, expected_shelf_code, scanned_shelf_code, result, note, scanned_at) VALUES (?,?,?,?,?,?,?,?,'','pending','','')",
      )
      bind_str(is_stmt, 1, item_id)
      bind_str(is_stmt, 2, id)
      bind_str(is_stmt, 3, row.1)
      bind_str(is_stmt, 4, row.2)
      bind_str(is_stmt, 5, row.3)
      bind_str(is_stmt, 6, row.0)
      bind_str(is_stmt, 7, row.4)
      bind_str(is_stmt, 8, row.5)
      run_stmt(is_stmt)
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_inventory_count(id) {
    Some(c) => c
    None => raise @plugin_kit.Internal("创建盘点单失败")
  }
}

///|
/// Scan a unit code / tracking no / parcel no during an active inventory count.
pub async fn Store::scan_inventory_item(
  self : Store,
  count_id : String,
  code : String,
  scanned_shelf_code : String,
  actor : AuthUser,
) -> (InventoryCount, InventoryCountItem) raise @plugin_kit.ApiFail {
  let cnt = match self.get_inventory_count(count_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("盘点任务不存在")
  }
  if !actor.can_access_depot(cnt.depot_id) {
    raise @plugin_kit.NotFound("未在本园区找到该盘点任务")
  }
  if cnt.status != "in_progress" {
    raise @plugin_kit.Conflict("COUNT_CLOSED", "盘点已完成，不可继续扫码")
  }
  let raw = code.trim().to_owned()
  let norm = normalize_tracking_no(raw)
  if raw == "" {
    raise @plugin_kit.BadRequest("CODE_REQUIRED", "请扫描或输入条码/运单号")
  }

  let now = @plugin_kit.now_iso()
  let shelf_up = scanned_shelf_code.trim().to_owned().to_upper()

  // Find matching expected item first
  let items = self.list_inventory_count_items(count_id)
  let mut matched : InventoryCountItem? = None
  for it in items {
    if it.result == "matched" || it.result == "misplaced" {
      continue
    }
    if it.unit_code.to_upper() == raw.to_upper() ||
      it.parcel_no.to_upper() == raw.to_upper() ||
      normalize_tracking_no(it.tracking_no) == norm {
      matched = Some(it)
      break
    }
  }

  let result_item : InventoryCountItem = match matched {
    Some(it) => {
      let eff_shelf = if shelf_up == "" { it.expected_shelf_code } else { shelf_up }
      let res = if it.expected_shelf_code != "" &&
        eff_shelf != "" &&
        eff_shelf != it.expected_shelf_code {
        "misplaced"
      } else {
        "matched"
      }
      let note = if res == "misplaced" {
        "货架错位：应在 \{it.expected_shelf_code}，实扫 \{eff_shelf}"
      } else {
        "实扫一致"
      }
      let up = prepare_stmt(
        self.conn,
        "UPDATE inventory_count_items SET scanned_shelf_code=?, result=?, note=?, scanned_at=? WHERE id=?",
      )
      bind_str(up, 1, eff_shelf)
      bind_str(up, 2, res)
      bind_str(up, 3, note)
      bind_str(up, 4, now)
      bind_str(up, 5, it.id)
      run_stmt(up)
      { ..it, scanned_shelf_code: eff_shelf, result: res, note, scanned_at: now }
    }
    None => {
      // Check if parcel exists in ANOTHER depot -> zero-leak!
      let same_depot_parcel = self.find_parcel_by_tracking_in_depots(
        raw,
        [cnt.depot_id],
        allow_all=false,
      )
      let extra_id = "ext_" + @plugin_kit.random_hex(6)
      let (pid, pno, trk, note) = match same_depot_parcel {
        Some(p) => (p.id, p.parcel_no, p.tracking_no, "盘盈：不在本次快照但在本园区存在")
        None => ("", "", raw, "盘盈：未登记条码")
      }
      let ins = prepare_stmt(
        self.conn,
        "INSERT INTO inventory_count_items (id, count_id, parcel_id, parcel_no, tracking_no, unit_id, unit_code, expected_shelf_code, scanned_shelf_code, result, note, scanned_at) VALUES (?,?,?,?,?,'',?,'',?,'extra',?,?)",
      )
      bind_str(ins, 1, extra_id)
      bind_str(ins, 2, count_id)
      bind_str(ins, 3, pid)
      bind_str(ins, 4, pno)
      bind_str(ins, 5, trk)
      bind_str(ins, 6, raw)
      bind_str(ins, 7, shelf_up)
      bind_str(ins, 8, note)
      bind_str(ins, 9, now)
      run_stmt(ins)
      {
        id: extra_id,
        count_id,
        parcel_id: pid,
        parcel_no: pno,
        tracking_no: trk,
        unit_id: "",
        unit_code: raw,
        expected_shelf_code: "",
        scanned_shelf_code: shelf_up,
        result: "extra",
        note,
        scanned_at: now,
      }
    }
  }

  let updated_cnt = self.reconcile_inventory_count(count_id, finish=false)
  (updated_cnt, result_item)
}

///|
/// Reconcile an inventory count against the latest `package_units` & `custody_events`.
/// BLOCKING INVARIANT #4:
/// Any expected unit that was legitimately picked, returned, or voided during the count
/// is automatically marked `auto_reconciled` and NEVER falsely reported as `missing`!
pub fn Store::reconcile_inventory_count(
  self : Store,
  count_id : String,
  finish~ : Bool = false,
) -> InventoryCount raise @plugin_kit.ApiFail {
  let cnt = match self.get_inventory_count(count_id) {
    Some(c) => c
    None => raise @plugin_kit.NotFound("盘点任务不存在")
  }
  let items = self.list_inventory_count_items(count_id)
  let now = @plugin_kit.now_iso()

  let mut expected_total : Int32 = 0
  let mut scanned_total : Int32 = 0
  let mut auto_reconciled_total : Int32 = 0
  let mut missing_total : Int32 = 0
  let mut extra_total : Int32 = 0

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    for it in items {
      if it.result == "extra" {
        extra_total += 1
        continue
      }
      expected_total += 1
      if it.result == "matched" || it.result == "misplaced" {
        scanned_total += 1
        continue
      }
      if it.result == "auto_reconciled" {
        auto_reconciled_total += 1
        continue
      }
      // Pending or missing: check latest package_units status & custody events
      let ustmt = prepare_stmt(
        self.conn,
        "SELECT status, picked_by_name, picked_at FROM package_units WHERE id = ?",
      )
      bind_str(ustmt, 1, it.unit_id)
      let mut ustatus = "stored"
      let mut picker = ""
      let mut pat = ""
      if (ustmt.step() catch { _ => false }) {
        ustatus = col_str(ustmt, 0)
        picker = col_str(ustmt, 1)
        pat = col_str(ustmt, 2)
      }
      ustmt.finalize() catch { _ => () }

      if ustatus == "picked" || ustatus == "returned" || ustatus == "voided" {
        let reason = if ustatus == "picked" {
          "盘点期间已正常领走（\{picker} \{pat}），按托管事件自动校正"
        } else if ustatus == "returned" {
          "盘点期间已退回承运商，按托管事件自动校正"
        } else {
          "盘点期间已作废撤回，按托管事件自动校正"
        }
        let up = prepare_stmt(
          self.conn,
          "UPDATE inventory_count_items SET result='auto_reconciled', note=? WHERE id=?",
        )
        bind_str(up, 1, reason)
        bind_str(up, 2, it.id)
        run_stmt(up)
        auto_reconciled_total += 1
      } else {
        if finish && it.result == "pending" {
          let up = prepare_stmt(
            self.conn,
            "UPDATE inventory_count_items SET result='missing', note='盘点结束未扫到，待复核' WHERE id=?",
          )
          bind_str(up, 1, it.id)
          run_stmt(up)
        }
        missing_total += 1
      }
    }

    let next_status = if finish { "completed" } else { cnt.status }
    let comp_at = if finish { now } else { cnt.completed_at }
    let upc = prepare_stmt(
      self.conn,
      "UPDATE inventory_counts SET status=?, expected_total=?, scanned_total=?, auto_reconciled_total=?, missing_total=?, extra_total=?, completed_at=? WHERE id=?",
    )
    bind_str(upc, 1, next_status)
    bind_int(upc, 2, expected_total)
    bind_int(upc, 3, scanned_total)
    bind_int(upc, 4, auto_reconciled_total)
    bind_int(upc, 5, missing_total)
    bind_int(upc, 6, extra_total)
    bind_str(upc, 7, comp_at)
    bind_str(upc, 8, count_id)
    run_stmt(upc)
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_inventory_count(count_id) {
    Some(c) => c
    None => cnt
  }
}

///|
pub fn Store::get_inventory_count(
  self : Store,
  id : String,
) -> InventoryCount? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT c.id, c.count_no, c.depot_id, d.name, c.shift_name, c.shelf_id, c.shelf_code, c.status, c.started_by, c.started_by_name, c.handover_to, COALESCE(u.nickname, ''), c.handover_note, c.expected_total, c.scanned_total, c.auto_reconciled_total, c.missing_total, c.extra_total, c.started_at, c.completed_at FROM inventory_counts c JOIN depots d ON d.id = c.depot_id LEFT JOIN directory_users u ON u.userid = c.handover_to WHERE c.id = ?",
  )
  bind_str(stmt, 1, id)
  let mut res : InventoryCount? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_str(stmt, 0),
      count_no: col_str(stmt, 1),
      depot_id: col_int(stmt, 2),
      depot_name: col_str(stmt, 3),
      shift_name: col_str(stmt, 4),
      shelf_id: col_int(stmt, 5),
      shelf_code: col_str(stmt, 6),
      status: col_str(stmt, 7),
      started_by: col_int(stmt, 8),
      started_by_name: col_str(stmt, 9),
      handover_to: col_int(stmt, 10),
      handover_to_name: col_str(stmt, 11),
      handover_note: col_str(stmt, 12),
      expected_total: col_int(stmt, 13),
      scanned_total: col_int(stmt, 14),
      auto_reconciled_total: col_int(stmt, 15),
      missing_total: col_int(stmt, 16),
      extra_total: col_int(stmt, 17),
      started_at: col_str(stmt, 18),
      completed_at: col_str(stmt, 19),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
pub fn Store::list_inventory_counts(
  self : Store,
  depot_ids~ : Array[Int32] = [],
  allow_all~ : Bool = false,
) -> Array[InventoryCount] raise @plugin_kit.ApiFail {
  let sql = if allow_all {
    "SELECT c.id, c.count_no, c.depot_id, d.name, c.shift_name, c.shelf_id, c.shelf_code, c.status, c.started_by, c.started_by_name, c.handover_to, COALESCE(u.nickname, ''), c.handover_note, c.expected_total, c.scanned_total, c.auto_reconciled_total, c.missing_total, c.extra_total, c.started_at, c.completed_at FROM inventory_counts c JOIN depots d ON d.id = c.depot_id LEFT JOIN directory_users u ON u.userid = c.handover_to ORDER BY c.started_at DESC LIMIT 50"
  } else if depot_ids.is_empty() {
    return []
  } else {
    let ph = depot_ids.map(_ => "?").join(",")
    "SELECT c.id, c.count_no, c.depot_id, d.name, c.shift_name, c.shelf_id, c.shelf_code, c.status, c.started_by, c.started_by_name, c.handover_to, COALESCE(u.nickname, ''), c.handover_note, c.expected_total, c.scanned_total, c.auto_reconciled_total, c.missing_total, c.extra_total, c.started_at, c.completed_at FROM inventory_counts c JOIN depots d ON d.id = c.depot_id LEFT JOIN directory_users u ON u.userid = c.handover_to WHERE c.depot_id IN (\{ph}) ORDER BY c.started_at DESC LIMIT 50"
  }
  let stmt = prepare_stmt(self.conn, sql)
  if !allow_all {
    for i in 0..<depot_ids.length() {
      bind_int(stmt, i + 1, depot_ids[i])
    }
  }
  let out : Array[InventoryCount] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        count_no: col_str(stmt, 1),
        depot_id: col_int(stmt, 2),
        depot_name: col_str(stmt, 3),
        shift_name: col_str(stmt, 4),
        shelf_id: col_int(stmt, 5),
        shelf_code: col_str(stmt, 6),
        status: col_str(stmt, 7),
        started_by: col_int(stmt, 8),
        started_by_name: col_str(stmt, 9),
        handover_to: col_int(stmt, 10),
        handover_to_name: col_str(stmt, 11),
        handover_note: col_str(stmt, 12),
        expected_total: col_int(stmt, 13),
        scanned_total: col_int(stmt, 14),
        auto_reconciled_total: col_int(stmt, 15),
        missing_total: col_int(stmt, 16),
        extra_total: col_int(stmt, 17),
        started_at: col_str(stmt, 18),
        completed_at: col_str(stmt, 19),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::list_inventory_count_items(
  self : Store,
  count_id : String,
) -> Array[InventoryCountItem] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, count_id, parcel_id, parcel_no, tracking_no, unit_id, unit_code, expected_shelf_code, scanned_shelf_code, result, note, scanned_at FROM inventory_count_items WHERE count_id = ? ORDER BY result ASC, expected_shelf_code ASC, unit_code ASC",
  )
  bind_str(stmt, 1, count_id)
  let out : Array[InventoryCountItem] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        count_id: col_str(stmt, 1),
        parcel_id: col_str(stmt, 2),
        parcel_no: col_str(stmt, 3),
        tracking_no: col_str(stmt, 4),
        unit_id: col_str(stmt, 5),
        unit_code: col_str(stmt, 6),
        expected_shelf_code: col_str(stmt, 7),
        scanned_shelf_code: col_str(stmt, 8),
        result: col_str(stmt, 9),
        note: col_str(stmt, 10),
        scanned_at: col_str(stmt, 11),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Save uploaded damage/waybill photo metadata (binary written to private upload_dir).
pub async fn Store::save_parcel_photo(
  self : Store,
  parcel_id : String,
  kind : String,
  filename : String,
  content_type : String,
  data : Bytes,
  actor : AuthUser,
) -> ParcelPhoto raise @plugin_kit.ApiFail {
  let parcel = match self.get_parcel(parcel_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("未找到指定包裹")
  }
  if !actor.can_access_depot(parcel.depot_id) {
    raise @plugin_kit.NotFound("未在本园区找到指定包裹")
  }
  let validated = match
    @plugin_kit.validate_upload(
      filename,
      content_type,
      data,
      allowed_exts=[".jpg", ".jpeg", ".png", ".webp"],
      max_bytes=10 * 1024 * 1024,
    ) {
    Ok(v) => v
    Err(e) => raise e
  }

  let depot = self.get_depot(parcel.depot_id)
  let ret_days = match depot {
    Some(d) if d.photo_retention_days > 0 => d.photo_retention_days
    _ => self.photo_retention_days
  }
  let id = "pho_" + @plugin_kit.random_hex(8)
  let file_key = "\{id}\{validated.ext}"
  let full_path = "\{self.upload_dir}/\{file_key}"
  @fs.mkdir(self.upload_dir, permission=0o755, recursive=true, allow_exist=true) catch {
    _ => ()
  }
  @fs.write_file(full_path, data) catch {
    e => raise @plugin_kit.Internal("保存照片文件失败: \{e}")
  }

  let now = @plugin_kit.now_iso()
  let retain_until = @plugin_kit.format_iso_sec(
    (@plugin_kit.now_ms() + ret_days.to_int64() * 86_400_000L) / 1000L,
  )
  let sha = @plugin_kit.sha256_hex(data)
  let k = if kind == "waybill" || kind == "receipt" || kind == "signature" {
    kind
  } else {
    "damage"
  }
  let ev_id = "ev_" + @plugin_kit.random_hex(8)

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO parcel_photos (id, parcel_id, depot_id, kind, file_key, filename, mime, size_bytes, sha256, retain_until, deleted_at, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,'',?,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, parcel_id)
  bind_int(stmt, 3, parcel.depot_id)
  bind_str(stmt, 4, k)
  bind_str(stmt, 5, file_key)
  bind_str(stmt, 6, validated.filename)
  bind_str(stmt, 7, validated.content_type)
  bind_int(stmt, 8, validated.size)
  bind_str(stmt, 9, sha)
  bind_str(stmt, 10, retain_until)
  bind_int(stmt, 11, actor.userid)
  bind_str(stmt, 12, now)
  run_stmt(stmt)

  self.append_custody_event(
    ev_id,
    parcel_id,
    "",
    parcel.depot_id,
    "damaged_photo",
    actor.userid,
    actor.nickname,
    parcel.status,
    parcel.status,
    "上传\{k}照片（\{validated.filename}，保留至 \{retain_until}）",
    now,
  )
  {
    id,
    parcel_id,
    depot_id: parcel.depot_id,
    kind: k,
    file_key,
    filename: validated.filename,
    mime: validated.content_type,
    size_bytes: validated.size,
    sha256: sha,
    retain_until,
    deleted_at: "",
    uploaded_by: actor.userid,
    created_at: now,
  }
}

///|
pub fn Store::list_parcel_photos(
  self : Store,
  parcel_id : String,
) -> Array[ParcelPhoto] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, parcel_id, depot_id, kind, file_key, filename, mime, size_bytes, sha256, retain_until, deleted_at, uploaded_by, created_at FROM parcel_photos WHERE parcel_id = ? AND deleted_at = '' ORDER BY created_at DESC",
  )
  bind_str(stmt, 1, parcel_id)
  let out : Array[ParcelPhoto] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        parcel_id: col_str(stmt, 1),
        depot_id: col_int(stmt, 2),
        kind: col_str(stmt, 3),
        file_key: col_str(stmt, 4),
        filename: col_str(stmt, 5),
        mime: col_str(stmt, 6),
        size_bytes: col_int(stmt, 7),
        sha256: col_str(stmt, 8),
        retain_until: col_str(stmt, 9),
        deleted_at: col_str(stmt, 10),
        uploaded_by: col_int(stmt, 11),
        created_at: col_str(stmt, 12),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_parcel_photo(
  self : Store,
  photo_id : String,
) -> ParcelPhoto? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, parcel_id, depot_id, kind, file_key, filename, mime, size_bytes, sha256, retain_until, deleted_at, uploaded_by, created_at FROM parcel_photos WHERE id = ?",
  )
  bind_str(stmt, 1, photo_id)
  let mut res : ParcelPhoto? = None
  if (stmt.step() catch { _ => false }) {
    res = Some({
      id: col_str(stmt, 0),
      parcel_id: col_str(stmt, 1),
      depot_id: col_int(stmt, 2),
      kind: col_str(stmt, 3),
      file_key: col_str(stmt, 4),
      filename: col_str(stmt, 5),
      mime: col_str(stmt, 6),
      size_bytes: col_int(stmt, 7),
      sha256: col_str(stmt, 8),
      retain_until: col_str(stmt, 9),
      deleted_at: col_str(stmt, 10),
      uploaded_by: col_int(stmt, 11),
      created_at: col_str(stmt, 12),
    })
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
/// Clean expired waybill/damage photos while strictly exempting dispute-frozen parcels!
pub async fn Store::cleanup_expired_photos(
  self : Store,
  as_of_iso~ : String = "",
) -> Int32 {
  let now = if as_of_iso == "" { @plugin_kit.now_iso() } else { as_of_iso }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT ph.id, ph.file_key FROM parcel_photos ph JOIN parcels p ON p.id = ph.parcel_id WHERE ph.deleted_at = '' AND ph.retain_until <= ? AND p.dispute_frozen = 0",
  ) catch {
    _ => return 0
  }
  bind_str(stmt, 1, now)
  let expired : Array[(String, String)] = []
  try {
    while stmt.step() {
      expired.push((col_str(stmt, 0), col_str(stmt, 1)))
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }

  let mut cleaned : Int32 = 0
  for item in expired {
    let full_path = "\{self.upload_dir}/\{item.1}"
    @fs.remove(full_path) catch { _ => () }
    let up = prepare_stmt(
      self.conn,
      "UPDATE parcel_photos SET deleted_at = ? WHERE id = ?",
    ) catch {
      _ => continue
    }
    bind_str(up, 1, now)
    bind_str(up, 2, item.0)
    run_stmt(up) catch { _ => () }
    cleaned += 1
  }
  cleaned
}

///|
/// Import shelves from CSV text (`code,zone,rack_type,capacity`).
pub fn Store::import_shelves_csv(
  self : Store,
  depot_id : Int32,
  csv_text : String,
) -> (Int32, Int32, Array[String]) raise @plugin_kit.ApiFail {
  let rows = parse_csv_rows(csv_text)
  if rows.is_empty() {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "CSV 内容为空")
  }
  let mut imported : Int32 = 0
  let mut skipped : Int32 = 0
  let errors : Array[String] = []
  for i in 0..<rows.length() {
    let cols = rows[i]
    if cols.is_empty() {
      continue
    }
    let c0 = cols[0].to_lower()
    if i == 0 && (c0 == "code" || c0 == "shelf_code" || c0 == "货架编码") {
      continue
    }
    let code = cols[0].trim().to_owned().to_upper()
    if code == "" {
      skipped += 1
      errors.push("第 \{i + 1} 行缺少货架编码")
      continue
    }
    let zone = if cols.length() > 1 && cols[1] != "" { cols[1] } else { "A" }
    let rt = if cols.length() > 2 && cols[2] != "" {
      cols[2].to_lower()
    } else {
      "standard"
    }
    let cap = if cols.length() > 3 {
      @string.parse_int(cols[3]) catch { _ => 40 }
    } else {
      40
    }
    let _ = self.upsert_shelf(depot_id, code, zone, rt, cap) catch {
      e => {
        skipped += 1
        errors.push("第 \{i + 1} 行导入失败：\{@plugin_kit.api_fail_message(e)}")
        continue
      }
    }
    imported += 1
  }
  (imported, skipped, errors)
}

///|
/// Dashboard statistics scoped to accessible depots (or personal view).
pub fn Store::get_dashboard_stats(
  self : Store,
  user : AuthUser,
  depot_id~ : Int32 = 0,
) -> Json raise @plugin_kit.ApiFail {
  let depots = self.list_depots()
  let allowed_depots : Array[Int32] = if depot_id > 0 && user.can_access_depot(depot_id) {
    [depot_id]
  } else if user.is_admin {
    depots.map(d => d.id)
  } else {
    let merged : Array[Int32] = []
    for d in user.depot_ids {
      if !merged.contains(d) { merged.push(d) }
    }
    for d in user.supervisor_depot_ids {
      if !merged.contains(d) { merged.push(d) }
    }
    merged
  }

  let m : Map[String, Json] = Map([])
  // Personal pending parcels count
  let my_stmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM parcels WHERE recipient_userid = ? AND status IN ('ready','partial_picked','quarantined')",
  )
  bind_int(my_stmt, 1, user.userid)
  let mut my_pending : Int32 = 0
  if (my_stmt.step() catch { _ => false }) {
    my_pending = col_int(my_stmt, 0)
  }
  my_stmt.finalize() catch { _ => () }
  m["my_pending_count"] = Json::number(my_pending.to_double())

  if allowed_depots.is_empty() {
    m["ready_count"] = Json::number(0.0)
    m["partial_count"] = Json::number(0.0)
    m["unclaimed_count"] = Json::number(0.0)
    m["quarantined_count"] = Json::number(0.0)
    m["cold_active_count"] = Json::number(0.0)
    m["overdue_24h_count"] = Json::number(0.0)
    m["overdue_72h_count"] = Json::number(0.0)
    m["open_disputes_count"] = Json::number(0.0)
    m["outbound_pending_count"] = Json::number(0.0)
    m["outbound_total_fee_cents"] = Json::number(0.0)
    return Json::object(m)
  }

  let ph = allowed_depots.map(_ => "?").join(",")
  let cutoff_24h = @plugin_kit.format_iso_sec(
    (@plugin_kit.now_ms() - 24L * 3_600_000L) / 1000L,
  )
  let cutoff_72h = @plugin_kit.format_iso_sec(
    (@plugin_kit.now_ms() - 72L * 3_600_000L) / 1000L,
  )
  let s = prepare_stmt(
    self.conn,
    "SELECT SUM(CASE WHEN status='ready' THEN 1 ELSE 0 END), SUM(CASE WHEN status='partial_picked' THEN 1 ELSE 0 END), SUM(CASE WHEN status='unclaimed' THEN 1 ELSE 0 END), SUM(CASE WHEN status='quarantined' THEN 1 ELSE 0 END), SUM(CASE WHEN is_cold=1 AND status IN ('ready','partial_picked','unclaimed','quarantined') THEN 1 ELSE 0 END), SUM(CASE WHEN status IN ('ready','partial_picked','unclaimed','quarantined') AND arrived_at <= ? THEN 1 ELSE 0 END), SUM(CASE WHEN status IN ('ready','partial_picked','unclaimed','quarantined') AND arrived_at <= ? THEN 1 ELSE 0 END) FROM parcels WHERE depot_id IN (\{ph})",
  )
  bind_str(s, 1, cutoff_24h)
  bind_str(s, 2, cutoff_72h)
  for i in 0..<allowed_depots.length() {
    bind_int(s, i + 3, allowed_depots[i])
  }
  if (s.step() catch { _ => false }) {
    m["ready_count"] = Json::number(col_int(s, 0).to_double())
    m["partial_count"] = Json::number(col_int(s, 1).to_double())
    m["unclaimed_count"] = Json::number(col_int(s, 2).to_double())
    m["quarantined_count"] = Json::number(col_int(s, 3).to_double())
    m["cold_active_count"] = Json::number(col_int(s, 4).to_double())
    m["overdue_24h_count"] = Json::number(col_int(s, 5).to_double())
    m["overdue_72h_count"] = Json::number(col_int(s, 6).to_double())
  }
  s.finalize() catch { _ => () }

  let ds = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM disputes WHERE status='open' AND depot_id IN (\{ph})",
  )
  for i in 0..<allowed_depots.length() {
    bind_int(ds, i + 1, allowed_depots[i])
  }
  let mut open_disp : Int32 = 0
  if (ds.step() catch { _ => false }) {
    open_disp = col_int(ds, 0)
  }
  ds.finalize() catch { _ => () }
  m["open_disputes_count"] = Json::number(open_disp.to_double())

  let os = prepare_stmt(
    self.conn,
    "SELECT SUM(CASE WHEN status IN ('requested','received_at_desk') THEN 1 ELSE 0 END), COALESCE(SUM(CASE WHEN status != 'cancelled' THEN fee_cents ELSE 0 END), 0) FROM outbound_shipments WHERE depot_id IN (\{ph})",
  )
  for i in 0..<allowed_depots.length() {
    bind_int(os, i + 1, allowed_depots[i])
  }
  if (os.step() catch { _ => false }) {
    m["outbound_pending_count"] = Json::number(col_int(os, 0).to_double())
    m["outbound_total_fee_cents"] = Json::number(col_int(os, 1).to_double())
  }
  os.finalize() catch { _ => () }

  Json::object(m)
}

///|
pub fn Store::list_audit_logs(
  self : Store,
  limit~ : Int32 = 100,
) -> Array[AuditLog] raise @plugin_kit.ApiFail {
  let lim = if limit > 0 && limit <= 300 { limit } else { 100 }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, depot_id, actor_userid, actor_name, action, target_type, target_id, before_state, after_state, reason, created_at FROM audit_logs ORDER BY created_at DESC, rowid DESC LIMIT \{lim}",
  )
  let out : Array[AuditLog] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        depot_id: col_int(stmt, 1),
        actor_userid: col_int(stmt, 2),
        actor_name: col_str(stmt, 3),
        action: col_str(stmt, 4),
        target_type: col_str(stmt, 5),
        target_id: col_str(stmt, 6),
        before_state: col_str(stmt, 7),
        after_state: col_str(stmt, 8),
        reason: col_str(stmt, 9),
        created_at: col_str(stmt, 10),
      })
    }
  } catch {
    _ => ()
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::check_idempotency(
  self : Store,
  key : String,
  actor_userid : Int32,
  method_str : String,
  path : String,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  if key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT payload_hash, status_code, response_json FROM idempotency_keys WHERE key=? AND actor_userid=? AND method=? AND path=?",
  )
  bind_str(stmt, 1, key)
  bind_int(stmt, 2, actor_userid)
  bind_str(stmt, 3, method_str)
  bind_str(stmt, 4, path)
  let mut res : (Int32, String)? = None
  if (stmt.step() catch { _ => false }) {
    let saved_hash = col_str(stmt, 0)
    let code = col_int(stmt, 1)
    let body = col_str(stmt, 2)
    stmt.finalize() catch { _ => () }
    if saved_hash != payload_hash {
      raise @plugin_kit.Conflict(
        "IDEMPOTENCY_MISMATCH",
        "相同的幂等键不可提交不同载荷",
      )
    }
    res = Some((code, body))
  } else {
    stmt.finalize() catch { _ => () }
  }
  res
}

///|
pub fn Store::save_idempotency(
  self : Store,
  key : String,
  actor_userid : Int32,
  method_str : String,
  path : String,
  payload_hash : String,
  status_code : Int32,
  response_json : String,
) -> Unit {
  if key == "" {
    return
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (key, actor_userid, method, path, payload_hash, status_code, response_json, created_at) VALUES (?,?,?,?,?,?,?,?)",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, key)
  bind_int(stmt, 2, actor_userid)
  bind_str(stmt, 3, method_str)
  bind_str(stmt, 4, path)
  bind_str(stmt, 5, payload_hash)
  bind_int(stmt, 6, status_code)
  bind_str(stmt, 7, response_json)
  bind_str(stmt, 8, now)
  run_stmt(stmt) catch { _ => () }
}

///|
fn escape_like_pattern(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw {
    if ch == '\\' || ch == '%' || ch == '_' {
      buf.write_char('\\')
    }
    buf.write_char(ch)
  }
  buf.to_string()
}

///|
fn collect_user_depots(user : AuthUser) -> Array[Int32] {
  let out : Array[Int32] = []
  for did in user.depot_ids {
    if did > 0 && !out.contains(did) {
      out.push(did)
    }
  }
  for did in user.supervisor_depot_ids {
    if did > 0 && !out.contains(did) {
      out.push(did)
    }
  }
  out
}

///|
/// Search incoming parcels visible to `user` for federated unified search.
/// Strict visibility:
/// - Admin: all depots
/// - Staff (clerk/supervisor): accessible depots OR own recipient parcels (cross-site zero-leak)
/// - Ordinary employee / finance: own recipient parcels only (never unclaimed / others)
/// Note: `pickup_code_plain` is only matched for the parcel's own recipient to avoid bypassing verify cooldown.
pub fn Store::search_parcels_for_user(
  self : Store,
  user : AuthUser,
  term : String,
  limit~ : Int = 20,
) -> Array[Parcel] raise @plugin_kit.ApiFail {
  let kw = term.trim().to_owned()
  if kw == "" || limit <= 0 {
    return []
  }
  let conds : Array[String] = []
  let params : Array[@sqlite3.Value] = []

  if !user.is_admin {
    if user.is_staff() {
      let depots = collect_user_depots(user)
      if depots.is_empty() {
        conds.push("p.recipient_userid = ?")
        params.push(@sqlite3.Integer(user.userid.to_int64()))
      } else {
        let ph = depots.map(_ => "?").join(",")
        conds.push("(p.depot_id IN (\{ph}) OR p.recipient_userid = ?)")
        for did in depots {
          params.push(@sqlite3.Integer(did.to_int64()))
        }
        params.push(@sqlite3.Integer(user.userid.to_int64()))
      }
    } else {
      conds.push("p.recipient_userid = ?")
      params.push(@sqlite3.Integer(user.userid.to_int64()))
    }
  }

  let pat = "%\{escape_like_pattern(kw)}%"
  let upper_pat = "%\{escape_like_pattern(kw.to_upper())}%"
  let norm = normalize_tracking_no(kw)
  let match_parts : Array[String] = [
    "p.parcel_no LIKE ? ESCAPE '\\'",
    "p.tracking_no LIKE ? ESCAPE '\\'",
    "p.recipient_name LIKE ? ESCAPE '\\'",
    "p.recipient_dept LIKE ? ESCAPE '\\'",
    "p.carrier LIKE ? ESCAPE '\\'",
    "p.notes LIKE ? ESCAPE '\\'",
    "p.shelf_code LIKE ? ESCAPE '\\'",
    "p.batch_no LIKE ? ESCAPE '\\'",
    "d.name LIKE ? ESCAPE '\\'",
    "(p.recipient_userid > 0 AND p.recipient_userid = ? AND p.pickup_code_plain != '' AND UPPER(p.pickup_code_plain) LIKE ? ESCAPE '\\')",
  ]
  params.push(@sqlite3.Text(pat))
  params.push(@sqlite3.Text(pat))
  params.push(@sqlite3.Text(pat))
  params.push(@sqlite3.Text(pat))
  params.push(@sqlite3.Text(pat))
  params.push(@sqlite3.Text(pat))
  params.push(@sqlite3.Text(pat))
  params.push(@sqlite3.Text(pat))
  params.push(@sqlite3.Text(pat))
  params.push(@sqlite3.Integer(user.userid.to_int64()))
  params.push(@sqlite3.Text(upper_pat))

  if norm != "" {
    match_parts.push("p.tracking_no_norm LIKE ? ESCAPE '\\'")
    params.push(@sqlite3.Text("%\{escape_like_pattern(norm)}%"))
  }

  conds.push("(" + match_parts.join(" OR ") + ")")
  let where_clause = conds.join(" AND ")
  let lim = if limit > 500 { 500 } else { limit }
  let sql = "SELECT \{PARCEL_SELECT_COLS} FROM parcels p JOIN depots d ON d.id = p.depot_id WHERE \{where_clause} ORDER BY p.updated_at DESC, p.arrived_at DESC, p.id ASC LIMIT \{lim}"
  let stmt = prepare_stmt(self.conn, sql)
  for i in 0..<params.length() {
    stmt.bind(index=i + 1, params[i]) catch { _ => () }
  }
  let out : Array[Parcel] = []
  try {
    while stmt.step() {
      out.push(read_parcel_row(stmt))
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "search_parcels_for_user failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Search outbound shipments visible to `user` for federated unified search.
/// Strict visibility:
/// - Admin / Finance: all depots
/// - Staff (clerk/supervisor): accessible depots OR own sent shipments
/// - Ordinary employee: own sent shipments only
pub fn Store::search_outbound_for_user(
  self : Store,
  user : AuthUser,
  term : String,
  limit~ : Int = 20,
) -> Array[OutboundShipment] raise @plugin_kit.ApiFail {
  let kw = term.trim().to_owned()
  if kw == "" || limit <= 0 {
    return []
  }
  let conds : Array[String] = []
  let params : Array[@sqlite3.Value] = []

  if !user.is_admin && !user.is_finance {
    if user.is_staff() {
      let depots = collect_user_depots(user)
      if depots.is_empty() {
        conds.push("o.sender_userid = ?")
        params.push(@sqlite3.Integer(user.userid.to_int64()))
      } else {
        let ph = depots.map(_ => "?").join(",")
        conds.push("(o.depot_id IN (\{ph}) OR o.sender_userid = ?)")
        for did in depots {
          params.push(@sqlite3.Integer(did.to_int64()))
        }
        params.push(@sqlite3.Integer(user.userid.to_int64()))
      }
    } else {
      conds.push("o.sender_userid = ?")
      params.push(@sqlite3.Integer(user.userid.to_int64()))
    }
  }

  let pat = "%\{escape_like_pattern(kw)}%"
  let norm = normalize_tracking_no(kw)
  let match_parts : Array[String] = [
    "o.shipment_no LIKE ? ESCAPE '\\'",
    "o.tracking_no LIKE ? ESCAPE '\\'",
    "o.sender_name LIKE ? ESCAPE '\\'",
    "o.department_name LIKE ? ESCAPE '\\'",
    "o.recipient_name LIKE ? ESCAPE '\\'",
    "o.destination LIKE ? ESCAPE '\\'",
    "o.carrier LIKE ? ESCAPE '\\'",
    "o.cost_center LIKE ? ESCAPE '\\'",
    "o.notes LIKE ? ESCAPE '\\'",
    "d.name LIKE ? ESCAPE '\\'",
  ]
  for _ in 0..<10 {
    params.push(@sqlite3.Text(pat))
  }
  if norm != "" {
    match_parts.push(
      "REPLACE(REPLACE(UPPER(o.tracking_no), '-', ''), ' ', '') LIKE ? ESCAPE '\\'",
    )
    params.push(@sqlite3.Text("%\{escape_like_pattern(norm)}%"))
  }

  conds.push("(" + match_parts.join(" OR ") + ")")
  let where_clause = conds.join(" AND ")
  let lim = if limit > 500 { 500 } else { limit }
  let sql = "SELECT o.id, o.shipment_no, o.depot_id, d.name, o.sender_userid, o.sender_name, o.department_id, o.department_name, o.recipient_name, o.recipient_phone_tail, o.destination, o.carrier, o.tracking_no, o.weight_kg, o.fee_cents, o.currency, o.cost_center, o.status, o.notes, o.handed_at, o.created_at, o.updated_at FROM outbound_shipments o JOIN depots d ON d.id = o.depot_id WHERE \{where_clause} ORDER BY o.updated_at DESC, o.created_at DESC, o.id ASC LIMIT \{lim}"
  let stmt = prepare_stmt(self.conn, sql)
  for i in 0..<params.length() {
    stmt.bind(index=i + 1, params[i]) catch { _ => () }
  }
  let out : Array[OutboundShipment] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        shipment_no: col_str(stmt, 1),
        depot_id: col_int(stmt, 2),
        depot_name: col_str(stmt, 3),
        sender_userid: col_int(stmt, 4),
        sender_name: col_str(stmt, 5),
        department_id: col_int(stmt, 6),
        department_name: col_str(stmt, 7),
        recipient_name: col_str(stmt, 8),
        recipient_phone_tail: col_str(stmt, 9),
        destination: col_str(stmt, 10),
        carrier: col_str(stmt, 11),
        tracking_no: col_str(stmt, 12),
        weight_kg: col_double(stmt, 13),
        fee_cents: col_int(stmt, 14),
        currency: col_str(stmt, 15),
        cost_center: col_str(stmt, 16),
        status: col_str(stmt, 17),
        notes: col_str(stmt, 18),
        handed_at: col_str(stmt, 19),
        created_at: col_str(stmt, 20),
        updated_at: col_str(stmt, 21),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "search_outbound_for_user failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Search active proxy pickup grants explicitly delegated to `user`.
/// Returns sanitized grant metadata only (never exposes full waybill or private notes).
pub fn Store::search_delegated_grants_for_user(
  self : Store,
  user : AuthUser,
  term : String,
  limit~ : Int = 20,
) -> Array[PickupGrant] raise @plugin_kit.ApiFail {
  let kw = term.trim().to_owned()
  if kw == "" || limit <= 0 || user.userid <= 0 {
    return []
  }
  let pat = "%\{escape_like_pattern(kw)}%"
  let upper_pat = "%\{escape_like_pattern(kw.to_upper())}%"
  let lim = if limit > 500 { 500 } else { limit }
  let sql = "SELECT g.id, g.parcel_id, p.parcel_no, g.depot_id, d.name, g.grantor_userid, g.grantor_name, g.delegate_userid, g.delegate_name, g.share_token, g.short_code_plain, g.status, g.expires_at, g.used_at, g.revoked_at, g.revoke_reason, g.created_at FROM pickup_grants g JOIN parcels p ON p.id = g.parcel_id JOIN depots d ON d.id = g.depot_id WHERE g.delegate_userid = ? AND g.grantor_userid != ? AND g.status = 'active' AND (p.parcel_no LIKE ? ESCAPE '\\' OR g.grantor_name LIKE ? ESCAPE '\\' OR UPPER(g.short_code_plain) LIKE ? ESCAPE '\\' OR d.name LIKE ? ESCAPE '\\' OR p.carrier LIKE ? ESCAPE '\\') ORDER BY g.created_at DESC, g.id ASC LIMIT \{lim}"
  let stmt = prepare_stmt(self.conn, sql)
  bind_int(stmt, 1, user.userid)
  bind_int(stmt, 2, user.userid)
  bind_str(stmt, 3, pat)
  bind_str(stmt, 4, pat)
  bind_str(stmt, 5, upper_pat)
  bind_str(stmt, 6, pat)
  bind_str(stmt, 7, pat)
  let out : Array[PickupGrant] = []
  try {
    while stmt.step() {
      out.push({
        id: col_str(stmt, 0),
        parcel_id: col_str(stmt, 1),
        parcel_no: col_str(stmt, 2),
        depot_id: col_int(stmt, 3),
        depot_name: col_str(stmt, 4),
        grantor_userid: col_int(stmt, 5),
        grantor_name: col_str(stmt, 6),
        delegate_userid: col_int(stmt, 7),
        delegate_name: col_str(stmt, 8),
        share_token: col_str(stmt, 9),
        short_code: col_str(stmt, 10),
        status: col_str(stmt, 11),
        expires_at: col_str(stmt, 12),
        used_at: col_str(stmt, 13),
        revoked_at: col_str(stmt, 14),
        revoke_reason: col_str(stmt, 15),
        created_at: col_str(stmt, 16),
      })
    }
  } catch {
    e => {
      stmt.finalize() catch { _ => () }
      raise @plugin_kit.Internal(
        "search_delegated_grants_for_user failed: \{@debug.to_string(e)}",
      )
    }
  }
  stmt.finalize() catch { _ => () }
  out
}
