///|
/// Core validation, conditional visibility, multi-page jump logic, option quotas,
/// receipt code generation, and task title template rendering.

///|
pub fn is_other_option_value(v : String) -> Bool {
  v.has_prefix(OTHER_OPTION_PREFIX)
}

///|
pub fn make_other_option_value(text : String) -> String {
  OTHER_OPTION_PREFIX + text
}

///|
pub fn extract_other_option_text(v : String) -> String {
  if v.has_prefix(OTHER_OPTION_PREFIX) {
    v[OTHER_OPTION_PREFIX.length():].to_owned()
  } else {
    v
  }
}

///|
pub fn format_option_display(v : String) -> String {
  if is_other_option_value(v) {
    let txt = extract_other_option_text(v).trim().to_owned()
    if txt != "" { "其他：\{txt}" } else { "其他" }
  } else {
    v
  }
}

///|
fn json_value_to_string(v : Json) -> String {
  match v {
    String(s) => s
    Number(n, ..) => {
      let i = n.to_int()
      if i.to_double() == n {
        i.to_string()
      } else {
        n.to_string()
      }
    }
    True => "true"
    False => "false"
    Null => ""
    _ => v.stringify()
  }
}

///|
fn is_answer_empty(val : Json?) -> Bool {
  match val {
    None | Some(Null) => true
    Some(String(s)) => s.trim().to_owned() == ""
    Some(Array(arr)) => arr.is_empty()
    _ => false
  }
}

///|
fn array_contains_str(arr : Array[String], target : String) -> Bool {
  for item in arr {
    if item == target {
      return true
    }
  }
  false
}

///|
fn json_array_includes_str(arr : Array[Json], target : String) -> Bool {
  for item in arr {
    if json_value_to_string(item) == target {
      return true
    }
  }
  false
}

///|
/// Evaluate whether a field is visible under the current answers (conditional display logic).
pub fn is_field_visible(
  field : FormField,
  answers : Map[String, Json],
  all_fields? : Array[FormField],
) -> Bool {
  let cond = match field.condition {
    Some(c) if c.field_id != "" => c
    _ => return true
  }

  if all_fields is Some(all) {
    let mut parent : FormField? = None
    for f in all {
      if f.id == cond.field_id {
        parent = Some(f)
        break
      }
    }
    match parent {
      None => return true
      Some(p) => {
        if p.ftype == "section" || p.ftype == "page_break" {
          return true
        }
        if p.id != field.id && p.condition is Some(_) {
          if !is_field_visible(p, answers) {
            return false
          }
        }
      }
    }
  }

  let raw = answers.get(cond.field_id)
  if is_answer_empty(raw) {
    return false
  }
  let target = cond.value
  match raw {
    Some(Array(arr)) =>
      match cond.operator {
        "equals" => json_array_includes_str(arr, target)
        "not_equals" => !json_array_includes_str(arr, target)
        "includes" => json_array_includes_str(arr, target)
        _ => true
      }
    Some(v) => {
      let s = json_value_to_string(v)
      match cond.operator {
        "equals" => s == target
        "not_equals" => s != target
        "includes" => s.contains(target)
        _ => true
      }
    }
    None => false
  }
}

// ============================================================
// Multi-page splitting & conditional page jumps
// ============================================================

///|
pub(all) struct FormPage {
  id : String
  index : Int32
  title : String
  description : String
  start_break_field : FormField?
  end_break_field : FormField?
  fields : Array[FormField]
}

///|
pub(all) enum NextPageResolution {
  Goto(Int32)
  Submit
}

///|
pub fn split_form_into_pages(fields : Array[FormField]) -> Array[FormPage] {
  let mut has_break = false
  for f in fields {
    if f.ftype == "page_break" {
      has_break = true
      break
    }
  }
  if !has_break {
    return [
      {
        id: FIRST_PAGE_ID,
        index: 0,
        title: "",
        description: "",
        start_break_field: None,
        end_break_field: None,
        fields: fields.copy(),
      },
    ]
  }

  let pages : Array[FormPage] = []
  let mut cur_id = ""
  let mut cur_title = ""
  let mut cur_desc = ""
  let mut cur_start : FormField? = None
  let mut cur_fields : Array[FormField] = []
  let mut has_cur = false

  for field in fields {
    if field.ftype == "page_break" {
      if !has_cur {
        cur_id = field.id
        cur_title = field.title
        cur_desc = field.description.unwrap_or("")
        cur_start = Some(field)
        cur_fields = []
        has_cur = true
      } else {
        pages.push({
          id: cur_id,
          index: pages.length(),
          title: cur_title,
          description: cur_desc,
          start_break_field: cur_start,
          end_break_field: Some(field),
          fields: cur_fields,
        })
        cur_id = field.id
        cur_title = field.title
        cur_desc = field.description.unwrap_or("")
        cur_start = Some(field)
        cur_fields = []
      }
    } else {
      if !has_cur {
        cur_id = FIRST_PAGE_ID
        cur_title = ""
        cur_desc = ""
        cur_start = None
        cur_fields = []
        has_cur = true
      }
      cur_fields.push(field)
    }
  }

  if has_cur {
    pages.push({
      id: cur_id,
      index: pages.length(),
      title: cur_title,
      description: cur_desc,
      start_break_field: cur_start,
      end_break_field: None,
      fields: cur_fields,
    })
  }
  pages
}

///|
pub fn get_visible_page_fields(
  page : FormPage,
  answers : Map[String, Json],
  all_fields : Array[FormField],
) -> Array[FormField] {
  let out : Array[FormField] = []
  for f in page.fields {
    if is_field_visible(f, answers, all_fields~) {
      out.push(f)
    }
  }
  out
}

///|
pub fn is_page_effectively_empty(
  page : FormPage,
  answers : Map[String, Json],
  all_fields : Array[FormField],
) -> Bool {
  if page.fields.is_empty() {
    return true
  }
  let visible = get_visible_page_fields(page, answers, all_fields)
  if visible.is_empty() {
    return true
  }
  let mut has_interactive_def = false
  for f in page.fields {
    if f.ftype != "section" {
      has_interactive_def = true
      break
    }
  }
  if has_interactive_def {
    for f in visible {
      if f.ftype != "section" {
        return false
      }
    }
    return true
  }
  false
}

///|
pub fn evaluate_page_jump_rule(
  rule : PageJumpRule?,
  answers : Map[String, Json],
) -> Bool {
  let r = match rule {
    Some(x) if x.field_id != "" && x.target_page_id != "" => x
    _ => return false
  }
  let raw = answers.get(r.field_id)
  if is_answer_empty(raw) {
    return false
  }
  let target = r.value
  match raw {
    Some(Array(arr)) =>
      match r.operator {
        "equals" => json_array_includes_str(arr, target)
        "not_equals" => !json_array_includes_str(arr, target)
        "includes" => json_array_includes_str(arr, target)
        _ => false
      }
    Some(v) => {
      let s = json_value_to_string(v)
      match r.operator {
        "equals" => s == target
        "not_equals" => s != target
        "includes" => s.contains(target)
        _ => false
      }
    }
    None => false
  }
}

///|
pub fn find_next_non_empty_page_index(
  pages : Array[FormPage],
  start_index : Int32,
  answers : Map[String, Json],
  all_fields : Array[FormField],
) -> Int32 {
  let start = if start_index < 0 { 0 } else { start_index }
  for i = start; i < pages.length(); i = i + 1 {
    if !is_page_effectively_empty(pages[i], answers, all_fields) {
      return i
    }
  }
  -1
}

///|
pub fn resolve_next_page(
  pages : Array[FormPage],
  current_index : Int32,
  answers : Map[String, Json],
  all_fields : Array[FormField],
) -> NextPageResolution {
  if current_index < 0 || current_index >= pages.length() {
    return Submit
  }
  let current = pages[current_index]
  if current.end_break_field is Some(end_bf) &&
    end_bf.page_jump is Some(jump_rule) &&
    evaluate_page_jump_rule(Some(jump_rule), answers) {
    if jump_rule.target_page_id == SUBMIT_PAGE_TARGET {
      return Submit
    }
    let mut target_idx = -1
    for i in 0..<pages.length() {
      if pages[i].id == jump_rule.target_page_id {
        target_idx = i
        break
      }
    }
    if target_idx > current_index {
      let next_valid = find_next_non_empty_page_index(
        pages,
        target_idx,
        answers,
        all_fields,
      )
      return if next_valid >= 0 { Goto(next_valid) } else { Submit }
    }
  }

  let next_valid = find_next_non_empty_page_index(
    pages,
    current_index + 1,
    answers,
    all_fields,
  )
  if next_valid >= 0 {
    Goto(next_valid)
  } else {
    Submit
  }
}

///|
pub fn get_active_form_fields(
  fields : Array[FormField],
  answers : Map[String, Json],
) -> Array[FormField] {
  let mut has_break = false
  for f in fields {
    if f.ftype == "page_break" {
      has_break = true
      break
    }
  }
  if !has_break {
    return fields
  }
  let pages = split_form_into_pages(fields)
  let first_idx = find_next_non_empty_page_index(pages, 0, answers, fields)
  if first_idx < 0 {
    return []
  }
  let active : Array[FormField] = []
  let visited : Map[Int32, Bool] = Map([])
  let mut idx = first_idx
  while idx >= 0 && idx < pages.length() && !visited.contains(idx) {
    visited[idx] = true
    for f in pages[idx].fields {
      active.push(f)
    }
    match resolve_next_page(pages, idx, answers, fields) {
      Submit => break
      Goto(next_idx) => idx = next_idx
    }
  }
  active
}

// ============================================================
// Format validators (email, phone, date, datetime, url, uploaded files)
// ============================================================

///|
fn is_ascii_digit(c : UInt16) -> Bool {
  c >= '0' && c <= '9'
}

///|
fn is_valid_email(s : String) -> Bool {
  if s.contains(" ") || s.contains("\t") || s.contains("\n") || s.contains("\r") {
    return false
  }
  match s.find("@") {
    None => false
    Some(at) => {
      if at <= 0 || at >= s.length() - 1 {
        return false
      }
      let domain = s[at + 1:].to_owned()
      if domain.contains("@") {
        return false
      }
      match domain.find(".") {
        None => false
        Some(dot) => dot > 0 && dot < domain.length() - 1
      }
    }
  }
}

///|
fn is_valid_phone(s : String) -> Bool {
  let len = s.length()
  if len < 6 || len > 21 {
    return false
  }
  let first = s[0]
  if first != '+' && !is_ascii_digit(first) {
    return false
  }
  for i in 1..<len {
    let c = s[i]
    let ok = is_ascii_digit(c) ||
      c == ' ' ||
      c == '-' ||
      c == '(' ||
      c == ')'
    if !ok {
      return false
    }
  }
  true
}

///|
fn is_valid_date(s : String) -> Bool {
  if s.length() != 10 {
    return false
  }
  is_ascii_digit(s[0]) &&
  is_ascii_digit(s[1]) &&
  is_ascii_digit(s[2]) &&
  is_ascii_digit(s[3]) &&
  s[4] == '-' &&
  is_ascii_digit(s[5]) &&
  is_ascii_digit(s[6]) &&
  s[7] == '-' &&
  is_ascii_digit(s[8]) &&
  is_ascii_digit(s[9])
}

///|
fn is_valid_datetime(s : String) -> Bool {
  let len = s.length()
  if len != 16 && len != 19 {
    return false
  }
  if !is_valid_date(s[:10].to_owned()) {
    return false
  }
  if s[10] != 'T' && s[10] != ' ' {
    return false
  }
  if !(is_ascii_digit(s[11]) &&
    is_ascii_digit(s[12]) &&
    s[13] == ':' &&
    is_ascii_digit(s[14]) &&
    is_ascii_digit(s[15])) {
    return false
  }
  if len == 19 {
    return s[16] == ':' && is_ascii_digit(s[17]) && is_ascii_digit(s[18])
  }
  true
}

///|
fn is_valid_http_url(s : String) -> Bool {
  let lower = s.to_lower()
  let rest = if lower.has_prefix("https://") {
    s[8:].to_owned()
  } else if lower.has_prefix("http://") {
    s[7:].to_owned()
  } else {
    return false
  }
  if rest == "" || rest.contains(" ") || rest.contains("\t") || rest.contains("\n") {
    return false
  }
  let host = match rest.find("/") {
    Some(i) => rest[:i].to_owned()
    None => rest
  }
  host != "" && !host.has_prefix(".")
}

///|
fn parse_number_json(v : Json) -> Double? {
  match v {
    Number(n, ..) => if n.is_nan() || n.is_inf() { None } else { Some(n) }
    String(s) => {
      let t = s.trim().to_owned()
      if t == "" {
        return None
      }
      let n = @string.parse_double(t) catch { _ => return None }
      if n.is_nan() || n.is_inf() { None } else { Some(n) }
    }
    _ => None
  }
}

///|
fn sanitize_uploaded_files_json(
  val : Json,
  expected_kind : String,
  max_files : Int32,
) -> Array[Json]? {
  let items = match val {
    Array(arr) => arr
    _ => return None
  }
  if items.length() > max_files {
    return None
  }
  let out : Array[Json] = []
  for item in items {
    match item {
      Object(m) => {
        let id = json_str(m, "id", "").trim().to_owned()
        let name = json_str(m, "name", "").trim().to_owned()
        let url = json_str(m, "url", "").trim().to_owned()
        let mime = {
          let raw_m = json_str(m, "mimeType", "").trim().to_owned()
          if raw_m == "" { "application/octet-stream" } else { raw_m }
        }
        let size_opt = match m.get("size") {
          Some(sv) => parse_number_json(sv)
          None => None
        }
        match size_opt {
          Some(sz) if id != "" && name != "" && url != "" && sz >= 0.0 => {
            let rec : Map[String, Json] = Map([])
            rec["id"] = Json::string(id)
            rec["name"] = Json::string(name)
            rec["size"] = Json::number(sz)
            rec["mimeType"] = Json::string(mime)
            rec["url"] = Json::string(url)
            rec["kind"] = Json::string(expected_kind)
            out.push(Json::object(rec))
          }
          _ => return None
        }
      }
      _ => return None
    }
  }
  Some(out)
}

///|
pub(all) struct ValidationResult {
  valid : Bool
  errors : Map[String, String]
  sanitized_answers : Map[String, Json]
}

///|
const MAX_SIGNATURE_DATA_URL_LEN : Int32 = 2 * 1024 * 1024

///|
/// Strict server-side validation for all 18 field types, skipping section/page_break
/// and conditionally hidden or jumped-over fields.
pub fn validate_submission_answers(
  fields : Array[FormField],
  raw_answers : Map[String, Json],
  all_fields? : Array[FormField],
) -> ValidationResult {
  let errors : Map[String, String] = Map([])
  let sanitized : Map[String, Json] = Map([])
  let lookup_fields = all_fields.unwrap_or(fields)
  let fields_to_validate = match all_fields {
    Some(_) => fields
    None => get_active_form_fields(fields, raw_answers)
  }

  for field in fields_to_validate {
    if field.ftype == "section" || field.ftype == "page_break" {
      continue
    }
    if !is_field_visible(field, raw_answers, all_fields=lookup_fields) {
      continue
    }

    let val_opt = raw_answers.get(field.id)

    if field.ftype == "consent" {
      let agreed = match val_opt {
        Some(True) | Some(String("true")) => true
        Some(Number(n, ..)) => n == 1.0
        _ => false
      }
      if field.required && !agreed {
        let label = match field.consent_text {
          Some(ct) if ct != "" => ct
          _ => field.title
        }
        errors[field.id] = "请勾选同意「\{label}」"
      } else {
        sanitized[field.id] = Json::boolean(agreed)
      }
      continue
    }

    if is_answer_empty(val_opt) {
      if field.required {
        errors[field.id] = "「\{field.title}」为必填项"
      }
      continue
    }

    let val = val_opt.unwrap()

    match field.ftype {
      "text" | "textarea" => {
        let str = json_value_to_string(val).trim().to_owned()
        if str.length() > 5000 {
          errors[field.id] = "「\{field.title}」内容过长（最多 5000 字）"
        } else {
          sanitized[field.id] = Json::string(str)
        }
      }
      "radio" => {
        let str = json_value_to_string(val).trim().to_owned()
        if is_other_option_value(str) {
          if field.allow_other != Some(true) {
            errors[field.id] = "「\{field.title}」未开启其他补充项"
          } else {
            let other_txt = extract_other_option_text(str).trim().to_owned()
            if other_txt == "" {
              errors[field.id] = "「\{field.title}」选择「其他」时请填写具体内容"
            } else if other_txt.length() > 500 {
              errors[field.id] = "「\{field.title}」其他补充内容过长"
            } else {
              sanitized[field.id] = Json::string(make_other_option_value(other_txt))
            }
          }
        } else if field.options is Some(opts) &&
          !opts.is_empty() &&
          !array_contains_str(opts, str) {
          errors[field.id] = "「\{field.title}」包含无效选项"
        } else {
          sanitized[field.id] = Json::string(str)
        }
      }
      "select" => {
        let str = json_value_to_string(val).trim().to_owned()
        if field.options is Some(opts) &&
          !opts.is_empty() &&
          !array_contains_str(opts, str) {
          errors[field.id] = "「\{field.title}」包含无效选项"
        } else {
          sanitized[field.id] = Json::string(str)
        }
      }
      "checkbox" => {
        let raw_arr : Array[String] = match val {
          Array(items) => {
            let tmp : Array[String] = []
            for it in items {
              let s = json_value_to_string(it).trim().to_owned()
              if s != "" {
                tmp.push(s)
              }
            }
            tmp
          }
          _ => {
            let s = json_value_to_string(val).trim().to_owned()
            if s != "" { [s] } else { [] }
          }
        }
        if raw_arr.is_empty() {
          if field.required {
            errors[field.id] = "「\{field.title}」为必填项"
          }
        } else {
          let cleaned : Array[String] = []
          let seen : Map[String, Bool] = Map([])
          let mut failed = false
          for item in raw_arr {
            if is_other_option_value(item) {
              if field.allow_other != Some(true) {
                errors[field.id] = "「\{field.title}」未开启其他补充项"
                failed = true
                break
              }
              let other_txt = extract_other_option_text(item).trim().to_owned()
              if other_txt == "" {
                errors[field.id] = "「\{field.title}」勾选「其他」时请填写具体内容"
                failed = true
                break
              }
              let clipped = if other_txt.length() > 500 {
                other_txt[:500].to_owned()
              } else {
                other_txt
              }
              let v = make_other_option_value(clipped)
              if !seen.contains(v) {
                seen[v] = true
                cleaned.push(v)
              }
            } else if field.options is Some(opts) &&
              !opts.is_empty() &&
              !array_contains_str(opts, item) {
              errors[field.id] = "「\{field.title}」包含无效选项"
              failed = true
              break
            } else if !seen.contains(item) {
              seen[item] = true
              cleaned.push(item)
            }
          }
          if !failed {
            sanitized[field.id] = Json::array(cleaned.map(Json::string))
          }
        }
      }
      "number" =>
        match parse_number_json(val) {
          Some(n) => sanitized[field.id] = Json::number(n)
          None => errors[field.id] = "「\{field.title}」请输入有效数字"
        }
      "rating" => {
        let max_r : Int32 = if field.rating_max == Some(10) { 10 } else { 5 }
        match parse_number_json(val) {
          Some(n) => {
            let i = n.to_int()
            if i.to_double() != n || i < 1 || i > max_r {
              errors[field.id] = "「\{field.title}」请选择 1 到 \{max_r} 之间的评分"
            } else {
              sanitized[field.id] = Json::number(i.to_double())
            }
          }
          None =>
            errors[field.id] = "「\{field.title}」请选择 1 到 \{max_r} 之间的评分"
        }
      }
      "date" => {
        let str = json_value_to_string(val).trim().to_owned()
        if !is_valid_date(str) {
          errors[field.id] = "「\{field.title}」日期格式应为 YYYY-MM-DD"
        } else {
          sanitized[field.id] = Json::string(str)
        }
      }
      "datetime" => {
        let str = json_value_to_string(val).trim().to_owned()
        if !is_valid_datetime(str) {
          errors[field.id] = "「\{field.title}」日期时间格式应为 YYYY-MM-DD HH:mm"
        } else {
          let norm = str[:10].to_owned() + "T" + str[11:16].to_owned()
          sanitized[field.id] = Json::string(norm)
        }
      }
      "email" => {
        let str = json_value_to_string(val).trim().to_owned()
        if !is_valid_email(str) {
          errors[field.id] = "「\{field.title}」请输入有效的邮箱地址"
        } else {
          sanitized[field.id] = Json::string(str)
        }
      }
      "phone" => {
        let str = json_value_to_string(val).trim().to_owned()
        if !is_valid_phone(str) {
          errors[field.id] = "「\{field.title}」请输入有效的手机号或电话"
        } else {
          sanitized[field.id] = Json::string(str)
        }
      }
      "url" => {
        let str = json_value_to_string(val).trim().to_owned()
        if !is_valid_http_url(str) {
          errors[field.id] = "「\{field.title}」仅支持 http:// 或 https:// 网址"
        } else {
          sanitized[field.id] = Json::string(str)
        }
      }
      "image" => {
        let max_f = {
          let m = field.max_files.unwrap_or(5)
          if m < 1 { 1 } else if m > 9 { 9 } else { m }
        }
        match sanitize_uploaded_files_json(val, "image", max_f) {
          None =>
            errors[field.id] = "「\{field.title}」图片列表格式无效或超出最多 \{max_f} 张上限"
          Some(files) =>
            if files.is_empty() && field.required {
              errors[field.id] = "「\{field.title}」请至少上传 1 张图片"
            } else if !files.is_empty() {
              sanitized[field.id] = Json::array(files)
            }
        }
      }
      "file" => {
        let max_f = {
          let m = field.max_files.unwrap_or(3)
          if m < 1 { 1 } else if m > 10 { 10 } else { m }
        }
        match sanitize_uploaded_files_json(val, "file", max_f) {
          None =>
            errors[field.id] = "「\{field.title}」附件列表格式无效或超出最多 \{max_f} 个上限"
          Some(files) =>
            if files.is_empty() && field.required {
              errors[field.id] = "「\{field.title}」请至少上传 1 个文件"
            } else if !files.is_empty() {
              sanitized[field.id] = Json::array(files)
            }
        }
      }
      "signature" => {
        let str = json_value_to_string(val).trim().to_owned()
        if !str.has_prefix("data:image/png;base64,") &&
          !str.has_prefix("/apps/forms/api/uploads/") {
          errors[field.id] = "「\{field.title}」签名数据无效，请重新手写签名"
        } else if str.length() > MAX_SIGNATURE_DATA_URL_LEN {
          errors[field.id] = "「\{field.title}」签名图片体积过大"
        } else {
          sanitized[field.id] = Json::string(str)
        }
      }
      _ => ()
    }
  }

  { valid: errors.is_empty(), errors, sanitized_answers: sanitized }
}

///|
/// Validate per-option quota caps on radio / checkbox / select fields.
pub fn validate_option_quotas(
  fields : Array[FormField],
  sanitized_answers : Map[String, Json],
  option_usage : Map[String, Map[String, Int32]],
) -> Map[String, String] {
  let errors : Map[String, String] = Map([])
  for field in fields {
    if field.ftype != "radio" &&
      field.ftype != "checkbox" &&
      field.ftype != "select" {
      continue
    }
    let quotas = match field.option_quotas {
      Some(q) if !q.is_empty() => q
      _ => continue
    }
    let val = match sanitized_answers.get(field.id) {
      Some(v) if !is_answer_empty(Some(v)) => v
      _ => continue
    }
    let selected : Array[String] = match val {
      Array(arr) => arr.map(json_value_to_string)
      _ => [json_value_to_string(val)]
    }
    let usage_for_field = option_usage.get(field.id).unwrap_or(Map([]))
    for opt in selected {
      if is_other_option_value(opt) {
        continue
      }
      if quotas.get(opt) is Some(limit) && limit > 0 {
        let used = usage_for_field.get(opt).unwrap_or(0)
        if used >= limit {
          errors[field.id] = "「\{opt}」名额已满"
          break
        }
      }
    }
  }
  errors
}

///|
const RECEIPT_ALPHABET : String = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

///|
fn pad2(n : Int32) -> String {
  if n < 10 { "0\{n}" } else { "\{n}" }
}

///|
/// Generate human-readable receipt code `FM-YYYYMMDD-XXXX` (omitting confusing 0/O/1/I).
pub fn generate_receipt_code(
  random_seed_hex : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> String {
  // Use UTC+8 PRC date to align with TZ=PRC
  let dt = @plugin_kit.unix_ms_to_datetime(now_ms + 8L * 3600L * 1000L)
  let date_part = "\{dt.year}\{pad2(dt.month)}\{pad2(dt.day)}"
  let bytes = @plugin_kit.hex_to_bytes(random_seed_hex).unwrap_or(
    Bytes::from_array([b'\x01', b'\x02', b'\x03', b'\x04']),
  )
  let buf = StringBuilder()
  let alpha_len = RECEIPT_ALPHABET.length()
  for i in 0..<4 {
    let b = if i < bytes.length() { bytes[i].to_int() } else { i * 7 + 3 }
    let idx = b % alpha_len
    buf.write_char(RECEIPT_ALPHABET[idx].to_int().unsafe_to_char())
  }
  "FM-\{date_part}-\{buf.to_string()}"
}

///|
/// Format a field's answer value into human-readable text (used in CSV, task content, and notifications).
pub fn format_answer_text(
  field : FormField,
  val_opt : Json?,
  sep~ : String = "、",
) -> String {
  let val = match val_opt {
    Some(v) if !is_answer_empty(Some(v)) => v
    _ => return ""
  }
  if field.ftype == "consent" {
    let agreed = match val {
      True | String("true") => true
      Number(n, ..) => n == 1.0
      _ => false
    }
    return if agreed { "已同意" } else { "未勾选" }
  }
  if field.ftype == "signature" {
    return "已签名"
  }
  if field.ftype == "datetime" {
    return json_value_to_string(val).replace_all(old="T", new=" ")
  }
  match val {
    Array(items) => {
      let parts : Array[String] = []
      for item in items {
        match item {
          Object(m) => {
            let nm = json_str(m, "name", "")
            if nm != "" {
              parts.push(nm)
            }
          }
          _ => parts.push(format_option_display(json_value_to_string(item)))
        }
      }
      parts.join(sep)
    }
    _ => format_option_display(json_value_to_string(val))
  }
}

///|
/// Render task title template supporting `{{form_title}}`, `{{submitter}}`,
/// `{{receipt_code}}`, and `{{field:<fieldId>}}`.
pub fn render_task_title_template(
  template : String,
  form_title : String,
  submitter : String,
  receipt_code : String,
  answers : Map[String, Json],
  fields : Array[FormField],
) -> String {
  let raw = {
    let t = template.trim().to_owned()
    if t == "" { DEFAULT_TASK_TITLE_TEMPLATE } else { t }
  }
  let buf = StringBuilder()
  let len = raw.length()
  let mut i = 0
  while i < len {
    if i + 1 < len && raw[i] == '{' && raw[i + 1] == '{' {
      let rest = raw[i + 2:].to_owned()
      match rest.find("}}") {
        Some(close_rel) => {
          let token = rest[:close_rel].to_owned().trim().to_owned()
          if token == "form_title" {
            buf.write_string(form_title)
          } else if token == "submitter" {
            buf.write_string(submitter)
          } else if token == "receipt_code" {
            buf.write_string(receipt_code)
          } else if token.has_prefix("field:") {
            let fid = token[6:].to_owned().trim().to_owned()
            let mut matched_field : FormField? = None
            for f in fields {
              if f.id == fid {
                matched_field = Some(f)
                break
              }
            }
            match matched_field {
              Some(f) =>
                buf.write_string(format_answer_text(f, answers.get(fid)))
              None =>
                if answers.get(fid) is Some(v) {
                  buf.write_string(format_option_display(json_value_to_string(v)))
                }
            }
          } else {
            buf.write_string(raw[i:i + 2 + close_rel + 2].to_owned())
          }
          i = i + 2 + close_rel + 2
          continue
        }
        None => ()
      }
    }
    let code = raw[i].to_int()
    if code >= 0xD800 && code <= 0xDBFF && i + 1 < len {
      buf.write_string(raw[i:i + 2].to_owned())
      i += 2
    } else {
      buf.write_string(raw[i:i + 1].to_owned())
      i += 1
    }
  }

  // Collapse whitespace and cap at 180 chars
  let expanded = buf.to_string()
  let norm = StringBuilder()
  let mut prev_space = false
  for ch in expanded {
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' {
      if !prev_space {
        norm.write_char(' ')
        prev_space = true
      }
    } else {
      norm.write_char(ch)
      prev_space = false
    }
  }
  let trimmed = norm.to_string().trim().to_owned()
  if trimmed.length() > 180 {
    trimmed[:180].to_owned()
  } else {
    trimmed
  }
}

///|
pub fn escape_html(s : String) -> String {
  let buf = StringBuilder()
  for ch in s {
    match ch {
      '&' => buf.write_string("&amp;")
      '<' => buf.write_string("&lt;")
      '>' => buf.write_string("&gt;")
      '"' => buf.write_string("&quot;")
      '\'' => buf.write_string("&#39;")
      _ => buf.write_char(ch)
    }
  }
  buf.to_string()
}

///|
pub fn format_qa_html(title : String, value : String) -> String {
  let normalized = value.replace_all(old="\r\n", new="\n").replace_all(old="\r", new="\n")
  if normalized == "" {
    return "<p><strong>\{escape_html(title)}：</strong>（未填写）</p>"
  }
  let lines : Array[String] = []
  for part in normalized.split("\n") {
    lines.push(part.to_owned())
  }
  if lines.length() <= 1 {
    return "<p><strong>\{escape_html(title)}：</strong>\{escape_html(normalized)}</p>"
  }
  let buf = StringBuilder()
  buf.write_string("<p><strong>\{escape_html(title)}：</strong>\{escape_html(lines[0])}</p>")
  for i in 1..<lines.length() {
    let line = lines[i]
    if line == "" {
      buf.write_string("<p><br/></p>")
    } else {
      buf.write_string("<p>\{escape_html(line)}</p>")
    }
  }
  buf.to_string()
}

///|
pub fn plain_text_to_html_paragraphs(text : String) -> String {
  let normalized = text.replace_all(old="\r\n", new="\n").replace_all(old="\r", new="\n")
  let buf = StringBuilder()
  for part in normalized.split("\n") {
    let line = part.to_owned()
    if line == "" {
      buf.write_string("<p><br/></p>")
    } else {
      buf.write_string("<p>\{escape_html(line)}</p>")
    }
  }
  buf.to_string()
}

///|
pub fn errors_to_json(errors : Map[String, String]) -> Json {
  let m : Map[String, Json] = Map([])
  for k, v in errors {
    m[k] = Json::string(v)
  }
  Json::object(m)
}
