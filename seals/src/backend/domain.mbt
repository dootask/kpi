///|
/// Pure business domain rules for Seals & Stamping Ledger:
/// enum normalization, anti-counterfeit serial formatting, outing overdue & duration calculation,
/// and PRC timezone date helpers (strictly passing millisecond Int64 to `@plugin_kit.format_date_utc`).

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
/// Format PRC (UTC+8) date `YYYY-MM-DD`, passing millisecond Int64 strictly to `@plugin_kit.format_date_utc`.
pub fn today_iso_date(now_ms~ : Int64 = @plugin_kit.now_ms()) -> String {
  @plugin_kit.format_date_utc(now_ms + PRC_OFFSET_MS)
}

///|
/// Current PRC year (e.g. 2026) from millisecond timestamp.
pub fn current_prc_year(now_ms~ : Int64 = @plugin_kit.now_ms()) -> Int32 {
  let dt = @plugin_kit.unix_ms_to_datetime(now_ms + PRC_OFFSET_MS)
  dt.year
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
pub fn pad4(n : Int32) -> String {
  let s = n.to_string()
  if s.length() >= 4 {
    s
  } else if s.length() == 3 {
    "0" + s
  } else if s.length() == 2 {
    "00" + s
  } else {
    "000" + s
  }
}

///|
/// Format anti-counterfeit sequential stamping number, e.g. `SEAL-2026-0001`.
pub fn format_usage_no(year : Int32, seq : Int32) -> String {
  "SEAL-\{year}-\{pad4(seq)}"
}

///|
/// Format request number, e.g. `REQ-2026-0001`.
pub fn format_request_no(year : Int32, seq : Int32) -> String {
  "REQ-\{year}-\{pad4(seq)}"
}

///|
pub fn normalize_seal_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "company_seal" => "company_seal"
    "contract_seal" => "contract_seal"
    "finance_seal" => "finance_seal"
    "invoice_seal" => "invoice_seal"
    "legal_rep_seal" => "legal_rep_seal"
    "hr_seal" => "hr_seal"
    _ => "other"
  }
}

///|
pub fn normalize_seal_medium(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "electronic" => "electronic"
    _ => "physical"
  }
}

///|
pub fn normalize_seal_status(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "checked_out" => "checked_out"
    "disabled" => "disabled"
    _ => "in_stock"
  }
}

///|
pub fn normalize_request_mode(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "outing" => "outing"
    _ => "onsite"
  }
}

///|
pub fn normalize_doc_type(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "contract" => "contract"
    "bidding" => "bidding"
    "bank_tax" => "bank_tax"
    "business_license" => "business_license"
    "hr_cert" => "hr_cert"
    _ => "other"
  }
}

///|
pub fn normalize_stamp_method(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "perforation" => "perforation"
    "double_sided" => "double_sided"
    "both" => "both"
    _ => "single"
  }
}

///|
pub fn normalize_return_condition(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "damaged" => "damaged"
    "abnormal" => "abnormal"
    _ => "intact"
  }
}

///|
/// Parse an ISO timestamp or `YYYY-MM-DDTHH:MM` / `YYYY-MM-DD HH:MM` / `YYYY-MM-DD`
/// string into UTC milliseconds. Treats timezone-less strings as PRC (UTC+8).
pub fn parse_flexible_datetime_ms(raw : String) -> Int64? {
  let s = raw.trim().to_owned()
  if s == "" {
    return None
  }
  match @plugin_kit.parse_iso_to_ms(s) {
    Some(ms) => {
      // If input has no Z or +/- offset, `@plugin_kit.parse_iso_to_ms` interprets it as UTC.
      // For local datetime inputs like `2026-12-26T18:00`, treat as PRC (UTC+8).
      let has_tz = s.has_suffix("Z") ||
        s.has_suffix("z") ||
        (s.length() > 10 &&
          (s[10:].to_owned().contains("+") || s[10:].to_owned().contains("-")))
      if has_tz {
        Some(ms)
      } else {
        Some(ms - PRC_OFFSET_MS)
      }
    }
    None => {
      // Handle `YYYY-MM-DD HH:MM` or `YYYY-MM-DD`
      let normalized = s.replace(old=" ", new="T")
      if normalized.length() == 10 {
        // Date only -> end of workday 18:00 PRC
        match @plugin_kit.parse_iso_to_ms(normalized + "T18:00:00Z") {
          Some(ms) => Some(ms - PRC_OFFSET_MS)
          None => None
        }
      } else if normalized.length() == 16 {
        match @plugin_kit.parse_iso_to_ms(normalized + ":00Z") {
          Some(ms) => Some(ms - PRC_OFFSET_MS)
          None => None
        }
      } else if normalized.length() == 19 {
        match @plugin_kit.parse_iso_to_ms(normalized + "Z") {
          Some(ms) => Some(ms - PRC_OFFSET_MS)
          None => None
        }
      } else {
        None
      }
    }
  }
}

///|
/// Compute whether a checked-out seal/request is overdue, how many hours overdue,
/// and how many hours it has been borrowed.
pub fn compute_outing_metrics(
  status : String,
  checked_out_at : String,
  expected_return_at : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> (Bool, Int32, Int32) {
  if status != "checked_out" {
    return (false, 0, 0)
  }
  let borrowed_hours : Int32 = match parse_flexible_datetime_ms(checked_out_at) {
    Some(start_ms) if now_ms > start_ms =>
      ((now_ms - start_ms) / 3_600_000L).to_int()
    _ => 0
  }
  match parse_flexible_datetime_ms(expected_return_at) {
    Some(due_ms) if now_ms > due_ms => {
      let diff_ms = now_ms - due_ms
      let hrs = ((diff_ms + 3_599_999L) / 3_600_000L).to_int()
      (true, if hrs < 1 { 1 } else { hrs }, borrowed_hours)
    }
    _ => (false, 0, borrowed_hours)
  }
}

///|
pub fn allowed_upload_exts() -> Array[String] {
  [".jpg", ".jpeg", ".png", ".webp", ".pdf"]
}

///|
pub fn seal_type_label_zh(seal_type : String) -> String {
  match seal_type {
    "company_seal" => "公章"
    "contract_seal" => "合同专用章"
    "finance_seal" => "财务专用章"
    "invoice_seal" => "发票专用章"
    "legal_rep_seal" => "法人章"
    "hr_seal" => "人事章"
    _ => "其他印章"
  }
}

///|
pub fn seal_type_label(seal_type : String, is_en : Bool) -> String {
  if !is_en {
    return seal_type_label_zh(seal_type)
  }
  match seal_type {
    "company_seal" => "Company Seal"
    "contract_seal" => "Contract Seal"
    "finance_seal" => "Finance Seal"
    "invoice_seal" => "Invoice Seal"
    "legal_rep_seal" => "Legal Rep Seal"
    "hr_seal" => "HR Seal"
    _ => "Other Seal"
  }
}

///|
pub fn doc_type_label(doc_type : String, is_en : Bool) -> String {
  if is_en {
    match doc_type {
      "contract" => "Contract"
      "bidding" => "Bidding"
      "bank_tax" => "Bank & Tax"
      "business_license" => "License & Filing"
      "hr_cert" => "HR Cert"
      _ => "Other"
    }
  } else {
    match doc_type {
      "contract" => "合同协议"
      "bidding" => "招投标文件"
      "bank_tax" => "银行税务"
      "business_license" => "工商证照"
      "hr_cert" => "人事证明"
      _ => "其他文件"
    }
  }
}
