///|
/// Pure business domain logic: VAT price/tax separation, policy soft-limit evaluation,
/// advance loan offset net calculation, bank card masking, and millisecond UTC/PRC date helpers.

///|
const PRC_OFFSET_MS : Int64 = 8L * 3_600_000L

///|
pub fn round_money(n : Double) -> Double {
  let scaled = (n * 100.0).round()
  let res = scaled / 100.0
  if res == 0.0 {
    0.0
  } else {
    res
  }
}

///|
/// Format PRC (UTC+8) date `YYYY-MM-DD` passing millisecond timestamp strictly to `@plugin_kit.format_date_utc`.
pub fn today_iso_date(now_ms~ : Int64 = @plugin_kit.now_ms()) -> String {
  @plugin_kit.format_date_utc(now_ms + PRC_OFFSET_MS)
}

///|
/// Current month prefix `YYYY-MM` in PRC timezone.
pub fn current_month_prefix(now_ms~ : Int64 = @plugin_kit.now_ms()) -> String {
  let d = today_iso_date(now_ms~)
  if d.length() >= 7 {
    d[:7].to_owned()
  } else {
    d
  }
}

///|
/// Format any unix millisecond timestamp to PRC `YYYY-MM-DD`.
pub fn format_prc_date(ts_ms : Int64) -> String {
  @plugin_kit.format_date_utc(ts_ms + PRC_OFFSET_MS)
}

///|
pub fn normalize_category(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "travel" => "travel"
    "hotel" => "hotel"
    "meal" => "meal"
    "office" => "office"
    "software" => "software"
    "procurement" => "procurement"
    _ => "other"
  }
}

///|
pub fn normalize_invoice_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "vat_special" => "vat_special"
    "vat_normal" => "vat_normal"
    "none" => "none"
    _ => "vat_normal"
  }
}

///|
pub fn normalize_invoice_no(raw : String) -> String {
  let buf = StringBuilder()
  let trimmed = raw.trim().to_owned()
  for ch in trimmed {
    if ch != ' ' && ch != '\t' && ch != '\r' && ch != '\n' {
      buf.write_char(ch)
    }
  }
  buf.to_string().to_upper()
}

///|
/// Mask bank account number keeping first 4 and last 4 visible (e.g. `6222 **** **** 8842`).
pub fn mask_bank_card(raw : String) -> String {
  let cleaned = raw.trim().to_owned()
  if cleaned == "" {
    return ""
  }
  let chars : Array[Char] = []
  for ch in cleaned {
    if ch != ' ' && ch != '-' {
      chars.push(ch)
    }
  }
  let n = chars.length()
  if n <= 4 {
    return "****"
  }
  if n <= 8 {
    let buf = StringBuilder()
    buf.write_string("**** ")
    for i in (n - 4)..<n {
      buf.write_char(chars[i])
    }
    return buf.to_string()
  }
  let buf = StringBuilder()
  for i in 0..<4 {
    buf.write_char(chars[i])
  }
  buf.write_string(" **** **** ")
  for i in (n - 4)..<n {
    buf.write_char(chars[i])
  }
  buf.to_string()
}

///|
pub(all) struct TaxBreakdown {
  amount_excl_tax : Double
  tax_amount : Double
  deductible_tax : Double
}

///|
/// Compute VAT price/tax separation from tax-inclusive amount, invoice type, and tax rate (%).
/// - `amount_excl_tax = round2(amount / (1 + rate / 100))`
/// - `tax_amount = round2(amount - amount_excl_tax)`
/// - `deductible_tax = tax_amount` ONLY when `invoice_type == "vat_special"`, else `0.0`.
pub fn compute_tax_breakdown(
  amount : Double,
  invoice_type : String,
  tax_rate : Double,
) -> TaxBreakdown {
  let gross = if amount < 0.0 { 0.0 } else { round_money(amount) }
  let itype = normalize_invoice_type(invoice_type)
  let rate = if itype == "none" || tax_rate <= 0.0 {
    0.0
  } else if tax_rate > 100.0 {
    100.0
  } else {
    tax_rate
  }
  if rate <= 0.0 {
    return { amount_excl_tax: gross, tax_amount: 0.0, deductible_tax: 0.0 }
  }
  let excl = round_money(gross / (1.0 + rate / 100.0))
  let tax = round_money(gross - excl)
  let deductible = if itype == "vat_special" { tax } else { 0.0 }
  { amount_excl_tax: excl, tax_amount: tax, deductible_tax: deductible }
}

///|
pub(all) struct EvaluatedItem {
  category : String
  expense_date : String
  description : String
  amount : Double
  invoice_type : String
  tax_rate : Double
  amount_excl_tax : Double
  tax_amount : Double
  deductible_tax : Double
  invoice_no : String
  is_over_limit : Bool
  over_limit_delta : Double
  policy_limit : Double
}

///|
pub(all) struct ClaimEvaluation {
  items : Array[EvaluatedItem]
  total_amount : Double
  net_excl_tax : Double
  deductible_tax : Double
  has_over_limit : Bool
  over_limit_amount : Double
}

///|
/// Evaluate all expense items against active policies (`per_item` and `daily`) and compute totals.
pub fn evaluate_claim_items(
  inputs : Array[ExpenseItemInput],
  policies : Array[ExpensePolicy],
) -> ClaimEvaluation {
  let policy_map : Map[String, ExpensePolicy] = Map([])
  for p in policies {
    if p.enabled && p.max_amount > 0.0 {
      policy_map[normalize_category(p.category)] = p
    }
  }

  // First pass: sum daily totals per (category, expense_date) for daily-limit policies
  let daily_sums : Map[String, Double] = Map([])
  for item in inputs {
    let cat = normalize_category(item.category)
    let key = "\{cat}|\{item.expense_date.trim().to_owned()}"
    let prev = daily_sums.get(key).unwrap_or(0.0)
    daily_sums[key] = round_money(prev + round_money(item.amount))
  }

  let daily_over_counted : Map[String, Bool] = Map([])
  let evaluated : Array[EvaluatedItem] = []
  let mut total_amount = 0.0
  let mut net_excl_tax = 0.0
  let mut deductible_tax = 0.0
  let mut has_over_limit = false
  let mut over_limit_amount = 0.0

  for item in inputs {
    let cat = normalize_category(item.category)
    let date_str = item.expense_date.trim().to_owned()
    let gross = round_money(item.amount)
    let itype = normalize_invoice_type(item.invoice_type)
    let rate = if itype == "none" || item.tax_rate < 0.0 {
      0.0
    } else {
      item.tax_rate
    }
    let tax = compute_tax_breakdown(gross, itype, rate)
    let inv_no = normalize_invoice_no(item.invoice_no)

    let mut is_over = false
    let mut delta = 0.0
    let mut pol_limit = 0.0

    match policy_map.get(cat) {
      Some(pol) => {
        pol_limit = pol.max_amount
        if pol.limit_type == "daily" {
          let key = "\{cat}|\{date_str}"
          let day_sum = daily_sums.get(key).unwrap_or(gross)
          if day_sum > pol.max_amount + 0.0001 {
            is_over = true
            delta = round_money(day_sum - pol.max_amount)
            has_over_limit = true
            if !daily_over_counted.contains(key) {
              daily_over_counted[key] = true
              over_limit_amount = round_money(over_limit_amount + delta)
            }
          }
        } else if gross > pol.max_amount + 0.0001 {
          is_over = true
          delta = round_money(gross - pol.max_amount)
          has_over_limit = true
          over_limit_amount = round_money(over_limit_amount + delta)
        }
      }
      None => ()
    }

    total_amount = round_money(total_amount + gross)
    net_excl_tax = round_money(net_excl_tax + tax.amount_excl_tax)
    deductible_tax = round_money(deductible_tax + tax.deductible_tax)

    evaluated.push({
      category: cat,
      expense_date: date_str,
      description: item.description.trim().to_owned(),
      amount: gross,
      invoice_type: itype,
      tax_rate: rate,
      amount_excl_tax: tax.amount_excl_tax,
      tax_amount: tax.tax_amount,
      deductible_tax: tax.deductible_tax,
      invoice_no: inv_no,
      is_over_limit: is_over,
      over_limit_delta: delta,
      policy_limit: pol_limit,
    })
  }

  {
    items: evaluated,
    total_amount,
    net_excl_tax,
    deductible_tax,
    has_over_limit,
    over_limit_amount,
  }
}

///|
/// Calculate net payout after advance loan offset:
/// - `net_payout > 0`: company pays employee (`公司应补付`)
/// - `net_payout < 0`: employee refunds company (`员工应退回`, abs value)
/// - `net_payout == 0`: exact offset (`刚好冲平`)
pub fn compute_loan_offset_net(
  total_amount : Double,
  loan_offset_amount : Double,
) -> Double {
  let offset = if loan_offset_amount < 0.0 {
    0.0
  } else {
    round_money(loan_offset_amount)
  }
  round_money(round_money(total_amount) - offset)
}

///|
pub fn parse_approvers_json(raw : String) -> Array[ApproverStep] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  let out : Array[ApproverStep] = []
  match parsed {
    Array(items) =>
      for item in items {
        if item is Object(m) {
          let uid = json_int(m, "userid", 0)
          if uid > 0 {
            let nick = json_str(m, "nickname", "用户#\{uid}")
            let avatar = json_str(m, "avatar", "")
            out.push({ userid: uid, nickname: nick, avatar })
          }
        }
      }
    _ => ()
  }
  out
}

///|
pub fn serialize_approvers_json(approvers : Array[ApproverStep]) -> String {
  Json::array(approvers.map(fn(a) { a.to_json() })).stringify()
}

///|
pub fn category_label_zh(cat : String) -> String {
  match cat {
    "travel" => "差旅交通"
    "hotel" => "酒店住宿"
    "meal" => "业务餐饮"
    "office" => "办公用品"
    "software" => "软件云服务"
    "procurement" => "采购外包"
    _ => "其他费用"
  }
}

///|
pub fn category_label_en(cat : String) -> String {
  match cat {
    "travel" => "Travel"
    "hotel" => "Hotel"
    "meal" => "Meal"
    "office" => "Office"
    "software" => "Software & Cloud"
    "procurement" => "Procurement"
    _ => "Other"
  }
}

///|
pub fn format_money_plain(amount : Double, currency~ : String = "CNY") -> String {
  let sym = match currency {
    "USD" => "$"
    "EUR" => "€"
    "HKD" => "HK$"
    _ => "¥"
  }
  let cents = (amount * 100.0).round().to_int64()
  let neg = cents < 0L
  let abs_cents = if neg { -cents } else { cents }
  let whole = abs_cents / 100L
  let frac = abs_cents % 100L
  let frac_str = if frac < 10L { "0\{frac}" } else { "\{frac}" }
  let sign = if neg { "-" } else { "" }
  "\{sign}\{sym}\{whole}.\{frac_str}"
}

///|
pub fn truncate_plain_text(raw : String, max_chars : Int) -> String {
  let cleaned = raw
    .replace_all(old="\r", new=" ")
    .replace_all(old="\n", new=" ")
    .trim()
    .to_owned()
  let buf = StringBuilder()
  let mut count = 0
  let mut truncated = false
  for ch in cleaned {
    if count >= max_chars {
      truncated = true
      break
    }
    buf.write_char(ch)
    count += 1
  }
  if truncated {
    buf.write_string("…")
  }
  buf.to_string()
}

///|
pub fn is_valid_upload_invoice(ext : String) -> Bool {
  match ext.to_lower() {
    ".jpg" | ".jpeg" | ".png" | ".webp" | ".pdf" => true
    _ => false
  }
}
