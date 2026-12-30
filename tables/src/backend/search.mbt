///|
/// Federated search implementation (Contract §1.5: `GET /api/unified-search`).
/// Searches workbooks, tables, and record rows (including evaluated formula columns)
/// strictly within the authenticated user's visibility scope.

///|
priv struct SearchHit {
  id : String
  score : Int
  activity : String
  entry : Json
}

///|
/// Visibility guard for workbook-level search scope.
/// Authenticated workspace members (`userid > 0`) can access workspace workbooks/tables/records,
/// matching `GET /api/workbooks` and `GET /api/tables/:id`.
fn can_user_read_workbook(_wb : WorkbookInfo, user : UserContext) -> Bool {
  user.userid > 0
}

///|
/// Parse a non-negative integer query parameter with a safe upper bound.
pub fn parse_non_neg_int(raw : String, default_val : Int) -> Int {
  let s = raw.trim()
  if s.is_empty() {
    return default_val
  }
  let mut acc = 0
  for ch in s {
    let code = ch.to_int()
    if code < 48 || code > 57 {
      return default_val
    }
    acc = acc * 10 + (code - 48)
    if acc > 100000 {
      return 100000
    }
  }
  acc
}

///|
/// Normalize ISO-8601 UTC timestamp (`2026-12-28T10:00:00Z`) to `YYYY-MM-DD HH:MM:SS`.
fn normalize_activity(raw : String) -> String {
  let trimmed = raw.trim().to_owned()
  if trimmed == "" {
    return ""
  }
  let buf = StringBuilder()
  let mut count = 0
  for ch in trimmed {
    if count >= 19 {
      break
    }
    if ch == 'T' {
      buf.write_char(' ')
    } else if ch == 'Z' || ch == 'z' {
      break
    } else {
      buf.write_char(ch)
    }
    count += 1
  }
  buf.to_string().trim().to_owned()
}

///|
/// Collapse newlines/tabs/multiple whitespace into clean single-line plain text.
fn clean_plain_text(raw : String) -> String {
  let buf = StringBuilder()
  let mut prev_space = true
  for ch in raw {
    let is_ws = ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
    if is_ws {
      if !prev_space {
        buf.write_char(' ')
        prev_space = true
      }
    } else {
      buf.write_char(ch)
      prev_space = false
    }
  }
  buf.to_string().trim().to_owned()
}

///|
/// Truncate a string by Unicode scalar values to avoid splitting surrogate pairs.
fn truncate_chars(s : String, max_chars : Int) -> String {
  if max_chars <= 0 {
    return ""
  }
  let buf = StringBuilder()
  let mut count = 0
  let mut truncated = false
  for ch in s {
    if count >= max_chars {
      truncated = true
      break
    }
    buf.write_char(ch)
    count += 1
  }
  if truncated {
    buf.to_string() + "..."
  } else {
    buf.to_string()
  }
}

///|
/// Validate and normalize tag tone strictly to Contract §1.5 allowed values.
fn normalize_tag_tone(tone : String) -> String {
  match tone {
    "success" | "danger" | "warning" | "info" | "muted" => tone
    _ => "muted"
  }
}

///|
/// Append a tag object while enforcing max 3 tags and valid Contract §1.5 tones.
fn push_tag(tags : Array[Json], name : String, tone : String) -> Unit {
  if tags.length() >= 3 {
    return
  }
  let cleaned = truncate_chars(clean_plain_text(name), 24)
  if cleaned == "" {
    return
  }
  let obj : Map[String, Json] = Map([])
  obj["name"] = Json::string(cleaned)
  obj["tone"] = Json::string(normalize_tag_tone(tone))
  tags.push(Json::object(obj))
}

///|
/// Map a select field option's configured color to a Contract §1.5 semantic tone.
fn resolve_select_option_tone(field : FieldDef, val : Json?) -> String {
  let target = match val {
    Some(String(s)) => s
    _ => return "muted"
  }
  if target == "" {
    return "muted"
  }
  match field.config {
    Object(m) =>
      match m.get("options") {
        Some(Array(opts)) =>
          for opt in opts {
            match opt {
              Object(om) => {
                let oid = match om.get("id") {
                  Some(String(s)) => s
                  _ => ""
                }
                let olabel = match om.get("label") {
                  Some(String(s)) => s
                  _ => ""
                }
                if oid == target || olabel == target {
                  let color = match om.get("color") {
                    Some(String(c)) => c.to_lower()
                    _ => ""
                  }
                  return match color {
                    "green" | "emerald" | "teal" => "success"
                    "red" | "rose" | "crimson" => "danger"
                    "amber" | "yellow" | "orange" => "warning"
                    "blue" | "cyan" | "indigo" | "purple" | "sky" => "info"
                    _ => "muted"
                  }
                }
              }
              _ => ()
            }
          }
        _ => ()
      }
    _ => ()
  }
  "muted"
}

///|
/// Extract clean searchable plain text for a cell (excluding sensitive fields like member email
/// and noisy raw image URLs).
fn search_cell_text(field : FieldDef, val : Json?, is_en : Bool) -> String {
  match field.field_type {
    "checkbox" =>
      match val {
        Some(True) => if is_en { "Yes" } else { "是" }
        _ => ""
      }
    "image" =>
      match val {
        Some(v) =>
          match normalize_image_cell(v) {
            Array(items) => {
              let names : Array[String] = []
              for item in items {
                match item {
                  Object(m) =>
                    match m.get("name") {
                      Some(String(n)) if n.trim().to_owned() != "" =>
                        names.push(clean_plain_text(n))
                      _ => ()
                    }
                  _ => ()
                }
              }
              names.join(", ")
            }
            _ => ""
          }
        None => ""
      }
    _ => clean_plain_text(cell_display_text(field, val))
  }
}

///|
/// Build a Contract §1.5 search entry JSON object.
fn make_search_entry(
  id : String,
  title : String,
  desc : String,
  activity : String,
  tags : Array[Json],
  query_params : Map[String, Json],
) -> Json {
  let open_obj : Map[String, Json] = Map([])
  open_obj["key"] = Json::string("home")
  open_obj["query"] = Json::object(query_params)

  let entry : Map[String, Json] = Map([])
  entry["id"] = Json::string(id)
  entry["title"] = Json::string(truncate_chars(clean_plain_text(title), 80))
  entry["desc"] = Json::string(truncate_chars(clean_plain_text(desc), 140))
  entry["activity"] = Json::string(activity)
  entry["icon"] = Json::string("")
  entry["tags"] = Json::array(tags)
  entry["open"] = Json::object(open_obj)
  Json::object(entry)
}

///|
/// Execute federated search across workbooks, tables, and records visible to `user`.
pub fn execute_unified_search(
  store : Store,
  user : UserContext,
  term : String,
  limit : Int,
  offset : Int,
  is_en : Bool,
) -> Json raise ApiFail {
  let trimmed = term.trim().to_owned()
  let safe_limit = if limit < 1 {
    1
  } else if limit > 50 {
    50
  } else {
    limit
  }
  let safe_offset = if offset < 0 { 0 } else { offset }

  if trimmed == "" || user.userid <= 0 {
    let empty_res : Map[String, Json] = Map([])
    empty_res["entries"] = Json::array([])
    empty_res["isPaginated"] = Json::boolean(false)
    empty_res["cursor"] = Json::null()
    return Json::object(empty_res)
  }

  let needle = trimmed.to_lower()
  let hits : Array[SearchHit] = []
  let workbooks = store.list_workbooks()

  for wb in workbooks {
    if !can_user_read_workbook(wb, user) {
      continue
    }
    let wb_tables = store.list_tables(wb.id)
    let wb_activity = normalize_activity(
      if wb.updated_at != "" { wb.updated_at } else { wb.created_at },
    )

    // 1. Search Workbook entity
    let wb_name_clean = clean_plain_text(wb.name)
    let wb_desc_clean = clean_plain_text(wb.description)
    let wb_name_lower = wb_name_clean.to_lower()
    let wb_desc_lower = wb_desc_clean.to_lower()
    let wb_score = if wb_name_lower == needle {
      105
    } else if wb_name_lower.has_prefix(needle) {
      90
    } else if wb_name_lower.contains(needle) {
      78
    } else if wb_desc_lower.contains(needle) {
      45
    } else {
      0
    }
    if wb_score > 0 {
      let desc = if wb_desc_clean != "" {
        wb_desc_clean
      } else if wb_tables.length() > 0 {
        let preview : Array[String] = []
        for idx, tb in wb_tables {
          if idx >= 3 {
            break
          }
          preview.push(tb.name)
        }
        let joined = preview.join(if is_en { ", " } else { "、" })
        if is_en {
          "Tables: \{joined}"
        } else {
          "包含数据表：\{joined}"
        }
      } else if is_en {
        "Empty workbook"
      } else {
        "空白工作簿"
      }
      let tags : Array[Json] = []
      push_tag(tags, if is_en { "Workbook" } else { "工作簿" }, "info")
      let cnt_label = if is_en {
        if wb_tables.length() == 1 {
          "1 table"
        } else {
          "\{wb_tables.length()} tables"
        }
      } else {
        "\{wb_tables.length()} 张表"
      }
      push_tag(tags, cnt_label, "muted")

      let open_q : Map[String, Json] = Map([])
      open_q["base_id"] = Json::string(wb.id)
      if wb_tables.length() > 0 {
        open_q["table_id"] = Json::string(wb_tables[0].id)
      }
      hits.push({
        id: wb.id,
        score: wb_score,
        activity: wb_activity,
        entry: make_search_entry(
          wb.id,
          wb_name_clean,
          desc,
          wb_activity,
          tags,
          open_q,
        ),
      })
    }

    // 2. Search Tables & Records inside this workbook
    for tbl in wb_tables {
      let fields = store.list_fields(tbl.id)
      let records = store.list_records(tbl.id, fields)
      let tbl_activity = normalize_activity(
        if tbl.updated_at != "" { tbl.updated_at } else { wb_activity },
      )

      // 2a. Table entity match (table name or field column names)
      let tbl_name_clean = clean_plain_text(tbl.name)
      let tbl_name_lower = tbl_name_clean.to_lower()
      let matched_field_names : Array[String] = []
      let all_field_names : Array[String] = []
      for f in fields {
        let fn_clean = clean_plain_text(f.name)
        if fn_clean != "" {
          if all_field_names.length() < 5 {
            all_field_names.push(fn_clean)
          }
          if fn_clean.to_lower().contains(needle) {
            matched_field_names.push(fn_clean)
          }
        }
      }
      let tbl_score = if tbl_name_lower == needle {
        102
      } else if tbl_name_lower.has_prefix(needle) {
        88
      } else if tbl_name_lower.contains(needle) {
        75
      } else if matched_field_names.length() > 0 {
        42
      } else {
        0
      }
      if tbl_score > 0 {
        let sep = if is_en { ", " } else { "、" }
        let desc = if matched_field_names.length() > 0 &&
          !tbl_name_lower.contains(needle) {
          let cols = matched_field_names.join(sep)
          if is_en {
            "Matched fields: \{cols}"
          } else {
            "命中字段：\{cols}"
          }
        } else if all_field_names.length() > 0 {
          let cols = all_field_names.join(sep)
          if is_en {
            "Fields: \{cols}"
          } else {
            "字段：\{cols}"
          }
        } else if is_en {
          "Table in \{wb_name_clean}"
        } else {
          "所属工作簿：\{wb_name_clean}"
        }
        let tags : Array[Json] = []
        push_tag(tags, if is_en { "Table" } else { "数据表" }, "info")
        push_tag(tags, wb_name_clean, "muted")
        let rec_label = if is_en {
          if records.length() == 1 {
            "1 record"
          } else {
            "\{records.length()} records"
          }
        } else {
          "\{records.length()} 条记录"
        }
        push_tag(tags, rec_label, "muted")

        let open_q : Map[String, Json] = Map([])
        open_q["base_id"] = Json::string(wb.id)
        open_q["table_id"] = Json::string(tbl.id)
        hits.push({
          id: tbl.id,
          score: tbl_score,
          activity: tbl_activity,
          entry: make_search_entry(
            tbl.id,
            tbl_name_clean,
            desc,
            tbl_activity,
            tags,
            open_q,
          ),
        })
      }

      // 2b. Record rows inside this table
      let mut primary_field_id = ""
      for f in fields {
        if f.is_primary {
          primary_field_id = f.id
          break
        }
      }
      if primary_field_id == "" && fields.length() > 0 {
        primary_field_id = fields[0].id
      }

      for rec in records {
        let mut primary_text = ""
        let mut primary_score = 0
        let matched_parts : Array[String] = []
        let fallback_parts : Array[String] = []
        let mut first_matched_value = ""
        let mut badge_label = ""
        let mut badge_tone = "muted"

        for f in fields {
          let eff = effective_cell_value(rec, f)
          let cell_text = search_cell_text(f, eff, is_en)
          if cell_text == "" {
            continue
          }
          let is_prim = f.id == primary_field_id
          if is_prim {
            primary_text = cell_text
            let low = cell_text.to_lower()
            if low == needle {
              primary_score = 100
            } else if low.has_prefix(needle) {
              primary_score = 85
            } else if low.contains(needle) {
              primary_score = 70
            }
          } else {
            if f.field_type == "select" && badge_label == "" {
              badge_label = cell_text
              badge_tone = resolve_select_option_tone(f, eff)
            }
            let snippet = "\{f.name}: \{truncate_chars(cell_text, 48)}"
            if cell_text.to_lower().contains(needle) {
              if first_matched_value == "" {
                first_matched_value = cell_text
              }
              if matched_parts.length() < 3 {
                matched_parts.push(snippet)
              }
            } else if fallback_parts.length() < 3 {
              fallback_parts.push(snippet)
            }
          }
        }

        let rec_score = if primary_score > 0 {
          primary_score
        } else if matched_parts.length() > 0 {
          55
        } else {
          0
        }
        if rec_score == 0 {
          continue
        }

        let title = if primary_text != "" {
          primary_text
        } else if first_matched_value != "" {
          first_matched_value
        } else if is_en {
          "Untitled Record"
        } else {
          "未命名记录"
        }

        let desc = if matched_parts.length() > 0 {
          matched_parts.join(" · ")
        } else if fallback_parts.length() > 0 {
          fallback_parts.join(" · ")
        } else if is_en {
          "Record in \{tbl_name_clean}"
        } else {
          "数据表：\{tbl_name_clean}"
        }

        let rec_activity = normalize_activity(
          if rec.updated_at != "" {
            rec.updated_at
          } else if rec.created_at != "" {
            rec.created_at
          } else {
            tbl_activity
          },
        )

        let tags : Array[Json] = []
        push_tag(tags, tbl_name_clean, "info")
        if badge_label != "" {
          push_tag(tags, badge_label, badge_tone)
        }
        push_tag(tags, wb_name_clean, "muted")

        let open_q : Map[String, Json] = Map([])
        open_q["base_id"] = Json::string(wb.id)
        open_q["table_id"] = Json::string(tbl.id)
        open_q["record_id"] = Json::string(rec.id)
        hits.push({
          id: rec.id,
          score: rec_score,
          activity: rec_activity,
          entry: make_search_entry(
            rec.id,
            title,
            desc,
            rec_activity,
            tags,
            open_q,
          ),
        })
      }
    }
  }

  // Deterministic ranking: score DESC -> activity DESC -> id ASC
  hits.sort_by((a, b) => {
    if a.score != b.score {
      b.score.compare(a.score)
    } else if a.activity != b.activity {
      b.activity.compare(a.activity)
    } else {
      a.id.compare(b.id)
    }
  })

  let total = hits.length()
  let entries : Array[Json] = []
  let end_idx = if safe_offset + safe_limit < total {
    safe_offset + safe_limit
  } else {
    total
  }
  if safe_offset < total {
    for i = safe_offset; i < end_idx; i = i + 1 {
      entries.push(hits[i].entry)
    }
  }
  let has_more = safe_offset + safe_limit < total

  let res : Map[String, Json] = Map([])
  res["entries"] = Json::array(entries)
  res["isPaginated"] = Json::boolean(has_more)
  res["cursor"] = if has_more {
    Json::string((safe_offset + safe_limit).to_string())
  } else {
    Json::null()
  }
  Json::object(res)
}
