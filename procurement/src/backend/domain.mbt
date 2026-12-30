///|
/// Pure business domain calculations for Procurement:
/// - Monetary rounding & tax totals
/// - Multi-supplier quote comparison matrix (lowest price & historical price delta %)
/// - Supplier composite performance scoring & S/A/B/C tier calculation
/// - ISO date arithmetic & AP overdue computation

///|
pub fn round2(v : Double) -> Double {
  (v * 100.0).round() / 100.0
}

///|
pub fn round1(v : Double) -> Double {
  (v * 10.0).round() / 10.0
}

///|
pub fn today_iso_date() -> String {
  // Use UTC+8 business day
  let ms = @plugin_kit.now_ms() + 8L * 3_600_000L
  @plugin_kit.format_date_utc(ms)
}

///|
pub fn parse_ymd(date_str : String) -> (Int32, Int32, Int32)? {
  let trimmed = date_str.trim().to_owned()
  if trimmed.length() < 10 {
    return None
  }
  let y = @string.parse_int(trimmed[:4].to_owned()) catch { _ => return None }
  let m = @string.parse_int(trimmed[5:7].to_owned()) catch { _ => return None }
  let d = @string.parse_int(trimmed[8:10].to_owned()) catch { _ => return None }
  if y < 1970 || m < 1 || m > 12 || d < 1 || d > 31 {
    return None
  }
  Some((y, m, d))
}

///|
pub fn add_days_iso(date_str : String, days : Int32) -> String {
  match parse_ymd(date_str) {
    None => date_str
    Some((y, m, d)) => {
      let base_ms = @plugin_kit.datetime_to_unix_ms(y, m, d)
      let target_ms = base_ms + days.to_int64() * 86_400_000L
      @plugin_kit.format_date_utc(target_ms)
    }
  }
}

///|
pub fn days_between_iso(from_date : String, to_date : String) -> Int32 {
  match (parse_ymd(from_date), parse_ymd(to_date)) {
    (Some((y1, m1, d1)), Some((y2, m2, d2))) => {
      let ms1 = @plugin_kit.datetime_to_unix_ms(y1, m1, d1)
      let ms2 = @plugin_kit.datetime_to_unix_ms(y2, m2, d2)
      ((ms2 - ms1) / 86_400_000L).to_int()
    }
    _ => 0
  }
}

///|
pub fn compute_tax_totals(
  subtotal : Double,
  tax_rate : Double,
) -> (Double, Double, Double) {
  let clean_sub = round2(if subtotal < 0.0 { 0.0 } else { subtotal })
  let clean_rate = if tax_rate < 0.0 { 0.0 } else if tax_rate > 100.0 { 100.0 } else { tax_rate }
  let tax = round2(clean_sub * clean_rate / 100.0)
  let total = round2(clean_sub + tax)
  (clean_sub, tax, total)
}

///|
/// Calculate supplier composite performance score, 5-star score, and S/A/B/C tier.
/// Weights: On-Time Delivery 40% + QC Pass Rate 40% + Service Score (normalized to 100) 20%.
pub fn compute_supplier_rating(
  on_time_rate : Double,
  qc_pass_rate : Double,
  service_score : Double,
) -> (Double, Double, String) {
  let clamped_ot = if on_time_rate < 0.0 { 0.0 } else if on_time_rate > 100.0 { 100.0 } else { on_time_rate }
  let clamped_qc = if qc_pass_rate < 0.0 { 0.0 } else if qc_pass_rate > 100.0 { 100.0 } else { qc_pass_rate }
  let clamped_svc = if service_score < 1.0 { 1.0 } else if service_score > 5.0 { 5.0 } else { service_score }
  let svc_100 = clamped_svc * 20.0
  let score = round1(clamped_ot * 0.4 + clamped_qc * 0.4 + svc_100 * 0.2)
  let stars = round1(score / 20.0)
  let tier = if score >= 92.0 {
    "S"
  } else if score >= 82.0 {
    "A"
  } else if score >= 70.0 {
    "B"
  } else {
    "C"
  }
  (score, stars, tier)
}

///|
/// Compute percentage change from historical reference price.
/// Returns Some(deltaPercent), e.g., -4.5 means 4.5% cheaper than history.
pub fn compute_price_delta_percent(
  unit_price : Double,
  historical_price : Double?,
) -> Double? {
  match historical_price {
    Some(hist) if hist > 0.0 => Some(round1((unit_price - hist) / hist * 100.0))
    _ => None
  }
}

///|
/// Build multi-supplier quote comparison matrix with automatic lowest-price flags
/// per item and for total amount, plus historical price lookup and delta percentage.
pub fn build_quote_comparison_matrix(
  pr_items : Array[PrItem],
  quotes : Array[SupplierQuote],
  history_map : Map[String, PriceHistoryItem],
) -> QuoteComparisonMatrix {
  let mut lowest_total_quote_id = ""
  let mut lowest_total_amount : Double? = None
  for q in quotes {
    if q.total_amount > 0.0 {
      match lowest_total_amount {
        None => {
          lowest_total_amount = Some(q.total_amount)
          lowest_total_quote_id = q.id
        }
        Some(cur) =>
          if q.total_amount < cur {
            lowest_total_amount = Some(q.total_amount)
            lowest_total_quote_id = q.id
          }
      }
    }
  }

  let rows : Array[QuoteCompareRow] = []
  for item in pr_items {
    let key = item.item_name.trim().to_owned().to_lower()
    let hist = history_map.get(key)
    let hist_price : Double? = match hist {
      Some(h) if h.unit_price > 0.0 => Some(h.unit_price)
      _ => None
    }
    let hist_supplier = match hist {
      Some(h) => h.supplier_name
      None => ""
    }
    let hist_date = match hist {
      Some(h) => h.purchased_at
      None => ""
    }

    // Find lowest unit price across all quotes for this PR line item
    let mut min_price : Double? = None
    for q in quotes {
      for qi in q.items {
        if qi.pr_item_id == item.id && qi.unit_price > 0.0 {
          match min_price {
            None => min_price = Some(qi.unit_price)
            Some(cur) => if qi.unit_price < cur { min_price = Some(qi.unit_price) }
          }
        }
      }
    }

    let cells : Array[QuoteCompareCell] = []
    for q in quotes {
      let mut matched : SupplierQuoteItem? = None
      for qi in q.items {
        if qi.pr_item_id == item.id {
          matched = Some(qi)
          break
        }
      }
      match matched {
        Some(qi) => {
          let is_lowest = match min_price {
            Some(mp) => qi.unit_price > 0.0 && (qi.unit_price - mp).abs() < 0.005
            None => false
          }
          cells.push({
            quote_id: q.id,
            supplier_id: q.supplier_id,
            supplier_name: q.supplier_name,
            unit_price: qi.unit_price,
            line_total: qi.line_total,
            is_lowest,
            history_delta_percent: compute_price_delta_percent(
              qi.unit_price,
              hist_price,
            ),
          })
        }
        None =>
          cells.push({
            quote_id: q.id,
            supplier_id: q.supplier_id,
            supplier_name: q.supplier_name,
            unit_price: 0.0,
            line_total: 0.0,
            is_lowest: false,
            history_delta_percent: None,
          })
      }
    }

    rows.push({
      pr_item_id: item.id,
      item_name: item.item_name,
      spec: item.spec,
      unit: item.unit,
      quantity: item.quantity,
      estimated_unit_price: item.estimated_unit_price,
      historical_price: hist_price,
      historical_supplier: hist_supplier,
      historical_date: hist_date,
      lowest_unit_price: min_price,
      cells,
    })
  }

  { lowest_total_quote_id, lowest_total_amount, rows }
}

///|
pub fn compute_ap_status_and_overdue(
  total_amount : Double,
  paid_amount : Double,
  due_date : String,
  today : String,
) -> (String, Int32) {
  let unpaid = round2(total_amount - paid_amount)
  if unpaid <= 0.005 {
    return ("paid", 0)
  }
  let diff = days_between_iso(due_date, today)
  if diff > 0 {
    return ("overdue", diff)
  }
  if paid_amount > 0.005 {
    return ("partial", 0)
  }
  ("unpaid", 0)
}

///|
pub fn validate_urgency(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "urgent" => "urgent"
    "critical" => "critical"
    _ => "normal"
  }
}

///|
pub fn validate_supplier_category(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "it_hardware" | "office" | "software" | "marketing" | "industrial" | "service" =>
      raw.trim().to_owned().to_lower()
    _ => "office"
  }
}

///|
pub fn validate_supplier_tier(raw : String) -> String {
  match raw.trim().to_owned().to_upper() {
    "S" | "A" | "B" | "C" => raw.trim().to_owned().to_upper()
    _ => "A"
  }
}

///|
pub fn validate_payment_method(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "bank_transfer" | "check" | "corporate_card" | "other" =>
      raw.trim().to_owned().to_lower()
    _ => "bank_transfer"
  }
}

///|
pub fn validate_rma_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "return_refund" | "price_deduction" | "replacement" =>
      raw.trim().to_owned().to_lower()
    _ => "return_refund"
  }
}

///|
pub fn validate_invoice_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "vat_special" | "vat_normal" => raw.trim().to_owned().to_lower()
    _ => "vat_special"
  }
}

///|
/// Supplier rating with RMA quality penalty: each confirmed/completed RMA deducts
/// 3.0 points from effective QC pass rate (capped at 25.0 points).
pub fn compute_supplier_rating_with_rma(
  on_time_rate : Double,
  qc_pass_rate : Double,
  service_score : Double,
  rma_count : Int32,
) -> (Double, Double, Double, Double, String) {
  let raw_penalty = if rma_count > 0 {
    rma_count.to_double() * 3.0
  } else {
    0.0
  }
  let penalty = round1(if raw_penalty > 25.0 { 25.0 } else { raw_penalty })
  let effective_qc = round1(
    if qc_pass_rate - penalty < 0.0 { 0.0 } else { qc_pass_rate - penalty },
  )
  let (score, stars, tier) = compute_supplier_rating(
    on_time_rate, effective_qc, service_score,
  )
  (effective_qc, penalty, score, stars, tier)
}

///|
/// Match an approval tier by purchase request estimated total.
/// Tiers should be ordered by sort_order / min_amount ascending.
pub fn match_approval_tier(
  amount : Double,
  tiers : Array[ApprovalTier],
) -> ApprovalTier? {
  let clean_amt = if amount < 0.0 { 0.0 } else { amount }
  let enabled_tiers : Array[ApprovalTier] = []
  for t in tiers {
    if t.enabled && t.steps.length() > 0 {
      enabled_tiers.push(t)
    }
  }
  if enabled_tiers.is_empty() {
    return None
  }
  for t in enabled_tiers {
    let lower_ok = clean_amt >= t.min_amount
    let upper_ok = t.max_amount < 0.0 || clean_amt <= t.max_amount
    if lower_ok && upper_ok {
      return Some(t)
    }
  }
  Some(enabled_tiers[enabled_tiers.length() - 1])
}

///|
/// Compute three-way matching summary (PO ordered vs GRN received vs Invoices received),
/// factoring in confirmed RMA deductions against net payable amount.
pub fn compute_three_way_match(
  ordered_amount : Double,
  received_amount : Double,
  invoiced_amount : Double,
  rma_deduction_amount : Double,
) -> ThreeWayMatchSummary {
  let ordered = round2(if ordered_amount < 0.0 { 0.0 } else { ordered_amount })
  let received = round2(if received_amount < 0.0 { 0.0 } else { received_amount })
  let invoiced = round2(if invoiced_amount < 0.0 { 0.0 } else { invoiced_amount })
  let rma_ded = round2(
    if rma_deduction_amount < 0.0 {
      0.0
    } else if rma_deduction_amount > ordered {
      ordered
    } else {
      rma_deduction_amount
    },
  )
  let net_payable = round2(
    if ordered - rma_ded < 0.0 { 0.0 } else { ordered - rma_ded },
  )
  let pending_inv = round2(
    if net_payable - invoiced < 0.0 { 0.0 } else { net_payable - invoiced },
  )
  let received_pct = if ordered > 0.0 {
    let p = received / ordered * 100.0
    round1(if p > 100.0 { 100.0 } else { p })
  } else {
    0.0
  }
  let invoiced_pct = if net_payable > 0.0 {
    let p = invoiced / net_payable * 100.0
    round1(if p > 100.0 { 100.0 } else { p })
  } else if invoiced > 0.0 {
    100.0
  } else {
    0.0
  }
  let match_status = if invoiced > net_payable + 1.0 {
    "over_invoiced"
  } else if invoiced <= 0.005 {
    "pending"
  } else if (invoiced - net_payable).abs() <= 1.0 &&
    received + 1.0 >= net_payable {
    "matched"
  } else {
    "partial"
  }
  {
    ordered_amount: ordered,
    received_amount: received,
    invoiced_amount: invoiced,
    rma_deduction_amount: rma_ded,
    net_payable_amount: net_payable,
    pending_invoice_amount: pending_inv,
    received_percent: received_pct,
    invoiced_percent: invoiced_pct,
    match_status,
  }
}

///|
/// Compute bid comparison savings for a single PR:
/// - If >= 2 supplier quotes exist: compare highest quote total vs selected (or lowest) quote total.
/// - Otherwise if a PR has a linked PO and estimated total > 0: compare estimated total (tax-inclusive) vs PO total.
pub fn compute_bid_savings(
  quotes : Array[SupplierQuote],
  estimated_total : Double,
  po_total : Double,
) -> (Double, Double, Double) {
  if quotes.length() >= 2 {
    let mut highest = 0.0
    let mut lowest = -1.0
    let mut selected = -1.0
    for q in quotes {
      if q.total_amount > highest {
        highest = q.total_amount
      }
      if q.total_amount > 0.0 && (lowest < 0.0 || q.total_amount < lowest) {
        lowest = q.total_amount
      }
      if q.is_selected && q.total_amount > 0.0 {
        selected = q.total_amount
      }
    }
    let awarded = if selected > 0.0 {
      selected
    } else if lowest > 0.0 {
      lowest
    } else {
      highest
    }
    let saving = round2(if highest - awarded > 0.0 { highest - awarded } else { 0.0 })
    return (round2(highest), round2(awarded), saving)
  }
  if po_total > 0.0 && estimated_total > 0.0 {
    // Compare estimated budget (with standard 13% tax if PR estimated is pre-tax, or direct if higher)
    let est_incl = round2(estimated_total * 1.13)
    if est_incl > po_total {
      return (est_incl, round2(po_total), round2(est_incl - po_total))
    }
  }
  (0.0, 0.0, 0.0)
}
