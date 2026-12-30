///|
/// Business domain calculations for DooTask Quotes & Statements:
/// - Line & order-level discounts
/// - Multi-rate VAT tax separation (0% / 6% / 9% / 13% or custom)
/// - Internal cost, gross profit & gross margin calculation
/// - Tamper-proof SHA-256 content digest for customer confirmation
/// - Expiry & status validation

///|
pub fn round2(v : Double) -> Double {
  let scaled = v * 100.0
  let rounded = if scaled >= 0.0 {
    (scaled + 0.5).floor()
  } else {
    (scaled - 0.5).ceil()
  }
  let res = rounded / 100.0
  if res == 0.0 {
    0.0
  } else {
    res
  }
}

///|
pub fn clamp_double(v : Double, lo : Double, hi : Double) -> Double {
  if v < lo {
    lo
  } else if v > hi {
    hi
  } else {
    v
  }
}

///|
/// Format current UTC date as YYYY-MM-DD (note: @plugin_kit.format_date_utc takes ms Int64!).
pub fn today_iso_date() -> String {
  @plugin_kit.format_date_utc(@plugin_kit.now_ms())
}

///|
/// Format a future/past UTC date offset in days as YYYY-MM-DD.
pub fn offset_iso_date(days : Int32) -> String {
  let ms = @plugin_kit.now_ms() + days.to_int64() * 86_400_000L
  @plugin_kit.format_date_utc(ms)
}

///|
pub fn normalize_doc_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "statement" | "invoice" => "statement"
    _ => "quote"
  }
}

///|
pub fn normalize_currency(raw : String) -> String {
  match raw.trim().to_owned().to_upper() {
    "USD" => "USD"
    "EUR" => "EUR"
    "HKD" => "HKD"
    _ => "CNY"
  }
}

///|
pub fn currency_symbol(currency : String) -> String {
  match currency.to_upper() {
    "USD" => "$"
    "EUR" => "€"
    "HKD" => "HK$"
    _ => "¥"
  }
}

///|
pub fn normalize_discount_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "percent" => "percent"
    "amount" => "amount"
    _ => "none"
  }
}

///|
pub(all) struct ComputedLine {
  catalog_item_id : String
  code : String
  name : String
  spec : String
  unit : String
  quantity : Double
  unit_price : Double
  cost_price : Double
  discount_percent : Double
  tax_rate : Double
  line_subtotal : Double
  line_tax : Double
  line_total : Double
  line_cost : Double
}

///|
pub(all) struct QuoteCalculation {
  lines : Array[ComputedLine]
  subtotal_excl_tax : Double
  discount_total : Double
  tax_total : Double
  grand_total : Double
  cost_total : Double
  gross_profit : Double
  gross_margin : Double
}

///|
/// Compute multi-line totals with per-line discount, order-level discount,
/// proportional VAT separation, and internal cost & gross margin.
pub fn calculate_quote_totals(
  items : Array[QuoteItemInput],
  discount_type : String,
  discount_value : Double,
) -> QuoteCalculation {
  let dtype = normalize_discount_type(discount_type)
  let raw_subtotals : Array[Double] = []
  let line_discounts : Array[Double] = []
  let line_costs : Array[Double] = []
  let clean_items : Array[QuoteItemInput] = []

  let mut raw_subtotal_sum = 0.0
  let mut line_discount_sum = 0.0
  let mut cost_sum = 0.0

  for it in items {
    let qty = if it.quantity > 0.0 { it.quantity } else { 0.0 }
    let up = if it.unit_price >= 0.0 { it.unit_price } else { 0.0 }
    let cp = if it.cost_price >= 0.0 { it.cost_price } else { 0.0 }
    let disc_pct = clamp_double(it.discount_percent, 0.0, 100.0)
    let tax_rate = clamp_double(it.tax_rate, 0.0, 100.0)

    let gross = round2(qty * up)
    let l_disc = round2(gross * disc_pct / 100.0)
    let l_sub = round2(gross - l_disc)
    let l_cost = round2(qty * cp)

    clean_items.push({
      catalog_item_id: it.catalog_item_id.trim().to_owned(),
      code: it.code.trim().to_owned(),
      name: it.name.trim().to_owned(),
      spec: it.spec.trim().to_owned(),
      unit: if it.unit.trim().to_owned() == "" {
        "项"
      } else {
        it.unit.trim().to_owned()
      },
      quantity: qty,
      unit_price: up,
      cost_price: cp,
      discount_percent: disc_pct,
      tax_rate,
    })
    raw_subtotals.push(l_sub)
    line_discounts.push(l_disc)
    line_costs.push(l_cost)

    raw_subtotal_sum = round2(raw_subtotal_sum + l_sub)
    line_discount_sum = round2(line_discount_sum + l_disc)
    cost_sum = round2(cost_sum + l_cost)
  }

  let order_discount = match dtype {
    "percent" => {
      let pct = clamp_double(discount_value, 0.0, 100.0)
      round2(raw_subtotal_sum * pct / 100.0)
    }
    "amount" => {
      let amt = clamp_double(discount_value, 0.0, raw_subtotal_sum)
      round2(amt)
    }
    _ => 0.0
  }

  let ratio = if raw_subtotal_sum > 0.0 {
    order_discount / raw_subtotal_sum
  } else {
    0.0
  }

  let lines : Array[ComputedLine] = []
  let mut tax_sum = 0.0
  for i in 0..<clean_items.length() {
    let it = clean_items[i]
    let l_sub = raw_subtotals[i]
    let l_cost = line_costs[i]
    let taxable_base = if order_discount > 0.0 {
      round2(l_sub * (1.0 - ratio))
    } else {
      l_sub
    }
    let l_tax = round2(taxable_base * it.tax_rate / 100.0)
    let l_total = round2(taxable_base + l_tax)
    tax_sum = round2(tax_sum + l_tax)
    lines.push({
      catalog_item_id: it.catalog_item_id,
      code: it.code,
      name: it.name,
      spec: it.spec,
      unit: it.unit,
      quantity: it.quantity,
      unit_price: it.unit_price,
      cost_price: it.cost_price,
      discount_percent: it.discount_percent,
      tax_rate: it.tax_rate,
      line_subtotal: l_sub,
      line_tax: l_tax,
      line_total: l_total,
      line_cost: l_cost,
    })
  }

  let subtotal_excl_tax = round2(raw_subtotal_sum - order_discount)
  let discount_total = round2(line_discount_sum + order_discount)
  let grand_total = round2(subtotal_excl_tax + tax_sum)
  let gross_profit = round2(subtotal_excl_tax - cost_sum)
  let gross_margin = if subtotal_excl_tax > 0.0 {
    round2(gross_profit / subtotal_excl_tax * 100.0)
  } else {
    0.0
  }

  {
    lines,
    subtotal_excl_tax,
    discount_total,
    tax_total: tax_sum,
    grand_total,
    cost_total: cost_sum,
    gross_profit,
    gross_margin,
  }
}

///|
/// Format double to 2 decimal places deterministically for SHA-256 hashing & display.
pub fn fmt2(v : Double) -> String {
  let cents = (round2(v) * 100.0).to_int64()
  let neg = cents < 0L
  let abs_cents = if neg { -cents } else { cents }
  let whole = abs_cents / 100L
  let frac = abs_cents % 100L
  let frac_str = if frac < 10L {
    "0\{frac}"
  } else {
    "\{frac}"
  }
  if neg {
    "-\{whole}.\{frac_str}"
  } else {
    "\{whole}.\{frac_str}"
  }
}

///|
/// Compute deterministic SHA-256 tamper-proof content digest locked on confirmation.
pub fn compute_quote_sha256(
  quote : QuoteRecord,
  confirmed_by_name : String,
  confirmed_by_contact : String,
  confirmed_at : Int64,
) -> String {
  let buf = StringBuilder()
  buf.write_string("DOOTASK-QUOTES-V1|")
  buf.write_string(quote.quote_no)
  buf.write_string("|v")
  buf.write_string(quote.version.to_string())
  buf.write_string("|")
  buf.write_string(quote.doc_type)
  buf.write_string("|")
  buf.write_string(quote.title)
  buf.write_string("|")
  buf.write_string(quote.customer_name)
  buf.write_string("|")
  buf.write_string(quote.currency)
  buf.write_string("|")
  buf.write_string(quote.discount_type)
  buf.write_string(":")
  buf.write_string(fmt2(quote.discount_value))
  buf.write_string("|sub=")
  buf.write_string(fmt2(quote.subtotal_excl_tax))
  buf.write_string("|tax=")
  buf.write_string(fmt2(quote.tax_total))
  buf.write_string("|grand=")
  buf.write_string(fmt2(quote.grand_total))
  buf.write_string("|valid=")
  buf.write_string(quote.valid_until)
  buf.write_string("|terms=")
  buf.write_string(quote.terms)
  buf.write_string("|confirmedBy=")
  buf.write_string(confirmed_by_name)
  buf.write_string("|contact=")
  buf.write_string(confirmed_by_contact)
  buf.write_string("|at=")
  buf.write_string(confirmed_at.to_string())
  for it in quote.items {
    buf.write_string("|LINE:")
    buf.write_string(it.code)
    buf.write_string(";")
    buf.write_string(it.name)
    buf.write_string(";")
    buf.write_string(it.unit)
    buf.write_string(";")
    buf.write_string(fmt2(it.quantity))
    buf.write_string(";")
    buf.write_string(fmt2(it.unit_price))
    buf.write_string(";")
    buf.write_string(fmt2(it.discount_percent))
    buf.write_string(";")
    buf.write_string(fmt2(it.tax_rate))
    buf.write_string(";")
    buf.write_string(fmt2(it.line_total))
  }
  @plugin_kit.sha256_hex(@utf8.encode(buf.to_string()))
}

///|
/// Check whether a quote is expired at the given timestamp (ms) & UTC date.
pub fn is_quote_expired(
  quote : QuoteRecord,
  now_ms : Int64,
  today_date : String,
) -> Bool {
  if quote.status == "confirmed" || quote.status == "void" {
    return false
  }
  if quote.status == "expired" {
    return true
  }
  if quote.share_expires_at > 0L && now_ms > quote.share_expires_at {
    return true
  }
  if quote.valid_until != "" &&
    quote.valid_until.length() == 10 &&
    today_date > quote.valid_until {
    return true
  }
  false
}
