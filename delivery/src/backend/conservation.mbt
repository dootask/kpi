///|
/// Core quantity conservation, route closure gate, POD SHA-256 digest,
/// single-stop isolation serializer, and formula-injection-safe CSV helpers.

///|
/// Strict quantity conservation invariant per line and aggregated across stops/routes:
/// dispatched_qty = signed_qty + returned_qty + in_transit_qty(pending_return + redelivery + unattempted) + pending_loss_qty + settled_loss_qty
pub fn compute_stop_conservation(
  stop_no : String,
  stop_status : String,
  lines : Array[DeliveryLine],
) -> ConservationSummary {
  let mut dispatched : Int32 = 0
  let mut signed : Int32 = 0
  let mut returned : Int32 = 0
  let mut pending_ret : Int32 = 0
  let mut redeliv : Int32 = 0
  let mut in_transit : Int32 = 0
  let mut pending_loss : Int32 = 0
  let mut settled_loss : Int32 = 0
  let mut balanced = true
  let blockers : Array[String] = []

  if stop_status == "pending" || stop_status == "loaded" || stop_status == "arrived" {
    blockers.push("站点 \{stop_no} 尚未完成签收或异常处理（当前状态：\{stop_status}）")
  }

  for line in lines {
    dispatched = dispatched + line.dispatched_qty
    signed = signed + line.signed_qty
    returned = returned + line.returned_qty

    let p_ret = line.pending_return_qty()
    let p_loss = line.pending_loss_qty()
    let unattempted = line.unaccounted_in_transit()
    let active_redeliv = if line.redelivery_dispatched { 0 } else { line.redelivery_qty }
    let line_in_transit = p_ret + active_redeliv + unattempted

    pending_ret = pending_ret + p_ret
    redeliv = redeliv + active_redeliv
    in_transit = in_transit + line_in_transit
    pending_loss = pending_loss + p_loss
    settled_loss = settled_loss + line.settled_loss_qty

    // Conservation check:
    // If redelivery_dispatched is true, redelivery_qty has been transferred to a linked redelivery consignment
    // and is accounted for in the transfer; still sum matches dispatched_qty.
    let transferred_redeliv = if line.redelivery_dispatched { line.redelivery_qty } else { 0 }
    let lhs = line.dispatched_qty
    let rhs = line.signed_qty +
      line.returned_qty +
      line_in_transit +
      transferred_redeliv +
      p_loss +
      line.settled_loss_qty
    if lhs != rhs ||
      line.signed_qty < 0 ||
      line.rejected_qty < 0 ||
      line.returned_qty < 0 ||
      line.returned_qty > line.rejected_qty ||
      line.shortage_qty < 0 ||
      line.damaged_qty < 0 ||
      line.settled_loss_qty < 0 ||
      line.settled_loss_qty > line.shortage_qty + line.damaged_qty {
      balanced = false
      blockers.push("站点 \{stop_no} 商品 \{line.sku} 数量不守恒（发运 \{lhs} ≠ 汇总 \{rhs}）")
    }

    if p_ret > 0 {
      blockers.push(
        "站点 \{stop_no} 商品 \{line.sku}（\{line.item_name}）有 \{p_ret} \{line.unit} 拒收尚未返仓销账",
      )
    }
    if p_loss > 0 {
      blockers.push(
        "站点 \{stop_no} 商品 \{line.sku}（\{line.item_name}）有 \{p_loss} \{line.unit} 少货/破损待裁决核清",
      )
    }
    if active_redeliv > 0 {
      blockers.push(
        "站点 \{stop_no} 商品 \{line.sku}（\{line.item_name}）有 \{active_redeliv} \{line.unit} 待安排重投",
      )
    }
    if unattempted > 0 &&
      (stop_status == "delivered" || stop_status == "partial" || stop_status == "failed" || stop_status == "cleared") {
      blockers.push(
        "站点 \{stop_no} 商品 \{line.sku} 有 \{unattempted} \{line.unit} 未核销在途量",
      )
    }
  }

  let can_close = balanced && blockers.length() == 0
  {
    dispatched_qty: dispatched,
    signed_qty: signed,
    returned_qty: returned,
    pending_return_qty: pending_ret,
    redelivery_qty: redeliv,
    in_transit_qty: in_transit,
    pending_loss_qty: pending_loss,
    settled_loss_qty: settled_loss,
    balanced,
    can_close,
    blockers,
  }
}

///|
pub fn compute_route_conservation(
  stops : Array[DeliveryStop],
) -> ConservationSummary {
  let mut dispatched : Int32 = 0
  let mut signed : Int32 = 0
  let mut returned : Int32 = 0
  let mut pending_ret : Int32 = 0
  let mut redeliv : Int32 = 0
  let mut in_transit : Int32 = 0
  let mut pending_loss : Int32 = 0
  let mut settled_loss : Int32 = 0
  let mut balanced = true
  let blockers : Array[String] = []

  if stops.length() == 0 {
    blockers.push("线路暂无停靠点")
  }

  for s in stops {
    let c = s.conservation
    dispatched = dispatched + c.dispatched_qty
    signed = signed + c.signed_qty
    returned = returned + c.returned_qty
    pending_ret = pending_ret + c.pending_return_qty
    redeliv = redeliv + c.redelivery_qty
    in_transit = in_transit + c.in_transit_qty
    pending_loss = pending_loss + c.pending_loss_qty
    settled_loss = settled_loss + c.settled_loss_qty
    if !c.balanced {
      balanced = false
    }
    for b in c.blockers {
      blockers.push(b)
    }
  }

  let can_close = stops.length() > 0 && balanced && blockers.length() == 0
  {
    dispatched_qty: dispatched,
    signed_qty: signed,
    returned_qty: returned,
    pending_return_qty: pending_ret,
    redelivery_qty: redeliv,
    in_transit_qty: in_transit,
    pending_loss_qty: pending_loss,
    settled_loss_qty: settled_loss,
    balanced,
    can_close,
    blockers,
  }
}

///|
/// Validate POD line quantities strictly before committing.
pub fn validate_pod_line_quantities(
  dispatched_qty : Int32,
  inp : PodLineInput,
) -> Result[Unit, @plugin_kit.ApiFail] {
  if inp.signed_qty < 0 ||
    inp.rejected_qty < 0 ||
    inp.shortage_qty < 0 ||
    inp.damaged_qty < 0 ||
    inp.redelivery_qty < 0 {
    return Err(
      @plugin_kit.BadRequest(
        "NEGATIVE_QTY",
        "签收、拒收、少货、破损及重投数量均不可为负数",
      ),
    )
  }
  let total = inp.signed_qty +
    inp.rejected_qty +
    inp.shortage_qty +
    inp.damaged_qty +
    inp.redelivery_qty
  if total != dispatched_qty {
    return Err(
      @plugin_kit.BadRequest(
        "CONSERVATION_MISMATCH",
        "数量不守恒：发运量 \{dispatched_qty} 必须严格等于实收(\{inp.signed_qty}) + 拒收(\{inp.rejected_qty}) + 少货(\{inp.shortage_qty}) + 破损(\{inp.damaged_qty}) + 待重投(\{inp.redelivery_qty}) = \{total}",
      ),
    )
  }
  if (inp.rejected_qty > 0 || inp.shortage_qty > 0 || inp.damaged_qty > 0) &&
    inp.exception_reason.trim().to_owned() == "" {
    return Err(
      @plugin_kit.BadRequest(
        "MISSING_EXCEPTION_REASON",
        "存在拒收、少货或破损时必须填写异常原因",
      ),
    )
  }
  Ok(())
}

///|
/// Compute deterministic SHA-256 hex digest for POD evidence integrity.
pub fn compute_pod_sha256(
  pod_no : String,
  stop_no : String,
  completed_at : String,
  signer_name : String,
  signer_relation : String,
  is_proxy_sign : Bool,
  proxy_reason : String,
  lines : Array[DeliveryLine],
) -> String {
  let buf = StringBuilder()
  buf.write_string("POD|")
  buf.write_string(pod_no)
  buf.write_string("|")
  buf.write_string(stop_no)
  buf.write_string("|")
  buf.write_string(completed_at)
  buf.write_string("|")
  buf.write_string(signer_name)
  buf.write_string("|")
  buf.write_string(signer_relation)
  buf.write_string("|")
  buf.write_string(if is_proxy_sign { "proxy:" + proxy_reason } else { "direct" })
  for l in lines {
    buf.write_string("|")
    buf.write_string(l.order_no)
    buf.write_string(":")
    buf.write_string(l.sku)
    buf.write_string(":d=")
    buf.write_string(l.dispatched_qty.to_string())
    buf.write_string(":s=")
    buf.write_string(l.signed_qty.to_string())
    buf.write_string(":r=")
    buf.write_string(l.rejected_qty.to_string())
    buf.write_string(":sh=")
    buf.write_string(l.shortage_qty.to_string())
    buf.write_string(":dm=")
    buf.write_string(l.damaged_qty.to_string())
  }
  let raw_bytes = @utf8.encode(buf.to_string())
  @plugin_kit.sha256_hex(raw_bytes)
}

///|
/// Build single-stop isolated POD payload (used for both authenticated POD view/print
/// and public customer page). Strictly excludes sibling stops on the same route!
pub fn build_single_stop_pod_json(
  stop : DeliveryStop,
  files : Array[PodFile],
  is_public~ : Bool = false,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["stopId"] = Json::string(stop.id)
  obj["stopNo"] = Json::string(stop.stop_no)
  obj["routeNo"] = Json::string(stop.route_no)
  obj["routeDate"] = Json::string(stop.route_date)
  obj["podNo"] = Json::string(stop.pod_no)
  obj["podHash"] = Json::string(stop.pod_hash)
  obj["status"] = Json::string(stop.status)
  obj["customerName"] = Json::string(stop.customer_name)
  obj["contactName"] = Json::string(stop.contact_name)
  obj["contactPhone"] = Json::string(
    if is_public { mask_phone(stop.contact_phone) } else { stop.contact_phone },
  )
  obj["address"] = Json::string(stop.address)
  obj["timeWindowStart"] = Json::string(stop.time_window_start)
  obj["timeWindowEnd"] = Json::string(stop.time_window_end)
  obj["arrivedAt"] = Json::string(stop.arrived_at)
  obj["completedAt"] = Json::string(stop.completed_at)
  obj["signerName"] = Json::string(stop.signer_name)
  obj["signerRelation"] = Json::string(stop.signer_relation)
  obj["isProxySign"] = Json::boolean(stop.is_proxy_sign)
  obj["proxyReason"] = Json::string(stop.proxy_reason)
  obj["signatureData"] = Json::string(stop.signature_data)
  if !is_public {
    obj["driverName"] = Json::string(stop.driver_name)
    obj["notes"] = Json::string(stop.notes)
  }

  let cons_arr : Array[Json] = []
  for c in stop.consignments {
    let co : Map[String, Json] = Map([])
    co["id"] = Json::string(c.id)
    co["consignmentNo"] = Json::string(c.consignment_no)
    co["orderNo"] = Json::string(c.order_no)
    co["splitSeq"] = Json::number(c.split_seq.to_double())
    co["amountCents"] = Json::number(c.amount_cents.to_double())
    co["currency"] = Json::string(c.currency)
    co["lines"] = Json::array(
      c.lines.map(fn(l) {
        let lo : Map[String, Json] = Map([])
        lo["id"] = Json::string(l.id)
        lo["orderNo"] = Json::string(l.order_no)
        lo["sku"] = Json::string(l.sku)
        lo["itemName"] = Json::string(l.item_name)
        lo["unit"] = Json::string(l.unit)
        lo["unitPriceCents"] = Json::number(l.unit_price_cents.to_double())
        lo["dispatchedQty"] = Json::number(l.dispatched_qty.to_double())
        lo["signedQty"] = Json::number(l.signed_qty.to_double())
        lo["rejectedQty"] = Json::number(l.rejected_qty.to_double())
        lo["shortageQty"] = Json::number(l.shortage_qty.to_double())
        lo["damagedQty"] = Json::number(l.damaged_qty.to_double())
        lo["redeliveryQty"] = Json::number(l.redelivery_qty.to_double())
        lo["returnedQty"] = Json::number(l.returned_qty.to_double())
        lo["exceptionReason"] = Json::string(l.exception_reason)
        Json::object(lo)
      }),
    )
    cons_arr.push(Json::object(co))
  }
  obj["consignments"] = Json::array(cons_arr)

  // Only expose POD submission & dispute amendments on the receipt
  let amendments : Array[Json] = []
  for a in stop.attempts {
    if a.attempt_type == "pod_submit" ||
      a.attempt_type == "customer_pod" ||
      a.attempt_type == "dispute_amendment" {
      let ao : Map[String, Json] = Map([])
      ao["id"] = Json::string(a.id)
      ao["attemptNo"] = Json::number(a.attempt_no.to_double())
      ao["attemptType"] = Json::string(a.attempt_type)
      ao["signerName"] = Json::string(a.signer_name)
      ao["signerRelation"] = Json::string(a.signer_relation)
      ao["isProxySign"] = Json::boolean(a.is_proxy_sign)
      ao["proxyReason"] = Json::string(a.proxy_reason)
      ao["podHash"] = Json::string(a.pod_hash)
      ao["reason"] = Json::string(a.reason)
      ao["createdAt"] = Json::string(a.created_at)
      amendments.push(Json::object(ao))
    }
  }
  obj["records"] = Json::array(amendments)

  if !is_public {
    obj["files"] = Json::array(files.map(fn(f) { f.to_json() }))
  }
  obj["conservation"] = stop.conservation.to_json()
  Json::object(obj)
}

///|
pub fn mask_phone(phone : String) -> String {
  let s = phone.trim().to_owned()
  let len = s.length()
  if len <= 4 {
    return "****"
  }
  if len >= 7 {
    let head = s[:3].to_owned()
    let tail = s[len - 4:].to_owned()
    return "\{head}****\{tail}"
  }
  "***" + s[len - 4:].to_owned()
}

///|
/// Formula-injection safe CSV cell escaping (guards against =, +, -, @, \t, \r prefix).
pub fn safe_csv_cell(raw : String) -> String {
  let s = raw
  let guarded = if s.length() > 0 {
    let c = s[0]
    if c == '=' || c == '+' || c == '-' || c == '@' || c == '\t' || c == '\r' {
      "'" + s
    } else {
      s
    }
  } else {
    s
  }
  @plugin_kit.csv_escape(guarded)
}

///|
/// Build UTF-8 BOM CSV of returned / rejected lines for importing into `returns`.
pub fn build_returns_export_csv(handoffs : Array[ReturnHandoff]) -> String {
  let buf = StringBuilder()
  // UTF-8 BOM
  buf.write_string("\u{FEFF}")
  buf.write_string(
    "handoff_no,route_no,stop_no,order_no,customer_name,sku,item_name,qty,condition,reason,scan_code,received_by,received_at\r\n",
  )
  for h in handoffs {
    let cols : Array[String] = [
      safe_csv_cell(h.handoff_no),
      safe_csv_cell(h.route_no),
      safe_csv_cell(h.stop_no),
      safe_csv_cell(h.order_no),
      safe_csv_cell(h.customer_name),
      safe_csv_cell(h.sku),
      safe_csv_cell(h.item_name),
      h.qty.to_string(),
      safe_csv_cell(h.condition),
      safe_csv_cell(h.reason),
      safe_csv_cell(h.scan_code),
      safe_csv_cell(h.received_by_name),
      safe_csv_cell(h.created_at),
    ]
    buf.write_string(cols.join(","))
    buf.write_string("\r\n")
  }
  buf.to_string()
}

///|
/// Parse CSV text (handles UTF-8 BOM, CRLF/LF, and quoted commas/double-quotes).
pub fn parse_csv_rows(raw_text : String) -> Array[Array[String]] {
  let text = if raw_text.has_prefix("\u{FEFF}") {
    raw_text[1:].to_owned()
  } else {
    raw_text
  }
  let rows : Array[Array[String]] = []
  let mut row : Array[String] = []
  let mut cell = StringBuilder()
  let mut in_quotes = false
  let len = text.length()
  let mut i = 0
  while i < len {
    let ch = text[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < len && text[i + 1] == '"' {
          cell.write_char('"')
          i = i + 2
          continue
        } else {
          in_quotes = false
          i = i + 1
          continue
        }
      } else {
        cell.write_char(ch.unsafe_to_char())
        i = i + 1
        continue
      }
    } else {
      if ch == '"' {
        in_quotes = true
        i = i + 1
        continue
      } else if ch == ',' {
        row.push(cell.to_string().trim().to_owned())
        cell = StringBuilder()
        i = i + 1
        continue
      } else if ch == '\r' {
        if i + 1 < len && text[i + 1] == '\n' {
          i = i + 2
        } else {
          i = i + 1
        }
        row.push(cell.to_string().trim().to_owned())
        cell = StringBuilder()
        if row.length() > 1 || (row.length() == 1 && row[0] != "") {
          rows.push(row)
        }
        row = []
        continue
      } else if ch == '\n' {
        row.push(cell.to_string().trim().to_owned())
        cell = StringBuilder()
        if row.length() > 1 || (row.length() == 1 && row[0] != "") {
          rows.push(row)
        }
        row = []
        i = i + 1
        continue
      } else {
        cell.write_char(ch.unsafe_to_char())
        i = i + 1
        continue
      }
    }
  }
  let tail = cell.to_string().trim().to_owned()
  if tail != "" || row.length() > 0 {
    row.push(tail)
    if row.length() > 1 || (row.length() == 1 && row[0] != "") {
      rows.push(row)
    }
  }
  rows
}
