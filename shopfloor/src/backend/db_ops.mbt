///|
/// Transactional domain operations for Shop Floor:
/// - Versioned process routes (frozen once released) & shifts
/// - Work orders: create, CSV import (preview & commit), release, split lot, pause/resume, close, guarded delete
/// - Operations: scan lookup, claim/assign, material issue, start/pause/resume
/// - Reports: preview (dry-run), idempotent submit with offline version/operator conflict isolation
/// - Transfers: atomic handoff & duplicate-safe scan receive (never skip steps, never double-produce)
/// - Quality Dispositions: release / scrap / rework (spawns rework sub-lot with lineage)
/// - Red-ink Reversals: strictly blocked if downstream has already received or hold already disposed
/// - Display Board Grants: high-entropy token hash, passcode/expiry/revoke, strictly sanitized projection
/// - Analytics: Dashboard, WIP Board, Shift Yield & Rolled FPY, Full Lot Trace

///|
fn Store::lookup_idempotency(
  self : Store,
  idem_key : String,
  endpoint : String,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  if idem_key.trim().to_owned() == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT endpoint, payload_hash, status_code, response_json FROM idempotency_keys WHERE idem_key = ?1",
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, idem_key)
  if (stmt.step() catch { _ => false }) {
    let ep = col_str(stmt, 0)
    let ph = col_str(stmt, 1)
    let sc = col_int(stmt, 2)
    let resp = col_str(stmt, 3)
    if ep != endpoint || ph != payload_hash {
      raise @plugin_kit.Conflict(
        "IDEMPOTENCY_CONFLICT",
        "相同的幂等键被用于不同请求载荷，已拒绝以防重复产单",
      )
    }
    return Some((sc, resp))
  }
  None
}

///|
fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  actor_id : Int32,
  endpoint : String,
  payload_hash : String,
  status_code : Int32,
  response_json : String,
) -> Unit raise @plugin_kit.ApiFail {
  if idem_key.trim().to_owned() == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys (idem_key, actor_id, endpoint, payload_hash, status_code, response_json, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
  )
  bind_str(stmt, 1, idem_key)
  bind_int(stmt, 2, actor_id)
  bind_str(stmt, 3, endpoint)
  bind_str(stmt, 4, payload_hash)
  bind_int(stmt, 5, status_code)
  bind_str(stmt, 6, response_json)
  bind_str(stmt, 7, @plugin_kit.now_iso())
  step_and_finalize(stmt)
}

///|
fn Store::record_offline_conflict(
  self : Store,
  operator_id : Int32,
  operator_name : String,
  device_event_id : String,
  op_id : String,
  lot_id : String,
  lot_no : String,
  payload_json : String,
  reason : String,
) -> OfflineConflict raise @plugin_kit.ApiFail {
  let id = next_id("ocf")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO offline_conflicts (id, operator_id, operator_name, device_event_id, op_id, lot_id, lot_no, payload_json, conflict_reason, status, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'isolated',?10)",
  )
  bind_str(stmt, 1, id)
  bind_int(stmt, 2, operator_id)
  bind_str(stmt, 3, operator_name)
  bind_str(stmt, 4, device_event_id)
  bind_str(stmt, 5, op_id)
  bind_str(stmt, 6, lot_id)
  bind_str(stmt, 7, lot_no)
  bind_str(stmt, 8, payload_json)
  bind_str(stmt, 9, reason)
  bind_str(stmt, 10, now)
  step_and_finalize(stmt)
  {
    id,
    operator_id,
    operator_name,
    device_event_id,
    op_id,
    lot_id,
    lot_no,
    payload_json,
    conflict_reason: reason,
    status: "isolated",
    created_at: now,
  }
}

///|
pub fn Store::dismiss_offline_conflict(
  self : Store,
  conflict_id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT operator_id FROM offline_conflicts WHERE id = ?1",
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, conflict_id)
  if !(stmt.step() catch { _ => false }) {
    raise @plugin_kit.NotFound("离线冲突记录不存在")
  }
  let owner = col_int(stmt, 0)
  if !actor.can_lead() && owner != actor.userid {
    raise @plugin_kit.Forbidden("无权处理其他操作员的隔离冲突记录")
  }
  let upd = prepare_stmt(
    self.conn,
    "UPDATE offline_conflicts SET status = 'dismissed' WHERE id = ?1",
  )
  bind_str(upd, 1, conflict_id)
  step_and_finalize(upd)
  self.log_audit(actor, "dismiss_offline_conflict", "offline_conflict", conflict_id, "isolated", "dismissed", "人工核对后解除隔离")
}

///|
/// Create a new route or a new version of an existing route code.
pub fn Store::create_route(
  self : Store,
  route_code : String,
  product_code : String,
  product_name : String,
  unit : String,
  description : String,
  steps : Array[RouteStepInput],
  actor : AuthUser,
) -> RouteTemplate raise @plugin_kit.ApiFail {
  if !actor.can_plan() {
    raise @plugin_kit.Forbidden("需要计划员或管理员权限才能维护工艺路线")
  }
  let rc = route_code.trim().to_owned()
  let pc = product_code.trim().to_owned()
  let pn = product_name.trim().to_owned()
  if rc == "" || pc == "" || pn == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "工艺编码、产品编码与产品名称不能为空")
  }
  if steps.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_STEPS", "工艺路线至少包含 1 道工序")
  }
  // Find max version for this route_code
  let vstmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(MAX(version), 0) FROM routes WHERE route_code = ?1",
  )
  bind_str(vstmt, 1, rc)
  let max_ver = if (vstmt.step() catch { _ => false }) {
    col_int(vstmt, 0)
  } else {
    0
  }
  vstmt.finalize() catch { _ => () }
  let next_ver = max_ver + 1
  let rid = next_id("rt")
  let now = @plugin_kit.now_iso()
  let u = if unit.trim().to_owned() == "" { "件" } else { unit.trim().to_owned() }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let s = prepare_stmt(
      self.conn,
      "INSERT INTO routes (id, route_code, product_code, product_name, version, unit, qty_precision, status, is_frozen, description, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,0,'active',0,?7,?8,?9)",
    )
    bind_str(s, 1, rid)
    bind_str(s, 2, rc)
    bind_str(s, 3, pc)
    bind_str(s, 4, pn)
    bind_int(s, 5, next_ver)
    bind_str(s, 6, u)
    bind_str(s, 7, description)
    bind_str(s, 8, now)
    bind_str(s, 9, now)
    step_and_finalize(s)

    for idx, st in steps {
      let seq = if st.step_seq > 0 { st.step_seq } else { (idx + 1) * 10 }
      let scode = if st.step_code.trim().to_owned() == "" {
        "OP\{seq}"
      } else {
        st.step_code.trim().to_owned()
      }
      let sname = if st.step_name.trim().to_owned() == "" {
        scode
      } else {
        st.step_name.trim().to_owned()
      }
      let stc = if st.station_code.trim().to_owned() == "" {
        "ST-\{seq}"
      } else {
        st.station_code.trim().to_owned()
      }
      let stn = if st.station_name.trim().to_owned() == "" {
        stc
      } else {
        st.station_name.trim().to_owned()
      }
      let ins = prepare_stmt(
        self.conn,
        "INSERT INTO route_steps (id, route_id, step_seq, step_code, step_name, station_code, station_name, team_dept_id, team_name, std_minutes_per_unit, require_qa, allow_skip, authorized_operator_ids) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)",
      )
      bind_str(ins, 1, next_id("rs"))
      bind_str(ins, 2, rid)
      bind_int(ins, 3, seq)
      bind_str(ins, 4, scode)
      bind_str(ins, 5, sname)
      bind_str(ins, 6, stc)
      bind_str(ins, 7, stn)
      bind_int(ins, 8, st.team_dept_id)
      bind_str(ins, 9, st.team_name)
      bind_int(ins, 10, if st.std_minutes_per_unit > 0 { st.std_minutes_per_unit } else { 10 })
      bind_bool(ins, 11, st.require_qa)
      bind_bool(ins, 12, st.allow_skip)
      bind_str(ins, 13, encode_int_list(st.authorized_operator_ids))
      step_and_finalize(ins)
    }

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.log_audit(actor, "create_route", "route", rid, "", "\{rc} v\{next_ver}", description)
  match self.get_route(rid) {
    Some(r) => r
    None => raise @plugin_kit.Internal("创建工艺路线后读取失败")
  }
}

///|
pub fn Store::toggle_route_status(
  self : Store,
  route_id : String,
  status : String,
  actor : AuthUser,
) -> RouteTemplate raise @plugin_kit.ApiFail {
  if !actor.can_plan() {
    raise @plugin_kit.Forbidden("需要计划员或管理员权限")
  }
  let rt = match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("工艺路线不存在")
  }
  let next_status = if status == "inactive" { "inactive" } else { "active" }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE routes SET status = ?1, updated_at = ?2 WHERE id = ?3",
  )
  bind_str(stmt, 1, next_status)
  bind_str(stmt, 2, @plugin_kit.now_iso())
  bind_str(stmt, 3, route_id)
  step_and_finalize(stmt)
  self.log_audit(actor, "toggle_route", "route", route_id, rt.status, next_status, "")
  self.get_route(route_id).unwrap()
}

///|
pub fn Store::create_shift(
  self : Store,
  shift_code : String,
  shift_name : String,
  start_time : String,
  end_time : String,
  crosses_midnight : Bool,
  timezone : String,
  team_dept_id : Int32,
  team_name : String,
  actor : AuthUser,
) -> ShiftTemplate raise @plugin_kit.ApiFail {
  if !actor.can_plan() {
    raise @plugin_kit.Forbidden("需要计划员或管理员权限")
  }
  let sc = shift_code.trim().to_owned()
  let sn = shift_name.trim().to_owned()
  if sc == "" || sn == "" {
    raise @plugin_kit.BadRequest("MISSING_FIELDS", "班次编码与名称不能为空")
  }
  let sid = next_id("sh")
  let tz = if timezone.trim().to_owned() == "" {
    "Asia/Shanghai"
  } else {
    timezone.trim().to_owned()
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO shifts (id, shift_code, shift_name, start_time, end_time, crosses_midnight, timezone, team_dept_id, team_name, active) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,1)",
  )
  bind_str(stmt, 1, sid)
  bind_str(stmt, 2, sc)
  bind_str(stmt, 3, sn)
  bind_str(stmt, 4, if start_time == "" { "08:00" } else { start_time })
  bind_str(stmt, 5, if end_time == "" { "16:00" } else { end_time })
  bind_bool(stmt, 6, crosses_midnight)
  bind_str(stmt, 7, tz)
  bind_int(stmt, 8, team_dept_id)
  bind_str(stmt, 9, team_name)
  step_and_finalize(stmt)
  self.log_audit(actor, "create_shift", "shift", sid, "", sn, "")
  {
    id: sid,
    shift_code: sc,
    shift_name: sn,
    start_time: if start_time == "" { "08:00" } else { start_time },
    end_time: if end_time == "" { "16:00" } else { end_time },
    crosses_midnight,
    timezone: tz,
    team_dept_id,
    team_name,
    active: true,
  }
}

///|
/// Create a new work order in `planned` state (optionally auto-releasing it).
pub fn Store::create_work_order(
  self : Store,
  wo_no : String,
  route_id : String,
  planned_qty : Int32,
  priority : String,
  team_dept_id : Int32,
  team_name : String,
  shift_id : String,
  shift_name : String,
  shift_date : String,
  due_date : String,
  customer_ref : String,
  notes : String,
  auto_release : Bool,
  actor : AuthUser,
) -> WorkOrder raise @plugin_kit.ApiFail {
  if !actor.can_plan() {
    raise @plugin_kit.Forbidden("需要计划员或管理员权限才能下达生产单")
  }
  if planned_qty <= 0 {
    raise @plugin_kit.BadRequest("INVALID_QTY", "计划数量必须大于 0")
  }
  let rt = match self.get_route(route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("所选工艺路线不存在")
  }
  if rt.status != "active" {
    raise @plugin_kit.BadRequest("ROUTE_INACTIVE", "所选工艺路线已停用，无法开单")
  }
  if rt.steps.length() == 0 {
    raise @plugin_kit.BadRequest("ROUTE_NO_STEPS", "工艺路线无有效工序")
  }
  let wid = next_id("wo")
  let now = @plugin_kit.now_iso()
  let sd = if shift_date.trim().to_owned() == "" {
    today_date_str()
  } else {
    shift_date.trim().to_owned()
  }
  let wno = if wo_no.trim().to_owned() == "" {
    let seq = self.count_table("work_orders") + 101
    "WO-2026-0\{seq}"
  } else {
    wo_no.trim().to_owned()
  }
  let prio = if priority == "urgent" || priority == "high" || priority == "low" {
    priority
  } else {
    "normal"
  }
  let t_dept = if team_dept_id > 0 {
    team_dept_id
  } else {
    rt.steps[0].team_dept_id
  }
  let t_name = if team_name.trim().to_owned() != "" {
    team_name.trim().to_owned()
  } else {
    rt.steps[0].team_name
  }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO work_orders (id, wo_no, product_code, product_name, route_id, route_code, route_version, unit, planned_qty, released_qty, status, priority, team_dept_id, team_name, shift_id, shift_name, shift_date, due_date, customer_ref, pause_reason, version, notes, created_by, created_by_name, created_at, updated_at, closed_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,0,'planned',?10,?11,?12,?13,?14,?15,?16,?17,'',1,?18,?19,?20,?21,?22,'')",
  )
  bind_str(stmt, 1, wid)
  bind_str(stmt, 2, wno)
  bind_str(stmt, 3, rt.product_code)
  bind_str(stmt, 4, rt.product_name)
  bind_str(stmt, 5, rt.id)
  bind_str(stmt, 6, rt.route_code)
  bind_int(stmt, 7, rt.version)
  bind_str(stmt, 8, rt.unit)
  bind_int(stmt, 9, planned_qty)
  bind_str(stmt, 10, prio)
  bind_int(stmt, 11, t_dept)
  bind_str(stmt, 12, t_name)
  bind_str(stmt, 13, shift_id)
  bind_str(stmt, 14, shift_name)
  bind_str(stmt, 15, sd)
  bind_str(stmt, 16, due_date)
  bind_str(stmt, 17, customer_ref)
  bind_str(stmt, 18, notes)
  bind_int(stmt, 19, actor.userid)
  bind_str(stmt, 20, actor.nickname)
  bind_str(stmt, 21, now)
  bind_str(stmt, 22, now)
  step_and_finalize(stmt)

  self.log_audit(actor, "create_work_order", "work_order", wid, "", "planned:\{planned_qty}", notes)

  if auto_release {
    return self.release_work_order(wid, actor)
  }
  self.get_work_order(wid).unwrap()
}

///|
/// Helper to materialize a lot and its serial operations from a route starting at `start_step_seq`.
fn Store::insert_lot_and_ops(
  self : Store,
  wo : WorkOrder,
  rt : RouteTemplate,
  lot_no : String,
  parent_lot_id : String,
  lot_type : String,
  qty : Int32,
  start_step_seq : Int32,
  is_rework : Bool,
  notes : String,
) -> String raise @plugin_kit.ApiFail {
  let lid = next_id("lot")
  let now = @plugin_kit.now_iso()
  let qr = "SF:LOT:\{lot_no}"
  let lstmt = prepare_stmt(
    self.conn,
    "INSERT INTO lots (id, lot_no, wo_id, wo_no, parent_lot_id, lot_type, lot_qty, current_step_seq, status, shift_date, team_dept_id, team_name, qr_code, version, notes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'in_progress',?9,?10,?11,?12,1,?13,?14,?15)",
  )
  bind_str(lstmt, 1, lid)
  bind_str(lstmt, 2, lot_no)
  bind_str(lstmt, 3, wo.id)
  bind_str(lstmt, 4, wo.wo_no)
  bind_str(lstmt, 5, parent_lot_id)
  bind_str(lstmt, 6, lot_type)
  bind_int(lstmt, 7, qty)
  bind_int(lstmt, 8, start_step_seq)
  bind_str(lstmt, 9, wo.shift_date)
  bind_int(lstmt, 10, wo.team_dept_id)
  bind_str(lstmt, 11, wo.team_name)
  bind_str(lstmt, 12, qr)
  bind_str(lstmt, 13, notes)
  bind_str(lstmt, 14, now)
  bind_str(lstmt, 15, now)
  step_and_finalize(lstmt)

  // Filter route steps >= start_step_seq
  let filtered : Array[RouteStep] = []
  for st in rt.steps {
    if st.step_seq >= start_step_seq {
      filtered.push(st)
    }
  }
  let n = filtered.length()
  if n == 0 {
    raise @plugin_kit.BadRequest("INVALID_TARGET_STEP", "目标工序序号不存在于当前工艺路线中")
  }

  for idx, st in filtered {
    let is_first = idx == 0
    let is_term = idx == n - 1
    let recv = if is_first && !is_rework { qty } else { 0 }
    let rwin = if is_first && is_rework { qty } else { 0 }
    let wip = if is_first { qty } else { 0 }
    let ostmt = prepare_stmt(
      self.conn,
      "INSERT INTO operations (id, lot_id, lot_no, lot_type, wo_id, wo_no, product_code, product_name, unit, step_seq, step_code, step_name, station_code, station_name, team_dept_id, team_name, is_terminal, require_qa, status, received_qty, rework_in_qty, material_issued_qty, wip_qty, good_retained_qty, good_transferred_qty, hold_qty, scrap_qty, rework_out_qty, first_pass_inspected, first_pass_good, claimed_by, claimed_by_name, assigned_operator_ids, pause_reason, started_at, last_report_at, version, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,'waiting',?19,?20,0,?21,0,0,0,0,0,0,0,0,'',?22,'','','',1,?23)",
    )
    bind_str(ostmt, 1, next_id("op"))
    bind_str(ostmt, 2, lid)
    bind_str(ostmt, 3, lot_no)
    bind_str(ostmt, 4, lot_type)
    bind_str(ostmt, 5, wo.id)
    bind_str(ostmt, 6, wo.wo_no)
    bind_str(ostmt, 7, wo.product_code)
    bind_str(ostmt, 8, wo.product_name)
    bind_str(ostmt, 9, wo.unit)
    bind_int(ostmt, 10, st.step_seq)
    bind_str(ostmt, 11, st.step_code)
    bind_str(ostmt, 12, st.step_name)
    bind_str(ostmt, 13, st.station_code)
    bind_str(ostmt, 14, st.station_name)
    bind_int(ostmt, 15, st.team_dept_id)
    bind_str(ostmt, 16, st.team_name)
    bind_bool(ostmt, 17, is_term)
    bind_bool(ostmt, 18, st.require_qa)
    bind_int(ostmt, 19, recv)
    bind_int(ostmt, 20, rwin)
    bind_int(ostmt, 21, wip)
    bind_str(ostmt, 22, encode_int_list(st.authorized_operator_ids))
    bind_str(ostmt, 23, now)
    step_and_finalize(ostmt)
  }
  lid
}

///|
/// Release a planned work order: freezes its route version, creates main lot and serial operations.
pub fn Store::release_work_order(
  self : Store,
  wo_id : String,
  actor : AuthUser,
) -> WorkOrder raise @plugin_kit.ApiFail {
  if !actor.can_plan() {
    raise @plugin_kit.Forbidden("需要计划员或管理员权限才能下达生产单")
  }
  let wo = match self.get_work_order(wo_id) {
    Some(w) => w
    None => raise @plugin_kit.NotFound("生产单不存在")
  }
  if wo.status != "planned" {
    raise @plugin_kit.Conflict("INVALID_STATE", "仅计划态生产单允许下达投产（当前状态：\{wo.status}）")
  }
  let rt = match self.get_route(wo.route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("关联工艺路线不存在")
  }
  let now = @plugin_kit.now_iso()
  let lot_no = "LOT-\{wo.wo_no}-A"

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    // Freeze route version once released into production
    let frz = prepare_stmt(
      self.conn,
      "UPDATE routes SET is_frozen = 1, updated_at = ?1 WHERE id = ?2",
    )
    bind_str(frz, 1, now)
    bind_str(frz, 2, rt.id)
    step_and_finalize(frz)

    let _ = self.insert_lot_and_ops(
      wo,
      rt,
      lot_no,
      "",
      "main",
      wo.planned_qty,
      rt.steps[0].step_seq,
      false,
      "生产单下达主批次",
    )

    let upd = prepare_stmt(
      self.conn,
      "UPDATE work_orders SET status = 'released', released_qty = planned_qty, version = version + 1, updated_at = ?1 WHERE id = ?2",
    )
    bind_str(upd, 1, now)
    bind_str(upd, 2, wo.id)
    step_and_finalize(upd)

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  self.log_audit(actor, "release_work_order", "work_order", wo.id, "planned", "released:\{lot_no}", "冻结工艺版本 v\{rt.version}")
  self.get_work_order(wo.id).unwrap()
}

///|
/// Split a lot's unworked WIP at its current operation into a new child split lot with lineage.
pub fn Store::split_lot(
  self : Store,
  parent_lot_id : String,
  split_qty : Int32,
  reason : String,
  actor : AuthUser,
) -> Lot raise @plugin_kit.ApiFail {
  if !actor.can_lead() {
    raise @plugin_kit.Forbidden("需要班组长、计划员或管理员权限才能拆批")
  }
  if split_qty <= 0 {
    raise @plugin_kit.BadRequest("INVALID_SPLIT_QTY", "拆批数量必须大于 0")
  }
  let parent = match self.get_lot(parent_lot_id) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("源批次不存在")
  }
  let wo = match self.get_work_order(parent.wo_id) {
    Some(w) => w
    None => raise @plugin_kit.NotFound("所属生产单不存在")
  }
  let rt = match self.get_route(wo.route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("关联工艺路线不存在")
  }
  // Find first operation with sufficient wip_qty to split
  let mut src_op : Operation? = None
  for op in parent.operations {
    if op.wip_qty > split_qty {
      src_op = Some(op)
      break
    }
  }
  let op = match src_op {
    Some(o) => o
    None =>
      raise @plugin_kit.Conflict(
        "INSUFFICIENT_WIP_FOR_SPLIT",
        "源批次各工序在制余额均不足以拆出 \{split_qty} 件（至少需保留 1 件在原批）",
      )
  }
  let seq_num = wo.lots.length() + 1
  let child_lot_no = "\{parent.lot_no}-S\{seq_num}"
  let now = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  let mut child_id = ""
  try {
    // Decrement parent op's received_qty & wip_qty (or rework_in_qty if rework) so conservation holds!
    let upd_op = if op.received_qty >= split_qty {
      prepare_stmt(
        self.conn,
        "UPDATE operations SET received_qty = received_qty - ?1, wip_qty = wip_qty - ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
      )
    } else {
      prepare_stmt(
        self.conn,
        "UPDATE operations SET rework_in_qty = rework_in_qty - ?1, wip_qty = wip_qty - ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
      )
    }
    bind_int(upd_op, 1, split_qty)
    bind_str(upd_op, 2, now)
    bind_str(upd_op, 3, op.id)
    step_and_finalize(upd_op)

    // Update parent lot qty
    let upd_lot = prepare_stmt(
      self.conn,
      "UPDATE lots SET lot_qty = lot_qty - ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
    )
    bind_int(upd_lot, 1, split_qty)
    bind_str(upd_lot, 2, now)
    bind_str(upd_lot, 3, parent.id)
    step_and_finalize(upd_lot)

    // Create child split lot starting at op.step_seq
    child_id = self.insert_lot_and_ops(
      wo,
      rt,
      child_lot_no,
      parent.id,
      "split",
      split_qty,
      op.step_seq,
      false,
      if reason.trim().to_owned() == "" {
        "由批次 \{parent.lot_no} 拆出"
      } else {
        reason.trim().to_owned()
      },
    )

    // Record lineage link
    let lnk = prepare_stmt(
      self.conn,
      "INSERT INTO lot_links (id, parent_lot_id, parent_lot_no, child_lot_id, child_lot_no, link_type, source_op_id, target_step_seq, qty, reason, created_by, created_by_name, created_at) VALUES (?1,?2,?3,?4,?5,'split',?6,?7,?8,?9,?10,?11,?12)",
    )
    bind_str(lnk, 1, next_id("lnk"))
    bind_str(lnk, 2, parent.id)
    bind_str(lnk, 3, parent.lot_no)
    bind_str(lnk, 4, child_id)
    bind_str(lnk, 5, child_lot_no)
    bind_str(lnk, 6, op.id)
    bind_int(lnk, 7, op.step_seq)
    bind_int(lnk, 8, split_qty)
    bind_str(lnk, 9, reason)
    bind_int(lnk, 10, actor.userid)
    bind_str(lnk, 11, actor.nickname)
    bind_str(lnk, 12, now)
    step_and_finalize(lnk)

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  self.log_audit(actor, "split_lot", "lot", child_id, "\{parent.lot_no}:\{parent.lot_qty}", "\{child_lot_no}:\{split_qty}", reason)
  self.get_lot(child_id).unwrap()
}

///|
/// Delete a work order — strictly blocked if downstream has received any quantity or reports exist!
pub fn Store::delete_work_order(
  self : Store,
  wo_id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.can_plan() {
    raise @plugin_kit.Forbidden("需要计划员或管理员权限才能删除生产单")
  }
  let wo = match self.get_work_order(wo_id) {
    Some(w) => w
    None => raise @plugin_kit.NotFound("生产单不存在")
  }
  // Check downstream received transfers first (explicit PRD blocking rule!)
  let tstmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM transfers WHERE wo_id = ?1 AND status = 'received'",
  )
  bind_str(tstmt, 1, wo.id)
  let recv_trf = if (tstmt.step() catch { _ => false }) {
    col_int(tstmt, 0)
  } else {
    0
  }
  tstmt.finalize() catch { _ => () }
  if recv_trf > 0 {
    raise @plugin_kit.Conflict(
      "DOWNSTREAM_RECEIVED",
      "下游工序已接收流转物料，严禁直接删除上游生产单，请先处理下游差额或走红冲流程",
    )
  }
  // Check any existing reports
  let rstmt = prepare_stmt(
    self.conn,
    "SELECT COUNT(1) FROM reports WHERE wo_id = ?1",
  )
  bind_str(rstmt, 1, wo.id)
  let rep_cnt = if (rstmt.step() catch { _ => false }) {
    col_int(rstmt, 0)
  } else {
    0
  }
  rstmt.finalize() catch { _ => () }
  if rep_cnt > 0 || wo.status != "planned" {
    raise @plugin_kit.Conflict(
      "ORDER_ALREADY_RELEASED",
      "生产单已投产或存在报工记录（状态：\{wo.status}），禁止直接删除",
    )
  }
  let del = prepare_stmt(self.conn, "DELETE FROM work_orders WHERE id = ?1")
  bind_str(del, 1, wo.id)
  step_and_finalize(del)
  self.log_audit(actor, "delete_work_order", "work_order", wo.id, wo.wo_no, "deleted", "")
}

///|
/// Close a work order — strictly gated by conservation.can_close!
pub fn Store::close_work_order(
  self : Store,
  wo_id : String,
  actor : AuthUser,
) -> WorkOrder raise @plugin_kit.ApiFail {
  if !actor.can_lead() {
    raise @plugin_kit.Forbidden("需要班组长、计划员或管理员权限才能关单")
  }
  let wo = match self.get_work_order(wo_id) {
    Some(w) => w
    None => raise @plugin_kit.NotFound("生产单不存在")
  }
  if wo.status == "closed" {
    return wo
  }
  if !wo.conservation.can_close {
    let reason = if wo.conservation.blockers.length() > 0 {
      wo.conservation.blockers[0]
    } else {
      "生产单尚未满足关单守恒条件"
    }
    raise @plugin_kit.Conflict("WORK_ORDER_UNCLEARED", "无法关闭生产单：\{reason}")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE work_orders SET status = 'closed', closed_at = ?1, version = version + 1, updated_at = ?1 WHERE id = ?2",
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, wo.id)
  step_and_finalize(stmt)
  self.log_audit(
    actor,
    "close_work_order",
    "work_order",
    wo.id,
    wo.status,
    "closed:net_good=\{wo.conservation.terminal_net_good_qty}",
    "",
  )
  self.get_work_order(wo.id).unwrap()
}

///|
/// Recompute work order and lot aggregate status after operation mutations.
fn Store::refresh_lot_and_wo_status(
  self : Store,
  lot_id : String,
  wo_id : String,
) -> Unit raise @plugin_kit.ApiFail {
  let ops = self.list_operations_by_lot(lot_id)
  let mut any_paused = false
  let mut any_hold = false
  let mut any_wip = false
  let mut any_retained_non_term = false
  let mut cur_seq : Int32 = 10
  for op in ops {
    if op.status == "paused" {
      any_paused = true
    }
    if op.hold_qty > 0 {
      any_hold = true
    }
    if op.wip_qty > 0 {
      any_wip = true
      cur_seq = op.step_seq
    }
    if !op.is_terminal && op.good_retained_qty > 0 {
      any_retained_non_term = true
    }
  }
  let lot_status = if any_paused {
    "paused"
  } else if any_hold && !any_wip {
    "pending_qa"
  } else if !any_wip && !any_hold && !any_retained_non_term {
    "completed"
  } else {
    "in_progress"
  }
  let now = @plugin_kit.now_iso()
  let u1 = prepare_stmt(
    self.conn,
    "UPDATE lots SET status = ?1, current_step_seq = ?2, updated_at = ?3 WHERE id = ?4",
  )
  bind_str(u1, 1, lot_status)
  bind_int(u1, 2, cur_seq)
  bind_str(u1, 3, now)
  bind_str(u1, 4, lot_id)
  step_and_finalize(u1)

  if self.get_work_order(wo_id) is Some(wo) && wo.status != "closed" {
    let mut wo_paused = false
    for l in wo.lots {
      if l.status == "paused" {
        wo_paused = true
      }
    }
    let next_wo_status = if wo_paused {
      "paused"
    } else if wo.conservation.can_close {
      "completed"
    } else if wo.conservation.total_hold_qty > 0 && wo.conservation.total_wip_qty == 0 {
      "pending_final_qa"
    } else {
      "in_progress"
    }
    let u2 = prepare_stmt(
      self.conn,
      "UPDATE work_orders SET status = ?1, updated_at = ?2 WHERE id = ?3",
    )
    bind_str(u2, 1, next_wo_status)
    bind_str(u2, 2, now)
    bind_str(u2, 3, wo_id)
    step_and_finalize(u2)
  }
}

///|
fn check_operator_authorized(op : Operation, actor : AuthUser) -> Bool {
  if actor.can_lead() {
    return true
  }
  if !actor.can_operate() {
    return false
  }
  if op.assigned_operator_ids.length() == 0 {
    return true
  }
  op.assigned_operator_ids.contains(actor.userid) || op.claimed_by == actor.userid
}

///|
/// Claim / start / assign operators / register partial material on an operation.
pub fn Store::claim_or_start_operation(
  self : Store,
  op_id : String,
  material_add_qty : Int32,
  assign_operator_ids : Array[Int32],
  actor : AuthUser,
) -> Operation raise @plugin_kit.ApiFail {
  let op = match self.get_operation(op_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("工序不存在")
  }
  if !check_operator_authorized(op, actor) {
    raise @plugin_kit.Forbidden("您未被授权操作该工序（\{op.step_code} \{op.step_name}）")
  }
  if op.wip_qty <= 0 && assign_operator_ids.length() == 0 && material_add_qty <= 0 {
    raise @plugin_kit.Conflict("NO_WIP_TO_START", "当前工序暂无待加工在制品，请先接收上游流转件")
  }
  if material_add_qty < 0 {
    raise @plugin_kit.BadRequest("NEGATIVE_MATERIAL", "领料登记数量不可为负数")
  }
  let now = @plugin_kit.now_iso()
  let next_assigned = if assign_operator_ids.length() > 0 && actor.can_lead() {
    assign_operator_ids
  } else {
    op.assigned_operator_ids
  }
  let next_status = if op.wip_qty > 0 { "in_progress" } else { op.status }
  let started = if op.started_at == "" { now } else { op.started_at }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE operations SET status = ?1, claimed_by = ?2, claimed_by_name = ?3, assigned_operator_ids = ?4, material_issued_qty = material_issued_qty + ?5, pause_reason = '', started_at = ?6, version = version + 1, updated_at = ?7 WHERE id = ?8",
  )
  bind_str(stmt, 1, next_status)
  bind_int(stmt, 2, actor.userid)
  bind_str(stmt, 3, actor.nickname)
  bind_str(stmt, 4, encode_int_list(next_assigned))
  bind_int(stmt, 5, material_add_qty)
  bind_str(stmt, 6, started)
  bind_str(stmt, 7, now)
  bind_str(stmt, 8, op.id)
  step_and_finalize(stmt)

  // If resuming from pause, close open downtime event
  if op.status == "paused" {
    let dt = prepare_stmt(
      self.conn,
      "UPDATE downtime_events SET resumed_at = ?1, duration_minutes = CASE WHEN duration_minutes <= 0 THEN 15 ELSE duration_minutes END WHERE op_id = ?2 AND resumed_at = ''",
    )
    bind_str(dt, 1, now)
    bind_str(dt, 2, op.id)
    step_and_finalize(dt)
  }

  self.refresh_lot_and_wo_status(op.lot_id, op.wo_id)
  self.log_audit(actor, "start_operation", "operation", op.id, op.status, next_status, if material_add_qty > 0 { "领料+\{material_add_qty}" } else { "" })
  self.get_operation(op.id).unwrap()
}

///|
/// Pause an operation with category & reason (logs downtime event).
pub fn Store::pause_operation(
  self : Store,
  op_id : String,
  category : String,
  reason : String,
  actor : AuthUser,
) -> Operation raise @plugin_kit.ApiFail {
  let op = match self.get_operation(op_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("工序不存在")
  }
  if !check_operator_authorized(op, actor) {
    raise @plugin_kit.Forbidden("无权暂停该工序")
  }
  let r = reason.trim().to_owned()
  if r == "" {
    raise @plugin_kit.BadRequest("MISSING_PAUSE_REASON", "暂停工序必须填写停机/缺料原因")
  }
  let cat = if category == "shortage" ||
    category == "equipment" ||
    category == "quality" ||
    category == "changeover" {
    category
  } else {
    "other"
  }
  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let u = prepare_stmt(
      self.conn,
      "UPDATE operations SET status = 'paused', pause_reason = ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
    )
    bind_str(u, 1, r)
    bind_str(u, 2, now)
    bind_str(u, 3, op.id)
    step_and_finalize(u)

    let dt = prepare_stmt(
      self.conn,
      "INSERT INTO downtime_events (id, op_id, lot_id, lot_no, wo_id, wo_no, station_code, step_name, category, reason, started_at, resumed_at, duration_minutes, reported_by, reported_by_name) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'',0,?12,?13)",
    )
    bind_str(dt, 1, next_id("dt"))
    bind_str(dt, 2, op.id)
    bind_str(dt, 3, op.lot_id)
    bind_str(dt, 4, op.lot_no)
    bind_str(dt, 5, op.wo_id)
    bind_str(dt, 6, op.wo_no)
    bind_str(dt, 7, op.station_code)
    bind_str(dt, 8, op.step_name)
    bind_str(dt, 9, cat)
    bind_str(dt, 10, r)
    bind_str(dt, 11, now)
    bind_int(dt, 12, actor.userid)
    bind_str(dt, 13, actor.nickname)
    step_and_finalize(dt)

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }
  self.refresh_lot_and_wo_status(op.lot_id, op.wo_id)
  self.log_audit(actor, "pause_operation", "operation", op.id, op.status, "paused", "[\{cat}] \{r}")
  self.get_operation(op.id).unwrap()
}

///|
/// Dry-run preview of a production report (AI & UI safe, never mutates DB).
pub fn Store::preview_report(
  self : Store,
  inp : ReportSubmitInput,
) -> Json raise @plugin_kit.ApiFail {
  let op = match self.get_operation(inp.op_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("工序不存在")
  }
  let valid_res = validate_report_quantities(
    op,
    inp.good_qty,
    inp.hold_qty,
    inp.scrap_qty,
    inp.material_qty,
    inp.defect_reason,
  )
  let total = inp.good_qty + inp.hold_qty + inp.scrap_qty
  let is_rework = op.lot_type == "rework"
  let proj_wip = op.wip_qty - total
  let proj_good_ret = op.good_retained_qty + inp.good_qty
  let proj_hold = op.hold_qty + inp.hold_qty
  let proj_scrap = op.scrap_qty + inp.scrap_qty
  let proj_fpi = if is_rework {
    op.first_pass_inspected
  } else {
    op.first_pass_inspected + total
  }
  let proj_fpg = if is_rework {
    op.first_pass_good
  } else {
    op.first_pass_good + inp.good_qty
  }
  let proj_fpy : Json = if proj_fpi > 0 {
    let rate = (proj_fpg.to_double() / proj_fpi.to_double() * 10000.0 + 0.5)
      .to_int()
      .to_double() /
      10000.0
    Json::number(rate)
  } else {
    Json::null()
  }

  let obj : Map[String, Json] = Map([])
  obj["opId"] = Json::string(op.id)
  obj["lotNo"] = Json::string(op.lot_no)
  obj["woNo"] = Json::string(op.wo_no)
  obj["stepCode"] = Json::string(op.step_code)
  obj["stepName"] = Json::string(op.step_name)
  obj["isRework"] = Json::boolean(is_rework)
  obj["currentWipQty"] = Json::number(op.wip_qty.to_double())
  obj["projectedWipQty"] = Json::number(proj_wip.to_double())
  obj["projectedGoodRetainedQty"] = Json::number(proj_good_ret.to_double())
  obj["projectedHoldQty"] = Json::number(proj_hold.to_double())
  obj["projectedScrapQty"] = Json::number(proj_scrap.to_double())
  obj["projectedStepFpy"] = proj_fpy
  obj["currentVersion"] = Json::number(op.version.to_double())
  match valid_res {
    Ok(_) => {
      obj["valid"] = Json::boolean(true)
      obj["error"] = Json::string("")
    }
    Err(e) => {
      obj["valid"] = Json::boolean(false)
      obj["error"] = Json::string(@plugin_kit.api_fail_message(e))
    }
  }
  Json::object(obj)
}

///|
/// Submit a production report (online or offline_sync).
/// Enforces:
/// - Idempotency by device_event_id + payload hash (duplicate scan/retry NEVER double-produces)
/// - Offline sync strict isolation: rejects version drift or operator mismatch into offline_conflicts,
///   and NEVER auto-releases/transfers to the next operation!
/// - Strict per-operation quantity conservation
/// - Rework reports never inflate first-pass yield counters
pub fn Store::submit_report(
  self : Store,
  inp : ReportSubmitInput,
  actor : AuthUser,
) -> (Report, Operation) raise @plugin_kit.ApiFail {
  let op = match self.get_operation(inp.op_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("工序不存在")
  }
  if !check_operator_authorized(op, actor) {
    raise @plugin_kit.Forbidden("您未被授权报工该工序")
  }

  let payload_hash = compute_report_payload_hash(inp)
  if inp.device_event_id.trim().to_owned() != "" {
    if self.lookup_idempotency(
      inp.device_event_id,
      "submit_report",
      payload_hash,
    ) is Some((_, cached_json)) {
      let parsed = @json.parse(cached_json) catch { _ => Json::null() }
      if parsed is Object(m) {
        let rep_id = json_str(m, "reportId", "")
        if self.get_report(rep_id) is Some(existing_rep) {
          return (existing_rep, self.get_operation(op.id).unwrap())
        }
      }
    }
  }

  // Offline sync strict guardrails:
  // 1. Operator isolation: an offline record created by operator A cannot be synced by operator B.
  // 2. Version snapshot check: if the operation version changed while offline, isolate into offline_conflicts!
  if inp.offline_sync {
    if inp.original_operator_id > 0 && inp.original_operator_id != actor.userid {
      let reason = "离线队列按操作人隔离：该记录归属操作员#\{inp.original_operator_id}，当前登录人#\{actor.userid}无权代同步"
      let _ = self.record_offline_conflict(
        inp.original_operator_id,
        "操作员#\{inp.original_operator_id}",
        inp.device_event_id,
        op.id,
        op.lot_id,
        op.lot_no,
        "{\"goodQty\":\{inp.good_qty},\"holdQty\":\{inp.hold_qty},\"scrapQty\":\{inp.scrap_qty}}",
        reason,
      )
      raise @plugin_kit.Conflict("OFFLINE_OPERATOR_ISOLATION", reason)
    }
    if inp.op_version_snapshot > 0 && inp.op_version_snapshot != op.version {
      let reason = "工序状态在离线期间已变更（快照版本 v\{inp.op_version_snapshot} ≠ 服务端 v\{op.version}），已隔离至冲突列表待人工复核，未释放下一工序"
      let _ = self.record_offline_conflict(
        actor.userid,
        actor.nickname,
        inp.device_event_id,
        op.id,
        op.lot_id,
        op.lot_no,
        "{\"goodQty\":\{inp.good_qty},\"holdQty\":\{inp.hold_qty},\"scrapQty\":\{inp.scrap_qty}}",
        reason,
      )
      raise @plugin_kit.Conflict("OFFLINE_VERSION_CONFLICT", reason)
    }
  }

  if op.status == "paused" {
    raise @plugin_kit.Conflict("OPERATION_PAUSED", "工序处于暂停状态，请先恢复开工后再报工")
  }

  match
    validate_report_quantities(
      op,
      inp.good_qty,
      inp.hold_qty,
      inp.scrap_qty,
      inp.material_qty,
      inp.defect_reason,
    ) {
    Ok(_) => ()
    Err(e) => {
      if inp.offline_sync {
        let _ = self.record_offline_conflict(
          actor.userid,
          actor.nickname,
          inp.device_event_id,
          op.id,
          op.lot_id,
          op.lot_no,
          "{\"goodQty\":\{inp.good_qty},\"holdQty\":\{inp.hold_qty},\"scrapQty\":\{inp.scrap_qty}}",
          @plugin_kit.api_fail_message(e),
        )
      }
      raise e
    }
  }

  let total = inp.good_qty + inp.hold_qty + inp.scrap_qty
  let is_rework = op.lot_type == "rework"
  let fpi_add = if is_rework { 0 } else { total }
  let fpg_add = if is_rework { 0 } else { inp.good_qty }
  let next_wip = op.wip_qty - total
  let next_good_ret = op.good_retained_qty + inp.good_qty
  let next_hold = op.hold_qty + inp.hold_qty
  let next_status = if next_wip == 0 &&
    next_hold == 0 &&
    (op.is_terminal || next_good_ret == 0) {
    "cleared"
  } else if op.good_transferred_qty > 0 {
    "partial_handoff"
  } else {
    "in_progress"
  }

  let rep_id = next_id("rep")
  let rep_seq = self.count_table("reports") + 1
  let rep_no = "RPT-\{today_date_str()}-\{rep_seq}"
  let now = @plugin_kit.now_iso()
  let sd = if inp.shift_date.trim().to_owned() == "" {
    today_date_str()
  } else {
    inp.shift_date.trim().to_owned()
  }
  let src = if inp.offline_sync { "offline_sync" } else { "online" }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO reports (id, report_no, op_id, lot_id, lot_no, wo_id, wo_no, step_seq, step_name, station_code, operator_id, operator_name, shift_id, shift_date, is_rework, good_qty, hold_qty, scrap_qty, material_qty, defect_code, defect_reason, photo_ids_json, notes, device_event_id, op_version_snapshot, source, is_reversed, reversed_by_id, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,0,'',?27)",
    )
    bind_str(ins, 1, rep_id)
    bind_str(ins, 2, rep_no)
    bind_str(ins, 3, op.id)
    bind_str(ins, 4, op.lot_id)
    bind_str(ins, 5, op.lot_no)
    bind_str(ins, 6, op.wo_id)
    bind_str(ins, 7, op.wo_no)
    bind_int(ins, 8, op.step_seq)
    bind_str(ins, 9, op.step_name)
    bind_str(ins, 10, op.station_code)
    bind_int(ins, 11, actor.userid)
    bind_str(ins, 12, actor.nickname)
    bind_str(ins, 13, inp.shift_id)
    bind_str(ins, 14, sd)
    bind_bool(ins, 15, is_rework)
    bind_int(ins, 16, inp.good_qty)
    bind_int(ins, 17, inp.hold_qty)
    bind_int(ins, 18, inp.scrap_qty)
    bind_int(ins, 19, inp.material_qty)
    bind_str(ins, 20, inp.defect_code)
    bind_str(ins, 21, inp.defect_reason)
    bind_str(ins, 22, encode_str_list(inp.photo_ids))
    bind_str(ins, 23, inp.notes)
    bind_str(ins, 24, inp.device_event_id)
    bind_int(ins, 25, op.version)
    bind_str(ins, 26, src)
    bind_str(ins, 27, now)
    step_and_finalize(ins)

    let upd = prepare_stmt(
      self.conn,
      "UPDATE operations SET wip_qty = wip_qty - ?1, good_retained_qty = good_retained_qty + ?2, hold_qty = hold_qty + ?3, scrap_qty = scrap_qty + ?4, material_issued_qty = material_issued_qty + ?5, first_pass_inspected = first_pass_inspected + ?6, first_pass_good = first_pass_good + ?7, status = ?8, claimed_by = CASE WHEN claimed_by = 0 THEN ?9 ELSE claimed_by END, claimed_by_name = CASE WHEN claimed_by_name = '' THEN ?10 ELSE claimed_by_name END, started_at = CASE WHEN started_at = '' THEN ?11 ELSE started_at END, last_report_at = ?11, version = version + 1, updated_at = ?11 WHERE id = ?12 AND version = ?13",
    )
    bind_int(upd, 1, total)
    bind_int(upd, 2, inp.good_qty)
    bind_int(upd, 3, inp.hold_qty)
    bind_int(upd, 4, inp.scrap_qty)
    bind_int(upd, 5, inp.material_qty)
    bind_int(upd, 6, fpi_add)
    bind_int(upd, 7, fpg_add)
    bind_str(upd, 8, next_status)
    bind_int(upd, 9, actor.userid)
    bind_str(upd, 10, actor.nickname)
    bind_str(upd, 11, now)
    bind_str(upd, 12, op.id)
    bind_int(upd, 13, op.version)
    step_and_finalize(upd)

    if inp.device_event_id.trim().to_owned() != "" {
      let cached : Map[String, Json] = Map([])
      cached["reportId"] = Json::string(rep_id)
      self.save_idempotency(
        inp.device_event_id,
        actor.userid,
        "submit_report",
        payload_hash,
        200,
        Json::object(cached).stringify(),
      )
    }

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  self.refresh_lot_and_wo_status(op.lot_id, op.wo_id)
  self.log_audit(
    actor,
    "submit_report",
    "report",
    rep_id,
    "wip:\{op.wip_qty}",
    "good:\{inp.good_qty},hold:\{inp.hold_qty},scrap:\{inp.scrap_qty}",
    inp.notes,
    source=src,
  )
  (self.get_report(rep_id).unwrap(), self.get_operation(op.id).unwrap())
}

///|
/// Hand off good_retained_qty from `from_op_id` to the immediate next serial operation (never skips steps!).
/// If `auto_receive` is true (e.g., direct handoff+receive at bench), receives in the same transaction;
/// otherwise creates an `in_transit` transfer with a scan token for downstream scan-receive.
pub fn Store::handoff_to_next(
  self : Store,
  from_op_id : String,
  qty : Int32,
  auto_receive : Bool,
  device_event_id : String,
  actor : AuthUser,
) -> Transfer raise @plugin_kit.ApiFail {
  if qty <= 0 {
    raise @plugin_kit.BadRequest("INVALID_TRANSFER_QTY", "交接数量必须大于 0")
  }
  let from_op = match self.get_operation(from_op_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("源工序不存在")
  }
  if !check_operator_authorized(from_op, actor) {
    raise @plugin_kit.Forbidden("无权执行该工序的完工交接")
  }
  if from_op.is_terminal {
    raise @plugin_kit.BadRequest("TERMINAL_OP_NO_NEXT", "末道工序无需向下游交接，合格品即计为末站净完工")
  }

  let payload_hash = @plugin_kit.sha256_hex(
    @utf8.encode("\{from_op_id}|\{qty}|\{auto_receive}"),
  )
  if device_event_id.trim().to_owned() != "" {
    if self.lookup_idempotency(device_event_id, "handoff", payload_hash) is Some(
      (_, cached),
    ) {
      let parsed = @json.parse(cached) catch { _ => Json::null() }
      if parsed is Object(m) {
        let tid = json_str(m, "transferId", "")
        if self.get_transfer(tid) is Some(existing) {
          return existing
        }
      }
    }
  }

  if qty > from_op.good_retained_qty {
    raise @plugin_kit.Conflict(
      "INSUFFICIENT_GOOD_TO_HANDOFF",
      "可交接合格余额不足（当前留存 \{from_op.good_retained_qty} 件 < 申请交接 \{qty} 件）",
    )
  }

  // Locate immediate next serial operation (strictly prohibits skipping steps!)
  let lot_ops = self.list_operations_by_lot(from_op.lot_id)
  let mut next_op : Operation? = None
  for op in lot_ops {
    if op.step_seq > from_op.step_seq {
      next_op = Some(op)
      break
    }
  }
  let to_op = match next_op {
    Some(o) => o
    None => raise @plugin_kit.BadRequest("NO_NEXT_OPERATION", "未找到下一道串行工序")
  }

  let trf_id = next_id("trf")
  let seq = self.count_table("transfers") + 1
  let trf_no = "TRF-\{today_date_str()}-\{seq}"
  let scan_token = "SF:TRF:\{trf_no}"
  let now = @plugin_kit.now_iso()
  let from_rem_good = from_op.good_retained_qty - qty
  let from_status = if from_op.wip_qty == 0 &&
    from_op.hold_qty == 0 &&
    from_rem_good == 0 {
    "cleared"
  } else {
    "partial_handoff"
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let u_from = prepare_stmt(
      self.conn,
      "UPDATE operations SET good_retained_qty = good_retained_qty - ?1, good_transferred_qty = good_transferred_qty + ?1, status = ?2, version = version + 1, updated_at = ?3 WHERE id = ?4",
    )
    bind_int(u_from, 1, qty)
    bind_str(u_from, 2, from_status)
    bind_str(u_from, 3, now)
    bind_str(u_from, 4, from_op.id)
    step_and_finalize(u_from)

    let trf_status = if auto_receive { "received" } else { "in_transit" }
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO transfers (id, transfer_no, lot_id, lot_no, wo_id, wo_no, from_op_id, to_op_id, from_step_seq, to_step_seq, from_step_name, to_step_name, qty, status, scan_token, handed_by, handed_by_name, received_by, received_by_name, handed_at, received_at, device_event_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22)",
    )
    bind_str(ins, 1, trf_id)
    bind_str(ins, 2, trf_no)
    bind_str(ins, 3, from_op.lot_id)
    bind_str(ins, 4, from_op.lot_no)
    bind_str(ins, 5, from_op.wo_id)
    bind_str(ins, 6, from_op.wo_no)
    bind_str(ins, 7, from_op.id)
    bind_str(ins, 8, to_op.id)
    bind_int(ins, 9, from_op.step_seq)
    bind_int(ins, 10, to_op.step_seq)
    bind_str(ins, 11, from_op.step_name)
    bind_str(ins, 12, to_op.step_name)
    bind_int(ins, 13, qty)
    bind_str(ins, 14, trf_status)
    bind_str(ins, 15, scan_token)
    bind_int(ins, 16, actor.userid)
    bind_str(ins, 17, actor.nickname)
    bind_int(ins, 18, if auto_receive { actor.userid } else { 0 })
    bind_str(ins, 19, if auto_receive { actor.nickname } else { "" })
    bind_str(ins, 20, now)
    bind_str(ins, 21, if auto_receive { now } else { "" })
    bind_str(ins, 22, device_event_id)
    step_and_finalize(ins)

    if auto_receive {
      let u_to = prepare_stmt(
        self.conn,
        "UPDATE operations SET received_qty = received_qty + ?1, wip_qty = wip_qty + ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
      )
      bind_int(u_to, 1, qty)
      bind_str(u_to, 2, now)
      bind_str(u_to, 3, to_op.id)
      step_and_finalize(u_to)
    }

    if device_event_id.trim().to_owned() != "" {
      let c : Map[String, Json] = Map([])
      c["transferId"] = Json::string(trf_id)
      self.save_idempotency(
        device_event_id,
        actor.userid,
        "handoff",
        payload_hash,
        200,
        Json::object(c).stringify(),
      )
    }

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  self.refresh_lot_and_wo_status(from_op.lot_id, from_op.wo_id)
  self.log_audit(
    actor,
    "handoff_transfer",
    "transfer",
    trf_id,
    "op:\{from_op.step_code}",
    "op:\{to_op.step_code} qty:\{qty}",
    "",
  )
  self.get_transfer(trf_id).unwrap()
}

///|
/// Downstream scan-receive of an in-transit transfer.
/// Duplicate scan of an already-received transfer is strictly idempotent/guarded (NEVER double-produces!).
pub fn Store::receive_transfer(
  self : Store,
  id_or_token : String,
  actor : AuthUser,
) -> (Transfer, Bool) raise @plugin_kit.ApiFail {
  let trf = match self.get_transfer(id_or_token) {
    Some(t) => t
    None => raise @plugin_kit.NotFound("交接单或流转条码不存在")
  }
  let to_op = match self.get_operation(trf.to_op_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("下游接收工序不存在")
  }
  if !check_operator_authorized(to_op, actor) {
    raise @plugin_kit.Forbidden("您未被授权接收下游工序 \{to_op.step_code}")
  }
  if trf.status == "received" {
    // Duplicate scan -> idempotent return with already_received = true, NEVER increments qty again!
    return (trf, true)
  }
  if trf.status != "in_transit" {
    raise @plugin_kit.Conflict("INVALID_TRANSFER_STATE", "该交接单状态不可接收（当前：\{trf.status}）")
  }

  let now = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let u_trf = prepare_stmt(
      self.conn,
      "UPDATE transfers SET status = 'received', received_by = ?1, received_by_name = ?2, received_at = ?3 WHERE id = ?4 AND status = 'in_transit'",
    )
    bind_int(u_trf, 1, actor.userid)
    bind_str(u_trf, 2, actor.nickname)
    bind_str(u_trf, 3, now)
    bind_str(u_trf, 4, trf.id)
    step_and_finalize(u_trf)

    let u_to = prepare_stmt(
      self.conn,
      "UPDATE operations SET received_qty = received_qty + ?1, wip_qty = wip_qty + ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
    )
    bind_int(u_to, 1, trf.qty)
    bind_str(u_to, 2, now)
    bind_str(u_to, 3, to_op.id)
    step_and_finalize(u_to)

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  self.refresh_lot_and_wo_status(trf.lot_id, trf.wo_id)
  self.log_audit(
    actor,
    "receive_transfer",
    "transfer",
    trf.id,
    "in_transit",
    "received:\{trf.qty}",
    "",
  )
  (self.get_transfer(trf.id).unwrap(), false)
}

///|
/// QA disposition on held units (`release` | `scrap` | `rework`).
/// - `release`: moves hold -> good_retained (never inflates first_pass_good)
/// - `scrap`: moves hold -> scrap
/// - `rework`: moves hold -> rework_out, spawns an independent rework sub-lot linked via `lot_links`
///   starting at `target_step_seq` with `rework_in_qty = qty`, `wip_qty = qty`.
pub fn Store::dispose_quality(
  self : Store,
  op_id : String,
  qty : Int32,
  decision : String,
  target_step_seq : Int32,
  defect_code : String,
  defect_reason : String,
  photo_ids : Array[String],
  notes : String,
  actor : AuthUser,
) -> (QualityDisposition, Lot?) raise @plugin_kit.ApiFail {
  if !actor.can_qa() {
    raise @plugin_kit.Forbidden("需要质检员或管理员权限才能执行质量处置")
  }
  if qty <= 0 {
    raise @plugin_kit.BadRequest("INVALID_DISP_QTY", "处置数量必须大于 0")
  }
  if decision != "release" && decision != "scrap" && decision != "rework" {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "处置类型仅支持 release / scrap / rework")
  }
  let op = match self.get_operation(op_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("工序不存在")
  }
  if qty > op.hold_qty {
    raise @plugin_kit.Conflict(
      "INSUFFICIENT_HOLD_QTY",
      "处置数量(\{qty})超出当前待判余额(\{op.hold_qty})",
    )
  }
  let wo = match self.get_work_order(op.wo_id) {
    Some(w) => w
    None => raise @plugin_kit.NotFound("关联生产单不存在")
  }
  let rt = match self.get_route(wo.route_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("关联工艺路线不存在")
  }

  let disp_id = next_id("qd")
  let seq = self.count_table("quality_dispositions") + 1
  let disp_no = "QA-\{today_date_str()}-\{seq}"
  let now = @plugin_kit.now_iso()
  let tgt_seq = if target_step_seq > 0 { target_step_seq } else { op.step_seq }

  let mut rw_lot_id = ""
  let mut rw_lot_no = ""

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    if decision == "release" {
      let u = prepare_stmt(
        self.conn,
        "UPDATE operations SET hold_qty = hold_qty - ?1, good_retained_qty = good_retained_qty + ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
      )
      bind_int(u, 1, qty)
      bind_str(u, 2, now)
      bind_str(u, 3, op.id)
      step_and_finalize(u)
    } else if decision == "scrap" {
      let u = prepare_stmt(
        self.conn,
        "UPDATE operations SET hold_qty = hold_qty - ?1, scrap_qty = scrap_qty + ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
      )
      bind_int(u, 1, qty)
      bind_str(u, 2, now)
      bind_str(u, 3, op.id)
      step_and_finalize(u)
    } else {
      // Rework: decrement hold_qty, increment rework_out_qty, spawn independent rework sub-lot!
      let u = prepare_stmt(
        self.conn,
        "UPDATE operations SET hold_qty = hold_qty - ?1, rework_out_qty = rework_out_qty + ?1, version = version + 1, updated_at = ?2 WHERE id = ?3",
      )
      bind_int(u, 1, qty)
      bind_str(u, 2, now)
      bind_str(u, 3, op.id)
      step_and_finalize(u)

      let rw_seq = wo.lots.length() + 1
      rw_lot_no = "\{op.lot_no}-RW\{rw_seq}"
      rw_lot_id = self.insert_lot_and_ops(
        wo,
        rt,
        rw_lot_no,
        op.lot_id,
        "rework",
        qty,
        tgt_seq,
        true,
        "质检判返工（来源：\{op.step_code}，数量：\{qty}）",
      )

      let lnk = prepare_stmt(
        self.conn,
        "INSERT INTO lot_links (id, parent_lot_id, parent_lot_no, child_lot_id, child_lot_no, link_type, source_op_id, target_step_seq, qty, reason, created_by, created_by_name, created_at) VALUES (?1,?2,?3,?4,?5,'rework',?6,?7,?8,?9,?10,?11,?12)",
      )
      bind_str(lnk, 1, next_id("lnk"))
      bind_str(lnk, 2, op.lot_id)
      bind_str(lnk, 3, op.lot_no)
      bind_str(lnk, 4, rw_lot_id)
      bind_str(lnk, 5, rw_lot_no)
      bind_str(lnk, 6, op.id)
      bind_int(lnk, 7, tgt_seq)
      bind_int(lnk, 8, qty)
      bind_str(lnk, 9, if defect_reason == "" { notes } else { defect_reason })
      bind_int(lnk, 10, actor.userid)
      bind_str(lnk, 11, actor.nickname)
      bind_str(lnk, 12, now)
      step_and_finalize(lnk)
    }

    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO quality_dispositions (id, disp_no, op_id, lot_id, lot_no, wo_id, wo_no, step_seq, step_name, qty, decision, target_step_seq, rework_lot_id, rework_lot_no, defect_code, defect_reason, photo_ids_json, inspector_id, inspector_name, notes, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21)",
    )
    bind_str(ins, 1, disp_id)
    bind_str(ins, 2, disp_no)
    bind_str(ins, 3, op.id)
    bind_str(ins, 4, op.lot_id)
    bind_str(ins, 5, op.lot_no)
    bind_str(ins, 6, op.wo_id)
    bind_str(ins, 7, op.wo_no)
    bind_int(ins, 8, op.step_seq)
    bind_str(ins, 9, op.step_name)
    bind_int(ins, 10, qty)
    bind_str(ins, 11, decision)
    bind_int(ins, 12, if decision == "rework" { tgt_seq } else { 0 })
    bind_str(ins, 13, rw_lot_id)
    bind_str(ins, 14, rw_lot_no)
    bind_str(ins, 15, defect_code)
    bind_str(ins, 16, defect_reason)
    bind_str(ins, 17, encode_str_list(photo_ids))
    bind_int(ins, 18, actor.userid)
    bind_str(ins, 19, actor.nickname)
    bind_str(ins, 20, notes)
    bind_str(ins, 21, now)
    step_and_finalize(ins)

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  self.refresh_lot_and_wo_status(op.lot_id, op.wo_id)
  self.log_audit(
    actor,
    "quality_disposition",
    "quality_disposition",
    disp_id,
    "hold:\{op.hold_qty}",
    "\{decision}:\{qty}",
    defect_reason,
  )
  let disp : QualityDisposition = {
    id: disp_id,
    disp_no,
    op_id: op.id,
    lot_id: op.lot_id,
    lot_no: op.lot_no,
    wo_id: op.wo_id,
    wo_no: op.wo_no,
    step_seq: op.step_seq,
    step_name: op.step_name,
    qty,
    decision,
    target_step_seq: if decision == "rework" { tgt_seq } else { 0 },
    rework_lot_id: rw_lot_id,
    rework_lot_no: rw_lot_no,
    defect_code,
    defect_reason,
    photo_ids,
    inspector_id: actor.userid,
    inspector_name: actor.nickname,
    notes,
    created_at: now,
  }
  let rw_lot = if rw_lot_id != "" { self.get_lot(rw_lot_id) } else { None }
  (disp, rw_lot)
}

///|
/// Apply a red-ink reversal to an existing report.
/// Strictly checks downstream-received protection (`validate_reversal_eligibility`).
pub fn Store::reverse_report(
  self : Store,
  report_id : String,
  reason : String,
  actor : AuthUser,
) -> Reversal raise @plugin_kit.ApiFail {
  if !actor.can_lead() {
    raise @plugin_kit.Forbidden("需要班组长、计划员或管理员权限才能执行红冲")
  }
  let r_text = reason.trim().to_owned()
  if r_text == "" {
    raise @plugin_kit.BadRequest("MISSING_REVERSAL_REASON", "红冲必须填写更正原因")
  }
  let rep = match self.get_report(report_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("报工记录不存在")
  }
  let op = match self.get_operation(rep.op_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("对应工序不存在")
  }

  // Check downstream received qty from transfers originating at this op
  let dstmt = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(qty), 0) FROM transfers WHERE from_op_id = ?1 AND status = 'received'",
  )
  bind_str(dstmt, 1, op.id)
  let downstream_recv = if (dstmt.step() catch { _ => false }) {
    col_int(dstmt, 0)
  } else {
    0
  }
  dstmt.finalize() catch { _ => () }

  match validate_reversal_eligibility(op, rep, downstream_recv) {
    Ok(_) => ()
    Err(e) => raise e
  }

  let rev_id = next_id("rev")
  let seq = self.count_table("reversals") + 1
  let rev_no = "REV-\{today_date_str()}-\{seq}"
  let now = @plugin_kit.now_iso()
  let total = rep.good_qty + rep.hold_qty + rep.scrap_qty
  let fpi_sub = if rep.is_rework { 0 } else { total }
  let fpg_sub = if rep.is_rework { 0 } else { rep.good_qty }

  exec_sql(self.conn, "BEGIN IMMEDIATE;")
  try {
    let ins = prepare_stmt(
      self.conn,
      "INSERT INTO reversals (id, reversal_no, original_report_id, original_report_no, op_id, lot_id, lot_no, wo_id, wo_no, reversed_good_qty, reversed_hold_qty, reversed_scrap_qty, reason, requested_by, requested_by_name, approved_by, approved_by_name, status, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?14,?15,'applied',?16)",
    )
    bind_str(ins, 1, rev_id)
    bind_str(ins, 2, rev_no)
    bind_str(ins, 3, rep.id)
    bind_str(ins, 4, rep.report_no)
    bind_str(ins, 5, op.id)
    bind_str(ins, 6, op.lot_id)
    bind_str(ins, 7, op.lot_no)
    bind_str(ins, 8, op.wo_id)
    bind_str(ins, 9, op.wo_no)
    bind_int(ins, 10, rep.good_qty)
    bind_int(ins, 11, rep.hold_qty)
    bind_int(ins, 12, rep.scrap_qty)
    bind_str(ins, 13, r_text)
    bind_int(ins, 14, actor.userid)
    bind_str(ins, 15, actor.nickname)
    bind_str(ins, 16, now)
    step_and_finalize(ins)

    let u_rep = prepare_stmt(
      self.conn,
      "UPDATE reports SET is_reversed = 1, reversed_by_id = ?1 WHERE id = ?2",
    )
    bind_str(u_rep, 1, rev_id)
    bind_str(u_rep, 2, rep.id)
    step_and_finalize(u_rep)

    let u_op = prepare_stmt(
      self.conn,
      "UPDATE operations SET wip_qty = wip_qty + ?1, good_retained_qty = good_retained_qty - ?2, hold_qty = hold_qty - ?3, scrap_qty = scrap_qty - ?4, first_pass_inspected = CASE WHEN first_pass_inspected >= ?5 THEN first_pass_inspected - ?5 ELSE 0 END, first_pass_good = CASE WHEN first_pass_good >= ?6 THEN first_pass_good - ?6 ELSE 0 END, status = 'in_progress', version = version + 1, updated_at = ?7 WHERE id = ?8",
    )
    bind_int(u_op, 1, total)
    bind_int(u_op, 2, rep.good_qty)
    bind_int(u_op, 3, rep.hold_qty)
    bind_int(u_op, 4, rep.scrap_qty)
    bind_int(u_op, 5, fpi_sub)
    bind_int(u_op, 6, fpg_sub)
    bind_str(u_op, 7, now)
    bind_str(u_op, 8, op.id)
    step_and_finalize(u_op)

    exec_sql(self.conn, "COMMIT;")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK;") catch { _ => () }
      raise e
    }
  }

  self.refresh_lot_and_wo_status(op.lot_id, op.wo_id)
  self.log_audit(
    actor,
    "reverse_report",
    "reversal",
    rev_id,
    rep.report_no,
    "restored_wip:\{total}",
    r_text,
  )
  {
    id: rev_id,
    reversal_no: rev_no,
    original_report_id: rep.id,
    original_report_no: rep.report_no,
    op_id: op.id,
    lot_id: op.lot_id,
    lot_no: op.lot_no,
    wo_id: op.wo_id,
    wo_no: op.wo_no,
    reversed_good_qty: rep.good_qty,
    reversed_hold_qty: rep.hold_qty,
    reversed_scrap_qty: rep.scrap_qty,
    reason: r_text,
    requested_by: actor.userid,
    requested_by_name: actor.nickname,
    approved_by: actor.userid,
    approved_by_name: actor.nickname,
    status: "applied",
    created_at: now,
  }
}

///|
/// Scan lookup by lot barcode (`SF:LOT:...` or `LOT-...`), transfer barcode (`SF:TRF:...` or `TRF-...`), or work order no.
/// Strictly rejects non-shopfloor QR codes (e.g., queue tickets, cabinet codes, rental codes)!
pub fn Store::scan_lookup(self : Store, raw_code : String) -> Json raise @plugin_kit.ApiFail {
  let code = raw_code.trim().to_owned()
  if code == "" {
    raise @plugin_kit.BadRequest("EMPTY_CODE", "请输入或扫描批次码 / 流转码")
  }
  // Reject cross-app QR prefixes explicitly (Batch integration gate!)
  if code.has_prefix("Q:") ||
    code.has_prefix("CAB:") ||
    code.has_prefix("RENT:") ||
    code.has_prefix("POD:") ||
    code.has_prefix("AST:") {
    raise @plugin_kit.BadRequest(
      "UNRECOGNIZED_QR_DOMAIN",
      "该二维码不属于车间报工流转批次，无法用于生产报工",
    )
  }
  if self.get_transfer(code) is Some(trf) {
    let obj : Map[String, Json] = Map([])
    obj["kind"] = Json::string("transfer")
    obj["transfer"] = trf.to_json()
    if self.get_lot(trf.lot_id) is Some(lot) {
      obj["lot"] = lot.to_json()
    }
    return Json::object(obj)
  }
  if self.get_lot(code) is Some(lot) {
    let obj : Map[String, Json] = Map([])
    obj["kind"] = Json::string("lot")
    obj["lot"] = lot.to_json()
    if self.get_work_order(lot.wo_id) is Some(wo) {
      obj["workOrder"] = wo.to_json()
    }
    obj["pendingTransfers"] = Json::array(
      self.list_transfers(lot_id=lot.id, status="in_transit").map(fn(t) {
        t.to_json()
      }),
    )
    return Json::object(obj)
  }
  if self.get_work_order(code) is Some(wo) {
    let obj : Map[String, Json] = Map([])
    obj["kind"] = Json::string("work_order")
    obj["workOrder"] = wo.to_json()
    if wo.lots.length() > 0 {
      obj["lot"] = wo.lots[0].to_json()
    }
    return Json::object(obj)
  }
  raise @plugin_kit.NotFound("未找到匹配的批次码、工单号或工序交接码：\{code}")
}

///|
/// CSV Import for Work Orders (supports dry-run preview and commit with error tracking).
/// Expected header columns: wo_no,route_code,planned_qty,priority,shift_date,due_date,customer_ref,notes,auto_release
pub fn Store::import_work_orders_csv(
  self : Store,
  csv_text : String,
  commit : Bool,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.can_plan() {
    raise @plugin_kit.Forbidden("需要计划员或管理员权限才能批量导入生产单")
  }
  let rows = parse_csv_rows(csv_text)
  if rows.length() <= 1 {
    raise @plugin_kit.BadRequest("EMPTY_CSV", "CSV 文件无有效数据行")
  }
  if rows.length() > 10001 {
    raise @plugin_kit.BadRequest("CSV_TOO_LARGE", "单次导入上限 10,000 行，请拆分后导入")
  }

  let routes = self.list_routes()
  let route_map : Map[String, RouteTemplate] = Map([])
  for r in routes {
    if r.status == "active" && !route_map.contains(r.route_code) {
      route_map[r.route_code] = r
    }
  }

  let mut created = 0
  let mut skipped = 0
  let mut failed = 0
  let results : Array[Json] = []
  let errors : Array[String] = []

  for i in 1..<rows.length() {
    let r = rows[i]
    let wo_no = if r.length() > 0 { r[0].trim().to_owned() } else { "" }
    let rcode = if r.length() > 1 { r[1].trim().to_owned() } else { "" }
    let qty_str = if r.length() > 2 { r[2].trim().to_owned() } else { "0" }
    let prio = if r.length() > 3 && r[3].trim().to_owned() != "" {
      r[3].trim().to_owned()
    } else {
      "normal"
    }
    let sdate = if r.length() > 4 { r[4].trim().to_owned() } else { "" }
    let ddate = if r.length() > 5 { r[5].trim().to_owned() } else { "" }
    let cref = if r.length() > 6 { r[6].trim().to_owned() } else { "" }
    let notes = if r.length() > 7 { r[7].trim().to_owned() } else { "" }
    let auto_rel = r.length() > 8 &&
      (r[8].trim().to_owned().to_lower() == "true" ||
      r[8].trim().to_owned() == "1" ||
      r[8].trim().to_owned().to_lower() == "yes")

    let qty = @string.parse_int(qty_str) catch { _ => -1 }
    let row_obj : Map[String, Json] = Map([])
    row_obj["row"] = Json::number((i + 1).to_double())
    row_obj["woNo"] = Json::string(wo_no)
    row_obj["routeCode"] = Json::string(rcode)
    row_obj["plannedQty"] = Json::number(qty.to_double())

    if wo_no == "" || rcode == "" || qty <= 0 {
      failed = failed + 1
      let msg = "第 \{i + 1} 行：工单号、工艺编码不能为空且数量需 > 0"
      errors.push(msg)
      row_obj["status"] = Json::string("failed")
      row_obj["message"] = Json::string(msg)
      results.push(Json::object(row_obj))
      continue
    }
    let rt = match route_map.get(rcode) {
      Some(v) => v
      None => {
        failed = failed + 1
        let msg = "第 \{i + 1} 行：未找到启用中的工艺路线 \{rcode}"
        errors.push(msg)
        row_obj["status"] = Json::string("failed")
        row_obj["message"] = Json::string(msg)
        results.push(Json::object(row_obj))
        continue
      }
    }
    if self.get_work_order(wo_no) is Some(_) {
      skipped = skipped + 1
      row_obj["status"] = Json::string("skipped")
      row_obj["message"] = Json::string("工单号 \{wo_no} 已存在，已自动去重跳过")
      results.push(Json::object(row_obj))
      continue
    }
    if commit {
      let res = try {
        let _ = self.create_work_order(
          wo_no,
          rt.id,
          qty,
          prio,
          rt.steps[0].team_dept_id,
          rt.steps[0].team_name,
          "sh_day",
          "白班",
          sdate,
          ddate,
          cref,
          notes,
          auto_rel,
          actor,
        )
        Ok(())
      } catch {
        e => Err(@plugin_kit.api_fail_message(e))
      }
      match res {
        Ok(_) => {
          created = created + 1
          row_obj["status"] = Json::string("created")
          row_obj["message"] = Json::string(if auto_rel { "已创建并下达" } else { "已创建计划单" })
        }
        Err(msg) => {
          failed = failed + 1
          errors.push("第 \{i + 1} 行：\{msg}")
          row_obj["status"] = Json::string("failed")
          row_obj["message"] = Json::string(msg)
        }
      }
    } else {
      created = created + 1
      row_obj["status"] = Json::string("valid")
      row_obj["message"] = Json::string("校验通过（匹配工艺 \{rt.route_code} v\{rt.version}）")
    }
    results.push(Json::object(row_obj))
  }

  if commit {
    let imp = prepare_stmt(
      self.conn,
      "INSERT INTO import_runs (id, actor_id, actor_name, total_rows, created_rows, skipped_rows, failed_rows, error_summary, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
    )
    bind_str(imp, 1, next_id("imp"))
    bind_int(imp, 2, actor.userid)
    bind_str(imp, 3, actor.nickname)
    bind_int(imp, 4, rows.length() - 1)
    bind_int(imp, 5, created)
    bind_int(imp, 6, skipped)
    bind_int(imp, 7, failed)
    bind_str(imp, 8, errors.join(" | "))
    bind_str(imp, 9, @plugin_kit.now_iso())
    step_and_finalize(imp) catch { _ => () }
  }

  let out : Map[String, Json] = Map([])
  out["committed"] = Json::boolean(commit)
  out["totalRows"] = Json::number((rows.length() - 1).to_double())
  out["createdRows"] = Json::number(created.to_double())
  out["skippedRows"] = Json::number(skipped.to_double())
  out["failedRows"] = Json::number(failed.to_double())
  out["rows"] = Json::array(results)
  Json::object(out)
}

///|
/// Screen Grants: create, revoke, and fetch strictly sanitized read-only display board projection.
/// Never leaks operator names or customer references on public display boards!
pub async fn Store::create_screen_grant(
  self : Store,
  site_name : String,
  team_dept_id : Int32,
  team_name : String,
  station_code : String,
  expires_at : String,
  passcode : String,
  actor : AuthUser,
) -> (ScreenGrant, String) raise @plugin_kit.ApiFail {
  if !actor.can_lead() {
    raise @plugin_kit.Forbidden("需要班组长、计划员或管理员权限才能签发看板授权")
  }
  let name = if site_name.trim().to_owned() == "" {
    "车间电子看板"
  } else {
    site_name.trim().to_owned()
  }
  let raw_token = @plugin_kit.generate_token(bytes=24)
  let token_hash = @plugin_kit.sha256_hex(@utf8.encode(raw_token))
  let prefix = if raw_token.length() >= 8 {
    raw_token[:8].to_owned()
  } else {
    raw_token
  }
  let pass_hash = if passcode.trim().to_owned() != "" {
    @plugin_kit.sha256_hex(@utf8.encode(passcode.trim().to_owned()))
  } else {
    ""
  }
  let gid = next_id("sg")
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO screen_grants (id, token_hash, token_prefix, site_name, team_dept_id, team_name, station_code, expires_at, revoked_at, passcode_hash, created_by, created_by_name, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'',?9,?10,?11,?12)",
  )
  bind_str(stmt, 1, gid)
  bind_str(stmt, 2, token_hash)
  bind_str(stmt, 3, prefix)
  bind_str(stmt, 4, name)
  bind_int(stmt, 5, team_dept_id)
  bind_str(stmt, 6, team_name)
  bind_str(stmt, 7, station_code)
  bind_str(stmt, 8, expires_at)
  bind_str(stmt, 9, pass_hash)
  bind_int(stmt, 10, actor.userid)
  bind_str(stmt, 11, actor.nickname)
  bind_str(stmt, 12, now)
  step_and_finalize(stmt)

  self.log_audit(actor, "create_screen_grant", "screen_grant", gid, "", name, "")
  let grant : ScreenGrant = {
    id: gid,
    token_prefix: prefix,
    site_name: name,
    team_dept_id,
    team_name,
    station_code,
    expires_at,
    revoked_at: "",
    has_passcode: pass_hash != "",
    created_by: actor.userid,
    created_by_name: actor.nickname,
    created_at: now,
  }
  (grant, raw_token)
}

///|
pub fn Store::revoke_screen_grant(
  self : Store,
  grant_id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.can_lead() {
    raise @plugin_kit.Forbidden("需要班组长、计划员或管理员权限")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE screen_grants SET revoked_at = ?1 WHERE id = ?2",
  )
  bind_str(stmt, 1, now)
  bind_str(stmt, 2, grant_id)
  step_and_finalize(stmt)
  self.log_audit(actor, "revoke_screen_grant", "screen_grant", grant_id, "active", "revoked", "")
}

///|
/// Public read-only display board payload:
/// - Unified neutral error for invalid, expired, or revoked tokens
/// - Strictly omits operator names and customer references!
pub fn Store::get_public_display_board(
  self : Store,
  raw_token : String,
  passcode : String,
) -> Json raise @plugin_kit.ApiFail {
  let token_hash = @plugin_kit.sha256_hex(@utf8.encode(raw_token.trim().to_owned()))
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, site_name, team_dept_id, team_name, station_code, expires_at, revoked_at, passcode_hash FROM screen_grants WHERE token_hash = ?1",
  )
  defer (stmt.finalize() catch { _ => () })
  bind_str(stmt, 1, token_hash)
  if !(stmt.step() catch { _ => false }) {
    raise @plugin_kit.NotFound("该看板链接无效或已过期")
  }
  let site_name = col_str(stmt, 1)
  let team_dept_id = col_int(stmt, 2)
  let team_name = col_str(stmt, 3)
  let station_code = col_str(stmt, 4)
  let expires_at = col_str(stmt, 5)
  let revoked_at = col_str(stmt, 6)
  let pass_hash = col_str(stmt, 7)

  if revoked_at != "" {
    raise @plugin_kit.NotFound("该看板链接无效或已过期")
  }
  if expires_at != "" {
    match @plugin_kit.parse_iso_to_ms(expires_at) {
      Some(exp_ms) if exp_ms < @plugin_kit.now_ms() =>
        raise @plugin_kit.NotFound("该看板链接无效或已过期")
      _ => ()
    }
  }
  if pass_hash != "" {
    let provided = @plugin_kit.sha256_hex(@utf8.encode(passcode.trim().to_owned()))
    if !@plugin_kit.constant_time_eq_str(pass_hash, provided) {
      raise @plugin_kit.Unauthorized("PASSCODE_REQUIRED")
    }
  }

  // Build sanitized station cards (NO operator names, NO customer references!)
  let ops = self.list_all_operations(
    team_dept_id=team_dept_id,
    station_code=station_code,
  )
  let items : Array[Json] = []
  let mut total_wip : Int32 = 0
  let mut total_hold : Int32 = 0
  let mut total_paused : Int32 = 0
  for op in ops {
    if op.status == "cleared" && op.wip_qty == 0 && op.hold_qty == 0 {
      continue
    }
    if op.received_qty + op.rework_in_qty == 0 {
      continue
    }
    total_wip = total_wip + op.wip_qty
    total_hold = total_hold + op.hold_qty
    if op.status == "paused" {
      total_paused = total_paused + 1
    }
    let short_wo = if op.wo_no.length() > 8 {
      op.wo_no[op.wo_no.length() - 8:].to_owned()
    } else {
      op.wo_no
    }
    let o : Map[String, Json] = Map([])
    o["stationCode"] = Json::string(op.station_code)
    o["stationName"] = Json::string(op.station_name)
    o["stepCode"] = Json::string(op.step_code)
    o["stepName"] = Json::string(op.step_name)
    o["shortWoNo"] = Json::string(short_wo)
    o["productCode"] = Json::string(op.product_code)
    o["lotType"] = Json::string(op.lot_type)
    o["unit"] = Json::string(op.unit)
    o["status"] = Json::string(op.status)
    o["wipQty"] = Json::number(op.wip_qty.to_double())
    o["goodQty"] = Json::number((op.good_retained_qty + op.good_transferred_qty).to_double())
    o["holdQty"] = Json::number(op.hold_qty.to_double())
    o["scrapQty"] = Json::number(op.scrap_qty.to_double())
    items.push(Json::object(o))
  }

  let out : Map[String, Json] = Map([])
  out["siteName"] = Json::string(site_name)
  out["teamName"] = Json::string(if team_name == "" { "全车间" } else { team_name })
  out["stationCode"] = Json::string(station_code)
  out["updatedAt"] = Json::string(@plugin_kit.now_iso())
  out["totalWipQty"] = Json::number(total_wip.to_double())
  out["totalHoldQty"] = Json::number(total_hold.to_double())
  out["pausedStations"] = Json::number(total_paused.to_double())
  out["items"] = Json::array(items)
  Json::object(out)
}

///|
/// Dashboard KPI, WIP Board, Shift Yield & Lot Trace queries.
pub fn Store::get_dashboard(self : Store) -> Json {
  let orders = self.list_work_orders()
  let mut active_wos : Int32 = 0
  let mut paused_wos : Int32 = 0
  let mut completed_wos : Int32 = 0
  let mut total_wip : Int32 = 0
  let mut total_hold : Int32 = 0
  let mut total_terminal_good : Int32 = 0
  let mut total_scrap : Int32 = 0
  let mut total_in_transit : Int32 = 0
  let mut sum_fpi : Int32 = 0
  let mut sum_fpg : Int32 = 0

  for wo in orders {
    if wo.status == "in_progress" || wo.status == "released" || wo.status == "pending_final_qa" {
      active_wos = active_wos + 1
    } else if wo.status == "paused" {
      paused_wos = paused_wos + 1
    } else if wo.status == "completed" || wo.status == "closed" {
      completed_wos = completed_wos + 1
    }
    total_wip = total_wip + wo.conservation.total_wip_qty
    total_hold = total_hold + wo.conservation.total_hold_qty
    total_terminal_good = total_terminal_good + wo.conservation.terminal_net_good_qty
    total_scrap = total_scrap + wo.conservation.total_scrap_qty
    total_in_transit = total_in_transit + wo.conservation.total_in_transit_qty
    sum_fpi = sum_fpi + wo.conservation.first_pass_inspected
    sum_fpg = sum_fpg + wo.conservation.first_pass_good
  }

  let overall_fpy : Json = if sum_fpi > 0 {
    let r = (sum_fpg.to_double() / sum_fpi.to_double() * 10000.0 + 0.5)
      .to_int()
      .to_double() /
      10000.0
    Json::number(r)
  } else {
    Json::null()
  }

  let (file_cnt, file_bytes) = self.storage_stats()
  let obj : Map[String, Json] = Map([])
  obj["totalWorkOrders"] = Json::number(orders.length().to_double())
  obj["activeWorkOrders"] = Json::number(active_wos.to_double())
  obj["pausedWorkOrders"] = Json::number(paused_wos.to_double())
  obj["completedWorkOrders"] = Json::number(completed_wos.to_double())
  obj["totalWipQty"] = Json::number(total_wip.to_double())
  obj["totalHoldQty"] = Json::number(total_hold.to_double())
  obj["terminalNetGoodQty"] = Json::number(total_terminal_good.to_double())
  obj["totalScrapQty"] = Json::number(total_scrap.to_double())
  obj["totalInTransitQty"] = Json::number(total_in_transit.to_double())
  obj["overallFpyRate"] = overall_fpy
  obj["firstPassInspected"] = Json::number(sum_fpi.to_double())
  obj["firstPassGood"] = Json::number(sum_fpg.to_double())
  obj["storageFiles"] = Json::number(file_cnt.to_double())
  obj["storageBytes"] = Json::number(file_bytes.to_double())
  obj["storageLimitBytes"] = Json::number(2147483648.0)
  Json::object(obj)
}

///|
pub fn Store::get_wip_board(
  self : Store,
  team_dept_id~ : Int32 = 0,
) -> Json {
  let ops = self.list_all_operations(team_dept_id=team_dept_id)
  let station_order : Array[String] = []
  let station_names : Map[String, String] = Map([])
  let station_teams : Map[String, String] = Map([])
  let station_wip : Map[String, Int32] = Map([])
  let station_hold : Map[String, Int32] = Map([])
  let station_good : Map[String, Int32] = Map([])
  let station_paused : Map[String, Int32] = Map([])
  let station_ops : Map[String, Array[Json]] = Map([])

  let mut max_wip : Int32 = 0
  let mut bottleneck_station = ""

  for op in ops {
    if !station_names.contains(op.station_code) {
      station_order.push(op.station_code)
      station_names[op.station_code] = op.station_name
      station_teams[op.station_code] = op.team_name
      station_ops[op.station_code] = []
    }
    let next_wip = station_wip.get(op.station_code).unwrap_or(0) + op.wip_qty
    station_wip[op.station_code] = next_wip
    station_hold[op.station_code] = station_hold.get(op.station_code).unwrap_or(0) +
      op.hold_qty
    station_good[op.station_code] = station_good.get(op.station_code).unwrap_or(0) +
      op.good_retained_qty
    if op.status == "paused" {
      station_paused[op.station_code] = station_paused
        .get(op.station_code)
        .unwrap_or(0) +
        1
    }
    if op.wip_qty > 0 || op.hold_qty > 0 || op.status == "paused" || op.good_retained_qty > 0 {
      if station_ops.get(op.station_code) is Some(arr) {
        arr.push(op.to_json())
      }
    }
    if next_wip > max_wip {
      max_wip = next_wip
      bottleneck_station = op.station_code
    }
  }

  let stations_arr : Array[Json] = []
  for sc in station_order {
    let wip_v = station_wip.get(sc).unwrap_or(0)
    let hold_v = station_hold.get(sc).unwrap_or(0)
    let good_v = station_good.get(sc).unwrap_or(0)
    let pause_v = station_paused.get(sc).unwrap_or(0)
    let s : Map[String, Json] = Map([])
    s["stationCode"] = Json::string(sc)
    s["stationName"] = Json::string(station_names.get(sc).unwrap_or(sc))
    s["teamName"] = Json::string(station_teams.get(sc).unwrap_or(""))
    s["wipQty"] = Json::number(wip_v.to_double())
    s["holdQty"] = Json::number(hold_v.to_double())
    s["goodRetainedQty"] = Json::number(good_v.to_double())
    s["pausedCount"] = Json::number(pause_v.to_double())
    s["isBottleneck"] = Json::boolean(max_wip > 0 && sc == bottleneck_station)
    s["operations"] = Json::array(station_ops.get(sc).unwrap_or([]))
    stations_arr.push(Json::object(s))
  }

  let out : Map[String, Json] = Map([])
  out["bottleneckStation"] = Json::string(bottleneck_station)
  out["bottleneckWipQty"] = Json::number(max_wip.to_double())
  out["inTransitTransfers"] = Json::array(
    self.list_transfers(status="in_transit").map(fn(t) { t.to_json() }),
  )
  out["stations"] = Json::array(stations_arr)
  Json::object(out)
}

///|
pub fn Store::get_shift_yield(
  self : Store,
  shift_date~ : String = "",
) -> Json {
  let orders = self.list_work_orders()
  let reports = self.list_reports(shift_date=shift_date, limit=500)
  let downtimes = self.list_downtimes()

  let mut terminal_net_good : Int32 = 0
  let mut total_scrap : Int32 = 0
  let mut total_rework_lots : Int32 = 0
  let mut fpi : Int32 = 0
  let mut fpg : Int32 = 0
  let mut wo_count : Int32 = 0

  for wo in orders {
    if shift_date != "" && wo.shift_date != shift_date {
      continue
    }
    if wo.status == "planned" {
      continue
    }
    wo_count = wo_count + 1
    terminal_net_good = terminal_net_good + wo.conservation.terminal_net_good_qty
    total_scrap = total_scrap + wo.conservation.total_scrap_qty
    fpi = fpi + wo.conservation.first_pass_inspected
    fpg = fpg + wo.conservation.first_pass_good
    for l in wo.lots {
      if l.lot_type == "rework" {
        total_rework_lots = total_rework_lots + 1
      }
    }
  }

  let fpy : Json = if fpi > 0 {
    let r = (fpg.to_double() / fpi.to_double() * 10000.0 + 0.5)
      .to_int()
      .to_double() /
      10000.0
    Json::number(r)
  } else {
    Json::null()
  }

  // Group downtime minutes by category
  let dt_cat : Map[String, Int32] = Map([])
  let dt_cnt : Map[String, Int32] = Map([])
  for d in downtimes {
    dt_cat[d.category] = dt_cat.get(d.category).unwrap_or(0) + d.duration_minutes
    dt_cnt[d.category] = dt_cnt.get(d.category).unwrap_or(0) + 1
  }
  let dt_summary : Array[Json] = []
  for cat in ["shortage", "equipment", "quality", "changeover", "other"] {
    let c = dt_cnt.get(cat).unwrap_or(0)
    if c > 0 {
      let o : Map[String, Json] = Map([])
      o["category"] = Json::string(cat)
      o["events"] = Json::number(c.to_double())
      o["minutes"] = Json::number(dt_cat.get(cat).unwrap_or(0).to_double())
      dt_summary.push(Json::object(o))
    }
  }

  let out : Map[String, Json] = Map([])
  out["shiftDate"] = Json::string(if shift_date == "" { "all" } else { shift_date })
  out["sampleScope"] = Json::string("已下达及执行/完工生产单（排除未投产计划单；产量仅计末工序净合格，返工不计入首过率）")
  out["excludedStatuses"] = Json::array([Json::string("planned")])
  out["workOrderCount"] = Json::number(wo_count.to_double())
  out["terminalNetGoodQty"] = Json::number(terminal_net_good.to_double())
  out["totalScrapQty"] = Json::number(total_scrap.to_double())
  out["reworkSubLotCount"] = Json::number(total_rework_lots.to_double())
  out["firstPassInspected"] = Json::number(fpi.to_double())
  out["firstPassGood"] = Json::number(fpg.to_double())
  out["fpyRate"] = fpy
  out["reportCount"] = Json::number(reports.length().to_double())
  out["downtimeByCategory"] = Json::array(dt_summary)
  out["recentReports"] = Json::array(reports.map(fn(r) { r.to_json() }))
  Json::object(out)
}

///|
pub fn Store::get_lot_trace(self : Store, lot_id_or_no : String) -> Json raise @plugin_kit.ApiFail {
  let lot = match self.get_lot(lot_id_or_no) {
    Some(l) => l
    None => raise @plugin_kit.NotFound("未找到指定批次：\{lot_id_or_no}")
  }
  let wo = match self.get_work_order(lot.wo_id) {
    Some(w) => w
    None => raise @plugin_kit.NotFound("关联生产单不存在")
  }
  let out : Map[String, Json] = Map([])
  out["lot"] = lot.to_json()
  out["workOrder"] = wo.to_json()
  out["reports"] = Json::array(
    self.list_reports(lot_id=lot.id).map(fn(r) { r.to_json() }),
  )
  out["transfers"] = Json::array(
    self.list_transfers(lot_id=lot.id).map(fn(t) { t.to_json() }),
  )
  out["dispositions"] = Json::array(
    self.list_dispositions(lot_id=lot.id).map(fn(d) { d.to_json() }),
  )
  out["reversals"] = Json::array(
    self.list_reversals(wo_id=wo.id).map(fn(v) { v.to_json() }),
  )
  out["links"] = Json::array(wo.links.map(fn(l) { l.to_json() }))
  out["conservation"] = wo.conservation.to_json()
  Json::object(out)
}
