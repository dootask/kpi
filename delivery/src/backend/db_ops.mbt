///|
/// Transactional operational logic for Proof of Delivery:
/// - Dispatch, reassignment with dispatch_version increment, stop reordering, route cloning
/// - Loading scan, arrival, POD submission with dispatch_version + device_event_id idempotency
/// - Strict quantity conservation & route closure gate
/// - Return handoff scan clearance, shortage/damage loss resolution, redelivery spawning
/// - Dispute amendment (preserving original POD & hash)
/// - Public customer share token issuance, verification, signing, and revocation
/// - CSV import preview/commit, analytics, and dashboard aggregation.

///|
pub fn Store::dispatch_route(
  self : Store,
  route_id : String,
  driver_user_id : Int32,
  driver_name : String,
  vehicle_no : String,
  actor : AuthUser,
) -> DeliveryRoute raise @plugin_kit.ApiFail {
  let route = match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("线路不存在")
  }
  if route.status == "closed" {
    raise @plugin_kit.Conflict("ROUTE_CLOSED", "已关闭线路不可派单")
  }
  let now = @plugin_kit.now_iso()
  let next_status = if route.status == "draft" { "dispatched" } else { route.status }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE routes SET driver_user_id=?, driver_name=?, vehicle_no=?, status=?, updated_at=? WHERE id=?",
  )
  bind_int(stmt, 1, driver_user_id)
  bind_str(stmt, 2, driver_name)
  bind_str(stmt, 3, vehicle_no)
  bind_str(stmt, 4, next_status)
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, route_id)
  step_and_finalize(stmt)

  // Propagate driver to stops that haven't been delivered yet
  let stmt_s = prepare_stmt(
    self.conn,
    "UPDATE stops SET driver_user_id=?, driver_name=?, updated_at=? WHERE route_id=? AND status IN ('pending','loaded','arrived')",
  )
  bind_int(stmt_s, 1, driver_user_id)
  bind_str(stmt_s, 2, driver_name)
  bind_str(stmt_s, 3, now)
  bind_str(stmt_s, 4, route_id)
  step_and_finalize(stmt_s)

  self.add_audit_log(
    "route",
    route_id,
    "dispatch",
    actor.userid,
    actor.nickname,
    route.status,
    next_status,
    "派单给 \{driver_name}（车辆：\{vehicle_no}）",
  )
  match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("派单后读取线路失败")
  }
}

///|
/// Reassign a stop (or entire route) to a new driver:
/// Strictly increments dispatch_version and logs old/new driver trail so stale devices get 409.
pub fn Store::reassign_stop(
  self : Store,
  stop_id : String,
  new_driver_id : Int32,
  new_driver_name : String,
  reason : String,
  actor : AuthUser,
) -> (DeliveryStop, DispatchReassignment) raise @plugin_kit.ApiFail {
  let stop = match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("停靠点不存在")
  }
  if stop.status == "cleared" {
    raise @plugin_kit.Conflict("STOP_CLEARED", "站点已核清，不可改派")
  }
  if new_driver_id <= 0 || new_driver_name.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_DRIVER", "请选择有效的新承运司机")
  }
  if reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "改派必须填写原因以便留痕追溯")
  }
  let now = @plugin_kit.now_iso()
  let old_ver = stop.dispatch_version
  let new_ver = old_ver + 1

  let stmt = prepare_stmt(
    self.conn,
    "UPDATE stops SET driver_user_id=?, driver_name=?, dispatch_version=?, updated_at=? WHERE id=?",
  )
  bind_int(stmt, 1, new_driver_id)
  bind_str(stmt, 2, new_driver_name)
  bind_int(stmt, 3, new_ver)
  bind_str(stmt, 4, now)
  bind_str(stmt, 5, stop_id)
  step_and_finalize(stmt)

  // Also bump route dispatch_version for audit consistency
  let stmt_r = prepare_stmt(
    self.conn,
    "UPDATE routes SET dispatch_version = dispatch_version + 1, updated_at=? WHERE id=?",
  )
  bind_str(stmt_r, 1, now)
  bind_str(stmt_r, 2, stop.route_id)
  step_and_finalize(stmt_r)

  let reas_id = next_id("reas")
  let stmt_log = prepare_stmt(
    self.conn,
    "INSERT INTO dispatch_reassignments(id,route_id,stop_id,old_driver_id,old_driver_name,new_driver_id,new_driver_name,old_dispatch_version,new_dispatch_version,reason,task_id,task_title,operator_id,operator_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_log, 1, reas_id)
  bind_str(stmt_log, 2, stop.route_id)
  bind_str(stmt_log, 3, stop_id)
  bind_int(stmt_log, 4, stop.driver_user_id)
  bind_str(stmt_log, 5, stop.driver_name)
  bind_int(stmt_log, 6, new_driver_id)
  bind_str(stmt_log, 7, new_driver_name)
  bind_int(stmt_log, 8, old_ver)
  bind_int(stmt_log, 9, new_ver)
  bind_str(stmt_log, 10, reason)
  bind_int(stmt_log, 11, 0)
  bind_str(stmt_log, 12, "")
  bind_int(stmt_log, 13, actor.userid)
  bind_str(stmt_log, 14, actor.nickname)
  bind_str(stmt_log, 15, now)
  step_and_finalize(stmt_log)

  self.add_audit_log(
    "stop",
    stop_id,
    "reassign_driver",
    actor.userid,
    actor.nickname,
    "driver:\{stop.driver_user_id}(\{stop.driver_name})@v\{old_ver}",
    "driver:\{new_driver_id}(\{new_driver_name})@v\{new_ver}",
    reason,
  )

  let updated = match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("改派后读取站点失败")
  }
  let rec : DispatchReassignment = {
    id: reas_id,
    route_id: stop.route_id,
    stop_id,
    old_driver_id: stop.driver_user_id,
    old_driver_name: stop.driver_name,
    new_driver_id,
    new_driver_name,
    old_dispatch_version: old_ver,
    new_dispatch_version: new_ver,
    reason,
    task_id: 0,
    task_title: "",
    operator_id: actor.userid,
    operator_name: actor.nickname,
    created_at: now,
  }
  (updated, rec)
}

///|
pub fn Store::reassign_route(
  self : Store,
  route_id : String,
  new_driver_id : Int32,
  new_driver_name : String,
  vehicle_no : String,
  reason : String,
  actor : AuthUser,
) -> (DeliveryRoute, DispatchReassignment) raise @plugin_kit.ApiFail {
  let route = match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("线路不存在")
  }
  if route.status == "closed" {
    raise @plugin_kit.Conflict("ROUTE_CLOSED", "线路已关闭，不可改派")
  }
  if new_driver_id <= 0 || new_driver_name.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("INVALID_DRIVER", "请选择有效的新司机")
  }
  if reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "改派必须填写原因")
  }
  let now = @plugin_kit.now_iso()
  let old_ver = route.dispatch_version
  let new_ver = old_ver + 1

  let stmt = prepare_stmt(
    self.conn,
    "UPDATE routes SET driver_user_id=?, driver_name=?, vehicle_no=?, dispatch_version=?, updated_at=? WHERE id=?",
  )
  bind_int(stmt, 1, new_driver_id)
  bind_str(stmt, 2, new_driver_name)
  bind_str(stmt, 3, if vehicle_no == "" { route.vehicle_no } else { vehicle_no })
  bind_int(stmt, 4, new_ver)
  bind_str(stmt, 5, now)
  bind_str(stmt, 6, route_id)
  step_and_finalize(stmt)

  // Increment dispatch_version on every uncompleted stop on the route
  let stmt_s = prepare_stmt(
    self.conn,
    "UPDATE stops SET driver_user_id=?, driver_name=?, dispatch_version = dispatch_version + 1, updated_at=? WHERE route_id=? AND status IN ('pending','loaded','arrived','redelivery')",
  )
  bind_int(stmt_s, 1, new_driver_id)
  bind_str(stmt_s, 2, new_driver_name)
  bind_str(stmt_s, 3, now)
  bind_str(stmt_s, 4, route_id)
  step_and_finalize(stmt_s)

  let reas_id = next_id("reas")
  let stmt_log = prepare_stmt(
    self.conn,
    "INSERT INTO dispatch_reassignments(id,route_id,stop_id,old_driver_id,old_driver_name,new_driver_id,new_driver_name,old_dispatch_version,new_dispatch_version,reason,task_id,task_title,operator_id,operator_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_log, 1, reas_id)
  bind_str(stmt_log, 2, route_id)
  bind_str(stmt_log, 3, "")
  bind_int(stmt_log, 4, route.driver_user_id)
  bind_str(stmt_log, 5, route.driver_name)
  bind_int(stmt_log, 6, new_driver_id)
  bind_str(stmt_log, 7, new_driver_name)
  bind_int(stmt_log, 8, old_ver)
  bind_int(stmt_log, 9, new_ver)
  bind_str(stmt_log, 10, reason)
  bind_int(stmt_log, 11, 0)
  bind_str(stmt_log, 12, "")
  bind_int(stmt_log, 13, actor.userid)
  bind_str(stmt_log, 14, actor.nickname)
  bind_str(stmt_log, 15, now)
  step_and_finalize(stmt_log)

  self.add_audit_log(
    "route",
    route_id,
    "reassign_route",
    actor.userid,
    actor.nickname,
    "driver:\{route.driver_user_id}@v\{old_ver}",
    "driver:\{new_driver_id}@v\{new_ver}",
    reason,
  )

  let updated = match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("改派后读取线路失败")
  }
  let rec : DispatchReassignment = {
    id: reas_id,
    route_id,
    stop_id: "",
    old_driver_id: route.driver_user_id,
    old_driver_name: route.driver_name,
    new_driver_id,
    new_driver_name,
    old_dispatch_version: old_ver,
    new_dispatch_version: new_ver,
    reason,
    task_id: 0,
    task_title: "",
    operator_id: actor.userid,
    operator_name: actor.nickname,
    created_at: now,
  }
  (updated, rec)
}

///|
pub fn Store::link_reassignment_task(
  self : Store,
  reassignment_id : String,
  task_id : Int32,
  task_title : String,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE dispatch_reassignments SET task_id=?, task_title=? WHERE id=?",
  )
  bind_int(stmt, 1, task_id)
  bind_str(stmt, 2, task_title)
  bind_str(stmt, 3, reassignment_id)
  step_and_finalize(stmt)
}

///|
pub fn Store::list_reassignments(
  self : Store,
  route_id~ : String = "",
) -> Array[DispatchReassignment] {
  let sql = if route_id != "" {
    "SELECT id,route_id,stop_id,old_driver_id,old_driver_name,new_driver_id,new_driver_name,old_dispatch_version,new_dispatch_version,reason,task_id,task_title,operator_id,operator_name,created_at FROM dispatch_reassignments WHERE route_id=? ORDER BY created_at DESC"
  } else {
    "SELECT id,route_id,stop_id,old_driver_id,old_driver_name,new_driver_id,new_driver_name,old_dispatch_version,new_dispatch_version,reason,task_id,task_title,operator_id,operator_name,created_at FROM dispatch_reassignments ORDER BY created_at DESC LIMIT 50"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return [] }
  if route_id != "" {
    bind_str(stmt, 1, route_id)
  }
  let out : Array[DispatchReassignment] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      route_id: col_str(stmt, 1),
      stop_id: col_str(stmt, 2),
      old_driver_id: col_int(stmt, 3),
      old_driver_name: col_str(stmt, 4),
      new_driver_id: col_int(stmt, 5),
      new_driver_name: col_str(stmt, 6),
      old_dispatch_version: col_int(stmt, 7),
      new_dispatch_version: col_int(stmt, 8),
      reason: col_str(stmt, 9),
      task_id: col_int(stmt, 10),
      task_title: col_str(stmt, 11),
      operator_id: col_int(stmt, 12),
      operator_name: col_str(stmt, 13),
      created_at: col_str(stmt, 14),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::reorder_route_stops(
  self : Store,
  route_id : String,
  stop_ids : Array[String],
  actor : AuthUser,
) -> DeliveryRoute raise @plugin_kit.ApiFail {
  let route = match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("线路不存在")
  }
  if route.status == "closed" {
    raise @plugin_kit.Conflict("ROUTE_CLOSED", "已关闭线路不可调整站序")
  }
  let now = @plugin_kit.now_iso()
  for i = 0; i < stop_ids.length(); i = i + 1 {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE stops SET seq_no=?, updated_at=? WHERE id=? AND route_id=?",
    )
    bind_int(stmt, 1, i + 1)
    bind_str(stmt, 2, now)
    bind_str(stmt, 3, stop_ids[i])
    bind_str(stmt, 4, route_id)
    step_and_finalize(stmt)
  }
  self.add_audit_log(
    "route",
    route_id,
    "reorder_stops",
    actor.userid,
    actor.nickname,
    "",
    stop_ids.join(","),
    "手工调整停靠站序",
  )
  match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("重排后读取线路失败")
  }
}

///|
pub fn Store::clone_route_template(
  self : Store,
  source_route_id : String,
  new_date : String,
  new_title : String,
  actor : AuthUser,
) -> DeliveryRoute raise @plugin_kit.ApiFail {
  let src = match self.get_route(source_route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("源线路不存在")
  }
  let title = if new_title.trim().to_owned() == "" {
    "\{src.title}（复用）"
  } else {
    new_title
  }
  let created = self.create_route(
    title,
    new_date,
    src.depot_department_id,
    src.depot_name,
    src.zone,
    src.driver_user_id,
    src.driver_name,
    src.vehicle_no,
    "复用自线路 \{src.route_no}",
    "draft",
    false,
    "",
    actor,
  )
  for s in src.stops {
    let lines : Array[(String, String, String, Int64, Int32)] = []
    let mut order_no = "ORD-CLONE-\{s.seq_no}"
    let mut amt = 0L
    for c in s.consignments {
      order_no = "\{c.order_no}-R"
      amt = amt + c.amount_cents
      for l in c.lines {
        lines.push((l.sku, l.item_name, l.unit, l.unit_price_cents, l.dispatched_qty))
      }
    }
    if lines.length() > 0 {
      let _ = self.add_stop_with_consignment(
        created.id,
        s.customer_name,
        s.contact_name,
        s.contact_phone,
        s.address,
        s.zone,
        s.time_window_start,
        s.time_window_end,
        order_no,
        amt,
        1,
        "复用模板停靠点",
        lines,
        actor,
      )
    }
  }
  match self.get_route(created.id) {
    Some(r) => r
    None => created
  }
}

///|
pub fn Store::load_scan_stop(
  self : Store,
  stop_id : String,
  scan_code : String,
  actor : AuthUser,
) -> DeliveryStop raise @plugin_kit.ApiFail {
  let stop = match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("停靠点不存在")
  }
  if !actor.can_dispatch() && stop.driver_user_id != actor.userid {
    raise @plugin_kit.Forbidden("仅分派司机或调度员可执行装车扫码核货")
  }
  if stop.status != "pending" && stop.status != "loaded" {
    raise @plugin_kit.Conflict("INVALID_STATE", "当前站点状态不允许装车核货")
  }
  let now = @plugin_kit.now_iso()
  let code = scan_code.trim().to_owned()
  let mut matched_any = false
  for c in stop.consignments {
    for l in c.lines {
      if code == "" ||
        code == l.sku ||
        code == l.order_no ||
        code == stop.stop_no ||
        code == c.consignment_no {
        matched_any = true
        let stmt_l = prepare_stmt(
          self.conn,
          "UPDATE delivery_lines SET loaded_qty=dispatched_qty, updated_at=? WHERE id=?",
        )
        bind_str(stmt_l, 1, now)
        bind_str(stmt_l, 2, l.id)
        step_and_finalize(stmt_l)
      }
    }
  }
  if !matched_any {
    raise @plugin_kit.BadRequest("SCAN_MISMATCH", "扫码内容「\{code}」未匹配本站任何单号或 SKU")
  }

  // Check if all lines of this stop are loaded
  let refreshed_lines = self.list_lines_for_stop(stop_id)
  let mut all_loaded = true
  for l in refreshed_lines {
    if l.loaded_qty < l.dispatched_qty {
      all_loaded = false
    }
  }
  if all_loaded {
    let stmt_s = prepare_stmt(
      self.conn,
      "UPDATE stops SET status='loaded', loaded_at=?, updated_at=? WHERE id=?",
    )
    bind_str(stmt_s, 1, now)
    bind_str(stmt_s, 2, now)
    bind_str(stmt_s, 3, stop_id)
    step_and_finalize(stmt_s)

    let stmt_r = prepare_stmt(
      self.conn,
      "UPDATE routes SET status='in_transit', updated_at=? WHERE id=? AND status IN ('draft','dispatched','loaded')",
    )
    bind_str(stmt_r, 1, now)
    bind_str(stmt_r, 2, stop.route_id)
    step_and_finalize(stmt_r)
  }

  self.insert_attempt_record(
    stop_id,
    stop.route_id,
    stop.attempts.length() + 1,
    "load_scan",
    actor.userid,
    actor.nickname,
    "",
    "self",
    false,
    "",
    stop.dispatch_version,
    "",
    "",
    if code == "" { "一键装车核货完成" } else { "扫码装车核货：\{code}" },
    "{}",
    now,
  )
  match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("装车后读取站点失败")
  }
}

///|
pub fn Store::arrive_stop(
  self : Store,
  stop_id : String,
  actor : AuthUser,
) -> DeliveryStop raise @plugin_kit.ApiFail {
  let stop = match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("停靠点不存在")
  }
  if !actor.can_dispatch() && stop.driver_user_id != actor.userid {
    raise @plugin_kit.Forbidden("仅分派司机或调度员可打卡到站")
  }
  if stop.status != "pending" && stop.status != "loaded" && stop.status != "arrived" {
    raise @plugin_kit.Conflict("INVALID_STATE", "当前状态无需重复到站打卡")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE stops SET status='arrived', arrived_at=?, updated_at=? WHERE id=?",
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, now)
  bind_str(stmt, 3, stop_id)
  step_and_finalize(stmt)

  let stmt_r = prepare_stmt(
    self.conn,
    "UPDATE routes SET status='in_transit', updated_at=? WHERE id=? AND status IN ('draft','dispatched','loaded')",
  )
  bind_str(stmt_r, 1, now)
  bind_str(stmt_r, 2, stop.route_id)
  step_and_finalize(stmt_r)

  self.insert_attempt_record(
    stop_id,
    stop.route_id,
    stop.attempts.length() + 1,
    "arrive",
    actor.userid,
    actor.nickname,
    "",
    "self",
    false,
    "",
    stop.dispatch_version,
    "",
    "",
    "司机已到达停靠点",
    "{}",
    now,
  )
  match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("到站后读取站点失败")
  }
}

///|
fn compute_pod_input_hash(inp : PodSubmitInput) -> String {
  let buf = StringBuilder()
  buf.write_string("v=")
  buf.write_string(inp.dispatch_version.to_string())
  buf.write_string("|s=")
  buf.write_string(inp.signer_name)
  buf.write_string("|rel=")
  buf.write_string(inp.signer_relation)
  buf.write_string("|proxy=")
  buf.write_string(if inp.is_proxy_sign { "1:" + inp.proxy_reason } else { "0" })
  for l in inp.lines {
    buf.write_string("|")
    buf.write_string(l.line_id)
    buf.write_string(":")
    buf.write_string(l.signed_qty.to_string())
    buf.write_string(",")
    buf.write_string(l.rejected_qty.to_string())
    buf.write_string(",")
    buf.write_string(l.shortage_qty.to_string())
    buf.write_string(",")
    buf.write_string(l.damaged_qty.to_string())
    buf.write_string(",")
    buf.write_string(l.redelivery_qty.to_string())
  }
  @plugin_kit.sha256_hex(@utf8.encode(buf.to_string()))
}

///|
/// Core POD submission with strict dispatch_version + device_event_id idempotency,
/// anti-stale-driver overwrite protection (409), anti-forged-direct-sign check,
/// and strict quantity conservation validation.
pub fn Store::submit_pod(
  self : Store,
  stop_id : String,
  inp : PodSubmitInput,
  actor : AuthUser,
  is_customer_portal~ : Bool = false,
) -> (DeliveryStop, Bool) raise @plugin_kit.ApiFail {
  let stop = match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("停靠点不存在")
  }

  // 1. Check idempotency key FIRST if provided (offline retry with same device_event_id)
  let evt_id = inp.device_event_id.trim().to_owned()
  let payload_hash = compute_pod_input_hash(inp)
  if evt_id != "" {
    let stmt_chk = prepare_stmt(
      self.conn,
      "SELECT payload_hash, response_json FROM device_events WHERE stop_id=? AND device_event_id=?",
    )
    bind_str(stmt_chk, 1, stop_id)
    bind_str(stmt_chk, 2, evt_id)
    let mut found_hash = ""
    let mut found_resp = ""
    if (stmt_chk.step() catch { _ => false }) {
      found_hash = col_str(stmt_chk, 0)
      found_resp = col_str(stmt_chk, 1)
    }
    stmt_chk.finalize() catch { _ => () }
    if found_hash != "" {
      if found_hash != payload_hash {
        raise @plugin_kit.Conflict(
          "IDEMPOTENCY_PAYLOAD_MISMATCH",
          "重复事件号 \{evt_id} 携带了不同载荷，已拒绝执行以防数据篡改",
        )
      }
      // Same device_event_id + same payload -> idempotent return, NEVER double-increment!
      let _ = found_resp
      return (stop, true)
    }
  }

  // 2. Concurrent reassignment / stale driver device protection (409)
  if !is_customer_portal {
    if inp.dispatch_version > 0 && inp.dispatch_version != stop.dispatch_version {
      raise @plugin_kit.Conflict(
        "STALE_DISPATCH_VERSION",
        "站点已改派更新（当前分派版本 v\{stop.dispatch_version}，提交携带 v\{inp.dispatch_version}），旧设备补传已被拒绝以防覆盖新签收",
      )
    }
    if !actor.can_dispatch() && stop.driver_user_id != actor.userid {
      raise @plugin_kit.Conflict(
        "REASSIGNED_DRIVER_MISMATCH",
        "该站点当前分派司机为 \{stop.driver_name}（ID:\{stop.driver_user_id}），您已非当前承运人，提交已被拒绝",
      )
    }
  }

  // 3. Guard against already-cleared stop
  if stop.status == "cleared" {
    raise @plugin_kit.Conflict("STOP_ALREADY_CLEARED", "站点已核清关闭，如需更改请由文员发起客户争议更正记录")
  }

  // 4. Signer & proxy sign enforcement (driver device cannot forge unattributed direct customer sign)
  let signer_name = inp.signer_name.trim().to_owned()
  if signer_name == "" {
    raise @plugin_kit.BadRequest("MISSING_SIGNER", "请填写签收人姓名")
  }
  let rel = if inp.signer_relation.trim().to_owned() == "" {
    "self"
  } else {
    inp.signer_relation.trim().to_owned()
  }
  let is_proxy = inp.is_proxy_sign || rel != "self"
  if is_proxy && inp.proxy_reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest(
      "MISSING_PROXY_REASON",
      "代收或司机设备代签必须显式填写代收关系与代签原因，禁止无痕直签",
    )
  }

  // 5. Validate strict quantity conservation on every delivery line of this stop
  let stop_lines = self.list_lines_for_stop(stop_id)
  if stop_lines.length() == 0 {
    raise @plugin_kit.BadRequest("NO_LINES", "该站点无待配送商品行")
  }
  let input_map : Map[String, PodLineInput] = Map([])
  for li in inp.lines {
    input_map[li.line_id] = li
  }
  if input_map.length() != stop_lines.length() {
    raise @plugin_kit.BadRequest(
      "INCOMPLETE_LINES",
      "请核对并提交该站点全部 \{stop_lines.length()} 条商品行的签收与异常数量",
    )
  }
  for sl in stop_lines {
    match input_map.get(sl.id) {
      None =>
        raise @plugin_kit.BadRequest(
          "MISSING_LINE",
          "缺少商品行 \{sl.sku} 的签收数量",
        )
      Some(li) =>
        match validate_pod_line_quantities(sl.dispatched_qty, li) {
          Ok(_) => ()
          Err(fail) => raise fail
        }
    }
  }

  // 6. Commit inside short SQLite transaction
  let now = @plugin_kit.now_iso()
  let pod_no = if stop.pod_no != "" {
    stop.pod_no
  } else {
    let suffix = (@plugin_kit.now_ms() % 100000L).to_string()
    "POD-\{stop.route_date.replace(old="-", new="")}-\{suffix}"
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  let mut any_signed = false
  let mut any_exception = false
  let mut any_redelivery = false
  let updated_lines : Array[DeliveryLine] = []

  try {
    for sl in stop_lines {
      let li = input_map.get(sl.id).unwrap()
      if li.signed_qty > 0 {
        any_signed = true
      }
      if li.rejected_qty > 0 || li.shortage_qty > 0 || li.damaged_qty > 0 {
        any_exception = true
      }
      if li.redelivery_qty > 0 {
        any_redelivery = true
      }
      let stmt_u = prepare_stmt(
        self.conn,
        "UPDATE delivery_lines SET signed_qty=?, rejected_qty=?, shortage_qty=?, damaged_qty=?, redelivery_qty=?, exception_reason=?, loaded_qty=CASE WHEN loaded_qty=0 THEN dispatched_qty ELSE loaded_qty END, updated_at=? WHERE id=?",
      )
      bind_int(stmt_u, 1, li.signed_qty)
      bind_int(stmt_u, 2, li.rejected_qty)
      bind_int(stmt_u, 3, li.shortage_qty)
      bind_int(stmt_u, 4, li.damaged_qty)
      bind_int(stmt_u, 5, li.redelivery_qty)
      bind_str(stmt_u, 6, li.exception_reason)
      bind_str(stmt_u, 7, now)
      bind_str(stmt_u, 8, sl.id)
      step_and_finalize(stmt_u)

      updated_lines.push({
        ..sl,
        signed_qty: li.signed_qty,
        rejected_qty: li.rejected_qty,
        shortage_qty: li.shortage_qty,
        damaged_qty: li.damaged_qty,
        redelivery_qty: li.redelivery_qty,
        exception_reason: li.exception_reason,
      })
    }

    let next_stop_status = if !any_exception && !any_redelivery {
      "cleared"
    } else if any_signed {
      "partial"
    } else if any_redelivery {
      "redelivery"
    } else {
      "failed"
    }

    let pod_hash = compute_pod_sha256(
      pod_no,
      stop.stop_no,
      now,
      signer_name,
      rel,
      is_proxy,
      inp.proxy_reason,
      updated_lines,
    )

    let merged_photos : Array[String] = []
    for p in stop.photo_ids {
      if !merged_photos.contains(p) {
        merged_photos.push(p)
      }
    }
    for p in inp.photo_ids {
      if !merged_photos.contains(p) {
        merged_photos.push(p)
      }
    }

    let stmt_s = prepare_stmt(
      self.conn,
      "UPDATE stops SET status=?, completed_at=?, arrived_at=CASE WHEN arrived_at='' THEN ? ELSE arrived_at END, loaded_at=CASE WHEN loaded_at='' THEN ? ELSE loaded_at END, pod_no=?, pod_hash=?, signer_name=?, signer_relation=?, is_proxy_sign=?, proxy_reason=?, signature_data=CASE WHEN ?!='' THEN ? ELSE signature_data END, photo_ids_json=?, notes=?, updated_at=? WHERE id=?",
    )
    bind_str(stmt_s, 1, next_stop_status)
    bind_str(stmt_s, 2, now)
    bind_str(stmt_s, 3, now)
    bind_str(stmt_s, 4, now)
    bind_str(stmt_s, 5, pod_no)
    bind_str(stmt_s, 6, pod_hash)
    bind_str(stmt_s, 7, signer_name)
    bind_str(stmt_s, 8, rel)
    bind_bool(stmt_s, 9, is_proxy)
    bind_str(stmt_s, 10, inp.proxy_reason)
    bind_str(stmt_s, 11, inp.signature_data)
    bind_str(stmt_s, 12, inp.signature_data)
    bind_str(stmt_s, 13, encode_photo_ids(merged_photos))
    bind_str(stmt_s, 14, inp.notes)
    bind_str(stmt_s, 15, now)
    bind_str(stmt_s, 16, stop_id)
    step_and_finalize(stmt_s)

    let stmt_r = prepare_stmt(
      self.conn,
      "UPDATE routes SET status='in_transit', updated_at=? WHERE id=? AND status IN ('draft','dispatched','loaded')",
    )
    bind_str(stmt_r, 1, now)
    bind_str(stmt_r, 2, stop.route_id)
    step_and_finalize(stmt_r)

    self.insert_attempt_record(
      stop_id,
      stop.route_id,
      stop.attempts.length() + 1,
      if is_customer_portal { "customer_pod" } else { "pod_submit" },
      actor.userid,
      actor.nickname,
      signer_name,
      rel,
      is_proxy,
      inp.proxy_reason,
      stop.dispatch_version,
      evt_id,
      pod_hash,
      if is_proxy { "代收签收（\{inp.proxy_reason}）" } else { "客户签收提交" },
      "{\"podNo\":\"\{pod_no}\",\"status\":\"\{next_stop_status}\"}",
      now,
    )

    if evt_id != "" {
      let stmt_ev = prepare_stmt(
        self.conn,
        "INSERT INTO device_events(id,stop_id,route_id,device_event_id,dispatch_version,actor_user_id,event_type,payload_hash,response_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      bind_str(stmt_ev, 1, next_id("devt"))
      bind_str(stmt_ev, 2, stop_id)
      bind_str(stmt_ev, 3, stop.route_id)
      bind_str(stmt_ev, 4, evt_id)
      bind_int(stmt_ev, 5, stop.dispatch_version)
      bind_int(stmt_ev, 6, actor.userid)
      bind_str(stmt_ev, 7, if is_customer_portal { "customer_pod" } else { "pod_submit" })
      bind_str(stmt_ev, 8, payload_hash)
      bind_str(stmt_ev, 9, "{\"podNo\":\"\{pod_no}\",\"podHash\":\"\{pod_hash}\"}")
      bind_str(stmt_ev, 10, now)
      step_and_finalize(stmt_ev)
    }

    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  self.add_audit_log(
    "stop",
    stop_id,
    if is_customer_portal { "customer_pod_submit" } else { "pod_submit" },
    actor.userid,
    actor.nickname,
    stop.status,
    pod_no,
    "签收人：\{signer_name}（关系：\{rel}）",
  )

  match self.get_stop(stop_id) {
    Some(s) => (s, false)
    None => raise @plugin_kit.Internal("签收后读取站点失败")
  }
}

///|
/// Return handoff scan clearance: clears pending rejected_qty -> returned_qty.
pub fn Store::record_return_handoff(
  self : Store,
  line_id : String,
  qty : Int32,
  condition : String,
  scan_code : String,
  reason : String,
  actor : AuthUser,
) -> (ReturnHandoff, DeliveryStop) raise @plugin_kit.ApiFail {
  let line = match self.get_line(line_id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("商品行不存在")
  }
  let pending = line.pending_return_qty()
  if qty <= 0 || qty > pending {
    raise @plugin_kit.BadRequest(
      "INVALID_RETURN_QTY",
      "返仓销账数量必须在 1 到 待返仓数量(\{pending}) 之间",
    )
  }
  let stop = match self.get_stop(line.stop_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("站点不存在")
  }
  let now = @plugin_kit.now_iso()
  let new_returned = line.returned_qty + qty

  let stmt_l = prepare_stmt(
    self.conn,
    "UPDATE delivery_lines SET returned_qty=?, updated_at=? WHERE id=?",
  )
  bind_int(stmt_l, 1, new_returned)
  bind_str(stmt_l, 2, now)
  bind_str(stmt_l, 3, line_id)
  step_and_finalize(stmt_l)

  let hid = next_id("rh")
  let suffix = (@plugin_kit.now_ms() % 100000L).to_string()
  let hno = "RH-\{stop.route_date.replace(old="-", new="")}-\{suffix}"
  let cond = if condition == "" { "intact" } else { condition }
  let final_reason = if reason.trim().to_owned() == "" {
    line.exception_reason
  } else {
    reason
  }

  let stmt_rh = prepare_stmt(
    self.conn,
    "INSERT INTO return_handoffs(id,handoff_no,route_id,route_no,stop_id,stop_no,customer_name,line_id,order_no,sku,item_name,qty,condition,reason,scan_code,received_by,received_by_name,exported_to_returns,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_rh, 1, hid)
  bind_str(stmt_rh, 2, hno)
  bind_str(stmt_rh, 3, line.route_id)
  bind_str(stmt_rh, 4, stop.route_no)
  bind_str(stmt_rh, 5, line.stop_id)
  bind_str(stmt_rh, 6, stop.stop_no)
  bind_str(stmt_rh, 7, stop.customer_name)
  bind_str(stmt_rh, 8, line_id)
  bind_str(stmt_rh, 9, line.order_no)
  bind_str(stmt_rh, 10, line.sku)
  bind_str(stmt_rh, 11, line.item_name)
  bind_int(stmt_rh, 12, qty)
  bind_str(stmt_rh, 13, cond)
  bind_str(stmt_rh, 14, final_reason)
  bind_str(stmt_rh, 15, scan_code)
  bind_int(stmt_rh, 16, actor.userid)
  bind_str(stmt_rh, 17, actor.nickname)
  bind_bool(stmt_rh, 18, false)
  bind_str(stmt_rh, 19, now)
  step_and_finalize(stmt_rh)

  // Refresh stop status to 'cleared' if all conservation blockers are resolved
  self.refresh_stop_clearance_status(line.stop_id)

  self.add_audit_log(
    "line",
    line_id,
    "return_handoff",
    actor.userid,
    actor.nickname,
    "returned:\{line.returned_qty}",
    "returned:\{new_returned}",
    "返仓扫码销账 \{qty} \{line.unit}（扫码：\{scan_code}）",
  )

  let handoff : ReturnHandoff = {
    id: hid,
    handoff_no: hno,
    route_id: line.route_id,
    route_no: stop.route_no,
    stop_id: line.stop_id,
    stop_no: stop.stop_no,
    customer_name: stop.customer_name,
    line_id,
    order_no: line.order_no,
    sku: line.sku,
    item_name: line.item_name,
    qty,
    condition: cond,
    reason: final_reason,
    scan_code,
    received_by: actor.userid,
    received_by_name: actor.nickname,
    exported_to_returns: false,
    created_at: now,
  }
  let refreshed_stop = match self.get_stop(line.stop_id) {
    Some(s) => s
    None => stop
  }
  (handoff, refreshed_stop)
}

///|
/// Resolve pending shortage/damage loss on a delivery line (required before route closure).
pub fn Store::resolve_line_loss(
  self : Store,
  line_id : String,
  qty : Int32,
  resolution : String,
  note : String,
  actor : AuthUser,
) -> DeliveryStop raise @plugin_kit.ApiFail {
  let line = match self.get_line(line_id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("商品行不存在")
  }
  let pending = line.pending_loss_qty()
  if qty <= 0 || qty > pending {
    raise @plugin_kit.BadRequest(
      "INVALID_LOSS_QTY",
      "裁决数量必须在 1 到 待裁损失(\{pending}) 之间",
    )
  }
  let res_type = resolution.trim().to_owned()
  if res_type != "carrier_claim" &&
    res_type != "warehouse_short" &&
    res_type != "waived" {
    raise @plugin_kit.BadRequest(
      "INVALID_RESOLUTION",
      "裁决结论仅支持 carrier_claim / warehouse_short / waived",
    )
  }
  if note.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("MISSING_NOTE", "少货/破损裁决必须填写核查说明")
  }
  let now = @plugin_kit.now_iso()
  let new_settled = line.settled_loss_qty + qty
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE delivery_lines SET settled_loss_qty=?, loss_resolution=?, loss_resolution_note=?, updated_at=? WHERE id=?",
  )
  bind_int(stmt, 1, new_settled)
  bind_str(stmt, 2, res_type)
  bind_str(stmt, 3, note)
  bind_str(stmt, 4, now)
  bind_str(stmt, 5, line_id)
  step_and_finalize(stmt)

  self.refresh_stop_clearance_status(line.stop_id)

  self.add_audit_log(
    "line",
    line_id,
    "resolve_loss",
    actor.userid,
    actor.nickname,
    "settled_loss:\{line.settled_loss_qty}",
    "settled_loss:\{new_settled} (\{res_type})",
    note,
  )
  match self.get_stop(line.stop_id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("裁决后读取站点失败")
  }
}

///|
/// Spawn a redelivery stop on a target route carrying ONLY the remaining redelivery_qty
/// linked to parent_line_id / parent_consignment_id (never re-dispatches already-signed qty).
pub fn Store::schedule_redelivery(
  self : Store,
  source_stop_id : String,
  target_route_id : String,
  actor : AuthUser,
) -> DeliveryStop raise @plugin_kit.ApiFail {
  let src_stop = match self.get_stop(source_stop_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("源停靠点不存在")
  }
  let target_route = match self.get_route(target_route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("目标重投线路不存在")
  }
  if target_route.status == "closed" {
    raise @plugin_kit.Conflict("ROUTE_CLOSED", "目标线路已关闭")
  }
  let carry_lines : Array[(DeliveryLine, Int32)] = []
  let mut primary_order = ""
  let mut primary_cgn = ""
  let mut carry_amount = 0L
  for c in src_stop.consignments {
    for l in c.lines {
      if l.redelivery_qty > 0 && !l.redelivery_dispatched {
        carry_lines.push((l, l.redelivery_qty))
        if primary_order == "" {
          primary_order = l.order_no
          primary_cgn = c.id
        }
        carry_amount = carry_amount + l.unit_price_cents * l.redelivery_qty.to_int64()
      }
    }
  }
  if carry_lines.length() == 0 {
    raise @plugin_kit.BadRequest("NO_REDELIVERY_QTY", "该站点没有待重投的剩余数量")
  }

  let now = @plugin_kit.now_iso()
  let next_seq = target_route.stops.length() + 1
  let new_sid = next_id("stp")
  let suffix = (@plugin_kit.now_ms() % 10000L).to_string()
  let new_sno = "STP-RD-\{suffix}-\{next_seq}"

  let stmt_s = prepare_stmt(
    self.conn,
    "INSERT INTO stops(id,route_id,stop_no,seq_no,customer_name,contact_name,contact_phone,address,zone,time_window_start,time_window_end,driver_user_id,driver_name,dispatch_version,status,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_s, 1, new_sid)
  bind_str(stmt_s, 2, target_route_id)
  bind_str(stmt_s, 3, new_sno)
  bind_int(stmt_s, 4, next_seq)
  bind_str(stmt_s, 5, src_stop.customer_name)
  bind_str(stmt_s, 6, src_stop.contact_name)
  bind_str(stmt_s, 7, src_stop.contact_phone)
  bind_str(stmt_s, 8, src_stop.address)
  bind_str(stmt_s, 9, src_stop.zone)
  bind_str(stmt_s, 10, src_stop.time_window_start)
  bind_str(stmt_s, 11, src_stop.time_window_end)
  bind_int(stmt_s, 12, target_route.driver_user_id)
  bind_str(stmt_s, 13, target_route.driver_name)
  bind_int(stmt_s, 14, target_route.dispatch_version)
  bind_str(stmt_s, 15, "pending")
  bind_str(stmt_s, 16, "重投关联原站点 \{src_stop.stop_no}（沿用剩余量，不重复出库）")
  bind_str(stmt_s, 17, now)
  bind_str(stmt_s, 18, now)
  step_and_finalize(stmt_s)

  let new_cid = next_id("cgn")
  let stmt_c = prepare_stmt(
    self.conn,
    "INSERT INTO consignments(id,stop_id,route_id,consignment_no,order_no,source_system,split_seq,parent_consignment_id,amount_cents,currency,status,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(stmt_c, 1, new_cid)
  bind_str(stmt_c, 2, new_sid)
  bind_str(stmt_c, 3, target_route_id)
  bind_str(stmt_c, 4, "CGN-RD-\{suffix}")
  bind_str(stmt_c, 5, primary_order)
  bind_str(stmt_c, 6, "redelivery")
  bind_int(stmt_c, 7, 2)
  bind_str(stmt_c, 8, primary_cgn)
  bind_i64(stmt_c, 9, carry_amount)
  bind_str(stmt_c, 10, "CNY")
  bind_str(stmt_c, 11, "active")
  bind_str(stmt_c, 12, "沿用原单剩余量重投")
  bind_str(stmt_c, 13, now)
  step_and_finalize(stmt_c)

  for pair in carry_lines {
    let (orig, rem_qty) = pair
    self.insert_line_record({
      id: next_id("ln"),
      consignment_id: new_cid,
      stop_id: new_sid,
      route_id: target_route_id,
      order_no: orig.order_no,
      sku: orig.sku,
      item_name: orig.item_name,
      unit: orig.unit,
      unit_price_cents: orig.unit_price_cents,
      dispatched_qty: rem_qty,
      loaded_qty: 0,
      signed_qty: 0,
      rejected_qty: 0,
      returned_qty: 0,
      shortage_qty: 0,
      damaged_qty: 0,
      redelivery_qty: 0,
      redelivery_dispatched: false,
      settled_loss_qty: 0,
      loss_resolution: "none",
      loss_resolution_note: "",
      exception_reason: "",
      parent_line_id: orig.id,
      created_at: now,
      updated_at: now,
    })

    let stmt_mark = prepare_stmt(
      self.conn,
      "UPDATE delivery_lines SET redelivery_dispatched=1, updated_at=? WHERE id=?",
    )
    bind_str(stmt_mark, 1, now)
    bind_str(stmt_mark, 2, orig.id)
    step_and_finalize(stmt_mark)
  }

  self.refresh_stop_clearance_status(source_stop_id)
  self.add_audit_log(
    "stop",
    source_stop_id,
    "schedule_redelivery",
    actor.userid,
    actor.nickname,
    src_stop.status,
    new_sno,
    "沿用剩余量生成重投站点 \{new_sno}（线路 \{target_route.route_no}）",
  )

  match self.get_stop(new_sid) {
    Some(s) => s
    None => raise @plugin_kit.Internal("生成重投站点后读取失败")
  }
}

///|
/// Customer dispute amendment: strictly preserves original POD number and original SHA-256 hash
/// in attempts history, and appends a signed dispute_amendment record with updated quantities.
pub fn Store::append_dispute_amendment(
  self : Store,
  stop_id : String,
  reason : String,
  lines : Array[PodLineInput],
  actor : AuthUser,
) -> DeliveryStop raise @plugin_kit.ApiFail {
  let stop = match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("停靠点不存在")
  }
  if stop.pod_no == "" {
    raise @plugin_kit.BadRequest("NO_POD", "该站点尚未产生回单，无法发起争议更正")
  }
  if reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "客户争议更正必须填写核查依据与原因")
  }
  let stop_lines = self.list_lines_for_stop(stop_id)
  let input_map : Map[String, PodLineInput] = Map([])
  for li in lines {
    input_map[li.line_id] = li
  }
  for sl in stop_lines {
    if input_map.get(sl.id) is Some(li) {
      match validate_pod_line_quantities(sl.dispatched_qty, li) {
        Ok(_) => ()
        Err(fail) => raise fail
      }
      if li.rejected_qty < sl.returned_qty {
        raise @plugin_kit.BadRequest(
          "RETURNED_EXCEEDS_REJECTED",
          "更正后的拒收量不可小于已返仓销账量(\{sl.returned_qty})",
        )
      }
    }
  }

  let now = @plugin_kit.now_iso()
  let updated_lines : Array[DeliveryLine] = []
  for sl in stop_lines {
    match input_map.get(sl.id) {
      Some(li) => {
        let stmt_u = prepare_stmt(
          self.conn,
          "UPDATE delivery_lines SET signed_qty=?, rejected_qty=?, shortage_qty=?, damaged_qty=?, redelivery_qty=?, exception_reason=?, updated_at=? WHERE id=?",
        )
        bind_int(stmt_u, 1, li.signed_qty)
        bind_int(stmt_u, 2, li.rejected_qty)
        bind_int(stmt_u, 3, li.shortage_qty)
        bind_int(stmt_u, 4, li.damaged_qty)
        bind_int(stmt_u, 5, li.redelivery_qty)
        bind_str(stmt_u, 6, li.exception_reason)
        bind_str(stmt_u, 7, now)
        bind_str(stmt_u, 8, sl.id)
        step_and_finalize(stmt_u)
        updated_lines.push({
          ..sl,
          signed_qty: li.signed_qty,
          rejected_qty: li.rejected_qty,
          shortage_qty: li.shortage_qty,
          damaged_qty: li.damaged_qty,
          redelivery_qty: li.redelivery_qty,
        })
      }
      None => updated_lines.push(sl)
    }
  }

  let amend_hash = compute_pod_sha256(
    stop.pod_no + "-AMD",
    stop.stop_no,
    now,
    actor.nickname,
    "amendment",
    false,
    "",
    updated_lines,
  )

  // Preserve original stop.pod_no and stop.pod_hash untouched; append dispute_amendment record!
  self.insert_attempt_record(
    stop_id,
    stop.route_id,
    stop.attempts.length() + 1,
    "dispute_amendment",
    actor.userid,
    actor.nickname,
    stop.signer_name,
    stop.signer_relation,
    stop.is_proxy_sign,
    stop.proxy_reason,
    stop.dispatch_version,
    "",
    amend_hash,
    reason,
    "{\"originalPodNo\":\"\{stop.pod_no}\",\"originalPodHash\":\"\{stop.pod_hash}\"}",
    now,
  )

  self.refresh_stop_clearance_status(stop_id)
  self.add_audit_log(
    "stop",
    stop_id,
    "dispute_amendment",
    actor.userid,
    actor.nickname,
    stop.pod_hash,
    amend_hash,
    "保留原回单 \{stop.pod_no} 并追加更正记录：\{reason}",
  )

  match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.Internal("更正后读取站点失败")
  }
}

///|
fn Store::refresh_stop_clearance_status(self : Store, stop_id : String) -> Unit {
  let stop = match self.get_stop(stop_id) {
    Some(s) => s
    None => return
  }
  if stop.status == "pending" || stop.status == "loaded" || stop.status == "arrived" {
    return
  }
  let now = @plugin_kit.now_iso()
  let next_status = if stop.conservation.can_close { "cleared" } else { "partial" }
  if next_status != stop.status {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE stops SET status=?, updated_at=? WHERE id=?",
    ) catch {
      _ => return
    }
    bind_str(stmt, 1, next_status)
    bind_str(stmt, 2, now)
    bind_str(stmt, 3, stop_id)
    step_and_finalize(stmt) catch { _ => () }
  }
}

///|
/// Strictly enforces quantity conservation & full exception/return clearance before closing a route.
/// Rejects with 409 Conflict listing exact blockers when any stop/line is uncleared.
pub fn Store::close_route(
  self : Store,
  route_id : String,
  actor : AuthUser,
) -> DeliveryRoute raise @plugin_kit.ApiFail {
  let route = match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("线路不存在")
  }
  if route.status == "closed" {
    return route
  }
  if !route.conservation.can_close {
    let detail = route.conservation.blockers.join("；")
    raise @plugin_kit.Conflict(
      "ROUTE_UNCLEARED",
      "存在未核清站点、待返仓拒收或待裁决少货/破损，禁止关闭线路：\{detail}",
    )
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE routes SET status='closed', closed_at=?, closed_by=?, updated_at=? WHERE id=?",
  )
  bind_str(stmt, 1, now)
  bind_int(stmt, 2, actor.userid)
  bind_str(stmt, 3, now)
  bind_str(stmt, 4, route_id)
  step_and_finalize(stmt)

  self.add_audit_log(
    "route",
    route_id,
    "close_route",
    actor.userid,
    actor.nickname,
    route.status,
    "closed",
    "全部站点签收、返仓及少损裁决已核清（发运 \{route.conservation.dispatched_qty} = 签收 \{route.conservation.signed_qty} + 返仓 \{route.conservation.returned_qty} + 已裁损失 \{route.conservation.settled_loss_qty}）",
  )

  match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("关单后读取线路失败")
  }
}

///|
/// List all uncleared return / shortage / redelivery lines across non-closed routes.
pub fn Store::list_uncleared_exceptions(
  self : Store,
) -> Array[Json] {
  let routes = self.list_routes()
  let out : Array[Json] = []
  for r in routes {
    for s in r.stops {
      for c in s.consignments {
        for l in c.lines {
          let p_ret = l.pending_return_qty()
          let p_loss = l.pending_loss_qty()
          let p_redel = if l.redelivery_dispatched { 0 } else { l.redelivery_qty }
          if p_ret > 0 || p_loss > 0 || p_redel > 0 || l.rejected_qty > 0 || l.shortage_qty > 0 || l.damaged_qty > 0 {
            let obj : Map[String, Json] = Map([])
            obj["lineId"] = Json::string(l.id)
            obj["routeId"] = Json::string(r.id)
            obj["routeNo"] = Json::string(r.route_no)
            obj["routeTitle"] = Json::string(r.title)
            obj["routeStatus"] = Json::string(r.status)
            obj["stopId"] = Json::string(s.id)
            obj["stopNo"] = Json::string(s.stop_no)
            obj["customerName"] = Json::string(s.customer_name)
            obj["driverName"] = Json::string(s.driver_name)
            obj["orderNo"] = Json::string(l.order_no)
            obj["sku"] = Json::string(l.sku)
            obj["itemName"] = Json::string(l.item_name)
            obj["unit"] = Json::string(l.unit)
            obj["dispatchedQty"] = Json::number(l.dispatched_qty.to_double())
            obj["signedQty"] = Json::number(l.signed_qty.to_double())
            obj["rejectedQty"] = Json::number(l.rejected_qty.to_double())
            obj["returnedQty"] = Json::number(l.returned_qty.to_double())
            obj["pendingReturnQty"] = Json::number(p_ret.to_double())
            obj["shortageQty"] = Json::number(l.shortage_qty.to_double())
            obj["damagedQty"] = Json::number(l.damaged_qty.to_double())
            obj["settledLossQty"] = Json::number(l.settled_loss_qty.to_double())
            obj["pendingLossQty"] = Json::number(p_loss.to_double())
            obj["redeliveryQty"] = Json::number(p_redel.to_double())
            obj["lossResolution"] = Json::string(l.loss_resolution)
            obj["lossResolutionNote"] = Json::string(l.loss_resolution_note)
            obj["exceptionReason"] = Json::string(l.exception_reason)
            obj["isCleared"] = Json::boolean(p_ret == 0 && p_loss == 0 && p_redel == 0)
            out.push(Json::object(obj))
          }
        }
      }
    }
  }
  out
}

///|
pub fn Store::list_return_handoffs(self : Store) -> Array[ReturnHandoff] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,handoff_no,route_id,route_no,stop_id,stop_no,customer_name,line_id,order_no,sku,item_name,qty,condition,reason,scan_code,received_by,received_by_name,exported_to_returns,created_at FROM return_handoffs ORDER BY created_at DESC",
  ) catch {
    _ => return []
  }
  let out : Array[ReturnHandoff] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      handoff_no: col_str(stmt, 1),
      route_id: col_str(stmt, 2),
      route_no: col_str(stmt, 3),
      stop_id: col_str(stmt, 4),
      stop_no: col_str(stmt, 5),
      customer_name: col_str(stmt, 6),
      line_id: col_str(stmt, 7),
      order_no: col_str(stmt, 8),
      sku: col_str(stmt, 9),
      item_name: col_str(stmt, 10),
      qty: col_int(stmt, 11),
      condition: col_str(stmt, 12),
      reason: col_str(stmt, 13),
      scan_code: col_str(stmt, 14),
      received_by: col_int(stmt, 15),
      received_by_name: col_str(stmt, 16),
      exported_to_returns: col_bool(stmt, 17),
      created_at: col_str(stmt, 18),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Issue a time-limited customer share token for a single stop (stores SHA-256 hash only).
pub async fn Store::create_share_grant(
  self : Store,
  stop_id : String,
  ttl_hours : Int32,
  max_uses : Int32,
  custom_verify_code : String,
  actor : AuthUser,
) -> (ShareGrant, String) raise @plugin_kit.ApiFail {
  let stop = match self.get_stop(stop_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("停靠点不存在")
  }
  let raw_token = @plugin_kit.generate_token(bytes=24)
  let token_hash = @plugin_kit.sha256_hex(@utf8.encode(raw_token))
  let preview = if raw_token.length() >= 8 {
    raw_token[:8].to_owned() + "…"
  } else {
    raw_token
  }
  let verify_code = if custom_verify_code.trim().to_owned() != "" {
    custom_verify_code.trim().to_owned()
  } else if stop.contact_phone.length() >= 4 {
    stop.contact_phone[stop.contact_phone.length() - 4:].to_owned()
  } else {
    "8888"
  }
  let hours = if ttl_hours <= 0 || ttl_hours > 168 { 24 } else { ttl_hours }
  let expires_ms = @plugin_kit.now_ms() + hours.to_int64() * 3_600_000L
  let expires_at = @plugin_kit.format_iso_ms(expires_ms)
  let now = @plugin_kit.now_iso()
  let sid = next_id("shr")
  let max_u = if max_uses <= 0 { 20 } else { max_uses }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO share_grants(id,stop_id,route_id,token_hash,token_preview,verify_code,expires_at,max_uses,used_count,revoked_at,revoked_by,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,0,'',0,?,?)",
  )
  bind_str(stmt, 1, sid)
  bind_str(stmt, 2, stop_id)
  bind_str(stmt, 3, stop.route_id)
  bind_str(stmt, 4, token_hash)
  bind_str(stmt, 5, preview)
  bind_str(stmt, 6, verify_code)
  bind_str(stmt, 7, expires_at)
  bind_int(stmt, 8, max_u)
  bind_int(stmt, 9, actor.userid)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)

  self.add_audit_log(
    "share",
    sid,
    "issue_share",
    actor.userid,
    actor.nickname,
    "",
    "expires:\{expires_at}",
    "为站点 \{stop.stop_no} 签发客户限时二维码令牌",
  )

  let grant : ShareGrant = {
    id: sid,
    stop_id,
    route_id: stop.route_id,
    token_hash,
    token_preview: preview,
    verify_code,
    expires_at,
    max_uses: max_u,
    used_count: 0,
    revoked_at: "",
    revoked_by: 0,
    created_by: actor.userid,
    created_at: now,
  }
  (grant, raw_token)
}

///|
pub fn Store::list_share_grants_for_stop(
  self : Store,
  stop_id : String,
) -> Array[ShareGrant] {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,stop_id,route_id,token_hash,token_preview,verify_code,expires_at,max_uses,used_count,revoked_at,revoked_by,created_by,created_at FROM share_grants WHERE stop_id=? ORDER BY created_at DESC",
  ) catch {
    _ => return []
  }
  bind_str(stmt, 1, stop_id)
  let out : Array[ShareGrant] = []
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      stop_id: col_str(stmt, 1),
      route_id: col_str(stmt, 2),
      token_hash: col_str(stmt, 3),
      token_preview: col_str(stmt, 4),
      verify_code: col_str(stmt, 5),
      expires_at: col_str(stmt, 6),
      max_uses: col_int(stmt, 7),
      used_count: col_int(stmt, 8),
      revoked_at: col_str(stmt, 9),
      revoked_by: col_int(stmt, 10),
      created_by: col_int(stmt, 11),
      created_at: col_str(stmt, 12),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::revoke_share_grant(
  self : Store,
  share_id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE share_grants SET revoked_at=?, revoked_by=? WHERE id=?",
  )
  bind_str(stmt, 1, now)
  bind_int(stmt, 2, actor.userid)
  bind_str(stmt, 3, share_id)
  step_and_finalize(stmt)

  self.add_audit_log(
    "share",
    share_id,
    "revoke_share",
    actor.userid,
    actor.nickname,
    "active",
    "revoked",
    "撤销客户回单分享令牌",
  )
}

///|
/// Resolve a public customer share token.
/// Returns a unified neutral 404/invalid error whether unknown, expired, exhausted, or revoked!
pub fn Store::resolve_public_share_token(
  self : Store,
  raw_token : String,
) -> (ShareGrant, DeliveryStop) raise @plugin_kit.ApiFail {
  let neutral_msg = "该链接无效、已过期或已被撤销"
  let tok = raw_token.trim().to_owned()
  if tok == "" {
    raise @plugin_kit.NotFound(neutral_msg)
  }
  let token_hash = @plugin_kit.sha256_hex(@utf8.encode(tok))
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,stop_id,route_id,token_hash,token_preview,verify_code,expires_at,max_uses,used_count,revoked_at,revoked_by,created_by,created_at FROM share_grants WHERE token_hash=?",
  )
  bind_str(stmt, 1, token_hash)
  let mut grant : ShareGrant? = None
  if (stmt.step() catch { _ => false }) {
    grant = Some({
      id: col_str(stmt, 0),
      stop_id: col_str(stmt, 1),
      route_id: col_str(stmt, 2),
      token_hash: col_str(stmt, 3),
      token_preview: col_str(stmt, 4),
      verify_code: col_str(stmt, 5),
      expires_at: col_str(stmt, 6),
      max_uses: col_int(stmt, 7),
      used_count: col_int(stmt, 8),
      revoked_at: col_str(stmt, 9),
      revoked_by: col_int(stmt, 10),
      created_by: col_int(stmt, 11),
      created_at: col_str(stmt, 12),
    })
  }
  stmt.finalize() catch { _ => () }

  let g = match grant {
    Some(x) => x
    None => raise @plugin_kit.NotFound(neutral_msg)
  }
  if g.revoked_at != "" {
    raise @plugin_kit.NotFound(neutral_msg)
  }
  if g.used_count >= g.max_uses {
    raise @plugin_kit.NotFound(neutral_msg)
  }
  match @plugin_kit.parse_iso_to_ms(g.expires_at) {
    Some(exp_ms) if @plugin_kit.now_ms() > exp_ms =>
      raise @plugin_kit.NotFound(neutral_msg)
    _ => ()
  }
  let stop = match self.get_stop(g.stop_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound(neutral_msg)
  }
  (g, stop)
}

///|
pub fn Store::increment_share_use(self : Store, share_id : String) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE share_grants SET used_count = used_count + 1 WHERE id=?",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, share_id)
  step_and_finalize(stmt) catch { _ => () }
}

///|
/// Parse and optionally import CSV order rows into a route.
/// Columns: customer_name,contact_name,contact_phone,address,zone,time_window,order_no,sku,item_name,unit,unit_price,dispatched_qty
pub fn Store::import_csv_orders(
  self : Store,
  route_id : String,
  csv_text : String,
  commit : Bool,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let rows = parse_csv_rows(csv_text)
  if rows.length() < 2 {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "CSV 文件需包含表头行和至少一行数据")
  }
  let valid_rows : Array[Map[String, String]] = []
  let errors : Array[Json] = []

  for idx = 1; idx < rows.length(); idx = idx + 1 {
    let r = rows[idx]
    let line_no = idx + 1
    if r.length() < 9 {
      let eo : Map[String, Json] = Map([])
      eo["row"] = Json::number(line_no.to_double())
      eo["reason"] = Json::string("列数不足（至少需 9 列：客户、联系人、电话、地址、片区、时间窗、订单号、SKU、商品名）")
      errors.push(Json::object(eo))
      continue
    }
    let customer = r[0]
    let contact = r[1]
    let phone = r[2]
    let address = r[3]
    let zone = r[4]
    let win = r[5]
    let order_no = r[6]
    let sku = r[7]
    let item_name = r[8]
    let unit = if r.length() > 9 && r[9] != "" { r[9] } else { "件" }
    let price_yuan = if r.length() > 10 && r[10] != "" {
      @string.parse_double(r[10]) catch { _ => 0.0 }
    } else {
      0.0
    }
    let qty = if r.length() > 11 && r[11] != "" {
      @string.parse_int(r[11]) catch { _ => 0 }
    } else {
      1
    }
    if customer == "" || order_no == "" || sku == "" || qty <= 0 {
      let eo : Map[String, Json] = Map([])
      eo["row"] = Json::number(line_no.to_double())
      eo["reason"] = Json::string("客户名、订单号、SKU 不能为空且发运量须大于 0")
      errors.push(Json::object(eo))
      continue
    }
    let m : Map[String, String] = Map([])
    m["customer"] = customer
    m["contact"] = contact
    m["phone"] = phone
    m["address"] = address
    m["zone"] = zone
    m["win"] = win
    m["order_no"] = order_no
    m["sku"] = sku
    m["item_name"] = item_name
    m["unit"] = unit
    m["price_cents"] = (price_yuan * 100.0).to_int64().to_string()
    m["qty"] = qty.to_string()
    valid_rows.push(m)
  }

  let mut created_stops : Int32 = 0
  if commit {
    if route_id == "" {
      raise @plugin_kit.BadRequest("MISSING_ROUTE_ID", "提交导入时必须指定目标线路")
    }
    for row in valid_rows {
      let win_raw = row.get("win").unwrap_or("09:00-18:00")
      let parts = win_raw.split("-").collect()
      let w_start = if parts.length() >= 1 && parts[0].to_owned() != "" {
        parts[0].to_owned()
      } else {
        "09:00"
      }
      let w_end = if parts.length() >= 2 && parts[1].to_owned() != "" {
        parts[1].to_owned()
      } else {
        "18:00"
      }
      let price_c = @string.parse_int64(row.get("price_cents").unwrap_or("0")) catch { _ => 0L }
      let qty = @string.parse_int(row.get("qty").unwrap_or("1")) catch { _ => 1 }
      let _ = self.add_stop_with_consignment(
        route_id,
        row.get("customer").unwrap_or(""),
        row.get("contact").unwrap_or(""),
        row.get("phone").unwrap_or(""),
        row.get("address").unwrap_or(""),
        row.get("zone").unwrap_or(""),
        w_start,
        w_end,
        row.get("order_no").unwrap_or(""),
        price_c * qty.to_int64(),
        1,
        "CSV 批量导入",
        [
          (
            row.get("sku").unwrap_or(""),
            row.get("item_name").unwrap_or(""),
            row.get("unit").unwrap_or("件"),
            price_c,
            qty,
          ),
        ],
        actor,
      )
      created_stops = created_stops + 1
    }
  }

  let res : Map[String, Json] = Map([])
  res["committed"] = Json::boolean(commit)
  res["totalRows"] = Json::number((rows.length() - 1).to_double())
  res["validCount"] = Json::number(valid_rows.length().to_double())
  res["errorCount"] = Json::number(errors.length().to_double())
  res["createdStops"] = Json::number(created_stops.to_double())
  res["errors"] = Json::array(errors)
  let preview_arr : Array[Json] = []
  for i = 0; i < valid_rows.length() && i < 20; i = i + 1 {
    let row = valid_rows[i]
    let po : Map[String, Json] = Map([])
    po["customerName"] = Json::string(row.get("customer").unwrap_or(""))
    po["orderNo"] = Json::string(row.get("order_no").unwrap_or(""))
    po["sku"] = Json::string(row.get("sku").unwrap_or(""))
    po["itemName"] = Json::string(row.get("item_name").unwrap_or(""))
    po["qty"] = Json::number((@string.parse_int(row.get("qty").unwrap_or("1")) catch { _ => 1 }).to_double())
    po["address"] = Json::string(row.get("address").unwrap_or(""))
    preview_arr.push(Json::object(po))
  }
  res["preview"] = Json::array(preview_arr)
  Json::object(res)
}

///|
pub fn Store::build_dashboard(
  self : Store,
  user : AuthUser,
  route_date~ : String = "",
) -> Json {
  let routes = if user.can_view_all() {
    self.list_routes(route_date~)
  } else {
    self.list_routes(route_date~, driver_user_id=user.userid)
  }
  let mut total_routes : Int32 = 0
  let mut open_routes : Int32 = 0
  let mut total_stops : Int32 = 0
  let mut completed_stops : Int32 = 0
  let mut pending_stops : Int32 = 0
  let mut dispatched_qty : Int32 = 0
  let mut signed_qty : Int32 = 0
  let mut returned_qty : Int32 = 0
  let mut pending_return_qty : Int32 = 0
  let mut pending_loss_qty : Int32 = 0
  let mut settled_loss_qty : Int32 = 0

  for r in routes {
    total_routes = total_routes + 1
    if r.status != "closed" {
      open_routes = open_routes + 1
    }
    dispatched_qty = dispatched_qty + r.conservation.dispatched_qty
    signed_qty = signed_qty + r.conservation.signed_qty
    returned_qty = returned_qty + r.conservation.returned_qty
    pending_return_qty = pending_return_qty + r.conservation.pending_return_qty
    pending_loss_qty = pending_loss_qty + r.conservation.pending_loss_qty
    settled_loss_qty = settled_loss_qty + r.conservation.settled_loss_qty
    for s in r.stops {
      total_stops = total_stops + 1
      if s.status == "delivered" || s.status == "partial" || s.status == "cleared" {
        completed_stops = completed_stops + 1
      } else {
        pending_stops = pending_stops + 1
      }
    }
  }

  let on_time_pct = if total_stops > 0 {
    (completed_stops * 100) / total_stops
  } else {
    0
  }

  let obj : Map[String, Json] = Map([])
  obj["totalRoutes"] = Json::number(total_routes.to_double())
  obj["openRoutes"] = Json::number(open_routes.to_double())
  obj["totalStops"] = Json::number(total_stops.to_double())
  obj["completedStops"] = Json::number(completed_stops.to_double())
  obj["pendingStops"] = Json::number(pending_stops.to_double())
  obj["dispatchedQty"] = Json::number(dispatched_qty.to_double())
  obj["signedQty"] = Json::number(signed_qty.to_double())
  obj["returnedQty"] = Json::number(returned_qty.to_double())
  obj["pendingReturnQty"] = Json::number(pending_return_qty.to_double())
  obj["pendingLossQty"] = Json::number(pending_loss_qty.to_double())
  obj["settledLossQty"] = Json::number(settled_loss_qty.to_double())
  obj["completionRatePct"] = Json::number(on_time_pct.to_double())
  obj["unclearedCount"] = Json::number(
    (pending_return_qty + pending_loss_qty).to_double(),
  )
  Json::object(obj)
}

///|
pub fn Store::build_analytics(self : Store) -> Json {
  let routes = self.list_routes()
  let driver_map : Map[String, (Int32, Int32, Int32, Int32, Int32, Int32)] = Map([])
  // tuple: (stops, first_pass_ok, pending_pods, dispatched, signed, rejected)
  let route_rows : Array[Json] = []

  for r in routes {
    let mut r_stops : Int32 = 0
    let mut r_first_ok : Int32 = 0
    let mut r_no_pod : Int32 = 0
    let mut r_rejected : Int32 = 0
    for s in r.stops {
      r_stops = r_stops + 1
      let key = if s.driver_name == "" { "未分派" } else { s.driver_name }
      let (ds, df, dn, ddisp, dsign, drej) = driver_map.get(key).unwrap_or((0, 0, 0, 0, 0, 0))
      let is_clean = s.status == "cleared" &&
        s.conservation.pending_return_qty == 0 &&
        s.conservation.returned_qty == 0 &&
        s.conservation.pending_loss_qty == 0
      if is_clean {
        r_first_ok = r_first_ok + 1
      }
      if s.pod_no == "" {
        r_no_pod = r_no_pod + 1
      }
      let s_rej = s.conservation.returned_qty + s.conservation.pending_return_qty
      r_rejected = r_rejected + s_rej
      driver_map[key] = (
        ds + 1,
        df + (if is_clean { 1 } else { 0 }),
        dn + (if s.pod_no == "" { 1 } else { 0 }),
        ddisp + s.conservation.dispatched_qty,
        dsign + s.conservation.signed_qty,
        drej + s_rej,
      )
    }
    let ro : Map[String, Json] = Map([])
    ro["routeId"] = Json::string(r.id)
    ro["routeNo"] = Json::string(r.route_no)
    ro["routeDate"] = Json::string(r.route_date)
    ro["title"] = Json::string(r.title)
    ro["driverName"] = Json::string(r.driver_name)
    ro["status"] = Json::string(r.status)
    ro["stops"] = Json::number(r_stops.to_double())
    ro["firstPassCount"] = Json::number(r_first_ok.to_double())
    ro["missingPodCount"] = Json::number(r_no_pod.to_double())
    ro["dispatchedQty"] = Json::number(r.conservation.dispatched_qty.to_double())
    ro["signedQty"] = Json::number(r.conservation.signed_qty.to_double())
    ro["rejectedQty"] = Json::number(r_rejected.to_double())
    ro["pendingLossQty"] = Json::number(r.conservation.pending_loss_qty.to_double())
    ro["pendingReturnQty"] = Json::number(r.conservation.pending_return_qty.to_double())
    route_rows.push(Json::object(ro))
  }

  let driver_rows : Array[Json] = []
  driver_map.each(fn(name, tup) {
    let (ds, df, dn, ddisp, dsign, drej) = tup
    let o : Map[String, Json] = Map([])
    o["driverName"] = Json::string(name)
    o["stops"] = Json::number(ds.to_double())
    o["firstPassRatePct"] = Json::number(
      (if ds > 0 { df * 100 / ds } else { 0 }).to_double(),
    )
    o["missingPodCount"] = Json::number(dn.to_double())
    o["dispatchedQty"] = Json::number(ddisp.to_double())
    o["signedQty"] = Json::number(dsign.to_double())
    o["rejectedQty"] = Json::number(drej.to_double())
    driver_rows.push(Json::object(o))
  })

  let out : Map[String, Json] = Map([])
  out["byDriver"] = Json::array(driver_rows)
  out["byRoute"] = Json::array(route_rows)
  out["scopeNote"] = Json::string("统计口径：包含全部已创建线路与停靠点，分母为零时界面显示 —")
  Json::object(out)
}
