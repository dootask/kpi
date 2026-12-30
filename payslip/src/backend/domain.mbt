///|
/// Domain logic for DooTask Payslip:
/// - Server i18n (zh / en)
/// - Money & period formatting
/// - Batch & single payslip validation (PERIOD_RE, AMOUNT_MAX_CENTS, parseScheduledAt, normalizeItems, parseBatchRow)
/// - Cost guard projection & breach formatting
/// - Notification templates (5 types, legacy migration, placeholder rendering, open-micro-app footer)
/// - Salary template input validation
/// - Backup filename validation

///|
pub const AMOUNT_MAX_CENTS : Int64 = 10_000_000_000L // 100 million yuan

///|
pub const MAX_NOTIFY_TEMPLATE_LEN : Int32 = 4000

///|
pub const MAX_SIGNATURE_BYTES : Int32 = 600_000

///|
pub const MAX_DISPUTE_LEN : Int32 = 2000

///|
pub const BACKUP_KEEP : Int32 = 7

///|
pub fn req_lang(headers : Map[@http.CaseInsensitiveString, String]) -> String {
  let raw = headers
    .get(@http.CaseInsensitiveString("x-lang"))
    .unwrap_or("zh")
    .trim()
    .to_owned()
  if raw == "" || raw.has_prefix("zh") {
    "zh"
  } else {
    "en"
  }
}

///|
pub fn st(lang : String, zh : String, en : String) -> String {
  if lang == "zh" { zh } else { en }
}

///|
fn is_ascii_digit_u16(c : UInt16) -> Bool {
  c >= '0' && c <= '9'
}

///|
/// Matches `^\d{4}-\d{2}$`.
pub fn is_valid_period(s : String) -> Bool {
  if s.length() != 7 {
    return false
  }
  is_ascii_digit_u16(s[0]) &&
  is_ascii_digit_u16(s[1]) &&
  is_ascii_digit_u16(s[2]) &&
  is_ascii_digit_u16(s[3]) &&
  s[4] == '-' &&
  is_ascii_digit_u16(s[5]) &&
  is_ascii_digit_u16(s[6])
}

///|
/// Matches `^payslip-\d{8}-\d{6}(-\d+)?\.db$`.
pub fn is_valid_backup_name(name : String) -> Bool {
  if !name.has_prefix("payslip-") || !name.has_suffix(".db") {
    return false
  }
  let inner = name[8:name.length() - 3].to_owned()
  if inner.length() < 15 {
    return false
  }
  for i in 0..<8 {
    if !is_ascii_digit_u16(inner[i]) {
      return false
    }
  }
  if inner[8] != '-' {
    return false
  }
  for i in 9..<15 {
    if !is_ascii_digit_u16(inner[i]) {
      return false
    }
  }
  if inner.length() == 15 {
    return true
  }
  if inner[15] != '-' || inner.length() == 16 {
    return false
  }
  for i in 16..<inner.length() {
    if !is_ascii_digit_u16(inner[i]) {
      return false
    }
  }
  true
}

///|
pub fn check_amount(amount : Int64, lang : String) -> String? {
  if amount < 0L {
    return Some(st(lang, "金额不能为负", "Amount cannot be negative"))
  }
  if amount > AMOUNT_MAX_CENTS {
    return Some(
      st(
        lang,
        "金额超出上限（最多 1 亿元）",
        "Amount exceeds the limit (max 100 million yuan)",
      ),
    )
  }
  None
}

///|
/// Parse and validate `scheduledAt` ISO string; must be > now + 60s.
pub fn parse_scheduled_at(
  raw : String?,
  now_ms : Int64,
  lang : String,
) -> Result[String, String] {
  let s = match raw {
    Some(v) => v.trim().to_owned()
    None => ""
  }
  if s == "" {
    return Err(
      st(lang, "请选择定时发放时间", "Please choose a scheduled issue time"),
    )
  }
  let t = match @plugin_kit.parse_iso_to_ms(s) {
    Some(ms) => ms
    None =>
      return Err(
        st(lang, "定时发放时间格式无效", "Invalid scheduled issue time format"),
      )
  }
  if t <= now_ms + 60_000L {
    return Err(
      st(
        lang,
        "定时发放时间需晚于当前时间",
        "Scheduled issue time must be later than the current time",
      ),
    )
  }
  Ok(@plugin_kit.format_iso_ms(t))
}

///|
/// Format cents as `¥12,700.00` (with thousands separators and 2 decimals).
pub fn format_money_cents(cents : Int64) -> String {
  let neg = cents < 0L
  let abs_val = if neg { -cents } else { cents }
  let yuan_part = abs_val / 100L
  let cent_part = abs_val % 100L
  let raw_int = yuan_part.to_string()
  let buf = StringBuilder()
  buf.write_char('¥')
  if neg {
    buf.write_char('-')
  }
  let len = raw_int.length()
  for i in 0..<len {
    if i > 0 && (len - i) % 3 == 0 {
      buf.write_char(',')
    }
    buf.write_char(raw_int[i].to_int().unsafe_to_char())
  }
  buf.write_char('.')
  if cent_part < 10L {
    buf.write_char('0')
  }
  buf.write_string(cent_part.to_string())
  buf.to_string()
}

///|
/// Plain decimal yuan string without commas (for cost breach messages, matching `(cents / 100).toFixed(2)`).
pub fn format_yuan_plain(cents : Int64) -> String {
  let neg = cents < 0L
  let abs_val = if neg { -cents } else { cents }
  let yuan_part = abs_val / 100L
  let cent_part = abs_val % 100L
  let buf = StringBuilder()
  if neg {
    buf.write_char('-')
  }
  buf.write_string(yuan_part.to_string())
  buf.write_char('.')
  if cent_part < 10L {
    buf.write_char('0')
  }
  buf.write_string(cent_part.to_string())
  buf.to_string()
}

///|
/// Format `YYYY-MM` -> zh: `2026 年 6 月`, en: `June 2026`.
pub fn format_period_str(period : String, lang : String) -> String {
  if !is_valid_period(period) {
    return period
  }
  let year = period[:4].to_owned()
  let month = @string.parse_int(period[5:7].to_owned()) catch {
    _ => return period
  }
  if lang == "zh" {
    "\{year} 年 \{month} 月"
  } else {
    let mname = match month {
      1 => "January"
      2 => "February"
      3 => "March"
      4 => "April"
      5 => "May"
      6 => "June"
      7 => "July"
      8 => "August"
      9 => "September"
      10 => "October"
      11 => "November"
      12 => "December"
      _ => return period
    }
    "\{mname} \{year}"
  }
}

///|
fn parse_json_number_to_int64(v : Json?) -> Int64? {
  match v {
    Some(Number(n, ..)) => {
      if n.is_nan() || n.is_inf() {
        return None
      }
      Some(round_to_int64(n))
    }
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        return None
      }
      let d = @string.parse_double(t) catch { _ => return None }
      if d.is_nan() || d.is_inf() {
        return None
      }
      Some(round_to_int64(d))
    }
    _ => None
  }
}

///|
fn parse_json_number_to_int32(v : Json?) -> Int32? {
  match parse_json_number_to_int64(v) {
    Some(n) => Some(n.to_int())
    None => None
  }
}

///|
/// Clean line items array from JSON: drop empty labels / non-numeric amounts / invalid types; round to cents.
pub fn normalize_items_from_json(raw : Json?) -> Array[PayslipItem] {
  match raw {
    Some(Array(arr)) => {
      let out : Array[PayslipItem] = []
      for item in arr {
        match item {
          Object(m) => {
            let label = match m.get("label") {
              Some(String(l)) => l.trim().to_owned()
              _ => ""
            }
            if label == "" {
              continue
            }
            let amount = match parse_json_number_to_int64(m.get("amount")) {
              Some(a) => a
              None => continue
            }
            let item_type = match m.get("type") {
              Some(String("earning")) => "earning"
              Some(String("deduction")) => "deduction"
              _ => continue
            }
            out.push({ label, amount, item_type })
          }
          _ => ()
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn totals_of_items(items : Array[PayslipItem]) -> (Int64, Int64, Int64) {
  let mut gross : Int64 = 0L
  let mut deduction : Int64 = 0L
  for it in items {
    if it.item_type == "earning" {
      gross += it.amount
    } else {
      deduction += it.amount
    }
  }
  (gross, deduction, gross - deduction)
}

///|
pub(all) struct ParsedBatchRow {
  idx : Int32
  ok : Bool
  error : String?
  user_id : Int32
  period : String
  items : Array[PayslipItem]
  gross : Int64
  deduction : Int64
  net : Int64
  remark : String?
}

///|
/// Validate and parse a single row in `POST /api/payslips/batch`.
pub fn parse_batch_row(
  row_json : Json,
  i : Int32,
  batch_period : String,
  lang : String,
) -> ParsedBatchRow {
  let m = match row_json {
    Object(obj) => obj
    _ => Map([])
  }
  let idx = parse_json_number_to_int32(m.get("idx")).unwrap_or(i)
  let user_id_opt = parse_json_number_to_int32(m.get("userId"))
  let user_id = user_id_opt.unwrap_or(0)
  let period = match m.get("period") {
    Some(String(s)) => s.trim().to_owned()
    _ => batch_period.trim().to_owned()
  }
  let remark : String? = match m.get("remark") {
    Some(String(s)) => Some(s)
    _ => None
  }
  fn fail(err : String) -> ParsedBatchRow {
    {
      idx,
      ok: false,
      error: Some(err),
      user_id,
      period,
      items: [],
      gross: 0L,
      deduction: 0L,
      net: 0L,
      remark,
    }
  }

  if user_id <= 0 {
    return fail(st(lang, "员工无效", "Invalid employee"))
  }
  if !is_valid_period(period) {
    return fail(st(lang, "月份无效", "Invalid month"))
  }
  let items = normalize_items_from_json(m.get("items"))
  if items.is_empty() {
    return fail(st(lang, "无有效明细", "No valid line items"))
  }
  for it in items {
    if check_amount(it.amount, lang) is Some(err) {
      return fail("\{it.label}：\{err}")
    }
  }
  let (gross, deduction, net) = totals_of_items(items)
  if gross > AMOUNT_MAX_CENTS || deduction > AMOUNT_MAX_CENTS {
    return fail(
      st(
        lang,
        "金额合计超出上限（最多 1 亿元）",
        "Total amount exceeds the limit (max 100 million yuan)",
      ),
    )
  }
  {
    idx,
    ok: true,
    error: None,
    user_id,
    period,
    items,
    gross,
    deduction,
    net,
    remark,
  }
}

///|
/// Parse and validate `SalaryTemplateInput` (matches `salary-templates.ts`).
pub fn parse_template_input(
  body : Map[String, Json],
  lang : String,
) -> Result[SalaryTemplateInput, String] {
  let name = match body.get("name") {
    Some(String(s)) => s.trim().to_owned()
    _ => ""
  }
  if name == "" {
    return Err(st(lang, "请填写模板名", "Please enter a template name"))
  }
  let raw_items = match body.get("items") {
    Some(Array(arr)) if !arr.is_empty() => arr
    _ =>
      return Err(st(lang, "至少添加一条明细", "Add at least one line item"))
  }
  let items : Array[SalaryTemplateItem] = []
  for item in raw_items {
    let m = match item {
      Object(obj) => obj
      _ =>
        return Err(
          st(lang, "明细项名不能为空", "Line item name cannot be empty"),
        )
    }
    let label = match m.get("label") {
      Some(String(l)) => l.trim().to_owned()
      _ => ""
    }
    if label == "" {
      return Err(st(lang, "明细项名不能为空", "Line item name cannot be empty"))
    }
    let item_type = match m.get("type") {
      Some(String("earning")) => "earning"
      Some(String("deduction")) => "deduction"
      _ => return Err(st(lang, "明细类型无效", "Invalid line item type"))
    }
    let mut default_amount : Int64? = None
    match m.get("defaultAmount") {
      None | Some(Null) | Some(String("")) => ()
      Some(v) =>
        match parse_json_number_to_int64(Some(v)) {
          Some(n) if n >= 0L => default_amount = Some(n)
          _ => return Err(st(lang, "预设金额无效", "Invalid preset amount"))
        }
    }
    items.push({ label, item_type, default_amount })
  }
  Ok({ name, items })
}

///|
// ---- Cost Guard ----
pub fn evaluate_issue_breaches(
  store : Store,
  entries : Array[IssueEntry],
) -> Array[CostBreachResult] raise @plugin_kit.ApiFail {
  let cfg = store.get_cost_config()
  if cfg.monthly_total_cents is None && cfg.per_person_net_cents is None {
    return []
  }
  if entries.is_empty() {
    return []
  }

  let periods : Array[String] = []
  let by_period : Map[String, Array[IssueEntry]] = Map([])
  for e in entries {
    match by_period.get(e.period) {
      Some(arr) => arr.push(e)
      None => {
        periods.push(e.period)
        by_period[e.period] = [e]
      }
    }
  }

  let out : Array[CostBreachResult] = []
  for period in periods {
    let list = by_period.get(period).unwrap_or([])
    let existing = store.list_issued_amounts_for_period(period)
    let gross_by_user : Map[Int32, Int64] = Map([])
    let net_by_user : Map[Int32, Int64] = Map([])
    for r in existing {
      gross_by_user[r.0] = r.1
      net_by_user[r.0] = r.2
    }
    let name_by_user : Map[Int32, String] = Map([])
    for e in list {
      gross_by_user[e.user_id] = e.gross
      net_by_user[e.user_id] = e.net
      if e.name is Some(n) && n != "" {
        name_by_user[e.user_id] = n
      }
    }
    let mut projected_total : Int64 = 0L
    for _, g in gross_by_user {
      projected_total += g
    }
    let total_exceeded = match cfg.monthly_total_cents {
      Some(limit) => projected_total > limit
      None => false
    }
    let per_person : Array[PerPersonBreach] = []
    if cfg.per_person_net_cents is Some(limit) {
      let seen : Array[Int32] = []
      for e in list {
        if seen.contains(e.user_id) {
          continue
        }
        seen.push(e.user_id)
        let net = net_by_user.get(e.user_id).unwrap_or(0L)
        if net > limit {
          per_person.push({
            user_id: e.user_id,
            name: name_by_user.get(e.user_id).unwrap_or("用户#\{e.user_id}"),
            net_cents: net,
            limit_cents: limit,
            over_by_cents: net - limit,
          })
        }
      }
    }
    if total_exceeded || !per_person.is_empty() {
      let over_by = match cfg.monthly_total_cents {
        Some(limit) if total_exceeded => projected_total - limit
        _ => 0L
      }
      out.push({
        period,
        total_exceeded,
        projected_total_cents: projected_total,
        limit_total_cents: cfg.monthly_total_cents,
        over_by_cents: over_by,
        per_person,
      })
    }
  }
  out
}

///|
pub fn format_breach_message(
  breaches : Array[CostBreachResult],
  lang : String,
) -> String {
  let parts : Array[String] = []
  for b in breaches {
    if b.total_exceeded {
      let limit_val = b.limit_total_cents.unwrap_or(0L)
      if lang == "zh" {
        parts.push(
          "\{b.period} 月度应发合计将达 ¥\{format_yuan_plain(b.projected_total_cents)}，超月总上限 ¥\{format_yuan_plain(limit_val)}（超 ¥\{format_yuan_plain(b.over_by_cents)}）",
        )
      } else {
        parts.push(
          "\{b.period} monthly gross total will reach ¥\{format_yuan_plain(b.projected_total_cents)}, exceeding the monthly cap of ¥\{format_yuan_plain(limit_val)} (over by ¥\{format_yuan_plain(b.over_by_cents)})",
        )
      }
    }
    for p in b.per_person {
      if lang == "zh" {
        parts.push(
          "\{b.period} \{p.name} 实发 ¥\{format_yuan_plain(p.net_cents)}，超单人上限 ¥\{format_yuan_plain(p.limit_cents)}（超 ¥\{format_yuan_plain(p.over_by_cents)}）",
        )
      } else {
        parts.push(
          "\{b.period} \{p.name} net pay ¥\{format_yuan_plain(p.net_cents)}, exceeding the per-person cap of ¥\{format_yuan_plain(p.limit_cents)} (over by ¥\{format_yuan_plain(p.over_by_cents)})",
        )
      }
    }
  }
  let joined = StringBuilder()
  let sep = if lang == "zh" { "；" } else { "; " }
  for i, part in parts {
    if i > 0 {
      joined.write_string(sep)
    }
    joined.write_string(part)
  }
  if lang == "zh" {
    "本次发放将突破成本阈值：\{joined.to_string()}"
  } else {
    "This issuance will breach the cost threshold: \{joined.to_string()}"
  }
}

///|
// ---- Notification Templates ----
pub const NOTIFY_TYPE_ISSUED : String = "issued"

///|
pub const NOTIFY_TYPE_REMARK : String = "remark"

///|
pub const NOTIFY_TYPE_REMINDER : String = "reminder"

///|
pub const NOTIFY_TYPE_DISPUTE_RAISED : String = "disputeRaised"

///|
pub const NOTIFY_TYPE_DISPUTE_REPLIED : String = "disputeReplied"

///|
pub fn all_notify_types() -> Array[String] {
  [
    NOTIFY_TYPE_ISSUED,
    NOTIFY_TYPE_REMARK,
    NOTIFY_TYPE_REMINDER,
    NOTIFY_TYPE_DISPUTE_RAISED,
    NOTIFY_TYPE_DISPUTE_REPLIED,
  ]
}

///|
pub fn is_valid_notify_type(t : String) -> Bool {
  t == NOTIFY_TYPE_ISSUED ||
  t == NOTIFY_TYPE_REMARK ||
  t == NOTIFY_TYPE_REMINDER ||
  t == NOTIFY_TYPE_DISPUTE_RAISED ||
  t == NOTIFY_TYPE_DISPUTE_REPLIED
}

///|
pub struct NotifyDef {
  ntype : String
  audience : String
  label_zh : String
  label_en : String
  desc_zh : String
  desc_en : String
  builtin_zh : String
  builtin_en : String
  placeholders : Array[String]
}

///|
pub fn notify_def(ntype : String) -> NotifyDef {
  match ntype {
    "remark" => {
      ntype: "remark",
      audience: "employee",
      label_zh: "备注更新",
      label_en: "Remark updated",
      desc_zh: "管理员追加备注并勾选「通知员工」时，私信给员工。",
      desc_en: "Sent to the employee when an admin adds a remark and opts to notify.",
      builtin_zh: "📌 **{period} 工资条备注更新**\n\n{nickname} 你好，你的 {period} 工资条有新的备注：\n> {remark}",
      builtin_en: "📌 **Remark updated on your {period} payslip**\n\nHi {nickname}, your payslip for {period} has a new remark:\n> {remark}",
      placeholders: ["nickname", "period", "remark"],
    }
    "reminder" => {
      ntype: "reminder",
      audience: "employee",
      label_zh: "催办未查看",
      label_en: "Unviewed reminder",
      desc_zh: "管理员对「已发放但未查看」的员工点催阅时，私信给员工。",
      desc_en: "Sent to the employee when an admin nudges an issued-but-unviewed payslip.",
      builtin_zh: "🔔 **{period} 工资条待查看**\n\n{nickname} 你好，你的 {period} 工资条已发放但还未查看，请及时打开确认。",
      builtin_en: "🔔 **Payslip for {period} awaiting your review**\n\nHi {nickname}, your payslip for {period} has been issued but not yet viewed. Please open and confirm it soon.",
      placeholders: ["nickname", "period"],
    }
    "disputeRaised" => {
      ntype: "disputeRaised",
      audience: "admins",
      label_zh: "员工提交异议",
      label_en: "Dispute raised",
      desc_zh: "员工对工资条提交异议时，私信给全体管理员。",
      desc_en: "Sent to all admins when an employee raises a dispute on a payslip.",
      builtin_zh: "⚠️ **{employee} 对 {period} 工资条提出异议**\n\n{employee} 对 {period} 工资条（实发 {net}）提交了异议：\n> {message}\n\n请及时在工资条应用中处理。",
      builtin_en: "⚠️ **{employee} raised a dispute on the {period} payslip**\n\n{employee} submitted a dispute on the {period} payslip (net {net}):\n> {message}\n\nPlease handle it in the Payslip app soon.",
      placeholders: ["employee", "period", "net", "message"],
    }
    "disputeReplied" => {
      ntype: "disputeReplied",
      audience: "employee",
      label_zh: "异议处理回复",
      label_en: "Dispute handled",
      desc_zh: "管理员回复或标记解决异议时，私信给提交异议的员工。",
      desc_en: "Sent to the employee when an admin replies to or resolves their dispute.",
      builtin_zh: "💬 **你的 {period} 工资条异议有回复**\n\n{nickname} 你好，管理员处理了你对 {period} 工资条的异议：\n> {reply}",
      builtin_en: "💬 **Update on your {period} payslip dispute**\n\nHi {nickname}, the admin has handled your dispute on the {period} payslip:\n> {reply}",
      placeholders: ["nickname", "period", "reply"],
    }
    _ => {
      ntype: "issued",
      audience: "employee",
      label_zh: "工资条发放/重发",
      label_en: "Payslip issued / resent",
      desc_zh: "发放工资条或重发通知时，私信给员工。",
      desc_en: "Sent to the employee when a payslip is issued or the notice is resent.",
      builtin_zh: "📄 **{period} 工资条已发放**\n\n{nickname} 你好，你的 {period} 工资条已发放：\n- 应发合计：{gross}\n- 扣除合计：{deduction}\n- **实发：{net}**\n\n如有疑问请联系管理员。",
      builtin_en: "📄 **Payslip for {period} issued**\n\nHi {nickname}, your payslip for {period} has been issued:\n- Gross total: {gross}\n- Total deductions: {deduction}\n- **Net pay: {net}**\n\nPlease contact the administrator if you have any questions.",
      placeholders: ["nickname", "period", "gross", "deduction", "net", "remark"],
    }
  }
}

///|
fn placeholder_label(key : String, lang : String) -> String {
  match key {
    "nickname" | "employee" => st(lang, "员工昵称", "Employee name")
    "period" =>
      st(lang, "工资月份（如 2026 年 6 月）", "Pay period (e.g. June 2026)")
    "gross" => st(lang, "应发合计（¥）", "Gross total (¥)")
    "deduction" => st(lang, "扣除合计（¥）", "Total deductions (¥)")
    "net" => st(lang, "实发（¥）", "Net pay (¥)")
    "remark" => st(lang, "备注", "Remark")
    "message" => st(lang, "异议内容", "Dispute content")
    "reply" => st(lang, "管理员回复", "Admin reply")
    _ => key
  }
}

///|
pub fn get_notify_config(
  store : Store,
  ntype : String,
) -> (String, String?) raise @plugin_kit.ApiFail {
  let mk = "notify_mode_\{ntype}"
  let ck = "notify_custom_\{ntype}"
  let s = store.get_settings([mk, ck])
  let raw_mode = s.get(mk)
  let mut mode = match raw_mode {
    Some("en") => "en"
    Some("custom") => "custom"
    _ => "zh"
  }
  let mut custom = s.get(ck)
  if ntype == NOTIFY_TYPE_ISSUED && raw_mode is None {
    if store.get_setting(SETTING_NOTIFY_TEMPLATE) is Some(legacy) {
      if legacy.trim().to_owned() != "" {
        mode = "custom"
        custom = Some(legacy)
      }
    }
  }
  (mode, custom)
}

///|
pub fn set_notify_config(
  store : Store,
  ntype : String,
  mode : String,
  custom : String?,
) -> Unit raise @plugin_kit.ApiFail {
  store.set_setting("notify_mode_\{ntype}", Some(mode))
  if mode == "custom" {
    let trimmed = custom.unwrap_or("").trim().to_owned()
    store.set_setting("notify_custom_\{ntype}", Some(trimmed))
  } else {
    store.set_setting("notify_custom_\{ntype}", None)
  }
  if ntype == NOTIFY_TYPE_ISSUED {
    store.set_setting(SETTING_NOTIFY_TEMPLATE, None)
  }
}

///|
pub fn resolve_notify_template(
  store : Store,
  ntype : String,
) -> (String, String) raise @plugin_kit.ApiFail {
  let (mode, custom) = get_notify_config(store, ntype)
  if mode == "custom" {
    if custom is Some(c) && c.trim().to_owned() != "" {
      return (c, "zh")
    }
  }
  let lang = if mode == "en" { "en" } else { "zh" }
  let def = notify_def(ntype)
  (if lang == "en" { def.builtin_en } else { def.builtin_zh }, lang)
}

///|
pub fn list_notify_configs_json(
  store : Store,
  lang : String,
) -> Array[Json] raise @plugin_kit.ApiFail {
  let out : Array[Json] = []
  for ntype in all_notify_types() {
    let def = notify_def(ntype)
    let (mode, custom) = get_notify_config(store, ntype)
    let obj : Map[String, Json] = Map([])
    obj["type"] = Json::string(def.ntype)
    obj["audience"] = Json::string(def.audience)
    obj["label"] = Json::string(if lang == "zh" { def.label_zh } else { def.label_en })
    obj["desc"] = Json::string(if lang == "zh" { def.desc_zh } else { def.desc_en })
    obj["mode"] = Json::string(mode)
    obj["custom"] = opt_str_json(custom)
    obj["builtinZh"] = Json::string(def.builtin_zh)
    obj["builtinEn"] = Json::string(def.builtin_en)
    let phs : Array[Json] = []
    for k in def.placeholders {
      let po : Map[String, Json] = Map([])
      po["key"] = Json::string(k)
      po["label"] = Json::string(placeholder_label(k, lang))
      phs.push(Json::object(po))
    }
    obj["placeholders"] = Json::array(phs)
    out.push(Json::object(obj))
  }
  out
}

///|
pub fn app_entry_footer(lang : String) -> String {
  let label = if lang == "zh" { "查看工资条" } else { "View payslip" }
  "\n\n> <div class=\"open-micro-app\" data-app-id=\"payslip\" data-app-key=\"payslip\">👉 \{label}</div>"
}

///|
fn is_word_char(c : UInt16) -> Bool {
  (c >= 'a' && c <= 'z') ||
  (c >= 'A' && c <= 'Z') ||
  (c >= '0' && c <= '9') ||
  c == '_'
}

///|
/// Replace `{key}` placeholders using `vars`; unknown keys stay verbatim.
pub fn render_template(tpl : String, vars : Map[String, String]) -> String {
  let buf = StringBuilder()
  let len = tpl.length()
  let mut i = 0
  while i < len {
    if tpl[i] == '{' {
      let mut j = i + 1
      while j < len && is_word_char(tpl[j]) {
        j += 1
      }
      if j > i + 1 && j < len && tpl[j] == '}' {
        let key = tpl[i + 1:j].to_owned()
        match vars.get(key) {
          Some(v) => buf.write_string(v)
          None => {
            buf.write_char('{')
            buf.write_string(key)
            buf.write_char('}')
          }
        }
        i = j + 1
        continue
      }
    }
    buf.write_char(tpl[i].to_int().unsafe_to_char())
    i += 1
  }
  buf.to_string()
}

///|
pub fn build_payslip_vars(
  period : String,
  gross : Int64,
  deduction : Int64,
  net : Int64,
  remark : String?,
  nickname : String,
  lang : String,
) -> Map[String, String] {
  let vars : Map[String, String] = Map([])
  vars["nickname"] = nickname
  vars["period"] = format_period_str(period, lang)
  vars["gross"] = format_money_cents(gross)
  vars["deduction"] = format_money_cents(deduction)
  vars["net"] = format_money_cents(net)
  vars["remark"] = remark.unwrap_or("")
  vars
}
