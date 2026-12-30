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
pub fn round1(n : Double) -> Double {
  let scaled = (n * 10.0).round()
  let res = scaled / 10.0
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
pub fn is_leap_year(y : Int32) -> Bool {
  (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

///|
pub fn days_in_month(y : Int32, m : Int32) -> Int32 {
  match m {
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    4 | 6 | 9 | 11 => 30
    2 => if is_leap_year(y) { 29 } else { 28 }
    _ => 30
  }
}

///|
fn pad2(n : Int32) -> String {
  if n < 10 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
fn pad4(n : Int32) -> String {
  if n < 10 {
    "000\{n}"
  } else if n < 100 {
    "00\{n}"
  } else if n < 1000 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
pub fn parse_ymd(date_str : String) -> (Int32, Int32, Int32)? {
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
  Some((y, m, d))
}

///|
pub fn parse_iso_date_utc(date_str : String) -> Int64? {
  match parse_ymd(date_str) {
    Some((y, m, d)) => Some(@plugin_kit.datetime_to_unix_ms(y, m, d))
    None => None
  }
}

///|
pub fn format_utc_date(ms : Int64) -> String {
  @plugin_kit.format_date_utc(ms)
}

///|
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
pub fn add_months_to_iso_date(date_str : String, months : Int32) -> String {
  match parse_ymd(date_str) {
    Some((y, m, d)) => {
      let total_months = y * 12 + (m - 1) + months
      let ny = total_months / 12
      let nm = total_months % 12 + 1
      let max_d = days_in_month(ny, nm)
      let nd = if d > max_d { max_d } else { d }
      "\{pad4(ny)}-\{pad2(nm)}-\{pad2(nd)}"
    }
    None => add_days_to_iso_date(date_str, months * 30)
  }
}

///|
pub fn default_exchange_rate(currency : String) -> Double {
  match currency.trim().to_owned().to_upper() {
    "CNY" | "RMB" => 1.0
    "USD" => 7.25
    "EUR" => 7.85
    "HKD" => 0.93
    "GBP" => 9.15
    "JPY" => 0.048
    _ => 1.0
  }
}

///|
pub fn normalize_currency(currency : String) -> String {
  let c = currency.trim().to_owned().to_upper()
  match c {
    "CNY" | "USD" | "EUR" | "HKD" | "GBP" | "JPY" => c
    "RMB" => "CNY"
    _ => "CNY"
  }
}

///|
pub fn normalize_category(category : String) -> String {
  match category.trim().to_owned().to_lower() {
    "domain" | "ssl" | "cloud" | "saas" | "ai_api" | "broadband_rent" | "other" =>
      category.trim().to_owned().to_lower()
    _ => "other"
  }
}

///|
pub fn normalize_billing_cycle(cycle : String) -> String {
  match cycle.trim().to_owned().to_lower() {
    "monthly" | "quarterly" | "semiannual" | "annual" | "custom" =>
      cycle.trim().to_owned().to_lower()
    _ => "monthly"
  }
}

///|
pub fn category_label_zh(category : String) -> String {
  match category {
    "domain" => "域名"
    "ssl" => "SSL 证书"
    "cloud" => "云服务器"
    "saas" => "SaaS 会员"
    "ai_api" => "AI / API 额度"
    "broadband_rent" => "宽带与房租物业"
    _ => "其他订阅"
  }
}

///|
pub fn compute_cost_cny(amount : Double, exchange_rate : Double) -> Double {
  let rate = if exchange_rate > 0.0 { exchange_rate } else { 1.0 }
  round_money(amount * rate)
}

///|
/// Convert a single-cycle CNY spend into normalized `(monthly_cost_cny, annual_cost_cny)`.
pub fn normalize_cycle_costs(
  amount_cny : Double,
  billing_cycle : String,
  custom_cycle_days : Int32,
) -> (Double, Double) {
  let monthly = match billing_cycle {
    "monthly" => amount_cny
    "quarterly" => amount_cny / 3.0
    "semiannual" => amount_cny / 6.0
    "annual" => amount_cny / 12.0
    "custom" => {
      let days = if custom_cycle_days > 0 { custom_cycle_days } else { 30 }
      amount_cny * 30.0 / days.to_double()
    }
    _ => amount_cny
  }
  let annual = match billing_cycle {
    "monthly" => amount_cny * 12.0
    "quarterly" => amount_cny * 4.0
    "semiannual" => amount_cny * 2.0
    "annual" => amount_cny
    "custom" => {
      let days = if custom_cycle_days > 0 { custom_cycle_days } else { 30 }
      amount_cny * 365.0 / days.to_double()
    }
    _ => amount_cny * 12.0
  }
  (round_money(monthly), round_money(annual))
}

///|
/// Advance a billing due date by one cycle.
pub fn advance_billing_date(
  current_due_date : String,
  billing_cycle : String,
  custom_cycle_days : Int32,
) -> String {
  match billing_cycle {
    "monthly" => add_months_to_iso_date(current_due_date, 1)
    "quarterly" => add_months_to_iso_date(current_due_date, 3)
    "semiannual" => add_months_to_iso_date(current_due_date, 6)
    "annual" => add_months_to_iso_date(current_due_date, 12)
    "custom" => {
      let days = if custom_cycle_days > 0 { custom_cycle_days } else { 30 }
      add_days_to_iso_date(current_due_date, days)
    }
    _ => add_months_to_iso_date(current_due_date, 1)
  }
}

///|
/// Derive effective lifecycle status (`active`, `expiring`, `paused`, `archived`).
pub fn compute_effective_status(
  stored_status : String,
  days_until_due : Int32,
) -> String {
  match stored_status {
    "paused" => "paused"
    "archived" => "archived"
    _ => if days_until_due <= 30 { "expiring" } else { "active" }
  }
}

///|
/// Match the highest-urgency reminder tier (e.g. `overdue`, `1d`, `7d`, `30d`).
pub fn match_alert_tier(
  days_until_due : Int32,
  tiers : Array[Int32],
) -> String? {
  if days_until_due < 0 {
    return Some("overdue")
  }
  let sorted : Array[Int32] = []
  for t in tiers {
    if t > 0 && !sorted.contains(t) {
      sorted.push(t)
    }
  }
  // Sort ascending so we pick the tightest matched threshold (e.g. 1d before 7d before 30d)
  for i in 0..<sorted.length() {
    for j in (i + 1)..<sorted.length() {
      if sorted[j] < sorted[i] {
        let tmp = sorted[i]
        sorted[i] = sorted[j]
        sorted[j] = tmp
      }
    }
  }
  for t in sorted {
    if days_until_due <= t {
      return Some("\{t}d")
    }
  }
  None
}

///|
pub fn format_money_symbol(currency : String) -> String {
  match currency.to_upper() {
    "USD" => "$"
    "EUR" => "€"
    "HKD" => "HK$"
    "GBP" => "£"
    "JPY" => "¥"
    _ => "¥"
  }
}

///|
pub fn format_money(amount : Double, currency~ : String = "CNY") -> String {
  let r = round_money(amount)
  let cents = (r * 100.0).round().to_int64()
  let neg = cents < 0L
  let abs_cents = if neg { -cents } else { cents }
  let whole = abs_cents / 100L
  let frac = (abs_cents % 100L).to_int()
  let whole_str = whole.to_string()
  let buf = StringBuilder()
  if neg {
    buf.write_char('-')
  }
  buf.write_string(format_money_symbol(currency))
  let len = whole_str.length()
  for i in 0..<len {
    if i > 0 && (len - i) % 3 == 0 {
      buf.write_char(',')
    }
    buf.write_char(Int::unsafe_to_char(whole_str[i].to_int()))
  }
  if frac > 0 {
    buf.write_char('.')
    if frac < 10 {
      buf.write_char('0')
    }
    buf.write_string(frac.to_string())
  }
  buf.to_string()
}

///|
pub fn normalize_seat_status(status : String) -> String {
  match status.trim().to_owned().to_lower() {
    "idle" => "idle"
    "reclaimed" => "reclaimed"
    _ => "active"
  }
}

///|
/// Compute seat occupancy and idle waste metrics for a seat-managed subscription.
pub fn compute_seat_summary(
  seat_managed : Bool,
  seat_total : Int32,
  seat_unit_price : Double,
  exchange_rate : Double,
  billing_cycle : String,
  custom_cycle_days : Int32,
  monthly_cost_cny : Double,
  seats : Array[SubscriptionSeat],
) -> SeatSummary {
  let mut active_count : Int32 = 0
  let mut idle_count : Int32 = 0
  let mut reclaimed_count : Int32 = 0
  for s in seats {
    match s.status {
      "idle" => idle_count += 1
      "reclaimed" => reclaimed_count += 1
      _ => active_count += 1
    }
  }
  let assigned_count = active_count + idle_count
  if !seat_managed && assigned_count == 0 && reclaimed_count == 0 {
    return empty_seat_summary()
  }
  let total_seats = if seat_total >= assigned_count {
    seat_total
  } else {
    assigned_count
  }
  let unassigned_count = if total_seats > assigned_count {
    total_seats - assigned_count
  } else {
    0
  }
  let utilization_percent = if total_seats > 0 {
    round1(assigned_count.to_double() / total_seats.to_double() * 100.0)
  } else {
    0.0
  }
  let unit_monthly_cny = if seat_unit_price > 0.0 {
    let unit_cycle_cny = compute_cost_cny(seat_unit_price, exchange_rate)
    normalize_cycle_costs(unit_cycle_cny, billing_cycle, custom_cycle_days).0
  } else if total_seats > 0 {
    round_money(monthly_cost_cny / total_seats.to_double())
  } else {
    0.0
  }
  let wasted_monthly_cny = round_money(idle_count.to_double() * unit_monthly_cny)
  let reclaimable_annual_cny = round_money(wasted_monthly_cny * 12.0)
  {
    total_seats,
    assigned_count,
    active_count,
    idle_count,
    reclaimed_count,
    unassigned_count,
    utilization_percent,
    unit_monthly_cny,
    wasted_monthly_cny,
    reclaimable_annual_cny,
  }
}

///|
/// Validate and merge multi-department cost allocations. Empty array means 100% primary department.
pub fn validate_and_normalize_allocations(
  allocs : Array[CostAllocation],
) -> Array[CostAllocation] raise @plugin_kit.ApiFail {
  if allocs.is_empty() {
    return []
  }
  let merged : Array[CostAllocation] = []
  let idx_by_dept : Map[String, Int] = Map([])
  let mut sum = 0.0
  for item in allocs {
    let dept = item.department.trim().to_owned()
    let pct = round1(item.percent)
    if dept == "" {
      raise @plugin_kit.BadRequest(
        "ALLOCATION_DEPT_REQUIRED",
        "成本分摊部门名称不能为空",
      )
    }
    if pct <= 0.0 || pct > 100.0 {
      raise @plugin_kit.BadRequest(
        "INVALID_ALLOCATION_PERCENT",
        "每个部门的分摊比例须大于 0% 且不超过 100%",
      )
    }
    sum += pct
    match idx_by_dept.get(dept) {
      Some(i) => {
        let prev = merged[i]
        merged[i] = { department: dept, percent: round1(prev.percent + pct) }
      }
      None => {
        idx_by_dept[dept] = merged.length()
        merged.push({ department: dept, percent: pct })
      }
    }
  }
  let diff = if sum >= 100.0 { sum - 100.0 } else { 100.0 - sum }
  if diff > 0.11 {
    raise @plugin_kit.BadRequest(
      "ALLOCATION_SUM_INVALID",
      "多部门成本分摊比例合计必须等于 100%（当前合计 \{round1(sum)}%）",
    )
  }
  // Sort descending by percent
  for i in 0..<merged.length() {
    for j in (i + 1)..<merged.length() {
      if merged[j].percent > merged[i].percent {
        let tmp = merged[i]
        merged[i] = merged[j]
        merged[j] = tmp
      }
    }
  }
  merged
}

///|
pub fn serialize_allocations_json(allocs : Array[CostAllocation]) -> String {
  Json::array(allocs.map(a => a.to_json())).stringify()
}

///|
pub fn parse_allocations_json(raw : String) -> Array[CostAllocation] {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" || trimmed == "[]" {
    return []
  }
  let parsed = @json.parse(trimmed) catch { _ => return [] }
  let out : Array[CostAllocation] = []
  match parsed {
    Array(arr) =>
      for item in arr {
        if item is Object(m) {
          let dept = json_str(m, "department", "").trim().to_owned()
          let pct = round1(json_double(m, "percent", 0.0))
          if dept != "" && pct > 0.0 {
            out.push({ department: dept, percent: pct })
          }
        }
      }
    _ => ()
  }
  out
}

///|
/// Compute percentage change between previous and current cycle CNY cost.
pub fn compute_price_change_percent(
  previous_cny : Double,
  current_cny : Double,
) -> Double? {
  if previous_cny <= 0.0 {
    return None
  }
  let pct = round1((current_cny - previous_cny) / previous_cny * 100.0)
  Some(pct)
}

///|
pub fn compute_dashboard_summary(
  subs : Array[Subscription],
  zombie_warning_days~ : Int32 = 14,
  budgets~ : Array[DepartmentBudget] = [],
  price_histories~ : Map[String, Array[PriceHistoryPoint]] = Map([]),
) -> DashboardSummary {
  let mut active_count : Int32 = 0
  let mut expiring_count : Int32 = 0
  let mut overdue_count : Int32 = 0
  let mut paused_count : Int32 = 0
  let mut archived_count : Int32 = 0
  let mut auto_renew_count : Int32 = 0
  let mut zombie_risk_count : Int32 = 0
  let mut monthly_total = 0.0
  let mut annual_total = 0.0
  let mut upcoming_30d_amount = 0.0
  let mut upcoming_7d_amount = 0.0

  let mut seat_managed_count : Int32 = 0
  let mut total_seats : Int32 = 0
  let mut occupied_seats : Int32 = 0
  let mut idle_seats : Int32 = 0
  let mut wasted_monthly_total = 0.0

  let dept_monthly : Map[String, Double] = Map([])
  let dept_annual : Map[String, Double] = Map([])
  let dept_count : Map[String, Int32] = Map([])

  let cat_monthly : Map[String, Double] = Map([])
  let cat_annual : Map[String, Double] = Map([])
  let cat_count : Map[String, Int32] = Map([])

  let upcoming_items : Array[Subscription] = []
  let zombie_risk_items : Array[Subscription] = []

  for s in subs {
    if s.status == "paused" {
      paused_count += 1
      continue
    }
    if s.status == "archived" {
      archived_count += 1
      continue
    }
    active_count += 1
    monthly_total += s.monthly_cost_cny
    annual_total += s.annual_cost_cny

    if s.seat_managed {
      seat_managed_count += 1
      total_seats += s.seat_summary.total_seats
      occupied_seats += s.seat_summary.assigned_count
      idle_seats += s.seat_summary.idle_count
      wasted_monthly_total += s.seat_summary.wasted_monthly_cny
    }

    if s.auto_renew {
      auto_renew_count += 1
    }
    if s.days_until_due < 0 {
      overdue_count += 1
      expiring_count += 1
      upcoming_30d_amount += s.amount_cny
      upcoming_7d_amount += s.amount_cny
      upcoming_items.push(s)
    } else if s.days_until_due <= 30 {
      expiring_count += 1
      upcoming_30d_amount += s.amount_cny
      if s.days_until_due <= 7 {
        upcoming_7d_amount += s.amount_cny
      }
      upcoming_items.push(s)
    }

    if s.auto_renew && s.days_until_due <= zombie_warning_days {
      zombie_risk_count += 1
      zombie_risk_items.push(s)
    }

    // Apply multi-department cost allocation when configured; otherwise 100% primary department
    if s.allocations.length() > 0 {
      for a in s.allocations {
        let dept = if a.department.trim().to_owned() == "" {
          "未分配部门"
        } else {
          a.department.trim().to_owned()
        }
        let ratio = a.percent / 100.0
        dept_monthly[dept] = dept_monthly.get(dept).unwrap_or(0.0) +
          s.monthly_cost_cny * ratio
        dept_annual[dept] = dept_annual.get(dept).unwrap_or(0.0) +
          s.annual_cost_cny * ratio
        dept_count[dept] = dept_count.get(dept).unwrap_or(0) + 1
      }
    } else {
      let dept = if s.department.trim().to_owned() == "" {
        "未分配部门"
      } else {
        s.department.trim().to_owned()
      }
      dept_monthly[dept] = dept_monthly.get(dept).unwrap_or(0.0) +
        s.monthly_cost_cny
      dept_annual[dept] = dept_annual.get(dept).unwrap_or(0.0) +
        s.annual_cost_cny
      dept_count[dept] = dept_count.get(dept).unwrap_or(0) + 1
    }

    let cat = s.category
    cat_monthly[cat] = cat_monthly.get(cat).unwrap_or(0.0) + s.monthly_cost_cny
    cat_annual[cat] = cat_annual.get(cat).unwrap_or(0.0) + s.annual_cost_cny
    cat_count[cat] = cat_count.get(cat).unwrap_or(0) + 1
  }

  let rounded_monthly = round_money(monthly_total)
  let rounded_annual = round_money(annual_total)

  let by_department : Array[CostBreakdownItem] = []
  for k, m_val in dept_monthly {
    let share = if rounded_monthly > 0.0 {
      round1(m_val / rounded_monthly * 100.0)
    } else {
      0.0
    }
    by_department.push({
      key: k,
      label: k,
      monthly_cost_cny: round_money(m_val),
      annual_cost_cny: round_money(dept_annual.get(k).unwrap_or(0.0)),
      count: dept_count.get(k).unwrap_or(0),
      share_percent: share,
    })
  }
  for i in 0..<by_department.length() {
    for j in (i + 1)..<by_department.length() {
      if by_department[j].monthly_cost_cny > by_department[i].monthly_cost_cny {
        let tmp = by_department[i]
        by_department[i] = by_department[j]
        by_department[j] = tmp
      }
    }
  }

  let by_category : Array[CostBreakdownItem] = []
  for k, m_val in cat_monthly {
    let share = if rounded_monthly > 0.0 {
      round1(m_val / rounded_monthly * 100.0)
    } else {
      0.0
    }
    by_category.push({
      key: k,
      label: category_label_zh(k),
      monthly_cost_cny: round_money(m_val),
      annual_cost_cny: round_money(cat_annual.get(k).unwrap_or(0.0)),
      count: cat_count.get(k).unwrap_or(0),
      share_percent: share,
    })
  }
  for i in 0..<by_category.length() {
    for j in (i + 1)..<by_category.length() {
      if by_category[j].monthly_cost_cny > by_category[i].monthly_cost_cny {
        let tmp = by_category[i]
        by_category[i] = by_category[j]
        by_category[j] = tmp
      }
    }
  }

  // Merge department budgets with post-allocation annual spend
  let budget_map : Map[String, DepartmentBudget] = Map([])
  let all_budget_depts : Array[String] = []
  for b in budgets {
    let key = b.department.trim().to_owned()
    if key != "" {
      budget_map[key] = b
      if !all_budget_depts.contains(key) {
        all_budget_depts.push(key)
      }
    }
  }
  for item in by_department {
    if !all_budget_depts.contains(item.key) {
      all_budget_depts.push(item.key)
    }
  }
  let department_budgets : Array[DepartmentBudgetStatus] = []
  let mut over_budget_dept_count : Int32 = 0
  let mut warning_budget_dept_count : Int32 = 0
  for dept in all_budget_depts {
    let annual_spend = round_money(dept_annual.get(dept).unwrap_or(0.0))
    let monthly_spend = round_money(dept_monthly.get(dept).unwrap_or(0.0))
    let sub_cnt = dept_count.get(dept).unwrap_or(0)
    match budget_map.get(dept) {
      Some(b) if b.annual_limit_cny > 0.0 => {
        let limit = round_money(b.annual_limit_cny)
        let usage_pct = round1(annual_spend / limit * 100.0)
        let remaining = round_money(limit - annual_spend)
        let st = if annual_spend > limit || usage_pct >= 100.0 {
          over_budget_dept_count += 1
          "over_budget"
        } else if usage_pct >= b.warning_threshold_pct.to_double() {
          warning_budget_dept_count += 1
          "warning"
        } else {
          "healthy"
        }
        department_budgets.push({
          department: dept,
          annual_limit_cny: limit,
          warning_threshold_pct: b.warning_threshold_pct,
          annual_spend_cny: annual_spend,
          monthly_spend_cny: monthly_spend,
          remaining_cny: remaining,
          usage_percent: usage_pct,
          status: st,
          subscription_count: sub_cnt,
          note: b.note,
        })
      }
      _ =>
        department_budgets.push({
          department: dept,
          annual_limit_cny: 0.0,
          warning_threshold_pct: 85,
          annual_spend_cny: annual_spend,
          monthly_spend_cny: monthly_spend,
          remaining_cny: 0.0,
          usage_percent: 0.0,
          status: "unconfigured",
          subscription_count: sub_cnt,
          note: "",
        })
    }
  }
  // Sort department budgets: over_budget -> warning -> healthy -> unconfigured, then usage_percent desc, annual_spend desc
  fn budget_rank(st : String) -> Int32 {
    match st {
      "over_budget" => 0
      "warning" => 1
      "healthy" => 2
      _ => 3
    }
  }
  for i in 0..<department_budgets.length() {
    for j in (i + 1)..<department_budgets.length() {
      let ri = budget_rank(department_budgets[i].status)
      let rj = budget_rank(department_budgets[j].status)
      let swap = if rj < ri {
        true
      } else if rj == ri &&
        department_budgets[j].usage_percent >
        department_budgets[i].usage_percent {
        true
      } else if rj == ri &&
        department_budgets[j].usage_percent ==
        department_budgets[i].usage_percent &&
        department_budgets[j].annual_spend_cny >
        department_budgets[i].annual_spend_cny {
        true
      } else {
        false
      }
      if swap {
        let tmp = department_budgets[i]
        department_budgets[i] = department_budgets[j]
        department_budgets[j] = tmp
      }
    }
  }

  // Price trends across subscriptions
  let price_trends : Array[PriceTrendItem] = []
  let mut price_hike_count : Int32 = 0
  for s in subs {
    if s.status == "archived" {
      continue
    }
    match price_histories.get(s.id) {
      Some(pts) if pts.length() >= 2 => {
        let prev = pts[pts.length() - 2]
        let curr = pts[pts.length() - 1]
        match compute_price_change_percent(prev.amount_cny, curr.amount_cny) {
          Some(pct) => {
            if pct > 0.0 {
              price_hike_count += 1
            }
            if pct != 0.0 {
              let (_, prev_ann) = normalize_cycle_costs(
                prev.amount_cny,
                s.billing_cycle,
                s.custom_cycle_days,
              )
              let (_, curr_ann) = normalize_cycle_costs(
                curr.amount_cny,
                s.billing_cycle,
                s.custom_cycle_days,
              )
              price_trends.push({
                subscription_id: s.id,
                sub_no: s.sub_no,
                name: s.name,
                vendor: s.vendor,
                department: s.department,
                category: s.category,
                billing_cycle: s.billing_cycle,
                currency: curr.currency,
                previous_amount: prev.amount,
                current_amount: curr.amount,
                previous_amount_cny: prev.amount_cny,
                current_amount_cny: curr.amount_cny,
                change_percent: pct,
                annual_delta_cny: round_money(curr_ann - prev_ann),
                last_changed_date: curr.recorded_date,
              })
            }
          }
          None => ()
        }
      }
      _ =>
        match s.price_change_percent {
          Some(pct) if pct != 0.0 && s.previous_amount_cny > 0.0 => {
            if pct > 0.0 {
              price_hike_count += 1
            }
            let (_, prev_ann) = normalize_cycle_costs(
              s.previous_amount_cny,
              s.billing_cycle,
              s.custom_cycle_days,
            )
            price_trends.push({
              subscription_id: s.id,
              sub_no: s.sub_no,
              name: s.name,
              vendor: s.vendor,
              department: s.department,
              category: s.category,
              billing_cycle: s.billing_cycle,
              currency: s.currency,
              previous_amount: round_money(
                s.previous_amount_cny /
                (if s.exchange_rate > 0.0 { s.exchange_rate } else { 1.0 }),
              ),
              current_amount: s.amount,
              previous_amount_cny: s.previous_amount_cny,
              current_amount_cny: s.amount_cny,
              change_percent: pct,
              annual_delta_cny: round_money(s.annual_cost_cny - prev_ann),
              last_changed_date: s.last_renewed_at.unwrap_or(s.start_date),
            })
          }
          _ => ()
        }
    }
  }
  for i in 0..<price_trends.length() {
    for j in (i + 1)..<price_trends.length() {
      if price_trends[j].change_percent > price_trends[i].change_percent {
        let tmp = price_trends[i]
        price_trends[i] = price_trends[j]
        price_trends[j] = tmp
      }
    }
  }

  // Sort upcoming & zombie risk by days_until_due ascending
  for i in 0..<upcoming_items.length() {
    for j in (i + 1)..<upcoming_items.length() {
      if upcoming_items[j].days_until_due < upcoming_items[i].days_until_due {
        let tmp = upcoming_items[i]
        upcoming_items[i] = upcoming_items[j]
        upcoming_items[j] = tmp
      }
    }
  }
  for i in 0..<zombie_risk_items.length() {
    for j in (i + 1)..<zombie_risk_items.length() {
      if zombie_risk_items[j].days_until_due <
        zombie_risk_items[i].days_until_due {
        let tmp = zombie_risk_items[i]
        zombie_risk_items[i] = zombie_risk_items[j]
        zombie_risk_items[j] = tmp
      }
    }
  }

  {
    kpi: {
      active_count,
      expiring_count,
      overdue_count,
      paused_count,
      archived_count,
      auto_renew_count,
      zombie_risk_count,
      monthly_fixed_cost_cny: rounded_monthly,
      annual_fixed_cost_cny: rounded_annual,
      upcoming_30d_amount_cny: round_money(upcoming_30d_amount),
      upcoming_7d_amount_cny: round_money(upcoming_7d_amount),
      total_count: subs.length(),
      seat_managed_count,
      total_seats,
      occupied_seats,
      idle_seats,
      wasted_monthly_cny: round_money(wasted_monthly_total),
      over_budget_dept_count,
      warning_budget_dept_count,
      price_hike_count,
    },
    by_department,
    by_category,
    upcoming_items,
    zombie_risk_items,
    department_budgets,
    price_trends,
  }
}

///|
pub fn parse_year_month(ym : String, fallback_today : String) -> (Int32, Int32) {
  let s = ym.trim().to_owned()
  if s.length() >= 7 && s[4] == '-' {
    let y = @string.parse_int(s[:4].to_owned()) catch { _ => 0 }
    let m = @string.parse_int(s[5:7].to_owned()) catch { _ => 0 }
    if y >= 2000 && y <= 2100 && m >= 1 && m <= 12 {
      return (y, m)
    }
  }
  match parse_ymd(fallback_today) {
    Some((y, m, _)) => (y, m)
    None => (2026, 1)
  }
}

///|
/// Project all active subscription billing dates occurring in `year-month`.
pub fn project_calendar_events_for_month(
  subs : Array[Subscription],
  year : Int32,
  month : Int32,
  today : String,
) -> Array[CalendarEvent] {
  let prefix = "\{pad4(year)}-\{pad2(month)}-"
  let month_end = "\{pad4(year)}-\{pad2(month)}-\{pad2(days_in_month(year, month))}"
  let events : Array[CalendarEvent] = []

  for s in subs {
    if s.status != "active" {
      continue
    }
    if s.next_billing_date == "" {
      continue
    }
    let mut cur = s.next_billing_date
    let mut step : Int32 = 0
    while step < 24 {
      if cur.has_prefix(prefix) {
        let due_diff = diff_days_between(today, cur).unwrap_or(s.days_until_due)
        events.push({
          date: cur,
          subscription_id: s.id,
          sub_no: s.sub_no,
          name: s.name,
          vendor: s.vendor,
          category: s.category,
          department: s.department,
          billing_cycle: s.billing_cycle,
          amount: s.amount,
          currency: s.currency,
          amount_cny: s.amount_cny,
          auto_renew: s.auto_renew,
          effective_status: compute_effective_status(s.status, due_diff),
          days_until_due: due_diff,
          is_projected: step > 0,
        })
      }
      // Stop if cur is already past the target month
      if cur > month_end {
        break
      }
      let next = advance_billing_date(cur, s.billing_cycle, s.custom_cycle_days)
      if next <= cur {
        break
      }
      cur = next
      step += 1
    }
  }

  // Sort events by date ascending, then amount_cny descending
  for i in 0..<events.length() {
    for j in (i + 1)..<events.length() {
      let swap = if events[j].date < events[i].date {
        true
      } else if events[j].date == events[i].date &&
        events[j].amount_cny > events[i].amount_cny {
        true
      } else {
        false
      }
      if swap {
        let tmp = events[i]
        events[i] = events[j]
        events[j] = tmp
      }
    }
  }
  events
}
