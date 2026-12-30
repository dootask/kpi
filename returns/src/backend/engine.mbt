///|
/// Pure integer-cent calculation engine, discount allocation, eligibility checks,
/// status derivation, and CSV utilities for Returns & RMA.

///|
/// Allocate an order-level promotional discount (in integer cents) across lines
/// proportional to each line's gross_cents using Largest Remainder method with
/// deterministic index tie-breaking.
/// Guarantee: sum(allocated) == min(total_discount_cents, sum(line_gross)).
pub fn allocate_discount_cents(
  total_discount_cents : Int64,
  line_gross : Array[Int64],
) -> Array[Int64] {
  let n = line_gross.length()
  if n == 0 {
    return []
  }
  let mut total_gross : Int64 = 0L
  for g in line_gross {
    if g > 0L {
      total_gross = total_gross + g
    }
  }
  if total_discount_cents <= 0L || total_gross <= 0L {
    return Array::make(n, 0L)
  }
  let effective_discount = if total_discount_cents > total_gross {
    total_gross
  } else {
    total_discount_cents
  }

  let base : Array[Int64] = Array::make(n, 0L)
  let rem : Array[Int64] = Array::make(n, 0L)
  let mut allocated_sum : Int64 = 0L

  for i in 0..<n {
    let g = if line_gross[i] > 0L { line_gross[i] } else { 0L }
    let numer = effective_discount * g
    let q = numer / total_gross
    let r = numer % total_gross
    base[i] = q
    rem[i] = r
    allocated_sum = allocated_sum + q
  }

  let leftover = (effective_discount - allocated_sum).to_int()
  // Assign leftover cents to indices with highest remainder (stable index tie-break)
  let order : Array[Int] = Array::makei(n, fn(i) { i })
  for i in 0..<n {
    for j in (i + 1)..<n {
      let a = order[i]
      let b = order[j]
      if rem[b] > rem[a] || (rem[b] == rem[a] && b < a) {
        order[i] = b
        order[j] = a
      }
    }
  }
  for k in 0..<leftover {
    if k < n {
      let idx = order[k]
      if base[idx] < line_gross[idx] {
        base[idx] = base[idx] + 1L
      }
    }
  }
  base
}

///|
/// Exact cumulative integer-cent refund cap for returning `qty` units of an order line
/// whose total net paid is `net_paid_cents` across `fulfilled_qty` units, given that
/// `prev_qty` units have already been allocated/settled.
///
/// Uses cumulative boundary difference:
///   cap = floor(net_paid * (prev_qty + qty) / fulfilled_qty) - floor(net_paid * prev_qty / fulfilled_qty)
///
/// Mathematical guarantee:
///   For ANY sequence of partial returns q1 + q2 + ... + qm == fulfilled_qty,
///   sum(cap_i) == net_paid_cents EXACTLY, never exceeding net_paid_cents by even 1 cent,
///   and never losing a single tail cent!
pub fn compute_line_refund_cap_cents(
  net_paid_cents : Int64,
  fulfilled_qty : Int32,
  prev_qty : Int32,
  qty : Int32,
) -> Int64 {
  if net_paid_cents <= 0L || fulfilled_qty <= 0 || qty <= 0 {
    return 0L
  }
  let fq = fulfilled_qty.to_int64()
  let start = if prev_qty < 0 { 0L } else if prev_qty > fulfilled_qty { fq } else { prev_qty.to_int64() }
  let raw_end = start + qty.to_int64()
  let end_ = if raw_end > fq { fq } else { raw_end }
  if end_ <= start {
    return 0L
  }
  let cum_end = net_paid_cents * end_ / fq
  let cum_start = net_paid_cents * start / fq
  let diff = cum_end - cum_start
  if diff < 0L { 0L } else { diff }
}

///|
/// Compute shipping refund cap independently from item net paid.
/// Guaranteed: <= (shipping_paid_cents - shipping_refunded_cents) and <= policy max.
pub fn compute_shipping_refund_cap(
  shipping_paid_cents : Int64,
  shipping_refunded_cents : Int64,
  policy_max_shipping_cents : Int64,
  shipping_payer : String,
  reason_code : String,
) -> Int64 {
  let remaining = shipping_paid_cents - shipping_refunded_cents
  if remaining <= 0L {
    return 0L
  }
  let is_quality_reason = match reason_code {
    "quality_defect" | "damaged_in_transit" | "wrong_item" | "not_as_described" =>
      true
    _ => false
  }
  let merchant_covers = match shipping_payer {
    "merchant" => true
    "quality_merchant" => is_quality_reason
    _ => false
  }
  if !merchant_covers {
    return 0L
  }
  if policy_max_shipping_cents > 0L && policy_max_shipping_cents < remaining {
    policy_max_shipping_cents
  } else {
    remaining
  }
}

///|
/// Compute days elapsed between a YYYY-MM-DD delivery date and a YYYY-MM-DD reference date.
pub fn days_between_ymd(from_ymd : String, to_ymd : String) -> Int32 {
  fn parse_ymd_days(s : String) -> Int64? {
    let trimmed = s.trim().to_owned()
    if trimmed.length() < 10 {
      return None
    }
    let y = @string.parse_int(trimmed[:4].to_owned()) catch { _ => return None }
    let m = @string.parse_int(trimmed[5:7].to_owned()) catch {
      _ => return None
    }
    let d = @string.parse_int(trimmed[8:10].to_owned()) catch {
      _ => return None
    }
    Some(@plugin_kit.datetime_to_unix_sec(y, m, d) / 86400L)
  }

  match (parse_ymd_days(from_ymd), parse_ymd_days(to_ymd)) {
    (Some(a), Some(b)) => (b - a).to_int()
    _ => 0
  }
}

///|
/// Match the highest-priority active policy for a given channel, SKU, and category.
pub fn match_return_policy(
  policies : Array[ReturnPolicy],
  channel : String,
  sku : String,
  category : String,
) -> ReturnPolicy? {
  let ch_l = channel.trim().to_owned().to_lower()
  let sku_l = sku.trim().to_owned().to_lower()
  let cat_l = category.trim().to_owned().to_lower()

  let mut best : ReturnPolicy? = None
  let mut best_score : Int32 = -1

  for p in policies {
    if !p.is_active {
      continue
    }
    let p_ch = p.channel.trim().to_owned().to_lower()
    let p_sku = p.sku_pattern.trim().to_owned().to_lower()
    let p_cat = p.category.trim().to_owned().to_lower()

    let ch_ok = p_ch == "" || p_ch == "all" || p_ch == ch_l
    let cat_ok = p_cat == "" || p_cat == "all" || p_cat == cat_l
    let sku_ok = p_sku == "" ||
      p_sku == "all" ||
      p_sku == "*" ||
      sku_l == p_sku ||
      sku_l.has_prefix(p_sku)

    if !(ch_ok && cat_ok && sku_ok) {
      continue
    }
    let mut score : Int32 = 0
    if p_sku != "" && p_sku != "all" && p_sku != "*" {
      score = score + 4
    }
    if p_cat != "" && p_cat != "all" {
      score = score + 2
    }
    if p_ch != "" && p_ch != "all" {
      score = score + 1
    }
    if score > best_score {
      best_score = score
      best = Some(p)
    }
  }
  best
}

///|
/// Evaluate eligibility for a single order line under the matched policy & quota conservation.
pub fn evaluate_line_eligibility(
  order : OrderRecord,
  line : OrderLineRecord,
  requested_qty : Int32,
  request_type : String,
  reason_code : String,
  policy : ReturnPolicy?,
  today_ymd : String,
) -> EligibilityResult {
  let reasons : Array[String] = []
  let mut allowed = true
  let mut requires_exception = false

  let days_since = days_between_ymd(order.delivered_at, today_ymd)
  let window_days = match policy {
    Some(p) =>
      if request_type == "exchange" {
        p.exchange_window_days
      } else {
        p.return_window_days
      }
    None => 7
  }
  let non_returnable = match policy {
    Some(p) => p.non_returnable
    None => false
  }
  let req_photo = match policy {
    Some(p) => p.require_photo_evidence
    None => false
  }
  let req_serial = line.serial_required ||
    (match policy {
      Some(p) => p.require_serial
      None => false
    })

  // Hard invariant 1: quota conservation (NEVER overridable by exception!)
  if requested_qty <= 0 {
    allowed = false
    reasons.push("申请数量必须大于 0")
  } else if requested_qty > line.eligible_qty {
    allowed = false
    reasons.push(
      "申请数量(\{requested_qty})超出可申请额度(\{line.eligible_qty}，已履约 \{line.fulfilled_qty} − 已结 \{line.settled_qty} − 在途 \{line.in_flight_qty})",
    )
  }

  // Policy checks (overridable by support/admin with mandatory exception_reason)
  if non_returnable {
    requires_exception = true
    reasons.push("命中不可退换商品政策（如需特批请填写例外理由）")
  }
  if window_days > 0 && days_since > window_days {
    requires_exception = true
    reasons.push(
      "已超退换时限：签收已满 \{days_since} 天，政策上限 \{window_days} 天（特批需填理由）",
    )
  }
  if line.is_gift {
    requires_exception = true
    reasons.push("赠品行需联动主品退回或特批处理")
  }
  if line.bundle_group != "" {
    let rule = match policy {
      Some(p) => p.bundle_rule
      None => "all_or_nothing"
    }
    if rule == "all_or_nothing" && requested_qty < line.fulfilled_qty {
      requires_exception = true
      reasons.push("组合包(\{line.bundle_group})默认整套退回，拆分退换需特批")
    }
  }

  let est_item_cents = if requested_qty > 0 && requested_qty <= line.eligible_qty {
    compute_line_refund_cap_cents(
      line.net_paid_cents,
      line.fulfilled_qty,
      line.settled_qty + line.in_flight_qty,
      requested_qty,
    )
  } else {
    0L
  }
  let max_ship = match policy {
    Some(p) =>
      compute_shipping_refund_cap(
        order.shipping_paid_cents,
        order.shipping_refunded_cents,
        p.max_shipping_refund_cents,
        p.shipping_payer,
        reason_code,
      )
    None => 0L
  }

  {
    order_line_id: line.id,
    order_no: line.order_no,
    sku: line.sku,
    item_name: line.item_name,
    fulfilled_qty: line.fulfilled_qty,
    settled_qty: line.settled_qty,
    in_flight_qty: line.in_flight_qty,
    eligible_qty: line.eligible_qty,
    requested_qty,
    allowed,
    requires_exception,
    reasons,
    policy_id: match policy {
      Some(p) => p.id
      None => ""
    },
    policy_name: match policy {
      Some(p) => p.name
      None => "默认7天标准政策"
    },
    days_since_delivery: days_since,
    window_days,
    require_photo_evidence: req_photo,
    require_serial: req_serial,
    estimated_item_refund_cents: est_item_cents,
    max_shipping_refund_cents: max_ship,
  }
}

///|
/// Guard against CSV formula injection (Excel/Sheets = + - @ tab/CR prefix)
/// and escape per RFC 4180.
pub fn safe_csv_cell(raw : String) -> String {
  let trimmed = raw.trim_start()
  let guarded = if trimmed.length() > 0 {
    let c = trimmed[0]
    if c == '=' || c == '+' || c == '-' || c == '@' || c == '\t' || c == '\r' {
      "'" + raw
    } else {
      raw
    }
  } else {
    raw
  }
  @plugin_kit.csv_escape(guarded)
}

///|
/// Parse RFC-4180 CSV text (stripping optional UTF-8 BOM \uFEFF) into rows of fields.
pub fn parse_csv_rows(raw : String) -> Array[Array[String]] {
  let text = if raw.length() > 0 && raw[0] == '\u{FEFF}' {
    raw[1:].to_owned()
  } else {
    raw
  }
  let rows : Array[Array[String]] = []
  let mut cur_row : Array[String] = []
  let buf = StringBuilder::new()
  let mut in_quotes = false
  let chars = text.to_array()
  let len = chars.length()
  let mut i = 0

  while i < len {
    let c = chars[i]
    if in_quotes {
      if c == '"' {
        if i + 1 < len && chars[i + 1] == '"' {
          buf.write_char('"')
          i = i + 2
          continue
        } else {
          in_quotes = false
          i = i + 1
          continue
        }
      } else {
        buf.write_char(c)
        i = i + 1
        continue
      }
    } else if c == '"' {
      in_quotes = true
      i = i + 1
      continue
    } else if c == ',' {
      cur_row.push(buf.to_string().trim().to_owned())
      buf.reset()
      i = i + 1
      continue
    } else if c == '\r' {
      if i + 1 < len && chars[i + 1] == '\n' {
        i = i + 2
      } else {
        i = i + 1
      }
      cur_row.push(buf.to_string().trim().to_owned())
      buf.reset()
      let mut any_non_empty = false
      for f in cur_row {
        if f != "" {
          any_non_empty = true
          break
        }
      }
      if any_non_empty {
        rows.push(cur_row)
      }
      cur_row = []
      continue
    } else if c == '\n' {
      cur_row.push(buf.to_string().trim().to_owned())
      buf.reset()
      let mut any_non_empty = false
      for f in cur_row {
        if f != "" {
          any_non_empty = true
          break
        }
      }
      if any_non_empty {
        rows.push(cur_row)
      }
      cur_row = []
      i = i + 1
      continue
    } else {
      buf.write_char(c)
      i = i + 1
      continue
    }
  }
  let tail = buf.to_string().trim().to_owned()
  if tail != "" || cur_row.length() > 0 {
    cur_row.push(tail)
    let mut any_non_empty = false
    for f in cur_row {
      if f != "" {
        any_non_empty = true
        break
      }
    }
    if any_non_empty {
      rows.push(cur_row)
    }
  }
  rows
}

///|
/// Parse decimal money string (e.g. "100.50", "1000") into exact integer cents.
pub fn parse_yuan_to_cents(raw : String) -> Int64 {
  let s = raw.trim().to_owned()
  if s == "" {
    return 0L
  }
  let neg = s.has_prefix("-")
  let body = if neg || s.has_prefix("+") { s[1:].to_owned() } else { s }
  let parts = body.split(".").collect()
  let yuan_str = if parts.length() > 0 { parts[0].to_string() } else { "0" }
  let yuan = @string.parse_int64(if yuan_str == "" { "0" } else { yuan_str }) catch {
    _ => return 0L
  }
  let mut cents : Int64 = 0L
  if parts.length() > 1 {
    let frac = parts[1].to_string()
    if frac.length() == 1 {
      let d1 = @string.parse_int64(frac) catch { _ => 0L }
      cents = d1 * 10L
    } else if frac.length() >= 2 {
      let d2 = @string.parse_int64(frac[:2].to_owned()) catch { _ => 0L }
      cents = d2
    }
  }
  let total = yuan * 100L + cents
  if neg { -total } else { total }
}

///|
/// Format integer cents as decimal string (e.g. 10050 -> "100.50").
pub fn format_cents_str(cents : Int64) -> String {
  let neg = cents < 0L
  let abs_val = if neg { -cents } else { cents }
  let yuan = abs_val / 100L
  let rem = abs_val % 100L
  let rem_str = if rem < 10L { "0\{rem}" } else { "\{rem}" }
  if neg { "-\{yuan}.\{rem_str}" } else { "\{yuan}.\{rem_str}" }
}

///|
/// Check whether an RMA status counts as active in-flight (reserving order-line quota).
pub fn is_active_in_flight_status(status : String) -> Bool {
  match status {
    "pending_review"
    | "awaiting_return"
    | "partially_received"
    | "received"
    | "inspecting"
    | "pending_refund"
    | "pending_replacement"
    | "disputed" => true
    _ => false
  }
}

///|
/// Hash a verification code or invite token with SHA-256 hex.
pub fn hash_secret(raw : String) -> String {
  let normalized = raw.trim().to_owned()
  @plugin_kit.sha256_hex(@utf8.encode(normalized))
}
