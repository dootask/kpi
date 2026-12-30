///|
/// Pure domain logic for Roster: date math, tenure calculation, contract expiry
/// alert tiers, upcoming birthday/anniversary countdown, sensitive data masking,
/// certificate & celebration template rendering, and CSV export builders.

///|
pub fn today_iso_date() -> String {
  // Use UTC+8 business date offset (8 * 3_600_000 ms) so local HR calendar dates align cleanly
  let ts_ms = @plugin_kit.now_ms() + 8L * 3_600_000L
  @plugin_kit.format_date_utc(ts_ms)
}

///|
pub fn pad2(n : Int32) -> String {
  if n < 10 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
pub fn pad4(n : Int32) -> String {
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
pub fn parse_ymd(raw : String) -> (Int32, Int32, Int32)? {
  let s = raw.trim().to_owned()
  if s.length() < 10 {
    return None
  }
  let head = s[:10].to_owned()
  if head[4] != '-' || head[7] != '-' {
    return None
  }
  let y = @string.parse_int(head[:4].to_owned()) catch { _ => return None }
  let m = @string.parse_int(head[5:7].to_owned()) catch { _ => return None }
  let d = @string.parse_int(head[8:10].to_owned()) catch { _ => return None }
  if y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31 {
    return None
  }
  Some((y, m, d))
}

///|
pub fn is_leap_year(year : Int32) -> Bool {
  (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

///|
pub fn days_in_month(year : Int32, month : Int32) -> Int32 {
  match month {
    1 | 3 | 5 | 7 | 8 | 10 | 12 => 31
    4 | 6 | 9 | 11 => 30
    2 => if is_leap_year(year) { 29 } else { 28 }
    _ => 30
  }
}

///|
pub fn ymd_to_epoch_days(year : Int32, month : Int32, day : Int32) -> Int32 {
  let sec = @plugin_kit.datetime_to_unix_sec(year, month, day)
  (sec / 86400L).to_int()
}

///|
pub fn days_between_ymd(from_ymd : String, to_ymd : String) -> Int32? {
  match (parse_ymd(from_ymd), parse_ymd(to_ymd)) {
    (Some((y1, m1, d1)), Some((y2, m2, d2))) =>
      Some(ymd_to_epoch_days(y2, m2, d2) - ymd_to_epoch_days(y1, m1, d1))
    _ => None
  }
}

///|
pub fn add_days_ymd(base_ymd : String, delta_days : Int32) -> String {
  match parse_ymd(base_ymd) {
    Some((y, m, d)) => {
      let base_ms = @plugin_kit.datetime_to_unix_ms(y, m, d)
      let target_ms = base_ms + delta_days.to_int64() * 86_400_000L
      @plugin_kit.format_date_utc(target_ms)
    }
    None => base_ymd
  }
}

///|
pub fn format_ymd(year : Int32, month : Int32, day : Int32) -> String {
  "\{pad4(year)}-\{pad2(month)}-\{pad2(day)}"
}

///|
/// Compute accurate tenure in years, months, and total days.
/// For resigned employees with a `resign_date`, tenure stops at `resign_date`.
pub fn calc_tenure(
  hire_date : String,
  resign_date : String,
  status : String,
  today : String,
) -> TenureInfo {
  let end_date = if status == "resigned" && resign_date.trim().to_owned() != "" {
    resign_date
  } else {
    today
  }
  match (parse_ymd(hire_date), parse_ymd(end_date)) {
    (Some((hy, hm, hd)), Some((ey, em, ed))) => {
      let total_days = ymd_to_epoch_days(ey, em, ed) -
        ymd_to_epoch_days(hy, hm, hd)
      if total_days <= 0 {
        return {
          years: 0,
          months: 0,
          total_days: 0,
          label_zh: "未满1个月",
          label_en: "< 1m",
        }
      }
      let mut years = ey - hy
      let mut months = em - hm
      if ed < hd {
        months -= 1
      }
      if months < 0 {
        years -= 1
        months += 12
      }
      if years < 0 {
        years = 0
        months = 0
      }
      let label_zh = if years > 0 && months > 0 {
        "\{years}年\{months}个月"
      } else if years > 0 {
        "\{years}年"
      } else if months > 0 {
        "\{months}个月"
      } else {
        "\{total_days}天"
      }
      let label_en = if years > 0 && months > 0 {
        "\{years}y \{months}m"
      } else if years > 0 {
        "\{years}y"
      } else if months > 0 {
        "\{months}m"
      } else {
        "\{total_days}d"
      }
      { years, months, total_days, label_zh, label_en }
    }
    _ => {
      years: 0,
      months: 0,
      total_days: 0,
      label_zh: "-",
      label_en: "-",
    }
  }
}

///|
/// Calculate days left until labor contract expiration and alert tier.
/// Returns `(days_left, tier)` where tier is one of:
/// `expired` | `urgent_15` | `soon_30` | `upcoming_60` | `normal` | `none`
pub fn calc_contract_alert(
  contract_end_date : String,
  contract_type : String,
  status : String,
  today : String,
) -> (Int32?, String) {
  if status == "resigned" || contract_type == "open_ended" {
    return (None, "none")
  }
  match days_between_ymd(today, contract_end_date) {
    None => (None, "none")
    Some(days) => {
      let tier = if days < 0 {
        "expired"
      } else if days <= 15 {
        "urgent_15"
      } else if days <= 30 {
        "soon_30"
      } else if days <= 60 {
        "upcoming_60"
      } else {
        "normal"
      }
      (Some(days), tier)
    }
  }
}

///|
/// Calculate days left until probation end date and alert tier.
/// Returns `(days_left, tier)` where tier is one of:
/// `overdue` | `urgent_7` | `soon_15` | `upcoming_30` | `normal` | `none`
pub fn calc_probation_alert(
  probation_end_date : String,
  regular_date : String,
  status : String,
  today : String,
) -> (Int32?, String) {
  if status != "probation" {
    return (None, "none")
  }
  let target_date = {
    let p = probation_end_date.trim().to_owned()
    if p != "" { p } else { regular_date.trim().to_owned() }
  }
  match days_between_ymd(today, target_date) {
    None => (None, "none")
    Some(days) => {
      let tier = if days < 0 {
        "overdue"
      } else if days <= 7 {
        "urgent_7"
      } else if days <= 15 {
        "soon_15"
      } else if days <= 30 {
        "upcoming_30"
      } else {
        "normal"
      }
      (Some(days), tier)
    }
  }
}

///|
/// Calculate days left until a credential/qualification expires and alert tier.
/// Returns `(days_left, tier)` where tier is one of:
/// `expired` | `urgent_15` | `soon_30` | `upcoming_60` | `normal` | `none`
pub fn calc_credential_alert(
  expiry_date : String,
  today : String,
) -> (Int32?, String) {
  let target = expiry_date.trim().to_owned()
  if target == "" {
    return (None, "none")
  }
  match days_between_ymd(today, target) {
    None => (None, "none")
    Some(days) => {
      let tier = if days < 0 {
        "expired"
      } else if days <= 15 {
        "urgent_15"
      } else if days <= 30 {
        "soon_30"
      } else if days <= 60 {
        "upcoming_60"
      } else {
        "normal"
      }
      (Some(days), tier)
    }
  }
}

///|
/// Days until the next occurrence of a MM-DD date (e.g., birthday), 0..366.
pub fn days_until_month_day(date_str : String, today : String) -> Int32? {
  match (parse_ymd(date_str), parse_ymd(today)) {
    (Some((_, m, d)), Some((ty, tm, td))) => {
      let today_days = ymd_to_epoch_days(ty, tm, td)
      let max_d_this = days_in_month(ty, m)
      let eff_d_this = if d > max_d_this { max_d_this } else { d }
      let this_year_days = ymd_to_epoch_days(ty, m, eff_d_this)
      if this_year_days >= today_days {
        Some(this_year_days - today_days)
      } else {
        let ny = ty + 1
        let max_d_next = days_in_month(ny, m)
        let eff_d_next = if d > max_d_next { max_d_next } else { d }
        let next_year_days = ymd_to_epoch_days(ny, m, eff_d_next)
        Some(next_year_days - today_days)
      }
    }
    _ => None
  }
}

///|
/// Calculate days until the next work anniversary (at least 1 full year) and the milestone year count.
pub fn calc_next_anniversary(
  hire_date : String,
  status : String,
  today : String,
) -> (Int32?, Int32) {
  if status == "resigned" {
    return (None, 0)
  }
  match (parse_ymd(hire_date), parse_ymd(today)) {
    (Some((hy, hm, hd)), Some((ty, tm, td))) => {
      let today_days = ymd_to_epoch_days(ty, tm, td)
      let max_d_this = days_in_month(ty, hm)
      let eff_d_this = if hd > max_d_this { max_d_this } else { hd }
      let this_year_days = ymd_to_epoch_days(ty, hm, eff_d_this)
      let (target_year, target_days) = if this_year_days >= today_days &&
        ty > hy {
        (ty, this_year_days)
      } else {
        let ny = if ty < hy { hy + 1 } else { ty + 1 }
        let max_d_next = days_in_month(ny, hm)
        let eff_d_next = if hd > max_d_next { max_d_next } else { hd }
        (ny, ymd_to_epoch_days(ny, hm, eff_d_next))
      }
      let milestone = target_year - hy
      if milestone <= 0 {
        (None, 0)
      } else {
        (Some(target_days - today_days), milestone)
      }
    }
    _ => (None, 0)
  }
}

///|
/// Mask ID card number (keeps first 4 and last 4 characters when long enough).
pub fn mask_id_card(raw : String) -> String {
  let s = raw.trim().to_owned()
  let n = s.length()
  if n == 0 {
    return ""
  }
  if n <= 6 {
    return "******"
  }
  if n <= 10 {
    return s[:2].to_owned() + "****" + s[n - 2:].to_owned()
  }
  s[:4].to_owned() + "**********" + s[n - 4:].to_owned()
}

///|
/// Mask phone number (keeps first 3 and last 4 digits when >= 7 chars).
pub fn mask_phone(raw : String) -> String {
  let s = raw.trim().to_owned()
  let n = s.length()
  if n == 0 {
    return ""
  }
  if n < 7 {
    return "****"
  }
  s[:3].to_owned() + "****" + s[n - 4:].to_owned()
}

///|
/// Replace all occurrences of `needle` with `replacement` in `text`.
pub fn replace_all_str(
  text : String,
  needle : String,
  replacement : String,
) -> String {
  if needle == "" {
    return text
  }
  text.replace_all(old=needle, new=replacement)
}

///|
/// Format RMB currency amount cleanly without trailing `.00` when integer.
pub fn format_salary_cny(amount : Double) -> String {
  if amount <= 0.0 {
    return "0"
  }
  let rounded_cents = (amount * 100.0 + 0.5).to_int64()
  let yuan = rounded_cents / 100L
  let cents = (rounded_cents % 100L).to_int()
  let yuan_str = yuan.to_string()
  // Insert thousand separators
  let chars = yuan_str.to_array()
  let buf = StringBuilder()
  let len = chars.length()
  for i in 0..<len {
    if i > 0 && (len - i) % 3 == 0 {
      buf.write_char(',')
    }
    buf.write_char(chars[i])
  }
  if cents == 0 {
    buf.to_string()
  } else {
    buf.to_string() + "." + pad2(cents)
  }
}

///|
/// Format ISO date `YYYY-MM-DD` as Chinese formal date `YYYY年MM月DD日`.
pub fn format_cn_date(ymd : String) -> String {
  match parse_ymd(ymd) {
    Some((y, m, d)) => "\{y}年\{m}月\{d}日"
    None => ymd
  }
}

///|
/// Render a certificate template body/footer with employee and issuance placeholders.
pub fn render_certificate_text(
  template_text : String,
  emp : EmployeeRecord,
  company_name~ : String = "本公司",
  purpose~ : String = "办理个人相关事务",
  issue_date~ : String = "",
  mask_id~ : Bool = false,
) -> String {
  let eff_date = if issue_date.trim().to_owned() == "" {
    today_iso_date()
  } else {
    issue_date.trim().to_owned()
  }
  let eff_company = if company_name.trim().to_owned() == "" {
    "本公司"
  } else {
    company_name.trim().to_owned()
  }
  let eff_purpose = if purpose.trim().to_owned() == "" {
    "办理个人相关事务"
  } else {
    purpose.trim().to_owned()
  }
  let tenure = calc_tenure(emp.hire_date, emp.resign_date, emp.status, eff_date)
  let id_val = if mask_id {
    mask_id_card(emp.id_card_no)
  } else {
    emp.id_card_no
  }
  let monthly_str = format_salary_cny(emp.monthly_salary)
  let annual_str = format_salary_cny(emp.monthly_salary * 12.0)

  let mut out = template_text
  out = replace_all_str(out, "{{company_name}}", eff_company)
  out = replace_all_str(out, "{{name}}", emp.name)
  out = replace_all_str(out, "{{employee_no}}", emp.employee_no)
  out = replace_all_str(out, "{{id_card}}", id_val)
  out = replace_all_str(out, "{{id_card_masked}}", mask_id_card(emp.id_card_no))
  out = replace_all_str(out, "{{department}}", emp.department_name)
  out = replace_all_str(out, "{{position}}", emp.position)
  out = replace_all_str(out, "{{job_level}}", emp.job_level)
  out = replace_all_str(out, "{{hire_date}}", format_cn_date(emp.hire_date))
  out = replace_all_str(out, "{{hire_date_iso}}", emp.hire_date)
  out = replace_all_str(out, "{{monthly_salary}}", monthly_str)
  out = replace_all_str(out, "{{annual_salary}}", annual_str)
  out = replace_all_str(out, "{{work_location}}", emp.work_location)
  out = replace_all_str(out, "{{issue_date}}", format_cn_date(eff_date))
  out = replace_all_str(out, "{{issue_date_iso}}", eff_date)
  out = replace_all_str(out, "{{purpose}}", eff_purpose)
  out = replace_all_str(out, "{{tenure}}", tenure.label_zh)
  out
}

///|
/// Render birthday / anniversary celebration message with `{name}`, `{department}`, `{years}`, etc.
pub fn render_celebration_message(
  template_text : String,
  emp : EmployeeRecord,
  years~ : Int32 = 1,
  company_name~ : String = "本公司",
) -> String {
  let mut out = template_text
  out = replace_all_str(out, "{name}", emp.name)
  out = replace_all_str(out, "{department}", emp.department_name)
  out = replace_all_str(out, "{position}", emp.position)
  out = replace_all_str(out, "{years}", years.to_string())
  out = replace_all_str(out, "{hire_date}", emp.hire_date)
  out = replace_all_str(out, "{birthday}", emp.birthday)
  out = replace_all_str(out, "{company_name}", company_name)
  out
}

///|
pub fn status_label_zh(status : String) -> String {
  match status {
    "active" => "正式在职"
    "probation" => "试用期"
    "resigning" => "待离职"
    "resigned" => "已离职"
    _ => status
  }
}

///|
pub fn status_label_en(status : String) -> String {
  match status {
    "active" => "Active"
    "probation" => "Probation"
    "resigning" => "Resigning"
    "resigned" => "Resigned"
    _ => status
  }
}

///|
pub fn employment_type_label_zh(emp_type : String) -> String {
  match emp_type {
    "full_time" => "全职"
    "probation" => "试用"
    "intern" => "实习"
    "part_time" => "兼职"
    "outsource" => "外包"
    _ => emp_type
  }
}

///|
pub fn employment_type_label_en(emp_type : String) -> String {
  match emp_type {
    "full_time" => "Full-time"
    "probation" => "Probation"
    "intern" => "Intern"
    "part_time" => "Part-time"
    "outsource" => "Contractor"
    _ => emp_type
  }
}

///|
pub fn movement_type_label_zh(mtype : String) -> String {
  match mtype {
    "regularization" => "转正"
    "transfer" => "调岗"
    "promotion" => "晋升"
    "salary_adjust" => "调薪"
    "contract_renew" => "合同续签"
    "resignation" => "离职"
    "rehire" => "复职"
    _ => mtype
  }
}

///|
pub fn education_label_zh(edu : String) -> String {
  match edu {
    "doctor" => "博士"
    "master" => "硕士"
    "bachelor" => "本科"
    "college" => "大专"
    "high_school" => "高中及以下"
    "other" => "其他"
    _ => edu
  }
}

///|
pub fn valid_employee_status(s : String) -> Bool {
  s == "active" || s == "probation" || s == "resigning" || s == "resigned"
}

///|
pub fn valid_employment_type(s : String) -> Bool {
  s == "full_time" ||
  s == "probation" ||
  s == "intern" ||
  s == "part_time" ||
  s == "outsource"
}

///|
pub fn valid_movement_type(s : String) -> Bool {
  s == "regularization" ||
  s == "transfer" ||
  s == "promotion" ||
  s == "salary_adjust" ||
  s == "contract_renew" ||
  s == "resignation" ||
  s == "rehire"
}

///|
pub fn attachment_ext_mime(ext : String) -> String {
  match ext.to_lower() {
    ".jpg" | ".jpeg" => "image/jpeg"
    ".png" => "image/png"
    ".webp" => "image/webp"
    ".pdf" => "application/pdf"
    _ => "application/octet-stream"
  }
}

///|
pub fn valid_custom_field_type(s : String) -> Bool {
  s == "text" || s == "number" || s == "date" || s == "select"
}

///|
pub fn credential_type_label_zh(ctype : String) -> String {
  match ctype {
    "id_card" => "身份证"
    "health_cert" => "健康证"
    "special_op" => "特种作业证"
    "qualification" => "执业资格证"
    "passport" => "护照/通行证"
    "other" => "其他证件"
    _ => ctype
  }
}

///|
pub fn normalize_import_status(raw : String) -> String {
  let s = raw.trim().to_owned()
  let l = s.to_lower()
  match l {
    "active" | "regular" | "在职" | "正式" | "正式在职" => "active"
    "probation" | "试用" | "试用期" => "probation"
    "resigning" | "待离职" | "交接中" => "resigning"
    "resigned" | "已离职" | "离职" => "resigned"
    _ => "active"
  }
}

///|
pub fn normalize_import_employment_type(raw : String) -> String {
  let s = raw.trim().to_owned()
  let l = s.to_lower()
  match l {
    "full_time" | "full-time" | "fulltime" | "全职" | "正式" => "full_time"
    "probation" | "试用" | "试用期" => "probation"
    "intern" | "internship" | "实习" | "实习生" => "intern"
    "part_time" | "part-time" | "parttime" | "兼职" => "part_time"
    "outsource" | "contractor" | "外包" | "劳务派遣" => "outsource"
    _ => "full_time"
  }
}

///|
pub fn normalize_import_contract_type(raw : String) -> String {
  let s = raw.trim().to_owned()
  let l = s.to_lower()
  match l {
    "fixed_term" | "fixed" | "固定期限" => "fixed_term"
    "open_ended" | "open-ended" | "无固定期限" => "open_ended"
    "internship" | "实习协议" => "internship"
    "labor_service" | "service" | "劳务协议" => "labor_service"
    _ => "fixed_term"
  }
}

///|
pub fn normalize_import_education(raw : String) -> String {
  let s = raw.trim().to_owned()
  let l = s.to_lower()
  match l {
    "doctor" | "phd" | "doctorate" | "博士" => "doctor"
    "master" | "硕士" | "研究生" => "master"
    "bachelor" | "本科" | "学士" => "bachelor"
    "college" | "associate" | "大专" | "专科" => "college"
    "high_school" | "highschool" | "高中" | "高中及以下" | "中专" => "high_school"
    "other" | "其他" => "other"
    "" => ""
    _ => "other"
  }
}

///|
pub fn normalize_import_gender(raw : String) -> String {
  let s = raw.trim().to_owned()
  let l = s.to_lower()
  match l {
    "male" | "m" | "男" => "male"
    "female" | "f" | "女" => "female"
    "other" | "其他" => "other"
    _ => "unknown"
  }
}

///|
pub fn sanitize_field_key(raw : String) -> String {
  let buf = StringBuilder()
  for ch in raw.trim().to_owned().to_lower() {
    if (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '_' {
      buf.write_char(ch)
    } else if ch == '-' || ch == ' ' {
      buf.write_char('_')
    }
  }
  let res = buf.to_string()
  res
}

///|
pub fn build_employees_csv(
  employees : Array[EmployeeRecord],
  custom_fields~ : Array[CustomFieldDef] = [],
  today~ : String = "",
) -> String {
  let t = if today == "" { today_iso_date() } else { today }
  let headers : Array[String] = [
    "\u{FEFF}工号",
    "姓名",
    "部门",
    "岗位",
    "职级",
    "汇报对象",
    "用工类型",
    "状态",
    "入职日期",
    "试用期截止",
    "司龄",
    "合同起始日",
    "合同到期日",
    "手机号",
    "邮箱",
    "工作地点",
    "学历",
    "院校",
  ]
  for cf in custom_fields {
    headers.push(@plugin_kit.csv_escape(cf.label))
  }
  let lines : Array[String] = [headers.join(",")]
  for e in employees {
    let tenure = calc_tenure(e.hire_date, e.resign_date, e.status, t)
    let cf_map = parse_json_str_map(e.custom_fields_json)
    let cols : Array[String] = [
      @plugin_kit.csv_escape(e.employee_no),
      @plugin_kit.csv_escape(e.name),
      @plugin_kit.csv_escape(e.department_name),
      @plugin_kit.csv_escape(e.position),
      @plugin_kit.csv_escape(e.job_level),
      @plugin_kit.csv_escape(e.manager_name),
      @plugin_kit.csv_escape(employment_type_label_zh(e.employment_type)),
      @plugin_kit.csv_escape(status_label_zh(e.status)),
      @plugin_kit.csv_escape(e.hire_date),
      @plugin_kit.csv_escape(e.probation_end_date),
      @plugin_kit.csv_escape(tenure.label_zh),
      @plugin_kit.csv_escape(e.contract_start_date),
      @plugin_kit.csv_escape(e.contract_end_date),
      @plugin_kit.csv_escape(e.phone),
      @plugin_kit.csv_escape(e.email),
      @plugin_kit.csv_escape(e.work_location),
      @plugin_kit.csv_escape(education_label_zh(e.education)),
      @plugin_kit.csv_escape(e.school),
    ]
    for cf in custom_fields {
      cols.push(@plugin_kit.csv_escape(cf_map.get(cf.field_key).unwrap_or("")))
    }
    lines.push(cols.join(","))
  }
  lines.join("\r\n")
}

///|
/// Build cycle-safe reporting hierarchy tree JSON from employee `manager_id` (or fallback `manager_name`).
pub fn build_reporting_tree_json(
  employees : Array[EmployeeRecord],
  include_resigned~ : Bool = false,
) -> Json {
  let active_emps = if include_resigned {
    employees
  } else {
    employees.filter(e => e.status != "resigned")
  }
  let by_id : Map[String, EmployeeRecord] = Map([])
  let by_name : Map[String, String] = Map([])
  for e in active_emps {
    by_id[e.id] = e
    let n = e.name.trim().to_owned()
    if n != "" && !by_name.contains(n) {
      by_name[n] = e.id
    }
  }

  let children_map : Map[String, Array[String]] = Map([])
  let resolved_parent : Map[String, String] = Map([])

  for e in active_emps {
    let mut pid = e.manager_id.trim().to_owned()
    if pid == "" || !by_id.contains(pid) || pid == e.id {
      let mn = e.manager_name.trim().to_owned()
      pid = match by_name.get(mn) {
        Some(found_id) if found_id != e.id => found_id
        _ => ""
      }
    }
    if pid != "" {
      resolved_parent[e.id] = pid
    }
  }

  // Break any cycles safely by verifying ancestor chain
  let roots : Array[String] = []
  for e in active_emps {
    let mut pid = resolved_parent.get(e.id).unwrap_or("")
    if pid != "" {
      let visited : Map[String, Bool] = Map([])
      visited[e.id] = true
      let mut cur = pid
      let mut has_cycle = false
      while cur != "" {
        if visited.contains(cur) {
          has_cycle = true
          break
        }
        visited[cur] = true
        cur = resolved_parent.get(cur).unwrap_or("")
      }
      if has_cycle {
        pid = ""
      }
    }
    if pid == "" {
      roots.push(e.id)
    } else {
      match children_map.get(pid) {
        Some(arr) => arr.push(e.id)
        None => children_map[pid] = [e.id]
      }
    }
  }

  fn build_node(id : String, depth : Int32) -> (Json, Int32) {
    let emp = by_id[id]
    let child_ids = children_map.get(id).unwrap_or([])
    let child_jsons : Array[Json] = []
    let mut total_subs : Int32 = 0
    if depth < 12 {
      for cid in child_ids {
        let (cj, sub_cnt) = build_node(cid, depth + 1)
        child_jsons.push(cj)
        total_subs += 1 + sub_cnt
      }
    }
    let obj : Map[String, Json] = Map([])
    obj["id"] = Json::string(emp.id)
    obj["userid"] = Json::number(emp.userid.to_double())
    obj["employeeNo"] = Json::string(emp.employee_no)
    obj["name"] = Json::string(emp.name)
    obj["avatar"] = Json::string(emp.avatar)
    obj["departmentName"] = Json::string(emp.department_name)
    obj["position"] = Json::string(emp.position)
    obj["jobLevel"] = Json::string(emp.job_level)
    obj["status"] = Json::string(emp.status)
    obj["employmentType"] = Json::string(emp.employment_type)
    obj["managerId"] = Json::string(emp.manager_id)
    obj["managerName"] = Json::string(emp.manager_name)
    obj["directReportsCount"] = Json::number(child_ids.length().to_double())
    obj["totalSubordinatesCount"] = Json::number(total_subs.to_double())
    obj["children"] = Json::array(child_jsons)
    (Json::object(obj), total_subs)
  }

  let out : Array[Json] = []
  for rid in roots {
    let (node_json, _) = build_node(rid, 0)
    out.push(node_json)
  }
  Json::array(out)
}

///|
/// Build department hierarchy grouping JSON for the Department Org Tree view.
pub fn build_department_tree_json(
  employees : Array[EmployeeRecord],
  include_resigned~ : Bool = false,
) -> Json {
  let active_emps = if include_resigned {
    employees
  } else {
    employees.filter(e => e.status != "resigned")
  }
  let groups : Map[String, Array[EmployeeRecord]] = Map([])
  for e in active_emps {
    let dn = {
      let s = e.department_name.trim().to_owned()
      if s == "" { "未分配部门" } else { s }
    }
    match groups.get(dn) {
      Some(arr) => arr.push(e)
      None => groups[dn] = [e]
    }
  }
  let dept_list : Array[(String, Array[EmployeeRecord])] = []
  for dn, members in groups {
    dept_list.push((dn, members))
  }
  dept_list.sort_by((a, b) => b.1.length().compare(a.1.length()))

  let out : Array[Json] = []
  for pair in dept_list {
    let (dn, members) = pair
    let m_arr : Array[Json] = []
    for emp in members {
      let mo : Map[String, Json] = Map([])
      mo["id"] = Json::string(emp.id)
      mo["userid"] = Json::number(emp.userid.to_double())
      mo["employeeNo"] = Json::string(emp.employee_no)
      mo["name"] = Json::string(emp.name)
      mo["avatar"] = Json::string(emp.avatar)
      mo["departmentName"] = Json::string(emp.department_name)
      mo["position"] = Json::string(emp.position)
      mo["jobLevel"] = Json::string(emp.job_level)
      mo["status"] = Json::string(emp.status)
      mo["employmentType"] = Json::string(emp.employment_type)
      mo["managerName"] = Json::string(emp.manager_name)
      m_arr.push(Json::object(mo))
    }
    let obj : Map[String, Json] = Map([])
    obj["name"] = Json::string(dn)
    obj["count"] = Json::number(members.length().to_double())
    obj["members"] = Json::array(m_arr)
    out.push(Json::object(obj))
  }
  Json::array(out)
}

///|
/// Build Workforce Structure Analytics JSON (department, tenure tiers, education, employment type).
pub fn build_workforce_analytics_json(
  employees : Array[EmployeeRecord],
  today : String,
) -> Json {
  let dept_counts : Map[String, Int32] = Map([])
  let edu_counts : Map[String, Int32] = Map([])
  let type_counts : Map[String, Int32] = Map([])
  let mut lt1 : Int32 = 0
  let mut y1_3 : Int32 = 0
  let mut y3_5 : Int32 = 0
  let mut y5_plus : Int32 = 0
  let mut active_total : Int32 = 0
  let mut total_tenure_days : Int64 = 0L

  for e in employees {
    if e.status == "resigned" {
      continue
    }
    active_total += 1
    let dn = {
      let s = e.department_name.trim().to_owned()
      if s == "" { "未分配部门" } else { s }
    }
    dept_counts[dn] = dept_counts.get(dn).unwrap_or(0) + 1

    let edu = {
      let s = e.education.trim().to_owned()
      if s == "" { "other" } else { s }
    }
    edu_counts[edu] = edu_counts.get(edu).unwrap_or(0) + 1

    type_counts[e.employment_type] = type_counts
      .get(e.employment_type)
      .unwrap_or(0) + 1

    let tenure = calc_tenure(e.hire_date, e.resign_date, e.status, today)
    total_tenure_days += tenure.total_days.to_int64()
    if tenure.years < 1 {
      lt1 += 1
    } else if tenure.years < 3 {
      y1_3 += 1
    } else if tenure.years < 5 {
      y3_5 += 1
    } else {
      y5_plus += 1
    }
  }

  let dept_pairs : Array[(String, Int32)] = []
  for k, v in dept_counts {
    dept_pairs.push((k, v))
  }
  dept_pairs.sort_by((a, b) => b.1.compare(a.1))
  let dept_arr : Array[Json] = dept_pairs.map(p => {
    let m : Map[String, Json] = Map([])
    m["name"] = Json::string(p.0)
    m["count"] = Json::number(p.1.to_double())
    Json::object(m)
  })

  let edu_order = ["doctor", "master", "bachelor", "college", "high_school", "other"]
  let edu_arr : Array[Json] = []
  for k in edu_order {
    let cnt = edu_counts.get(k).unwrap_or(0)
    if cnt > 0 {
      let m : Map[String, Json] = Map([])
      m["education"] = Json::string(k)
      m["count"] = Json::number(cnt.to_double())
      edu_arr.push(Json::object(m))
    }
  }

  let type_pairs : Array[(String, Int32)] = []
  for k, v in type_counts {
    type_pairs.push((k, v))
  }
  type_pairs.sort_by((a, b) => b.1.compare(a.1))
  let type_arr : Array[Json] = type_pairs.map(p => {
    let m : Map[String, Json] = Map([])
    m["type"] = Json::string(p.0)
    m["count"] = Json::number(p.1.to_double())
    Json::object(m)
  })

  let make_bucket = fn(bucket : String, count : Int32) -> Json {
    let m : Map[String, Json] = Map([])
    m["bucket"] = Json::string(bucket)
    m["count"] = Json::number(count.to_double())
    Json::object(m)
  }
  let tenure_arr : Array[Json] = [
    make_bucket("lt1", lt1),
    make_bucket("1_3", y1_3),
    make_bucket("3_5", y3_5),
    make_bucket("5plus", y5_plus),
  ]

  let avg_years = if active_total > 0 {
    let raw = total_tenure_days.to_double() / active_total.to_double() / 365.25
    (raw * 10.0 + 0.5).to_int().to_double() / 10.0
  } else {
    0.0
  }

  let obj : Map[String, Json] = Map([])
  obj["totalActive"] = Json::number(active_total.to_double())
  obj["avgTenureYears"] = Json::number(avg_years)
  obj["departmentBreakdown"] = Json::array(dept_arr)
  obj["tenureBreakdown"] = Json::array(tenure_arr)
  obj["educationBreakdown"] = Json::array(edu_arr)
  obj["employmentTypeBreakdown"] = Json::array(type_arr)
  Json::object(obj)
}

///|
pub fn build_movements_csv(movements : Array[MovementRecord]) -> String {
  let lines : Array[String] = [
    "\u{FEFF}生效日期,工号,姓名,异动类型,异动前部门,异动后部门,异动前岗位,异动后岗位,异动前职级,异动后职级,异动前状态,异动后状态,异动原因,操作人",
  ]
  for m in movements {
    let row = [
      @plugin_kit.csv_escape(m.effective_date),
      @plugin_kit.csv_escape(m.employee_no),
      @plugin_kit.csv_escape(m.employee_name),
      @plugin_kit.csv_escape(movement_type_label_zh(m.movement_type)),
      @plugin_kit.csv_escape(m.before_department),
      @plugin_kit.csv_escape(m.after_department),
      @plugin_kit.csv_escape(m.before_position),
      @plugin_kit.csv_escape(m.after_position),
      @plugin_kit.csv_escape(m.before_level),
      @plugin_kit.csv_escape(m.after_level),
      @plugin_kit.csv_escape(status_label_zh(m.before_status)),
      @plugin_kit.csv_escape(status_label_zh(m.after_status)),
      @plugin_kit.csv_escape(m.reason),
      @plugin_kit.csv_escape(m.operator_name),
    ].join(",")
    lines.push(row)
  }
  lines.join("\r\n")
}
