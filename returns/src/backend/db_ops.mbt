///|
/// Transactional operational logic for Returns & RMA:
/// - Strict server-side quota conservation (BEGIN IMMEDIATE)
/// - RMA lifecycle (create, review, cancel, reopen, logistics, assign, link task)
/// - Multi-parcel receiving & unauthorized arrival staging
/// - Warehouse blind-count inspection & QC discrepancy adjudication
/// - Refund preview & manual refund receipt deduplication (UNIQUE receipt_no)
/// - Partial-parcel refund gate (blocks full refund until all parcels received & inspected)
/// - Exchange out-of-stock conversion & strict NO DOUBLE COMPENSATION lock
/// - Analytics & CSV exports

///|
fn Store::next_rma_no(self : Store) -> String {
  let stmt = prepare_stmt(self.conn, "SELECT COUNT(*) FROM rmas") catch {
    _ => return "RMA-\{@plugin_kit.now_ms()}"
  }
  let mut cnt : Int32 = 0
  if (stmt.step() catch { _ => false }) {
    cnt = col_int(stmt, 0)
  }
  stmt.finalize() catch { _ => () }
  let seq = cnt + 1
  let date = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let ym = if date.length() >= 7 {
    date[:4].to_owned() + date[5:7].to_owned()
  } else {
    "202612"
  }
  let pad = if seq < 10 {
    "000\{seq}"
  } else if seq < 100 {
    "00\{seq}"
  } else if seq < 1000 {
    "0\{seq}"
  } else {
    "\{seq}"
  }
  "RMA-\{ym}-\{pad}"
}

///|
fn Store::hydrate_rma_record(self : Store, base : RmaRecord) -> RmaRecord {
  // Compute line sums and received parcel counts
  let mut req_qty : Int32 = 0
  let mut rec_qty : Int32 = 0
  let mut insp_qty : Int32 = 0
  let mut pass_qty : Int32 = 0
  let mut cap_cents : Int64 = 0L
  let mut ref_cents : Int64 = 0L

  let s1 = prepare_stmt(
    self.conn,
    "SELECT COALESCE(SUM(requested_qty),0), COALESCE(SUM(received_qty),0), COALESCE(SUM(inspected_qty),0), COALESCE(SUM(passed_qty),0), COALESCE(SUM(allocated_refund_cap_cents),0), COALESCE(SUM(refunded_cents),0) FROM rma_lines WHERE rma_id = ?1 AND line_status NOT IN ('rejected','cancelled')",
  ) catch {
    _ => return base
  }
  bind_str(s1, 1, base.id)
  if (s1.step() catch { _ => false }) {
    req_qty = col_int(s1, 0)
    rec_qty = col_int(s1, 1)
    insp_qty = col_int(s1, 2)
    pass_qty = col_int(s1, 3)
    cap_cents = col_i64(s1, 4)
    ref_cents = col_i64(s1, 5)
  }
  s1.finalize() catch { _ => () }

  let mut rec_parcels : Int32 = 0
  let s2 = prepare_stmt(
    self.conn,
    "SELECT COUNT(*) FROM parcels WHERE rma_id = ?1 AND staging_status IN ('received','inspected','matched')",
  ) catch {
    _ => return base
  }
  bind_str(s2, 1, base.id)
  if (s2.step() catch { _ => false }) {
    rec_parcels = col_int(s2, 0)
  }
  s2.finalize() catch { _ => () }

  {
    ..base,
    received_parcel_count: rec_parcels,
    total_requested_qty: req_qty,
    total_received_qty: rec_qty,
    total_inspected_qty: insp_qty,
    total_passed_qty: pass_qty,
    total_refund_cap_cents: cap_cents,
    total_refunded_cents: ref_cents,
  }
}

///|
fn read_rma_base(stmt : @sqlite3.Statement) -> RmaRecord {
  {
    id: col_str(stmt, 0),
    rma_no: col_str(stmt, 1),
    order_id: col_str(stmt, 2),
    order_no: col_str(stmt, 3),
    status: col_str(stmt, 4),
    request_type: col_str(stmt, 5),
    reason_code: col_str(stmt, 6),
    reason_detail: col_str(stmt, 7),
    exception_override: col_bool(stmt, 8),
    exception_reason: col_str(stmt, 9),
    return_address: col_str(stmt, 10),
    carrier: col_str(stmt, 11),
    tracking_no: col_str(stmt, 12),
    expected_parcel_count: col_int(stmt, 13),
    received_parcel_count: 0,
    assigned_to_id: col_int(stmt, 14),
    assigned_to_name: col_str(stmt, 15),
    warehouse_dept_id: col_int(stmt, 16),
    warehouse_dept_name: col_str(stmt, 17),
    internal_notes: col_str(stmt, 18),
    customer_name: col_str(stmt, 19),
    customer_contact: col_str(stmt, 20),
    source: col_str(stmt, 21),
    reopen_count: col_int(stmt, 22),
    reopen_reason: col_str(stmt, 23),
    evidence_files: decode_str_array_json(col_str(stmt, 24)),
    linked_task_id: col_int(stmt, 25),
    linked_task_title: col_str(stmt, 26),
    total_requested_qty: 0,
    total_received_qty: 0,
    total_inspected_qty: 0,
    total_passed_qty: 0,
    total_refund_cap_cents: 0L,
    total_refunded_cents: 0L,
    created_by: col_int(stmt, 27),
    created_at: col_str(stmt, 28),
    updated_at: col_str(stmt, 29),
    version: col_int(stmt, 30),
  }
}

///|
const RMA_SELECT_COLS : String = "id, rma_no, order_id, order_no, status, request_type, reason_code, reason_detail, exception_override, exception_reason, return_address, carrier, tracking_no, expected_parcel_count, assigned_to_id, assigned_to_name, warehouse_dept_id, warehouse_dept_name, internal_notes, customer_name, customer_contact, source, reopen_count, reopen_reason, evidence_files, linked_task_id, linked_task_title, created_by, created_at, updated_at, version"

///|
pub fn Store::get_rma_by_id(self : Store, id : String) -> RmaRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT \{RMA_SELECT_COLS} FROM rmas WHERE id = ?1 OR rma_no = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, id)
  let base : RmaRecord? = if (stmt.step() catch { _ => false }) {
    Some(read_rma_base(stmt))
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  match base {
    Some(b) => Some(self.hydrate_rma_record(b))
    None => None
  }
}

///|
pub fn Store::list_rmas(
  self : Store,
  status~ : String = "",
  order_id~ : String = "",
  search~ : String = "",
) -> Array[RmaRecord] {
  let bases : Array[RmaRecord] = []
  let s_filt = status.trim().to_owned()
  let o_filt = order_id.trim().to_owned()
  let q_filt = search.trim().to_owned()

  let sql = StringBuilder::new()
  sql.write_string("SELECT \{RMA_SELECT_COLS} FROM rmas WHERE 1=1")
  let params : Array[String] = []
  if s_filt != "" && s_filt != "all" {
    params.push(s_filt)
    sql.write_string(" AND status = ?\{params.length()}")
  }
  if o_filt != "" {
    params.push(o_filt)
    sql.write_string(" AND order_id = ?\{params.length()}")
  }
  if q_filt != "" {
    params.push("%\{q_filt}%")
    let p = params.length()
    sql.write_string(
      " AND (rma_no LIKE ?\{p} OR order_no LIKE ?\{p} OR customer_name LIKE ?\{p} OR tracking_no LIKE ?\{p})",
    )
  }
  sql.write_string(" ORDER BY created_at DESC")

  let stmt = prepare_stmt(self.conn, sql.to_string()) catch { _ => return [] }
  for i in 0..<params.length() {
    bind_str(stmt, i + 1, params[i])
  }
  while (stmt.step() catch { _ => false }) {
    bases.push(read_rma_base(stmt))
  }
  stmt.finalize() catch { _ => () }

  bases.map(fn(b) { self.hydrate_rma_record(b) })
}

///|
pub fn Store::list_rma_lines(self : Store, rma_id : String) -> Array[RmaLineRecord] {
  let out : Array[RmaLineRecord] = []
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, rma_id, order_line_id, sku, item_name, variant, requested_qty, received_qty, inspected_qty, passed_qty, discrepancy_qty, remedy_type, exchange_sku, exchange_variant, exchange_price_diff_cents, allocated_refund_cap_cents, refunded_cents, disposition, remedy_locked_mode, serial_no, line_status, created_at, updated_at FROM rma_lines WHERE rma_id = ?1 ORDER BY created_at ASC",
  ) catch {
    _ => return out
  }
  bind_str(stmt, 1, rma_id)
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      rma_id: col_str(stmt, 1),
      order_line_id: col_str(stmt, 2),
      sku: col_str(stmt, 3),
      item_name: col_str(stmt, 4),
      variant: col_str(stmt, 5),
      requested_qty: col_int(stmt, 6),
      received_qty: col_int(stmt, 7),
      inspected_qty: col_int(stmt, 8),
      passed_qty: col_int(stmt, 9),
      discrepancy_qty: col_int(stmt, 10),
      remedy_type: col_str(stmt, 11),
      exchange_sku: col_str(stmt, 12),
      exchange_variant: col_str(stmt, 13),
      exchange_price_diff_cents: col_i64(stmt, 14),
      allocated_refund_cap_cents: col_i64(stmt, 15),
      refunded_cents: col_i64(stmt, 16),
      disposition: col_str(stmt, 17),
      remedy_locked_mode: col_str(stmt, 18),
      serial_no: col_str(stmt, 19),
      line_status: col_str(stmt, 20),
      created_at: col_str(stmt, 21),
      updated_at: col_str(stmt, 22),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::get_rma_line_by_id(
  self : Store,
  rma_line_id : String,
) -> RmaLineRecord? {
  let stmt = prepare_stmt(
    self.conn,
    "SELECT id, rma_id, order_line_id, sku, item_name, variant, requested_qty, received_qty, inspected_qty, passed_qty, discrepancy_qty, remedy_type, exchange_sku, exchange_variant, exchange_price_diff_cents, allocated_refund_cap_cents, refunded_cents, disposition, remedy_locked_mode, serial_no, line_status, created_at, updated_at FROM rma_lines WHERE id = ?1",
  ) catch {
    _ => return None
  }
  bind_str(stmt, 1, rma_line_id)
  let res : RmaLineRecord? = if (stmt.step() catch { _ => false }) {
    Some({
      id: col_str(stmt, 0),
      rma_id: col_str(stmt, 1),
      order_line_id: col_str(stmt, 2),
      sku: col_str(stmt, 3),
      item_name: col_str(stmt, 4),
      variant: col_str(stmt, 5),
      requested_qty: col_int(stmt, 6),
      received_qty: col_int(stmt, 7),
      inspected_qty: col_int(stmt, 8),
      passed_qty: col_int(stmt, 9),
      discrepancy_qty: col_int(stmt, 10),
      remedy_type: col_str(stmt, 11),
      exchange_sku: col_str(stmt, 12),
      exchange_variant: col_str(stmt, 13),
      exchange_price_diff_cents: col_i64(stmt, 14),
      allocated_refund_cap_cents: col_i64(stmt, 15),
      refunded_cents: col_i64(stmt, 16),
      disposition: col_str(stmt, 17),
      remedy_locked_mode: col_str(stmt, 18),
      serial_no: col_str(stmt, 19),
      line_status: col_str(stmt, 20),
      created_at: col_str(stmt, 21),
      updated_at: col_str(stmt, 22),
    })
  } else {
    None
  }
  stmt.finalize() catch { _ => () }
  res
}

///|
/// Check eligibility for an order & requested lines (read-only, powers OpenAPI `checkEligibility`).
pub fn Store::check_order_eligibility(
  self : Store,
  order_id_or_no : String,
  request_type : String,
  reason_code : String,
  line_reqs : Array[(String, Int32)], // (order_line_id, requested_qty); empty -> check all lines with qty=1
) -> Array[EligibilityResult] raise @plugin_kit.ApiFail {
  let ord = match self.get_order_by_id(order_id_or_no) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("订单不存在")
  }
  let lines = self.list_order_lines(ord.id)
  let policies = self.list_policies()
  let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let results : Array[EligibilityResult] = []

  if line_reqs.length() == 0 {
    for line in lines {
      let pol = match_return_policy(policies, ord.channel, line.sku, line.category)
      let req_q = if line.eligible_qty > 0 { 1 } else { 1 }
      results.push(
        evaluate_line_eligibility(
          ord, line, req_q, request_type, reason_code, pol, today,
        ),
      )
    }
    return results
  }

  for req in line_reqs {
    let target_id = req.0
    let req_qty = req.1
    let mut matched_line : OrderLineRecord? = None
    for l in lines {
      if l.id == target_id || l.sku == target_id {
        matched_line = Some(l)
        break
      }
    }
    match matched_line {
      Some(line) => {
        let pol = match_return_policy(
          policies, ord.channel, line.sku, line.category,
        )
        results.push(
          evaluate_line_eligibility(
            ord, line, req_qty, request_type, reason_code, pol, today,
          ),
        )
      }
      None =>
        raise @plugin_kit.NotFound("订单行不存在: \{target_id}")
    }
  }
  results
}

///|
/// Create a new RMA inside a `BEGIN IMMEDIATE` transaction with STRICT server-side
/// quota conservation (`eligible = fulfilled - settled - in_flight`).
/// Exceeding quota ALWAYS raises 409 Conflict (`QUOTA_EXCEEDED`).
pub fn Store::create_rma(
  self : Store,
  body : Map[String, Json],
  actor_id : Int32,
  actor_name : String,
  source~ : String = "staff",
  forced_order_id~ : String = "",
) -> (RmaRecord, Array[RmaLineRecord]) raise @plugin_kit.ApiFail {
  let order_ref = if forced_order_id != "" {
    forced_order_id
  } else {
    json_str(body, "orderId", json_str(body, "orderNo", "")).trim().to_owned()
  }
  if order_ref == "" {
    raise @plugin_kit.BadRequest("MISSING_ORDER", "请指定原订单号或订单 ID")
  }

  let request_type = {
    let rt = json_str(body, "requestType", "return_refund")
    if rt == "exchange" { "exchange" } else { "return_refund" }
  }
  let reason_code = json_str(body, "reasonCode", "quality_defect")
  let reason_detail = json_str(body, "reasonDetail", "")
  let exception_override = json_bool(body, "exceptionOverride", false)
  let exception_reason = json_str(body, "exceptionReason", "").trim().to_owned()
  let return_address = {
    let a = json_str(body, "returnAddress", "").trim().to_owned()
    if a == "" {
      "上海市闵行区申虹路88号 退换货总仓 收"
    } else {
      a
    }
  }
  let carrier = json_str(body, "carrier", "")
  let tracking_no = json_str(body, "trackingNo", "")
  let expected_parcel_count = {
    let c = json_int(body, "expectedParcelCount", 1)
    if c <= 0 { 1 } else { c }
  }
  let internal_notes = if source == "portal" {
    ""
  } else {
    json_str(body, "internalNotes", "")
  }
  let evidence_files = json_str_array(body, "evidenceFiles")

  // Parse requested lines
  let req_items : Array[Map[String, Json]] = []
  match body.get("lines") {
    Some(Array(arr)) =>
      for item in arr {
        if item is Object(m) {
          req_items.push(m)
        }
      }
    _ => ()
  }
  if req_items.length() == 0 {
    raise @plugin_kit.BadRequest("MISSING_LINES", "至少选择 1 个退换货商品行")
  }

  let policies = self.list_policies()
  let today = @plugin_kit.format_date_utc(@plugin_kit.now_ms())
  let now = @plugin_kit.now_iso()

  let mut created_rma_id = ""
  self.begin_immediate()
  try {
    let ord = match self.get_order_by_id(order_ref) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("原订单不存在")
    }

    // Aggregate per order_line_id to prevent duplicate-line bypass inside same request
    let per_line_requested : Map[String, Int32] = Map([])
    for item in req_items {
      let ol_id = json_str(item, "orderLineId", "").trim().to_owned()
      let qty = json_int(item, "requestedQty", 0)
      if ol_id == "" || qty <= 0 {
        raise @plugin_kit.BadRequest("INVALID_LINE", "订单行与申请数量必须有效且大于 0")
      }
      let prev = per_line_requested.get(ol_id).unwrap_or(0)
      per_line_requested[ol_id] = prev + qty
    }

    // Validate every line under transaction lock
    let validated : Array[(OrderLineRecord, Map[String, Json], Int64)] = []
    for item in req_items {
      let ol_id = json_str(item, "orderLineId", "").trim().to_owned()
      let qty = json_int(item, "requestedQty", 0)
      let line = match self.get_order_line_by_id(ol_id) {
        Some(l) => l
        None => raise @plugin_kit.NotFound("原订单行不存在: \{ol_id}")
      }
      if line.order_id != ord.id {
        raise @plugin_kit.BadRequest("ORDER_LINE_MISMATCH", "所选订单行不属于该订单")
      }
      let total_req_for_line = per_line_requested.get(ol_id).unwrap_or(qty)
      if total_req_for_line > line.eligible_qty {
        raise @plugin_kit.Conflict(
          "QUOTA_EXCEEDED",
          "订单行 \{line.sku} 超出可申请额度：原履约 \{line.fulfilled_qty} 件，已结 \{line.settled_qty} 件，在途 \{line.in_flight_qty} 件，当前最多还可申请 \{line.eligible_qty} 件（本次申请 \{total_req_for_line} 件）",
        )
      }

      let pol = match_return_policy(policies, ord.channel, line.sku, line.category)
      let elig = evaluate_line_eligibility(
        ord, line, total_req_for_line, request_type, reason_code, pol, today,
      )
      if elig.requires_exception {
        if source == "portal" || !exception_override || exception_reason == "" {
          let first_reason = if elig.reasons.length() > 0 {
            elig.reasons[0]
          } else {
            "不符合退换政策，需要特批理由"
          }
          raise @plugin_kit.Conflict("POLICY_EXCEPTION_REQUIRED", first_reason)
        }
      }

      // Compute exact integer-cent refund cap via cumulative boundary difference!
      let prev_used_qty = line.settled_qty + line.in_flight_qty
      let alloc_cap = compute_line_refund_cap_cents(
        line.net_paid_cents,
        line.fulfilled_qty,
        prev_used_qty,
        qty,
      )
      validated.push((line, item, alloc_cap))
    }

    let rma_id = next_id("rma")
    created_rma_id = rma_id
    let rma_no = self.next_rma_no()
    let init_status = "pending_review"

    let rma_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO rmas (id, rma_no, order_id, order_no, status, request_type, reason_code, reason_detail, exception_override, exception_reason, return_address, carrier, tracking_no, expected_parcel_count, assigned_to_id, assigned_to_name, warehouse_dept_id, warehouse_dept_name, internal_notes, customer_name, customer_contact, source, reopen_count, reopen_reason, evidence_files, linked_task_id, linked_task_title, created_by, created_at, updated_at, version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,0,'',?23,0,'',?24,?25,?26,1)",
    )
    bind_str(rma_stmt, 1, rma_id)
    bind_str(rma_stmt, 2, rma_no)
    bind_str(rma_stmt, 3, ord.id)
    bind_str(rma_stmt, 4, ord.order_no)
    bind_str(rma_stmt, 5, init_status)
    bind_str(rma_stmt, 6, request_type)
    bind_str(rma_stmt, 7, reason_code)
    bind_str(rma_stmt, 8, reason_detail)
    bind_bool(rma_stmt, 9, exception_override)
    bind_str(rma_stmt, 10, exception_reason)
    bind_str(rma_stmt, 11, return_address)
    bind_str(rma_stmt, 12, carrier)
    bind_str(rma_stmt, 13, tracking_no)
    bind_int(rma_stmt, 14, expected_parcel_count)
    bind_int(rma_stmt, 15, if source == "staff" { actor_id } else { 0 })
    bind_str(rma_stmt, 16, if source == "staff" { actor_name } else { "" })
    bind_int(rma_stmt, 17, ord.warehouse_dept_id)
    bind_str(rma_stmt, 18, ord.warehouse_dept_name)
    bind_str(rma_stmt, 19, internal_notes)
    bind_str(rma_stmt, 20, ord.customer_name)
    bind_str(rma_stmt, 21, ord.customer_contact)
    bind_str(rma_stmt, 22, source)
    bind_str(rma_stmt, 23, encode_str_array_json(evidence_files))
    bind_int(rma_stmt, 24, actor_id)
    bind_str(rma_stmt, 25, now)
    bind_str(rma_stmt, 26, now)
    step_and_finalize(rma_stmt)

    for entry in validated {
      let line = entry.0
      let item = entry.1
      let alloc_cap = entry.2
      let qty = json_int(item, "requestedQty", 1)
      let r_type = {
        let rt = json_str(
          item,
          "remedyType",
          if request_type == "exchange" { "exchange" } else { "refund" },
        )
        if rt == "exchange" { "exchange" } else { "refund" }
      }
      let ex_sku = json_str(item, "exchangeSku", line.sku)
      let ex_var = json_str(item, "exchangeVariant", "")
      let ex_diff = json_i64(item, "exchangePriceDiffCents", 0L)
      let serial_no = json_str(item, "serialNo", "")

      let rl_id = next_id("rl")
      let rl_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO rma_lines (id, rma_id, order_line_id, sku, item_name, variant, requested_qty, received_qty, inspected_qty, passed_qty, discrepancy_qty, remedy_type, exchange_sku, exchange_variant, exchange_price_diff_cents, allocated_refund_cap_cents, refunded_cents, disposition, remedy_locked_mode, serial_no, line_status, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,0,0,0,0,?8,?9,?10,?11,?12,0,'pending','none',?13,'open',?14,?15)",
      )
      bind_str(rl_stmt, 1, rl_id)
      bind_str(rl_stmt, 2, rma_id)
      bind_str(rl_stmt, 3, line.id)
      bind_str(rl_stmt, 4, line.sku)
      bind_str(rl_stmt, 5, line.item_name)
      bind_str(rl_stmt, 6, line.variant)
      bind_int(rl_stmt, 7, qty)
      bind_str(rl_stmt, 8, r_type)
      bind_str(rl_stmt, 9, if r_type == "exchange" { ex_sku } else { "" })
      bind_str(rl_stmt, 10, if r_type == "exchange" { ex_var } else { "" })
      bind_i64(rl_stmt, 11, ex_diff)
      bind_i64(rl_stmt, 12, alloc_cap)
      bind_str(rl_stmt, 13, serial_no)
      bind_str(rl_stmt, 14, now)
      bind_str(rl_stmt, 15, now)
      step_and_finalize(rl_stmt)
    }

    // Pre-register expected parcels if expected_parcel_count > 1 or tracking_no provided
    if tracking_no != "" || expected_parcel_count > 1 {
      for p_i in 1..<=expected_parcel_count {
        let p_stmt = prepare_stmt(
          self.conn,
          "INSERT INTO parcels (id, rma_id, rma_no, parcel_no, carrier, tracking_no, is_unauthorized, staging_status, expected_qty, received_qty, scanned_by, scanned_by_name, received_at, notes, created_at) VALUES (?1,?2,?3,?4,?5,?6,0,'registered',1,0,0,'','','',?7)",
        )
        bind_str(p_stmt, 1, next_id("pcl"))
        bind_str(p_stmt, 2, rma_id)
        bind_str(p_stmt, 3, rma_no)
        bind_str(p_stmt, 4, "PKG-\{rma_no}-\{p_i}")
        bind_str(p_stmt, 5, carrier)
        bind_str(p_stmt, 6, if p_i == 1 { tracking_no } else { "" })
        bind_str(p_stmt, 7, now)
        step_and_finalize(p_stmt)
      }
    }

    self.write_audit(
      "rma",
      rma_id,
      "created",
      actor_id,
      actor_name,
      "",
      init_status,
      if exception_override {
        "特批申请：\{exception_reason}"
      } else {
        reason_detail
      },
    )
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }

  let rma = match self.get_rma_by_id(created_rma_id) {
    Some(r) => r
    None => raise @plugin_kit.Internal("创建 RMA 后读取失败")
  }
  let lines = self.list_rma_lines(created_rma_id)
  (rma, lines)
}

///|
/// Review an RMA (approve -> awaiting_return, or reject -> rejected freeing quota immediately).
pub fn Store::review_rma(
  self : Store,
  rma_id : String,
  decision : String, // "approve" | "reject"
  reason : String,
  return_address : String,
  expected_parcel_count : Int32,
  actor : AuthUser,
) -> RmaRecord raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_by_id(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("售后单不存在")
  }
  if rma.status != "pending_review" {
    raise @plugin_kit.Conflict(
      "INVALID_STATE",
      "仅待审核状态可批审（当前状态：\{rma.status}）",
    )
  }
  let now = @plugin_kit.now_iso()
  let next_status = if decision == "approve" {
    "awaiting_return"
  } else if decision == "reject" {
    "rejected"
  } else {
    raise @plugin_kit.BadRequest("INVALID_DECISION", "decision 必须为 approve 或 reject")
  }
  if decision == "reject" && reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "驳回申请必须填写原因")
  }

  self.begin_immediate()
  try {
    let addr = if return_address.trim().to_owned() != "" {
      return_address.trim().to_owned()
    } else {
      rma.return_address
    }
    let exp_p = if expected_parcel_count > 0 {
      expected_parcel_count
    } else {
      rma.expected_parcel_count
    }
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE rmas SET status=?1, return_address=?2, expected_parcel_count=?3, updated_at=?4, version=version+1 WHERE id=?5",
    )
    bind_str(stmt, 1, next_status)
    bind_str(stmt, 2, addr)
    bind_int(stmt, 3, exp_p)
    bind_str(stmt, 4, now)
    bind_str(stmt, 5, rma.id)
    step_and_finalize(stmt)

    if decision == "reject" {
      let l_stmt = prepare_stmt(
        self.conn,
        "UPDATE rma_lines SET line_status='rejected', updated_at=?1 WHERE rma_id=?2",
      )
      bind_str(l_stmt, 1, now)
      bind_str(l_stmt, 2, rma.id)
      step_and_finalize(l_stmt)
    }

    self.write_audit(
      "rma",
      rma.id,
      if decision == "approve" { "approved" } else { "rejected" },
      actor.userid,
      actor.nickname,
      rma.status,
      next_status,
      reason,
    )
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }

  match self.get_rma_by_id(rma.id) {
    Some(r) => r
    None => rma
  }
}

///|
/// Cancel an RMA (immediately releases unused quota if not yet settled/completed).
pub fn Store::cancel_rma(
  self : Store,
  rma_id : String,
  reason : String,
  actor_id : Int32,
  actor_name : String,
) -> RmaRecord raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_by_id(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("售后单不存在")
  }
  if rma.status == "completed" || rma.status == "cancelled" || rma.status == "rejected" {
    raise @plugin_kit.Conflict("INVALID_STATE", "当前状态不可撤销：\{rma.status}")
  }
  if rma.total_refunded_cents > 0L {
    raise @plugin_kit.Conflict("ALREADY_REFUNDED", "已有退款记录的售后单不可直接撤销")
  }

  let now = @plugin_kit.now_iso()
  self.begin_immediate()
  try {
    let stmt = prepare_stmt(
      self.conn,
      "UPDATE rmas SET status='cancelled', updated_at=?1, version=version+1 WHERE id=?2",
    )
    bind_str(stmt, 1, now)
    bind_str(stmt, 2, rma.id)
    step_and_finalize(stmt)

    let l_stmt = prepare_stmt(
      self.conn,
      "UPDATE rma_lines SET line_status='cancelled', updated_at=?1 WHERE rma_id=?2",
    )
    bind_str(l_stmt, 1, now)
    bind_str(l_stmt, 2, rma.id)
    step_and_finalize(l_stmt)

    self.write_audit(
      "rma",
      rma.id,
      "cancelled",
      actor_id,
      actor_name,
      rma.status,
      "cancelled",
      reason,
    )
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }

  match self.get_rma_by_id(rma.id) {
    Some(r) => r
    None => rma
  }
}

///|
/// Reopen a rejected/cancelled RMA (re-validates strict quota conservation under transaction lock!).
pub fn Store::reopen_rma(
  self : Store,
  rma_id : String,
  reason : String,
  actor : AuthUser,
) -> RmaRecord raise @plugin_kit.ApiFail {
  if reason.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "超期/撤销重开必须填写理由")
  }
  let now = @plugin_kit.now_iso()
  self.begin_immediate()
  try {
    let rma = match self.get_rma_by_id(rma_id) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("售后单不存在")
    }
    if rma.status != "rejected" && rma.status != "cancelled" {
      raise @plugin_kit.Conflict("INVALID_STATE", "仅已驳回或已撤销的售后单支持重开")
    }
    let lines = self.list_rma_lines(rma.id)
    for l in lines {
      match self.get_order_line_by_id(l.order_line_id) {
        Some(ol) =>
          if l.requested_qty > ol.eligible_qty {
            raise @plugin_kit.Conflict(
              "QUOTA_EXCEEDED",
              "重开失败：订单行 \{ol.sku} 剩余可申请额度仅 \{ol.eligible_qty} 件（本单需 \{l.requested_qty} 件）",
            )
          }
        None => raise @plugin_kit.NotFound("关联原订单行不存在")
      }
    }

    let stmt = prepare_stmt(
      self.conn,
      "UPDATE rmas SET status='awaiting_return', reopen_count=reopen_count+1, reopen_reason=?1, updated_at=?2, version=version+1 WHERE id=?3",
    )
    bind_str(stmt, 1, reason.trim().to_owned())
    bind_str(stmt, 2, now)
    bind_str(stmt, 3, rma.id)
    step_and_finalize(stmt)

    let l_stmt = prepare_stmt(
      self.conn,
      "UPDATE rma_lines SET line_status='open', updated_at=?1 WHERE rma_id=?2",
    )
    bind_str(l_stmt, 1, now)
    bind_str(l_stmt, 2, rma.id)
    step_and_finalize(l_stmt)

    self.write_audit(
      "rma",
      rma.id,
      "reopened",
      actor.userid,
      actor.nickname,
      rma.status,
      "awaiting_return",
      reason.trim().to_owned(),
    )
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }

  match self.get_rma_by_id(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("售后单不存在")
  }
}

///|
pub fn Store::update_rma_logistics(
  self : Store,
  rma_id : String,
  carrier : String,
  tracking_no : String,
  expected_parcel_count : Int32,
  actor_id : Int32,
  actor_name : String,
) -> RmaRecord raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_by_id(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("售后单不存在")
  }
  let now = @plugin_kit.now_iso()
  let exp_cnt = if expected_parcel_count > 0 {
    expected_parcel_count
  } else {
    rma.expected_parcel_count
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE rmas SET carrier=?1, tracking_no=?2, expected_parcel_count=?3, updated_at=?4, version=version+1 WHERE id=?5",
  )
  bind_str(stmt, 1, carrier.trim().to_owned())
  bind_str(stmt, 2, tracking_no.trim().to_owned())
  bind_int(stmt, 3, exp_cnt)
  bind_str(stmt, 4, now)
  bind_str(stmt, 5, rma.id)
  step_and_finalize(stmt)

  self.write_audit(
    "rma",
    rma.id,
    "logistics_updated",
    actor_id,
    actor_name,
    rma.tracking_no,
    tracking_no.trim().to_owned(),
    "补充寄回物流：\{carrier} \{tracking_no}",
  )
  match self.get_rma_by_id(rma.id) {
    Some(r) => r
    None => rma
  }
}

///|
pub fn Store::assign_rma(
  self : Store,
  rma_id : String,
  assignee_id : Int32,
  assignee_name : String,
  warehouse_dept_id : Int32,
  warehouse_dept_name : String,
  internal_notes : String,
  actor : AuthUser,
) -> RmaRecord raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_by_id(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("售后单不存在")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE rmas SET assigned_to_id=?1, assigned_to_name=?2, warehouse_dept_id=?3, warehouse_dept_name=?4, internal_notes=?5, updated_at=?6, version=version+1 WHERE id=?7",
  )
  bind_int(stmt, 1, assignee_id)
  bind_str(stmt, 2, assignee_name)
  bind_int(stmt, 3, warehouse_dept_id)
  bind_str(stmt, 4, warehouse_dept_name)
  bind_str(stmt, 5, internal_notes)
  bind_str(stmt, 6, now)
  bind_str(stmt, 7, rma.id)
  step_and_finalize(stmt)
  self.write_audit(
    "rma",
    rma.id,
    "assigned",
    actor.userid,
    actor.nickname,
    rma.assigned_to_name,
    assignee_name,
    "分派客服/仓点",
  )
  match self.get_rma_by_id(rma.id) {
    Some(r) => r
    None => rma
  }
}

///|
pub fn Store::link_rma_task(
  self : Store,
  rma_id : String,
  task_id : Int32,
  task_title : String,
  actor : AuthUser,
) -> RmaRecord raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_by_id(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("售后单不存在")
  }
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE rmas SET linked_task_id=?1, linked_task_title=?2, updated_at=?3 WHERE id=?4",
  )
  bind_int(stmt, 1, task_id)
  bind_str(stmt, 2, task_title)
  bind_str(stmt, 3, @plugin_kit.now_iso())
  bind_str(stmt, 4, rma.id)
  step_and_finalize(stmt)
  self.write_audit(
    "rma",
    rma.id,
    "task_linked",
    actor.userid,
    actor.nickname,
    "",
    "task#\{task_id}",
    task_title,
  )
  match self.get_rma_by_id(rma.id) {
    Some(r) => r
    None => rma
  }
}

///|
// ==================== Multi-Parcel Receiving & Unauthorized Staging ====================

fn read_parcel_row(stmt : @sqlite3.Statement) -> ParcelRecord {
  {
    id: col_str(stmt, 0),
    rma_id: col_str(stmt, 1),
    rma_no: col_str(stmt, 2),
    parcel_no: col_str(stmt, 3),
    carrier: col_str(stmt, 4),
    tracking_no: col_str(stmt, 5),
    is_unauthorized: col_bool(stmt, 6),
    staging_status: col_str(stmt, 7),
    expected_qty: col_int(stmt, 8),
    received_qty: col_int(stmt, 9),
    scanned_by: col_int(stmt, 10),
    scanned_by_name: col_str(stmt, 11),
    received_at: col_str(stmt, 12),
    notes: col_str(stmt, 13),
    created_at: col_str(stmt, 14),
  }
}

///|
pub fn Store::list_parcels(
  self : Store,
  rma_id~ : String = "",
  unauthorized_only~ : Bool = false,
) -> Array[ParcelRecord] {
  let out : Array[ParcelRecord] = []
  let sql = if rma_id != "" {
    "SELECT id, rma_id, rma_no, parcel_no, carrier, tracking_no, is_unauthorized, staging_status, expected_qty, received_qty, scanned_by, scanned_by_name, received_at, notes, created_at FROM parcels WHERE rma_id = ?1 ORDER BY created_at ASC"
  } else if unauthorized_only {
    "SELECT id, rma_id, rma_no, parcel_no, carrier, tracking_no, is_unauthorized, staging_status, expected_qty, received_qty, scanned_by, scanned_by_name, received_at, notes, created_at FROM parcels WHERE is_unauthorized = 1 ORDER BY created_at DESC"
  } else {
    "SELECT id, rma_id, rma_no, parcel_no, carrier, tracking_no, is_unauthorized, staging_status, expected_qty, received_qty, scanned_by, scanned_by_name, received_at, notes, created_at FROM parcels ORDER BY created_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return out }
  if rma_id != "" {
    bind_str(stmt, 1, rma_id)
  }
  while (stmt.step() catch { _ => false }) {
    out.push(read_parcel_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
pub fn Store::register_parcel(
  self : Store,
  rma_id : String,
  carrier : String,
  tracking_no : String,
  expected_qty : Int32,
  notes : String,
  actor : AuthUser,
) -> ParcelRecord raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_by_id(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("售后单不存在")
  }
  let existing = self.list_parcels(rma_id=rma.id)
  let seq = existing.length() + 1
  let id = next_id("pcl")
  let parcel_no = "PKG-\{rma.rma_no}-\{seq}"
  let now = @plugin_kit.now_iso()

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO parcels (id, rma_id, rma_no, parcel_no, carrier, tracking_no, is_unauthorized, staging_status, expected_qty, received_qty, scanned_by, scanned_by_name, received_at, notes, created_at) VALUES (?1,?2,?3,?4,?5,?6,0,'registered',?7,0,0,'','',?8,?9)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, rma.id)
  bind_str(stmt, 3, rma.rma_no)
  bind_str(stmt, 4, parcel_no)
  bind_str(stmt, 5, carrier.trim().to_owned())
  bind_str(stmt, 6, tracking_no.trim().to_owned())
  bind_int(stmt, 7, if expected_qty <= 0 { 1 } else { expected_qty })
  bind_str(stmt, 8, notes)
  bind_str(stmt, 9, now)
  step_and_finalize(stmt)

  // Bump expected_parcel_count if more parcels are registered than originally expected
  if seq > rma.expected_parcel_count {
    let u = prepare_stmt(
      self.conn,
      "UPDATE rmas SET expected_parcel_count=?1, updated_at=?2 WHERE id=?3",
    )
    bind_int(u, 1, seq)
    bind_str(u, 2, now)
    bind_str(u, 3, rma.id)
    step_and_finalize(u)
  }

  self.write_audit(
    "rma",
    rma.id,
    "parcel_registered",
    actor.userid,
    actor.nickname,
    "",
    parcel_no,
    "登记包裹 \{carrier} \{tracking_no}",
  )

  {
    id,
    rma_id: rma.id,
    rma_no: rma.rma_no,
    parcel_no,
    carrier: carrier.trim().to_owned(),
    tracking_no: tracking_no.trim().to_owned(),
    is_unauthorized: false,
    staging_status: "registered",
    expected_qty: if expected_qty <= 0 { 1 } else { expected_qty },
    received_qty: 0,
    scanned_by: 0,
    scanned_by_name: "",
    received_at: "",
    notes,
    created_at: now,
  }
}

///|
/// Scan-receive a parcel at warehouse; automatically transitions parent RMA between
/// `partially_received` and `received`.
pub fn Store::receive_parcel(
  self : Store,
  parcel_id : String,
  received_qty : Int32,
  notes : String,
  actor : AuthUser,
) -> ParcelRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  self.begin_immediate()
  let mut updated : ParcelRecord? = None
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT id, rma_id, rma_no, parcel_no, carrier, tracking_no, is_unauthorized, staging_status, expected_qty, received_qty, scanned_by, scanned_by_name, received_at, notes, created_at FROM parcels WHERE id = ?1 OR tracking_no = ?1 OR parcel_no = ?1",
    )
    bind_str(stmt, 1, parcel_id)
    let found = stmt.step() catch { _ => false }
    let pcl : ParcelRecord? = if found {
      Some(read_parcel_row(stmt))
    } else {
      None
    }
    stmt.finalize() catch { _ => () }

    let p = match pcl {
      Some(x) => x
      None => raise @plugin_kit.NotFound("未找到对应退货包裹")
    }
    let r_qty = if received_qty > 0 { received_qty } else { p.expected_qty }
    let u_stmt = prepare_stmt(
      self.conn,
      "UPDATE parcels SET staging_status='received', received_qty=?1, scanned_by=?2, scanned_by_name=?3, received_at=?4, notes=CASE WHEN ?5<>'' THEN ?5 ELSE notes END WHERE id=?6",
    )
    bind_int(u_stmt, 1, r_qty)
    bind_int(u_stmt, 2, actor.userid)
    bind_str(u_stmt, 3, actor.nickname)
    bind_str(u_stmt, 4, now)
    bind_str(u_stmt, 5, notes)
    bind_str(u_stmt, 6, p.id)
    step_and_finalize(u_stmt)

    if p.rma_id != "" {
      match self.get_rma_by_id(p.rma_id) {
        Some(rma) => {
          let all_arrived = rma.received_parcel_count >= rma.expected_parcel_count
          let next_st = if rma.status == "awaiting_return" ||
            rma.status == "partially_received" ||
            rma.status == "pending_review" {
            if all_arrived { "received" } else { "partially_received" }
          } else {
            rma.status
          }
          let r_u = prepare_stmt(
            self.conn,
            "UPDATE rmas SET status=?1, updated_at=?2, version=version+1 WHERE id=?3",
          )
          bind_str(r_u, 1, next_st)
          bind_str(r_u, 2, now)
          bind_str(r_u, 3, rma.id)
          step_and_finalize(r_u)
          self.write_audit(
            "rma",
            rma.id,
            "parcel_received",
            actor.userid,
            actor.nickname,
            rma.status,
            next_st,
            "扫码收货包裹 \{p.parcel_no}（实收 \{r_qty} 件，已到 \{rma.received_parcel_count}/\{rma.expected_parcel_count} 包）",
          )
        }
        None => ()
      }
    }

    updated = Some({
      ..p,
      staging_status: "received",
      received_qty: r_qty,
      scanned_by: actor.userid,
      scanned_by_name: actor.nickname,
      received_at: now,
      notes: if notes != "" { notes } else { p.notes },
    })
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }
  match updated {
    Some(x) => x
    None => raise @plugin_kit.Internal("收货更新失败")
  }
}

///|
/// Create an unauthorized arrival staging ticket when warehouse receives an unknown parcel.
pub fn Store::create_unauthorized_parcel(
  self : Store,
  carrier : String,
  tracking_no : String,
  received_qty : Int32,
  notes : String,
  actor : AuthUser,
) -> ParcelRecord raise @plugin_kit.ApiFail {
  if tracking_no.trim().to_owned() == "" && notes.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("MISSING_INFO", "请填写运单号或来件描述")
  }
  let id = next_id("pcl")
  let parcel_no = "UNAUTH-\{@plugin_kit.now_ms() % 1000000L}"
  let now = @plugin_kit.now_iso()
  let qty = if received_qty <= 0 { 1 } else { received_qty }

  let stmt = prepare_stmt(
    self.conn,
    "INSERT INTO parcels (id, rma_id, rma_no, parcel_no, carrier, tracking_no, is_unauthorized, staging_status, expected_qty, received_qty, scanned_by, scanned_by_name, received_at, notes, created_at) VALUES (?1,'','',?2,?3,?4,1,'unmatched_staging',?5,?5,?6,?7,?8,?9,?8)",
  )
  bind_str(stmt, 1, id)
  bind_str(stmt, 2, parcel_no)
  bind_str(stmt, 3, carrier.trim().to_owned())
  bind_str(stmt, 4, tracking_no.trim().to_owned())
  bind_int(stmt, 5, qty)
  bind_int(stmt, 6, actor.userid)
  bind_str(stmt, 7, actor.nickname)
  bind_str(stmt, 8, now)
  bind_str(stmt, 9, notes)
  step_and_finalize(stmt)

  self.write_audit(
    "parcel",
    id,
    "unauthorized_staged",
    actor.userid,
    actor.nickname,
    "",
    "unmatched_staging",
    "未授权来件暂存 \{parcel_no}: \{notes}",
  )

  {
    id,
    rma_id: "",
    rma_no: "",
    parcel_no,
    carrier: carrier.trim().to_owned(),
    tracking_no: tracking_no.trim().to_owned(),
    is_unauthorized: true,
    staging_status: "unmatched_staging",
    expected_qty: qty,
    received_qty: qty,
    scanned_by: actor.userid,
    scanned_by_name: actor.nickname,
    received_at: now,
    notes,
    created_at: now,
  }
}

///|
/// Match an unauthorized staging parcel to an existing RMA.
pub fn Store::match_unauthorized_parcel(
  self : Store,
  parcel_id : String,
  rma_id : String,
  actor : AuthUser,
) -> ParcelRecord raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_by_id(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("目标售后单不存在")
  }
  let now = @plugin_kit.now_iso()
  let stmt = prepare_stmt(
    self.conn,
    "UPDATE parcels SET rma_id=?1, rma_no=?2, is_unauthorized=0, staging_status='matched' WHERE id=?3",
  )
  bind_str(stmt, 1, rma.id)
  bind_str(stmt, 2, rma.rma_no)
  bind_str(stmt, 3, parcel_id)
  step_and_finalize(stmt)
  self.write_audit(
    "rma",
    rma.id,
    "unauthorized_matched",
    actor.userid,
    actor.nickname,
    "unmatched_staging",
    "matched",
    "未授权暂存包裹 \{parcel_id} 已关联至 \{rma.rma_no}",
  )
  let list = self.list_parcels(rma_id=rma.id)
  for p in list {
    if p.id == parcel_id {
      return p
    }
  }
  raise @plugin_kit.NotFound("包裹不存在")
}

///|
// ==================== Warehouse Blind-Count Inspection & QC Adjudication ====================

fn read_inspection_row(stmt : @sqlite3.Statement) -> InspectionRecord {
  {
    id: col_str(stmt, 0),
    rma_id: col_str(stmt, 1),
    rma_no: col_str(stmt, 2),
    rma_line_id: col_str(stmt, 3),
    sku: col_str(stmt, 4),
    item_name: col_str(stmt, 5),
    parcel_id: col_str(stmt, 6),
    inspector_id: col_int(stmt, 7),
    inspector_name: col_str(stmt, 8),
    expected_qty: col_int(stmt, 9),
    actual_qty: col_int(stmt, 10),
    passed_qty: col_int(stmt, 11),
    missing_qty: col_int(stmt, 12),
    wrong_item_qty: col_int(stmt, 13),
    damaged_qty: col_int(stmt, 14),
    quarantine_bin: col_str(stmt, 15),
    condition_grade: col_str(stmt, 16),
    disposition: col_str(stmt, 17),
    reject_proof_note: col_str(stmt, 18),
    reject_proof_files: decode_str_array_json(col_str(stmt, 19)),
    qc_status: col_str(stmt, 20),
    qc_decision_note: col_str(stmt, 21),
    qc_by: col_int(stmt, 22),
    qc_by_name: col_str(stmt, 23),
    qc_at: col_str(stmt, 24),
    notes: col_str(stmt, 25),
    created_at: col_str(stmt, 26),
  }
}

///|
pub fn Store::list_inspections(
  self : Store,
  rma_id~ : String = "",
) -> Array[InspectionRecord] {
  let out : Array[InspectionRecord] = []
  let sql = if rma_id != "" {
    "SELECT id, rma_id, rma_no, rma_line_id, sku, item_name, parcel_id, inspector_id, inspector_name, expected_qty, actual_qty, passed_qty, missing_qty, wrong_item_qty, damaged_qty, quarantine_bin, condition_grade, disposition, reject_proof_note, reject_proof_files, qc_status, qc_decision_note, qc_by, qc_by_name, qc_at, notes, created_at FROM inspections WHERE rma_id = ?1 ORDER BY created_at DESC"
  } else {
    "SELECT id, rma_id, rma_no, rma_line_id, sku, item_name, parcel_id, inspector_id, inspector_name, expected_qty, actual_qty, passed_qty, missing_qty, wrong_item_qty, damaged_qty, quarantine_bin, condition_grade, disposition, reject_proof_note, reject_proof_files, qc_status, qc_decision_note, qc_by, qc_by_name, qc_at, notes, created_at FROM inspections ORDER BY created_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return out }
  if rma_id != "" {
    bind_str(stmt, 1, rma_id)
  }
  while (stmt.step() catch { _ => false }) {
    out.push(read_inspection_row(stmt))
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Record a warehouse blind-count inspection batch for an RMA line.
/// Supports partial batch inspection, missing/wrong/damaged quarantine,
/// disposition (restock/refurbish/scrap/reject_return with mandatory proof).
pub fn Store::record_inspection(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> InspectionRecord raise @plugin_kit.ApiFail {
  let rma_line_id = json_str(body, "rmaLineId", "").trim().to_owned()
  let parcel_id = json_str(body, "parcelId", "").trim().to_owned()
  let actual_qty = json_int(body, "actualQty", 0)
  let passed_qty = json_int(body, "passedQty", 0)
  let missing_qty = json_int(body, "missingQty", 0)
  let wrong_item_qty = json_int(body, "wrongItemQty", 0)
  let damaged_qty = json_int(body, "damagedQty", 0)
  let quarantine_bin = json_str(body, "quarantineBin", "").trim().to_owned()
  let condition_grade = json_str(body, "conditionGrade", "good")
  let disposition = json_str(body, "disposition", "restock")
  let reject_proof_note = json_str(body, "rejectProofNote", "").trim().to_owned()
  let reject_proof_files = json_str_array(body, "rejectProofFiles")
  let notes = json_str(body, "notes", "")

  if rma_line_id == "" {
    raise @plugin_kit.BadRequest("MISSING_RMA_LINE", "请指定验货明细行")
  }
  if actual_qty < 0 || passed_qty < 0 || missing_qty < 0 || wrong_item_qty < 0 || damaged_qty < 0 {
    raise @plugin_kit.BadRequest("INVALID_QTY", "验货数量不能为负数")
  }
  if passed_qty > actual_qty {
    raise @plugin_kit.BadRequest("INVALID_QTY", "验收通过数量不能大于实收数量")
  }
  if disposition == "reject_return" &&
    reject_proof_note == "" &&
    reject_proof_files.length() == 0 {
    raise @plugin_kit.BadRequest(
      "REJECT_PROOF_REQUIRED",
      "拒收退回必须填写证明说明或上传拒收照片凭证",
    )
  }

  let now = @plugin_kit.now_iso()
  let id = next_id("ins")
  let mut result_rec : InspectionRecord? = None

  self.begin_immediate()
  try {
    let line = match self.get_rma_line_by_id(rma_line_id) {
      Some(l) => l
      None => raise @plugin_kit.NotFound("售后明细行不存在")
    }
    let rma = match self.get_rma_by_id(line.rma_id) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("售后单不存在")
    }
    if rma.status == "rejected" || rma.status == "cancelled" || rma.status == "completed" {
      raise @plugin_kit.Conflict("INVALID_STATE", "当前售后单状态不可登记验货：\{rma.status}")
    }

    let remaining_uninspected = line.requested_qty - line.inspected_qty
    let batch_expected = {
      let req_exp = json_int(body, "expectedQty", 0)
      if req_exp > 0 { req_exp } else if remaining_uninspected > 0 { remaining_uninspected } else { line.requested_qty }
    }
    let batch_processed = actual_qty + missing_qty
    if line.inspected_qty + batch_processed > line.requested_qty &&
      actual_qty > remaining_uninspected {
      raise @plugin_kit.Conflict(
        "INSPECT_QTY_EXCEEDED",
        "累计验货数量超过申请数量（申请 \{line.requested_qty}，已验 \{line.inspected_qty}）",
      )
    }

    let has_discrepancy = missing_qty > 0 ||
      wrong_item_qty > 0 ||
      (actual_qty != batch_expected) ||
      disposition == "reject_return"
    let qc_status = if has_discrepancy { "pending_qc" } else { "normal" }

    let ins_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO inspections (id, rma_id, rma_no, rma_line_id, sku, item_name, parcel_id, inspector_id, inspector_name, expected_qty, actual_qty, passed_qty, missing_qty, wrong_item_qty, damaged_qty, quarantine_bin, condition_grade, disposition, reject_proof_note, reject_proof_files, qc_status, qc_decision_note, qc_by, qc_by_name, qc_at, notes, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,'',0,'','',?22,?23)",
    )
    bind_str(ins_stmt, 1, id)
    bind_str(ins_stmt, 2, rma.id)
    bind_str(ins_stmt, 3, rma.rma_no)
    bind_str(ins_stmt, 4, line.id)
    bind_str(ins_stmt, 5, line.sku)
    bind_str(ins_stmt, 6, line.item_name)
    bind_str(ins_stmt, 7, parcel_id)
    bind_int(ins_stmt, 8, actor.userid)
    bind_str(ins_stmt, 9, actor.nickname)
    bind_int(ins_stmt, 10, batch_expected)
    bind_int(ins_stmt, 11, actual_qty)
    bind_int(ins_stmt, 12, passed_qty)
    bind_int(ins_stmt, 13, missing_qty)
    bind_int(ins_stmt, 14, wrong_item_qty)
    bind_int(ins_stmt, 15, damaged_qty)
    bind_str(ins_stmt, 16, quarantine_bin)
    bind_str(ins_stmt, 17, condition_grade)
    bind_str(ins_stmt, 18, disposition)
    bind_str(ins_stmt, 19, reject_proof_note)
    bind_str(ins_stmt, 20, encode_str_array_json(reject_proof_files))
    bind_str(ins_stmt, 21, qc_status)
    bind_str(ins_stmt, 22, notes)
    bind_str(ins_stmt, 23, now)
    step_and_finalize(ins_stmt)

    // Update parcel staging_status if linked
    if parcel_id != "" {
      let p_u = prepare_stmt(
        self.conn,
        "UPDATE parcels SET staging_status='inspected', received_qty=CASE WHEN received_qty=0 THEN ?1 ELSE received_qty END, received_at=CASE WHEN received_at='' THEN ?2 ELSE received_at END WHERE id=?3",
      )
      bind_int(p_u, 1, actual_qty)
      bind_str(p_u, 2, now)
      bind_str(p_u, 3, parcel_id)
      step_and_finalize(p_u)
    }

    // Update rma_line accumulators
    let new_rec = line.received_qty + actual_qty
    let new_insp = line.inspected_qty +
      (if batch_processed > 0 { batch_processed } else { actual_qty })
    let new_pass = line.passed_qty + passed_qty
    let new_disc = line.discrepancy_qty + missing_qty + wrong_item_qty
    let next_line_status = if has_discrepancy {
      "disputed"
    } else if new_insp >= line.requested_qty {
      "inspected"
    } else {
      "received"
    }

    let rl_u = prepare_stmt(
      self.conn,
      "UPDATE rma_lines SET received_qty=?1, inspected_qty=?2, passed_qty=?3, discrepancy_qty=?4, disposition=?5, line_status=?6, updated_at=?7 WHERE id=?8",
    )
    bind_int(rl_u, 1, new_rec)
    bind_int(rl_u, 2, if new_insp > line.requested_qty { line.requested_qty } else { new_insp })
    bind_int(rl_u, 3, if new_pass > line.requested_qty { line.requested_qty } else { new_pass })
    bind_int(rl_u, 4, new_disc)
    bind_str(rl_u, 5, disposition)
    bind_str(rl_u, 6, next_line_status)
    bind_str(rl_u, 7, now)
    bind_str(rl_u, 8, line.id)
    step_and_finalize(rl_u)

    // Recompute parent RMA status from children & parcels
    let refreshed_rma = match self.get_rma_by_id(rma.id) {
      Some(r) => r
      None => rma
    }
    let all_lines = self.list_rma_lines(rma.id)
    let mut any_disputed = false
    let mut all_inspected = true
    let mut any_exchange = false
    for al in all_lines {
      if al.line_status == "disputed" {
        any_disputed = true
      }
      if al.inspected_qty < al.requested_qty {
        all_inspected = false
      }
      if al.remedy_type == "exchange" {
        any_exchange = true
      }
    }
    let all_parcels_arrived = refreshed_rma.received_parcel_count >=
      refreshed_rma.expected_parcel_count
    let next_rma_status = if any_disputed {
      "disputed"
    } else if !all_parcels_arrived {
      "partially_received"
    } else if !all_inspected {
      "inspecting"
    } else if any_exchange {
      "pending_replacement"
    } else {
      "pending_refund"
    }

    let r_u = prepare_stmt(
      self.conn,
      "UPDATE rmas SET status=?1, updated_at=?2, version=version+1 WHERE id=?3",
    )
    bind_str(r_u, 1, next_rma_status)
    bind_str(r_u, 2, now)
    bind_str(r_u, 3, rma.id)
    step_and_finalize(r_u)

    self.write_audit(
      "rma",
      rma.id,
      "inspected",
      actor.userid,
      actor.nickname,
      rma.status,
      next_rma_status,
      "盲录验货 \{line.sku}：应收 \{batch_expected} / 实收 \{actual_qty} / 通过 \{passed_qty} / 缺件 \{missing_qty} / 错件 \{wrong_item_qty}，去向 \{disposition}",
    )

    result_rec = Some({
      id,
      rma_id: rma.id,
      rma_no: rma.rma_no,
      rma_line_id: line.id,
      sku: line.sku,
      item_name: line.item_name,
      parcel_id,
      inspector_id: actor.userid,
      inspector_name: actor.nickname,
      expected_qty: batch_expected,
      actual_qty,
      passed_qty,
      missing_qty,
      wrong_item_qty,
      damaged_qty,
      quarantine_bin,
      condition_grade,
      disposition,
      reject_proof_note,
      reject_proof_files,
      qc_status,
      qc_decision_note: "",
      qc_by: 0,
      qc_by_name: "",
      qc_at: "",
      notes,
      created_at: now,
    })
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }
  match result_rec {
    Some(r) => r
    None => raise @plugin_kit.Internal("保存验货记录失败")
  }
}

///|
/// QC adjudicates a disputed/discrepancy inspection (override passed_qty & disposition).
pub fn Store::adjudicate_inspection(
  self : Store,
  inspection_id : String,
  approved_passed_qty : Int32,
  disposition : String,
  decision_note : String,
  actor : AuthUser,
) -> InspectionRecord raise @plugin_kit.ApiFail {
  if decision_note.trim().to_owned() == "" {
    raise @plugin_kit.BadRequest("MISSING_NOTE", "质控裁决必须填写裁决说明")
  }
  let now = @plugin_kit.now_iso()
  self.begin_immediate()
  let mut updated : InspectionRecord? = None
  try {
    let stmt = prepare_stmt(
      self.conn,
      "SELECT id, rma_id, rma_no, rma_line_id, sku, item_name, parcel_id, inspector_id, inspector_name, expected_qty, actual_qty, passed_qty, missing_qty, wrong_item_qty, damaged_qty, quarantine_bin, condition_grade, disposition, reject_proof_note, reject_proof_files, qc_status, qc_decision_note, qc_by, qc_by_name, qc_at, notes, created_at FROM inspections WHERE id = ?1",
    )
    bind_str(stmt, 1, inspection_id)
    let found = stmt.step() catch { _ => false }
    let orig = if found { Some(read_inspection_row(stmt)) } else { None }
    stmt.finalize() catch { _ => () }

    let ins = match orig {
      Some(x) => x
      None => raise @plugin_kit.NotFound("验货记录不存在")
    }
    let final_disp = if disposition.trim().to_owned() != "" {
      disposition.trim().to_owned()
    } else {
      ins.disposition
    }
    let final_passed = if approved_passed_qty < 0 { 0 } else { approved_passed_qty }

    let u1 = prepare_stmt(
      self.conn,
      "UPDATE inspections SET passed_qty=?1, disposition=?2, qc_status='adjudicated', qc_decision_note=?3, qc_by=?4, qc_by_name=?5, qc_at=?6 WHERE id=?7",
    )
    bind_int(u1, 1, final_passed)
    bind_str(u1, 2, final_disp)
    bind_str(u1, 3, decision_note.trim().to_owned())
    bind_int(u1, 4, actor.userid)
    bind_str(u1, 5, actor.nickname)
    bind_str(u1, 6, now)
    bind_str(u1, 7, ins.id)
    step_and_finalize(u1)

    // Sync line passed_qty and clear disputed status
    let rl_u = prepare_stmt(
      self.conn,
      "UPDATE rma_lines SET passed_qty=?1, disposition=?2, line_status=CASE WHEN ?2='reject_return' AND ?1=0 THEN 'rejected' ELSE 'inspected' END, updated_at=?3 WHERE id=?4",
    )
    bind_int(rl_u, 1, final_passed)
    bind_str(rl_u, 2, final_disp)
    bind_str(rl_u, 3, now)
    bind_str(rl_u, 4, ins.rma_line_id)
    step_and_finalize(rl_u)

    // Update parent RMA status if no more disputed lines
    let line_opt = self.get_rma_line_by_id(ins.rma_line_id)
    let next_rma_st = match line_opt {
      Some(l) =>
        if final_disp == "reject_return" && final_passed == 0 {
          "rejected"
        } else if l.remedy_type == "exchange" {
          "pending_replacement"
        } else {
          "pending_refund"
        }
      None => "pending_refund"
    }
    let r_u = prepare_stmt(
      self.conn,
      "UPDATE rmas SET status=?1, updated_at=?2, version=version+1 WHERE id=?3",
    )
    bind_str(r_u, 1, next_rma_st)
    bind_str(r_u, 2, now)
    bind_str(r_u, 3, ins.rma_id)
    step_and_finalize(r_u)

    self.write_audit(
      "rma",
      ins.rma_id,
      "qc_adjudicated",
      actor.userid,
      actor.nickname,
      "disputed",
      next_rma_st,
      "质控裁决：核准通过 \{final_passed} 件，去向 \{final_disp}；\{decision_note}",
    )

    updated = Some({
      ..ins,
      passed_qty: final_passed,
      disposition: final_disp,
      qc_status: "adjudicated",
      qc_decision_note: decision_note.trim().to_owned(),
      qc_by: actor.userid,
      qc_by_name: actor.nickname,
      qc_at: now,
    })
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }
  match updated {
    Some(x) => x
    None => raise @plugin_kit.Internal("裁决更新失败")
  }
}

///|
// ==================== Refund Preview, Multi-Parcel Gate & Refund Receipt Dedup ====================

///|
/// Preview exact refundable cents for an RMA, clearly distinguishing:
/// - `can_full_refund`: false if expected parcels haven't all arrived OR any line is uninspected!
/// - `inspected_eligible_cap_cents`: exact integer-cent cap strictly for inspected & passed qty!
/// - `shipping_refund_cap_cents`: independently capped by shipping_paid - shipping_refunded & policy max.
pub fn Store::preview_refund(
  self : Store,
  rma_id : String,
  scope~ : String = "inspected_only",
  include_shipping~ : Bool = false,
) -> RefundPreviewResult raise @plugin_kit.ApiFail {
  let rma = match self.get_rma_by_id(rma_id) {
    Some(r) => r
    None => raise @plugin_kit.NotFound("售后单不存在")
  }
  let ord = match self.get_order_by_id(rma.order_id) {
    Some(o) => o
    None => raise @plugin_kit.NotFound("原订单不存在")
  }
  let rma_lines = self.list_rma_lines(rma.id)
  let policies = self.list_policies()

  let parcels = self.list_parcels(rma_id=rma.id)
  let total_parcels = if parcels.length() > rma.expected_parcel_count {
    parcels.length()
  } else {
    rma.expected_parcel_count
  }
  let mut unreceived_parcels : Int32 = 0
  let mut uninspected_parcels : Int32 = 0
  for p in parcels {
    if p.staging_status == "registered" {
      unreceived_parcels = unreceived_parcels + 1
    } else if p.staging_status == "received" {
      uninspected_parcels = uninspected_parcels + 1
    }
  }

  let mut can_full = true
  let mut block_reason = ""
  if rma.received_parcel_count < total_parcels || unreceived_parcels > 0 {
    can_full = false
    block_reason = "多包裹尚未全部到仓（已收 \{rma.received_parcel_count}/\{total_parcels} 包），禁止整单退款，仅支持按已验实收行部分退款"
  } else if uninspected_parcels > 0 {
    can_full = false
    block_reason = "尚有 \{uninspected_parcels} 个已收包裹未完成验货，禁止整单退款"
  }

  let preview_lines : Array[RefundPreviewLine] = []
  let mut item_sum : Int64 = 0L
  let mut already_ref_sum : Int64 = 0L
  let mut order_rem_net : Int64 = 0L
  let mut policy_ship_cap : Int64 = 0L

  for rl in rma_lines {
    if rl.line_status == "rejected" || rl.line_status == "cancelled" {
      continue
    }
    let ol = self.get_order_line_by_id(rl.order_line_id)
    match ol {
      Some(o_line) => {
        order_rem_net = order_rem_net + o_line.remaining_refund_cap_cents
        let pol = match_return_policy(
          policies, ord.channel, o_line.sku, o_line.category,
        )
        let sc = match pol {
          Some(p) =>
            compute_shipping_refund_cap(
              ord.shipping_paid_cents,
              ord.shipping_refunded_cents,
              p.max_shipping_refund_cents,
              p.shipping_payer,
              rma.reason_code,
            )
          None => 0L
        }
        if sc > policy_ship_cap {
          policy_ship_cap = sc
        }
      }
      None => ()
    }

    if rl.inspected_qty < rl.requested_qty {
      can_full = false
      if block_reason == "" {
        block_reason = "存在未全部验货的明细行（\{rl.sku} 已验 \{rl.inspected_qty}/\{rl.requested_qty}），禁止整单退款"
      }
    }

    // Proportional cap for passed_qty out of allocated_refund_cap_cents using integer-cent floor!
    let inspected_cap = compute_line_refund_cap_cents(
      rl.allocated_refund_cap_cents,
      rl.requested_qty,
      0,
      rl.passed_qty,
    )
    let mut blocked_line_reason = ""
    let mut refundable_now : Int64 = 0L

    if rl.remedy_locked_mode == "exchange" {
      blocked_line_reason = "该行已发换货单，严禁重复退款（防双赔）"
    } else if rl.remedy_type == "exchange" {
      blocked_line_reason = "当前为换货行，如需退款请先执行「缺货转退款」"
    } else if rl.line_status == "disputed" {
      blocked_line_reason = "存在仓检差异待质控裁决"
    } else {
      let target_cap = if scope == "full" && can_full {
        rl.allocated_refund_cap_cents
      } else {
        inspected_cap
      }
      let rem_for_line = target_cap - rl.refunded_cents
      let order_line_cap = match ol {
        Some(o_line) => o_line.remaining_refund_cap_cents
        None => rem_for_line
      }
      let capped = if rem_for_line > order_line_cap {
        order_line_cap
      } else {
        rem_for_line
      }
      refundable_now = if capped > 0L { capped } else { 0L }
    }

    item_sum = item_sum + refundable_now
    already_ref_sum = already_ref_sum + rl.refunded_cents

    preview_lines.push({
      rma_line_id: rl.id,
      order_line_id: rl.order_line_id,
      sku: rl.sku,
      item_name: rl.item_name,
      requested_qty: rl.requested_qty,
      inspected_qty: rl.inspected_qty,
      passed_qty: rl.passed_qty,
      remedy_type: rl.remedy_type,
      remedy_locked_mode: rl.remedy_locked_mode,
      allocated_cap_cents: rl.allocated_refund_cap_cents,
      inspected_eligible_cap_cents: inspected_cap,
      already_refunded_cents: rl.refunded_cents,
      refundable_now_cents: refundable_now,
      blocked_reason: blocked_line_reason,
    })
  }

  let ship_refund = if include_shipping { policy_ship_cap } else { 0L }

  {
    rma_id: rma.id,
    rma_no: rma.rma_no,
    order_no: rma.order_no,
    scope,
    can_full_refund: can_full,
    full_refund_block_reason: block_reason,
    expected_parcel_count: total_parcels,
    received_parcel_count: rma.received_parcel_count,
    item_refund_cents: item_sum,
    shipping_refund_cap_cents: policy_ship_cap,
    shipping_refund_cents: ship_refund,
    total_refund_cents: item_sum + ship_refund,
    already_refunded_cents: already_ref_sum,
    order_remaining_net_cents: order_rem_net,
    lines: preview_lines,
  }
}

///|
/// Record a manual refund receipt in a strict atomic transaction:
/// 1. Enforces UNIQUE `receipt_no` -> returns 409 (`DUPLICATE_REFUND_RECEIPT`) on duplicate!
/// 2. Blocks `scope == "full"` if not all parcels received & inspected -> returns 409 (`PARCEL_INCOMPLETE`)!
/// 3. Blocks refund on any line locked to `exchange` or still `remedy_type == "exchange"` -> returns 409 (`DOUBLE_REMEDY_FORBIDDEN`)!
/// 4. Enforces `item_amount_cents <= inspected_eligible_cap - already_refunded` AND `<= order_line.net_paid_cents - order_line.refunded_cents`!
/// 5. Enforces `shipping_amount_cents <= shipping_paid - shipping_refunded`!
/// 6. Locks `remedy_locked_mode = 'refund'` on paid lines so replacement can NEVER be issued afterward!
pub fn Store::record_refund_receipt(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> RefundReceiptRecord raise @plugin_kit.ApiFail {
  let rma_id = json_str(body, "rmaId", "").trim().to_owned()
  let rma_line_id = json_str(body, "rmaLineId", "").trim().to_owned()
  let receipt_no = json_str(body, "receiptNo", "").trim().to_owned()
  let scope = json_str(body, "scope", "inspected_only").trim().to_owned()
  let channel = json_str(body, "channel", "original_payment")
  let item_amount_cents = json_i64(body, "itemAmountCents", 0L)
  let shipping_amount_cents = json_i64(body, "shippingAmountCents", 0L)
  let paid_at = {
    let p = json_str(body, "paidAt", "").trim().to_owned()
    if p == "" {
      @plugin_kit.format_date_utc(@plugin_kit.now_ms())
    } else {
      p
    }
  }
  let note = json_str(body, "note", "")

  if rma_id == "" {
    raise @plugin_kit.BadRequest("MISSING_RMA", "请指定售后单")
  }
  if receipt_no == "" {
    raise @plugin_kit.BadRequest("MISSING_RECEIPT_NO", "人工退款回执号不能为空")
  }
  if item_amount_cents < 0L || shipping_amount_cents < 0L ||
    item_amount_cents + shipping_amount_cents <= 0L {
    raise @plugin_kit.BadRequest("INVALID_AMOUNT", "退款金额必须大于 0")
  }

  let now = @plugin_kit.now_iso()
  let rec_id = next_id("ref")
  let mut created : RefundReceiptRecord? = None

  self.begin_immediate()
  try {
    // 1. Strict receipt_no deduplication check
    let dup = prepare_stmt(
      self.conn,
      "SELECT id FROM refund_refs WHERE UPPER(receipt_no) = UPPER(?1)",
    )
    bind_str(dup, 1, receipt_no)
    let exists = dup.step() catch { _ => false }
    dup.finalize() catch { _ => () }
    if exists {
      raise @plugin_kit.Conflict(
        "DUPLICATE_REFUND_RECEIPT",
        "退款回执号「\{receipt_no}」已登记，同回执号只认一次，严禁重复入账",
      )
    }

    let rma = match self.get_rma_by_id(rma_id) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("售后单不存在")
    }
    let ord = match self.get_order_by_id(rma.order_id) {
      Some(o) => o
      None => raise @plugin_kit.NotFound("原订单不存在")
    }
    let preview = self.preview_refund(
      rma.id,
      scope=scope,
      include_shipping=shipping_amount_cents > 0L,
    )

    // 2. Multi-parcel & inspection gate for full refund
    if scope == "full" && !preview.can_full_refund {
      raise @plugin_kit.Conflict(
        "PARCEL_INCOMPLETE",
        preview.full_refund_block_reason,
      )
    }

    // 3. Validate shipping refund cap independently
    let max_ship_rem = ord.shipping_paid_cents - ord.shipping_refunded_cents
    if shipping_amount_cents > max_ship_rem {
      raise @plugin_kit.Conflict(
        "SHIPPING_CAP_EXCEEDED",
        "退运费金额(\{format_cents_str(shipping_amount_cents)})超出原订单剩余可退运费(\{format_cents_str(max_ship_rem)})",
      )
    }

    // 4. Target line(s) validation & allocation
    let rma_lines = self.list_rma_lines(rma.id)
    let target_lines : Array[RefundPreviewLine] = []
    if rma_line_id != "" {
      let mut found_pl : RefundPreviewLine? = None
      for pl in preview.lines {
        if pl.rma_line_id == rma_line_id {
          found_pl = Some(pl)
          break
        }
      }
      match found_pl {
        Some(pl) => {
          if pl.remedy_locked_mode == "exchange" || pl.remedy_type == "exchange" {
            raise @plugin_kit.Conflict(
              "DOUBLE_REMEDY_FORBIDDEN",
              "该明细行已绑定换货处置，严禁同时换发与退款双赔",
            )
          }
          if pl.blocked_reason != "" {
            raise @plugin_kit.Conflict("LINE_BLOCKED", pl.blocked_reason)
          }
          if item_amount_cents > pl.refundable_now_cents {
            raise @plugin_kit.Conflict(
              "REFUND_CAP_EXCEEDED",
              "退款金额 ¥\{format_cents_str(item_amount_cents)} 超出当前已验可退净额上限 ¥\{format_cents_str(pl.refundable_now_cents)}",
            )
          }
          target_lines.push(pl)
        }
        None => raise @plugin_kit.NotFound("指定的售后明细行不存在")
      }
    } else {
      // Multi-line batch refund: ensure no exchange-locked lines are bypassed and total <= preview.item_refund_cents
      let mut eligible_sum : Int64 = 0L
      let mut has_exchange_only = true
      for pl in preview.lines {
        if pl.remedy_type == "refund" && pl.remedy_locked_mode != "exchange" {
          has_exchange_only = false
          if pl.refundable_now_cents > 0L {
            eligible_sum = eligible_sum + pl.refundable_now_cents
            target_lines.push(pl)
          }
        }
      }
      if has_exchange_only && item_amount_cents > 0L {
        raise @plugin_kit.Conflict(
          "DOUBLE_REMEDY_FORBIDDEN",
          "当前售后单明细均为换货处置，严禁直接退款（缺货请先转退款）",
        )
      }
      if item_amount_cents > eligible_sum {
        if !preview.can_full_refund {
          raise @plugin_kit.Conflict(
            "PARCEL_INCOMPLETE",
            "当前仅支持按已验实收行部分退款（上限 ¥\{format_cents_str(eligible_sum)}），请求金额 ¥\{format_cents_str(item_amount_cents)} 超限：\{preview.full_refund_block_reason}",
          )
        }
        raise @plugin_kit.Conflict(
          "REFUND_CAP_EXCEEDED",
          "累计退款金额 ¥\{format_cents_str(item_amount_cents)} 超出原订单可退净额上限 ¥\{format_cents_str(eligible_sum)}",
        )
      }
    }

    // 5. Distribute item_amount_cents across target_lines & lock remedy_locked_mode = 'refund'
    let mut remaining_to_apply = item_amount_cents
    let mut primary_line_id = rma_line_id
    for pl in target_lines {
      if remaining_to_apply <= 0L {
        break
      }
      if primary_line_id == "" {
        primary_line_id = pl.rma_line_id
      }
      let apply_amt = if remaining_to_apply > pl.refundable_now_cents {
        pl.refundable_now_cents
      } else {
        remaining_to_apply
      }
      if apply_amt <= 0L {
        continue
      }
      remaining_to_apply = remaining_to_apply - apply_amt
      let new_ref = pl.already_refunded_cents + apply_amt
      let fully_settled_line = new_ref >= pl.allocated_cap_cents &&
        pl.inspected_qty >= pl.requested_qty

      let ul = prepare_stmt(
        self.conn,
        "UPDATE rma_lines SET refunded_cents=?1, remedy_locked_mode='refund', line_status=CASE WHEN ?2=1 THEN 'settled' ELSE line_status END, updated_at=?3 WHERE id=?4",
      )
      bind_i64(ul, 1, new_ref)
      bind_bool(ul, 2, fully_settled_line)
      bind_str(ul, 3, now)
      bind_str(ul, 4, pl.rma_line_id)
      step_and_finalize(ul)
    }

    // 6. Update order shipping_refunded_cents
    if shipping_amount_cents > 0L {
      let us = prepare_stmt(
        self.conn,
        "UPDATE orders SET shipping_refunded_cents = shipping_refunded_cents + ?1 WHERE id = ?2",
      )
      bind_i64(us, 1, shipping_amount_cents)
      bind_str(us, 2, ord.id)
      step_and_finalize(us)
    }

    // 7. Insert remedy + refund_refs record
    let rem_id = next_id("rem")
    if primary_line_id != "" {
      let r_stmt = prepare_stmt(
        self.conn,
        "INSERT INTO remedies (id, rma_id, rma_line_id, remedy_kind, status, qty, item_refund_cents, shipping_refund_cents, exchange_diff_cents, total_refund_cents, conversion_reason, replacement_sku, replacement_variant, created_by, created_at, updated_at) VALUES (?1,?2,?3,'refund','executed',1,?4,?5,0,?6,'','','',?7,?8,?8)",
      )
      bind_str(r_stmt, 1, rem_id)
      bind_str(r_stmt, 2, rma.id)
      bind_str(r_stmt, 3, primary_line_id)
      bind_i64(r_stmt, 4, item_amount_cents)
      bind_i64(r_stmt, 5, shipping_amount_cents)
      bind_i64(r_stmt, 6, item_amount_cents + shipping_amount_cents)
      bind_int(r_stmt, 7, actor.userid)
      bind_str(r_stmt, 8, now)
      step_and_finalize(r_stmt)
    }

    let ref_stmt = prepare_stmt(
      self.conn,
      "INSERT INTO refund_refs (id, rma_id, rma_no, rma_line_id, remedy_id, receipt_no, channel, item_amount_cents, shipping_amount_cents, total_amount_cents, currency, paid_at, operator_id, operator_name, note, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)",
    )
    bind_str(ref_stmt, 1, rec_id)
    bind_str(ref_stmt, 2, rma.id)
    bind_str(ref_stmt, 3, rma.rma_no)
    bind_str(ref_stmt, 4, primary_line_id)
    bind_str(ref_stmt, 5, if primary_line_id != "" { rem_id } else { "" })
    bind_str(ref_stmt, 6, receipt_no)
    bind_str(ref_stmt, 7, channel)
    bind_i64(ref_stmt, 8, item_amount_cents)
    bind_i64(ref_stmt, 9, shipping_amount_cents)
    bind_i64(ref_stmt, 10, item_amount_cents + shipping_amount_cents)
    bind_str(ref_stmt, 11, ord.currency)
    bind_str(ref_stmt, 12, paid_at)
    bind_int(ref_stmt, 13, actor.userid)
    bind_str(ref_stmt, 14, actor.nickname)
    bind_str(ref_stmt, 15, note)
    bind_str(ref_stmt, 16, now)
    step_and_finalize(ref_stmt)

    // 8. Derive next parent RMA status (only complete if ALL parcels arrived & ALL lines settled!)
    let refreshed_lines = self.list_rma_lines(rma.id)
    let mut all_settled = refreshed_lines.length() > 0 && preview.can_full_refund
    for rl in refreshed_lines {
      if rl.line_status != "settled" &&
        rl.line_status != "rejected" &&
        rl.line_status != "cancelled" {
        all_settled = false
        break
      }
    }
    let next_st = if all_settled { "completed" } else { rma.status }
    let ur = prepare_stmt(
      self.conn,
      "UPDATE rmas SET status=?1, updated_at=?2, version=version+1 WHERE id=?3",
    )
    bind_str(ur, 1, next_st)
    bind_str(ur, 2, now)
    bind_str(ur, 3, rma.id)
    step_and_finalize(ur)

    let _ = rma_lines
    self.write_audit(
      "rma",
      rma.id,
      "refund_recorded",
      actor.userid,
      actor.nickname,
      rma.status,
      next_st,
      "登记人工退款回执 \{receipt_no}：商品 ¥\{format_cents_str(item_amount_cents)} + 运费 ¥\{format_cents_str(shipping_amount_cents)}",
    )

    created = Some({
      id: rec_id,
      rma_id: rma.id,
      rma_no: rma.rma_no,
      rma_line_id: primary_line_id,
      remedy_id: if primary_line_id != "" { rem_id } else { "" },
      receipt_no,
      channel,
      item_amount_cents,
      shipping_amount_cents,
      total_amount_cents: item_amount_cents + shipping_amount_cents,
      currency: ord.currency,
      paid_at,
      operator_id: actor.userid,
      operator_name: actor.nickname,
      note,
      created_at: now,
    })
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }

  match created {
    Some(r) => r
    None => raise @plugin_kit.Internal("登记退款回执失败")
  }
}

///|
pub fn Store::list_refund_receipts(
  self : Store,
  rma_id~ : String = "",
) -> Array[RefundReceiptRecord] {
  let out : Array[RefundReceiptRecord] = []
  let sql = if rma_id != "" {
    "SELECT id, rma_id, rma_no, rma_line_id, remedy_id, receipt_no, channel, item_amount_cents, shipping_amount_cents, total_amount_cents, currency, paid_at, operator_id, operator_name, note, created_at FROM refund_refs WHERE rma_id = ?1 ORDER BY created_at DESC"
  } else {
    "SELECT id, rma_id, rma_no, rma_line_id, remedy_id, receipt_no, channel, item_amount_cents, shipping_amount_cents, total_amount_cents, currency, paid_at, operator_id, operator_name, note, created_at FROM refund_refs ORDER BY created_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return out }
  if rma_id != "" {
    bind_str(stmt, 1, rma_id)
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      rma_id: col_str(stmt, 1),
      rma_no: col_str(stmt, 2),
      rma_line_id: col_str(stmt, 3),
      remedy_id: col_str(stmt, 4),
      receipt_no: col_str(stmt, 5),
      channel: col_str(stmt, 6),
      item_amount_cents: col_i64(stmt, 7),
      shipping_amount_cents: col_i64(stmt, 8),
      total_amount_cents: col_i64(stmt, 9),
      currency: col_str(stmt, 10),
      paid_at: col_str(stmt, 11),
      operator_id: col_int(stmt, 12),
      operator_name: col_str(stmt, 13),
      note: col_str(stmt, 14),
      created_at: col_str(stmt, 15),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
// ==================== Exchange Out-of-Stock Conversion & Replacement Shipments ====================

///|
/// Convert an unshipped exchange RMA line to refund (e.g., replacement SKU out of stock).
/// STRICTLY FORBIDS double compensation:
/// - Rejects if replacement has already shipped/delivered (`remedy_locked_mode == 'exchange'`).
/// - Cancels any pending unshipped replacement shipments (`out_of_stock_cancelled`).
/// - Marks exchange remedy as `converted_to_refund`, switches `rma_line.remedy_type = 'refund'`
///   and sets `remedy_locked_mode = 'refund'` so a replacement can NEVER be created/shipped afterward!
pub fn Store::convert_exchange_to_refund(
  self : Store,
  rma_line_id : String,
  reason : String,
  actor : AuthUser,
) -> (RmaLineRecord, RemedyRecord) raise @plugin_kit.ApiFail {
  let clean_reason = reason.trim().to_owned()
  if clean_reason == "" {
    raise @plugin_kit.BadRequest("MISSING_REASON", "换货转退款必须填写原因（如换新规格缺货）")
  }
  let now = @plugin_kit.now_iso()
  let mut out_line : RmaLineRecord? = None
  let mut out_remedy : RemedyRecord? = None

  self.begin_immediate()
  try {
    let line = match self.get_rma_line_by_id(rma_line_id) {
      Some(l) => l
      None => raise @plugin_kit.NotFound("售后明细行不存在")
    }
    if line.remedy_locked_mode == "exchange" {
      raise @plugin_kit.Conflict(
        "DOUBLE_REMEDY_FORBIDDEN",
        "该换货行已完成发运，严禁转为退款造成双赔",
      )
    }
    if line.remedy_type != "exchange" {
      raise @plugin_kit.Conflict("NOT_EXCHANGE_LINE", "该明细行当前已是退款方案，无需重复转换")
    }

    // Check if any replacement shipment already shipped/delivered
    let chk = prepare_stmt(
      self.conn,
      "SELECT COUNT(*) FROM replacement_shipments WHERE rma_line_id = ?1 AND status IN ('shipped','delivered')",
    )
    bind_str(chk, 1, line.id)
    let shipped_cnt = if (chk.step() catch { _ => false }) {
      col_int(chk, 0)
    } else {
      0
    }
    chk.finalize() catch { _ => () }
    if shipped_cnt > 0 {
      raise @plugin_kit.Conflict(
        "DOUBLE_REMEDY_FORBIDDEN",
        "该行存在已发运换新包裹，严禁转退款双赔",
      )
    }

    // Cancel pending unshipped replacement shipments
    let cancel_rep = prepare_stmt(
      self.conn,
      "UPDATE replacement_shipments SET status='out_of_stock_cancelled', note=?1 WHERE rma_line_id=?2 AND status='pending_ship'",
    )
    bind_str(cancel_rep, 1, "缺货转退款自动取消：\{clean_reason}")
    bind_str(cancel_rep, 2, line.id)
    step_and_finalize(cancel_rep)

    // Mark prior exchange remedies as converted_to_refund
    let conv_rem = prepare_stmt(
      self.conn,
      "UPDATE remedies SET status='converted_to_refund', conversion_reason=?1, updated_at=?2 WHERE rma_line_id=?3 AND remedy_kind='exchange' AND status='planned'",
    )
    bind_str(conv_rem, 1, clean_reason)
    bind_str(conv_rem, 2, now)
    bind_str(conv_rem, 3, line.id)
    step_and_finalize(conv_rem)

    // Switch line to refund and lock mode = 'refund' (prevents any future exchange shipment!)
    let upd_line = prepare_stmt(
      self.conn,
      "UPDATE rma_lines SET remedy_type='refund', remedy_locked_mode='refund', updated_at=?1 WHERE id=?2",
    )
    bind_str(upd_line, 1, now)
    bind_str(upd_line, 2, line.id)
    step_and_finalize(upd_line)

    // Create the single planned refund remedy
    let rem_id = next_id("rem")
    let ref_cap = compute_line_refund_cap_cents(
      line.allocated_refund_cap_cents,
      line.requested_qty,
      0,
      if line.passed_qty > 0 { line.passed_qty } else { line.requested_qty },
    )
    let ins_rem = prepare_stmt(
      self.conn,
      "INSERT INTO remedies (id, rma_id, rma_line_id, remedy_kind, status, qty, item_refund_cents, shipping_refund_cents, exchange_diff_cents, total_refund_cents, conversion_reason, replacement_sku, replacement_variant, created_by, created_at, updated_at) VALUES (?1,?2,?3,'refund','planned',?4,?5,0,0,?5,?6,'','',?7,?8,?8)",
    )
    bind_str(ins_rem, 1, rem_id)
    bind_str(ins_rem, 2, line.rma_id)
    bind_str(ins_rem, 3, line.id)
    bind_int(ins_rem, 4, if line.passed_qty > 0 { line.passed_qty } else { line.requested_qty })
    bind_i64(ins_rem, 5, ref_cap)
    bind_str(ins_rem, 6, clean_reason)
    bind_int(ins_rem, 7, actor.userid)
    bind_str(ins_rem, 8, now)
    step_and_finalize(ins_rem)

    // Update parent RMA status from pending_replacement -> pending_refund
    let upd_rma = prepare_stmt(
      self.conn,
      "UPDATE rmas SET status=CASE WHEN status='pending_replacement' THEN 'pending_refund' ELSE status END, request_type='return_refund', updated_at=?1, version=version+1 WHERE id=?2",
    )
    bind_str(upd_rma, 1, now)
    bind_str(upd_rma, 2, line.rma_id)
    step_and_finalize(upd_rma)

    self.write_audit(
      "rma",
      line.rma_id,
      "exchange_converted_to_refund",
      actor.userid,
      actor.nickname,
      "exchange",
      "refund",
      "换货缺货转退款（锁定唯一退款处置，禁止换发）：\{clean_reason}",
    )

    out_line = self.get_rma_line_by_id(line.id)
    out_remedy = Some({
      id: rem_id,
      rma_id: line.rma_id,
      rma_line_id: line.id,
      remedy_kind: "refund",
      status: "planned",
      qty: if line.passed_qty > 0 { line.passed_qty } else { line.requested_qty },
      item_refund_cents: ref_cap,
      shipping_refund_cents: 0L,
      exchange_diff_cents: 0L,
      total_refund_cents: ref_cap,
      conversion_reason: clean_reason,
      replacement_sku: "",
      replacement_variant: "",
      created_by: actor.userid,
      created_at: now,
      updated_at: now,
    })
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }

  match (out_line, out_remedy) {
    (Some(l), Some(r)) => (l, r)
    _ => raise @plugin_kit.Internal("换货转退款更新失败")
  }
}

///|
pub fn Store::list_replacements(
  self : Store,
  rma_id~ : String = "",
) -> Array[ReplacementShipmentRecord] {
  let out : Array[ReplacementShipmentRecord] = []
  let sql = if rma_id != "" {
    "SELECT id, rma_id, rma_no, rma_line_id, remedy_id, replacement_sku, replacement_variant, qty, carrier, tracking_no, delivery_ref, status, shipped_at, delivered_at, operator_id, operator_name, note, created_at FROM replacement_shipments WHERE rma_id = ?1 ORDER BY created_at DESC"
  } else {
    "SELECT id, rma_id, rma_no, rma_line_id, remedy_id, replacement_sku, replacement_variant, qty, carrier, tracking_no, delivery_ref, status, shipped_at, delivered_at, operator_id, operator_name, note, created_at FROM replacement_shipments ORDER BY created_at DESC"
  }
  let stmt = prepare_stmt(self.conn, sql) catch { _ => return out }
  if rma_id != "" {
    bind_str(stmt, 1, rma_id)
  }
  while (stmt.step() catch { _ => false }) {
    out.push({
      id: col_str(stmt, 0),
      rma_id: col_str(stmt, 1),
      rma_no: col_str(stmt, 2),
      rma_line_id: col_str(stmt, 3),
      remedy_id: col_str(stmt, 4),
      replacement_sku: col_str(stmt, 5),
      replacement_variant: col_str(stmt, 6),
      qty: col_int(stmt, 7),
      carrier: col_str(stmt, 8),
      tracking_no: col_str(stmt, 9),
      delivery_ref: col_str(stmt, 10),
      status: col_str(stmt, 11),
      shipped_at: col_str(stmt, 12),
      delivered_at: col_str(stmt, 13),
      operator_id: col_int(stmt, 14),
      operator_name: col_str(stmt, 15),
      note: col_str(stmt, 16),
      created_at: col_str(stmt, 17),
    })
  }
  stmt.finalize() catch { _ => () }
  out
}

///|
/// Ship a replacement for an exchange RMA line.
/// STRICTLY FORBIDS double compensation: rejects if line is locked to `refund`, has refunded_cents > 0,
/// or was converted to refund! Also locks `remedy_locked_mode = 'exchange'` on shipment.
pub fn Store::ship_replacement(
  self : Store,
  body : Map[String, Json],
  actor : AuthUser,
) -> ReplacementShipmentRecord raise @plugin_kit.ApiFail {
  let rma_line_id = json_str(body, "rmaLineId", "").trim().to_owned()
  let carrier = json_str(body, "carrier", "").trim().to_owned()
  let tracking_no = json_str(body, "trackingNo", "").trim().to_owned()
  let delivery_ref = json_str(body, "deliveryRef", "").trim().to_owned()
  let replacement_sku_in = json_str(body, "replacementSku", "").trim().to_owned()
  let replacement_var_in = json_str(body, "replacementVariant", "").trim().to_owned()
  let note = json_str(body, "note", "")

  if rma_line_id == "" {
    raise @plugin_kit.BadRequest("MISSING_RMA_LINE", "请指定换货明细行")
  }
  if carrier == "" || tracking_no == "" {
    raise @plugin_kit.BadRequest("MISSING_TRACKING", "换新发运必须填写承运商与运单号")
  }

  let now = @plugin_kit.now_iso()
  let mut out : ReplacementShipmentRecord? = None

  self.begin_immediate()
  try {
    let line = match self.get_rma_line_by_id(rma_line_id) {
      Some(l) => l
      None => raise @plugin_kit.NotFound("售后明细行不存在")
    }
    let rma = match self.get_rma_by_id(line.rma_id) {
      Some(r) => r
      None => raise @plugin_kit.NotFound("售后单不存在")
    }
    // Strict no-double-remedy check!
    if line.remedy_locked_mode == "refund" ||
      line.remedy_type != "exchange" ||
      line.refunded_cents > 0L {
      raise @plugin_kit.Conflict(
        "DOUBLE_REMEDY_FORBIDDEN",
        "该明细行已锁定为退款处置或已产生退款，严禁再发换货单（防双赔）",
      )
    }
    if line.passed_qty <= 0 {
      raise @plugin_kit.Conflict(
        "INSPECTION_REQUIRED",
        "需先完成仓库验货通过后方可安排换新发运",
      )
    }

    let rep_sku = if replacement_sku_in != "" {
      replacement_sku_in
    } else if line.exchange_sku != "" {
      line.exchange_sku
    } else {
      line.sku
    }
    let rep_var = if replacement_var_in != "" {
      replacement_var_in
    } else {
      line.exchange_variant
    }

    // Check if there is an existing pending_ship replacement row for this line
    let find_stmt = prepare_stmt(
      self.conn,
      "SELECT id, remedy_id, status FROM replacement_shipments WHERE rma_line_id = ?1 ORDER BY created_at DESC LIMIT 1",
    )
    bind_str(find_stmt, 1, line.id)
    let has_row = find_stmt.step() catch { _ => false }
    let ex_id = if has_row { col_str(find_stmt, 0) } else { "" }
    let ex_rem_id = if has_row { col_str(find_stmt, 1) } else { "" }
    let ex_status = if has_row { col_str(find_stmt, 2) } else { "" }
    find_stmt.finalize() catch { _ => () }

    if has_row && (ex_status == "shipped" || ex_status == "delivered") {
      raise @plugin_kit.Conflict("ALREADY_SHIPPED", "该换货行已发出换新包裹，不可重复发货")
    }

    let rep_id = if has_row && ex_status == "pending_ship" {
      let u = prepare_stmt(
        self.conn,
        "UPDATE replacement_shipments SET replacement_sku=?1, replacement_variant=?2, qty=?3, carrier=?4, tracking_no=?5, delivery_ref=?6, status='shipped', shipped_at=?7, operator_id=?8, operator_name=?9, note=?10 WHERE id=?11",
      )
      bind_str(u, 1, rep_sku)
      bind_str(u, 2, rep_var)
      bind_int(u, 3, line.passed_qty)
      bind_str(u, 4, carrier)
      bind_str(u, 5, tracking_no)
      bind_str(u, 6, delivery_ref)
      bind_str(u, 7, now)
      bind_int(u, 8, actor.userid)
      bind_str(u, 9, actor.nickname)
      bind_str(u, 10, note)
      bind_str(u, 11, ex_id)
      step_and_finalize(u)
      ex_id
    } else {
      let new_id = next_id("rep")
      let ins = prepare_stmt(
        self.conn,
        "INSERT INTO replacement_shipments (id, rma_id, rma_no, rma_line_id, remedy_id, replacement_sku, replacement_variant, qty, carrier, tracking_no, delivery_ref, status, shipped_at, delivered_at, operator_id, operator_name, note, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'shipped',?12,'',?13,?14,?15,?12)",
      )
      bind_str(ins, 1, new_id)
      bind_str(ins, 2, rma.id)
      bind_str(ins, 3, rma.rma_no)
      bind_str(ins, 4, line.id)
      bind_str(ins, 5, ex_rem_id)
      bind_str(ins, 6, rep_sku)
      bind_str(ins, 7, rep_var)
      bind_int(ins, 8, line.passed_qty)
      bind_str(ins, 9, carrier)
      bind_str(ins, 10, tracking_no)
      bind_str(ins, 11, delivery_ref)
      bind_str(ins, 12, now)
      bind_int(ins, 13, actor.userid)
      bind_str(ins, 14, actor.nickname)
      bind_str(ins, 15, note)
      step_and_finalize(ins)
      new_id
    }

    // Lock line to exchange mode!
    let ul = prepare_stmt(
      self.conn,
      "UPDATE rma_lines SET remedy_locked_mode='exchange', line_status='settled', updated_at=?1 WHERE id=?2",
    )
    bind_str(ul, 1, now)
    bind_str(ul, 2, line.id)
    step_and_finalize(ul)

    // Update remedy status
    let urem = prepare_stmt(
      self.conn,
      "UPDATE remedies SET status='executed', updated_at=?1 WHERE rma_line_id=?2 AND remedy_kind='exchange'",
    )
    bind_str(urem, 1, now)
    bind_str(urem, 2, line.id)
    step_and_finalize(urem)

    self.write_audit(
      "rma",
      rma.id,
      "replacement_shipped",
      actor.userid,
      actor.nickname,
      "pending_replacement",
      "shipped",
      "换新发运 \{rep_sku} (\{rep_var})：\{carrier} \{tracking_no}",
    )

    out = Some({
      id: rep_id,
      rma_id: rma.id,
      rma_no: rma.rma_no,
      rma_line_id: line.id,
      remedy_id: ex_rem_id,
      replacement_sku: rep_sku,
      replacement_variant: rep_var,
      qty: line.passed_qty,
      carrier,
      tracking_no,
      delivery_ref,
      status: "shipped",
      shipped_at: now,
      delivered_at: "",
      operator_id: actor.userid,
      operator_name: actor.nickname,
      note,
      created_at: now,
    })
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }

  match out {
    Some(r) => r
    None => raise @plugin_kit.Internal("发运换货单失败")
  }
}

///|
/// Mark a replacement shipment as delivered and close parent RMA if all lines are settled.
pub fn Store::deliver_replacement(
  self : Store,
  replacement_id : String,
  actor : AuthUser,
) -> ReplacementShipmentRecord raise @plugin_kit.ApiFail {
  let now = @plugin_kit.now_iso()
  self.begin_immediate()
  let mut out : ReplacementShipmentRecord? = None
  try {
    let list = self.list_replacements()
    let mut found : ReplacementShipmentRecord? = None
    for r in list {
      if r.id == replacement_id {
        found = Some(r)
        break
      }
    }
    let rep = match found {
      Some(x) => x
      None => raise @plugin_kit.NotFound("换货发运单不存在")
    }
    if rep.status != "shipped" {
      raise @plugin_kit.Conflict("INVALID_STATE", "仅已发运换货单可确认签收")
    }
    let u = prepare_stmt(
      self.conn,
      "UPDATE replacement_shipments SET status='delivered', delivered_at=?1 WHERE id=?2",
    )
    bind_str(u, 1, now)
    bind_str(u, 2, rep.id)
    step_and_finalize(u)

    // Check if parent RMA can complete
    let lines = self.list_rma_lines(rep.rma_id)
    let mut all_done = lines.length() > 0
    for l in lines {
      if l.line_status != "settled" && l.line_status != "rejected" && l.line_status != "cancelled" {
        all_done = false
        break
      }
    }
    if all_done {
      let ur = prepare_stmt(
        self.conn,
        "UPDATE rmas SET status='completed', updated_at=?1, version=version+1 WHERE id=?2",
      )
      bind_str(ur, 1, now)
      bind_str(ur, 2, rep.rma_id)
      step_and_finalize(ur)
    }

    self.write_audit(
      "rma",
      rep.rma_id,
      "replacement_delivered",
      actor.userid,
      actor.nickname,
      "shipped",
      if all_done { "completed" } else { "delivered" },
      "换新包裹已签收（\{rep.tracking_no}）",
    )
    out = Some({ ..rep, status: "delivered", delivered_at: now })
    self.commit_tx()
  } catch {
    e => {
      self.rollback_tx()
      raise e
    }
  }
  match out {
    Some(r) => r
    None => raise @plugin_kit.Internal("确认换新签收失败")
  }
}

///|
// ==================== Dashboard, Analytics & CSV Exports ====================

pub fn Store::get_dashboard(self : Store) -> Json {
  let rmas = self.list_rmas()
  let mut pending_review : Int32 = 0
  let mut awaiting_return : Int32 = 0
  let mut warehouse_pending : Int32 = 0
  let mut settlement_pending : Int32 = 0
  let mut disputed : Int32 = 0
  let mut completed : Int32 = 0
  let mut total_refunded_cents : Int64 = 0L

  for r in rmas {
    total_refunded_cents = total_refunded_cents + r.total_refunded_cents
    match r.status {
      "pending_review" => pending_review = pending_review + 1
      "awaiting_return" => awaiting_return = awaiting_return + 1
      "partially_received" | "received" | "inspecting" =>
        warehouse_pending = warehouse_pending + 1
      "pending_refund" | "pending_replacement" =>
        settlement_pending = settlement_pending + 1
      "disputed" => disputed = disputed + 1
      "completed" => completed = completed + 1
      _ => ()
    }
  }

  let unauth = self.list_parcels(unauthorized_only=true)
  let mut unauth_open : Int32 = 0
  for p in unauth {
    if p.staging_status == "unmatched_staging" {
      unauth_open = unauth_open + 1
    }
  }

  let m : Map[String, Json] = Map([])
  m["totalRmas"] = Json::number(rmas.length().to_double())
  m["pendingReview"] = Json::number(pending_review.to_double())
  m["awaitingReturn"] = Json::number(awaiting_return.to_double())
  m["warehousePending"] = Json::number(warehouse_pending.to_double())
  m["settlementPending"] = Json::number(settlement_pending.to_double())
  m["disputed"] = Json::number(disputed.to_double())
  m["completed"] = Json::number(completed.to_double())
  m["unauthorizedStaging"] = Json::number(unauth_open.to_double())
  m["totalRefundedCents"] = Json::number(total_refunded_cents.to_double())
  Json::object(m)
}

///|
pub fn Store::get_analytics(self : Store) -> Json {
  // Reason distribution
  let reason_counts : Map[String, Int32] = Map([])
  let rmas = self.list_rmas()
  let mut completed_cnt : Int32 = 0
  let mut total_turnaround_ms : Int64 = 0L

  for r in rmas {
    if r.status == "cancelled" {
      continue
    }
    let prev = reason_counts.get(r.reason_code).unwrap_or(0)
    reason_counts[r.reason_code] = prev + 1
    if r.status == "completed" {
      completed_cnt = completed_cnt + 1
      match (
        @plugin_kit.parse_iso_to_ms(r.created_at),
        @plugin_kit.parse_iso_to_ms(r.updated_at),
      ) {
        (Some(a), Some(b)) if b >= a =>
          total_turnaround_ms = total_turnaround_ms + (b - a)
        _ => ()
      }
    }
  }

  let reasons_arr : Array[Json] = []
  for k, v in reason_counts {
    let o : Map[String, Json] = Map([])
    o["reasonCode"] = Json::string(k)
    o["count"] = Json::number(v.to_double())
    reasons_arr.push(Json::object(o))
  }

  // SKU return rate: sum(rma requested qty excluding rejected/cancelled) / sum(order_lines fulfilled_qty)
  let sku_fulfilled : Map[String, (String, Int32)] = Map([])
  let s1 = prepare_stmt(
    self.conn,
    "SELECT sku, MAX(item_name), COALESCE(SUM(fulfilled_qty), 0) FROM order_lines WHERE is_gift = 0 GROUP BY sku",
  ) catch {
    _ => return Json::object(Map([]))
  }
  while (s1.step() catch { _ => false }) {
    sku_fulfilled[col_str(s1, 0)] = (col_str(s1, 1), col_int(s1, 2))
  }
  s1.finalize() catch { _ => () }

  let sku_returned : Map[String, (Int32, Int64)] = Map([])
  let s2 = prepare_stmt(
    self.conn,
    "SELECT rl.sku, COALESCE(SUM(rl.requested_qty), 0), COALESCE(SUM(rl.refunded_cents), 0) FROM rma_lines rl JOIN rmas r ON r.id = rl.rma_id WHERE r.status NOT IN ('rejected','cancelled') AND rl.line_status NOT IN ('rejected','cancelled') GROUP BY rl.sku",
  ) catch {
    _ => return Json::object(Map([]))
  }
  while (s2.step() catch { _ => false }) {
    sku_returned[col_str(s2, 0)] = (col_int(s2, 1), col_i64(s2, 2))
  }
  s2.finalize() catch { _ => () }

  let sku_rates : Array[Json] = []
  for sku, info in sku_fulfilled {
    let (item_name, fulfilled) = info
    let (ret_qty, ref_cents) = sku_returned.get(sku).unwrap_or((0, 0L))
    let rate_bps : Int64 = if fulfilled > 0 {
      ret_qty.to_int64() * 10000L / fulfilled.to_int64()
    } else {
      0L
    }
    let o : Map[String, Json] = Map([])
    o["sku"] = Json::string(sku)
    o["itemName"] = Json::string(item_name)
    o["fulfilledQty"] = Json::number(fulfilled.to_double())
    o["returnedQty"] = Json::number(ret_qty.to_double())
    o["returnRateBps"] = Json::number(rate_bps.to_double())
    o["refundedCents"] = Json::number(ref_cents.to_double())
    sku_rates.push(Json::object(o))
  }

  // Disposition breakdown from inspections
  let disp_counts : Map[String, Int32] = Map([])
  let inspections = self.list_inspections()
  for ins in inspections {
    let prev = disp_counts.get(ins.disposition).unwrap_or(0)
    disp_counts[ins.disposition] = prev + ins.actual_qty
  }
  let disp_arr : Array[Json] = []
  for k, v in disp_counts {
    let o : Map[String, Json] = Map([])
    o["disposition"] = Json::string(k)
    o["qty"] = Json::number(v.to_double())
    disp_arr.push(Json::object(o))
  }

  let avg_hours : Double = if completed_cnt > 0 {
    total_turnaround_ms.to_double() / completed_cnt.to_double() / 3600000.0
  } else {
    0.0
  }

  let m : Map[String, Json] = Map([])
  m["byReason"] = Json::array(reasons_arr)
  m["bySku"] = Json::array(sku_rates)
  m["byDisposition"] = Json::array(disp_arr)
  m["completedCount"] = Json::number(completed_cnt.to_double())
  m["avgTurnaroundHours"] = Json::number(avg_hours)
  m["sampleScopeNote"] = Json::string(
    "统计口径：排除已撤销与已驳回售后单；退货率 = 有效退换件数 / 同 SKU 非赠品已履约件数，分母为 0 显示 —。",
  )
  Json::object(m)
}

///|
/// Build UTF-8 BOM CSV for warehouse inspection records.
pub fn Store::export_inspections_csv(self : Store) -> String {
  let buf = StringBuilder::new()
  buf.write_char('\u{FEFF}')
  buf.write_string(
    "RMA单号,SKU,商品名称,验货员,应收数,实收数,通过数,缺件数,错件数,破损数,隔离仓位,成色,去向建议,质控状态,裁决备注,验货时间\r\n",
  )
  for ins in self.list_inspections() {
    let cells = [
      safe_csv_cell(ins.rma_no),
      safe_csv_cell(ins.sku),
      safe_csv_cell(ins.item_name),
      safe_csv_cell(ins.inspector_name),
      ins.expected_qty.to_string(),
      ins.actual_qty.to_string(),
      ins.passed_qty.to_string(),
      ins.missing_qty.to_string(),
      ins.wrong_item_qty.to_string(),
      ins.damaged_qty.to_string(),
      safe_csv_cell(ins.quarantine_bin),
      safe_csv_cell(ins.condition_grade),
      safe_csv_cell(ins.disposition),
      safe_csv_cell(ins.qc_status),
      safe_csv_cell(ins.qc_decision_note),
      safe_csv_cell(ins.created_at),
    ]
    buf.write_string(cells.join(",") + "\r\n")
  }
  buf.to_string()
}

///|
/// Build UTF-8 BOM CSV for downstream inventory movement suggestions (restock/refurbish/scrap).
pub fn Store::export_inventory_moves_csv(self : Store) -> String {
  let buf = StringBuilder::new()
  buf.write_char('\u{FEFF}')
  buf.write_string(
    "来源系统,RMA单号,SKU,商品名称,建议移动方向,数量,目标仓位/隔离区,检验时间\r\n",
  )
  for ins in self.list_inspections() {
    if ins.actual_qty <= 0 || ins.disposition == "reject_return" {
      continue
    }
    let target_zone = match ins.disposition {
      "restock" => "可售良品仓"
      "refurbish" => "翻新整备仓"
      "scrap" =>
        if ins.quarantine_bin != "" { ins.quarantine_bin } else { "报废隔离区" }
      _ => "待检区"
    }
    let cells = [
      "returns",
      safe_csv_cell(ins.rma_no),
      safe_csv_cell(ins.sku),
      safe_csv_cell(ins.item_name),
      safe_csv_cell(ins.disposition),
      ins.actual_qty.to_string(),
      safe_csv_cell(target_zone),
      safe_csv_cell(ins.created_at),
    ]
    buf.write_string(cells.join(",") + "\r\n")
  }
  buf.to_string()
}
