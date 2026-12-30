///|
/// Transactional business operations for Team Lunch:
/// - Subsidy resolution, preview, reserve & exact refund (integer cents)
/// - Atomic order creation, modification (preserving old portions on failure), cancellation, delegation, substitute consent
/// - Auto-lock / manual lock generating frozen vendor batches, post-lock supplements/reductions, emergency halt with batch refund
/// - Atomic pickup verification (per-portion or full, concurrent-safe), mark unclaimed
/// - Weekly menu copy & CSV UTF-8 BOM import/export
/// - Vendor & employee settlement aggregation and CSV export

///|
fn str_array_contains(arr : Array[String], target : String) -> Bool {
  for s in arr {
    if s == target {
      return true
    }
  }
  false
}

///|
fn int_array_contains(arr : Array[Int32], target : Int32) -> Bool {
  for v in arr {
    if v == target {
      return true
    }
  }
  false
}

///|
/// Resolve highest-priority active subsidy policy for (userid, dept_id, site_id, service_date, meal_type).
/// Priority: user > department > site > global.
pub fn Store::resolve_subsidy_policy(
  self : Store,
  userid : Int32,
  dept_id : Int32,
  site_id : String,
  service_date : String,
  meal_type : String,
) -> SubsidyPolicyRecord? raise @plugin_kit.ApiFail {
  let policies = self.list_subsidy_policies()
  let mut best : SubsidyPolicyRecord? = None
  let mut best_rank = 99
  for p in policies {
    if !p.active {
      continue
    }
    if p.effective_from != "" && service_date < p.effective_from {
      continue
    }
    if p.effective_to != "" && service_date > p.effective_to {
      continue
    }
    if p.meal_types.length() > 0 && !str_array_contains(p.meal_types, meal_type) {
      continue
    }
    let rank = match p.scope_type {
      "user" =>
        if p.scope_id == userid.to_string() { 1 } else { 99 }
      "department" =>
        if dept_id > 0 && p.scope_id == dept_id.to_string() { 2 } else { 99 }
      "site" =>
        if p.scope_id == site_id { 3 } else { 99 }
      "global" => 4
      _ => 99
    }
    if rank < best_rank {
      best_rank = rank
      best = Some(p)
    }
  }
  best
}

///|
/// Net subsidy already consumed (in cents, >= 0) for a user on a date or specific slot.
/// reserve entries are negative (-1200), refund entries are positive (+1200), so used = SUM(-amount_cents).
pub fn Store::get_used_subsidy_cents(
  self : Store,
  userid : Int32,
  service_date : String,
  slot_id : String,
  period_type : String,
  exclude_order_id~ : String = "",
) -> Int32 raise @plugin_kit.ApiFail {
  let sql = if period_type == "daily" {
    if exclude_order_id != "" {
      "SELECT COALESCE(SUM(-amount_cents), 0) FROM subsidy_entries WHERE userid = ? AND service_date = ? AND order_id != ?"
    } else {
      "SELECT COALESCE(SUM(-amount_cents), 0) FROM subsidy_entries WHERE userid = ? AND service_date = ?"
    }
  } else if exclude_order_id != "" {
    "SELECT COALESCE(SUM(-amount_cents), 0) FROM subsidy_entries WHERE userid = ? AND slot_id = ? AND order_id != ?"
  } else {
    "SELECT COALESCE(SUM(-amount_cents), 0) FROM subsidy_entries WHERE userid = ? AND slot_id = ?"
  }
  let stmt = prepare_stmt(self.conn, sql)
  defer finalize_stmt(stmt)
  let vals : Array[@sqlite3.Value] = [
    @sqlite3.Integer(userid.to_int64()),
    @sqlite3.Text(if period_type == "daily" { service_date } else { slot_id }),
  ]
  if exclude_order_id != "" {
    vals.push(@sqlite3.Text(exclude_order_id))
  }
  bind_all(stmt, vals)
  if step_stmt(stmt) {
    let used = col_int(stmt, 0)
    if used < 0 { 0 } else { used }
  } else {
    0
  }
}

///|
pub fn Store::list_subsidy_entries(
  self : Store,
  userid : Int32,
  limit~ : Int32 = 50,
) -> Array[SubsidyEntryRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,userid,user_name,dept_id,service_date,slot_id,order_id,entry_type,amount_cents,reason,operator_userid,created_at FROM subsidy_entries WHERE userid = ? ORDER BY created_at DESC LIMIT ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [
    @sqlite3.Integer(userid.to_int64()),
    @sqlite3.Integer(limit.to_int64()),
  ])
  let out : Array[SubsidyEntryRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      userid: col_int(stmt, 1),
      user_name: col_str(stmt, 2),
      dept_id: col_int(stmt, 3),
      service_date: col_str(stmt, 4),
      slot_id: col_str(stmt, 5),
      order_id: col_str(stmt, 6),
      entry_type: col_str(stmt, 7),
      amount_cents: col_int(stmt, 8),
      reason: col_str(stmt, 9),
      operator_userid: col_int(stmt, 10),
      created_at: col_int64(stmt, 11),
    })
  }
  out
}

///|
/// Preview order pricing, subsidy split, self-pay, remaining subsidy, and cutoff/stock eligibility.
pub fn Store::preview_order(
  self : Store,
  slot_id : String,
  owner_userid : Int32,
  owner_dept_id : Int32,
  payer_type : String,
  items : Array[OrderItemInput],
  now_ms : Int64,
  exclude_order_id~ : String = "",
) -> OrderPreviewResult raise @plugin_kit.ApiFail {
  let slot = match self.get_meal_slot(slot_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("餐次不存在")
  }
  let mut total_price : Int32 = 0
  let mut warning = ""
  let cutoff_passed = now_ms >= slot.cutoff_at || slot.status != "open"
  if cutoff_passed {
    warning = "已过订餐截止时间或餐次已锁单"
  }
  if items.length() == 0 {
    warning = "请至少选择一份餐品"
  }
  let item_map : Map[String, MenuItemRecord] = Map([])
  for mi in slot.items {
    item_map[mi.id] = mi
  }
  for req in items {
    if req.qty <= 0 {
      continue
    }
    match item_map.get(req.menu_item_id) {
      None => warning = "所选餐品不属于当前餐次或已下架"
      Some(mi) => {
        total_price = total_price + mi.price_cents * req.qty
        if mi.sold_out_status == "sold_out" {
          warning = "「\{mi.name}」已售罄"
        } else if mi.stock_limit > 0 && mi.reserved_qty + req.qty > mi.stock_limit {
          warning = "「\{mi.name}」剩余份数不足"
        }
      }
    }
  }
  let mut policy_name = ""
  let mut policy_limit : Int32 = 0
  let mut used_cents : Int32 = 0
  let mut avail_cents : Int32 = 0
  let mut subsidy_cents : Int32 = 0
  if payer_type == "employee" && owner_userid > 0 {
    match
      self.resolve_subsidy_policy(
        owner_userid,
        owner_dept_id,
        slot.site_id,
        slot.service_date,
        slot.meal_type,
      ) {
      Some(pol) => {
        policy_name = pol.name
        policy_limit = pol.amount_cents
        used_cents = self.get_used_subsidy_cents(
          owner_userid,
          slot.service_date,
          slot.id,
          pol.period_type,
          exclude_order_id~,
        )
        let rem = policy_limit - used_cents
        avail_cents = if rem > 0 { rem } else { 0 }
        subsidy_cents = if avail_cents < total_price {
          avail_cents
        } else {
          total_price
        }
      }
      None => ()
    }
  }
  let self_pay = total_price - subsidy_cents
  let remaining_after = if avail_cents > subsidy_cents {
    avail_cents - subsidy_cents
  } else {
    0
  }
  {
    slot_id: slot.id,
    total_price_cents: total_price,
    subsidy_policy_name: policy_name,
    policy_limit_cents: policy_limit,
    used_subsidy_cents: used_cents,
    available_subsidy_cents: avail_cents,
    subsidy_cents,
    self_pay_cents: self_pay,
    remaining_after_cents: remaining_after,
    cutoff_passed,
    can_submit: !cutoff_passed && warning == "" && items.length() > 0,
    warning,
  }
}

///|
fn Store::list_portions_for_order(
  self : Store,
  order_id : String,
) -> Array[PortionRecord] raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id,order_id,slot_id,menu_item_id,vendor_id,item_name,vendor_name,option_selected,unit_price_cents,subsidy_cents,self_pay_cents,status,substitute_consent,picked_at,picked_by_userid,picked_by_name,verifier_userid,verifier_name FROM portions WHERE order_id = ? ORDER BY created_at ASC, id ASC",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(order_id)])
  let out : Array[PortionRecord] = []
  while step_stmt(stmt) {
    out.push({
      id: col_str(stmt, 0),
      order_id: col_str(stmt, 1),
      slot_id: col_str(stmt, 2),
      menu_item_id: col_str(stmt, 3),
      vendor_id: col_str(stmt, 4),
      item_name: col_str(stmt, 5),
      vendor_name: col_str(stmt, 6),
      option_selected: col_str(stmt, 7),
      unit_price_cents: col_int(stmt, 8),
      subsidy_cents: col_int(stmt, 9),
      self_pay_cents: col_int(stmt, 10),
      status: col_str(stmt, 11),
      substitute_consent: col_str(stmt, 12),
      picked_at: col_int64(stmt, 13),
      picked_by_userid: col_int(stmt, 14),
      picked_by_name: col_str(stmt, 15),
      verifier_userid: col_int(stmt, 16),
      verifier_name: col_str(stmt, 17),
    })
  }
  out
}

///|
pub fn Store::get_order(
  self : Store,
  order_id : String,
) -> OrderRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT o.id,o.order_no,o.slot_id,o.site_id,COALESCE(st.name,''),o.service_date,o.meal_type,COALESCE(ms.title,''),COALESCE(ms.status,''),COALESCE(ms.cutoff_at,0),o.pickup_point_id,o.pickup_point_name,o.ordered_by_userid,o.ordered_by_name,o.owner_userid,o.owner_name,o.owner_dept_id,o.owner_dept_name,o.payer_type,o.is_proxy,o.guest_name,o.total_price_cents,o.subsidy_cents,o.self_pay_cents,o.status,o.pickup_code,o.delegate_userid,o.delegate_name,o.note,o.version,o.created_at,o.updated_at FROM orders o LEFT JOIN sites st ON st.id = o.site_id LEFT JOIN meal_slots ms ON ms.id = o.slot_id WHERE o.id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(order_id)])
  if step_stmt(stmt) {
    let id = col_str(stmt, 0)
    Some({
      id,
      order_no: col_str(stmt, 1),
      slot_id: col_str(stmt, 2),
      site_id: col_str(stmt, 3),
      site_name: col_str(stmt, 4),
      service_date: col_str(stmt, 5),
      meal_type: col_str(stmt, 6),
      slot_title: col_str(stmt, 7),
      slot_status: col_str(stmt, 8),
      cutoff_at: col_int64(stmt, 9),
      pickup_point_id: col_str(stmt, 10),
      pickup_point_name: col_str(stmt, 11),
      ordered_by_userid: col_int(stmt, 12),
      ordered_by_name: col_str(stmt, 13),
      owner_userid: col_int(stmt, 14),
      owner_name: col_str(stmt, 15),
      owner_dept_id: col_int(stmt, 16),
      owner_dept_name: col_str(stmt, 17),
      payer_type: col_str(stmt, 18),
      is_proxy: col_int(stmt, 19) != 0,
      guest_name: col_str(stmt, 20),
      total_price_cents: col_int(stmt, 21),
      subsidy_cents: col_int(stmt, 22),
      self_pay_cents: col_int(stmt, 23),
      status: col_str(stmt, 24),
      pickup_code: col_str(stmt, 25),
      delegate_userid: col_int(stmt, 26),
      delegate_name: col_str(stmt, 27),
      note: col_str(stmt, 28),
      version: col_int(stmt, 29),
      created_at: col_int64(stmt, 30),
      updated_at: col_int64(stmt, 31),
      portions: self.list_portions_for_order(id),
    })
  } else {
    None
  }
}

///|
pub fn Store::get_order_by_pickup_code(
  self : Store,
  raw_code : String,
) -> OrderRecord? raise @plugin_kit.ApiFail {
  let code = normalize_pickup_code(raw_code)
  if code == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM orders WHERE pickup_code = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(code)])
  if step_stmt(stmt) {
    self.get_order(col_str(stmt, 0))
  } else {
    None
  }
}

///|
pub fn Store::list_orders(
  self : Store,
  owner_or_ordered_userid~ : Int32 = 0,
  slot_id~ : String = "",
  site_id~ : String = "",
  from_date~ : String = "",
  to_date~ : String = "",
  status~ : String = "",
) -> Array[OrderRecord] raise @plugin_kit.ApiFail {
  let clauses : Array[String] = ["1=1"]
  let vals : Array[@sqlite3.Value] = []
  if owner_or_ordered_userid > 0 {
    clauses.push(
      "(o.owner_userid = ? OR o.ordered_by_userid = ? OR o.delegate_userid = ?)",
    )
    let uid = @sqlite3.Integer(owner_or_ordered_userid.to_int64())
    vals.push(uid)
    vals.push(uid)
    vals.push(uid)
  }
  if slot_id != "" {
    clauses.push("o.slot_id = ?")
    vals.push(@sqlite3.Text(slot_id))
  }
  if site_id != "" {
    clauses.push("o.site_id = ?")
    vals.push(@sqlite3.Text(site_id))
  }
  if from_date != "" {
    clauses.push("o.service_date >= ?")
    vals.push(@sqlite3.Text(from_date))
  }
  if to_date != "" {
    clauses.push("o.service_date <= ?")
    vals.push(@sqlite3.Text(to_date))
  }
  if status != "" && status != "all" {
    clauses.push("o.status = ?")
    vals.push(@sqlite3.Text(status))
  }
  let where_sql = clauses.join(" AND ")
  let stmt = prepare_stmt(
    self.conn,
    "SELECT o.id,o.order_no,o.slot_id,o.site_id,COALESCE(st.name,''),o.service_date,o.meal_type,COALESCE(ms.title,''),COALESCE(ms.status,''),COALESCE(ms.cutoff_at,0),o.pickup_point_id,o.pickup_point_name,o.ordered_by_userid,o.ordered_by_name,o.owner_userid,o.owner_name,o.owner_dept_id,o.owner_dept_name,o.payer_type,o.is_proxy,o.guest_name,o.total_price_cents,o.subsidy_cents,o.self_pay_cents,o.status,o.pickup_code,o.delegate_userid,o.delegate_name,o.note,o.version,o.created_at,o.updated_at FROM orders o LEFT JOIN sites st ON st.id = o.site_id LEFT JOIN meal_slots ms ON ms.id = o.slot_id WHERE \{where_sql} ORDER BY o.service_date DESC, o.created_at DESC LIMIT 300",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, vals)
  let raw : Array[OrderRecord] = []
  while step_stmt(stmt) {
    raw.push({
      id: col_str(stmt, 0),
      order_no: col_str(stmt, 1),
      slot_id: col_str(stmt, 2),
      site_id: col_str(stmt, 3),
      site_name: col_str(stmt, 4),
      service_date: col_str(stmt, 5),
      meal_type: col_str(stmt, 6),
      slot_title: col_str(stmt, 7),
      slot_status: col_str(stmt, 8),
      cutoff_at: col_int64(stmt, 9),
      pickup_point_id: col_str(stmt, 10),
      pickup_point_name: col_str(stmt, 11),
      ordered_by_userid: col_int(stmt, 12),
      ordered_by_name: col_str(stmt, 13),
      owner_userid: col_int(stmt, 14),
      owner_name: col_str(stmt, 15),
      owner_dept_id: col_int(stmt, 16),
      owner_dept_name: col_str(stmt, 17),
      payer_type: col_str(stmt, 18),
      is_proxy: col_int(stmt, 19) != 0,
      guest_name: col_str(stmt, 20),
      total_price_cents: col_int(stmt, 21),
      subsidy_cents: col_int(stmt, 22),
      self_pay_cents: col_int(stmt, 23),
      status: col_str(stmt, 24),
      pickup_code: col_str(stmt, 25),
      delegate_userid: col_int(stmt, 26),
      delegate_name: col_str(stmt, 27),
      note: col_str(stmt, 28),
      version: col_int(stmt, 29),
      created_at: col_int64(stmt, 30),
      updated_at: col_int64(stmt, 31),
      portions: [],
    })
  }
  let out : Array[OrderRecord] = []
  for o in raw {
    out.push({ ..o, portions: self.list_portions_for_order(o.id) })
  }
  out
}

///|
/// Reserve stock atomically inside an already-open BEGIN IMMEDIATE transaction.
fn Store::reserve_items_in_tx(
  self : Store,
  slot_id : String,
  items : Array[OrderItemInput],
  now_ms : Int64,
) -> Array[(MenuItemRecord, String)] raise @plugin_kit.ApiFail {
  let expanded : Array[(MenuItemRecord, String)] = []
  let slot_items = self.list_menu_items_for_slot(slot_id)
  let by_id : Map[String, MenuItemRecord] = Map([])
  for mi in slot_items {
    by_id[mi.id] = mi
  }
  for req in items {
    if req.qty <= 0 {
      continue
    }
    let mi = match by_id.get(req.menu_item_id) {
      Some(v) => v
      None => raise @plugin_kit.BadRequest("ITEM_NOT_FOUND", "所选餐品不可用")
    }
    if mi.sold_out_status == "sold_out" {
      raise @plugin_kit.Conflict("OUT_OF_STOCK", "「\{mi.name}」已售罄")
    }
    // Conditional atomic stock update (prevents oversell on last portion!)
    run_stmt(
      self.conn,
      "UPDATE menu_items SET reserved_qty = reserved_qty + ?, updated_at = ? WHERE id = ? AND slot_id = ? AND active = 1 AND sold_out_status != 'sold_out' AND (stock_limit = 0 OR reserved_qty + ? <= stock_limit)",
      [
        @sqlite3.Integer(req.qty.to_int64()),
        @sqlite3.Integer(now_ms),
        @sqlite3.Text(mi.id),
        @sqlite3.Text(slot_id),
        @sqlite3.Integer(req.qty.to_int64()),
      ],
    )
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("OUT_OF_STOCK", "「\{mi.name}」库存不足或已被抢完")
    }
    // Shared quota group check inside same IMMEDIATE tx
    if mi.shared_quota_group != "" && mi.shared_quota_limit > 0 {
      let qstmt = prepare_stmt(
        self.conn,
        "SELECT COALESCE(SUM(reserved_qty), 0) FROM menu_items WHERE slot_id = ? AND shared_quota_group = ? AND active = 1",
      )
      defer finalize_stmt(qstmt)
      bind_all(qstmt, [
        @sqlite3.Text(slot_id),
        @sqlite3.Text(mi.shared_quota_group),
      ])
      if step_stmt(qstmt) {
        let group_reserved = col_int(qstmt, 0)
        if group_reserved > mi.shared_quota_limit {
          raise @plugin_kit.Conflict(
            "SHARED_QUOTA_EXCEEDED",
            "共享配额「\{mi.shared_quota_group}」已满",
          )
        }
      }
    }
    for _ in 0..<req.qty {
      expanded.push((mi, req.option_selected))
    }
  }
  if expanded.length() == 0 {
    raise @plugin_kit.BadRequest("EMPTY_ITEMS", "请至少选择一份餐品")
  }
  expanded
}

///|
/// Place a new order atomically (cutoff check + single-active-order check + conditional stock + subsidy reserve).
pub fn Store::create_order(
  self : Store,
  order_id : String,
  order_no : String,
  pickup_code : String,
  slot_id : String,
  pickup_point_id : String,
  pickup_point_name : String,
  ordered_by_userid : Int32,
  ordered_by_name : String,
  owner_userid : Int32,
  owner_name : String,
  owner_dept_id : Int32,
  owner_dept_name : String,
  payer_type : String,
  is_proxy : Bool,
  guest_name : String,
  items : Array[OrderItemInput],
  note : String,
  now_ms : Int64,
  bypass_cutoff~ : Bool = false,
) -> OrderRecord raise @plugin_kit.ApiFail {
  with_immediate_tx(self.conn, () => {
    let slot = match self.get_meal_slot(slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if !bypass_cutoff && (slot.status != "open" || now_ms >= slot.cutoff_at) {
      raise @plugin_kit.Conflict(
        "CUTOFF_PASSED",
        "已过订餐截止时间或餐次已锁单，无法提交订单",
      )
    }
    // Enforce one active main order per employee per slot (non-guest)
    if owner_userid > 0 && payer_type != "company_guest" {
      let dup = prepare_stmt(
        self.conn,
        "SELECT id FROM orders WHERE slot_id = ? AND owner_userid = ? AND status NOT IN ('cancelled','halted_refunded') LIMIT 1",
      )
      defer finalize_stmt(dup)
      bind_all(dup, [
        @sqlite3.Text(slot_id),
        @sqlite3.Integer(owner_userid.to_int64()),
      ])
      if step_stmt(dup) {
        raise @plugin_kit.Conflict(
          "DUPLICATE_ORDER",
          "该成员本餐次已有有效订单，请直接修改原订单",
        )
      }
    }

    // Reserve stock atomically
    let expanded = self.reserve_items_in_tx(slot_id, items, now_ms)
    let mut total_price : Int32 = 0
    for pair in expanded {
      total_price = total_price + pair.0.price_cents
    }

    // Compute subsidy split (integer cents, never exceeds total price)
    let mut subsidy_cents : Int32 = 0
    if payer_type == "employee" && owner_userid > 0 {
      match
        self.resolve_subsidy_policy(
          owner_userid,
          owner_dept_id,
          slot.site_id,
          slot.service_date,
          slot.meal_type,
        ) {
        Some(pol) => {
          let used = self.get_used_subsidy_cents(
            owner_userid,
            slot.service_date,
            slot.id,
            pol.period_type,
          )
          let avail = if pol.amount_cents > used {
            pol.amount_cents - used
          } else {
            0
          }
          subsidy_cents = if avail < total_price { avail } else { total_price }
        }
        None => ()
      }
    }
    let self_pay_cents = total_price - subsidy_cents

    let initial_status = if slot.status == "open" { "active" } else { "locked" }
    let portion_status = if slot.status == "open" { "ordered" } else { "locked" }

    run_stmt(
      self.conn,
      "INSERT INTO orders(id,order_no,slot_id,site_id,service_date,meal_type,pickup_point_id,pickup_point_name,ordered_by_userid,ordered_by_name,owner_userid,owner_name,owner_dept_id,owner_dept_name,payer_type,is_proxy,guest_name,total_price_cents,subsidy_cents,self_pay_cents,status,pickup_code,delegate_userid,delegate_name,note,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,'',?,1,?,?)",
      [
        @sqlite3.Text(order_id),
        @sqlite3.Text(order_no),
        @sqlite3.Text(slot.id),
        @sqlite3.Text(slot.site_id),
        @sqlite3.Text(slot.service_date),
        @sqlite3.Text(slot.meal_type),
        @sqlite3.Text(pickup_point_id),
        @sqlite3.Text(pickup_point_name),
        @sqlite3.Integer(ordered_by_userid.to_int64()),
        @sqlite3.Text(ordered_by_name),
        @sqlite3.Integer(owner_userid.to_int64()),
        @sqlite3.Text(owner_name),
        @sqlite3.Integer(owner_dept_id.to_int64()),
        @sqlite3.Text(owner_dept_name),
        @sqlite3.Text(payer_type),
        @sqlite3.Integer(bool_to_i64(is_proxy)),
        @sqlite3.Text(guest_name),
        @sqlite3.Integer(total_price.to_int64()),
        @sqlite3.Integer(subsidy_cents.to_int64()),
        @sqlite3.Integer(self_pay_cents.to_int64()),
        @sqlite3.Text(initial_status),
        @sqlite3.Text(pickup_code),
        @sqlite3.Text(note),
        @sqlite3.Integer(now_ms),
        @sqlite3.Integer(now_ms),
      ],
    )

    // Split subsidy proportionally across portions (exact sum invariant)
    let mut rem_sub = subsidy_cents
    let n = expanded.length()
    for i in 0..<n {
      let (mi, opt_sel) = expanded[i]
      let p_sub = if total_price == 0 || rem_sub <= 0 {
        0
      } else if i == n - 1 {
        if rem_sub > mi.price_cents { mi.price_cents } else { rem_sub }
      } else {
        let share = (subsidy_cents.to_int64() * mi.price_cents.to_int64() /
        total_price.to_int64()).to_int()
        let capped = if share > mi.price_cents { mi.price_cents } else { share }
        if capped > rem_sub { rem_sub } else { capped }
      }
      rem_sub = rem_sub - p_sub
      let p_self = mi.price_cents - p_sub
      let pid = "\{order_id}_p\{i + 1}"
      run_stmt(
        self.conn,
        "INSERT INTO portions(id,order_id,slot_id,menu_item_id,vendor_id,item_name,vendor_name,option_selected,unit_price_cents,subsidy_cents,self_pay_cents,status,substitute_consent,picked_at,picked_by_userid,picked_by_name,verifier_userid,verifier_name,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'none',0,0,'',0,'',?,?)",
        [
          @sqlite3.Text(pid),
          @sqlite3.Text(order_id),
          @sqlite3.Text(slot.id),
          @sqlite3.Text(mi.id),
          @sqlite3.Text(mi.vendor_id),
          @sqlite3.Text(mi.name),
          @sqlite3.Text(mi.vendor_name),
          @sqlite3.Text(opt_sel),
          @sqlite3.Integer(mi.price_cents.to_int64()),
          @sqlite3.Integer(p_sub.to_int64()),
          @sqlite3.Integer(p_self.to_int64()),
          @sqlite3.Text(portion_status),
          @sqlite3.Integer(now_ms),
          @sqlite3.Integer(now_ms),
        ],
      )
    }

    // Ledger entry for subsidy reservation
    if subsidy_cents > 0 {
      run_stmt(
        self.conn,
        "INSERT INTO subsidy_entries(id,userid,user_name,dept_id,service_date,slot_id,order_id,entry_type,amount_cents,reason,operator_userid,created_at) VALUES(?,?,?,?,?,?,?,'reserve',?,?,?,?)",
        [
          @sqlite3.Text("sub_res_\{order_id}"),
          @sqlite3.Integer(owner_userid.to_int64()),
          @sqlite3.Text(owner_name),
          @sqlite3.Integer(owner_dept_id.to_int64()),
          @sqlite3.Text(slot.service_date),
          @sqlite3.Text(slot.id),
          @sqlite3.Text(order_id),
          @sqlite3.Integer((-subsidy_cents).to_int64()),
          @sqlite3.Text("订餐占用补贴 (\{order_no})"),
          @sqlite3.Integer(ordered_by_userid.to_int64()),
          @sqlite3.Integer(now_ms),
        ],
      )
    }

    self.write_audit(
      ordered_by_userid,
      ordered_by_name,
      "order.create",
      "order",
      order_id,
      reason=order_no,
      now_ms,
    )
    match self.get_order(order_id) {
      Some(o) => o
      None => raise @plugin_kit.Internal("Failed to load created order")
    }
  })
}

///|
/// Modify an existing active order before cutoff inside ONE atomic transaction.
/// If new stock reservation fails, ROLLBACK preserves original portions and subsidy completely!
pub fn Store::modify_order(
  self : Store,
  order_id : String,
  pickup_point_id : String,
  pickup_point_name : String,
  items : Array[OrderItemInput],
  note : String,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> OrderRecord raise @plugin_kit.ApiFail {
  with_immediate_tx(self.conn, () => {
    let old = match self.get_order(order_id) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("订单不存在")
    }
    if old.status != "active" {
      raise @plugin_kit.Conflict("ORDER_NOT_MODIFIABLE", "当前订单状态不可修改")
    }
    let slot = match self.get_meal_slot(old.slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if slot.status != "open" || now_ms >= slot.cutoff_at {
      raise @plugin_kit.Conflict("CUTOFF_PASSED", "已过订餐截止时间，无法修改订单")
    }

    // 1. Release old stock in tx
    for p in old.portions {
      if p.status != "cancelled" && p.status != "refunded" {
        run_stmt(
          self.conn,
          "UPDATE menu_items SET reserved_qty = MAX(0, reserved_qty - 1), updated_at = ? WHERE id = ?",
          [@sqlite3.Integer(now_ms), @sqlite3.Text(p.menu_item_id)],
        )
      }
    }

    // 2. Reserve new stock in tx (if this raises Conflict, whole tx rolls back!)
    let expanded = self.reserve_items_in_tx(old.slot_id, items, now_ms)
    let mut total_price : Int32 = 0
    for pair in expanded {
      total_price = total_price + pair.0.price_cents
    }

    // 3. Refund old subsidy entry (if any) & reserve new subsidy
    if old.subsidy_cents > 0 {
      run_stmt(
        self.conn,
        "INSERT INTO subsidy_entries(id,userid,user_name,dept_id,service_date,slot_id,order_id,entry_type,amount_cents,reason,operator_userid,created_at) VALUES(?,?,?,?,?,?,?,'refund',?,?,?,?)",
        [
          @sqlite3.Text("sub_modref_\{order_id}_v\{old.version}"),
          @sqlite3.Integer(old.owner_userid.to_int64()),
          @sqlite3.Text(old.owner_name),
          @sqlite3.Integer(old.owner_dept_id.to_int64()),
          @sqlite3.Text(old.service_date),
          @sqlite3.Text(old.slot_id),
          @sqlite3.Text(order_id),
          @sqlite3.Integer(old.subsidy_cents.to_int64()),
          @sqlite3.Text("改餐冲回原补贴 (\{old.order_no})"),
          @sqlite3.Integer(actor_userid.to_int64()),
          @sqlite3.Integer(now_ms),
        ],
      )
    }

    let mut new_subsidy : Int32 = 0
    if old.payer_type == "employee" && old.owner_userid > 0 {
      match
        self.resolve_subsidy_policy(
          old.owner_userid,
          old.owner_dept_id,
          old.site_id,
          old.service_date,
          old.meal_type,
        ) {
        Some(pol) => {
          let used = self.get_used_subsidy_cents(
            old.owner_userid,
            old.service_date,
            old.slot_id,
            pol.period_type,
          )
          let avail = if pol.amount_cents > used {
            pol.amount_cents - used
          } else {
            0
          }
          new_subsidy = if avail < total_price { avail } else { total_price }
        }
        None => ()
      }
    }
    let new_self_pay = total_price - new_subsidy

    if new_subsidy > 0 {
      run_stmt(
        self.conn,
        "INSERT INTO subsidy_entries(id,userid,user_name,dept_id,service_date,slot_id,order_id,entry_type,amount_cents,reason,operator_userid,created_at) VALUES(?,?,?,?,?,?,?,'reserve',?,?,?,?)",
        [
          @sqlite3.Text("sub_modres_\{order_id}_v\{old.version + 1}"),
          @sqlite3.Integer(old.owner_userid.to_int64()),
          @sqlite3.Text(old.owner_name),
          @sqlite3.Integer(old.owner_dept_id.to_int64()),
          @sqlite3.Text(old.service_date),
          @sqlite3.Text(old.slot_id),
          @sqlite3.Text(order_id),
          @sqlite3.Integer((-new_subsidy).to_int64()),
          @sqlite3.Text("改餐重算占用补贴 (\{old.order_no})"),
          @sqlite3.Integer(actor_userid.to_int64()),
          @sqlite3.Integer(now_ms),
        ],
      )
    }

    // Replace portions
    run_stmt(self.conn, "DELETE FROM portions WHERE order_id = ?", [
      @sqlite3.Text(order_id),
    ])
    let mut rem_sub = new_subsidy
    let n = expanded.length()
    for i in 0..<n {
      let (mi, opt_sel) = expanded[i]
      let p_sub = if total_price == 0 || rem_sub <= 0 {
        0
      } else if i == n - 1 {
        if rem_sub > mi.price_cents { mi.price_cents } else { rem_sub }
      } else {
        let share = (new_subsidy.to_int64() * mi.price_cents.to_int64() /
        total_price.to_int64()).to_int()
        let capped = if share > mi.price_cents { mi.price_cents } else { share }
        if capped > rem_sub { rem_sub } else { capped }
      }
      rem_sub = rem_sub - p_sub
      let p_self = mi.price_cents - p_sub
      let pid = "\{order_id}_v\{old.version + 1}_p\{i + 1}"
      run_stmt(
        self.conn,
        "INSERT INTO portions(id,order_id,slot_id,menu_item_id,vendor_id,item_name,vendor_name,option_selected,unit_price_cents,subsidy_cents,self_pay_cents,status,substitute_consent,picked_at,picked_by_userid,picked_by_name,verifier_userid,verifier_name,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'ordered','none',0,0,'',0,'',?,?)",
        [
          @sqlite3.Text(pid),
          @sqlite3.Text(order_id),
          @sqlite3.Text(old.slot_id),
          @sqlite3.Text(mi.id),
          @sqlite3.Text(mi.vendor_id),
          @sqlite3.Text(mi.name),
          @sqlite3.Text(mi.vendor_name),
          @sqlite3.Text(opt_sel),
          @sqlite3.Integer(mi.price_cents.to_int64()),
          @sqlite3.Integer(p_sub.to_int64()),
          @sqlite3.Integer(p_self.to_int64()),
          @sqlite3.Integer(now_ms),
          @sqlite3.Integer(now_ms),
        ],
      )
    }

    run_stmt(
      self.conn,
      "UPDATE orders SET pickup_point_id=?, pickup_point_name=?, total_price_cents=?, subsidy_cents=?, self_pay_cents=?, note=?, version=version+1, updated_at=? WHERE id=?",
      [
        @sqlite3.Text(pickup_point_id),
        @sqlite3.Text(pickup_point_name),
        @sqlite3.Integer(total_price.to_int64()),
        @sqlite3.Integer(new_subsidy.to_int64()),
        @sqlite3.Integer(new_self_pay.to_int64()),
        @sqlite3.Text(note),
        @sqlite3.Integer(now_ms),
        @sqlite3.Text(order_id),
      ],
    )
    self.write_audit(
      actor_userid,
      actor_name,
      "order.modify",
      "order",
      order_id,
      reason=old.order_no,
      now_ms,
    )
    match self.get_order(order_id) {
      Some(o) => o
      None => raise @plugin_kit.Internal("Failed to load modified order")
    }
  })
}

///|
/// Cancel an order before cutoff (or admin-approved post-lock reduction) with exact subsidy refund & no double refund!
pub fn Store::cancel_order(
  self : Store,
  order_id : String,
  actor_userid : Int32,
  actor_name : String,
  reason : String,
  now_ms : Int64,
  admin_override~ : Bool = false,
) -> OrderRecord raise @plugin_kit.ApiFail {
  with_immediate_tx(self.conn, () => {
    let old = match self.get_order(order_id) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("订单不存在")
    }
    if old.status == "cancelled" || old.status == "halted_refunded" {
      raise @plugin_kit.Conflict("ALREADY_CANCELLED", "该订单已取消，不可重复退单")
    }
    if old.status == "picked" || old.status == "partial_picked" {
      raise @plugin_kit.Conflict("ALREADY_PICKED", "已核销订单不可取消")
    }
    let slot = match self.get_meal_slot(old.slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if !admin_override && (slot.status != "open" || now_ms >= slot.cutoff_at) {
      raise @plugin_kit.Conflict(
        "CUTOFF_PASSED",
        "已过订餐截止时间，普通退单已关闭；如需减单请联系行政审核",
      )
    }
    // Conditional atomic transition prevents concurrent double-refund!
    run_stmt(
      self.conn,
      "UPDATE orders SET status='cancelled', version=version+1, updated_at=? WHERE id=? AND status IN ('active','locked','ready')",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(order_id)],
    )
    if sql_changes(self.conn) == 0 {
      raise @plugin_kit.Conflict("ALREADY_CANCELLED", "订单状态已变更，无法重复退单")
    }

    // Release reserved stock & mark portions cancelled
    for p in old.portions {
      if p.status != "cancelled" && p.status != "refunded" {
        run_stmt(
          self.conn,
          "UPDATE menu_items SET reserved_qty = MAX(0, reserved_qty - 1), updated_at = ? WHERE id = ?",
          [@sqlite3.Integer(now_ms), @sqlite3.Text(p.menu_item_id)],
        )
      }
    }
    run_stmt(
      self.conn,
      "UPDATE portions SET status='cancelled', updated_at=? WHERE order_id=? AND status NOT IN ('picked','cancelled','refunded')",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(order_id)],
    )

    // Exact original subsidy refund (no over-refund, no double-refund)
    if old.subsidy_cents > 0 {
      run_stmt(
        self.conn,
        "INSERT INTO subsidy_entries(id,userid,user_name,dept_id,service_date,slot_id,order_id,entry_type,amount_cents,reason,operator_userid,created_at) VALUES(?,?,?,?,?,?,?,'refund',?,?,?,?)",
        [
          @sqlite3.Text("sub_can_\{order_id}"),
          @sqlite3.Integer(old.owner_userid.to_int64()),
          @sqlite3.Text(old.owner_name),
          @sqlite3.Integer(old.owner_dept_id.to_int64()),
          @sqlite3.Text(old.service_date),
          @sqlite3.Text(old.slot_id),
          @sqlite3.Text(order_id),
          @sqlite3.Integer(old.subsidy_cents.to_int64()),
          @sqlite3.Text(
            if reason != "" {
              "退单冲回原补贴: \{reason}"
            } else {
              "退单冲回原补贴 (\{old.order_no})"
            },
          ),
          @sqlite3.Integer(actor_userid.to_int64()),
          @sqlite3.Integer(now_ms),
        ],
      )
    }

    self.write_audit(
      actor_userid,
      actor_name,
      "order.cancel",
      "order",
      order_id,
      reason~,
      now_ms,
    )
    match self.get_order(order_id) {
      Some(o) => o
      None => raise @plugin_kit.Internal("Failed to load cancelled order")
    }
  })
}

///|
pub fn Store::delegate_order(
  self : Store,
  order_id : String,
  delegate_userid : Int32,
  delegate_name : String,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> OrderRecord raise @plugin_kit.ApiFail {
  with_immediate_tx(self.conn, () => {
    let old = match self.get_order(order_id) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("订单不存在")
    }
    if old.status == "cancelled" || old.status == "halted_refunded" || old.status == "picked" {
      raise @plugin_kit.Conflict("INVALID_STATE", "当前订单不可设置代领")
    }
    run_stmt(
      self.conn,
      "UPDATE orders SET delegate_userid=?, delegate_name=?, version=version+1, updated_at=? WHERE id=?",
      [
        @sqlite3.Integer(delegate_userid.to_int64()),
        @sqlite3.Text(delegate_name),
        @sqlite3.Integer(now_ms),
        @sqlite3.Text(order_id),
      ],
    )
    run_stmt(
      self.conn,
      "INSERT INTO pickup_events(id,order_id,portion_id,slot_id,pickup_code,event_type,picked_by_userid,picked_by_name,verifier_userid,verifier_name,note,created_at) VALUES(?,?,'',?,?,'delegate',?,?,?,?,?,?)",
      [
        @sqlite3.Text("pe_del_\{now_ms}_\{order_id}"),
        @sqlite3.Text(order_id),
        @sqlite3.Text(old.slot_id),
        @sqlite3.Text(old.pickup_code),
        @sqlite3.Integer(delegate_userid.to_int64()),
        @sqlite3.Text(delegate_name),
        @sqlite3.Integer(actor_userid.to_int64()),
        @sqlite3.Text(actor_name),
        @sqlite3.Text("授权代领: \{delegate_name}"),
        @sqlite3.Integer(now_ms),
      ],
    )
    match self.get_order(order_id) {
      Some(o) => o
      None => raise @plugin_kit.Internal("Failed to load delegated order")
    }
  })
}

///|
pub fn Store::respond_substitute_consent(
  self : Store,
  order_id : String,
  portion_id : String,
  accept : Bool,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> OrderRecord raise @plugin_kit.ApiFail {
  with_immediate_tx(self.conn, () => {
    let old = match self.get_order(order_id) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("订单不存在")
    }
    let consent_val = if accept { "accepted" } else { "rejected" }
    run_stmt(
      self.conn,
      "UPDATE portions SET substitute_consent=?, updated_at=? WHERE id=? AND order_id=?",
      [
        @sqlite3.Text(consent_val),
        @sqlite3.Integer(now_ms),
        @sqlite3.Text(portion_id),
        @sqlite3.Text(order_id),
      ],
    )
    if !accept {
      // If user rejects substitution, refund that portion's subsidy & cancel that portion
      for p in old.portions {
        if p.id == portion_id && p.status != "cancelled" && p.status != "refunded" {
          run_stmt(
            self.conn,
            "UPDATE portions SET status='refunded', updated_at=? WHERE id=?",
            [@sqlite3.Integer(now_ms), @sqlite3.Text(portion_id)],
          )
          if p.subsidy_cents > 0 {
            run_stmt(
              self.conn,
              "INSERT INTO subsidy_entries(id,userid,user_name,dept_id,service_date,slot_id,order_id,entry_type,amount_cents,reason,operator_userid,created_at) VALUES(?,?,?,?,?,?,?,'refund',?,?,?,?)",
              [
                @sqlite3.Text("sub_subrej_\{portion_id}"),
                @sqlite3.Integer(old.owner_userid.to_int64()),
                @sqlite3.Text(old.owner_name),
                @sqlite3.Integer(old.owner_dept_id.to_int64()),
                @sqlite3.Text(old.service_date),
                @sqlite3.Text(old.slot_id),
                @sqlite3.Text(order_id),
                @sqlite3.Integer(p.subsidy_cents.to_int64()),
                @sqlite3.Text("拒绝售罄替代退回分份补贴"),
                @sqlite3.Integer(actor_userid.to_int64()),
                @sqlite3.Integer(now_ms),
              ],
            )
          }
        }
      }
    }
    self.write_audit(
      actor_userid,
      actor_name,
      "order.substitute_consent",
      "portion",
      portion_id,
      reason=consent_val,
      now_ms,
    )
    match self.get_order(order_id) {
      Some(o) => o
      None => raise @plugin_kit.Internal("Failed to load order")
    }
  })
}

///|
/// Lock a meal slot and generate frozen per-vendor prep snapshot batches (never mutating historical snapshots).
pub fn Store::lock_slot(
  self : Store,
  slot_id : String,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> Array[VendorBatchRecord] raise @plugin_kit.ApiFail {
  with_immediate_tx(self.conn, () => {
    let slot = match self.get_meal_slot(slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if slot.status == "halted" {
      raise @plugin_kit.Conflict("SLOT_HALTED", "该餐次已停餐")
    }
    if slot.status != "open" {
      // Already locked — return existing batches idempotently
      return self.list_vendor_batches(slot_id~)
    }

    // Transition slot & active orders/portions to locked
    run_stmt(
      self.conn,
      "UPDATE meal_slots SET status='locked', locked_at=?, version=version+1, updated_at=? WHERE id=? AND status='open'",
      [
        @sqlite3.Integer(now_ms),
        @sqlite3.Integer(now_ms),
        @sqlite3.Text(slot_id),
      ],
    )
    run_stmt(
      self.conn,
      "UPDATE orders SET status='locked', version=version+1, updated_at=? WHERE slot_id=? AND status='active'",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )
    run_stmt(
      self.conn,
      "UPDATE portions SET status='locked', updated_at=? WHERE slot_id=? AND status='ordered'",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )

    // Aggregate portions by vendor -> (pickupPointName, itemName, optionSelected)
    let stmt = prepare_stmt(
      self.conn,
      "SELECT p.vendor_id, p.vendor_name, o.pickup_point_name, p.item_name, p.option_selected, COUNT(*) AS qty, SUM(p.unit_price_cents) AS amt FROM portions p JOIN orders o ON o.id = p.order_id WHERE p.slot_id = ? AND p.status = 'locked' GROUP BY p.vendor_id, p.vendor_name, o.pickup_point_name, p.item_name, p.option_selected ORDER BY p.vendor_id, o.pickup_point_name, p.item_name",
    )
    defer finalize_stmt(stmt)
    bind_all(stmt, [@sqlite3.Text(slot_id)])

    let vendor_rows : Map[String, (String, Int32, Int32, Array[Json])] = Map([])
    while step_stmt(stmt) {
      let vid = col_str(stmt, 0)
      let vname = col_str(stmt, 1)
      let pp_name = col_str(stmt, 2)
      let item_name = col_str(stmt, 3)
      let opt = col_str(stmt, 4)
      let qty = col_int(stmt, 5)
      let amt = col_int(stmt, 6)
      let row_obj : Map[String, Json] = Map([])
      row_obj["pickupPointName"] = Json::string(pp_name)
      row_obj["itemName"] = Json::string(item_name)
      row_obj["optionSelected"] = Json::string(opt)
      row_obj["qty"] = Json::number(qty.to_double())
      row_obj["amountCents"] = Json::number(amt.to_double())
      match vendor_rows.get(vid) {
        Some((vn, cur_q, cur_a, arr)) => {
          arr.push(Json::object(row_obj))
          vendor_rows[vid] = (vn, cur_q + qty, cur_a + amt, arr)
        }
        None => vendor_rows[vid] = (vname, qty, amt, [Json::object(row_obj)])
      }
    }

    let mut idx = 0
    vendor_rows.each(fn(vid, tup) {
      idx = idx + 1
      let (vname, tot_q, tot_a, rows) = tup
      let bid = "vb_\{slot_id}_\{vid}_init"
      let bno = "VB-\{slot.service_date}-\{idx}"
      let snap = Json::array(rows).stringify()
      run_stmt(
        self.conn,
        "INSERT OR IGNORE INTO vendor_batches(id,batch_no,slot_id,vendor_id,vendor_name,batch_type,status,total_portions,total_amount_cents,snapshot_json,confirmed_at,confirmed_by,share_token_hash,share_expires_at,share_revoked,note,created_at,updated_at) VALUES(?,?,?,?,?,'initial','snapshot',?,?,?,0,'','',0,0,'自动锁单初始备餐快照',?,?)",
        [
          @sqlite3.Text(bid),
          @sqlite3.Text(bno),
          @sqlite3.Text(slot_id),
          @sqlite3.Text(vid),
          @sqlite3.Text(vname),
          @sqlite3.Integer(tot_q.to_int64()),
          @sqlite3.Integer(tot_a.to_int64()),
          @sqlite3.Text(snap),
          @sqlite3.Integer(now_ms),
          @sqlite3.Integer(now_ms),
        ],
      ) catch {
        _ => ()
      }
    })

    self.write_audit(
      actor_userid,
      actor_name,
      "slot.lock",
      "meal_slot",
      slot_id,
      reason="锁单并生成备餐快照",
      now_ms,
    )
    self.list_vendor_batches(slot_id~)
  })
}

///|
/// Create a post-lock supplement or reduction batch (original snapshot remains untouched!).
pub fn Store::create_supplement_batch(
  self : Store,
  batch_id : String,
  batch_no : String,
  slot_id : String,
  vendor_id : String,
  batch_type : String, // supplement | reduction
  pickup_point_name : String,
  item_name : String,
  option_selected : String,
  qty_delta : Int32,
  unit_price_cents : Int32,
  note : String,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> VendorBatchRecord raise @plugin_kit.ApiFail {
  if qty_delta == 0 {
    raise @plugin_kit.BadRequest("INVALID_QTY", "增补/减单份数不能为 0")
  }
  with_immediate_tx(self.conn, () => {
    let slot = match self.get_meal_slot(slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if slot.status == "open" || slot.status == "halted" {
      raise @plugin_kit.Conflict(
        "INVALID_SLOT_STATE",
        "仅已锁单餐次可生成增补/减单批次",
      )
    }
    // Look up vendor name
    let vstmt = prepare_stmt(self.conn, "SELECT name FROM vendors WHERE id = ?")
    defer finalize_stmt(vstmt)
    bind_all(vstmt, [@sqlite3.Text(vendor_id)])
    let vendor_name = if step_stmt(vstmt) {
      col_str(vstmt, 0)
    } else {
      raise @plugin_kit.NotFound("供应商不存在")
    }
    let signed_qty = if batch_type == "reduction" {
      if qty_delta > 0 { -qty_delta } else { qty_delta }
    } else if qty_delta < 0 {
      -qty_delta
    } else {
      qty_delta
    }
    let tot_amt = signed_qty * unit_price_cents
    let row : Map[String, Json] = Map([])
    row["pickupPointName"] = Json::string(pickup_point_name)
    row["itemName"] = Json::string(item_name)
    row["optionSelected"] = Json::string(option_selected)
    row["qty"] = Json::number(signed_qty.to_double())
    row["amountCents"] = Json::number(tot_amt.to_double())
    let snap = Json::array([Json::object(row)]).stringify()
    run_stmt(
      self.conn,
      "INSERT INTO vendor_batches(id,batch_no,slot_id,vendor_id,vendor_name,batch_type,status,total_portions,total_amount_cents,snapshot_json,confirmed_at,confirmed_by,share_token_hash,share_expires_at,share_revoked,note,created_at,updated_at) VALUES(?,?,?,?,?,?,'snapshot',?,?,?,0,'','',0,0,?,?,?)",
      [
        @sqlite3.Text(batch_id),
        @sqlite3.Text(batch_no),
        @sqlite3.Text(slot_id),
        @sqlite3.Text(vendor_id),
        @sqlite3.Text(vendor_name),
        @sqlite3.Text(batch_type),
        @sqlite3.Integer(signed_qty.to_int64()),
        @sqlite3.Integer(tot_amt.to_int64()),
        @sqlite3.Text(snap),
        @sqlite3.Text(note),
        @sqlite3.Integer(now_ms),
        @sqlite3.Integer(now_ms),
      ],
    )
    self.write_audit(
      actor_userid,
      actor_name,
      "batch.\{batch_type}",
      "vendor_batch",
      batch_id,
      reason=note,
      now_ms,
    )
    match self.get_vendor_batch(batch_id) {
      Some(b) => b
      None => raise @plugin_kit.Internal("Failed to load supplement batch")
    }
  })
}

///|
/// Emergency halt meal slot & batch refund all un-refunded orders' subsidies atomically.
pub fn Store::halt_slot(
  self : Store,
  slot_id : String,
  reason : String,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> (Int32, Int32) raise @plugin_kit.ApiFail {
  with_immediate_tx(self.conn, () => {
    let slot = match self.get_meal_slot(slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if slot.status == "halted" {
      return (0, 0)
    }
    run_stmt(
      self.conn,
      "UPDATE meal_slots SET status='halted', halted_reason=?, version=version+1, updated_at=? WHERE id=?",
      [
        @sqlite3.Text(reason),
        @sqlite3.Integer(now_ms),
        @sqlite3.Text(slot_id),
      ],
    )
    run_stmt(
      self.conn,
      "UPDATE vendor_batches SET status='halted', updated_at=? WHERE slot_id=?",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )

    let orders = self.list_orders(slot_id~)
    let mut refunded_orders : Int32 = 0
    let mut refunded_cents : Int32 = 0
    for o in orders {
      if o.status == "cancelled" || o.status == "halted_refunded" {
        continue
      }
      run_stmt(
        self.conn,
        "UPDATE orders SET status='halted_refunded', version=version+1, updated_at=? WHERE id=? AND status NOT IN ('cancelled','halted_refunded')",
        [@sqlite3.Integer(now_ms), @sqlite3.Text(o.id)],
      )
      if sql_changes(self.conn) == 0 {
        continue
      }
      run_stmt(
        self.conn,
        "UPDATE portions SET status='refunded', updated_at=? WHERE order_id=? AND status NOT IN ('cancelled','refunded')",
        [@sqlite3.Integer(now_ms), @sqlite3.Text(o.id)],
      )
      for p in o.portions {
        if p.status != "cancelled" && p.status != "refunded" {
          run_stmt(
            self.conn,
            "UPDATE menu_items SET reserved_qty = MAX(0, reserved_qty - 1), updated_at = ? WHERE id = ?",
            [@sqlite3.Integer(now_ms), @sqlite3.Text(p.menu_item_id)],
          )
        }
      }
      if o.subsidy_cents > 0 {
        run_stmt(
          self.conn,
          "INSERT INTO subsidy_entries(id,userid,user_name,dept_id,service_date,slot_id,order_id,entry_type,amount_cents,reason,operator_userid,created_at) VALUES(?,?,?,?,?,?,?,'refund',?,?,?,?)",
          [
            @sqlite3.Text("sub_halt_\{o.id}"),
            @sqlite3.Integer(o.owner_userid.to_int64()),
            @sqlite3.Text(o.owner_name),
            @sqlite3.Integer(o.owner_dept_id.to_int64()),
            @sqlite3.Text(o.service_date),
            @sqlite3.Text(o.slot_id),
            @sqlite3.Text(o.id),
            @sqlite3.Integer(o.subsidy_cents.to_int64()),
            @sqlite3.Text("临时停餐批量冲回: \{reason}"),
            @sqlite3.Integer(actor_userid.to_int64()),
            @sqlite3.Integer(now_ms),
          ],
        )
        refunded_cents = refunded_cents + o.subsidy_cents
      }
      refunded_orders = refunded_orders + 1
    }
    self.write_audit(
      actor_userid,
      actor_name,
      "slot.halt",
      "meal_slot",
      slot_id,
      reason~,
      now_ms,
    )
    (refunded_orders, refunded_cents)
  })
}

///|
pub fn Store::mark_slot_ready(
  self : Store,
  slot_id : String,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  with_immediate_tx(self.conn, () => {
    let slot = match self.get_meal_slot(slot_id) {
      Some(s) => s
      None => raise @plugin_kit.NotFound("餐次不存在")
    }
    if slot.status == "halted" {
      raise @plugin_kit.Conflict("SLOT_HALTED", "停餐餐次不可标记可取")
    }
    run_stmt(
      self.conn,
      "UPDATE meal_slots SET status='ready', version=version+1, updated_at=? WHERE id=?",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )
    run_stmt(
      self.conn,
      "UPDATE orders SET status='ready', updated_at=? WHERE slot_id=? AND status IN ('active','locked')",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )
    run_stmt(
      self.conn,
      "UPDATE portions SET status='ready', updated_at=? WHERE slot_id=? AND status IN ('ordered','locked')",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )
    run_stmt(
      self.conn,
      "UPDATE vendor_batches SET status='ready', updated_at=? WHERE slot_id=? AND status IN ('snapshot','confirmed')",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )
    self.write_audit(
      actor_userid,
      actor_name,
      "slot.ready",
      "meal_slot",
      slot_id,
      reason="餐品已送达可取",
      now_ms,
    )
  })
}

///|
pub fn Store::get_vendor_batch(
  self : Store,
  batch_id : String,
) -> VendorBatchRecord? raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT vb.id,vb.batch_no,vb.slot_id,ms.site_id,COALESCE(st.name,''),ms.service_date,ms.meal_type,vb.vendor_id,vb.vendor_name,vb.batch_type,vb.status,vb.total_portions,vb.total_amount_cents,vb.snapshot_json,vb.confirmed_at,vb.confirmed_by,vb.share_token_hash,vb.share_expires_at,vb.share_revoked,vb.note,vb.created_at,vb.updated_at FROM vendor_batches vb JOIN meal_slots ms ON ms.id = vb.slot_id LEFT JOIN sites st ON st.id = ms.site_id WHERE vb.id = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(batch_id)])
  if step_stmt(stmt) {
    let tok_hash = col_str(stmt, 16)
    let exp = col_int64(stmt, 17)
    let rev = col_int(stmt, 18) != 0
    Some({
      id: col_str(stmt, 0),
      batch_no: col_str(stmt, 1),
      slot_id: col_str(stmt, 2),
      site_id: col_str(stmt, 3),
      site_name: col_str(stmt, 4),
      service_date: col_str(stmt, 5),
      meal_type: col_str(stmt, 6),
      vendor_id: col_str(stmt, 7),
      vendor_name: col_str(stmt, 8),
      batch_type: col_str(stmt, 9),
      status: col_str(stmt, 10),
      total_portions: col_int(stmt, 11),
      total_amount_cents: col_int(stmt, 12),
      snapshot_json: col_str(stmt, 13),
      confirmed_at: col_int64(stmt, 14),
      confirmed_by: col_str(stmt, 15),
      share_expires_at: exp,
      share_revoked: rev,
      has_active_share: tok_hash != "" && !rev,
      note: col_str(stmt, 19),
      created_at: col_int64(stmt, 20),
      updated_at: col_int64(stmt, 21),
    })
  } else {
    None
  }
}

///|
pub fn Store::list_vendor_batches(
  self : Store,
  slot_id~ : String = "",
  vendor_id~ : String = "",
  from_date~ : String = "",
  to_date~ : String = "",
) -> Array[VendorBatchRecord] raise @plugin_kit.ApiFail {
  let clauses : Array[String] = ["1=1"]
  let vals : Array[@sqlite3.Value] = []
  if slot_id != "" {
    clauses.push("vb.slot_id = ?")
    vals.push(@sqlite3.Text(slot_id))
  }
  if vendor_id != "" {
    clauses.push("vb.vendor_id = ?")
    vals.push(@sqlite3.Text(vendor_id))
  }
  if from_date != "" {
    clauses.push("ms.service_date >= ?")
    vals.push(@sqlite3.Text(from_date))
  }
  if to_date != "" {
    clauses.push("ms.service_date <= ?")
    vals.push(@sqlite3.Text(to_date))
  }
  let where_sql = clauses.join(" AND ")
  let stmt = prepare_stmt(
    self.conn,
    "SELECT vb.id,vb.batch_no,vb.slot_id,ms.site_id,COALESCE(st.name,''),ms.service_date,ms.meal_type,vb.vendor_id,vb.vendor_name,vb.batch_type,vb.status,vb.total_portions,vb.total_amount_cents,vb.snapshot_json,vb.confirmed_at,vb.confirmed_by,vb.share_token_hash,vb.share_expires_at,vb.share_revoked,vb.note,vb.created_at,vb.updated_at FROM vendor_batches vb JOIN meal_slots ms ON ms.id = vb.slot_id LEFT JOIN sites st ON st.id = ms.site_id WHERE \{where_sql} ORDER BY ms.service_date DESC, vb.created_at DESC LIMIT 200",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, vals)
  let out : Array[VendorBatchRecord] = []
  while step_stmt(stmt) {
    let tok_hash = col_str(stmt, 16)
    let exp = col_int64(stmt, 17)
    let rev = col_int(stmt, 18) != 0
    out.push({
      id: col_str(stmt, 0),
      batch_no: col_str(stmt, 1),
      slot_id: col_str(stmt, 2),
      site_id: col_str(stmt, 3),
      site_name: col_str(stmt, 4),
      service_date: col_str(stmt, 5),
      meal_type: col_str(stmt, 6),
      vendor_id: col_str(stmt, 7),
      vendor_name: col_str(stmt, 8),
      batch_type: col_str(stmt, 9),
      status: col_str(stmt, 10),
      total_portions: col_int(stmt, 11),
      total_amount_cents: col_int(stmt, 12),
      snapshot_json: col_str(stmt, 13),
      confirmed_at: col_int64(stmt, 14),
      confirmed_by: col_str(stmt, 15),
      share_expires_at: exp,
      share_revoked: rev,
      has_active_share: tok_hash != "" && !rev,
      note: col_str(stmt, 19),
      created_at: col_int64(stmt, 20),
      updated_at: col_int64(stmt, 21),
    })
  }
  out
}

///|
pub fn Store::confirm_vendor_batch(
  self : Store,
  batch_id : String,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> VendorBatchRecord raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "UPDATE vendor_batches SET status='confirmed', confirmed_at=?, confirmed_by=?, updated_at=? WHERE id=? AND status='snapshot'",
    [
      @sqlite3.Integer(now_ms),
      @sqlite3.Text(actor_name),
      @sqlite3.Integer(now_ms),
      @sqlite3.Text(batch_id),
    ],
  )
  self.write_audit(
    actor_userid,
    actor_name,
    "batch.confirm",
    "vendor_batch",
    batch_id,
    now_ms,
  )
  match self.get_vendor_batch(batch_id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("备餐批次不存在")
  }
}

///|
pub fn Store::set_batch_share_token(
  self : Store,
  batch_id : String,
  token_hash : String,
  expires_at : Int64,
  now_ms : Int64,
) -> VendorBatchRecord raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "UPDATE vendor_batches SET share_token_hash=?, share_expires_at=?, share_revoked=0, updated_at=? WHERE id=?",
    [
      @sqlite3.Text(token_hash),
      @sqlite3.Integer(expires_at),
      @sqlite3.Integer(now_ms),
      @sqlite3.Text(batch_id),
    ],
  )
  match self.get_vendor_batch(batch_id) {
    Some(b) => b
    None => raise @plugin_kit.NotFound("备餐批次不存在")
  }
}

///|
pub fn Store::revoke_batch_share(
  self : Store,
  batch_id : String,
  now_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "UPDATE vendor_batches SET share_revoked=1, share_token_hash='', updated_at=? WHERE id=?",
    [@sqlite3.Integer(now_ms), @sqlite3.Text(batch_id)],
  )
}

///|
/// Public vendor batch lookup by SHA-256 token hash. Neutral NotFound if invalid/expired/revoked.
pub fn Store::get_public_vendor_batch_by_hash(
  self : Store,
  token_hash : String,
  now_ms : Int64,
) -> VendorBatchRecord? raise @plugin_kit.ApiFail {
  if token_hash == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, share_expires_at, share_revoked FROM vendor_batches WHERE share_token_hash = ? LIMIT 1",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(token_hash)])
  if step_stmt(stmt) {
    let bid = col_str(stmt, 0)
    let exp = col_int64(stmt, 1)
    let rev = col_int(stmt, 2) != 0
    if rev || (exp > 0L && now_ms > exp) {
      return None
    }
    self.get_vendor_batch(bid)
  } else {
    None
  }
}

///|
/// Atomic pickup verification (per-portion or full order).
/// Concurrent requests with the same pickup code strictly succeed ONCE; second gets 409 ALREADY_PICKED!
pub fn Store::verify_pickup(
  self : Store,
  raw_code : String,
  portion_ids : Array[String],
  picked_by_userid : Int32,
  picked_by_name : String,
  verifier_userid : Int32,
  verifier_name : String,
  now_ms : Int64,
) -> (OrderRecord, Int32) raise @plugin_kit.ApiFail {
  let code = normalize_pickup_code(raw_code)
  if code == "" {
    raise @plugin_kit.BadRequest("INVALID_CODE", "请输入或扫描有效的取餐码")
  }
  with_immediate_tx(self.conn, () => {
    let ord = match self.get_order_by_pickup_code(code) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("未找到对应取餐码")
    }
    if ord.status == "cancelled" || ord.status == "halted_refunded" {
      raise @plugin_kit.Conflict("ORDER_CANCELLED", "该订单已取消或已停餐冲回")
    }
    if ord.status == "unclaimed" {
      raise @plugin_kit.Conflict("ORDER_UNCLAIMED", "该订单已标记未取超时")
    }
    let target_ids : Array[String] = []
    if portion_ids.length() > 0 {
      for pid in portion_ids {
        target_ids.push(pid)
      }
    } else {
      for p in ord.portions {
        if p.status == "ordered" || p.status == "locked" || p.status == "ready" {
          target_ids.push(p.id)
        }
      }
    }
    if target_ids.length() == 0 {
      raise @plugin_kit.Conflict("ALREADY_PICKED", "该取餐码已核销完毕，请勿重复核销")
    }

    let receiver_uid = if picked_by_userid > 0 {
      picked_by_userid
    } else if ord.delegate_userid > 0 {
      ord.delegate_userid
    } else {
      ord.owner_userid
    }
    let receiver_name = if picked_by_name != "" {
      picked_by_name
    } else if ord.delegate_name != "" {
      ord.delegate_name
    } else if ord.owner_name != "" {
      ord.owner_name
    } else {
      ord.guest_name
    }

    let mut verified_count : Int32 = 0
    for pid in target_ids {
      run_stmt(
        self.conn,
        "UPDATE portions SET status='picked', picked_at=?, picked_by_userid=?, picked_by_name=?, verifier_userid=?, verifier_name=?, updated_at=? WHERE id=? AND order_id=? AND status IN ('ordered','locked','ready')",
        [
          @sqlite3.Integer(now_ms),
          @sqlite3.Integer(receiver_uid.to_int64()),
          @sqlite3.Text(receiver_name),
          @sqlite3.Integer(verifier_userid.to_int64()),
          @sqlite3.Text(verifier_name),
          @sqlite3.Integer(now_ms),
          @sqlite3.Text(pid),
          @sqlite3.Text(ord.id),
        ],
      )
      if sql_changes(self.conn) == 1 {
        verified_count = verified_count + 1
        run_stmt(
          self.conn,
          "INSERT INTO pickup_events(id,order_id,portion_id,slot_id,pickup_code,event_type,picked_by_userid,picked_by_name,verifier_userid,verifier_name,note,created_at) VALUES(?,?,?,?,?,'verify',?,?,?,?,'核销成功',?)",
          [
            @sqlite3.Text("pe_v_\{now_ms}_\{pid}"),
            @sqlite3.Text(ord.id),
            @sqlite3.Text(pid),
            @sqlite3.Text(ord.slot_id),
            @sqlite3.Text(ord.pickup_code),
            @sqlite3.Integer(receiver_uid.to_int64()),
            @sqlite3.Text(receiver_name),
            @sqlite3.Integer(verifier_userid.to_int64()),
            @sqlite3.Text(verifier_name),
            @sqlite3.Integer(now_ms),
          ],
        )
      }
    }
    if verified_count == 0 {
      raise @plugin_kit.Conflict("ALREADY_PICKED", "该取餐码已核销，请勿重复核销")
    }

    // Recompute order status based on remaining unpicked portions
    let rstmt = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM portions WHERE order_id = ? AND status IN ('ordered','locked','ready')",
    )
    defer finalize_stmt(rstmt)
    bind_all(rstmt, [@sqlite3.Text(ord.id)])
    let remaining = if step_stmt(rstmt) { col_int(rstmt, 0) } else { 0 }
    let next_status = if remaining == 0 { "picked" } else { "partial_picked" }
    run_stmt(
      self.conn,
      "UPDATE orders SET status=?, version=version+1, updated_at=? WHERE id=?",
      [
        @sqlite3.Text(next_status),
        @sqlite3.Integer(now_ms),
        @sqlite3.Text(ord.id),
      ],
    )
    match self.get_order(ord.id) {
      Some(updated) => (updated, verified_count)
      None => raise @plugin_kit.Internal("Failed to load verified order")
    }
  })
}

///|
/// Mark remaining unpicked portions of a slot as unclaimed (default policy: lock=bill, unclaimed non-refundable).
pub fn Store::mark_slot_unclaimed(
  self : Store,
  slot_id : String,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> Int32 raise @plugin_kit.ApiFail {
  with_immediate_tx(self.conn, () => {
    run_stmt(
      self.conn,
      "UPDATE portions SET status='unclaimed', verifier_userid=?, verifier_name=?, updated_at=? WHERE slot_id=? AND status IN ('ordered','locked','ready')",
      [
        @sqlite3.Integer(actor_userid.to_int64()),
        @sqlite3.Text(actor_name),
        @sqlite3.Integer(now_ms),
        @sqlite3.Text(slot_id),
      ],
    )
    let cnt = sql_changes(self.conn)
    run_stmt(
      self.conn,
      "UPDATE orders SET status='unclaimed', updated_at=? WHERE slot_id=? AND status IN ('active','locked','ready')",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )
    run_stmt(
      self.conn,
      "UPDATE meal_slots SET status='completed', updated_at=? WHERE id=? AND status IN ('locked','preparing','ready')",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )
    run_stmt(
      self.conn,
      "UPDATE vendor_batches SET status='completed', updated_at=? WHERE slot_id=? AND status IN ('snapshot','confirmed','ready')",
      [@sqlite3.Integer(now_ms), @sqlite3.Text(slot_id)],
    )
    self.write_audit(
      actor_userid,
      actor_name,
      "slot.mark_unclaimed",
      "meal_slot",
      slot_id,
      reason="标记未取份数: \{cnt}",
      now_ms,
    )
    cnt
  })
}

///|
/// Copy a source week's menus (7 days from source_start_date) to target_start_date,
/// skipping site holidays and vendor rest days!
pub fn Store::copy_week_menus(
  self : Store,
  site_id : String,
  source_start_date : String,
  target_start_date : String,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> (Int32, Int32) raise @plugin_kit.ApiFail {
  let site = match self.get_site(site_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("园区不存在")
  }
  let vendors = self.list_vendors()
  let vendor_rest : Map[String, Array[Int32]] = Map([])
  for v in vendors {
    vendor_rest[v.id] = v.rest_days
  }
  let mut created_slots : Int32 = 0
  let mut created_items : Int32 = 0

  with_immediate_tx(self.conn, () => {
    for d_off in 0..<7 {
      let src_date = add_days_ymd(source_start_date, d_off)
      let dst_date = add_days_ymd(target_start_date, d_off)
      // Check if dst_date is a holiday exception
      let mut is_holiday = false
      for ex in site.calendar_exceptions {
        if ex.date == dst_date && ex.kind == "holiday" {
          is_holiday = true
        }
      }
      if is_holiday {
        continue
      }
      let dst_wd = ymd_weekday(dst_date)
      let src_slots = self.list_meal_slots(
        site_id~,
        from_date=src_date,
        to_date=src_date,
      )
      for s in src_slots {
        let cutoff_hhmm = match s.meal_type {
          "breakfast" => "07:30"
          "lunch" => "10:30"
          "dinner" => "16:30"
          _ => "20:00"
        }
        let dst_cutoff = local_datetime_to_ms(
          dst_date,
          cutoff_hhmm,
          site.tz_offset_minutes,
        )
        let dst_slot_id = "slot_\{site_id}_\{dst_date}_\{s.meal_type}"
        let dst_slot = self.save_meal_slot(
          dst_slot_id,
          site_id,
          dst_date,
          s.meal_type,
          s.title,
          dst_cutoff,
          s.pickup_start,
          s.pickup_end,
          s.cross_day,
          now_ms,
        )
        created_slots = created_slots + 1
        for mi in s.items {
          // Skip vendor rest day
          let rest_days = vendor_rest.get(mi.vendor_id).unwrap_or([])
          if int_array_contains(rest_days, dst_wd) {
            continue
          }
          let mut vendor_ex_rest = false
          for ex in site.calendar_exceptions {
            if ex.date == dst_date && ex.kind == "vendor_rest" && ex.vendor_id == mi.vendor_id {
              vendor_ex_rest = true
            }
          }
          if vendor_ex_rest {
            continue
          }
          let new_mid = "mi_cp_\{dst_date}_\{s.meal_type}_\{mi.id}"
          let _ = self.save_menu_item(
            new_mid,
            dst_slot.id,
            mi.vendor_id,
            mi.name,
            mi.category,
            mi.description,
            mi.price_cents,
            mi.image_url,
            Json::array(mi.allergens.map(Json::string)).stringify(),
            Json::array(mi.options.map(Json::string)).stringify(),
            mi.stock_limit,
            mi.shared_quota_group,
            mi.shared_quota_limit,
            "",
            "available",
            mi.sort_order,
            now_ms,
          )
          created_items = created_items + 1
        }
      }
    }
    self.write_audit(
      actor_userid,
      actor_name,
      "menu.copy_week",
      "site",
      site_id,
      reason="\{source_start_date} -> \{target_start_date} (\{created_slots} 餐次, \{created_items} 餐品)",
      now_ms,
    )
    (created_slots, created_items)
  })
}

///|
/// Parse a single CSV line handling quotes cleanly.
pub fn parse_csv_line(line : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder()
  let mut in_quotes = false
  let chars = line.to_array()
  let n = chars.length()
  let mut i = 0
  while i < n {
    let ch = chars[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < n && chars[i + 1] == '"' {
          buf.write_char('"')
          i = i + 2
          continue
        } else {
          in_quotes = false
        }
      } else {
        buf.write_char(ch)
      }
    } else if ch == '"' {
      in_quotes = true
    } else if ch == ',' {
      out.push(buf.to_string().trim().to_owned())
      buf.reset()
    } else if ch != '\r' {
      buf.write_char(ch)
    }
    i = i + 1
  }
  out.push(buf.to_string().trim().to_owned())
  out
}

///|
/// Export menus for a site/date range as UTF-8 BOM CSV.
pub fn Store::export_menus_csv(
  self : Store,
  site_id : String,
  from_date : String,
  to_date : String,
) -> String raise @plugin_kit.ApiFail {
  let slots = self.list_meal_slots(site_id~, from_date~, to_date~)
  let lines : Array[String] = [
    "\u{FEFF}service_date,meal_type,cutoff_time,vendor_id,item_name,category,price_yuan,stock_limit,allergens,options,description",
  ]
  for s in slots {
    let cutoff_hm = match s.meal_type {
      "breakfast" => "07:30"
      "lunch" => "10:30"
      "dinner" => "16:30"
      _ => "20:00"
    }
    for mi in s.items {
      let row = [
        csv_safe_cell(s.service_date),
        csv_safe_cell(s.meal_type),
        csv_safe_cell(cutoff_hm),
        csv_safe_cell(mi.vendor_id),
        csv_safe_cell(mi.name),
        csv_safe_cell(mi.category),
        format_cents(mi.price_cents),
        mi.stock_limit.to_string(),
        csv_safe_cell(mi.allergens.join("|")),
        csv_safe_cell(mi.options.join("|")),
        csv_safe_cell(mi.description),
      ]
      lines.push(row.join(","))
    }
  }
  lines.join("\n")
}

///|
/// Import menus from CSV (supports dry_run preview & row error list).
/// Columns: service_date,meal_type,cutoff_time,vendor_id,item_name,category,price_yuan,stock_limit,allergens,options,description
pub fn Store::import_menus_csv(
  self : Store,
  site_id : String,
  csv_text : String,
  dry_run : Bool,
  actor_userid : Int32,
  actor_name : String,
  now_ms : Int64,
) -> Json raise @plugin_kit.ApiFail {
  let site = match self.get_site(site_id) {
    Some(s) => s
    None => raise @plugin_kit.NotFound("园区不存在")
  }
  let vendors = self.list_vendors()
  let vendor_ids : Map[String, Bool] = Map([])
  for v in vendors {
    vendor_ids[v.id] = true
  }
  let cleaned = if csv_text.has_prefix("\u{FEFF}") {
    csv_text[1:].to_owned()
  } else {
    csv_text
  }
  let raw_lines : Array[String] = cleaned
    .split("\n")
    .map(fn(v) { v.to_owned().trim().to_owned() })
    .collect()
  let errors : Array[Json] = []
  let valid_rows : Array[
    (String, String, String, String, String, String, Int32, Int32, String, String, String),
  ] = []

  for idx in 1..<raw_lines.length() {
    let line = raw_lines[idx]
    if line == "" {
      continue
    }
    let cols = parse_csv_line(line)
    if cols.length() < 7 {
      let eo : Map[String, Json] = Map([])
      eo["row"] = Json::number((idx + 1).to_double())
      eo["error"] = Json::string("列数不足（至少需 7 列）")
      errors.push(Json::object(eo))
      continue
    }
    let sdate = cols[0]
    let mtype = if cols[1] == "" { "lunch" } else { cols[1] }
    let cutoff_hm = if cols[2] == "" { "10:30" } else { cols[2] }
    let vid = cols[3]
    let name = cols[4]
    let cat = if cols[5] == "" { "set_meal" } else { cols[5] }
    let price_f = @string.parse_double(cols[6]) catch { _ => -1.0 }
    let stock = if cols.length() > 7 && cols[7] != "" {
      @string.parse_int(cols[7]) catch { _ => -1 }
    } else {
      0
    }
    let allg = if cols.length() > 8 { cols[8] } else { "" }
    let opts = if cols.length() > 9 { cols[9] } else { "" }
    let desc = if cols.length() > 10 { cols[10] } else { "" }

    if sdate.length() != 10 || name == "" || price_f < 0.0 || stock < 0 || !vendor_ids.contains(vid) {
      let eo : Map[String, Json] = Map([])
      eo["row"] = Json::number((idx + 1).to_double())
      eo["error"] = Json::string(
        "日期/菜名/价格/限购或供应商 ID（\{vid}）校验失败",
      )
      errors.push(Json::object(eo))
      continue
    }
    let price_cents = (price_f * 100.0 + 0.5).to_int()
    valid_rows.push(
      (sdate, mtype, cutoff_hm, vid, name, cat, price_cents, stock, allg, opts, desc),
    )
  }

  let mut imported : Int32 = 0
  if !dry_run && valid_rows.length() > 0 {
    with_immediate_tx(self.conn, () => {
      let mut seq = 0
      for r in valid_rows {
        seq = seq + 1
        let (sdate, mtype, cutoff_hm, vid, name, cat, price_cents, stock, allg, opts, desc) = r
        let cutoff_at = local_datetime_to_ms(
          sdate,
          cutoff_hm,
          site.tz_offset_minutes,
        )
        let title = match mtype {
          "breakfast" => "早餐"
          "lunch" => "工作日午餐"
          "dinner" => "加班晚餐"
          _ => "夜宵"
        }
        let slot = self.save_meal_slot(
          "slot_\{site_id}_\{sdate}_\{mtype}",
          site_id,
          sdate,
          mtype,
          title,
          cutoff_at,
          "11:45",
          "13:15",
          mtype == "supper",
          now_ms,
        )
        let allg_arr : Array[String] = if allg == "" {
          []
        } else {
          allg.split("|").map(fn(v) { v.to_owned().trim().to_owned() }).collect()
        }
        let opts_arr : Array[String] = if opts == "" {
          []
        } else {
          opts.split("|").map(fn(v) { v.to_owned().trim().to_owned() }).collect()
        }
        let _ = self.save_menu_item(
          "mi_csv_\{now_ms}_\{seq}",
          slot.id,
          vid,
          name,
          cat,
          desc,
          price_cents,
          "",
          Json::array(allg_arr.map(Json::string)).stringify(),
          Json::array(opts_arr.map(Json::string)).stringify(),
          stock,
          "",
          0,
          "",
          "available",
          seq,
          now_ms,
        )
        imported = imported + 1
      }
      self.write_audit(
        actor_userid,
        actor_name,
        "menu.import_csv",
        "site",
        site_id,
        reason="导入 \{imported} 条餐品",
        now_ms,
      )
    })
  }

  let res : Map[String, Json] = Map([])
  res["dryRun"] = Json::boolean(dry_run)
  res["validCount"] = Json::number(valid_rows.length().to_double())
  res["importedCount"] = Json::number(imported.to_double())
  res["errorCount"] = Json::number(errors.length().to_double())
  res["errors"] = Json::array(errors)
  Json::object(res)
}

///|
/// Settlement aggregation by vendor & by employee over [from_date, to_date].
/// Excludes cancelled & halted_refunded portions; calculates ordered, picked, unclaimed, waste rate %, subsidy, self-pay.
pub fn Store::settlement_summary(
  self : Store,
  site_id~ : String = "",
  from_date : String,
  to_date : String,
) -> Json raise @plugin_kit.ApiFail {
  let site_clause = if site_id != "" { " AND o.site_id = ?" } else { "" }
  let base_vals : Array[@sqlite3.Value] = [
    @sqlite3.Text(from_date),
    @sqlite3.Text(to_date),
  ]
  if site_id != "" {
    base_vals.push(@sqlite3.Text(site_id))
  }

  // 1. By Vendor
  let vstmt = prepare_stmt(
    self.conn,
    "SELECT p.vendor_id, p.vendor_name, COUNT(*) AS ordered_qty, SUM(CASE WHEN p.status='picked' THEN 1 ELSE 0 END) AS picked_qty, SUM(CASE WHEN p.status='unclaimed' THEN 1 ELSE 0 END) AS unclaimed_qty, SUM(p.unit_price_cents) AS total_cents, SUM(p.subsidy_cents) AS sub_cents, SUM(p.self_pay_cents) AS self_cents FROM portions p JOIN orders o ON o.id = p.order_id WHERE o.service_date >= ? AND o.service_date <= ? AND p.status NOT IN ('cancelled','refunded')\{site_clause} GROUP BY p.vendor_id, p.vendor_name ORDER BY total_cents DESC",
  )
  defer finalize_stmt(vstmt)
  bind_all(vstmt, base_vals)
  let by_vendor : Array[Json] = []
  let mut grand_ordered : Int32 = 0
  let mut grand_picked : Int32 = 0
  let mut grand_unclaimed : Int32 = 0
  let mut grand_total_cents : Int32 = 0
  let mut grand_subsidy_cents : Int32 = 0
  let mut grand_self_cents : Int32 = 0
  while step_stmt(vstmt) {
    let oq = col_int(vstmt, 2)
    let pq = col_int(vstmt, 3)
    let uq = col_int(vstmt, 4)
    let tc = col_int(vstmt, 5)
    let sc = col_int(vstmt, 6)
    let sp = col_int(vstmt, 7)
    grand_ordered = grand_ordered + oq
    grand_picked = grand_picked + pq
    grand_unclaimed = grand_unclaimed + uq
    grand_total_cents = grand_total_cents + tc
    grand_subsidy_cents = grand_subsidy_cents + sc
    grand_self_cents = grand_self_cents + sp
    let waste_pct = if oq > 0 {
      (uq.to_double() * 1000.0 / oq.to_double()).to_int().to_double() / 10.0
    } else {
      0.0
    }
    let m : Map[String, Json] = Map([])
    m["vendorId"] = Json::string(col_str(vstmt, 0))
    m["vendorName"] = Json::string(col_str(vstmt, 1))
    m["orderedQty"] = Json::number(oq.to_double())
    m["pickedQty"] = Json::number(pq.to_double())
    m["unclaimedQty"] = Json::number(uq.to_double())
    m["wasteRatePct"] = Json::number(waste_pct)
    m["totalCents"] = Json::number(tc.to_double())
    m["subsidyCents"] = Json::number(sc.to_double())
    m["selfPayCents"] = Json::number(sp.to_double())
    by_vendor.push(Json::object(m))
  }

  // 2. By Employee / Payer
  let estmt = prepare_stmt(
    self.conn,
    "SELECT o.owner_userid, CASE WHEN o.owner_userid > 0 THEN o.owner_name ELSE COALESCE(NULLIF(o.guest_name,''),'访客餐') END AS person_name, o.owner_dept_name, o.payer_type, COUNT(p.id) AS ordered_qty, SUM(CASE WHEN p.status='picked' THEN 1 ELSE 0 END) AS picked_qty, SUM(CASE WHEN p.status='unclaimed' THEN 1 ELSE 0 END) AS unclaimed_qty, SUM(p.unit_price_cents) AS total_cents, SUM(p.subsidy_cents) AS sub_cents, SUM(p.self_pay_cents) AS self_cents FROM portions p JOIN orders o ON o.id = p.order_id WHERE o.service_date >= ? AND o.service_date <= ? AND p.status NOT IN ('cancelled','refunded')\{site_clause} GROUP BY o.owner_userid, person_name, o.owner_dept_name, o.payer_type ORDER BY total_cents DESC",
  )
  defer finalize_stmt(estmt)
  bind_all(estmt, base_vals)
  let by_employee : Array[Json] = []
  while step_stmt(estmt) {
    let oq = col_int(estmt, 4)
    let pq = col_int(estmt, 5)
    let uq = col_int(estmt, 6)
    let waste_pct = if oq > 0 {
      (uq.to_double() * 1000.0 / oq.to_double()).to_int().to_double() / 10.0
    } else {
      0.0
    }
    let m : Map[String, Json] = Map([])
    m["userid"] = Json::number(col_int(estmt, 0).to_double())
    m["name"] = Json::string(col_str(estmt, 1))
    m["deptName"] = Json::string(col_str(estmt, 2))
    m["payerType"] = Json::string(col_str(estmt, 3))
    m["orderedQty"] = Json::number(oq.to_double())
    m["pickedQty"] = Json::number(pq.to_double())
    m["unclaimedQty"] = Json::number(uq.to_double())
    m["wasteRatePct"] = Json::number(waste_pct)
    m["totalCents"] = Json::number(col_int(estmt, 7).to_double())
    m["subsidyCents"] = Json::number(col_int(estmt, 8).to_double())
    m["selfPayCents"] = Json::number(col_int(estmt, 9).to_double())
    by_employee.push(Json::object(m))
  }

  let kpi : Map[String, Json] = Map([])
  kpi["orderedQty"] = Json::number(grand_ordered.to_double())
  kpi["pickedQty"] = Json::number(grand_picked.to_double())
  kpi["unclaimedQty"] = Json::number(grand_unclaimed.to_double())
  let grand_waste = if grand_ordered > 0 {
    (grand_unclaimed.to_double() * 1000.0 / grand_ordered.to_double()).to_int().to_double() / 10.0
  } else {
    0.0
  }
  kpi["wasteRatePct"] = Json::number(grand_waste)
  kpi["totalCents"] = Json::number(grand_total_cents.to_double())
  kpi["subsidyCents"] = Json::number(grand_subsidy_cents.to_double())
  kpi["selfPayCents"] = Json::number(grand_self_cents.to_double())

  let root : Map[String, Json] = Map([])
  root["fromDate"] = Json::string(from_date)
  root["toDate"] = Json::string(to_date)
  root["excludedStatuses"] = Json::array([
    Json::string("cancelled"),
    Json::string("halted_refunded"),
  ])
  root["kpi"] = Json::object(kpi)
  root["byVendor"] = Json::array(by_vendor)
  root["byEmployee"] = Json::array(by_employee)
  Json::object(root)
}

///|
/// Export settlement sheet as UTF-8 BOM CSV (dimension: "vendor" | "employee").
pub fn Store::export_settlement_csv(
  self : Store,
  site_id~ : String = "",
  from_date : String,
  to_date : String,
  dimension : String,
) -> String raise @plugin_kit.ApiFail {
  let summary = self.settlement_summary(site_id~, from_date, to_date)
  let lines : Array[String] = []
  if dimension == "employee" {
    lines.push(
      "\u{FEFF}统计周期,成员ID,姓名,部门,付款归属,实订份数,实领份数,未领份数,浪费率(%),总额(元),补贴额(元),自付记账(元)",
    )
    match summary {
      Object(m) =>
        match m.get("byEmployee") {
          Some(Array(arr)) =>
            for item in arr {
              match item {
                Object(row) => {
                  let r = [
                    csv_safe_cell("\{from_date} ~ \{to_date}"),
                    json_int(row, "userid", 0).to_string(),
                    csv_safe_cell(json_str(row, "name", "")),
                    csv_safe_cell(json_str(row, "deptName", "")),
                    csv_safe_cell(json_str(row, "payerType", "")),
                    json_int(row, "orderedQty", 0).to_string(),
                    json_int(row, "pickedQty", 0).to_string(),
                    json_int(row, "unclaimedQty", 0).to_string(),
                    match row.get("wasteRatePct") {
                      Some(Number(n, ..)) => n.to_string()
                      _ => "0"
                    },
                    format_cents(json_int(row, "totalCents", 0)),
                    format_cents(json_int(row, "subsidyCents", 0)),
                    format_cents(json_int(row, "selfPayCents", 0)),
                  ]
                  lines.push(r.join(","))
                }
                _ => ()
              }
            }
          _ => ()
        }
      _ => ()
    }
  } else {
    lines.push(
      "\u{FEFF}统计周期,供应商ID,供应商名称,实订份数,实领份数,未领份数,浪费率(%),结算总额(元),企业补贴(元),个人自付(元)",
    )
    match summary {
      Object(m) =>
        match m.get("byVendor") {
          Some(Array(arr)) =>
            for item in arr {
              match item {
                Object(row) => {
                  let r = [
                    csv_safe_cell("\{from_date} ~ \{to_date}"),
                    csv_safe_cell(json_str(row, "vendorId", "")),
                    csv_safe_cell(json_str(row, "vendorName", "")),
                    json_int(row, "orderedQty", 0).to_string(),
                    json_int(row, "pickedQty", 0).to_string(),
                    json_int(row, "unclaimedQty", 0).to_string(),
                    match row.get("wasteRatePct") {
                      Some(Number(n, ..)) => n.to_string()
                      _ => "0"
                    },
                    format_cents(json_int(row, "totalCents", 0)),
                    format_cents(json_int(row, "subsidyCents", 0)),
                    format_cents(json_int(row, "selfPayCents", 0)),
                  ]
                  lines.push(r.join(","))
                }
                _ => ()
              }
            }
          _ => ()
        }
      _ => ()
    }
  }
  lines.join("\n")
}

///|
/// Auto-lock any open slots whose cutoff_at <= now_ms (background scheduler).
pub fn Store::auto_lock_due_slots(
  self : Store,
  now_ms : Int64,
) -> Int32 raise @plugin_kit.ApiFail {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id FROM meal_slots WHERE status = 'open' AND cutoff_at <= ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Integer(now_ms)])
  let due : Array[String] = []
  while step_stmt(stmt) {
    due.push(col_str(stmt, 0))
  }
  let mut locked : Int32 = 0
  for sid in due {
    let _ = self.lock_slot(sid, 0, "系统自动锁单", now_ms)
    locked = locked + 1
  }
  locked
}

///|
pub fn Store::record_reminder_log(
  self : Store,
  slot_id : String,
  kind : String,
  target_type : String,
  target_id : String,
  message : String,
  status : String,
  now_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  run_stmt(
    self.conn,
    "INSERT INTO reminder_logs(id,slot_id,kind,target_type,target_id,message,status,sent_at) VALUES(?,?,?,?,?,?,?,?)",
    [
      @sqlite3.Text("rem_\{now_ms}_\{slot_id}_\{kind}"),
      @sqlite3.Text(slot_id),
      @sqlite3.Text(kind),
      @sqlite3.Text(target_type),
      @sqlite3.Text(target_id),
      @sqlite3.Text(message),
      @sqlite3.Text(status),
      @sqlite3.Integer(now_ms),
    ],
  )
}

///|
pub fn Store::check_idempotency(
  self : Store,
  key : String,
  userid : Int32,
  endpoint : String,
  payload_hash : String,
) -> (Int32, String)? raise @plugin_kit.ApiFail {
  if key == "" {
    return None
  }
  let stmt = prepare_stmt(
    self.conn,
    "SELECT userid, endpoint, payload_hash, response_status, response_body FROM idempotency_keys WHERE key = ?",
  )
  defer finalize_stmt(stmt)
  bind_all(stmt, [@sqlite3.Text(key)])
  if step_stmt(stmt) {
    let u = col_int(stmt, 0)
    let ep = col_str(stmt, 1)
    let ph = col_str(stmt, 2)
    let st = col_int(stmt, 3)
    let body = col_str(stmt, 4)
    if u != userid || ep != endpoint || ph != payload_hash {
      raise @plugin_kit.Conflict(
        "IDEMPOTENCY_CONFLICT",
        "幂等键已用于其他请求载荷，请更换后重试",
      )
    }
    Some((st, body))
  } else {
    None
  }
}

///|
pub fn Store::save_idempotency(
  self : Store,
  key : String,
  userid : Int32,
  endpoint : String,
  payload_hash : String,
  status : Int32,
  body : String,
  now_ms : Int64,
) -> Unit raise @plugin_kit.ApiFail {
  if key == "" {
    return
  }
  run_stmt(
    self.conn,
    "INSERT OR IGNORE INTO idempotency_keys(key,userid,endpoint,payload_hash,response_status,response_body,created_at) VALUES(?,?,?,?,?,?,?)",
    [
      @sqlite3.Text(key),
      @sqlite3.Integer(userid.to_int64()),
      @sqlite3.Text(endpoint),
      @sqlite3.Text(payload_hash),
      @sqlite3.Integer(status.to_int64()),
      @sqlite3.Text(body),
      @sqlite3.Integer(now_ms),
    ],
  )
}
