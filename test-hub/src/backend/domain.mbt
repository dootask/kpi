///|
/// Domain rules, quality verdict / release gate engine, CSV builders, and input security helpers.

///|
pub fn case_type_label_zh(case_type : String) -> String {
  match case_type {
    "api" => "接口测试"
    "performance" => "性能测试"
    "security" => "安全测试"
    "compatibility" => "兼容性测试"
    _ => "功能测试"
  }
}

///|
pub fn exec_status_label_zh(status : String) -> String {
  match status {
    "passed" => "通过"
    "failed" => "失败"
    "blocked" => "阻塞"
    "skipped" => "跳过"
    _ => "未测"
  }
}

///|
pub fn verdict_label_zh(verdict : String) -> String {
  match verdict {
    "pass" => "建议通过"
    "block" => "禁止发版"
    _ => "有风险"
  }
}

///|
pub fn is_valid_priority(p : String) -> Bool {
  p == "P0" || p == "P1" || p == "P2" || p == "P3"
}

///|
pub fn normalize_priority(raw : String) -> String {
  let v = raw.trim().to_owned().to_upper()
  match v {
    "P0" | "高" | "URGENT" | "CRITICAL" => "P0"
    "P1" | "中高" | "HIGH" => "P1"
    "P2" | "中" | "MEDIUM" => "P2"
    "P3" | "低" | "LOW" => "P3"
    _ => "P1"
  }
}

///|
pub fn is_valid_case_type(ct : String) -> Bool {
  ct == "functional" ||
  ct == "api" ||
  ct == "performance" ||
  ct == "security" ||
  ct == "compatibility"
}

///|
pub fn normalize_case_type(raw : String) -> String {
  let v = raw.trim().to_owned().to_lower()
  if v.contains("接口") || v == "api" {
    "api"
  } else if v.contains("性能") || v.contains("perf") {
    "performance"
  } else if v.contains("安全") || v.contains("sec") {
    "security"
  } else if v.contains("兼容") || v.contains("compat") {
    "compatibility"
  } else {
    "functional"
  }
}

///|
/// Accept canonical statuses (`untested`/`passed`/`failed`/`blocked`/`skipped`) as well as
/// short aliases (`pass`/`fail`/`skip`) for API resilience.
pub fn normalize_exec_status(raw : String) -> String {
  let v = raw.trim().to_owned().to_lower()
  match v {
    "passed" | "pass" => "passed"
    "failed" | "fail" => "failed"
    "blocked" | "block" => "blocked"
    "skipped" | "skip" => "skipped"
    _ => "untested"
  }
}

///|
pub fn is_valid_exec_status_input(raw : String) -> Bool {
  let v = raw.trim().to_owned().to_lower()
  v == "untested" ||
  v == "passed" ||
  v == "pass" ||
  v == "failed" ||
  v == "fail" ||
  v == "blocked" ||
  v == "block" ||
  v == "skipped" ||
  v == "skip"
}

///|
pub fn is_valid_plan_status(s : String) -> Bool {
  s == "active" || s == "completed" || s == "archived"
}

///|
pub fn format_case_code(seq : Int32) -> String {
  let n = if seq < 1 { 1 } else { seq }
  let s = n.to_string()
  if s.length() == 1 {
    "TC-00\{s}"
  } else if s.length() == 2 {
    "TC-0\{s}"
  } else {
    "TC-\{s}"
  }
}

///|
pub fn parse_case_code_seq(code : String) -> Int32 {
  let trimmed = code.trim().to_owned().to_upper()
  if !trimmed.has_prefix("TC-") {
    return 0
  }
  let num_str = trimmed[3:].to_owned()
  @string.parse_int(num_str) catch {
    _ => 0
  }
}

///|
pub fn normalize_tags(raw : Array[String]) -> Array[String] {
  let seen : Map[String, Bool] = Map([])
  let out : Array[String] = []
  for item in raw {
    let trimmed = item.trim().to_owned()
    let clean = if trimmed.length() > 32 {
      trimmed[:32].to_owned()
    } else {
      trimmed
    }
    if clean == "" || seen.contains(clean) {
      continue
    }
    seen[clean] = true
    out.push(clean)
    if out.length() >= 12 {
      break
    }
  }
  out
}

///|
pub fn split_tags_text(raw : String) -> Array[String] {
  let parts : Array[String] = []
  let buf = StringBuilder()
  for ch in raw {
    if ch == ',' || ch == '，' || ch == ';' || ch == '；' || ch == ' ' || ch == '\t' {
      let s = buf.to_string().trim().to_owned()
      if s != "" {
        parts.push(s)
      }
      buf.reset()
    } else {
      buf.write_char(ch)
    }
  }
  let tail = buf.to_string().trim().to_owned()
  if tail != "" {
    parts.push(tail)
  }
  normalize_tags(parts)
}

///|
pub fn normalize_steps(raw : Array[TestStep]) -> Array[TestStep] {
  let out : Array[TestStep] = []
  let mut idx : Int32 = 1
  for s in raw {
    let action = s.action.trim().to_owned()
    let expected = s.expected.trim().to_owned()
    if action == "" && expected == "" {
      continue
    }
    let id = s.id.trim().to_owned()
    out.push({
      id: if id == "" { "stp_\{idx}" } else { id },
      action: if action.length() > 1000 {
        action[:1000].to_owned()
      } else {
        action
      },
      expected: if expected.length() > 1000 {
        expected[:1000].to_owned()
      } else {
        expected
      },
    })
    idx += 1
    if out.length() >= 50 {
      break
    }
  }
  out
}

///|
/// Detect active XSS / script / SVG injection payloads in imported text fields.
pub fn contains_dangerous_markup(text : String) -> Bool {
  let lower = text.to_lower()
  lower.contains("<script") ||
  lower.contains("</script") ||
  lower.contains("<svg") ||
  lower.contains("<iframe") ||
  lower.contains("javascript:") ||
  lower.contains("onerror=") ||
  lower.contains("onload=")
}

///|
fn round_one_decimal(ratio : Double) -> Double {
  let scaled = (ratio * 1000.0 + 0.5).floor()
  scaled / 10.0
}

///|
pub fn compute_plan_stats(items : Array[TestPlanItem]) -> PlanStats {
  let mut untested : Int32 = 0
  let mut passed : Int32 = 0
  let mut failed : Int32 = 0
  let mut blocked : Int32 = 0
  let mut skipped : Int32 = 0
  let mut p0_failed_count : Int32 = 0
  let mut p0_blocked_count : Int32 = 0
  let bug_map : Map[Int32, Bool] = Map([])

  for item in items {
    match item.status {
      "passed" => passed += 1
      "failed" => {
        failed += 1
        if item.priority == "P0" {
          p0_failed_count += 1
        }
      }
      "blocked" => {
        blocked += 1
        if item.priority == "P0" {
          p0_blocked_count += 1
        }
      }
      "skipped" => skipped += 1
      _ => untested += 1
    }
    for b in item.linked_bugs {
      if b.task_id > 0 {
        match bug_map.get(b.task_id) {
          None => bug_map[b.task_id] = b.completed
          Some(prev) => bug_map[b.task_id] = prev && b.completed
        }
      }
    }
  }

  let total = items.length()
  let executed = total - untested
  let effective_denom = passed + failed + blocked
  let pass_rate = if effective_denom > 0 {
    round_one_decimal(passed.to_double() / effective_denom.to_double())
  } else if total > 0 && skipped == total {
    100.0
  } else {
    0.0
  }
  let execution_rate = if total > 0 {
    round_one_decimal(executed.to_double() / total.to_double())
  } else {
    0.0
  }

  let mut unresolved_bug_count : Int32 = 0
  for _, completed in bug_map {
    if !completed {
      unresolved_bug_count += 1
    }
  }

  let (verdict, verdict_reason) = if total == 0 {
    ("risk", "测试计划尚未纳入任何用例")
  } else if p0_failed_count > 0 {
    ("block", "存在 \{p0_failed_count} 条未解决 P0 失败用例，禁止发版")
  } else if p0_blocked_count > 0 {
    ("block", "存在 \{p0_blocked_count} 条 P0 阻塞用例，禁止发版")
  } else if failed > 0 || blocked > 0 {
    ("risk", "存在 \{failed} 条失败、\{blocked} 条阻塞用例，建议修复后发版")
  } else if untested > 0 {
    ("risk", "仍有 \{untested} 条用例未测（当前执行率 \{execution_rate}%）")
  } else if pass_rate < 95.0 {
    ("risk", "通过率 \{pass_rate}% 低于 95% 质量基线")
  } else {
    ("pass", "全部用例已验收完成，通过率 \{pass_rate}%，无阻塞缺陷")
  }

  let release_gate = if verdict == "pass" { "ready" } else { "blocked" }

  {
    total,
    untested,
    passed,
    failed,
    blocked,
    skipped,
    executed,
    pass_rate,
    execution_rate,
    linked_bug_count: bug_map.length(),
    unresolved_bug_count,
    p0_failed_count,
    p0_blocked_count,
    verdict,
    release_gate,
    verdict_reason,
  }
}

///|
priv struct ModuleBucket {
  mut total : Int32
  mut passed : Int32
  mut failed : Int32
  mut blocked : Int32
  mut skipped : Int32
  mut untested : Int32
  bug_ids : Map[Int32, Bool]
}

///|
pub fn compute_module_health(
  items : Array[TestPlanItem],
) -> Array[ModuleHealthItem] {
  let map : Map[String, ModuleBucket] = Map([])
  let order : Array[String] = []

  for item in items {
    let key = if item.module_path != "" {
      item.module_path
    } else if item.module_name != "" {
      item.module_name
    } else {
      "未分组"
    }
    let bucket = match map.get(key) {
      Some(b) => b
      None => {
        let b : ModuleBucket = {
          total: 0,
          passed: 0,
          failed: 0,
          blocked: 0,
          skipped: 0,
          untested: 0,
          bug_ids: Map([]),
        }
        map[key] = b
        order.push(key)
        b
      }
    }
    bucket.total += 1
    match item.status {
      "passed" => bucket.passed += 1
      "failed" => bucket.failed += 1
      "blocked" => bucket.blocked += 1
      "skipped" => bucket.skipped += 1
      _ => bucket.untested += 1
    }
    for bug in item.linked_bugs {
      if bug.task_id > 0 {
        bucket.bug_ids[bug.task_id] = true
      }
    }
  }

  let out : Array[ModuleHealthItem] = []
  for key in order {
    if map.get(key) is Some(b) {
      let denom = b.passed + b.failed + b.blocked
      let pass_rate = if denom > 0 {
        round_one_decimal(b.passed.to_double() / denom.to_double())
      } else {
        0.0
      }
      out.push({
        module_path: key,
        total: b.total,
        passed: b.passed,
        failed: b.failed,
        blocked: b.blocked,
        skipped: b.skipped,
        untested: b.untested,
        pass_rate,
        bug_count: b.bug_ids.length(),
      })
    }
  }

  out.sort_by((a, b) => {
    let issues_diff = b.failed + b.blocked - (a.failed + a.blocked)
    if issues_diff != 0 {
      issues_diff
    } else {
      b.total - a.total
    }
  })
  out
}

///|
pub fn today_iso_date() -> String {
  // Asia/Shanghai (+8h) for PRC-friendly default due date
  let ms = @plugin_kit.now_ms() + 8L * 3_600_000L
  @plugin_kit.format_date_utc(ms)
}

///|
pub fn add_days_iso_date(iso_date : String, days : Int32) -> String {
  let parts : Array[String] = []
  for seg in iso_date.split("-") {
    parts.push(seg.to_owned())
  }
  if parts.length() != 3 {
    return iso_date
  }
  let y = @string.parse_int(parts[0]) catch { _ => 2026 }
  let m = @string.parse_int(parts[1]) catch { _ => 1 }
  let d = @string.parse_int(parts[2]) catch { _ => 1 }
  let ms = @plugin_kit.datetime_to_unix_ms(y, m, d) +
    days.to_int64() * 86_400_000L
  @plugin_kit.format_date_utc(ms)
}

///|
fn format_steps_columns(steps : Array[TestStep]) -> (String, String) {
  if steps.is_empty() {
    return ("", "")
  }
  let actions : Array[String] = []
  let expecteds : Array[String] = []
  for i, s in steps {
    actions.push("\{i + 1}. \{s.action}")
    expecteds.push("\{i + 1}. \{s.expected}")
  }
  (actions.join("\n"), expecteds.join("\n"))
}

///|
/// Build UTF-8 BOM CSV for project test cases export (`?format=csv`).
pub fn build_cases_export_csv(cases : Array[TestCase]) -> String {
  let headers = [
    "用例编号", "所属模块", "用例标题", "优先级", "用例类型", "前置条件", "操作步骤",
    "预期结果", "负责人", "标签",
  ]
  let lines : Array[String] = [
    headers.map(@plugin_kit.csv_escape).join(","),
  ]
  for c in cases {
    let (actions_text, expected_text) = format_steps_columns(c.steps)
    let mod_text = if c.module_path != "" {
      c.module_path
    } else if c.module_name != "" {
      c.module_name
    } else {
      "未分组"
    }
    let row = [
      c.case_code,
      mod_text,
      c.title,
      c.priority,
      case_type_label_zh(c.case_type),
      c.preconditions,
      actions_text,
      expected_text,
      c.owner_name,
      c.tags.join(", "),
    ]
    lines.push(row.map(@plugin_kit.csv_escape).join(","))
  }
  "\u{FEFF}" + lines.join("\r\n")
}

///|
/// Build UTF-8 BOM CSV template for case import fallback.
pub fn build_cases_template_csv() -> String {
  let rows : Array[Array[String]] = [
    [
      "所属模块", "用例标题", "优先级", "用例类型", "前置条件", "操作步骤", "预期结果",
      "标签",
    ],
    [
      "用户认证 / 登录", "手机号验证码正常登录", "P0", "功能测试", "手机号已注册且短信通道正常",
      "1. 输入手机号并点击获取验证码\n2. 输入收到的 6 位验证码并点击登录", "1. 60 秒内收到短信验证码\n2. 登录成功并进入工作台首页",
      "冒烟,登录",
    ],
    [
      "订单支付", "超时未支付订单自动关闭并释放库存", "P1", "接口测试", "商品 SKU 库存为 10，下单锁库存 1 件",
      "1. 创建订单但不发起支付\n2. 等待 15 分钟超时任务触发", "1. 订单状态变更为「已关闭」\n2. 商品可用库存恢复为 10",
      "订单,库存",
    ],
  ]
  let lines : Array[String] = []
  for r in rows {
    lines.push(r.map(@plugin_kit.csv_escape).join(","))
  }
  "\u{FEFF}" + lines.join("\r\n")
}

///|
/// Build UTF-8 BOM CSV for test plan quality report (`?format=csv`).
pub fn build_quality_report_csv(
  plan : TestPlan,
  items : Array[TestPlanItem],
) -> String {
  let headers = [
    "测试计划", "版本号", "用例编号", "所属模块", "用例标题", "优先级", "执行状态",
    "实际结果", "关联 Bug", "执行人",
  ]
  let lines : Array[String] = [
    headers.map(@plugin_kit.csv_escape).join(","),
  ]
  for item in items {
    let bug_parts : Array[String] = []
    for b in item.linked_bugs {
      let st = if b.completed { "已完成" } else { "处理中" }
      bug_parts.push("#\{b.task_id} \{b.title}(\{st})")
    }
    let mod_text = if item.module_path != "" {
      item.module_path
    } else if item.module_name != "" {
      item.module_name
    } else {
      "未分组"
    }
    let row = [
      plan.title,
      plan.version,
      item.case_code,
      mod_text,
      item.title,
      item.priority,
      exec_status_label_zh(item.status),
      item.actual_result,
      bug_parts.join("; "),
      item.executed_by_name,
    ]
    lines.push(row.map(@plugin_kit.csv_escape).join(","))
  }
  "\u{FEFF}" + lines.join("\r\n")
}

///|
/// Validate spreadsheet upload strictly (extension `.xlsx`/`.csv`, dangerous MIME, ZIP magic `PK` for `.xlsx`,
/// NUL/XSS check for `.csv`).
pub fn validate_spreadsheet_upload(
  filename : String,
  content_type : String,
  data : Bytes,
) -> (String, String) raise @plugin_kit.ApiFail {
  if data.length() == 0 {
    raise @plugin_kit.BadRequest("INVALID_IMPORT_FILE", "上传的文件为空")
  }
  let validated = match
    @plugin_kit.validate_upload(
      filename,
      content_type,
      data,
      allowed_exts=[".xlsx", ".csv"],
      max_bytes=15 * 1024 * 1024,
    ) {
    Ok(v) => v
    Err(err) =>
      raise @plugin_kit.BadRequest(
        "INVALID_IMPORT_FILE",
        @plugin_kit.api_fail_message(err),
      )
  }

  if validated.ext == ".xlsx" {
    let is_zip = data.length() >= 4 &&
      data[0] == b'\x50' &&
      data[1] == b'\x4B' &&
      (data[2] == b'\x03' || data[2] == b'\x05') &&
      (data[3] == b'\x04' || data[3] == b'\x06')
    if !is_zip {
      raise @plugin_kit.BadRequest(
        "INVALID_IMPORT_FILE",
        "文件并非有效的 .xlsx 格式（ZIP 魔数 PK 校验失败）",
      )
    }
    return ("xlsx", validated.filename)
  }

  // CSV: reject NUL bytes
  for i in 0..<data.length() {
    if data[i] == b'\x00' {
      raise @plugin_kit.BadRequest(
        "INVALID_IMPORT_FILE",
        "CSV 文件包含非法二进制内容，已拦截",
      )
    }
  }
  ("csv", validated.filename)
}

///|
fn parse_csv_rows(text : String) -> Array[Array[String]] {
  let s = if text.has_prefix("\u{FEFF}") {
    text[1:].to_owned()
  } else {
    text
  }
  let rows : Array[Array[String]] = []
  let mut row : Array[String] = []
  let cell = StringBuilder()
  let mut in_quotes = false
  let chars : Array[Char] = []
  for ch in s {
    chars.push(ch)
  }
  let len = chars.length()
  let mut i = 0
  while i < len {
    let ch = chars[i]
    if in_quotes {
      if ch == '"' {
        if i + 1 < len && chars[i + 1] == '"' {
          cell.write_char('"')
          i += 2
          continue
        } else {
          in_quotes = false
        }
      } else {
        cell.write_char(ch)
      }
    } else if ch == '"' && cell.to_string() == "" {
      in_quotes = true
    } else if ch == ',' {
      row.push(cell.to_string())
      cell.reset()
    } else if ch == '\r' || ch == '\n' {
      row.push(cell.to_string())
      cell.reset()
      if row.length() > 1 || (row.length() == 1 && row[0].trim().to_owned() != "") {
        rows.push(row)
      }
      row = []
      if ch == '\r' && i + 1 < len && chars[i + 1] == '\n' {
        i += 2
        continue
      }
    } else {
      cell.write_char(ch)
    }
    i += 1
  }
  let tail = cell.to_string()
  if !row.is_empty() || tail.trim().to_owned() != "" {
    row.push(tail)
    rows.push(row)
  }
  rows
}

///|
fn strip_step_prefix(line : String) -> String {
  let trimmed = line.trim().to_owned()
  let chars : Array[Char] = []
  for ch in trimmed {
    chars.push(ch)
  }
  let mut i = 0
  while i < chars.length() && chars[i] >= '0' && chars[i] <= '9' {
    i += 1
  }
  if i > 0 && i < chars.length() {
    let sep = chars[i]
    if sep == '.' || sep == ')' || sep == '、' || sep == ' ' {
      i += 1
      while i < chars.length() && chars[i] == ' ' {
        i += 1
      }
      let buf = StringBuilder()
      for j in i..<chars.length() {
        buf.write_char(chars[j])
      }
      return buf.to_string().trim().to_owned()
    }
  }
  trimmed
}

///|
fn parse_lines_to_steps(
  actions_raw : String,
  expected_raw : String,
) -> Array[TestStep] {
  let actions : Array[String] = []
  for line in actions_raw.split("\n") {
    let cleaned = strip_step_prefix(line.to_owned())
    if cleaned != "" {
      actions.push(cleaned)
    }
  }
  let expecteds : Array[String] = []
  for line in expected_raw.split("\n") {
    let cleaned = strip_step_prefix(line.to_owned())
    if cleaned != "" {
      expecteds.push(cleaned)
    }
  }
  let count = if actions.length() > expecteds.length() {
    actions.length()
  } else {
    expecteds.length()
  }
  let out : Array[TestStep] = []
  for i in 0..<count {
    out.push({
      id: "stp_\{i + 1}",
      action: if i < actions.length() { actions[i] } else { "" },
      expected: if i < expecteds.length() { expecteds[i] } else { "" },
    })
  }
  normalize_steps(out)
}

///|
fn pick_csv_col(
  headers : Array[String],
  row : Array[String],
  keys : Array[String],
) -> String {
  for key in keys {
    let lk = key.to_lower()
    for i, h in headers {
      if h.trim().to_owned().to_lower() == lk {
        return if i < row.length() { row[i].trim().to_owned() } else { "" }
      }
    }
  }
  ""
}

///|
/// Server-side CSV import preview parser (for direct CSV uploads / API callers).
pub fn parse_csv_import_preview(
  data : Bytes,
  filename : String,
) -> ImportPreviewResult raise @plugin_kit.ApiFail {
  let text = @utf8.decode(data) catch {
    _ =>
      raise @plugin_kit.BadRequest(
        "INVALID_IMPORT_FILE",
        "CSV 文件不是有效的 UTF-8 编码",
      )
  }
  let raw_rows = parse_csv_rows(text)
  if raw_rows.length() <= 1 {
    raise @plugin_kit.BadRequest(
      "INVALID_IMPORT_FILE",
      "工作表内容为空，请使用标准模板填写测试用例后重试",
    )
  }
  let headers = raw_rows[0]
  let limit = if raw_rows.length() - 1 > 500 {
    500
  } else {
    raw_rows.length() - 1
  }
  let parsed_rows : Array[ParsedImportRow] = []
  let mut valid_count : Int32 = 0

  for i in 0..<limit {
    let row = raw_rows[i + 1]
    let row_number : Int32 = i + 2
    let module_path = pick_csv_col(
      headers,
      row,
      ["所属模块", "模块", "module", "modulePath"],
    )
    let title = pick_csv_col(
      headers,
      row,
      ["用例标题", "标题", "title", "名称"],
    )
    let priority_raw = pick_csv_col(
      headers,
      row,
      ["优先级", "priority", "等级"],
    )
    let type_raw = pick_csv_col(
      headers,
      row,
      ["用例类型", "类型", "type", "caseType"],
    )
    let preconditions = pick_csv_col(
      headers,
      row,
      ["前置条件", "preconditions", "前提"],
    )
    let actions_raw = pick_csv_col(
      headers,
      row,
      ["操作步骤", "步骤", "steps", "actions"],
    )
    let expected_raw = pick_csv_col(
      headers,
      row,
      ["预期结果", "预期", "expected"],
    )
    let tags_raw = pick_csv_col(headers, row, ["标签", "tags"])

    let errors : Array[String] = []
    if title == "" {
      errors.push("缺少必填字段「用例标题」")
    } else if title.length() > 200 {
      errors.push("用例标题不能超过 200 字符")
    }
    if contains_dangerous_markup(title) ||
      contains_dangerous_markup(preconditions) ||
      contains_dangerous_markup(actions_raw) ||
      contains_dangerous_markup(expected_raw) ||
      contains_dangerous_markup(module_path) {
      errors.push("包含不安全的脚本/HTML 内容")
    }
    let valid = errors.is_empty()
    if valid {
      valid_count += 1
    }
    parsed_rows.push({
      row_number,
      module_path,
      title,
      priority: normalize_priority(priority_raw),
      case_type: normalize_case_type(type_raw),
      preconditions,
      steps: parse_lines_to_steps(actions_raw, expected_raw),
      tags: split_tags_text(tags_raw),
      valid,
      errors,
    })
  }

  {
    filename,
    total_rows: parsed_rows.length(),
    valid_rows: valid_count,
    invalid_rows: parsed_rows.length() - valid_count,
    rows: parsed_rows,
  }
}
