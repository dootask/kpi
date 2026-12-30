///|
const DAY_MS : Int64 = 86_400_000L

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
fn is_ascii_digit(ch : UInt16) -> Bool {
  ch >= '0' && ch <= '9'
}

///|
/// Parse `YYYY-MM-DD` (or ISO string starting with `YYYY-MM-DD`) to UTC 00:00:00 unix ms.
pub fn parse_iso_date_utc(date_str : String) -> Int64? {
  let s = date_str.trim().to_owned()
  if s.length() < 10 {
    return None
  }
  if s[4] != '-' || s[7] != '-' {
    return None
  }
  let y_str = s[:4].to_owned()
  let m_str = s[5:7].to_owned()
  let d_str = s[8:10].to_owned()
  for i in 0..<4 {
    if !is_ascii_digit(y_str[i]) {
      return None
    }
  }
  for i in 0..<2 {
    if !is_ascii_digit(m_str[i]) || !is_ascii_digit(d_str[i]) {
      return None
    }
  }
  let y = @string.parse_int(y_str) catch { _ => return None }
  let m = @string.parse_int(m_str) catch { _ => return None }
  let d = @string.parse_int(d_str) catch { _ => return None }
  if m < 1 || m > 12 || d < 1 || d > 31 {
    return None
  }
  Some(@plugin_kit.datetime_to_unix_ms(y, m, d))
}

///|
pub fn format_utc_date(ms : Int64) -> String {
  @plugin_kit.format_date_utc(ms)
}

///|
/// Current date in PRC (UTC+8) `YYYY-MM-DD`, matching China enterprise calendar semantics (`TZ=PRC`).
pub fn today_iso_date(now_ms~ : Int64 = @plugin_kit.now_ms()) -> String {
  @plugin_kit.format_date_utc(now_ms + PRC_OFFSET_MS)
}

///|
pub fn diff_days_between(from_date : String, to_date : String) -> Int32? {
  match (parse_iso_date_utc(from_date), parse_iso_date_utc(to_date)) {
    (Some(a), Some(b)) => Some(((b - a) / DAY_MS).to_int())
    _ => None
  }
}

///|
pub fn add_days_to_iso_date(date_str : String, days : Int32) -> String {
  let base = match parse_iso_date_utc(date_str) {
    Some(ms) => ms
    None => @plugin_kit.now_ms() + PRC_OFFSET_MS
  }
  format_utc_date(base + days.to_int64() * DAY_MS)
}

///|
pub fn compute_plan_status(
  status : String,
  planned_date : String,
  today : String,
) -> (String, Int32) {
  if status == "paid" {
    return ("paid", 0)
  }
  match diff_days_between(today, planned_date) {
    Some(diff) if diff < 0 => ("overdue", -diff)
    _ => ("pending", 0)
  }
}

///|
pub fn compute_contract_metrics(
  status : String,
  total_amount : Double,
  end_date : String?,
  remind_days_before : Int32,
  plans : Array[PaymentPlan],
  today : String,
) -> ContractSummaryMetrics {
  let days_until_expiry : Int32? = match end_date {
    Some(ed) if ed.trim().to_owned() != "" => diff_days_between(today, ed)
    _ => None
  }
  let remind_days = if remind_days_before < 1 { 30 } else { remind_days_before }
  let is_active = status == "active"
  let is_expired = match days_until_expiry {
    Some(d) => is_active && d < 0
    None => false
  }
  let is_expiring_soon = match days_until_expiry {
    Some(d) => is_active && d >= 0 && d <= remind_days
    None => false
  }

  let mut planned_total = 0.0
  let mut paid_amount = 0.0
  let mut overdue_plan_count : Int32 = 0
  let mut overdue_amount = 0.0
  let mut paid_plan_count : Int32 = 0

  for p in plans {
    let planned = p.planned_amount
    planned_total += planned
    if p.status == "paid" {
      paid_plan_count += 1
      paid_amount += match p.actual_amount {
        Some(a) => a
        None => planned
      }
    } else if is_active {
      let (eff, _) = compute_plan_status(p.status, p.planned_date, today)
      if eff == "overdue" {
        overdue_plan_count += 1
        overdue_amount += planned
      }
    }
  }

  let base_amount = if total_amount > 0.0 { total_amount } else { planned_total }
  let diff_unpaid = round_money(base_amount - paid_amount)
  let unpaid_amount = if diff_unpaid < 0.0 { 0.0 } else { diff_unpaid }
  let progress_percent : Int32 = if base_amount > 0.0 {
    let pct = (paid_amount / base_amount * 100.0).round().to_int()
    if pct > 100 {
      100
    } else if pct < 0 {
      0
    } else {
      pct
    }
  } else if status == "completed" {
    100
  } else {
    0
  }

  {
    days_until_expiry,
    is_expiring_soon,
    is_expired,
    has_overdue_plan: overdue_plan_count > 0,
    overdue_plan_count,
    overdue_amount: round_money(overdue_amount),
    planned_total: round_money(planned_total),
    paid_amount: round_money(paid_amount),
    unpaid_amount,
    progress_percent,
    plan_count: plans.length(),
    paid_plan_count,
  }
}

///|
pub fn compute_dashboard_kpi(contracts : Array[Contract]) -> DashboardKpi {
  let mut receivable_total = 0.0
  let mut receivable_paid = 0.0
  let mut receivable_pending = 0.0
  let mut payable_total = 0.0
  let mut payable_paid = 0.0
  let mut payable_pending = 0.0
  let mut overdue_plan_count : Int32 = 0
  let mut overdue_amount = 0.0
  let mut expiring30_count : Int32 = 0
  let mut active_contracts : Int32 = 0

  for c in contracts {
    if c.status == "terminated" || c.status == "draft" {
      continue
    }
    if c.status == "active" {
      active_contracts += 1
    }
    if c.direction == "receivable" {
      receivable_total += c.total_amount
      receivable_paid += c.metrics.paid_amount
      receivable_pending += c.metrics.unpaid_amount
    } else if c.direction == "payable" {
      payable_total += c.total_amount
      payable_paid += c.metrics.paid_amount
      payable_pending += c.metrics.unpaid_amount
    }

    if c.status == "active" {
      overdue_plan_count += c.metrics.overdue_plan_count
      overdue_amount += c.metrics.overdue_amount
      if c.metrics.days_until_expiry is Some(d) && d >= 0 && d <= 30 {
        expiring30_count += 1
      }
    }
  }

  {
    receivable_total: round_money(receivable_total),
    receivable_paid: round_money(receivable_paid),
    receivable_pending: round_money(receivable_pending),
    payable_total: round_money(payable_total),
    payable_paid: round_money(payable_paid),
    payable_pending: round_money(payable_pending),
    overdue_plan_count,
    overdue_amount: round_money(overdue_amount),
    expiring30_count,
    total_contracts: contracts.length(),
    active_contracts,
  }
}

///|
/// Calculate renewal start and end dates: next day after original end date, same duration (min 30d, default 365d).
pub fn compute_renewal_dates(
  start_date : String,
  end_date : String?,
  today : String,
) -> (String, String) {
  let duration_days : Int32 = match end_date {
    Some(ed) if ed != "" && start_date != "" =>
      match diff_days_between(start_date, ed) {
        Some(d) => if d < 30 { 30 } else { d }
        None => 365
      }
    _ => 365
  }
  let next_start = match end_date {
    Some(ed) if ed != "" => add_days_to_iso_date(ed, 1)
    _ => today
  }
  let next_end = add_days_to_iso_date(next_start, duration_days)
  (next_start, next_end)
}

///|
/// Match expiry alert tier (`d7`, `d15`, `d30`, `expired`, etc.).
pub fn match_expiry_alert_tier(
  days_until_expiry : Int32?,
  remind_days_before : Int32,
  tiers~ : Array[Int32] = [30, 15, 7],
) -> String? {
  let days = match days_until_expiry {
    Some(d) => d
    None => return None
  }
  if days < 0 {
    return Some("expired")
  }
  let max_remind = if remind_days_before < 1 { 1 } else { remind_days_before }
  if days > max_remind {
    return None
  }

  let uniq : Array[Int32] = []
  for t in tiers {
    if t > 0 && t <= max_remind && !uniq.contains(t) {
      uniq.push(t)
    }
  }
  if !uniq.contains(max_remind) {
    uniq.push(max_remind)
  }
  uniq.sort()

  for tier in uniq {
    if days <= tier {
      return Some("d\{tier}")
    }
  }
  None
}

///|
/// Overdue payment plan deduplication tiers: day 1, day 7, day 30.
pub fn match_overdue_plan_tier(days_overdue : Int32) -> String? {
  if days_overdue <= 0 {
    return None
  }
  if days_overdue >= 30 {
    return Some("d30")
  }
  if days_overdue >= 7 {
    return Some("d7")
  }
  Some("d1")
}

///|
fn format_number_plain(amount : Double) -> String {
  let r = round_money(amount)
  let cents = (r * 100.0).round().to_int64()
  let neg = cents < 0L
  let abs_cents = if neg { -cents } else { cents }
  let whole = abs_cents / 100L
  let frac = abs_cents % 100L
  let whole_str = whole.to_string()
  let buf = StringBuilder()
  if neg {
    buf.write_char('-')
  }
  // Insert thousands separators
  let len = whole_str.length()
  for i in 0..<len {
    if i > 0 && (len - i) % 3 == 0 {
      buf.write_char(',')
    }
    buf.write_char(whole_str[i].to_int().unsafe_to_char())
  }
  if frac != 0L {
    buf.write_char('.')
    let d1 = (frac / 10L).to_int()
    let d2 = (frac % 10L).to_int()
    buf.write_string(d1.to_string())
    if d2 != 0 {
      buf.write_string(d2.to_string())
    }
  }
  buf.to_string()
}

///|
pub fn format_money(amount : Double, currency~ : String = "CNY") -> String {
  let sym = match currency {
    "CNY" => "¥"
    "USD" => "$"
    "HKD" => "HK$"
    "EUR" => "€"
    "JPY" => "¥"
    _ => "\{currency} "
  }
  "\{sym}\{format_number_plain(amount)}"
}

///|
pub fn direction_label_zh(dir : String) -> String {
  match dir {
    "receivable" => "收款合同"
    "payable" => "付款合同"
    "framework" => "无金额协议"
    _ => dir
  }
}

///|
pub fn category_label_zh(cat : String) -> String {
  match cat {
    "sales" => "销售交付"
    "maintenance" => "年度运维"
    "cloud_saas" => "云与软件订阅"
    "procurement" => "采购外包"
    "lease_admin" => "房租行政"
    "nda" => "NDA 协议"
    _ => cat
  }
}

///|
pub fn status_label_zh(st : String) -> String {
  match st {
    "draft" => "草稿"
    "active" => "履约中"
    "completed" => "已完成"
    "terminated" => "已终止"
    _ => st
  }
}

///|
fn num_csv(v : Double) -> String {
  let r = round_money(v)
  let cents = (r * 100.0).round().to_int64()
  let whole = cents / 100L
  let frac = if cents < 0L { -(cents % 100L) } else { cents % 100L }
  if frac == 0L {
    whole.to_string()
  } else if frac % 10L == 0L {
    "\{whole}.\{frac / 10L}"
  } else if frac < 10L {
    "\{whole}.0\{frac}"
  } else {
    "\{whole}.\{frac}"
  }
}

///|
/// Build UTF-8 BOM CSV for contract ledger export (compatible with Excel & 0.1.0 CSV export).
pub fn build_contracts_csv(contracts : Array[Contract]) -> String {
  let headers = [
    "合同编号",
    "合同名称",
    "收付方向",
    "合同分类",
    "状态",
    "相对方名称",
    "相对方联系人",
    "我方签约主体",
    "币种",
    "含税总额",
    "已收/付金额",
    "待收/付金额",
    "履约进度(%)",
    "逾期节点数",
    "签订日期",
    "生效日期",
    "到期日期",
    "自动续约",
    "负责人",
    "关联项目",
    "备注",
  ]
  let lines : Array[String] = [
    headers.map(@plugin_kit.csv_escape).join(","),
  ]
  for c in contracts {
    let row = [
      c.contract_no,
      c.title,
      direction_label_zh(c.direction),
      category_label_zh(c.category),
      status_label_zh(c.status),
      c.counterparty_name,
      c.counterparty_contact,
      c.our_entity,
      c.currency,
      num_csv(c.total_amount),
      num_csv(c.metrics.paid_amount),
      num_csv(c.metrics.unpaid_amount),
      c.metrics.progress_percent.to_string(),
      c.metrics.overdue_plan_count.to_string(),
      c.sign_date,
      c.start_date,
      c.end_date.unwrap_or("长期有效"),
      if c.auto_renew { "是" } else { "否" },
      c.owner_name,
      c.project_name,
      c.notes,
    ]
    lines.push(row.map(@plugin_kit.csv_escape).join(","))
  }
  "\uFEFF" + lines.join("\r\n")
}
