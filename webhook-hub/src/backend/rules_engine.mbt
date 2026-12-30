///|
/// Routing rules engine, template renderer, and DooTask card / outbound body builder.

///|
#borrow(pattern, text)
extern "c" fn native_regex_match_icase_ffi(
  pattern : Bytes,
  text : Bytes,
) -> Int32 = "webhook_hub_regex_match_icase"

///|
pub fn regex_match_icase(pattern : String, text : String) -> Bool {
  if pattern == "" {
    return true
  }
  native_regex_match_icase_ffi(c_str(pattern), c_str(text)) != 0
}

///|
fn json_primitive_to_string(val : Json?) -> String? {
  match val {
    Some(String(s)) => Some(s)
    Some(Number(n, ..)) => {
      let i = n.to_int()
      if i.to_double() == n {
        Some(i.to_string())
      } else {
        Some(n.to_string())
      }
    }
    Some(True) => Some("true")
    Some(False) => Some("false")
    _ => None
  }
}

///|
/// Resolve a field path: `raw.*` reads directly from rawPayload; otherwise checks
/// `normalized` first and falls back to `rawPayload`.
pub fn resolve_condition_value(
  path : String,
  normalized : NormalizedEvent,
  raw_payload : Json,
) -> String {
  let trimmed = path.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  if trimmed.has_prefix("raw.") {
    let sub = trimmed[4:].to_owned()
    return json_primitive_to_string(get_by_path(raw_payload, sub)).unwrap_or("")
  }
  let norm_json = normalized.to_json()
  if json_primitive_to_string(get_by_path(norm_json, trimmed)) is Some(v) {
    return v
  }
  json_primitive_to_string(get_by_path(raw_payload, trimmed)).unwrap_or("")
}

///|
pub fn match_field_condition(
  cond : FieldCondition,
  normalized : NormalizedEvent,
  raw_payload : Json,
) -> Bool {
  let actual = resolve_condition_value(cond.path, normalized, raw_payload)
  let expected = cond.value
  match cond.operator {
    "equals" => actual.to_lower() == expected.to_lower()
    "not_equals" => actual.to_lower() != expected.to_lower()
    "contains" => actual.to_lower().contains(expected.to_lower())
    "regex" => regex_match_icase(expected, actual)
    _ => false
  }
}

///|
pub fn match_event_types(event_types : Array[String], event : String) -> Bool {
  let cleaned : Array[String] = []
  for e in event_types {
    let t = e.trim().to_owned().to_lower()
    if t != "" {
      cleaned.push(t)
    }
  }
  if cleaned.is_empty() {
    return true
  }
  let actual = event.trim().to_owned().to_lower()
  for pattern in cleaned {
    if pattern == "*" || pattern == actual {
      return true
    }
    if actual.has_prefix("\{pattern}.") {
      return true
    }
  }
  false
}

///|
pub fn match_rule(
  rule : RoutingRuleRecord,
  normalized : NormalizedEvent,
  raw_payload : Json,
) -> Bool {
  if !rule.enabled {
    return false
  }
  if !match_event_types(rule.conditions.event_types, normalized.event) {
    return false
  }
  for cond in rule.conditions.field_conditions {
    if cond.path.trim().to_owned() == "" {
      continue
    }
    if !match_field_condition(cond, normalized, raw_payload) {
      return false
    }
  }
  true
}

///|
pub fn match_rules(
  rules : Array[RoutingRuleRecord],
  normalized : NormalizedEvent,
  raw_payload : Json,
) -> Array[RoutingRuleRecord] {
  let sorted = rules.copy()
  sorted.sort_by(fn(a, b) {
    if a.priority != b.priority {
      a.priority.compare(b.priority)
    } else {
      a.created_at.compare(b.created_at)
    }
  })
  let out : Array[RoutingRuleRecord] = []
  for r in sorted {
    if match_rule(r, normalized, raw_payload) {
      out.push(r)
    }
  }
  out
}

///|
fn is_template_key_char(ch : UInt16) -> Bool {
  (ch >= 'a' && ch <= 'z') ||
  (ch >= 'A' && ch <= 'Z') ||
  (ch >= '0' && ch <= '9') ||
  ch == '_' ||
  ch == '.' ||
  ch == '-'
}

///|
/// Render `{{var}}` template placeholders (supports `connector`, `timestamp`,
/// `raw.*`, normalized fields, and rawPayload dot-paths).
pub fn render_shared_template(
  template : String,
  normalized : NormalizedEvent,
  raw_payload : Json,
  connector_name~ : String? = None,
) -> String {
  let buf = StringBuilder()
  let len = template.length()
  let mut i = 0
  while i < len {
    if i + 1 < len && template[i] == '{' && template[i + 1] == '{' {
      let mut j = i + 2
      while j < len && (template[j] == ' ' || template[j] == '\t') {
        j += 1
      }
      let key_start = j
      while j < len && is_template_key_char(template[j]) {
        j += 1
      }
      let key_end = j
      while j < len && (template[j] == ' ' || template[j] == '\t') {
        j += 1
      }
      if key_end > key_start &&
        j + 1 < len &&
        template[j] == '}' &&
        template[j + 1] == '}' {
        let key = template[key_start:key_end].to_owned()
        let replacement = if key == "connector" {
          connector_name.unwrap_or(normalized.repo)
        } else if key == "timestamp" {
          normalized.timestamp
        } else {
          resolve_condition_value(key, normalized, raw_payload)
        }
        buf.write_string(replacement)
        i = j + 2
        continue
      }
    }
    buf.write_char(template[i].unsafe_to_char())
    i += 1
  }
  buf.to_string()
}

///|
pub(all) struct DooTaskCardContent {
  title : String
  body : String
  url : String
  dedup_note : String
  markdown_lines : Array[String]
}

///|
pub fn build_dootask_card_content(
  title_template : String,
  body_template : String,
  normalized : NormalizedEvent,
  raw_payload : Json,
  connector_name : String,
  prev_suppressed_count~ : Int32 = 0,
) -> DooTaskCardContent {
  let effective_title_tpl = if title_template.trim().to_owned() != "" {
    title_template
  } else {
    "**【\{connector_name}】{{title}}**"
  }
  let effective_body_tpl = if body_template.trim().to_owned() != "" {
    body_template
  } else {
    "{{summary}}"
  }
  let title = render_shared_template(
    effective_title_tpl,
    normalized,
    raw_payload,
    connector_name=Some(connector_name),
  )
  let body = render_shared_template(
    effective_body_tpl,
    normalized,
    raw_payload,
    connector_name=Some(connector_name),
  )
  let url = normalized.url
  let dedup_note = if prev_suppressed_count > 0 {
    "*注：上一周期内已聚合去重 \{prev_suppressed_count} 次同类事件*"
  } else {
    ""
  }
  let raw_lines : Array[String] = [title, body]
  if url != "" {
    raw_lines.push("- **链接**：[查看原文](\{url})")
  }
  if dedup_note != "" {
    raw_lines.push("")
    raw_lines.push(dedup_note)
  }
  let markdown_lines : Array[String] = []
  for idx, line in raw_lines {
    if line != "" || idx > 0 {
      markdown_lines.push(line)
    }
  }
  { title, body, url, dedup_note, markdown_lines }
}

///|
pub fn build_outbound_body_content(
  template : String,
  normalized : NormalizedEvent,
  raw_payload : Json,
  connector_name : String,
) -> String {
  let trimmed = template.trim().to_owned()
  if trimmed == "" {
    let base = match normalized.to_json() {
      Object(m) => m
      _ => Map([])
    }
    base["connector"] = Json::string(connector_name)
    return Json::object(base).stringify(indent=2)
  }
  render_shared_template(
    trimmed,
    normalized,
    raw_payload,
    connector_name=Some(connector_name),
  )
}
