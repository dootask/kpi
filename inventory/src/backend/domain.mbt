///|
/// Pure business domain logic: moving weighted average costing, gross profit calculation,
/// XSS & spreadsheet formula-injection guards, SKU normalization, and millisecond date helpers.

///|
pub const MS_PER_DAY : Int64 = 86_400_000L

///|
pub fn round2(v : Double) -> Double {
  let scaled = v * 100.0
  let rounded = if scaled >= 0.0 {
    (scaled + 0.5).floor()
  } else {
    (scaled - 0.5).ceil()
  }
  rounded / 100.0
}

///|
pub fn round4(v : Double) -> Double {
  let scaled = v * 10000.0
  let rounded = if scaled >= 0.0 {
    (scaled + 0.5).floor()
  } else {
    (scaled - 0.5).ceil()
  }
  rounded / 10000.0
}

///|
/// Moving weighted average unit cost formula on purchase inbound:
///   new_avg = (before_qty * old_avg_cost + in_qty * in_unit_price) / (before_qty + in_qty)
/// If before_qty <= 0, the new average cost is simply in_unit_price.
pub fn calc_moving_avg_cost(
  before_qty : Double,
  old_avg_cost : Double,
  in_qty : Double,
  in_unit_price : Double,
) -> Double {
  if in_qty <= 0.0 {
    return round4(old_avg_cost)
  }
  let effective_before = if before_qty > 0.0 { before_qty } else { 0.0 }
  let total_qty = effective_before + in_qty
  if total_qty <= 0.0 {
    return round4(in_unit_price)
  }
  let total_cost = effective_before * old_avg_cost + in_qty * in_unit_price
  round4(total_cost / total_qty)
}

///|
/// Compute (line_amount, line_cost, line_profit) for a sales/issue outbound line.
pub fn calc_sale_line(
  qty : Double,
  unit_price : Double,
  cost_price : Double,
) -> (Double, Double, Double) {
  let amount = round2(qty * unit_price)
  let cost = round2(qty * cost_price)
  let profit = round2(amount - cost)
  (amount, cost, profit)
}

///|
/// Compute gross profit margin percentage (0..100).
pub fn calc_profit_margin(profit : Double, revenue : Double) -> Double {
  if revenue <= 0.0 {
    return 0.0
  }
  round2(profit / revenue * 100.0)
}

///|
/// True when an active SKU has a safety threshold > 0 and total_stock < min_stock.
pub fn is_low_stock(
  total_stock : Double,
  min_stock : Double,
  is_active : Bool,
) -> Bool {
  is_active && min_stock > 0.0 && total_stock < min_stock
}

///|
/// True when an active SKU has a max threshold > 0 and total_stock > max_stock.
pub fn is_over_stock(
  total_stock : Double,
  max_stock : Double,
  is_active : Bool,
) -> Bool {
  is_active && max_stock > 0.0 && total_stock > max_stock
}

///|
/// Format UTC date string (YYYY-MM-DD) for today using millisecond timestamp.
pub fn today_iso_date() -> String {
  @plugin_kit.format_date_utc(@plugin_kit.now_ms())
}

///|
/// Format UTC date string (YYYY-MM-DD) for `days_ago` days before `base_ms`.
/// Strictly passes milliseconds (`Int64`) to `@plugin_kit.format_date_utc`.
pub fn date_days_ago_ms(base_ms : Int64, days_ago : Int32) -> String {
  let target_ms = base_ms - days_ago.to_int64() * MS_PER_DAY
  @plugin_kit.format_date_utc(target_ms)
}

///|
/// Normalize SKU code (trim & uppercase).
pub fn normalize_sku_code(raw : String) -> String {
  raw.trim().to_owned().to_upper()
}

///|
/// Detect dangerous XSS / HTML injection patterns.
pub fn contains_xss(raw : String) -> Bool {
  let lower = raw.to_lower()
  lower.contains("<script") ||
  lower.contains("</script") ||
  lower.contains("javascript:") ||
  lower.contains("vbscript:") ||
  lower.contains("onerror=") ||
  lower.contains("onload=") ||
  lower.contains("onclick=") ||
  lower.contains("onmouseover=") ||
  lower.contains("<iframe") ||
  lower.contains("<svg") ||
  lower.contains("<object") ||
  lower.contains("<embed") ||
  lower.contains("<img")
}

///|
/// Validate safe text input: rejects XSS payloads and enforces length limits.
pub fn validate_safe_text(
  field : String,
  raw : String,
  max_len~ : Int = 200,
) -> String raise @plugin_kit.ApiFail {
  let trimmed = raw.trim().to_owned()
  if contains_xss(trimmed) {
    raise @plugin_kit.BadRequest(
      "XSS_REJECTED",
      "字段 \{field} 包含非法脚本或 HTML 标签，已拦截",
    )
  }
  if trimmed.length() > max_len {
    raise @plugin_kit.BadRequest(
      "FIELD_TOO_LONG",
      "字段 \{field} 长度不能超过 \{max_len} 个字符",
    )
  }
  trimmed
}

///|
/// Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR) on batch import.
/// Rejects XSS payloads immediately.
pub fn sanitize_import_cell(
  field : String,
  raw : String,
  max_len~ : Int = 200,
) -> String raise @plugin_kit.ApiFail {
  let mut s = validate_safe_text(field, raw, max_len~)
  while s.length() > 0 {
    let ch = s[0]
    if ch == '=' || ch == '+' || ch == '@' || ch == '\t' || ch == '\r' || ch == '\'' {
      s = s[1:].to_owned().trim().to_owned()
    } else if ch == '-' {
      // Allow negative numbers only if the entire string parses as a number; otherwise strip formula prefix
      let is_num = try {
        let _ = @string.parse_double(s)
        true
      } catch {
        _ => false
      }
      if is_num {
        break
      } else {
        s = s[1:].to_owned().trim().to_owned()
      }
    } else {
      break
    }
  }
  s
}

///|
/// Validate YYYY-MM-DD date string or fallback to today.
pub fn normalize_biz_date(raw : String) -> String {
  let t = raw.trim().to_owned()
  if t.length() == 10 && t[4] == '-' && t[7] == '-' {
    t
  } else {
    today_iso_date()
  }
}

///|
/// Order number prefix per order type.
pub fn order_type_prefix(order_type : String) -> String {
  match order_type {
    "purchase_in" => "PO"
    "sale_out" => "SO"
    "transfer" => "TR"
    "stocktake" => "ST"
    _ => "IO"
  }
}

///|
pub fn order_type_label_zh(order_type : String) -> String {
  match order_type {
    "purchase_in" => "采购入库"
    "sale_out" => "销售出库"
    "transfer" => "跨仓调拨"
    "transfer_out" => "调拨出库"
    "transfer_in" => "调拨入库"
    "stocktake" => "库存盘点"
    "stocktake_gain" => "盘盈入库"
    "stocktake_loss" => "盘亏出库"
    _ => order_type
  }
}

///|
pub fn is_valid_order_type(order_type : String) -> Bool {
  order_type == "purchase_in" ||
  order_type == "sale_out" ||
  order_type == "transfer" ||
  order_type == "stocktake"
}

///|
pub fn is_valid_partner_type(pt : String) -> Bool {
  pt == "supplier" || pt == "customer" || pt == "both"
}
