///|
/// Core transactional database operations for Item Rental.
/// Implements atomic scheduling locks, bundle full-component locking,
/// overdue physical unit handoff blocking, per-accessory partial return tracking,
/// non-negative deposit ledger, guest-safe projections, CSV import/export, and analytics.

///|
fn Store::write_audit(
  self : Store,
  depot_id : String,
  entity_type : String,
  entity_id : String,
  action : String,
  actor_userid : Int32,
  actor_name : String,
  before_state : String,
  after_state : String,
  reason : String,
  source~ : String = "ui",
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO audit_events(id,scope_depot_id,entity_type,entity_id,action,actor_userid,actor_name,before_state,after_state,diff_json,reason,source,request_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,'{}',?,?,?,?)",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, next_id("aud"))
  bind_str(stmt, 2, depot_id)
  bind_str(stmt, 3, entity_type)
  bind_str(stmt, 4, entity_id)
  bind_str(stmt, 5, action)
  bind_int(stmt, 6, actor_userid)
  bind_str(stmt, 7, actor_name)
  bind_str(stmt, 8, before_state)
  bind_str(stmt, 9, after_state)
  bind_str(stmt, 10, reason)
  bind_str(stmt, 11, source)
  bind_str(stmt, 12, next_id("req"))
  bind_str(stmt, 13, @plugin_kit.now_iso())
  step_and_finalize(stmt) catch { _ => () }
}

///|
fn Store::enqueue_outbox(
  self : Store,
  event_type : String,
  dedupe_key : String,
  recipient_userid : Int32,
  group_dialog_id : Int32,
  channel : String,
  payload : Json,
) -> Unit {
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO outbox(id,event_type,dedupe_key,recipient_userid,group_dialog_id,channel,payload_json,status,attempts,next_retry_ms,last_error,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'pending',0,0,'',?,?)",
  ) catch {
    _ => return
  }
  let now_str = @plugin_kit.now_iso()
  bind_str(stmt, 1, next_id("obx"))
  bind_str(stmt, 2, event_type)
  bind_str(stmt, 3, dedupe_key)
  bind_int(stmt, 4, recipient_userid)
  bind_int(stmt, 5, group_dialog_id)
  bind_str(stmt, 6, channel)
  bind_str(stmt, 7, payload.stringify())
  bind_str(stmt, 8, now_str)
  bind_str(stmt, 9, now_str)
  step_and_finalize(stmt) catch { _ => () }
}

///|
pub fn Store::check_idempotency(
  self : Store,
  idem_key : String,
  route : String,
  payload_hash : String,
) -> (Int32, Json)? raise @plugin_kit.ApiFail {
  if idem_key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT route,payload_hash,status_code,response_json FROM idempotency_keys WHERE idem_key = ?",
  )
  bind_str(stmt, 1, idem_key)
  let found = stmt.step() catch { _ => false }
  if !found {
    finish_stmt(stmt)
    return None
  }
  let stored_route = col_str(stmt, 0)
  let stored_hash = col_str(stmt, 1)
  let status_code = col_int(stmt, 2)
  let resp_raw = col_str(stmt, 3)
  finish_stmt(stmt)
  if stored_route != route || stored_hash != payload_hash {
    raise @plugin_kit.Conflict(
      "IDEMPOTENCY_CONFLICT",
      "幂等键已被用于不同的请求内容，请重新生成后提交",
    )
  }
  let parsed = @json.parse(resp_raw) catch { _ => Json::object(Map([])) }
  Some((status_code, parsed))
}

///|
pub fn Store::save_idempotency(
  self : Store,
  idem_key : String,
  route : String,
  payload_hash : String,
  status_code : Int32,
  response : Json,
) -> Unit {
  if idem_key == "" {
    return
  }
  let stmt = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys(idem_key,route,payload_hash,status_code,response_json,created_at) VALUES(?,?,?,?,?,?)",
  ) catch {
    _ => return
  }
  bind_str(stmt, 1, idem_key)
  bind_str(stmt, 2, route)
  bind_str(stmt, 3, payload_hash)
  bind_int(stmt, 4, status_code)
  bind_str(stmt, 5, response.stringify())
  bind_str(stmt, 6, @plugin_kit.now_iso())
  step_and_finalize(stmt) catch { _ => () }
}

///|
/// Release expired temporary holds automatically (G2 timer & timeout release).
pub fn Store::release_expired_holds(
  self : Store,
) -> Int32 raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_ms()
  let now_str = @plugin_kit.now_iso()
  let expired_ids : Array[String] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM bookings WHERE status = 'hold' AND hold_expires_ms > 0 AND hold_expires_ms <= ?",
  )
  bind_i64(stmt, 1, now)
  while (stmt.step() catch { _ => false }) {
    expired_ids.push(col_str(stmt, 0))
  }
  finish_stmt(stmt)
  if expired_ids.length() == 0 {
    return 0
  }
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    for bid in expired_ids {
      let s1 = prepare_stmt(
        self.conn,
        "UPDATE bookings SET status = 'cancelled', updated_at = ?, version = version + 1 WHERE id = ? AND status = 'hold'",
      )
      bind_str(s1, 1, now_str)
      bind_str(s1, 2, bid)
      step_and_finalize(s1)

      let s2 = prepare_stmt(
        self.conn,
        "UPDATE reservations SET status = 'released', version = version + 1 WHERE booking_id = ? AND status = 'active'",
      )
      bind_str(s2, 1, bid)
      step_and_finalize(s2)

      self.write_audit(
        "",
        "booking",
        bid,
        "hold_expired_release",
        0,
        "系统定时释放",
        "hold",
        "cancelled",
        "临时占位超时自动释放档期",
        source="timer",
      )
    }
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  expired_ids.length()
}

///|
pub fn Store::list_depots(self : Store) -> Array[Depot] {
  let out : Array[Depot] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,code,name,timezone,address,group_dialog_id,allowed_dept_ids,allowed_user_ids,is_active,created_at,updated_at,version FROM depots ORDER BY created_at ASC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      timezone: col_str(stmt, 3),
      address: col_str(stmt, 4),
      group_dialog_id: col_int(stmt, 5),
      allowed_dept_ids: decode_int_array(col_str(stmt, 6)),
      allowed_user_ids: decode_int_array(col_str(stmt, 7)),
      is_active: col_bool(stmt, 8),
      created_at: col_str(stmt, 9),
      updated_at: col_str(stmt, 10),
      version: col_int(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_depot(
  self : Store,
  code : String,
  name : String,
  timezone : String,
  address : String,
  group_dialog_id : Int32,
  allowed_dept_ids : Array[Int32],
  allowed_user_ids : Array[Int32],
  actor : AuthUser,
) -> Depot raise @plugin_kit.ApiFail {
  if !actor.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可新增库点")
  }
  let clean_code = code.trim().to_owned().to_upper()
  let clean_name = name.trim().to_owned()
  if clean_code == "" || clean_name == "" {
    raise @plugin_kit.BadRequest("INVALID_DEPOT", "库点编码与名称不能为空")
  }
  let tz = if timezone.trim().to_owned() == "" {
    "Asia/Shanghai"
  } else {
    timezone.trim().to_owned()
  }
  let id = next_id("depot")
  let now_str = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO depots(id,code,name,timezone,address,group_dialog_id,allowed_dept_ids,allowed_user_ids,is_active,created_at,updated_at,version) VALUES(?,?,?,?,?,?,?,?,1,?,?,1)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, clean_code)
  bind_str(stmt, 3, clean_name)
  bind_str(stmt, 4, tz)
  bind_str(stmt, 5, address.trim().to_owned())
  bind_int(stmt, 6, group_dialog_id)
  bind_str(stmt, 7, encode_int_array(allowed_dept_ids))
  bind_str(stmt, 8, encode_int_array(allowed_user_ids))
  bind_str(stmt, 9, now_str)
  bind_str(stmt, 10, now_str)
  step_and_finalize(stmt)
  self.write_audit(
    id,
    "depot",
    id,
    "create_depot",
    actor.userid,
    actor.nickname,
    "",
    clean_name,
    "创建库点 \{clean_code}",
  )
  {
    id,
    code: clean_code,
    name: clean_name,
    timezone: tz,
    address: address.trim().to_owned(),
    group_dialog_id,
    allowed_dept_ids,
    allowed_user_ids,
    is_active: true,
    created_at: now_str,
    updated_at: now_str,
    version: 1,
  }
}

///|
pub fn Store::list_rate_versions(self : Store) -> Array[RateVersion] {
  let out : Array[RateVersion] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,code,name,rental_type,billing_mode,currency,hourly_rate_cents,daily_rate_cents,tier_3day_rate_cents,tier_7day_rate_cents,grace_minutes,deposit_cents,free_deposit_exempt,version_no,is_active,created_at FROM rate_versions ORDER BY created_at ASC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      code: col_str(stmt, 1),
      name: col_str(stmt, 2),
      rental_type: col_str(stmt, 3),
      billing_mode: col_str(stmt, 4),
      currency: col_str(stmt, 5),
      hourly_rate_cents: col_i64(stmt, 6),
      daily_rate_cents: col_i64(stmt, 7),
      tier_3day_rate_cents: col_i64(stmt, 8),
      tier_7day_rate_cents: col_i64(stmt, 9),
      grace_minutes: col_int(stmt, 10),
      deposit_cents: col_i64(stmt, 11),
      free_deposit_exempt: col_bool(stmt, 12),
      version_no: col_int(stmt, 13),
      is_active: col_bool(stmt, 14),
      created_at: col_str(stmt, 15),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_rate_version(self : Store, id : String) -> RateVersion? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,code,name,rental_type,billing_mode,currency,hourly_rate_cents,daily_rate_cents,tier_3day_rate_cents,tier_7day_rate_cents,grace_minutes,deposit_cents,free_deposit_exempt,version_no,is_active,created_at FROM rate_versions WHERE id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let ok = stmt.step() catch { _ => false }
  if !ok {
    finish_stmt(stmt)
    return None
  }
  let r : RateVersion = {
    id: col_str(stmt, 0),
    code: col_str(stmt, 1),
    name: col_str(stmt, 2),
    rental_type: col_str(stmt, 3),
    billing_mode: col_str(stmt, 4),
    currency: col_str(stmt, 5),
    hourly_rate_cents: col_i64(stmt, 6),
    daily_rate_cents: col_i64(stmt, 7),
    tier_3day_rate_cents: col_i64(stmt, 8),
    tier_7day_rate_cents: col_i64(stmt, 9),
    grace_minutes: col_int(stmt, 10),
    deposit_cents: col_i64(stmt, 11),
    free_deposit_exempt: col_bool(stmt, 12),
    version_no: col_int(stmt, 13),
    is_active: col_bool(stmt, 14),
    created_at: col_str(stmt, 15),
  }
  finish_stmt(stmt)
  Some(r)
}

///|
pub fn Store::create_rate_version(
  self : Store,
  code : String,
  name : String,
  rental_type : String,
  billing_mode : String,
  hourly_rate_cents : Int64,
  daily_rate_cents : Int64,
  tier_3day_rate_cents : Int64,
  tier_7day_rate_cents : Int64,
  grace_minutes : Int32,
  deposit_cents : Int64,
  free_deposit_exempt : Bool,
  actor : AuthUser,
) -> RateVersion raise @plugin_kit.ApiFail {
  if !actor.is_admin && !actor.can_finance() {
    raise @plugin_kit.Forbidden("仅管理员或财务角色可维护计费模板")
  }
  let clean_code = code.trim().to_owned().to_upper()
  let clean_name = name.trim().to_owned()
  if clean_code == "" || clean_name == "" {
    raise @plugin_kit.BadRequest("INVALID_RATE", "计费模板编码与名称不能为空")
  }
  let id = next_id("rate")
  let now_str = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO rate_versions(id,code,name,rental_type,billing_mode,currency,hourly_rate_cents,daily_rate_cents,tier_3day_rate_cents,tier_7day_rate_cents,grace_minutes,deposit_cents,free_deposit_exempt,version_no,is_active,created_at) VALUES(?,?,?,?,?,'CNY',?,?,?,?,?,?,?,1,1,?)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, clean_code)
  bind_str(stmt, 3, clean_name)
  bind_str(stmt, 4, rental_type)
  bind_str(stmt, 5, billing_mode)
  bind_i64(stmt, 6, hourly_rate_cents)
  bind_i64(stmt, 7, daily_rate_cents)
  bind_i64(stmt, 8, tier_3day_rate_cents)
  bind_i64(stmt, 9, tier_7day_rate_cents)
  bind_int(stmt, 10, grace_minutes)
  bind_i64(stmt, 11, deposit_cents)
  bind_bool(stmt, 12, free_deposit_exempt)
  bind_str(stmt, 13, now_str)
  step_and_finalize(stmt)
  self.write_audit(
    "",
    "rate_version",
    id,
    "create_rate_version",
    actor.userid,
    actor.nickname,
    "",
    clean_name,
    "创建计费模板 \{clean_code}",
  )
  {
    id,
    code: clean_code,
    name: clean_name,
    rental_type,
    billing_mode,
    currency: "CNY",
    hourly_rate_cents,
    daily_rate_cents,
    tier_3day_rate_cents,
    tier_7day_rate_cents,
    grace_minutes,
    deposit_cents,
    free_deposit_exempt,
    version_no: 1,
    is_active: true,
    created_at: now_str,
  }
}

///|
fn Store::list_bundle_parts_for_pool(
  self : Store,
  bundle_pool_id : String,
) -> Array[BundlePart] {
  let out : Array[BundlePart] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT bp.id,bp.bundle_pool_id,bp.component_pool_id,COALESCE(p.name,''),bp.component_unit_id,COALESCE(u.serial_no,''),bp.required_qty,bp.is_mandatory,bp.label FROM bundle_parts bp LEFT JOIN pools p ON p.id = bp.component_pool_id LEFT JOIN units u ON u.id = bp.component_unit_id WHERE bp.bundle_pool_id = ? ORDER BY bp.id ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, bundle_pool_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      bundle_pool_id: col_str(stmt, 1),
      component_pool_id: col_str(stmt, 2),
      component_pool_name: col_str(stmt, 3),
      component_unit_id: col_str(stmt, 4),
      component_unit_serial: col_str(stmt, 5),
      required_qty: col_int(stmt, 6),
      is_mandatory: col_bool(stmt, 7),
      label: col_str(stmt, 8),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_pools(
  self : Store,
  depot_id~ : String = "",
  category~ : String = "",
  external_only~ : Bool = false,
) -> Array[Pool] {
  let out : Array[Pool] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT p.id,p.depot_id,COALESCE(d.name,''),p.code,p.name,p.category,p.pool_type,p.total_qty,p.buffer_before_min,p.buffer_after_min,p.transfer_buffer_min,p.rate_version_id,p.checklist_template,p.replacement_pool_id,p.allow_external,p.require_approval,p.whitelist_user_ids,p.status,p.description,p.created_at,p.updated_at,p.version FROM pools p LEFT JOIN depots d ON d.id = p.depot_id ORDER BY p.created_at ASC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    let p_depot = col_str(stmt, 1)
    let p_cat = col_str(stmt, 5)
    let p_ext = col_bool(stmt, 14)
    if depot_id != "" && p_depot != depot_id {
      continue
    }
    if category != "" && p_cat != category {
      continue
    }
    if external_only && !p_ext {
      continue
    }
    let pid = col_str(stmt, 0)
    out.push({
      id: pid,
      depot_id: p_depot,
      depot_name: col_str(stmt, 2),
      code: col_str(stmt, 3),
      name: col_str(stmt, 4),
      category: p_cat,
      pool_type: col_str(stmt, 6),
      total_qty: col_int(stmt, 7),
      buffer_before_min: col_int(stmt, 8),
      buffer_after_min: col_int(stmt, 9),
      transfer_buffer_min: col_int(stmt, 10),
      rate_version_id: col_str(stmt, 11),
      checklist_template: decode_str_array(col_str(stmt, 12)),
      replacement_pool_id: col_str(stmt, 13),
      allow_external: p_ext,
      require_approval: col_bool(stmt, 15),
      whitelist_user_ids: decode_int_array(col_str(stmt, 16)),
      status: col_str(stmt, 17),
      description: col_str(stmt, 18),
      created_at: col_str(stmt, 19),
      updated_at: col_str(stmt, 20),
      version: col_int(stmt, 21),
      parts: [],
    })
  }
  finish_stmt(stmt)
  let hydrated : Array[Pool] = []
  for p in out {
    if p.pool_type == "bundle" {
      let parts = self.list_bundle_parts_for_pool(p.id)
      hydrated.push({ ..p, parts })
    } else {
      hydrated.push(p)
    }
  }
  hydrated
}

///|
pub fn Store::get_pool(self : Store, pool_id : String) -> Pool? {
  let all = self.list_pools()
  for p in all {
    if p.id == pool_id || p.code == pool_id {
      return Some(p)
    }
  }
  None
}

///|
pub fn Store::create_pool(
  self : Store,
  depot_id : String,
  code : String,
  name : String,
  category : String,
  pool_type : String,
  total_qty : Int32,
  buffer_before_min : Int32,
  buffer_after_min : Int32,
  transfer_buffer_min : Int32,
  rate_version_id : String,
  checklist_template : Array[String],
  replacement_pool_id : String,
  allow_external : Bool,
  require_approval : Bool,
  description : String,
  parts : Array[(String, String, Int32, String)],
  actor : AuthUser,
) -> Pool raise @plugin_kit.ApiFail {
  if !actor.can_manage_pool(depot_id) {
    raise @plugin_kit.Forbidden("无权在该库点创建资源池")
  }
  let clean_code = code.trim().to_owned().to_upper()
  let clean_name = name.trim().to_owned()
  if clean_code == "" || clean_name == "" {
    raise @plugin_kit.BadRequest("INVALID_POOL", "资源池编码和名称不能为空")
  }
  let safe_type = match pool_type {
    "serialized" | "quantity" | "bundle" => pool_type
    _ => "serialized"
  }
  let safe_qty = if total_qty < 1 { 1 } else { total_qty }
  let id = next_id("pool")
  let now_str = @plugin_kit.now_iso()

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO pools(id,depot_id,code,name,category,pool_type,total_qty,buffer_before_min,buffer_after_min,transfer_buffer_min,rate_version_id,checklist_template,replacement_pool_id,allow_external,require_approval,whitelist_user_ids,status,description,created_at,updated_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'[]','active',?,?,?,1)",
    )
    bind_str(st, 1, id)
    bind_str(st, 2, depot_id)
    bind_str(st, 3, clean_code)
    bind_str(st, 4, clean_name)
    bind_str(st, 5, if category == "" { "equipment" } else { category })
    bind_str(st, 6, safe_type)
    bind_int(st, 7, safe_qty)
    bind_int(st, 8, if buffer_before_min < 0 { 0 } else { buffer_before_min })
    bind_int(st, 9, if buffer_after_min < 0 { 0 } else { buffer_after_min })
    bind_int(st, 10, if transfer_buffer_min < 0 { 0 } else { transfer_buffer_min })
    bind_str(st, 11, rate_version_id)
    bind_str(st, 12, encode_str_array(checklist_template))
    bind_str(st, 13, replacement_pool_id)
    bind_bool(st, 14, allow_external)
    bind_bool(st, 15, require_approval)
    bind_str(st, 16, description)
    bind_str(st, 17, now_str)
    bind_str(st, 18, now_str)
    step_and_finalize(st)

    if safe_type == "bundle" {
      for pt in parts {
        let sbp = prepare_stmt(
          self.conn,
          "INSERT INTO bundle_parts(id,bundle_pool_id,component_pool_id,component_unit_id,required_qty,is_mandatory,label) VALUES(?,?,?,?,?,1,?)",
        )
        bind_str(sbp, 1, next_id("bp"))
        bind_str(sbp, 2, id)
        bind_str(sbp, 3, pt.0)
        bind_str(sbp, 4, pt.1)
        bind_int(sbp, 5, if pt.2 < 1 { 1 } else { pt.2 })
        bind_str(sbp, 6, pt.3)
        step_and_finalize(sbp)
      }
    }

    self.write_audit(
      depot_id,
      "pool",
      id,
      "create_pool",
      actor.userid,
      actor.nickname,
      "",
      clean_name,
      "创建资源池 \{clean_code} (\{safe_type})",
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_pool(id) {
    Some(p) => p
    None => raise @plugin_kit.Internal("创建资源池后读取失败")
  }
}

///|
pub fn Store::list_units(
  self : Store,
  pool_id~ : String = "",
  depot_id~ : String = "",
  status~ : String = "",
) -> Array[UnitItem] {
  let out : Array[UnitItem] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT u.id,u.pool_id,COALESCE(p.name,''),u.depot_id,u.serial_no,u.qr_code,u.asset_hub_ref,u.exclusive_pool_lock,u.model_name,u.condition_grade,u.status,u.maintenance_reason,u.maintenance_until_ms,u.current_booking_id,u.accessories_json,u.notes,u.created_at,u.updated_at,u.version FROM units u LEFT JOIN pools p ON p.id = u.pool_id ORDER BY u.serial_no ASC",
  ) catch {
    _ => return out
  }
  while (stmt.step() catch { _ => false }) {
    let u_pool = col_str(stmt, 1)
    let u_depot = col_str(stmt, 3)
    let u_status = col_str(stmt, 10)
    if pool_id != "" && u_pool != pool_id {
      continue
    }
    if depot_id != "" && u_depot != depot_id {
      continue
    }
    if status != "" && u_status != status {
      continue
    }
    out.push({
      id: col_str(stmt, 0),
      pool_id: u_pool,
      pool_name: col_str(stmt, 2),
      depot_id: u_depot,
      serial_no: col_str(stmt, 4),
      qr_code: col_str(stmt, 5),
      asset_hub_ref: col_str(stmt, 6),
      exclusive_pool_lock: col_bool(stmt, 7),
      model_name: col_str(stmt, 8),
      condition_grade: col_str(stmt, 9),
      status: u_status,
      maintenance_reason: col_str(stmt, 11),
      maintenance_until_ms: col_i64(stmt, 12),
      current_booking_id: col_str(stmt, 13),
      accessories: decode_str_array(col_str(stmt, 14)),
      notes: col_str(stmt, 15),
      created_at: col_str(stmt, 16),
      updated_at: col_str(stmt, 17),
      version: col_int(stmt, 18),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::get_unit(self : Store, key : String) -> UnitItem? {
  let clean = key.trim().to_owned()
  let all = self.list_units()
  for u in all {
    if u.id == clean || u.serial_no == clean || u.qr_code == clean {
      return Some(u)
    }
  }
  None
}

///|
pub fn Store::create_unit(
  self : Store,
  pool_id : String,
  serial_no : String,
  asset_hub_ref : String,
  model_name : String,
  condition_grade : String,
  accessories : Array[String],
  notes : String,
  actor : AuthUser,
) -> UnitItem raise @plugin_kit.ApiFail {
  let pool = match self.get_pool(pool_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("所属资源池不存在")
  }
  if !actor.can_manage_pool(pool.depot_id) {
    raise @plugin_kit.Forbidden("无权在该库点登记实物序列号")
  }
  let sn = serial_no.trim().to_owned().to_upper()
  if sn == "" {
    raise @plugin_kit.BadRequest("INVALID_SERIAL", "序列号不能为空")
  }
  // Enforce asset-hub single rental pool entry point if asset_hub_ref is provided
  let ahref = asset_hub_ref.trim().to_owned().to_upper()
  if ahref != "" {
    let chk = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM units WHERE asset_hub_ref = ? AND status != 'lost'",
    )
    bind_str(chk, 1, ahref)
    let mut dup = 0L
    if (chk.step() catch { _ => false }) {
      dup = col_i64(chk, 0)
    }
    finish_stmt(chk)
    if dup > 0L {
      raise @plugin_kit.Conflict(
        "ASSET_HUB_DUPLICATE",
        "资产编号 \{ahref} 已纳入租赁池，禁止重复建池或双入口借还",
      )
    }
  }
  let id = next_id("unit")
  let qr = "QR-RN-\{sn}"
  let now_str = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let st = prepare_stmt(
      self.conn,
      "INSERT INTO units(id,pool_id,depot_id,serial_no,qr_code,asset_hub_ref,exclusive_pool_lock,model_name,condition_grade,status,maintenance_reason,maintenance_until_ms,current_booking_id,accessories_json,notes,created_at,updated_at,version) VALUES(?,?,?,?,?,?,1,?,?,'available','',0,'',?,?,?,?,1)",
    )
    bind_str(st, 1, id)
    bind_str(st, 2, pool.id)
    bind_str(st, 3, pool.depot_id)
    bind_str(st, 4, sn)
    bind_str(st, 5, qr)
    bind_str(st, 6, ahref)
    bind_str(st, 7, if model_name == "" { pool.name } else { model_name })
    bind_str(
      st,
      8,
      match condition_grade {
        "A" | "B" | "C" => condition_grade
        _ => "A"
      },
    )
    bind_str(st, 9, encode_str_array(accessories))
    bind_str(st, 10, notes)
    bind_str(st, 11, now_str)
    bind_str(st, 12, now_str)
    step_and_finalize(st)

    if pool.pool_type == "serialized" {
      let su = prepare_stmt(
        self.conn,
        "UPDATE pools SET total_qty = (SELECT COUNT(*) FROM units WHERE pool_id = ? AND status != 'lost'), updated_at = ?, version = version + 1 WHERE id = ?",
      )
      bind_str(su, 1, pool.id)
      bind_str(su, 2, now_str)
      bind_str(su, 3, pool.id)
      step_and_finalize(su)
    }

    self.write_audit(
      pool.depot_id,
      "unit",
      id,
      "create_unit",
      actor.userid,
      actor.nickname,
      "",
      sn,
      "登记序列实物 \{sn} (资产引用: \{ahref})",
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_unit(id) {
    Some(u) => u
    None => raise @plugin_kit.Internal("登记实物后读取失败")
  }
}

///|
/// Collect active blocking intervals for a serialized unit from reservations and maintenance blocks.
fn Store::unit_active_intervals(
  self : Store,
  unit_id : String,
  exclude_booking_id~ : String = "",
) -> Array[TimeInterval] {
  let out : Array[TimeInterval] = []
  let now = @plugin_kit.now_ms()
  let st = prepare_stmt(
    self.conn,
    "SELECT r.booking_id,r.effective_start_ms,r.effective_end_ms,r.qty,r.status,b.end_ms FROM reservations r JOIN bookings b ON b.id = r.booking_id WHERE r.unit_id = ? AND r.status IN ('active','checked_out','partially_returned') AND b.status NOT IN ('cancelled','no_show','closed')",
  ) catch {
    _ => return out
  }
  bind_str(st, 1, unit_id)
  while (stmt_step(st)) {
    let bid = col_str(st, 0)
    if exclude_booking_id != "" && bid == exclude_booking_id {
      continue
    }
    let s = col_i64(st, 1)
    let mut e = col_i64(st, 2)
    let rstatus = col_str(st, 4)
    // If checked out or partially returned and overdue, extends continuously beyond now!
    if (rstatus == "checked_out" || rstatus == "partially_returned") &&
      e < now + 3_600_000L {
      e = now + 3_600_000L
    }
    out.push({ start_ms: s, end_ms: e, qty: col_int(st, 3) })
  }
  finish_stmt(st)

  let smb = prepare_stmt(
    self.conn,
    "SELECT start_ms,end_ms FROM maintenance_blocks WHERE unit_id = ? AND status = 'active'",
  ) catch {
    _ => return out
  }
  bind_str(smb, 1, unit_id)
  while (stmt_step(smb)) {
    out.push({ start_ms: col_i64(smb, 0), end_ms: col_i64(smb, 1), qty: 1 })
  }
  finish_stmt(smb)
  out
}

///|
fn stmt_step(stmt : @sqlite3.Statement) -> Bool {
  stmt.step() catch { _ => false }
}

///|
/// Collect active intervals for a quantity pool.
fn Store::quantity_pool_intervals(
  self : Store,
  pool_id : String,
  exclude_booking_id~ : String = "",
) -> Array[TimeInterval] {
  let out : Array[TimeInterval] = []
  let st = prepare_stmt(
    self.conn,
    "SELECT r.booking_id,r.effective_start_ms,r.effective_end_ms,r.qty FROM reservations r JOIN bookings b ON b.id = r.booking_id WHERE r.pool_id = ? AND r.status IN ('active','checked_out','partially_returned') AND b.status NOT IN ('cancelled','no_show','closed')",
  ) catch {
    _ => return out
  }
  bind_str(st, 1, pool_id)
  while (stmt_step(st)) {
    let bid = col_str(st, 0)
    if exclude_booking_id != "" && bid == exclude_booking_id {
      continue
    }
    out.push({
      start_ms: col_i64(st, 1),
      end_ms: col_i64(st, 2),
      qty: col_int(st, 3),
    })
  }
  finish_stmt(st)

  let smb = prepare_stmt(
    self.conn,
    "SELECT start_ms,end_ms FROM maintenance_blocks WHERE pool_id = ? AND unit_id = '' AND status = 'active'",
  ) catch {
    _ => return out
  }
  bind_str(smb, 1, pool_id)
  while (stmt_step(smb)) {
    out.push({ start_ms: col_i64(smb, 0), end_ms: col_i64(smb, 1), qty: 1 })
  }
  finish_stmt(smb)
  out
}

///|
/// Check availability of a single serialized/quantity/bundle pool for [start_ms, end_ms).
/// Returns (available_qty, free_unit_ids, earliest_next_ms, conflict_reason).
pub fn Store::check_pool_availability(
  self : Store,
  pool : Pool,
  start_ms : Int64,
  end_ms : Int64,
  requested_qty : Int32,
  preferred_unit_id~ : String = "",
  exclude_booking_id~ : String = "",
) -> (Int32, Array[String], Int64, String) {
  let (eff_s, eff_e) = effective_window(
    start_ms,
    end_ms,
    pool.buffer_before_min,
    pool.buffer_after_min,
  )

  if pool.pool_type == "quantity" {
    let ivs = self.quantity_pool_intervals(
      pool.id,
      exclude_booking_id=exclude_booking_id,
    )
    let peak = quantity_peak_in_window(ivs, eff_s, eff_e)
    let avail = if pool.total_qty > peak { pool.total_qty - peak } else { 0 }
    if avail >= requested_qty {
      return (avail, [], start_ms, "")
    }
    let mut earliest = eff_e
    for iv in ivs {
      if intervals_overlap(iv.start_ms, iv.end_ms, eff_s, eff_e) &&
        iv.end_ms < earliest {
        earliest = iv.end_ms
      }
    }
    return (
      avail,
      [],
      earliest + pool.buffer_before_min.to_int64() * 60_000L,
      "数量池「\{pool.name}」在该时段峰值剩余 \{avail} 件，不足请求的 \{requested_qty} 件",
    )
  }

  if pool.pool_type == "serialized" {
    let units = self.list_units(pool_id=pool.id)
    let free_units : Array[String] = []
    let mut earliest_free : Int64 = 0L
    let mut pref_conflict_earliest : Int64 = 0L
    for u in units {
      if u.status == "lost" {
        continue
      }
      if preferred_unit_id != "" && u.id != preferred_unit_id {
        continue
      }
      let ivs = self.unit_active_intervals(
        u.id,
        exclude_booking_id=exclude_booking_id,
      )
      match serialized_conflict_earliest_start(
        ivs,
        eff_s,
        eff_e,
        pool.buffer_before_min,
      ) {
        None => {
          if u.status != "maintenance" {
            free_units.push(u.id)
          }
        }
        Some(next_ms) => {
          if earliest_free == 0L || next_ms < earliest_free {
            earliest_free = next_ms
          }
          if preferred_unit_id != "" && u.id == preferred_unit_id {
            pref_conflict_earliest = next_ms
          }
        }
      }
    }
    let avail = free_units.length()
    if avail >= requested_qty {
      return (avail, free_units, start_ms, "")
    }
    let ear = if pref_conflict_earliest > 0L {
      pref_conflict_earliest
    } else if earliest_free > 0L {
      earliest_free
    } else {
      end_ms + pool.buffer_after_min.to_int64() * 60_000L
    }
    return (
      avail,
      free_units,
      ear,
      "「\{pool.name}」时段冲突（含取还缓冲），最早可借起始时间为 \{@plugin_kit.format_iso_ms(ear)}",
    )
  }

  // Bundle pool: ALL mandatory component parts must be simultaneously available!
  let parts = if pool.parts.length() > 0 {
    pool.parts
  } else {
    self.list_bundle_parts_for_pool(pool.id)
  }
  if parts.length() == 0 {
    return (0, [], start_ms, "套装「\{pool.name}」尚未配置组件清单")
  }
  let mut min_bundles = 999
  let mut max_earliest = start_ms
  for part in parts {
    let comp_pool = match self.get_pool(part.component_pool_id) {
      Some(cp) => cp
      None => return (0, [], start_ms, "套装组件池 \{part.component_pool_id} 不存在")
    }
    let need = part.required_qty * requested_qty
    // Use the stricter of bundle buffer and component buffer
    let eff_comp_pool : Pool = {
      ..comp_pool,
      buffer_before_min: if pool.buffer_before_min > comp_pool.buffer_before_min {
        pool.buffer_before_min
      } else {
        comp_pool.buffer_before_min
      },
      buffer_after_min: if pool.buffer_after_min > comp_pool.buffer_after_min {
        pool.buffer_after_min
      } else {
        comp_pool.buffer_after_min
      },
    }
    let (avail, _, comp_earliest, comp_reason) = self.check_pool_availability(
      eff_comp_pool,
      start_ms,
      end_ms,
      need,
      preferred_unit_id=part.component_unit_id,
      exclude_booking_id=exclude_booking_id,
    )
    if avail < need {
      if comp_earliest > max_earliest {
        max_earliest = comp_earliest
      }
      return (
        0,
        [],
        max_earliest,
        "套装组件「\{part.label}」不可用：\{comp_reason}",
      )
    }
    let bundles_from_part = avail / part.required_qty
    if bundles_from_part < min_bundles {
      min_bundles = bundles_from_part
    }
  }
  (if min_bundles == 999 { 0 } else { min_bundles }, [], start_ms, "")
}

///|
/// Search availability across pools.
/// When `guest_mode` is true, returns ONLY category availability counts & pricing —
/// strictly NEVER returns other borrowers' schedules, names, or booking IDs!
pub fn Store::search_availability(
  self : Store,
  start_ms : Int64,
  end_ms : Int64,
  depot_id~ : String = "",
  category~ : String = "",
  booking_type~ : String = "internal",
  guest_mode~ : Bool = false,
) -> Json raise @plugin_kit.ApiFail {
  if end_ms <= start_ms {
    raise @plugin_kit.BadRequest("INVALID_WINDOW", "归还时间必须晚于借出时间")
  }
  let _ = self.release_expired_holds() catch { _ => 0 }
  let pools = self.list_pools(
    depot_id=depot_id,
    category=category,
    external_only=guest_mode,
  )
  let items : Array[Json] = []
  for p in pools {
    if p.status != "active" {
      continue
    }
    let (avail, free_units, earliest_ms, reason) = self.check_pool_availability(
      p,
      start_ms,
      end_ms,
      1,
    )
    let rate_opt = if p.rate_version_id != "" {
      self.get_rate_version(p.rate_version_id)
    } else {
      self.get_rate_version("rate_internal_free")
    }
    let quote_json = match rate_opt {
      Some(r) =>
        calculate_rental_price(
          r,
          if guest_mode { "external" } else { booking_type },
          start_ms,
          end_ms,
          1,
        ).to_json()
      None => Json::null()
    }
    let m : Map[String, Json] = Map([])
    m["poolId"] = Json::string(p.id)
    m["code"] = Json::string(p.code)
    m["name"] = Json::string(p.name)
    m["category"] = Json::string(p.category)
    m["poolType"] = Json::string(p.pool_type)
    m["depotId"] = Json::string(p.depot_id)
    m["depotName"] = Json::string(p.depot_name)
    m["totalQty"] = Json::number(p.total_qty.to_double())
    m["availableQty"] = Json::number(avail.to_double())
    m["isAvailable"] = Json::boolean(avail > 0)
    m["bufferBeforeMin"] = Json::number(p.buffer_before_min.to_double())
    m["bufferAfterMin"] = Json::number(p.buffer_after_min.to_double())
    m["earliestAvailableMs"] = Json::number(earliest_ms.to_double())
    m["earliestAvailableIso"] = Json::string(
      @plugin_kit.format_iso_ms(earliest_ms),
    )
    m["allowExternal"] = Json::boolean(p.allow_external)
    m["requireApproval"] = Json::boolean(p.require_approval)
    m["description"] = Json::string(p.description)
    m["quote"] = quote_json
    if !guest_mode {
      m["freeUnitIds"] = Json::array(
        free_units.map(fn(s) { Json::string(s) }),
      )
      m["conflictReason"] = Json::string(reason)
      m["parts"] = Json::array(p.parts.map(fn(bp) { bp.to_json() }))
    }
    items.push(Json::object(m))
  }
  let res : Map[String, Json] = Map([])
  res["startMs"] = Json::number(start_ms.to_double())
  res["endMs"] = Json::number(end_ms.to_double())
  res["startIso"] = Json::string(@plugin_kit.format_iso_ms(start_ms))
  res["endIso"] = Json::string(@plugin_kit.format_iso_ms(end_ms))
  res["guestProjection"] = Json::boolean(guest_mode)
  res["items"] = Json::array(items)
  Json::object(res)
}

///|
/// Preview rental price for a pool + window + booking type.
pub fn Store::preview_price(
  self : Store,
  pool_id : String,
  booking_type : String,
  start_ms : Int64,
  end_ms : Int64,
  qty : Int32,
  rate_version_id~ : String = "",
) -> Json raise @plugin_kit.ApiFail {
  if end_ms <= start_ms {
    raise @plugin_kit.BadRequest("INVALID_WINDOW", "归还时间必须晚于借出时间")
  }
  let pool = match self.get_pool(pool_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("资源池不存在")
  }
  let rid = if rate_version_id != "" {
    rate_version_id
  } else if booking_type == "internal" {
    "rate_internal_free"
  } else if pool.rate_version_id != "" {
    pool.rate_version_id
  } else {
    "rate_pro_camera"
  }
  let rate = match self.get_rate_version(rid) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("计费模板不存在")
  }
  let quote = calculate_rental_price(rate, booking_type, start_ms, end_ms, qty)
  let m : Map[String, Json] = Map([])
  m["poolId"] = Json::string(pool.id)
  m["poolName"] = Json::string(pool.name)
  m["rateVersion"] = rate.to_json()
  m["quote"] = quote.to_json()
  m["qty"] = Json::number((if qty < 1 { 1 } else { qty }).to_double())
  Json::object(m)
}

///|
fn Store::hydrate_booking(
  self : Store,
  id : String,
) -> Booking? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT b.id,b.booking_no,b.depot_id,COALESCE(d.name,''),b.booking_type,b.status,b.borrower_userid,b.borrower_name,b.external_guest_name,b.external_guest_contact,b.external_guest_org,b.purpose,b.start_ms,b.end_ms,b.hold_expires_ms,b.rate_version_id,b.rate_snapshot_json,b.estimated_fee_cents,b.final_fee_cents,b.deposit_required_cents,b.currency,b.is_waitlist,b.conflict_risk_note,b.created_by,b.created_at,b.updated_at,b.version FROM bookings b LEFT JOIN depots d ON d.id = b.depot_id WHERE b.id = ? OR b.booking_no = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, id)
  if !stmt_step(stmt) {
    finish_stmt(stmt)
    return None
  }
  let bid = col_str(stmt, 0)
  let status = col_str(stmt, 5)
  let end_ms = col_i64(stmt, 13)
  let now = @plugin_kit.now_ms()
  let is_overdue = (
      status == "checked_out" ||
      status == "partially_out" ||
      status == "partially_returned"
    ) &&
    end_ms < now
  let bk_partial : Booking = {
    id: bid,
    booking_no: col_str(stmt, 1),
    depot_id: col_str(stmt, 2),
    depot_name: col_str(stmt, 3),
    booking_type: col_str(stmt, 4),
    status,
    borrower_userid: col_int(stmt, 6),
    borrower_name: col_str(stmt, 7),
    external_guest_name: col_str(stmt, 8),
    external_guest_contact: col_str(stmt, 9),
    external_guest_org: col_str(stmt, 10),
    purpose: col_str(stmt, 11),
    start_ms: col_i64(stmt, 12),
    end_ms,
    hold_expires_ms: col_i64(stmt, 14),
    rate_version_id: col_str(stmt, 15),
    rate_snapshot_json: col_str(stmt, 16),
    estimated_fee_cents: col_i64(stmt, 17),
    final_fee_cents: col_i64(stmt, 18),
    deposit_required_cents: col_i64(stmt, 19),
    deposit_collected_cents: 0L,
    deposit_refunded_cents: 0L,
    deposit_deducted_cents: 0L,
    deposit_balance_cents: 0L,
    extra_receivable_cents: 0L,
    currency: col_str(stmt, 20),
    is_waitlist: col_bool(stmt, 21),
    is_overdue,
    conflict_risk_note: col_str(stmt, 22),
    created_by: col_int(stmt, 23),
    created_at: col_str(stmt, 24),
    updated_at: col_str(stmt, 25),
    version: col_int(stmt, 26),
    reservations: [],
  }
  finish_stmt(stmt)

  let res_list = self.list_reservations_for_booking(bid)
  let dep_entries = self.list_deposit_entries(booking_id=bid)
  let dep = compute_deposit_summary(dep_entries)
  Some({
    ..bk_partial,
    deposit_collected_cents: dep.collected_cents,
    deposit_refunded_cents: dep.refunded_cents,
    deposit_deducted_cents: dep.deducted_cents,
    deposit_balance_cents: dep.balance_cents,
    extra_receivable_cents: dep.extra_receivable_cents,
    reservations: res_list,
  })
}

///|
pub fn Store::get_booking(self : Store, id : String) -> Booking? {
  self.hydrate_booking(id)
}

///|
pub fn Store::list_reservations_for_booking(
  self : Store,
  booking_id : String,
) -> Array[Reservation] {
  let out : Array[Reservation] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT r.id,r.booking_id,r.pool_id,COALESCE(p.name,''),r.unit_id,COALESCE(u.serial_no,''),r.qty,r.role,r.start_ms,r.end_ms,r.effective_start_ms,r.effective_end_ms,r.status,r.checked_out_qty,r.returned_qty,r.accessories_total_json,r.accessories_returned_json,r.version FROM reservations r LEFT JOIN pools p ON p.id = r.pool_id LEFT JOIN units u ON u.id = r.unit_id WHERE r.booking_id = ? ORDER BY r.id ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, booking_id)
  while (stmt_step(stmt)) {
    out.push({
      id: col_str(stmt, 0),
      booking_id: col_str(stmt, 1),
      pool_id: col_str(stmt, 2),
      pool_name: col_str(stmt, 3),
      unit_id: col_str(stmt, 4),
      unit_serial: col_str(stmt, 5),
      qty: col_int(stmt, 6),
      role: col_str(stmt, 7),
      start_ms: col_i64(stmt, 8),
      end_ms: col_i64(stmt, 9),
      effective_start_ms: col_i64(stmt, 10),
      effective_end_ms: col_i64(stmt, 11),
      status: col_str(stmt, 12),
      checked_out_qty: col_int(stmt, 13),
      returned_qty: col_int(stmt, 14),
      accessories_total: decode_str_array(col_str(stmt, 15)),
      accessories_returned: decode_str_array(col_str(stmt, 16)),
      version: col_int(stmt, 17),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_bookings(
  self : Store,
  depot_id~ : String = "",
  status~ : String = "",
  borrower_userid~ : Int32 = 0,
  booking_type~ : String = "",
  keyword~ : String = "",
) -> Array[Booking] {
  let ids : Array[String] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,depot_id,status,borrower_userid,booking_type,booking_no,borrower_name,external_guest_name,purpose FROM bookings ORDER BY created_at DESC, start_ms DESC",
  ) catch {
    _ => return []
  }
  let kw = keyword.trim().to_owned().to_lower()
  while (stmt_step(stmt)) {
    let bid = col_str(stmt, 0)
    let bdep = col_str(stmt, 1)
    let bst = col_str(stmt, 2)
    let buid = col_int(stmt, 3)
    let btype = col_str(stmt, 4)
    if depot_id != "" && bdep != depot_id {
      continue
    }
    if status != "" && bst != status {
      continue
    }
    if borrower_userid > 0 && buid != borrower_userid {
      continue
    }
    if booking_type != "" && btype != booking_type {
      continue
    }
    if kw != "" {
      let hay = (
        col_str(stmt, 5) +
        " " +
        col_str(stmt, 6) +
        " " +
        col_str(stmt, 7) +
        " " +
        col_str(stmt, 8)
      ).to_lower()
      if !hay.contains(kw) {
        continue
      }
    }
    ids.push(bid)
  }
  finish_stmt(stmt)
  let out : Array[Booking] = []
  for id in ids {
    if self.hydrate_booking(id) is Some(b) {
      out.push(b)
    }
  }
  out
}

///|
fn Store::next_booking_no(self : Store) -> String {
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM bookings") catch {
    _ => 0L
  }
  let num = cnt + 1L
  let s = num.to_string()
  let pad = if s.length() == 1 {
    "000" + s
  } else if s.length() == 2 {
    "00" + s
  } else if s.length() == 3 {
    "0" + s
  } else {
    s
  }
  "RN-2026-\{pad}"
}

///|
pub(all) struct CreateBookingInput {
  pool_id : String
  unit_id : String
  qty : Int32
  booking_type : String // internal | external
  start_ms : Int64
  end_ms : Int64
  purpose : String
  is_hold : Bool
  hold_minutes : Int32
  allow_waitlist : Bool
  borrower_userid : Int32
  borrower_name : String
  external_guest_name : String
  external_guest_contact : String
  external_guest_org : String
  rate_version_id : String
}

///|
/// Create a booking inside an atomic BEGIN IMMEDIATE transaction.
/// Enforces:
/// - Half-open [start, end) + turnaround buffers (e.g. A until 12:00 + 30m -> B earliest 12:30)
/// - Atomic all-or-nothing component locking for Bundles (two kits sharing one unique lens cannot overlap)
/// - Quantity pool peak concurrency via sweep-line
/// - Frozen rate snapshot at booking creation
pub fn Store::create_booking(
  self : Store,
  input : CreateBookingInput,
  actor_userid : Int32,
  actor_name : String,
  bypass_approval~ : Bool = false,
) -> (Booking, String) raise @plugin_kit.ApiFail {
  if input.end_ms <= input.start_ms {
    raise @plugin_kit.BadRequest("INVALID_WINDOW", "归还时间必须晚于借出时间")
  }
  let _ = self.release_expired_holds() catch { _ => 0 }
  let pool = match self.get_pool(input.pool_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("目标资源池不存在")
  }
  if pool.status != "active" {
    raise @plugin_kit.Conflict("POOL_INACTIVE", "该资源池已停用，无法预订")
  }
  let btype = if input.booking_type == "external" {
    if !pool.allow_external {
      raise @plugin_kit.Forbidden("该资源池未开放对外租赁")
    }
    "external"
  } else {
    "internal"
  }
  let req_qty = if input.qty < 1 { 1 } else { input.qty }
  let rid = if input.rate_version_id != "" {
    input.rate_version_id
  } else if btype == "internal" {
    "rate_internal_free"
  } else if pool.rate_version_id != "" {
    pool.rate_version_id
  } else {
    "rate_pro_camera"
  }
  let rate = match self.get_rate_version(rid) {
    Some(r) => r
    None =>
      match self.get_rate_version("rate_internal_free") {
        Some(r) => r
        None => raise @plugin_kit.NotFound("计费模板不存在")
      }
  }
  let quote = calculate_rental_price(
    rate,
    btype,
    input.start_ms,
    input.end_ms,
    req_qty,
  )

  let bid = next_id("bk")
  let now = @plugin_kit.now_ms()
  let now_str = @plugin_kit.now_iso()
  let mut guest_raw_token = ""
  let mut guest_token_hash = ""
  if btype == "external" {
    guest_raw_token = "g_" + @plugin_kit.sha256_hex(@utf8.encode(bid + now_str))[:24].to_owned()
    guest_token_hash = @plugin_kit.sha256_hex(@utf8.encode(guest_raw_token))
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    // Re-check availability inside IMMEDIATE lock!
    let (avail, free_units, earliest_ms, conflict_reason) = self.check_pool_availability(
      pool,
      input.start_ms,
      input.end_ms,
      req_qty,
      preferred_unit_id=input.unit_id,
    )

    let mut is_waitlist = false
    if avail < req_qty {
      if input.allow_waitlist {
        is_waitlist = true
      } else {
        raise @plugin_kit.Conflict(
          "SLOT_CONFLICT",
          "\{conflict_reason}（最早可借：\{@plugin_kit.format_iso_ms(earliest_ms)}）",
        )
      }
    }

    // Determine initial booking status
    let whitelisted = pool.whitelist_user_ids.contains(actor_userid)
    let status = if is_waitlist {
      "pending_approval"
    } else if input.is_hold {
      "hold"
    } else if (pool.require_approval || btype == "external") &&
      !bypass_approval &&
      !whitelisted {
      "pending_approval"
    } else {
      "reserved"
    }
    let hold_exp = if status == "hold" {
      now +
      (if input.hold_minutes > 0 { input.hold_minutes } else { 30 }).to_int64() *
      60_000L
    } else {
      0L
    }
    let bno = self.next_booking_no()

    // Insert booking
    let st_bk = prepare_stmt(
      self.conn,
      "INSERT INTO bookings(id,booking_no,depot_id,booking_type,status,borrower_userid,borrower_name,external_guest_name,external_guest_contact,external_guest_org,purpose,start_ms,end_ms,hold_expires_ms,rate_version_id,rate_snapshot_json,estimated_fee_cents,final_fee_cents,deposit_required_cents,currency,is_waitlist,conflict_risk_note,guest_token_hash,created_by,created_at,updated_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, ?,?,?,1)",
    )
    bind_str(st_bk, 1, bid)
    bind_str(st_bk, 2, bno)
    bind_str(st_bk, 3, pool.depot_id)
    bind_str(st_bk, 4, btype)
    bind_str(st_bk, 5, status)
    bind_int(st_bk, 6, input.borrower_userid)
    bind_str(st_bk, 7, input.borrower_name)
    bind_str(st_bk, 8, input.external_guest_name)
    bind_str(st_bk, 9, input.external_guest_contact)
    bind_str(st_bk, 10, input.external_guest_org)
    bind_str(st_bk, 11, input.purpose)
    bind_i64(st_bk, 12, input.start_ms)
    bind_i64(st_bk, 13, input.end_ms)
    bind_i64(st_bk, 14, hold_exp)
    bind_str(st_bk, 15, rate.id)
    bind_str(st_bk, 16, quote.to_json().stringify())
    bind_i64(st_bk, 17, quote.fee_cents)
    bind_i64(st_bk, 18, 0L)
    bind_i64(st_bk, 19, quote.deposit_cents)
    bind_str(st_bk, 20, quote.currency)
    bind_bool(st_bk, 21, is_waitlist)
    bind_str(st_bk, 22, "")
    bind_str(st_bk, 23, guest_token_hash)
    bind_int(st_bk, 24, actor_userid)
    bind_str(st_bk, 25, now_str)
    bind_str(st_bk, 26, now_str)
    step_and_finalize(st_bk)

    // Create atomic reservations unless waitlist
    if !is_waitlist {
      let (eff_s, eff_e) = effective_window(
        input.start_ms,
        input.end_ms,
        pool.buffer_before_min,
        pool.buffer_after_min,
      )
      if pool.pool_type == "quantity" {
        self.insert_reservation_row(
          bid,
          pool.id,
          "",
          req_qty,
          "primary",
          input.start_ms,
          input.end_ms,
          eff_s,
          eff_e,
          [],
        )
      } else if pool.pool_type == "serialized" {
        for i in 0..<req_qty {
          let uid = free_units[i]
          let acc = match self.get_unit(uid) {
            Some(u) => u.accessories
            None => []
          }
          self.insert_reservation_row(
            bid,
            pool.id,
            uid,
            1,
            "primary",
            input.start_ms,
            input.end_ms,
            eff_s,
            eff_e,
            acc,
          )
        }
      } else {
        // Bundle: lock every component part atomically in deterministic order by component_pool_id
        let parts = self.list_bundle_parts_for_pool(pool.id)
        parts.sort_by(fn(a, b) { a.component_pool_id.compare(b.component_pool_id) })
        for part in parts {
          let comp_pool = match self.get_pool(part.component_pool_id) {
            Some(cp) => cp
            None => raise @plugin_kit.Conflict("COMPONENT_MISSING", "套装组件不存在")
          }
          let need = part.required_qty * req_qty
          let b_before = if pool.buffer_before_min > comp_pool.buffer_before_min {
            pool.buffer_before_min
          } else {
            comp_pool.buffer_before_min
          }
          let b_after = if pool.buffer_after_min > comp_pool.buffer_after_min {
            pool.buffer_after_min
          } else {
            comp_pool.buffer_after_min
          }
          let (c_eff_s, c_eff_e) = effective_window(
            input.start_ms,
            input.end_ms,
            b_before,
            b_after,
          )
          if comp_pool.pool_type == "quantity" {
            self.insert_reservation_row(
              bid,
              comp_pool.id,
              "",
              need,
              "bundle_part",
              input.start_ms,
              input.end_ms,
              c_eff_s,
              c_eff_e,
              [],
            )
          } else {
            let eff_comp : Pool = {
              ..comp_pool,
              buffer_before_min: b_before,
              buffer_after_min: b_after,
            }
            let (c_avail, c_free, _, c_reason) = self.check_pool_availability(
              eff_comp,
              input.start_ms,
              input.end_ms,
              need,
              preferred_unit_id=part.component_unit_id,
              exclude_booking_id=bid,
            )
            if c_avail < need {
              raise @plugin_kit.Conflict(
                "COMPONENT_UNAVAILABLE",
                "套装共享组件冲突：\{c_reason}",
              )
            }
            for i in 0..<need {
              let uid = c_free[i]
              let acc = match self.get_unit(uid) {
                Some(u) => u.accessories
                None => []
              }
              self.insert_reservation_row(
                bid,
                comp_pool.id,
                uid,
                1,
                "bundle_part",
                input.start_ms,
                input.end_ms,
                c_eff_s,
                c_eff_e,
                acc,
              )
            }
          }
        }
      }
    }

    // If external guest booking, create guest_booking share grant
    if btype == "external" && guest_token_hash != "" {
      let ssg = prepare_stmt(
        self.conn,
        "INSERT INTO share_grants(id,token_hash,grant_type,depot_id,booking_id,label,passcode_hash,max_uses,used_count,expires_at_ms,revoked_at_ms,created_by,created_at) VALUES(?,?,'guest_booking',?,?,?,'',0,0,?,0,?,?)",
      )
      bind_str(ssg, 1, next_id("sgr"))
      bind_str(ssg, 2, guest_token_hash)
      bind_str(ssg, 3, pool.depot_id)
      bind_str(ssg, 4, bid)
      bind_str(ssg, 5, "外客订单 \{bno}")
      bind_i64(ssg, 6, input.end_ms + 7L * 86_400_000L)
      bind_int(ssg, 7, actor_userid)
      bind_str(ssg, 8, now_str)
      step_and_finalize(ssg)
    }

    self.write_audit(
      pool.depot_id,
      "booking",
      bid,
      "create_booking",
      actor_userid,
      actor_name,
      "",
      status,
      "创建预约单 \{bno} (\{pool.name})",
    )
    self.enqueue_outbox(
      "booking_created",
      "bk_create_\{bid}",
      input.borrower_userid,
      0,
      "dm",
      Json::string(bno),
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  match self.get_booking(bid) {
    Some(bk) => (bk, guest_raw_token)
    None => raise @plugin_kit.Internal("预约创建后读取失败")
  }
}

///|
fn Store::insert_reservation_row(
  self : Store,
  booking_id : String,
  pool_id : String,
  unit_id : String,
  qty : Int32,
  role : String,
  start_ms : Int64,
  end_ms : Int64,
  eff_start_ms : Int64,
  eff_end_ms : Int64,
  accessories : Array[String],
) -> Unit raise @plugin_kit.ApiFail {
  let st = prepare_stmt(
    self.conn,
    "INSERT INTO reservations(id,booking_id,pool_id,unit_id,qty,role,start_ms,end_ms,effective_start_ms,effective_end_ms,status,checked_out_qty,returned_qty,accessories_total_json,accessories_returned_json,version) VALUES(?,?,?,?,?,?,?,?,?,?,'active',0,0,?,'[]',1)",
  )
  bind_str(st, 1, next_id("res"))
  bind_str(st, 2, booking_id)
  bind_str(st, 3, pool_id)
  bind_str(st, 4, unit_id)
  bind_int(st, 5, qty)
  bind_str(st, 6, role)
  bind_i64(st, 7, start_ms)
  bind_i64(st, 8, end_ms)
  bind_i64(st, 9, eff_start_ms)
  bind_i64(st, 10, eff_end_ms)
  bind_str(st, 11, encode_str_array(accessories))
  step_and_finalize(st)
}

///|
/// Transition booking status (approve/confirm, stage, cancel, no_show, close).
pub fn Store::transition_booking_status(
  self : Store,
  booking_id : String,
  target_status : String,
  reason : String,
  actor : AuthUser,
) -> Booking raise @plugin_kit.ApiFail {
  let bk = match self.get_booking(booking_id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("预约单不存在")
  }
  if !is_valid_booking_transition(bk.status, target_status) {
    raise @plugin_kit.Conflict(
      "INVALID_TRANSITION",
      "状态流转非法：不能从 \{bk.status} 直接流转到 \{target_status}",
    )
  }
  // Authorization check
  if target_status == "cancelled" {
    let is_owner = bk.borrower_userid > 0 && bk.borrower_userid == actor.userid
    if !is_owner && !actor.can_dispatch() && !actor.can_handoff(bk.depot_id) {
      raise @plugin_kit.Forbidden("无权取消他人预约单")
    }
  } else if target_status == "reserved" || target_status == "no_show" {
    if !actor.can_dispatch() && !actor.can_handoff(bk.depot_id) {
      raise @plugin_kit.Forbidden("仅调度员或保管人可执行确认或标记失约")
    }
  } else if target_status == "staging" {
    if !actor.can_handoff(bk.depot_id) {
      raise @plugin_kit.Forbidden("仅保管人或调度员可执行备货")
    }
  } else if target_status == "closed" {
    if !actor.can_finance() && !actor.can_handoff(bk.depot_id) {
      raise @plugin_kit.Forbidden("仅财务或保管人可执行结单关闭")
    }
    if bk.deposit_balance_cents != 0L {
      raise @plugin_kit.Conflict(
        "DEPOSIT_NOT_SETTLED",
        "押金余额尚余 \{bk.deposit_balance_cents} 分未清零（退还或批准抵扣后方可关闭订单）",
      )
    }
  }

  let now_str = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let st = prepare_stmt(
      self.conn,
      "UPDATE bookings SET status = ?, hold_expires_ms = 0, updated_at = ?, version = version + 1 WHERE id = ?",
    )
    bind_str(st, 1, target_status)
    bind_str(st, 2, now_str)
    bind_str(st, 3, bk.id)
    step_and_finalize(st)

    if target_status == "cancelled" || target_status == "no_show" {
      let sr = prepare_stmt(
        self.conn,
        "UPDATE reservations SET status = 'released', version = version + 1 WHERE booking_id = ? AND status = 'active'",
      )
      bind_str(sr, 1, bk.id)
      step_and_finalize(sr)
    }

    self.write_audit(
      bk.depot_id,
      "booking",
      bk.id,
      "status_transition",
      actor.userid,
      actor.nickname,
      bk.status,
      target_status,
      reason,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  match self.get_booking(bk.id) {
    Some(updated) => updated
    None => raise @plugin_kit.Internal("更新预约单状态后读取失败")
  }
}

///|
/// Preview or apply extension / reschedule / unit swap for an existing booking.
pub fn Store::reschedule_or_extend_booking(
  self : Store,
  booking_id : String,
  new_start_ms : Int64,
  new_end_ms : Int64,
  swap_unit_id : String,
  dry_run : Bool,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  let bk = match self.get_booking(booking_id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("预约单不存在")
  }
  let is_owner = bk.borrower_userid > 0 && bk.borrower_userid == actor.userid
  if !is_owner && !actor.can_dispatch() && !actor.can_handoff(bk.depot_id) {
    raise @plugin_kit.Forbidden("无权调整该预约单档期")
  }
  if new_end_ms <= new_start_ms {
    raise @plugin_kit.BadRequest("INVALID_WINDOW", "归还时间必须晚于借出时间")
  }

  let conflicts : Array[String] = []
  for r in bk.reservations {
    if r.status == "released" || r.status == "returned" {
      continue
    }
    let pool = match self.get_pool(r.pool_id) {
      Some(p) => p
      None => continue
    }
    let target_uid = if swap_unit_id != "" && r.role == "primary" {
      swap_unit_id
    } else {
      r.unit_id
    }
    let (avail, _, _, reason) = self.check_pool_availability(
      pool,
      new_start_ms,
      new_end_ms,
      r.qty,
      preferred_unit_id=target_uid,
      exclude_booking_id=bk.id,
    )
    if avail < r.qty {
      conflicts.push(reason)
    }
  }

  let ok = conflicts.length() == 0
  if dry_run || !ok {
    let m : Map[String, Json] = Map([])
    m["ok"] = Json::boolean(ok)
    m["dryRun"] = Json::boolean(dry_run)
    m["bookingId"] = Json::string(bk.id)
    m["newStartMs"] = Json::number(new_start_ms.to_double())
    m["newEndMs"] = Json::number(new_end_ms.to_double())
    m["conflicts"] = Json::array(conflicts.map(fn(s) { Json::string(s) }))
    if !dry_run && !ok {
      raise @plugin_kit.Conflict(
        "EXTEND_CONFLICT",
        "改期或续租存在档期冲突：" + conflicts[0],
      )
    }
    return Json::object(m)
  }

  let now_str = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let sb = prepare_stmt(
      self.conn,
      "UPDATE bookings SET start_ms = ?, end_ms = ?, conflict_risk_note = '', updated_at = ?, version = version + 1 WHERE id = ?",
    )
    bind_i64(sb, 1, new_start_ms)
    bind_i64(sb, 2, new_end_ms)
    bind_str(sb, 3, now_str)
    bind_str(sb, 4, bk.id)
    step_and_finalize(sb)

    for r in bk.reservations {
      if r.status == "released" || r.status == "returned" {
        continue
      }
      let pool = match self.get_pool(r.pool_id) {
        Some(p) => p
        None => continue
      }
      let (eff_s, eff_e) = effective_window(
        new_start_ms,
        new_end_ms,
        pool.buffer_before_min,
        pool.buffer_after_min,
      )
      let target_uid = if swap_unit_id != "" && r.role == "primary" {
        swap_unit_id
      } else {
        r.unit_id
      }
      let sr = prepare_stmt(
        self.conn,
        "UPDATE reservations SET unit_id = ?, start_ms = ?, end_ms = ?, effective_start_ms = ?, effective_end_ms = ?, version = version + 1 WHERE id = ?",
      )
      bind_str(sr, 1, target_uid)
      bind_i64(sr, 2, new_start_ms)
      bind_i64(sr, 3, new_end_ms)
      bind_i64(sr, 4, eff_s)
      bind_i64(sr, 5, eff_e)
      bind_str(sr, 6, r.id)
      step_and_finalize(sr)
    }

    self.write_audit(
      bk.depot_id,
      "booking",
      bk.id,
      if swap_unit_id != "" { "swap_unit_reschedule" } else { "reschedule_extend" },
      actor.userid,
      actor.nickname,
      @plugin_kit.format_iso_ms(bk.end_ms),
      @plugin_kit.format_iso_ms(new_end_ms),
      if swap_unit_id != "" {
        "改配替换机 \{swap_unit_id}"
      } else {
        "续租/改期确认"
      },
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  let updated = self.get_booking(bk.id)
  let m : Map[String, Json] = Map([])
  m["ok"] = Json::boolean(true)
  m["dryRun"] = Json::boolean(false)
  m["booking"] = match updated {
    Some(b) => b.to_json()
    None => Json::null()
  }
  Json::object(m)
}

///|
pub(all) struct HandoffCheckInput {
  item_name : String
  expected_qty : Int32
  actual_qty : Int32
  is_accessory : Bool
  status : String // ok | missing | damaged | unreturned
  notes : String
}

///|
/// Perform Checkout Handoff (PRD §20.2 & §20.3):
/// - Blocks checkout if the physical unit is currently OUT / overdue / pending_inspect / maintenance!
/// - Suggests replacement unit without auto-bumping.
/// - Seals borrower & custodian signatures with SHA-256 hash.
/// - Supports partial checkout (e.g., 1 of 2 items checked out -> booking status `partially_out`).
pub fn Store::perform_checkout(
  self : Store,
  booking_id : String,
  unit_key : String,
  checkout_qty : Int32,
  condition_grade : String,
  notes : String,
  photo_ids : Array[String],
  borrower_sig : String,
  custodian_sig : String,
  check_items : Array[HandoffCheckInput],
  actor : AuthUser,
) -> (Handoff, Booking) raise @plugin_kit.ApiFail {
  let bk = match self.get_booking(booking_id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("预约单不存在")
  }
  if !actor.can_handoff(bk.depot_id) {
    raise @plugin_kit.Forbidden("无权执行该库点的出借交接")
  }
  if bk.status != "reserved" &&
    bk.status != "staging" &&
    bk.status != "partially_out" {
    raise @plugin_kit.Conflict(
      "INVALID_CHECKOUT_STATE",
      "当前订单状态（\{bk.status}）不可执行出借交接",
    )
  }

  // Locate matching reservation
  let mut target_res : Reservation? = None
  let mut resolved_unit : UnitItem? = None
  if unit_key.trim().to_owned() != "" {
    resolved_unit = self.get_unit(unit_key)
  }
  for r in bk.reservations {
    if r.status == "active" || r.checked_out_qty < r.qty {
      match resolved_unit {
        Some(u) =>
          if r.unit_id == u.id || (r.unit_id == "" && r.pool_id == u.pool_id) {
            target_res = Some(r)
            break
          }
        None => {
          target_res = Some(r)
          if r.unit_id != "" {
            resolved_unit = self.get_unit(r.unit_id)
          }
          break
        }
      }
    }
  }
  let res = match target_res {
    Some(r) => r
    None => raise @plugin_kit.Conflict("NOTHING_TO_CHECKOUT", "该订单已无待出借项")
  }

  // CRITICAL PRD BLOCKING INVARIANT: Overdue / non-available physical unit MUST block next handoff!
  if resolved_unit is Some(u) {
    if u.status != "available" {
      let mut repl_hint = ""
      let siblings = self.list_units(pool_id=u.pool_id, status="available")
      if siblings.length() > 0 {
        repl_hint = "；建议改配同池可用替换机：\{siblings[0].serial_no}"
      }
      if u.status == "out" {
        raise @plugin_kit.Conflict(
          "UNIT_OVERDUE_BLOCKED",
          "实物 \{u.serial_no} 当前仍处于在外/超期未还状态（占用单：\{u.current_booking_id}），禁止强行交接给下一单\{repl_hint}",
        )
      } else {
        raise @plugin_kit.Conflict(
          "UNIT_NOT_AVAILABLE",
          "实物 \{u.serial_no} 当前状态为 \{u.status}，复检或解除封锁前不可出借\{repl_hint}",
        )
      }
    }
  }

  let out_qty = if checkout_qty < 1 { 1 } else { checkout_qty }
  let remain = res.qty - res.checked_out_qty
  if out_qty > remain {
    raise @plugin_kit.BadRequest(
      "QTY_EXCEEDS_RESERVED",
      "本次出借数量（\{out_qty}）超过待出借余量（\{remain}）",
    )
  }

  let ho_id = next_id("ho")
  let now_str = @plugin_kit.now_iso()
  let uid_str = match resolved_unit {
    Some(u) => u.id
    None => res.unit_id
  }
  let sealed = borrower_sig.trim().to_owned() != "" ||
    custodian_sig.trim().to_owned() != ""
  let sealed_hash = if sealed {
    @plugin_kit.sha256_hex(
      @utf8.encode(
        "\{ho_id}|\{bk.id}|\{uid_str}|checkout|\{condition_grade}|\{borrower_sig}|\{custodian_sig}|\{now_str}",
      ),
    )
  } else {
    ""
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let sh = prepare_stmt(
      self.conn,
      "INSERT INTO handoffs(id,booking_id,handoff_type,unit_id,depot_id,return_depot_id,condition_grade,notes,photo_ids_json,borrower_signature,custodian_signature,sealed_hash,is_sealed,performed_by,performed_by_name,created_at) VALUES(?,?,'checkout',?,?,'',?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(sh, 1, ho_id)
    bind_str(sh, 2, bk.id)
    bind_str(sh, 3, uid_str)
    bind_str(sh, 4, bk.depot_id)
    bind_str(
      sh,
      5,
      match condition_grade {
        "A" | "B" | "C" => condition_grade
        _ => "A"
      },
    )
    bind_str(sh, 6, notes)
    bind_str(sh, 7, encode_str_array(photo_ids))
    bind_str(sh, 8, borrower_sig)
    bind_str(sh, 9, custodian_sig)
    bind_str(sh, 10, sealed_hash)
    bind_bool(sh, 11, sealed)
    bind_int(sh, 12, actor.userid)
    bind_str(sh, 13, actor.nickname)
    bind_str(sh, 14, now_str)
    step_and_finalize(sh)

    for ci in check_items {
      let sci = prepare_stmt(
        self.conn,
        "INSERT INTO check_items(id,handoff_id,booking_id,unit_id,item_name,expected_qty,actual_qty,is_accessory,status,notes) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      bind_str(sci, 1, next_id("ci"))
      bind_str(sci, 2, ho_id)
      bind_str(sci, 3, bk.id)
      bind_str(sci, 4, uid_str)
      bind_str(sci, 5, ci.item_name)
      bind_int(sci, 6, ci.expected_qty)
      bind_int(sci, 7, ci.actual_qty)
      bind_bool(sci, 8, ci.is_accessory)
      bind_str(sci, 9, ci.status)
      bind_str(sci, 10, ci.notes)
      step_and_finalize(sci)
    }

    // Update reservation checked_out_qty & status
    let next_co = res.checked_out_qty + out_qty
    let next_rstatus = if next_co >= res.qty { "checked_out" } else { "active" }
    let sr = prepare_stmt(
      self.conn,
      "UPDATE reservations SET checked_out_qty = ?, status = ?, version = version + 1 WHERE id = ?",
    )
    bind_int(sr, 1, next_co)
    bind_str(sr, 2, next_rstatus)
    bind_str(sr, 3, res.id)
    step_and_finalize(sr)

    // Mark physical unit OUT
    if uid_str != "" {
      let su = prepare_stmt(
        self.conn,
        "UPDATE units SET status = 'out', current_booking_id = ?, updated_at = ?, version = version + 1 WHERE id = ?",
      )
      bind_str(su, 1, bk.id)
      bind_str(su, 2, now_str)
      bind_str(su, 3, uid_str)
      step_and_finalize(su)
    }

    // Recompute booking status (checked_out vs partially_out)
    let mut all_out = true
    let s_chk = prepare_stmt(
      self.conn,
      "SELECT qty,checked_out_qty FROM reservations WHERE booking_id = ? AND status != 'released'",
    )
    bind_str(s_chk, 1, bk.id)
    while (stmt_step(s_chk)) {
      if col_int(s_chk, 1) < col_int(s_chk, 0) {
        all_out = false
      }
    }
    finish_stmt(s_chk)
    let next_bk_status = if all_out { "checked_out" } else { "partially_out" }
    let sb = prepare_stmt(
      self.conn,
      "UPDATE bookings SET status = ?, updated_at = ?, version = version + 1 WHERE id = ?",
    )
    bind_str(sb, 1, next_bk_status)
    bind_str(sb, 2, now_str)
    bind_str(sb, 3, bk.id)
    step_and_finalize(sb)

    self.write_audit(
      bk.depot_id,
      "handoff",
      ho_id,
      "checkout_handoff",
      actor.userid,
      actor.nickname,
      bk.status,
      next_bk_status,
      "出借交接完成（实物：\{uid_str}，签收封存：\{sealed}）",
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let ho = self.get_handoff(ho_id).unwrap()
  let updated_bk = self.get_booking(bk.id).unwrap()
  (ho, updated_bk)
}

///|
/// Perform Return Handoff (PRD §20.2 & §20.3):
/// - CRITICAL INVARIANT: Returning the main unit body does NOT release unreturned accessories!
///   If any mandatory accessory is unreturned/missing:
///   * Reservation stays `partially_returned` (NOT `released` / `returned`)
///   * Booking stays `partially_returned` (NOT `returned` / `closed`)
///   * Unit stays `pending_inspect` (NOT `available`) until missing accessories are returned or resolved.
/// - Cross-depot return marks unit `in_transit` (awaiting transfer_in) rather than immediately `available`.
/// - Normal complete return moves unit to `pending_inspect` so custodian must pass post-return inspection before back to `available`.
pub fn Store::perform_return(
  self : Store,
  booking_id : String,
  unit_key : String,
  return_qty : Int32,
  return_depot_id : String,
  condition_grade : String,
  returned_accessories : Array[String],
  notes : String,
  photo_ids : Array[String],
  borrower_sig : String,
  custodian_sig : String,
  check_items : Array[HandoffCheckInput],
  actor : AuthUser,
) -> (Handoff, Booking) raise @plugin_kit.ApiFail {
  let bk = match self.get_booking(booking_id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("预约单不存在")
  }
  let target_depot = if return_depot_id != "" {
    return_depot_id
  } else {
    bk.depot_id
  }
  if !actor.can_handoff(bk.depot_id) && !actor.can_handoff(target_depot) {
    raise @plugin_kit.Forbidden("无权执行该库点的归还验收")
  }
  if bk.status != "checked_out" &&
    bk.status != "partially_out" &&
    bk.status != "partially_returned" {
    raise @plugin_kit.Conflict(
      "INVALID_RETURN_STATE",
      "当前订单状态（\{bk.status}）不可执行归还交接",
    )
  }

  let mut resolved_unit : UnitItem? = None
  if unit_key.trim().to_owned() != "" {
    resolved_unit = self.get_unit(unit_key)
  }
  let mut target_res : Reservation? = None
  for r in bk.reservations {
    if r.status == "checked_out" || r.status == "partially_returned" {
      match resolved_unit {
        Some(u) =>
          if r.unit_id == u.id || (r.unit_id == "" && r.pool_id == u.pool_id) {
            target_res = Some(r)
            break
          }
        None => {
          target_res = Some(r)
          if r.unit_id != "" {
            resolved_unit = self.get_unit(r.unit_id)
          }
          break
        }
      }
    }
  }
  let res = match target_res {
    Some(r) => r
    None => raise @plugin_kit.Conflict("NOTHING_TO_RETURN", "该订单已无在借项待归还")
  }

  // Accumulate returned accessories (union of previously returned + newly returned)
  let merged_acc : Array[String] = []
  for a in res.accessories_returned {
    if !merged_acc.contains(a) {
      merged_acc.push(a)
    }
  }
  for a in returned_accessories {
    let t = a.trim().to_owned()
    if t != "" && !merged_acc.contains(t) {
      merged_acc.push(t)
    }
  }
  // Check if any required accessory is still missing/unreturned
  let missing_acc : Array[String] = []
  for req_a in res.accessories_total {
    if !merged_acc.contains(req_a) {
      missing_acc.push(req_a)
    }
  }

  let ret_q = if return_qty < 0 { 0 } else { return_qty }
  let next_ret_qty = if res.returned_qty + ret_q > res.checked_out_qty {
    res.checked_out_qty
  } else {
    res.returned_qty + ret_q
  }
  // Main unit returned AND all accessories returned?
  let res_fully_returned = next_ret_qty >= res.checked_out_qty &&
    missing_acc.length() == 0
  let next_res_status = if res_fully_returned {
    "returned"
  } else {
    "partially_returned"
  }

  let ho_id = next_id("ho")
  let now_str = @plugin_kit.now_iso()
  let uid_str = match resolved_unit {
    Some(u) => u.id
    None => res.unit_id
  }
  let is_cross_depot = target_depot != bk.depot_id
  let sealed = borrower_sig.trim().to_owned() != "" ||
    custodian_sig.trim().to_owned() != ""
  let sealed_hash = if sealed {
    @plugin_kit.sha256_hex(
      @utf8.encode(
        "\{ho_id}|\{bk.id}|\{uid_str}|return|\{condition_grade}|\{borrower_sig}|\{custodian_sig}|\{now_str}",
      ),
    )
  } else {
    ""
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let sh = prepare_stmt(
      self.conn,
      "INSERT INTO handoffs(id,booking_id,handoff_type,unit_id,depot_id,return_depot_id,condition_grade,notes,photo_ids_json,borrower_signature,custodian_signature,sealed_hash,is_sealed,performed_by,performed_by_name,created_at) VALUES(?,?,'return',?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(sh, 1, ho_id)
    bind_str(sh, 2, bk.id)
    bind_str(sh, 3, uid_str)
    bind_str(sh, 4, bk.depot_id)
    bind_str(sh, 5, target_depot)
    bind_str(
      sh,
      6,
      match condition_grade {
        "A" | "B" | "C" => condition_grade
        _ => "A"
      },
    )
    bind_str(sh, 7, notes)
    bind_str(sh, 8, encode_str_array(photo_ids))
    bind_str(sh, 9, borrower_sig)
    bind_str(sh, 10, custodian_sig)
    bind_str(sh, 11, sealed_hash)
    bind_bool(sh, 12, sealed)
    bind_int(sh, 13, actor.userid)
    bind_str(sh, 14, actor.nickname)
    bind_str(sh, 15, now_str)
    step_and_finalize(sh)

    // Record explicit check items + auto-record unreturned accessories
    for ci in check_items {
      let sci = prepare_stmt(
        self.conn,
        "INSERT INTO check_items(id,handoff_id,booking_id,unit_id,item_name,expected_qty,actual_qty,is_accessory,status,notes) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      bind_str(sci, 1, next_id("ci"))
      bind_str(sci, 2, ho_id)
      bind_str(sci, 3, bk.id)
      bind_str(sci, 4, uid_str)
      bind_str(sci, 5, ci.item_name)
      bind_int(sci, 6, ci.expected_qty)
      bind_int(sci, 7, ci.actual_qty)
      bind_bool(sci, 8, ci.is_accessory)
      bind_str(sci, 9, ci.status)
      bind_str(sci, 10, ci.notes)
      step_and_finalize(sci)
    }
    for ma in missing_acc {
      let sci = prepare_stmt(
        self.conn,
        "INSERT INTO check_items(id,handoff_id,booking_id,unit_id,item_name,expected_qty,actual_qty,is_accessory,status,notes) VALUES(?,?,?,?,?,1,0,1,'unreturned','主机先还，配件未归还')",
      )
      bind_str(sci, 1, next_id("ci"))
      bind_str(sci, 2, ho_id)
      bind_str(sci, 3, bk.id)
      bind_str(sci, 4, uid_str)
      bind_str(sci, 5, ma)
      step_and_finalize(sci)
    }

    // Update reservation
    let sr = prepare_stmt(
      self.conn,
      "UPDATE reservations SET returned_qty = ?, accessories_returned_json = ?, status = ?, version = version + 1 WHERE id = ?",
    )
    bind_int(sr, 1, next_ret_qty)
    bind_str(sr, 2, encode_str_array(merged_acc))
    bind_str(sr, 3, next_res_status)
    bind_str(sr, 4, res.id)
    step_and_finalize(sr)

    // Update physical unit: NEVER directly available! Must go through pending_inspect or in_transit!
    if uid_str != "" {
      let next_unit_status = if is_cross_depot {
        "in_transit"
      } else {
        "pending_inspect"
      }
      let su = prepare_stmt(
        self.conn,
        "UPDATE units SET status = ?, condition_grade = ?, current_booking_id = ?, updated_at = ?, version = version + 1 WHERE id = ?",
      )
      bind_str(su, 1, next_unit_status)
      bind_str(
        su,
        2,
        match condition_grade {
          "A" | "B" | "C" => condition_grade
          _ => "A"
        },
      )
      // Keep current_booking_id bound while accessories remain unreturned!
      bind_str(su, 3, if res_fully_returned { "" } else { bk.id })
      bind_str(su, 4, now_str)
      bind_str(su, 5, uid_str)
      step_and_finalize(su)
    }

    // Determine next booking status
    let mut all_res_returned = true
    let s_chk = prepare_stmt(
      self.conn,
      "SELECT status FROM reservations WHERE booking_id = ? AND status != 'released'",
    )
    bind_str(s_chk, 1, bk.id)
    while (stmt_step(s_chk)) {
      if col_str(s_chk, 0) != "returned" {
        all_res_returned = false
      }
    }
    finish_stmt(s_chk)
    let next_bk_status = if all_res_returned {
      "pending_inspect"
    } else {
      "partially_returned"
    }
    let risk_note = if missing_acc.length() > 0 {
      "主机已还，仍有未还配件：" + missing_acc.join("、")
    } else if is_cross_depot {
      "异地还入待转运回原库点"
    } else {
      ""
    }
    let sb = prepare_stmt(
      self.conn,
      "UPDATE bookings SET status = ?, conflict_risk_note = ?, final_fee_cents = CASE WHEN final_fee_cents = 0 THEN estimated_fee_cents ELSE final_fee_cents END, updated_at = ?, version = version + 1 WHERE id = ?",
    )
    bind_str(sb, 1, next_bk_status)
    bind_str(sb, 2, risk_note)
    bind_str(sb, 3, now_str)
    bind_str(sb, 4, bk.id)
    step_and_finalize(sb)

    self.write_audit(
      bk.depot_id,
      "handoff",
      ho_id,
      "return_handoff",
      actor.userid,
      actor.nickname,
      bk.status,
      next_bk_status,
      if missing_acc.length() > 0 {
        "归还登记完成，未还配件尚未释放：" + missing_acc.join("、")
      } else {
        "归还登记完成，进入待复检"
      },
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let ho = self.get_handoff(ho_id).unwrap()
  let updated_bk = self.get_booking(bk.id).unwrap()
  (ho, updated_bk)
}

///|
/// Custodian completes post-return inspection on a physical unit:
/// - `outcome = "pass"` -> unit becomes `available` (ONLY if no unreturned accessories remain on bound booking!)
/// - `outcome = "maintenance"` -> unit moves to `maintenance` quarantine
/// - `outcome = "transfer_arrived"` -> `in_transit` unit arrives at home depot and enters `pending_inspect`
pub fn Store::inspect_unit(
  self : Store,
  unit_id : String,
  outcome : String,
  reason : String,
  maintenance_until_ms : Int64,
  actor : AuthUser,
) -> UnitItem raise @plugin_kit.ApiFail {
  let u = match self.get_unit(unit_id) {
    Some(x) => x
    None => raise @plugin_kit.NotFound("实物不存在")
  }
  if !actor.can_manage_pool(u.depot_id) {
    raise @plugin_kit.Forbidden("无权执行该库点的复检放行或维修封锁")
  }
  // If bound to a partially_returned booking with missing accessories, cannot release directly to available!
  if outcome == "pass" && u.current_booking_id != "" {
    if self.get_booking(u.current_booking_id) is Some(bk) {
      if bk.status == "partially_returned" {
        raise @plugin_kit.Conflict(
          "ACCESSORIES_UNRETURNED",
          "订单 \{bk.booking_no} 仍有未归还配件，必须补还配件或建立缺件定损单后方可释放实物回可用池",
        )
      }
    }
  }

  let now_str = @plugin_kit.now_iso()
  let next_status = match outcome {
    "pass" => "available"
    "maintenance" => "maintenance"
    "transfer_arrived" => "pending_inspect"
    _ => raise @plugin_kit.BadRequest("INVALID_OUTCOME", "无效的复检结果")
  }

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let su = prepare_stmt(
      self.conn,
      "UPDATE units SET status = ?, maintenance_reason = ?, maintenance_until_ms = ?, current_booking_id = CASE WHEN ? = 'available' THEN '' ELSE current_booking_id END, updated_at = ?, version = version + 1 WHERE id = ?",
    )
    bind_str(su, 1, next_status)
    bind_str(su, 2, if next_status == "maintenance" { reason } else { "" })
    bind_i64(su, 3, if next_status == "maintenance" { maintenance_until_ms } else { 0L })
    bind_str(su, 4, next_status)
    bind_str(su, 5, now_str)
    bind_str(su, 6, u.id)
    step_and_finalize(su)

    if next_status == "maintenance" {
      let now_ms = @plugin_kit.now_ms()
      let end_ms = if maintenance_until_ms > now_ms {
        maintenance_until_ms
      } else {
        now_ms + 48L * 3_600_000L
      }
      let smb = prepare_stmt(
        self.conn,
        "INSERT INTO maintenance_blocks(id,unit_id,pool_id,block_type,reason,start_ms,end_ms,status,created_by,created_at) VALUES(?,?,?,'maintenance',?,?,?,'active',?,?)",
      )
      bind_str(smb, 1, next_id("mb"))
      bind_str(smb, 2, u.id)
      bind_str(smb, 3, u.pool_id)
      bind_str(smb, 4, reason)
      bind_i64(smb, 5, now_ms)
      bind_i64(smb, 6, end_ms)
      bind_int(smb, 7, actor.userid)
      bind_str(smb, 8, now_str)
      step_and_finalize(smb)
    } else if next_status == "available" {
      // Release any active maintenance blocks on this unit
      let srm = prepare_stmt(
        self.conn,
        "UPDATE maintenance_blocks SET status = 'released' WHERE unit_id = ? AND status = 'active'",
      )
      bind_str(srm, 1, u.id)
      step_and_finalize(srm)
      // Also release any `returned` reservations for this unit and advance booking to pending_settlement / closed
      let sr_find = prepare_stmt(
        self.conn,
        "SELECT DISTINCT booking_id FROM reservations WHERE unit_id = ? AND status = 'returned'",
      )
      bind_str(sr_find, 1, u.id)
      let bids : Array[String] = []
      while (stmt_step(sr_find)) {
        bids.push(col_str(sr_find, 0))
      }
      finish_stmt(sr_find)

      let sr_rel = prepare_stmt(
        self.conn,
        "UPDATE reservations SET status = 'released', version = version + 1 WHERE unit_id = ? AND status = 'returned'",
      )
      bind_str(sr_rel, 1, u.id)
      step_and_finalize(sr_rel)

      for bid in bids {
        let sb = prepare_stmt(
          self.conn,
          "UPDATE bookings SET status = CASE WHEN status = 'pending_inspect' THEN 'pending_settlement' ELSE status END, updated_at = ?, version = version + 1 WHERE id = ?",
        )
        bind_str(sb, 1, now_str)
        bind_str(sb, 2, bid)
        step_and_finalize(sb)
      }
    }

    self.write_audit(
      u.depot_id,
      "unit",
      u.id,
      "inspect_unit",
      actor.userid,
      actor.nickname,
      u.status,
      next_status,
      reason,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  self.get_unit(u.id).unwrap()
}

///|
pub fn Store::get_handoff(self : Store, id : String) -> Handoff? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT h.id,h.booking_id,h.handoff_type,h.unit_id,COALESCE(u.serial_no,''),h.depot_id,h.return_depot_id,h.condition_grade,h.notes,h.photo_ids_json,h.borrower_signature,h.custodian_signature,h.sealed_hash,h.is_sealed,h.performed_by,h.performed_by_name,h.created_at FROM handoffs h LEFT JOIN units u ON u.id = h.unit_id WHERE h.id = ?",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  if !stmt_step(stmt) {
    finish_stmt(stmt)
    return None
  }
  let ho : Handoff = {
    id: col_str(stmt, 0),
    booking_id: col_str(stmt, 1),
    handoff_type: col_str(stmt, 2),
    unit_id: col_str(stmt, 3),
    unit_serial: col_str(stmt, 4),
    depot_id: col_str(stmt, 5),
    return_depot_id: col_str(stmt, 6),
    condition_grade: col_str(stmt, 7),
    notes: col_str(stmt, 8),
    photo_ids: decode_str_array(col_str(stmt, 9)),
    borrower_signature: col_str(stmt, 10),
    custodian_signature: col_str(stmt, 11),
    sealed_hash: col_str(stmt, 12),
    is_sealed: col_bool(stmt, 13),
    performed_by: col_int(stmt, 14),
    performed_by_name: col_str(stmt, 15),
    created_at: col_str(stmt, 16),
    check_items: [],
  }
  finish_stmt(stmt)
  let items = self.list_check_items_for_handoff(id)
  Some({ ..ho, check_items: items })
}

///|
fn Store::list_check_items_for_handoff(
  self : Store,
  handoff_id : String,
) -> Array[CheckItem] {
  let out : Array[CheckItem] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,handoff_id,booking_id,unit_id,item_name,expected_qty,actual_qty,is_accessory,status,notes FROM check_items WHERE handoff_id = ?",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, handoff_id)
  while (stmt_step(stmt)) {
    out.push({
      id: col_str(stmt, 0),
      handoff_id: col_str(stmt, 1),
      booking_id: col_str(stmt, 2),
      unit_id: col_str(stmt, 3),
      item_name: col_str(stmt, 4),
      expected_qty: col_int(stmt, 5),
      actual_qty: col_int(stmt, 6),
      is_accessory: col_bool(stmt, 7),
      status: col_str(stmt, 8),
      notes: col_str(stmt, 9),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::list_handoffs(
  self : Store,
  booking_id~ : String = "",
) -> Array[Handoff] {
  let ids : Array[String] = []
  let stmt = if booking_id != "" {
    let s = prepare_stmt(
      self.conn,
      "SELECT id FROM handoffs WHERE booking_id = ? ORDER BY created_at DESC",
    ) catch {
      _ => return []
    }
    bind_str(s, 1, booking_id)
    s
  } else {
    prepare_stmt(
      self.conn,
      "SELECT id FROM handoffs ORDER BY created_at DESC LIMIT 80",
    ) catch {
      _ => return []
    }
  }
  while (stmt_step(stmt)) {
    ids.push(col_str(stmt, 0))
  }
  finish_stmt(stmt)
  let out : Array[Handoff] = []
  for id in ids {
    if self.get_handoff(id) is Some(h) {
      out.push(h)
    }
  }
  out
}

///|
/// Deposit Ledger operations (PRD §20.2 & §20.3 & G1):
/// - `collect`: records deposit receipt (recordkeeping only, does not process payments)
/// - `refund`: validates balance >= amount (never negative!)
/// - `deduction`: requires approval (posted immediately only if `auto_approve` is false -> pending_approval,
///   then approved by a DIFFERENT user to satisfy G1 no self-review of financial adjustments!)
/// - `extra_receivable`: records additional receivable beyond deposit
pub fn Store::list_deposit_entries(
  self : Store,
  booking_id~ : String = "",
) -> Array[DepositEntry] {
  let out : Array[DepositEntry] = []
  let stmt = if booking_id != "" {
    let s = prepare_stmt(
      self.conn,
      "SELECT d.id,d.entry_no,d.booking_id,COALESCE(b.booking_no,''),d.entry_type,d.amount_cents,d.currency,d.status,d.damage_case_id,d.reason,d.created_by,d.approved_by,d.created_at,d.approved_at FROM deposit_entries d LEFT JOIN bookings b ON b.id = d.booking_id WHERE d.booking_id = ? ORDER BY d.created_at ASC",
    ) catch {
      _ => return out
    }
    bind_str(s, 1, booking_id)
    s
  } else {
    prepare_stmt(
      self.conn,
      "SELECT d.id,d.entry_no,d.booking_id,COALESCE(b.booking_no,''),d.entry_type,d.amount_cents,d.currency,d.status,d.damage_case_id,d.reason,d.created_by,d.approved_by,d.created_at,d.approved_at FROM deposit_entries d LEFT JOIN bookings b ON b.id = d.booking_id ORDER BY d.created_at DESC LIMIT 200",
    ) catch {
      _ => return out
    }
  }
  while (stmt_step(stmt)) {
    out.push({
      id: col_str(stmt, 0),
      entry_no: col_str(stmt, 1),
      booking_id: col_str(stmt, 2),
      booking_no: col_str(stmt, 3),
      entry_type: col_str(stmt, 4),
      amount_cents: col_i64(stmt, 5),
      currency: col_str(stmt, 6),
      status: col_str(stmt, 7),
      damage_case_id: col_str(stmt, 8),
      reason: col_str(stmt, 9),
      created_by: col_int(stmt, 10),
      approved_by: col_int(stmt, 11),
      created_at: col_str(stmt, 12),
      approved_at: col_str(stmt, 13),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_deposit_entry(
  self : Store,
  booking_id : String,
  entry_type : String,
  amount_cents : Int64,
  damage_case_id : String,
  reason : String,
  actor : AuthUser,
) -> (DepositEntry, DepositLedgerSummary) raise @plugin_kit.ApiFail {
  if !actor.can_finance() {
    raise @plugin_kit.Forbidden("仅财务或管理员可登记押金与应收流水")
  }
  let bk = match self.get_booking(booking_id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("预约单不存在")
  }
  if amount_cents <= 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "金额必须大于 0")
  }
  let valid_type = match entry_type {
    "collect" | "refund" | "deduction" | "extra_receivable" => entry_type
    _ => raise @plugin_kit.BadRequest("INVALID_ENTRY_TYPE", "不支持的押金流水类型")
  }

  let id = next_id("dep")
  let now_str = @plugin_kit.now_iso()
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM deposit_entries")
  let eno = "DEP-2026-\{cnt + 1L}"

  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    let existing = self.list_deposit_entries(booking_id=bk.id)
    let summary = compute_deposit_summary(existing)
    if valid_type == "refund" || valid_type == "deduction" {
      // Reserve pending deductions too so concurrent requests cannot overdraw
      let available_for_outflow = summary.balance_cents -
        summary.pending_deduction_cents
      match validate_deposit_outflow(available_for_outflow, amount_cents) {
        Err(msg) => raise @plugin_kit.Conflict("DEPOSIT_OVERDRAW", msg)
        Ok(_) => ()
      }
    }

    // Deductions enter `pending_approval` so a second reviewer approves (G1 no self-review)
    let status = if valid_type == "deduction" {
      "pending_approval"
    } else {
      "posted"
    }
    let approved_by = if status == "posted" { actor.userid } else { 0 }
    let approved_at = if status == "posted" { now_str } else { "" }

    let st = prepare_stmt(
      self.conn,
      "INSERT INTO deposit_entries(id,entry_no,booking_id,entry_type,amount_cents,currency,status,damage_case_id,reason,created_by,approved_by,created_at,approved_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    bind_str(st, 1, id)
    bind_str(st, 2, eno)
    bind_str(st, 3, bk.id)
    bind_str(st, 4, valid_type)
    bind_i64(st, 5, amount_cents)
    bind_str(st, 6, bk.currency)
    bind_str(st, 7, status)
    bind_str(st, 8, damage_case_id)
    bind_str(st, 9, reason)
    bind_int(st, 10, actor.userid)
    bind_int(st, 11, approved_by)
    bind_str(st, 12, now_str)
    bind_str(st, 13, approved_at)
    step_and_finalize(st)

    self.write_audit(
      bk.depot_id,
      "deposit_entry",
      id,
      "deposit_" + valid_type,
      actor.userid,
      actor.nickname,
      summary.balance_cents.to_string(),
      status,
      "登记押金流水 \{eno} (\{valid_type}: \{amount_cents}分) \{reason}",
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }

  let updated_entries = self.list_deposit_entries(booking_id=bk.id)
  let updated_summary = compute_deposit_summary(updated_entries)
  let mut created_entry : DepositEntry? = None
  for e in updated_entries {
    if e.id == id {
      created_entry = Some(e)
      break
    }
  }
  (created_entry.unwrap(), updated_summary)
}

///|
/// Approve or reject a pending deposit deduction.
/// Enforces G1 rule: actor CANNOT self-approve a financial deduction they created!
pub fn Store::review_deposit_deduction(
  self : Store,
  entry_id : String,
  approve : Bool,
  reason : String,
  actor : AuthUser,
) -> (DepositEntry, DepositLedgerSummary) raise @plugin_kit.ApiFail {
  if !actor.can_finance() {
    raise @plugin_kit.Forbidden("仅财务或管理员可复核押金抵扣")
  }
  let all = self.list_deposit_entries()
  let mut target : DepositEntry? = None
  for e in all {
    if e.id == entry_id {
      target = Some(e)
      break
    }
  }
  let entry = match target {
    Some(e) => e
    None => raise @plugin_kit.NotFound("押金流水不存在")
  }
  if entry.status != "pending_approval" {
    raise @plugin_kit.Conflict("ALREADY_REVIEWED", "该笔押金抵扣已复核，不可重复操作")
  }
  // G1 strict rule: cannot self-review own financial adjustment!
  if approve && entry.created_by == actor.userid {
    raise @plugin_kit.Forbidden(
      "禁止复核自己发起的财务抵扣申请，请由其他财务或管理员复核确认",
    )
  }

  let now_str = @plugin_kit.now_iso()
  exec_sql(self.conn, "BEGIN IMMEDIATE")
  try {
    if approve {
      let existing = self.list_deposit_entries(booking_id=entry.booking_id)
      let summary = compute_deposit_summary(existing)
      match validate_deposit_outflow(summary.balance_cents, entry.amount_cents) {
        Err(msg) => raise @plugin_kit.Conflict("DEPOSIT_OVERDRAW", msg)
        Ok(_) => ()
      }
    }
    let next_status = if approve { "posted" } else { "rejected" }
    let st = prepare_stmt(
      self.conn,
      "UPDATE deposit_entries SET status = ?, approved_by = ?, approved_at = ? WHERE id = ?",
    )
    bind_str(st, 1, next_status)
    bind_int(st, 2, actor.userid)
    bind_str(st, 3, now_str)
    bind_str(st, 4, entry.id)
    step_and_finalize(st)

    self.write_audit(
      "",
      "deposit_entry",
      entry.id,
      if approve { "approve_deduction" } else { "reject_deduction" },
      actor.userid,
      actor.nickname,
      "pending_approval",
      next_status,
      reason,
    )
    exec_sql(self.conn, "COMMIT")
  } catch {
    e => {
      exec_sql(self.conn, "ROLLBACK") catch { _ => () }
      raise e
    }
  }
  let updated_entries = self.list_deposit_entries(booking_id=entry.booking_id)
  let updated_summary = compute_deposit_summary(updated_entries)
  let mut found : DepositEntry? = None
  for e in updated_entries {
    if e.id == entry.id {
      found = Some(e)
      break
    }
  }
  (found.unwrap(), updated_summary)
}

///|
pub fn Store::list_damage_cases(
  self : Store,
  booking_id~ : String = "",
) -> Array[DamageCase] {
  let out : Array[DamageCase] = []
  let stmt = if booking_id != "" {
    let s = prepare_stmt(
      self.conn,
      "SELECT c.id,c.case_no,c.booking_id,COALESCE(b.booking_no,''),c.unit_id,COALESCE(u.serial_no,''),c.handoff_id,c.case_type,c.severity,c.description,c.photo_ids_json,c.claim_cents,c.approved_cents,c.status,c.linked_task_id,c.created_by,c.resolved_by,c.created_at,c.updated_at,c.version FROM damage_cases c LEFT JOIN bookings b ON b.id = c.booking_id LEFT JOIN units u ON u.id = c.unit_id WHERE c.booking_id = ? ORDER BY c.created_at DESC",
    ) catch {
      _ => return out
    }
    bind_str(s, 1, booking_id)
    s
  } else {
    prepare_stmt(
      self.conn,
      "SELECT c.id,c.case_no,c.booking_id,COALESCE(b.booking_no,''),c.unit_id,COALESCE(u.serial_no,''),c.handoff_id,c.case_type,c.severity,c.description,c.photo_ids_json,c.claim_cents,c.approved_cents,c.status,c.linked_task_id,c.created_by,c.resolved_by,c.created_at,c.updated_at,c.version FROM damage_cases c LEFT JOIN bookings b ON b.id = c.booking_id LEFT JOIN units u ON u.id = c.unit_id ORDER BY c.created_at DESC LIMIT 100",
    ) catch {
      _ => return out
    }
  }
  while (stmt_step(stmt)) {
    out.push({
      id: col_str(stmt, 0),
      case_no: col_str(stmt, 1),
      booking_id: col_str(stmt, 2),
      booking_no: col_str(stmt, 3),
      unit_id: col_str(stmt, 4),
      unit_serial: col_str(stmt, 5),
      handoff_id: col_str(stmt, 6),
      case_type: col_str(stmt, 7),
      severity: col_str(stmt, 8),
      description: col_str(stmt, 9),
      photo_ids: decode_str_array(col_str(stmt, 10)),
      claim_cents: col_i64(stmt, 11),
      approved_cents: col_i64(stmt, 12),
      status: col_str(stmt, 13),
      linked_task_id: col_int(stmt, 14),
      created_by: col_int(stmt, 15),
      resolved_by: col_int(stmt, 16),
      created_at: col_str(stmt, 17),
      updated_at: col_str(stmt, 18),
      version: col_int(stmt, 19),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_damage_case(
  self : Store,
  booking_id : String,
  unit_id : String,
  handoff_id : String,
  case_type : String,
  severity : String,
  description : String,
  photo_ids : Array[String],
  claim_cents : Int64,
  actor : AuthUser,
) -> DamageCase raise @plugin_kit.ApiFail {
  let bk = match self.get_booking(booking_id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("预约单不存在")
  }
  if !actor.can_handoff(bk.depot_id) && !actor.can_finance() {
    raise @plugin_kit.Forbidden("仅保管人、调度员或财务可创建缺损/争议单")
  }
  let id = next_id("dmg")
  let cnt = scalar_i64(self.conn, "SELECT COUNT(*) FROM damage_cases")
  let cno = "DMG-2026-\{cnt + 1L}"
  let now_str = @plugin_kit.now_iso()
  let st = prepare_stmt(
    self.conn,
    "INSERT INTO damage_cases(id,case_no,booking_id,unit_id,handoff_id,case_type,severity,description,photo_ids_json,claim_cents,approved_cents,status,linked_task_id,created_by,resolved_by,created_at,updated_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,0,'open',0,?,0,?,?,1)",
  )
  bind_str(st, 1, id)
  bind_str(st, 2, cno)
  bind_str(st, 3, bk.id)
  bind_str(st, 4, unit_id)
  bind_str(st, 5, handoff_id)
  bind_str(st, 6, case_type)
  bind_str(st, 7, severity)
  bind_str(st, 8, description)
  bind_str(st, 9, encode_str_array(photo_ids))
  bind_i64(st, 10, if claim_cents < 0L { 0L } else { claim_cents })
  bind_int(st, 11, actor.userid)
  bind_str(st, 12, now_str)
  bind_str(st, 13, now_str)
  step_and_finalize(st)
  self.write_audit(
    bk.depot_id,
    "damage_case",
    id,
    "create_damage_case",
    actor.userid,
    actor.nickname,
    "",
    "open",
    "登记缺损争议单 \{cno}：\{description}",
  )
  let list = self.list_damage_cases(booking_id=bk.id)
  for c in list {
    if c.id == id {
      return c
    }
  }
  raise @plugin_kit.Internal("创建缺损单后读取失败")
}

///|
pub fn Store::update_damage_case(
  self : Store,
  case_id : String,
  status : String,
  approved_cents : Int64,
  linked_task_id : Int32,
  actor : AuthUser,
) -> DamageCase raise @plugin_kit.ApiFail {
  let list = self.list_damage_cases()
  let mut target : DamageCase? = None
  for c in list {
    if c.id == case_id {
      target = Some(c)
      break
    }
  }
  let cur = match target {
    Some(c) => c
    None => raise @plugin_kit.NotFound("缺损单不存在")
  }
  if !actor.can_dispatch() && !actor.can_finance() && !actor.is_custodian {
    raise @plugin_kit.Forbidden("无权更新缺损争议单")
  }
  let next_status = if status != "" { status } else { cur.status }
  let next_cents = if approved_cents >= 0L {
    approved_cents
  } else {
    cur.approved_cents
  }
  let next_task = if linked_task_id > 0 {
    linked_task_id
  } else {
    cur.linked_task_id
  }
  let now_str = @plugin_kit.now_iso()
  let st = prepare_stmt(
    self.conn,
    "UPDATE damage_cases SET status = ?, approved_cents = ?, linked_task_id = ?, resolved_by = ?, updated_at = ?, version = version + 1 WHERE id = ?",
  )
  bind_str(st, 1, next_status)
  bind_i64(st, 2, next_cents)
  bind_int(st, 3, next_task)
  bind_int(st, 4, actor.userid)
  bind_str(st, 5, now_str)
  bind_str(st, 6, cur.id)
  step_and_finalize(st)
  self.write_audit(
    "",
    "damage_case",
    cur.id,
    "update_damage_case",
    actor.userid,
    actor.nickname,
    cur.status,
    next_status,
    "核定金额 \{next_cents} 分，关联任务 #\{next_task}",
  )
  let refreshed = self.list_damage_cases(booking_id=cur.booking_id)
  for c in refreshed {
    if c.id == cur.id {
      return c
    }
  }
  raise @plugin_kit.Internal("更新缺损单后读取失败")
}

///|
/// List bookings at risk: overdue checked_out bookings + upcoming reserved bookings impacted by overdue/unavailable units,
/// WITH concrete replacement unit suggestions (never auto-bumping!).
pub fn Store::list_at_risk_bookings(self : Store) -> Json {
  let all = self.list_bookings()
  let now = @plugin_kit.now_ms()
  let overdue_list : Array[Json] = []
  let impacted_list : Array[Json] = []

  // Map overdue unit_id -> overdue booking_no
  let overdue_unit_map : Map[String, String] = Map([])
  for bk in all {
    if bk.is_overdue {
      overdue_list.push(bk.to_json())
      for r in bk.reservations {
        if r.unit_id != "" {
          overdue_unit_map[r.unit_id] = bk.booking_no
        }
      }
    }
  }

  for bk in all {
    if bk.status == "reserved" || bk.status == "staging" {
      let mut blocked_unit = ""
      let mut blocker_no = ""
      let suggested_repl : Array[Json] = []
      for r in bk.reservations {
        if r.unit_id != "" {
          if overdue_unit_map.get(r.unit_id) is Some(bno) {
            blocked_unit = r.unit_serial
            blocker_no = bno
            // Find available replacement units in same pool or replacement_pool_id
            let avail_same = self.list_units(
              pool_id=r.pool_id,
              status="available",
            )
            for su in avail_same {
              let sm : Map[String, Json] = Map([])
              sm["unitId"] = Json::string(su.id)
              sm["serialNo"] = Json::string(su.serial_no)
              sm["poolName"] = Json::string(su.pool_name)
              sm["conditionGrade"] = Json::string(su.condition_grade)
              suggested_repl.push(Json::object(sm))
            }
          }
        }
      }
      if blocker_no != "" || bk.conflict_risk_note != "" {
        let im : Map[String, Json] = Map([])
        im["booking"] = bk.to_json()
        im["blockedUnitSerial"] = Json::string(blocked_unit)
        im["blockerBookingNo"] = Json::string(blocker_no)
        im["suggestedReplacements"] = Json::array(suggested_repl)
        im["startsInMinutes"] = Json::number(
          ((bk.start_ms - now) / 60_000L).to_double(),
        )
        im["autoBump"] = Json::boolean(false)
        impacted_list.push(Json::object(im))
      }
    }
  }

  let m : Map[String, Json] = Map([])
  m["overdueCount"] = Json::number(overdue_list.length().to_double())
  m["impactedCount"] = Json::number(impacted_list.length().to_double())
  m["overdueBookings"] = Json::array(overdue_list)
  m["impactedBookings"] = Json::array(impacted_list)
  Json::object(m)
}

///|
/// Dashboard KPIs + Utilization + Idle Ranking + Storage Quota.
/// Note: Deposits are strictly EXCLUDED from rental revenue!
pub fn Store::get_dashboard_and_reports(self : Store) -> Json {
  let pools = self.list_pools()
  let units = self.list_units()
  let bookings = self.list_bookings()
  let all_deposits = self.list_deposit_entries()
  let damages = self.list_damage_cases()

  let mut active_out = 0
  let mut overdue_cnt = 0
  let mut pending_approval_cnt = 0
  let mut partial_return_cnt = 0
  let mut rent_revenue_cents = 0L
  for b in bookings {
    if b.status == "checked_out" || b.status == "partially_out" {
      active_out = active_out + 1
    }
    if b.is_overdue {
      overdue_cnt = overdue_cnt + 1
    }
    if b.status == "pending_approval" {
      pending_approval_cnt = pending_approval_cnt + 1
    }
    if b.status == "partially_returned" {
      partial_return_cnt = partial_return_cnt + 1
    }
    // Only count rental fee revenue (never deposits!)
    if b.status != "cancelled" && b.status != "no_show" {
      let fee = if b.final_fee_cents > 0L {
        b.final_fee_cents
      } else {
        b.estimated_fee_cents
      }
      rent_revenue_cents = rent_revenue_cents + fee
    }
  }

  let dep_sum = compute_deposit_summary(all_deposits)
  // Extra receivables count as receivable compensation, deposits NEVER count as rental income
  let mut damage_loss_cents = 0L
  for d in damages {
    if d.status == "agreed" || d.status == "resolved" {
      damage_loss_cents = damage_loss_cents + d.approved_cents
    }
  }

  let mut avail_units = 0
  let mut maint_units = 0
  let mut inspect_units = 0
  for u in units {
    match u.status {
      "available" => avail_units = avail_units + 1
      "maintenance" => maint_units = maint_units + 1
      "pending_inspect" => inspect_units = inspect_units + 1
      _ => ()
    }
  }

  // Utilization & idle ranking per pool over rolling 30-day window (720h)
  let window_hours = 720.0
  let util_rows : Array[Json] = []
  for p in pools {
    let mut rented_hours = 0.0
    let mut booking_cnt = 0
    for b in bookings {
      if b.status == "cancelled" || b.status == "no_show" {
        continue
      }
      for r in b.reservations {
        if r.pool_id == p.id {
          let h = (r.end_ms - r.start_ms).to_double() / 3_600_000.0
          if h > 0.0 {
            rented_hours = rented_hours + h * r.qty.to_double()
            booking_cnt = booking_cnt + 1
          }
        }
      }
    }
    let capacity_hours = window_hours *
      (if p.total_qty > 0 { p.total_qty } else { 1 }).to_double()
    let util_pct = if capacity_hours > 0.0 {
      let raw = rented_hours / capacity_hours * 100.0
      if raw > 100.0 { 100.0 } else { (raw * 10.0).round() / 10.0 }
    } else {
      0.0
    }
    let um : Map[String, Json] = Map([])
    um["poolId"] = Json::string(p.id)
    um["code"] = Json::string(p.code)
    um["name"] = Json::string(p.name)
    um["poolType"] = Json::string(p.pool_type)
    um["totalQty"] = Json::number(p.total_qty.to_double())
    um["bookingCount"] = Json::number(booking_cnt.to_double())
    um["rentedHours"] = Json::number((rented_hours * 10.0).round() / 10.0)
    um["utilizationPct"] = Json::number(util_pct)
    um["isIdle"] = Json::boolean(booking_cnt == 0)
    util_rows.push(Json::object(um))
  }

  let used_bytes = scalar_i64(
    self.conn,
    "SELECT COALESCE(SUM(size_bytes),0) FROM attachments",
  ) catch {
    _ => 0L
  }

  let m : Map[String, Json] = Map([])
  m["poolCount"] = Json::number(pools.length().to_double())
  m["unitCount"] = Json::number(units.length().to_double())
  m["availableUnitCount"] = Json::number(avail_units.to_double())
  m["pendingInspectCount"] = Json::number(inspect_units.to_double())
  m["maintenanceUnitCount"] = Json::number(maint_units.to_double())
  m["activeOutCount"] = Json::number(active_out.to_double())
  m["overdueCount"] = Json::number(overdue_cnt.to_double())
  m["pendingApprovalCount"] = Json::number(pending_approval_cnt.to_double())
  m["partialReturnCount"] = Json::number(partial_return_cnt.to_double())
  m["rentalRevenueCents"] = Json::number(rent_revenue_cents.to_double())
  m["depositHeldCents"] = Json::number(dep_sum.balance_cents.to_double())
  m["depositCollectedCents"] = Json::number(dep_sum.collected_cents.to_double())
  m["depositRefundedCents"] = Json::number(dep_sum.refunded_cents.to_double())
  m["depositDeductedCents"] = Json::number(dep_sum.deducted_cents.to_double())
  m["extraReceivableCents"] = Json::number(
    dep_sum.extra_receivable_cents.to_double(),
  )
  m["damageLossCents"] = Json::number(damage_loss_cents.to_double())
  m["storageUsedBytes"] = Json::number(used_bytes.to_double())
  m["storageQuotaBytes"] = Json::number(DEFAULT_STORAGE_QUOTA_BYTES.to_double())
  m["utilization"] = Json::array(util_rows)
  m["sampleScope"] = Json::string(
    "滚动近 30 天可租时长利用率；已排除取消与失约单；押金余额严格不计入租金收入",
  )
  Json::object(m)
}

///|
pub fn Store::list_maintenance_blocks(self : Store) -> Array[MaintenanceBlock] {
  let out : Array[MaintenanceBlock] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT m.id,m.unit_id,COALESCE(u.serial_no,''),m.pool_id,COALESCE(p.name,''),m.block_type,m.reason,m.start_ms,m.end_ms,m.status,m.created_by,m.created_at FROM maintenance_blocks m LEFT JOIN units u ON u.id = m.unit_id LEFT JOIN pools p ON p.id = m.pool_id ORDER BY m.created_at DESC LIMIT 100",
  ) catch {
    _ => return out
  }
  while (stmt_step(stmt)) {
    out.push({
      id: col_str(stmt, 0),
      unit_id: col_str(stmt, 1),
      unit_serial: col_str(stmt, 2),
      pool_id: col_str(stmt, 3),
      pool_name: col_str(stmt, 4),
      block_type: col_str(stmt, 5),
      reason: col_str(stmt, 6),
      start_ms: col_i64(stmt, 7),
      end_ms: col_i64(stmt, 8),
      status: col_str(stmt, 9),
      created_by: col_int(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::create_maintenance_block(
  self : Store,
  pool_id : String,
  unit_id : String,
  block_type : String,
  reason : String,
  start_ms : Int64,
  end_ms : Int64,
  actor : AuthUser,
) -> MaintenanceBlock raise @plugin_kit.ApiFail {
  let pool = match self.get_pool(pool_id) {
    Some(p) => p
    None => raise @plugin_kit.NotFound("资源池不存在")
  }
  if !actor.can_manage_pool(pool.depot_id) {
    raise @plugin_kit.Forbidden("无权设置该库点的维护封锁")
  }
  if end_ms <= start_ms {
    raise @plugin_kit.BadRequest("INVALID_WINDOW", "封锁结束时间必须晚于开始时间")
  }
  let id = next_id("mb")
  let now_str = @plugin_kit.now_iso()
  let st = prepare_stmt(
    self.conn,
    "INSERT INTO maintenance_blocks(id,unit_id,pool_id,block_type,reason,start_ms,end_ms,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,'active',?,?)",
  )
  bind_str(st, 1, id)
  bind_str(st, 2, unit_id)
  bind_str(st, 3, pool.id)
  bind_str(st, 4, if block_type == "" { "maintenance" } else { block_type })
  bind_str(st, 5, reason)
  bind_i64(st, 6, start_ms)
  bind_i64(st, 7, end_ms)
  bind_int(st, 8, actor.userid)
  bind_str(st, 9, now_str)
  step_and_finalize(st)
  self.write_audit(
    pool.depot_id,
    "maintenance_block",
    id,
    "create_block",
    actor.userid,
    actor.nickname,
    "",
    "active",
    "封锁时段：\{reason}",
  )
  for mb in self.list_maintenance_blocks() {
    if mb.id == id {
      return mb
    }
  }
  raise @plugin_kit.Internal("创建维护封锁后读取失败")
}

///|
/// Share Grants (Guest Portal / Guest Booking) with SHA-256 hash only & revocation.
pub fn Store::create_share_grant(
  self : Store,
  grant_type : String,
  depot_id : String,
  booking_id : String,
  label : String,
  passcode : String,
  max_uses : Int32,
  expires_hours : Int32,
  actor : AuthUser,
) -> (ShareGrant, String) raise @plugin_kit.ApiFail {
  if !actor.can_dispatch() && !actor.is_custodian {
    raise @plugin_kit.Forbidden("仅管理员、调度员或保管人可签发外客访问链接")
  }
  let id = next_id("sgr")
  let now = @plugin_kit.now_ms()
  let now_str = @plugin_kit.now_iso()
  let raw_token = "rt_" + @plugin_kit.sha256_hex(@utf8.encode("\{id}|\{now}|\{actor.userid}"))[:28].to_owned()
  let token_hash = @plugin_kit.sha256_hex(@utf8.encode(raw_token))
  let pass_hash = if passcode.trim().to_owned() != "" {
    @plugin_kit.sha256_hex(@utf8.encode(passcode.trim().to_owned()))
  } else {
    ""
  }
  let exp_ms = if expires_hours > 0 {
    now + expires_hours.to_int64() * 3_600_000L
  } else {
    now + 168L * 3_600_000L
  }
  let st = prepare_stmt(
    self.conn,
    "INSERT INTO share_grants(id,token_hash,grant_type,depot_id,booking_id,label,passcode_hash,max_uses,used_count,expires_at_ms,revoked_at_ms,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,0,?,0,?,?)",
  )
  bind_str(st, 1, id)
  bind_str(st, 2, token_hash)
  bind_str(st, 3, if grant_type == "guest_booking" { "guest_booking" } else { "guest_portal" })
  bind_str(st, 4, depot_id)
  bind_str(st, 5, booking_id)
  bind_str(st, 6, if label == "" { "外客预约门户" } else { label })
  bind_str(st, 7, pass_hash)
  bind_int(st, 8, max_uses)
  bind_i64(st, 9, exp_ms)
  bind_int(st, 10, actor.userid)
  bind_str(st, 11, now_str)
  step_and_finalize(st)
  self.write_audit(
    depot_id,
    "share_grant",
    id,
    "create_share_grant",
    actor.userid,
    actor.nickname,
    "",
    "active",
    "签发外客访问凭证：\{label}",
  )
  (
    {
      id,
      grant_type: if grant_type == "guest_booking" { "guest_booking" } else { "guest_portal" },
      depot_id,
      booking_id,
      label: if label == "" { "外客预约门户" } else { label },
      has_passcode: pass_hash != "",
      max_uses,
      used_count: 0,
      expires_at_ms: exp_ms,
      revoked_at_ms: 0L,
      created_by: actor.userid,
      created_at: now_str,
    },
    raw_token,
  )
}

///|
pub fn Store::list_share_grants(self : Store) -> Array[ShareGrant] {
  let out : Array[ShareGrant] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,grant_type,depot_id,booking_id,label,passcode_hash,max_uses,used_count,expires_at_ms,revoked_at_ms,created_by,created_at FROM share_grants ORDER BY created_at DESC LIMIT 50",
  ) catch {
    _ => return out
  }
  while (stmt_step(stmt)) {
    out.push({
      id: col_str(stmt, 0),
      grant_type: col_str(stmt, 1),
      depot_id: col_str(stmt, 2),
      booking_id: col_str(stmt, 3),
      label: col_str(stmt, 4),
      has_passcode: col_str(stmt, 5) != "",
      max_uses: col_int(stmt, 6),
      used_count: col_int(stmt, 7),
      expires_at_ms: col_i64(stmt, 8),
      revoked_at_ms: col_i64(stmt, 9),
      created_by: col_int(stmt, 10),
      created_at: col_str(stmt, 11),
    })
  }
  finish_stmt(stmt)
  out
}

///|
pub fn Store::revoke_share_grant(
  self : Store,
  grant_id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.can_dispatch() && !actor.is_custodian {
    raise @plugin_kit.Forbidden("无权撤销外客访问凭证")
  }
  let st = prepare_stmt(
    self.conn,
    "UPDATE share_grants SET revoked_at_ms = ? WHERE id = ?",
  )
  bind_i64(st, 1, @plugin_kit.now_ms())
  bind_str(st, 2, grant_id)
  step_and_finalize(st)
  self.write_audit(
    "",
    "share_grant",
    grant_id,
    "revoke_share_grant",
    actor.userid,
    actor.nickname,
    "active",
    "revoked",
    "撤销外客访问链接",
  )
}

///|
/// Verify a guest share token (constant neutral error on invalid/expired/revoked!).
pub fn Store::verify_share_token(
  self : Store,
  raw_token : String,
  passcode~ : String = "",
) -> ShareGrant raise @plugin_kit.ApiFail {
  let clean = raw_token.trim().to_owned()
  if clean == "" {
    raise @plugin_kit.Unauthorized("访问凭证无效或已过期")
  }
  let hash = @plugin_kit.sha256_hex(@utf8.encode(clean))
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,grant_type,depot_id,booking_id,label,passcode_hash,max_uses,used_count,expires_at_ms,revoked_at_ms,created_by,created_at FROM share_grants WHERE token_hash = ?",
  )
  bind_str(stmt, 1, hash)
  if !stmt_step(stmt) {
    finish_stmt(stmt)
    raise @plugin_kit.Unauthorized("访问凭证无效或已过期")
  }
  let g : ShareGrant = {
    id: col_str(stmt, 0),
    grant_type: col_str(stmt, 1),
    depot_id: col_str(stmt, 2),
    booking_id: col_str(stmt, 3),
    label: col_str(stmt, 4),
    has_passcode: col_str(stmt, 5) != "",
    max_uses: col_int(stmt, 6),
    used_count: col_int(stmt, 7),
    expires_at_ms: col_i64(stmt, 8),
    revoked_at_ms: col_i64(stmt, 9),
    created_by: col_int(stmt, 10),
    created_at: col_str(stmt, 11),
  }
  let expected_pass = col_str(stmt, 5)
  finish_stmt(stmt)

  let now = @plugin_kit.now_ms()
  if g.revoked_at_ms > 0L || (g.expires_at_ms > 0L && g.expires_at_ms < now) {
    raise @plugin_kit.Unauthorized("访问凭证无效或已过期")
  }
  if g.max_uses > 0 && g.used_count >= g.max_uses {
    raise @plugin_kit.Unauthorized("访问凭证无效或已过期")
  }
  if expected_pass != "" {
    let got_hash = @plugin_kit.sha256_hex(@utf8.encode(passcode.trim().to_owned()))
    if !@plugin_kit.constant_time_eq_str(expected_pass, got_hash) {
      raise @plugin_kit.Unauthorized("口令错误或访问凭证无效")
    }
  }
  g
}

///|
/// CSV Import for Units & Asset-Hub references (supports dry-run preview & commit).
pub fn Store::import_units_csv(
  self : Store,
  csv_text : String,
  dry_run : Bool,
  actor : AuthUser,
) -> Json raise @plugin_kit.ApiFail {
  if !actor.is_admin && !actor.is_custodian {
    raise @plugin_kit.Forbidden("仅管理员或保管人可执行资源 CSV 导入")
  }
  let cleaned = if csv_text.has_prefix("\uFEFF") {
    csv_text[1:].to_owned()
  } else {
    csv_text
  }
  let lines = cleaned.split("\n").to_array()
  let mut total = 0
  let mut inserted = 0
  let mut skipped = 0
  let errors : Array[Json] = []
  let preview_rows : Array[Json] = []

  for idx, raw_line in lines {
    let line = raw_line.to_string().trim().to_owned()
    if line == "" || idx == 0 {
      continue
    }
    total = total + 1
    let cols = line.split(",").to_array().map(fn(v) {
      let s = v.to_string().trim().to_owned()
      if s.length() >= 2 && s[0] == '"' && s[s.length() - 1] == '"' {
        s[1:s.length() - 1].to_owned()
      } else {
        s
      }
    })
    if cols.length() < 3 {
      let em : Map[String, Json] = Map([])
      em["row"] = Json::number((idx + 1).to_double())
      em["error"] = Json::string("列数不足（至少需 pool_code,serial_no,model_name）")
      errors.push(Json::object(em))
      continue
    }
    let pool_code = cols[0].to_upper()
    let serial_no = cols[1].to_upper()
    let model_name = cols[2]
    let asset_ref = if cols.length() > 3 { cols[3].to_upper() } else { "" }
    let grade = if cols.length() > 4 && cols[4] != "" { cols[4].to_upper() } else { "A" }
    let acc_raw = if cols.length() > 5 { cols[5] } else { "" }
    let acc_list : Array[String] = []
    if acc_raw != "" {
      for p in acc_raw.split(";").to_array() {
        let t = p.to_string().trim().to_owned()
        if t != "" {
          acc_list.push(t)
        }
      }
    }

    let pool_opt = self.get_pool(pool_code)
    if pool_opt is None {
      let em : Map[String, Json] = Map([])
      em["row"] = Json::number((idx + 1).to_double())
      em["serialNo"] = Json::string(serial_no)
      em["error"] = Json::string("未找到资源池编码：\{pool_code}")
      errors.push(Json::object(em))
      continue
    }
    if self.get_unit(serial_no) is Some(_) {
      skipped = skipped + 1
      continue
    }
    if dry_run {
      inserted = inserted + 1
      let pm : Map[String, Json] = Map([])
      pm["row"] = Json::number((idx + 1).to_double())
      pm["poolCode"] = Json::string(pool_code)
      pm["serialNo"] = Json::string(serial_no)
      pm["modelName"] = Json::string(model_name)
      pm["assetHubRef"] = Json::string(asset_ref)
      preview_rows.push(Json::object(pm))
    } else {
      let pool = pool_opt.unwrap()
      try {
        let _ = self.create_unit(
          pool.id,
          serial_no,
          asset_ref,
          model_name,
          grade,
          acc_list,
          "CSV 批量导入",
          actor,
        )
        inserted = inserted + 1
      } catch {
        e => {
          let em : Map[String, Json] = Map([])
          em["row"] = Json::number((idx + 1).to_double())
          em["serialNo"] = Json::string(serial_no)
          em["error"] = Json::string(@plugin_kit.api_fail_message(e))
          errors.push(Json::object(em))
        }
      }
    }
  }

  let m : Map[String, Json] = Map([])
  m["dryRun"] = Json::boolean(dry_run)
  m["totalRows"] = Json::number(total.to_double())
  m["insertedCount"] = Json::number(inserted.to_double())
  m["skippedCount"] = Json::number(skipped.to_double())
  m["failedCount"] = Json::number(errors.length().to_double())
  m["errors"] = Json::array(errors)
  m["preview"] = Json::array(preview_rows)
  Json::object(m)
}

///|
/// CSV Export with UTF-8 BOM + formula injection guard (G3).
fn csv_safe_cell(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  let guarded = if trimmed.length() > 0 &&
    (
      trimmed[0] == '=' ||
      trimmed[0] == '+' ||
      trimmed[0] == '-' ||
      trimmed[0] == '@'
    ) {
    "'" + trimmed
  } else {
    trimmed
  }
  @plugin_kit.csv_escape(guarded)
}

///|
pub fn Store::export_bookings_csv(self : Store) -> String {
  let buf = StringBuilder::new()
  buf.write_string("\uFEFF")
  buf.write_string(
    "单号,类型,状态,库点,借用人/外客,开始时间(UTC),结束时间(UTC),预计租金(元),押金余额(元),是否超期,风险备注\n",
  )
  for b in self.list_bookings() {
    let who = if b.booking_type == "external" {
      b.external_guest_name + " (" + b.external_guest_org + ")"
    } else {
      b.borrower_name
    }
    let fee_yuan = (b.estimated_fee_cents.to_double() / 100.0).to_string()
    let dep_yuan = (b.deposit_balance_cents.to_double() / 100.0).to_string()
    buf.write_string(csv_safe_cell(b.booking_no))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(b.booking_type))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(b.status))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(b.depot_name))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(who))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(@plugin_kit.format_iso_ms(b.start_ms)))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(@plugin_kit.format_iso_ms(b.end_ms)))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(fee_yuan))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(dep_yuan))
    buf.write_char(',')
    buf.write_string(if b.is_overdue { "是" } else { "否" })
    buf.write_char(',')
    buf.write_string(csv_safe_cell(b.conflict_risk_note))
    buf.write_char('\n')
  }
  buf.to_string()
}

///|
pub fn Store::export_deposits_csv(self : Store) -> String {
  let buf = StringBuilder::new()
  buf.write_string("\uFEFF")
  buf.write_string("流水号,预约单号,类型,金额(元),币种,状态,原因,创建时间(UTC)\n")
  for e in self.list_deposit_entries() {
    let yuan = (e.amount_cents.to_double() / 100.0).to_string()
    buf.write_string(csv_safe_cell(e.entry_no))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(e.booking_no))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(e.entry_type))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(yuan))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(e.currency))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(e.status))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(e.reason))
    buf.write_char(',')
    buf.write_string(csv_safe_cell(e.created_at))
    buf.write_char('\n')
  }
  buf.to_string()
}

///|
pub fn Store::save_upload(
  self : Store,
  u : UploadFile,
) -> Unit raise @plugin_kit.ApiFail {
  let used = scalar_i64(
    self.conn,
    "SELECT COALESCE(SUM(size_bytes),0) FROM attachments",
  )
  if used + u.size_bytes.to_int64() > DEFAULT_STORAGE_QUOTA_BYTES {
    raise @plugin_kit.PayloadTooLarge("附件存储空间已满，请先清理过期临时文件后再上传")
  }
  let st = prepare_stmt(
    self.conn,
    "INSERT INTO attachments(id,depot_id,entity_type,entity_id,filename,ext,mime,size_bytes,sha256,storage_path,uploaded_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
  )
  bind_str(st, 1, u.id)
  bind_str(st, 2, u.depot_id)
  bind_str(st, 3, u.entity_type)
  bind_str(st, 4, u.entity_id)
  bind_str(st, 5, u.filename)
  bind_str(st, 6, u.ext)
  bind_str(st, 7, u.mime)
  bind_int(st, 8, u.size_bytes)
  bind_str(st, 9, u.sha256)
  bind_str(st, 10, u.storage_path)
  bind_int(st, 11, u.uploaded_by)
  bind_str(st, 12, u.created_at)
  step_and_finalize(st)
}

///|
pub fn Store::get_upload(self : Store, id : String) -> UploadFile? {
  let st = prepare_stmt(
    self.conn,
    "SELECT id,depot_id,entity_type,entity_id,filename,ext,mime,size_bytes,sha256,storage_path,uploaded_by,created_at FROM attachments WHERE id = ?",
  ) catch {
    _ => return None
  }
  bind_str(st, 1, id)
  if !stmt_step(st) {
    finish_stmt(st)
    return None
  }
  let u : UploadFile = {
    id: col_str(st, 0),
    depot_id: col_str(st, 1),
    entity_type: col_str(st, 2),
    entity_id: col_str(st, 3),
    filename: col_str(st, 4),
    ext: col_str(st, 5),
    mime: col_str(st, 6),
    size_bytes: col_int(st, 7),
    sha256: col_str(st, 8),
    storage_path: col_str(st, 9),
    uploaded_by: col_int(st, 10),
    created_at: col_str(st, 11),
  }
  finish_stmt(st)
  Some(u)
}

///|
pub fn Store::list_audit_events(
  self : Store,
  limit~ : Int32 = 120,
) -> Array[AuditEvent] {
  let out : Array[AuditEvent] = []
  let st = prepare_stmt(
    self.conn,
    "SELECT id,scope_depot_id,entity_type,entity_id,action,actor_userid,actor_name,before_state,after_state,reason,source,created_at FROM audit_events ORDER BY created_at DESC LIMIT ?",
  ) catch {
    _ => return out
  }
  bind_int(st, 1, limit)
  while (stmt_step(st)) {
    out.push({
      id: col_str(st, 0),
      scope_depot_id: col_str(st, 1),
      entity_type: col_str(st, 2),
      entity_id: col_str(st, 3),
      action: col_str(st, 4),
      actor_userid: col_int(st, 5),
      actor_name: col_str(st, 6),
      before_state: col_str(st, 7),
      after_state: col_str(st, 8),
      reason: col_str(st, 9),
      source: col_str(st, 10),
      created_at: col_str(st, 11),
    })
  }
  finish_stmt(st)
  out
}

///|
pub fn Store::list_role_bindings(self : Store) -> Array[RoleBinding] {
  let out : Array[RoleBinding] = []
  let st = prepare_stmt(
    self.conn,
    "SELECT id,userid,role,depot_id,granted_by,created_at FROM role_bindings ORDER BY created_at DESC",
  ) catch {
    _ => return out
  }
  while (stmt_step(st)) {
    out.push({
      id: col_str(st, 0),
      userid: col_int(st, 1),
      role: col_str(st, 2),
      depot_id: col_str(st, 3),
      granted_by: col_int(st, 4),
      created_at: col_str(st, 5),
    })
  }
  finish_stmt(st)
  out
}

///|
pub fn Store::upsert_role_binding(
  self : Store,
  userid : Int32,
  role : String,
  depot_id : String,
  actor : AuthUser,
) -> RoleBinding raise @plugin_kit.ApiFail {
  if !actor.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可配置角色授权")
  }
  if userid <= 0 {
    raise @plugin_kit.BadRequest("INVALID_USER", "请选择有效成员")
  }
  let valid_role = match role {
    "admin" | "custodian" | "dispatcher" | "finance" | "auditor" => role
    _ => raise @plugin_kit.BadRequest("INVALID_ROLE", "不支持的角色类型")
  }
  let id = next_id("rb")
  let now_str = @plugin_kit.now_iso()
  let st = prepare_stmt(
    self.conn,
    "INSERT OR IGNORE INTO role_bindings(id,userid,role,depot_id,granted_by,created_at) VALUES(?,?,?,?,?,?)",
  )
  bind_str(st, 1, id)
  bind_int(st, 2, userid)
  bind_str(st, 3, valid_role)
  bind_str(st, 4, depot_id)
  bind_int(st, 5, actor.userid)
  bind_str(st, 6, now_str)
  step_and_finalize(st)
  self.write_audit(
    depot_id,
    "role_binding",
    id,
    "grant_role",
    actor.userid,
    actor.nickname,
    "",
    valid_role,
    "授予成员 #\{userid} 角色 \{valid_role}",
  )
  { id, userid, role: valid_role, depot_id, granted_by: actor.userid, created_at: now_str }
}

///|
pub fn Store::delete_role_binding(
  self : Store,
  binding_id : String,
  actor : AuthUser,
) -> Unit raise @plugin_kit.ApiFail {
  if !actor.is_admin {
    raise @plugin_kit.Forbidden("仅管理员可撤销角色授权")
  }
  let st = prepare_stmt(self.conn, "DELETE FROM role_bindings WHERE id = ?")
  bind_str(st, 1, binding_id)
  step_and_finalize(st)
  self.write_audit(
    "",
    "role_binding",
    binding_id,
    "revoke_role",
    actor.userid,
    actor.nickname,
    "active",
    "revoked",
    "撤销角色授权",
  )
}

///|
/// Actionable badge count per user (G2: only counts items actionable by this user).
pub fn Store::pending_badge_count_for_user(
  self : Store,
  userid : Int32,
  can_dispatch : Bool,
  can_handoff : Bool,
  can_finance : Bool,
) -> Int32 {
  let mut cnt = 0
  if can_dispatch {
    cnt = cnt +
      (scalar_i64(
        self.conn,
        "SELECT COUNT(*) FROM bookings WHERE status = 'pending_approval'",
      ) catch {
        _ => 0L
      }).to_int()
  }
  if can_handoff {
    cnt = cnt +
      (scalar_i64(
        self.conn,
        "SELECT COUNT(*) FROM units WHERE status = 'pending_inspect'",
      ) catch {
        _ => 0L
      }).to_int()
  }
  if can_finance {
    cnt = cnt +
      (scalar_i64(
        self.conn,
        "SELECT COUNT(*) FROM deposit_entries WHERE status = 'pending_approval' AND created_by != \{userid}",
      ) catch {
        _ => 0L
      }).to_int()
  }
  // Own overdue rentals
  let now = @plugin_kit.now_ms()
  let st = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM bookings WHERE borrower_userid = ? AND status IN ('checked_out','partially_out','partially_returned') AND end_ms < ?",
  ) catch {
    _ => return cnt
  }
  bind_int(st, 1, userid)
  bind_i64(st, 2, now)
  if stmt_step(st) {
    cnt = cnt + col_int(st, 0)
  }
  finish_stmt(st)
  cnt
}
