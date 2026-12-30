///|
/// Shop Floor strict quantity conservation, terminal net output, rolled FPY,
/// downstream-received protection, and formula-injection-safe CSV utilities.

///|
/// Compute work-order-level conservation summary across all lots (main, split, rework)
/// and their operations plus any in-transit transfers.
///
/// Key manufacturing invariants enforced here:
/// 1. Every operation strictly balances:
///    received_qty + rework_in_qty == wip_qty + good_retained_qty + good_transferred_qty + hold_qty + scrap_qty + rework_out_qty
/// 2. Terminal net good output counts ONLY terminal operations (is_terminal == true),
///    NEVER summing output across serial operations!
/// 3. Rolled First-Pass Yield (FPY) multiplies per-step FPY = first_pass_good / first_pass_inspected
///    across steps that have first_pass_inspected > 0 (rework reports never inflate first-pass metrics).
///    When denominator is 0, fpy_rate is None (rendered as "—" in UI/reports).
pub fn compute_wo_conservation(
  released_qty : Int32,
  lots : Array[Lot],
  in_transit_qty : Int32,
) -> ConservationSummary {
  let mut terminal_net_good : Int32 = 0
  let mut total_wip : Int32 = 0
  let mut total_hold : Int32 = 0
  let mut total_scrap : Int32 = 0
  let mut total_rework : Int32 = 0
  let mut balanced = true
  let blockers : Array[String] = []

  // Aggregate first-pass counts by step_seq across all non-rework operations
  let step_inspected : Map[Int32, Int32] = Map([])
  let step_good : Map[Int32, Int32] = Map([])
  let step_seqs : Array[Int32] = []

  for lot in lots {
    if lot.lot_type == "rework" {
      total_rework = total_rework + lot.lot_qty
    }
    for op in lot.operations {
      if !op.is_balanced() {
        balanced = false
        let lhs = op.received_qty + op.rework_in_qty
        let rhs = op.wip_qty +
          op.good_retained_qty +
          op.good_transferred_qty +
          op.hold_qty +
          op.scrap_qty +
          op.rework_out_qty
        blockers.push(
          "批次 \{lot.lot_no} 工序 \{op.step_code} 数量不守恒（入 \{lhs} ≠ 出 \{rhs}）",
        )
      }
      total_wip = total_wip + op.wip_qty
      total_hold = total_hold + op.hold_qty
      total_scrap = total_scrap + op.scrap_qty
      if op.is_terminal {
        terminal_net_good = terminal_net_good +
          op.good_retained_qty +
          op.good_transferred_qty
      } else if op.good_retained_qty > 0 {
        blockers.push(
          "批次 \{lot.lot_no} 工序 \{op.step_code} 尚有 \{op.good_retained_qty} 件合格品未交接至下道工序",
        )
      }
      if op.wip_qty > 0 {
        blockers.push(
          "批次 \{lot.lot_no} 工序 \{op.step_code} 尚有 \{op.wip_qty} 件在制未报工",
        )
      }
      if op.hold_qty > 0 {
        blockers.push(
          "批次 \{lot.lot_no} 工序 \{op.step_code} 尚有 \{op.hold_qty} 件待判未完成质量处置",
        )
      }
      if op.first_pass_inspected > 0 {
        if !step_inspected.contains(op.step_seq) {
          step_seqs.push(op.step_seq)
        }
        step_inspected[op.step_seq] = step_inspected
          .get(op.step_seq)
          .unwrap_or(0) +
          op.first_pass_inspected
        step_good[op.step_seq] = step_good.get(op.step_seq).unwrap_or(0) +
          op.first_pass_good
      }
    }
  }

  if in_transit_qty > 0 {
    blockers.push("尚有 \{in_transit_qty} 件工序交接在途未扫码接收")
  }

  // Compute rolled FPY = product of (step_good / step_inspected) across inspected steps
  let mut fp_inspected_ref : Int32 = 0
  let mut fp_good_ref : Int32 = 0
  let fpy_rate : Double? = if step_seqs.length() == 0 {
    None
  } else {
    let mut rolled = 1.0
    // Track earliest step's inspected/good as reference counts too
    step_seqs.sort()
    for idx, seq in step_seqs {
      let ins = step_inspected.get(seq).unwrap_or(0)
      let gd = step_good.get(seq).unwrap_or(0)
      if idx == 0 {
        fp_inspected_ref = ins
        fp_good_ref = gd
      }
      if ins > 0 {
        rolled = rolled * (gd.to_double() / ins.to_double())
      }
    }
    // Round to 4 decimal places (e.g. 0.9000 = 90.00%)
    let rounded = (rolled * 10000.0 + 0.5).to_int().to_double() / 10000.0
    Some(rounded)
  }

  // Also verify global work order ceiling: terminal_net_good + total_scrap <= released_qty
  if released_qty > 0 && terminal_net_good + total_scrap > released_qty {
    balanced = false
    blockers.push(
      "末站净合格(\{terminal_net_good}) + 总报废(\{total_scrap}) 超过已下达量(\{released_qty})",
    )
  }

  let can_close = released_qty > 0 &&
    lots.length() > 0 &&
    balanced &&
    blockers.length() == 0

  {
    released_qty,
    terminal_net_good_qty: terminal_net_good,
    total_wip_qty: total_wip,
    total_hold_qty: total_hold,
    total_scrap_qty: total_scrap,
    total_in_transit_qty: in_transit_qty,
    total_rework_qty: total_rework,
    first_pass_inspected: fp_inspected_ref,
    first_pass_good: fp_good_ref,
    fpy_rate,
    balanced,
    can_close,
    blockers,
  }
}

///|
/// Validate production report quantities against current operation WIP before committing.
pub fn validate_report_quantities(
  op : Operation,
  good_qty : Int32,
  hold_qty : Int32,
  scrap_qty : Int32,
  material_qty : Int32,
  defect_reason : String,
) -> Result[Unit, @plugin_kit.ApiFail] {
  if good_qty < 0 || hold_qty < 0 || scrap_qty < 0 || material_qty < 0 {
    return Err(
      @plugin_kit.BadRequest(
        "NEGATIVE_QTY",
        "合格、待判、报废及领料数量均不可为负数",
      ),
    )
  }
  let total = good_qty + hold_qty + scrap_qty
  if total <= 0 {
    return Err(
      @plugin_kit.BadRequest(
        "EMPTY_REPORT_QTY",
        "本次报工总量（合格 + 待判 + 报废）必须大于 0",
      ),
    )
  }
  if total > op.wip_qty {
    return Err(
      @plugin_kit.BadRequest(
        "EXCEEDS_WIP",
        "报工总量(\{total})超出当前工序可报在制余额(\{op.wip_qty})",
      ),
    )
  }
  if (hold_qty > 0 || scrap_qty > 0) && defect_reason.trim().to_owned() == "" {
    return Err(
      @plugin_kit.BadRequest(
        "MISSING_DEFECT_REASON",
        "存在待判或报废数量时必须填写不良原因",
      ),
    )
  }
  Ok(())
}

///|
/// Validate whether a report can be red-ink reversed without violating downstream conservation.
/// If downstream has already received (or upstream already transferred out) the good quantity,
/// reversal is strictly blocked with 409 DOWNSTREAM_RECEIVED.
pub fn validate_reversal_eligibility(
  op : Operation,
  report : Report,
  downstream_received_qty : Int32,
) -> Result[Unit, @plugin_kit.ApiFail] {
  if report.is_reversed {
    return Err(
      @plugin_kit.Conflict("ALREADY_REVERSED", "该报工记录已完成红冲，不可重复红冲"),
    )
  }
  if report.good_qty > op.good_retained_qty {
    let reason = if downstream_received_qty > 0 {
      "下游工序已接收 \{downstream_received_qty} 件，当前本工序留存合格品仅 \{op.good_retained_qty} 件，不足以红冲 \{report.good_qty} 件；请先处理下游差额"
    } else {
      "当前本工序留存合格品仅 \{op.good_retained_qty} 件，已交接至下游，不足以红冲 \{report.good_qty} 件；请先撤销或处理下游差额"
    }
    return Err(@plugin_kit.Conflict("DOWNSTREAM_RECEIVED", reason))
  }
  if report.hold_qty > op.hold_qty {
    return Err(
      @plugin_kit.Conflict(
        "HOLD_ALREADY_DISPOSED",
        "该报工的待判数量已由质检完成处置（剩余待判 \{op.hold_qty} 件 < 需红冲 \{report.hold_qty} 件），禁止直接红冲",
      ),
    )
  }
  if report.scrap_qty > op.scrap_qty {
    return Err(
      @plugin_kit.Conflict(
        "INSUFFICIENT_SCRAP_BALANCE",
        "当前报废余额不足以红冲",
      ),
    )
  }
  Ok(())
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
/// Parse CSV text (handles UTF-8 BOM, CRLF/LF, quoted commas and escaped double quotes).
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

///|
/// Build UTF-8 BOM CSV of completed terminal output suggestions for inventory intake
/// (read-only export; never mutates external inventory directly).
pub fn build_inventory_suggestion_csv(orders : Array[WorkOrder]) -> String {
  let buf = StringBuilder()
  buf.write_string("\u{FEFF}")
  buf.write_string(
    "source_system,wo_no,product_code,product_name,route_code,route_version,unit,planned_qty,terminal_net_good_qty,total_scrap_qty,fpy_percent,status,shift_date,closed_at\r\n",
  )
  for wo in orders {
    let fpy_str = match wo.conservation.fpy_rate {
      Some(r) => {
        let pct = (r * 1000.0 + 0.5).to_int().to_double() / 10.0
        "\{pct}%"
      }
      None => "—"
    }
    let cols : Array[String] = [
      "shopfloor",
      safe_csv_cell(wo.wo_no),
      safe_csv_cell(wo.product_code),
      safe_csv_cell(wo.product_name),
      safe_csv_cell(wo.route_code),
      wo.route_version.to_string(),
      safe_csv_cell(wo.unit),
      wo.planned_qty.to_string(),
      wo.conservation.terminal_net_good_qty.to_string(),
      wo.conservation.total_scrap_qty.to_string(),
      safe_csv_cell(fpy_str),
      safe_csv_cell(wo.status),
      safe_csv_cell(wo.shift_date),
      safe_csv_cell(wo.closed_at),
    ]
    buf.write_string(cols.join(","))
    buf.write_string("\r\n")
  }
  buf.to_string()
}

///|
/// Build UTF-8 BOM CSV for shift production report export.
pub fn build_shift_report_csv(
  reports : Array[Report],
  shift_date : String,
) -> String {
  let buf = StringBuilder()
  buf.write_string("\u{FEFF}")
  buf.write_string(
    "report_no,shift_date,wo_no,lot_no,step_seq,step_name,station_code,is_rework,good_qty,hold_qty,scrap_qty,material_qty,defect_code,defect_reason,operator_name,source,is_reversed,created_at\r\n",
  )
  for r in reports {
    let cols : Array[String] = [
      safe_csv_cell(r.report_no),
      safe_csv_cell(if r.shift_date == "" { shift_date } else { r.shift_date }),
      safe_csv_cell(r.wo_no),
      safe_csv_cell(r.lot_no),
      r.step_seq.to_string(),
      safe_csv_cell(r.step_name),
      safe_csv_cell(r.station_code),
      if r.is_rework { "yes" } else { "no" },
      r.good_qty.to_string(),
      r.hold_qty.to_string(),
      r.scrap_qty.to_string(),
      r.material_qty.to_string(),
      safe_csv_cell(r.defect_code),
      safe_csv_cell(r.defect_reason),
      safe_csv_cell(r.operator_name),
      safe_csv_cell(r.source),
      if r.is_reversed { "yes" } else { "no" },
      safe_csv_cell(r.created_at),
    ]
    buf.write_string(cols.join(","))
    buf.write_string("\r\n")
  }
  buf.to_string()
}

///|
/// Compute deterministic payload hash for idempotency checks.
pub fn compute_report_payload_hash(inp : ReportSubmitInput) -> String {
  let s = "\{inp.op_id}|\{inp.good_qty}|\{inp.hold_qty}|\{inp.scrap_qty}|\{inp.material_qty}|\{inp.defect_code}|\{inp.defect_reason}|\{inp.notes}"
  @plugin_kit.sha256_hex(@utf8.encode(s))
}
